import type { Request, Response, NextFunction } from 'express';
import { MonitoringStatusUpdateSchema } from '@savelix/shared-types';
import { MonitoringService } from '../services/MonitoringService.js';
import { UnauthorizedError } from '../errors/AppError.js';

export class MonitoringController {
  public static async getTriageQueue(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const leads = await MonitoringService.getTriageQueue();
      res.status(200).json({
        success: true,
        data: { leads }
      });
    } catch (error) {
      next(error);
    }
  }

  public static async updateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const leadId = req.params.id as string;
      const parsed = MonitoringStatusUpdateSchema.parse(req.body);
      const idempotencyKey = req.header('Idempotency-Key') || req.header('idempotency-key') || undefined;

      if (!req.serviceAccount) {
        throw new UnauthorizedError('Service account credentials not found.', 'UNAUTHORIZED_SERVICE');
      }

      const result = await MonitoringService.updateMonitoringLeadStatus(
        leadId,
        parsed.status,
        parsed.version,
        parsed.reason,
        parsed.external_agent_id,
        req.serviceAccount,
        idempotencyKey
      );

      if (result.replayed) {
        res.setHeader('X-Idempotency-Replay', 'true');
      }

      res.status(result.statusCode).json(result.response);
    } catch (error) {
      next(error);
    }
  }
}
