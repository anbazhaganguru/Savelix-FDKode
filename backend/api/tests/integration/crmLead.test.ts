import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { getConfig } from '../../src/config/env.js';
import { createTestDb, tearDownTestDb } from '../helpers/testDb.js';
import { hashPassword } from '../../src/crypto/password.js';
import { generateSecureToken, generateCsrfToken, sha256 } from '../../src/crypto/tokens.js';
import { encryptClinicalNotes } from '../../src/crypto/encryption.js';
import type pg from 'pg';

describe('CRM Lead Management & State Machine (Integration)', () => {
  let pool: pg.Pool;
  const app = createApp();

  const SUPER_ADMIN = {
    id: '7b8f9e01-23a4-4b5c-8d7e-8f901a2b3c4d',
    email: 'director@savelixclinic.com',
    role: 'super_admin'
  };

  const COORDINATOR = {
    id: '8c9f0a12-34b5-4c6d-8e8f-9a012b3c4d5e',
    email: 'coordinator@savelixclinic.com',
    role: 'clinical_coordinator'
  };

  let superAdminSessionToken: string;
  let superAdminCsrfToken: string;
  let coordinatorSessionToken: string;
  let coordinatorCsrfToken: string;
  let testLeadId: string;

  beforeEach(async () => {
    const testDb = createTestDb();
    pool = testDb.pool;

    const dummyHash = await hashPassword('TestPassword123!');

    // Insert super admin and coordinator users
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
       VALUES ($1, $2, $3, 'Dr. Director', '+919876543210', 'super_admin', TRUE)`,
      [SUPER_ADMIN.id, SUPER_ADMIN.email, dummyHash]
    );
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
       VALUES ($1, $2, $3, 'Jane Coordinator', '+919876543211', 'clinical_coordinator', TRUE)`,
      [COORDINATOR.id, COORDINATOR.email, dummyHash]
    );

    // Create session for super admin
    superAdminSessionToken = generateSecureToken(32);
    superAdminCsrfToken = generateCsrfToken(superAdminSessionToken, getConfig().CSRF_SECRET);
    await pool.query(
      `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
       VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '8 hours')`,
      [SUPER_ADMIN.id, sha256(superAdminSessionToken)]
    );

    // Create session for coordinator
    coordinatorSessionToken = generateSecureToken(32);
    coordinatorCsrfToken = generateCsrfToken(coordinatorSessionToken, getConfig().CSRF_SECRET);
    await pool.query(
      `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
       VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '8 hours')`,
      [COORDINATOR.id, sha256(coordinatorSessionToken)]
    );

    // Seed test lead
    const encryptedNotes = encryptClinicalNotes('Confidential patient medical history notes.');
    const leadRes = await pool.query<{ id: string }>(
      `INSERT INTO leads (
        reference_code, full_name, phone, email, service_requested,
        clinical_notes_encrypted, source, canonical_status, version
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'new', 1)
      RETURNING id`,
      [
        'SVX-2026-T3ST1',
        'Rahul Verma',
        '+919123456789',
        'rahul.verma@example.com',
        'psychiatric_care',
        encryptedNotes,
        'modal_appointment'
      ]
    );
    testLeadId = leadRes.rows[0].id;

    // Seed initial status history
    await pool.query(
      `INSERT INTO lead_status_history (lead_id, from_status, to_status, actor_type, actor_id, reason)
       VALUES ($1, NULL, 'new', 'system', 'public_ingestion', 'Initial intake')`,
      [testLeadId]
    );
  });

  afterEach(async () => {
    await tearDownTestDb();
  });

  it('rejects unauthenticated requests to CRM endpoints with HTTP 401', async () => {
    const res = await request(app).get('/api/v1/crm/leads');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_MISSING');
  });

  it('lists leads with search, filter, and pagination', async () => {
    const res = await request(app)
      .get('/api/v1/crm/leads?status=new&search=Rahul')
      .set('Cookie', `savelix_session=${coordinatorSessionToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.leads.length).toBe(1);
    expect(res.body.data.leads[0].reference_code).toBe('SVX-2026-T3ST1');
    expect(res.body.data.total).toBe(1);
  });

  it('retrieves full lead details and safely decrypts clinical notes', async () => {
    const res = await request(app)
      .get(`/api/v1/crm/leads/${testLeadId}`)
      .set('Cookie', `savelix_session=${coordinatorSessionToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.id).toBe(testLeadId);
    expect(res.body.data.clinical_notes).toBe('Confidential patient medical history notes.');

    // Verify audit log for clinical note viewing
    const auditRes = await pool.query(
      "SELECT * FROM audit_logs WHERE action = 'lead.view_details' AND target_id = $1",
      [testLeadId]
    );
    expect(auditRes.rows.length).toBe(1);
    expect(auditRes.rows[0].actor_id).toBe(COORDINATOR.id);
  });

  describe('Canonical Lead Status State Machine & Optimistic Locking', () => {
    it('successfully transitions status from new -> contacted with version bump and history append', async () => {
      const res = await request(app)
        .patch(`/api/v1/crm/leads/${testLeadId}/status`)
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`)
        .set('X-CSRF-Token', coordinatorCsrfToken)
        .send({
          status: 'contacted',
          version: 1,
          reason: 'Initial consultation telephone call completed.'
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.canonical_status).toBe('contacted');
      expect(res.body.data.version).toBe(2);

      // Verify lead updated in database
      const leadRes = await pool.query('SELECT canonical_status, version FROM leads WHERE id = $1', [testLeadId]);
      expect(leadRes.rows[0].canonical_status).toBe('contacted');
      expect(leadRes.rows[0].version).toBe(2);

      // Verify lead_status_history
      const historyRes = await pool.query(
        'SELECT * FROM lead_status_history WHERE lead_id = $1 ORDER BY created_at ASC',
        [testLeadId]
      );
      expect(historyRes.rows.length).toBe(2);
      expect(historyRes.rows[1].from_status).toBe('new');
      expect(historyRes.rows[1].to_status).toBe('contacted');
      expect(historyRes.rows[1].actor_id).toBe(COORDINATOR.id);
      expect(historyRes.rows[1].reason).toBe('Initial consultation telephone call completed.');
    });

    it('rejects disallowed status transition (new -> converted) with HTTP 422', async () => {
      const res = await request(app)
        .patch(`/api/v1/crm/leads/${testLeadId}/status`)
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`)
        .set('X-CSRF-Token', coordinatorCsrfToken)
        .send({
          status: 'converted', // Disallowed from 'new' without initial contact
          version: 1,
          reason: 'Attempting invalid direct conversion'
        });

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_STATUS_TRANSITION');

      // Database status remains 'new'
      const leadRes = await pool.query('SELECT canonical_status, version FROM leads WHERE id = $1', [testLeadId]);
      expect(leadRes.rows[0].canonical_status).toBe('new');
      expect(leadRes.rows[0].version).toBe(1);
    });

    it('enforces optimistic concurrency control (HTTP 409 Conflict) when submitted version is stale', async () => {
      // First update moves version 1 -> 2
      await request(app)
        .patch(`/api/v1/crm/leads/${testLeadId}/status`)
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`)
        .set('X-CSRF-Token', coordinatorCsrfToken)
        .send({
          status: 'contacted',
          version: 1
        });

      // Concurrent request sends stale version 1
      const staleRes = await request(app)
        .patch(`/api/v1/crm/leads/${testLeadId}/status`)
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`)
        .set('X-CSRF-Token', coordinatorCsrfToken)
        .send({
          status: 'unreachable',
          version: 1 // Stale!
        });

      expect(staleRes.status).toBe(409);
      expect(staleRes.body.success).toBe(false);
      expect(staleRes.body.error.code).toBe('LEAD_VERSION_CONFLICT');
      expect(staleRes.body.error.details.current_version).toBe(2);
    });
  });

  describe('General Lead Field Updates (SEC-VAL-10)', () => {
    it('successfully updates staff assignment', async () => {
      const res = await request(app)
        .patch(`/api/v1/crm/leads/${testLeadId}`)
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`)
        .set('X-CSRF-Token', coordinatorCsrfToken)
        .send({
          version: 1,
          assigned_to_user_id: COORDINATOR.id
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.assigned_to_user_id).toBe(COORDINATOR.id);
      expect(res.body.data.version).toBe(2);
    });

    it('strictly prohibits status modification via general PATCH /leads/:id (returns HTTP 422 STATUS_MUTATION_DISALLOWED)', async () => {
      const res = await request(app)
        .patch(`/api/v1/crm/leads/${testLeadId}`)
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`)
        .set('X-CSRF-Token', coordinatorCsrfToken)
        .send({
          version: 1,
          status: 'contacted' // FORBIDDEN!
        });

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('STATUS_MUTATION_DISALLOWED');

      // Lead status must NOT have changed
      const leadRes = await pool.query('SELECT canonical_status FROM leads WHERE id = $1', [testLeadId]);
      expect(leadRes.rows[0].canonical_status).toBe('new');
    });
  });

  describe('Privacy-Preserving Anonymization (Right-to-Erasure)', () => {
    it('rejects clinical coordinator from anonymizing leads with HTTP 403', async () => {
      const res = await request(app)
        .post(`/api/v1/crm/leads/${testLeadId}/anonymize`)
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`)
        .set('X-CSRF-Token', coordinatorCsrfToken)
        .send({ reason: 'Patient requested deletion' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN_ROLE');
    });

    it('allows super_admin to expunge PII while preserving audit history', async () => {
      const res = await request(app)
        .post(`/api/v1/crm/leads/${testLeadId}/anonymize`)
        .set('Cookie', `savelix_session=${superAdminSessionToken}`)
        .set('X-CSRF-Token', superAdminCsrfToken)
        .send({ reason: 'Patient submitted formal written consent withdrawal.' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.is_anonymized).toBe(true);
      expect(res.body.data.message).toContain('permanently expunged');

      // Verify database record has PII expunged
      const leadRes = await pool.query('SELECT * FROM leads WHERE id = $1', [testLeadId]);
      const lead = leadRes.rows[0];
      expect(lead.full_name).toBe('REDACTED');
      expect(lead.phone).toBe('+910000000000');
      expect(lead.email).toBeNull();
      expect(lead.clinical_notes_encrypted).toBeNull();
      expect(lead.is_anonymized).toBe(true);

      // Verify status history contains erasure audit record
      const historyRes = await pool.query(
        'SELECT * FROM lead_status_history WHERE lead_id = $1 ORDER BY created_at ASC',
        [testLeadId]
      );
      const anonymizeRecord = historyRes.rows.find(r => r.reason?.includes('PII permanently expunged per right-to-erasure'));
      expect(anonymizeRecord).toBeDefined();

      // Verify high-priority audit log
      const auditRes = await pool.query(
        "SELECT * FROM audit_logs WHERE action = 'lead.anonymized' AND target_id = $1",
        [testLeadId]
      );
      expect(auditRes.rows.length).toBe(1);
      expect(auditRes.rows[0].actor_id).toBe(SUPER_ADMIN.id);
    });

    it('rejects attempt to re-anonymize an already anonymized lead with HTTP 409', async () => {
      // First anonymization
      await request(app)
        .post(`/api/v1/crm/leads/${testLeadId}/anonymize`)
        .set('Cookie', `savelix_session=${superAdminSessionToken}`)
        .set('X-CSRF-Token', superAdminCsrfToken)
        .send({ reason: 'Initial formal erasure' });

      // Second attempt
      const res = await request(app)
        .post(`/api/v1/crm/leads/${testLeadId}/anonymize`)
        .set('Cookie', `savelix_session=${superAdminSessionToken}`)
        .set('X-CSRF-Token', superAdminCsrfToken)
        .send({ reason: 'Duplicate erasure attempt' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('LEAD_ALREADY_ANONYMIZED');
    });
  });

  describe('Dashboard Metrics & N+1 Single-Query Optimization', () => {
    it('returns aggregated pipeline counts, source breakdown, and trend in a single call', async () => {
      const res = await request(app)
        .get('/api/v1/crm/dashboard/metrics')
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.pipeline).toBeDefined();
      expect(typeof res.body.data.pipeline.new_count).toBe('number');
      expect(typeof res.body.data.pipeline.total_active_leads).toBe('number');
      expect(Array.isArray(res.body.data.source_breakdown)).toBe(true);
      expect(Array.isArray(res.body.data.recent_trend)).toBe(true);
    });

    it('returns real first-party website analytics telemetry', async () => {
      const res = await request(app)
        .get('/api/v1/crm/analytics/website')
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.data.total_inquiries).toBe('number');
      expect(typeof res.body.data.conversion_rate).toBe('number');
      expect(Array.isArray(res.body.data.service_distribution)).toBe(true);
      expect(Array.isArray(res.body.data.utm_sources)).toBe(true);
    });

    it('returns lead details with full UTM marketing attribution', async () => {
      const res = await request(app)
        .get(`/api/v1/crm/leads/${testLeadId}`)
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('utm_source');
      expect(res.body.data).toHaveProperty('utm_medium');
      expect(res.body.data).toHaveProperty('utm_campaign');
      expect(res.body.data).toHaveProperty('referrer');
    });

    it('returns recent security audit logs', async () => {
      // Trigger an audited read action first so at least one audit log entry is guaranteed to exist
      await request(app)
        .get(`/api/v1/crm/leads/${testLeadId}`)
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`);

      const res = await request(app)
        .get('/api/v1/crm/audit-logs?limit=10')
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.logs)).toBe(true);
      expect(res.body.data.logs.length).toBeGreaterThan(0);
    });
  });

  describe('HIGH-06: Ingress Client IP Audit Log Integrity', () => {
    it('records the trusted client IP in audit logs and rejects spoofed X-Forwarded-For prefixes', async () => {
      // Attacker sends spoofed prefix "8.8.8.8", trusted proxy appended real client "203.0.113.195"
      const res = await request(app)
        .get(`/api/v1/crm/leads/${testLeadId}`)
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`)
        .set('X-Forwarded-For', '8.8.8.8, 203.0.113.195');

      expect(res.status).toBe(200);

      // Verify the audit log entry created for lead.view_details
      const auditRes = await pool.query<{ ip_address_hashed: string | null }>(
        `SELECT ip_address_hashed FROM audit_logs 
         WHERE action = 'lead.view_details' AND target_id = $1 
         ORDER BY timestamp DESC LIMIT 1`,
        [testLeadId]
      );

      expect(auditRes.rows.length).toBe(1);
      const recordedHash = auditRes.rows[0].ip_address_hashed;

      // In loopback/1-hop proxy configuration, the resolved client IP is 203.0.113.195
      const expectedRealIpHash = sha256('203.0.113.195');
      const spoofedIpHash = sha256('8.8.8.8');

      expect(recordedHash).toBe(expectedRealIpHash);
      expect(recordedHash).not.toBe(spoofedIpHash);
    });

    it('safely handles malformed X-Forwarded-For headers without crashing or recording invalid data', async () => {
      const res = await request(app)
        .get(`/api/v1/crm/leads/${testLeadId}`)
        .set('Cookie', `savelix_session=${coordinatorSessionToken}`)
        .set('X-Forwarded-For', 'malformed_payload;<script>alert(1)</script>');

      expect(res.status).toBe(200);

      const auditRes = await pool.query<{ ip_address_hashed: string | null }>(
        `SELECT ip_address_hashed FROM audit_logs 
         WHERE action = 'lead.view_details' AND target_id = $1 
         ORDER BY timestamp DESC LIMIT 1`,
        [testLeadId]
      );

      expect(auditRes.rows.length).toBe(1);
      const recordedHash = auditRes.rows[0].ip_address_hashed;

      // Malformed header falls back safely to socket address (127.0.0.1)
      expect(recordedHash).toBe(sha256('127.0.0.1'));
      expect(recordedHash).not.toBe(sha256('malformed_payload;<script>alert(1)</script>'));
    });
  });
});
