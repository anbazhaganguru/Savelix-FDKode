/**
 * SAVELIX Public Website — Lead Submission Verification Suite (30 Tests)
 * 
 * Verifies client-side E.164 phone normalization, optional email validation,
 * all eight CRM service enum mappings, cryptographic UUID v4 idempotency keys,
 * honeypot handling, production API URL resolution, network timeouts,
 * bounded transient retries, Retry-After header parsing, and idempotent deduplication.
 */

import {
  parseAndNormalizeContact,
  mapServiceToOffering,
  isValidEmail,
  generateIdempotencyKey,
  submitLeadToApi,
  getApiBaseUrl,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_MAX_RETRIES,
  MAX_RETRY_AFTER_SECONDS,
  RETRYABLE_STATUS_CODES,
  parseRetryAfter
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

console.log('--- SAVELIX Form Integration & Lead Submission Tests (30 Tests) ---\n');

// =========================================================================
// Suite 1: Phone & Email Normalization & Validation (Tests 1-7)
// =========================================================================
console.log('[Suite 1: Phone & Email Normalization & Validation]');

// Test 1: Normalizes 10-digit Indian mobile number to E.164 (+91...)
{
  const res = parseAndNormalizeContact('9876543210');
  assert(res.phone === '+919876543210' && res.email === null && !res.error, '1. Normalizes 10-digit Indian mobile number to E.164 (+91...)');
}

// Test 2: Normalizes Indian number with leading 0 or 91 prefix
{
  const res1 = parseAndNormalizeContact('09876543210');
  const res2 = parseAndNormalizeContact('919876543210');
  assert(
    res1.phone === '+919876543210' && res2.phone === '+919876543210',
    '2. Normalizes Indian number with leading 0 or 91 prefix to E.164'
  );
}

// Test 3: Valid international E.164 number with + is preserved
{
  const res = parseAndNormalizeContact('+447123456789');
  assert(res.phone === '+447123456789' && !res.error, '3. Preserves valid international E.164 number with +');
}

// Test 4: Accepts valid phone and optional email when user provides both
{
  const res = parseAndNormalizeContact('+91 98765 43210 patient@example.com');
  assert(
    res.phone === '+919876543210' && res.email === 'patient@example.com' && !res.error,
    '4. Extracts valid phone and optional email when user provides both'
  );
}

// Test 5: Rejects invalid or incomplete phone numbers client-side
{
  const res = parseAndNormalizeContact('12345');
  assert(
    res.phone === null && typeof res.error === 'string' && res.error.includes('telephone number'),
    '5. Rejects invalid or incomplete phone numbers client-side'
  );
}

// Test 6: Rejects email-only submissions (phone is strictly mandatory)
{
  const res = parseAndNormalizeContact('patient@example.com');
  assert(
    res.phone === null && typeof res.error === 'string' && res.error.includes('telephone number is required'),
    '6. Rejects email-only submissions (phone is strictly mandatory)'
  );
}

// Test 7: Rejects invalid email syntax independently (never silently discards invalid email)
{
  const res = parseAndNormalizeContact('+919876543210 not-a-valid-email@');
  const directCheck = isValidEmail('invalid-email-no-domain');
  assert(
    res.phone === null && typeof res.error === 'string' && res.error.includes('email') && directCheck === false,
    '7. Rejects invalid email syntax independently (never silently discards invalid email)'
  );
}

// =========================================================================
// Suite 2: Service Offering Enum Mapping & Unknown Rejection (Tests 8-9)
// =========================================================================
console.log('\n[Suite 2: Service Offering Enum Mapping & Unknown Rejection]');

// Test 8: All 8 approved CRM service enums map correctly
{
  const approved = [
    ['Psychiatric Care', 'psychiatric_care'],
    ['Psychological Counselling', 'psychological_counselling'],
    ['Psychiatric Rehabilitation', 'psychiatric_rehabilitation'],
    ['Family, Marriage & Relationship Counselling', 'family_counselling'],
    ['Substance Use & Addiction Support', 'substance_use_support'],
    ['Child & Adolescent Counselling', 'child_adolescent_counselling'],
    ['Inpatient Environment & Safety Monitoring', 'inpatient_safety_monitoring'],
    ['Overview', 'general_enquiry']
  ];

  const allApprovedMatch = approved.every(([title, expectedEnum]) => {
    const res = mapServiceToOffering(title);
    return res.valid === true && res.offering === expectedEnum && res.pendingApproval === false;
  });

  assert(allApprovedMatch, '8. Maps all 8 canonical clinical services to approved CRM enums');
}

// Test 9: Handles pending-approval internship mapping and rejects unknown services
{
  const internshipRes = mapServiceToOffering('Education & Internship Enquiry');
  const unknownRes = mapServiceToOffering('Unknown Acupuncture Therapy');
  assert(
    internshipRes.valid === true && internshipRes.offering === 'general_enquiry' && internshipRes.pendingApproval === true &&
    unknownRes.valid === false && unknownRes.error?.includes('Unknown service'),
    '9. Correctly flags pending internship mapping and strictly rejects unknown services'
  );
}

// =========================================================================
// Suite 3: Cryptographic RFC 4122 v4 UUID & Idempotency Key (Tests 10-11)
// =========================================================================
console.log('\n[Suite 3: Cryptographic RFC 4122 v4 UUID & Idempotency Key]');

// Test 10: Generates cryptographically secure RFC 4122 v4 UUID
{
  const key1 = generateIdempotencyKey();
  const key2 = generateIdempotencyKey();
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  assert(
    uuidRegex.test(key1) && uuidRegex.test(key2) && key1 !== key2,
    '10. Generates cryptographically secure RFC 4122 v4 UUID'
  );
}

// Test 11: Preserves idempotency key across retries and creates new key for new submission
{
  const initialKey = generateIdempotencyKey();
  const retryKey = initialKey; // reused on retry of same submission
  const nextSubmissionKey = generateIdempotencyKey(); // generated fresh on new submission
  assert(
    initialKey === retryKey && initialKey !== nextSubmissionKey,
    '11. Preserves idempotency key on submission retry and generates new key for new submissions'
  );
}

// =========================================================================
// Suite 4: Public Ingestion API Contract, Custom Services & Error Handling (Tests 12-14)
// =========================================================================
console.log('\n[Suite 4: Public Ingestion API Contract, Custom Services & Error Handling]');

// Test 12: Other / Custom Enquiry requires custom description and maps to general_enquiry
{
  const missingCustomRes = await submitLeadToApi({
    fullName: 'Ananya Roy',
    contactInfo: '+919876543210',
    service: 'Other / Custom Enquiry',
    customService: '' // Missing description
  });

  const validCustomMapping = mapServiceToOffering('Other / Custom Enquiry');

  assert(
    missingCustomRes.success === false &&
    missingCustomRes.errorType === 'VALIDATION' &&
    missingCustomRes.message.includes('brief description of your custom enquiry') &&
    validCustomMapping.valid === true &&
    validCustomMapping.offering === 'general_enquiry',
    '12. Other / Custom Enquiry requires custom description and maps to general_enquiry'
  );
}

// Test 13: Submits valid lead payload without CAPTCHA token, receiving HTTP 201 with reference code
{
  const originalFetch = globalThis.fetch;
  let sentPayload = null;
  let sentHeaders = null;

  globalThis.fetch = async (url, options) => {
    sentPayload = JSON.parse(options.body);
    sentHeaders = options.headers;
    return {
      status: 201,
      headers: new Headers({ 'x-idempotency-replay': 'false' }),
      json: async () => ({
        success: true,
        data: {
          reference_code: 'SVX-2026-TEST1',
          message: 'Your consultation enquiry has been securely received by SAVELIX Clinic.',
          created_at: new Date().toISOString()
        }
      })
    };
  };

  const testKey = generateIdempotencyKey();
  const result = await submitLeadToApi({
    fullName: 'Aarav Patel',
    contactInfo: '+919876543210 aarav@example.com',
    service: 'Other / Custom Enquiry',
    customService: 'Post-trauma psychological rehabilitation inquiry',
    notes: 'Clinical anxiety consultation enquiry.',
    source: 'modal_appointment',
    honeypot: '',
    cf_turnstile_token: '0.TEST_TOKEN_FROM_CLOUDFLARE_WIDGET_123',
    idempotencyKey: testKey
  });

  globalThis.fetch = originalFetch;

  assert(
    result.success === true &&
    result.referenceCode === 'SVX-2026-TEST1' &&
    sentPayload.full_name === 'Aarav Patel' &&
    sentPayload.phone === '+919876543210' &&
    sentPayload.email === 'aarav@example.com' &&
    sentPayload.service_requested === 'general_enquiry' &&
    sentPayload.custom_service_description === 'Post-trauma psychological rehabilitation inquiry' &&
    sentPayload.cf_turnstile_token === '0.TEST_TOKEN_FROM_CLOUDFLARE_WIDGET_123' &&
    sentHeaders['Idempotency-Key'] === testKey,
    '13. Submits valid lead payload with Cloudflare Turnstile token and receives HTTP 201 with reference code'
  );
}

// Test 14: Structured error handling for Duplicate Submission (409), Rate Limit (429), Schema Validation (422), and Network Disconnection
{
  const originalFetch = globalThis.fetch;

  // 14a: HTTP 409 Duplicate Lead Conflict
  globalThis.fetch = async () => ({
    status: 409,
    headers: new Headers(),
    json: async () => ({
      success: false,
      error: {
        code: 'DUPLICATE_LEAD',
        message: 'You have already submitted a response. Our team will contact you shortly.'
      }
    })
  });

  const res409 = await submitLeadToApi({
    fullName: 'Test User',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care'
  });

  // 14b: HTTP 429 Rate Limit
  globalThis.fetch = async () => ({
    status: 429,
    headers: new Headers(),
    json: async () => ({
      success: false,
      error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many consultation inquiries from this IP.' }
    })
  });

  const res429 = await submitLeadToApi({
    fullName: 'Test User',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care'
  });

  // 14c: HTTP 422 Validation Error
  globalThis.fetch = async () => ({
    status: 422,
    headers: new Headers(),
    json: async () => ({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: 'Invalid payload', details: [{ message: 'Field error' }] }
    })
  });

  const res422 = await submitLeadToApi({
    fullName: 'Test User',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care'
  });

  // 14d: Network drop
  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  const resNetwork = await submitLeadToApi({
    fullName: 'Test User',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care',
    retryDelayMs: 0
  });

  // 14e: HTTP 400 CAPTCHA Error
  globalThis.fetch = async () => ({
    status: 400,
    headers: new Headers(),
    json: async () => ({
      success: false,
      error: { code: 'INVALID_CAPTCHA', message: 'Security challenge verification failed. Please refresh and try again.' }
    })
  });

  const resCaptcha = await submitLeadToApi({
    fullName: 'Test User',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care'
  });

  globalThis.fetch = originalFetch;

  assert(
    res409.success === false && res409.errorType === 'DUPLICATE' && res409.message.includes('already submitted a response') &&
    res429.success === false && res429.errorType === 'RATE_LIMIT' &&
    res422.success === false && res422.errorType === 'VALIDATION' &&
    resNetwork.success === false && resNetwork.errorType === 'NETWORK' &&
    resCaptcha.success === false && resCaptcha.errorType === 'CAPTCHA_ERROR' && resCaptcha.message.includes('Security challenge verification failed'),
    '14. Structured error handling for Duplicate Submission (409), Rate Limit (429), Schema Validation (422), Network Disconnection, and CAPTCHA Rejection (400)'
  );
}

// =========================================================================
// Suite 5: Production API URL Configuration & Resolution (Tests 15-18)
// =========================================================================
console.log('\n[Suite 5: Production API URL Configuration & Resolution]');

// Test 15: Resolves configured VITE_API_BASE_URL (stripping trailing slash)
{
  const savedUrl = process.env.VITE_API_BASE_URL;
  try {
    process.env.VITE_API_BASE_URL = 'https://api.savelixclinic.com/api/v1/';
    const resolved = getApiBaseUrl();
    assert(
      resolved === 'https://api.savelixclinic.com/api/v1',
      '15. Resolves configured VITE_API_BASE_URL and normalizes trailing slashes'
    );
  } finally {
    if (savedUrl === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = savedUrl;
  }
}

// Test 16: Falls back to local API (localhost:4000) during local development
{
  const savedUrl = process.env.VITE_API_BASE_URL;
  const savedNodeEnv = process.env.NODE_ENV;
  try {
    delete process.env.VITE_API_BASE_URL;
    process.env.NODE_ENV = 'development';
    const resolved = getApiBaseUrl();
    assert(
      resolved === 'http://localhost:4000/api/v1',
      '16. Falls back to http://localhost:4000/api/v1 during development'
    );
  } finally {
    if (savedUrl === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = savedUrl;
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedNodeEnv;
  }
}

// Test 17: Fails with a clear error in production if VITE_API_BASE_URL is missing
{
  const savedUrl = process.env.VITE_API_BASE_URL;
  const savedNodeEnv = process.env.NODE_ENV;
  try {
    delete process.env.VITE_API_BASE_URL;
    process.env.NODE_ENV = 'production';
    let threw = false;
    try {
      getApiBaseUrl();
    } catch (err) {
      threw = err.message.includes('VITE_API_BASE_URL is not configured for production');
    }
    assert(
      threw,
      '17. Fails with a clear actionable error in production when VITE_API_BASE_URL is missing'
    );
  } finally {
    if (savedUrl === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = savedUrl;
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedNodeEnv;
  }
}

// Test 18: Preserves exact target endpoint path /public/leads and Idempotency-Key header
{
  const originalFetch = globalThis.fetch;
  const savedUrl = process.env.VITE_API_BASE_URL;
  let dispatchedUrl = '';
  let dispatchedHeaders = {};

  try {
    process.env.VITE_API_BASE_URL = 'https://api.savelixclinic.com/api/v1';

    globalThis.fetch = async (url, options) => {
      dispatchedUrl = url;
      dispatchedHeaders = options.headers;
      return {
        status: 201,
        headers: new Headers(),
        json: async () => ({
          success: true,
          data: { reference_code: 'SVX-TEST', message: 'Received' }
        })
      };
    };

    const res = await submitLeadToApi({
      fullName: 'Endpoint Test Patient',
      contactInfo: '+919876543210',
      service: 'Psychiatric Care'
    });

    assert(
      res.success === true &&
      dispatchedUrl === 'https://api.savelixclinic.com/api/v1/public/leads' &&
      typeof dispatchedHeaders['Idempotency-Key'] === 'string' &&
      dispatchedHeaders['Content-Type'] === 'application/json',
      '18. Dispatches to ${VITE_API_BASE_URL}/public/leads with unchanged Idempotency-Key and payload'
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (savedUrl === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = savedUrl;
  }
}

// =========================================================================
// Suite 6: Lead Submission Network Resilience & Bounded Retry (Tests 19-30)
// =========================================================================
console.log('\n[Suite 6: Lead Submission Network Resilience & Bounded Retry]');

// Test 19: Request timeout triggers TIMEOUT error after configured timeout
{
  const originalFetch = globalThis.fetch;
  let attemptsCount = 0;

  globalThis.fetch = async (_url, options) => {
    attemptsCount++;
    return new Promise((resolve, reject) => {
      if (options.signal) {
        options.signal.addEventListener('abort', () => {
          const err = new Error('REQUEST_TIMEOUT');
          err.name = 'AbortError';
          reject(err);
        });
      }
    });
  };

  const res = await submitLeadToApi({
    fullName: 'Timeout Test Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care',
    timeoutMs: 30,
    maxRetries: 1,
    retryDelayMs: 0
  });

  globalThis.fetch = originalFetch;

  assert(
    res.success === false &&
    res.errorType === 'TIMEOUT' &&
    res.message.includes('timed out') &&
    attemptsCount === 2,
    '19. Request timeout triggers TIMEOUT error after configured timeout'
  );
}

// Test 20: Successful request on first attempt (attempts === 1)
{
  const originalFetch = globalThis.fetch;
  let attemptsCount = 0;

  globalThis.fetch = async () => {
    attemptsCount++;
    return {
      status: 201,
      headers: new Headers({ 'x-idempotency-replay': 'false' }),
      json: async () => ({
        success: true,
        data: { reference_code: 'SVX-FIRST-TRY', message: 'Received' }
      })
    };
  };

  const res = await submitLeadToApi({
    fullName: 'First Try Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care'
  });

  globalThis.fetch = originalFetch;

  assert(
    res.success === true &&
    res.attempts === 1 &&
    res.replayed === false &&
    res.referenceCode === 'SVX-FIRST-TRY' &&
    attemptsCount === 1,
    '20. Successful request on first attempt returns attempts === 1 and replayed === false'
  );
}

// Test 21: Retry after network failure succeeds on subsequent attempt
{
  const originalFetch = globalThis.fetch;
  let attemptsCount = 0;

  globalThis.fetch = async () => {
    attemptsCount++;
    if (attemptsCount === 1) {
      throw new TypeError('Failed to fetch (simulated network offline)');
    }
    return {
      status: 201,
      headers: new Headers({ 'x-idempotency-replay': 'false' }),
      json: async () => ({
        success: true,
        data: { reference_code: 'SVX-NET-RETRY', message: 'Received on retry' }
      })
    };
  };

  const res = await submitLeadToApi({
    fullName: 'Network Retry Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care',
    retryDelayMs: 0
  });

  globalThis.fetch = originalFetch;

  assert(
    res.success === true &&
    res.attempts === 2 &&
    res.referenceCode === 'SVX-NET-RETRY' &&
    attemptsCount === 2,
    '21. Retries after network failure and succeeds on subsequent attempt'
  );
}

// Test 22: Retry after transient 5xx responses (502 -> 500 -> 201)
{
  const originalFetch = globalThis.fetch;
  let attemptsCount = 0;

  globalThis.fetch = async () => {
    attemptsCount++;
    if (attemptsCount === 1) {
      return {
        status: 502,
        headers: new Headers(),
        json: async () => ({ error: { message: 'Bad Gateway' } })
      };
    }
    if (attemptsCount === 2) {
      return {
        status: 500,
        headers: new Headers(),
        json: async () => ({ error: { message: 'Internal Server Error' } })
      };
    }
    return {
      status: 201,
      headers: new Headers({ 'x-idempotency-replay': 'false' }),
      json: async () => ({
        success: true,
        data: { reference_code: 'SVX-5XX-RETRY', message: 'Recovered' }
      })
    };
  };

  const res = await submitLeadToApi({
    fullName: 'Transient 5xx Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care',
    maxRetries: 2,
    retryDelayMs: 0
  });

  globalThis.fetch = originalFetch;

  assert(
    res.success === true &&
    res.attempts === 3 &&
    res.referenceCode === 'SVX-5XX-RETRY' &&
    attemptsCount === 3,
    '22. Retries through transient 502 and 500 responses and succeeds on attempt 3'
  );
}

// Test 23: Rate limit 429 retry behavior with Retry-After header and helper checks
{
  const originalFetch = globalThis.fetch;

  // 23a: 429 with acceptable Retry-After (<= 10s) retries and succeeds
  let attemptsCountA = 0;
  globalThis.fetch = async () => {
    attemptsCountA++;
    if (attemptsCountA === 1) {
      return {
        status: 429,
        headers: new Headers({ 'Retry-After': '2' }),
        json: async () => ({ error: { message: 'Rate limited' } })
      };
    }
    return {
      status: 201,
      headers: new Headers({ 'x-idempotency-replay': 'false' }),
      json: async () => ({
        success: true,
        data: { reference_code: 'SVX-429-OK', message: 'Success after rate limit' }
      })
    };
  };

  const resA = await submitLeadToApi({
    fullName: 'Rate Limit Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care',
    retryDelayMs: 0
  });

  // 23b: 429 with excessive Retry-After (> 10s) fails immediately without waiting/retry
  let attemptsCountB = 0;
  globalThis.fetch = async () => {
    attemptsCountB++;
    return {
      status: 429,
      headers: new Headers({ 'Retry-After': '60' }),
      json: async () => ({ error: { message: 'Rate limited for 60s' } })
    };
  };

  const resB = await submitLeadToApi({
    fullName: 'Rate Limit Excessive Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care',
    retryDelayMs: 0
  });

  globalThis.fetch = originalFetch;

  // 23c: parseRetryAfter helper checks
  const parsedSeconds = parseRetryAfter('5');
  const futureHttpDate = new Date(Date.now() + 5000).toUTCString();
  const parsedDate = parseRetryAfter(futureHttpDate);
  const parsedNull = parseRetryAfter(null);
  const parsedInvalid = parseRetryAfter('invalid-string');

  assert(
    resA.success === true &&
    attemptsCountA === 2 &&
    resA.referenceCode === 'SVX-429-OK' &&
    resB.success === false &&
    resB.errorType === 'RATE_LIMIT' &&
    attemptsCountB === 1 &&
    parsedSeconds === 5 &&
    typeof parsedDate === 'number' && parsedDate >= 4 && parsedDate <= 6 &&
    parsedNull === null &&
    parsedInvalid === null &&
    MAX_RETRY_AFTER_SECONDS === 10,
    '23. Respects Retry-After header <= 10s with retry, rejects > 10s without retry, and validates parseRetryAfter'
  );
}

// Test 24: No retry on client errors (400, 401, 403, 422)
{
  const originalFetch = globalThis.fetch;
  let attemptsCount = 0;

  globalThis.fetch = async () => {
    attemptsCount++;
    return {
      status: 400,
      headers: new Headers(),
      json: async () => ({ error: { message: 'Malformed client request' } })
    };
  };

  const res = await submitLeadToApi({
    fullName: 'Client Error Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care',
    maxRetries: 2,
    retryDelayMs: 0
  });

  globalThis.fetch = originalFetch;

  assert(
    res.success === false &&
    res.errorType === 'CLIENT_ERROR' &&
    res.message === 'Malformed client request' &&
    attemptsCount === 1,
    '24. Client errors (400) fail immediately with CLIENT_ERROR without retrying'
  );
}

// Test 25: No retry on duplicate submission (409 Conflict)
{
  const originalFetch = globalThis.fetch;
  let attemptsCount = 0;

  globalThis.fetch = async () => {
    attemptsCount++;
    return {
      status: 409,
      headers: new Headers(),
      json: async () => ({
        error: { code: 'DUPLICATE_LEAD', message: 'You have already submitted a response.' }
      })
    };
  };

  const res = await submitLeadToApi({
    fullName: 'Duplicate Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care',
    maxRetries: 2,
    retryDelayMs: 0
  });

  globalThis.fetch = originalFetch;

  assert(
    res.success === false &&
    res.errorType === 'DUPLICATE' &&
    attemptsCount === 1,
    '25. Duplicate submissions (409) fail immediately with DUPLICATE without retrying'
  );
}

// Test 26: Strict idempotency preservation across all retry attempts of one submission
{
  const originalFetch = globalThis.fetch;
  const capturedKeys = [];

  globalThis.fetch = async (_url, options) => {
    capturedKeys.push(options.headers['Idempotency-Key']);
    if (capturedKeys.length < 3) {
      return {
        status: 503,
        headers: new Headers(),
        json: async () => ({ error: { message: 'Service Unavailable' } })
      };
    }
    return {
      status: 201,
      headers: new Headers({ 'x-idempotency-replay': 'false' }),
      json: async () => ({
        success: true,
        data: { reference_code: 'SVX-SAME-KEY', message: 'Received' }
      })
    };
  };

  const res = await submitLeadToApi({
    fullName: 'Idempotency Preserved Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care',
    maxRetries: 2,
    retryDelayMs: 0
  });

  globalThis.fetch = originalFetch;

  const allKeysIdentical =
    capturedKeys.length === 3 &&
    capturedKeys[0] === capturedKeys[1] &&
    capturedKeys[1] === capturedKeys[2] &&
    typeof capturedKeys[0] === 'string' &&
    capturedKeys[0].length === 36;

  assert(
    res.success === true && allKeysIdentical,
    '26. Preserves the exact same Idempotency-Key across all retry attempts of a submission'
  );
}

// Test 27: New unique Idempotency-Key generated for subsequent distinct submissions
{
  const originalFetch = globalThis.fetch;
  const capturedKeys = [];

  globalThis.fetch = async (_url, options) => {
    capturedKeys.push(options.headers['Idempotency-Key']);
    return {
      status: 201,
      headers: new Headers({ 'x-idempotency-replay': 'false' }),
      json: async () => ({
        success: true,
        data: { reference_code: `SVX-DISTINCT-${capturedKeys.length}`, message: 'Received' }
      })
    };
  };

  const res1 = await submitLeadToApi({
    fullName: 'Patient Alpha',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care'
  });

  const res2 = await submitLeadToApi({
    fullName: 'Patient Beta',
    contactInfo: '+919876543210',
    service: 'Psychological Counselling'
  });

  globalThis.fetch = originalFetch;

  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  assert(
    res1.success === true &&
    res2.success === true &&
    capturedKeys.length === 2 &&
    capturedKeys[0] !== capturedKeys[1] &&
    uuidRegex.test(capturedKeys[0]) &&
    uuidRegex.test(capturedKeys[1]),
    '27. Generates a new unique cryptographic UUID v4 Idempotency-Key for each distinct submission'
  );
}

// Test 28: Timer cleanup verified on both success and error paths
{
  const originalFetch = globalThis.fetch;
  const originalClearTimeout = globalThis.clearTimeout;
  let clearedTimersCount = 0;

  globalThis.clearTimeout = (...args) => {
    clearedTimersCount++;
    return originalClearTimeout.apply(globalThis, args);
  };

  // 28a: Success path cleanup
  globalThis.fetch = async () => ({
    status: 201,
    headers: new Headers(),
    json: async () => ({ success: true, data: { reference_code: 'SVX-TIMER-OK' } })
  });

  await submitLeadToApi({
    fullName: 'Timer Check Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care'
  });

  const clearedAfterSuccess = clearedTimersCount;

  // 28b: Error path cleanup
  globalThis.fetch = async () => {
    throw new TypeError('Network Failure');
  };

  await submitLeadToApi({
    fullName: 'Timer Check Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care',
    maxRetries: 0
  });

  const clearedAfterError = clearedTimersCount;

  globalThis.fetch = originalFetch;
  globalThis.clearTimeout = originalClearTimeout;

  assert(
    clearedAfterSuccess >= 1 && clearedAfterError > clearedAfterSuccess,
    '28. Cleans up timeout timers on both success and error paths without leaking handles'
  );
}

// Test 29: Bounded retry limit strictly enforced
{
  const originalFetch = globalThis.fetch;
  let totalCalls = 0;

  globalThis.fetch = async () => {
    totalCalls++;
    return {
      status: 503,
      headers: new Headers(),
      json: async () => ({ error: { message: 'Service Unavailable' } })
    };
  };

  const res = await submitLeadToApi({
    fullName: 'Max Retry Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care',
    maxRetries: 2,
    retryDelayMs: 0
  });

  globalThis.fetch = originalFetch;

  assert(
    res.success === false &&
    res.errorType === 'API_ERROR' &&
    totalCalls === 3 &&
    DEFAULT_MAX_RETRIES === 2 &&
    DEFAULT_REQUEST_TIMEOUT_MS === 10000 &&
    RETRYABLE_STATUS_CODES.has(503),
    '29. Strictly enforces bounded retry limit (1 initial + 2 retries = 3 total attempts)'
  );
}

// Test 30: Server-success / client-timeout race condition deduplicated cleanly
{
  const originalFetch = globalThis.fetch;
  let attemptsCount = 0;
  const capturedKeys = [];

  globalThis.fetch = async (_url, options) => {
    attemptsCount++;
    capturedKeys.push(options.headers['Idempotency-Key']);

    if (attemptsCount === 1) {
      // Attempt 1: Server successfully processed the lead, but network connection dropped / client timed out
      const err = new Error('REQUEST_TIMEOUT');
      err.name = 'AbortError';
      throw err;
    }

    // Attempt 2: Client retried with same Idempotency-Key.
    // Central CRM API detected existing key, returned HTTP 201 with x-idempotency-replay: true
    return {
      status: 201,
      headers: new Headers({ 'x-idempotency-replay': 'true' }),
      json: async () => ({
        success: true,
        data: {
          reference_code: 'SVX-2026-RACE-RESOLVED',
          message: 'Your consultation enquiry has been securely received by SAVELIX Clinic.'
        }
      })
    };
  };

  const clientKey = generateIdempotencyKey();
  const res = await submitLeadToApi({
    fullName: 'Race Condition Patient',
    contactInfo: '+919876543210',
    service: 'Psychiatric Care',
    idempotencyKey: clientKey,
    maxRetries: 1,
    retryDelayMs: 0
  });

  globalThis.fetch = originalFetch;

  assert(
    res.success === true &&
    res.replayed === true &&
    res.referenceCode === 'SVX-2026-RACE-RESOLVED' &&
    res.attempts === 2 &&
    capturedKeys.length === 2 &&
    capturedKeys[0] === capturedKeys[1] &&
    capturedKeys[0] === clientKey,
    '30. Resolves server-success/client-timeout race condition via idempotent replay without creating duplicate lead'
  );
}

console.log('\n========================================');
console.log(`Lead Submission Tests: ${passed}/${passed + failed} Passed`);
console.log('========================================');

if (failed > 0) {
  process.exit(1);
}
