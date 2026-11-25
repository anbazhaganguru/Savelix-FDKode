import type { Request, Response, NextFunction } from 'express';
import { MonitoringService, type ServiceAccountRecord } from '../services/MonitoringService.js';
import { ForbiddenError, UnauthorizedError } from '../errors/AppError.js';

declare global {
  namespace Express {
    interface Request {
      serviceAccount?: ServiceAccountRecord;
    }
  }
}

/**
 * Middleware enforcing M2M authentication for Leads Monitoring application via X-API-Key.
 */
export function requireMonitoringAuth(requiredScope?: string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const apiKeyHeader = req.header('X-API-Key') || req.header('x-api-key');
      if (!apiKeyHeader) {
        throw new UnauthorizedError(
          'Missing X-API-Key header. Monitoring service authentication required.',
          'MISSING_API_KEY'
        );
      }

      const serviceAccount = await MonitoringService.authenticateApiKey(apiKeyHeader);

      if (requiredScope && !serviceAccount.permitted_scopes.includes(requiredScope)) {
        throw new ForbiddenError(
          `Service account lacks required scope: '${requiredScope}'. Granted scopes: ${serviceAccount.permitted_scopes.join(', ')}`,
          'INSUFFICIENT_SCOPE'
        );
      }

      req.serviceAccount = serviceAccount;
      next();
    } catch (error) {
      next(error);
    }
  };
}

