import crypto from 'node:crypto';
import { getConfig } from '../config/env.js';
import { AppError } from '../errors/AppError.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96 bits recommended for GCM

export function parseKeyRing(rawKeyRing: string): Record<string, Buffer> {
  const parsed = JSON.parse(rawKeyRing) as Record<string, string>;
  const keyRing: Record<string, Buffer> = {};
  for (const [kid, hexKey] of Object.entries(parsed)) {
    keyRing[kid] = Buffer.from(hexKey, 'hex');
  }
  return keyRing;
}

export function encryptClinicalNotes(plainText: string, targetKid?: string): string {
  if (!plainText) return '';

  const config = getConfig();
  const kid = targetKid || config.ACTIVE_ENCRYPTION_KEY_ID;
  const keyRing = parseKeyRing(config.ENCRYPTION_KEY_RING);

  const keyBuffer = keyRing[kid];
  if (!keyBuffer || keyBuffer.length !== 32) {
    throw new AppError(`Encryption failed: Key '${kid}' not found in active key ring`, 500, 'CRYPTO_ERROR');
  }

  // Generate unique 96-bit IV per encryption operation (CSPRNG)
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, keyBuffer, iv);

  const ciphertext = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // Return versioned envelope: enc:v1:<kid>:<iv_b64>:<tag_b64>:<ciphertext_b64>
  return `enc:v1:${kid}:${iv.toString('base64')}:${authTag.toString('base64')}:${ciphertext.toString('base64')}`;
}

export function decryptClinicalNotes(envelope: string): string {
  if (!envelope) return '';

  const parts = envelope.split(':');
  if (parts.length !== 6 || parts[0] !== 'enc' || parts[1] !== 'v1') {
    throw new AppError('Invalid ciphertext envelope format', 500, 'CRYPTO_ERROR');
  }

  const [, , kid, ivB64, authTagB64, ciphertextB64] = parts;
  const config = getConfig();
  const keyRing = parseKeyRing(config.ENCRYPTION_KEY_RING);

  const keyBuffer = keyRing[kid];
  if (!keyBuffer) {
    throw new AppError(`Decryption failed: Key '${kid}' not found in key ring`, 500, 'CRYPTO_KEY_MISSING');
  }

  try {
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(authTagB64, 'base64');
    const ciphertext = Buffer.from(ciphertextB64, 'base64');

    const decipher = crypto.createDecipheriv(ALGORITHM, keyBuffer, iv);
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    throw new AppError('Decryption failed: Integrity check or authentication tag mismatch', 500, 'CRYPTO_TAMPERED');
  }
}

