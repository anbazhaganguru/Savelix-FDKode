import { z } from 'zod';

export const AnalyticsSourceTypeSchema = z.enum([
  'ga4',
  'google_ads',
  'meta_ads',
  'meta_organic',
  'youtube'
]);
export type AnalyticsSourceType = z.infer<typeof AnalyticsSourceTypeSchema>;

export const SyncHealthSchema = z.enum([
  'HEALTHY',
  'DEGRADED',
  'ERROR',
  'NOT_CONFIGURED'
]);
export type SyncHealth = z.infer<typeof SyncHealthSchema>;

export const MetricGranularitySchema = z.enum([
  'daily',
  'weekly',
  'monthly',
  'lifetime'
]);
export type MetricGranularity = z.infer<typeof MetricGranularitySchema>;

// Unified Multi-Channel Analytics Item
export const AnalyticsSourceItemSchema = z.object({
  source_type: AnalyticsSourceTypeSchema,
  display_name: z.string(),
  is_enabled: z.boolean(),
  sync_status: SyncHealthSchema,
  last_successful_sync_at: z.string().nullable(),
  error_details: z.string().nullable(),
  metrics_summary: z.record(z.string(), z.number()).nullable(),
  latest_sync: z.object({
    status: z.string(),
    started_at: z.string(),
    completed_at: z.string().nullable(),
    records_ingested: z.number()
  }).nullable().optional()
});
export type AnalyticsSourceItem = z.infer<typeof AnalyticsSourceItemSchema>;

// Multi-Channel Analytics Overview Response
export const AnalyticsOverviewResponseSchema = z.object({
  sources: z.array(AnalyticsSourceItemSchema)
});
export type AnalyticsOverviewResponse = z.infer<typeof AnalyticsOverviewResponseSchema>;

// OAuth Provider Authorization URL Response
export const OAuthUrlResponseSchema = z.object({
  url: z.string(),
  platform: z.string(),
  scopes: z.array(z.string()),
  isConfigured: z.boolean()
});
export type OAuthUrlResponse = z.infer<typeof OAuthUrlResponseSchema>;

// Channel Sync Execution Result
export const SyncResultSchema = z.object({
  success: z.boolean(),
  status: SyncHealthSchema,
  recordsIngested: z.number(),
  message: z.string()
});
export type SyncResult = z.infer<typeof SyncResultSchema>;

