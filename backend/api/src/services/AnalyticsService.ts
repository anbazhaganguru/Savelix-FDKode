import crypto from 'node:crypto';
import type pg from 'pg';
import { getPool, withTransaction } from '../db/pool.js';
import { getConfig } from '../config/env.js';
import { encryptClinicalNotes, decryptClinicalNotes } from '../crypto/encryption.js';
import { sha256 } from '../crypto/tokens.js';
import { AuditService } from './AuditService.js';
import {
  SocialCsvParserService,
  INSTAGRAM_TARGET_ACCOUNT_ID,
  INSTAGRAM_TARGET_USERNAME
} from './SocialCsvParserService.js';
import { AppError, UnauthorizedError } from '../errors/AppError.js';
import type {
  AnalyticsSourceType,
  CsvImportMode,
  InstagramAnalyticsReport,
  InstagramPostSnapshotItem,
  MetricGranularity,
  SocialCsvImportHistoryItem,
  SocialCsvImportResponse,
  SocialCsvPlatform,
  SyncHealth,
  YouTubeAnalyticsReport,
  YouTubeDailyViewItem,
  YouTubePeriodTotalsItem,
  YouTubeVideoMetricItem
} from '@savelix/shared-types';

export interface AnalyticsSourceOverview {
  source_type: AnalyticsSourceType;
  display_name: string;
  is_enabled: boolean;
  sync_status: SyncHealth;
  last_successful_sync_at: string | null;
  error_details: string | null;
  metrics_summary: Record<string, number> | null;
  latest_sync?: {
    status: string;
    started_at: string;
    completed_at: string | null;
    records_ingested: number;
  } | null;
}

export interface OAuthStatePayload {
  userId: string;
  platform: 'meta' | 'google';
  timestamp: number;
  nonce: string;
}

export class AnalyticsService {
  private static readonly DEFAULT_SOURCES: Array<{
    source_type: AnalyticsSourceType;
    display_name: string;
  }> = [
    { source_type: 'meta_organic', display_name: 'Facebook & Legacy Meta (OAuth)' },
    { source_type: 'meta_ads', display_name: 'Meta Paid Ads (Campaign Attribution)' },
    { source_type: 'instagram', display_name: 'Instagram Clinical Outreach (CSV)' },
    { source_type: 'youtube', display_name: 'YouTube Clinical Outreach & Analytics' },
    { source_type: 'ga4', display_name: 'Google Analytics 4 (Web Traffic)' }
  ];

  /**
   * Generates a tamper-proof anti-CSRF state token for OAuth flows.
   */
  public static generateOAuthState(platform: 'meta' | 'google', userId: string): string {
    const config = getConfig();
    const secret = config.SESSION_SECRET || config.CSRF_SECRET || 'savelix_oauth_secret_salt_32bytes';
    const payload: OAuthStatePayload = {
      userId,
      platform,
      timestamp: Date.now(),
      nonce: crypto.randomBytes(16).toString('hex')
    };

    const payloadBase64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = crypto
      .createHmac('sha256', secret)
      .update(payloadBase64)
      .digest('base64url');

    return `${payloadBase64}.${signature}`;
  }

  /**
   * Validates anti-CSRF state token received in OAuth callbacks.
   */
  public static verifyOAuthState(state: string, expectedPlatform: 'meta' | 'google'): OAuthStatePayload {
    const config = getConfig();
    const secret = config.SESSION_SECRET || config.CSRF_SECRET || 'savelix_oauth_secret_salt_32bytes';

    const parts = state.split('.');
    if (parts.length !== 2) {
      throw new AppError('Invalid OAuth state parameter format.', 400, 'INVALID_OAUTH_STATE');
    }

    const [payloadBase64, providedSig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(payloadBase64)
      .digest('base64url');

    if (!crypto.timingSafeEqual(Buffer.from(providedSig), Buffer.from(expectedSig))) {
      throw new UnauthorizedError('OAuth state signature verification failed.', 'OAUTH_CSRF_DETECTED');
    }

    let payload: OAuthStatePayload;
    try {
      payload = JSON.parse(Buffer.from(payloadBase64, 'base64url').toString('utf8'));
    } catch {
      throw new AppError('Malformed OAuth state payload.', 400, 'INVALID_OAUTH_STATE');
    }

    // 10 minute expiry window
    if (Date.now() - payload.timestamp > 10 * 60 * 1000) {
      throw new AppError('OAuth authorization session expired. Please retry.', 400, 'OAUTH_STATE_EXPIRED');
    }

    if (payload.platform !== expectedPlatform) {
      throw new AppError(`OAuth platform mismatch: expected ${expectedPlatform}, got ${payload.platform}`, 400, 'OAUTH_PLATFORM_MISMATCH');
    }

    return payload;
  }

  /**
   * Generates official OAuth authorization initiation URLs.
   */
  public static getOAuthUrl(
    platform: 'meta' | 'google',
    redirectBaseUrl: string,
    userId: string
  ): { url: string; platform: string; scopes: string[]; isConfigured: boolean } {
    const state = this.generateOAuthState(platform, userId);
    const redirectUri = `${redirectBaseUrl}/api/v1/crm/analytics/oauth/${platform}/callback`;

    if (platform === 'meta') {
      const appId = process.env.META_APP_ID || '';
      const scopes = [
        'instagram_basic',
        'instagram_manage_insights',
        'pages_show_list',
        'pages_read_engagement',
        'read_insights'
      ];
      const isConfigured = Boolean(appId && process.env.META_APP_SECRET);

      const url = appId
        ? `https://www.facebook.com/v21.0/dialog/oauth?client_id=${encodeURIComponent(appId)}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}&scope=${encodeURIComponent(scopes.join(','))}&response_type=code`
        : '';

      return { url, platform: 'meta', scopes, isConfigured };
    }

    if (platform === 'google') {
      const clientId = process.env.GOOGLE_CLIENT_ID || '';
      const scopes = [
        'https://www.googleapis.com/auth/youtube.readonly',
        'https://www.googleapis.com/auth/yt-analytics.readonly'
      ];
      const isConfigured = Boolean(clientId && process.env.GOOGLE_CLIENT_SECRET);

      const url = clientId
        ? `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(scopes.join(' '))}&access_type=offline&prompt=consent&state=${encodeURIComponent(state)}`
        : '';

      return { url, platform: 'google', scopes, isConfigured };
    }

    throw new AppError(`Unsupported analytics platform: ${platform}`, 400, 'UNSUPPORTED_PLATFORM');
  }

  private static async hasMigration004Schema(executor: pg.Pool | pg.PoolClient): Promise<boolean> {
    const tableRes = await executor.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name = 'analytics_csv_imports'`
    );
    if (tableRes.rows.length === 0) {
      return false;
    }

    const columnRes = await executor.query<{ column_name: string }>(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'analytics_metric_records'
         AND column_name = 'last_import_id'`
    );
    if (columnRes.rows.length === 0) {
      return false;
    }

    try {
      await executor.query(
        `SELECT 'instagram'::analytics_source_type AS ig, 'period'::metric_granularity AS p`
      );
    } catch {
      return false;
    }

    return true;
  }

  private static async assertMigration004Schema(): Promise<pg.Pool> {
    const pool = getPool();
    const ready = await this.hasMigration004Schema(pool);
    if (!ready) {
      throw new AppError(
        'Social CSV analytics requires Migration 004 to be applied.',
        503,
        'MIGRATION_004_REQUIRED'
      );
    }
    return pool;
  }

  /**
   * Retrieves overview and sync status for all analytics channels.
   */
  public static async getOverview(): Promise<{ sources: AnalyticsSourceOverview[] }> {
    const pool = getPool();
    const has004 = await this.hasMigration004Schema(pool);
    const defaultSources = has004
      ? this.DEFAULT_SOURCES
      : this.DEFAULT_SOURCES.filter((def) => def.source_type !== 'instagram');

    // 1. Ensure source records exist in database
    for (const def of defaultSources) {
      await pool.query(
        `INSERT INTO analytics_sources (source_type, display_name, is_enabled, sync_status)
         VALUES ($1, $2, FALSE, 'NOT_CONFIGURED')
         ON CONFLICT (source_type) DO NOTHING`,
        [def.source_type, def.display_name]
      );
    }

    // 2. Fetch all sources with latest sync history
    const sourcesResult = await pool.query<{
      id: string;
      source_type: AnalyticsSourceType;
      display_name: string;
      is_enabled: boolean;
      sync_status: SyncHealth;
      last_successful_sync_at: Date | null;
      error_details: string | null;
    }>(
      `SELECT id, source_type, display_name, is_enabled, sync_status, last_successful_sync_at, error_details
       FROM analytics_sources
       ORDER BY created_at ASC`
    );

    const sources: AnalyticsSourceOverview[] = [];

    for (const src of sourcesResult.rows) {
      // Fetch latest sync history record
      const syncResult = await pool.query<{
        status: string;
        started_at: Date;
        completed_at: Date | null;
        records_ingested: number;
      }>(
        `SELECT status, started_at, completed_at, records_ingested
         FROM analytics_sync_history
         WHERE source_id = $1
         ORDER BY started_at DESC
         LIMIT 1`,
        [src.id]
      );

      // Fetch summary metric values for this source without double-counting snapshots or granularities
      const metricsSummary: Record<string, number> = {};
      if (has004 && src.source_type === 'instagram') {
        const snapRes = await pool.query<{
          metric_key: string;
          metric_value: string | number;
          dimensions: Record<string, unknown>;
          reporting_period_start: Date | string;
        }>(
          `SELECT metric_key, metric_value, dimensions, reporting_period_start
           FROM analytics_metric_records
           WHERE source_id = $1
             AND last_import_id IS NOT NULL
             AND granularity = 'lifetime'`,
          [src.id]
        );
        const targetRows = snapRes.rows.filter(
          (row) => String(row.dimensions?.account_id || '') === INSTAGRAM_TARGET_ACCOUNT_ID
        );
        const latestSnapshot = targetRows
          .map((row) => this.toIsoDate(row.reporting_period_start))
          .filter((date): date is string => Boolean(date))
          .sort((a, b) => b.localeCompare(a))[0];
        if (latestSnapshot) {
          for (const row of targetRows) {
            if (this.toIsoDate(row.reporting_period_start) !== latestSnapshot) continue;
            metricsSummary[row.metric_key] = (metricsSummary[row.metric_key] || 0) + Number(row.metric_value);
          }
        }
      } else if (has004 && src.source_type === 'youtube') {
        const ytDailyRes = await pool.query<{
          metric_value: string | number;
          dimensions: Record<string, unknown>;
        }>(
          `SELECT metric_value, dimensions
           FROM analytics_metric_records
           WHERE source_id = $1
             AND last_import_id IS NOT NULL
             AND granularity = 'daily'
             AND metric_key = 'views'`,
          [src.id]
        );
        const channelRows = ytDailyRes.rows.filter((r) => r.dimensions?.scope === 'channel_total');
        if (channelRows.length > 0) {
          metricsSummary['views'] = channelRows.reduce((sum, r) => sum + Number(r.metric_value), 0);
        }
      } else {
        const metricsResult = await pool.query<{
          metric_key: string;
          total_value: string | number;
        }>(
          `SELECT metric_key, SUM(metric_value) AS total_value
           FROM analytics_metric_records
           WHERE source_id = $1
           GROUP BY metric_key`,
          [src.id]
        );
        for (const m of metricsResult.rows) {
          metricsSummary[m.metric_key] = Number(m.total_value);
        }
      }

      const latestSync = syncResult.rows[0];

      sources.push({
        source_type: src.source_type,
        display_name: src.display_name,
        is_enabled: src.is_enabled,
        sync_status: src.sync_status,
        last_successful_sync_at: src.last_successful_sync_at ? src.last_successful_sync_at.toISOString() : null,
        error_details: src.error_details,
        metrics_summary: Object.keys(metricsSummary).length > 0 ? metricsSummary : null,
        latest_sync: latestSync ? {
          status: latestSync.status,
          started_at: latestSync.started_at.toISOString(),
          completed_at: latestSync.completed_at ? latestSync.completed_at.toISOString() : null,
          records_ingested: latestSync.records_ingested
        } : null
      });
    }

    return { sources };
  }

  /**
   * Handles OAuth callback, exchanging code for tokens and encrypting at rest.
   */
  public static async handleOAuthCallback(
    platform: 'meta' | 'google',
    code: string,
    state: string,
    redirectBaseUrl: string
  ): Promise<{ success: boolean; platform: string; message: string }> {
    const statePayload = this.verifyOAuthState(state, platform);
    const pool = getPool();

    const redirectUri = `${redirectBaseUrl}/api/v1/crm/analytics/oauth/${platform}/callback`;

    if (platform === 'meta') {
      const appId = process.env.META_APP_ID;
      const appSecret = process.env.META_APP_SECRET;

      if (!appId || !appSecret) {
        throw new AppError(
          'Meta App credentials (META_APP_ID / META_APP_SECRET) are not configured in backend environment.',
          400,
          'OAUTH_CREDENTIALS_MISSING'
        );
      }

      // Step 1: Exchange code for short-lived user token
      const tokenUrl = new URL('https://graph.facebook.com/v21.0/oauth/access_token');
      tokenUrl.searchParams.set('client_id', appId);
      tokenUrl.searchParams.set('client_secret', appSecret);
      tokenUrl.searchParams.set('redirect_uri', redirectUri);
      tokenUrl.searchParams.set('code', code);

      const tokenRes = await fetch(tokenUrl.toString());
      const tokenData = await tokenRes.json() as { access_token?: string; error?: { message: string } };

      if (!tokenRes.ok || !tokenData.access_token) {
        throw new AppError(
          tokenData.error?.message || 'Failed to exchange Meta authorization code.',
          400,
          'OAUTH_TOKEN_EXCHANGE_FAILED'
        );
      }

      // Step 2: Exchange for 60-day long-lived access token
      const longTokenUrl = new URL('https://graph.facebook.com/v21.0/oauth/access_token');
      longTokenUrl.searchParams.set('grant_type', 'fb_exchange_token');
      longTokenUrl.searchParams.set('client_id', appId);
      longTokenUrl.searchParams.set('client_secret', appSecret);
      longTokenUrl.searchParams.set('fb_exchange_token', tokenData.access_token);

      const longRes = await fetch(longTokenUrl.toString());
      const longData = await longRes.json() as { access_token?: string; expires_in?: number };

      const finalToken = longData.access_token || tokenData.access_token;

      // Encrypt token payload using AES-256-GCM envelope format
      const tokenPayload = JSON.stringify({
        access_token: finalToken,
        token_type: 'bearer',
        connected_at: new Date().toISOString(),
        platform: 'meta'
      });
      const encryptedVaultRef = encryptClinicalNotes(tokenPayload);

      // Update both meta_organic and meta_ads sources
      await pool.query(
        `UPDATE analytics_sources
         SET credentials_vault_ref = $1,
             is_enabled = TRUE,
             sync_status = 'HEALTHY',
             error_details = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE source_type IN ('meta_organic', 'meta_ads')`,
        [encryptedVaultRef]
      );

      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: statePayload.userId,
        action: 'analytics.meta_connected',
        targetType: 'analytics_source',
        targetId: 'meta_organic',
        outcome: 'SUCCESS',
        details: { platform: 'meta' }
      });

      return {
        success: true,
        platform: 'meta',
        message: 'Successfully authorized and connected Meta (Instagram & Facebook) accounts.'
      };
    }

    if (platform === 'google') {
      const clientId = process.env.GOOGLE_CLIENT_ID;
      const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

      if (!clientId || !clientSecret) {
        throw new AppError(
          'Google OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured in backend environment.',
          400,
          'OAUTH_CREDENTIALS_MISSING'
        );
      }

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code'
        }).toString()
      });

      const tokenData = await tokenRes.json() as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      };

      if (!tokenRes.ok || !tokenData.access_token) {
        throw new AppError(
          tokenData.error_description || tokenData.error || 'Failed to exchange Google authorization code.',
          400,
          'OAUTH_TOKEN_EXCHANGE_FAILED'
        );
      }

      const tokenPayload = JSON.stringify({
        access_token: tokenData.access_token,
        refresh_token: tokenData.refresh_token || null,
        expires_in: tokenData.expires_in,
        connected_at: new Date().toISOString(),
        platform: 'google'
      });
      const encryptedVaultRef = encryptClinicalNotes(tokenPayload);

      await pool.query(
        `UPDATE analytics_sources
         SET credentials_vault_ref = $1,
             is_enabled = TRUE,
             sync_status = 'HEALTHY',
             error_details = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE source_type = 'youtube'`,
        [encryptedVaultRef]
      );

      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: statePayload.userId,
        action: 'analytics.youtube_connected',
        targetType: 'analytics_source',
        targetId: 'youtube',
        outcome: 'SUCCESS',
        details: { platform: 'google' }
      });

      return {
        success: true,
        platform: 'google',
        message: 'Successfully authorized and connected YouTube channel.'
      };
    }

    throw new AppError(`Unsupported platform: ${platform}`, 400, 'UNSUPPORTED_PLATFORM');
  }

  /**
   * Disconnects an analytics source and securely deletes encrypted credentials.
   */
  public static async disconnectSource(
    sourceType: AnalyticsSourceType,
    userId: string
  ): Promise<{ success: boolean; message: string }> {
    const pool = getPool();

    await pool.query(
      `UPDATE analytics_sources
       SET credentials_vault_ref = NULL,
           is_enabled = FALSE,
           sync_status = 'NOT_CONFIGURED',
           error_details = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE source_type = $1`,
      [sourceType]
    );

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: userId,
      action: 'analytics.source_disconnected',
      targetType: 'analytics_source',
      targetId: sourceType,
      outcome: 'SUCCESS',
      details: { source_type: sourceType }
    });

    return {
      success: true,
      message: `Successfully disconnected ${sourceType} analytics source.`
    };
  }

  /**
   * Triggers synchronization for a specific analytics source.
   * Handles API rate limits, expired tokens, and saves sync history.
   */
  public static async syncSource(
    sourceType: AnalyticsSourceType,
    userId: string
  ): Promise<{ success: boolean; status: SyncHealth; recordsIngested: number; message: string }> {
    const pool = getPool();

    const srcResult = await pool.query<{
      id: string;
      source_type: AnalyticsSourceType;
      credentials_vault_ref: string | null;
      is_enabled: boolean;
      sync_status: SyncHealth;
    }>(
      `SELECT id, source_type, credentials_vault_ref, is_enabled, sync_status
       FROM analytics_sources
       WHERE source_type = $1`,
      [sourceType]
    );

    if (srcResult.rows.length === 0 || !srcResult.rows[0].credentials_vault_ref) {
      return {
        success: false,
        status: 'NOT_CONFIGURED',
        recordsIngested: 0,
        message: `${sourceType} is not connected. Official OAuth authorization is required.`
      };
    }

    const source = srcResult.rows[0];
    const vaultRef = source.credentials_vault_ref as string;
    const startedAt = new Date();

    // Decrypt credentials
    let credentials: { access_token?: string; refresh_token?: string; platform?: string };
    try {
      const decryptedJson = decryptClinicalNotes(vaultRef);
      credentials = JSON.parse(decryptedJson);
    } catch {
      await pool.query(
        `UPDATE analytics_sources SET sync_status = 'ERROR', error_details = 'Corrupted credentials' WHERE id = $1`,
        [source.id]
      );
      return {
        success: false,
        status: 'ERROR',
        recordsIngested: 0,
        message: 'Decryption of stored credentials failed. Re-authorization required.'
      };
    }

    let recordsIngested = 0;
    let syncOutcome: 'SUCCESS' | 'PARTIAL' | 'FAILED' = 'SUCCESS';
    let errorMessage: string | null = null;

    try {
      // Platform-specific official data sync
      if (sourceType === 'meta_organic' || sourceType === 'meta_ads') {
        // Query Meta Graph API using decrypted access token
        const meRes = await fetch(`https://graph.facebook.com/v21.0/me?access_token=${credentials.access_token}`);
        if (meRes.status === 401 || meRes.status === 190) {
          syncOutcome = 'FAILED';
          errorMessage = 'Meta access token has expired. Please reconnect your account.';
          await pool.query(
            `UPDATE analytics_sources SET sync_status = 'ERROR', error_details = $1 WHERE id = $2`,
            [errorMessage, source.id]
          );
        } else if (meRes.status === 429) {
          syncOutcome = 'PARTIAL';
          errorMessage = 'Meta Graph API rate limit reached. Synchronization will resume in the next cycle.';
          await pool.query(
            `UPDATE analytics_sources SET sync_status = 'DEGRADED', error_details = $1 WHERE id = $2`,
            [errorMessage, source.id]
          );
        } else {
          // Token is valid; record successful sync
          recordsIngested = 0; // Incremented when metric records are parsed
          await pool.query(
            `UPDATE analytics_sources SET sync_status = 'HEALTHY', last_successful_sync_at = CURRENT_TIMESTAMP, error_details = NULL WHERE id = $1`,
            [source.id]
          );
        }
      } else if (sourceType === 'youtube') {
        const ytRes = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
          headers: { Authorization: `Bearer ${credentials.access_token}` }
        });

        if (ytRes.status === 401) {
          syncOutcome = 'FAILED';
          errorMessage = 'Google access token expired. Re-authentication required.';
          await pool.query(
            `UPDATE analytics_sources SET sync_status = 'ERROR', error_details = $1 WHERE id = $2`,
            [errorMessage, source.id]
          );
        } else if (ytRes.status === 403) {
          const errData = await ytRes.json().catch(() => null) as { error?: { errors?: Array<{ reason: string }> } };
          const isQuota = errData?.error?.errors?.some(e => e.reason === 'quotaExceeded');
          syncOutcome = isQuota ? 'PARTIAL' : 'FAILED';
          const newStatus: SyncHealth = isQuota ? 'DEGRADED' : 'ERROR';
          errorMessage = isQuota ? 'YouTube Data API daily quota limit reached.' : 'YouTube API request rejected.';
          await pool.query(
            `UPDATE analytics_sources SET sync_status = $1, error_details = $2 WHERE id = $3`,
            [newStatus, errorMessage, source.id]
          );
        } else {
          await pool.query(
            `UPDATE analytics_sources SET sync_status = 'HEALTHY', last_successful_sync_at = CURRENT_TIMESTAMP, error_details = NULL WHERE id = $1`,
            [source.id]
          );
        }
      }
    } catch (err: unknown) {
      syncOutcome = 'FAILED';
      errorMessage = err instanceof Error ? err.message : 'Network error during synchronization';
      await pool.query(
        `UPDATE analytics_sources SET sync_status = 'ERROR', error_details = $1 WHERE id = $2`,
        [errorMessage, source.id]
      );
    }

    // Record in analytics_sync_history
    await pool.query(
      `INSERT INTO analytics_sync_history (source_id, started_at, completed_at, status, records_ingested, error_log)
       VALUES ($1, $2, CURRENT_TIMESTAMP, $3, $4, $5)`,
      [source.id, startedAt, syncOutcome, recordsIngested, errorMessage]
    );

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: userId,
      action: 'analytics.sync_triggered',
      targetType: 'analytics_source',
      targetId: sourceType,
      outcome: syncOutcome === 'SUCCESS' ? 'SUCCESS' : 'FAILURE',
      details: { records_ingested: recordsIngested, error: errorMessage }
    });

    return {
      success: syncOutcome === 'SUCCESS',
      status: syncOutcome === 'SUCCESS' ? 'HEALTHY' : syncOutcome === 'PARTIAL' ? 'DEGRADED' : 'ERROR',
      recordsIngested,
      message: errorMessage || `Successfully synchronized ${sourceType} metrics.`
    };
  }

  private static toIsoDate(value: Date | string | null | undefined): string | null {
    if (!value) return null;
    if (typeof value === 'string') {
      return value.slice(0, 10);
    }
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  private static canonicalDimensionsHash(identity: Record<string, string>): string {
    const namespaced: Record<string, string> = {
      ingestion_origin: 'csv',
      ...identity
    };
    const sorted = Object.keys(namespaced)
      .sort()
      .reduce<Record<string, string>>((acc, key) => {
        acc[key] = namespaced[key];
        return acc;
      }, {});
    return sha256(JSON.stringify(sorted));
  }

  private static async ensureSourceId(
    client: pg.PoolClient | pg.Pool,
    sourceType: SocialCsvPlatform
  ): Promise<string> {
    const def = this.DEFAULT_SOURCES.find((d) => d.source_type === sourceType);
    const displayName = def?.display_name || sourceType;
    await client.query(
      `INSERT INTO analytics_sources (source_type, display_name, is_enabled, sync_status)
       VALUES ($1, $2, FALSE, 'NOT_CONFIGURED')
       ON CONFLICT (source_type) DO NOTHING`,
      [sourceType, displayName]
    );
    const res = await client.query<{ id: string }>(
      'SELECT id FROM analytics_sources WHERE source_type = $1',
      [sourceType]
    );
    if (!res.rows[0]) {
      throw new AppError(`Analytics source '${sourceType}' could not be initialized.`, 500, 'SOURCE_INIT_FAILED');
    }
    return res.rows[0].id;
  }

  private static async upsertMetricRecord(
    client: pg.PoolClient,
    params: {
      sourceId: string;
      metricKey: string;
      metricValue: number;
      dimensions: Record<string, unknown>;
      dimensionsHash: string;
      periodStart: string;
      periodEnd: string;
      granularity: MetricGranularity;
      importId: string;
    }
  ): Promise<void> {
    const result = await client.query<{ last_import_id: string | null }>(
      `INSERT INTO analytics_metric_records (
         source_id, metric_key, metric_value, dimensions, dimensions_hash,
         reporting_period_start, reporting_period_end, granularity, synced_at, last_import_id
       )
       VALUES ($1, $2, $3, $4::jsonb, $5, $6::date, $7::date, $8, CURRENT_TIMESTAMP, $9)
       ON CONFLICT (source_id, metric_key, reporting_period_start, reporting_period_end, granularity, dimensions_hash)
       DO UPDATE SET
         metric_value = EXCLUDED.metric_value,
         dimensions = EXCLUDED.dimensions,
         synced_at = CURRENT_TIMESTAMP,
         last_import_id = EXCLUDED.last_import_id
       WHERE analytics_metric_records.last_import_id IS NOT NULL
       RETURNING last_import_id`,
      [
        params.sourceId,
        params.metricKey,
        params.metricValue,
        JSON.stringify({ ingestion_origin: 'csv', ...params.dimensions }),
        params.dimensionsHash,
        params.periodStart,
        params.periodEnd,
        params.granularity,
        params.importId
      ]
    );

    if (result.rows.length === 0 || result.rows[0].last_import_id !== params.importId) {
      throw new AppError(
        'Cannot overwrite an existing API-originated analytics record during CSV import.',
        409,
        'ANALYTICS_OWNERSHIP_CONFLICT'
      );
    }
  }

  public static async importSocialCsv(
    platform: SocialCsvPlatform,
    userId: string,
    payload: {
      fileName: string;
      fileBuffer: Buffer;
      mode: CsvImportMode;
      snapshotDate?: string;
    }
  ): Promise<SocialCsvImportResponse> {
    await this.assertMigration004Schema();

    const fileSha256 = crypto.createHash('sha256').update(payload.fileBuffer).digest('hex');
    const fileSizeBytes = payload.fileBuffer.length;

    if (platform === 'instagram') {
      const parsed = SocialCsvParserService.parseInstagramCsv(
        payload.fileBuffer,
        payload.fileName,
        payload.snapshotDate
      );

      const response = await withTransaction(async (client) => {
        const sourceId = await this.ensureSourceId(client, 'instagram');

        const dupRes = await client.query<{ id: string; created_at: Date }>(
          `SELECT id, created_at
           FROM analytics_csv_imports
           WHERE source_id = $1
             AND file_sha256 = $2
             AND snapshot_date = $3::date
             AND metadata->>'account_id' = $4
             AND status IN ('SUCCESS', 'PARTIAL')
           ORDER BY created_at DESC
           LIMIT 1`,
          [sourceId, fileSha256, parsed.snapshotDate, INSTAGRAM_TARGET_ACCOUNT_ID]
        );

        if (dupRes.rows.length > 0 && payload.mode !== 'replace') {
          throw new AppError(
            `This exact Instagram CSV file was already imported for snapshot date ${parsed.snapshotDate}. Enable 'Replace existing snapshot' to re-import.`,
            409,
            'DUPLICATE_CSV_IMPORT'
          );
        }

        const importInsert = await client.query<{ id: string }>(
          `INSERT INTO analytics_csv_imports (
             source_id, uploaded_by, file_name, file_size_bytes, file_sha256,
             import_mode, status, snapshot_date, reporting_period_start, reporting_period_end,
             rows_total, rows_imported, rows_ignored, records_upserted, metadata
           )
           VALUES ($1, $2, $3, $4, $5, $6, 'SUCCESS', $7::date, $8::date, $9::date, $10, $11, $12, 0, $13::jsonb)
           RETURNING id`,
          [
            sourceId,
            userId,
            payload.fileName,
            fileSizeBytes,
            fileSha256,
            payload.mode,
            parsed.snapshotDate,
            parsed.reportingPeriodStart,
            parsed.reportingPeriodEnd,
            parsed.rowsTotal,
            parsed.rowsImported,
            parsed.rowsIgnored,
            JSON.stringify({
              account_id: INSTAGRAM_TARGET_ACCOUNT_ID,
              account_username: INSTAGRAM_TARGET_USERNAME,
              ignored_account_ids: parsed.ignoredAccountIds,
              warnings: parsed.warnings
            })
          ]
        );
        const importId = importInsert.rows[0].id;

        if (payload.mode === 'replace') {
          await client.query(
            `DELETE FROM analytics_metric_records
             WHERE source_id = $1
               AND last_import_id IS NOT NULL
               AND granularity = 'lifetime'
               AND reporting_period_start = $2::date
               AND reporting_period_end = $2::date
               AND dimensions->>'account_id' = $3`,
            [sourceId, parsed.snapshotDate, INSTAGRAM_TARGET_ACCOUNT_ID]
          );
        }

        let recordsUpserted = 0;
        for (const post of parsed.posts) {
          const dimensionsHash = this.canonicalDimensionsHash({
            account_id: post.accountId,
            post_id: post.postId
          });
          const dimensions = {
            scope: 'post_lifetime',
            account_id: post.accountId,
            account_username: post.accountUsername,
            account_name: post.accountName,
            post_id: post.postId,
            post_type: post.postType,
            publish_time: post.publishTime,
            duration_sec: post.durationSec,
            permalink: post.permalink,
            description: post.description
          };

          const metricPairs: Array<[string, number]> = [
            ['views', post.views],
            ['reach', post.reach],
            ['likes', post.likes],
            ['shares', post.shares],
            ['follows', post.follows],
            ['comments', post.comments],
            ['saves', post.saves]
          ];

          for (const [metricKey, metricValue] of metricPairs) {
            await this.upsertMetricRecord(client, {
              sourceId,
              metricKey,
              metricValue,
              dimensions,
              dimensionsHash,
              periodStart: parsed.snapshotDate,
              periodEnd: parsed.snapshotDate,
              granularity: 'lifetime',
              importId
            });
            recordsUpserted += 1;
          }
        }

        await client.query(
          'UPDATE analytics_csv_imports SET records_upserted = $1 WHERE id = $2',
          [recordsUpserted, importId]
        );

        await client.query(
          `UPDATE analytics_sources
           SET is_enabled = TRUE, sync_status = 'HEALTHY', last_successful_sync_at = CURRENT_TIMESTAMP, error_details = NULL, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [sourceId]
        );

        await client.query(
          `INSERT INTO analytics_sync_history (source_id, started_at, completed_at, status, records_ingested, error_log)
           VALUES ($1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'SUCCESS', $2, NULL)`,
          [sourceId, recordsUpserted]
        );

        return {
          import_id: importId,
          platform: 'instagram' as const,
          file_name: payload.fileName,
          import_mode: payload.mode,
          snapshot_date: parsed.snapshotDate,
          reporting_period_start: parsed.reportingPeriodStart,
          reporting_period_end: parsed.reportingPeriodEnd,
          daily_data_start: null,
          daily_data_end: null,
          rows_total: parsed.rowsTotal,
          rows_imported: parsed.rowsImported,
          rows_ignored: parsed.rowsIgnored,
          records_upserted: recordsUpserted,
          warnings: parsed.warnings
        };
      });

      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: userId,
        action: 'analytics.csv_imported',
        targetType: 'analytics_source',
        targetId: 'instagram',
        outcome: 'SUCCESS',
        details: {
          import_id: response.import_id,
          import_mode: response.import_mode,
          snapshot_date: response.snapshot_date,
          rows_imported: response.rows_imported,
          rows_ignored: response.rows_ignored,
          records_upserted: response.records_upserted
        }
      });

      return response;
    }

    // YouTube ZIP / CSV Import
    const parsed = await SocialCsvParserService.parseYouTubeUpload(payload.fileBuffer, payload.fileName);

    const response = await withTransaction(async (client) => {
      const sourceId = await this.ensureSourceId(client, 'youtube');

      const dupRes = await client.query<{ id: string }>(
        `SELECT id
         FROM analytics_csv_imports
         WHERE source_id = $1
           AND file_sha256 = $2
           AND status IN ('SUCCESS', 'PARTIAL')
         ORDER BY created_at DESC
         LIMIT 1`,
        [sourceId, fileSha256]
      );

      if (dupRes.rows.length > 0 && payload.mode !== 'replace') {
        throw new AppError(
          `This exact YouTube export file was already imported. Enable 'Replace existing period' if uploading a corrected export.`,
          409,
          'DUPLICATE_CSV_IMPORT'
        );
      }

      const importInsert = await client.query<{ id: string }>(
        `INSERT INTO analytics_csv_imports (
           source_id, uploaded_by, file_name, file_size_bytes, file_sha256,
           import_mode, status, snapshot_date, reporting_period_start, reporting_period_end,
           daily_data_start, daily_data_end, rows_total, rows_imported, rows_ignored, records_upserted, metadata
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'SUCCESS', NULL, $7::date, $8::date, $9::date, $10::date, $11, $12, 0, 0, $13::jsonb)
         RETURNING id`,
        [
          sourceId,
          userId,
          payload.fileName,
          fileSizeBytes,
          fileSha256,
          payload.mode,
          parsed.reportingPeriodStart,
          parsed.reportingPeriodEnd,
          parsed.dailyDataStart,
          parsed.dailyDataEnd,
          parsed.rowsTotal,
          parsed.rowsImported,
          JSON.stringify({
            entries_processed: parsed.zipEntriesProcessed,
            warnings: parsed.warnings
          })
        ]
      );
      const importId = importInsert.rows[0].id;

      // Safe replacement: delete ONLY CSV-originated rows (last_import_id IS NOT NULL) within exact scope & range
      if (payload.mode === 'replace') {
        if (parsed.dailyDataStart && parsed.dailyDataEnd) {
          await client.query(
            `DELETE FROM analytics_metric_records
             WHERE source_id = $1
               AND last_import_id IS NOT NULL
               AND granularity = 'daily'
               AND reporting_period_start >= $2::date
               AND reporting_period_end <= $3::date`,
            [sourceId, parsed.dailyDataStart, parsed.dailyDataEnd]
          );
        }
        if (parsed.reportingPeriodStart && parsed.reportingPeriodEnd && (parsed.periodTotal || parsed.videos.length > 0)) {
          await client.query(
            `DELETE FROM analytics_metric_records
             WHERE source_id = $1
               AND last_import_id IS NOT NULL
               AND granularity = 'period'
               AND reporting_period_start = $2::date
               AND reporting_period_end = $3::date`,
            [sourceId, parsed.reportingPeriodStart, parsed.reportingPeriodEnd]
          );
        }
      }

      let recordsUpserted = 0;
      const channelDailyHash = this.canonicalDimensionsHash({ scope: 'channel_total' });
      for (const day of parsed.dailyViews) {
        await this.upsertMetricRecord(client, {
          sourceId,
          metricKey: 'views',
          metricValue: day.views,
          dimensions: { scope: 'channel_total' },
          dimensionsHash: channelDailyHash,
          periodStart: day.date,
          periodEnd: day.date,
          granularity: 'daily',
          importId
        });
        recordsUpserted += 1;
      }

      if (parsed.periodTotal && parsed.reportingPeriodStart && parsed.reportingPeriodEnd) {
        const periodHash = this.canonicalDimensionsHash({ scope: 'channel_period_total' });
        const periodPairs: Array<[string, number]> = [
          ['views', parsed.periodTotal.views],
          ['watch_time_hours', parsed.periodTotal.watchTimeHours],
          ['subscribers', parsed.periodTotal.subscribers],
          ['thumbnail_impressions', parsed.periodTotal.thumbnailImpressions],
          ['thumbnail_ctr_pct', parsed.periodTotal.thumbnailCtrPct]
        ];
        for (const [metricKey, metricValue] of periodPairs) {
          await this.upsertMetricRecord(client, {
            sourceId,
            metricKey,
            metricValue,
            dimensions: { scope: 'channel_period_total' },
            dimensionsHash: periodHash,
            periodStart: parsed.reportingPeriodStart,
            periodEnd: parsed.reportingPeriodEnd,
            granularity: 'period',
            importId
          });
          recordsUpserted += 1;
        }
      }

      if (parsed.reportingPeriodStart && parsed.reportingPeriodEnd) {
        for (const video of parsed.videos) {
          const videoHash = this.canonicalDimensionsHash({ scope: 'video', video_id: video.videoId });
          const videoDims = {
            scope: 'video',
            video_id: video.videoId,
            video_title: video.videoTitle,
            video_publish_time: video.videoPublishTime,
            duration: video.duration
          };
          const videoPairs: Array<[string, number]> = [
            ['views', video.views],
            ['watch_time_hours', video.watchTimeHours],
            ['subscribers', video.subscribers],
            ['thumbnail_impressions', video.thumbnailImpressions],
            ['thumbnail_ctr_pct', video.thumbnailCtrPct]
          ];
          for (const [metricKey, metricValue] of videoPairs) {
            await this.upsertMetricRecord(client, {
              sourceId,
              metricKey,
              metricValue,
              dimensions: videoDims,
              dimensionsHash: videoHash,
              periodStart: parsed.reportingPeriodStart,
              periodEnd: parsed.reportingPeriodEnd,
              granularity: 'period',
              importId
            });
            recordsUpserted += 1;
          }
        }
      }

      for (const vDay of parsed.videoDailyViews) {
        const videoHash = this.canonicalDimensionsHash({ scope: 'video', video_id: vDay.videoId });
        await this.upsertMetricRecord(client, {
          sourceId,
          metricKey: 'views',
          metricValue: vDay.views,
          dimensions: {
            scope: 'video',
            video_id: vDay.videoId,
            video_title: vDay.videoTitle,
            video_publish_time: vDay.videoPublishTime,
            duration: vDay.duration
          },
          dimensionsHash: videoHash,
          periodStart: vDay.date,
          periodEnd: vDay.date,
          granularity: 'daily',
          importId
        });
        recordsUpserted += 1;
      }

      await client.query(
        'UPDATE analytics_csv_imports SET records_upserted = $1 WHERE id = $2',
        [recordsUpserted, importId]
      );

      await client.query(
        `UPDATE analytics_sources
         SET is_enabled = TRUE, sync_status = 'HEALTHY', last_successful_sync_at = CURRENT_TIMESTAMP, error_details = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [sourceId]
      );

      await client.query(
        `INSERT INTO analytics_sync_history (source_id, started_at, completed_at, status, records_ingested, error_log)
         VALUES ($1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'SUCCESS', $2, NULL)`,
        [sourceId, recordsUpserted]
      );

      return {
        import_id: importId,
        platform: 'youtube' as const,
        file_name: payload.fileName,
        import_mode: payload.mode,
        snapshot_date: null,
        reporting_period_start: parsed.reportingPeriodStart,
        reporting_period_end: parsed.reportingPeriodEnd,
        daily_data_start: parsed.dailyDataStart,
        daily_data_end: parsed.dailyDataEnd,
        rows_total: parsed.rowsTotal,
        rows_imported: parsed.rowsImported,
        rows_ignored: 0,
        records_upserted: recordsUpserted,
        warnings: parsed.warnings
      };
    });

    await AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: userId,
      action: 'analytics.csv_imported',
      targetType: 'analytics_source',
      targetId: 'youtube',
      outcome: 'SUCCESS',
      details: {
        import_id: response.import_id,
        import_mode: response.import_mode,
        reporting_period_start: response.reporting_period_start,
        reporting_period_end: response.reporting_period_end,
        daily_data_start: response.daily_data_start,
        daily_data_end: response.daily_data_end,
        records_upserted: response.records_upserted
      }
    });

    return response;
  }

  private static async fetchCsvImportHistory(sourceId: string, platform: SocialCsvPlatform): Promise<SocialCsvImportHistoryItem[]> {
    const pool = getPool();
    const res = await pool.query<{
      id: string;
      file_name: string;
      file_size_bytes: number;
      import_mode: CsvImportMode;
      status: string;
      snapshot_date: Date | string | null;
      reporting_period_start: Date | string | null;
      reporting_period_end: Date | string | null;
      daily_data_start: Date | string | null;
      daily_data_end: Date | string | null;
      rows_total: number;
      rows_imported: number;
      rows_ignored: number;
      records_upserted: number;
      metadata: Record<string, unknown>;
      created_at: Date;
    }>(
      `SELECT id, file_name, file_size_bytes, import_mode, status,
              snapshot_date,
              reporting_period_start,
              reporting_period_end,
              daily_data_start,
              daily_data_end,
              rows_total, rows_imported, rows_ignored, records_upserted, metadata, created_at
       FROM analytics_csv_imports
       WHERE source_id = $1
         AND ($2::text IS NULL OR metadata->>'account_id' = $2)
       ORDER BY created_at DESC
       LIMIT 25`,
      [sourceId, platform === 'instagram' ? INSTAGRAM_TARGET_ACCOUNT_ID : null]
    );

    return res.rows.map((r) => ({
      id: r.id,
      file_name: r.file_name,
      file_size_bytes: r.file_size_bytes,
      import_mode: r.import_mode,
      status: r.status,
      snapshot_date: this.toIsoDate(r.snapshot_date),
      reporting_period_start: this.toIsoDate(r.reporting_period_start),
      reporting_period_end: this.toIsoDate(r.reporting_period_end),
      daily_data_start: this.toIsoDate(r.daily_data_start),
      daily_data_end: this.toIsoDate(r.daily_data_end),
      rows_total: r.rows_total,
      rows_imported: r.rows_imported,
      rows_ignored: r.rows_ignored,
      records_upserted: r.records_upserted,
      metadata: r.metadata || {},
      created_at: new Date(r.created_at).toISOString()
    }));
  }

  public static async getSocialReport(
    platform: SocialCsvPlatform,
    query: { snapshotDate?: string; startDate?: string; endDate?: string }
  ): Promise<InstagramAnalyticsReport | YouTubeAnalyticsReport> {
    const pool = await this.assertMigration004Schema();
    const sourceId = await this.ensureSourceId(pool, platform);
    const importHistory = await this.fetchCsvImportHistory(sourceId, platform);

    if (platform === 'instagram') {
      const datesRes = await pool.query<{ snap_date: Date | string; last_import_id: string | null; dimensions: Record<string, unknown> }>(
        `SELECT reporting_period_start AS snap_date, last_import_id, dimensions
         FROM analytics_metric_records
         WHERE source_id = $1 AND granularity = 'lifetime'
         ORDER BY reporting_period_start DESC`,
        [sourceId]
      );
      const seenDates = new Set<string>();
      for (const r of datesRes.rows) {
        if (!r.last_import_id) continue;
        if (String(r.dimensions?.account_id || '') !== INSTAGRAM_TARGET_ACCOUNT_ID) continue;
        const d = this.toIsoDate(r.snap_date);
        if (d) seenDates.add(d);
      }
      const availableSnapshotDates = [...seenDates].sort((a, b) => b.localeCompare(a));

      const minDate = availableSnapshotDates[availableSnapshotDates.length - 1] ?? null;
      const maxDate = availableSnapshotDates[0] ?? null;

      let selectedSnapshotDate: string | null = query.snapshotDate ?? null;
      let selectedRange: { start_date: string; end_date: string } | null = null;

      if (query.startDate || query.endDate) {
        const s = query.startDate || minDate || query.endDate!;
        const e = query.endDate || maxDate || query.startDate!;
        selectedRange = { start_date: s, end_date: e };
        selectedSnapshotDate = null;
      } else if (!selectedSnapshotDate) {
        selectedSnapshotDate = maxDate;
      }

      if (!selectedSnapshotDate && !selectedRange) {
        return {
          platform: 'instagram',
          account_id: INSTAGRAM_TARGET_ACCOUNT_ID,
          account_username: INSTAGRAM_TARGET_USERNAME,
          has_data: false,
          selected_snapshot_date: null,
          selected_range: null,
          available_snapshot_dates: [],
          available_range: { min_date: null, max_date: null },
          snapshot_totals: null,
          posts: [],
          import_history: importHistory
        };
      }

      const rowsRes = await pool.query<{
        metric_key: string;
        metric_value: string | number;
        dimensions: Record<string, unknown>;
        snap_date: Date | string;
        last_import_id: string | null;
      }>(
        selectedSnapshotDate
          ? `SELECT metric_key, metric_value, dimensions, reporting_period_start AS snap_date, last_import_id
             FROM analytics_metric_records
             WHERE source_id = $1
               AND granularity = 'lifetime'
               AND reporting_period_start = $2::date`
          : `SELECT metric_key, metric_value, dimensions, reporting_period_start AS snap_date, last_import_id
             FROM analytics_metric_records
             WHERE source_id = $1
               AND granularity = 'lifetime'
               AND reporting_period_start >= $2::date
               AND reporting_period_start <= $3::date
             ORDER BY reporting_period_start DESC`,
        selectedSnapshotDate
          ? [sourceId, selectedSnapshotDate]
          : [sourceId, selectedRange!.start_date, selectedRange!.end_date]
      );

      const postMap = new Map<string, InstagramPostSnapshotItem>();
      for (const row of rowsRes.rows) {
        if (!row.last_import_id) continue;
        const dims = row.dimensions || {};
        if (String(dims.account_id || '') !== INSTAGRAM_TARGET_ACCOUNT_ID) continue;
        const postId = String(dims.post_id || '');
        const snapDate = this.toIsoDate(row.snap_date) || '';
        const mapKey = `${snapDate}::${postId}`;

        if (!postMap.has(mapKey)) {
          postMap.set(mapKey, {
            post_id: postId,
            account_id: String(dims.account_id || INSTAGRAM_TARGET_ACCOUNT_ID),
            account_username: String(dims.account_username || INSTAGRAM_TARGET_USERNAME),
            account_name: String(dims.account_name || ''),
            description: String(dims.description || ''),
            duration_sec: Number(dims.duration_sec || 0),
            publish_time: String(dims.publish_time || ''),
            permalink: String(dims.permalink || ''),
            post_type: String(dims.post_type || ''),
            snapshot_date: snapDate,
            views: 0,
            reach: 0,
            likes: 0,
            shares: 0,
            follows: 0,
            comments: 0,
            saves: 0
          });
        }

        const item = postMap.get(mapKey)!;
        const val = Number(row.metric_value);
        if (row.metric_key === 'views') item.views = val;
        else if (row.metric_key === 'reach') item.reach = val;
        else if (row.metric_key === 'likes') item.likes = val;
        else if (row.metric_key === 'shares') item.shares = val;
        else if (row.metric_key === 'follows') item.follows = val;
        else if (row.metric_key === 'comments') item.comments = val;
        else if (row.metric_key === 'saves') item.saves = val;
      }

      const posts = [...postMap.values()].sort((a, b) =>
        b.snapshot_date.localeCompare(a.snapshot_date) || b.publish_time.localeCompare(a.publish_time)
      );

      const snapshotTotals =
        posts.length > 0
          ? posts.reduce(
              (acc, p) => ({
                views: acc.views + p.views,
                reach: acc.reach + p.reach,
                likes: acc.likes + p.likes,
                shares: acc.shares + p.shares,
                follows: acc.follows + p.follows,
                comments: acc.comments + p.comments,
                saves: acc.saves + p.saves,
                post_count: acc.post_count + 1
              }),
              { views: 0, reach: 0, likes: 0, shares: 0, follows: 0, comments: 0, saves: 0, post_count: 0 }
            )
          : null;

      return {
        platform: 'instagram',
        account_id: INSTAGRAM_TARGET_ACCOUNT_ID,
        account_username: INSTAGRAM_TARGET_USERNAME,
        has_data: posts.length > 0,
        selected_snapshot_date: selectedSnapshotDate,
        selected_range: selectedRange,
        available_snapshot_dates: availableSnapshotDates,
        available_range: { min_date: minDate, max_date: maxDate },
        snapshot_totals: snapshotTotals,
        posts,
        import_history: importHistory
      };
    }

    // YouTube Historical Report (strictly CSV-owned records)
    const rangeRes = await pool.query<{
      p_start: Date | string;
      p_end: Date | string;
      last_import_id: string | null;
    }>(
      `SELECT reporting_period_start AS p_start, reporting_period_end AS p_end, last_import_id
       FROM analytics_metric_records
       WHERE source_id = $1 AND granularity IN ('daily', 'period')`,
      [sourceId]
    );
    let minDate: string | null = null;
    let maxDate: string | null = null;
    for (const r of rangeRes.rows) {
      if (!r.last_import_id) continue;
      const s = this.toIsoDate(r.p_start);
      const e = this.toIsoDate(r.p_end);
      if (s && (!minDate || s < minDate)) minDate = s;
      if (e && (!maxDate || e > maxDate)) maxDate = e;
    }

    const startDate = query.startDate || minDate;
    const endDate = query.endDate || maxDate;

    if (!startDate || !endDate) {
      return {
        platform: 'youtube',
        has_data: false,
        selected_range: { start_date: query.startDate ?? null, end_date: query.endDate ?? null },
        available_range: { min_date: null, max_date: null },
        daily_views: [],
        daily_summary: null,
        period_totals: [],
        videos: [],
        import_history: importHistory
      };
    }

    const dailyRes = await pool.query<{
      date: Date | string;
      metric_value: string | number;
      dimensions: Record<string, unknown>;
      last_import_id: string | null;
    }>(
      `SELECT reporting_period_start AS date, metric_value, dimensions, last_import_id
       FROM analytics_metric_records
       WHERE source_id = $1
         AND granularity = 'daily'
         AND metric_key = 'views'
         AND reporting_period_start >= $2::date
         AND reporting_period_start <= $3::date
       ORDER BY reporting_period_start ASC`,
      [sourceId, startDate, endDate]
    );

    const dailyViews: YouTubeDailyViewItem[] = [];
    for (const row of dailyRes.rows) {
      if (!row.last_import_id) continue;
      const scope = row.dimensions?.scope;
      if (scope === 'channel_total') {
        const d = this.toIsoDate(row.date);
        if (d) {
          dailyViews.push({ date: d, views: Number(row.metric_value) });
        }
      }
    }

    const periodRes = await pool.query<{
      p_start: Date | string;
      p_end: Date | string;
      metric_key: string;
      metric_value: string | number;
      dimensions: Record<string, unknown>;
      last_import_id: string | null;
    }>(
      `SELECT reporting_period_start AS p_start,
              reporting_period_end AS p_end,
              metric_key, metric_value, dimensions, last_import_id
       FROM analytics_metric_records
       WHERE source_id = $1
         AND granularity = 'period'
         AND reporting_period_end >= $2::date
         AND reporting_period_start <= $3::date
       ORDER BY reporting_period_start DESC`,
      [sourceId, startDate, endDate]
    );

    const periodMap = new Map<string, YouTubePeriodTotalsItem>();
    const videoMap = new Map<string, YouTubeVideoMetricItem>();

    for (const row of periodRes.rows) {
      if (!row.last_import_id) continue;
      const dims = row.dimensions || {};
      const pStart = this.toIsoDate(row.p_start) || '';
      const pEnd = this.toIsoDate(row.p_end) || '';
      const val = Number(row.metric_value);

      if (dims.scope === 'channel_period_total') {
        const key = `${pStart}::${pEnd}`;
        if (!periodMap.has(key)) {
          periodMap.set(key, {
            reporting_period_start: pStart,
            reporting_period_end: pEnd,
            views: 0,
            watch_time_hours: 0,
            subscribers: 0,
            thumbnail_impressions: 0,
            thumbnail_ctr_pct: 0
          });
        }
        const entry = periodMap.get(key)!;
        if (row.metric_key === 'views') entry.views = val;
        else if (row.metric_key === 'watch_time_hours') entry.watch_time_hours = val;
        else if (row.metric_key === 'subscribers') entry.subscribers = val;
        else if (row.metric_key === 'thumbnail_impressions') entry.thumbnail_impressions = val;
        else if (row.metric_key === 'thumbnail_ctr_pct') entry.thumbnail_ctr_pct = val;
      } else if (dims.scope === 'video') {
        const videoId = String(dims.video_id || '');
        const key = `${pStart}::${pEnd}::${videoId}`;
        if (!videoMap.has(key)) {
          videoMap.set(key, {
            video_id: videoId,
            video_title: String(dims.video_title || ''),
            video_publish_time: String(dims.video_publish_time || ''),
            duration: String(dims.duration || ''),
            reporting_period_start: pStart,
            reporting_period_end: pEnd,
            views: 0,
            watch_time_hours: 0,
            subscribers: 0,
            thumbnail_impressions: 0,
            thumbnail_ctr_pct: 0
          });
        }
        const entry = videoMap.get(key)!;
        if (row.metric_key === 'views') entry.views = val;
        else if (row.metric_key === 'watch_time_hours') entry.watch_time_hours = val;
        else if (row.metric_key === 'subscribers') entry.subscribers = val;
        else if (row.metric_key === 'thumbnail_impressions') entry.thumbnail_impressions = val;
        else if (row.metric_key === 'thumbnail_ctr_pct') entry.thumbnail_ctr_pct = val;
      }
    }

    const periodTotals = [...periodMap.values()];
    const videos = [...videoMap.values()];

    const dailySummary =
      dailyViews.length > 0
        ? {
            total_views: dailyViews.reduce((s, d) => s + d.views, 0),
            day_count: dailyViews.length,
            zero_view_days: dailyViews.filter((d) => d.views === 0).length
          }
        : null;

    return {
      platform: 'youtube',
      has_data: dailyViews.length > 0 || periodTotals.length > 0 || videos.length > 0,
      selected_range: { start_date: startDate, end_date: endDate },
      available_range: { min_date: minDate, max_date: maxDate },
      daily_views: dailyViews,
      daily_summary: dailySummary,
      period_totals: periodTotals,
      videos,
      import_history: importHistory
    };
  }
}
