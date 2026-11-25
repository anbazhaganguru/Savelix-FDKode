import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { getConfig } from '../../src/config/env.js';
import { createTestDb, tearDownTestDb } from '../helpers/testDb.js';
import { sha256, generateSecureToken, generateCsrfToken } from '../../src/crypto/tokens.js';
import { hashPassword } from '../../src/crypto/password.js';
import { encryptClinicalNotes } from '../../src/crypto/encryption.js';
import type pg from 'pg';

describe('Leads Monitoring M2M API & Service Account Management (Integration)', () => {
  let pool: pg.Pool;
  const app = createApp();

  const SUPER_ADMIN = {
    id: '7b8f9e01-23a4-4b5c-6d7e-8f901a2b3c4d',
    email: 'director@savelixclinic.com',
    role: 'super_admin'
  };

  let superAdminSessionToken: string;
  let superAdminCsrfToken: string;

  const SERVICE_CLIENT_ID = 'svc_test_monitoring_123';
  const SERVICE_SECRET = 'svx_sec_test_high_entropy_secret_key_456';
  let validApiKey: string;
  let serviceAccountId: string;
  let testLeadId: string;

  beforeEach(async () => {
    const testDb = createTestDb();
    pool = testDb.pool;

    validApiKey = `${SERVICE_CLIENT_ID}.${SERVICE_SECRET}`;

    // Provision super admin user and session
    const adminPasswordHash = await hashPassword('AdminPassword123!');
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
       VALUES ($1, $2, $3, 'Dr. Director', '+919876543210', 'super_admin', TRUE)`,
      [SUPER_ADMIN.id, SUPER_ADMIN.email, adminPasswordHash]
    );

    superAdminSessionToken = generateSecureToken(32);
    superAdminCsrfToken = generateCsrfToken(superAdminSessionToken, getConfig().CSRF_SECRET);
    await pool.query(
      `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
       VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '8 hours')`,
      [SUPER_ADMIN.id, sha256(superAdminSessionToken)]
    );

    // Provision test monitoring service account
    const secretHash = sha256(SERVICE_SECRET);
    const serviceRes = await pool.query<{ id: string }>(
      `INSERT INTO api_service_accounts (
        service_name, client_id, secret_hash, role, permitted_scopes, is_active
      ) VALUES ($1, $2, $3, 'monitoring_service', '{"leads:read", "leads:status_write"}', TRUE)
      RETURNING id`,
      ['leads_monitoring_app', SERVICE_CLIENT_ID, secretHash]
    );
    serviceAccountId = serviceRes.rows[0].id;

    // Seed test lead
    const encryptedNotes = encryptClinicalNotes('Sensitive psychiatric evaluation notes');
    const leadRes = await pool.query<{ id: string }>(
      `INSERT INTO leads (
        reference_code, full_name, phone, email, service_requested,
        clinical_notes_encrypted, source, utm_source, canonical_status, version, is_anonymized
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'new', 1, FALSE)
      RETURNING id`,
      [
        'SVX-2026-M0N1T',
        'Priya Patel',
        '+919811223344',
        'priya.patel@example.com',
        'psychological_counselling',
        encryptedNotes,
        'modal_appointment',
        'google'
      ]
    );
    testLeadId = leadRes.rows[0].id;
  });

  afterEach(async () => {
    await tearDownTestDb();
  });

  it('rejects unauthenticated requests to monitoring endpoints with HTTP 401', async () => {
    const res = await request(app).get('/api/v1/monitoring/leads');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('MISSING_API_KEY');
  });

  it('rejects invalid or malformed X-API-Key with HTTP 401', async () => {
    const res = await request(app)
      .get('/api/v1/monitoring/leads')
      .set('X-API-Key', 'malformed_key_without_dot');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_API_KEY');
  });

  it('rejects valid key format with incorrect secret with HTTP 401', async () => {
    const res = await request(app)
      .get('/api/v1/monitoring/leads')
      .set('X-API-Key', `${SERVICE_CLIENT_ID}.incorrect_secret_value`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_API_KEY');
  });

  it('allows monitoring service to fetch triage queue (omitting sensitive PHI and marketing attribution)', async () => {
    const res = await request(app)
      .get('/api/v1/monitoring/leads')
      .set('X-API-Key', validApiKey);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.leads.length).toBe(1);

    const lead = res.body.data.leads[0];
    expect(lead.id).toBe(testLeadId);
    expect(lead.full_name).toBe('Priya Patel');
    expect(lead.phone).toBe('+919811223344');
    expect(lead.canonical_status).toBe('new');

    // Strict privacy boundary: PHI and marketing attribution are omitted
    expect(lead.clinical_notes).toBeUndefined();
    expect(lead.clinical_notes_encrypted).toBeUndefined();
    expect(lead.utm_source).toBeUndefined();
    expect(lead.ip_hash).toBeUndefined();
  });

  it('updates canonical lead status from monitoring service and records actor_type monitoring_service', async () => {
    const res = await request(app)
      .patch(`/api/v1/monitoring/leads/${testLeadId}/status`)
      .set('X-API-Key', validApiKey)
      .send({
        status: 'contacted',
        version: 1,
        reason: 'Triage officer conducted preliminary intake interview',
        external_agent_id: 'agent_007'
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.canonical_status).toBe('contacted');
    expect(res.body.data.version).toBe(2);

    // Verify canonical status in core database is updated
    const leadRes = await pool.query('SELECT canonical_status, version FROM leads WHERE id = $1', [testLeadId]);
    expect(leadRes.rows[0].canonical_status).toBe('contacted');
    expect(leadRes.rows[0].version).toBe(2);

    // Verify status history attributes the action to monitoring_service
    const historyRes = await pool.query(
      'SELECT * FROM lead_status_history WHERE lead_id = $1 ORDER BY created_at DESC LIMIT 1',
      [testLeadId]
    );
    expect(historyRes.rows[0].actor_type).toBe('monitoring_service');
    expect(historyRes.rows[0].actor_id).toBe('leads_monitoring_app');
    expect(historyRes.rows[0].to_status).toBe('contacted');
    expect(historyRes.rows[0].metadata.external_agent_id).toBe('agent_007');

    // Verify CRM immediately reads the canonical updated status (Single Source of Truth)
    const crmRes = await request(app)
      .get(`/api/v1/crm/leads/${testLeadId}`)
      .set('Cookie', `savelix_session=${superAdminSessionToken}`);

    expect(crmRes.status).toBe(200);
    expect(crmRes.body.data.canonical_status).toBe('contacted');
    expect(crmRes.body.data.version).toBe(2);
  });

  it('rejects monitoring status update with optimistic version collision (HTTP 409 Conflict)', async () => {
    // Lead is currently version 1. Monitoring submits version 999.
    const res = await request(app)
      .patch(`/api/v1/monitoring/leads/${testLeadId}/status`)
      .set('X-API-Key', validApiKey)
      .send({
        status: 'contacted',
        version: 999,
        reason: 'Stale version update'
      });

    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('LEAD_VERSION_CONFLICT');
  });

  it('rejects invalid state transition from monitoring service with HTTP 422', async () => {
    const res = await request(app)
      .patch(`/api/v1/monitoring/leads/${testLeadId}/status`)
      .set('X-API-Key', validApiKey)
      .send({
        status: 'completed', // Disallowed from 'new'
        version: 1,
        reason: 'Attempting invalid direct completion'
      });

    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  describe('Service Account Lifecycle: Provisioning, Grace-Period Rotation, and Revocation', () => {
    it('allows super_admin to provision a new service account', async () => {
      const res = await request(app)
        .post('/api/v1/crm/service-accounts')
        .set('Cookie', `savelix_session=${superAdminSessionToken}`)
        .set('X-CSRF-Token', superAdminCsrfToken)
        .send({
          service_name: 'external_partner_monitoring',
          rate_limit_per_minute: 60
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.client_id).toMatch(/^svc_/);
      expect(res.body.data.api_key).toMatch(/^svc_.*\.svx_sec_/);
      expect(res.body.data.is_active).toBe(true);
    });

    it('supports zero-downtime secret rotation with 48h grace period', async () => {
      // 1. Super admin triggers key rotation
      const rotateRes = await request(app)
        .post(`/api/v1/crm/service-accounts/${serviceAccountId}/rotate`)
        .set('Cookie', `savelix_session=${superAdminSessionToken}`)
        .set('X-CSRF-Token', superAdminCsrfToken)
        .send({ grace_period_hours: 48 });

      expect(rotateRes.status).toBe(200);
      expect(rotateRes.body.success).toBe(true);
      const newApiKey = rotateRes.body.data.api_key;
      expect(newApiKey).not.toBe(validApiKey);

      // 2. Both new API key AND previous API key must work during grace period
      const newKeyTest = await request(app)
        .get('/api/v1/monitoring/leads')
        .set('X-API-Key', newApiKey);
      expect(newKeyTest.status).toBe(200);

      const oldKeyTest = await request(app)
        .get('/api/v1/monitoring/leads')
        .set('X-API-Key', validApiKey);
      expect(oldKeyTest.status).toBe(200);
    });

    it('immediately rejects requests from revoked service account with HTTP 401', async () => {
      // 1. Super admin revokes service account
      const revokeRes = await request(app)
        .delete(`/api/v1/crm/service-accounts/${serviceAccountId}`)
        .set('Cookie', `savelix_session=${superAdminSessionToken}`)
        .set('X-CSRF-Token', superAdminCsrfToken);

      expect(revokeRes.status).toBe(200);
      expect(revokeRes.body.data.is_active).toBe(false);

      // 2. Monitoring request with revoked key must fail immediately
      const res = await request(app)
        .get('/api/v1/monitoring/leads')
        .set('X-API-Key', validApiKey);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('REVOKED_API_KEY');
    });
  });
});
