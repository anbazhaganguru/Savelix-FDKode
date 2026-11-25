import { describe, it, expect } from 'vitest';
import {
  sha256,
  generateSecureToken,
  generateOtp,
  generateRecoveryCode,
  timingSafeMatch,
  generateCsrfToken,
  verifyCsrfToken
} from '../../src/crypto/tokens.js';

describe('Cryptographic Tokens & CSRF Utilities', () => {
  it('generates deterministic SHA-256 hashes', () => {
    const hash1 = sha256('test-string');
    const hash2 = sha256('test-string');
    const hash3 = sha256('other-string');

    expect(hash1).toHaveLength(64);
    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(hash3);
  });

  it('generates high-entropy random tokens of requested byte length', () => {
    const token1 = generateSecureToken(16);
    const token2 = generateSecureToken(32);
    const token3 = generateSecureToken(32);

    expect(token1).toHaveLength(32); // 16 bytes = 32 hex chars
    expect(token2).toHaveLength(64); // 32 bytes = 64 hex chars
    expect(token2).not.toBe(token3);
  });

  it('generates 6-digit numeric OTPs', () => {
    for (let i = 0; i < 20; i++) {
      const otp = generateOtp();
      expect(otp).toHaveLength(6);
      expect(/^\d{6}$/.test(otp)).toBe(true);
      const num = parseInt(otp, 10);
      expect(num).toBeGreaterThanOrEqual(100000);
      expect(num).toBeLessThanOrEqual(999999);
    }
  });

  it('generates Crockford-formatted recovery codes (XXXX-XXXX-XX)', () => {
    for (let i = 0; i < 10; i++) {
      const code = generateRecoveryCode();
      expect(code).toHaveLength(12); // 10 chars + 2 hyphens
      expect(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{2}$/.test(code)).toBe(true);
      // Ensure no ambiguous characters 0, O, 1, I
      expect(code).not.toMatch(/[01OI]/);
    }
  });

  it('performs timing-safe matching correctly', () => {
    const str = 'abcdef1234567890';
    expect(timingSafeMatch(str, str)).toBe(true);
    expect(timingSafeMatch(str, 'abcdef1234567891')).toBe(false);
    expect(timingSafeMatch(str, 'short')).toBe(false);
    expect(timingSafeMatch('', str)).toBe(false);
    expect(timingSafeMatch(str, '')).toBe(false);
  });

  it('generates and verifies CSRF tokens bound to session tokens', () => {
    const sessionToken = generateSecureToken(32);
    const secret = 'test-secret-at-least-32-bytes-long-key!';
    const csrfToken = generateCsrfToken(sessionToken, secret);

    expect(csrfToken.startsWith('csrf_')).toBe(true);
    expect(verifyCsrfToken(sessionToken, csrfToken, secret)).toBe(true);

    // Mismatched session token must fail verification
    const otherSession = generateSecureToken(32);
    expect(verifyCsrfToken(otherSession, csrfToken, secret)).toBe(false);

    // Tampered CSRF token must fail verification
    const tamperedCsrf = csrfToken.endsWith('aa') ? csrfToken.slice(0, -2) + 'bb' : csrfToken.slice(0, -2) + 'aa';
    expect(verifyCsrfToken(sessionToken, tamperedCsrf, secret)).toBe(false);

    // Empty tokens must fail
    expect(verifyCsrfToken('', csrfToken, secret)).toBe(false);
    expect(verifyCsrfToken(sessionToken, '', secret)).toBe(false);
  });

  describe('MED-07: CSRF Secret Hardening & Fallback Prevention', () => {
    const sessionToken = generateSecureToken(32);
    const validSecret = 'a-very-strong-production-csrf-key-min-32-chars!';

    it('requires an explicit secret parameter and throws if secret is missing or empty', () => {
      // @ts-expect-error Testing missing secret parameter at runtime
      expect(() => generateCsrfToken(sessionToken)).toThrow('CSRF secret is required to generate a CSRF token.');
      // @ts-expect-error Testing undefined secret at runtime
      expect(() => generateCsrfToken(sessionToken, undefined)).toThrow('CSRF secret is required to generate a CSRF token.');
      expect(() => generateCsrfToken(sessionToken, '')).toThrow('CSRF secret is required to generate a CSRF token.');
      expect(() => generateCsrfToken(sessionToken, '   ')).toThrow('CSRF secret is required to generate a CSRF token.');
    });

    it('throws if secret is shorter than 32 characters', () => {
      expect(() => generateCsrfToken(sessionToken, 'short-secret')).toThrow('CSRF secret must be at least 32 characters in length.');
      expect(() => generateCsrfToken(sessionToken, '1234567890123456789012345678901')).toThrow('CSRF secret must be at least 32 characters in length.');
    });

    it('never leaks secret content into error messages', () => {
      const candidateSecret = 'sensitive-short-secret-value!';
      try {
        generateCsrfToken(sessionToken, candidateSecret);
        expect.unreachable('Should have thrown');
      } catch (err: unknown) {
        expect((err as Error).message).not.toContain(candidateSecret);
        expect((err as Error).message).toBe('CSRF secret must be at least 32 characters in length.');
      }
    });

    it('fails closed in verifyCsrfToken when secret is missing, empty, short, or invalid', () => {
      const validToken = generateCsrfToken(sessionToken, validSecret);

      // @ts-expect-error Testing missing secret in verifyCsrfToken
      expect(verifyCsrfToken(sessionToken, validToken)).toBe(false);
      // @ts-expect-error Testing undefined secret in verifyCsrfToken
      expect(verifyCsrfToken(sessionToken, validToken, undefined)).toBe(false);
      expect(verifyCsrfToken(sessionToken, validToken, '')).toBe(false);
      expect(verifyCsrfToken(sessionToken, validToken, '   ')).toBe(false);
      expect(verifyCsrfToken(sessionToken, validToken, 'short')).toBe(false);
      expect(verifyCsrfToken(sessionToken, validToken, 'different-valid-secret-that-is-at-least-32-bytes!')).toBe(false);
    });

    it('returns empty string when sessionToken is missing or empty', () => {
      expect(generateCsrfToken('', validSecret)).toBe('');
    });
  });
});

