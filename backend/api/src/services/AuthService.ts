import type pg from 'pg';
import { getPool, withTransaction } from '../db/pool.js';
import { hashPassword, verifyPassword } from '../crypto/password.js';
import { sha256, generateSecureToken, generateOtp, timingSafeMatch, generateCsrfToken } from '../crypto/tokens.js';
import { EmailService, maskEmail, type EmailDispatchResult } from './EmailService.js';
import { AuditService } from './AuditService.js';
import { AppError, UnauthorizedError } from '../errors/AppError.js';
import { getConfig } from '../config/env.js';
import type { UserRole } from '@savelix/shared-types';

export type OtpPurpose = 'admin_login' | 'change_password' | 'password_reset';

export const PASSWORD_RECOVERY_LOCKOUT_MS = 30 * 60 * 1000; // 30 minutes
export const PASSWORD_RECOVERY_MAX_OTP_ATTEMPTS = 3;

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phoneE164: string;
  role: UserRole;
  isActive: boolean;
}

export class AuthService {
  private static async getActivePasswordResetLockout(userId: string): Promise<Date | null> {
    const pool = getPool();
    const res = await pool.query<{ details: { locked_until?: string } | null }>(
      `SELECT details
       FROM audit_logs
       WHERE action = 'auth.password_reset.locked'
         AND target_type = 'user'
         AND target_id = $1
       ORDER BY timestamp DESC
       LIMIT 5`,
      [userId]
    );

    const nowMs = Date.now();
    let latestLockout: Date | null = null;
    for (const row of res.rows) {
      const lockedUntilRaw = row.details?.locked_until;
      if (!lockedUntilRaw) continue;
      const lockedUntil = new Date(lockedUntilRaw);
      const ts = lockedUntil.getTime();
      if (!Number.isNaN(ts) && ts > nowMs && (!latestLockout || ts > latestLockout.getTime())) {
        latestLockout = lockedUntil;
      }
    }

    return latestLockout;
  }

  private static async assertNoPasswordResetLockout(
    userId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<void> {
    const lockedUntil = await AuthService.getActivePasswordResetLockout(userId);
    if (!lockedUntil) {
      return;
    }

    const remainingMs = Math.max(1000, lockedUntil.getTime() - Date.now());
    const retryAfterSeconds = Math.ceil(remainingMs / 1000);
    const remainingMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
    const unit = remainingMinutes === 1 ? 'minute' : 'minutes';

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: userId,
      action: 'auth.password_reset.blocked_locked',
      targetType: 'user',
      targetId: userId,
      ipAddress,
      userAgent,
      outcome: 'FAILURE',
      errorCode: 'RECOVERY_LOCKED',
      details: { locked_until: lockedUntil.toISOString(), retry_after_seconds: retryAfterSeconds }
    });

    throw new AppError(
      `Too many failed password recovery attempts. Password recovery is locked. Please try again in ${remainingMinutes} ${unit}.`,
      423,
      'RECOVERY_LOCKED',
      {
        retry_after_seconds: retryAfterSeconds,
        locked_for_minutes: 30,
        locked_until: lockedUntil.toISOString()
      }
    );
  }

  private static async triggerPasswordResetLockout(
    userId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<never> {
    const pool = getPool();
    const lockedUntil = new Date(Date.now() + PASSWORD_RECOVERY_LOCKOUT_MS);
    const lockoutMinutes = Math.round(PASSWORD_RECOVERY_LOCKOUT_MS / 60000);

    // Burn any remaining unverified password_reset challenges for this user
    await pool.query(
      `UPDATE otp_challenges SET is_verified = TRUE WHERE user_id = $1 AND purpose = 'password_reset' AND is_verified = FALSE`,
      [userId]
    );

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: userId,
      action: 'auth.password_reset.locked',
      targetType: 'user',
      targetId: userId,
      ipAddress,
      userAgent,
      outcome: 'FAILURE',
      errorCode: 'RECOVERY_LOCKED',
      details: {
        locked_until: lockedUntil.toISOString(),
        lockout_minutes: lockoutMinutes,
        reason: 'max_otp_attempts_exceeded'
      }
    });

    throw new AppError(
      `Too many failed password recovery attempts. Password recovery is locked for ${lockoutMinutes} minutes.`,
      423,
      'RECOVERY_LOCKED',
      {
        remaining_attempts: 0,
        retry_after_seconds: Math.ceil(PASSWORD_RECOVERY_LOCKOUT_MS / 1000),
        locked_for_minutes: lockoutMinutes,
        locked_until: lockedUntil.toISOString()
      }
    );
  }

  private static async dispatchOtpByPurpose(
    purpose: OtpPurpose,
    recipientEmail: string,
    otp: string
  ): Promise<EmailDispatchResult> {
    switch (purpose) {
      case 'password_reset':
        return EmailService.sendPasswordResetCode(recipientEmail, otp);
      case 'change_password':
        return EmailService.sendChangePasswordCode(recipientEmail, otp);
      case 'admin_login':
        return EmailService.sendLoginOtpCode(recipientEmail, otp);
      default:
        throw new UnauthorizedError('Unsupported verification challenge purpose.', 'INVALID_CHALLENGE');
    }
  }
  public static async login(
    email: string,
    plainTextPassword: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{
    user: AuthUser;
    sessionToken: string;
    csrfToken: string;
    sessionExpiresAt: string;
  }> {
    const pool = getPool();
    const normalizedEmail = email.trim().toLowerCase();

    const userRes = await pool.query<{
      id: string;
      email: string;
      password_hash: string;
      full_name: string;
      phone_e164: string;
      role: UserRole;
      is_active: boolean;
      failed_login_attempts: number;
      locked_until: Date | null;
    }>(
      `SELECT id, email, password_hash, full_name, phone_e164, role, is_active, failed_login_attempts, locked_until 
       FROM users WHERE email = $1`,
      [normalizedEmail]
    );

    const user = userRes.rows[0];

    // Generic error message prevents user enumeration (SEC-AUTH-07)
    if (!user || !user.is_active) {
      await AuditService.recordEvent({
        actorType: 'system',
        actorId: 'anonymous',
        action: 'auth.login.failed',
        targetType: 'user',
        targetId: normalizedEmail,
        ipAddress,
        userAgent,
        outcome: 'FAILURE',
        errorCode: 'USER_NOT_FOUND'
      });
      throw new UnauthorizedError('Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    // Check account lockout
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: user.id,
        action: 'auth.login.locked',
        targetType: 'user',
        targetId: user.id,
        ipAddress,
        userAgent,
        outcome: 'FAILURE',
        errorCode: 'ACCOUNT_LOCKED'
      });
      throw new AppError(
        'Account temporarily locked due to excessive failed attempts. Please try again later.',
        423,
        'ACCOUNT_LOCKED'
      );
    }

    // Verify Password using Argon2id
    const isPasswordValid = await verifyPassword(plainTextPassword, user.password_hash);
    if (!isPasswordValid) {
      const attempts = user.failed_login_attempts + 1;
      const lockAccount = attempts >= 5;
      const lockedUntil = lockAccount ? new Date(Date.now() + 15 * 60 * 1000) : null;

      await pool.query(
        'UPDATE users SET failed_login_attempts = $1, locked_until = $2 WHERE id = $3',
        [attempts, lockedUntil, user.id]
      );

      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: user.id,
        action: 'auth.login.failed',
        targetType: 'user',
        targetId: user.id,
        ipAddress,
        userAgent,
        outcome: 'FAILURE',
        errorCode: 'PASSWORD_MISMATCH',
        details: { attempts, locked: lockAccount }
      });

      throw new UnauthorizedError('Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    // Reset failed login counter on success
    await pool.query('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1', [user.id]);

    // Issue secure session & CSRF token directly (Single-factor credential login)
    const sessionToken = generateSecureToken(32);
    const sessionTokenHash = sha256(sessionToken);
    const config = getConfig();
    const csrfToken = generateCsrfToken(sessionToken, config.CSRF_SECRET);

    const sessionExpiresAt = new Date(Date.now() + config.SESSION_MAX_AGE_SECONDS * 1000);

    await pool.query(
      `INSERT INTO user_sessions (user_id, session_token_hash, ip_address, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [user.id, sessionTokenHash, ipAddress ?? null, userAgent ?? null, sessionExpiresAt]
    );

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: user.id,
      action: 'auth.login.success',
      targetType: 'user',
      targetId: user.id,
      ipAddress,
      userAgent,
      outcome: 'SUCCESS'
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        phoneE164: user.phone_e164,
        role: user.role,
        isActive: user.is_active
      },
      sessionToken,
      csrfToken,
      sessionExpiresAt: sessionExpiresAt.toISOString()
    };
  }

  public static async requestChangePasswordOtp(
    userId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{
    challenge_token: string;
    email_hint: string;
    expires_in_seconds: number;
    resend_available_in_seconds: number;
  }> {
    const pool = getPool();
    const userRes = await pool.query<{
      id: string;
      email: string;
      is_active: boolean;
    }>(
      'SELECT id, email, is_active FROM users WHERE id = $1',
      [userId]
    );
    const user = userRes.rows[0];
    if (!user || !user.is_active) {
      throw new UnauthorizedError('User not found or inactive.', 'USER_INACTIVE');
    }

    const purpose: OtpPurpose = 'change_password';

    // Invalidate previous unverified change-password challenges for this user
    await pool.query(
      'UPDATE otp_challenges SET is_verified = TRUE WHERE user_id = $1 AND purpose = $2 AND is_verified = FALSE',
      [user.id, purpose]
    );

    const otp = generateOtp();
    const challengeToken = `chg_${generateSecureToken(24)}`;
    const challengeTokenHash = sha256(challengeToken);
    const otpHash = sha256(otp);

    const config = getConfig();
    const expiresAt = new Date(Date.now() + config.OTP_EXPIRY_SECONDS * 1000);
    const resendAvailableAt = new Date(Date.now() + config.OTP_RESEND_COOLDOWN_SECONDS * 1000);

    await pool.query(
      `INSERT INTO otp_challenges (user_id, challenge_token_hash, otp_hash, purpose, max_attempts, expires_at, resend_available_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [user.id, challengeTokenHash, otpHash, purpose, config.OTP_MAX_ATTEMPTS, expiresAt, resendAvailableAt]
    );

    const emailResult = await AuthService.dispatchOtpByPurpose(purpose, user.email, otp);

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: user.id,
      action: 'auth.change_password_otp_dispatched',
      targetType: 'user',
      targetId: user.id,
      ipAddress,
      userAgent,
      outcome: 'SUCCESS',
      details: { channel: emailResult.channel, recipient_hint: emailResult.recipientEmailHint, purpose }
    });

    return {
      challenge_token: challengeToken,
      email_hint: emailResult.recipientEmailHint,
      expires_in_seconds: config.OTP_EXPIRY_SECONDS,
      resend_available_in_seconds: config.OTP_RESEND_COOLDOWN_SECONDS
    };
  }

  public static async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    challengeToken: string,
    submittedOtp: string,
    currentSessionToken: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ message: string }> {
    const pool = getPool();

    // 1. Verify user exists and check current password
    const userRes = await pool.query<{
      id: string;
      email: string;
      password_hash: string;
      is_active: boolean;
    }>(
      'SELECT id, email, password_hash, is_active FROM users WHERE id = $1',
      [userId]
    );
    const user = userRes.rows[0];
    if (!user || !user.is_active) {
      throw new UnauthorizedError('User not found or inactive.', 'USER_INACTIVE');
    }

    const isCurrentValid = await verifyPassword(currentPassword, user.password_hash);
    if (!isCurrentValid) {
      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: user.id,
        action: 'auth.change_password.failed',
        targetType: 'user',
        targetId: user.id,
        ipAddress,
        userAgent,
        outcome: 'FAILURE',
        errorCode: 'INVALID_CURRENT_PASSWORD'
      });
      throw new UnauthorizedError('Current password is incorrect.', 'INVALID_CURRENT_PASSWORD');
    }

    if (currentPassword === newPassword) {
      throw new AppError('New password must be different from current password.', 400, 'PASSWORD_REUSED');
    }

    // 2. Verify OTP (must match change_password purpose)
    const challengeTokenHash = sha256(challengeToken);
    const challengeRes = await pool.query<{
      id: string;
      user_id: string;
      otp_hash: string;
      purpose: OtpPurpose;
      attempts: number;
      max_attempts: number;
      expires_at: Date;
      is_verified: boolean;
    }>(
      `SELECT id, user_id, otp_hash, purpose, attempts, max_attempts, expires_at, is_verified
       FROM otp_challenges
       WHERE challenge_token_hash = $1 AND user_id = $2`,
      [challengeTokenHash, userId]
    );

    const challenge = challengeRes.rows[0];
    if (!challenge || challenge.is_verified || challenge.purpose !== 'change_password') {
      throw new UnauthorizedError('Invalid or expired verification session.', 'INVALID_CHALLENGE');
    }

    if (new Date(challenge.expires_at) < new Date()) {
      await pool.query('UPDATE otp_challenges SET is_verified = TRUE WHERE id = $1', [challenge.id]);
      throw new AppError('OTP verification code has expired. Please request a new one.', 410, 'CHALLENGE_EXPIRED');
    }

    if (challenge.attempts >= challenge.max_attempts) {
      await pool.query('UPDATE otp_challenges SET is_verified = TRUE WHERE id = $1', [challenge.id]);
      throw new AppError('Maximum verification attempts exceeded. Please request a new OTP.', 400, 'MAX_ATTEMPTS_EXCEEDED');
    }

    const submittedOtpHash = sha256(submittedOtp.trim());
    const isMatch = timingSafeMatch(submittedOtpHash, challenge.otp_hash);

    if (!isMatch) {
      const newAttempts = challenge.attempts + 1;
      const invalidate = newAttempts >= challenge.max_attempts;

      await pool.query(
        'UPDATE otp_challenges SET attempts = $1, is_verified = $2 WHERE id = $3',
        [newAttempts, invalidate, challenge.id]
      );

      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: user.id,
        action: 'auth.change_password.otp_failed',
        targetType: 'user',
        targetId: user.id,
        ipAddress,
        userAgent,
        outcome: 'FAILURE',
        details: { attempts: newAttempts, invalidated: invalidate }
      });

      const remaining = challenge.max_attempts - newAttempts;
      throw new UnauthorizedError(`Invalid verification code. ${remaining} attempts remaining.`, 'INVALID_OTP', {
        remaining_attempts: remaining
      });
    }

    // Atomic single-use burn
    const burnRes = await pool.query(
      'UPDATE otp_challenges SET is_verified = TRUE, verified_at = NOW() WHERE id = $1 AND is_verified = FALSE RETURNING id',
      [challenge.id]
    );
    if (burnRes.rows.length === 0) {
      throw new UnauthorizedError('Invalid or expired verification session.', 'INVALID_CHALLENGE');
    }

    // 3. Hash new password with Argon2id and update user
    const newHash = await hashPassword(newPassword);
    await pool.query(
      'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
      [newHash, userId]
    );

    // 4. Invalidate all OTHER sessions for this user, keeping current session
    const currentSessionHash = sha256(currentSessionToken);
    await pool.query(
      'UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1 AND session_token_hash != $2',
      [userId, currentSessionHash]
    );

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: user.id,
      action: 'auth.password_changed',
      targetType: 'user',
      targetId: user.id,
      ipAddress,
      userAgent,
      outcome: 'SUCCESS'
    });

    // Notify user of security-sensitive change via registered email only
    await EmailService.sendPasswordResetConfirmation(user.email);

    return { message: 'Password changed successfully.' };
  }

  public static async requestPasswordResetOtp(
    email: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{
    challenge_token: string;
    email_hint: string;
    expires_in_seconds: number;
    resend_available_in_seconds: number;
  }> {
    const pool = getPool();
    const normalizedEmail = email.trim().toLowerCase();

    const userRes = await pool.query<{
      id: string;
      email: string;
      is_active: boolean;
    }>(
      'SELECT id, email, is_active FROM users WHERE email = $1',
      [normalizedEmail]
    );

    const user = userRes.rows[0];
    const config = getConfig();

    // If user does not exist or is inactive, simulate challenge to avoid enumeration
    if (!user || !user.is_active) {
      await AuditService.recordEvent({
        actorType: 'system',
        actorId: 'anonymous',
        action: 'auth.password_reset_request.unknown',
        targetType: 'user',
        targetId: normalizedEmail,
        ipAddress,
        userAgent,
        outcome: 'FAILURE'
      });
      return {
        challenge_token: `chg_dummy_${generateSecureToken(20)}`,
        email_hint: maskEmail(normalizedEmail),
        expires_in_seconds: config.OTP_EXPIRY_SECONDS,
        resend_available_in_seconds: config.OTP_RESEND_COOLDOWN_SECONDS
      };
    }

    const purpose: OtpPurpose = 'password_reset';

    // Enforce active 30-minute password recovery lockout across requests/sessions
    await AuthService.assertNoPasswordResetLockout(user.id, ipAddress, userAgent);

    // Invalidate previous unverified password-reset challenges
    await pool.query(
      'UPDATE otp_challenges SET is_verified = TRUE WHERE user_id = $1 AND purpose = $2 AND is_verified = FALSE',
      [user.id, purpose]
    );

    const otp = generateOtp();
    const challengeToken = `chg_${generateSecureToken(24)}`;
    const challengeTokenHash = sha256(challengeToken);
    const otpHash = sha256(otp);

    const expiresAt = new Date(Date.now() + config.OTP_EXPIRY_SECONDS * 1000);
    const resendAvailableAt = new Date(Date.now() + config.OTP_RESEND_COOLDOWN_SECONDS * 1000);

    await pool.query(
      `INSERT INTO otp_challenges (user_id, challenge_token_hash, otp_hash, purpose, max_attempts, expires_at, resend_available_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [user.id, challengeTokenHash, otpHash, purpose, PASSWORD_RECOVERY_MAX_OTP_ATTEMPTS, expiresAt, resendAvailableAt]
    );

    // Email-only delivery of verification code (never falls back to SMS)
    let emailResult: EmailDispatchResult;
    try {
      emailResult = await AuthService.dispatchOtpByPurpose(purpose, user.email, otp);
    } catch (err: unknown) {
      // Do not leave an un-dispatched active OTP challenge behind if email delivery fails
      await pool.query(
        'UPDATE otp_challenges SET is_verified = TRUE WHERE challenge_token_hash = $1 AND is_verified = FALSE',
        [challengeTokenHash]
      );
      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: user.id,
        action: 'auth.password_reset_dispatch_failed',
        targetType: 'user',
        targetId: user.id,
        ipAddress,
        userAgent,
        outcome: 'FAILURE',
        errorCode: err instanceof AppError ? err.code : 'EMAIL_DISPATCH_FAILED',
        details: { purpose }
      });
      throw err;
    }

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: user.id,
      action: 'auth.password_reset_code_dispatched',
      targetType: 'user',
      targetId: user.id,
      ipAddress,
      userAgent,
      outcome: 'SUCCESS',
      details: { channel: emailResult.channel, recipient_hint: emailResult.recipientEmailHint, purpose }
    });

    return {
      challenge_token: challengeToken,
      email_hint: emailResult.recipientEmailHint,
      expires_in_seconds: config.OTP_EXPIRY_SECONDS,
      resend_available_in_seconds: config.OTP_RESEND_COOLDOWN_SECONDS
    };
  }

  private static async validateAndCheckPasswordResetOtp(
    challengeToken: string,
    submittedOtp: string,
    allowPreVerified: boolean,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ id: string; user_id: string; email: string }> {
    const pool = getPool();
    const challengeTokenHash = sha256(challengeToken);

    const challengeRes = await pool.query<{
      id: string;
      user_id: string;
      otp_hash: string;
      purpose: OtpPurpose;
      attempts: number;
      max_attempts: number;
      expires_at: Date;
      is_verified: boolean;
      verified_at: Date | null;
      email: string;
      is_active: boolean;
    }>(
      `SELECT c.id, c.user_id, c.otp_hash, c.purpose, c.attempts, c.max_attempts, c.expires_at, c.is_verified, c.verified_at,
              u.email, u.is_active
       FROM otp_challenges c
       JOIN users u ON u.id = c.user_id
       WHERE c.challenge_token_hash = $1`,
      [challengeTokenHash]
    );

    const challenge = challengeRes.rows[0];
    if (!challenge || challenge.purpose !== 'password_reset' || !challenge.is_active) {
      throw new UnauthorizedError('Invalid or expired password reset session.', 'INVALID_CHALLENGE');
    }

    await AuthService.assertNoPasswordResetLockout(challenge.user_id, ipAddress, userAgent);

    if (challenge.is_verified || (!allowPreVerified && challenge.verified_at !== null)) {
      throw new UnauthorizedError('Invalid or expired password reset session.', 'INVALID_CHALLENGE');
    }

    if (new Date(challenge.expires_at) < new Date()) {
      await pool.query('UPDATE otp_challenges SET is_verified = TRUE WHERE id = $1', [challenge.id]);
      throw new AppError('Password reset code has expired. Please request a new one.', 410, 'CHALLENGE_EXPIRED');
    }

    if (challenge.attempts >= challenge.max_attempts) {
      await pool.query('UPDATE otp_challenges SET is_verified = TRUE WHERE id = $1', [challenge.id]);
      throw new AppError('Maximum verification attempts exceeded. Please request a new password reset.', 400, 'MAX_ATTEMPTS_EXCEEDED');
    }

    const submittedOtpHash = sha256(submittedOtp.trim());
    const isMatch = timingSafeMatch(submittedOtpHash, challenge.otp_hash);

    if (!isMatch) {
      const newAttempts = challenge.attempts + 1;
      const invalidate = newAttempts >= challenge.max_attempts;

      await pool.query(
        'UPDATE otp_challenges SET attempts = $1, is_verified = $2 WHERE id = $3',
        [newAttempts, invalidate, challenge.id]
      );

      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: challenge.user_id,
        action: 'auth.password_reset.otp_failed',
        targetType: 'user',
        targetId: challenge.user_id,
        ipAddress,
        userAgent,
        outcome: 'FAILURE',
        details: { attempts: newAttempts, invalidated: invalidate }
      });

      if (invalidate) {
        await AuthService.triggerPasswordResetLockout(challenge.user_id, ipAddress, userAgent);
      }

      const remaining = challenge.max_attempts - newAttempts;
      throw new UnauthorizedError(`Invalid verification code. ${remaining} attempts remaining.`, 'INVALID_OTP', {
        remaining_attempts: remaining
      });
    }

    return {
      id: challenge.id,
      user_id: challenge.user_id,
      email: challenge.email
    };
  }

  public static async verifyPasswordResetOtp(
    challengeToken: string,
    submittedOtp: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ verified: boolean; message: string }> {
    const pool = getPool();
    const challenge = await AuthService.validateAndCheckPasswordResetOtp(
      challengeToken,
      submittedOtp,
      false,
      ipAddress,
      userAgent
    );

    const markVerifiedRes = await pool.query(
      'UPDATE otp_challenges SET verified_at = NOW() WHERE id = $1 AND is_verified = FALSE AND verified_at IS NULL RETURNING id',
      [challenge.id]
    );
    if (markVerifiedRes.rows.length === 0) {
      throw new UnauthorizedError('Invalid or expired password reset session.', 'INVALID_CHALLENGE');
    }

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: challenge.user_id,
      action: 'auth.password_reset.otp_verified',
      targetType: 'user',
      targetId: challenge.user_id,
      ipAddress,
      userAgent,
      outcome: 'SUCCESS'
    });

    return {
      verified: true,
      message: 'Verification code confirmed. You may now set your new password.'
    };
  }

  public static async resetPasswordWithOtp(
    challengeToken: string,
    submittedOtp: string,
    newPassword: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ message: string }> {
    const pool = getPool();
    const challenge = await AuthService.validateAndCheckPasswordResetOtp(
      challengeToken,
      submittedOtp,
      true,
      ipAddress,
      userAgent
    );

    // Atomic single-use burn
    const burnRes = await pool.query(
      'UPDATE otp_challenges SET is_verified = TRUE, verified_at = COALESCE(verified_at, NOW()) WHERE id = $1 AND is_verified = FALSE RETURNING id',
      [challenge.id]
    );
    if (burnRes.rows.length === 0) {
      throw new UnauthorizedError('Invalid or expired password reset session.', 'INVALID_CHALLENGE');
    }

    // Update password, unlock user, reset failed attempts
    const newHash = await hashPassword(newPassword);
    await pool.query(
      `UPDATE users 
       SET password_hash = $1, failed_login_attempts = 0, locked_until = NULL, updated_at = NOW()
       WHERE id = $2`,
      [newHash, challenge.user_id]
    );

    // Invalidate ALL sessions for this user on reset
    await pool.query(
      'UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1',
      [challenge.user_id]
    );

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: challenge.user_id,
      action: 'auth.password_reset.success',
      targetType: 'user',
      targetId: challenge.user_id,
      ipAddress,
      userAgent,
      outcome: 'SUCCESS'
    });

    // Notify user of password reset strictly via registered email
    await EmailService.sendPasswordResetConfirmation(challenge.email);

    return { message: 'Password reset successfully. You can now log in with your new password.' };
  }

  public static async verifyOtp(
    challengeToken: string,
    submittedOtp: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{
    user: AuthUser;
    sessionToken: string;
    csrfToken: string;
  }> {
    const pool = getPool();
    const challengeTokenHash = sha256(challengeToken);

    const challengeRes = await pool.query<{
      id: string;
      user_id: string;
      otp_hash: string;
      purpose: OtpPurpose;
      attempts: number;
      max_attempts: number;
      expires_at: Date;
      is_verified: boolean;
      full_name: string;
      email: string;
      phone_e164: string;
      role: UserRole;
      is_active: boolean;
      locked_until: Date | null;
    }>(
      `SELECT c.id, c.user_id, c.otp_hash, c.purpose, c.attempts, c.max_attempts, c.expires_at, c.is_verified,
              u.full_name, u.email, u.phone_e164, u.role, u.is_active, u.locked_until
       FROM otp_challenges c
       JOIN users u ON u.id = c.user_id
       WHERE c.challenge_token_hash = $1`,
      [challengeTokenHash]
    );

    const challenge = challengeRes.rows[0];

    if (!challenge || challenge.is_verified || challenge.purpose !== 'admin_login' || !challenge.is_active) {
      throw new UnauthorizedError('Invalid or expired verification session.', 'INVALID_CHALLENGE');
    }

    if (challenge.locked_until && new Date(challenge.locked_until) > new Date()) {
      const remainingMinutes = Math.ceil((new Date(challenge.locked_until).getTime() - Date.now()) / 60000);
      throw new AppError(
        `Account temporarily locked. Please try again in ${remainingMinutes} minute(s) or use an emergency recovery code.`,
        423,
        'ACCOUNT_LOCKED'
      );
    }

    if (new Date(challenge.expires_at) < new Date()) {
      await pool.query('UPDATE otp_challenges SET is_verified = TRUE WHERE id = $1', [challenge.id]);
      throw new AppError('OTP challenge has expired. Please log in again.', 410, 'CHALLENGE_EXPIRED');
    }

    if (challenge.attempts >= challenge.max_attempts) {
      await pool.query('UPDATE otp_challenges SET is_verified = TRUE WHERE id = $1', [challenge.id]);
      throw new AppError('Maximum verification attempts exceeded. Please log in again.', 400, 'MAX_ATTEMPTS_EXCEEDED');
    }

    const submittedOtpHash = sha256(submittedOtp.trim());
    const isMatch = timingSafeMatch(submittedOtpHash, challenge.otp_hash);

    if (!isMatch) {
      const newAttempts = challenge.attempts + 1;
      const invalidate = newAttempts >= challenge.max_attempts;

      await pool.query(
        'UPDATE otp_challenges SET attempts = $1, is_verified = $2 WHERE id = $3',
        [newAttempts, invalidate, challenge.id]
      );

      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: challenge.user_id,
        action: 'auth.otp_failed',
        targetType: 'user',
        targetId: challenge.user_id,
        ipAddress,
        userAgent,
        outcome: 'FAILURE',
        details: { attempts: newAttempts, invalidated: invalidate }
      });

      const remaining = challenge.max_attempts - newAttempts;
      throw new UnauthorizedError(`Invalid verification code. ${remaining} attempts remaining.`, 'INVALID_OTP', {
        remaining_attempts: remaining
      });
    }

    // Mark OTP challenge successfully verified (atomic single-use burn prevents concurrency race)
    const burnRes = await pool.query(
      'UPDATE otp_challenges SET is_verified = TRUE, verified_at = NOW() WHERE id = $1 AND is_verified = FALSE RETURNING id',
      [challenge.id]
    );
    if (burnRes.rows.length === 0) {
      throw new UnauthorizedError('Invalid or expired verification session.', 'INVALID_CHALLENGE');
    }

    // Issue secure session & CSRF token
    const sessionToken = generateSecureToken(32);
    const sessionTokenHash = sha256(sessionToken);
    const config = getConfig();
    const csrfToken = generateCsrfToken(sessionToken, config.CSRF_SECRET);

    const sessionExpiresAt = new Date(Date.now() + config.SESSION_MAX_AGE_SECONDS * 1000);

    await pool.query(
      `INSERT INTO user_sessions (user_id, session_token_hash, ip_address, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [challenge.user_id, sessionTokenHash, ipAddress ?? null, userAgent ?? null, sessionExpiresAt]
    );

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: challenge.user_id,
      action: 'auth.login.success',
      targetType: 'user',
      targetId: challenge.user_id,
      ipAddress,
      userAgent,
      outcome: 'SUCCESS'
    });

    return {
      user: {
        id: challenge.user_id,
        email: challenge.email,
        fullName: challenge.full_name,
        phoneE164: challenge.phone_e164,
        role: challenge.role,
        isActive: challenge.is_active
      },
      sessionToken,
      csrfToken
    };
  }

  public static async resendOtp(
    challengeToken: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{
    challenge_token: string;
    email_hint: string;
    expires_in_seconds: number;
    resend_available_in_seconds: number;
  }> {
    const pool = getPool();
    const challengeTokenHash = sha256(challengeToken);

    const challengeRes = await pool.query<{
      id: string;
      user_id: string;
      purpose: OtpPurpose;
      attempts: number;
      max_attempts: number;
      expires_at: Date;
      resend_available_at: Date;
      is_verified: boolean;
      verified_at: Date | null;
      email: string;
      is_active: boolean;
      locked_until: Date | null;
    }>(
      `SELECT c.id, c.user_id, c.purpose, c.attempts, c.max_attempts, c.expires_at, c.resend_available_at, c.is_verified, c.verified_at,
              u.email, u.is_active, u.locked_until
       FROM otp_challenges c
       JOIN users u ON u.id = c.user_id
       WHERE c.challenge_token_hash = $1`,
      [challengeTokenHash]
    );

    const challenge = challengeRes.rows[0];

    if (!challenge || !challenge.is_active) {
      throw new UnauthorizedError('Invalid or expired verification session.', 'INVALID_CHALLENGE');
    }

    if (challenge.purpose === 'password_reset') {
      await AuthService.assertNoPasswordResetLockout(challenge.user_id, ipAddress, userAgent);
    }

    if (challenge.is_verified || (challenge.purpose === 'password_reset' && challenge.verified_at !== null)) {
      throw new UnauthorizedError('Invalid or expired verification session.', 'INVALID_CHALLENGE');
    }

    if (challenge.locked_until && new Date(challenge.locked_until) > new Date()) {
      const remainingMinutes = Math.ceil((new Date(challenge.locked_until).getTime() - Date.now()) / 60000);
      throw new AppError(
        `Account temporarily locked. Please try again in ${remainingMinutes} minute(s) or use an emergency recovery code.`,
        423,
        'ACCOUNT_LOCKED'
      );
    }

    if (new Date(challenge.expires_at) < new Date()) {
      await pool.query('UPDATE otp_challenges SET is_verified = TRUE WHERE id = $1', [challenge.id]);
      throw new AppError('OTP challenge has expired. Please request a new code.', 410, 'CHALLENGE_EXPIRED');
    }

    if (challenge.attempts >= challenge.max_attempts) {
      await pool.query('UPDATE otp_challenges SET is_verified = TRUE WHERE id = $1', [challenge.id]);
      throw new AppError('Maximum verification attempts exceeded. Please request a new code.', 400, 'MAX_ATTEMPTS_EXCEEDED');
    }

    const now = new Date();
    if (new Date(challenge.resend_available_at) > now) {
      const remainingSeconds = Math.ceil((new Date(challenge.resend_available_at).getTime() - now.getTime()) / 1000);
      throw new AppError(
        `Please wait ${remainingSeconds} seconds before requesting a new OTP.`,
        429,
        'RESEND_COOLDOWN_ACTIVE',
        { retry_after_seconds: remainingSeconds }
      );
    }

    const config = getConfig();
    const newOtp = generateOtp();
    const newOtpHash = sha256(newOtp);
    const newResendAvailableAt = new Date(Date.now() + config.OTP_RESEND_COOLDOWN_SECONDS * 1000);

    await pool.query(
      `UPDATE otp_challenges
       SET otp_hash = $1, resend_available_at = $2
       WHERE id = $3`,
      [newOtpHash, newResendAvailableAt, challenge.id]
    );

    // Strictly email-only delivery matching the challenge's original purpose; never falls back to SMS
    const emailResult = await AuthService.dispatchOtpByPurpose(challenge.purpose, challenge.email, newOtp);

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: challenge.user_id,
      action: 'auth.otp_resent',
      targetType: 'user',
      targetId: challenge.user_id,
      ipAddress,
      userAgent,
      outcome: 'SUCCESS',
      details: { channel: emailResult.channel, recipient_hint: emailResult.recipientEmailHint, purpose: challenge.purpose }
    });

    const remainingExpirySeconds = Math.max(0, Math.ceil((new Date(challenge.expires_at).getTime() - Date.now()) / 1000));

    return {
      challenge_token: challengeToken,
      email_hint: emailResult.recipientEmailHint,
      expires_in_seconds: remainingExpirySeconds,
      resend_available_in_seconds: config.OTP_RESEND_COOLDOWN_SECONDS
    };
  }

  public static async recoveryLogin(
    email: string,
    plainTextPassword: string,
    recoveryCode: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{
    user: AuthUser;
    sessionToken: string;
    csrfToken: string;
    remaining_recovery_codes: number;
  }> {
    const pool = getPool();
    const normalizedEmail = email.trim().toLowerCase();

    const userRes = await pool.query<{
      id: string;
      email: string;
      password_hash: string;
      full_name: string;
      phone_e164: string;
      role: UserRole;
      is_active: boolean;
    }>(
      `SELECT id, email, password_hash, full_name, phone_e164, role, is_active FROM users WHERE email = $1`,
      [normalizedEmail]
    );

    const user = userRes.rows[0];
    if (!user || !user.is_active) {
      throw new UnauthorizedError('Invalid credentials or recovery code.', 'INVALID_CREDENTIALS');
    }

    const isPasswordValid = await verifyPassword(plainTextPassword, user.password_hash);
    if (!isPasswordValid) {
      throw new UnauthorizedError('Invalid credentials or recovery code.', 'INVALID_CREDENTIALS');
    }

    // Look up recovery code hash
    const normalizedCode = recoveryCode.trim().toUpperCase();
    const codeHash = sha256(normalizedCode);

    const codeRes = await pool.query<{ id: string }>(
      'SELECT id FROM user_recovery_codes WHERE user_id = $1 AND code_hash = $2 AND is_used = FALSE',
      [user.id, codeHash]
    );

    if (codeRes.rows.length === 0) {
      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: user.id,
        action: 'auth.recovery_login.failed',
        targetType: 'user',
        targetId: user.id,
        ipAddress,
        userAgent,
        outcome: 'FAILURE',
        errorCode: 'INVALID_RECOVERY_CODE'
      });
      throw new UnauthorizedError('Invalid recovery code or code already used.', 'INVALID_RECOVERY_CODE');
    }

    // Single-use burn with atomic concurrency defense prevents race conditions
    const codeId = codeRes.rows[0].id;
    const burnRes = await pool.query(
      'UPDATE user_recovery_codes SET is_used = TRUE, used_at = NOW() WHERE id = $1 AND is_used = FALSE RETURNING id',
      [codeId]
    );
    if (burnRes.rows.length === 0) {
      throw new UnauthorizedError('Invalid recovery code or code already used.', 'INVALID_RECOVERY_CODE');
    }

    // Issue session & CSRF
    const sessionToken = generateSecureToken(32);
    const sessionTokenHash = sha256(sessionToken);
    const config = getConfig();
    const csrfToken = generateCsrfToken(sessionToken, config.CSRF_SECRET);

    const sessionExpiresAt = new Date(Date.now() + config.SESSION_MAX_AGE_SECONDS * 1000);

    await pool.query(
      `INSERT INTO user_sessions (user_id, session_token_hash, ip_address, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [user.id, sessionTokenHash, ipAddress ?? null, userAgent ?? null, sessionExpiresAt]
    );

    const remainingRes = await pool.query<{ count: string }>(
      'SELECT COUNT(*) FROM user_recovery_codes WHERE user_id = $1 AND is_used = FALSE',
      [user.id]
    );
    const remainingCount = parseInt(remainingRes.rows[0].count, 10);

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: user.id,
      action: 'auth.recovery_login.success',
      targetType: 'user',
      targetId: user.id,
      ipAddress,
      userAgent,
      outcome: 'SUCCESS',
      details: { remaining_recovery_codes: remainingCount }
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        phoneE164: user.phone_e164,
        role: user.role,
        isActive: user.is_active
      },
      sessionToken,
      csrfToken,
      remaining_recovery_codes: remainingCount
    };
  }

  public static async logout(sessionToken: string): Promise<void> {
    if (!sessionToken) return;
    const pool = getPool();
    const tokenHash = sha256(sessionToken);
    await pool.query('UPDATE user_sessions SET is_revoked = TRUE WHERE session_token_hash = $1', [tokenHash]);
  }

  public static async getSessionUser(sessionToken: string): Promise<AuthUser | null> {
    if (!sessionToken) return null;
    const pool = getPool();
    const tokenHash = sha256(sessionToken);

    const res = await pool.query<{
      user_id: string;
      email: string;
      full_name: string;
      phone_e164: string;
      role: UserRole;
      is_active: boolean;
      locked_until: Date | null;
      expires_at: Date;
      is_revoked: boolean;
    }>(
      `SELECT s.user_id, s.expires_at, s.is_revoked,
              u.email, u.full_name, u.phone_e164, u.role, u.is_active, u.locked_until
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.session_token_hash = $1`,
      [tokenHash]
    );

    const session = res.rows[0];
    if (
      !session ||
      session.is_revoked ||
      new Date(session.expires_at) < new Date() ||
      !session.is_active ||
      (session.locked_until && new Date(session.locked_until) > new Date())
    ) {
      return null;
    }

    // Refresh last_accessed_at asynchronously
    pool.query('UPDATE user_sessions SET last_accessed_at = NOW() WHERE session_token_hash = $1', [tokenHash]).catch(() => {});

    return {
      id: session.user_id,
      email: session.email,
      fullName: session.full_name,
      phoneE164: session.phone_e164,
      role: session.role,
      isActive: session.is_active
    };
  }

  /**
   * Retrieves all active non-revoked sessions for a specific user.
   */
  public static async getUserSessions(
    userId: string,
    currentSessionToken?: string
  ): Promise<Array<{
    id: string;
    ip_address: string | null;
    user_agent: string | null;
    created_at: string;
    last_accessed_at: string;
    expires_at: string;
    is_current: boolean;
  }>> {
    const pool = getPool();
    const currentHash = currentSessionToken ? sha256(currentSessionToken) : null;
    const now = new Date();

    const result = await pool.query<{
      id: string;
      session_token_hash: string;
      ip_address: string | null;
      user_agent: string | null;
      created_at: Date;
      last_accessed_at: Date;
      expires_at: Date;
    }>(
      `SELECT id, session_token_hash, ip_address, user_agent, created_at, last_accessed_at, expires_at
       FROM user_sessions
       WHERE user_id = $1 AND is_revoked = FALSE AND expires_at > $2
       ORDER BY last_accessed_at DESC`,
      [userId, now]
    );

    return result.rows.map(row => ({
      id: row.id,
      ip_address: row.ip_address,
      user_agent: row.user_agent,
      created_at: new Date(row.created_at).toISOString(),
      last_accessed_at: new Date(row.last_accessed_at).toISOString(),
      expires_at: new Date(row.expires_at).toISOString(),
      is_current: currentHash ? row.session_token_hash === currentHash : false
    }));
  }

  /**
   * Revokes a specific session by ID belonging to the user.
   */
  public static async revokeSession(userId: string, sessionId: string): Promise<boolean> {
    const pool = getPool();
    const result = await pool.query(
      `UPDATE user_sessions
       SET is_revoked = TRUE
       WHERE id = $1 AND user_id = $2 AND is_revoked = FALSE`,
      [sessionId, userId]
    );
    return (result.rowCount ?? 0) > 0;
  }

  /**
   * Safely updates a user's login/OTP email while preserving user ID, role, password hash, and profile metadata.
   * Rejects any case-insensitive conflict with another existing account.
   */
  public static async updateUserEmail(
    userId: string,
    newEmail: string
  ): Promise<{ id: string; email: string; role: UserRole; isActive: boolean }> {
    const normalizedEmail = newEmail.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      throw new AppError('Invalid email address format.', 400, 'INVALID_EMAIL');
    }

    return withTransaction(async (client: pg.PoolClient) => {
      const targetRes = await client.query<{
        id: string;
        email: string;
        role: UserRole;
        is_active: boolean;
      }>('SELECT id, email, role, is_active FROM users WHERE id = $1', [userId]);

      const existingUser = targetRes.rows[0];
      if (!existingUser) {
        throw new AppError('Target user account not found.', 404, 'USER_NOT_FOUND');
      }

      const conflictRes = await client.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2',
        [normalizedEmail, userId]
      );

      if (conflictRes.rows.length > 0) {
        throw new AppError(
          'Target email address already belongs to another account.',
          409,
          'EMAIL_CONFLICT'
        );
      }

      const updateRes = await client.query<{
        id: string;
        email: string;
        role: UserRole;
        is_active: boolean;
      }>(
        `UPDATE users
         SET email = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING id, email, role, is_active`,
        [normalizedEmail, userId]
      );

      const updated = updateRes.rows[0];
      return {
        id: updated.id,
        email: updated.email,
        role: updated.role,
        isActive: updated.is_active
      };
    });
  }
}
