import crypto from 'node:crypto';

export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function generateSecureToken(bytes: number = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateOtp(): string {
  // Generate a cryptographically secure 6-digit integer (100000 to 999999)
  const randomVal = crypto.randomInt(100000, 1000000);
  return randomVal.toString();
}

export function generateRecoveryCode(): string {
  // High-entropy 10-character code formatted as XXXX-XXXX-XX
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // Crockford-style without ambiguous 0/O, 1/I
  let code = '';
  for (let i = 0; i < 10; i++) {
    code += chars[crypto.randomInt(0, chars.length)];
  }
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 10)}`;
}

export function timingSafeMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateCsrfToken(sessionToken: string, secret: string): string {
  if (!sessionToken) return '';
  if (!secret || typeof secret !== 'string' || !secret.trim()) {
    throw new Error('CSRF secret is required to generate a CSRF token.');
  }
  if (secret.trim().length < 32) {
    throw new Error('CSRF secret must be at least 32 characters in length.');
  }
  const hmac = crypto.createHmac('sha256', secret.trim()).update(sessionToken).digest('hex');
  return `csrf_${hmac}`;
}

export function verifyCsrfToken(sessionToken: string, providedToken: string, secret: string): boolean {
  if (!sessionToken || !providedToken || !secret || typeof secret !== 'string' || secret.trim().length < 32) {
    return false;
  }
  try {
    const expected = generateCsrfToken(sessionToken, secret);
    return timingSafeMatch(expected, providedToken);
  } catch {
    return false;
  }
}
