import type { Request, Response, NextFunction } from 'express';
import { MonitoringService } from '../services/MonitoringService.js';

export class ServiceAccountController {
  public static async list(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const accounts = await MonitoringService.listServiceAccounts();
      res.status(200).json({
        success: true,
        data: { service_accounts: accounts }
      });
    } catch (error) {
      next(error);
    }
  }

  public static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { service_name, rate_limit_per_minute, permitted_scopes } = req.body;
      const account = await MonitoringService.createServiceAccount(
        service_name,
        rate_limit_per_minute,
        permitted_scopes,
        req.user ? { id: req.user.id, role: req.user.role } : undefined
      );

      res.status(201).json({
        success: true,
        data: account
      });
    } catch (error) {
      next(error);
    }
  }

  public static async rotate(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const accountId = req.params.id as string;
      const { grace_period_hours } = req.body;

      const rotated = await MonitoringService.rotateServiceAccountSecret(
        accountId,
        grace_period_hours ? parseInt(grace_period_hours, 10) : 48,
        req.user ? { id: req.user.id, role: req.user.role } : undefined
      );

      res.status(200).json({
        success: true,
        data: rotated
      });
    } catch (error) {
      next(error);
    }
  }

  public static async revoke(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const accountId = req.params.id as string;
      await MonitoringService.revokeServiceAccount(
        accountId,
        req.user ? { id: req.user.id, role: req.user.role } : undefined
      );

      res.status(200).json({
        success: true,
        data: {
          id: accountId,
          is_active: false,
          message: 'Service account successfully revoked.'
        }
      });
    } catch (error) {
      next(error);
    }
  }
}
