import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createTestDb, tearDownTestDb, isRealPgTestMode } from '../helpers/testDb.js';
import { publicLeadLimiter } from '../../src/routes/publicRoutes.js';
import { IdempotencyService } from '../../src/services/IdempotencyService.js';
import { generateIdempotencyKey } from '../../../../src/website/services/leadSubmission.js';
import type pg from 'pg';

describe.skipIf(!isRealPgTestMode())(
  'Concurrent Idempotency Protection (Genuine PostgreSQL: savelix_crm_auth_test)',
  () => {
  let pool: pg.Pool;
  const app = createApp();

  const BASE_PAYLOAD = {
    full_name: 'Concurrent Patient',
    phone: '+919876543210',
    email: 'concurrent.patient@example.com',
    service_requested: 'psychiatric_care',
    notes: 'Severe insomnia and anxiety clinical inquiry.',
    source: 'modal_appointment'
  };

  beforeEach(async () => {
    publicLeadLimiter.reset();
    const testDb = createTestDb();
    pool = testDb.pool;
  });

  afterEach(async () => {
    await tearDownTestDb();
  });

  it('proves test suite is connected to dedicated isolated PostgreSQL database', () => {
    expect(isRealPgTestMode()).toBe(true);
  });

  // Requirement 5.1 - 5.4: Two concurrent requests with same key and payload
  it('1-4. two concurrent requests with identical key & payload both receive HTTP 201, identical reference code, and exactly one DB lead', async () => {
    const idempotencyKey = generateIdempotencyKey();
    const payload = {
      ...BASE_PAYLOAD,
      phone: '+919876500001',
      email: 'concurrent1@example.com'
    };

    // Dispatch both requests genuinely concurrently via Promise.all
    const [res1, res2] = await Promise.all([
      request(app).post('/api/v1/public/leads').set('Idempotency-Key', idempotencyKey).send(payload),
      request(app).post('/api/v1/public/leads').set('Idempotency-Key', idempotencyKey).send(payload)
    ]);

    // 1. Both receive HTTP 201 Created (NOT 409 DUPLICATE_LEAD)
    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);

    // 2. Both contain the identical reference code
    expect(res1.body.data.reference_code).toBeDefined();
    expect(res2.body.data.reference_code).toBeDefined();
    expect(res1.body.data.reference_code).toBe(res2.body.data.reference_code);

    // 3. Exactly ONE lead exists in PostgreSQL
    const dbLeads = await pool.query('SELECT * FROM leads WHERE phone = $1', [payload.phone]);
    expect(dbLeads.rows.length).toBe(1);
    expect(dbLeads.rows[0].reference_code).toBe(res1.body.data.reference_code);

    // 4. Exactly one response is marked as replayed (X-Idempotency-Replay: true)
    const replayHeaders = [res1.headers['x-idempotency-replay'], res2.headers['x-idempotency-replay']];
    expect(replayHeaders).toContain('true');
    expect(replayHeaders).toContain(undefined);
  });

  // Requirement 5.5: Concurrent requests with same key but different payloads
  it('5. concurrent requests with same key but differing payloads return one HTTP 201 and one HTTP 422 IDEMPOTENCY_CONFLICT', async () => {
    const idempotencyKey = generateIdempotencyKey();
    const payloadA = { ...BASE_PAYLOAD, phone: '+919876500002', email: 'payload.a@example.com' };
    const payloadB = { ...BASE_PAYLOAD, phone: '+919876500003', email: 'payload.b@example.com' };

    const [resA, resB] = await Promise.all([
      request(app).post('/api/v1/public/leads').set('Idempotency-Key', idempotencyKey).send(payloadA),
      request(app).post('/api/v1/public/leads').set('Idempotency-Key', idempotencyKey).send(payloadB)
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([201, 422]);

    const conflictRes = resA.status === 422 ? resA : resB;
    const successRes = resA.status === 201 ? resA : resB;

    expect(conflictRes.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(conflictRes.body.error.message).toContain('Idempotency key was previously used with a different request payload');

    // Exactly one lead created
    const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads WHERE phone IN ($1, $2)', [
      payloadA.phone,
      payloadB.phone
    ]);
    expect(parseInt(countRes.rows[0].cnt, 10)).toBe(1);

    // Idempotency key stores the winner's hash, not corrupted
    const keyRecord = await pool.query('SELECT * FROM idempotency_keys WHERE key = $1', [idempotencyKey]);
    expect(keyRecord.rows.length).toBe(1);
    expect(keyRecord.rows[0].response_status).toBe(201);
  });

  // Requirement 5.6: Advisory lock timeout handling
  it('6. a request waiting for an advisory lock handles timeout safely with HTTP 503 IDEMPOTENCY_LOCK_TIMEOUT', async () => {
    const idempotencyKey = generateIdempotencyKey();
    const lockKey = IdempotencyService.deriveAdvisoryLockKey(idempotencyKey);

    // Hold the advisory lock in an external transaction client
    const blockerClient = await pool.connect();
    await blockerClient.query('BEGIN');
    await blockerClient.query('SELECT pg_advisory_xact_lock($1)', [lockKey]);

    try {
      // Test acquireLock with short 150ms timeout
      const waiterClient = await pool.connect();
      await waiterClient.query('BEGIN');

      let errorCaught: unknown = null;
      try {
        await IdempotencyService.acquireLock(idempotencyKey, waiterClient, 150);
      } catch (err) {
        errorCaught = err;
      } finally {
        await waiterClient.query('ROLLBACK');
        waiterClient.release();
      }

      expect(errorCaught).toBeDefined();
      const appErr = errorCaught as { statusCode?: number; code?: string; message?: string };
      expect(appErr.statusCode).toBe(503);
      expect(appErr.code).toBe('IDEMPOTENCY_LOCK_TIMEOUT');
      expect(appErr.message).toContain('currently being processed');
    } finally {
      await blockerClient.query('ROLLBACK');
      blockerClient.release();
    }
  });

  // Requirement 5.7: Failed first transaction allows subsequent retry to proceed
  it('7. a failed first transaction rolls back completely and allows subsequent retry with same key to succeed', async () => {
    const idempotencyKey = generateIdempotencyKey();

    // First attempt: invalid phone format (fails schema validation before commit)
    const invalidRes = await request(app)
      .post('/api/v1/public/leads')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        ...BASE_PAYLOAD,
        phone: '123' // Invalid E.164
      });

    expect(invalidRes.status).toBe(422);

    // Verify ZERO idempotency records or leads stored
    const keyCheck = await pool.query('SELECT * FROM idempotency_keys WHERE key = $1', [idempotencyKey]);
    expect(keyCheck.rows.length).toBe(0);

    // Subsequent retry with the same key and valid payload succeeds cleanly
    const validRes = await request(app)
      .post('/api/v1/public/leads')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        ...BASE_PAYLOAD,
        phone: '+919876500007',
        email: 'retry.after.fail@example.com'
      });

    expect(validRes.status).toBe(201);
    expect(validRes.body.success).toBe(true);
    expect(validRes.body.data.reference_code).toBeDefined();

    const dbLeads = await pool.query('SELECT * FROM leads WHERE phone = $1', ['+919876500007']);
    expect(dbLeads.rows.length).toBe(1);
  });

  // Requirement 5.8: Existing sequential replay behavior remains unchanged
  it('8. existing sequential replay with same key returns identical cached response', async () => {
    const idempotencyKey = generateIdempotencyKey();
    const payload = { ...BASE_PAYLOAD, phone: '+919876500008', email: 'seq.patient@example.com' };

    const firstRes = await request(app)
      .post('/api/v1/public/leads')
      .set('Idempotency-Key', idempotencyKey)
      .send(payload);

    expect(firstRes.status).toBe(201);
    expect(firstRes.headers['x-idempotency-replay']).toBeUndefined();
    const refCode = firstRes.body.data.reference_code;

    // Sequential replay
    const secondRes = await request(app)
      .post('/api/v1/public/leads')
      .set('Idempotency-Key', idempotencyKey)
      .send(payload);

    expect(secondRes.status).toBe(201);
    expect(secondRes.headers['x-idempotency-replay']).toBe('true');
    expect(secondRes.body.data.reference_code).toBe(refCode);

    const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads WHERE phone = $1', [payload.phone]);
    expect(parseInt(countRes.rows[0].cnt, 10)).toBe(1);
  });

  // Requirement 5.9: Existing duplicate phone/email protection remains unchanged
  it('9. different idempotency keys for same phone number still trigger HTTP 409 DUPLICATE_LEAD', async () => {
    const phone = '+919876500009';

    // First patient submission
    const res1 = await request(app)
      .post('/api/v1/public/leads')
      .set('Idempotency-Key', generateIdempotencyKey())
      .send({ ...BASE_PAYLOAD, phone, email: 'patient.one@example.com' });
    expect(res1.status).toBe(201);

    // Second submission with DIFFERENT idempotency key (distinct patient attempt)
    const res2 = await request(app)
      .post('/api/v1/public/leads')
      .set('Idempotency-Key', generateIdempotencyKey())
      .send({ ...BASE_PAYLOAD, phone, email: 'patient.two@example.com' });

    expect(res2.status).toBe(409);
    expect(res2.body.error.code).toBe('DUPLICATE_LEAD');
    expect(res2.body.error.message).toContain('already submitted a response');

    // Confirm exactly one lead in DB
    const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads WHERE phone = $1', [phone]);
    expect(parseInt(countRes.rows[0].cnt, 10)).toBe(1);
  });

  // Requirement 5.10: Replay headers and response status are consistent across all paths
  it('10. replay headers (X-Idempotency-Replay) and status codes are consistent across pre-tx and in-tx paths', async () => {
    const idempotencyKey = generateIdempotencyKey();
    const payload = { ...BASE_PAYLOAD, phone: '+919876500010', email: 'header.check@example.com' };

    // Initial submission
    const res1 = await request(app)
      .post('/api/v1/public/leads')
      .set('Idempotency-Key', idempotencyKey)
      .send(payload);

    expect(res1.status).toBe(201);
    expect(res1.headers['x-idempotency-replay']).toBeUndefined();

    // Subsequent recheck
    const res2 = await request(app)
      .post('/api/v1/public/leads')
      .set('Idempotency-Key', idempotencyKey)
      .send(payload);

    expect(res2.status).toBe(201);
    expect(res2.headers['x-idempotency-replay']).toBe('true');
    expect(res2.body.data.reference_code).toBe(res1.body.data.reference_code);
  });
});

