import type pg from 'pg';
import { getPool, withTransaction } from '../db/pool.js';
import { sha256, generateSecureToken, timingSafeMatch } from '../crypto/tokens.js';
import { LeadService } from './LeadService.js';
import { IdempotencyService } from './IdempotencyService.js';
import { AuditService } from './AuditService.js';
import { AppError, NotFoundError, UnauthorizedError, ConflictError, ValidationError } from '../errors/AppError.js';
import type { LeadStatus, ServiceOffering } from '@savelix/shared-types';

export interface ServiceAccountRecord {
  id: string;
  service_name: string;
  client_id: string;
  secret_hash: string;
  previous_secret_hash: string | null;
  previous_secret_expires_at: Date | null;
  role: string;
  permitted_scopes: string[];
  is_active: boolean;
  rate_limit_per_minute: number;
  last_used_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface MonitoringLeadItem {
  id: string;
  reference_code: string;
  full_name: string;
  phone: string;
  email: string | null;
  service_requested: ServiceOffering;
  canonical_status: LeadStatus;
  version: number;
  created_at: string;
  updated_at: string;
}

export class MonitoringService {
  /**
   * Authenticates an M2M client using X-API-Key header (<client_id>.<secret>).
   * Supports zero-downtime key rotation via previous_secret_hash grace period.
   */
  public static async authenticateApiKey(apiKeyHeader: string | undefined): Promise<ServiceAccountRecord> {
    if (!apiKeyHeader || !apiKeyHeader.includes('.')) {
      throw new UnauthorizedError('Missing or malformed X-API-Key header. Expected format: <client_id>.<secret>', 'INVALID_API_KEY');
    }

    const firstDotIndex = apiKeyHeader.indexOf('.');
    const clientId = apiKeyHeader.substring(0, firstDotIndex).trim();
    const secret = apiKeyHeader.substring(firstDotIndex + 1).trim();

    if (!clientId || !secret) {
      throw new UnauthorizedError('Invalid X-API-Key header structure.', 'INVALID_API_KEY');
    }

    const pool = getPool();
    const result = await pool.query<ServiceAccountRecord>(
      `SELECT * FROM api_service_accounts WHERE client_id = $1`,
      [clientId]
    );

    if (result.rows.length === 0) {
      throw new UnauthorizedError('Invalid API key or service account not found.', 'INVALID_API_KEY');
    }

    const account = result.rows[0];

    if (!account.is_active) {
      throw new UnauthorizedError('Service account is inactive or revoked.', 'REVOKED_API_KEY');
    }

    const computedHash = sha256(secret);

    // 1. Primary active secret check (timing-safe)
    let isMatch = timingSafeMatch(account.secret_hash, computedHash);

    // 2. If primary doesn't match, check rotation grace period
    if (!isMatch && account.previous_secret_hash && account.previous_secret_expires_at) {
      const graceExpires = new Date(account.previous_secret_expires_at);
      if (new Date() < graceExpires) {
        isMatch = timingSafeMatch(account.previous_secret_hash, computedHash);
      }
    }

    if (!isMatch) {
      throw new UnauthorizedError('Invalid API key secret.', 'INVALID_API_KEY');
    }

    // Touch last_used_at timestamp
    await pool.query('UPDATE api_service_accounts SET last_used_at = CURRENT_TIMESTAMP WHERE id = $1', [account.id]);

    return account;
  }

  /**
   * Fetches active triage queue for Leads Monitoring app.
   * Strips all internal clinical notes, IP hash, and marketing attribution.
   */
  public static async getTriageQueue(): Promise<MonitoringLeadItem[]> {
    const pool = getPool();
    const query = `
      SELECT id, reference_code, full_name, phone, email, service_requested,
             canonical_status, version, created_at, updated_at
      FROM leads
      WHERE canonical_status::text IN ('new', 'contacted', 'follow_up', 'unreachable')
        AND is_anonymized IS NOT TRUE
      ORDER BY created_at ASC
      LIMIT 200
    `;

    const result = await pool.query<{
      id: string;
      reference_code: string;
      full_name: string;
      phone: string;
      email: string | null;
      service_requested: ServiceOffering;
      canonical_status: LeadStatus;
      version: number;
      created_at: Date;
      updated_at: Date;
    }>(query);

    return result.rows.map(row => ({
      id: row.id,
      reference_code: row.reference_code,
      full_name: row.full_name,
      phone: row.phone,
      email: row.email,
      service_requested: row.service_requested,
      canonical_status: row.canonical_status,
      version: row.version,
      created_at: new Date(row.created_at).toISOString(),
      updated_at: new Date(row.updated_at).toISOString()
    }));
  }

  /**
   * Updates lead status from the Leads Monitoring application.
   * Persists changes to canonical lead record, enforces state machine,
   * optimistic locking, status history audit, and distributed idempotency.
   */
  public static async updateMonitoringLeadStatus(
    leadId: string,
    newStatus: LeadStatus,
    version: number,
    reason: string | undefined,
    externalAgentId: string | undefined,
    serviceAccount: ServiceAccountRecord,
    idempotencyKey?: string
  ): Promise<{ response: unknown; replayed: boolean; statusCode: number }> {
    const payload = { status: newStatus, version, reason, external_agent_id: externalAgentId };

    let idemCheck: { replayed: boolean; status?: number; body?: unknown; requestHash: string } | null = null;
    if (idempotencyKey) {
      idemCheck = await IdempotencyService.checkKey(
        idempotencyKey,
        'PATCH',
        `/api/v1/monitoring/leads/${leadId}/status`,
        payload
      );

      if (idemCheck.replayed) {
        return {
          response: idemCheck.body,
          replayed: true,
          statusCode: idemCheck.status || 200
        };
      }
    }

    const updateResult = await LeadService.updateLeadStatus(
      leadId,
      newStatus,
      version,
      reason || 'Status update submitted by Leads Monitoring application',
      { external_agent_id: externalAgentId || null },
      {
        type: 'monitoring_service',
        id: serviceAccount.service_name
      }
    );

    const responseBody = {
      success: true,
      data: updateResult
    };

    if (idempotencyKey && idemCheck) {
      await IdempotencyService.saveResponse(
        idempotencyKey,
        idemCheck.requestHash,
        200,
        responseBody
      );
    }

    return {
      response: responseBody,
      replayed: false,
      statusCode: 200
    };
  }

  // =========================================================================
  // Super Admin Service Account Management
  // =========================================================================

  /**
   * Lists all provisioned service accounts (secrets are never returned).
   */
  public static async listServiceAccounts(): Promise<Array<{
    id: string;
    service_name: string;
    client_id: string;
    role: string;
    permitted_scopes: string[];
    is_active: boolean;
    rate_limit_per_minute: number;
    previous_secret_expires_at: string | null;
    last_used_at: string | null;
    created_at: string;
  }>> {
    const pool = getPool();
    const result = await pool.query<ServiceAccountRecord>(
      `SELECT id, service_name, client_id, role, permitted_scopes, is_active,
              rate_limit_per_minute, previous_secret_expires_at, last_used_at, created_at, updated_at
       FROM api_service_accounts
       ORDER BY created_at DESC`
    );

    return result.rows.map(row => ({
      id: row.id,
      service_name: row.service_name,
      client_id: row.client_id,
      role: row.role,
      permitted_scopes: row.permitted_scopes,
      is_active: row.is_active,
      rate_limit_per_minute: row.rate_limit_per_minute,
      previous_secret_expires_at: row.previous_secret_expires_at ? new Date(row.previous_secret_expires_at).toISOString() : null,
      last_used_at: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
      created_at: new Date(row.created_at).toISOString()
    }));
  }

  /**
   * Provisions a new service account with primary secret key (displayed ONCE).
   */
  public static async createServiceAccount(
    serviceName: string,
    rateLimitPerMinute: number = 120,
    permittedScopes: string[] = ['leads:read', 'leads:status_write'],
    actor?: { id: string; role: string }
  ): Promise<{
    id: string;
    service_name: string;
    client_id: string;
    api_key: string;
    role: string;
    permitted_scopes: string[];
    rate_limit_per_minute: number;
    is_active: boolean;
    message: string;
  }> {
    if (!serviceName || serviceName.trim() === '') {
      throw new ValidationError('Service name is required.');
    }

    const clientId = `svc_${generateSecureToken(8)}`;
    const secret = `svx_sec_${generateSecureToken(24)}`;
    const secretHash = sha256(secret);

    const pool = getPool();

    // Check for duplicate service name
    const existing = await pool.query('SELECT id FROM api_service_accounts WHERE service_name = $1', [serviceName.trim()]);
    if (existing.rows.length > 0) {
      throw new ConflictError(`A service account with name '${serviceName.trim()}' already exists.`, 'DUPLICATE_SERVICE_NAME');
    }

    const insertResult = await pool.query<{ id: string; service_name: string; client_id: string; role: string; permitted_scopes: string[]; rate_limit_per_minute: number; is_active: boolean }>(
      `INSERT INTO api_service_accounts (
        service_name, client_id, secret_hash, role, permitted_scopes, rate_limit_per_minute, is_active
      ) VALUES ($1, $2, $3, 'monitoring_service', $4, $5, TRUE)
      RETURNING id, service_name, client_id, role, permitted_scopes, rate_limit_per_minute, is_active`,
      [serviceName.trim(), clientId, secretHash, permittedScopes, rateLimitPerMinute]
    );

    const created = insertResult.rows[0];

    if (actor) {
      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: actor.id,
        action: 'service_account.created',
        targetType: 'service_account',
        targetId: created.id,
        outcome: 'SUCCESS',
        details: { service_name: created.service_name, client_id: created.client_id }
      });
    }

    return {
      id: created.id,
      service_name: created.service_name,
      client_id: created.client_id,
      api_key: `${created.client_id}.${secret}`,
      role: created.role,
      permitted_scopes: created.permitted_scopes,
      rate_limit_per_minute: created.rate_limit_per_minute,
      is_active: created.is_active ?? true,
      message: 'Store this API key securely. It will never be displayed or accessible again.'
    };
  }

  /**
   * Rotates a service account's secret key with a zero-downtime grace period.
   */
  public static async rotateServiceAccountSecret(
    accountId: string,
    gracePeriodHours: number = 48,
    actor?: { id: string; role: string }
  ): Promise<{
    client_id: string;
    api_key: string;
    previous_key_expires_at: string;
    grace_period_hours: number;
  }> {
    const pool = getPool();
    const accountResult = await pool.query<ServiceAccountRecord>(
      'SELECT * FROM api_service_accounts WHERE id = $1',
      [accountId]
    );

    if (accountResult.rows.length === 0) {
      throw new NotFoundError('Service account not found');
    }

    const account = accountResult.rows[0];

    const newSecret = `svx_sec_${generateSecureToken(24)}`;
    const newSecretHash = sha256(newSecret);

    const graceMs = gracePeriodHours * 60 * 60 * 1000;
    const previousExpiresAt = new Date(Date.now() + graceMs);

    await pool.query(
      `UPDATE api_service_accounts 
       SET previous_secret_hash = secret_hash,
           previous_secret_expires_at = $1,
           secret_hash = $2,
           updated_at = CURRENT_TIMESTAMP 
       WHERE id = $3`,
      [previousExpiresAt, newSecretHash, accountId]
    );

    if (actor) {
      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: actor.id,
        action: 'service_account.rotated',
        targetType: 'service_account',
        targetId: account.id,
        outcome: 'SUCCESS',
        details: {
          client_id: account.client_id,
          grace_period_hours: gracePeriodHours,
          previous_expires_at: previousExpiresAt.toISOString()
        }
      });
    }

    return {
      client_id: account.client_id,
      api_key: `${account.client_id}.${newSecret}`,
      previous_key_expires_at: previousExpiresAt.toISOString(),
      grace_period_hours: gracePeriodHours
    };
  }

  /**
   * Immediately revokes a service account.
   */
  public static async revokeServiceAccount(
    accountId: string,
    actor?: { id: string; role: string }
  ): Promise<void> {
    const pool = getPool();
    const result = await pool.query(
      'UPDATE api_service_accounts SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING id, client_id',
      [accountId]
    );

    if (result.rows.length === 0) {
      throw new NotFoundError('Service account not found');
    }

    if (actor) {
      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: actor.id,
        action: 'service_account.revoked',
        targetType: 'service_account',
        targetId: accountId,
        outcome: 'SUCCESS',
        details: { client_id: result.rows[0].client_id }
      });
    }
  }
}
