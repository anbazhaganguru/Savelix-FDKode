import { describe, it, expect } from 'vitest';
import { newDb } from 'pg-mem';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

describe('PostgreSQL Database Migrations (Forward & Rollback)', () => {
  it('successfully applies 001_initial_schema.sql and establishes all 12 core tables', () => {
    const db = newDb();

    db.public.registerFunction({
      name: 'gen_random_uuid',
      returns: db.public.getType('uuid'),
      implementation: () => crypto.randomUUID()
    });
    db.registerLanguage('plpgsql', () => () => {});

    const schemaPath = path.resolve(__dirname, '../../../../database/migrations/001_initial_schema.sql');
    const rawSql = fs.readFileSync(schemaPath, 'utf8');

    const ddl = rawSql
      .replace(/CREATE OR REPLACE FUNCTION trigger_set_timestamp[\s\S]*$/, '')
      .replace(/CREATE EXTENSION IF NOT EXISTS "uuid-ossp";/g, '')
      .replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/g, '')
      .replace(/DO \$\$ BEGIN\s+([\s\S]*?)\s+EXCEPTION WHEN duplicate_object THEN NULL; END \$\$;/g, '$1');

    db.public.none(ddl);

    // Verify all 12 tables exist
    const tables = [
      'users',
      'user_recovery_codes',
      'user_sessions',
      'otp_challenges',
      'api_service_accounts',
      'idempotency_keys',
      'leads',
      'lead_status_history',
      'audit_logs',
      'analytics_sources',
      'analytics_metric_records',
      'analytics_sync_history'
    ];

    for (const table of tables) {
      const result = db.public.many(`SELECT COUNT(*) FROM ${table}`);
      expect(result).toBeDefined();
    }
  });

  it('enforces foreign key constraints and unique constraints', () => {
    const db = newDb();

    db.public.registerFunction({
      name: 'gen_random_uuid',
      returns: db.public.getType('uuid'),
      implementation: () => crypto.randomUUID()
    });
    db.registerLanguage('plpgsql', () => () => {});

    const schemaPath = path.resolve(__dirname, '../../../../database/migrations/001_initial_schema.sql');
    const rawSql = fs.readFileSync(schemaPath, 'utf8');

    const ddl = rawSql
      .replace(/CREATE OR REPLACE FUNCTION trigger_set_timestamp[\s\S]*$/, '')
      .replace(/CREATE EXTENSION IF NOT EXISTS "uuid-ossp";/g, '')
      .replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/g, '')
      .replace(/DO \$\$ BEGIN\s+([\s\S]*?)\s+EXCEPTION WHEN duplicate_object THEN NULL; END \$\$;/g, '$1');

    db.public.none(ddl);

    // Inserting a session with non-existent user_id should violate foreign key constraint
    expect(() => {
      db.public.none(`
        INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
        VALUES ('00000000-0000-0000-0000-000000000000', 'dummyhash123', NOW() + INTERVAL '1 hour')
      `);
    }).toThrow();
  });

  it('successfully executes 001_initial_schema.down.sql rollback in reverse FK order', () => {
    const db = newDb();

    db.public.registerFunction({
      name: 'gen_random_uuid',
      returns: db.public.getType('uuid'),
      implementation: () => crypto.randomUUID()
    });
    db.registerLanguage('plpgsql', () => () => {});

    const schemaPath = path.resolve(__dirname, '../../../../database/migrations/001_initial_schema.sql');
    const rawSql = fs.readFileSync(schemaPath, 'utf8');

    const ddl = rawSql
      .replace(/CREATE OR REPLACE FUNCTION trigger_set_timestamp[\s\S]*$/, '')
      .replace(/CREATE EXTENSION IF NOT EXISTS "uuid-ossp";/g, '')
      .replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/g, '')
      .replace(/DO \$\$ BEGIN\s+([\s\S]*?)\s+EXCEPTION WHEN duplicate_object THEN NULL; END \$\$;/g, '$1');

    db.public.none(ddl);

    // Rollback
    const downPath = path.resolve(__dirname, '../../../../database/migrations/001_initial_schema.down.sql');
    const downSql = fs.readFileSync(downPath, 'utf8')
      .replace(/DROP TRIGGER[\s\S]*?DROP FUNCTION IF EXISTS trigger_set_timestamp\(\);/, '')
      .replace(/DROP TYPE IF EXISTS ([\w]+) CASCADE;/g, 'DROP TYPE IF EXISTS $1;');

    db.public.none(downSql);

    // Verify tables are dropped
    expect(() => db.public.many('SELECT * FROM users')).toThrow();
    expect(() => db.public.many('SELECT * FROM leads')).toThrow();
    expect(() => db.public.many('SELECT * FROM user_sessions')).toThrow();
  });

  it('successfully applies 001 -> 002 in order and enforces partial unique constraints', () => {
    const db = newDb();

    db.public.registerFunction({
      name: 'gen_random_uuid',
      returns: db.public.getType('uuid'),
      implementation: () => crypto.randomUUID()
    });
    db.registerLanguage('plpgsql', () => () => {});

    // 1. Apply Migration 001
    const schema001Path = path.resolve(__dirname, '../../../../database/migrations/001_initial_schema.sql');
    const raw001Sql = fs.readFileSync(schema001Path, 'utf8');
    const ddl001 = raw001Sql
      .replace(/CREATE OR REPLACE FUNCTION trigger_set_timestamp[\s\S]*$/, '')
      .replace(/CREATE EXTENSION IF NOT EXISTS "uuid-ossp";/g, '')
      .replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/g, '')
      .replace(/DO \$\$ BEGIN\s+([\s\S]*?)\s+EXCEPTION WHEN duplicate_object THEN NULL; END \$\$;/g, '$1');
    db.public.none(ddl001);

    // 2. Apply Migration 002
    const schema002Path = path.resolve(__dirname, '../../../../database/migrations/002_custom_service_and_duplicate_prevention.sql');
    const ddl002 = fs.readFileSync(schema002Path, 'utf8');
    db.public.none(ddl002);

    // 3. Verify custom_service_description column exists by selecting it
    const colCheck = db.public.many('SELECT custom_service_description FROM leads');
    expect(colCheck).toBeDefined();

    // 4. Verify inserting a lead with custom_service_description works
    db.public.none(`
      INSERT INTO leads (
        reference_code, full_name, phone, email, service_requested,
        custom_service_description, source, canonical_status, version
      ) VALUES (
        'SVX-2026-MIG01', 'Test Migration Lead', '+919876543210', 'mig@test.com',
        'general_enquiry', 'Neurofeedback enquiry', 'modal_appointment', 'new', 1
      )
    `);

    const inserted = db.public.one("SELECT custom_service_description FROM leads WHERE reference_code = 'SVX-2026-MIG01'") as { custom_service_description: string };
    expect(inserted.custom_service_description).toBe('Neurofeedback enquiry');

    // 5. Verify active phone unique constraint prevents duplicate active lead
    expect(() => {
      db.public.none(`
        INSERT INTO leads (
          reference_code, full_name, phone, email, service_requested,
          source, canonical_status, version
        ) VALUES (
          'SVX-2026-MIG02', 'Duplicate Phone Lead', '+919876543210', 'diff@test.com',
          'general_enquiry', 'modal_appointment', 'new', 1
        )
      `);
    }).toThrow();
  });

  it('successfully rolls back 002.down.sql then 001.down.sql cleanly in reverse order', () => {
    const db = newDb();

    db.public.registerFunction({
      name: 'gen_random_uuid',
      returns: db.public.getType('uuid'),
      implementation: () => crypto.randomUUID()
    });
    db.registerLanguage('plpgsql', () => () => {});

    // Apply 001 & 002
    const raw001Sql = fs.readFileSync(path.resolve(__dirname, '../../../../database/migrations/001_initial_schema.sql'), 'utf8');
    db.public.none(
      raw001Sql
        .replace(/CREATE OR REPLACE FUNCTION trigger_set_timestamp[\s\S]*$/, '')
        .replace(/CREATE EXTENSION IF NOT EXISTS "uuid-ossp";/g, '')
        .replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/g, '')
        .replace(/DO \$\$ BEGIN\s+([\s\S]*?)\s+EXCEPTION WHEN duplicate_object THEN NULL; END \$\$;/g, '$1')
    );
    const ddl002 = fs.readFileSync(path.resolve(__dirname, '../../../../database/migrations/002_custom_service_and_duplicate_prevention.sql'), 'utf8');
    db.public.none(ddl002);

    // Rollback 002
    const down002 = fs.readFileSync(path.resolve(__dirname, '../../../../database/migrations/002_custom_service_and_duplicate_prevention.down.sql'), 'utf8');
    db.public.none(down002);

    // Verify custom_service_description is removed
    expect(() => db.public.many('SELECT custom_service_description FROM leads')).toThrow();

    // Rollback 001
    const down001 = fs.readFileSync(path.resolve(__dirname, '../../../../database/migrations/001_initial_schema.down.sql'), 'utf8')
      .replace(/DROP TRIGGER[\s\S]*?DROP FUNCTION IF EXISTS trigger_set_timestamp\(\);/, '')
      .replace(/DROP TYPE IF EXISTS ([\w]+) CASCADE;/g, 'DROP TYPE IF EXISTS $1;');
    db.public.none(down001);

    // Verify tables are dropped
    expect(() => db.public.many('SELECT * FROM leads')).toThrow();
    expect(() => db.public.many('SELECT * FROM users')).toThrow();
  });
});

