import { newDb, DataType, type IMemoryDb } from 'pg-mem';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import crypto from 'node:crypto';
import { getConfig } from '../../src/config/env.js';
import { setPoolForTesting, closePool, getPool } from '../../src/db/pool.js';

const { Pool } = pg;
export const ALLOWED_REAL_PG_TEST_DB = 'savelix_crm_auth_test';

export function isRealPgTestMode(): boolean {
  const target = process.env.SAVELIX_REAL_PG_DB;
  if (!target) {
    return false;
  }
  if (target !== ALLOWED_REAL_PG_TEST_DB) {
    throw new Error(
      `SAFETY ABORT: SAVELIX_REAL_PG_DB must be '${ALLOWED_REAL_PG_TEST_DB}', got '${target}'.`
    );
  }
  return true;
}

function assertRealPgConnectionUrl(connectionString: string): void {
  const parsed = new URL(connectionString.replace(/^postgres(ql)?:\/\//, 'http://'));
  const dbName = parsed.pathname.replace(/^\//, '');
  if (dbName !== ALLOWED_REAL_PG_TEST_DB) {
    throw new Error(
      `SAFETY ABORT: Refusing real PostgreSQL test connection to '${dbName}'. Only '${ALLOWED_REAL_PG_TEST_DB}' is permitted.`
    );
  }
}

export async function assertAndCleanRealPgTestDb(pool: pg.Pool): Promise<void> {
  if (!isRealPgTestMode()) {
    return;
  }
  const dbCheck = await pool.query<{ current_database: string }>('SELECT current_database()');
  const currentDb = dbCheck.rows[0]?.current_database;
  if (currentDb !== ALLOWED_REAL_PG_TEST_DB) {
    throw new Error(
      `SAFETY ABORT: Expected PostgreSQL current_database() === '${ALLOWED_REAL_PG_TEST_DB}', got '${currentDb}'.`
    );
  }
  await pool.query(
    `TRUNCATE TABLE
       user_sessions,
       otp_challenges,
       user_recovery_codes,
       audit_logs,
       lead_status_history,
       leads,
       idempotency_keys,
       api_service_accounts,
       analytics_metric_records,
       analytics_csv_imports,
       analytics_sync_history,
       users
     RESTART IDENTITY CASCADE`
  );
}

export function createTestDb(options?: { skipMigration004?: boolean }): { db: IMemoryDb; pool: pg.Pool } {
  if (isRealPgTestMode()) {
    const config = getConfig();
    assertRealPgConnectionUrl(config.DATABASE_URL);
    const pool = new Pool({
      connectionString: config.DATABASE_URL,
      min: 1,
      max: 5,
      connectionTimeoutMillis: 5000
    });
    setPoolForTesting(pool);
    return { db: undefined as unknown as IMemoryDb, pool };
  }

  const db = newDb();

  // Register gen_random_uuid
  db.public.registerFunction({
    name: 'gen_random_uuid',
    impure: true,
    returns: db.public.getType('uuid'),
    implementation: () => crypto.randomUUID()
  });

  // Register pg_advisory_xact_lock stub for in-memory pg-mem test harness
  db.public.registerFunction({
    name: 'pg_advisory_xact_lock',
    args: [DataType.bigint],
    returns: DataType.null,
    implementation: () => null
  });

  // Register plpgsql
  db.registerLanguage('plpgsql', () => () => {});

  const schemaPath = path.resolve(__dirname, '../../../../database/migrations/001_initial_schema.sql');
  const rawSql = fs.readFileSync(schemaPath, 'utf8');

  // Prepare DDL for pg-mem execution
  const ddl = rawSql
    .replace(/CREATE OR REPLACE FUNCTION trigger_set_timestamp[\s\S]*$/, '')
    .replace(/CREATE EXTENSION IF NOT EXISTS "uuid-ossp";/g, '')
    .replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/g, '')
    .replace(/DO \$\$ BEGIN\s+([\s\S]*?)\s+EXCEPTION WHEN duplicate_object THEN NULL; END \$\$;/g, '$1');

  db.public.none(ddl);

  // Apply Migration 002 (custom_service_description and duplicate prevention)
  const mig002Path = path.resolve(__dirname, '../../../../database/migrations/002_custom_service_and_duplicate_prevention.sql');
  if (fs.existsSync(mig002Path)) {
    const rawSql002 = fs.readFileSync(mig002Path, 'utf8');
    db.public.none(rawSql002);
  }

  // Apply Migration 003 (lead_source_and_entry_point_tracking)
  const mig003Path = path.resolve(__dirname, '../../../../database/migrations/003_lead_source_and_entry_point_tracking.sql');
  if (fs.existsSync(mig003Path)) {
    const rawSql003 = fs.readFileSync(mig003Path, 'utf8');
    const cleanSql003 = rawSql003.replace(/\s+USING\s+[^;]+/gi, '');
    db.public.none(cleanSql003);
  }

  // Apply Migration 004 (social_csv_analytics_imports) unless explicitly testing pre-004 compatibility
  const mig004Path = path.resolve(__dirname, '../../../../database/migrations/004_social_csv_analytics_imports.sql');
  if (!options?.skipMigration004 && fs.existsSync(mig004Path)) {
    const rawSql004 = fs.readFileSync(mig004Path, 'utf8');
    const cleanSql004 = rawSql004
      .replace(/ALTER TYPE\s+analytics_source_type\s+ADD VALUE[^;]*;/gi, "ALTER TYPE analytics_source_type ADD VALUE 'instagram';")
      .replace(/ALTER TYPE\s+metric_granularity\s+ADD VALUE[^;]*;/gi, "ALTER TYPE metric_granularity ADD VALUE 'period';");
    db.public.none(cleanSql004);
  }

  const adapter = db.adapters.createPg();
  const pool = new adapter.Pool() as unknown as pg.Pool;

  setPoolForTesting(pool);

  return { db, pool };
}

export async function tearDownTestDb(): Promise<void> {
  if (isRealPgTestMode()) {
    await assertAndCleanRealPgTestDb(getPool());
  }
  await closePool();
}
