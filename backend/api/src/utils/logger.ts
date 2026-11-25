// Structured Logger with automated PII and secret redaction (SEC-CRYP-03)

const PII_PATTERNS = [
  // E.164 / Indian phone numbers
  /(?:\+91|0)?[6-9]\d{9}/g,
  // Email addresses
  /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
  // 6-digit OTP codes
  /\b\d{6}\b/g,
  // Recovery codes (e.g. A9K2-87BX-4M)
  /\b[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{2}\b/g
];

const SENSITIVE_KEYS = new Set([
  'password',
  'password_hash',
  'otp',
  'otp_hash',
  'recovery_code',
  'code_hash',
  'token',
  'secret',
  'session_token',
  'session_token_hash',
  'savelix_session',
  'authorization',
  'x_api_key',
  'api_key',
  'challenge_token',
  'clinical_notes',
  'clinical_notes_encrypted'
]);

export function redactSensitiveData(data: unknown): unknown {
  if (data === null || data === undefined) return data;

  if (typeof data === 'string') {
    let sanitized = data;
    for (const pattern of PII_PATTERNS) {
      sanitized = sanitized.replace(pattern, '[REDACTED]');
    }
    return sanitized;
  }

  if (Array.isArray(data)) {
    return data.map(item => redactSensitiveData(item));
  }

  if (typeof data === 'object') {
    const sanitizedObj: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        sanitizedObj[key] = '[REDACTED_SECRET]';
      } else {
        sanitizedObj[key] = redactSensitiveData(value);
      }
    }
    return sanitizedObj;
  }

  return data;
}

export const logger = {
  info: (message: string, meta?: Record<string, unknown>) => {
    const timestamp = new Date().toISOString();
    const sanitizedMeta = meta ? redactSensitiveData(meta) : '';
    console.info(`[${timestamp}] [INFO] ${message}`, sanitizedMeta ? JSON.stringify(sanitizedMeta) : '');
  },

  warn: (message: string, meta?: Record<string, unknown>) => {
    const timestamp = new Date().toISOString();
    const sanitizedMeta = meta ? redactSensitiveData(meta) : '';
    console.warn(`[${timestamp}] [WARN] ${message}`, sanitizedMeta ? JSON.stringify(sanitizedMeta) : '');
  },

  error: (message: string, error?: unknown, meta?: Record<string, unknown>) => {
    const timestamp = new Date().toISOString();
    const sanitizedMeta = (meta ? redactSensitiveData(meta) : {}) as Record<string, unknown>;
    const errorDetails = error instanceof Error 
      ? { name: error.name, message: error.message, ...(process.env.NODE_ENV !== 'production' ? { stack: error.stack } : {}) }
      : { raw: error };
    console.error(`[${timestamp}] [ERROR] ${message}`, JSON.stringify({ ...sanitizedMeta, error: errorDetails }));
  },

  audit: (action: string, details: Record<string, unknown>) => {
    const timestamp = new Date().toISOString();
    const sanitized = redactSensitiveData(details);
    console.log(`[${timestamp}] [AUDIT] ${action}`, JSON.stringify(sanitized));
  }
};
