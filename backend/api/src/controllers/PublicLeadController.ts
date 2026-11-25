import type { Request, Response, NextFunction } from 'express';
import { PublicLeadSubmissionSchema } from '@savelix/shared-types';
import { LeadService } from '../services/LeadService.js';
import { getClientIp } from '../utils/clientIp.js';

export class PublicLeadController {
  public static async submitLead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = PublicLeadSubmissionSchema.parse(req.body);

      const clientIp = getClientIp(req);
      const userAgent = req.headers['user-agent'];
      const idempotencyKey = req.header('Idempotency-Key') || req.header('idempotency-key') || undefined;

      const result = await LeadService.createPublicLead(
        parsed,
        clientIp,
        userAgent,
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

