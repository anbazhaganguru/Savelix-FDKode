import { z } from 'zod';
import path from 'node:path';

// Attempt to load .env file if available (Node.js 20.6+)
if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile();
  } catch {
    try {
      process.loadEnvFile(path.resolve(process.cwd(), 'backend/api/.env'));
    } catch {
      try {
        process.loadEnvFile(path.resolve(process.cwd(), '../../.env'));
      } catch {
        // Fall back to process.env defaults
      }
    }
  }
}

const BooleanString = z.union([
  z.boolean(),
  z.enum(['true', 'false']).transform(v => v === 'true')
]);

export const DEV_DEFAULT_CSRF_SECRET = 'development_csrf_secret_min_32_bytes_long!!';

const EnvironmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  API_BASE_URL: z.string().default('http://localhost:4000'),
  API_VERSION: z.string().default('v1'),

  // PostgreSQL Connection
  DATABASE_URL: z.string().default('postgresql://postgres:postgres@localhost:5432/savelix_crm_test?sslmode=disable'),
  DATABASE_POOL_MIN: z.coerce.number().default(1),
  DATABASE_POOL_MAX: z.coerce.number().default(10),

  // CORS Origins
  CORS_ALLOWED_ORIGINS: z.string().default('https://anbazhaganguru.github.io,http://localhost:5173,http://localhost:4173'),

  // Sessions & CSRF
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters').default('development_session_secret_min_32_bytes_long!!'),
  CSRF_SECRET: z.string().optional(),
  SESSION_MAX_AGE_SECONDS: z.coerce.number().default(28800),
  COOKIE_SECURE: BooleanString.default(false),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('strict'),

  // Two-Factor Auth Settings
  OTP_EXPIRY_SECONDS: z.coerce.number().default(300),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().default(60),
  OTP_MAX_ATTEMPTS: z.coerce.number().default(3),
  ALLOW_LOCAL_CONSOLE_OTP: BooleanString.default(true),

  // Indian Telecom DLT Settings (Mandatory in production)
  OTP_PROVIDER: z.enum(['twilio', 'aws_sns', 'msg91', 'console']).default('console'),
  TRAI_DLT_ENTITY_ID: z.string().optional(),
  TRAI_DLT_HEADER_ID: z.string().optional(),
  TRAI_DLT_TEMPLATE_ID: z.string().optional(),

  // Encryption Key Ring (AES-256-GCM)
  ACTIVE_ENCRYPTION_KEY_ID: z.string().default('kid_2026_v1'),
  ENCRYPTION_KEY_RING: z.string().default('{"kid_2026_v1":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}'),

  // Public Ingestion Rate Limits & Turnstile
  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(3600000),
  RATE_LIMIT_MAX_PUBLIC_SUBMISSIONS: z.coerce.number().optional(),
  TRUST_PROXY: z.union([
    z.boolean(),
    z.string()
  ]).default('loopback'),
  TURNSTILE_SECRET_KEY: z.string().default('dev_turnstile_dummy_secret'),
  TURNSTILE_ALLOWED_HOSTNAMES: z.string().optional(),
  TURNSTILE_EXPECTED_ACTION: z.string().optional().default('public_lead'),

  // SMTP Email Configuration (Password Reset Verification Codes)
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_SECURE: BooleanString.default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM_EMAIL: z.string().optional()
}).superRefine((data, ctx) => {
  // CRITICAL SECURITY INVARIANT: Console OTP must NEVER be active in production
  if (data.NODE_ENV === 'production' && data.ALLOW_LOCAL_CONSOLE_OTP) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'FATAL SECURITY VIOLATION: ALLOW_LOCAL_CONSOLE_OTP must be FALSE in production environments.',
      path: ['ALLOW_LOCAL_CONSOLE_OTP']
    });
  }

  // CRITICAL SECURITY INVARIANT: In production, enforce HTTPS cookies and production secrets
  if (data.NODE_ENV === 'production') {
    if (!data.COOKIE_SECURE) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'FATAL SECURITY VIOLATION: COOKIE_SECURE must be TRUE in production environments.',
        path: ['COOKIE_SECURE']
      });
    }

    if (data.SESSION_SECRET.includes('development')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'FATAL SECURITY VIOLATION: Default development secrets cannot be used in production.',
        path: ['SESSION_SECRET']
      });
    }

    // CRITICAL SECURITY INVARIANT: In production, CSRF_SECRET is mandatory, non-empty, and high entropy
    if (data.CSRF_SECRET === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'FATAL SECURITY VIOLATION: CSRF_SECRET is required in production and must be explicitly configured.',
        path: ['CSRF_SECRET']
      });
    } else {
      const trimmedCsrf = data.CSRF_SECRET.trim();
      if (trimmedCsrf.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'FATAL SECURITY VIOLATION: CSRF_SECRET cannot be empty or whitespace-only.',
          path: ['CSRF_SECRET']
        });
      } else if (trimmedCsrf.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'FATAL SECURITY VIOLATION: CSRF_SECRET must be at least 32 characters in production.',
          path: ['CSRF_SECRET']
        });
      } else {
        const uniqueChars = new Set(trimmedCsrf).size;
        if (uniqueChars < 8) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'FATAL SECURITY VIOLATION: CSRF_SECRET has insufficient entropy (must contain at least 8 unique characters).',
            path: ['CSRF_SECRET']
          });
        }

        const lowerCsrf = trimmedCsrf.toLowerCase();
        const bannedKeywords = ['development', 'default', 'changeme', 'placeholder', 'dummy', 'sample'];
        for (const kw of bannedKeywords) {
          if (lowerCsrf.includes(kw)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'FATAL SECURITY VIOLATION: Default development secrets cannot be used in production.',
              path: ['CSRF_SECRET']
            });
            break;
          }
        }
      }
    }

    if (data.TURNSTILE_SECRET_KEY === 'dev_turnstile_dummy_secret') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'FATAL SECURITY VIOLATION: Default dummy Turnstile secret cannot be used in production environments.',
        path: ['TURNSTILE_SECRET_KEY']
      });
    }

    if (data.TURNSTILE_ALLOWED_HOSTNAMES !== undefined && data.TURNSTILE_ALLOWED_HOSTNAMES.trim() !== '') {
      const hostnames = data.TURNSTILE_ALLOWED_HOSTNAMES.split(',').map(h => h.trim()).filter(Boolean);
      for (const h of hostnames) {
        if (h === '*' || h.includes('*')) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'FATAL SECURITY VIOLATION: TURNSTILE_ALLOWED_HOSTNAMES cannot contain wildcards (*).',
            path: ['TURNSTILE_ALLOWED_HOSTNAMES']
          });
        }
      }
    }

    // In production, validate that CORS origins are explicitly configured, non-empty, and secure
    const prodCorsOrigins = data.CORS_ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean);
    if (prodCorsOrigins.length === 0 || !data.CORS_ALLOWED_ORIGINS.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'FATAL SECURITY VIOLATION: CORS_ALLOWED_ORIGINS cannot be empty in production.',
        path: ['CORS_ALLOWED_ORIGINS']
      });
    }

    for (const origin of prodCorsOrigins) {
      if (origin.endsWith('/')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `CORS origin must not contain a trailing slash: "${origin}".`,
          path: ['CORS_ALLOWED_ORIGINS']
        });
      }
      if (!origin.startsWith('https://') && !origin.includes('localhost') && !origin.includes('127.0.0.1')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `FATAL SECURITY VIOLATION: In production, CORS origins must use HTTPS. Insecure origin: "${origin}".`,
          path: ['CORS_ALLOWED_ORIGINS']
        });
      }
    }
  }

  // CRITICAL SECURITY INVARIANT: Wildcard '*' is strictly prohibited in CORS_ALLOWED_ORIGINS
  const allCorsOrigins = data.CORS_ALLOWED_ORIGINS.split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
  if (allCorsOrigins.includes('*')) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'FATAL SECURITY VIOLATION: Wildcard "*" is strictly prohibited in CORS_ALLOWED_ORIGINS when credentials are enabled.',
      path: ['CORS_ALLOWED_ORIGINS']
    });
  }

  // In development and test, if CSRF_SECRET is explicitly provided, validate non-empty and length
  if (data.NODE_ENV !== 'production' && data.CSRF_SECRET !== undefined) {
    const trimmedCsrf = data.CSRF_SECRET.trim();
    if (trimmedCsrf.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'CSRF_SECRET cannot be empty or whitespace-only.',
        path: ['CSRF_SECRET']
      });
    } else if (trimmedCsrf.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'CSRF_SECRET must be at least 32 characters.',
        path: ['CSRF_SECRET']
      });
    }
  }

  // Validate Encryption Key Ring format (must be valid JSON object with hex keys of 32 bytes = 64 hex chars)
  try {
    const keyRing = JSON.parse(data.ENCRYPTION_KEY_RING);
    if (typeof keyRing !== 'object' || keyRing === null || Array.isArray(keyRing)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'ENCRYPTION_KEY_RING must be a valid JSON object mapping key IDs to hex keys',
        path: ['ENCRYPTION_KEY_RING']
      });
    } else {
      for (const [kid, keyHex] of Object.entries(keyRing)) {
        if (typeof keyHex !== 'string' || keyHex.length !== 64 || !/^[0-9a-fA-F]+$/.test(keyHex)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Encryption key for '${kid}' must be a 64-character hex string (32 bytes)`,
            path: ['ENCRYPTION_KEY_RING']
          });
        }
      }
      if (!keyRing[data.ACTIVE_ENCRYPTION_KEY_ID]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `ACTIVE_ENCRYPTION_KEY_ID '${data.ACTIVE_ENCRYPTION_KEY_ID}' does not exist in ENCRYPTION_KEY_RING`,
          path: ['ACTIVE_ENCRYPTION_KEY_ID']
        });
      }
    }
  } catch {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'ENCRYPTION_KEY_RING is not valid JSON',
      path: ['ENCRYPTION_KEY_RING']
    });
  }
}).transform((data) => ({
  ...data,
  CSRF_SECRET: (data.CSRF_SECRET && data.CSRF_SECRET.trim()) ? data.CSRF_SECRET.trim() : DEV_DEFAULT_CSRF_SECRET
}));

export type Environment = z.infer<typeof EnvironmentSchema>;

export function validateEnv(rawEnv: Record<string, unknown> = process.env): Environment {
  const parsed = EnvironmentSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(i => `[${i.path.join('.')}]: ${i.message}`).join('\n');
    throw new Error(`Invalid Environment Configuration:\n${issues}`);
  }
  return parsed.data;
}

// Cached singleton configuration for the runtime
let cachedConfig: Environment | null = null;

export function getConfig(): Environment {
  if (!cachedConfig) {
    cachedConfig = validateEnv(process.env);
  }
  return cachedConfig;
}

export function resetConfigForTesting(overrides?: Partial<Record<string, unknown>>): Environment {
  cachedConfig = validateEnv({ ...process.env, ...overrides });
  return cachedConfig;
}

export function getPublicLeadRateLimitMax(config: Environment): number {
  if (config.NODE_ENV === 'development') {
    if (process.env.RATE_LIMIT_DEV_MAX_PUBLIC_SUBMISSIONS) {
      const devMax = Number(process.env.RATE_LIMIT_DEV_MAX_PUBLIC_SUBMISSIONS);
      if (!isNaN(devMax) && devMax > 0) return devMax;
    }
    if (config.RATE_LIMIT_MAX_PUBLIC_SUBMISSIONS !== undefined && config.RATE_LIMIT_MAX_PUBLIC_SUBMISSIONS !== 5) {
      return config.RATE_LIMIT_MAX_PUBLIC_SUBMISSIONS;
    }
    return 100;
  }
  return config.RATE_LIMIT_MAX_PUBLIC_SUBMISSIONS ?? 5;
}
