import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createTestDb, tearDownTestDb } from '../helpers/testDb.js';
import { LeadService } from '../../src/services/LeadService.js';
import { publicLeadLimiter } from '../../src/routes/publicRoutes.js';
import { getConfig } from '../../src/config/env.js';
import { hashPassword } from '../../src/crypto/password.js';
import { generateSecureToken, generateCsrfToken, sha256 } from '../../src/crypto/tokens.js';
import type pg from 'pg';

describe('Lead Source Attribution & Entry Point Pipeline (Integration)', () => {
  let pool: pg.Pool;
  const app = createApp();

  const COORDINATOR = {
    id: '8c9f0a12-34b5-4c6d-8e8f-9a012b3c4d5e',
    email: 'coordinator@savelixclinic.com',
    role: 'clinical_coordinator'
  };

  let sessionToken: string;
  let csrfToken: string;

  beforeEach(async () => {
    publicLeadLimiter.reset();
    const testDb = createTestDb();
    pool = testDb.pool;

    const dummyHash = await hashPassword('CoordinatorPass123!');
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
       VALUES ($1, $2, $3, 'Jane Coordinator', '+919876543211', 'clinical_coordinator', TRUE)`,
      [COORDINATOR.id, COORDINATOR.email, dummyHash]
    );

    sessionToken = generateSecureToken(32);
    csrfToken = generateCsrfToken(sessionToken, getConfig().CSRF_SECRET);
    await pool.query(
      `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
       VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '8 hours')`,
      [COORDINATOR.id, sha256(sessionToken)]
    );
  });

  afterEach(async () => {
    await tearDownTestDb();
  });

  // =========================================================================
  // Suite 1: normalizeLeadAttribution Unit Logic
  // =========================================================================
  describe('normalizeLeadAttribution logic', () => {
    it('prioritizes utm_source over referrer domain', () => {
      const res = LeadService.normalizeLeadAttribution({
        utm_source: 'google',
        referrer: 'https://l.instagram.com/',
        entry_point: 'booking_modal'
      });
      expect(res.source).toBe('google');
      expect(res.entry_point).toBe('booking_modal');
    });

    it('normalizes case-insensitivity and trims whitespace', () => {
      const res = LeadService.normalizeLeadAttribution({
        utm_source: '   INSTAGRAM   '
      });
      expect(res.source).toBe('instagram');
    });

    it('normalizes common marketing aliases', () => {
      expect(LeadService.normalizeLeadAttribution({ utm_source: 'ig' }).source).toBe('instagram');
      expect(LeadService.normalizeLeadAttribution({ utm_source: 'fb' }).source).toBe('facebook');
      expect(LeadService.normalizeLeadAttribution({ utm_source: 'wa' }).source).toBe('whatsapp');
      expect(LeadService.normalizeLeadAttribution({ utm_source: 'adwords' }).source).toBe('google');
      expect(LeadService.normalizeLeadAttribution({ utm_source: 'ref' }).source).toBe('referral');
    });

    it('infers source from referrer when utm_source is absent', () => {
      expect(LeadService.normalizeLeadAttribution({ referrer: 'https://l.instagram.com/' }).source).toBe('instagram');
      expect(LeadService.normalizeLeadAttribution({ referrer: 'https://m.facebook.com/' }).source).toBe('facebook');
      expect(LeadService.normalizeLeadAttribution({ referrer: 'https://web.whatsapp.com/' }).source).toBe('whatsapp');
      expect(LeadService.normalizeLeadAttribution({ referrer: 'https://www.google.co.in/search?q=savelix' }).source).toBe('google');
      expect(LeadService.normalizeLeadAttribution({ referrer: 'https://external-health-portal.org/directory' }).source).toBe('referral');
    });

    it('classifies untagged traffic with no referrer as direct', () => {
      expect(LeadService.normalizeLeadAttribution({}).source).toBe('direct');
      expect(LeadService.normalizeLeadAttribution({ utm_source: '' }).source).toBe('direct');
    });

    it('maps legacy sources for backward compatibility', () => {
      expect(LeadService.normalizeLeadAttribution({ rawSource: 'modal_appointment' }).source).toBe('website');
      expect(LeadService.normalizeLeadAttribution({ rawSource: 'contact_page' }).source).toBe('website');
    });

    it('normalizes unrecognized entry points to other', () => {
      expect(LeadService.normalizeLeadAttribution({ entry_point: 'unknown_flyer' }).entry_point).toBe('other');
      expect(LeadService.normalizeLeadAttribution({ entry_point: 'contact_page' }).entry_point).toBe('contact_page');
      expect(LeadService.normalizeLeadAttribution({ entry_point: 'website_form' }).entry_point).toBe('website_form');
      expect(LeadService.normalizeLeadAttribution({ entry_point: 'booking_modal' }).entry_point).toBe('booking_modal');
    });
  });

  // =========================================================================
  // Suite 2: Public Ingestion Endpoints (POST /api/v1/public/leads)
  // =========================================================================
  describe('Public Lead Ingestion Attribution', () => {
    it('persists normalized Instagram attribution and booking_modal entry point', async () => {
      const payload = {
        full_name: 'Priya Raman',
        phone: '+919876543220',
        service_requested: 'psychological_counselling',
        source: 'instagram',
        entry_point: 'booking_modal',
        utm_source: 'instagram',
        utm_medium: 'story_ad',
        utm_campaign: 'mindfulness_2026'
      };

      const res = await request(app)
        .post('/api/v1/public/leads')
        .send(payload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);

      const dbRow = (await pool.query('SELECT source, entry_point, utm_source, utm_medium, utm_campaign FROM leads WHERE reference_code = $1', [
        res.body.data.reference_code
      ])).rows[0];

      expect(dbRow.source).toBe('instagram');
      expect(dbRow.entry_point).toBe('booking_modal');
      expect(dbRow.utm_source).toBe('instagram');
      expect(dbRow.utm_medium).toBe('story_ad');
      expect(dbRow.utm_campaign).toBe('mindfulness_2026');
    });

    it('persists Contact Page entry point and infers Google source from search referrer', async () => {
      const payload = {
        full_name: 'Karthik Raja',
        phone: '+919876543221',
        service_requested: 'psychiatric_care',
        entry_point: 'contact_page',
        referrer: 'https://www.google.co.in/search?q=savelix+clinic'
      };

      const res = await request(app)
        .post('/api/v1/public/leads')
        .send(payload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);

      const dbRow = (await pool.query('SELECT source, entry_point FROM leads WHERE reference_code = $1', [
        res.body.data.reference_code
      ])).rows[0];

      expect(dbRow.source).toBe('google');
      expect(dbRow.entry_point).toBe('contact_page');
    });

    it('safely handles legacy submission without source or entry_point', async () => {
      const payload = {
        full_name: 'Legacy Patient',
        phone: '+919876543222',
        service_requested: 'general_enquiry'
      };

      const res = await request(app)
        .post('/api/v1/public/leads')
        .send(payload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);

      const dbRow = (await pool.query('SELECT source, entry_point FROM leads WHERE reference_code = $1', [
        res.body.data.reference_code
      ])).rows[0];

      expect(dbRow.source).toBe('direct');
      expect(dbRow.entry_point).toBe('booking_modal');
    });

    it('sanitizes excess-length UTMs (>100 chars) without database error', async () => {
      const longCampaign = 'campaign_'.repeat(13); // 117 chars, >100 and <=150 chars
      const payload = {
        full_name: 'Sanitized Patient',
        phone: '+919876543223',
        service_requested: 'psychiatric_care',
        utm_source: 'google',
        utm_campaign: longCampaign
      };

      const res = await request(app)
        .post('/api/v1/public/leads')
        .send(payload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);

      const dbRow = (await pool.query('SELECT utm_campaign FROM leads WHERE reference_code = $1', [
        res.body.data.reference_code
      ])).rows[0];

      expect(dbRow.utm_campaign.length).toBe(117);
      expect(dbRow.utm_campaign.length).toBeLessThanOrEqual(150);
    });
  });

  // =========================================================================
  // Suite 3: CRM Dashboard Metrics Endpoint (GET /api/v1/crm/dashboard/metrics)
  // =========================================================================
  describe('CRM Dashboard Metrics with Multi-Channel Attribution', () => {
    beforeEach(async () => {
      // Seed 4 leads across various sources and entry points
      await pool.query(`
        INSERT INTO leads (id, reference_code, full_name, phone, service_requested, source, entry_point, canonical_status, version, created_at, updated_at)
        VALUES
          (gen_random_uuid(), 'SVX-2026-M001', 'Patient One', '+919876500001', 'psychiatric_care', 'instagram', 'booking_modal', 'new', 1, CURRENT_TIMESTAMP - INTERVAL '2 days', CURRENT_TIMESTAMP),
          (gen_random_uuid(), 'SVX-2026-M002', 'Patient Two', '+919876500002', 'psychological_counselling', 'google', 'contact_page', 'follow_up', 1, CURRENT_TIMESTAMP - INTERVAL '1 day', CURRENT_TIMESTAMP),
          (gen_random_uuid(), 'SVX-2026-M003', 'Patient Three', '+919876500003', 'psychiatric_care', 'facebook', 'booking_modal', 'converted', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
          (gen_random_uuid(), 'SVX-2026-M004', 'Patient Four', '+919876500004', 'general_enquiry', 'direct', 'website_form', 'new', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `);
    });

    it('returns source_breakdown, entry_point_breakdown, and percentage distributions', async () => {
      const res = await request(app)
        .get('/api/v1/crm/dashboard/metrics')
        .set('Cookie', `savelix_session=${sessionToken}`)
        .set('x-csrf-token', csrfToken);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const data = res.body.data;

      // Pipeline counts
      expect(data.pipeline.total_active_leads).toBe(4);
      expect(data.pipeline.new_count).toBe(2);
      expect(data.pipeline.follow_up_count).toBe(1);
      expect(data.pipeline.converted_count).toBe(1);

      // Source breakdown
      expect(Array.isArray(data.source_breakdown)).toBe(true);
      expect(data.source_breakdown.length).toBe(4);
      const instagramSource = data.source_breakdown.find((s: { source: string }) => s.source === 'instagram');
      expect(instagramSource).toBeDefined();
      expect(instagramSource.count).toBe(1);
      expect(instagramSource.percentage).toBe(25);

      // Entry point breakdown
      expect(Array.isArray(data.entry_point_breakdown)).toBe(true);
      const modalEntryPoint = data.entry_point_breakdown.find((e: { entry_point: string }) => e.entry_point === 'booking_modal');
      expect(modalEntryPoint).toBeDefined();
      expect(modalEntryPoint.count).toBe(2);
      expect(modalEntryPoint.percentage).toBe(50);

      // Trend data
      expect(Array.isArray(data.recent_trend)).toBe(true);
      expect(data.total_in_period).toBe(4);
    });

    it('filters metrics by days parameter (e.g. ?days=1)', async () => {
      const res = await request(app)
        .get('/api/v1/crm/dashboard/metrics?days=1')
        .set('Cookie', `savelix_session=${sessionToken}`)
        .set('x-csrf-token', csrfToken);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      // Only Patient Three and Patient Four were created today
      expect(res.body.data.total_in_period).toBe(2);
    });

    it('executes getDashboardMetrics in strictly 1 SQL query', async () => {
      let queryCount = 0;
      const origQuery = pool.query.bind(pool);
      pool.query = (async (...args: unknown[]) => {
        queryCount++;
        return (origQuery as (...a: unknown[]) => Promise<unknown>)(...args);
      }) as typeof pool.query;

      const metrics = await LeadService.getDashboardMetrics();
      expect(queryCount).toBe(1);
      expect(metrics.pipeline.total_active_leads).toBe(4);
    });
  });
});
