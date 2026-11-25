import { describe, it, expect } from 'vitest';
import { validateEnv } from '../../src/config/env.js';

describe('Environment Configuration & Security Invariants', () => {
  it('passes validation with valid development defaults', () => {
    const config = validateEnv({
      NODE_ENV: 'development',
      ALLOW_LOCAL_CONSOLE_OTP: 'true'
    });
    expect(config.NODE_ENV).toBe('development');
    expect(config.ALLOW_LOCAL_CONSOLE_OTP).toBe(true);
  });

  it('fails startup if ALLOW_LOCAL_CONSOLE_OTP is true in production (Strict Restriction)', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        ALLOW_LOCAL_CONSOLE_OTP: 'true',
        SESSION_SECRET: 'a'.repeat(32),
        CSRF_SECRET: 'b'.repeat(32)
      })
    ).toThrow('FATAL SECURITY VIOLATION: ALLOW_LOCAL_CONSOLE_OTP must be FALSE in production');
  });

  it('fails startup if COOKIE_SECURE is false in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        ALLOW_LOCAL_CONSOLE_OTP: 'false',
        COOKIE_SECURE: 'false',
        SESSION_SECRET: 'production_secret_32_chars_long_1234',
        CSRF_SECRET: 'production_csrf_32_chars_long_12345'
      })
    ).toThrow('FATAL SECURITY VIOLATION: COOKIE_SECURE must be TRUE in production');
  });

  it('fails startup if development secrets are left in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        ALLOW_LOCAL_CONSOLE_OTP: 'false',
        COOKIE_SECURE: 'true',
        SESSION_SECRET: 'development_session_secret_min_32_bytes_long!!',
        CSRF_SECRET: 'development_csrf_secret_min_32_bytes_long!!'
      })
    ).toThrow('FATAL SECURITY VIOLATION: Default development secrets cannot be used in production');
  });

  it('fails startup if default dummy Turnstile secret is left in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        ALLOW_LOCAL_CONSOLE_OTP: 'false',
        COOKIE_SECURE: 'true',
        SESSION_SECRET: 'production_secret_32_chars_long_1234',
        CSRF_SECRET: 'production_csrf_32_chars_long_12345',
        TURNSTILE_SECRET_KEY: 'dev_turnstile_dummy_secret'
      })
    ).toThrow('FATAL SECURITY VIOLATION: Default dummy Turnstile secret cannot be used in production');
  });

  it('passes production validation when all security requirements are satisfied', () => {
    const validProd = validateEnv({
      NODE_ENV: 'production',
      ALLOW_LOCAL_CONSOLE_OTP: 'false',
      COOKIE_SECURE: 'true',
      SESSION_SECRET: 'super_secure_production_secret_9999!',
      CSRF_SECRET: 'super_secure_production_csrf_key_8888!',
      TURNSTILE_SECRET_KEY: '0x4AAAAAAAPRODSECRETKEY1234567890!',
      ACTIVE_ENCRYPTION_KEY_ID: 'kid_2026_v1',
      ENCRYPTION_KEY_RING: JSON.stringify({
        kid_2026_v1: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
      })
    });
    expect(validProd.NODE_ENV).toBe('production');
    expect(validProd.COOKIE_SECURE).toBe(true);
    expect(validProd.ALLOW_LOCAL_CONSOLE_OTP).toBe(false);
    expect(validProd.TURNSTILE_SECRET_KEY).toBe('0x4AAAAAAAPRODSECRETKEY1234567890!');
  });

  it('fails startup if active key is missing from key ring', () => {
    expect(() =>
      validateEnv({
        ACTIVE_ENCRYPTION_KEY_ID: 'kid_2027_v1',
        ENCRYPTION_KEY_RING: JSON.stringify({
          kid_2026_v1: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
        })
      })
    ).toThrow("ACTIVE_ENCRYPTION_KEY_ID 'kid_2027_v1' does not exist in ENCRYPTION_KEY_RING");
  });

  describe('MED-07: CSRF Secret Production Invariants & Entropy Validation', () => {
    const validBaseProdEnv = {
      NODE_ENV: 'production',
      ALLOW_LOCAL_CONSOLE_OTP: 'false',
      COOKIE_SECURE: 'true',
      SESSION_SECRET: 'production_session_secret_32_chars_12345',
      TURNSTILE_SECRET_KEY: '0x4AAAAAAAPRODSECRETKEY1234567890!',
      CORS_ALLOWED_ORIGINS: 'https://savelixclinic.com',
      ACTIVE_ENCRYPTION_KEY_ID: 'kid_2026_v1',
      ENCRYPTION_KEY_RING: JSON.stringify({
        kid_2026_v1: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
      })
    };

    it('fails startup when CSRF_SECRET is missing in production', () => {
      expect(() =>
        validateEnv({
          ...validBaseProdEnv
          // CSRF_SECRET omitted
        })
      ).toThrow('FATAL SECURITY VIOLATION: CSRF_SECRET is required in production and must be explicitly configured.');
    });

    it('fails startup when CSRF_SECRET is empty or whitespace-only in production', () => {
      expect(() =>
        validateEnv({
          ...validBaseProdEnv,
          CSRF_SECRET: ''
        })
      ).toThrow('FATAL SECURITY VIOLATION: CSRF_SECRET cannot be empty or whitespace-only.');

      expect(() =>
        validateEnv({
          ...validBaseProdEnv,
          CSRF_SECRET: '   '
        })
      ).toThrow('FATAL SECURITY VIOLATION: CSRF_SECRET cannot be empty or whitespace-only.');

      expect(() =>
        validateEnv({
          ...validBaseProdEnv,
          CSRF_SECRET: ' '.repeat(32)
        })
      ).toThrow('FATAL SECURITY VIOLATION: CSRF_SECRET cannot be empty or whitespace-only.');
    });

    it('fails startup when CSRF_SECRET is shorter than 32 characters in production', () => {
      expect(() =>
        validateEnv({
          ...validBaseProdEnv,
          CSRF_SECRET: 'too-short-secret'
        })
      ).toThrow('FATAL SECURITY VIOLATION: CSRF_SECRET must be at least 32 characters in production.');
    });

    it('fails startup when CSRF_SECRET has insufficient entropy (repeating characters)', () => {
      expect(() =>
        validateEnv({
          ...validBaseProdEnv,
          CSRF_SECRET: '0'.repeat(32)
        })
      ).toThrow('FATAL SECURITY VIOLATION: CSRF_SECRET has insufficient entropy (must contain at least 8 unique characters).');

      expect(() =>
        validateEnv({
          ...validBaseProdEnv,
          CSRF_SECRET: 'a'.repeat(32)
        })
      ).toThrow('FATAL SECURITY VIOLATION: CSRF_SECRET has insufficient entropy (must contain at least 8 unique characters).');
    });

    it('fails startup when CSRF_SECRET uses default or placeholder phrases in production', () => {
      expect(() =>
        validateEnv({
          ...validBaseProdEnv,
          CSRF_SECRET: 'development_csrf_secret_min_32_bytes_long!!'
        })
      ).toThrow('FATAL SECURITY VIOLATION: Default development secrets cannot be used in production.');

      expect(() =>
        validateEnv({
          ...validBaseProdEnv,
          CSRF_SECRET: 'changeme_production_csrf_key_32_chars!'
        })
      ).toThrow('FATAL SECURITY VIOLATION: Default development secrets cannot be used in production.');

      expect(() =>
        validateEnv({
          ...validBaseProdEnv,
          CSRF_SECRET: 'my_default_placeholder_secret_key_12345'
        })
      ).toThrow('FATAL SECURITY VIOLATION: Default development secrets cannot be used in production.');
    });

    it('passes production validation when CSRF_SECRET is strong and high entropy', () => {
      const valid = validateEnv({
        ...validBaseProdEnv,
        CSRF_SECRET: 'super_secure_production_csrf_key_8888!'
      });
      expect(valid.CSRF_SECRET).toBe('super_secure_production_csrf_key_8888!');
    });

    it('defaults CSRF_SECRET in development when omitted', () => {
      const dev = validateEnv({
        NODE_ENV: 'development'
      });
      expect(dev.CSRF_SECRET).toBe('development_csrf_secret_min_32_bytes_long!!');
    });

    it('rejects empty or short CSRF_SECRET in development when explicitly provided', () => {
      expect(() =>
        validateEnv({
          NODE_ENV: 'development',
          CSRF_SECRET: '   '
        })
      ).toThrow('CSRF_SECRET cannot be empty or whitespace-only.');

      expect(() =>
        validateEnv({
          NODE_ENV: 'development',
          CSRF_SECRET: 'short-dev-secret'
        })
      ).toThrow('CSRF_SECRET must be at least 32 characters.');
    });

    it('ensures validation errors never leak candidate secret values', () => {
      const leakedCandidate = 'SECRET_SHOULD_NEVER_BE_LOGGED_99999!';
      try {
        validateEnv({
          ...validBaseProdEnv,
          CSRF_SECRET: 'changeme_' + leakedCandidate
        });
        expect.unreachable('Should have thrown validation error');
      } catch (err: unknown) {
        expect((err as Error).message).not.toContain(leakedCandidate);
      }
    });
  });

  describe('HIGH-01: Turnstile Configuration & Hostname Allowlist Invariants', () => {
    const validProdEnv = {
      NODE_ENV: 'production',
      ALLOW_LOCAL_CONSOLE_OTP: 'false',
      COOKIE_SECURE: 'true',
      SESSION_SECRET: 'production_session_secret_32_chars_12345',
      CSRF_SECRET: 'super_secure_production_csrf_key_8888!',
      TURNSTILE_SECRET_KEY: '0x4AAAAAAAPRODSECRETKEY1234567890!',
      CORS_ALLOWED_ORIGINS: 'https://savelixclinic.com',
      ACTIVE_ENCRYPTION_KEY_ID: 'kid_2026_v1',
      ENCRYPTION_KEY_RING: JSON.stringify({
        kid_2026_v1: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
      })
    };

    it('defaults TURNSTILE_EXPECTED_ACTION to public_lead', () => {
      const config = validateEnv({
        NODE_ENV: 'development'
      });
      expect(config.TURNSTILE_EXPECTED_ACTION).toBe('public_lead');
    });

    it('accepts explicit TURNSTILE_ALLOWED_HOSTNAMES and custom TURNSTILE_EXPECTED_ACTION', () => {
      const config = validateEnv({
        ...validProdEnv,
        TURNSTILE_ALLOWED_HOSTNAMES: 'savelixclinic.com, portal.savelixclinic.com',
        TURNSTILE_EXPECTED_ACTION: 'custom_lead_action'
      });
      expect(config.TURNSTILE_ALLOWED_HOSTNAMES).toBe('savelixclinic.com, portal.savelixclinic.com');
      expect(config.TURNSTILE_EXPECTED_ACTION).toBe('custom_lead_action');
    });

    it('strictly forbids wildcards (*) in TURNSTILE_ALLOWED_HOSTNAMES', () => {
      expect(() =>
        validateEnv({
          ...validProdEnv,
          TURNSTILE_ALLOWED_HOSTNAMES: '*'
        })
      ).toThrow('FATAL SECURITY VIOLATION: TURNSTILE_ALLOWED_HOSTNAMES cannot contain wildcards (*).');

      expect(() =>
        validateEnv({
          ...validProdEnv,
          TURNSTILE_ALLOWED_HOSTNAMES: '*.savelixclinic.com'
        })
      ).toThrow('FATAL SECURITY VIOLATION: TURNSTILE_ALLOWED_HOSTNAMES cannot contain wildcards (*).');

      expect(() =>
        validateEnv({
          ...validProdEnv,
          TURNSTILE_ALLOWED_HOSTNAMES: 'savelixclinic.com, *'
        })
      ).toThrow('FATAL SECURITY VIOLATION: TURNSTILE_ALLOWED_HOSTNAMES cannot contain wildcards (*).');
    });
  });
});
