import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CaptchaService } from '../../src/services/CaptchaService.js';
import * as envModule from '../../src/config/env.js';
import { AppError } from '../../src/errors/AppError.js';

describe('HIGH-01: Cloudflare Turnstile CAPTCHA Service Hardening', () => {
  const originalFetch = globalThis.fetch;
  let getConfigSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    CaptchaService.resetForTest();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (getConfigSpy) {
      getConfigSpy.mockRestore();
    }
  });

  describe('1. Production Enforcement & Strict Validation', () => {
    beforeEach(() => {
      getConfigSpy = vi.spyOn(envModule, 'getConfig').mockReturnValue({
        NODE_ENV: 'production',
        PORT: 4000,
        SESSION_SECRET: 'a'.repeat(32),
        CSRF_SECRET: 'b'.repeat(32),
        COOKIE_SECURE: true,
        ALLOW_LOCAL_CONSOLE_OTP: false,
        CORS_ALLOWED_ORIGINS: 'https://savelixclinic.com',
        DATABASE_URL: 'postgresql://mock:mock@localhost:5432/mock',
        RATE_LIMIT_WINDOW_MS: 3600000,
        TRUST_PROXY: 'loopback',
        TURNSTILE_SECRET_KEY: '0x4AAAAAAAPRODSECRETKEY1234567890!',
        ACTIVE_ENCRYPTION_KEY_ID: 'kid_2026_v1',
        ENCRYPTION_KEY_RING: '{"kid_2026_v1":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}'
      } as ReturnType<typeof envModule.getConfig>);
    });

    it('strictly fails closed when verification token is missing in production', async () => {
      await expect(CaptchaService.verifyTurnstileToken(undefined))
        .rejects.toThrow('Security challenge verification token is required.');
    });

    it('strictly fails closed when verification token is empty or whitespace in production', async () => {
      await expect(CaptchaService.verifyTurnstileToken('   '))
        .rejects.toThrow('Security challenge verification token is required.');
    });

    it('dispatches valid POST form request to Cloudflare siteverify and succeeds on success:true', async () => {
      let capturedUrl = '';
      let capturedMethod = '';
      let capturedHeaders: Record<string, string> = {};
      let capturedBody = '';

      globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        capturedUrl = url;
        capturedMethod = init?.method || '';
        capturedHeaders = init?.headers as Record<string, string>;
        capturedBody = init?.body as string;

        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            'challenge_ts': '2026-11-17T12:00:00Z',
            hostname: 'savelixclinic.com'
          })
        };
      });

      const result = await CaptchaService.verifyTurnstileToken('valid-cf-token-abc', '203.0.113.195');

      expect(result).toBe(true);
      expect(capturedUrl).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
      expect(capturedMethod).toBe('POST');
      expect(capturedHeaders['Content-Type']).toBe('application/x-www-form-urlencoded');

      const bodyParams = new URLSearchParams(capturedBody);
      expect(bodyParams.get('secret')).toBe('0x4AAAAAAAPRODSECRETKEY1234567890!');
      expect(bodyParams.get('response')).toBe('valid-cf-token-abc');
      expect(bodyParams.get('remoteip')).toBe('203.0.113.195');
    });

    it('throws HTTP 400 INVALID_CAPTCHA when Cloudflare returns success:false', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: false,
          'error-codes': ['invalid-input-response']
        })
      });

      try {
        await CaptchaService.verifyTurnstileToken('invalid-response-token');
        expect.unreachable('Should have thrown AppError');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(AppError);
        const appErr = err as AppError;
        expect(appErr.statusCode).toBe(400);
        expect(appErr.code).toBe('INVALID_CAPTCHA');
        expect(appErr.message).toContain('Security challenge verification failed');
      }
    });

    it('handles timeout-or-duplicate error code with specific single-use expiration message', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: false,
          'error-codes': ['timeout-or-duplicate']
        })
      });

      try {
        await CaptchaService.verifyTurnstileToken('expired-cf-token-xyz');
        expect.unreachable('Should have thrown AppError');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(AppError);
        const appErr = err as AppError;
        expect(appErr.statusCode).toBe(400);
        expect(appErr.code).toBe('INVALID_CAPTCHA');
        expect(appErr.message).toContain('expired or already been used');
      }
    });

    it('prevents immediate token replay via in-memory tracking', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          'challenge_ts': '2026-11-17T12:00:00Z',
          hostname: 'savelixclinic.com'
        })
      });

      const uniqueToken = 'unique-cf-token-test-replay-123';

      // First verification succeeds
      const firstRes = await CaptchaService.verifyTurnstileToken(uniqueToken);
      expect(firstRes).toBe(true);
      expect(globalThis.fetch).toHaveBeenCalledTimes(1);

      // Second verification of identical token is rejected locally without calling Cloudflare again
      try {
        await CaptchaService.verifyTurnstileToken(uniqueToken);
        expect.unreachable('Should have thrown AppError for replayed token');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(AppError);
        const appErr = err as AppError;
        expect(appErr.statusCode).toBe(400);
        expect(appErr.code).toBe('INVALID_CAPTCHA');
        expect(appErr.message).toContain('expired or already been used');
      }
      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    });

    it('maps upstream HTTP 500 error from Cloudflare to HTTP 502 CAPTCHA_SERVICE_UNAVAILABLE', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({ error: 'Internal Cloudflare Error' })
      });

      try {
        await CaptchaService.verifyTurnstileToken('some-token');
        expect.unreachable('Should have thrown AppError');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(AppError);
        const appErr = err as AppError;
        expect(appErr.statusCode).toBe(502);
        expect(appErr.code).toBe('CAPTCHA_SERVICE_UNAVAILABLE');
      }
    });

    it('maps network timeout to HTTP 504 CAPTCHA_TIMEOUT', async () => {
      globalThis.fetch = vi.fn().mockImplementation(async () => {
        const timeoutErr = new Error('CAPTCHA_TIMEOUT');
        timeoutErr.name = 'AbortError';
        throw timeoutErr;
      });

      try {
        await CaptchaService.verifyTurnstileToken('timeout-token');
        expect.unreachable('Should have thrown AppError');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(AppError);
        const appErr = err as AppError;
        expect(appErr.statusCode).toBe(504);
        expect(appErr.code).toBe('CAPTCHA_TIMEOUT');
      }
    });

    it('never leaks secret key or raw token in error details', async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('Sensitive network error with secret 0x4AAAAAAAPRODSECRETKEY1234567890! and token secret-token-abc'));

      try {
        await CaptchaService.verifyTurnstileToken('secret-token-abc');
        expect.unreachable('Should have thrown AppError');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(AppError);
        const appErr = err as AppError;
        expect(appErr.message).not.toContain('0x4AAAAAAAPRODSECRETKEY1234567890!');
        expect(appErr.message).not.toContain('secret-token-abc');
      }
    });
  });

  describe('2. Non-Production Development & Test Behaviors', () => {
    beforeEach(() => {
      getConfigSpy = vi.spyOn(envModule, 'getConfig').mockReturnValue({
        NODE_ENV: 'test',
        PORT: 4000,
        SESSION_SECRET: 'test_session_secret_32_characters!',
        CSRF_SECRET: 'test_csrf_secret_32_characters!!',
        COOKIE_SECURE: false,
        ALLOW_LOCAL_CONSOLE_OTP: true,
        CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
        DATABASE_URL: 'postgresql://mock:mock@localhost:5432/mock',
        RATE_LIMIT_WINDOW_MS: 3600000,
        TRUST_PROXY: 'loopback',
        TURNSTILE_SECRET_KEY: 'dev_turnstile_dummy_secret',
        ACTIVE_ENCRYPTION_KEY_ID: 'kid_2026_v1',
        ENCRYPTION_KEY_RING: '{"kid_2026_v1":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}'
      } as ReturnType<typeof envModule.getConfig>);
    });

    it('allows omitting token in non-production environments', async () => {
      const result = await CaptchaService.verifyTurnstileToken(undefined);
      expect(result).toBe(true);
    });

    it('accepts generic dummy_token and test-valid-token in non-production without Cloudflare calls', async () => {
      const res1 = await CaptchaService.verifyTurnstileToken('dummy_token');
      const res2 = await CaptchaService.verifyTurnstileToken('test-valid-token');
      expect(res1).toBe(true);
      expect(res2).toBe(true);
    });

    it('rejects test-invalid-token deterministically with HTTP 400 INVALID_CAPTCHA', async () => {
      await expect(CaptchaService.verifyTurnstileToken('test-invalid-token'))
        .rejects.toThrow('Security challenge verification failed');
    });

    it('triggers test-timeout-token deterministically with HTTP 504 CAPTCHA_TIMEOUT', async () => {
      try {
        await CaptchaService.verifyTurnstileToken('test-timeout-token');
        expect.unreachable('Should have thrown AppError');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(AppError);
        const appErr = err as AppError;
        expect(appErr.statusCode).toBe(504);
        expect(appErr.code).toBe('CAPTCHA_TIMEOUT');
      }
    });

    it('triggers test-service-unavailable-token deterministically with HTTP 502', async () => {
      try {
        await CaptchaService.verifyTurnstileToken('test-service-unavailable-token');
        expect.unreachable('Should have thrown AppError');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(AppError);
        const appErr = err as AppError;
        expect(appErr.statusCode).toBe(502);
        expect(appErr.code).toBe('CAPTCHA_SERVICE_UNAVAILABLE');
      }
    });

    it('rejects test-duplicate-token deterministically with HTTP 400 INVALID_CAPTCHA', async () => {
      try {
        await CaptchaService.verifyTurnstileToken('test-duplicate-token');
        expect.unreachable('Should have thrown AppError');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(AppError);
        const appErr = err as AppError;
        expect(appErr.statusCode).toBe(400);
        expect(appErr.code).toBe('INVALID_CAPTCHA');
      }
    });

    it('rejects test-invalid-hostname-token deterministically with HTTP 400 INVALID_CAPTCHA', async () => {
      try {
        await CaptchaService.verifyTurnstileToken('test-invalid-hostname-token');
        expect.unreachable('Should have thrown AppError');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(AppError);
        const appErr = err as AppError;
        expect(appErr.statusCode).toBe(400);
        expect(appErr.code).toBe('INVALID_CAPTCHA');
        expect(appErr.message).toContain('Domain unauthorized');
      }
    });

    it('rejects test-invalid-action-token deterministically with HTTP 400 INVALID_CAPTCHA', async () => {
      try {
        await CaptchaService.verifyTurnstileToken('test-invalid-action-token');
        expect.unreachable('Should have thrown AppError');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(AppError);
        const appErr = err as AppError;
        expect(appErr.statusCode).toBe(400);
        expect(appErr.code).toBe('INVALID_CAPTCHA');
        expect(appErr.message).toContain('Action mismatch');
      }
    });

    it('enforces single-use replay check on non-generic test tokens', async () => {
      const customToken = 'my-custom-test-token-777';
      const first = await CaptchaService.verifyTurnstileToken(customToken);
      expect(first).toBe(true);

      await expect(CaptchaService.verifyTurnstileToken(customToken))
        .rejects.toThrow('expired or already been used');
    });
  });

  describe('3. Hostname and Action Verification Hardening', () => {
    describe('getAllowedHostnames utility', () => {
      it('derives hostnames from explicit TURNSTILE_ALLOWED_HOSTNAMES', () => {
        const mockConfig = {
          TURNSTILE_ALLOWED_HOSTNAMES: 'savelixclinic.com, HTTPS://portal.savelixclinic.com:8443 , sub.domain.org',
          CORS_ALLOWED_ORIGINS: 'https://fallback.com'
        } as ReturnType<typeof envModule.getConfig>;

        const hostnames = CaptchaService.getAllowedHostnames(mockConfig);
        expect(hostnames).toEqual(['savelixclinic.com', 'portal.savelixclinic.com', 'sub.domain.org']);
      });

      it('falls back to CORS_ALLOWED_ORIGINS when TURNSTILE_ALLOWED_HOSTNAMES is undefined or empty', () => {
        const mockConfig1 = {
          TURNSTILE_ALLOWED_HOSTNAMES: undefined,
          CORS_ALLOWED_ORIGINS: 'https://savelixclinic.com, https://admin.savelixclinic.com:3000'
        } as ReturnType<typeof envModule.getConfig>;

        expect(CaptchaService.getAllowedHostnames(mockConfig1)).toEqual([
          'savelixclinic.com',
          'admin.savelixclinic.com'
        ]);

        const mockConfig2 = {
          TURNSTILE_ALLOWED_HOSTNAMES: '   ',
          CORS_ALLOWED_ORIGINS: 'https://savelixclinic.com'
        } as ReturnType<typeof envModule.getConfig>;

        expect(CaptchaService.getAllowedHostnames(mockConfig2)).toEqual(['savelixclinic.com']);
      });

      it('returns empty array if neither is configured', () => {
        const mockConfig = {
          TURNSTILE_ALLOWED_HOSTNAMES: undefined,
          CORS_ALLOWED_ORIGINS: ''
        } as ReturnType<typeof envModule.getConfig>;

        expect(CaptchaService.getAllowedHostnames(mockConfig)).toEqual([]);
      });
    });

    describe('Upstream validation checks in production', () => {
      beforeEach(() => {
        getConfigSpy = vi.spyOn(envModule, 'getConfig').mockReturnValue({
          NODE_ENV: 'production',
          PORT: 4000,
          SESSION_SECRET: 'a'.repeat(32),
          CSRF_SECRET: 'b'.repeat(32),
          COOKIE_SECURE: true,
          ALLOW_LOCAL_CONSOLE_OTP: false,
          CORS_ALLOWED_ORIGINS: 'https://savelixclinic.com',
          DATABASE_URL: 'postgresql://mock:mock@localhost:5432/mock',
          RATE_LIMIT_WINDOW_MS: 3600000,
          TRUST_PROXY: 'loopback',
          TURNSTILE_SECRET_KEY: '0x4AAAAAAAPRODSECRETKEY1234567890!',
          TURNSTILE_ALLOWED_HOSTNAMES: 'savelixclinic.com, portal.savelixclinic.com',
          TURNSTILE_EXPECTED_ACTION: 'public_lead',
          ACTIVE_ENCRYPTION_KEY_ID: 'kid_2026_v1',
          ENCRYPTION_KEY_RING: '{"kid_2026_v1":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}'
        } as ReturnType<typeof envModule.getConfig>);
      });

      it('passes verification when hostname and action match expectations', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            hostname: 'savelixclinic.com',
            action: 'public_lead',
            challenge_ts: '2026-11-17T12:00:00Z'
          })
        });

        const res = await CaptchaService.verifyTurnstileToken('valid-token-h-a', '198.51.100.1', {
          expectedAction: 'public_lead'
        });
        expect(res).toBe(true);
      });

      it('rejects with HTTP 400 INVALID_CAPTCHA when hostname is unauthorized', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            hostname: 'malicious-phishing-site.com',
            action: 'public_lead',
            challenge_ts: '2026-11-17T12:00:00Z'
          })
        });

        try {
          await CaptchaService.verifyTurnstileToken('unauthorized-host-token');
          expect.unreachable('Should have thrown AppError for unauthorized hostname');
        } catch (err: unknown) {
          expect(err).toBeInstanceOf(AppError);
          const appErr = err as AppError;
          expect(appErr.statusCode).toBe(400);
          expect(appErr.code).toBe('INVALID_CAPTCHA');
          expect(appErr.message).toContain('Domain unauthorized');
        }
      });

      it('rejects with HTTP 400 INVALID_CAPTCHA when hostname is missing in siteverify response', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            action: 'public_lead',
            challenge_ts: '2026-11-17T12:00:00Z'
          })
        });

        try {
          await CaptchaService.verifyTurnstileToken('missing-host-token');
          expect.unreachable('Should have thrown AppError for missing hostname');
        } catch (err: unknown) {
          expect(err).toBeInstanceOf(AppError);
          const appErr = err as AppError;
          expect(appErr.statusCode).toBe(400);
          expect(appErr.code).toBe('INVALID_CAPTCHA');
          expect(appErr.message).toContain('Hostname missing or invalid');
        }
      });

      it('rejects with HTTP 400 INVALID_CAPTCHA when action does not match expectedAction', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            hostname: 'savelixclinic.com',
            action: 'user_login',
            challenge_ts: '2026-11-17T12:00:00Z'
          })
        });

        try {
          await CaptchaService.verifyTurnstileToken('action-mismatch-token', undefined, {
            expectedAction: 'public_lead'
          });
          expect.unreachable('Should have thrown AppError for action mismatch');
        } catch (err: unknown) {
          expect(err).toBeInstanceOf(AppError);
          const appErr = err as AppError;
          expect(appErr.statusCode).toBe(400);
          expect(appErr.code).toBe('INVALID_CAPTCHA');
          expect(appErr.message).toContain('Action mismatch');
        }
      });

      it('rejects with HTTP 400 INVALID_CAPTCHA when action is missing in response and expectedAction is set', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            hostname: 'savelixclinic.com',
            challenge_ts: '2026-11-17T12:00:00Z'
          })
        });

        try {
          await CaptchaService.verifyTurnstileToken('missing-action-token', undefined, {
            expectedAction: 'public_lead'
          });
          expect.unreachable('Should have thrown AppError for missing action');
        } catch (err: unknown) {
          expect(err).toBeInstanceOf(AppError);
          const appErr = err as AppError;
          expect(appErr.statusCode).toBe(400);
          expect(appErr.code).toBe('INVALID_CAPTCHA');
          expect(appErr.message).toContain('Action missing or invalid');
        }
      });

      it('rejects with HTTP 502 CAPTCHA_SERVICE_UNAVAILABLE when siteverify response is malformed non-JSON', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => {
            throw new Error('Unexpected token < in JSON at position 0');
          }
        });

        try {
          await CaptchaService.verifyTurnstileToken('malformed-json-token');
          expect.unreachable('Should have thrown AppError for malformed response');
        } catch (err: unknown) {
          expect(err).toBeInstanceOf(AppError);
          const appErr = err as AppError;
          expect(appErr.statusCode).toBe(502);
          expect(appErr.code).toBe('CAPTCHA_SERVICE_UNAVAILABLE');
          expect(appErr.message).toContain('Failed to verify security challenge with provider');
        }
      });
    });
  });
});
