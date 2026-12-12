import express, { Router } from 'express';
import { requireRole } from '../middleware/authMiddleware.js';
import { enforceCsrf } from '../middleware/csrf.js';
import { CrmLeadController } from '../controllers/CrmLeadController.js';
import { AnalyticsController } from '../controllers/AnalyticsController.js';

export const analyticsRouter = Router();

// First-Party Website Consultation & Telemetry Analytics (Dynamic Date Range Supported)
analyticsRouter.get('/website', CrmLeadController.getWebsiteAnalytics);

// Unified Multi-Channel Analytics Overview & Health Status
analyticsRouter.get('/overview', AnalyticsController.getOverview);

// Social CSV/ZIP Import & Historical Reporting (Instagram & YouTube)
analyticsRouter.post(
  '/:platform/import',
  requireRole('super_admin', 'admin'),
  enforceCsrf,
  express.raw({
    type: ['application/octet-stream', 'text/csv', 'application/zip', 'application/x-zip-compressed'],
    limit: '4mb'
  }),
  AnalyticsController.importCsv
);
analyticsRouter.get('/:platform/report', AnalyticsController.getSocialReport);

// Shared OAuth & Sync Routes (Preserved for Meta Ads and legacy OAuth compatibility)
analyticsRouter.get('/oauth/:platform/url', AnalyticsController.getOAuthUrl);
analyticsRouter.get('/oauth/:platform/callback', AnalyticsController.handleOAuthCallback);
analyticsRouter.post('/:sourceType/sync', enforceCsrf, AnalyticsController.syncSource);
analyticsRouter.post('/:sourceType/disconnect', enforceCsrf, AnalyticsController.disconnectSource);
