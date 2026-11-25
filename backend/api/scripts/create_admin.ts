/**
 * SAVELIX CRM Platform — Secure Super Admin Provisioning Script
 * 
 * Governed by AGENTS.md Security & Identity Rules
 * 
 * Usage:
 *   npx tsx scripts/create_admin.ts --email=adminsavelix@gmail.com --password="YourSecurePassword123!" --name="Super Admin" --phone="+919876543210"
 * 
 * Or via Environment Variables:
 *   ADMIN_EMAIL="adminsavelix@gmail.com" ADMIN_PASSWORD="..." ADMIN_NAME="..." ADMIN_PHONE="..." npx tsx scripts/create_admin.ts
 */

import crypto from 'node:crypto';
import { getPool, closePool } from '../src/db/pool.js';
import { hashPassword } from '../src/crypto/password.js';
import { sha256, generateRecoveryCode } from '../src/crypto/tokens.js';

// Parse CLI flags (--key=value or --key value)
function parseArgs(): Record<string, string> {
  const args: Record<string, string> = {};
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        const key = arg.slice(2, eqIdx);
        const val = arg.slice(eqIdx + 1);
        args[key] = val;
      } else if (i + 1 < process.argv.length && !process.argv[i + 1].startsWith('--')) {
        args[arg.slice(2)] = process.argv[++i];
      }
    }
  }
  return args;
}

export async function createAdmin(): Promise<void> {
  const flags = parseArgs();

  const email = (flags.email || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = flags.password || process.env.ADMIN_PASSWORD || '';
  const fullName = (flags.name || process.env.ADMIN_NAME || 'Super Administrator').trim();
  const phone = (flags.phone || process.env.ADMIN_PHONE || '+919876543210').trim();
  const role = (flags.role || process.env.ADMIN_ROLE || 'super_admin').trim();

  if (!email || !password) {
    console.error(`
=============================================================================
ERROR: Missing required credentials.
=============================================================================
You must supply an email and password to provision an administrator.

Usage Examples:
  1. CLI Flags:
     npx tsx scripts/create_admin.ts --email=adminsavelix@gmail.com --password="SecurePassword123!" --name="Dr. Director" --phone="+919876543210"

  2. Environment Variables:
     ADMIN_EMAIL="adminsavelix@gmail.com" ADMIN_PASSWORD="SecurePassword123!" npm run admin:create

Requirements:
  - Email: Valid RFC 5322 email address
  - Password: Minimum 12 characters
  - Phone: Valid E.164 phone number (e.g. +91...)
  - Role: super_admin | admin | clinical_coordinator (default: super_admin)
=============================================================================
`);
    process.exit(1);
  }

  // Validate email format
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    console.error(`ERROR: Invalid email address format: "${email}"`);
    process.exit(1);
  }

  // Validate password length
  if (password.length < 12) {
    console.error('ERROR: Password must be at least 12 characters long.');
    process.exit(1);
  }

  // Validate phone format (E.164)
  const phoneRegex = /^\+[1-9]\d{6,14}$/;
  if (!phoneRegex.test(phone)) {
    console.error(`ERROR: Phone number must be in E.164 format (e.g. +919876543210). Received: "${phone}"`);
    process.exit(1);
  }

  // Validate role
  const validRoles = ['super_admin', 'admin', 'clinical_coordinator'];
  if (!validRoles.includes(role)) {
    console.error(`ERROR: Invalid role "${role}". Allowed roles: ${validRoles.join(', ')}`);
    process.exit(1);
  }

  const pool = getPool();

  try {
    // 1. Hash password with Argon2id
    console.log('[PROVISION] Hashing password with Argon2id (64MB memory, 3 iterations)...');
    const passwordHash = await hashPassword(password);

    // 2. Check if user already exists
    const existing = await pool.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [email]
    );

    let userId: string;

    if (existing.rows.length > 0) {
      userId = existing.rows[0].id;
      await pool.query(
        `UPDATE users
         SET password_hash = $1,
             full_name = $2,
             phone_e164 = $3,
             role = $4,
             is_active = TRUE,
             failed_login_attempts = 0,
             locked_until = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $5`,
        [passwordHash, fullName, phone, role, userId]
      );
      console.log(`[PROVISION] Existing user record updated: ${email} (ID: ${userId})`);
    } else {
      userId = crypto.randomUUID();
      await pool.query(
        `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
        [userId, email, passwordHash, fullName, phone, role]
      );
      console.log(`[PROVISION] New user record created: ${email} (ID: ${userId})`);
    }

    // 3. Generate 5 single-use emergency recovery codes
    const recoveryCodes: string[] = [];
    for (let i = 0; i < 5; i++) {
      recoveryCodes.push(generateRecoveryCode());
    }

    // 4. Invalidate old recovery codes and insert new SHA-256 hashed codes
    await pool.query('DELETE FROM user_recovery_codes WHERE user_id = $1', [userId]);

    for (const code of recoveryCodes) {
      await pool.query(
        `INSERT INTO user_recovery_codes (user_id, code_hash, is_used)
         VALUES ($1, $2, FALSE)`,
        [userId, sha256(code)]
      );
    }

    // 5. Output success notice
    console.log(`
=============================================================================
SAVELIX CRM — Super Admin Account Successfully Provisioned
=============================================================================
User ID:     ${userId}
Full Name:   ${fullName}
Email:       ${email}
Phone:       ${phone}
Role:        ${role}
Status:      ACTIVE

-----------------------------------------------------------------------------
CRITICAL: SINGLE-USE EMERGENCY RECOVERY CODES
-----------------------------------------------------------------------------
Store these 5 recovery codes in a secure password manager immediately.
If you lose access to your OTP device, these can be used for emergency recovery.
Each code can only be used once.

  1. ${recoveryCodes[0]}
  2. ${recoveryCodes[1]}
  3. ${recoveryCodes[2]}
  4. ${recoveryCodes[3]}
  5. ${recoveryCodes[4]}

Note: Recovery codes are stored as irreversible SHA-256 hashes in PostgreSQL.
They cannot be recovered or displayed again once this command finishes.
=============================================================================
`);
  } finally {
    await closePool();
  }
}

// Auto-run if executed directly
createAdmin()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('[PROVISION] Fatal error during account provisioning:', err);
    process.exit(1);
  });

