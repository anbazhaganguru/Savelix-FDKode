import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import { createApp } from '../../src/app.js';
import { createTestDb, tearDownTestDb } from '../helpers/testDb.js';
import { publicLeadLimiter } from '../../src/routes/publicRoutes.js';
import type pg from 'pg';
// Import the actual production website lead submission service from Savelix-FDKode
import {
  submitLeadToApi,
  generateIdempotencyKey
} from '../../../../src/website/services/leadSubmission.js';

describe('Website-to-API Live Integration Verification (Phase 3)', () => {
  let pool: pg.Pool;
  let server: http.Server;
  let serverPort: number;
  const app = createApp();

  beforeEach(async () => {
    publicLeadLimiter.reset();
    const testDb = createTestDb();
    pool = testDb.pool;

    // Start live HTTP server on ephemeral random free port
    await new Promise<void>((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (typeof addr === 'object' && addr !== null) {
          serverPort = addr.port;
        }
        resolve();
      });
    });

    process.env.VITE_API_BASE_URL = `http://127.0.0.1:${serverPort}/api/v1`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await tearDownTestDb();
    delete process.env.VITE_API_BASE_URL;
  });

  it('1. Valid form submission from website creates exactly one canonical lead with reference code', async () => {
    const syntheticLead = {
      fullName: 'Aarav Patel',
      contactInfo: '9876543210 aarav.patel@example.com',
      service: 'Other / Custom Enquiry',
      customService: 'Post-trauma psychological evaluation and rehabilitation support',
      notes: 'Consultation enquiry regarding anxiety and stress management.',
      source: 'modal_appointment',
      honeypot: ''
    };

    const result = await submitLeadToApi(syntheticLead);

    expect(result.success).toBe(true);
    expect(result.referenceCode).toMatch(/^SVX-\d{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/);
    expect(result.message).toContain('securely received by SAVELIX Clinic');

    // Verify row in central PostgreSQL leads table
    const leadRes = await pool.query('SELECT * FROM leads WHERE reference_code = $1', [result.referenceCode]);
    expect(leadRes.rows.length).toBe(1);
    const row = leadRes.rows[0];
    expect(row.full_name).toBe('Aarav Patel');
    expect(row.phone).toBe('+919876543210');
    expect(row.email).toBe('aarav.patel@example.com');
    expect(row.service_requested).toBe('general_enquiry');
    expect(row.custom_service_description).toBe('Post-trauma psychological evaluation and rehabilitation support');
    expect(row.canonical_status).toBe('new');

    // Verify initial status history recorded
    const historyRes = await pool.query('SELECT * FROM lead_status_history WHERE lead_id = $1', [row.id]);
    expect(historyRes.rows.length).toBe(1);
    expect(historyRes.rows[0].to_status).toBe('new');
  });

  it('2. Duplicate retries with same Idempotency-Key do not create duplicate leads', async () => {
    const fixedKey = generateIdempotencyKey();
    const syntheticLead = {
      fullName: 'Meera Nambiar',
      contactInfo: '+919123456780 meera@example.com',
      service: 'Psychological Counselling',
      notes: 'Initial enquiry for relationship counselling.',
      source: 'contact_page',
      honeypot: '',
      idempotencyKey: fixedKey
    };

    // First attempt
    const res1 = await submitLeadToApi(syntheticLead);
    expect(res1.success).toBe(true);
    const refCode = res1.referenceCode;

    // Retry with identical key (simulating user double-clicking or re-submitting after timeout)
    const res2 = await submitLeadToApi(syntheticLead);
    expect(res2.success).toBe(true);
    expect(res2.referenceCode).toBe(refCode);

    // CRITICAL: Exactly ONE lead record must exist in the database
    const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads');
    expect(parseInt(countRes.rows[0].cnt, 10)).toBe(1);

    const historyCount = await pool.query('SELECT COUNT(*) as cnt FROM lead_status_history');
    expect(parseInt(historyCount.rows[0].cnt, 10)).toBe(1);
  });

  it('3. Rejects duplicate lead submission (phone/email) with HTTP 409 and DUPLICATE error', async () => {
    const initialLead = {
      fullName: 'Rahul Varma',
      contactInfo: '+919876543201 rahul.varma@example.com',
      service: 'Psychiatric Care',
      notes: 'Initial consultation request.'
    };

    const firstRes = await submitLeadToApi(initialLead);
    expect(firstRes.success).toBe(true);

    // Second submission with distinct idempotency key but same phone number
    const duplicatePhoneLead = {
      fullName: 'Rahul Varma',
      contactInfo: '+919876543201 rahul.other@example.com',
      service: 'Psychiatric Care',
      idempotencyKey: generateIdempotencyKey()
    };

    const duplicateRes = await submitLeadToApi(duplicatePhoneLead);
    expect(duplicateRes.success).toBe(false);
    expect(duplicateRes.errorType).toBe('DUPLICATE');
    expect(duplicateRes.message).toBe('You have already submitted a response. Our team will contact you shortly.');

    // Exactly 1 lead created
    const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads');
    expect(parseInt(countRes.rows[0].cnt, 10)).toBe(1);
  });

  it('4. Rejects invalid phone numbers client-side before network dispatch', async () => {
    const invalidPhoneLead = {
      fullName: 'Priya Sharma',
      contactInfo: '12345', // Too short, invalid Indian or international phone
      service: 'Psychological Counselling'
    };

    const result = await submitLeadToApi(invalidPhoneLead);
    expect(result.success).toBe(false);
    expect(result.errorType).toBe('VALIDATION');
    expect(result.message).toContain('telephone number');

    const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads');
    expect(parseInt(countRes.rows[0].cnt, 10)).toBe(0);
  });

  it('5. Handles sliding-window rate limit (5 requests / hour) with structured RATE_LIMIT error', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await submitLeadToApi({
        fullName: `Rate User ${i}`,
        contactInfo: `+91987654322${i}`,
        service: 'Psychiatric Care'
      });
      expect(res.success).toBe(true);
    }

    // 6th submission triggers rate limit
    const blockedRes = await submitLeadToApi({
      fullName: 'Blocked User',
      contactInfo: '+919876543299',
      service: 'Psychiatric Care'
    });

    expect(blockedRes.success).toBe(false);
    expect(blockedRes.errorType).toBe('RATE_LIMIT');
    expect(blockedRes.message).toContain('Too many consultation inquiries');
  });

  it('6. Handles network disconnection / unreachable server gracefully with NETWORK error', async () => {
    // Point to non-listening port
    process.env.VITE_API_BASE_URL = 'http://127.0.0.1:59999/api/v1';

    const result = await submitLeadToApi({
      fullName: 'Offline User',
      contactInfo: '+919876543210',
      service: 'Psychiatric Care'
    });

    expect(result.success).toBe(false);
    expect(result.errorType).toBe('NETWORK');
    expect(result.message).toContain('Unable to reach the consultation service');
  });

  it('7. Clinical notes and personal data never leak in error messages or responses', async () => {
    const sensitiveNotes = 'CONFIDENTIAL_CLINICAL_DIAGNOSIS_BIPOLAR_TYPE_1_MEDICATION_LITHIUM';

    // Submit initial lead
    await submitLeadToApi({
      fullName: 'Existing Patient',
      contactInfo: '+919876543999 existing@example.com',
      service: 'Psychiatric Care'
    });

    // Attempt duplicate submission with sensitive notes
    const result = await submitLeadToApi({
      fullName: 'Existing Patient',
      contactInfo: '+919876543999 existing@example.com',
      service: 'Psychiatric Care',
      notes: sensitiveNotes,
      idempotencyKey: generateIdempotencyKey()
    });

    expect(result.success).toBe(false);
    expect(result.message).not.toContain(sensitiveNotes);
    expect(result.message).not.toContain('Existing Patient');
    expect(result.message).not.toContain('+919876543999');
  });

  it('8. HIGH-01: Rejects website submission when Turnstile challenge fails and returns structured CAPTCHA_ERROR', async () => {
    const failedCaptchaLead = {
      fullName: 'Bot Visitor',
      contactInfo: '+919876543777 bot@example.com',
      service: 'Psychiatric Care',
      cf_turnstile_token: 'test-invalid-token'
    };

    const result = await submitLeadToApi(failedCaptchaLead);
    expect(result.success).toBe(false);
    expect(result.errorType).toBe('CAPTCHA_ERROR');
    expect(result.message).toContain('Security challenge verification failed');

    // Confirm ZERO database records created
    const countRes = await pool.query('SELECT COUNT(*) as cnt FROM leads WHERE phone = $1', ['+919876543777']);
    expect(parseInt(countRes.rows[0].cnt, 10)).toBe(0);
  });
});
