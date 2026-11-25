import type { Request, Response, NextFunction } from 'express';
import { AnalyticsService } from '../services/AnalyticsService.js';
import { getConfig } from '../config/env.js';
import { AppError, UnauthorizedError } from '../errors/AppError.js';
import type { AnalyticsSourceType } from '@savelix/shared-types';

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
}
