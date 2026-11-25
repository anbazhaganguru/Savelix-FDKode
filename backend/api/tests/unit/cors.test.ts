import { describe, it, expect, beforeEach } from 'vitest';
import express, { type Request, type Response } from 'express';
import request from 'supertest';
import cors from 'cors';
import { parseAllowedOrigins, isOriginAllowed, buildCorsOptions } from '../../src/config/cors.js';
import { validateEnv } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';

describe('HIGH-07: CORS Security Hardening & Wildcard Elimination', () => {
  describe('1. parseAllowedOrigins & isOriginAllowed Unit Verification', () => {
    it('normalizes comma-delimited origins and removes trailing slashes', () => {
      const parsed = parseAllowedOrigins('https://savelixclinic.com/, https://crm.savelixclinic.com, http://localhost:5173/ ');
      expect(parsed).toEqual([
        'https://savelixclinic.com',
        'https://crm.savelixclinic.com',
        'http://localhost:5173'
      ]);
    });

    it('returns empty array when raw string is empty or undefined', () => {
      expect(parseAllowedOrigins('')).toEqual([]);
      expect(parseAllowedOrigins(undefined)).toEqual([]);
      expect(parseAllowedOrigins('   ')).toEqual([]);
    });

    it('throws a fatal error if wildcard "*" is present standalone', () => {
      expect(() => parseAllowedOrigins('*')).toThrow(
        'FATAL SECURITY VIOLATION: Wildcard "*" is strictly prohibited in CORS_ALLOWED_ORIGINS when credentials are enabled.'
      );
    });

    it('throws a fatal error if wildcard "*" is mixed into an origin list', () => {
      expect(() =>
        parseAllowedOrigins('https://savelixclinic.com, *, http://localhost:5173')
      ).toThrow(
        'FATAL SECURITY VIOLATION: Wildcard "*" is strictly prohibited in CORS_ALLOWED_ORIGINS when credentials are enabled.'
      );
    });

    it('correctly matches valid origins and rejects unapproved ones', () => {
      const allowed = ['https://savelixclinic.com', 'https://crm.savelixclinic.com'];
      expect(isOriginAllowed('https://savelixclinic.com', allowed)).toBe(true);
      expect(isOriginAllowed('https://savelixclinic.com/', allowed)).toBe(true);
      expect(isOriginAllowed('https://crm.savelixclinic.com', allowed)).toBe(true);
      expect(isOriginAllowed(undefined, allowed)).toBe(true); // Non-browser requests
      expect(isOriginAllowed('https://evil-attacker.com', allowed)).toBe(false);
      expect(isOriginAllowed('http://savelixclinic.com', allowed)).toBe(false); // Insecure scheme
    });
  });

  describe('2. buildCorsOptions & Middleware Behavior', () => {
    it('throws if wildcard "*" is passed into buildCorsOptions', () => {
      expect(() => buildCorsOptions(['*'])).toThrow(
        'FATAL SECURITY VIOLATION: Wildcard "*" is strictly prohibited in CORS options when credentials are enabled.'
      );
    });

    it('configures preflight maxAge to 24 hours (86400s) and credentials to true', () => {
      const options = buildCorsOptions(['https://savelixclinic.com']);
      expect(options.credentials).toBe(true);
      expect(options.maxAge).toBe(86400);
      expect(options.methods).toContain('OPTIONS');
      expect(options.allowedHeaders).toContain('X-CSRF-Token');
      expect(options.allowedHeaders).toContain('Idempotency-Key');
    });
  });

  describe('3. HTTP Request & Preflight Verification via Express', () => {
    let app: express.Express;
    const allowed = ['https://savelixclinic.com', 'https://crm.savelixclinic.com', 'http://localhost:5173'];

    beforeEach(() => {
      app = express();
      app.use(cors(buildCorsOptions(allowed)));
      app.get('/api/v1/test', (_req: Request, res: Response) => {
        res.json({ message: 'authorized resource' });
      });
      app.post('/api/v1/test', (req: Request, res: Response) => {
        res.status(201).json({ created: true });
      });
      app.use(errorHandler);
    });

    it('allows GET requests from explicitly allowed origin with credentials header', async () => {
      const res = await request(app)
        .get('/api/v1/test')
        .set('Origin', 'https://savelixclinic.com');

      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBe('https://savelixclinic.com');
      expect(res.headers['access-control-allow-credentials']).toBe('true');
      expect(res.body.message).toBe('authorized resource');
    });

    it('allows credentialed requests with cookies from allowed origin', async () => {
      const res = await request(app)
        .get('/api/v1/test')
        .set('Origin', 'https://crm.savelixclinic.com')
        .set('Cookie', 'savelix_session=test_session_token_12345');

      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBe('https://crm.savelixclinic.com');
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    it('rejects unapproved origin with HTTP 403 and never reflects the origin', async () => {
      const res = await request(app)
        .get('/api/v1/test')
        .set('Origin', 'https://evil-attacker.com');

      expect(res.status).toBe(403);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.headers['access-control-allow-credentials']).toBeUndefined();
      expect(res.body.error.code).toBe('CORS_ORIGIN_DENIED');
      expect(res.body.error.message).toContain('not allowed by CORS policy');
    });

    it('allows non-browser requests without an Origin header (curl / server-to-server)', async () => {
      const res = await request(app).get('/api/v1/test');

      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.body.message).toBe('authorized resource');
    });

    it('rejects malformed or empty Origin headers with HTTP 403', async () => {
      const malformedOrigins = ['null', 'https://', ';;;evil', 'http://insecure-domain.com'];

      for (const origin of malformedOrigins) {
        const res = await request(app)
          .get('/api/v1/test')
          .set('Origin', origin);

        expect(res.status).toBe(403);
        expect(res.headers['access-control-allow-origin']).toBeUndefined();
        expect(res.body.error.code).toBe('CORS_ORIGIN_DENIED');
      }
    });

    it('successfully handles OPTIONS preflight request from allowed origin', async () => {
      const res = await request(app)
        .options('/api/v1/test')
        .set('Origin', 'https://savelixclinic.com')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'Content-Type, X-CSRF-Token, Idempotency-Key');

      expect(res.status).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe('https://savelixclinic.com');
      expect(res.headers['access-control-allow-credentials']).toBe('true');
      expect(res.headers['access-control-allow-methods']).toContain('POST');
      expect(res.headers['access-control-allow-headers']).toContain('X-CSRF-Token');
      expect(res.headers['access-control-max-age']).toBe('86400');
    });

    it('rejects OPTIONS preflight request from unapproved origin with HTTP 403', async () => {
      const res = await request(app)
        .options('/api/v1/test')
        .set('Origin', 'https://malicious-phishing-site.com')
        .set('Access-Control-Request-Method', 'POST');

      expect(res.status).toBe(403);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.body.error.code).toBe('CORS_ORIGIN_DENIED');
    });
  });

  describe('4. Environment Validation & Startup Fail-Safe Checks', () => {
    it('fails environment validation if CORS_ALLOWED_ORIGINS contains wildcard "*"', () => {
      expect(() =>
        validateEnv({
          NODE_ENV: 'development',
          CORS_ALLOWED_ORIGINS: 'http://localhost:5173, *'
        })
      ).toThrow('FATAL SECURITY VIOLATION: Wildcard "*" is strictly prohibited in CORS_ALLOWED_ORIGINS');
    });

    it('fails startup in production if CORS_ALLOWED_ORIGINS is empty', () => {
      expect(() =>
        validateEnv({
          NODE_ENV: 'production',
          ALLOW_LOCAL_CONSOLE_OTP: 'false',
          COOKIE_SECURE: 'true',
          SESSION_SECRET: 'production_secret_32_chars_long_1234',
          CSRF_SECRET: 'production_csrf_32_chars_long_12345',
          TURNSTILE_SECRET_KEY: '0x4AAAAAAAPRODSECRETKEY1234567890!',
          CORS_ALLOWED_ORIGINS: '   '
        })
      ).toThrow('FATAL SECURITY VIOLATION: CORS_ALLOWED_ORIGINS cannot be empty in production');
    });

    it('fails startup in production if CORS_ALLOWED_ORIGINS contains an insecure HTTP origin', () => {
      expect(() =>
        validateEnv({
          NODE_ENV: 'production',
          ALLOW_LOCAL_CONSOLE_OTP: 'false',
          COOKIE_SECURE: 'true',
          SESSION_SECRET: 'production_secret_32_chars_long_1234',
          CSRF_SECRET: 'production_csrf_32_chars_long_12345',
          TURNSTILE_SECRET_KEY: '0x4AAAAAAAPRODSECRETKEY1234567890!',
          CORS_ALLOWED_ORIGINS: 'https://savelixclinic.com, http://insecure-domain.com'
        })
      ).toThrow('FATAL SECURITY VIOLATION: In production, CORS origins must use HTTPS');
    });

    it('fails startup in production if an origin contains a trailing slash', () => {
      expect(() =>
        validateEnv({
          NODE_ENV: 'production',
          ALLOW_LOCAL_CONSOLE_OTP: 'false',
          COOKIE_SECURE: 'true',
          SESSION_SECRET: 'production_secret_32_chars_long_1234',
          CSRF_SECRET: 'production_csrf_32_chars_long_12345',
          TURNSTILE_SECRET_KEY: '0x4AAAAAAAPRODSECRETKEY1234567890!',
          CORS_ALLOWED_ORIGINS: 'https://savelixclinic.com/'
        })
      ).toThrow('CORS origin must not contain a trailing slash');
    });

    it('passes production environment validation with clean HTTPS origins', () => {
      const prod = validateEnv({
        NODE_ENV: 'production',
        ALLOW_LOCAL_CONSOLE_OTP: 'false',
        COOKIE_SECURE: 'true',
        SESSION_SECRET: 'production_secret_32_chars_long_1234',
        CSRF_SECRET: 'production_csrf_32_chars_long_12345',
        TURNSTILE_SECRET_KEY: '0x4AAAAAAAPRODSECRETKEY1234567890!',
        CORS_ALLOWED_ORIGINS: 'https://savelixclinic.com, https://crm.savelixclinic.com'
      });
      expect(prod.CORS_ALLOWED_ORIGINS).toBe('https://savelixclinic.com, https://crm.savelixclinic.com');
    });
  });

  describe('5. Full Application Integration (createApp)', () => {
    it('integrates with createApp and allows health endpoint requests from configured origins', async () => {
      const app = createApp();
      const res = await request(app)
        .get('/api/v1/public/health')
        .set('Origin', 'http://localhost:5173');

      expect([200, 503]).toContain(res.status);
      expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });
  });
});
