import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  CsvImportModeSchema,
  SocialCsvImportRequestSchema,
  SocialCsvPlatformSchema,
  type AnalyticsSourceType,
  type CsvImportMode
} from '@savelix/shared-types';
import { AnalyticsService } from '../services/AnalyticsService.js';
import { getConfig } from '../config/env.js';
import { AppError, UnauthorizedError, ValidationError } from '../errors/AppError.js';

export class AnalyticsController {
  /**
   * GET /api/v1/crm/analytics/overview
   * Returns unified overview and connection health of all marketing & social channels.
   */
  public static async getOverview(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const overview = await AnalyticsService.getOverview();
      res.status(200).json({
        success: true,
        data: overview
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/crm/analytics/oauth/:platform/url
   * Generates official OAuth authorization URL for Meta (Instagram/Facebook) or Google (YouTube).
   */
  public static async getOAuthUrl(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const platform = req.params.platform as 'meta' | 'google';
      if (platform !== 'meta' && platform !== 'google') {
        throw new AppError(`Unsupported OAuth platform: '${platform}'. Must be 'meta' or 'google'.`, 400, 'INVALID_PLATFORM');
      }

      if (!req.user) {
        throw new UnauthorizedError('Authenticated staff session required.', 'UNAUTHORIZED');
      }

      const config = getConfig();
      const redirectBaseUrl = config.API_BASE_URL || `http://localhost:${config.PORT}`;
      const result = AnalyticsService.getOAuthUrl(platform, redirectBaseUrl, req.user.id);

      res.status(200).json({
        success: true,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/crm/analytics/oauth/:platform/callback
   * Handles OAuth provider redirect with authorization code and state token.
   */
  public static async handleOAuthCallback(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const platform = req.params.platform as 'meta' | 'google';
      const code = req.query.code as string | undefined;
      const state = req.query.state as string | undefined;
      const errorParam = (req.query.error_description || req.query.error_reason || req.query.error) as string | undefined;

      if (errorParam) {
        res.status(400).json({
          success: false,
          error: {
            code: 'OAUTH_ACCESS_DENIED',
            message: `OAuth authorization was declined by user or provider: ${errorParam}`
          }
        });
        return;
      }

      if (!code || !state) {
        throw new AppError('Missing authorization code or state parameter in OAuth callback.', 400, 'MISSING_OAUTH_PARAMS');
      }

      const config = getConfig();
      const redirectBaseUrl = config.API_BASE_URL || `http://localhost:${config.PORT}`;

      const result = await AnalyticsService.handleOAuthCallback(platform, code, state, redirectBaseUrl);

      // Return clean JSON response; frontend can also receive redirect if browser-initiated
      if (req.accepts('html')) {
        res.redirect(`/crm/analytics?connected=${platform}`);
      } else {
        res.status(200).json({
          success: true,
          data: result
        });
      }
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/crm/analytics/:sourceType/sync
   * Triggers on-demand or scheduled metric synchronization for an analytics source.
   */
  public static async syncSource(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const sourceType = req.params.sourceType as AnalyticsSourceType;
      if (!req.user) {
        throw new UnauthorizedError('Authenticated staff session required.', 'UNAUTHORIZED');
      }

      const result = await AnalyticsService.syncSource(sourceType, req.user.id);
      res.status(result.success ? 200 : 400).json({
        success: result.success,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/crm/analytics/:sourceType/disconnect
   * Disconnects an analytics source and purges encrypted credentials.
   */
  public static async disconnectSource(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const sourceType = req.params.sourceType as AnalyticsSourceType;
      if (!req.user) {
        throw new UnauthorizedError('Authenticated staff session required.', 'UNAUTHORIZED');
      }

      const result = await AnalyticsService.disconnectSource(sourceType, req.user.id);
      res.status(200).json({
        success: true,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/crm/analytics/:platform/import
   * Imports Instagram CSV or YouTube ZIP/CSV analytics into PostgreSQL.
   * Restricted to super_admin and admin roles via route middleware.
   */
  public static async importCsv(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const platformParsed = SocialCsvPlatformSchema.safeParse(req.params.platform);
      if (!platformParsed.success) {
        throw new AppError(
          `Unsupported CSV analytics platform '${req.params.platform}'. Supported platforms: instagram, youtube.`,
          400,
          'INVALID_PLATFORM'
        );
      }

      if (!req.user) {
        throw new UnauthorizedError('Authenticated staff session required.', 'UNAUTHORIZED');
      }

      let fileName: string;
      let fileBuffer: Buffer;
      let mode: CsvImportMode = 'standard';
      let snapshotDate: string | undefined;

      if (Buffer.isBuffer(req.body)) {
        const rawName = String(req.query.fileName || req.header('x-file-name') || '').trim();
        if (!rawName || rawName.length > 255) {
          throw new ValidationError('Missing or invalid fileName parameter.');
        }
        const modeRaw = req.query.mode !== undefined ? String(req.query.mode) : 'standard';
        const modeParsed = CsvImportModeSchema.safeParse(modeRaw);
        if (!modeParsed.success) {
          throw new ValidationError('Invalid import mode. Expected standard or replace.');
        }
        const snapRaw = req.query.snapshotDate ? String(req.query.snapshotDate).trim() : undefined;
        if (snapRaw && !/^\d{4}-\d{2}-\d{2}$/.test(snapRaw)) {
          throw new ValidationError('snapshotDate must be formatted as YYYY-MM-DD.');
        }

        fileName = rawName;
        fileBuffer = req.body;
        mode = modeParsed.data;
        snapshotDate = snapRaw;
      } else {
        const parsed = SocialCsvImportRequestSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError('Validation error', parsed.error.format());
        }
        fileName = parsed.data.fileName;
        fileBuffer = Buffer.from(parsed.data.contentBase64, 'base64');
        mode = parsed.data.mode;
        snapshotDate = parsed.data.snapshotDate;
      }

      const result = await AnalyticsService.importSocialCsv(platformParsed.data, req.user.id, {
        fileName,
        fileBuffer,
        mode,
        snapshotDate
      });

      res.status(201).json({
        success: true,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/crm/analytics/:platform/report
   * Returns persisted historical analytics and import history for Instagram or YouTube.
   */
  public static async getSocialReport(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const platformParsed = SocialCsvPlatformSchema.safeParse(req.params.platform);
      if (!platformParsed.success) {
        throw new AppError(
          `Unsupported CSV analytics platform '${req.params.platform}'. Supported platforms: instagram, youtube.`,
          400,
          'INVALID_PLATFORM'
        );
      }

      const QuerySchema = z.object({
        snapshotDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'snapshotDate must be YYYY-MM-DD').optional(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'startDate must be YYYY-MM-DD').optional(),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'endDate must be YYYY-MM-DD').optional()
      });

      const queryParsed = QuerySchema.safeParse({
        snapshotDate: typeof req.query.snapshotDate === 'string' && req.query.snapshotDate ? req.query.snapshotDate : undefined,
        startDate: typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : undefined,
        endDate: typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : undefined
      });

      if (!queryParsed.success) {
        throw new ValidationError('Invalid date filter query parameters.', queryParsed.error.format());
      }

      const { snapshotDate, startDate, endDate } = queryParsed.data;
      if (startDate && endDate && startDate > endDate) {
        throw new AppError('startDate cannot be after endDate.', 400, 'INVALID_DATE_RANGE');
      }

      const report = await AnalyticsService.getSocialReport(platformParsed.data, {
        snapshotDate,
        startDate,
        endDate
      });

      res.status(200).json({
        success: true,
        data: report
      });
    } catch (error) {
      next(error);
    }
  }
}
