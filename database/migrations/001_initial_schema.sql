-- SAVELIX CRM Platform — Migration 001: Initial Schema (Forward)

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Custom Enumerations
DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('super_admin', 'admin', 'clinical_coordinator');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE service_role AS ENUM ('monitoring_service');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE actor_type AS ENUM ('admin_user', 'monitoring_service', 'system');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE audit_outcome AS ENUM ('SUCCESS', 'FAILURE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE lead_status AS ENUM ('new', 'contacted', 'follow_up', 'converted', 'not_interested', 'unreachable', 'rejected', 'completed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE lead_source AS ENUM ('modal_appointment', 'contact_page', 'internship_enquiry', 'manual_crm', 'phone_inquiry', 'meta_ads', 'google_ads');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE service_offering AS ENUM (
        'psychiatric_care',
        'psychological_counselling',
        'psychiatric_rehabilitation',
        'family_counselling',
        'substance_use_support',
        'child_adolescent_counselling',
        'inpatient_safety_monitoring',
        'general_enquiry'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE analytics_source_type AS ENUM ('ga4', 'google_ads', 'meta_ads', 'meta_organic', 'youtube');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE sync_health AS ENUM ('HEALTHY', 'DEGRADED', 'ERROR', 'NOT_CONFIGURED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE sync_outcome AS ENUM ('SUCCESS', 'PARTIAL', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE metric_granularity AS ENUM ('daily', 'weekly', 'monthly', 'lifetime');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 1. USERS
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    phone_e164 VARCHAR(20) NOT NULL,
    role user_role NOT NULL DEFAULT 'clinical_coordinator',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_users_email UNIQUE (email)
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

-- 2. USER RECOVERY CODES
CREATE TABLE IF NOT EXISTS user_recovery_codes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash VARCHAR(64) NOT NULL,
    is_used BOOLEAN NOT NULL DEFAULT FALSE,
    used_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_recovery_codes_hash UNIQUE (code_hash)
);

CREATE INDEX IF NOT EXISTS idx_user_recovery_codes_lookup ON user_recovery_codes(user_id, is_used);

-- 3. USER SESSIONS
CREATE TABLE IF NOT EXISTS user_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_token_hash VARCHAR(64) NOT NULL,
    ip_address INET NULL,
    user_agent TEXT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_user_sessions_token_hash UNIQUE (session_token_hash)
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at ON user_sessions(expires_at) WHERE is_revoked = FALSE;

-- 4. OTP CHALLENGES
CREATE TABLE IF NOT EXISTS otp_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenge_token_hash VARCHAR(64) NOT NULL,
    otp_hash VARCHAR(64) NOT NULL,
    purpose VARCHAR(50) NOT NULL DEFAULT 'admin_login',
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    expires_at TIMESTAMPTZ NOT NULL,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    verified_at TIMESTAMPTZ NULL,
    resend_available_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_otp_challenges_token UNIQUE (challenge_token_hash)
);

CREATE INDEX IF NOT EXISTS idx_otp_challenges_user_id ON otp_challenges(user_id);
CREATE INDEX IF NOT EXISTS idx_otp_challenges_lookup ON otp_challenges(challenge_token_hash, is_verified, expires_at);

-- 5. API SERVICE ACCOUNTS
CREATE TABLE IF NOT EXISTS api_service_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    service_name VARCHAR(100) NOT NULL,
    client_id VARCHAR(64) NOT NULL,
    secret_hash VARCHAR(64) NOT NULL,
    previous_secret_hash VARCHAR(64) NULL,
    previous_secret_expires_at TIMESTAMPTZ NULL,
    role service_role NOT NULL DEFAULT 'monitoring_service',
    permitted_scopes TEXT[] NOT NULL DEFAULT '{"leads:read", "leads:status_write"}',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    rate_limit_per_minute INTEGER NOT NULL DEFAULT 120,
    last_used_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_service_accounts_name UNIQUE (service_name),
    CONSTRAINT uq_service_accounts_client_id UNIQUE (client_id)
);

-- 6. IDEMPOTENCY KEYS
CREATE TABLE IF NOT EXISTS idempotency_keys (
    key VARCHAR(64) PRIMARY KEY,
    request_hash VARCHAR(64) NOT NULL,
    response_status INTEGER NOT NULL,
    response_body JSONB NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_expires_at ON idempotency_keys(expires_at);

-- 7. CANONICAL LEADS
CREATE TABLE IF NOT EXISTS leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_code VARCHAR(32) NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    phone VARCHAR(25) NOT NULL,
    email VARCHAR(255) NULL,
    service_requested service_offering NOT NULL,
    clinical_notes_encrypted TEXT NULL,
    source lead_source NOT NULL DEFAULT 'modal_appointment',
    source_page VARCHAR(255) NULL,
    utm_source VARCHAR(100) NULL,
    utm_medium VARCHAR(100) NULL,
    utm_campaign VARCHAR(150) NULL,
    utm_content VARCHAR(150) NULL,
    utm_term VARCHAR(150) NULL,
    referrer TEXT NULL,
    ip_hash VARCHAR(64) NULL,
    user_agent TEXT NULL,
    canonical_status lead_status NOT NULL DEFAULT 'new',
    assigned_to_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    is_anonymized BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_leads_reference_code UNIQUE (reference_code)
);

CREATE INDEX IF NOT EXISTS idx_leads_canonical_status ON leads(canonical_status);
CREATE INDEX IF NOT EXISTS idx_leads_created_at_desc ON leads(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_status_created ON leads(canonical_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_phone ON leads(phone);
CREATE INDEX IF NOT EXISTS idx_leads_email ON leads(email) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_leads_assigned ON leads(assigned_to_user_id);
CREATE INDEX IF NOT EXISTS idx_leads_source ON leads(source);
CREATE INDEX IF NOT EXISTS idx_leads_anonymized ON leads(is_anonymized) WHERE is_anonymized = TRUE;

-- 8. LEAD STATUS HISTORY
CREATE TABLE IF NOT EXISTS lead_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE RESTRICT,
    from_status lead_status NULL,
    to_status lead_status NOT NULL,
    actor_type actor_type NOT NULL,
    actor_id VARCHAR(100) NOT NULL,
    reason TEXT NULL,
    metadata JSONB NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_lead_status_history_lead_id ON lead_status_history(lead_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_lead_status_history_to_status ON lead_status_history(to_status);
CREATE INDEX IF NOT EXISTS idx_lead_status_history_actor ON lead_status_history(actor_type, actor_id);

-- 9. AUDIT LOGS
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    timestamp TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actor_type actor_type NOT NULL,
    actor_id VARCHAR(100) NOT NULL,
    action VARCHAR(100) NOT NULL,
    target_type VARCHAR(50) NOT NULL,
    target_id VARCHAR(100) NOT NULL,
    ip_address_hashed VARCHAR(64) NULL,
    user_agent TEXT NULL,
    outcome audit_outcome NOT NULL DEFAULT 'SUCCESS',
    error_code VARCHAR(50) NULL,
    details JSONB NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp_desc ON audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_type, actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON audit_logs(target_type, target_id);

-- 10. ANALYTICS SOURCES
CREATE TABLE IF NOT EXISTS analytics_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_type analytics_source_type NOT NULL,
    display_name VARCHAR(100) NOT NULL,
    is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    credentials_vault_ref VARCHAR(255) NULL,
    sync_status sync_health NOT NULL DEFAULT 'NOT_CONFIGURED',
    last_successful_sync_at TIMESTAMPTZ NULL,
    error_details TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_analytics_sources_type UNIQUE (source_type)
);

-- 11. ANALYTICS METRIC RECORDS
CREATE TABLE IF NOT EXISTS analytics_metric_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id UUID NOT NULL REFERENCES analytics_sources(id) ON DELETE CASCADE,
    metric_key VARCHAR(100) NOT NULL,
    metric_value NUMERIC(16, 4) NOT NULL,
    dimensions JSONB NULL DEFAULT '{}'::jsonb,
    dimensions_hash VARCHAR(64) NOT NULL,
    reporting_period_start DATE NOT NULL,
    reporting_period_end DATE NOT NULL,
    granularity metric_granularity NOT NULL DEFAULT 'daily',
    synced_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_metric_record UNIQUE (source_id, metric_key, reporting_period_start, reporting_period_end, granularity, dimensions_hash)
);

CREATE INDEX IF NOT EXISTS idx_analytics_metrics_query ON analytics_metric_records(source_id, metric_key, reporting_period_start, reporting_period_end);
CREATE INDEX IF NOT EXISTS idx_analytics_metrics_period ON analytics_metric_records(reporting_period_start DESC);

-- 12. ANALYTICS SYNC HISTORY
CREATE TABLE IF NOT EXISTS analytics_sync_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id UUID NOT NULL REFERENCES analytics_sources(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ NULL,
    status sync_outcome NOT NULL DEFAULT 'SUCCESS',
    records_ingested INTEGER NOT NULL DEFAULT 0,
    error_log TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_analytics_sync_history_source ON analytics_sync_history(source_id, started_at DESC);

-- Triggers for automatic updated_at timestamp
CREATE OR REPLACE FUNCTION trigger_set_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS set_timestamp_users ON users;
CREATE TRIGGER set_timestamp_users BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION trigger_set_timestamp();

DROP TRIGGER IF EXISTS set_timestamp_service_accounts ON api_service_accounts;
CREATE TRIGGER set_timestamp_service_accounts BEFORE UPDATE ON api_service_accounts FOR EACH ROW EXECUTE FUNCTION trigger_set_timestamp();

DROP TRIGGER IF EXISTS set_timestamp_leads ON leads;
CREATE TRIGGER set_timestamp_leads BEFORE UPDATE ON leads FOR EACH ROW EXECUTE FUNCTION trigger_set_timestamp();

DROP TRIGGER IF EXISTS set_timestamp_analytics_sources ON analytics_sources;
CREATE TRIGGER set_timestamp_analytics_sources BEFORE UPDATE ON analytics_sources FOR EACH ROW EXECUTE FUNCTION trigger_set_timestamp();

