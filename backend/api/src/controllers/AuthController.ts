import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  LoginRequestSchema,
  VerifyOtpRequestSchema,
  ResendOtpRequestSchema,
  RecoveryLoginRequestSchema,
  ChangePasswordRequestSchema,
  RequestPasswordResetSchema,
  ResetPasswordWithOtpSchema
} from '@savelix/shared-types';
import { AuthService } from '../services/AuthService.js';
import { getConfig } from '../config/env.js';
import { setCsrfHeader } from '../middleware/csrf.js';
import { ValidationError, UnauthorizedError } from '../errors/AppError.js';

export class AuthController {
  public static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = LoginRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Validation error', parsed.error.format());
      }

      const { email, password } = parsed.data;
      const { user, sessionToken, csrfToken, sessionExpiresAt } = await AuthService.login(
        email,
        password,
        req.ip,
        req.get('user-agent')
      );

      const config = getConfig();
      res.cookie('savelix_session', sessionToken, {
        path: '/api/v1',
        httpOnly: true,
        secure: config.COOKIE_SECURE,
        sameSite: config.COOKIE_SAME_SITE,
        maxAge: config.SESSION_MAX_AGE_SECONDS * 1000
      });

      res.setHeader('X-CSRF-Token', csrfToken);

      res.status(200).json({
        success: true,
        data: {
          user: {
            id: user.id,
            full_name: user.fullName,
            email: user.email,
            role: user.role
          },
          csrf_token: csrfToken,
          session_expires_at: sessionExpiresAt
        }
      });
    } catch (error) {
      next(error);
    }
  }

  public static async requestChangePasswordOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required.', 'UNAUTHORIZED');
      }

      const result = await AuthService.requestChangePasswordOtp(
        req.user.id,
        req.ip,
        req.get('user-agent')
      );

      res.status(200).json({
        success: true,
        data: {
          challenge_token: result.challenge_token,
          message: `Verification code dispatched to registered email address ${result.email_hint}.`,
          email_hint: result.email_hint,
          expires_in_seconds: result.expires_in_seconds,
          resend_available_in_seconds: result.resend_available_in_seconds
        }
      });
    } catch (error) {
      next(error);
    }
  }

  public static async changePassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user || !req.sessionToken) {
        throw new UnauthorizedError('Authentication required.', 'UNAUTHORIZED');
      }

      const parsed = ChangePasswordRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Validation error', parsed.error.format());
      }

      const { current_password, new_password, challenge_token, otp } = parsed.data;
      const result = await AuthService.changePassword(
        req.user.id,
        current_password,
        new_password,
        challenge_token,
        otp,
        req.sessionToken,
        req.ip,
        req.get('user-agent')
      );

      res.status(200).json({
        success: true,
        message: result.message
      });
    } catch (error) {
      next(error);
    }
  }

  public static async requestPasswordResetOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = RequestPasswordResetSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Validation error', parsed.error.format());
      }

      const { email } = parsed.data;
      const result = await AuthService.requestPasswordResetOtp(
        email,
        req.ip,
        req.get('user-agent')
      );

      res.status(200).json({
        success: true,
        data: {
          challenge_token: result.challenge_token,
          message: 'If an active account exists for this email, a verification code has been sent.',
          email_hint: result.email_hint,
          expires_in_seconds: result.expires_in_seconds,
          resend_available_in_seconds: result.resend_available_in_seconds
        }
      });
    } catch (error) {
      next(error);
    }
  }

  public static async verifyPasswordResetOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = VerifyOtpRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Validation error', parsed.error.format());
      }

      const { challenge_token, otp } = parsed.data;
      const result = await AuthService.verifyPasswordResetOtp(
        challenge_token,
        otp,
        req.ip,
        req.get('user-agent')
      );

      res.status(200).json({
        success: true,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  public static async resetPasswordWithOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = ResetPasswordWithOtpSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Validation error', parsed.error.format());
      }

      const { challenge_token, otp, new_password } = parsed.data;
      const result = await AuthService.resetPasswordWithOtp(
        challenge_token,
        otp,
        new_password,
        req.ip,
        req.get('user-agent')
      );

      res.status(200).json({
        success: true,
        message: result.message
      });
    } catch (error) {
      next(error);
    }
  }

  public static async verifyOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = VerifyOtpRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Validation error', parsed.error.format());
      }

      const { challenge_token, otp } = parsed.data;
      const { user, sessionToken, csrfToken } = await AuthService.verifyOtp(
        challenge_token,
        otp,
        req.ip,
        req.get('user-agent')
      );

      const config = getConfig();
      res.cookie('savelix_session', sessionToken, {
        path: '/api/v1',
        httpOnly: true,
        secure: config.COOKIE_SECURE,
        sameSite: config.COOKIE_SAME_SITE,
        maxAge: config.SESSION_MAX_AGE_SECONDS * 1000
      });

      res.setHeader('X-CSRF-Token', csrfToken);

      const sessionExpiresAt = new Date(Date.now() + config.SESSION_MAX_AGE_SECONDS * 1000).toISOString();

      res.status(200).json({
        success: true,
        data: {
          user: {
            id: user.id,
            full_name: user.fullName,
            email: user.email,
            role: user.role
          },
          csrf_token: csrfToken,
          session_expires_at: sessionExpiresAt
        }
      });
    } catch (error) {
      next(error);
    }
  }

  public static async resendOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = ResendOtpRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Validation error', parsed.error.format());
      }

      const { challenge_token } = parsed.data;
      const result = await AuthService.resendOtp(challenge_token, req.ip, req.get('user-agent'));

      res.status(200).json({
        success: true,
        data: {
          challenge_token: result.challenge_token,
          message: `A fresh 6-digit OTP has been dispatched to registered email address ${result.email_hint}.`,
          email_hint: result.email_hint,
          expires_in_seconds: result.expires_in_seconds,
          resend_available_in_seconds: result.resend_available_in_seconds
        }
      });
    } catch (error) {
      next(error);
    }
  }

  public static async recoveryLogin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = RecoveryLoginRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Validation error', parsed.error.format());
      }

      const { email, password, recovery_code } = parsed.data;
      const { user, sessionToken, csrfToken, remaining_recovery_codes } = await AuthService.recoveryLogin(
        email,
        password,
        recovery_code,
        req.ip,
        req.get('user-agent')
      );

      const config = getConfig();
      res.cookie('savelix_session', sessionToken, {
        path: '/api/v1',
        httpOnly: true,
        secure: config.COOKIE_SECURE,
        sameSite: config.COOKIE_SAME_SITE,
        maxAge: config.SESSION_MAX_AGE_SECONDS * 1000
      });

      res.setHeader('X-CSRF-Token', csrfToken);

      const sessionExpiresAt = new Date(Date.now() + config.SESSION_MAX_AGE_SECONDS * 1000).toISOString();

      res.status(200).json({
        success: true,
        data: {
          user: {
            id: user.id,
            full_name: user.fullName,
            email: user.email,
            role: user.role
          },
          csrf_token: csrfToken,
          notice: `EMERGENCY ACCESS GRANTED. Recovery code consumed. ${remaining_recovery_codes} valid recovery codes remaining in safe.`,
          remaining_recovery_codes,
          session_expires_at: sessionExpiresAt
        }
      });
    } catch (error) {
      next(error);
    }
  }

  public static async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const sessionToken = req.sessionToken || req.cookies?.savelix_session;
      if (sessionToken) {
        await AuthService.logout(sessionToken);
      }

      res.clearCookie('savelix_session', { path: '/api/v1' });
      res.status(200).json({
        success: true,
        message: 'Logged out successfully.'
      });
    } catch (error) {
      next(error);
    }
  }

  public static async me(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = req.user!;
      const sessionToken = req.sessionToken!;
      const csrfToken = setCsrfHeader(res, sessionToken);

      res.status(200).json({
        success: true,
        data: {
          user: {
            id: user.id,
            full_name: user.fullName,
            email: user.email,
            role: user.role,
            phone_e164: user.phoneE164.replace(/(\+\d{2})(\d{4,6})(\d{4})/, '$1••••••$3')
          },
          csrf_token: csrfToken
        }
      });
    } catch (error) {
      next(error);
    }
  }

  public static async listSessions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required.', 'UNAUTHORIZED');
      }

      const sessions = await AuthService.getUserSessions(req.user.id, req.sessionToken);

      res.status(200).json({
        success: true,
        data: { sessions }
      });
    } catch (error) {
      next(error);
    }
  }

  public static async revokeSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required.', 'UNAUTHORIZED');
      }

      const sessionId = req.params.id as string;
      const revoked = await AuthService.revokeSession(req.user.id, sessionId);

      res.status(200).json({
        success: true,
        data: { revoked, message: revoked ? 'Session successfully terminated.' : 'Session already revoked or not found.' }
      });
    } catch (error) {
      next(error);
    }
  }
}

