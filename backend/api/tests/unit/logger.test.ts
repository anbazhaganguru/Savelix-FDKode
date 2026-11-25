import { describe, it, expect, vi } from 'vitest';
import { redactSensitiveData, logger } from '../../src/utils/logger.js';

describe('Logger & Data Redaction Defense', () => {

  it('redacts sensitive keys from log metadata objects', () => {
    const rawData = {
      email: 'doctor@savelixclinic.com',
      password: 'SuperSecretPassword123!',
      otp: '654321',
      session_token: 'sess_1234567890abcdef',
      recovery_code: 'A9K2-87BX-4M',
      authorization: 'Bearer token_secret_value',
      x_api_key: 'monitoring_secret_key',
      nonSensitive: 'general_info'
    };

    const redacted = redactSensitiveData(rawData) as Record<string, unknown>;

    expect(redacted.password).toBe('[REDACTED_SECRET]');
    expect(redacted.otp).toBe('[REDACTED_SECRET]');
    expect(redacted.session_token).toBe('[REDACTED_SECRET]');
    expect(redacted.recovery_code).toBe('[REDACTED_SECRET]');
    expect(redacted.authorization).toBe('[REDACTED_SECRET]');
    expect(redacted.x_api_key).toBe('[REDACTED_SECRET]');
    expect(redacted.nonSensitive).toBe('general_info');
  });

  it('redacts PII patterns from log strings', () => {
    const logString = 'Dispatched OTP to +919876543210 for account director@savelixclinic.com';
    const redacted = redactSensitiveData(logString) as string;

    expect(redacted).not.toContain('+919876543210');
    expect(redacted).not.toContain('director@savelixclinic.com');
    expect(redacted).toContain('[REDACTED]');
  });

  it('handles null, undefined, arrays, and nested objects without error', () => {
    expect(redactSensitiveData(null)).toBeNull();
    expect(redactSensitiveData(undefined)).toBeUndefined();

    const nested = {
      user: {
        id: '123',
        password: 'nestedPassword!'
      },
      tags: ['a', 'b']
    };

    const redacted = redactSensitiveData(nested) as any;
    expect(redacted.user.password).toBe('[REDACTED_SECRET]');
    expect(redacted.user.id).toBe('123');
    expect(redacted.tags).toEqual(['a', 'b']);
  });

  it('logger.info, logger.warn, and logger.error execute without throwing', () => {
    const consoleSpy = vi.spyOn(console, 'info').mockImplementation(() => { });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { });

    logger.info('Test info message', { password: 'secret' });
    logger.warn('Test warning message', { otp: '123456' });
    logger.error('Test error message', new Error('Test err'), { session_token: 'secret_token' });

    expect(consoleSpy).toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();

    consoleSpy.mockRestore();
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });
});

