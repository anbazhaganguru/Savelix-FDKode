-- SAVELIX CRM Platform — Migration 003: Lead Source Normalization and Entry Point Tracking (Rollback / Down)

-- 1. Remove index on entry_point
DROP INDEX IF EXISTS idx_leads_entry_point;

-- 2. Drop entry_point column
ALTER TABLE leads DROP COLUMN IF EXISTS entry_point;

-- 3. Remap non-enum sources back to legacy enum values before type restoration
UPDATE leads
SET source = 'modal_appointment'
WHERE source::text NOT IN (
  'modal_appointment',
  'contact_page',
  'meta_ads',
  'google_ads',
  'internship_enquiry',
  'manual_crm',
  'phone_inquiry'
);

-- 4. Convert source back to original lead_source enum
ALTER TABLE leads ALTER COLUMN source DROP DEFAULT;
ALTER TABLE leads ALTER COLUMN source TYPE lead_source USING source::lead_source;
ALTER TABLE leads ALTER COLUMN source SET DEFAULT 'modal_appointment';
