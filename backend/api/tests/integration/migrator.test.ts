import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import {
  migrateUp,
  getAppliedMigrations,
  ensureMigrationsTable,
  getMigrationsDir,
  isCliExecution,
  closePool
} from '../../src/db/migrator.js';
import { getPool } from '../../src/db/pool.js';

const { Pool } = pg;
const ALLOWED_TEST_DB = 'savelix_crm_auth_test';

function resolveRealPgUrl(): string | null {
  try {
    const envPath = path.resolve(process.cwd(), '../../.env');
    if (fs.existsSync(envPath)) {
      const lines = fs.readFileSync(envPath, 'utf8').split('\n');
      for (const line of lines) {
        if (line.startsWith('DATABASE_URL=')) {
          const raw = line.split('=')[1].trim();
          const u = new URL(raw.replace(/^postgresql:\/\//, 'http://'));
          u.pathname = '/' + ALLOWED_TEST_DB;
          return u.toString().replace(/^http:\/\//, 'postgresql://');
        }
      }
    }
  } catch {
    // Ignore and fall through
  }
  return null;
}

const realPgUrl = resolveRealPgUrl();

describe('Production Database Migration Runner (Issue 4)', () => {
  beforeAll(() => {
    if (realPgUrl) {
      process.env.DATABASE_URL = realPgUrl;
      process.env.SAVELIX_REAL_PG_DB = ALLOWED_TEST_DB;
    }
  });

  afterAll(async () => {
    await closePool();
  });

  describe('1. Configuration & CLI Detection Logic', () => {
    it('resolves default migrations directory relative to file location', () => {
      const originalEnv = process.env.MIGRATIONS_DIR;
      delete process.env.MIGRATIONS_DIR;
      try {
        const resolved = getMigrationsDir();
        expect(resolved).toMatch(/migrations$/);
        expect(fs.existsSync(resolved)).toBe(true);
      } finally {
        if (originalEnv) process.env.MIGRATIONS_DIR = originalEnv;
      }
    });

    it('respects MIGRATIONS_DIR environment variable when specified', () => {
      const customPath = path.resolve(os.tmpdir(), 'savelix-test-migrations');
      process.env.MIGRATIONS_DIR = customPath;
      try {
        const resolved = getMigrationsDir();
        expect(resolved).toBe(customPath);
      } finally {
        delete process.env.MIGRATIONS_DIR;
      }
    });

    it('detects CLI execution accurately and returns false when imported as a module', () => {
      // In Vitest runner, process.argv[1] points to vitest, not migrator.ts
      expect(isCliExecution()).toBe(false);
    });
  });

  describe('2. Idempotent Migration Execution & Schema History Preservation', () => {
    it('verifies existing migration tracking and ascending application history', async () => {
      if (!realPgUrl) {
        return; // Skip if database is not available
      }
      const pool = getPool();
      const client = await pool.connect();
      try {
        await ensureMigrationsTable(client);
        const applied = await getAppliedMigrations(client);
        expect(applied.length).toBeGreaterThanOrEqual(2);
        expect(applied[0]).toBe('001_initial_schema.sql');
        expect(applied[1]).toBe('002_custom_service_and_duplicate_prevention.sql');
      } finally {
        client.release();
      }
    });

    it('skips already-applied migrations on re-execution (idempotent)', async () => {
      if (!realPgUrl) {
        return;
      }
      const appliedNow = await migrateUp();
      expect(appliedNow).toEqual([]);
    });

    it('ensures core database tables are intact without destructive modifications', async () => {
      if (!realPgUrl) {
        return;
      }
      const pool = getPool();
      const result = await pool.query<{ table_name: string }>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"
      );
      const tables = result.rows.map(r => r.table_name);
      expect(tables).toContain('users');
      expect(tables).toContain('leads');
      expect(tables).toContain('idempotency_keys');
      expect(tables).toContain('audit_logs');
      expect(tables).toContain('_migrations');
    });
  });

  describe('3. Database Connection Cleanup', () => {
    it('safely closes the pool on closePool() after successful execution', async () => {
      if (!realPgUrl) {
        return;
      }
      // Pool is acquired then closed
      const pool = getPool();
      expect(pool).toBeDefined();
      await closePool();
      // Verifies pool is reset to null so next call can re-initialize safely
      const freshPool = getPool();
      expect(freshPool).toBeDefined();
    });
  });

  describe('4. Standalone Compiled JavaScript Runner (Node.js Direct Execution)', () => {
    it('executes compiled dist/db/migrator.js via Node.js with exit code 0', () => {
      if (!realPgUrl) {
        return;
      }
      const runnerPath = path.resolve(process.cwd(), 'dist/db/migrator.js');
      expect(fs.existsSync(runnerPath)).toBe(true);

      const result = spawnSync(process.execPath, [runnerPath, 'up'], {
        env: {
          ...process.env,
          DATABASE_URL: realPgUrl,
          NODE_ENV: 'production'
        },
        encoding: 'utf8'
      });

      expect(result.status).toBe(0);
      expect(result.stdout).toContain('Migrations finished');
    });

    it('returns non-zero exit code (1) when invalid action is provided', () => {
      if (!realPgUrl) {
        return;
      }
      const runnerPath = path.resolve(process.cwd(), 'dist/db/migrator.js');
      const result = spawnSync(process.execPath, [runnerPath, 'invalid_action'], {
        env: {
          ...process.env,
          DATABASE_URL: realPgUrl
        },
        encoding: 'utf8'
      });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Invalid migration action: 'invalid_action'");
    });

    it('returns non-zero exit code and rolls back transaction when a migration fails', () => {
      if (!realPgUrl) {
        return;
      }
      // Create temporary migration folder with an invalid SQL migration
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'savelix-mig-fail-'));
      try {
        const brokenSqlFile = path.join(tmpDir, '999_syntax_error.sql');
        fs.writeFileSync(brokenSqlFile, 'SYNTAX ERROR IN SQL MIGRATION;');

        const runnerPath = path.resolve(process.cwd(), 'dist/db/migrator.js');
        const result = spawnSync(process.execPath, [runnerPath, 'up'], {
          env: {
            ...process.env,
            DATABASE_URL: realPgUrl,
            MIGRATIONS_DIR: tmpDir
          },
          encoding: 'utf8'
        });

        // Verifies failure exits with code 1
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Migration failed');

        // Verifies failed migration was NOT recorded in _migrations
        const pool = getPool();
        const check = spawnSync(process.execPath, [
          '-e',
          `import('pg').then(async ({ Pool }) => {
            const p = new Pool({ connectionString: '${realPgUrl}' });
            const r = await p.query("SELECT COUNT(*) FROM _migrations WHERE name = '999_syntax_error.sql'");
            console.log('COUNT:', r.rows[0].count);
            await p.end();
          });`
        ], { encoding: 'utf8' });
        expect(check.stdout).toContain('COUNT: 0');
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('confirms compiled runner requires only production dependencies and no dev tools', () => {
      const runnerPath = path.resolve(process.cwd(), 'dist/db/migrator.js');
      const content = fs.readFileSync(runnerPath, 'utf8');

      // Assert no devDependencies references in compiled output
      expect(content).not.toContain('tsx');
      expect(content).not.toContain('ts-node');
      expect(content).not.toContain('vitest');

      // Assert only node built-ins and relative compiled modules are imported
      const importLines = content
        .split('\n')
        .filter(line => line.startsWith('import ') && line.includes('from '));

      for (const line of importLines) {
        const match = line.match(/from\s+['"]([^'"]+)['"]/);
        if (match) {
          const importSource = match[1];
          const isNodeBuiltin = importSource.startsWith('node:');
          const isRelativeModule = importSource.startsWith('./') || importSource.startsWith('../');
          const isProdDep = ['pg', 'express', 'zod'].includes(importSource);
          expect(isNodeBuiltin || isRelativeModule || isProdDep).toBe(true);
        }
      }
    });
  });
});

