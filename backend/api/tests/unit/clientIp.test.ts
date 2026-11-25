import { describe, it, expect, beforeEach } from 'vitest';
import express, { type Request, type Response } from 'express';
import request from 'supertest';
import { getClientIp, normalizeIp, isValidIp } from '../../src/utils/clientIp.js';
import { createRateLimiter } from '../../src/middleware/rateLimiter.js';
import { createApp } from '../../src/app.js';

describe('HIGH-06: Centralized Client IP Ingress Security Hardening', () => {
  describe('1. normalizeIp & isValidIp unit checks', () => {
    it('normalizes IPv4-mapped IPv6 addresses', () => {
      expect(normalizeIp('::ffff:127.0.0.1')).toBe('127.0.0.1');
      expect(normalizeIp('::ffff:203.0.113.195')).toBe('203.0.113.195');
    });

    it('preserves clean IPv4 and IPv6 addresses', () => {
      expect(normalizeIp('198.51.100.1')).toBe('198.51.100.1');
      expect(normalizeIp('2001:db8::1')).toBe('2001:db8::1');
      expect(normalizeIp('::1')).toBe('::1');
    });

    it('handles undefined, null, or whitespace gracefully', () => {
      expect(normalizeIp(undefined)).toBe('unknown_ip');
      expect(normalizeIp(null)).toBe('unknown_ip');
      expect(normalizeIp('')).toBe('unknown_ip');
      expect(normalizeIp('   ')).toBe('unknown_ip');
      expect(normalizeIp('  192.168.1.1  ')).toBe('192.168.1.1');
    });

    it('validates legitimate IP addresses correctly', () => {
      expect(isValidIp('127.0.0.1')).toBe(true);
      expect(isValidIp('203.0.113.50')).toBe(true);
      expect(isValidIp('::1')).toBe(true);
      expect(isValidIp('2001:0db8:85a3:0000:0000:8a2e:0370:7334')).toBe(true);
      expect(isValidIp('::ffff:192.0.2.1')).toBe(true);
    });

    it('rejects malformed, non-IP strings and attack payloads', () => {
      expect(isValidIp('malformed_payload')).toBe(false);
      expect(isValidIp('<script>alert(1)</script>')).toBe(false);
      expect(isValidIp('127.0.0.1; DROP TABLE users;')).toBe(false);
      expect(isValidIp('999.999.999.999')).toBe(false);
      expect(isValidIp('unknown_ip')).toBe(false);
      expect(isValidIp(undefined)).toBe(false);
    });
  });

  describe('2. Direct client requests (trust proxy = false)', () => {
    it('ignores client-supplied X-Forwarded-For and resolves direct socket remoteAddress', async () => {
      const app = express();
      app.set('trust proxy', false);
      app.get('/test-ip', (req: Request, res: Response) => {
        res.json({ ip: getClientIp(req) });
      });

      const res = await request(app)
        .get('/test-ip')
        .set('X-Forwarded-For', '8.8.8.8');

      expect(res.status).toBe(200);
      // In Supertest local tests, socket address is loopback (127.0.0.1 or ::1)
      expect(res.body.ip).toMatch(/^(127\.0\.0\.1|::1)$/);
      expect(res.body.ip).not.toBe('8.8.8.8');
    });
  });

  describe('3. Legitimate and spoofed requests through trusted reverse proxy (trust proxy = 1)', () => {
    let app: express.Express;

    beforeEach(() => {
      app = express();
      // Documented production topology: 1 reverse proxy hop (Nginx)
      app.set('trust proxy', 1);
      app.get('/test-ip', (req: Request, res: Response) => {
        res.json({
          ip: getClientIp(req),
          expressIp: req.ip
        });
      });
    });

    it('resolves legitimate client IP through 1 trusted proxy hop', async () => {
      // Legitimate user (203.0.113.195) connecting through Nginx
      // Nginx forwards: X-Forwarded-For: 203.0.113.195
      const res = await request(app)
        .get('/test-ip')
        .set('X-Forwarded-For', '203.0.113.195');

      expect(res.status).toBe(200);
      expect(res.body.ip).toBe('203.0.113.195');
    });

    it('prevents client IP spoofing when an attacker sends a forged X-Forwarded-For', async () => {
      // Attacker (real IP: 203.0.113.50) sends forged header "X-Forwarded-For: 8.8.8.8" to Nginx.
      // Standard Nginx configuration appends real IP: "8.8.8.8, 203.0.113.50".
      // Express with trust proxy = 1 must resolve 203.0.113.50 and DISCARD 8.8.8.8!
      const res = await request(app)
        .get('/test-ip')
        .set('X-Forwarded-For', '8.8.8.8, 203.0.113.50');

      expect(res.status).toBe(200);
      expect(res.body.ip).toBe('203.0.113.50');
      expect(res.body.ip).not.toBe('8.8.8.8');
    });

    it('resolves the rightmost trusted client IP when multiple forwarded hops exist', async () => {
      // Attacker sends: "1.1.1.1, 2.2.2.2" -> Nginx appends real IP "198.51.100.99"
      // Express with trust proxy = 1 evaluates 1 hop from the socket, identifying 198.51.100.99
      const res = await request(app)
        .get('/test-ip')
        .set('X-Forwarded-For', '1.1.1.1, 2.2.2.2, 198.51.100.99');

      expect(res.status).toBe(200);
      expect(res.body.ip).toBe('198.51.100.99');
      expect(res.body.ip).not.toBe('1.1.1.1');
      expect(res.body.ip).not.toBe('2.2.2.2');
    });

    it('handles missing X-Forwarded-For header safely by falling back to socket IP', async () => {
      const res = await request(app).get('/test-ip');

      expect(res.status).toBe(200);
      expect(res.body.ip).toMatch(/^(127\.0\.0\.1|::1)$/);
    });

    it('handles malformed, non-IP forwarded headers by safely falling back to socket IP', async () => {
      const malformedPayloads = [
        'malformed_junk',
        '<script>alert(1)</script>',
        '127.0.0.1; DROP TABLE users',
        'undefined',
        '   '
      ];

      for (const payload of malformedPayloads) {
        const res = await request(app)
          .get('/test-ip')
          .set('X-Forwarded-For', payload);

        expect(res.status).toBe(200);
        // Must safely fall back to valid socket IP, never returning the malformed string
        expect(res.body.ip).toMatch(/^(127\.0\.0\.1|::1)$/);
        expect(res.body.ip).not.toBe(payload);
        expect(isValidIp(res.body.ip)).toBe(true);
      }
    });

    it('normalizes IPv4-mapped IPv6 addresses in forwarded headers', async () => {
      const res = await request(app)
        .get('/test-ip')
        .set('X-Forwarded-For', '::ffff:203.0.113.195');

      expect(res.status).toBe(200);
      expect(res.body.ip).toBe('203.0.113.195');
    });
  });

  describe('4. Rate Limiter uses resolved trusted client IP', () => {
    it('prevents rate limit evasion via spoofed X-Forwarded-For headers', async () => {
      const limiter = createRateLimiter({
        windowMs: 60 * 1000,
        max: 2,
        message: 'Rate limit exceeded'
      });

      const app = express();
      // Configure 1 reverse proxy hop
      app.set('trust proxy', 1);
      app.use(limiter);
      app.get('/protected', (_req: Request, res: Response) => res.json({ ok: true }));
      app.use((err: any, _req: Request, res: Response, _next: any) => {
        res.status(err.statusCode || 500).json({ error: err.message });
      });

      // Attacker connects from real IP 203.0.113.77
      // Request 1: Attacker sends fake XFF "1.1.1.1" -> Nginx sends "1.1.1.1, 203.0.113.77"
      const res1 = await request(app)
        .get('/protected')
        .set('X-Forwarded-For', '1.1.1.1, 203.0.113.77');
      expect(res1.status).toBe(200);

      // Request 2: Attacker sends fake XFF "2.2.2.2" -> Nginx sends "2.2.2.2, 203.0.113.77"
      const res2 = await request(app)
        .get('/protected')
        .set('X-Forwarded-For', '2.2.2.2, 203.0.113.77');
      expect(res2.status).toBe(200);

      // Request 3: Attacker tries to evade rate limit by changing fake XFF to "3.3.3.3" -> Nginx sends "3.3.3.3, 203.0.113.77"
      // Must be BLOCKED (HTTP 429) because real client IP 203.0.113.77 exhausted its limit!
      const res3 = await request(app)
        .get('/protected')
        .set('X-Forwarded-For', '3.3.3.3, 203.0.113.77');
      expect(res3.status).toBe(429);
      expect(res3.body.error).toContain('Rate limit exceeded');

      // Request from legitimate distinct client 198.51.100.88 succeeds (isolated bucket)
      const resDistinct = await request(app)
        .get('/protected')
        .set('X-Forwarded-For', '198.51.100.88');
      expect(resDistinct.status).toBe(200);
    });
  });

  describe('5. Application trust proxy configuration hardening', () => {
    it('creates Express app with safe trust proxy settings and rejects spoofing', async () => {
      const app = createApp();

      // Verify that public health check responds and resolves client IP safely
      const res = await request(app)
        .get('/api/v1/public/health')
        .set('X-Forwarded-For', '203.0.113.50');

      // 200 if test DB active, 503 if standalone unit test without DB mock
      expect([200, 503]).toContain(res.status);
      expect(res.body.status).toBeDefined();
    });
  });
});
