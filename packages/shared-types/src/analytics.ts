import { z } from 'zod';

export const AnalyticsSourceTypeSchema = z.enum([
  'ga4',
  'google_ads',
  'meta_ads',
  'meta_organic',
  'instagram',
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
  'lifetime',
  'period'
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

// =========================================================================
// Social Analytics CSV / ZIP Import & Historical Report Contracts
// =========================================================================

export const SocialCsvPlatformSchema = z.enum(['instagram', 'youtube']);
export type SocialCsvPlatform = z.infer<typeof SocialCsvPlatformSchema>;

export const CsvImportModeSchema = z.enum(['standard', 'replace']);
export type CsvImportMode = z.infer<typeof CsvImportModeSchema>;

export const SocialCsvImportRequestSchema = z.object({
  fileName: z.string().trim().min(1, 'File name is required').max(255),
  contentBase64: z.string().min(1, 'File contents are required').max(4_500_000, 'Uploaded payload exceeds maximum size'),
  mode: CsvImportModeSchema.default('standard'),
  snapshotDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'snapshotDate must be YYYY-MM-DD').optional()
});
export type SocialCsvImportRequest = z.infer<typeof SocialCsvImportRequestSchema>;

export interface SocialCsvImportHistoryItem {
  id: string;
  file_name: string;
  file_size_bytes: number;
  import_mode: CsvImportMode;
  status: string;
  snapshot_date: string | null;
  reporting_period_start: string | null;
  reporting_period_end: string | null;
  daily_data_start: string | null;
  daily_data_end: string | null;
  rows_total: number;
  rows_imported: number;
  rows_ignored: number;
  records_upserted: number;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface SocialCsvImportResponse {
  import_id: string;
  platform: SocialCsvPlatform;
  file_name: string;
  import_mode: CsvImportMode;
  snapshot_date: string | null;
  reporting_period_start: string | null;
  reporting_period_end: string | null;
  daily_data_start: string | null;
  daily_data_end: string | null;
  rows_total: number;
  rows_imported: number;
  rows_ignored: number;
  records_upserted: number;
  warnings: string[];
}

export interface InstagramPostSnapshotItem {
  post_id: string;
  account_id: string;
  account_username: string;
  account_name: string;
  description: string;
  duration_sec: number;
  publish_time: string;
  permalink: string;
  post_type: string;
  snapshot_date: string;
  views: number;
  reach: number;
  likes: number;
  shares: number;
  follows: number;
  comments: number;
  saves: number;
}

export interface InstagramAnalyticsReport {
  platform: 'instagram';
  account_id: '17841470976576240';
  account_username: 'manasu_mukkiyam';
  has_data: boolean;
  selected_snapshot_date: string | null;
  selected_range: { start_date: string; end_date: string } | null;
  available_snapshot_dates: string[];
  available_range: { min_date: string | null; max_date: string | null };
  snapshot_totals: {
    views: number;
    reach: number;
    likes: number;
    shares: number;
    follows: number;
    comments: number;
    saves: number;
    post_count: number;
  } | null;
  posts: InstagramPostSnapshotItem[];
  import_history: SocialCsvImportHistoryItem[];
}

export interface YouTubeDailyViewItem {
  date: string;
  views: number;
}

export interface YouTubePeriodTotalsItem {
  reporting_period_start: string;
  reporting_period_end: string;
  views: number;
  watch_time_hours: number;
  subscribers: number;
  thumbnail_impressions: number;
  thumbnail_ctr_pct: number;
}

export interface YouTubeVideoMetricItem {
  video_id: string;
  video_title: string;
  video_publish_time: string;
  duration: string;
  reporting_period_start: string;
  reporting_period_end: string;
  views: number;
  watch_time_hours: number;
  subscribers: number;
  thumbnail_impressions: number;
  thumbnail_ctr_pct: number;
}

export interface YouTubeAnalyticsReport {
  platform: 'youtube';
  has_data: boolean;
  selected_range: { start_date: string | null; end_date: string | null };
  available_range: { min_date: string | null; max_date: string | null };
  daily_views: YouTubeDailyViewItem[];
  daily_summary: {
    total_views: number;
    day_count: number;
    zero_view_days: number;
  } | null;
  period_totals: YouTubePeriodTotalsItem[];
  videos: YouTubeVideoMetricItem[];
  import_history: SocialCsvImportHistoryItem[];
}


