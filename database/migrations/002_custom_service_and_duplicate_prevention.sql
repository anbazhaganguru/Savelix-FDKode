-- Migration 002: Custom Service Description and Safe Duplicate Prevention Constraints

-- 1. Add custom_service_description column to leads table
ALTER TABLE leads ADD COLUMN IF NOT EXISTS custom_service_description VARCHAR(255) NULL;

-- 2. Unique index on phone for active (non-anonymized) leads
CREATE UNIQUE INDEX IF NOT EXISTS uq_leads_active_phone ON leads(phone) WHERE is_anonymized = FALSE;

-- 3. Unique index on email for active (non-anonymized) leads where email is non-empty
CREATE UNIQUE INDEX IF NOT EXISTS uq_leads_active_email ON leads(LOWER(email)) WHERE is_anonymized = FALSE AND email IS NOT NULL AND email != '';

