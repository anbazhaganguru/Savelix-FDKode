import { Router } from 'express';
import { enforceCsrf } from '../middleware/csrf.js';
import { CrmLeadController } from '../controllers/CrmLeadController.js';
import { AnalyticsController } from '../controllers/AnalyticsController.js';

export const analyticsRouter = Router();

// First-Party Website Consultation & Telemetry Analytics (Dynamic Date Range Supported)
analyticsRouter.get('/website', CrmLeadController.getWebsiteAnalytics);

// Unified Multi-Channel Analytics Overview & Health Status
analyticsRouter.get('/overview', AnalyticsController.getOverview);

// OAuth Authorization URL Generation (Meta & Google)
analyticsRouter.get('/oauth/:platform/url', AnalyticsController.getOAuthUrl);

// OAuth Provider Redirect Callback Handlers
analyticsRouter.get('/oauth/:platform/callback', AnalyticsController.handleOAuthCallback);

// Manual or Scheduled Metric Synchronization
analyticsRouter.post('/:sourceType/sync', enforceCsrf, AnalyticsController.syncSource);

// Disconnect Channel and Revoke Stored Credentials
analyticsRouter.post('/:sourceType/disconnect', enforceCsrf, AnalyticsController.disconnectSource);
