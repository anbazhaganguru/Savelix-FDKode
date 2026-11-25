import { hash, verify, Algorithm } from '@node-rs/argon2';

// Recommended Argon2id parameters per OWASP Password Storage & Master Charter:
// Memory: 64 MB (65536 KB), Iterations: 3, Parallelism: 4
const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4
};

export async function hashPassword(plainTextPassword: string): Promise<string> {
  if (!plainTextPassword || plainTextPassword.length < 12) {
    throw new Error('Password must be at least 12 characters long');
  }
  return hash(plainTextPassword, ARGON2_OPTIONS);
}

export async function verifyPassword(plainTextPassword: string, storedHash: string): Promise<boolean> {
  if (!plainTextPassword || !storedHash) return false;
  try {
    return await verify(storedHash, plainTextPassword);
  } catch {
    return false;
  }
}

