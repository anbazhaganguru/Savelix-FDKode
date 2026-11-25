import type { Request, Response, NextFunction } from 'express';
import { verifyCsrfToken, generateCsrfToken } from '../crypto/tokens.js';
import { ForbiddenError } from '../errors/AppError.js';
import { getConfig } from '../config/env.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Enforces CSRF protection on state-changing requests (POST, PATCH, PUT, DELETE)
 * for authenticated session-based endpoints.
 */
export function enforceCsrf(req: Request, _res: Response, next: NextFunction): void {
  // Safe read-only HTTP methods do not mutate state
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  // Session token must be present from authenticated cookie
  const sessionToken = req.sessionToken || req.cookies?.savelix_session;
  if (!sessionToken) {
    // If there is no session token, this is not an authenticated cookie-based mutation
    // (e.g. public ingestion which uses Turnstile, or M2M which uses API keys).
    return next();
  }

  const csrfHeader = req.header('x-csrf-token') || req.header('X-CSRF-Token');
  if (!csrfHeader) {
    return next(new ForbiddenError('Missing CSRF token in X-CSRF-Token header.', 'CSRF_TOKEN_MISSING'));
  }

  const config = getConfig();
  const isValid = verifyCsrfToken(sessionToken, csrfHeader, config.CSRF_SECRET);

  if (!isValid) {
    return next(new ForbiddenError('Invalid CSRF token for current session.', 'CSRF_TOKEN_INVALID'));
  }

  next();
}

/**
 * Helper to emit a fresh CSRF token header for an authenticated session.
 */
export function setCsrfHeader(res: Response, sessionToken: string): string {
  const config = getConfig();
  const token = generateCsrfToken(sessionToken, config.CSRF_SECRET);
  res.setHeader('X-CSRF-Token', token);
  return token;
}

