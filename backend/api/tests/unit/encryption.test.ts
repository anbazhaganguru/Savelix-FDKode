import { describe, it, expect } from 'vitest';
import { encryptClinicalNotes, decryptClinicalNotes } from '../../src/crypto/encryption.js';
import { getConfig } from '../../src/config/env.js';

describe('Versioned Clinical Notes Encryption (AES-256-GCM)', () => {
  it('encrypts clinical notes with versioned envelope format', () => {
    const sensitiveNotes = 'Patient reports severe insomnia and initial anxiety episodes.';
    const envelope = encryptClinicalNotes(sensitiveNotes);
    const activeKid = getConfig().ACTIVE_ENCRYPTION_KEY_ID;

    expect(envelope).toBeDefined();
    expect(envelope.startsWith(`enc:v1:${activeKid}:`)).toBe(true);

    const parts = envelope.split(':');
    expect(parts.length).toBe(6);
    expect(parts[0]).toBe('enc');
    expect(parts[1]).toBe('v1');
    expect(parts[2]).toBe(activeKid);
  });

  it('decrypts encrypted clinical notes accurately', () => {
    const sensitiveNotes = 'Confidential intake evaluation for addiction rehabilitation.';
    const envelope = encryptClinicalNotes(sensitiveNotes);
    const decrypted = decryptClinicalNotes(envelope);

    expect(decrypted).toBe(sensitiveNotes);
  });

  it('generates unique IVs across multiple encryptions of identical text', () => {
    const text = 'Identical clinical consultation note.';
    const env1 = encryptClinicalNotes(text);
    const env2 = encryptClinicalNotes(text);

    expect(env1).not.toBe(env2);
    const iv1 = env1.split(':')[3];
    const iv2 = env2.split(':')[3];
    expect(iv1).not.toBe(iv2);
  });

  it('rejects tampered ciphertext', () => {
    const envelope = encryptClinicalNotes('Valid clinical note.');
    const parts = envelope.split(':');
    // Tamper with ciphertext by altering last characters
    parts[5] = parts[5].slice(0, -4) + 'AAAA';
    const tamperedEnvelope = parts.join(':');

    expect(() => decryptClinicalNotes(tamperedEnvelope)).toThrow('Integrity check or authentication tag mismatch');
  });

  it('fails safely if key is missing from key ring', () => {
    const envelope = 'enc:v1:kid_nonexistent_key:iv:tag:data';
    expect(() => decryptClinicalNotes(envelope)).toThrow('not found in key ring');
  });

  it('rejects malformed ciphertext envelopes', () => {
    expect(() => decryptClinicalNotes('invalid_format')).toThrow('Invalid ciphertext envelope format');
    expect(() => decryptClinicalNotes('enc:v2:kid:iv:tag:cipher')).toThrow('Invalid ciphertext envelope format');
    expect(() => decryptClinicalNotes('enc:v1:kid:iv:tag')).toThrow('Invalid ciphertext envelope format');
  });

  it('rejects corrupted authentication tags (Integrity violation)', () => {
    const envelope = encryptClinicalNotes('Confidential patient notes.');
    const parts = envelope.split(':');
    // Corrupt the 16-byte authentication tag
    parts[4] = Buffer.from('corrupted_tag_16b').toString('base64');
    const corruptedEnvelope = parts.join(':');

    expect(() => decryptClinicalNotes(corruptedEnvelope)).toThrow('Integrity check or authentication tag mismatch');
  });

  it('handles empty input string safely without throwing', () => {
    expect(encryptClinicalNotes('')).toBe('');
    expect(decryptClinicalNotes('')).toBe('');
  });
});

