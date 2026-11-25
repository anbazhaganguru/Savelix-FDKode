import type pg from 'pg';
import crypto from 'node:crypto';
import { getPool } from '../db/pool.js';
import { sha256 } from '../crypto/tokens.js';
import { AppError } from '../errors/AppError.js';

export interface IdempotencyCheckResult {
  replayed: boolean;
  status?: number;
  body?: unknown;
  requestHash: string;
}

export class IdempotencyService {
  /**
   * Deterministically canonicalizes an object by sorting keys, ensuring stable JSON hashing.
   */
  public static canonicalizePayload(payload: unknown): string {
    if (payload === null || typeof payload !== 'object') {
      return JSON.stringify(payload);
    }
    if (Array.isArray(payload)) {
      return JSON.stringify(payload.map(item => JSON.parse(this.canonicalizePayload(item))));
    }
    const sortedKeys = Object.keys(payload as Record<string, unknown>).sort();
    const sortedObj: Record<string, unknown> = {};
    for (const key of sortedKeys) {
      sortedObj[key] = (payload as Record<string, unknown>)[key];
    }
    return JSON.stringify(sortedObj);
  }

  /**
   * Computes the SHA-256 request hash from the HTTP method, endpoint, and payload.
   */
  public static computeRequestHash(method: string, path: string, payload: unknown): string {
    const canonicalPayload = this.canonicalizePayload(payload);
    return sha256(`${method.toUpperCase()}:${path}:${canonicalPayload}`);
  }

  /**
   * Deterministically maps an Idempotency-Key string to a signed 64-bit integer
   * formatted as a string suitable for PostgreSQL transaction-scoped advisory locking (pg_advisory_xact_lock).
   */
  public static deriveAdvisoryLockKey(key: string): string {
    const hash = crypto.createHash('sha256').update(`idempotency:${key}`).digest();
    return hash.readBigInt64BE(0).toString();
  }

  /**
   * Acquires a PostgreSQL transaction-scoped advisory lock derived deterministically from the Idempotency-Key.
   * Sets a bounded lock_timeout on the connection to prevent indefinite blocking.
   * The lock is automatically released upon COMMIT or ROLLBACK.
   */
  public static async acquireLock(
    key: string,
    client: pg.PoolClient,
    timeoutMs: number = 5000
  ): Promise<void> {
    if (!key || key.trim() === '' || key.length > 64) {
      throw new AppError('Invalid Idempotency-Key header. Must be 1 to 64 characters.', 422, 'INVALID_IDEMPOTENCY_KEY');
    }

    const lockKey = this.deriveAdvisoryLockKey(key);
    const boundedTimeout = Math.max(100, Math.min(timeoutMs, 30000));

    try {
      await client.query(`SET LOCAL lock_timeout = ${boundedTimeout}`);
      await client.query('SELECT pg_advisory_xact_lock($1)', [lockKey]);
    } catch (err: unknown) {
      const dbErr = err as { code?: string; message?: string };
      if (dbErr.code === '55P03' || (dbErr.message && dbErr.message.includes('lock timeout'))) {
        throw new AppError(
          'Another request with this idempotency key is currently being processed. Please retry in a moment.',
          503,
          'IDEMPOTENCY_LOCK_TIMEOUT',
          { key }
        );
      }
      throw err;
    }
  }

  /**
   * Validates and checks the idempotency key against the database.
   * Throws HTTP 422 IDEMPOTENCY_CONFLICT if key exists with different payload.
   */
  public static async checkKey(
    key: string,
    method: string,
    path: string,
    payload: unknown,
    client?: pg.PoolClient
  ): Promise<IdempotencyCheckResult> {
    if (!key || key.trim() === '' || key.length > 64) {
      throw new AppError('Invalid Idempotency-Key header. Must be 1 to 64 characters.', 422, 'INVALID_IDEMPOTENCY_KEY');
    }

    const requestHash = this.computeRequestHash(method, path, payload);
    const queryExecutor = client || getPool();

    const result = await queryExecutor.query<{
      key: string;
      request_hash: string;
      response_status: number;
      response_body: unknown;
      expires_at: Date;
    }>(
      `SELECT key, request_hash, response_status, response_body, expires_at 
       FROM idempotency_keys 
       WHERE key = $1`,
      [key]
    );

    if (result.rows.length === 0) {
      return { replayed: false, requestHash };
    }

    const record = result.rows[0];

    // Check if expired
    if (new Date(record.expires_at) <= new Date()) {
      // Key expired, delete it and treat as fresh
      await queryExecutor.query('DELETE FROM idempotency_keys WHERE key = $1', [key]);
      return { replayed: false, requestHash };
    }

    // Check payload match
    if (record.request_hash !== requestHash) {
      throw new AppError(
        'Idempotency key was previously used with a different request payload or endpoint.',
        422,
        'IDEMPOTENCY_CONFLICT',
        { key }
      );
    }

    // Exact match found; return cached response
    return {
      replayed: true,
      status: record.response_status,
      body: record.response_body,
      requestHash
    };
  }

  /**
   * Stores the successful response in idempotency_keys with a 24-hour TTL.
   */
  public static async saveResponse(
    key: string,
    requestHash: string,
    status: number,
    body: unknown,
    client?: pg.PoolClient
  ): Promise<void> {
    const queryExecutor = client || getPool();
    await queryExecutor.query(
      `INSERT INTO idempotency_keys (key, request_hash, response_status, response_body, expires_at)
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP + INTERVAL '24 hours')
       ON CONFLICT (key) DO UPDATE 
       SET request_hash = EXCLUDED.request_hash,
           response_status = EXCLUDED.response_status,
           response_body = EXCLUDED.response_body,
           expires_at = EXCLUDED.expires_at`,
      [key, requestHash, status, JSON.stringify(body)]
    );
  }
}

