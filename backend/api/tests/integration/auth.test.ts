import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createTestDb, tearDownTestDb, assertAndCleanRealPgTestDb } from '../helpers/testDb.js';
import { hashPassword } from '../../src/crypto/password.js';
import { sha256 } from '../../src/crypto/tokens.js';
import { resetConfigForTesting } from '../../src/config/env.js';
import {
  loginRateLimiter,
  recoveryRateLimiter,
  passwordRecoveryRateLimiter,
  otpVerifyRateLimiter,
  otpResendRateLimiter,
  changePasswordRateLimiter
} from '../../src/middleware/rateLimiter.js';
import { AuthService } from '../../src/services/AuthService.js';
import { EmailService, maskEmail } from '../../src/services/EmailService.js';
import { OtpDeliveryService } from '../../src/services/OtpDeliveryService.js';
import type pg from 'pg';

function mockEmailDispatch(email: string) {
  return {
    channel: 'smtp' as const,
    dispatchedAt: new Date().toISOString(),
    recipientEmailHint: maskEmail(email)
  };
}

describe('Authentication & Session Lifecycle (Integration)', () => {
  let pool: pg.Pool;
  const app = createApp();

  const TEST_USER = {
    id: '7b8f9e01-23a4-4b5c-6d7e-8f901a2b3c4d',
    email: 'director@savelixclinic.com',
    password: 'CorrectHorseBatteryStaple!2026',
    fullName: 'Dr. Savelix Director',
    phoneE164: '+919876543210',
    role: 'super_admin'
  };

  beforeEach(async () => {
    loginRateLimiter.reset();
    recoveryRateLimiter.reset();
    passwordRecoveryRateLimiter.reset();
    otpVerifyRateLimiter.reset();
    otpResendRateLimiter.reset();
    changePasswordRateLimiter.reset();
    const testDb = createTestDb();
    pool = testDb.pool;
    await assertAndCleanRealPgTestDb(pool);

    const passwordHash = await hashPassword(TEST_USER.password);
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
      [TEST_USER.id, TEST_USER.email, passwordHash, TEST_USER.fullName, TEST_USER.phoneE164, TEST_USER.role]
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    resetConfigForTesting();
    await tearDownTestDb();
  });

  describe('1. Normal Login (Credentials Only — No OTP Required)', () => {
    it('Successfully authenticates valid credentials, creates session, and returns CSRF token directly', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: TEST_USER.email,
          password: TEST_USER.password
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.email).toBe(TEST_USER.email);
      expect(res.body.data.user.full_name).toBe(TEST_USER.fullName);
      expect(res.body.data.user.role).toBe(TEST_USER.role);
      expect(res.body.data.csrf_token).toMatch(/^csrf_/);
      expect(res.body.data.session_expires_at).toBeDefined();

      // Check Set-Cookie header for HttpOnly session cookie
      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      const sessionCookie = (cookies as unknown as string[]).find(c => c.startsWith('savelix_session='));
      expect(sessionCookie).toBeDefined();
      expect(sessionCookie).toContain('HttpOnly');
      expect(sessionCookie).toContain('Path=/api/v1');

      // Check X-CSRF-Token header
      expect(res.headers['x-csrf-token']).toBe(res.body.data.csrf_token);

      // Verify active session was inserted into database
      const sessionRes = await pool.query('SELECT * FROM user_sessions WHERE user_id = $1 AND is_revoked = FALSE', [TEST_USER.id]);
      expect(sessionRes.rows.length).toBe(1);
    });

    it('Rejects invalid password with generic 401 and increments failed login attempts', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: TEST_USER.email,
          password: 'WrongPassword!999'
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');

      const userRes = await pool.query('SELECT failed_login_attempts FROM users WHERE id = $1', [TEST_USER.id]);
      expect(userRes.rows[0].failed_login_attempts).toBe(1);
    });

    it('Locks account after 5 consecutive failed attempts (HTTP 423)', async () => {
      for (let i = 0; i < 4; i++) {
        await request(app)
          .post('/api/v1/auth/login')
          .send({ email: TEST_USER.email, password: 'WrongPassword!' });
      }

      // 5th failed attempt locks the account
      const res5 = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: 'WrongPassword!' });
      expect(res5.status).toBe(401);

      // Reset IP rate limiter to test account-level lockout isolation
      loginRateLimiter.reset();

      // 6th attempt is blocked with 423 ACCOUNT_LOCKED
      const res6 = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: TEST_USER.password });
      expect(res6.status).toBe(423);
      expect(res6.body.error.code).toBe('ACCOUNT_LOCKED');
    });
  });

  describe('2. Change Password (Authenticated + Mandatory OTP Verification)', () => {
    beforeEach(() => {
      vi.spyOn(EmailService, 'sendChangePasswordCode').mockImplementation(async (email) => mockEmailDispatch(email));
      vi.spyOn(EmailService, 'sendPasswordResetConfirmation').mockResolvedValue(undefined);
    });

    it('Requires valid current password and verified OTP to change password, revoking other sessions', async () => {
      // 1. Establish current authenticated session
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: TEST_USER.password });
      const cookies = loginRes.headers['set-cookie'] as unknown as string[];
      const csrfToken = loginRes.body.data.csrf_token;

      // 2. Add another session to verify session invalidation
      const otherToken = 'other_device_session_token_123';
      await pool.query(
        `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '8 hours')`,
        [TEST_USER.id, sha256(otherToken)]
      );

      // 3. Request Change Password OTP
      const otpReqRes = await request(app)
        .post('/api/v1/auth/change-password/request-otp')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrfToken);

      expect(otpReqRes.status).toBe(200);
      expect(otpReqRes.body.success).toBe(true);
      expect(otpReqRes.body.data.challenge_token).toMatch(/^chg_/);
      expect(otpReqRes.body.data.email_hint).toBe('dir•••@savelixclinic.com');
      expect(otpReqRes.body.data.phone_hint).toBeUndefined();
      const challengeToken = otpReqRes.body.data.challenge_token;

      // Set known OTP in database for testing
      const testOtp = '765432';
      await pool.query('UPDATE otp_challenges SET otp_hash = $1 WHERE challenge_token_hash = $2', [
        sha256(testOtp),
        sha256(challengeToken)
      ]);

      // 4. Submit Change Password with current password, new password, and OTP
      const newPassword = 'BrandNewSuperSecurePassword2026!';
      const changeRes = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrfToken)
        .send({
          current_password: TEST_USER.password,
          new_password: newPassword,
          challenge_token: challengeToken,
          otp: testOtp
        });

      expect(changeRes.status).toBe(200);
      expect(changeRes.body.success).toBe(true);
      expect(changeRes.body.message).toContain('Password changed successfully');

      // 5. Verify current session is still valid
      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', cookies);
      expect(meRes.status).toBe(200);

      // 6. Verify other session was revoked
      const otherDbSession = await pool.query(
        'SELECT is_revoked FROM user_sessions WHERE session_token_hash = $1',
        [sha256(otherToken)]
      );
      expect(otherDbSession.rows[0].is_revoked).toBe(true);

      // 7. Verify login succeeds with new password and fails with old password
      const oldLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: TEST_USER.password });
      expect(oldLogin.status).toBe(401);

      const newLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: newPassword });
      expect(newLogin.status).toBe(200);
      expect(newLogin.body.success).toBe(true);
    });

    it('Rejects change password when OTP is incorrect', async () => {
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: TEST_USER.password });
      const cookies = loginRes.headers['set-cookie'] as unknown as string[];
      const csrfToken = loginRes.body.data.csrf_token;

      const otpReqRes = await request(app)
        .post('/api/v1/auth/change-password/request-otp')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrfToken);
      const challengeToken = otpReqRes.body.data.challenge_token;

      await pool.query('UPDATE otp_challenges SET otp_hash = $1 WHERE challenge_token_hash = $2', [
        sha256('111222'),
        sha256(challengeToken)
      ]);

      const changeRes = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrfToken)
        .send({
          current_password: TEST_USER.password,
          new_password: 'ValidNewPassword2026!',
          challenge_token: challengeToken,
          otp: '999999' // wrong OTP
        });

      expect(changeRes.status).toBe(401);
      expect(changeRes.body.error.code).toBe('INVALID_OTP');
    });

    it('Rejects change password when current password is wrong', async () => {
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: TEST_USER.password });
      const cookies = loginRes.headers['set-cookie'] as unknown as string[];
      const csrfToken = loginRes.body.data.csrf_token;

      const otpReqRes = await request(app)
        .post('/api/v1/auth/change-password/request-otp')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrfToken);
      const challengeToken = otpReqRes.body.data.challenge_token;

      await pool.query('UPDATE otp_challenges SET otp_hash = $1 WHERE challenge_token_hash = $2', [
        sha256('111222'),
        sha256(challengeToken)
      ]);

      const changeRes = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrfToken)
        .send({
          current_password: 'IncorrectCurrentPassword123!',
          new_password: 'ValidNewPassword2026!',
          challenge_token: challengeToken,
          otp: '111222'
        });

      expect(changeRes.status).toBe(401);
      expect(changeRes.body.error.code).toBe('INVALID_CURRENT_PASSWORD');
    });
  });

  describe('3. Forgot Password (Unauthenticated + Mandatory OTP Verification)', () => {
    beforeEach(() => {
      vi.spyOn(EmailService, 'sendPasswordResetCode').mockImplementation(async (email) => mockEmailDispatch(email));
      vi.spyOn(EmailService, 'sendPasswordResetConfirmation').mockResolvedValue(undefined);
    });

    it('Allows password reset with verified OTP dispatched to registered phone, revoking all existing sessions', async () => {
      // 1. Existing session for user
      const existingToken = 'sess_forgot_test_token_123';
      await pool.query(
        `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '8 hours')`,
        [TEST_USER.id, sha256(existingToken)]
      );

      // 2. Request Forgot Password OTP
      const reqRes = await request(app)
        .post('/api/v1/auth/forgot-password/request-otp')
        .send({ email: TEST_USER.email });

      expect(reqRes.status).toBe(200);
      expect(reqRes.body.success).toBe(true);
      expect(reqRes.body.data.challenge_token).toMatch(/^chg_/);
      expect(reqRes.body.data.email_hint).toBe('dir•••@savelixclinic.com');
      expect(reqRes.body.data.phone_hint).toBeUndefined();
      const challengeToken = reqRes.body.data.challenge_token;

      // Set known OTP in database
      const resetOtp = '554433';
      await pool.query('UPDATE otp_challenges SET otp_hash = $1 WHERE challenge_token_hash = $2', [
        sha256(resetOtp),
        sha256(challengeToken)
      ]);

      // 3. Reset password using OTP
      const newPassword = 'ResetPasswordBrandNew2026!';
      const resetRes = await request(app)
        .post('/api/v1/auth/forgot-password/reset')
        .send({
          challenge_token: challengeToken,
          otp: resetOtp,
          new_password: newPassword
        });

      expect(resetRes.status).toBe(200);
      expect(resetRes.body.success).toBe(true);
      expect(resetRes.body.message).toContain('Password reset successfully');

      // 4. Verify existing session was revoked
      const dbSession = await pool.query(
        'SELECT is_revoked FROM user_sessions WHERE session_token_hash = $1',
        [sha256(existingToken)]
      );
      expect(dbSession.rows[0].is_revoked).toBe(true);

      // 5. Verify user can log in with new password
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: TEST_USER.email,
          password: newPassword
        });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.success).toBe(true);
    });

    it('Does not disclose user existence when non-existent email is provided (Anti-Enumeration)', async () => {
      const res = await request(app)
        .post('/api/v1/auth/forgot-password/request-otp')
        .send({ email: 'nonexistent.user@example.com' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.challenge_token).toBeDefined();
    });
  });

  describe('4. Session Rehydration, Logout & CSRF Security', () => {
    it('Session rehydration via /auth/me returns identity and fresh CSRF token', async () => {
      const sessionToken = 'sess_integration_test_token_12345';
      await pool.query(
        `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '8 hours')`,
        [TEST_USER.id, sha256(sessionToken)]
      );

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', [`savelix_session=${sessionToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.email).toBe(TEST_USER.email);
      expect(res.body.data.user.role).toBe(TEST_USER.role);
      expect(res.body.data.user.phone_e164).toBe('+91••••••3210');
      expect(res.body.data.csrf_token).toMatch(/^csrf_/);
      expect(res.headers['x-csrf-token']).toBe(res.body.data.csrf_token);
    });

    it('Logout invalidates session and clears session cookie', async () => {
      const sessionToken = 'sess_integration_logout_token_67890';
      await pool.query(
        `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '8 hours')`,
        [TEST_USER.id, sha256(sessionToken)]
      );

      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', [`savelix_session=${sessionToken}`]);
      const csrfToken = meRes.body.data.csrf_token;

      const logoutRes = await request(app)
        .post('/api/v1/auth/logout')
        .set('Cookie', [`savelix_session=${sessionToken}`])
        .set('X-CSRF-Token', csrfToken);

      expect(logoutRes.status).toBe(200);
      expect(logoutRes.body.success).toBe(true);

      const dbSession = await pool.query('SELECT is_revoked FROM user_sessions WHERE session_token_hash = $1', [sha256(sessionToken)]);
      expect(dbSession.rows[0].is_revoked).toBe(true);

      const postLogoutMe = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', [`savelix_session=${sessionToken}`]);
      expect(postLogoutMe.status).toBe(401);
    });

    it('CSRF Defense: Rejects state-changing mutation if CSRF token is missing or invalid', async () => {
      const sessionToken = 'sess_csrf_test_token_9999';
      await pool.query(
        `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '8 hours')`,
        [TEST_USER.id, sha256(sessionToken)]
      );

      const resNoCsrf = await request(app)
        .post('/api/v1/auth/logout')
        .set('Cookie', [`savelix_session=${sessionToken}`]);

      expect(resNoCsrf.status).toBe(403);
      expect(resNoCsrf.body.error.code).toBe('CSRF_TOKEN_MISSING');

      const resForgedCsrf = await request(app)
        .post('/api/v1/auth/logout')
        .set('Cookie', [`savelix_session=${sessionToken}`])
        .set('X-CSRF-Token', 'csrf_forged_invalid_signature');

      expect(resForgedCsrf.status).toBe(403);
      expect(resForgedCsrf.body.error.code).toBe('CSRF_TOKEN_INVALID');
    });

    it('Rate limiter triggers HTTP 429 when max login attempts are reached', async () => {
      loginRateLimiter.reset();

      for (let i = 0; i < 5; i++) {
        const res = await request(app)
          .post('/api/v1/auth/login')
          .send({ email: TEST_USER.email, password: 'WrongPassword!' });
        expect(res.status).toBe(401);
      }

      const rateLimitedRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: 'WrongPassword!' });

      expect(rateLimitedRes.status).toBe(429);
      expect(rateLimitedRes.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
      expect(rateLimitedRes.headers['retry-after']).toBeDefined();
    });

    it('Security Headers: Emits Helmet security headers and content security policy', async () => {
      const res = await request(app).get('/api/v1/public/health');

      expect(res.status).toBe(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toBeDefined();
      expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    });

    it('Payload Limits: Rejects requests exceeding the 100 kB limit with HTTP 413', async () => {
      const oversizedNotes = 'X'.repeat(105 * 1024);

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: TEST_USER.email,
          password: oversizedNotes
        });

      expect(res.status).toBe(413);
    });
  });

  describe('Session Management', () => {
    it('lists active sessions and revokes a designated session', async () => {
      // 1. Establish session
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: TEST_USER.password });

      expect(loginRes.status).toBe(200);
      const sessionCookie = loginRes.headers['set-cookie'][0].split(';')[0];
      const csrfToken = loginRes.body.data.csrf_token;

      // 2. List sessions
      const listRes = await request(app)
        .get('/api/v1/auth/sessions')
        .set('Cookie', sessionCookie);

      expect(listRes.status).toBe(200);
      expect(listRes.body.success).toBe(true);
      expect(Array.isArray(listRes.body.data.sessions)).toBe(true);
      expect(listRes.body.data.sessions.length).toBeGreaterThan(0);

      const targetSession = listRes.body.data.sessions[0];
      expect(targetSession.id).toBeDefined();

      // 3. Revoke session
      const revokeRes = await request(app)
        .delete(`/api/v1/auth/sessions/${targetSession.id}`)
        .set('Cookie', sessionCookie)
        .set('X-CSRF-Token', csrfToken);

      expect(revokeRes.status).toBe(200);
      expect(revokeRes.body.success).toBe(true);
      expect(revokeRes.body.data.revoked).toBe(true);
    });
  });

  describe('5. Super Admin Email Identity Migration & Email-Only OTP Policy', () => {
    it('uses the updated super_admin email as login username, rejects the old email, and preserves user ID, role, and password hash', async () => {
      const legacyId = '722a5b47-c8ef-4463-850f-d537469f4d65';
      const oldEmail = 'admin@savelixclinic.com';
      const targetEmail = 'adminsavelix@gmail.com';
      const originalHash = await hashPassword(TEST_USER.password);

      await pool.query(
        `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
        [legacyId, oldEmail, originalHash, 'SAVELIX Super Admin', '+919876543210', 'super_admin']
      );

      // Perform conflict-safe email update (trimmed & lowercased)
      const updated = await AuthService.updateUserEmail(legacyId, `  ${targetEmail.toUpperCase()}  `);
      expect(updated.id).toBe(legacyId);
      expect(updated.email).toBe(targetEmail);
      expect(updated.role).toBe('super_admin');
      expect(updated.isActive).toBe(true);

      // Verify DB preserved user ID, role, password hash, and full_name
      const dbUser = await pool.query<{
        id: string;
        email: string;
        password_hash: string;
        full_name: string;
        role: string;
      }>('SELECT id, email, password_hash, full_name, role FROM users WHERE id = $1', [legacyId]);
      expect(dbUser.rows[0].id).toBe(legacyId);
      expect(dbUser.rows[0].email).toBe(targetEmail);
      expect(dbUser.rows[0].password_hash).toBe(originalHash);
      expect(dbUser.rows[0].full_name).toBe('SAVELIX Super Admin');
      expect(dbUser.rows[0].role).toBe('super_admin');

      // Old email must no longer authenticate
      const oldLoginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: oldEmail, password: TEST_USER.password });
      expect(oldLoginRes.status).toBe(401);
      expect(oldLoginRes.body.error.code).toBe('INVALID_CREDENTIALS');

      // Normalized target email (uppercase/whitespace) must succeed and preserve user ID + super_admin role
      const newLoginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: '  ADMINSAVELIX@GMAIL.COM  ', password: TEST_USER.password });
      expect(newLoginRes.status).toBe(200);
      expect(newLoginRes.body.data.user.id).toBe(legacyId);
      expect(newLoginRes.body.data.user.email).toBe(targetEmail);
      expect(newLoginRes.body.data.user.role).toBe('super_admin');
    });

    it('safely rejects duplicate email conflicts (including case variants) without altering accounts', async () => {
      const otherId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
      const otherHash = await hashPassword('AnotherValidPassword123!');
      await pool.query(
        `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
        [otherId, 'adminsavelix@gmail.com', otherHash, 'Existing Conflict User', '+919999999999', 'admin']
      );

      await expect(
        AuthService.updateUserEmail(TEST_USER.id, 'AdminSavelix@gmail.com')
      ).rejects.toMatchObject({ statusCode: 409, code: 'EMAIL_CONFLICT' });

      const originalUser = await pool.query('SELECT email, role FROM users WHERE id = $1', [TEST_USER.id]);
      expect(originalUser.rows[0].email).toBe(TEST_USER.email);
      expect(originalUser.rows[0].role).toBe('super_admin');

      const conflictUser = await pool.query('SELECT email, role FROM users WHERE id = $1', [otherId]);
      expect(conflictUser.rows[0].email).toBe('adminsavelix@gmail.com');
      expect(conflictUser.rows[0].role).toBe('admin');
    });

    it('delivers password-reset and resend OTPs strictly to registered email via EmailService and never invokes SMS', async () => {
      const targetEmail = 'adminsavelix@gmail.com';
      await AuthService.updateUserEmail(TEST_USER.id, targetEmail);

      const sendResetSpy = vi.spyOn(EmailService, 'sendPasswordResetCode').mockImplementation(async (email) => mockEmailDispatch(email));
      const smsOtpSpy = vi.spyOn(OtpDeliveryService, 'dispatchOtp');
      const smsNotifySpy = vi.spyOn(OtpDeliveryService, 'dispatchNotification');

      const reqRes = await request(app)
        .post('/api/v1/auth/forgot-password/request-otp')
        .send({ email: targetEmail });

      expect(reqRes.status).toBe(200);
      expect(reqRes.body.data.email_hint).toBe('adm•••@gmail.com');
      expect(reqRes.body.data.phone_hint).toBeUndefined();
      expect(sendResetSpy).toHaveBeenCalledTimes(1);
      expect(sendResetSpy.mock.calls[0][0]).toBe(targetEmail);
      expect(smsOtpSpy).not.toHaveBeenCalled();

      const challengeToken = reqRes.body.data.challenge_token;

      // Clear resend cooldown and simulate 1 failed attempt before resend
      await pool.query(
        `UPDATE otp_challenges
         SET resend_available_at = NOW() - INTERVAL '5 seconds', attempts = 1
         WHERE challenge_token_hash = $1`,
        [sha256(challengeToken)]
      );

      const resendRes = await request(app)
        .post('/api/v1/auth/resend-otp')
        .send({ challenge_token: challengeToken });

      expect(resendRes.status).toBe(200);
      expect(resendRes.body.data.email_hint).toBe('adm•••@gmail.com');
      expect(resendRes.body.data.phone_hint).toBeUndefined();
      expect(sendResetSpy).toHaveBeenCalledTimes(2);
      expect(sendResetSpy.mock.calls[1][0]).toBe(targetEmail);
      expect(smsOtpSpy).not.toHaveBeenCalled();
      expect(smsNotifySpy).not.toHaveBeenCalled();

      // Resend must NOT reset failed attempts counter
      const dbChallenge = await pool.query<{ attempts: number; purpose: string }>(
        'SELECT attempts, purpose FROM otp_challenges WHERE challenge_token_hash = $1',
        [sha256(challengeToken)]
      );
      expect(dbChallenge.rows[0].attempts).toBe(1);
      expect(dbChallenge.rows[0].purpose).toBe('password_reset');
    });

    it('delivers change-password OTP and resend OTP strictly to registered email via EmailService and never invokes SMS', async () => {
      const targetEmail = 'adminsavelix@gmail.com';
      await AuthService.updateUserEmail(TEST_USER.id, targetEmail);

      const sendChangeSpy = vi.spyOn(EmailService, 'sendChangePasswordCode').mockImplementation(async (email) => mockEmailDispatch(email));
      const sendConfirmSpy = vi.spyOn(EmailService, 'sendPasswordResetConfirmation').mockResolvedValue(undefined);
      const smsOtpSpy = vi.spyOn(OtpDeliveryService, 'dispatchOtp');
      const smsNotifySpy = vi.spyOn(OtpDeliveryService, 'dispatchNotification');

      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: targetEmail, password: TEST_USER.password });
      const cookies = loginRes.headers['set-cookie'] as unknown as string[];
      const csrfToken = loginRes.body.data.csrf_token;

      const reqRes = await request(app)
        .post('/api/v1/auth/change-password/request-otp')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrfToken);

      expect(reqRes.status).toBe(200);
      expect(reqRes.body.data.email_hint).toBe('adm•••@gmail.com');
      expect(reqRes.body.data.phone_hint).toBeUndefined();
      expect(sendChangeSpy).toHaveBeenCalledTimes(1);
      expect(sendChangeSpy.mock.calls[0][0]).toBe(targetEmail);
      expect(smsOtpSpy).not.toHaveBeenCalled();

      const challengeToken = reqRes.body.data.challenge_token;
      await pool.query(
        `UPDATE otp_challenges
         SET resend_available_at = NOW() - INTERVAL '5 seconds'
         WHERE challenge_token_hash = $1`,
        [sha256(challengeToken)]
      );

      const resendRes = await request(app)
        .post('/api/v1/auth/resend-otp')
        .send({ challenge_token: challengeToken });

      expect(resendRes.status).toBe(200);
      expect(resendRes.body.data.email_hint).toBe('adm•••@gmail.com');
      expect(sendChangeSpy).toHaveBeenCalledTimes(2);
      expect(sendChangeSpy.mock.calls[1][0]).toBe(targetEmail);
      expect(smsOtpSpy).not.toHaveBeenCalled();

      const knownOtp = '246810';
      await pool.query('UPDATE otp_challenges SET otp_hash = $1 WHERE challenge_token_hash = $2', [
        sha256(knownOtp),
        sha256(challengeToken)
      ]);

      const changeRes = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrfToken)
        .send({
          current_password: TEST_USER.password,
          new_password: 'UpdatedAdminPassword2026!',
          challenge_token: challengeToken,
          otp: knownOtp
        });

      expect(changeRes.status).toBe(200);
      expect(sendConfirmSpy).toHaveBeenCalledWith(targetEmail);
      expect(smsOtpSpy).not.toHaveBeenCalled();
      expect(smsNotifySpy).not.toHaveBeenCalled();
    });

    it('sanitizes SMTP failures without leaking internal details, blocks SMS OTP/misuse, and preserves non-OTP notifications', async () => {
      resetConfigForTesting({
        SMTP_HOST: 'smtp.internal.secret',
        SMTP_PORT: 2525,
        SMTP_SECURE: false,
        SMTP_USER: 'mailer-secret-user',
        SMTP_PASSWORD: 'super-secret-smtp-password',
        SMTP_FROM_EMAIL: 'noreply@savelixclinic.com'
      });

      vi.spyOn(net, 'connect').mockImplementation((() => {
        const fakeSocket = new EventEmitter() as EventEmitter & {
          writable: boolean;
          write: () => void;
          end: () => void;
          destroy: () => void;
        };
        fakeSocket.writable = false;
        fakeSocket.write = vi.fn();
        fakeSocket.end = vi.fn();
        fakeSocket.destroy = vi.fn();
        queueMicrotask(() => {
          fakeSocket.emit('error', new Error('ECONNREFUSED banner=550-internal-host'));
        });
        return fakeSocket as unknown as net.Socket;
      }) as typeof net.connect);

      const smsOtpSpy = vi.spyOn(OtpDeliveryService, 'dispatchOtp');
      const smsNotifySpy = vi.spyOn(OtpDeliveryService, 'dispatchNotification');

      const res = await request(app)
        .post('/api/v1/auth/forgot-password/request-otp')
        .send({ email: TEST_USER.email });

      expect(res.status).toBe(502);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('EMAIL_DISPATCH_FAILED');
      expect(res.body.error.message).toBe('Unable to deliver verification email at this time. Please try again later.');

      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain('smtp.internal.secret');
      expect(serialized).not.toContain('2525');
      expect(serialized).not.toContain('550-internal-host');
      expect(serialized).not.toContain('mailer-secret-user');
      expect(serialized).not.toContain('super-secret-smtp-password');
      expect(serialized).not.toContain(TEST_USER.email);
      expect(serialized).not.toMatch(/\b\d{6}\b/);
      expect(smsOtpSpy).not.toHaveBeenCalled();
      expect(smsNotifySpy).not.toHaveBeenCalled();

      // Failed email dispatch must not leave an active un-dispatched OTP challenge or omit audit trail
      const orphanRes = await pool.query<{ is_verified: boolean }>(
        `SELECT is_verified FROM otp_challenges WHERE user_id = $1 AND purpose = 'password_reset'`,
        [TEST_USER.id]
      );
      expect(orphanRes.rows.every((row) => row.is_verified)).toBe(true);

      const failAudit = await pool.query<{ error_code: string | null }>(
        `SELECT error_code FROM audit_logs WHERE action = 'auth.password_reset_dispatch_failed' AND target_id = $1`,
        [TEST_USER.id]
      );
      expect(failAudit.rows.length).toBe(1);
      expect(failAudit.rows[0].error_code).toBe('EMAIL_DISPATCH_FAILED');

      // OTP dispatch via SMS stays permanently disabled
      await expect(OtpDeliveryService.dispatchOtp('+919876543210', '123456')).rejects.toMatchObject({
        statusCode: 403,
        code: 'SMS_OTP_DISABLED'
      });

      // Unrelated non-OTP notifications retain intended behavior
      await expect(
        OtpDeliveryService.dispatchNotification('+919876543210', 'Clinic daily shift reminder: morning handoff begins.')
      ).resolves.toBeUndefined();

      // Misusing dispatchNotification to send OTP/verification codes is blocked
      await expect(
        OtpDeliveryService.dispatchNotification('+919876543210', 'Your verification code is 654321')
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'SMS_OTP_DISABLED'
      });
      await expect(
        OtpDeliveryService.dispatchNotification('+919876543210', 'OTP: 999111 for password reset')
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'SMS_OTP_DISABLED'
      });
    });

    it('enforces CRIT-01 OTP purpose isolation, active/locked guards on verifyOtp & /auth/me, and normalized rate limits', async () => {
      vi.spyOn(EmailService, 'sendPasswordResetCode').mockImplementation(async (email) => mockEmailDispatch(email));

      // 1. Password-reset challenge cannot mint an admin session via /verify-otp
      const resetReq = await request(app)
        .post('/api/v1/auth/forgot-password/request-otp')
        .send({ email: TEST_USER.email });
      const resetChallenge = resetReq.body.data.challenge_token;

      await pool.query('UPDATE otp_challenges SET otp_hash = $1 WHERE challenge_token_hash = $2', [
        sha256('998877'),
        sha256(resetChallenge)
      ]);

      const crossUseRes = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challenge_token: resetChallenge, otp: '998877' });

      expect(crossUseRes.status).toBe(401);
      expect(crossUseRes.body.error.code).toBe('INVALID_CHALLENGE');
      expect(crossUseRes.headers['set-cookie']).toBeUndefined();

      // 2. admin_login OTP challenge rejects locked user without creating a session
      const loginChallenge = 'chg_locked_admin_login_test';
      await pool.query(
        `INSERT INTO otp_challenges (user_id, challenge_token_hash, otp_hash, purpose, expires_at, resend_available_at)
         VALUES ($1, $2, $3, 'admin_login', NOW() + INTERVAL '5 minutes', NOW() + INTERVAL '60 seconds')`,
        [TEST_USER.id, sha256(loginChallenge), sha256('123123')]
      );
      await pool.query(
        `UPDATE users SET locked_until = NOW() + INTERVAL '15 minutes' WHERE id = $1`,
        [TEST_USER.id]
      );

      const lockedVerifyRes = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challenge_token: loginChallenge, otp: '123123' });
      expect(lockedVerifyRes.status).toBe(423);
      expect(lockedVerifyRes.body.error.code).toBe('ACCOUNT_LOCKED');

      // 3. Existing session becomes invalid on /auth/me if user is locked
      const sessionToken = 'sess_locked_check_12345';
      await pool.query(
        `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '8 hours')`,
        [TEST_USER.id, sha256(sessionToken)]
      );
      const lockedMeRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', [`savelix_session=${sessionToken}`]);
      expect(lockedMeRes.status).toBe(401);

      // 4. Case-varied emails share the same passwordRecoveryRateLimiter bucket
      passwordRecoveryRateLimiter.reset();
      const variants = [TEST_USER.email, TEST_USER.email.toUpperCase(), `  ${TEST_USER.email}  `];
      for (const variant of variants) {
        const okRes = await request(app)
          .post('/api/v1/auth/forgot-password/request-otp')
          .send({ email: variant });
        expect(okRes.status).toBe(200);
      }
      const blockedVariant = await request(app)
        .post('/api/v1/auth/forgot-password/request-otp')
        .send({ email: 'DiReCtOr@SaVeLiXcLiNiC.CoM' });
      expect(blockedVariant.status).toBe(429);
      expect(blockedVariant.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    });
  });

  describe('6. CRIT-01 Authentication, OTP Security & Access Control Matrix', () => {
    it('authenticates valid admin_login OTP challenge via /verify-otp once, rejects invalid OTP and replay', async () => {
      const challengeToken = 'chg_valid_admin_login_01';
      const validOtp = '654321';

      await pool.query(
        `INSERT INTO otp_challenges (user_id, challenge_token_hash, otp_hash, purpose, expires_at, resend_available_at)
         VALUES ($1, $2, $3, 'admin_login', NOW() + INTERVAL '5 minutes', NOW() + INTERVAL '60 seconds')`,
        [TEST_USER.id, sha256(challengeToken), sha256(validOtp)]
      );

      // Invalid OTP is rejected without creating a session
      const badOtpRes = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challenge_token: challengeToken, otp: '000000' });
      expect(badOtpRes.status).toBe(401);
      expect(badOtpRes.body.error.code).toBe('INVALID_OTP');
      expect(badOtpRes.headers['set-cookie']).toBeUndefined();

      const preSessionCount = await pool.query<{ cnt: string }>(
        'SELECT COUNT(*)::text AS cnt FROM user_sessions WHERE user_id = $1',
        [TEST_USER.id]
      );
      expect(Number(preSessionCount.rows[0].cnt)).toBe(0);

      // Valid OTP succeeds and creates an authenticated session
      const okRes = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challenge_token: challengeToken, otp: validOtp });
      expect(okRes.status).toBe(200);
      expect(okRes.body.success).toBe(true);
      expect(okRes.body.data.user.email).toBe(TEST_USER.email);
      expect(okRes.body.data.csrf_token).toMatch(/^csrf_/);
      expect(okRes.headers['set-cookie']).toBeDefined();

      const postChallenge = await pool.query<{ is_verified: boolean; verified_at: Date | null }>(
        'SELECT is_verified, verified_at FROM otp_challenges WHERE challenge_token_hash = $1',
        [sha256(challengeToken)]
      );
      expect(postChallenge.rows[0].is_verified).toBe(true);
      expect(postChallenge.rows[0].verified_at).not.toBeNull();

      // Replay of the consumed challenge must fail
      const replayRes = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challenge_token: challengeToken, otp: validOtp });
      expect(replayRes.status).toBe(401);
      expect(replayRes.body.error.code).toBe('INVALID_CHALLENGE');
      expect(replayRes.headers['set-cookie']).toBeUndefined();
    });

    it('rejects expired OTP challenges (HTTP 410) across verify-otp, resend-otp, forgot-password/reset, and change-password', async () => {
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: TEST_USER.password });
      const cookies = loginRes.headers['set-cookie'] as unknown as string[];
      const csrfToken = loginRes.body.data.csrf_token;

      const cases: Array<{
        purpose: 'admin_login' | 'password_reset' | 'change_password';
        token: string;
        otp: string;
      }> = [
        { purpose: 'admin_login', token: 'chg_exp_admin_login', otp: '111111' },
        { purpose: 'password_reset', token: 'chg_exp_password_reset', otp: '222222' },
        { purpose: 'change_password', token: 'chg_exp_change_password', otp: '333333' }
      ];

      for (const c of cases) {
        await pool.query(
          `INSERT INTO otp_challenges (user_id, challenge_token_hash, otp_hash, purpose, expires_at, resend_available_at)
           VALUES ($1, $2, $3, $4, NOW() - INTERVAL '1 minute', NOW() - INTERVAL '2 minutes')`,
          [TEST_USER.id, sha256(c.token), sha256(c.otp), c.purpose]
        );
      }

      // Expired admin_login -> /verify-otp
      const expVerify = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challenge_token: 'chg_exp_admin_login', otp: '111111' });
      expect(expVerify.status).toBe(410);
      expect(expVerify.body.error.code).toBe('CHALLENGE_EXPIRED');
      expect(expVerify.headers['set-cookie']).toBeUndefined();

      // Expired password_reset -> /forgot-password/reset
      const expReset = await request(app)
        .post('/api/v1/auth/forgot-password/reset')
        .send({
          challenge_token: 'chg_exp_password_reset',
          otp: '222222',
          new_password: 'ExpiredResetAttempt2026!'
        });
      expect(expReset.status).toBe(410);
      expect(expReset.body.error.code).toBe('CHALLENGE_EXPIRED');

      // Expired change_password -> /change-password
      const expChange = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrfToken)
        .send({
          current_password: TEST_USER.password,
          new_password: 'ExpiredChangeAttempt2026!',
          challenge_token: 'chg_exp_change_password',
          otp: '333333'
        });
      expect(expChange.status).toBe(410);
      expect(expChange.body.error.code).toBe('CHALLENGE_EXPIRED');

      // Expired challenge cannot be resent
      await pool.query(
        `INSERT INTO otp_challenges (user_id, challenge_token_hash, otp_hash, purpose, expires_at, resend_available_at)
         VALUES ($1, $2, $3, 'password_reset', NOW() - INTERVAL '1 minute', NOW() - INTERVAL '2 minutes')`,
        [TEST_USER.id, sha256('chg_exp_resend'), sha256('444444')]
      );
      const expResend = await request(app)
        .post('/api/v1/auth/resend-otp')
        .send({ challenge_token: 'chg_exp_resend' });
      expect(expResend.status).toBe(410);
      expect(expResend.body.error.code).toBe('CHALLENGE_EXPIRED');
    });

    it('enforces full 3-way OTP purpose isolation and ensures password reset creates no admin session', async () => {
      vi.spyOn(EmailService, 'sendPasswordResetConfirmation').mockResolvedValue(undefined);

      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: TEST_USER.password });
      const cookies = loginRes.headers['set-cookie'] as unknown as string[];
      const csrfToken = loginRes.body.data.csrf_token;

      const loginChallenge = 'chg_iso_admin_login';
      const resetChallenge = 'chg_iso_password_reset';
      const changeChallenge = 'chg_iso_change_password';
      const otpCode = '778899';

      for (const [token, purpose] of [
        [loginChallenge, 'admin_login'],
        [resetChallenge, 'password_reset'],
        [changeChallenge, 'change_password']
      ] as const) {
        await pool.query(
          `INSERT INTO otp_challenges (user_id, challenge_token_hash, otp_hash, purpose, expires_at, resend_available_at)
           VALUES ($1, $2, $3, $4, NOW() + INTERVAL '5 minutes', NOW() + INTERVAL '60 seconds')`,
          [TEST_USER.id, sha256(token), sha256(otpCode), purpose]
        );
      }

      // Clear all sessions first so we can verify zero sessions created by cross-use or password reset
      await pool.query('DELETE FROM user_sessions WHERE user_id = $1', [TEST_USER.id]);

      // change_password OTP and password_reset OTP CANNOT be used on /verify-otp
      for (const wrongLoginToken of [changeChallenge, resetChallenge]) {
        const res = await request(app)
          .post('/api/v1/auth/verify-otp')
          .send({ challenge_token: wrongLoginToken, otp: otpCode });
        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('INVALID_CHALLENGE');
        expect(res.headers['set-cookie']).toBeUndefined();
      }

      // admin_login OTP and change_password OTP CANNOT be used on /forgot-password/reset
      for (const wrongResetToken of [loginChallenge, changeChallenge]) {
        const res = await request(app)
          .post('/api/v1/auth/forgot-password/reset')
          .send({
            challenge_token: wrongResetToken,
            otp: otpCode,
            new_password: 'CrossPurposeReset2026!'
          });
        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('INVALID_CHALLENGE');
      }

      // Restore a session for /change-password endpoint auth, then verify admin_login & password_reset CANNOT be used on /change-password
      const reLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: TEST_USER.password });
      const authCookies = reLogin.headers['set-cookie'] as unknown as string[];
      const authCsrf = reLogin.body.data.csrf_token;

      for (const wrongChangeToken of [loginChallenge, resetChallenge]) {
        const res = await request(app)
          .post('/api/v1/auth/change-password')
          .set('Cookie', authCookies)
          .set('X-CSRF-Token', authCsrf)
          .send({
            current_password: TEST_USER.password,
            new_password: 'CrossPurposeChange2026!',
            challenge_token: wrongChangeToken,
            otp: otpCode
          });
        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('INVALID_CHALLENGE');
      }

      // Completing password_reset with its own valid challenge revokes sessions and MUST NOT create a new session
      const resetOk = await request(app)
        .post('/api/v1/auth/forgot-password/reset')
        .send({
          challenge_token: resetChallenge,
          otp: otpCode,
          new_password: 'LegitimateResetPassword2026!'
        });
      expect(resetOk.status).toBe(200);
      expect(resetOk.headers['set-cookie']).toBeUndefined();

      const activeSessions = await pool.query<{ cnt: string }>(
        'SELECT COUNT(*)::text AS cnt FROM user_sessions WHERE user_id = $1 AND is_revoked = FALSE',
        [TEST_USER.id]
      );
      expect(Number(activeSessions.rows[0].cnt)).toBe(0);
      void cookies;
      void csrfToken;
    });

    it('enforces maximum OTP attempts and preserves cumulative attempts across resends', async () => {
      const challengeToken = 'chg_max_attempts_login';
      const validOtp = '314159';
      await pool.query(
        `INSERT INTO otp_challenges (user_id, challenge_token_hash, otp_hash, purpose, max_attempts, expires_at, resend_available_at)
         VALUES ($1, $2, $3, 'admin_login', 3, NOW() + INTERVAL '5 minutes', NOW() - INTERVAL '5 seconds')`,
        [TEST_USER.id, sha256(challengeToken), sha256(validOtp)]
      );

      // 2 wrong attempts -> attempts = 2
      for (const expectedRemaining of [2, 1]) {
        const badRes = await request(app)
          .post('/api/v1/auth/verify-otp')
          .send({ challenge_token: challengeToken, otp: '000000' });
        expect(badRes.status).toBe(401);
        expect(badRes.body.error.code).toBe('INVALID_OTP');
        expect(badRes.body.error.details.remaining_attempts).toBe(expectedRemaining);
      }

      // Resend OTP must NOT reset attempts (stays 2)
      const sendLoginSpy = vi.spyOn(EmailService, 'sendLoginOtpCode').mockImplementation(async (email) => mockEmailDispatch(email));
      const resendRes = await request(app)
        .post('/api/v1/auth/resend-otp')
        .send({ challenge_token: challengeToken });
      expect(resendRes.status).toBe(200);
      expect(sendLoginSpy).toHaveBeenCalledTimes(1);

      const resentOtp = sendLoginSpy.mock.calls[0][1];
      const midDb = await pool.query<{ attempts: number; is_verified: boolean }>(
        'SELECT attempts, is_verified FROM otp_challenges WHERE challenge_token_hash = $1',
        [sha256(challengeToken)]
      );
      expect(midDb.rows[0].attempts).toBe(2);
      expect(midDb.rows[0].is_verified).toBe(false);

      // 3rd cumulative wrong attempt burns the challenge
      const thirdBad = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challenge_token: challengeToken, otp: '999999' });
      expect(thirdBad.status).toBe(401);
      expect(thirdBad.body.error.code).toBe('INVALID_OTP');
      expect(thirdBad.body.error.details.remaining_attempts).toBe(0);

      const burnedDb = await pool.query<{ attempts: number; is_verified: boolean }>(
        'SELECT attempts, is_verified FROM otp_challenges WHERE challenge_token_hash = $1',
        [sha256(challengeToken)]
      );
      expect(burnedDb.rows[0].attempts).toBe(3);
      expect(burnedDb.rows[0].is_verified).toBe(true);

      // 4th attempt even with the newly resent valid OTP is rejected and creates no session
      const blockedAfterMax = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challenge_token: challengeToken, otp: resentOtp });
      expect(blockedAfterMax.status).toBe(401);
      expect(blockedAfterMax.body.error.code).toBe('INVALID_CHALLENGE');
      expect(blockedAfterMax.headers['set-cookie']).toBeUndefined();

      // Explicit check on attempts >= max_attempts guard (HTTP 400 MAX_ATTEMPTS_EXCEEDED)
      const exhaustedToken = 'chg_pre_exhausted_reset';
      await pool.query(
        `INSERT INTO otp_challenges (user_id, challenge_token_hash, otp_hash, purpose, attempts, max_attempts, expires_at, resend_available_at)
         VALUES ($1, $2, $3, 'password_reset', 3, 3, NOW() + INTERVAL '5 minutes', NOW() - INTERVAL '5 seconds')`,
        [TEST_USER.id, sha256(exhaustedToken), sha256('888777')]
      );
      const exhaustedRes = await request(app)
        .post('/api/v1/auth/forgot-password/reset')
        .send({
          challenge_token: exhaustedToken,
          otp: '888777',
          new_password: 'ExhaustedAttemptPassword2026!'
        });
      expect(exhaustedRes.status).toBe(400);
      expect(exhaustedRes.body.error.code).toBe('MAX_ATTEMPTS_EXCEEDED');
    });

    it('enforces OTP resend cooldown, otpResendRateLimiter, and otpVerifyRateLimiter', async () => {
      vi.spyOn(EmailService, 'sendPasswordResetCode').mockImplementation(async (email) => mockEmailDispatch(email));

      const reqRes = await request(app)
        .post('/api/v1/auth/forgot-password/request-otp')
        .send({ email: TEST_USER.email });
      const challengeToken = reqRes.body.data.challenge_token;

      // First resend hits 60s cooldown (429 RESEND_COOLDOWN_ACTIVE)
      const cooldownRes = await request(app)
        .post('/api/v1/auth/resend-otp')
        .send({ challenge_token: challengeToken });
      expect(cooldownRes.status).toBe(429);
      expect(cooldownRes.body.error.code).toBe('RESEND_COOLDOWN_ACTIVE');

      // Exceed otpResendRateLimiter (max: 5 per 15 min) -> 6th request gets RATE_LIMIT_EXCEEDED
      for (let i = 0; i < 4; i++) {
        const res = await request(app)
          .post('/api/v1/auth/resend-otp')
          .send({ challenge_token: challengeToken });
        expect(res.status).toBe(429);
      }
      const resendRateLimited = await request(app)
        .post('/api/v1/auth/resend-otp')
        .send({ challenge_token: challengeToken });
      expect(resendRateLimited.status).toBe(429);
      expect(resendRateLimited.body.error.code).toBe('RATE_LIMIT_EXCEEDED');

      // Exceed otpVerifyRateLimiter (max: 10 per 15 min) -> 11th request gets RATE_LIMIT_EXCEEDED
      const verifyToken = 'chg_rate_limit_verify';
      for (let i = 0; i < 10; i++) {
        const res = await request(app)
          .post('/api/v1/auth/verify-otp')
          .send({ challenge_token: verifyToken, otp: '000000' });
        expect(res.status).toBe(401);
      }
      const verifyRateLimited = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challenge_token: verifyToken, otp: '000000' });
      expect(verifyRateLimited.status).toBe(429);
      expect(verifyRateLimited.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    });

    it('rejects inactive accounts (is_active = FALSE) and locked accounts across login, verify-otp, resend-otp, reset, and /auth/me', async () => {
      const loginChallenge = 'chg_status_guard_login';
      const resetChallenge = 'chg_status_guard_reset';
      const sessionToken = 'sess_status_guard_12345';

      await pool.query(
        `INSERT INTO otp_challenges (user_id, challenge_token_hash, otp_hash, purpose, expires_at, resend_available_at)
         VALUES
           ($1, $2, $3, 'admin_login', NOW() + INTERVAL '5 minutes', NOW() - INTERVAL '5 seconds'),
           ($1, $4, $3, 'password_reset', NOW() + INTERVAL '5 minutes', NOW() - INTERVAL '5 seconds')`,
        [TEST_USER.id, sha256(loginChallenge), sha256('456456'), sha256(resetChallenge)]
      );
      await pool.query(
        `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '8 hours')`,
        [TEST_USER.id, sha256(sessionToken)]
      );

      // 1. Account locked -> rejects login, verify-otp, resend-otp, /auth/me
      await pool.query(
        `UPDATE users SET locked_until = NOW() + INTERVAL '15 minutes' WHERE id = $1`,
        [TEST_USER.id]
      );

      const lockedLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: TEST_USER.password });
      expect(lockedLogin.status).toBe(423);
      expect(lockedLogin.body.error.code).toBe('ACCOUNT_LOCKED');

      const lockedVerify = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challenge_token: loginChallenge, otp: '456456' });
      expect(lockedVerify.status).toBe(423);
      expect(lockedVerify.body.error.code).toBe('ACCOUNT_LOCKED');
      expect(lockedVerify.headers['set-cookie']).toBeUndefined();

      const lockedResend = await request(app)
        .post('/api/v1/auth/resend-otp')
        .send({ challenge_token: loginChallenge });
      expect(lockedResend.status).toBe(423);
      expect(lockedResend.body.error.code).toBe('ACCOUNT_LOCKED');

      const lockedMe = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', [`savelix_session=${sessionToken}`]);
      expect(lockedMe.status).toBe(401);

      // 2. Account inactive -> rejects login, verify-otp, resend-otp, forgot-password/reset, /auth/me
      await pool.query(
        `UPDATE users SET locked_until = NULL, is_active = FALSE WHERE id = $1`,
        [TEST_USER.id]
      );
      loginRateLimiter.reset();

      const inactiveLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: TEST_USER.password });
      expect(inactiveLogin.status).toBe(401);
      expect(inactiveLogin.body.error.code).toBe('INVALID_CREDENTIALS');

      const inactiveVerify = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challenge_token: loginChallenge, otp: '456456' });
      expect(inactiveVerify.status).toBe(401);
      expect(inactiveVerify.body.error.code).toBe('INVALID_CHALLENGE');
      expect(inactiveVerify.headers['set-cookie']).toBeUndefined();

      const inactiveResend = await request(app)
        .post('/api/v1/auth/resend-otp')
        .send({ challenge_token: loginChallenge });
      expect(inactiveResend.status).toBe(401);
      expect(inactiveResend.body.error.code).toBe('INVALID_CHALLENGE');

      const inactiveReset = await request(app)
        .post('/api/v1/auth/forgot-password/reset')
        .send({
          challenge_token: resetChallenge,
          otp: '456456',
          new_password: 'InactiveUserReset2026!'
        });
      expect(inactiveReset.status).toBe(401);
      expect(inactiveReset.body.error.code).toBe('INVALID_CHALLENGE');

      const inactiveMe = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', [`savelix_session=${sessionToken}`]);
      expect(inactiveMe.status).toBe(401);
    });
  });

  describe('7. Password Recovery 30-Minute Lockout, Two-Step OTP Verification & Safeguards', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('verifies recovery OTP via /forgot-password/verify-otp before reset, preserves generic response, and enforces one-time use & purpose isolation', async () => {
      const sendResetSpy = vi.spyOn(EmailService, 'sendPasswordResetCode').mockImplementation(async (email) => mockEmailDispatch(email));
      vi.spyOn(EmailService, 'sendPasswordResetConfirmation').mockResolvedValue(undefined);

      // Existing account and non-existent account both return the same generic success message
      const activeReq = await request(app)
        .post('/api/v1/auth/forgot-password/request-otp')
        .send({ email: TEST_USER.email });
      const unknownReq = await request(app)
        .post('/api/v1/auth/forgot-password/request-otp')
        .send({ email: 'missing.user@example.com' });

      expect(activeReq.status).toBe(200);
      expect(unknownReq.status).toBe(200);
      expect(activeReq.body.data.message).toBe(unknownReq.body.data.message);
      expect(activeReq.body.data.message).toBe(
        'If an active account exists for this email, a verification code has been sent.'
      );
      expect(sendResetSpy).toHaveBeenCalledTimes(1);

      const challengeToken = activeReq.body.data.challenge_token;
      const issuedOtp = sendResetSpy.mock.calls[0][1];

      // Purpose isolation: password_reset challenge cannot be verified on /verify-otp (admin_login)
      const crossLoginVerify = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challenge_token: challengeToken, otp: issuedOtp });
      expect(crossLoginVerify.status).toBe(401);
      expect(crossLoginVerify.body.error.code).toBe('INVALID_CHALLENGE');

      // Pre-verify OTP via password-reset verification endpoint (creates no session cookie)
      const verifyResetOtpRes = await request(app)
        .post('/api/v1/auth/forgot-password/verify-otp')
        .send({ challenge_token: challengeToken, otp: issuedOtp });
      expect(verifyResetOtpRes.status).toBe(200);
      expect(verifyResetOtpRes.body.data.verified).toBe(true);
      expect(verifyResetOtpRes.headers['set-cookie']).toBeUndefined();

      // Cannot re-verify or resend an already verified password-reset challenge
      const secondVerifyRes = await request(app)
        .post('/api/v1/auth/forgot-password/verify-otp')
        .send({ challenge_token: challengeToken, otp: issuedOtp });
      expect(secondVerifyRes.status).toBe(401);

      // Complete password reset using verified challenge
      const newPassword = 'VerifiedStepPassword2026!';
      const resetRes = await request(app)
        .post('/api/v1/auth/forgot-password/reset')
        .send({
          challenge_token: challengeToken,
          otp: issuedOtp,
          new_password: newPassword
        });
      expect(resetRes.status).toBe(200);

      // Replay of completed challenge is blocked
      const replayRes = await request(app)
        .post('/api/v1/auth/forgot-password/reset')
        .send({
          challenge_token: challengeToken,
          otp: issuedOtp,
          new_password: 'AnotherPassword2026!'
        });
      expect(replayRes.status).toBe(401);
    });

    it('locks password recovery for 30 minutes after 3 failed OTP attempts, prevents resend reset/bypass, leaves login & change-password unaffected, and unlocks after 30 minutes', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });

      const sendResetSpy = vi.spyOn(EmailService, 'sendPasswordResetCode').mockImplementation(async (email) => mockEmailDispatch(email));
      vi.spyOn(EmailService, 'sendChangePasswordCode').mockImplementation(async (email) => mockEmailDispatch(email));
      vi.spyOn(EmailService, 'sendPasswordResetConfirmation').mockResolvedValue(undefined);

      const reqRes = await request(app)
        .post('/api/v1/auth/forgot-password/request-otp')
        .send({ email: TEST_USER.email });
      expect(reqRes.status).toBe(200);
      const challengeToken = reqRes.body.data.challenge_token;

      // 1st wrong OTP -> invalid OTP without lockout (remaining_attempts = 2)
      const bad1 = await request(app)
        .post('/api/v1/auth/forgot-password/verify-otp')
        .send({ challenge_token: challengeToken, otp: '111111' });
      expect(bad1.status).toBe(401);
      expect(bad1.body.error.code).toBe('INVALID_OTP');
      expect(bad1.body.error.details.remaining_attempts).toBe(2);

      // 2nd wrong OTP -> invalid OTP without lockout (remaining_attempts = 1)
      const bad2 = await request(app)
        .post('/api/v1/auth/forgot-password/verify-otp')
        .send({ challenge_token: challengeToken, otp: '222222' });
      expect(bad2.status).toBe(401);
      expect(bad2.body.error.code).toBe('INVALID_OTP');
      expect(bad2.body.error.details.remaining_attempts).toBe(1);

      // Advance past resend cooldown (65s) and resend OTP: attempts must NOT reset
      vi.advanceTimersByTime(65 * 1000);
      const resendRes = await request(app)
        .post('/api/v1/auth/resend-otp')
        .send({ challenge_token: challengeToken });
      expect(resendRes.status).toBe(200);
      const resentOtp = sendResetSpy.mock.calls[1][1];

      const midDb = await pool.query<{ attempts: number }>(
        'SELECT attempts FROM otp_challenges WHERE challenge_token_hash = $1',
        [sha256(challengeToken)]
      );
      expect(midDb.rows[0].attempts).toBe(2);

      // 3rd wrong OTP attempt triggers 30-minute password recovery lockout (not 1 hour)
      const bad3 = await request(app)
        .post('/api/v1/auth/forgot-password/verify-otp')
        .send({ challenge_token: challengeToken, otp: '333333' });
      expect(bad3.status).toBe(423);
      expect(bad3.body.error.code).toBe('RECOVERY_LOCKED');
      expect(bad3.body.error.message).toContain('30 minutes');
      expect(bad3.body.error.message).not.toContain('1 hour');

      // Even submitting the previously valid resent OTP is blocked while locked
      const verifyWhileLocked = await request(app)
        .post('/api/v1/auth/forgot-password/verify-otp')
        .send({ challenge_token: challengeToken, otp: resentOtp });
      expect(verifyWhileLocked.status).toBe(423);
      expect(verifyWhileLocked.body.error.code).toBe('RECOVERY_LOCKED');
      expect(verifyWhileLocked.body.error.message).toContain('30 minutes');

      const resetWhileLocked = await request(app)
        .post('/api/v1/auth/forgot-password/reset')
        .send({
          challenge_token: challengeToken,
          otp: resentOtp,
          new_password: 'LockedResetAttempt2026!'
        });
      expect(resetWhileLocked.status).toBe(423);
      expect(resetWhileLocked.body.error.code).toBe('RECOVERY_LOCKED');

      const resendWhileLocked = await request(app)
        .post('/api/v1/auth/resend-otp')
        .send({ challenge_token: challengeToken });
      expect(resendWhileLocked.status).toBe(423);
      expect(resendWhileLocked.body.error.code).toBe('RECOVERY_LOCKED');

      // New request-otp in a fresh session/request is also blocked during lockout (no extra email sent)
      const requestWhileLocked = await request(app)
        .post('/api/v1/auth/forgot-password/request-otp')
        .send({ email: TEST_USER.email });
      expect(requestWhileLocked.status).toBe(423);
      expect(requestWhileLocked.body.error.code).toBe('RECOVERY_LOCKED');
      expect(requestWhileLocked.body.error.message).toContain('30 minutes');
      expect(sendResetSpy).toHaveBeenCalledTimes(2);

      // Unrelated normal login & change-password flows remain completely unaffected
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: TEST_USER.password });
      expect(loginRes.status).toBe(200);
      const cookies = loginRes.headers['set-cookie'];
      const csrfToken = loginRes.body.data.csrf_token;

      const chgReq = await request(app)
        .post('/api/v1/auth/change-password/request-otp')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrfToken);
      expect(chgReq.status).toBe(200);

      // Still locked at 29 minutes
      vi.advanceTimersByTime(29 * 60 * 1000);
      const lockedAt29 = await request(app)
        .post('/api/v1/auth/forgot-password/request-otp')
        .send({ email: TEST_USER.email });
      expect(lockedAt29.status).toBe(423);
      expect(lockedAt29.body.error.code).toBe('RECOVERY_LOCKED');

      // After 30 minutes have passed, recovery is allowed again
      vi.advanceTimersByTime(2 * 60 * 1000);
      const unlockedReq = await request(app)
        .post('/api/v1/auth/forgot-password/request-otp')
        .send({ email: TEST_USER.email });
      expect(unlockedReq.status).toBe(200);
      const freshToken = unlockedReq.body.data.challenge_token;
      const freshOtp = sendResetSpy.mock.calls[2][1];

      const freshVerify = await request(app)
        .post('/api/v1/auth/forgot-password/verify-otp')
        .send({ challenge_token: freshToken, otp: freshOtp });
      expect(freshVerify.status).toBe(200);
      expect(freshVerify.body.data.verified).toBe(true);
    });
  });
});
