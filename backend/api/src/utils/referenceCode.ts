import crypto from 'node:crypto';

// Crockford Base32 alphabet omitting confusing characters (0/O, 1/I/L)
const REFERENCE_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/**
 * Generates an unguessable, human-friendly public reference code.
 * Format: SVX-YYYY-XXXXX (e.g. SVX-2026-X89K2)
 */
export function generateReferenceCode(year: number = new Date().getFullYear()): string {
  let entropy = '';
  for (let i = 0; i < 5; i++) {
    const randomIndex = crypto.randomInt(0, REFERENCE_CODE_ALPHABET.length);
    entropy += REFERENCE_CODE_ALPHABET[randomIndex];
  }
  return `SVX-${year}-${entropy}`;
}

