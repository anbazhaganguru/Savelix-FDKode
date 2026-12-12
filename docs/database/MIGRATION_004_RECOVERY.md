# Migration 004 — Forward-Recovery & Rollback Reference

**Migration:** `database/migrations/004_social_csv_analytics_imports.sql`  
**Policy:** Forward-only additive migration (no `.down.sql` file is placed in `database/migrations/`).

## Why No `.down.sql` Is Placed in `database/migrations/`

1. `backend/api/src/db/migrator.ts` (`migrateDown()`) automatically executes `<migration>.down.sql` when `npm run db:rollback` is called.
2. Migration `004` executes `ALTER TYPE analytics_source_type ADD VALUE IF NOT EXISTS 'instagram'` and `ALTER TYPE metric_granularity ADD VALUE IF NOT EXISTS 'period'`. PostgreSQL does not support dropping individual enum values in-place without recreating the enum types across existing production tables (`analytics_sources`, `analytics_metric_records`).
3. To prevent accidental destructive rollback on existing analytics data, `004` is strictly forward-only.

## Prerequisites Before Production Apply

1. Take a pre-migration snapshot using `.\database\scripts\backup.ps1` (Windows) or `./database/scripts/backup.sh` (Linux).
2. Verify migrations `001`, `002`, and `003` are already recorded in `_migrations`.
3. Apply `004` via `npm run db:migrate`.
4. Note: `004` intentionally does **not** insert `'instagram'` rows inside the same migration transaction (avoiding PostgreSQL `55P04` unsafe use of new enum values in the same transaction); `AnalyticsService` seeds the `'instagram'` row in `analytics_sources` on demand with `ON CONFLICT (source_type) DO NOTHING`.

## Manual Recovery Procedure (If CSV Import Artifacts Must Be Removed)

If you ever need to remove the CSV import schema additions after taking a verified backup, run the following steps manually (leaving `001`–`003`, Website Analytics, Meta Ads, and existing enum types intact):

```sql
BEGIN;

-- 1. Remove only CSV-originated metric records (preserves any API-originated records where last_import_id IS NULL)
DELETE FROM analytics_metric_records WHERE last_import_id IS NOT NULL;

-- 2. Drop additive indexes and column on analytics_metric_records
DROP INDEX IF EXISTS idx_analytics_metrics_source_granularity_period;
DROP INDEX IF EXISTS idx_analytics_metrics_import;
ALTER TABLE analytics_metric_records DROP COLUMN IF EXISTS last_import_id;

-- 3. Drop CSV import tracking table
DROP INDEX IF EXISTS idx_analytics_csv_imports_dedup;
DROP INDEX IF EXISTS idx_analytics_csv_imports_source_created;
DROP TABLE IF EXISTS analytics_csv_imports;

-- 4. Remove migration record so 004 can be re-applied if needed
DELETE FROM _migrations WHERE name = '004_social_csv_analytics_imports.sql';

COMMIT;
```
