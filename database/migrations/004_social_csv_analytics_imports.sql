-- SAVELIX CRM Platform — Migration 004: Social CSV Analytics Imports (Forward-Only)
-- Additive schema for Instagram and YouTube CSV/ZIP analytics persistence & historical snapshots.
-- Preserves all existing CRM, Website Analytics, Leads, and Meta Ads tables and rows.
-- Facebook remains ON HOLD (no Facebook enum values or source rows added).

-- 1. Additive Enum Extensions
ALTER TYPE analytics_source_type ADD VALUE IF NOT EXISTS 'instagram';
ALTER TYPE metric_granularity ADD VALUE IF NOT EXISTS 'period';

-- 2. CSV Import Batch & Audit Metadata Table
CREATE TABLE IF NOT EXISTS analytics_csv_imports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id UUID NOT NULL REFERENCES analytics_sources(id) ON DELETE CASCADE,
    uploaded_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    file_name VARCHAR(255) NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    file_sha256 VARCHAR(64) NOT NULL,
    import_mode VARCHAR(20) NOT NULL DEFAULT 'standard',
    status sync_outcome NOT NULL DEFAULT 'SUCCESS',
    snapshot_date DATE NULL,
    reporting_period_start DATE NULL,
    reporting_period_end DATE NULL,
    daily_data_start DATE NULL,
    daily_data_end DATE NULL,
    rows_total INTEGER NOT NULL DEFAULT 0,
    rows_imported INTEGER NOT NULL DEFAULT 0,
    rows_ignored INTEGER NOT NULL DEFAULT 0,
    records_upserted INTEGER NOT NULL DEFAULT 0,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_analytics_csv_import_mode CHECK (import_mode IN ('standard', 'replace'))
);

CREATE INDEX IF NOT EXISTS idx_analytics_csv_imports_source_created
    ON analytics_csv_imports(source_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_csv_imports_dedup
    ON analytics_csv_imports(source_id, file_sha256, status);

-- 3. Additive Lineage Column on analytics_metric_records
-- Marks rows originating from CSV imports (last_import_id IS NOT NULL) so corrected
-- imports never delete API-originated or unrelated records.
ALTER TABLE analytics_metric_records
    ADD COLUMN IF NOT EXISTS last_import_id UUID NULL REFERENCES analytics_csv_imports(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_analytics_metrics_import
    ON analytics_metric_records(last_import_id);

CREATE INDEX IF NOT EXISTS idx_analytics_metrics_source_granularity_period
    ON analytics_metric_records(source_id, granularity, reporting_period_start, reporting_period_end);
