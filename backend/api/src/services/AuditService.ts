import type pg from 'pg';
import { getPool } from '../db/pool.js';
import { logger } from '../utils/logger.js';
import { sha256 } from '../crypto/tokens.js';

export interface AuditEventParams {
  actorType: 'admin_user' | 'monitoring_service' | 'system';
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  outcome?: 'SUCCESS' | 'FAILURE';
  errorCode?: string | null;
  details?: Record<string, unknown>;
  client?: pg.PoolClient;
}

export class AuditService {
  public static async recordEvent(params: AuditEventParams): Promise<void> {
    const {
      actorType,
      actorId,
      action,
      targetType,
      targetId,
      ipAddress,
      userAgent,
      outcome = 'SUCCESS',
      errorCode = null,
      details = {},
      client
    } = params;

    const ipHashed = ipAddress ? sha256(ipAddress) : null;

    logger.audit(action, {
      actorType,
      actorId,
      targetType,
      targetId,
      outcome,
      errorCode,
      details
    });

    const queryText = `
      INSERT INTO audit_logs (
        actor_type, actor_id, action, target_type, target_id,
        ip_address_hashed, user_agent, outcome, error_code, details
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    `;

    const values = [
      actorType,
      actorId,
      action,
      targetType,
      targetId,
      ipHashed,
      userAgent ?? null,
      outcome,
      errorCode,
      JSON.stringify(details)
    ];

    try {
      if (client) {
        await client.query(queryText, values);
      } else {
        const pool = getPool();
        await pool.query(queryText, values);
      }
    } catch (err) {
      // Audit log failures must be logged with high priority without crashing callers
      logger.error('Failed to persist audit log record', err, { action, actorId, targetId });
    }
  }

  /**
   * Retrieves paginated audit log entries using exactly 1 SQL query.
   * Compatible with both PostgreSQL 15+ and pg-mem in-memory test database.
   */
  public static async getAuditLogs(params: { limit?: number; offset?: number } = {}): Promise<{
    logs: Array<{
      id: string;
      timestamp: string;
      actor_type: string;
      actor_id: string;
      action: string;
      target_type: string;
      target_id: string;
      outcome: string;
      error_code: string | null;
      details: Record<string, unknown>;
    }>;
    total: number;
    has_more: boolean;
  }> {
    const limit = Math.min(100, Math.max(1, params.limit || 10));
    const offset = Math.max(0, params.offset || 0);
    const pool = getPool();

    const result = await pool.query<{
      id: string | null;
      timestamp: Date | null;
      actor_type: string | null;
      actor_id: string | null;
      action: string | null;
      target_type: string | null;
      target_id: string | null;
      outcome: string | null;
      error_code: string | null;
      details: Record<string, unknown> | null;
      total: string | number;
    }>(
      `WITH data_rows AS (
        SELECT id, timestamp, actor_type, actor_id, action, target_type, target_id, outcome, error_code, details
        FROM audit_logs
        ORDER BY timestamp DESC, id DESC
        LIMIT $1 OFFSET $2
      ),
      total_rows AS (
        SELECT COUNT(*) AS total FROM audit_logs
      )
      SELECT d.*, t.total
      FROM total_rows t
      LEFT JOIN data_rows d ON true`,
      [limit, offset]
    );

    const rows = result.rows;
    if (rows.length === 0 || rows[0].id === null) {
      const total = rows.length > 0 && rows[0].total != null ? parseInt(String(rows[0].total), 10) : 0;
      return { logs: [], total, has_more: false };
    }

    const total = parseInt(String(rows[0].total), 10);
    const logs = rows.map(row => ({
      id: row.id!,
      timestamp: new Date(row.timestamp!).toISOString(),
      actor_type: row.actor_type!,
      actor_id: row.actor_id!,
      action: row.action!,
      target_type: row.target_type!,
      target_id: row.target_id!,
      outcome: row.outcome!,
      error_code: row.error_code,
      details: row.details || {}
    }));

    const has_more = offset + logs.length < total;
    return { logs, total, has_more };
  }

  /**
   * Retrieves recent audit log entries for authorized admin inspection.
   */
  public static async getRecentLogs(limit = 25): Promise<Array<{
    id: string;
    timestamp: string;
    actor_type: string;
    actor_id: string;
    action: string;
    target_type: string;
    target_id: string;
    outcome: string;
    error_code: string | null;
    details: Record<string, unknown>;
  }>> {
    const res = await this.getAuditLogs({ limit, offset: 0 });
    return res.logs;
  }
}

