import { describe, it, expect, beforeEach, vi } from 'vitest';
import express, { type Request, type Response } from 'express';
import request from 'supertest';
import {
  createRateLimiter,
  normalizeIp,
  passwordRecoveryRateLimiter,
  PASSWORD_RECOVERY_LOCKOUT_MS
} from '../../src/middleware/rateLimiter.js';
import { getPublicLeadRateLimitMax, validateEnv } from '../../src/config/env.js';

describe('Rate Limiter Middleware & Configuration (Unit & Security)', () => {
  describe('1. normalizeIp helper', () => {
    it('normalizes IPv4-mapped IPv6 loopback to clean IPv4', () => {
      expect(normalizeIp('::ffff:127.0.0.1')).toBe('127.0.0.1');
    });

    it('normalizes IPv4-mapped IPv6 public address', () => {
      expect(normalizeIp('::ffff:203.0.113.195')).toBe('203.0.113.195');
    });

    it('preserves clean IPv4 and IPv6 addresses', () => {
      expect(normalizeIp('127.0.0.1')).toBe('127.0.0.1');
      expect(normalizeIp('::1')).toBe('::1');
      expect(normalizeIp('2001:db8::1')).toBe('2001:db8::1');
    });

    it('handles undefined or whitespace gracefully', () => {
      expect(normalizeIp(undefined)).toBe('unknown_ip');
      expect(normalizeIp('  192.168.1.1  ')).toBe('192.168.1.1');
    });
  });

  describe('2. Requests within limit', () => {
    it('allows requests within limit and sets RateLimit headers', async () => {
      const limiter = createRateLimiter({
        windowMs: 60 * 1000,
        max: 3,
        message: 'Rate limit exceeded'
      });

      const app = express();
      app.use(limiter);
      app.get('/test', (_req, res) => res.json({ ok: true }));

      const res1 = await request(app).get('/test');
      expect(res1.status).toBe(200);
      expect(res1.headers['ratelimit-limit']).toBe('3');
      expect(res1.headers['ratelimit-remaining']).toBe('2');
      expect(res1.headers['ratelimit-reset']).toBeDefined();

      const res2 = await request(app).get('/test');
      expect(res2.status).toBe(200);
      expect(res2.headers['ratelimit-remaining']).toBe('1');

      const res3 = await request(app).get('/test');
      expect(res3.status).toBe(200);
      expect(res3.headers['ratelimit-remaining']).toBe('0');
    });
  });

  describe('3. Requests exceeding limit', () => {
    it('rejects requests beyond max with HTTP 429 and Retry-After', async () => {
      const limiter = createRateLimiter({
        windowMs: 60 * 1000,
        max: 2,
        message: 'Custom rate limit exceeded message'
      });

      const app = express();
      app.use(limiter);
      app.get('/test', (_req, res) => res.json({ ok: true }));
      // Error handler to serialize AppError
      app.use((err: any, _req: Request, res: Response, _next: any) => {
        res.status(err.statusCode || 500).json({
          success: false,
          error: { code: err.code, message: err.message }
        });
      });

      await request(app).get('/test');
      await request(app).get('/test');

      const resBlocked = await request(app).get('/test');
      expect(resBlocked.status).toBe(429);
      expect(resBlocked.headers['retry-after']).toBeDefined();
      expect(resBlocked.headers['ratelimit-remaining']).toBe('0');
      expect(resBlocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
      expect(resBlocked.body.error.message).toBe('Custom rate limit exceeded message');
    });
  });

  describe('4. Rate-limit reset', () => {
    it('resets in-memory bucket when middleware.reset() is called', async () => {
      const limiter = createRateLimiter({
        windowMs: 60 * 1000,
        max: 1
      });

      const app = express();
      app.use(limiter);
      app.get('/test', (_req, res) => res.json({ ok: true }));
      app.use((err: any, _req: Request, res: Response, _next: any) => {
        res.status(err.statusCode || 500).json({ error: err.message });
      });

      const res1 = await request(app).get('/test');
      expect(res1.status).toBe(200);

      const resBlocked = await request(app).get('/test');
      expect(resBlocked.status).toBe(429);

      // Manual reset
      limiter.reset();

      const resAfterReset = await request(app).get('/test');
      expect(resAfterReset.status).toBe(200);
      expect(resAfterReset.headers['ratelimit-remaining']).toBe('0');
    });

    it('resets bucket after sliding window expires', async () => {
      let currentTime = 1000000;
      vi.spyOn(Date, 'now').mockImplementation(() => currentTime);

      const limiter = createRateLimiter({
        windowMs: 1000, // 1 second
        max: 1
      });

      const app = express();
      app.use(limiter);
      app.get('/test', (_req, res) => res.json({ ok: true }));
      app.use((err: any, _req: Request, res: Response, _next: any) => {
        res.status(err.statusCode || 500).json({ error: err.message });
      });

      const res1 = await request(app).get('/test');
      expect(res1.status).toBe(200);

      const res2 = await request(app).get('/test');
      expect(res2.status).toBe(429);

      // Advance time past windowMs (1001ms)
      currentTime += 1001;

      const res3 = await request(app).get('/test');
      expect(res3.status).toBe(200);

      vi.restoreAllMocks();
    });
  });

  describe('5. Invalid requests handling (skipFailedRequests)', () => {
    it('does not consume quota when skipFailedRequests is true and request returns 422 or 400', async () => {
      const limiter = createRateLimiter({
        windowMs: 60 * 1000,
        max: 2,
        skipFailedRequests: true
      });

      const app = express();
      app.use(express.json());
      app.use(limiter);
      app.post('/test', (req, res) => {
        if (!req.body?.valid) {
          return res.status(422).json({ error: 'Validation failed' });
        }
        return res.status(201).json({ success: true });
      });
      app.use((err: any, _req: Request, res: Response, _next: any) => {
        res.status(err.statusCode || 500).json({ error: err.message });
      });

      // Submit 3 invalid requests in a row
      for (let i = 0; i < 3; i++) {
        const failRes = await request(app).post('/test').send({ valid: false });
        expect(failRes.status).toBe(422);
      }

      // Quota must NOT have been exhausted by validation failures!
      // Valid request 1
      const pass1 = await request(app).post('/test').send({ valid: true });
      expect(pass1.status).toBe(201);

      // Valid request 2
      const pass2 = await request(app).post('/test').send({ valid: true });
      expect(pass2.status).toBe(201);

      // Request 3 exceeding limit must now be rate-limited
      const blocked = await request(app).post('/test').send({ valid: true });
      expect(blocked.status).toBe(429);
    });
  });

  describe('6. Proxy / IP handling and isolated buckets', () => {
    it('isolates rate limit counters across distinct IP addresses', async () => {
      const limiter = createRateLimiter({
        windowMs: 60 * 1000,
        max: 1
      });

      const app = express();
      app.set('trust proxy', 'loopback');
      app.use(limiter);
      app.get('/test', (_req, res) => res.json({ ok: true }));
      app.use((err: any, _req: Request, res: Response, _next: any) => {
        res.status(err.statusCode || 500).json({ error: err.message });
      });

      // Request from IP A
      const resA1 = await request(app).get('/test').set('X-Forwarded-For', '203.0.113.1');
      expect(resA1.status).toBe(200);

      // Second request from IP A is blocked
      const resA2 = await request(app).get('/test').set('X-Forwarded-For', '203.0.113.1');
      expect(resA2.status).toBe(429);

      // Request from distinct IP B succeeds (isolated bucket)
      const resB1 = await request(app).get('/test').set('X-Forwarded-For', '203.0.113.2');
      expect(resB1.status).toBe(200);
    });

    it('distrusts spoofed X-Forwarded-For when trust proxy is false', async () => {
      const limiter = createRateLimiter({
        windowMs: 60 * 1000,
        max: 1
      });

      const app = express();
      app.set('trust proxy', false); // Do not trust proxy headers
      app.use(limiter);
      app.get('/test', (_req, res) => res.json({ ok: true }));
      app.use((err: any, _req: Request, res: Response, _next: any) => {
        res.status(err.statusCode || 500).json({ error: err.message });
      });

      // First request with fake IP header
      const res1 = await request(app).get('/test').set('X-Forwarded-For', '1.1.1.1');
      expect(res1.status).toBe(200);

      // Second request with different fake IP header still blocked because socket IP is identical
      const res2 = await request(app).get('/test').set('X-Forwarded-For', '2.2.2.2');
      expect(res2.status).toBe(429);
    });
  });

  describe('7. Development vs. Production configuration verification', () => {
    it('defaults to 100 submissions in development when unspecified', () => {
      const devConfig = validateEnv({
        NODE_ENV: 'development'
      });
      expect(getPublicLeadRateLimitMax(devConfig)).toBe(100);
    });

    it('defaults to strict 5 submissions in production when unspecified', () => {
      const prodConfig = validateEnv({
        NODE_ENV: 'production',
        ALLOW_LOCAL_CONSOLE_OTP: 'false',
        COOKIE_SECURE: 'true',
        SESSION_SECRET: 'production_secret_32_chars_long_1234',
        CSRF_SECRET: 'production_csrf_32_chars_long_12345',
        TURNSTILE_SECRET_KEY: '0x4AAAAAAAPRODSECRETKEY1234567890!'
      });
      expect(getPublicLeadRateLimitMax(prodConfig)).toBe(5);
    });

    it('defaults to 5 submissions in test when unspecified', () => {
      const testConfig = validateEnv({
        NODE_ENV: 'test'
      });
      expect(getPublicLeadRateLimitMax(testConfig)).toBe(5);
    });

    it('respects explicit RATE_LIMIT_MAX_PUBLIC_SUBMISSIONS override in any environment', () => {
      const explicitDev = validateEnv({
        NODE_ENV: 'development',
        RATE_LIMIT_MAX_PUBLIC_SUBMISSIONS: '25'
      });
      expect(getPublicLeadRateLimitMax(explicitDev)).toBe(25);

      const explicitProd = validateEnv({
        NODE_ENV: 'production',
        ALLOW_LOCAL_CONSOLE_OTP: 'false',
        COOKIE_SECURE: 'true',
        SESSION_SECRET: 'production_secret_32_chars_long_1234',
        CSRF_SECRET: 'production_csrf_32_chars_long_12345',
        TURNSTILE_SECRET_KEY: '0x4AAAAAAAPRODSECRETKEY1234567890!',
        RATE_LIMIT_MAX_PUBLIC_SUBMISSIONS: '10'
      });
      expect(getPublicLeadRateLimitMax(explicitProd)).toBe(10);
    });

    it('supports dynamic max evaluation via function in createRateLimiter', async () => {
      let currentMax = 2;
      const limiter = createRateLimiter({
        windowMs: 60 * 1000,
        max: () => currentMax
      });

      const app = express();
      app.use(limiter);
      app.get('/test', (_req, res) => res.json({ ok: true }));
      app.use((err: any, _req: Request, res: Response, _next: any) => {
        res.status(err.statusCode || 500).json({ error: err.message });
      });

      const res1 = await request(app).get('/test');
      expect(res1.status).toBe(200);
      expect(res1.headers['ratelimit-limit']).toBe('2');

      // Change dynamic max on the fly
      currentMax = 10;
      const res2 = await request(app).get('/test');
      expect(res2.status).toBe(200);
      expect(res2.headers['ratelimit-limit']).toBe('10');
      expect(res2.headers['ratelimit-remaining']).toBe('8');
    });
  });

  describe('8. Password recovery 30-minute rate limiter & clock expiry', () => {
    it('enforces a 30-minute lockout window with an accurate 30 minutes message', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        passwordRecoveryRateLimiter.reset();
        expect(PASSWORD_RECOVERY_LOCKOUT_MS).toBe(30 * 60 * 1000);

        const app = express();
        app.use(express.json());
        app.post('/forgot-password/request-otp', passwordRecoveryRateLimiter, (_req, res) => res.json({ ok: true }));
        app.use((err: any, _req: Request, res: Response, _next: any) => {
          res.status(err.statusCode || 500).json({
            success: false,
            error: { code: err.code, message: err.message }
          });
        });

        for (let i = 0; i < 3; i++) {
          const okRes = await request(app)
            .post('/forgot-password/request-otp')
            .send({ email: 'admin@example.com' });
          expect(okRes.status).toBe(200);
        }

        const blocked = await request(app)
          .post('/forgot-password/request-otp')
          .send({ email: 'admin@example.com' });
        expect(blocked.status).toBe(429);
        expect(blocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
        expect(blocked.body.error.message).toContain('30 minutes');
        expect(blocked.body.error.message).not.toContain('1 hour');

        // Still blocked at 29 minutes
        vi.advanceTimersByTime(29 * 60 * 1000);
        const stillBlocked = await request(app)
          .post('/forgot-password/request-otp')
          .send({ email: 'admin@example.com' });
        expect(stillBlocked.status).toBe(429);

        // Allowed again after 30 minutes have elapsed
        vi.advanceTimersByTime(2 * 60 * 1000);
        const recovered = await request(app)
          .post('/forgot-password/request-otp')
          .send({ email: 'admin@example.com' });
        expect(recovered.status).toBe(200);
      } finally {
        passwordRecoveryRateLimiter.reset();
        vi.useRealTimers();
      }
    });
  });
});

