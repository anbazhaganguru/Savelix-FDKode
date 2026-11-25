import type { Request, Response, NextFunction } from 'express';
import { TooManyRequestsError } from '../errors/AppError.js';
import { getClientIp, normalizeIp } from '../utils/clientIp.js';

export { normalizeIp, getClientIp };

export interface RateLimitRecord {
  count: number;
  resetAt: number;
}

export interface RateLimiterMiddleware {
  (req: Request, res: Response, next: NextFunction): void;
  reset: () => void;
  getRecord?: (key: string) => RateLimitRecord | undefined;
}

export function createRateLimiter(options: {
  windowMs: number | (() => number);
  max: number | (() => number);
  message?: string;
  keyGenerator?: (req: Request) => string;
  skipFailedRequests?: boolean;
}): RateLimiterMiddleware {
  const store = new Map<string, RateLimitRecord>();

  const getWindowMs = (): number => {
    return typeof options.windowMs === 'function' ? options.windowMs() : options.windowMs;
  };

  const getMax = (): number => {
    return typeof options.max === 'function' ? options.max() : options.max;
  };

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    const windowMs = getWindowMs();
    const max = getMax();

    const key = options.keyGenerator 
      ? options.keyGenerator(req) 
      : getClientIp(req);

    const now = Date.now();

    // Prevent in-memory store from unbounded growth
    if (store.size > 5000) {
      for (const [k, v] of store.entries()) {
        if (v.resetAt <= now) {
          store.delete(k);
        }
      }
    }

    const record = store.get(key);

    if (!record || record.resetAt <= now) {
      const newRecord: RateLimitRecord = { count: 1, resetAt: now + windowMs };
      store.set(key, newRecord);
      res.setHeader('RateLimit-Limit', max);
      res.setHeader('RateLimit-Remaining', Math.max(0, max - 1));
      res.setHeader('RateLimit-Reset', Math.ceil((now + windowMs) / 1000));

      if (options.skipFailedRequests) {
        res.on('finish', () => {
          if (res.statusCode >= 400 && res.statusCode !== 429) {
            newRecord.count = Math.max(0, newRecord.count - 1);
          }
        });
      }

      return next();
    }

    if (record.count >= max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
      res.setHeader('Retry-After', retryAfterSeconds);
      res.setHeader('RateLimit-Limit', max);
      res.setHeader('RateLimit-Remaining', 0);
      res.setHeader('RateLimit-Reset', Math.ceil(record.resetAt / 1000));
      return next(new TooManyRequestsError(options.message, retryAfterSeconds));
    }

    record.count++;
    res.setHeader('RateLimit-Limit', max);
    res.setHeader('RateLimit-Remaining', Math.max(0, max - record.count));
    res.setHeader('RateLimit-Reset', Math.ceil(record.resetAt / 1000));

    if (options.skipFailedRequests) {
      res.on('finish', () => {
        if (res.statusCode >= 400 && res.statusCode !== 429) {
          record.count = Math.max(0, record.count - 1);
        }
      });
    }

    return next();
  };

  middleware.reset = () => {
    store.clear();
  };

  middleware.getRecord = (key: string) => {
    return store.get(key);
  };

  return middleware;
}

export const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5,
  message: 'Too many login attempts. Please try again in 15 minutes.',
  keyGenerator: (req) => `${getClientIp(req)}_${String(req.body?.email || '').trim().toLowerCase()}`
});

export const PASSWORD_RECOVERY_LOCKOUT_MS = 30 * 60 * 1000; // 30 minutes

export const recoveryRateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000, // 1 hour (break-glass recovery login)
  max: 3,
  message: 'Too many recovery attempts. Please try again in 1 hour.',
  keyGenerator: (req) => `recovery_${getClientIp(req)}_${String(req.body?.email || '').trim().toLowerCase()}`
});

export const passwordRecoveryRateLimiter = createRateLimiter({
  windowMs: PASSWORD_RECOVERY_LOCKOUT_MS, // 30 minutes (password reset recovery)
  max: 3,
  message: 'Too many password recovery attempts. Please try again in 30 minutes.',
  keyGenerator: (req) => `pw_recovery_${getClientIp(req)}_${String(req.body?.email || '').trim().toLowerCase()}`
});

export const otpVerifyRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  message: 'Too many OTP verification attempts. Please try again in 15 minutes.',
  keyGenerator: (req) => `otp_verify_${getClientIp(req)}_${String(req.body?.challenge_token || '').trim()}`
});

export const otpResendRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5,
  message: 'Too many OTP resend attempts. Please try again in 15 minutes.',
  keyGenerator: (req) => `otp_resend_${getClientIp(req)}_${String(req.body?.challenge_token || '').trim()}`
});

export const changePasswordRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  message: 'Too many password change attempts. Please try again in 15 minutes.',
  keyGenerator: (req) => `chg_pw_${getClientIp(req)}_${req.user?.id || 'anon'}`
});
