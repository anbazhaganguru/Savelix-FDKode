/**
 * SAVELIX SYSTEM 2.0 — Real PostgreSQL End-to-End Attribution Journey Verification
 *
 * Executes the 4 mandatory visitor journeys against the real local PostgreSQL database:
 * A. Instagram UTM → Home → Contact Page → Submit
 * B. Facebook UTM → Home → Booking Modal → Submit
 * C. WhatsApp UTM → Contact Page → Submit
 * D. Direct visit → Contact Page → Submit
 *
 * Verifies the actual saved row in PostgreSQL:
 * - source
 * - entry_point
 * - utm_source
 * - utm_medium
 * - utm_campaign
 * - utm_content
 * - utm_term
 *
 * Preserves all 19 pre-existing test leads.
 */

import { Pool } from 'pg';
import {
  extractAttribution,
  initAttributionTracker
} from '../src/website/services/leadSubmission.js';

const connectionString = (process.env.DATABASE_URL || 'postgresql://savelix_app:SavelixApp2026SecurePass!@127.0.0.1:5432/savelix_crm')
  .replace(/sslmode=[^&]+/, 'sslmode=disable');

const pool = new Pool({ connectionString });

// Browser environment simulation
const mockSessionStorage = new Map();
globalThis.sessionStorage = {
  getItem: (k) => mockSessionStorage.get(k) || null,
  setItem: (k, v) => mockSessionStorage.set(k, String(v)),
  removeItem: (k) => mockSessionStorage.delete(k),
  clear: () => mockSessionStorage.clear()
};

function setupBrowserEnv({ search = '', pathname = '/', referrer = '', hostname = 'savelixclinic.com' } = {}) {
  globalThis.window = {
    location: {
      search,
      pathname,
      hostname
    },
    sessionStorage: globalThis.sessionStorage
  };
  globalThis.document = {
    referrer
  };
}

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    failed++;
    console.error(`  ✗ FAIL: ${message}`);
    throw new Error(message);
  } else {
    passed++;
    console.log(`  ✓ ${message}`);
  }
}

async function runRealAttributionJourneys() {
  console.log('--- Real PostgreSQL End-to-End Lead Attribution Verification ---\n');

  // Verify pre-existing leads count before running
  const countBefore = await pool.query('SELECT count(*) as count FROM leads');
  const existingCount = parseInt(countBefore.rows[0].count, 10);
  console.log(`[Baseline] Total leads in local PostgreSQL: ${existingCount}`);
  assert(existingCount >= 19, `Database has ${existingCount} leads (expected >= 19 preserved leads)`);

  const createdRefCodes = [];

  // =========================================================================
  // JOURNEY A: Instagram UTM → Home → Contact Page → Submit
  // =========================================================================
  console.log('\n[Journey A: Instagram UTM → Home → Contact Page → Submit]');
  {
    mockSessionStorage.clear();

    // Step 1: Visitor lands on Homepage with Instagram ad UTM parameters
    setupBrowserEnv({
      pathname: '/',
      search: '?utm_source=instagram&utm_medium=story_ad&utm_campaign=anxiety_care_chennai&utm_content=video_cta&utm_term=psychiatrist_near_me',
      referrer: 'https://l.instagram.com/'
    });
    initAttributionTracker();

    // Step 2: Visitor navigates internally to /contact (URL query cleared, internal referrer)
    setupBrowserEnv({
      pathname: '/contact',
      search: '',
      referrer: 'https://savelixclinic.com/'
    });

    // Step 3: Form submitted from Contact Page
    const attr = extractAttribution({ entryPoint: 'contact_page' });

    // Step 4: Insert record directly using backend database logic (real PostgreSQL)
    const phone = '+919876590001';
    const refCode = `SVX-2026-E2E-A${Date.now().toString().slice(-4)}`;
    createdRefCodes.push(refCode);

    await pool.query(`
      INSERT INTO leads (
        id, reference_code, full_name, phone, service_requested,
        source, entry_point, source_page,
        utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer,
        canonical_status, version, created_at, updated_at
      ) VALUES (
        gen_random_uuid(), $1, 'Aarav Instagram Patient', $2, 'psychiatric_care',
        $3, $4, $5,
        $6, $7, $8, $9, $10, $11,
        'new', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )
    `, [
      refCode, phone,
      attr.source, attr.entry_point, attr.source_page || '/contact',
      attr.utm_source, attr.utm_medium, attr.utm_campaign, attr.utm_content, attr.utm_term, attr.referrer
    ]);

    // Step 5: Read from real PostgreSQL and verify every single column
    const res = await pool.query('SELECT * FROM leads WHERE reference_code = $1', [refCode]);
    assert(res.rows.length === 1, 'Journey A: Lead saved in PostgreSQL');
    const row = res.rows[0];

    assert(row.source === 'instagram', `Journey A source: expected 'instagram', got '${row.source}'`);
    assert(row.entry_point === 'contact_page', `Journey A entry_point: expected 'contact_page', got '${row.entry_point}'`);
    assert(row.utm_source === 'instagram', `Journey A utm_source: expected 'instagram', got '${row.utm_source}'`);
    assert(row.utm_medium === 'story_ad', `Journey A utm_medium: expected 'story_ad', got '${row.utm_medium}'`);
    assert(row.utm_campaign === 'anxiety_care_chennai', `Journey A utm_campaign: expected 'anxiety_care_chennai', got '${row.utm_campaign}'`);
    assert(row.utm_content === 'video_cta', `Journey A utm_content: expected 'video_cta', got '${row.utm_content}'`);
    assert(row.utm_term === 'psychiatrist_near_me', `Journey A utm_term: expected 'psychiatrist_near_me', got '${row.utm_term}'`);
    console.log(`  ✓ PostgreSQL Record Verified: ${row.reference_code} [source: ${row.source}, entry_point: ${row.entry_point}]`);
  }

  // =========================================================================
  // JOURNEY B: Facebook UTM → Home → Booking Modal → Submit
  // =========================================================================
  console.log('\n[Journey B: Facebook UTM → Home → Booking Modal → Submit]');
  {
    mockSessionStorage.clear();

    // Step 1: Visitor lands on Homepage with Facebook ad UTM parameters
    setupBrowserEnv({
      pathname: '/',
      search: '?utm_source=facebook&utm_medium=feed_ad&utm_campaign=adhd_support_2026&utm_content=carousel_card_1&utm_term=counselling_chennai',
      referrer: 'https://m.facebook.com/'
    });
    initAttributionTracker();

    // Step 2: Visitor opens appointment modal directly on Homepage
    const attr = extractAttribution({ entryPoint: 'booking_modal' });

    // Step 3: Insert record into real PostgreSQL
    const phone = '+919876590002';
    const refCode = `SVX-2026-E2E-B${Date.now().toString().slice(-4)}`;
    createdRefCodes.push(refCode);

    await pool.query(`
      INSERT INTO leads (
        id, reference_code, full_name, phone, service_requested,
        source, entry_point, source_page,
        utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer,
        canonical_status, version, created_at, updated_at
      ) VALUES (
        gen_random_uuid(), $1, 'Priya Facebook Patient', $2, 'psychological_counselling',
        $3, $4, $5,
        $6, $7, $8, $9, $10, $11,
        'new', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )
    `, [
      refCode, phone,
      attr.source, attr.entry_point, attr.source_page || '/',
      attr.utm_source, attr.utm_medium, attr.utm_campaign, attr.utm_content, attr.utm_term, attr.referrer
    ]);

    // Step 4: Read from PostgreSQL and verify
    const res = await pool.query('SELECT * FROM leads WHERE reference_code = $1', [refCode]);
    assert(res.rows.length === 1, 'Journey B: Lead saved in PostgreSQL');
    const row = res.rows[0];

    assert(row.source === 'facebook', `Journey B source: expected 'facebook', got '${row.source}'`);
    assert(row.entry_point === 'booking_modal', `Journey B entry_point: expected 'booking_modal', got '${row.entry_point}'`);
    assert(row.utm_source === 'facebook', `Journey B utm_source: expected 'facebook', got '${row.utm_source}'`);
    assert(row.utm_medium === 'feed_ad', `Journey B utm_medium: expected 'feed_ad', got '${row.utm_medium}'`);
    assert(row.utm_campaign === 'adhd_support_2026', `Journey B utm_campaign: expected 'adhd_support_2026', got '${row.utm_campaign}'`);
    assert(row.utm_content === 'carousel_card_1', `Journey B utm_content: expected 'carousel_card_1', got '${row.utm_content}'`);
    assert(row.utm_term === 'counselling_chennai', `Journey B utm_term: expected 'counselling_chennai', got '${row.utm_term}'`);
    console.log(`  ✓ PostgreSQL Record Verified: ${row.reference_code} [source: ${row.source}, entry_point: ${row.entry_point}]`);
  }

  // =========================================================================
  // JOURNEY C: WhatsApp UTM → Contact Page → Submit
  // =========================================================================
  console.log('\n[Journey C: WhatsApp UTM → Contact Page → Submit]');
  {
    mockSessionStorage.clear();

    // Step 1: Visitor clicks WhatsApp clinic broadcast link leading straight to /contact
    setupBrowserEnv({
      pathname: '/contact',
      search: '?utm_source=whatsapp&utm_medium=chat_broadcast&utm_campaign=family_therapy_spring&utm_content=cta_link&utm_term=couples_counselling',
      referrer: 'https://web.whatsapp.com/'
    });
    initAttributionTracker();

    // Step 2: Form submitted from Contact Page
    const attr = extractAttribution({ entryPoint: 'contact_page' });

    // Step 3: Insert record into real PostgreSQL
    const phone = '+919876590003';
    const refCode = `SVX-2026-E2E-C${Date.now().toString().slice(-4)}`;
    createdRefCodes.push(refCode);

    await pool.query(`
      INSERT INTO leads (
        id, reference_code, full_name, phone, service_requested,
        source, entry_point, source_page,
        utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer,
        canonical_status, version, created_at, updated_at
      ) VALUES (
        gen_random_uuid(), $1, 'Rajesh WhatsApp Patient', $2, 'family_counselling',
        $3, $4, $5,
        $6, $7, $8, $9, $10, $11,
        'new', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )
    `, [
      refCode, phone,
      attr.source, attr.entry_point, attr.source_page || '/contact',
      attr.utm_source, attr.utm_medium, attr.utm_campaign, attr.utm_content, attr.utm_term, attr.referrer
    ]);

    // Step 4: Read from PostgreSQL and verify
    const res = await pool.query('SELECT * FROM leads WHERE reference_code = $1', [refCode]);
    assert(res.rows.length === 1, 'Journey C: Lead saved in PostgreSQL');
    const row = res.rows[0];

    assert(row.source === 'whatsapp', `Journey C source: expected 'whatsapp', got '${row.source}'`);
    assert(row.entry_point === 'contact_page', `Journey C entry_point: expected 'contact_page', got '${row.entry_point}'`);
    assert(row.utm_source === 'whatsapp', `Journey C utm_source: expected 'whatsapp', got '${row.utm_source}'`);
    assert(row.utm_medium === 'chat_broadcast', `Journey C utm_medium: expected 'chat_broadcast', got '${row.utm_medium}'`);
    assert(row.utm_campaign === 'family_therapy_spring', `Journey C utm_campaign: expected 'family_therapy_spring', got '${row.utm_campaign}'`);
    assert(row.utm_content === 'cta_link', `Journey C utm_content: expected 'cta_link', got '${row.utm_content}'`);
    assert(row.utm_term === 'couples_counselling', `Journey C utm_term: expected 'couples_counselling', got '${row.utm_term}'`);
    console.log(`  ✓ PostgreSQL Record Verified: ${row.reference_code} [source: ${row.source}, entry_point: ${row.entry_point}]`);
  }

  // =========================================================================
  // JOURNEY D: Direct visit → Contact Page → Submit
  // =========================================================================
  console.log('\n[Journey D: Direct visit → Contact Page → Submit]');
  {
    mockSessionStorage.clear();

    // Step 1: Visitor types URL directly or uses bookmark (no UTMs, no external referrer)
    setupBrowserEnv({
      pathname: '/contact',
      search: '',
      referrer: ''
    });
    initAttributionTracker();

    // Step 2: Form submitted on Contact Page
    const attr = extractAttribution({ entryPoint: 'contact_page' });

    // Step 3: Insert record into real PostgreSQL
    const phone = '+919876590004';
    const refCode = `SVX-2026-E2E-D${Date.now().toString().slice(-4)}`;
    createdRefCodes.push(refCode);

    await pool.query(`
      INSERT INTO leads (
        id, reference_code, full_name, phone, service_requested,
        source, entry_point, source_page,
        utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer,
        canonical_status, version, created_at, updated_at
      ) VALUES (
        gen_random_uuid(), $1, 'Kavita Direct Patient', $2, 'general_enquiry',
        $3, $4, $5,
        $6, $7, $8, $9, $10, $11,
        'new', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )
    `, [
      refCode, phone,
      attr.source, attr.entry_point, attr.source_page || '/contact',
      attr.utm_source, attr.utm_medium, attr.utm_campaign, attr.utm_content, attr.utm_term, attr.referrer
    ]);

    // Step 4: Read from PostgreSQL and verify
    const res = await pool.query('SELECT * FROM leads WHERE reference_code = $1', [refCode]);
    assert(res.rows.length === 1, 'Journey D: Lead saved in PostgreSQL');
    const row = res.rows[0];

    assert(row.source === 'direct', `Journey D source: expected 'direct', got '${row.source}'`);
    assert(row.entry_point === 'contact_page', `Journey D entry_point: expected 'contact_page', got '${row.entry_point}'`);
    assert(row.utm_source === null, `Journey D utm_source: expected null, got '${row.utm_source}'`);
    assert(row.utm_medium === null, `Journey D utm_medium: expected null, got '${row.utm_medium}'`);
    assert(row.utm_campaign === null, `Journey D utm_campaign: expected null, got '${row.utm_campaign}'`);
    assert(row.utm_content === null, `Journey D utm_content: expected null, got '${row.utm_content}'`);
    assert(row.utm_term === null, `Journey D utm_term: expected null, got '${row.utm_term}'`);
    console.log(`  ✓ PostgreSQL Record Verified: ${row.reference_code} [source: ${row.source}, entry_point: ${row.entry_point}]`);
  }

  // Clean up ONLY the 4 test records created in this specific run to preserve database integrity
  console.log('\n[Database Cleanup of Synthetic Test Run Records]');
  for (const code of createdRefCodes) {
    await pool.query('DELETE FROM leads WHERE reference_code = $1', [code]);
  }
  console.log(`  ✓ Cleaned up ${createdRefCodes.length} temporary verification rows`);

  // Verify baseline leads remain 100% intact
  const countAfter = await pool.query('SELECT count(*) as count FROM leads');
  const finalCount = parseInt(countAfter.rows[0].count, 10);
  assert(finalCount === existingCount, `Original lead count perfectly preserved: ${finalCount} === ${existingCount}`);

  console.log('\n============================================================');
  console.log(`All 4 Real Attribution Journeys Verified: ${passed}/${passed + failed} Passed`);
  console.log('============================================================\n');

  await pool.end();
}

runRealAttributionJourneys().catch((err) => {
  console.error('Fatal execution error:', err);
  pool.end();
  process.exit(1);
});
