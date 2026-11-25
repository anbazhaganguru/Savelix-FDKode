import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type pg from 'pg';
import { createTestDb, tearDownTestDb } from '../helpers/testDb.js';
import { LeadService } from '../../src/services/LeadService.js';
import { AuditService } from '../../src/services/AuditService.js';
import { AuthService } from '../../src/services/AuthService.js';
import { generateReferenceCode } from '../../src/utils/referenceCode.js';

describe('Strict Database Query Optimization & ZERO N+1 Regression Suite', () => {
  let pool: pg.Pool;
  let queryCount = 0;
  let executedQueries: string[] = [];

  const attachQueryInterceptor = () => {
    queryCount = 0;
    executedQueries = [];
    const origQuery = pool.query.bind(pool);
    pool.query = (async (...args: unknown[]) => {
      queryCount++;
      const text = typeof args[0] === 'string' ? args[0] : (args[0] as { text?: string })?.text || '';
      executedQueries.push(text.trim());
      return (origQuery as (...a: unknown[]) => Promise<unknown>)(...args);
    }) as typeof pool.query;
  };

  const resetQueryCount = () => {
    queryCount = 0;
    executedQueries = [];
  };

  const isReadStatement = (sql: string) => {
    const s = sql.trim().toUpperCase();
    return s.startsWith('SELECT') || s.startsWith('WITH');
  };

  const getReadQueryCount = () => {
    return executedQueries.filter(isReadStatement).length;
  };

  const seedLeads = async (count: number) => {
    for (let i = 0; i < count; i++) {
      const statuses = ['new', 'contacted', 'follow_up', 'converted', 'rejected'];
      const status = statuses[i % statuses.length];
      const services = ['psychiatric_care', 'psychological_counselling', 'psychiatric_rehabilitation'];
      const service = services[i % services.length];
      const sources = ['google', 'facebook', 'direct', 'referral'];
      const source = sources[i % sources.length];
      const createdAt = new Date(Date.now() - i * 3600 * 1000);

      await pool.query(
        `INSERT INTO leads (
          id, reference_code, full_name, phone, email, service_requested,
          source, canonical_status, utm_source, utm_campaign, version, created_at, updated_at
        ) VALUES (
          gen_random_uuid(), $1, $2, $3, $4, $5, 'modal_appointment', $6, $7, $8, 1,
          $9, CURRENT_TIMESTAMP
        )`,
        [
          `SVX-2026-N1-${i.toString().padStart(3, '0')}`,
          `Test Patient ${i}`,
          `+9198765${i.toString().padStart(5, '0')}`,
          `patient${i}@example.com`,
          service,
          status,
          source,
          `campaign_${i % 3}`,
          createdAt
        ]
      );
    }
  };

  const seedAuditLogs = async (count: number) => {
    for (let i = 0; i < count; i++) {
      const ts = new Date(Date.now() - i * 60 * 1000);
      await pool.query(
        `INSERT INTO audit_logs (
          id, actor_type, actor_id, action, target_type, target_id, outcome, timestamp
        ) VALUES (
          gen_random_uuid(), 'admin_user', 'admin_1', $1, 'lead', $2, 'SUCCESS',
          $3
        )`,
        [`lead.action_${i}`, `lead_${i}`, ts]
      );
    }
  };

  const seedUserSessions = async (userId: string, count: number) => {
    // Ensure user exists
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
       VALUES ($1, 'testuser@savelixclinic.com', 'hash', 'Test User', '+919999999999', 'admin', TRUE)
       ON CONFLICT (id) DO NOTHING`,
      [userId]
    );

    for (let i = 0; i < count; i++) {
      const createdAt = new Date(Date.now() - i * 3600 * 1000);
      const lastAccessedAt = new Date(Date.now() - i * 600 * 1000);
      await pool.query(
        `INSERT INTO user_sessions (
          id, user_id, session_token_hash, ip_address, user_agent, expires_at, created_at, last_accessed_at
        ) VALUES (
          gen_random_uuid(), $1, $2, '127.0.0.1', 'Vitest-Agent',
          CURRENT_TIMESTAMP + INTERVAL '8 hours',
          $3,
          $4
        )`,
        [userId, `hash_${i}_${Date.now()}`, createdAt, lastAccessedAt]
      );
    }
  };

  const seedStatusHistory = async (leadId: string, count: number) => {
    for (let i = 0; i < count; i++) {
      const ts = new Date(Date.now() - i * 60 * 1000);
      await pool.query(
        `INSERT INTO lead_status_history (
          id, lead_id, from_status, to_status, actor_type, actor_id, reason, created_at
        ) VALUES (
          gen_random_uuid(), $1, 'new', 'contacted', 'admin_user', 'admin_1', $2,
          $3
        )`,
        [leadId, `Follow up note ${i}`, ts]
      );
    }
  };

  beforeEach(() => {
    const testDb = createTestDb();
    pool = testDb.pool;
    attachQueryInterceptor();
  });

  afterEach(async () => {
    await tearDownTestDb();
  });

  // 1. Dashboard Metrics
  it('Dashboard Metrics: executes exactly 1 SQL statement across 1, 10, and 50 records', async () => {
    for (const recordCount of [1, 10, 50]) {
      // Clean and reseed
      await pool.query('DELETE FROM leads');
      await seedLeads(recordCount);

      resetQueryCount();

      const metrics = await LeadService.getDashboardMetrics();

      expect(queryCount).toBe(1);
      expect(metrics.pipeline.total_active_leads).toBe(recordCount);
      expect(Array.isArray(metrics.source_breakdown)).toBe(true);
      expect(Array.isArray(metrics.recent_trend)).toBe(true);
    }
  });

  // 2. Lead Listing
  it('Lead Listing: executes exactly 1 SQL statement across 1, 10, and 50 records', async () => {
    for (const recordCount of [1, 10, 50]) {
      await pool.query('DELETE FROM leads');
      await seedLeads(recordCount);

      resetQueryCount();

      const result = await LeadService.listLeads({ page: 1, limit: 10 });

      expect(queryCount).toBe(1);
      expect(result.total).toBe(recordCount);
      expect(result.leads.length).toBe(Math.min(10, recordCount));
    }
  });

  // 3. Lead Details
  it('Lead Details: executes exactly 1 SQL statement across 1, 10, and 50 records', async () => {
    for (const recordCount of [1, 10, 50]) {
      await pool.query('DELETE FROM leads');
      await seedLeads(recordCount);

      const firstLeadRes = await pool.query<{ id: string }>('SELECT id FROM leads LIMIT 1');
      const targetId = firstLeadRes.rows[0].id;

      resetQueryCount();

      const lead = await LeadService.getLeadById(targetId, { id: 'admin_test', role: 'super_admin' });

      // Read query to fetch lead is exactly 1 statement; write operation is separate audit insert
      expect(getReadQueryCount()).toBe(1);
      expect(lead.id).toBe(targetId);
    }
  });

  // 4. Follow-up History
  it('Follow-up History: executes exactly 1 SQL statement across 1, 10, and 50 records', async () => {
    for (const recordCount of [1, 10, 50]) {
      await pool.query('DELETE FROM lead_status_history');
      await pool.query('DELETE FROM leads');
      await seedLeads(1);

      const firstLeadRes = await pool.query<{ id: string }>('SELECT id FROM leads LIMIT 1');
      const targetId = firstLeadRes.rows[0].id;
      await seedStatusHistory(targetId, recordCount);

      resetQueryCount();

      const history = await LeadService.getLeadHistory(targetId);

      expect(queryCount).toBe(1);
      expect(history.length).toBe(recordCount);
    }
  });

  // 5. Status History
  it('Status History: executes exactly 1 SQL statement across 1, 10, and 50 records', async () => {
    for (const recordCount of [1, 10, 50]) {
      await pool.query('DELETE FROM lead_status_history');
      await pool.query('DELETE FROM leads');
      await seedLeads(1);

      const firstLeadRes = await pool.query<{ id: string }>('SELECT id FROM leads LIMIT 1');
      const targetId = firstLeadRes.rows[0].id;
      await seedStatusHistory(targetId, recordCount);

      resetQueryCount();

      const history = await LeadService.getLeadHistory(targetId);

      expect(queryCount).toBe(1);
      expect(history.length).toBe(recordCount);
    }
  });

  // 6. Website Analytics Aggregations
  it('Website Analytics: executes exactly 1 SQL statement across 1, 10, and 50 records', async () => {
    for (const recordCount of [1, 10, 50]) {
      await pool.query('DELETE FROM leads');
      await seedLeads(recordCount);

      resetQueryCount();

      const analytics = await LeadService.getWebsiteAnalytics();

      expect(queryCount).toBe(1);
      expect(analytics.total_inquiries).toBe(recordCount);
      expect(Array.isArray(analytics.service_distribution)).toBe(true);
      expect(Array.isArray(analytics.utm_sources)).toBe(true);
      expect(Array.isArray(analytics.utm_campaigns)).toBe(true);
      expect(Array.isArray(analytics.daily_volume)).toBe(true);
    }
  });

  // 7. Admin Audit Activity Pagination
  it('Admin Audit Activity: executes exactly 1 SQL statement across 1, 10, and 50 records', async () => {
    for (const recordCount of [1, 10, 50]) {
      await pool.query('DELETE FROM audit_logs');
      await seedAuditLogs(recordCount);

      resetQueryCount();

      const result = await AuditService.getAuditLogs({ limit: 10, offset: 0 });

      expect(queryCount).toBe(1);
      expect(result.total).toBe(recordCount);
      expect(result.logs.length).toBe(Math.min(10, recordCount));
      expect(result.has_more).toBe(recordCount > 10);
    }
  });

  // 8. Admin Session Listing
  it('Admin Session Listing: executes exactly 1 SQL statement across 1, 10, and 50 records', async () => {
    const testUserId = '00000000-0000-0000-0000-000000000001';

    for (const recordCount of [1, 10, 50]) {
      await pool.query('DELETE FROM user_sessions');
      await seedUserSessions(testUserId, recordCount);

      resetQueryCount();

      const sessions = await AuthService.getUserSessions(testUserId);

      expect(queryCount).toBe(1);
      expect(sessions.length).toBe(recordCount);
    }
  });
});
