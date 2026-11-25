import { Router } from 'express';
import { AuthController } from '../controllers/AuthController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { enforceCsrf } from '../middleware/csrf.js';
import {
  loginRateLimiter,
  recoveryRateLimiter,
  passwordRecoveryRateLimiter,
  otpVerifyRateLimiter,
  otpResendRateLimiter,
  changePasswordRateLimiter
} from '../middleware/rateLimiter.js';

export const authRouter = Router();

authRouter.post('/login', loginRateLimiter, AuthController.login);
authRouter.post('/verify-otp', otpVerifyRateLimiter, AuthController.verifyOtp);
authRouter.post('/resend-otp', otpResendRateLimiter, AuthController.resendOtp);
authRouter.post('/recovery-login', recoveryRateLimiter, AuthController.recoveryLogin);
authRouter.post('/logout', requireAuth, enforceCsrf, AuthController.logout);
authRouter.get('/me', requireAuth, AuthController.me);

// Session Management (Authenticated)
authRouter.get('/sessions', requireAuth, AuthController.listSessions);
authRouter.delete('/sessions/:id', requireAuth, enforceCsrf, AuthController.revokeSession);

// Change Password (Authenticated + OTP mandatory)
authRouter.post('/change-password/request-otp', requireAuth, enforceCsrf, changePasswordRateLimiter, AuthController.requestChangePasswordOtp);
authRouter.post('/change-password', requireAuth, enforceCsrf, changePasswordRateLimiter, AuthController.changePassword);

// Forgot Password (Unauthenticated + OTP mandatory)
authRouter.post('/forgot-password/request-otp', passwordRecoveryRateLimiter, AuthController.requestPasswordResetOtp);
authRouter.post('/forgot-password/verify-otp', otpVerifyRateLimiter, AuthController.verifyPasswordResetOtp);
authRouter.post('/forgot-password/reset', otpVerifyRateLimiter, AuthController.resetPasswordWithOtp);
