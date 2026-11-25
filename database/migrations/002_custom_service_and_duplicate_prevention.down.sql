-- Migration 002 Rollback: Custom Service Description and Safe Duplicate Prevention Constraints

DROP INDEX IF EXISTS uq_leads_active_email;
DROP INDEX IF EXISTS uq_leads_active_phone;
ALTER TABLE leads DROP COLUMN IF EXISTS custom_service_description;

