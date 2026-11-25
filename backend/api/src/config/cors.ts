import type { CorsOptions } from 'cors';
import { AppError } from '../errors/AppError.js';

/**
 * Parses and sanitizes a comma-delimited string of allowed CORS origins.
 *
 * Normalization Rules:
 * 1. Trims whitespace from each origin.
 * 2. Strips trailing slashes (e.g. 'https://savelixclinic.com/' -> 'https://savelixclinic.com').
 * 3. Filters out empty tokens.
 * 4. Strictly forbids wildcard '*' when credentials are true. Throws a fatal Error if '*' is detected.
 *
 * @param rawOrigins Comma-delimited list of origins (e.g. from process.env.CORS_ALLOWED_ORIGINS)
 * @returns Array of clean, normalized origin strings
 */
export function parseAllowedOrigins(rawOrigins: string | undefined): string[] {
  if (!rawOrigins || !rawOrigins.trim()) {
    return [];
  }

  const origins = rawOrigins
    .split(',')
    .map(o => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (origins.includes('*')) {
    throw new Error('FATAL SECURITY VIOLATION: Wildcard "*" is strictly prohibited in CORS_ALLOWED_ORIGINS when credentials are enabled.');
  }

  return origins;
}

/**
 * Evaluates whether an incoming HTTP Origin header matches the explicit allowed-origins list.
 *
 * @param origin Value of request 'Origin' header
 * @param allowedOrigins Array of normalized, allowed origins
 * @returns boolean
 */
export function isOriginAllowed(origin: string | undefined, allowedOrigins: string[]): boolean {
  if (!origin) return true; // Server-to-server or non-browser request
  const normalized = origin.trim().replace(/\/+$/, '');
  return allowedOrigins.includes(normalized);
}

/**
 * Builds the hardened, credentials-enabled CORS options for Express.
 *
 * Security Invariants:
 * 1. Rejects wildcard '*' in origins when credentials are enabled.
 * 2. Never reflects arbitrary or unapproved Origin headers.
 * 3. Allows non-browser / server-to-server requests without Origin headers without attaching CORS headers.
 * 4. Returns structured HTTP 403 CORS_ORIGIN_DENIED for unapproved origins.
 * 5. Caches preflight OPTIONS verification for 24 hours (86400 seconds) via Access-Control-Max-Age.
 *
 * @param allowedOrigins Explicit list of trusted origins
 * @returns CorsOptions
 */
export function buildCorsOptions(allowedOrigins: string[]): CorsOptions {
  if (allowedOrigins.includes('*')) {
    throw new Error('FATAL SECURITY VIOLATION: Wildcard "*" is strictly prohibited in CORS options when credentials are enabled.');
  }

  return {
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile apps, curl, server-to-server, background jobs)
      if (!origin) {
        return callback(null, true);
      }

      const normalized = origin.trim().replace(/\/+$/, '');

      // Strict explicit allowlist match
      if (allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }

      // Reject unapproved origin with structured 403 Forbidden error
      const error = new AppError(`Origin '${origin}' is not allowed by CORS policy`, 403, 'CORS_ORIGIN_DENIED');
      return callback(error);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-API-Key', 'Idempotency-Key'],
    maxAge: 86400
  };
}
