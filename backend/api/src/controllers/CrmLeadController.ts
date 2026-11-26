import type { Request, Response, NextFunction } from 'express';
import {
  UpdateLeadStatusSchema,
  UpdateLeadDetailsSchema,
  type LeadStatus,
  type LeadSource,
  type ServiceOffering
} from '@savelix/shared-types';
import { LeadService } from '../services/LeadService.js';
import { AuditService } from '../services/AuditService.js';
import { AppError } from '../errors/AppError.js';
import { getClientIp } from '../utils/clientIp.js';

export class CrmLeadController {
  public static async listLeads(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { status, source, service, search, page, limit, sort } = req.query;

      const result = await LeadService.listLeads({
        status: status as LeadStatus | undefined,
        source: source as LeadSource | undefined,
        service: service as ServiceOffering | undefined,
        search: typeof search === 'string' ? search : undefined,
        page: page ? parseInt(page as string, 10) : 1,
        limit: limit ? parseInt(limit as string, 10) : 20,
        sort: typeof sort === 'string' ? sort : undefined
      });

      res.status(200).json({
        success: true,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  public static async getLeadDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const leadId = req.params.id as string;
      const clientIp = getClientIp(req);
      const userAgent = req.headers['user-agent'];

      const lead = await LeadService.getLeadById(leadId, {
        id: req.user?.id || 'unknown',
        role: req.user?.role || 'clinical_coordinator',
        ipAddress: clientIp,
        userAgent
      });

      res.status(200).json({
        success: true,
        data: lead
      });
    } catch (error) {
      next(error);
    }
  }

  public static async updateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const leadId = req.params.id as string;
      const parsed = UpdateLeadStatusSchema.parse(req.body);

      const clientIp = getClientIp(req);
      const userAgent = req.headers['user-agent'];

      const updated = await LeadService.updateLeadStatus(
        leadId,
        parsed.status,
        parsed.version,
        parsed.reason,
        parsed.metadata,
        {
          type: 'admin_user',
          id: req.user?.id || 'unknown',
          ipAddress: clientIp,
          userAgent
        }
      );

      res.status(200).json({
        success: true,
        data: updated
      });
    } catch (error) {
      next(error);
    }
  }

  public static async updateDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const leadId = req.params.id as string;

      // Strict security rule: Prohibit status modification via general lead endpoint
      if (req.body && ('status' in req.body || 'canonical_status' in req.body)) {
        throw new AppError(
          'Lead status cannot be modified via this endpoint. All status transitions must be executed via PATCH /api/v1/crm/leads/:id/status to enforce state machine validation and audit history recording.',
          422,
          'STATUS_MUTATION_DISALLOWED'
        );
      }

      const parsed = UpdateLeadDetailsSchema.parse(req.body);

      const clientIp = getClientIp(req);
      const userAgent = req.headers['user-agent'];

      const updated = await LeadService.updateLeadDetails(
        leadId,
        parsed.version,
        parsed.assigned_to_user_id,
        {
          id: req.user?.id || 'unknown',
          role: req.user?.role || 'clinical_coordinator',
          ipAddress: clientIp,
          userAgent
        }
      );

      res.status(200).json({
        success: true,
        data: updated
      });
    } catch (error) {
      next(error);
    }
  }

  public static async anonymize(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const leadId = req.params.id as string;
      const { reason } = req.body;

      const clientIp = getClientIp(req);
      const userAgent = req.headers['user-agent'];

      const result = await LeadService.anonymizeLead(
        leadId,
        reason,
        {
          id: req.user?.id || 'unknown',
          role: req.user?.role || 'super_admin',
          ipAddress: clientIp,
          userAgent
        }
      );

      res.status(200).json({
        success: true,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  public static async getHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const leadId = req.params.id as string;
      const history = await LeadService.getLeadHistory(leadId);

      res.status(200).json({
        success: true,
        data: { history }
      });
    } catch (error) {
      next(error);
    }
  }

  public static async getDashboardMetrics(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const days = req.query.days !== undefined ? parseInt(req.query.days as string, 10) : undefined;
      const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
      const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

      const metrics = await LeadService.getDashboardMetrics({
        days: days !== undefined && !isNaN(days) ? days : undefined,
        startDate,
        endDate
      });

      res.status(200).json({
        success: true,
        data: metrics
      });
    } catch (error) {
      next(error);
    }
  }

  public static async getWebsiteAnalytics(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const days = req.query.days !== undefined ? parseInt(req.query.days as string, 10) : undefined;
      const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
      const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

      const analytics = await LeadService.getWebsiteAnalytics({
        days: days !== undefined && !isNaN(days) ? days : undefined,
        startDate,
        endDate
      });

      res.status(200).json({
        success: true,
        data: analytics
      });
    } catch (error) {
      next(error);
    }
  }

  public static async getAuditLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 5;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
      const result = await AuditService.getAuditLogs({ limit, offset });

      res.status(200).json({
        success: true,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }
}
