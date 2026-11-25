import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/crypto/password.js';

describe('Password Service (Argon2id)', () => {
  it('hashes passwords using Argon2id with correct parameters', async () => {
    const rawPassword = 'CorrectHorseBatteryStaple!2026';
    const hashed = await hashPassword(rawPassword);

    expect(hashed).toBeDefined();
    // Verify Argon2id prefix
    expect(hashed.startsWith('$argon2id$')).toBe(true);
    // Verify memory and parallelism params
    expect(hashed).toContain('m=65536,t=3,p=4');
  });

  it('verifies valid password against Argon2id hash', async () => {
    const rawPassword = 'ClinicalCoordinator#Secure99';
    const hashed = await hashPassword(rawPassword);

    const isMatch = await verifyPassword(rawPassword, hashed);
    expect(isMatch).toBe(true);
  });

  it('rejects incorrect password against hash', async () => {
    const rawPassword = 'ValidPassword123!';
    const wrongPassword = 'WrongPassword456!';
    const hashed = await hashPassword(rawPassword);

    const isMatch = await verifyPassword(wrongPassword, hashed);
    expect(isMatch).toBe(false);
  });

  it('rejects passwords shorter than 12 characters', async () => {
    await expect(hashPassword('short123')).rejects.toThrow('at least 12 characters');
  });
});

