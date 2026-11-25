import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import pg from 'pg';
import {
  resolvePoolConfig,
  redactDatabaseSecrets,
  sanitizeDatabaseError,
  stripSslFromConnectionString,
  getPool,
  closePool,
  setPoolForTesting,
  query,
  withTransaction
} from '../../src/db/pool.js';
import { logger } from '../../src/utils/logger.js';

describe('PostgreSQL Connection Pool Hardening (Unit & Security)', () => {
  const dummyUrl = 'postgresql://postgres:postgres@localhost:5432/savelix_crm_test?sslmode=disable';

  afterEach(async () => {
    await closePool();
    vi.restoreAllMocks();
  });

  // =========================================================================
  // Suite 1: Valid Local Database Configuration & Defaults
  // =========================================================================
  describe('1. Valid Local Database Configuration & Defaults', () => {
    it('resolves valid default configuration for local development', () => {
      const config = resolvePoolConfig({
        DATABASE_URL: dummyUrl,
        NODE_ENV: 'development'
      });

      expect(config.min).toBe(1);
      expect(config.max).toBe(10);
      expect(config.connectionTimeoutMillis).toBe(5000);
      expect(config.statement_timeout).toBe(10000);
      expect(config.idleTimeoutMillis).toBe(30000);
      expect(config.ssl).toBe(false);
      expect(config.connectionString).toBe('postgresql://postgres:postgres@localhost:5432/savelix_crm_test');
    });

    it('strips sslmode query parameter to prevent node-postgres Client overrides', () => {
      const cleaned = stripSslFromConnectionString(
        'postgresql://user:pass@host:5432/db?sslmode=disable&application_name=savelix'
      );
      expect(cleaned).toBe('postgresql://user:pass@host:5432/db?application_name=savelix');
      expect(cleaned).not.toContain('sslmode=');
    });

    it('preserves other query parameters while removing multiple ssl options', () => {
      const cleaned = stripSslFromConnectionString(
        'postgresql://user:pass@host:5432/db?sslmode=require&ssl=true&sslrootcert=/path/to/ca.crt&search_path=public'
      );
      expect(cleaned).toBe('postgresql://user:pass@host:5432/db?search_path=public');
    });
  });

  // =========================================================================
  // Suite 2: Connection, Statement & Idle Timeouts
  // =========================================================================
  describe('2. Connection, Statement & Idle Timeouts', () => {
    it('configures custom connection timeout via DATABASE_CONNECTION_TIMEOUT_MS', () => {
      const config = resolvePoolConfig({
        DATABASE_URL: dummyUrl,
        DATABASE_CONNECTION_TIMEOUT_MS: '2500'
      });
      expect(config.connectionTimeoutMillis).toBe(2500);
    });

    it('supports alias DATABASE_POOL_CONNECTION_TIMEOUT_MS', () => {
      const config = resolvePoolConfig({
        DATABASE_URL: dummyUrl,
        DATABASE_POOL_CONNECTION_TIMEOUT_MS: '3500'
      });
      expect(config.connectionTimeoutMillis).toBe(3500);
    });

    it('configures custom statement timeout via DATABASE_STATEMENT_TIMEOUT_MS', () => {
      const config = resolvePoolConfig({
        DATABASE_URL: dummyUrl,
        DATABASE_STATEMENT_TIMEOUT_MS: '15000'
      });
      expect(config.statement_timeout).toBe(15000);
    });

    it('allows explicitly setting DATABASE_STATEMENT_TIMEOUT_MS to 0 to disable query timeout', () => {
      const config = resolvePoolConfig({
        DATABASE_URL: dummyUrl,
        DATABASE_STATEMENT_TIMEOUT_MS: '0'
      });
      expect(config.statement_timeout).toBe(0);
    });

    it('configures custom idle timeout via DATABASE_POOL_IDLE_TIMEOUT_MS', () => {
      const config = resolvePoolConfig({
        DATABASE_URL: dummyUrl,
        DATABASE_POOL_IDLE_TIMEOUT_MS: '45000'
      });
      expect(config.idleTimeoutMillis).toBe(45000);
    });
  });

  // =========================================================================
  // Suite 3: TLS / SSL Resolution & Secure Certificate Validation
  // =========================================================================
  describe('3. TLS / SSL Resolution & Secure Certificate Validation', () => {
    it('disables TLS when DATABASE_SSL is explicitly false, even if connection string has sslmode=require', () => {
      const config = resolvePoolConfig({
        DATABASE_URL: 'postgresql://user:pass@cloud.db.com:5432/db?sslmode=require',
        DATABASE_SSL: 'false',
        NODE_ENV: 'development'
      });

      expect(config.ssl).toBe(false);
      expect(config.connectionString).toBe('postgresql://user:pass@cloud.db.com:5432/db');
    });

    it('enables TLS with rejectUnauthorized: true when DATABASE_SSL is true', () => {
      const config = resolvePoolConfig({
        DATABASE_URL: dummyUrl,
        DATABASE_SSL: 'true',
        NODE_ENV: 'development'
      });

      expect(config.ssl).toEqual({ rejectUnauthorized: true });
      expect(config.connectionString).toBe('postgresql://postgres:postgres@localhost:5432/savelix_crm_test');
    });

    it('automatically enables TLS with rejectUnauthorized: true when connection string specifies sslmode=require', () => {
      const config = resolvePoolConfig({
        DATABASE_URL: 'postgresql://user:pass@cloud.db.com:5432/db?sslmode=require',
        NODE_ENV: 'production'
      });

      expect(config.ssl).toEqual({ rejectUnauthorized: true });
    });

    it('FATAL SECURITY VIOLATION: blocks rejectUnauthorized: false in production', () => {
      expect(() =>
        resolvePoolConfig({
          DATABASE_URL: 'postgresql://user:pass@cloud.db.com:5432/db',
          DATABASE_SSL: 'true',
          DATABASE_SSL_REJECT_UNAUTHORIZED: 'false',
          NODE_ENV: 'production'
        })
      ).toThrow(/FATAL SECURITY VIOLATION: DATABASE_SSL_REJECT_UNAUTHORIZED cannot be set to false in production/);
    });

    it('allows rejectUnauthorized: false only in non-production for self-signed test databases', () => {
      const config = resolvePoolConfig({
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
        DATABASE_SSL: 'true',
        DATABASE_SSL_REJECT_UNAUTHORIZED: 'false',
        NODE_ENV: 'development'
      });

      expect(config.ssl).toEqual({ rejectUnauthorized: false });
    });

    it('supports inline CA certificate via DATABASE_SSL_CA with rejectUnauthorized: true', () => {
      const dummyCa = '-----BEGIN CERTIFICATE-----\nMIIB...dummy...\n-----END CERTIFICATE-----';
      const config = resolvePoolConfig({
        DATABASE_URL: dummyUrl,
        DATABASE_SSL_CA: dummyCa,
        NODE_ENV: 'production'
      });

      expect(config.ssl).toEqual({
        rejectUnauthorized: true,
        ca: dummyCa
      });
    });

    it('supports inline CA certificate via alias DATABASE_CA_CERT', () => {
      const dummyCa = '-----BEGIN CERTIFICATE-----\nMIIB...alias...\n-----END CERTIFICATE-----';
      const config = resolvePoolConfig({
        DATABASE_URL: dummyUrl,
        DATABASE_CA_CERT: dummyCa,
        NODE_ENV: 'production'
      });

      expect(config.ssl).toEqual({
        rejectUnauthorized: true,
        ca: dummyCa
      });
    });

    it('supports reading CA bundle from file path via DATABASE_SSL_CA_PATH', () => {
      const tempCaPath = path.join(os.tmpdir(), `savelix-test-ca-${Date.now()}.pem`);
      const testCaContent = '-----BEGIN CERTIFICATE-----\nTEST_CA_BUNDLE_FILE\n-----END CERTIFICATE-----';
      fs.writeFileSync(tempCaPath, testCaContent, 'utf8');

      try {
        const config = resolvePoolConfig({
          DATABASE_URL: dummyUrl,
          DATABASE_SSL_CA_PATH: tempCaPath,
          NODE_ENV: 'production'
        });

        expect(config.ssl).toEqual({
          rejectUnauthorized: true,
          ca: testCaContent
        });
      } finally {
        if (fs.existsSync(tempCaPath)) {
          fs.unlinkSync(tempCaPath);
        }
      }
    });

    it('throws validation error when DATABASE_SSL_CA_PATH points to a non-existent file', () => {
      expect(() =>
        resolvePoolConfig({
          DATABASE_URL: dummyUrl,
          DATABASE_SSL_CA_PATH: '/non/existent/ca-bundle-12345.pem'
        })
      ).toThrow(/CA certificate file not found at path/);
    });
  });

  // =========================================================================
  // Suite 4: Invalid Configuration Validation (Startup Safeguards)
  // =========================================================================
  describe('4. Invalid Configuration Validation (Startup Safeguards)', () => {
    it('throws when DATABASE_URL is empty or missing', () => {
      expect(() =>
        resolvePoolConfig({
          DATABASE_URL: ''
        })
      ).toThrow('Database configuration error: DATABASE_URL is required and cannot be empty.');
    });

    it('throws when DATABASE_POOL_MIN is negative', () => {
      expect(() =>
        resolvePoolConfig({
          DATABASE_URL: dummyUrl,
          DATABASE_POOL_MIN: '-1'
        })
      ).toThrow('Database configuration error: DATABASE_POOL_MIN must be >= 0, received: -1');
    });

    it('throws when DATABASE_POOL_MAX is less than 1', () => {
      expect(() =>
        resolvePoolConfig({
          DATABASE_URL: dummyUrl,
          DATABASE_POOL_MAX: '0'
        })
      ).toThrow('Database configuration error: DATABASE_POOL_MAX must be >= 1, received: 0');
    });

    it('throws when DATABASE_POOL_MIN exceeds DATABASE_POOL_MAX', () => {
      expect(() =>
        resolvePoolConfig({
          DATABASE_URL: dummyUrl,
          DATABASE_POOL_MIN: '15',
          DATABASE_POOL_MAX: '10'
        })
      ).toThrow('Database configuration error: DATABASE_POOL_MIN (15) cannot exceed DATABASE_POOL_MAX (10).');
    });

    it('throws when DATABASE_CONNECTION_TIMEOUT_MS is 0 or negative', () => {
      expect(() =>
        resolvePoolConfig({
          DATABASE_URL: dummyUrl,
          DATABASE_CONNECTION_TIMEOUT_MS: '0'
        })
      ).toThrow('Database configuration error: DATABASE_CONNECTION_TIMEOUT_MS must be >= 1, received: 0');
    });

    it('throws when DATABASE_STATEMENT_TIMEOUT_MS is negative', () => {
      expect(() =>
        resolvePoolConfig({
          DATABASE_URL: dummyUrl,
          DATABASE_STATEMENT_TIMEOUT_MS: '-500'
        })
      ).toThrow('Database configuration error: DATABASE_STATEMENT_TIMEOUT_MS must be >= 0, received: -500');
    });

    it('throws when DATABASE_POOL_IDLE_TIMEOUT_MS is negative', () => {
      expect(() =>
        resolvePoolConfig({
          DATABASE_URL: dummyUrl,
          DATABASE_POOL_IDLE_TIMEOUT_MS: '-1000'
        })
      ).toThrow('Database configuration error: DATABASE_POOL_IDLE_TIMEOUT_MS must be >= 0, received: -1000');
    });

    it('throws when timeout values are not valid integers', () => {
      expect(() =>
        resolvePoolConfig({
          DATABASE_URL: dummyUrl,
          DATABASE_CONNECTION_TIMEOUT_MS: 'abc'
        })
      ).toThrow('Database configuration error: DATABASE_CONNECTION_TIMEOUT_MS must be a valid integer, received: abc');
    });
  });

  // =========================================================================
  // Suite 5: Connection Failure, Timeouts & Transaction Error Handling
  // =========================================================================
  describe('5. Connection Failure, Timeouts & Transaction Handling', () => {
    it('times out and fails within finite connection timeout when connecting to an unreachable host', async () => {
      // Ephemeral closed port with 50ms connection timeout
      const unreachablePool = new pg.Pool({
        connectionString: 'postgresql://postgres:postgres@127.0.0.1:59999/savelix_crm_test',
        connectionTimeoutMillis: 50
      });

      const start = Date.now();
      try {
        await unreachablePool.connect();
        expect.unreachable('Should have failed to connect');
      } catch (err: unknown) {
        const elapsed = Date.now() - start;
        expect(err).toBeDefined();
        // Should fail quickly (well under 5 seconds), never hanging indefinitely
        expect(elapsed).toBeLessThan(5000);
      } finally {
        await unreachablePool.end().catch(() => {});
      }
    });

    it('executes successful transaction lifecycle (BEGIN -> COMMIT)', async () => {
      const mockQuery = vi.fn().mockImplementation(async (sql: string) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
          return { rows: [] };
        }
        return { rows: [{ result: 42 }] };
      });

      const mockRelease = vi.fn();
      const mockClient = {
        query: mockQuery,
        release: mockRelease
      } as unknown as pg.PoolClient;

      const mockPool = {
        connect: vi.fn().mockResolvedValue(mockClient),
        end: vi.fn().mockResolvedValue(undefined)
      } as unknown as pg.Pool;

      setPoolForTesting(mockPool);

      const result = await withTransaction(async (client) => {
        const res = await client.query('SELECT 42 as result');
        return res.rows[0].result;
      });

      expect(result).toBe(42);
      expect(mockQuery).toHaveBeenNthCalledWith(1, 'BEGIN');
      expect(mockQuery).toHaveBeenNthCalledWith(2, 'SELECT 42 as result');
      expect(mockQuery).toHaveBeenNthCalledWith(3, 'COMMIT');
      expect(mockRelease).toHaveBeenCalledWith(undefined);
    });

    it('executes ROLLBACK and releases client when transaction callback fails', async () => {
      const mockQuery = vi.fn().mockImplementation(async (sql: string) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
          return { rows: [] };
        }
        throw new Error('Business logic failure');
      });

      const mockRelease = vi.fn();
      const mockClient = {
        query: mockQuery,
        release: mockRelease
      } as unknown as pg.PoolClient;

      const mockPool = {
        connect: vi.fn().mockResolvedValue(mockClient),
        end: vi.fn().mockResolvedValue(undefined)
      } as unknown as pg.Pool;

      setPoolForTesting(mockPool);

      await expect(
        withTransaction(async (client) => {
          await client.query('INSERT INTO leads...');
        })
      ).rejects.toThrow('Business logic failure');

      expect(mockQuery).toHaveBeenCalledWith('ROLLBACK');
      expect(mockRelease).toHaveBeenCalledWith(undefined);
    });

    it('destroys client via release(true) when ROLLBACK itself fails', async () => {
      const mockQuery = vi.fn().mockImplementation(async (sql: string) => {
        if (sql === 'BEGIN') return { rows: [] };
        if (sql === 'ROLLBACK') throw new Error('Broken connection on rollback');
        throw new Error('Original query error');
      });

      const mockRelease = vi.fn();
      const mockClient = {
        query: mockQuery,
        release: mockRelease
      } as unknown as pg.PoolClient;

      const mockPool = {
        connect: vi.fn().mockResolvedValue(mockClient),
        end: vi.fn().mockResolvedValue(undefined)
      } as unknown as pg.Pool;

      setPoolForTesting(mockPool);

      await expect(
        withTransaction(async (client) => {
          await client.query('SELECT 1');
        })
      ).rejects.toThrow('Original query error');

      // Client must be destroyed from pool because rollback failed (connection broken)
      expect(mockRelease).toHaveBeenCalledWith(true);
    });

    it('re-throws sanitized error when connect() fails in withTransaction', async () => {
      const mockPool = {
        connect: vi.fn().mockRejectedValue(new Error('Connection to postgresql://user:Secret123@host:5432/db failed')),
        end: vi.fn().mockResolvedValue(undefined)
      } as unknown as pg.Pool;

      setPoolForTesting(mockPool);

      await expect(
        withTransaction(async () => {})
      ).rejects.toThrow('Connection to postgresql://user:*****@host:5432/db failed');
    });
  });

  // =========================================================================
  // Suite 6: Secret Redaction in Error Messages & Logs
  // =========================================================================
  describe('6. Secret Redaction in Error Messages & Logs', () => {
    it('redacts database passwords in URI connection strings', () => {
      const msg = 'Failed to connect: postgresql://admin:SuperSecretPassword123!@db.host.com:5432/savelix';
      const redacted = redactDatabaseSecrets(msg);
      expect(redacted).toBe('Failed to connect: postgresql://admin:*****@db.host.com:5432/savelix');
      expect(redacted).not.toContain('SuperSecretPassword123!');
    });

    it('redacts key-value passwords in error strings', () => {
      const msg = 'Error: connection string contains password="MyTopSecretPassword" host=db.host.com';
      const redacted = redactDatabaseSecrets(msg);
      expect(redacted).toBe('Error: connection string contains password="*****" host=db.host.com');
      expect(redacted).not.toContain('MyTopSecretPassword');
    });

    it('redacts inline certificates and private keys', () => {
      const raw = 'Loaded cert: -----BEGIN CERTIFICATE-----\nABC12345SECRET\n-----END CERTIFICATE-----';
      const redacted = redactDatabaseSecrets(raw);
      expect(redacted).toBe('Loaded cert: -----BEGIN CERTIFICATE-----[REDACTED]-----END CERTIFICATE-----');
      expect(redacted).not.toContain('ABC12345SECRET');
    });

    it('sanitizes Error message and stack trace', () => {
      const err = new Error('Database down: postgresql://savelix_user:SecretP@ss99@db:5432/prod');
      const sanitized = sanitizeDatabaseError(err);
      expect(sanitized.message).toBe('Database down: postgresql://savelix_user:*****@db:5432/prod');
      expect(sanitized.message).not.toContain('SecretP@ss99');
      if (sanitized.stack) {
        expect(sanitized.stack).not.toContain('SecretP@ss99');
      }
    });

    it('logs sanitized error on unexpected pool idle client error', () => {
      const loggerErrorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});

      // Instantiate a pool and trigger idle error event
      const customPool = new pg.Pool({
        connectionString: dummyUrl,
        connectionTimeoutMillis: 5000
      });
      setPoolForTesting(customPool);

      const p = getPool();
      p.emit('error', new Error('Idle client dropped: postgresql://app_user:LeakPass777@db:5432/prod'));

      expect(loggerErrorSpy).toHaveBeenCalledTimes(1);
      const logCall = loggerErrorSpy.mock.calls[0];
      expect(logCall[0]).toContain('Unexpected idle client error in PostgreSQL pool');
      expect(JSON.stringify(logCall[1])).not.toContain('LeakPass777');
      expect(JSON.stringify(logCall[1])).toContain('*****');
    });
  });
});

