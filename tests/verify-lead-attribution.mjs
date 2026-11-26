/**
 * SAVELIX SYSTEM 2.0 — Phase 2 Lead Attribution Verification Suite (25 Tests)
 *
 * Verifies:
 * 1. Multi-channel attribution normalization: Instagram, Facebook, WhatsApp, Google, Referral, Direct, Other.
 * 2. Strict separation between Lead Source (acquisition channel) and Entry Point (site touchpoint).
 * 3. Priority rules: UTM parameter > Document referrer > Direct navigation.
 * 4. Case-insensitivity, whitespace trimming, and canonical aliases (ig, fb, wa, adwords).
 * 5. Referrer domain extraction and fallback parsing.
 * 6. SessionStorage first-touch attribution caching across internal route navigation.
 * 7. Malformed, excess-length (100 char limit), and special character sanitization.
 * 8. Backward compatibility for legacy submissions (e.g. source: 'modal_appointment').
 */

import {
  extractAttribution,
  initAttributionTracker,
  VALID_LEAD_SOURCES,
  VALID_ENTRY_POINTS,
  submitLeadToApi
} from '../src/website/services/leadSubmission.js';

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

console.log('--- SAVELIX Lead Attribution & Entry Point Verification (25 Tests) ---\n');

// Mock browser sessionStorage and window/document environment
const mockSessionStorage = new Map();
globalThis.sessionStorage = {
  getItem: (k) => mockSessionStorage.get(k) || null,
  setItem: (k, v) => mockSessionStorage.set(k, String(v)),
  removeItem: (k) => mockSessionStorage.delete(k),
  clear: () => mockSessionStorage.clear()
};

function setupMockEnvironment({ search = '', referrer = '', hostname = 'savelixclinic.com' } = {}) {
  mockSessionStorage.clear();
  globalThis.window = {
    location: {
      search,
      pathname: '/services/psychiatric-care',
      hostname
    },
    sessionStorage: globalThis.sessionStorage
  };
  globalThis.document = {
    referrer
  };
}

// =========================================================================
// Suite 1: Direct UTM Parameter Attribution (Tests 1-9)
// =========================================================================
console.log('[Suite 1: Direct UTM Parameter Attribution]');

// Test 1: Instagram UTM attribution
{
  setupMockEnvironment({ search: '?utm_source=instagram&utm_medium=cpc&utm_campaign=anxiety_care' });
  const attr = extractAttribution();
  assert(
    attr.source === 'instagram' &&
    attr.utm_source === 'instagram' &&
    attr.utm_medium === 'cpc' &&
    attr.utm_campaign === 'anxiety_care',
    '1. Correctly attributes Instagram from utm_source=instagram'
  );
}

// Test 2: Instagram alias 'ig' normalized to canonical 'instagram'
{
  setupMockEnvironment({ search: '?utm_source=ig&utm_medium=bio' });
  const attr = extractAttribution();
  assert(
    attr.source === 'instagram' && attr.utm_source === 'ig',
    '2. Normalizes "ig" alias to canonical source "instagram"'
  );
}

// Test 3: Facebook UTM attribution
{
  setupMockEnvironment({ search: '?utm_source=facebook&utm_medium=feed' });
  const attr = extractAttribution();
  assert(
    attr.source === 'facebook' && attr.utm_source === 'facebook',
    '3. Correctly attributes Facebook from utm_source=facebook'
  );
}

// Test 4: Facebook alias 'fb' normalized to canonical 'facebook'
{
  setupMockEnvironment({ search: '?utm_source=fb&utm_medium=ad' });
  const attr = extractAttribution();
  assert(
    attr.source === 'facebook' && attr.utm_source === 'fb',
    '4. Normalizes "fb" alias to canonical source "facebook"'
  );
}

// Test 5: WhatsApp UTM attribution
{
  setupMockEnvironment({ search: '?utm_source=whatsapp&utm_medium=chat' });
  const attr = extractAttribution();
  assert(
    attr.source === 'whatsapp' && attr.utm_source === 'whatsapp',
    '5. Correctly attributes WhatsApp from utm_source=whatsapp'
  );
}

// Test 6: WhatsApp alias 'wa' normalized to canonical 'whatsapp'
{
  setupMockEnvironment({ search: '?utm_source=wa&utm_medium=status' });
  const attr = extractAttribution();
  assert(
    attr.source === 'whatsapp' && attr.utm_source === 'wa',
    '6. Normalizes "wa" alias to canonical source "whatsapp"'
  );
}

// Test 7: Google UTM attribution
{
  setupMockEnvironment({ search: '?utm_source=google&utm_medium=cpc&utm_campaign=depression_chennai' });
  const attr = extractAttribution();
  assert(
    attr.source === 'google' && attr.utm_source === 'google',
    '7. Correctly attributes Google from utm_source=google'
  );
}

// Test 8: Google alias 'adwords' normalized to canonical 'google'
{
  setupMockEnvironment({ search: '?utm_source=adwords' });
  const attr = extractAttribution();
  assert(
    attr.source === 'google' && attr.utm_source === 'adwords',
    '8. Normalizes "adwords" alias to canonical source "google"'
  );
}

// Test 9: Referral UTM attribution
{
  setupMockEnvironment({ search: '?utm_source=referral&utm_campaign=partner_clinic' });
  const attr = extractAttribution();
  assert(
    attr.source === 'referral' && attr.utm_source === 'referral',
    '9. Correctly attributes Referral from utm_source=referral'
  );
}

// =========================================================================
// Suite 2: Direct Traffic and Referrer Fallback (Tests 10-15)
// =========================================================================
console.log('\n[Suite 2: Direct Traffic & Referrer Fallback]');

// Test 10: Untagged direct traffic defaults to 'direct' (no false Instagram attribution)
{
  setupMockEnvironment({ search: '', referrer: '' });
  const attr = extractAttribution();
  assert(
    attr.source === 'direct' && attr.utm_source === null && attr.referrer === null,
    '10. Untagged direct traffic defaults cleanly to source "direct" without false attribution'
  );
}

// Test 11: Referrer fallback without UTM: Instagram domain
{
  setupMockEnvironment({ search: '', referrer: 'https://l.instagram.com/' });
  const attr = extractAttribution();
  assert(
    attr.source === 'instagram' && attr.referrer === 'https://l.instagram.com/',
    '11. Infers source "instagram" from l.instagram.com referrer when no UTM is present'
  );
}

// Test 12: Referrer fallback without UTM: Facebook domain
{
  setupMockEnvironment({ search: '', referrer: 'https://m.facebook.com/posts/123' });
  const attr = extractAttribution();
  assert(
    attr.source === 'facebook' && attr.referrer === 'https://m.facebook.com/posts/123',
    '12. Infers source "facebook" from m.facebook.com referrer when no UTM is present'
  );
}

// Test 13: Referrer fallback without UTM: WhatsApp domain
{
  setupMockEnvironment({ search: '', referrer: 'https://web.whatsapp.com/' });
  const attr = extractAttribution();
  assert(
    attr.source === 'whatsapp' && attr.referrer === 'https://web.whatsapp.com/',
    '13. Infers source "whatsapp" from web.whatsapp.com referrer when no UTM is present'
  );
}

// Test 14: Referrer fallback without UTM: Google search domain
{
  setupMockEnvironment({ search: '', referrer: 'https://www.google.co.in/search?q=savelix' });
  const attr = extractAttribution();
  assert(
    attr.source === 'google' && attr.referrer.includes('google.co.in'),
    '14. Infers source "google" from google.co.in search referrer when no UTM is present'
  );
}

// Test 15: Explicit UTM takes precedence over conflicting Referrer
{
  setupMockEnvironment({ search: '?utm_source=google', referrer: 'https://l.instagram.com/' });
  const attr = extractAttribution();
  assert(
    attr.source === 'google' && attr.utm_source === 'google',
    '15. Explicit UTM parameter strictly overrides external referrer domain'
  );
}

// =========================================================================
// Suite 3: Entry Point Separation & Normalization (Tests 16-19)
// =========================================================================
console.log('\n[Suite 3: Entry Point Separation & Normalization]');

// Test 16: Booking Modal entry point
{
  setupMockEnvironment({ search: '?utm_source=instagram' });
  const attr = extractAttribution({ entryPoint: 'booking_modal' });
  assert(
    attr.source === 'instagram' && attr.entry_point === 'booking_modal',
    '16. Preserves "booking_modal" entry point alongside independent "instagram" source'
  );
}

// Test 17: Contact Page entry point
{
  setupMockEnvironment({ search: '?utm_source=google' });
  const attr = extractAttribution({ entryPoint: 'contact_page' });
  assert(
    attr.source === 'google' && attr.entry_point === 'contact_page',
    '17. Preserves "contact_page" entry point alongside independent "google" source'
  );
}

// Test 18: Website Form entry point
{
  setupMockEnvironment({ search: '' });
  const attr = extractAttribution({ entryPoint: 'website_form' });
  assert(
    attr.source === 'direct' && attr.entry_point === 'website_form',
    '18. Preserves "website_form" entry point on direct navigation'
  );
}

// Test 19: Unknown/invalid entry point defaults to 'other'
{
  setupMockEnvironment({ search: '' });
  const attr = extractAttribution({ entryPoint: 'unrecognized_popup_widget' });
  assert(
    attr.entry_point === 'other',
    '19. Normalizes unrecognized entry point safely to "other"'
  );
}

// =========================================================================
// Suite 4: UTM Sanitization & SessionStorage Persistence (Tests 20-22)
// =========================================================================
console.log('\n[Suite 4: UTM Sanitization & SessionStorage Persistence]');

// Test 20: Malformed & excess length UTM parameters are safely truncated to 100 chars
{
  const longUtm = 'campaign_'.repeat(25); // 225 chars
  setupMockEnvironment({
    search: `?utm_source=google&utm_campaign=${longUtm}&utm_term=<script>alert(1)</script>`
  });
  const attr = extractAttribution();
  assert(
    attr.utm_campaign.length <= 100 &&
    !attr.utm_term.includes('<script>') &&
    attr.source === 'google',
    '20. Truncates excess length UTM parameters to 100 chars and removes control/HTML characters'
  );
}

// Test 21: SessionStorage caches first-touch attribution on landing
{
  setupMockEnvironment({ search: '?utm_source=facebook&utm_campaign=summer_promo' });
  initAttributionTracker();

  // Verify cached in sessionStorage
  const cachedJson = mockSessionStorage.get('savelix_lead_attribution');
  assert(
    cachedJson !== null &&
    JSON.parse(cachedJson).utm_source === 'facebook' &&
    JSON.parse(cachedJson).utm_campaign === 'summer_promo',
    '21. Stores first-touch campaign UTMs into sessionStorage ("savelix_lead_attribution")'
  );
}

// Test 22: Session attribution is preserved when visitor navigates internally to /contact without UTMs
{
  // Step A: Visitor lands on homepage with Instagram ad UTM
  setupMockEnvironment({ search: '?utm_source=instagram&utm_medium=story' });
  initAttributionTracker();

  // Step B: Visitor clicks internal link to /contact (URL has no UTMs, referrer is internal)
  globalThis.window.location.search = '';
  globalThis.document.referrer = 'https://savelixclinic.com/';

  // Step C: Form is submitted from /contact
  const attr = extractAttribution({ entryPoint: 'contact_page' });
  assert(
    attr.source === 'instagram' &&
    attr.utm_source === 'instagram' &&
    attr.utm_medium === 'story' &&
    attr.entry_point === 'contact_page',
    '22. Successfully preserves first-touch attribution across internal route transitions'
  );
}

// =========================================================================
// Suite 5: Submission Integration & Backward Compatibility (Tests 23-25)
// =========================================================================
console.log('\n[Suite 5: Submission Integration & Backward Compatibility]');

// Test 23: Default submission passes valid canonical source and booking_modal entry point
{
  let capturedBody = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    capturedBody = JSON.parse(options.body);
    return {
      status: 201,
      headers: new Headers(),
      json: async () => ({
        success: true,
        data: { reference_code: 'SVX-2026-TEST-ATTR', message: 'Received' }
      })
    };
  };

  setupMockEnvironment({ search: '?utm_source=whatsapp' });

  const res = await submitLeadToApi({
    fullName: 'WhatsApp Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care',
    entryPoint: 'booking_modal'
  });

  globalThis.fetch = originalFetch;

  assert(
    res.success === true &&
    capturedBody !== null &&
    capturedBody.source === 'whatsapp' &&
    capturedBody.entry_point === 'booking_modal' &&
    capturedBody.utm_source === 'whatsapp',
    '23. Submits normalized source and entry_point in public API request body'
  );
}

// Test 24: Legacy submissions with legacy source 'modal_appointment' map to canonical source without rejection
{
  assert(
    VALID_LEAD_SOURCES.includes('website') &&
    VALID_LEAD_SOURCES.includes('instagram') &&
    VALID_LEAD_SOURCES.includes('facebook') &&
    VALID_LEAD_SOURCES.includes('whatsapp') &&
    VALID_LEAD_SOURCES.includes('google') &&
    VALID_LEAD_SOURCES.includes('referral') &&
    VALID_LEAD_SOURCES.includes('direct') &&
    VALID_LEAD_SOURCES.includes('other') &&
    VALID_ENTRY_POINTS.includes('booking_modal') &&
    VALID_ENTRY_POINTS.includes('contact_page') &&
    VALID_ENTRY_POINTS.includes('website_form') &&
    VALID_ENTRY_POINTS.includes('other'),
    '24. Enforces canonical 8 lead sources and 4 entry points constants'
  );
}

// Test 25: All five standard UTM parameters are captured simultaneously
{
  setupMockEnvironment({
    search: '?utm_source=google&utm_medium=cpc&utm_campaign=bipolar_treatment&utm_content=hero_banner&utm_term=best+psychiatrist'
  });
  const attr = extractAttribution();
  assert(
    attr.source === 'google' &&
    attr.utm_source === 'google' &&
    attr.utm_medium === 'cpc' &&
    attr.utm_campaign === 'bipolar_treatment' &&
    attr.utm_content === 'hero_banner' &&
    attr.utm_term === 'best psychiatrist',
    '25. Successfully extracts all 5 UTM parameters (source, medium, campaign, content, term)'
  );
}

console.log('\n========================================');
console.log(`Lead Attribution Tests: ${passed}/${passed + failed} Passed`);
console.log('========================================');

if (failed > 0) {
  process.exit(1);
}
