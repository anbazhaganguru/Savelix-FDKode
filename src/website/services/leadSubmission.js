/**
 * SAVELIX Public Website — Centralized Lead Ingestion Service
 * 
 * Complies with the SAVELIX CRM Platform API Contract:
 * POST /api/v1/public/leads
 * 
 * Strict Business Rules & Security Invariants:
 * 1. Phone number is MANDATORY (E.164 format: +91... or international +<country><digits>)
 * 2. Email is OPTIONAL; if supplied, it must be strictly validated.
 *    Invalid emails are NEVER silently discarded.
 * 3. Email-only submissions are strictly rejected.
 * 4. Never generate fake or placeholder phone numbers.
 * 5. Cryptographically secure RFC 4122 v4 UUIDs for idempotency.
 *    No Math.random() fallback.
 * 6. Canonical CRM service offerings + "Other / Custom Enquiry" supported.
 *    "Other / Custom Enquiry" maps canonically to general_enquiry with required custom_service_description.
 * 7. Active lead duplicate prevention handled safely (HTTP 409 DUPLICATE_LEAD).
 * 8. Honeypot bot trap (hp_clinical_validation) preserved.
 */

/**
 * Network Resilience & Timeout Defaults
 */
export const DEFAULT_REQUEST_TIMEOUT_MS = 10000; // 10 seconds
export const DEFAULT_MAX_RETRIES = 2; // Total 3 attempts (1 initial + up to 2 retries)
export const MAX_RETRY_AFTER_SECONDS = 10; // Max allowed server Retry-After delay to wait automatically

/**
 * Transient HTTP Status Codes eligible for bounded retry
 */
export const RETRYABLE_STATUS_CODES = new Set([
  408, // Request Timeout
  500, // Internal Server Error
  502, // Bad Gateway
  503, // Service Unavailable
  504  // Gateway Timeout
]);

/**
 * Safely parses the standard HTTP Retry-After header.
 * Supports decimal/integer seconds or HTTP date string.
 * @param {string|null|undefined} header
 * @returns {number|null} Retry-After duration in seconds, or null if invalid/absent
 */
export function parseRetryAfter(header) {
  if (!header || typeof header !== 'string') return null;
  const trimmed = header.trim();
  const seconds = parseInt(trimmed, 10);
  if (!isNaN(seconds) && String(seconds) === trimmed) {
    return Math.max(0, seconds);
  }
  const date = Date.parse(trimmed);
  if (!isNaN(date)) {
    const diffSeconds = Math.round((date - Date.now()) / 1000);
    return Math.max(0, diffSeconds);
  }
  return null;
}

/**
 * Helper to compute backoff delay between retry attempts.
 */
function getBackoffDelayMs(attempt, customDelayMs) {
  if (typeof customDelayMs === 'number' && customDelayMs >= 0) {
    return customDelayMs;
  }
  const base = Math.min(1000 * Math.pow(2, attempt), 4000);
  const jitter = Math.floor(Math.random() * 200);
  return base + jitter;
}

/**
 * Approved CRM Service Offering Enums (8 canonical offerings + custom enquiry aliases)
 */
export const APPROVED_SERVICE_MAP = {
  // 1. Psychiatric Care
  'psychiatric care': 'psychiatric_care',
  'psychiatric_care': 'psychiatric_care',

  // 2. Psychological Counselling
  'psychological counselling': 'psychological_counselling',
  'psychological_counselling': 'psychological_counselling',

  // 3. Psychiatric Rehabilitation
  'psychiatric rehabilitation': 'psychiatric_rehabilitation',
  'psychiatric_rehabilitation': 'psychiatric_rehabilitation',

  // 4. Family Counselling
  'family, marriage & relationship counselling': 'family_counselling',
  'family counselling': 'family_counselling',
  'family_counselling': 'family_counselling',

  // 5. Substance Use Support
  'substance use & addiction support': 'substance_use_support',
  'substance use support': 'substance_use_support',
  'substance_use_support': 'substance_use_support',

  // 6. Child & Adolescent Counselling
  'child & adolescent counselling': 'child_adolescent_counselling',
  'child adolescent counselling': 'child_adolescent_counselling',
  'child_adolescent_counselling': 'child_adolescent_counselling',

  // 7. Inpatient Safety Monitoring
  'inpatient environment & safety monitoring': 'inpatient_safety_monitoring',
  'inpatient safety monitoring': 'inpatient_safety_monitoring',
  'inpatient_safety_monitoring': 'inpatient_safety_monitoring',

  // 8. General Enquiry
  'general enquiry': 'general_enquiry',
  'general_enquiry': 'general_enquiry',
  'overview': 'general_enquiry',

  // 9. Other / Custom Enquiry (canonical mapping to general_enquiry, detail in custom_service_description)
  'other / custom enquiry': 'general_enquiry',
  'other / custom': 'general_enquiry',
  'other': 'general_enquiry',
  'custom enquiry': 'general_enquiry',
  'other enquiry': 'general_enquiry'
};

/**
 * Proposed Service Mappings (Pending explicit business stakeholder confirmation)
 * NOTE: 'Education & Internship Enquiry' is present on the public website Contact page.
 * The CRM database service_offering enum does not have a separate internship offering.
 * Mapped to 'general_enquiry' pending formal business sign-off.
 */
export const PENDING_APPROVAL_SERVICE_MAP = {
  'education & internship enquiry': 'general_enquiry',
  'education & internship': 'general_enquiry'
};

/**
 * Approved Lead Sources (Canonical + Legacy Aliases)
 */
export const VALID_LEAD_SOURCES = new Set([
  'website',
  'instagram',
  'facebook',
  'whatsapp',
  'google',
  'referral',
  'direct',
  'other',
  // Backward-compatible legacy aliases
  'modal_appointment',
  'contact_page',
  'internship_enquiry',
  'manual_crm',
  'phone_inquiry',
  'meta_ads',
  'google_ads'
]);
VALID_LEAD_SOURCES.includes = function(item) {
  return this.has(item);
};

/**
 * Approved Entry Points
 */
export const VALID_ENTRY_POINTS = new Set([
  'contact_page',
  'booking_modal',
  'website_form',
  'other'
]);
VALID_ENTRY_POINTS.includes = function(item) {
  return this.has(item);
};

/**
 * Standard RFC 5322-compliant email syntax validation.
 * @param {string} email
 * @returns {boolean}
 */
export function isValidEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (trimmed.length > 254) return false;
  // Strict practical email regex
  const regex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
  return regex.test(trimmed);
}

/**
 * Resolves display service name to canonical CRM ServiceOffering enum.
 * Rejects unknown services with an error rather than silently defaulting.
 * 
 * @param {string} serviceDisplay
 * @returns {{ valid: boolean, offering?: string, pendingApproval?: boolean, error?: string }}
 */
export function mapServiceToOffering(serviceDisplay) {
  if (!serviceDisplay || typeof serviceDisplay !== 'string' || !serviceDisplay.trim()) {
    return {
      valid: false,
      error: 'Clinical service selection is required.'
    };
  }

  const normalized = serviceDisplay.trim().toLowerCase();

  if (APPROVED_SERVICE_MAP[normalized]) {
    return {
      valid: true,
      offering: APPROVED_SERVICE_MAP[normalized],
      pendingApproval: false
    };
  }

  if (PENDING_APPROVAL_SERVICE_MAP[normalized]) {
    return {
      valid: true,
      offering: PENDING_APPROVAL_SERVICE_MAP[normalized],
      pendingApproval: true
    };
  }

  return {
    valid: false,
    error: `Unknown service requested: "${serviceDisplay}". Please select an approved clinical offering.`
  };
}

/**
 * Parses and normalizes raw contact input into E.164 phone and optional email.
 * 
 * Rules:
 * - Phone is mandatory.
 * - Email is optional.
 * - If an email is attempted (contains '@') but is invalid, it is rejected with an error.
 * - Never silently discards an invalid email.
 * - Email-only inputs are rejected with a clear message.
 * 
 * @param {string} rawContact
 * @returns {{ phone: string | null, email: string | null, error?: string }}
 */
export function parseAndNormalizeContact(rawContact) {
  if (!rawContact || typeof rawContact !== 'string' || !rawContact.trim()) {
    return {
      phone: null,
      email: null,
      error: 'A valid telephone number is required.'
    };
  }

  let text = rawContact.trim();
  let extractedEmail = null;

  // Check if an email address was attempted in the input
  if (text.includes('@')) {
    // Split into tokens to find the email candidate
    const tokens = text.split(/\s+/);
    const emailCandidate = tokens.find((t) => t.includes('@'));

    if (emailCandidate) {
      if (!isValidEmail(emailCandidate)) {
        return {
          phone: null,
          email: null,
          error: 'The email address provided is invalid. Please check your email syntax or provide a phone number only.'
        };
      }
      extractedEmail = emailCandidate.toLowerCase().trim();
      // Remove email candidate to isolate remaining phone digits
      text = text.replace(emailCandidate, '').trim();
    }
  }

  // Clean phone characters (keep digits and leading +)
  let cleanPhone = text.replace(/[^\d+]/g, '');

  if (cleanPhone.startsWith('+')) {
    cleanPhone = '+' + cleanPhone.slice(1).replace(/\+/g, '');
  } else {
    cleanPhone = cleanPhone.replace(/\+/g, '');
  }

  // If no telephone digits were provided
  if (!cleanPhone || cleanPhone === '+') {
    if (extractedEmail) {
      return {
        phone: null,
        email: extractedEmail,
        error: 'A contact telephone number is required. Email-only submissions are not accepted for clinical appointments.'
      };
    }
    return {
      phone: null,
      email: null,
      error: 'Please enter a valid telephone number.'
    };
  }

  // Handle standard international prefix '00'
  if (cleanPhone.startsWith('00')) {
    cleanPhone = '+' + cleanPhone.slice(2);
  }

  let normalizedPhone = null;

  if (cleanPhone.startsWith('+')) {
    // International number with country code
    const digitsOnly = cleanPhone.slice(1);
    if (/^[1-9]\d{7,14}$/.test(digitsOnly)) {
      normalizedPhone = cleanPhone;
    }
  } else {
    // Unprefixed numbers: inspect patterns without inventing country codes
    // 1. 10-digit Indian mobile number (6, 7, 8, 9 prefix)
    if (/^[6-9]\d{9}$/.test(cleanPhone)) {
      normalizedPhone = `+91${cleanPhone}`;
    }
    // 2. 11-digit Indian number with leading 0 (e.g., 09876543210)
    else if (/^0[6-9]\d{9}$/.test(cleanPhone)) {
      normalizedPhone = `+91${cleanPhone.slice(1)}`;
    }
    // 3. 12-digit Indian number with 91 prefix without plus (e.g., 919876543210)
    else if (/^91[6-9]\d{9}$/.test(cleanPhone)) {
      normalizedPhone = `+${cleanPhone}`;
    }
  }

  if (!normalizedPhone || !/^\+[1-9]\d{7,14}$/.test(normalizedPhone)) {
    return {
      phone: null,
      email: extractedEmail,
      error: 'Please enter a valid telephone number with country code (e.g., +91 98765 43210).'
    };
  }

  return {
    phone: normalizedPhone,
    email: extractedEmail
  };
}

/**
 * Generates an RFC 4122 v4 UUID for distributed idempotency tracking.
 * STRICT SECURITY INVARIANT: Must use cryptographically secure RNG.
 * Throws an Error if secure crypto is unavailable. Never falls back to Math.random().
 * 
 * @returns {string} UUID v4
 */
export function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined') {
    if (typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    if (typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40; // Version 4
      bytes[8] = (bytes[8] & 0x3f) | 0x80; // Variant 10xx
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  }
  throw new Error('Cryptographically secure random number generator is unavailable.');
}

const ATTRIBUTION_STORAGE_KEY = 'savelix_lead_attribution';

/**
 * Initializes and stores first-touch / session UTM parameters and external referrers.
 * Preserves attribution while visitors navigate across the website.
 */
export function initAttributionTracker() {
  if (typeof window === 'undefined') return;
  try {
    const search = window.location.search;
    let urlUtms = {};
    if (search) {
      const params = new URLSearchParams(search);
      const utm_source = params.get('utm_source')?.trim().slice(0, 100);
      const utm_medium = params.get('utm_medium')?.trim().slice(0, 100);
      const utm_campaign = params.get('utm_campaign')?.trim().slice(0, 150);
      const utm_content = params.get('utm_content')?.trim().slice(0, 150);
      const utm_term = params.get('utm_term')?.trim().slice(0, 150);

      if (utm_source || utm_medium || utm_campaign || utm_content || utm_term) {
        urlUtms = {
          utm_source: utm_source || undefined,
          utm_medium: utm_medium || undefined,
          utm_campaign: utm_campaign || undefined,
          utm_content: utm_content || undefined,
          utm_term: utm_term || undefined
        };
      }
    }

    let referrer = undefined;
    if (typeof document !== 'undefined' && document.referrer) {
      const ref = document.referrer.trim().slice(0, 500);
      if (ref && !ref.includes(window.location.hostname)) {
        referrer = ref;
      }
    }

    if (Object.keys(urlUtms).length > 0 || referrer) {
      let existing = {};
      try {
        const existingRaw = window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY);
        if (existingRaw) {
          existing = JSON.parse(existingRaw) || {};
        }
      } catch {}

      const merged = {
        ...existing,
        ...urlUtms,
        referrer: referrer || existing.referrer
      };

      try {
        window.sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(merged));
      } catch {}
    }
  } catch {
    // Ignore storage errors in restricted browser contexts
  }
}

// Auto-run on module load in browser
if (typeof window !== 'undefined') {
  initAttributionTracker();
}

/**
 * Extracts browser-side UTM marketing attribution and referrer safely.
 * Checks active URL search parameters first, falling back to session-preserved attribution.
 * Resolves normalized lead source (website, instagram, facebook, whatsapp, google, referral, direct, other).
 * @returns {object}
 */
export function extractAttribution(options = {}) {
  let requestedEntryPoint = options?.entryPoint || options?.entry_point;
  if (requestedEntryPoint && !VALID_ENTRY_POINTS.has(requestedEntryPoint)) {
    requestedEntryPoint = 'other';
  }

  const attribution = {
    source: 'direct',
    source_page: undefined,
    referrer: null,
    utm_source: null,
    utm_medium: null,
    utm_campaign: null,
    utm_content: null,
    utm_term: null,
    entry_point: requestedEntryPoint || 'booking_modal',
    resolved_source: 'direct'
  };

  if (typeof window !== 'undefined') {
    try {
      attribution.source_page = window.location.pathname ? window.location.pathname.slice(0, 255) : undefined;

      const cleanParam = (val, maxLen = 100) => {
        if (!val || typeof val !== 'string') return null;
        const cleaned = val.replace(/<[^>]*>/g, '').replace(/[\r\n\t]/g, ' ').trim();
        return cleaned.slice(0, maxLen) || null;
      };

      // 1. Current URL Query Parameters
      let currentUtms = {};
      const search = window.location.search;
      if (search) {
        const params = new URLSearchParams(search);
        const utm_source = cleanParam(params.get('utm_source'), 100);
        const utm_medium = cleanParam(params.get('utm_medium'), 100);
        const utm_campaign = cleanParam(params.get('utm_campaign'), 100);
        const utm_content = cleanParam(params.get('utm_content'), 100);
        const utm_term = cleanParam(params.get('utm_term'), 100);

        if (utm_source || utm_medium || utm_campaign || utm_content || utm_term) {
          currentUtms = {
            utm_source: utm_source || undefined,
            utm_medium: utm_medium || undefined,
            utm_campaign: utm_campaign || undefined,
            utm_content: utm_content || undefined,
            utm_term: utm_term || undefined
          };
        }
      }

      // 2. Session-Preserved Attribution
      let storedUtms = {};
      try {
        const raw = window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY);
        if (raw) storedUtms = JSON.parse(raw) || {};
      } catch {}

      const effectiveUtmSource = currentUtms.utm_source || storedUtms.utm_source;
      const effectiveUtmMedium = currentUtms.utm_medium || storedUtms.utm_medium;
      const effectiveUtmCampaign = currentUtms.utm_campaign || storedUtms.utm_campaign;
      const effectiveUtmContent = currentUtms.utm_content || storedUtms.utm_content;
      const effectiveUtmTerm = currentUtms.utm_term || storedUtms.utm_term;

      let effectiveReferrer = undefined;
      if (typeof document !== 'undefined' && document.referrer) {
        effectiveReferrer = document.referrer.slice(0, 500);
      } else if (storedUtms.referrer) {
        effectiveReferrer = storedUtms.referrer.slice(0, 500);
      }

      attribution.utm_source = effectiveUtmSource || null;
      attribution.utm_medium = effectiveUtmMedium || null;
      attribution.utm_campaign = effectiveUtmCampaign || null;
      attribution.utm_content = effectiveUtmContent || null;
      attribution.utm_term = effectiveUtmTerm || null;
      attribution.referrer = effectiveReferrer || null;

      // 3. Normalized Source Resolution
      if (effectiveUtmSource) {
        const norm = effectiveUtmSource.toLowerCase().trim();
        if (norm.includes('instagram') || norm === 'ig' || norm.startsWith('ig_') || norm === 'insta') {
          attribution.resolved_source = 'instagram';
        } else if (norm.includes('facebook') || norm === 'fb' || norm === 'meta') {
          attribution.resolved_source = 'facebook';
        } else if (norm.includes('whatsapp') || norm === 'wa') {
          attribution.resolved_source = 'whatsapp';
        } else if (norm.includes('google') || norm.includes('adwords') || norm === 'cpc' || norm === 'gads') {
          attribution.resolved_source = 'google';
        } else if (norm.includes('referral') || norm === 'ref') {
          attribution.resolved_source = 'referral';
        } else if (norm === 'website' || norm === 'web' || norm === 'organic') {
          attribution.resolved_source = 'website';
        } else if (norm === 'direct') {
          attribution.resolved_source = 'direct';
        } else {
          attribution.resolved_source = 'other';
        }
      } else if (effectiveReferrer) {
        const refNorm = effectiveReferrer.toLowerCase();
        if (refNorm.includes('instagram.com')) {
          attribution.resolved_source = 'instagram';
        } else if (refNorm.includes('facebook.com') || refNorm.includes('fb.com')) {
          attribution.resolved_source = 'facebook';
        } else if (refNorm.includes('whatsapp.com')) {
          attribution.resolved_source = 'whatsapp';
        } else if (refNorm.includes('google.com') || refNorm.includes('google.co.in') || refNorm.includes('google.')) {
          attribution.resolved_source = 'google';
        } else if (!refNorm.includes('savelix') && !refNorm.includes('localhost') && !refNorm.includes('127.0.0.1')) {
          attribution.resolved_source = 'referral';
        } else {
          attribution.resolved_source = 'direct';
        }
      } else {
        // Untagged traffic with no external referrer is classified as 'direct'
        attribution.resolved_source = 'direct';
      }
    } catch {
      // Ignore attribution extraction failures
    }
  }

  attribution.source = attribution.resolved_source;
  return attribution;
}

/**
 * Resolves the API Base URL from Vite or Process environment variables.
 * - In production builds, VITE_API_BASE_URL is strictly required (no localhost fallback).
 * - In local development and unit tests, defaults to the local API: http://localhost:4000/api/v1
 * @returns {string}
 */
export function getApiBaseUrl() {
  const envUrl =
    (typeof process !== 'undefined' && process.env?.VITE_API_BASE_URL) ||
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL);

  if (envUrl && typeof envUrl === 'string' && envUrl.trim() !== '') {
    return envUrl.trim().replace(/\/+$/, '');
  }

  // Preview mode fallback: return empty string so preview UI functions without unhandled exception
  const isPreview =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_PREVIEW_MODE === 'true') ||
    (typeof process !== 'undefined' && process.env?.VITE_PREVIEW_MODE === 'true');

  if (isPreview) {
    return '';
  }

  // Development and test fallback only: strictly excluded from production builds
  if (
    (typeof import.meta !== 'undefined' && import.meta.env?.DEV) ||
    (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production')
  ) {
    return 'http://localhost:4000/api/v1';
  }

  throw new Error(
    'VITE_API_BASE_URL is not configured for production. ' +
    'Please set VITE_API_BASE_URL in your build environment (e.g. ${{ vars.VITE_API_BASE_URL }} in GitHub Actions).'
  );
}

/**
 * Submits a public consultation lead enquiry to the central CRM API.
 * 
 * @param {object} params
 * @param {string} params.fullName - Visitor's full name (required, min 2 chars)
 * @param {string} [params.contactInfo] - Combined raw contact info
 * @param {string} [params.phone] - Directly supplied telephone number
 * @param {string} [params.email] - Directly supplied email address (optional)
 * @param {string} params.service - Service requested display title
 * @param {string} [params.customService] - Specific custom service enquiry text (required if custom enquiry chosen)
 * @param {string} [params.notes] - Clinical enquiry notes or description
 * @param {string} [params.source] - Lead source ('modal_appointment' | 'contact_page')
 * @param {string} [params.honeypot] - Hidden bot trap input
 * @param {string} [params.cf_turnstile_token] - Cloudflare Turnstile bot verification token
 * @param {string} [params.turnstileToken] - Turnstile token alias
 * @param {string} [params.idempotencyKey] - Unguessable UUID v4 key (preserved across retries)
 * @returns {Promise<{ success: boolean, referenceCode?: string, message?: string, errorType?: string, data?: unknown }>}
 */
export async function submitLeadToApi(params) {
  // Support field naming conventions
  const name = (params.fullName || params.name || '').trim();
  const contact = (params.contactInfo || params.contact || '').trim();
  const rawService = params.service || params.serviceInterest;
  const customDescription = (params.customService || params.custom_service_description || '').trim();
  const notes = (params.notes || params.message || '').trim();
  const source = params.source || 'modal_appointment';
  const honeypot = params.honeypot || params.hp_clinical_validation || '';
  const turnstileToken = (params.cf_turnstile_token || params.turnstileToken || '').trim() || undefined;

  // 1. Client-Side Validation: Full Name
  if (!name || name.length < 2) {
    return {
      success: false,
      errorType: 'VALIDATION',
      message: 'Please provide your full name (minimum 2 characters).'
    };
  }

  // 2. Client-Side Validation: Phone & Email Separation & Validation
  let phone = params.phone ? params.phone.trim() : null;
  let email = params.email ? params.email.trim() : null;

  if (params.email && params.email.trim() !== '') {
    if (!isValidEmail(params.email)) {
      return {
        success: false,
        errorType: 'VALIDATION',
        message: 'The email address provided is invalid. Please enter a valid email or leave it blank.'
      };
    }
    email = params.email.trim().toLowerCase();
  }

  if (!phone) {
    const contactResult = parseAndNormalizeContact(contact);
    if (contactResult.error) {
      return {
        success: false,
        errorType: 'VALIDATION',
        message: contactResult.error
      };
    }
    phone = contactResult.phone;
    if (!email && contactResult.email) {
      email = contactResult.email;
    }
  } else {
    const directResult = parseAndNormalizeContact(phone);
    if (directResult.error) {
      return {
        success: false,
        errorType: 'VALIDATION',
        message: directResult.error
      };
    }
    phone = directResult.phone;
  }

  // 3. Client-Side Validation: Service Offering Mapping & Custom Description
  const serviceResult = mapServiceToOffering(rawService);
  if (!serviceResult.valid) {
    return {
      success: false,
      errorType: 'VALIDATION',
      message: serviceResult.error
    };
  }

  const normalizedService = (rawService || '').trim().toLowerCase();
  const isCustomService = normalizedService.includes('other') || normalizedService.includes('custom');
  if (isCustomService && !customDescription) {
    return {
      success: false,
      errorType: 'VALIDATION',
      message: 'Please provide a brief description of your custom enquiry.'
    };
  }

  // 4. Client-Side Validation: Source Validation (Do NOT invent source mappings)
  if (!VALID_LEAD_SOURCES.has(source)) {
    return {
      success: false,
      errorType: 'VALIDATION',
      message: `Invalid lead source: "${source}".`
    };
  }

  // 5. Manage Idempotency Key (RFC 4122 v4 UUID)
  let idempotencyKey = params.idempotencyKey;
  if (!idempotencyKey) {
    try {
      idempotencyKey = generateIdempotencyKey();
    } catch {
      return {
        success: false,
        errorType: 'VALIDATION',
        message: 'Cryptographically secure environment is required for lead submission.'
      };
    }
  }

  // Resolve Entry Point (Contact Page, Booking Modal, Website Form, Other)
  let entryPoint = params.entry_point || params.entryPoint;
  if (!entryPoint) {
    if (params.source === 'contact_page') {
      entryPoint = 'contact_page';
    } else if (params.source === 'modal_appointment') {
      entryPoint = 'booking_modal';
    } else {
      entryPoint = 'booking_modal';
    }
  }

  // 6. Extract Marketing Attribution
  const attribution = extractAttribution({ entryPoint });

  // Resolve Lead Source (Website, Instagram, Facebook, WhatsApp, Google, Referral, Direct, Other)
  let resolvedSource = attribution.resolved_source || 'direct';
  if (params.source && ['website', 'instagram', 'facebook', 'whatsapp', 'google', 'referral', 'direct', 'other'].includes(String(params.source).toLowerCase())) {
    resolvedSource = String(params.source).toLowerCase();
  }

  // 7. Build Strict API Payload
  const payload = {
    full_name: name.slice(0, 150),
    phone: phone,
    email: email ? email.slice(0, 255) : '',
    service_requested: serviceResult.offering,
    custom_service_description: customDescription ? customDescription.slice(0, 255) : undefined,
    notes: notes ? notes.slice(0, 2000) : undefined,
    source: resolvedSource,
    entry_point: entryPoint,
    source_page: attribution.source_page || undefined,
    utm_source: attribution.utm_source || undefined,
    utm_medium: attribution.utm_medium || undefined,
    utm_campaign: attribution.utm_campaign || undefined,
    utm_content: attribution.utm_content || undefined,
    utm_term: attribution.utm_term || undefined,
    referrer: attribution.referrer || undefined,
    hp_clinical_validation: honeypot || undefined,
    cf_turnstile_token: turnstileToken
  };

  // 8. Network Dispatch with Timeout and Bounded Idempotent Retry
  const apiBase = getApiBaseUrl();
  const isPreview =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_PREVIEW_MODE === 'true') ||
    (typeof process !== 'undefined' && process.env?.VITE_PREVIEW_MODE === 'true');

  if (isPreview && !apiBase) {
    return {
      success: false,
      errorType: 'PREVIEW_MODE',
      message: 'GitHub Pages Preview Mode: Backend API is not connected. Consultation enquiry submissions are disabled in static preview mode.'
    };
  }

  const apiUrl = `${apiBase}/public/leads`;

  const timeoutMs = typeof params.timeoutMs === 'number' && params.timeoutMs > 0
    ? params.timeoutMs
    : DEFAULT_REQUEST_TIMEOUT_MS;

  const maxRetries = typeof params.maxRetries === 'number' && params.maxRetries >= 0
    ? params.maxRetries
    : DEFAULT_MAX_RETRIES;

  const totalAttempts = 1 + maxRetries;
  let lastErrorResult = null;

  for (let attempt = 0; attempt < totalAttempts; attempt++) {
    const isLastAttempt = attempt === totalAttempts - 1;
    const controller = new AbortController();
    let isTimeout = false;
    const timeoutId = setTimeout(() => {
      isTimeout = true;
      try {
        controller.abort(new Error('REQUEST_TIMEOUT'));
      } catch {
        controller.abort();
      }
    }, timeoutMs);

    try {
      const headers = {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey
      };

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      const data = await response.json().catch(() => null);

      // HTTP 201 Created (Success or Idempotent Replay)
      if (response.status === 201) {
        return {
          success: true,
          referenceCode: data?.data?.reference_code,
          message: data?.data?.message || 'Your consultation enquiry has been securely received by SAVELIX Clinic.',
          createdAt: data?.data?.created_at,
          replayed: response.headers.get('x-idempotency-replay') === 'true',
          attempts: attempt + 1
        };
      }

      // Permanent Client Error: HTTP 409 Conflict (Duplicate Lead) -> DO NOT RETRY
      if (response.status === 409) {
        return {
          success: false,
          errorType: 'DUPLICATE',
          message: data?.error?.message || 'You have already submitted a response. Our team will contact you shortly.'
        };
      }

      // Permanent Client Error: HTTP 422 Unprocessable Entity (Validation Error) -> DO NOT RETRY
      if (response.status === 422) {
        const details = data?.error?.details;
        const detailMsg = Array.isArray(details) ? details.map((d) => d.message).join('; ') : null;
        return {
          success: false,
          errorType: 'VALIDATION',
          message: detailMsg || data?.error?.message || 'Please review and correct the form information.'
        };
      }

      // Permanent Client Errors: 400 Bad Request, 401 Unauthorized, 403 Forbidden -> DO NOT RETRY
      if ([400, 401, 403].includes(response.status)) {
        if (data?.error?.code === 'INVALID_CAPTCHA') {
          return {
            success: false,
            errorType: 'CAPTCHA_ERROR',
            message: data?.error?.message || 'Security verification challenge failed. Please complete the verification challenge.'
          };
        }
        return {
          success: false,
          errorType: 'CLIENT_ERROR',
          message: data?.error?.message || 'Unable to process your request. Please review your submission.'
        };
      }

      // Rate Limit: HTTP 429
      if (response.status === 429) {
        const retryAfterSeconds = parseRetryAfter(response.headers.get('Retry-After'));
        if (!isLastAttempt && retryAfterSeconds !== null && retryAfterSeconds <= MAX_RETRY_AFTER_SECONDS) {
          const delayMs = typeof params.retryDelayMs === 'number'
            ? params.retryDelayMs
            : retryAfterSeconds * 1000;
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }

        return {
          success: false,
          errorType: 'RATE_LIMIT',
          message: data?.error?.message || 'Too many consultation inquiries submitted from this IP address. Please try again in an hour.'
        };
      }

      // Transient Server Errors: 408, 500, 502, 503, 504
      if (RETRYABLE_STATUS_CODES.has(response.status)) {
        lastErrorResult = {
          success: false,
          errorType: 'API_ERROR',
          message: data?.error?.message || 'The consultation service is temporarily unavailable. Please try again in a moment.'
        };

        if (!isLastAttempt) {
          const delayMs = getBackoffDelayMs(attempt, params.retryDelayMs);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }

        return lastErrorResult;
      }

      // Other unexpected HTTP status codes -> DO NOT RETRY
      return {
        success: false,
        errorType: 'API_ERROR',
        message: data?.error?.message || 'An unexpected error occurred while processing your request. Please try again.'
      };

    } catch (err) {
      clearTimeout(timeoutId);

      const isAbortedTimeout = isTimeout || controller.signal.aborted || (err && (err.name === 'AbortError' || err.message === 'REQUEST_TIMEOUT'));

      if (isAbortedTimeout) {
        lastErrorResult = {
          success: false,
          errorType: 'TIMEOUT',
          message: 'The consultation enquiry request timed out. Please check your connection and try again.'
        };
      } else {
        lastErrorResult = {
          success: false,
          errorType: 'NETWORK',
          message: 'Unable to reach the consultation service. Please check your internet connection or contact the clinic directly.'
        };
      }

      if (!isLastAttempt) {
        const delayMs = getBackoffDelayMs(attempt, params.retryDelayMs);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }

      return lastErrorResult;
    }
  }

  return lastErrorResult || {
    success: false,
    errorType: 'NETWORK',
    message: 'Unable to reach the consultation service. Please check your internet connection or contact the clinic directly.'
  };
}
