/**
 * SAVELIX CRM — Safe PHI Re-Encryption Runner (CRIT-03 Phase B / B.1)
 *
 * Migrates encrypted clinical notes from an old encryption key ID to a target key ID
 * in small transactional batches with optimistic concurrency control.
 *
 * Supported CLI options:
 *   --dry-run               Simulates re-encryption and crypto verification without DB updates
 *   --batch-size=<N>        Number of records processed per batch (default: 50)
 *   --target-kid=<KID>      Destination key ID in ENCRYPTION_KEY_RING (default: kid_2026_v2)
 *   --source-kid=<KID>      Optional source key ID filter; if omitted, re-encrypts any non-target key
 *
 * Safety Constraints:
 * - Never logs plaintext notes or cryptographic keys
 * - Never overwrites concurrent updates (OCC version check)
 * - Preserves null, empty, and non-encrypted notes without modification
 * - Handles malformed ciphertext / tampered tags safely on a per-row basis
 * - Closes database connection pool gracefully on exit
 */

import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type pg from 'pg';
import { getConfig } from '../config/env.js';
import { getPool, closePool } from '../db/pool.js';
import {
  parseKeyRing,
  encryptClinicalNotes,
  decryptClinicalNotes
} from '../crypto/encryption.js';
import { logger } from '../utils/logger.js';

export interface ReencryptOptions {
  dryRun?: boolean;
  batchSize?: number;
  targetKid?: string;
  sourceKid?: string;
  maxRetries?: number;
  pool?: pg.Pool;
}

export interface ReencryptError {
  leadId: string;
  reason: string;
}

export interface ReencryptResult {
  scanned: number;
  eligible: number;
  migrated: number;
  skipped: number;
  failed: number;
  errors: ReencryptError[];
}

interface LeadRow {
  id: string;
  version: number;
  clinical_notes_encrypted: string | null;
}

interface UpdateItem {
  id: string;
  version: number;
  newEnvelope: string;
}

/**
 * Checks if a database error is transient and retryable (deadlock, lock timeout, serialization).
 */
function isRetryableDbError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const dbErr = err as { code?: string; message?: string };
  if (['40P01', '55P03', '40001'].includes(dbErr.code || '')) return true;
  if (
    dbErr.message &&
    (dbErr.message.includes('deadlock') ||
      dbErr.message.includes('lock timeout') ||
      dbErr.message.includes('canceling statement due to statement timeout'))
  ) {
    return true;
  }
  return false;
}

/**
 * Executes a batch of lead updates inside a short PostgreSQL transaction with OCC.
 */
async function executeBatchUpdate(
  client: pg.PoolClient,
  updates: UpdateItem[]
): Promise<{ batchMigrated: number; batchConflicts: number }> {
  // Set short lock timeout to avoid blocking concurrent CRM requests
  await client.query("SET LOCAL lock_timeout = '2000ms'");

  let batchMigrated = 0;
  let batchConflicts = 0;

  for (const item of updates) {
    const updateResult = await client.query(
      `UPDATE leads
       SET clinical_notes_encrypted = $1,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2 AND version = $3`,
      [item.newEnvelope, item.id, item.version]
    );

    if (updateResult.rowCount === 0) {
      // Optimistic Concurrency Conflict: row version modified concurrently
      batchConflicts++;
      logger.warn(
        'Concurrency conflict: lead version modified concurrently during re-encryption, skipping update',
        { leadId: item.id, expectedVersion: item.version }
      );
    } else {
      batchMigrated++;
    }
  }

  return { batchMigrated, batchConflicts };
}

/**
 * Wraps batch updates in a transaction with rollback and retry for transient database errors.
 */
async function executeBatchWithTransaction(
  pool: pg.Pool,
  updates: UpdateItem[],
  maxRetries = 2
): Promise<{ batchMigrated: number; batchConflicts: number }> {
  let attempt = 0;

  while (true) {
    attempt++;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await executeBatchUpdate(client, updates);
      await client.query('COMMIT');
      return result;
    } catch (err: unknown) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback error on broken connection
      }

      if (attempt <= maxRetries && isRetryableDbError(err)) {
        logger.warn(
          `Batch transaction failed with transient error, retrying (attempt ${attempt}/${maxRetries})...`,
          { error: (err as Error).message }
        );
        await new Promise((resolve) => setTimeout(resolve, 50 * Math.pow(2, attempt)));
        continue;
      }
      throw err;
    } finally {
      client.release();
    }
  }
}

/**
 * Main re-encryption routine.
 */
export async function reencryptClinicalNotes(
  options?: ReencryptOptions
): Promise<ReencryptResult> {
  const dryRun = Boolean(options?.dryRun);
  const batchSize =
    options?.batchSize && options.batchSize > 0 ? options.batchSize : 50;
  const targetKid = (options?.targetKid || 'kid_2026_v2').trim();
  const sourceKid = options?.sourceKid ? options.sourceKid.trim() : undefined;
  const maxRetries = options?.maxRetries !== undefined ? options.maxRetries : 2;
  const pool = options?.pool || getPool();

  // 1. Validate Target and Source Keys in ENCRYPTION_KEY_RING
  const config = getConfig();
  const keyRing = parseKeyRing(config.ENCRYPTION_KEY_RING);

  if (!targetKid || !keyRing[targetKid]) {
    throw new Error(
      `Target encryption key '${targetKid}' not found in ENCRYPTION_KEY_RING`
    );
  }

  if (sourceKid && !keyRing[sourceKid]) {
    throw new Error(
      `Source encryption key '${sourceKid}' not found in ENCRYPTION_KEY_RING`
    );
  }

  let scanned = 0;
  let eligible = 0;
  let migrated = 0;
  let skipped = 0;
  let failed = 0;
  const errors: ReencryptError[] = [];

  let lastId = '00000000-0000-0000-0000-000000000000';
  let hasMore = true;

  while (hasMore) {
    const batchResult = await pool.query<LeadRow>(
      `SELECT id, version, clinical_notes_encrypted
       FROM leads
       WHERE id > $1
       ORDER BY id ASC
       LIMIT $2`,
      [lastId, batchSize]
    );

    const rows = batchResult.rows;
    if (rows.length === 0) {
      hasMore = false;
      break;
    }

    lastId = rows[rows.length - 1].id;
    scanned += rows.length;

    const batchUpdates: UpdateItem[] = [];

    for (const row of rows) {
      const rawEnc = row.clinical_notes_encrypted;

      // Preserve null and empty notes without modification
      if (rawEnc === null || rawEnc === undefined || rawEnc.trim() === '') {
        skipped++;
        continue;
      }

      // Preserve non-encrypted notes without modification
      if (!rawEnc.startsWith('enc:v1:')) {
        skipped++;
        continue;
      }

      const parts = rawEnc.split(':');
      const rowKid = parts[2];

      // If already encrypted with target key, skip
      if (rowKid === targetKid) {
        skipped++;
        continue;
      }

      // If sourceKid filter specified and doesn't match, skip
      if (sourceKid && rowKid !== sourceKid) {
        skipped++;
        continue;
      }

      // Record is eligible for migration
      eligible++;

      // Decrypt using existing utility
      let plainText: string;
      try {
        plainText = decryptClinicalNotes(rawEnc);
      } catch (err: unknown) {
        failed++;
        const reason = err instanceof Error ? err.message : 'Decryption failed';
        errors.push({ leadId: row.id, reason });
        logger.error('Failed to decrypt clinical notes during re-encryption', {
          leadId: row.id,
          reason
        });
        continue;
      }

      // Re-encrypt to target key using existing utility
      let newEnvelope: string;
      try {
        newEnvelope = encryptClinicalNotes(plainText, targetKid);
      } catch (err: unknown) {
        failed++;
        const reason = err instanceof Error ? err.message : 'Encryption failed';
        errors.push({ leadId: row.id, reason });
        logger.error('Failed to encrypt clinical notes during re-encryption', {
          leadId: row.id,
          reason
        });
        continue;
      }

      if (dryRun) {
        migrated++;
      } else {
        batchUpdates.push({
          id: row.id,
          version: row.version,
          newEnvelope
        });
      }
    }

    // Apply batch updates inside a short transaction
    if (!dryRun && batchUpdates.length > 0) {
      try {
        const { batchMigrated, batchConflicts } =
          await executeBatchWithTransaction(pool, batchUpdates, maxRetries);
        migrated += batchMigrated;
        skipped += batchConflicts;
      } catch (batchErr: unknown) {
        const reason =
          batchErr instanceof Error
            ? batchErr.message
            : 'Batch database transaction failed';
        logger.error('Batch database transaction failed during re-encryption', {
          reason
        });
        for (const item of batchUpdates) {
          failed++;
          errors.push({ leadId: item.id, reason });
        }
      }
    }
  }

  return {
    scanned,
    eligible,
    migrated,
    skipped,
    failed,
    errors
  };
}

/**
 * Parses CLI command line arguments.
 */
export function parseCliArgs(argv: string[]): ReencryptOptions {
  let dryRun = false;
  let batchSize = 50;
  let targetKid = 'kid_2026_v2';
  let sourceKid: string | undefined = undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg.startsWith('--batch-size=')) {
      const val = parseInt(arg.split('=')[1], 10);
      if (isNaN(val) || val <= 0) {
        throw new Error('Invalid --batch-size: must be a positive integer');
      }
      batchSize = val;
    } else if (arg === '--batch-size' && i + 1 < argv.length) {
      const val = parseInt(argv[++i], 10);
      if (isNaN(val) || val <= 0) {
        throw new Error('Invalid --batch-size: must be a positive integer');
      }
      batchSize = val;
    } else if (arg.startsWith('--target-kid=')) {
      targetKid = arg.split('=')[1].trim();
      if (!targetKid) {
        throw new Error('Invalid --target-kid: cannot be empty');
      }
    } else if (arg === '--target-kid' && i + 1 < argv.length) {
      targetKid = argv[++i].trim();
      if (!targetKid) {
        throw new Error('Invalid --target-kid: cannot be empty');
      }
    } else if (arg.startsWith('--source-kid=')) {
      sourceKid = arg.split('=')[1].trim();
      if (!sourceKid) {
        throw new Error('Invalid --source-kid: cannot be empty');
      }
    } else if (arg === '--source-kid' && i + 1 < argv.length) {
      sourceKid = argv[++i].trim();
      if (!sourceKid) {
        throw new Error('Invalid --source-kid: cannot be empty');
      }
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    }
  }

  return { dryRun, batchSize, targetKid, sourceKid };
}

export function printHelp(): void {
  console.log(`
SAVELIX CRM — Clinical Notes Re-Encryption CLI

Usage:
  node dist/scripts/reencrypt_clinical_notes.js [options]

Options:
  --dry-run               Simulate re-encryption and verify cryptographic integrity without updating DB
  --batch-size=<N>        Batch size for database queries and transactions (default: 50)
  --target-kid=<KID>      Target key ID to re-encrypt notes to (default: kid_2026_v2)
  --source-kid=<KID>      Only re-encrypt notes encrypted with this key ID (default: all non-target keys)
  --help, -h              Show this help message
`);
}

export function printSummary(
  result: ReencryptResult,
  options: ReencryptOptions
): void {
  console.log('\n========================================');
  console.log('SAVELIX PHI Re-Encryption Summary');
  console.log('========================================');
  console.log(
    `Dry Run:    ${options.dryRun ? 'YES (No database modifications)' : 'NO (Database updated)'}`
  );
  console.log(`Target Key: ${options.targetKid ?? 'kid_2026_v2'}`);
  console.log(`Source Key: ${options.sourceKid ?? 'ALL (non-target keys)'}`);
  console.log(`Batch Size: ${options.batchSize ?? 50}`);
  console.log('----------------------------------------');
  console.log(`Scanned:    ${result.scanned}`);
  console.log(`Eligible:   ${result.eligible}`);
  console.log(`Migrated:   ${result.migrated}`);
  console.log(`Skipped:    ${result.skipped}`);
  console.log(`Failed:     ${result.failed}`);
  console.log('========================================');
  if (result.errors.length > 0) {
    console.log(`\nFailures encountered (${result.errors.length}):`);
    for (const err of result.errors) {
      console.log(`  - Lead ID ${err.leadId}: ${err.reason}`);
    }
  }
  console.log('');
}

export function isCliExecution(): boolean {
  if (!process.argv[1]) return false;
  try {
    const currentFilePath = fileURLToPath(import.meta.url);
    const executedFilePath = path.resolve(process.argv[1]);
    return currentFilePath === executedFilePath;
  } catch {
    return false;
  }
}

async function runCli(): Promise<void> {
  const options = parseCliArgs(process.argv.slice(2));
  try {
    const result = await reencryptClinicalNotes(options);
    printSummary(result, options);
    if (result.failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    await closePool();
  }
}

if (isCliExecution()) {
  const cleanup = async () => {
    await closePool();
    process.exit(130);
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  runCli().catch(async (err: unknown) => {
    logger.error('Fatal error during clinical notes re-encryption', {
      error: err instanceof Error ? err.message : String(err)
    });
    console.error('Fatal error:', err instanceof Error ? err.message : err);
    await closePool();
    process.exit(1);
  });
}
