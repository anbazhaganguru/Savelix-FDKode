import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { getPool, closePool, withTransaction } from './pool.js';
import { logger } from '../utils/logger.js';

export { closePool } from './pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function getMigrationsDir(): string {
  if (process.env.MIGRATIONS_DIR) {
    return path.resolve(process.env.MIGRATIONS_DIR);
  }
  // Primary: repository-root authoritative database/migrations directory (4 levels up)
  const rootMigrationsDir = path.resolve(__dirname, '../../../../database/migrations');
  if (fsSync.existsSync(rootMigrationsDir)) {
    return rootMigrationsDir;
  }
  return path.resolve(__dirname, '../../migrations');
}

export async function ensureMigrationsTable(client: pg.PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) UNIQUE NOT NULL,
      applied_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

export async function getAppliedMigrations(client: pg.PoolClient): Promise<string[]> {
  await ensureMigrationsTable(client);
  const result = await client.query<{ name: string }>('SELECT name FROM _migrations ORDER BY id ASC');
  return result.rows.map(r => r.name);
}

export async function migrateUp(customClient?: pg.PoolClient): Promise<string[]> {
  const runner = async (client: pg.PoolClient) => {
    await ensureMigrationsTable(client);
    const applied = await getAppliedMigrations(client);

    const migrationsDir = getMigrationsDir();
    try {
      await fs.access(migrationsDir);
    } catch {
      throw new Error(`Migrations directory not found: ${migrationsDir}`);
    }

    const files = await fs.readdir(migrationsDir);
    const upFiles = files.filter(f => f.endsWith('.sql') && !f.endsWith('.down.sql')).sort();

    const appliedNow: string[] = [];
    for (const file of upFiles) {
      if (!applied.includes(file)) {
        logger.info(`Applying migration: ${file}`);
        const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
        try {
          await client.query(sql);
          await client.query('INSERT INTO _migrations (name) VALUES ($1)', [file]);
          appliedNow.push(file);
        } catch (migrationErr) {
          logger.error(`Migration script failed: ${file}`, migrationErr);
          throw migrationErr;
        }
      }
    }
    if (appliedNow.length === 0) {
      logger.info('Database is already up to date. No pending migrations.');
    }
    return appliedNow;
  };

  if (customClient) {
    return runner(customClient);
  }
  return withTransaction(runner);
}

export async function migrateDown(customClient?: pg.PoolClient): Promise<string | null> {
  const runner = async (client: pg.PoolClient) => {
    await ensureMigrationsTable(client);
    const applied = await getAppliedMigrations(client);
    if (applied.length === 0) {
      logger.info('No migrations to rollback.');
      return null;
    }

    const migrationsDir = getMigrationsDir();
    const lastMigration = applied[applied.length - 1];
    const downFileName = lastMigration.replace('.sql', '.down.sql');
    const downFilePath = path.join(migrationsDir, downFileName);

    try {
      await fs.access(downFilePath);
    } catch {
      throw new Error(`Rollback script not found: ${downFileName}`);
    }

    logger.info(`Rolling back migration: ${lastMigration} using ${downFileName}`);
    const sql = await fs.readFile(downFilePath, 'utf8');
    try {
      await client.query(sql);
      await client.query('DELETE FROM _migrations WHERE name = $1', [lastMigration]);
    } catch (rollbackErr) {
      logger.error(`Rollback script failed: ${downFileName}`, rollbackErr);
      throw rollbackErr;
    }
    return lastMigration;
  };

  if (customClient) {
    return runner(customClient);
  }
  return withTransaction(runner);
}

export function isCliExecution(): boolean {
  if (!process.argv[1]) return false;
  try {
    const executed = path.resolve(process.argv[1]).toLowerCase();
    const current = path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
    return executed === current;
  } catch {
    return false;
  }
}

// Allow CLI execution: node dist/db/migrator.js up|down
if (isCliExecution()) {
  const action = (process.argv[2] || 'up').toLowerCase();
  (async () => {
    let exitCode = 0;
    try {
      if (action === 'up') {
        const applied = await migrateUp();
        logger.info(`Migrations finished. Applied: ${applied.length}`);
      } else if (action === 'down') {
        const rolledBack = await migrateDown();
        logger.info(`Migration rolled back: ${rolledBack ?? 'none'}`);
      } else {
        logger.error(`Invalid migration action: '${action}'. Expected 'up' or 'down'.`);
        exitCode = 1;
      }
    } catch (err) {
      logger.error('Migration failed', err);
      exitCode = 1;
    } finally {
      await closePool();
    }
    process.exit(exitCode);
  })();
}

