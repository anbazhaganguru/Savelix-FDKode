import type { Request, Response, NextFunction } from 'express';
import type { UserRole } from '@savelix/shared-types';
import { AuthService, type AuthUser } from '../services/AuthService.js';
import { UnauthorizedError, ForbiddenError } from '../errors/AppError.js';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionToken?: string;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const sessionToken = req.cookies?.savelix_session;
    if (!sessionToken) {
      throw new UnauthorizedError('Authentication required. Missing session cookie.', 'SESSION_MISSING');
    }

    const user = await AuthService.getSessionUser(sessionToken);
    if (!user) {
      // Clear invalid/expired cookie
      res.clearCookie('savelix_session', { path: '/api/v1' });
      throw new UnauthorizedError('Session is invalid or has expired. Please log in again.', 'SESSION_EXPIRED');
    }

    req.user = user;
    req.sessionToken = sessionToken;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required.', 'UNAUTHORIZED'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ForbiddenError(
          `Insufficient permissions. Required one of: ${allowedRoles.join(', ')}`,
          'FORBIDDEN_ROLE'
        )
      );
    }

    next();
  };
}

