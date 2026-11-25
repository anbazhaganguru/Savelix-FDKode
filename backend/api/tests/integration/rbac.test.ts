import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import { requireAuth, requireRole } from '../../src/middleware/authMiddleware.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { createTestDb, tearDownTestDb } from '../helpers/testDb.js';
import { sha256 } from '../../src/crypto/tokens.js';
import type pg from 'pg';

describe('Server-Side Role-Based Access Control (RBAC)', () => {
  let pool: pg.Pool;

  // Setup isolated test app with role-protected test endpoints
  const rbacApp = express();
  rbacApp.use(cookieParser());
  rbacApp.use(express.json());

  rbacApp.get('/test/super-admin-only', requireAuth, requireRole('super_admin'), (_req, res) => {
    res.status(200).json({ success: true, message: 'Super admin access granted' });
  });

  rbacApp.get('/test/clinical-staff', requireAuth, requireRole('super_admin', 'clinical_coordinator'), (_req, res) => {
    res.status(200).json({ success: true, message: 'Clinical staff access granted' });
  });

  rbacApp.use(errorHandler);

  const SUPER_ADMIN_USER = {
    id: '11111111-1111-1111-1111-111111111111',
    email: 'director@savelixclinic.com',
    role: 'super_admin'
  };

  const COORDINATOR_USER = {
    id: '22222222-2222-2222-2222-222222222222',
    email: 'coordinator@savelixclinic.com',
    role: 'clinical_coordinator'
  };

  beforeEach(async () => {
    const testDb = createTestDb();
    pool = testDb.pool;

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
       VALUES 
       ($1, $2, 'hash1', 'Dr. Director', '+919876543210', $3, TRUE),
       ($4, $5, 'hash2', 'Nurse Coordinator', '+919876543211', $6, TRUE)`,
      [
        SUPER_ADMIN_USER.id,
        SUPER_ADMIN_USER.email,
        SUPER_ADMIN_USER.role,
        COORDINATOR_USER.id,
        COORDINATOR_USER.email,
        COORDINATOR_USER.role
      ]
    );
  });

  afterEach(async () => {
    await tearDownTestDb();
  });

  it('permits super_admin to access super-admin-only protected routes', async () => {
    const sessionToken = 'sess_superadmin_token_123';
    await pool.query(
      `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
      [SUPER_ADMIN_USER.id, sha256(sessionToken)]
    );

    const res = await request(rbacApp)
      .get('/test/super-admin-only')
      .set('Cookie', [`savelix_session=${sessionToken}`]);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toContain('Super admin access granted');
  });

  it('strictly rejects clinical_coordinator from super-admin-only routes with HTTP 403', async () => {
    const sessionToken = 'sess_coordinator_token_456';
    await pool.query(
      `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
      [COORDINATOR_USER.id, sha256(sessionToken)]
    );

    const res = await request(rbacApp)
      .get('/test/super-admin-only')
      .set('Cookie', [`savelix_session=${sessionToken}`]);

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('FORBIDDEN_ROLE');
    expect(res.body.error.message).toContain('Insufficient permissions');
  });

  it('permits clinical_coordinator on multi-role clinical endpoint', async () => {
    const sessionToken = 'sess_coordinator_token_789';
    await pool.query(
      `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
      [COORDINATOR_USER.id, sha256(sessionToken)]
    );

    const res = await request(rbacApp)
      .get('/test/clinical-staff')
      .set('Cookie', [`savelix_session=${sessionToken}`]);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('strictly rejects unauthenticated requests with HTTP 401', async () => {
    const res = await request(rbacApp).get('/test/super-admin-only');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_MISSING');
  });
});

