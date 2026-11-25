import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createTestDb, tearDownTestDb, assertAndCleanRealPgTestDb } from '../helpers/testDb.js';
import { hashPassword } from '../../src/crypto/password.js';
import { sha256 } from '../../src/crypto/tokens.js';
import { recoveryRateLimiter } from '../../src/middleware/rateLimiter.js';
import type pg from 'pg';

describe('Emergency Break-Glass Account Recovery (Integration)', () => {
  let pool: pg.Pool;
  const app = createApp();

  const TEST_USER = {
    id: '7b8f9e01-23a4-4b5c-6d7e-8f901a2b3c4d',
    email: 'director@savelixclinic.com',
    password: 'CorrectHorseBatteryStaple!2026',
    fullName: 'Dr. Savelix Director',
    phoneE164: '+919876543210',
    role: 'super_admin'
  };

  const RECOVERY_CODES = [
    'A9K2-87BX-4M',
    'B8L3-98CY-5N',
    'C7M4-09DZ-6P',
    'D6N5-10EA-7R',
    'E5P6-21FB-8S'
  ];

  beforeEach(async () => {
    recoveryRateLimiter.reset();
    const testDb = createTestDb();
    pool = testDb.pool;
    await assertAndCleanRealPgTestDb(pool);

    const passwordHash = await hashPassword(TEST_USER.password);
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
      [TEST_USER.id, TEST_USER.email, passwordHash, TEST_USER.fullName, TEST_USER.phoneE164, TEST_USER.role]
    );

    // Insert 5 hashed recovery codes
    for (const code of RECOVERY_CODES) {
      await pool.query(
        `INSERT INTO user_recovery_codes (user_id, code_hash, is_used)
         VALUES ($1, $2, FALSE)`,
        [TEST_USER.id, sha256(code)]
      );
    }
  });

  afterEach(async () => {
    await tearDownTestDb();
  });

  it('allows emergency login with valid password and unconsumed recovery code', async () => {
    const codeToUse = RECOVERY_CODES[0];

    const res = await request(app)
      .post('/api/v1/auth/recovery-login')
      .send({
        email: TEST_USER.email,
        password: TEST_USER.password,
        recovery_code: codeToUse
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe(TEST_USER.email);
    expect(res.body.data.notice).toContain('EMERGENCY ACCESS GRANTED');
    expect(res.body.data.remaining_recovery_codes).toBe(4);
    expect(res.body.data.csrf_token).toMatch(/^csrf_/);

    // Verify session cookie was set
    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();

    // Verify recovery code was burned in the database
    const dbCode = await pool.query(
      'SELECT is_used, used_at FROM user_recovery_codes WHERE user_id = $1 AND code_hash = $2',
      [TEST_USER.id, sha256(codeToUse)]
    );
    expect(dbCode.rows[0].is_used).toBe(true);
    expect(dbCode.rows[0].used_at).not.toBeNull();

    // Verify high-priority audit log
    const auditRes = await pool.query(
      "SELECT * FROM audit_logs WHERE action = 'auth.recovery_login.success' AND actor_id = $1",
      [TEST_USER.id]
    );
    expect(auditRes.rows.length).toBe(1);
    expect(auditRes.rows[0].outcome).toBe('SUCCESS');
  });

  it('strictly rejects reuse of an already-consumed recovery code (Single-Use)', async () => {
    const codeToUse = RECOVERY_CODES[0];

    // First use: must succeed
    const res1 = await request(app)
      .post('/api/v1/auth/recovery-login')
      .send({
        email: TEST_USER.email,
        password: TEST_USER.password,
        recovery_code: codeToUse
      });
    expect(res1.status).toBe(200);

    // Second use: must fail
    const res2 = await request(app)
      .post('/api/v1/auth/recovery-login')
      .send({
        email: TEST_USER.email,
        password: TEST_USER.password,
        recovery_code: codeToUse
      });

    expect(res2.status).toBe(401);
    expect(res2.body.success).toBe(false);
    expect(res2.body.error.code).toBe('INVALID_RECOVERY_CODE');
  });

  it('rejects recovery attempt with invalid code or invalid password', async () => {
    // Invalid code
    const resWrongCode = await request(app)
      .post('/api/v1/auth/recovery-login')
      .send({
        email: TEST_USER.email,
        password: TEST_USER.password,
        recovery_code: 'INVALID-CODE-99'
      });
    expect(resWrongCode.status).toBe(401);

    // Invalid password
    const resWrongPassword = await request(app)
      .post('/api/v1/auth/recovery-login')
      .send({
        email: TEST_USER.email,
        password: 'IncorrectPassword!999',
        recovery_code: RECOVERY_CODES[1]
      });
    expect(resWrongPassword.status).toBe(401);
  });

  it('strictly prevents race conditions under concurrent recovery logins (Atomic Single-Use)', async () => {
    const codeToUse = RECOVERY_CODES[2];

    // Dispatch two concurrent HTTP requests with the identical unconsumed recovery code
    const [resA, resB] = await Promise.all([
      request(app).post('/api/v1/auth/recovery-login').send({
        email: TEST_USER.email,
        password: TEST_USER.password,
        recovery_code: codeToUse
      }),
      request(app).post('/api/v1/auth/recovery-login').send({
        email: TEST_USER.email,
        password: TEST_USER.password,
        recovery_code: codeToUse
      })
    ]);

    const statuses = [resA.status, resB.status];
    // Exactly one must succeed (200) and the concurrent duplicate must fail (401)
    expect(statuses).toContain(200);
    expect(statuses).toContain(401);

    // Verify recovery code was burned exactly once in DB
    const dbCode = await pool.query(
      'SELECT is_used FROM user_recovery_codes WHERE user_id = $1 AND code_hash = $2',
      [TEST_USER.id, sha256(codeToUse)]
    );
    expect(dbCode.rows[0].is_used).toBe(true);
  });
});
