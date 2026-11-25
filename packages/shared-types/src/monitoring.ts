import { z } from 'zod';
import { LeadStatusSchema } from './lead.js';

export const MonitoringStatusUpdateSchema = z.object({
  status: LeadStatusSchema,
  version: z.number().int().min(1, 'Version must be a positive integer'),
  reason: z.string().trim().max(500).optional(),
  external_agent_id: z.string().trim().max(100).optional()
});
export type MonitoringStatusUpdate = z.infer<typeof MonitoringStatusUpdateSchema>;

