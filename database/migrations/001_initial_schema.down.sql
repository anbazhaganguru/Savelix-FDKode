-- SAVELIX CRM Platform — Migration 001: Initial Schema (Rollback)

-- Drop triggers
DROP TRIGGER IF EXISTS set_timestamp_analytics_sources ON analytics_sources;
DROP TRIGGER IF EXISTS set_timestamp_leads ON leads;
DROP TRIGGER IF EXISTS set_timestamp_service_accounts ON api_service_accounts;
DROP TRIGGER IF EXISTS set_timestamp_users ON users;
DROP FUNCTION IF EXISTS trigger_set_timestamp();

-- Drop tables in reverse foreign-key dependency order
DROP TABLE IF EXISTS analytics_sync_history CASCADE;
DROP TABLE IF EXISTS analytics_metric_records CASCADE;
DROP TABLE IF EXISTS analytics_sources CASCADE;
DROP TABLE IF EXISTS audit_logs CASCADE;
DROP TABLE IF EXISTS lead_status_history CASCADE;
DROP TABLE IF EXISTS leads CASCADE;
DROP TABLE IF EXISTS idempotency_keys CASCADE;
DROP TABLE IF EXISTS api_service_accounts CASCADE;
DROP TABLE IF EXISTS otp_challenges CASCADE;
DROP TABLE IF EXISTS user_sessions CASCADE;
DROP TABLE IF EXISTS user_recovery_codes CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- Drop custom types
DROP TYPE IF EXISTS metric_granularity CASCADE;
DROP TYPE IF EXISTS sync_outcome CASCADE;
DROP TYPE IF EXISTS sync_health CASCADE;
DROP TYPE IF EXISTS analytics_source_type CASCADE;
DROP TYPE IF EXISTS service_offering CASCADE;
DROP TYPE IF EXISTS lead_source CASCADE;
DROP TYPE IF EXISTS lead_status CASCADE;
DROP TYPE IF EXISTS audit_outcome CASCADE;
DROP TYPE IF EXISTS actor_type CASCADE;
DROP TYPE IF EXISTS service_role CASCADE;
DROP TYPE IF EXISTS user_role CASCADE;

