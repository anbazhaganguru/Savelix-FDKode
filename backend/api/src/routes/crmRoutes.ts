import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';
import { enforceCsrf } from '../middleware/csrf.js';
import { CrmLeadController } from '../controllers/CrmLeadController.js';
import { ServiceAccountController } from '../controllers/ServiceAccountController.js';
import { analyticsRouter } from './analyticsRoutes.js';

export const crmRouter = Router();

// All CRM routes require authenticated staff session
crmRouter.use(requireAuth);

// Dashboard KPI Metrics (Consolidated Single-Query Endpoint)
crmRouter.get('/dashboard/metrics', CrmLeadController.getDashboardMetrics);

// Multi-Channel Analytics (First-Party Website, Meta/Instagram/Facebook, YouTube)
crmRouter.use('/analytics', analyticsRouter);

// Security Audit Log Inspection
crmRouter.get('/audit-logs', CrmLeadController.getAuditLogs);

// Lead Management
crmRouter.get('/leads', CrmLeadController.listLeads);
crmRouter.get('/leads/:id', CrmLeadController.getLeadDetails);
crmRouter.get('/leads/:id/history', CrmLeadController.getHistory);
crmRouter.patch('/leads/:id', enforceCsrf, CrmLeadController.updateDetails);
crmRouter.patch('/leads/:id/status', enforceCsrf, CrmLeadController.updateStatus);
crmRouter.post('/leads/:id/anonymize', requireRole('super_admin'), enforceCsrf, CrmLeadController.anonymize);

// Service Account Management (Super Admin only)
crmRouter.get('/service-accounts', requireRole('super_admin'), ServiceAccountController.list);
crmRouter.post('/service-accounts', requireRole('super_admin'), enforceCsrf, ServiceAccountController.create);
crmRouter.post('/service-accounts/:id/rotate', requireRole('super_admin'), enforceCsrf, ServiceAccountController.rotate);
crmRouter.delete('/service-accounts/:id', requireRole('super_admin'), enforceCsrf, ServiceAccountController.revoke);

