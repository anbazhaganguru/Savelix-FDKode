import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import type tls from 'node:tls';
import { getConfig } from '../config/env.js';
import { logger } from '../utils/logger.js';

const { Pool } = pg;

let pool: pg.Pool | null = null;

export interface PoolConfigOptions {
  connectionString?: string;
  min?: number;
  max?: number;
  connectionTimeoutMillis?: number;
  statement_timeout?: number;
  idleTimeoutMillis?: number;
  ssl?: boolean | tls.ConnectionOptions;
}

/**
 * Sanitizes sensitive database credentials from connection strings, error messages, and logs.
 */
export function redactDatabaseSecrets(input: string): string {
  if (!input || typeof input !== 'string') return input;
  let redacted = input;
  // Redact password in URI format: postgresql://user:password@host:port/database
  redacted = redacted.replace(
    /(postgres(?:ql)?:\/\/[^/?#:]+:)([\s\S]*?)(@[^/?#@:\s]+(?::\d+)?(?:[/?#]|$))/gi,
    '$1*****$3'
  );
  // Redact password in key-value connection strings: password=... or password='...'
  redacted = redacted.replace(
    /(password\s*=\s*)(['"]?)([^'"\s]+)\2/gi,
    '$1$2*****$2'
  );
  // Redact certificate blocks
  redacted = redacted.replace(
    /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,
    '-----BEGIN CERTIFICATE-----[REDACTED]-----END CERTIFICATE-----'
  );
  redacted = redacted.replace(
    /-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/g,
    '-----BEGIN PRIVATE KEY-----[REDACTED]-----END PRIVATE KEY-----'
  );
  return redacted;
}

/**
 * Sanitizes an error object so its message and stack traces do not contain credentials.
 */
export function sanitizeDatabaseError(error: unknown): Error {
  if (error instanceof Error) {
    error.message = redactDatabaseSecrets(error.message);
    if (error.stack) {
      error.stack = redactDatabaseSecrets(error.stack);
    }
    return error;
  }
  return new Error(redactDatabaseSecrets(String(error)));
}

/**
 * Strips SSL query parameters from a connection string URL to avoid
 * conflicting with explicit PoolConfig options in node-postgres.
 */
export function stripSslFromConnectionString(connStr: string): string {
  if (!connStr || typeof connStr !== 'string') return connStr;
  try {
    const parsed = new URL(connStr);
    parsed.searchParams.delete('sslmode');
    parsed.searchParams.delete('ssl');
    parsed.searchParams.delete('sslrootcert');
    parsed.searchParams.delete('sslcert');
    parsed.searchParams.delete('sslkey');
    return parsed.toString();
  } catch {
    return connStr
      .replace(/([?&])(sslmode|ssl|sslrootcert|sslcert|sslkey)=[^&]*(&|$)/gi, (match, prefix, key, suffix) => {
        return suffix === '&' ? prefix : '';
      })
      .replace(/[?&]$/, '');
  }
}

/**
 * Parses and validates an integer from environment or overrides.
 */
function parseBoundedInt(
  val: unknown,
  name: string,
  minAllowed: number = 0,
  defaultValue?: number
): number | undefined {
  if (val === undefined || val === null || val === '') {
    return defaultValue;
  }
  const num = Number(val);
  if (!Number.isInteger(num) || isNaN(num)) {
    throw new Error(`Database configuration error: ${name} must be a valid integer, received: ${val}`);
  }
  if (num < minAllowed) {
    throw new Error(`Database configuration error: ${name} must be >= ${minAllowed}, received: ${num}`);
  }
  return num;
}

/**
 * Parses boolean flags from strings or booleans.
 */
function parseBoolean(val: unknown): boolean | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'boolean') return val;
  const str = String(val).trim().toLowerCase();
  if (str === 'true' || str === '1') return true;
  if (str === 'false' || str === '0') return false;
  return undefined;
}

/**
 * Resolves and validates the PostgreSQL PoolConfig from environment variables and overrides.
 */
export function resolvePoolConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides?: Partial<PoolConfigOptions>
): pg.PoolConfig {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';

  // 1. Connection String Validation
  let rawConnStr: string | undefined = overrides?.connectionString;
  if (rawConnStr === undefined) {
    if ('DATABASE_URL' in env) {
      rawConnStr = env.DATABASE_URL;
    } else {
      try {
        rawConnStr = getConfig().DATABASE_URL;
      } catch {
        rawConnStr = undefined;
      }
    }
  }

  if (!rawConnStr || typeof rawConnStr !== 'string' || !rawConnStr.trim()) {
    throw new Error('Database configuration error: DATABASE_URL is required and cannot be empty.');
  }
  rawConnStr = rawConnStr.trim();

  // Check connection string parameters for SSL hint
  let connStrSslMode: string | null = null;
  try {
    const parsedUrl = new URL(rawConnStr);
    connStrSslMode =
      parsedUrl.searchParams.get('sslmode')?.toLowerCase() ||
      parsedUrl.searchParams.get('ssl')?.toLowerCase() ||
      null;
  } catch {
    const m = rawConnStr.match(/[?&](?:sslmode|ssl)=([^&]+)/i);
    if (m) connStrSslMode = m[1].toLowerCase();
  }

  // 2. Pool Bounds Validation
  const min = parseBoundedInt(
    overrides?.min ?? env.DATABASE_POOL_MIN,
    'DATABASE_POOL_MIN',
    0,
    1
  )!;

  const max = parseBoundedInt(
    overrides?.max ?? env.DATABASE_POOL_MAX,
    'DATABASE_POOL_MAX',
    1,
    10
  )!;

  if (min > max) {
    throw new Error(
      `Database configuration error: DATABASE_POOL_MIN (${min}) cannot exceed DATABASE_POOL_MAX (${max}).`
    );
  }

  // 3. Timeouts Validation
  const connectionTimeoutMillis = parseBoundedInt(
    overrides?.connectionTimeoutMillis ??
      env.DATABASE_CONNECTION_TIMEOUT_MS ??
      env.DATABASE_POOL_CONNECTION_TIMEOUT_MS,
    'DATABASE_CONNECTION_TIMEOUT_MS',
    1, // At least 1ms; 0 is disabled/infinite which is prohibited
    5000 // Default 5 seconds
  )!;

  const statement_timeout = parseBoundedInt(
    overrides?.statement_timeout ?? env.DATABASE_STATEMENT_TIMEOUT_MS,
    'DATABASE_STATEMENT_TIMEOUT_MS',
    0, // 0 allows explicitly disabling query timeout if desired
    10000 // Default 10 seconds
  )!;

  const idleTimeoutMillis = parseBoundedInt(
    overrides?.idleTimeoutMillis ?? env.DATABASE_POOL_IDLE_TIMEOUT_MS,
    'DATABASE_POOL_IDLE_TIMEOUT_MS',
    0,
    30000 // Default 30 seconds
  )!;

  // 4. TLS / SSL Resolution & Secure Certificate Validation
  let sslConfig: boolean | tls.ConnectionOptions = false;

  if (overrides?.ssl !== undefined) {
    sslConfig = overrides.ssl;
  } else {
    const envSsl = parseBoolean(env.DATABASE_SSL);
    const envRejectUnauthorized = parseBoolean(env.DATABASE_SSL_REJECT_UNAUTHORIZED);
    const caCert = env.DATABASE_SSL_CA || env.DATABASE_CA_CERT;
    const caPath = env.DATABASE_SSL_CA_PATH;

    let sslEnabled = false;

    if (envSsl === true) {
      sslEnabled = true;
    } else if (envSsl === false) {
      sslEnabled = false;
    } else if (caCert || caPath) {
      sslEnabled = true;
    } else if (connStrSslMode) {
      if (['disable', '0', 'false'].includes(connStrSslMode)) {
        sslEnabled = false;
      } else if (['require', 'verify-full', 'verify-ca', 'prefer', '1', 'true'].includes(connStrSslMode)) {
        sslEnabled = true;
      }
    }

    if (sslEnabled) {
      // SECURITY INVARIANT: In production, TLS certificate verification is MANDATORY.
      if (isProd && envRejectUnauthorized === false) {
        throw new Error(
          'FATAL SECURITY VIOLATION: DATABASE_SSL_REJECT_UNAUTHORIZED cannot be set to false in production environments. ' +
          'TLS certificate validation must remain enforced.'
        );
      }

      // Default rejectUnauthorized to true across all environments unless explicitly disabled in non-prod
      const rejectUnauthorized = isProd ? true : (envRejectUnauthorized ?? true);

      let caContent: string | undefined = undefined;

      if (caPath) {
        const resolvedPath = path.isAbsolute(caPath) ? caPath : path.resolve(process.cwd(), caPath);
        if (!fs.existsSync(resolvedPath)) {
          throw new Error(`Database configuration error: CA certificate file not found at path: ${resolvedPath}`);
        }
        try {
          caContent = fs.readFileSync(resolvedPath, 'utf8');
        } catch (readErr) {
          throw new Error(
            `Database configuration error: Failed to read CA certificate file at ${resolvedPath}: ${(readErr as Error).message}`
          );
        }
      } else if (caCert) {
        caContent = caCert.trim();
      }

      sslConfig = {
        rejectUnauthorized,
        ...(caContent ? { ca: caContent } : {})
      };
    } else {
      sslConfig = false;
    }
  }

  // Strip conflicting SSL query params from connection string so pg's internal Client doesn't overwrite our configuration
  const cleanedConnectionString = stripSslFromConnectionString(rawConnStr);

  return {
    connectionString: cleanedConnectionString,
    min,
    max,
    connectionTimeoutMillis,
    statement_timeout,
    idleTimeoutMillis,
    ssl: sslConfig
  };
}

function registerPoolEvents(p: pg.Pool): void {
  if (typeof p?.on === 'function') {
    const hasListener = typeof p.listenerCount === 'function' ? p.listenerCount('error') > 0 : false;
    if (!hasListener) {
      p.on('error', (err) => {
        logger.error('Unexpected idle client error in PostgreSQL pool', {
          error: redactDatabaseSecrets(err.message),
          code: (err as { code?: string })?.code,
          name: err.name
        });
      });
    }
  }
}

export function getPool(): pg.Pool {
  if (!pool) {
    const poolConfig = resolvePoolConfig();
    pool = new Pool(poolConfig);
    registerPoolEvents(pool);
  }
  return pool;
}

export function setPoolForTesting(customPool: pg.Pool): void {
  pool = customPool;
  registerPoolEvents(pool);
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<pg.QueryResult<T>> {
  const p = getPool();
  try {
    return await p.query<T>(text, params);
  } catch (error) {
    throw sanitizeDatabaseError(error);
  }
}

export async function withTransaction<T>(callback: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const p = getPool();
  let client: pg.PoolClient;
  try {
    client = await p.connect();
  } catch (connectError) {
    throw sanitizeDatabaseError(connectError);
  }

  let rollbackFailed = false;
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      rollbackFailed = true;
      logger.warn('Failed to rollback PostgreSQL transaction', {
        error: redactDatabaseSecrets((rollbackError as Error).message)
      });
    }
    throw sanitizeDatabaseError(error);
  } finally {
    // If rollback failed (e.g. connection broken), pass true to release to destroy client from pool
    client.release(rollbackFailed ? true : undefined);
  }
}
