-- SAVELIX CRM Platform — Migration 003: Lead Source Normalization and Entry Point Tracking (Forward)

-- 1. Add entry_point column with default 'booking_modal'
ALTER TABLE leads ADD COLUMN IF NOT EXISTS entry_point VARCHAR(50) NOT NULL DEFAULT 'booking_modal';

-- 2. Create index on entry_point for high-performance triage and KPI aggregations
CREATE INDEX IF NOT EXISTS idx_leads_entry_point ON leads(entry_point);

-- 3. Convert source column to VARCHAR(50) to support all normalized source values dynamically
ALTER TABLE leads ALTER COLUMN source DROP DEFAULT;
ALTER TABLE leads ALTER COLUMN source TYPE VARCHAR(50) USING source::VARCHAR;
ALTER TABLE leads ALTER COLUMN source SET DEFAULT 'website';

-- 4. Backfill existing legacy source records to cleanly separate source from entry_point
UPDATE leads
SET entry_point = 'booking_modal',
    source = CASE
      WHEN utm_source IS NOT NULL AND utm_source != '' THEN LOWER(utm_source)
      ELSE 'website'
    END
WHERE source = 'modal_appointment';

UPDATE leads
SET entry_point = 'contact_page',
    source = CASE
      WHEN utm_source IS NOT NULL AND utm_source != '' THEN LOWER(utm_source)
      ELSE 'website'
    END
WHERE source = 'contact_page';

UPDATE leads
SET entry_point = 'website_form',
    source = 'facebook'
WHERE source = 'meta_ads';

UPDATE leads
SET entry_point = 'website_form',
    source = 'google'
WHERE source = 'google_ads';

UPDATE leads
SET entry_point = 'other',
    source = 'other'
WHERE source IN ('internship_enquiry', 'manual_crm', 'phone_inquiry');
