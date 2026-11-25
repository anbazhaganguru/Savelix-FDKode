import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createTestDb, tearDownTestDb } from '../helpers/testDb.js';
import { publicLeadLimiter } from '../../src/routes/publicRoutes.js';
import { decryptClinicalNotes } from '../../src/crypto/encryption.js';
import { CaptchaService } from '../../src/services/CaptchaService.js';
import * as envModule from '../../src/config/env.js';
import type pg from 'pg';

describe('Public Lead Ingestion Endpoint (Integration)', () => {
  let pool: pg.Pool;
  const app = createApp();

  const VALID_PAYLOAD = {
    full_name: 'Ananya Sharma',
    phone: '+919876543210',
    email: 'ananya.sharma@example.com',
    service_requested: 'psychiatric_care',
    notes: 'Experiencing severe anxiety and insomnia for past 3 months.',
    source: 'modal_appointment',
    source_page: '/services/psychiatric-care',
    utm_source: 'google',
    utm_medium: 'cpc',
    utm_campaign: 'mental_health_2026'
  };

  beforeEach(() => {
    publicLeadLimiter.reset();
    const testDb = createTestDb();
    pool = testDb.pool;
  });

  afterEach(async () => {
    await tearDownTestDb();
  });

  it('successfully ingests valid lead, encrypts notes, and creates status history', async () => {
    const res = await request(app)
      .post('/api/v1/public/leads')
      .send(VALID_PAYLOAD);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.reference_code).toMatch(/^SVX-\d{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/);
    expect(res.body.data.message).toContain('securely received by SAVELIX Clinic');

    // Verify lead stored in central database
    const leadsRes = await pool.query('SELECT * FROM leads WHERE reference_code = $1', [res.body.data.reference_code]);
    expect(leadsRes.rows.length).toBe(1);

    const lead = leadsRes.rows[0];
    expect(lead.full_name).toBe('Ananya Sharma');
    expect(lead.phone).toBe('+919876543210');
    expect(lead.email).toBe('ananya.sharma@example.com');
    expect(lead.canonical_status).toBe('new');
    expect(lead.version).toBe(1);

    // Verify clinical notes are ENCRYPTED at rest (not stored in plaintext)
    expect(lead.clinical_notes_encrypted).toMatch(/^enc:v1:kid_2026_v1:/);
    const decrypted = decryptClinicalNotes(lead.clinical_notes_encrypted);
    expect(decrypted).toBe(VALID_PAYLOAD.notes);

    // Verify initial lead_status_history entry
    const historyRes = await pool.query('SELECT * FROM lead_status_history WHERE lead_id = $1', [lead.id]);
    expect(historyRes.rows.length).toBe(1);
    expect(historyRes.rows[0].from_status).toBeNull();
    expect(historyRes.rows[0].to_status).toBe('new');
    expect(historyRes.rows[0].actor_type).toBe('system');
    expect(historyRes.rows[0].actor_id).toBe('public_ingestion');

    // Verify audit log entry
    const auditRes = await pool.query("SELECT * FROM audit_logs WHERE action = 'lead.public_submission'");
    expect(auditRes.rows.length).toBe(1);
    expect(auditRes.rows[0].target_id).toBe(lead.id);
    expect(auditRes.rows[0].outcome).toBe('SUCCESS');
  });

  it('rejects invalid phone format with HTTP 422', async () => {
    const res = await request(app)
      .post('/api/v1/public/leads')
      .send({
        ...VALID_PAYLOAD,
        phone: '9876543210' // Missing E.164 leading '+'
      });

    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(JSON.stringify(res.body.error.details)).toContain('E.164');

    const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads');
    expect(parseInt(countRes.rows[0].cnt, 10)).toBe(0);
  });

  it('rejects duplicate submission with active existing phone with HTTP 409 DUPLICATE_LEAD', async () => {
    // First lead
    const firstRes = await request(app)
      .post('/api/v1/public/leads')
      .send(VALID_PAYLOAD);
    expect(firstRes.status).toBe(201);

    // Second lead with same phone but different email
    const duplicateRes = await request(app)
      .post('/api/v1/public/leads')
      .send({
        ...VALID_PAYLOAD,
        full_name: 'Ananya S',
        email: 'different.email@example.com'
      });

    expect(duplicateRes.status).toBe(409);
    expect(duplicateRes.body.success).toBe(false);
    expect(duplicateRes.body.error.code).toBe('DUPLICATE_LEAD');
    expect(duplicateRes.body.error.message).toContain('already submitted a response');

    // Confirm database still contains only 1 lead
    const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads');
    expect(parseInt(countRes.rows[0].cnt, 10)).toBe(1);
  });

  it('rejects duplicate submission with active existing email with HTTP 409 DUPLICATE_LEAD', async () => {
    // First lead
    const firstRes = await request(app)
      .post('/api/v1/public/leads')
      .send(VALID_PAYLOAD);
    expect(firstRes.status).toBe(201);

    // Second lead with different phone but same email (case insensitive)
    const duplicateRes = await request(app)
      .post('/api/v1/public/leads')
      .send({
        ...VALID_PAYLOAD,
        full_name: 'Ananya S Duplicate',
        phone: '+919876543299',
        email: 'ANANYA.SHARMA@EXAMPLE.COM'
      });

    expect(duplicateRes.status).toBe(409);
    expect(duplicateRes.body.success).toBe(false);
    expect(duplicateRes.body.error.code).toBe('DUPLICATE_LEAD');
    expect(duplicateRes.body.error.message).toContain('already submitted a response');

    // Confirm database still contains only 1 lead
    const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads');
    expect(parseInt(countRes.rows[0].cnt, 10)).toBe(1);
  });

  it('persists custom_service_description when general_enquiry or custom service is provided', async () => {
    const res = await request(app)
      .post('/api/v1/public/leads')
      .send({
        ...VALID_PAYLOAD,
        phone: '+919988776655',
        email: 'custom.service@example.com',
        service_requested: 'general_enquiry',
        custom_service_description: 'Neurofeedback therapy inquiry'
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);

    const leadRes = await pool.query('SELECT * FROM leads WHERE reference_code = $1', [res.body.data.reference_code]);
    expect(leadRes.rows.length).toBe(1);
    expect(leadRes.rows[0].service_requested).toBe('general_enquiry');
    expect(leadRes.rows[0].custom_service_description).toBe('Neurofeedback therapy inquiry');
  });

  it('silently drops bot submissions when honeypot field is populated', async () => {
    const res = await request(app)
      .post('/api/v1/public/leads')
      .send({
        ...VALID_PAYLOAD,
        hp_clinical_validation: 'I am a spam bot filling all hidden form inputs'
      });

    // Returns convincing 201 response to deceive bots
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.reference_code).toBeDefined();

    // Invariant: ZERO database rows created
    const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads');
    expect(parseInt(countRes.rows[0].cnt, 10)).toBe(0);

    const historyRes = await pool.query('SELECT COUNT(*) as cnt FROM lead_status_history');
    expect(parseInt(historyRes.rows[0].cnt, 10)).toBe(0);
  });

  it('enforces sliding-window rate limit (5 requests / hour) with HTTP 429', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/api/v1/public/leads')
        .send({
          ...VALID_PAYLOAD,
          phone: `+91987654321${i}`,
          email: `rate.test.${i}@example.com`
        });
      expect(res.status).toBe(201);
    }

    // 6th attempt from same IP must be rate-limited
    const rateLimitedRes = await request(app)
      .post('/api/v1/public/leads')
      .send({
        ...VALID_PAYLOAD,
        phone: '+919876543299',
        email: 'rate.test.blocked@example.com'
      });

    expect(rateLimitedRes.status).toBe(429);
    expect(rateLimitedRes.body.success).toBe(false);
    expect(rateLimitedRes.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('failed validation requests (HTTP 422) do not consume the public lead submission limit', async () => {
    // Send 3 invalid submissions (e.g. invalid phone number)
    for (let i = 0; i < 3; i++) {
      const failRes = await request(app)
        .post('/api/v1/public/leads')
        .send({
          ...VALID_PAYLOAD,
          phone: '123' // Invalid phone format triggering 422
        });
      expect(failRes.status).toBe(422);
    }

    // Now send 5 valid submissions — all 5 must succeed because 422s did not burn the quota!
    for (let i = 0; i < 5; i++) {
      const validRes = await request(app)
        .post('/api/v1/public/leads')
        .send({
          ...VALID_PAYLOAD,
          phone: `+91987654331${i}`,
          email: `valid.after.fail.${i}@example.com`
        });
      expect(validRes.status).toBe(201);
    }

    // 6th valid attempt must now be rate-limited
    const blockedRes = await request(app)
      .post('/api/v1/public/leads')
      .send({
        ...VALID_PAYLOAD,
        phone: '+919876543399',
        email: 'valid.after.fail.blocked@example.com'
      });
    expect(blockedRes.status).toBe(429);
  });

  it('differentiates client IP buckets via trusted proxy headers', async () => {
    // Fill up quota for Client IP 198.51.100.10
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/api/v1/public/leads')
        .set('X-Forwarded-For', '198.51.100.10')
        .send({
          ...VALID_PAYLOAD,
          phone: `+91987654341${i}`,
          email: `proxy.test.${i}@example.com`
        });
      expect(res.status).toBe(201);
    }

    // 6th attempt from Client IP 198.51.100.10 is rate limited
    const blocked = await request(app)
      .post('/api/v1/public/leads')
      .set('X-Forwarded-For', '198.51.100.10')
      .send({
        ...VALID_PAYLOAD,
        phone: '+919876543499',
        email: 'proxy.test.blocked@example.com'
      });
    expect(blocked.status).toBe(429);

    // Submission from distinct Client IP 198.51.100.20 succeeds immediately
    const distinctClientRes = await request(app)
      .post('/api/v1/public/leads')
      .set('X-Forwarded-For', '198.51.100.20')
      .send({
        ...VALID_PAYLOAD,
        phone: '+919876543500',
        email: 'distinct.proxy@example.com'
      });
    expect(distinctClientRes.status).toBe(201);
  });

  describe('Distributed Idempotency (SEC-VAL-09)', () => {
    it('replays identical cached response on duplicate request with Idempotency-Key', async () => {
      const idempotencyKey = '550e8400-e29b-41d4-a716-446655440000';

      const firstRes = await request(app)
        .post('/api/v1/public/leads')
        .set('Idempotency-Key', idempotencyKey)
        .send(VALID_PAYLOAD);

      expect(firstRes.status).toBe(201);
      expect(firstRes.headers['x-idempotency-replay']).toBeUndefined();
      const firstRefCode = firstRes.body.data.reference_code;

      // Duplicate request with identical payload and key
      const secondRes = await request(app)
        .post('/api/v1/public/leads')
        .set('Idempotency-Key', idempotencyKey)
        .send(VALID_PAYLOAD);

      expect(secondRes.status).toBe(201);
      expect(secondRes.headers['x-idempotency-replay']).toBe('true');
      expect(secondRes.body.data.reference_code).toBe(firstRefCode);

      // Verify only ONE lead exists in the database
      const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads');
      expect(parseInt(countRes.rows[0].cnt, 10)).toBe(1);
    });

    it('rejects duplicate Idempotency-Key with modified payload with HTTP 422 IDEMPOTENCY_CONFLICT', async () => {
      const idempotencyKey = '660e8400-e29b-41d4-a716-446655440001';

      const firstRes = await request(app)
        .post('/api/v1/public/leads')
        .set('Idempotency-Key', idempotencyKey)
        .send(VALID_PAYLOAD);

      expect(firstRes.status).toBe(201);

      // Same key, different payload (phone changed)
      const secondRes = await request(app)
        .post('/api/v1/public/leads')
        .set('Idempotency-Key', idempotencyKey)
        .send({
          ...VALID_PAYLOAD,
          phone: '+919999999999'
        });

      expect(secondRes.status).toBe(422);
      expect(secondRes.body.success).toBe(false);
      expect(secondRes.body.error.code).toBe('IDEMPOTENCY_CONFLICT');

      // Verify database still only has 1 record
      const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads');
      expect(parseInt(countRes.rows[0].cnt, 10)).toBe(1);
    });
  });

  describe('Cloudflare Turnstile Bot Defense (HIGH-01)', () => {
    beforeEach(() => {
      CaptchaService.resetForTest();
    });

    it('rejects public lead submission with HTTP 400 when Turnstile token fails challenge', async () => {
      const res = await request(app)
        .post('/api/v1/public/leads')
        .send({
          ...VALID_PAYLOAD,
          cf_turnstile_token: 'test-invalid-token'
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_CAPTCHA');
      expect(res.body.error.message).toContain('Security challenge verification failed');

      // CRITICAL: ZERO database records created in leads or lead_status_history
      const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads');
      expect(parseInt(countRes.rows[0].cnt, 10)).toBe(0);

      const historyRes = await pool.query('SELECT COUNT(*) as cnt FROM lead_status_history');
      expect(parseInt(historyRes.rows[0].cnt, 10)).toBe(0);
    });

    it('rejects public lead submission in production when cf_turnstile_token is missing', async () => {
      const getConfigSpy = vi.spyOn(envModule, 'getConfig').mockReturnValue({
        NODE_ENV: 'production',
        PORT: 4000,
        SESSION_SECRET: 'a'.repeat(32),
        CSRF_SECRET: 'b'.repeat(32),
        COOKIE_SECURE: true,
        ALLOW_LOCAL_CONSOLE_OTP: false,
        CORS_ALLOWED_ORIGINS: 'https://savelixclinic.com',
        DATABASE_URL: 'postgresql://mock:mock@localhost:5432/mock',
        RATE_LIMIT_WINDOW_MS: 3600000,
        TRUST_PROXY: 'loopback',
        TURNSTILE_SECRET_KEY: '0x4AAAAAAAPRODSECRETKEY1234567890!',
        ACTIVE_ENCRYPTION_KEY_ID: 'kid_2026_v1',
        ENCRYPTION_KEY_RING: '{"kid_2026_v1":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}'
      } as ReturnType<typeof envModule.getConfig>);

      try {
        const res = await request(app)
          .post('/api/v1/public/leads')
          .send({
            ...VALID_PAYLOAD,
            cf_turnstile_token: undefined
          });

        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('INVALID_CAPTCHA');
        expect(res.body.error.message).toContain('Security challenge verification token is required.');

        // CRITICAL: ZERO database records created
        const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads');
        expect(parseInt(countRes.rows[0].cnt, 10)).toBe(0);
      } finally {
        getConfigSpy.mockRestore();
      }
    });

    it('successfully ingests lead when valid Turnstile token is supplied', async () => {
      const res = await request(app)
        .post('/api/v1/public/leads')
        .send({
          ...VALID_PAYLOAD,
          cf_turnstile_token: 'valid-turnstile-token-123'
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.reference_code).toBeDefined();

      const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads');
      expect(parseInt(countRes.rows[0].cnt, 10)).toBe(1);
    });

    it('prevents single-use Turnstile token replay across separate requests', async () => {
      const singleUseToken = 'cf-token-single-use-once-999';

      // First submission with singleUseToken succeeds
      const firstRes = await request(app)
        .post('/api/v1/public/leads')
        .send({
          ...VALID_PAYLOAD,
          phone: '+919876543881',
          email: 'token.replay.1@example.com',
          cf_turnstile_token: singleUseToken
        });
      expect(firstRes.status).toBe(201);

      // Second submission reusing the exact same token must be rejected with HTTP 400
      const secondRes = await request(app)
        .post('/api/v1/public/leads')
        .send({
          ...VALID_PAYLOAD,
          phone: '+919876543882',
          email: 'token.replay.2@example.com',
          cf_turnstile_token: singleUseToken
        });

      expect(secondRes.status).toBe(400);
      expect(secondRes.body.success).toBe(false);
      expect(secondRes.body.error.code).toBe('INVALID_CAPTCHA');
      expect(secondRes.body.error.message).toContain('expired or already been used');

      // Database should only have the first lead
      const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads');
      expect(parseInt(countRes.rows[0].cnt, 10)).toBe(1);
    });
  });
});

