# SAVELIX CRM Platform — Database Schema & Data Model Specification

**Document:** `docs/database-schema.md`  
**Phase:** Phase 1 (Architecture, Data Model & API Contracts — Remediated Specification)  
**Database Engine:** PostgreSQL 16+ (Standard SQL with ACID Guarantees)  
**Status:** Living Specification / Remediated for Phase 1 Gate Sign-Off  
**Last Updated:** 2026-10-28  
**Master Charter:** [`AGENTS.md`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/AGENTS.md)  
**Remediation Log:** [`docs/PHASE_1_REMEDIATION_LOG.md`](../history/PHASE_1_REMEDIATION_LOG.md)

---

## 1. Database Design Overview & Principles

The SAVELIX database is the **single authoritative source of truth** for all lead identities, current statuses, and clinical inquiry records. 

### Design Principles:
1. **Strict Relational Integrity:** Enforced foreign key constraints (`ON DELETE RESTRICT` for clinical data to prevent accidental cascading deletion).
2. **Durability & Non-Destructive Mutations:** Lead status updates NEVER overwrite previous states; every change appends an immutable event to `lead_status_history`.
3. **Optimistic Concurrency Control:** Every lead record maintains an integer `version` incremented on every update to prevent race conditions between the CRM UI and the Leads Monitoring app.
4. **Healthcare Privacy & PII Protection:** Sensitive clinical notes are encrypted at rest using versioned AES-256-GCM (`enc:v1:<kid>:<iv>:<tag>:<ciphertext>`). Passwords, session tokens, OTPs, recovery codes, and API keys are stored exclusively as one-way cryptographic hashes.
5. **Persistent Idempotency:** State-mutating endpoints enforce idempotency through an atomic `idempotency_keys` table with 24-hour expiration.
6. **Disaster Recovery & Break-Glass Storage:** Pre-hashed emergency recovery codes (`user_recovery_codes`) stored for authorized administrators.
7. **Logical Analytics Isolation:** Marketing and website analytics metrics are isolated in dedicated tables (`analytics_*`), utilizing deterministic dimension hashing rather than raw JSONB uniqueness.
8. **Privacy-Preserving Erasure:** An explicit PII anonymization protocol (`is_anonymized = TRUE`) satisfies statutory right-to-erasure requests while preserving epidemiological reporting and referential integrity.

---

## 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    USERS ||--o{ USER_SESSIONS : "authenticates"
    USERS ||--o{ OTP_CHALLENGES : "issues"
    USERS ||--o{ USER_RECOVERY_CODES : "holds emergency"
    USERS ||--o{ LEADS : "assigned to"
    USERS ||--o{ AUDIT_LOGS : "performs"
    
    API_SERVICE_ACCOUNTS ||--o{ AUDIT_LOGS : "performs"
    API_SERVICE_ACCOUNTS ||--o{ LEAD_STATUS_HISTORY : "mutates"

    LEADS ||--|{ LEAD_STATUS_HISTORY : "tracks transitions"
    LEADS ||--o{ AUDIT_LOGS : "targeted by"

    ANALYTICS_SOURCES ||--o{ ANALYTICS_METRIC_RECORDS : "records"
    ANALYTICS_SOURCES ||--o{ ANALYTICS_SYNC_HISTORY : "executes"

    IDEMPOTENCY_KEYS {
        varchar key PK
        varchar request_hash
        integer response_status
        jsonb response_body
        timestamptz expires_at
        timestamptz created_at
    }

    USERS {
        uuid id PK
        varchar email UK
        varchar password_hash
        varchar full_name
        varchar phone_e164
        user_role role
        boolean is_active
        integer failed_login_attempts
        timestamptz locked_until
        timestamptz created_at
        timestamptz updated_at
    }

    USER_RECOVERY_CODES {
        uuid id PK
        uuid user_id FK
        varchar code_hash UK
        boolean is_used
        timestamptz used_at
        timestamptz created_at
    }

    USER_SESSIONS {
        uuid id PK
        uuid user_id FK
        varchar session_token_hash UK
        inet ip_address
        text user_agent
        timestamptz expires_at
        timestamptz last_accessed_at
        boolean is_revoked
        timestamptz created_at
    }

    OTP_CHALLENGES {
        uuid id PK
        uuid user_id FK
        varchar challenge_token_hash UK
        varchar otp_hash
        varchar purpose
        integer attempts
        integer max_attempts
        timestamptz expires_at
        boolean is_verified
        timestamptz verified_at
        timestamptz resend_available_at
        timestamptz created_at
    }

    API_SERVICE_ACCOUNTS {
        uuid id PK
        varchar service_name UK
        varchar client_id UK
        varchar secret_hash
        varchar previous_secret_hash
        timestamptz previous_secret_expires_at
        service_role role
        text[] permitted_scopes
        boolean is_active
        integer rate_limit_per_minute
        timestamptz last_used_at
        timestamptz created_at
        timestamptz updated_at
    }

    LEADS {
        uuid id PK
        varchar reference_code UK
        varchar full_name
        varchar phone
        varchar email
        service_offering service_requested
        text clinical_notes_encrypted
        lead_source source
        varchar source_page
        varchar utm_source
        varchar utm_medium
        varchar utm_campaign
        varchar utm_content
        varchar utm_term
        text referrer
        varchar ip_hash
        lead_status canonical_status
        uuid assigned_to_user_id FK
        boolean is_anonymized
        integer version
        timestamptz created_at
        timestamptz updated_at
    }

    LEAD_STATUS_HISTORY {
        uuid id PK
        uuid lead_id FK
        lead_status from_status
        lead_status to_status
        actor_type actor_type
        varchar actor_id
        text reason
        jsonb metadata
        timestamptz created_at
    }

    AUDIT_LOGS {
        uuid id PK
        timestamptz timestamp
        actor_type actor_type
        varchar actor_id
        varchar action
        varchar target_type
        varchar target_id
        varchar ip_address_hashed
        text user_agent
        audit_outcome outcome
        varchar error_code
        jsonb details
    }

    ANALYTICS_SOURCES {
        uuid id PK
        analytics_source_type source_type UK
        varchar display_name
        boolean is_enabled
        varchar credentials_vault_ref
        sync_health sync_status
        timestamptz last_successful_sync_at
        text error_details
        timestamptz created_at
        timestamptz updated_at
    }

    ANALYTICS_METRIC_RECORDS {
        uuid id PK
        uuid source_id FK
        varchar metric_key
        numeric metric_value
        jsonb dimensions
        varchar dimensions_hash
        date reporting_period_start
        date reporting_period_end
        metric_granularity granularity
        timestamptz synced_at
    }

    ANALYTICS_SYNC_HISTORY {
        uuid id PK
        uuid source_id FK
        timestamptz started_at
        timestamptz completed_at
        sync_outcome status
        integer records_ingested
        text error_log
    }
```

---

## 3. Custom Enumerations

```sql
-- User and Security Roles
CREATE TYPE user_role AS ENUM (
    'super_admin',            -- Clinic Director (full access, audits, user management)
    'admin',                  -- Clinic Administrator (lead management, status, analytics)
    'clinical_coordinator'    -- Intake Triage Nurse / Receptionist (lead view, status update)
);

CREATE TYPE service_role AS ENUM (
    'monitoring_service'      -- Machine-to-Machine service identity for Leads Monitoring app
);

CREATE TYPE actor_type AS ENUM (
    'admin_user',             -- Human CRM administrative user
    'monitoring_service',     -- External Leads Monitoring application
    'system'                  -- Automated cron worker / webhook / ingestion pipeline
);

CREATE TYPE audit_outcome AS ENUM (
    'SUCCESS',
    'FAILURE'
);

-- Canonical Lead Statuses (Master State Machine)
CREATE TYPE lead_status AS ENUM (
    'new',                    -- Freshly submitted from website; unreviewed
    'contacted',              -- Coordinator initiated contact via phone/WhatsApp
    'follow_up',              -- Patient requested follow-up at specific date/time
    'converted',              -- Booked appointment / admitted for care
    'not_interested',         -- Patient declined services after initial contact
    'unreachable',            -- Phone unanswered after standard retry protocol (3 attempts)
    'rejected',               -- Out of scope / non-psychiatric inquiry / duplicate
    'completed'               -- Intake consultation finished / case closed
);

-- Lead Acquisition Source
CREATE TYPE lead_source AS ENUM (
    'modal_appointment',      -- Submitted via global AppointmentModal.jsx
    'contact_page',           -- Submitted via /contact page form
    'internship_enquiry',     -- Education & internship inquiry
    'manual_crm',             -- Manually created by receptionist in CRM UI
    'phone_inquiry',          -- Logged by receptionist from inbound call
    'meta_ads',               -- Future Meta Lead Ads webhook
    'google_ads'              -- Future Google Ads webhook
);

-- Clinical Services Offered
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

-- Analytics Engine Types
CREATE TYPE analytics_source_type AS ENUM (
    'ga4',
    'google_ads',
    'meta_ads',
    'meta_organic',
    'youtube'
);

CREATE TYPE sync_health AS ENUM (
    'HEALTHY',
    'DEGRADED',
    'ERROR',
    'NOT_CONFIGURED'
);

CREATE TYPE sync_outcome AS ENUM (
    'SUCCESS',
    'PARTIAL',
    'FAILED'
);

CREATE TYPE metric_granularity AS ENUM (
    'daily',
    'weekly',
    'monthly',
    'lifetime'
);
```

---

## 4. Complete PostgreSQL 16+ DDL Specification (Remediated)

```sql
-- Enable cryptographic extension for UUID and hashing functions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. USERS & ACCESS CONTROL (CRM Administrators & Clinical Coordinators)
-- ============================================================================
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,           -- Argon2id hash ($argon2id$v=19$m=65536,t=3,p=4$...)
    full_name VARCHAR(150) NOT NULL,
    phone_e164 VARCHAR(20) NOT NULL,              -- Approved management phone for 2FA OTP (+91...)
    role user_role NOT NULL DEFAULT 'clinical_coordinator',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_users_email UNIQUE (email)
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_role ON users(role);

-- ============================================================================
-- 2. USER RECOVERY CODES (Disaster Recovery & Phone Loss Emergency Access)
-- ============================================================================
CREATE TABLE user_recovery_codes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash VARCHAR(64) NOT NULL,                -- SHA-256 hash of single-use 10-char alphanumeric code
    is_used BOOLEAN NOT NULL DEFAULT FALSE,
    used_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_recovery_codes_hash UNIQUE (code_hash)
);

CREATE INDEX idx_user_recovery_codes_lookup ON user_recovery_codes(user_id, is_used);

-- ============================================================================
-- 3. USER SESSIONS (Server-Managed Stateful Sessions)
-- ============================================================================
CREATE TABLE user_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_token_hash VARCHAR(64) NOT NULL,       -- SHA-256 hash of random 256-bit cookie token
    ip_address INET NULL,
    user_agent TEXT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_user_sessions_token_hash UNIQUE (session_token_hash)
);

CREATE INDEX idx_user_sessions_user_id ON user_sessions(user_id);
CREATE INDEX idx_user_sessions_expires_at ON user_sessions(expires_at) WHERE is_revoked = FALSE;

-- ============================================================================
-- 4. OTP CHALLENGES (Two-Factor Authentication Step-Up)
-- ============================================================================
CREATE TABLE otp_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenge_token_hash VARCHAR(64) NOT NULL,     -- SHA-256 hash of opaque or signed challenge token
    otp_hash VARCHAR(64) NOT NULL,                 -- SHA-256 hash of 6-digit numeric OTP
    purpose VARCHAR(50) NOT NULL DEFAULT 'admin_login',
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    expires_at TIMESTAMPTZ NOT NULL,               -- +5 minutes from creation
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    verified_at TIMESTAMPTZ NULL,
    resend_available_at TIMESTAMPTZ NOT NULL,      -- Cooldown enforcement (+60s)
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_otp_challenges_token UNIQUE (challenge_token_hash)
);

CREATE INDEX idx_otp_challenges_user_id ON otp_challenges(user_id);
CREATE INDEX idx_otp_challenges_lookup ON otp_challenges(challenge_token_hash, is_verified, expires_at);

-- ============================================================================
-- 5. API SERVICE ACCOUNTS (Machine-to-Machine Monitoring App Authentication)
-- ============================================================================
CREATE TABLE api_service_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    service_name VARCHAR(100) NOT NULL,            -- e.g. 'external_leads_monitoring_app'
    client_id VARCHAR(64) NOT NULL,                -- Public identifier
    secret_hash VARCHAR(64) NOT NULL,              -- SHA-256 hash of primary high-entropy API key
    previous_secret_hash VARCHAR(64) NULL,         -- Grace-period secondary secret during rotation
    previous_secret_expires_at TIMESTAMPTZ NULL,   -- Expiry timestamp for prior secret (e.g. +48h)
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

-- ============================================================================
-- 6. IDEMPOTENCY KEYS (Duplicate Submission & Distributed Retry Defense)
-- ============================================================================
CREATE TABLE idempotency_keys (
    key VARCHAR(64) PRIMARY KEY,                   -- Client-supplied UUID / idempotency key
    request_hash VARCHAR(64) NOT NULL,             -- SHA-256 hash of endpoint + normalized payload
    response_status INTEGER NOT NULL,              -- Cached HTTP status code (e.g. 201)
    response_body JSONB NOT NULL,                  -- Cached response payload returned on retry
    expires_at TIMESTAMPTZ NOT NULL,               -- 24 hours TTL
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_idempotency_keys_expires_at ON idempotency_keys(expires_at);

-- ============================================================================
-- 7. CANONICAL LEADS (Single Source of Truth)
-- ============================================================================
CREATE TABLE leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_code VARCHAR(32) NOT NULL,           -- Public, unique, unguessable ref code (e.g. SVX-2026-X9K2L)
    full_name VARCHAR(150) NOT NULL,
    phone VARCHAR(25) NOT NULL,                    -- E.164 normalized phone (+91...)
    email VARCHAR(255) NULL,                       -- Lowercase normalized email
    service_requested service_offering NOT NULL,
    -- AES-256-GCM ciphertext envelope: enc:v1:<kid>:<iv_b64>:<tag_b64>:<ciphertext_b64>
    clinical_notes_encrypted TEXT NULL,
    source lead_source NOT NULL DEFAULT 'modal_appointment',
    source_page VARCHAR(255) NULL,                 -- e.g. '/services/substance-use-support'
    utm_source VARCHAR(100) NULL,
    utm_medium VARCHAR(100) NULL,
    utm_campaign VARCHAR(150) NULL,
    utm_content VARCHAR(150) NULL,
    utm_term VARCHAR(150) NULL,
    referrer TEXT NULL,
    ip_hash VARCHAR(64) NULL,                      -- Pseudonymized SHA-256 hash of client IP
    user_agent TEXT NULL,
    canonical_status lead_status NOT NULL DEFAULT 'new',
    assigned_to_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    is_anonymized BOOLEAN NOT NULL DEFAULT FALSE,  -- True when PII expunged per right-to-erasure
    version INTEGER NOT NULL DEFAULT 1,            -- Optimistic locking counter
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_leads_reference_code UNIQUE (reference_code)
);

CREATE INDEX idx_leads_canonical_status ON leads(canonical_status);
CREATE INDEX idx_leads_created_at_desc ON leads(created_at DESC);
CREATE INDEX idx_leads_status_created ON leads(canonical_status, created_at DESC);
CREATE INDEX idx_leads_phone ON leads(phone);
CREATE INDEX idx_leads_email ON leads(email) WHERE email IS NOT NULL;
CREATE INDEX idx_leads_assigned ON leads(assigned_to_user_id);
CREATE INDEX idx_leads_source ON leads(source);
CREATE INDEX idx_leads_anonymized ON leads(is_anonymized) WHERE is_anonymized = TRUE;

-- ============================================================================
-- 8. LEAD STATUS HISTORY (Durable Append-Only Lifecycle Audit)
-- ============================================================================
CREATE TABLE lead_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE RESTRICT,
    from_status lead_status NULL,                  -- NULL for initial 'new' status creation
    to_status lead_status NOT NULL,
    actor_type actor_type NOT NULL,
    actor_id VARCHAR(100) NOT NULL,                -- User UUID, Service Account ID, or 'system'
    reason TEXT NULL,                              -- Clinical reason for rejection, follow-up, etc.
    metadata JSONB NULL DEFAULT '{}'::jsonb,        -- Extensible context (e.g. call duration, notes)
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_lead_status_history_lead_id ON lead_status_history(lead_id, created_at ASC);
CREATE INDEX idx_lead_status_history_to_status ON lead_status_history(to_status);
CREATE INDEX idx_lead_status_history_actor ON lead_status_history(actor_type, actor_id);

-- ============================================================================
-- 9. AUDIT LOGS (Security & Administrative Action Journal)
-- ============================================================================
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    timestamp TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actor_type actor_type NOT NULL,
    actor_id VARCHAR(100) NOT NULL,
    action VARCHAR(100) NOT NULL,                  -- e.g. 'auth.login.success', 'lead.view_notes', 'lead.status_update'
    target_type VARCHAR(50) NOT NULL,              -- e.g. 'lead', 'user', 'session'
    target_id VARCHAR(100) NOT NULL,
    ip_address_hashed VARCHAR(64) NULL,
    user_agent TEXT NULL,
    outcome audit_outcome NOT NULL DEFAULT 'SUCCESS',
    error_code VARCHAR(50) NULL,
    details JSONB NULL DEFAULT '{}'::jsonb          -- Sanitized structured metadata (NO SECRETS/PII)
);

CREATE INDEX idx_audit_logs_timestamp_desc ON audit_logs(timestamp DESC);
CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_type, actor_id);
CREATE INDEX idx_audit_logs_action ON audit_logs(action);
CREATE INDEX idx_audit_logs_target ON audit_logs(target_type, target_id);

-- ============================================================================
-- 10. ANALYTICS SOURCES (Logical Analytics Registry)
-- ============================================================================
CREATE TABLE analytics_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_type analytics_source_type NOT NULL,
    display_name VARCHAR(100) NOT NULL,
    is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    credentials_vault_ref VARCHAR(255) NULL,       -- Pointer to encrypted secrets manager/vault key
    sync_status sync_health NOT NULL DEFAULT 'NOT_CONFIGURED',
    last_successful_sync_at TIMESTAMPTZ NULL,
    error_details TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_analytics_sources_type UNIQUE (source_type)
);

-- ============================================================================
-- 11. ANALYTICS METRIC RECORDS (Partitioned Logical Storage with Hash Constraint)
-- ============================================================================
CREATE TABLE analytics_metric_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id UUID NOT NULL REFERENCES analytics_sources(id) ON DELETE CASCADE,
    metric_key VARCHAR(100) NOT NULL,              -- e.g. 'impressions', 'clicks', 'conversions', 'spend_inr'
    metric_value NUMERIC(16, 4) NOT NULL,
    dimensions JSONB NULL DEFAULT '{}'::jsonb,      -- Full descriptive dimensions
    -- SHA-256 hash of canonicalized dimensions JSON string for robust uniqueness
    dimensions_hash VARCHAR(64) NOT NULL,
    reporting_period_start DATE NOT NULL,
    reporting_period_end DATE NOT NULL,
    granularity metric_granularity NOT NULL DEFAULT 'daily',
    synced_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_metric_record UNIQUE (source_id, metric_key, reporting_period_start, reporting_period_end, granularity, dimensions_hash)
);

CREATE INDEX idx_analytics_metrics_query ON analytics_metric_records(source_id, metric_key, reporting_period_start, reporting_period_end);
CREATE INDEX idx_analytics_metrics_period ON analytics_metric_records(reporting_period_start DESC);

-- ============================================================================
-- 12. ANALYTICS SYNC HISTORY (Batch Execution Log)
-- ============================================================================
CREATE TABLE analytics_sync_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id UUID NOT NULL REFERENCES analytics_sources(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ NULL,
    status sync_outcome NOT NULL DEFAULT 'SUCCESS',
    records_ingested INTEGER NOT NULL DEFAULT 0,
    error_log TEXT NULL
);

CREATE INDEX idx_analytics_sync_history_source ON analytics_sync_history(source_id, started_at DESC);

-- ============================================================================
-- DATABASE TRIGGERS (Automated updated_at timestamp maintenance)
-- ============================================================================
CREATE OR REPLACE FUNCTION trigger_set_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER set_timestamp_users
BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION trigger_set_timestamp();

CREATE TRIGGER set_timestamp_service_accounts
BEFORE UPDATE ON api_service_accounts
FOR EACH ROW EXECUTE FUNCTION trigger_set_timestamp();

CREATE TRIGGER set_timestamp_leads
BEFORE UPDATE ON leads
FOR EACH ROW EXECUTE FUNCTION trigger_set_timestamp();

CREATE TRIGGER set_timestamp_analytics_sources
BEFORE UPDATE ON analytics_sources
FOR EACH ROW EXECUTE FUNCTION trigger_set_timestamp();
```

---

## 5. Versioned Key Rotation & Re-Encryption Specification

To prevent data corruption during routine annual key rotations or compromise events, patient clinical notes are stored using an explicit key versioning envelope:

```text
Format: enc:v1:<key_id>:<iv_base64>:<auth_tag_base64>:<ciphertext_base64>
Example: enc:v1:kid_2026_v1:7fA1...:9kL2...:x8P0...
```

### Encryption Key Ring & Rotation Workflow
1. **Server Key Ring:** The backend loads an active key ID (`ACTIVE_ENCRYPTION_KEY_ID=kid_2027_v1`) and a key ring dictionary (`ENCRYPTION_KEY_RING={"kid_2026_v1": "...", "kid_2027_v1": "..."}`) from secure environment secrets.
2. **Encryption:** All new patient inquiries are encrypted using the active key ID (`kid_2027_v1`).
3. **Decryption:** The decryption engine inspects the prefix `<key_id>` from the ciphertext string, fetches the corresponding key from the key ring, and authenticates/decrypts the notes.
4. **Zero-Downtime Re-Encryption Migration:**
   A background migration utility can be triggered to re-encrypt legacy rows:
   ```sql
   -- Identify rows needing re-encryption
   SELECT id, clinical_notes_encrypted FROM leads 
   WHERE clinical_notes_encrypted NOT LIKE 'enc:v1:kid_2027_v1:%'
   FOR UPDATE SKIP LOCKED;
   ```
   The utility decrypts with the historical key (`kid_2026_v1`), re-encrypts with the current active key (`kid_2027_v1`), and updates the database row atomically.

---

## 6. Privacy-Preserving Erasure & Retention Policy

### 6.1 Right-to-Erasure Procedure (India DPDP Act & International Privacy Frameworks)
Under data protection regulations, patients have the right to request deletion of personal data. However, medical record keeping regulations (such as the Clinical Establishments Act and medical council guidelines) require maintaining clinical triage logs for statutory periods. Furthermore, hard-deleting records in `leads` violates the `ON DELETE RESTRICT` constraint on `lead_status_history`.

To reconcile privacy rights with regulatory retention and relational integrity, the platform enforces an **Anonymization Procedure**:
1. **PII Expungement:**
   ```sql
   UPDATE leads
   SET full_name = 'REDACTED',
       phone = '+910000000000',
       email = NULL,
       clinical_notes_encrypted = NULL,
       source_page = NULL,
       utm_source = NULL,
       utm_medium = NULL,
       utm_campaign = NULL,
       utm_content = NULL,
       utm_term = NULL,
       referrer = NULL,
       ip_hash = NULL,
       user_agent = NULL,
       is_anonymized = TRUE,
       version = version + 1,
       updated_at = NOW()
   WHERE id = $1 AND is_anonymized = FALSE;
   ```
2. **Audit Append:**
   A record is appended to `lead_status_history`:
   - `from_status`: current status
   - `to_status`: current status (or `rejected` if requested prior to conversion)
   - `actor_type`: `'admin_user'`
   - `reason`: `'Right-to-erasure request processed; patient PII permanently expunged per privacy policy'`
3. **Legal Disclaimer:**
   *Note: Statutory retention rules vary by jurisdiction and clinical specialty. This anonymization procedure is documented as an architectural capability and must be formally reviewed and approved by clinic legal counsel prior to production launch.*

### 6.2 Automated TTL Purge Policies
To prevent database bloating and limit residual risk from stale operational tokens, the backend executes scheduled cleanup queries (e.g. daily cron at 03:00 UTC):
1. **Expired Sessions:**
   ```sql
   DELETE FROM user_sessions WHERE expires_at < NOW() - INTERVAL '30 days';
   ```
2. **Expired OTP Challenges:**
   ```sql
   DELETE FROM otp_challenges WHERE expires_at < NOW() - INTERVAL '7 days';
   ```
3. **Expired Idempotency Keys:**
   ```sql
   DELETE FROM idempotency_keys WHERE expires_at < NOW();
   ```
4. **Historical Audit Logs & Clinical Inquiries:**
   Audit logs are retained for 3 years. Non-anonymized clinical inquiry leads are retained for 5 years per clinical compliance standards.
