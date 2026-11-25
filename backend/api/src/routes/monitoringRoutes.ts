import { Router } from 'express';
import { requireMonitoringAuth } from '../middleware/monitoringAuth.js';
import { MonitoringController } from '../controllers/MonitoringController.js';

export const monitoringRouter = Router();

// Triage Queue endpoint: fetches unreviewed / in-progress leads (omits PHI & marketing attribution)
monitoringRouter.get('/leads', requireMonitoringAuth('leads:read'), MonitoringController.getTriageQueue);

// Canonical Lead Status Mutation from external monitoring application
monitoringRouter.patch('/leads/:id/status', requireMonitoringAuth('leads:status_write'), MonitoringController.updateStatus);

