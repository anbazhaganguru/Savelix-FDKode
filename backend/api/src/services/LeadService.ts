import type pg from 'pg';
import { getPool, withTransaction } from '../db/pool.js';
import { encryptClinicalNotes, decryptClinicalNotes } from '../crypto/encryption.js';
import { sha256 } from '../crypto/tokens.js';
import { generateReferenceCode } from '../utils/referenceCode.js';
import { assertValidStatusTransition } from './leadStateMachine.js';
import { IdempotencyService } from './IdempotencyService.js';
import { CaptchaService } from './CaptchaService.js';
import { AuditService } from './AuditService.js';
import { NotFoundError, ConflictError, ValidationError } from '../errors/AppError.js';
import type {
  PublicLeadSubmission,
  LeadStatus,
  LeadSource,
  EntryPoint,
  ServiceOffering
} from '@savelix/shared-types';

export interface LeadRecord {
  id: string;
  reference_code: string;
  full_name: string;
  phone: string;
  email: string | null;
  service_requested: ServiceOffering;
  custom_service_description: string | null;
  clinical_notes_encrypted: string | null;
  source: LeadSource;
  entry_point: EntryPoint;
  source_page: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  referrer: string | null;
  ip_hash: string | null;
  user_agent: string | null;
  canonical_status: LeadStatus;
  assigned_to_user_id: string | null;
  is_anonymized: boolean;
  version: number;
  created_at: Date;
  updated_at: Date;
}

export interface LeadDetailsResponse {
  id: string;
  reference_code: string;
  full_name: string;
  phone: string;
  email: string | null;
  service_requested: ServiceOffering;
  custom_service_description: string | null;
  clinical_notes: string | null;
  canonical_status: LeadStatus;
  source: LeadSource;
  entry_point: EntryPoint;
  source_page: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  referrer: string | null;
  is_anonymized: boolean;
  assigned_to_user_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

/**
 * Normalizes inbound lead source and entry point based on strict attribution rules:
 * - Normalized Sources: website, instagram, facebook, whatsapp, google, referral, direct, other
 * - Entry Points: contact_page, booking_modal, website_form, other
 * - Source and entry point are strictly separate fields.
 * - Normal untagged traffic is classified as 'direct'.
 */
export function normalizeLeadAttribution(input: {
  source?: string | null;
  rawSource?: string | null;
  entry_point?: string | null;
  utm_source?: string | null;
  referrer?: string | null;
}): { source: LeadSource; entry_point: EntryPoint } {
  // 1. Determine Entry Point
  let entryPoint: EntryPoint = 'booking_modal';
  const rawEntryPoint = (input.entry_point || '').trim().toLowerCase();
  const rawSource = (input.source || input.rawSource || '').trim().toLowerCase();

  if (rawEntryPoint === 'contact_page' || rawEntryPoint === 'contact page') {
    entryPoint = 'contact_page';
  } else if (rawEntryPoint === 'booking_modal' || rawEntryPoint === 'booking modal' || rawEntryPoint === 'modal') {
    entryPoint = 'booking_modal';
  } else if (rawEntryPoint === 'website_form' || rawEntryPoint === 'website form') {
    entryPoint = 'website_form';
  } else if (rawEntryPoint === 'other') {
    entryPoint = 'other';
  } else if (input.entry_point && input.entry_point.trim() !== '') {
    entryPoint = 'other';
  } else if (rawSource === 'contact_page') {
    entryPoint = 'contact_page';
  } else if (rawSource === 'modal_appointment') {
    entryPoint = 'booking_modal';
  } else if (rawSource === 'meta_ads' || rawSource === 'google_ads') {
    entryPoint = 'website_form';
  } else if (rawSource === 'phone_inquiry' || rawSource === 'internship_enquiry' || rawSource === 'manual_crm') {
    entryPoint = 'other';
  }

  // 2. Determine Lead Source
  const utmSource = (input.utm_source || '').trim().toLowerCase();
  const referrer = (input.referrer || '').trim().toLowerCase();

  let resolvedSource: LeadSource = 'direct';

  // Priority 1: Normalized UTM Source (highest attribution fidelity)
  if (utmSource) {
    if (utmSource.includes('instagram') || utmSource === 'ig' || utmSource.includes('ig_') || utmSource === 'insta') {
      resolvedSource = 'instagram';
    } else if (utmSource.includes('facebook') || utmSource === 'fb' || utmSource.includes('meta')) {
      resolvedSource = 'facebook';
    } else if (utmSource.includes('whatsapp') || utmSource === 'wa') {
      resolvedSource = 'whatsapp';
    } else if (utmSource.includes('google') || utmSource.includes('adwords') || utmSource === 'cpc' || utmSource === 'gads') {
      resolvedSource = 'google';
    } else if (utmSource.includes('referral') || utmSource === 'ref') {
      resolvedSource = 'referral';
    } else if (utmSource === 'website' || utmSource === 'web' || utmSource === 'organic') {
      resolvedSource = 'website';
    } else if (utmSource === 'direct') {
      resolvedSource = 'direct';
    } else {
      resolvedSource = 'other';
    }
  }
  // Priority 2: Referrer inspection
  else if (referrer) {
    if (referrer.includes('instagram.com')) {
      resolvedSource = 'instagram';
    } else if (referrer.includes('facebook.com') || referrer.includes('fb.com')) {
      resolvedSource = 'facebook';
    } else if (referrer.includes('whatsapp.com')) {
      resolvedSource = 'whatsapp';
    } else if (referrer.includes('google.com') || referrer.includes('google.co.in') || referrer.includes('google.')) {
      resolvedSource = 'google';
    } else if (!referrer.includes('savelix') && !referrer.includes('localhost') && !referrer.includes('127.0.0.1')) {
      resolvedSource = 'referral';
    } else {
      resolvedSource = 'direct';
    }
  }
  // Priority 3: Explicitly passed canonical or legacy source
  else if (rawSource) {
    if (['website', 'instagram', 'facebook', 'whatsapp', 'google', 'referral', 'direct', 'other'].includes(rawSource)) {
      resolvedSource = rawSource as LeadSource;
    } else if (rawSource === 'modal_appointment' || rawSource === 'contact_page') {
      resolvedSource = 'website';
    } else if (rawSource === 'meta_ads') {
      resolvedSource = 'facebook';
    } else if (rawSource === 'google_ads') {
      resolvedSource = 'google';
    } else {
      resolvedSource = 'other';
    }
  }
  // Priority 4: Untagged traffic default rule
  else {
    resolvedSource = 'direct';
  }

  return { source: resolvedSource, entry_point: entryPoint };
}

export class LeadService {
  public static normalizeLeadAttribution = normalizeLeadAttribution;
  /**
   * Public Lead Ingestion Endpoint logic.
   * Handles Turnstile verification, honeypot silent drop, encryption of clinical notes,
   * distributed idempotency replay/conflict, and transactional database persistence.
   */
  public static async createPublicLead(
    input: PublicLeadSubmission,
    ipAddress?: string,
    userAgent?: string,
    idempotencyKey?: string
  ): Promise<{ response: unknown; replayed: boolean; statusCode: number }> {
    // 1. Invisible Honeypot Defense: If populated, silently drop without database write
    if (input.hp_clinical_validation && input.hp_clinical_validation.trim() !== '') {
      // Bot detected. Return convincing success response without persisting bot payload
      const mockRefCode = generateReferenceCode();
      return {
        response: {
          success: true,
          data: {
            reference_code: mockRefCode,
            message: 'Your consultation enquiry has been securely received by SAVELIX Clinic. Our clinical coordinator will reach out to you shortly.',
            created_at: new Date().toISOString()
          }
        },
        replayed: false,
        statusCode: 201
      };
    }

    // 2. Persistent Idempotency Check
    let idemCheck: { replayed: boolean; status?: number; body?: unknown; requestHash: string } | null = null;
    if (idempotencyKey) {
      idemCheck = await IdempotencyService.checkKey(
        idempotencyKey,
        'POST',
        '/api/v1/public/leads',
        input
      );

      if (idemCheck.replayed) {
        return {
          response: idemCheck.body,
          replayed: true,
          statusCode: idemCheck.status || 201
        };
      }
    }

    // 3. Cloudflare Turnstile Bot Challenge Verification
    await CaptchaService.verifyTurnstileToken(input.cf_turnstile_token, ipAddress, {
      expectedAction: 'public_lead'
    });

    // 4. Encrypt Clinical Notes using AES-256-GCM envelope format
    const encryptedNotes = input.notes && input.notes.trim() !== ''
      ? encryptClinicalNotes(input.notes.trim())
      : null;

    // 4. Generate Reference Code and IP Hash
    const referenceCode = generateReferenceCode();
    const ipHash = ipAddress ? sha256(ipAddress) : null;
    const normalizedEmail = input.email && input.email.trim() !== '' ? input.email.trim().toLowerCase() : null;
    const customServiceDescription = input.custom_service_description && input.custom_service_description.trim() !== ''
      ? input.custom_service_description.trim().slice(0, 255)
      : null;

    // 5. Transactional Database Insert with Strict Duplicate Prevention and Advisory Locking
    let wasReplayed = false;
    let replayStatusCode = 201;

    const responsePayload = await withTransaction(async (client: pg.PoolClient) => {
      // In-transaction advisory locking & double check for concurrent duplicate requests with same idempotency key
      if (idempotencyKey) {
        await IdempotencyService.acquireLock(idempotencyKey, client);

        const inTxCheck = await IdempotencyService.checkKey(
          idempotencyKey,
          'POST',
          '/api/v1/public/leads',
          input,
          client
        );
        if (inTxCheck.replayed) {
          wasReplayed = true;
          replayStatusCode = inTxCheck.status || 201;
          return inTxCheck.body;
        }
      }

      // Safe duplicate prevention: Check for existing active lead by phone
      const existingPhone = await client.query(
        `SELECT id FROM leads WHERE phone = $1 AND NOT is_anonymized LIMIT 1 FOR SHARE`,
        [input.phone.trim()]
      );
      if (existingPhone.rows.length > 0) {
        throw new ConflictError(
          'You have already submitted a response. Our team will contact you shortly.',
          'DUPLICATE_LEAD'
        );
      }

      // Safe duplicate prevention: Check for existing active lead by email (if provided)
      if (normalizedEmail) {
        const existingEmail = await client.query(
          `SELECT id FROM leads WHERE LOWER(email) = LOWER($1) AND NOT is_anonymized LIMIT 1 FOR SHARE`,
          [normalizedEmail]
        );
        if (existingEmail.rows.length > 0) {
          throw new ConflictError(
            'You have already submitted a response. Our team will contact you shortly.',
            'DUPLICATE_LEAD'
          );
        }
      }

      // 5. Normalize Attribution & Entry Point
      const attribution = normalizeLeadAttribution({
        source: input.source,
        entry_point: input.entry_point,
        utm_source: input.utm_source,
        referrer: input.referrer
      });

      const sanitizedUtmSource = input.utm_source ? input.utm_source.trim().slice(0, 100) : null;
      const sanitizedUtmMedium = input.utm_medium ? input.utm_medium.trim().slice(0, 100) : null;
      const sanitizedUtmCampaign = input.utm_campaign ? input.utm_campaign.trim().slice(0, 150) : null;
      const sanitizedUtmContent = input.utm_content ? input.utm_content.trim().slice(0, 150) : null;
      const sanitizedUtmTerm = input.utm_term ? input.utm_term.trim().slice(0, 150) : null;
      const sanitizedReferrer = input.referrer ? input.referrer.trim().slice(0, 500) : null;
      const sanitizedSourcePage = input.source_page ? input.source_page.trim().slice(0, 255) : null;

      const insertLeadSql = `
        INSERT INTO leads (
          reference_code, full_name, phone, email, service_requested,
          custom_service_description, clinical_notes_encrypted, source, entry_point, source_page,
          utm_source, utm_medium, utm_campaign, utm_content, utm_term,
          referrer, ip_hash, user_agent, canonical_status, version
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, 'new', 1)
        RETURNING id, reference_code, created_at
      `;

      const leadValues = [
        referenceCode,
        input.full_name.trim(),
        input.phone.trim(),
        normalizedEmail,
        input.service_requested,
        customServiceDescription,
        encryptedNotes,
        attribution.source,
        attribution.entry_point,
        sanitizedSourcePage,
        sanitizedUtmSource,
        sanitizedUtmMedium,
        sanitizedUtmCampaign,
        sanitizedUtmContent,
        sanitizedUtmTerm,
        sanitizedReferrer,
        ipHash,
        userAgent || null
      ];

      let leadResult;
      try {
        leadResult = await client.query<{ id: string; reference_code: string; created_at: Date }>(
          insertLeadSql,
          leadValues
        );
      } catch (err: unknown) {
        const dbErr = err as { code?: string; constraint?: string; message?: string };
        if (
          dbErr.code === '23505' ||
          (dbErr.message && (
            dbErr.message.includes('23505') ||
            dbErr.message.includes('duplicate key value') ||
            dbErr.message.includes('uq_leads') ||
            dbErr.message.includes('already exists')
          ))
        ) {
          throw new ConflictError(
            'You have already submitted a response. Our team will contact you shortly.',
            'DUPLICATE_LEAD'
          );
        }
        throw err;
      }
      const newLead = leadResult.rows[0];

      // Initial status history record
      await client.query(
        `INSERT INTO lead_status_history (
          lead_id, from_status, to_status, actor_type, actor_id, reason, metadata
        ) VALUES ($1, NULL, 'new', 'system', 'public_ingestion', 'Public web inquiry submitted', $2)`,
        [newLead.id, JSON.stringify({ source: input.source || 'modal_appointment' })]
      );

      // Audit log record
      await AuditService.recordEvent({
        actorType: 'system',
        actorId: 'public_ingestion',
        action: 'lead.public_submission',
        targetType: 'lead',
        targetId: newLead.id,
        ipAddress,
        userAgent,
        outcome: 'SUCCESS',
        details: {
          reference_code: newLead.reference_code,
          service: input.service_requested,
          source: input.source
        },
        client
      });

      const successResponse = {
        success: true,
        data: {
          reference_code: newLead.reference_code,
          message: 'Your consultation enquiry has been securely received by SAVELIX Clinic. Our clinical coordinator will reach out to you shortly.',
          created_at: newLead.created_at.toISOString()
        }
      };

      // Persist idempotency key if requested
      if (idempotencyKey) {
        const reqHash = idemCheck?.requestHash || IdempotencyService.computeRequestHash('POST', '/api/v1/public/leads', input);
        await IdempotencyService.saveResponse(
          idempotencyKey,
          reqHash,
          201,
          successResponse,
          client
        );
      }

      return successResponse;
    });

    return {
      response: responsePayload,
      replayed: wasReplayed,
      statusCode: wasReplayed ? replayStatusCode : 201
    };
  }

  /**
   * Lists leads with filtering, search, and pagination.
   */
  public static async listLeads(params: {
    status?: LeadStatus;
    source?: LeadSource;
    service?: ServiceOffering;
    search?: string;
    page?: number;
    limit?: number;
    sort?: string;
  }): Promise<{
    leads: Array<{
      id: string;
      reference_code: string;
      full_name: string;
      phone: string;
      email: string | null;
      service_requested: ServiceOffering;
      custom_service_description?: string | null;
      canonical_status: LeadStatus;
      source: LeadSource;
      entry_point: EntryPoint;
      is_anonymized: boolean;
      assigned_to_user_id: string | null;
      version: number;
      created_at: string;
      updated_at: string;
    }>;
    total: number;
    page: number;
    limit: number;
    total_pages: number;
  }> {
    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(1, params.limit || 20));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (params.status) {
      conditions.push(`canonical_status = $${paramIndex++}`);
      values.push(params.status);
    }
    if (params.source) {
      conditions.push(`source = $${paramIndex++}`);
      values.push(params.source);
    }
    if (params.service) {
      conditions.push(`service_requested = $${paramIndex++}`);
      values.push(params.service);
    }
    if (params.search && params.search.trim() !== '') {
      const term = `%${params.search.trim()}%`;
      conditions.push(`(full_name ILIKE $${paramIndex} OR phone ILIKE $${paramIndex} OR reference_code ILIKE $${paramIndex})`);
      paramIndex++;
      values.push(term);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const limitParamIndex = paramIndex++;
    const offsetParamIndex = paramIndex++;

    const combinedQuery = `
      WITH data_rows AS (
        SELECT id, reference_code, full_name, phone, email, service_requested,
               custom_service_description, canonical_status, source, entry_point, is_anonymized,
               assigned_to_user_id, version, created_at, updated_at
        FROM leads
        ${whereClause}
        ORDER BY created_at DESC
        LIMIT $${limitParamIndex} OFFSET $${offsetParamIndex}
      ),
      total_rows AS (
        SELECT COUNT(*) AS total FROM leads ${whereClause}
      )
      SELECT d.*, t.total
      FROM total_rows t
      LEFT JOIN data_rows d ON true
    `;

    const pool = getPool();
    const result = await pool.query<{
      id: string | null;
      reference_code: string | null;
      full_name: string | null;
      phone: string | null;
      email: string | null;
      service_requested: ServiceOffering | null;
      custom_service_description: string | null;
      canonical_status: LeadStatus | null;
      source: LeadSource | null;
      entry_point: EntryPoint | null;
      is_anonymized: boolean | null;
      assigned_to_user_id: string | null;
      version: number | null;
      created_at: Date | null;
      updated_at: Date | null;
      total: string | number;
    }>(combinedQuery, [...values, limit, offset]);

    const rows = result.rows;
    if (rows.length === 0 || rows[0].id === null) {
      const total = rows.length > 0 && rows[0].total != null ? parseInt(String(rows[0].total), 10) : 0;
      return {
        leads: [],
        total,
        page,
        limit,
        total_pages: Math.ceil(total / limit) || 1
      };
    }

    const total = parseInt(String(rows[0].total), 10);
    const formattedLeads = rows.map(row => ({
      id: row.id!,
      reference_code: row.reference_code!,
      full_name: row.full_name!,
      phone: row.phone!,
      email: row.email,
      service_requested: row.service_requested!,
      custom_service_description: row.custom_service_description || null,
      canonical_status: row.canonical_status!,
      source: row.source!,
      entry_point: (row.entry_point as EntryPoint) || 'booking_modal',
      is_anonymized: row.is_anonymized!,
      assigned_to_user_id: row.assigned_to_user_id,
      version: row.version!,
      created_at: new Date(row.created_at!).toISOString(),
      updated_at: new Date(row.updated_at!).toISOString()
    }));

    return {
      leads: formattedLeads,
      total,
      page,
      limit,
      total_pages: Math.ceil(total / limit) || 1
    };
  }

  /**
   * Retrieves full lead details and securely decrypts clinical notes.
   * Access to PHI / clinical notes is strictly audited.
   */
  public static async getLeadById(
    leadId: string,
    actor: { id: string; role: string; ipAddress?: string; userAgent?: string }
  ): Promise<LeadDetailsResponse> {
    const pool = getPool();
    const result = await pool.query<LeadRecord>(
      `SELECT * FROM leads WHERE id = $1`,
      [leadId]
    );

    if (result.rows.length === 0) {
      throw new NotFoundError('Lead not found');
    }

    const lead = result.rows[0];

    // Decrypt clinical notes if present and not anonymized
    let clinicalNotes: string | null = null;
    if (lead.clinical_notes_encrypted && !lead.is_anonymized) {
      try {
        clinicalNotes = decryptClinicalNotes(lead.clinical_notes_encrypted);
      } catch {
        clinicalNotes = '[Clinical notes could not be decrypted with current key ring]';
      }
    }

    // Audit the read of lead details & clinical notes asynchronously
    void AuditService.recordEvent({
      actorType: 'admin_user',
      actorId: actor.id,
      action: 'lead.view_details',
      targetType: 'lead',
      targetId: lead.id,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
      outcome: 'SUCCESS',
      details: {
        reference_code: lead.reference_code,
        has_clinical_notes: Boolean(lead.clinical_notes_encrypted),
        is_anonymized: lead.is_anonymized
      }
    });

    return {
      id: lead.id,
      reference_code: lead.reference_code,
      full_name: lead.full_name,
      phone: lead.phone,
      email: lead.email,
      service_requested: lead.service_requested,
      custom_service_description: lead.custom_service_description || null,
      clinical_notes: clinicalNotes,
      canonical_status: lead.canonical_status,
      source: lead.source,
      entry_point: (lead.entry_point as EntryPoint) || 'booking_modal',
      source_page: lead.source_page,
      utm_source: lead.utm_source,
      utm_medium: lead.utm_medium,
      utm_campaign: lead.utm_campaign,
      utm_content: lead.utm_content,
      utm_term: lead.utm_term,
      referrer: lead.referrer,
      is_anonymized: lead.is_anonymized,
      assigned_to_user_id: lead.assigned_to_user_id,
      version: lead.version,
      created_at: new Date(lead.created_at).toISOString(),
      updated_at: new Date(lead.updated_at).toISOString()
    };
  }

  /**
   * Updates canonical lead status enforcing:
   * 1. State machine allowed transitions
   * 2. Optimistic concurrency control (version)
   * 3. Transactional lead_status_history append
   * 4. Audit log recording
   */
  public static async updateLeadStatus(
    leadId: string,
    newStatus: LeadStatus,
    version: number,
    reason?: string,
    metadata?: Record<string, unknown>,
    actor?: {
      type: 'admin_user' | 'monitoring_service';
      id: string;
      ipAddress?: string;
      userAgent?: string;
    }
  ): Promise<{
    id: string;
    reference_code: string;
    canonical_status: LeadStatus;
    version: number;
    updated_at: string;
  }> {
    return withTransaction(async (client: pg.PoolClient) => {
      // Fetch lead row with lock
      const leadResult = await client.query<LeadRecord>(
        `SELECT id, reference_code, canonical_status, version, is_anonymized 
         FROM leads 
         WHERE id = $1 
         FOR UPDATE`,
        [leadId]
      );

      if (leadResult.rows.length === 0) {
        throw new NotFoundError('Lead not found');
      }

      const lead = leadResult.rows[0];

      // Optimistic concurrency check
      if (lead.version !== version) {
        throw new ConflictError(
          'Lead was modified by another user or process. Please refresh and retry.',
          'LEAD_VERSION_CONFLICT',
          {
            current_version: lead.version,
            submitted_version: version,
            current_status: lead.canonical_status
          }
        );
      }

      // State machine validation
      assertValidStatusTransition(lead.canonical_status, newStatus);

      // Perform update
      const updateResult = await client.query<{
        id: string;
        reference_code: string;
        canonical_status: LeadStatus;
        version: number;
        updated_at: Date;
      }>(
        `UPDATE leads 
         SET canonical_status = $1, 
             version = version + 1, 
             updated_at = CURRENT_TIMESTAMP 
         WHERE id = $2 AND version = $3 
         RETURNING id, reference_code, canonical_status, version, updated_at`,
        [newStatus, leadId, version]
      );

      const updatedLead = updateResult.rows[0];

      const actorType = actor?.type || 'admin_user';
      const actorId = actor?.id || 'unknown';

      // Insert status history entry
      await client.query(
        `INSERT INTO lead_status_history (
          lead_id, from_status, to_status, actor_type, actor_id, reason, metadata
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          leadId,
          lead.canonical_status,
          newStatus,
          actorType,
          actorId,
          reason || null,
          JSON.stringify(metadata || {})
        ]
      );

      // Record audit log
      await AuditService.recordEvent({
        actorType,
        actorId,
        action: 'lead.status_updated',
        targetType: 'lead',
        targetId: leadId,
        ipAddress: actor?.ipAddress,
        userAgent: actor?.userAgent,
        outcome: 'SUCCESS',
        details: {
          from_status: lead.canonical_status,
          to_status: newStatus,
          previous_version: lead.version,
          new_version: updatedLead.version,
          reason
        },
        client
      });

      return {
        id: updatedLead.id,
        reference_code: updatedLead.reference_code,
        canonical_status: updatedLead.canonical_status,
        version: updatedLead.version,
        updated_at: updatedLead.updated_at.toISOString()
      };
    });
  }

  /**
   * Updates non-status lead fields (e.g. staff assignment).
   * Status updates are strictly disallowed via this endpoint.
   */
  public static async updateLeadDetails(
    leadId: string,
    version: number,
    assignedToUserId?: string | null,
    actor?: { id: string; role: string; ipAddress?: string; userAgent?: string }
  ): Promise<{
    id: string;
    reference_code: string;
    assigned_to_user_id: string | null;
    version: number;
    updated_at: string;
  }> {
    return withTransaction(async (client: pg.PoolClient) => {
      const leadResult = await client.query<LeadRecord>(
        `SELECT id, reference_code, assigned_to_user_id, version 
         FROM leads 
         WHERE id = $1 
         FOR UPDATE`,
        [leadId]
      );

      if (leadResult.rows.length === 0) {
        throw new NotFoundError('Lead not found');
      }

      const lead = leadResult.rows[0];

      if (lead.version !== version) {
        throw new ConflictError(
          'Lead was modified by another user or process. Please refresh and retry.',
          'LEAD_VERSION_CONFLICT',
          {
            current_version: lead.version,
            submitted_version: version
          }
        );
      }

      // If assigned_to_user_id is provided, verify user exists
      if (assignedToUserId) {
        const userCheck = await client.query('SELECT id, is_active FROM users WHERE id = $1', [assignedToUserId]);
        if (userCheck.rows.length === 0 || !userCheck.rows[0].is_active) {
          throw new ValidationError('Assigned user does not exist or is inactive.');
        }
      }

      const updateResult = await client.query<{
        id: string;
        reference_code: string;
        assigned_to_user_id: string | null;
        version: number;
        updated_at: Date;
      }>(
        `UPDATE leads 
         SET assigned_to_user_id = $1, 
             version = version + 1, 
             updated_at = CURRENT_TIMESTAMP 
         WHERE id = $2 AND version = $3 
         RETURNING id, reference_code, assigned_to_user_id, version, updated_at`,
        [assignedToUserId ?? null, leadId, version]
      );

      const updated = updateResult.rows[0];

      if (actor) {
        await AuditService.recordEvent({
          actorType: 'admin_user',
          actorId: actor.id,
          action: 'lead.details_updated',
          targetType: 'lead',
          targetId: leadId,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          outcome: 'SUCCESS',
          details: {
            assigned_to_user_id: updated.assigned_to_user_id,
            previous_assigned: lead.assigned_to_user_id,
            new_version: updated.version
          },
          client
        });
      }

      return {
        id: updated.id,
        reference_code: updated.reference_code,
        assigned_to_user_id: updated.assigned_to_user_id,
        version: updated.version,
        updated_at: updated.updated_at.toISOString()
      };
    });
  }

  /**
   * Executes privacy-preserving lead anonymization (right-to-erasure).
   * Expunges PII (name = 'REDACTED', phone = '+910000000000', email = NULL, notes = NULL).
   * Retains status history with anonymization note for compliance and analytics.
   */
  public static async anonymizeLead(
    leadId: string,
    reason: string,
    actor: { id: string; role: string; ipAddress?: string; userAgent?: string }
  ): Promise<{
    id: string;
    reference_code: string;
    is_anonymized: boolean;
    message: string;
    updated_at: string;
  }> {
    if (!reason || reason.trim() === '') {
      throw new ValidationError('A formal justification reason is required for lead anonymization.');
    }

    return withTransaction(async (client: pg.PoolClient) => {
      const leadResult = await client.query<LeadRecord>(
        `SELECT id, reference_code, canonical_status, is_anonymized, version 
         FROM leads 
         WHERE id = $1 
         FOR UPDATE`,
        [leadId]
      );

      if (leadResult.rows.length === 0) {
        throw new NotFoundError('Lead not found');
      }

      const lead = leadResult.rows[0];

      if (lead.is_anonymized) {
        throw new ConflictError('Lead has already been anonymized.', 'LEAD_ALREADY_ANONYMIZED');
      }

      const updateResult = await client.query<{
        id: string;
        reference_code: string;
        is_anonymized: boolean;
        updated_at: Date;
      }>(
        `UPDATE leads 
         SET full_name = 'REDACTED',
             phone = '+910000000000',
             email = NULL,
             clinical_notes_encrypted = NULL,
             is_anonymized = TRUE,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP 
         WHERE id = $1 
         RETURNING id, reference_code, is_anonymized, updated_at`,
        [leadId]
      );

      const anonymizedLead = updateResult.rows[0];

      // Append record to lead status history
      await client.query(
        `INSERT INTO lead_status_history (
          lead_id, from_status, to_status, actor_type, actor_id, reason, metadata
        ) VALUES ($1, $2, $2, 'admin_user', $3, $4, $5)`,
        [
          leadId,
          lead.canonical_status,
          actor.id,
          `PII permanently expunged per right-to-erasure. Reason: ${reason.trim()}`,
          JSON.stringify({ anonymized: true, previous_reference: lead.reference_code })
        ]
      );

      // Record high-priority audit log
      await AuditService.recordEvent({
        actorType: 'admin_user',
        actorId: actor.id,
        action: 'lead.anonymized',
        targetType: 'lead',
        targetId: leadId,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        outcome: 'SUCCESS',
        details: {
          reason: reason.trim(),
          reference_code: lead.reference_code
        },
        client
      });

      return {
        id: anonymizedLead.id,
        reference_code: anonymizedLead.reference_code,
        is_anonymized: true,
        message: 'Patient personal identifying information (PII) and clinical notes permanently expunged. Status history retained for audit compliance.',
        updated_at: anonymizedLead.updated_at.toISOString()
      };
    });
  }

  /**
   * Fetches the append-only status change audit history for a lead.
   */
  public static async getLeadHistory(leadId: string): Promise<Array<{
    id: string;
    from_status: LeadStatus | null;
    to_status: LeadStatus;
    actor_type: string;
    actor_id: string;
    reason: string | null;
    metadata: Record<string, unknown>;
    created_at: string;
  }>> {
    const pool = getPool();
    const result = await pool.query<{
      id: string;
      from_status: LeadStatus | null;
      to_status: LeadStatus;
      actor_type: string;
      actor_id: string;
      reason: string | null;
      metadata: Record<string, unknown>;
      created_at: Date;
    }>(
      `SELECT id, from_status, to_status, actor_type, actor_id, reason, metadata, created_at
       FROM lead_status_history
       WHERE lead_id = $1
       ORDER BY created_at ASC`,
      [leadId]
    );

    return result.rows.map(row => ({
      id: row.id,
      from_status: row.from_status,
      to_status: row.to_status,
      actor_type: row.actor_type,
      actor_id: row.actor_id,
      reason: row.reason,
      metadata: row.metadata || {},
      created_at: new Date(row.created_at).toISOString()
    }));
  }

  /**
   * Consolidated single-query KPI metrics for CRM Overview dashboard.
   * Executes exactly 1 SQL statement per API request.
   */
  public static async getDashboardMetrics(options?: {
    days?: number;
    startDate?: string;
    endDate?: string;
  }): Promise<{
    pipeline: {
      new_count: number;
      contacted_count: number;
      follow_up_count: number;
      converted_count: number;
      rejected_count: number;
      unreachable_count: number;
      not_interested_count: number;
      completed_count: number;
      total_active_leads: number;
    };
    source_breakdown: Array<{ source: string; count: number; percentage: number }>;
    entry_point_breakdown: Array<{ entry_point: string; count: number; percentage: number }>;
    recent_trend: Array<{ date: string; count: number }>;
    total_in_period: number;
  }> {
    const pool = getPool();
    const days = options?.days !== undefined ? options.days : undefined;
    let startDate: Date | null = null;
    let endDate: Date | null = options?.endDate ? new Date(options.endDate) : null;

    if (options?.startDate) {
      startDate = new Date(options.startDate);
    } else if (days !== undefined && days > 0) {
      startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    }

    const trendStartTs = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const sql = `
      WITH date_bounds AS (
        SELECT
          $1::timestamptz AS start_ts,
          $2::timestamptz AS end_ts,
          $3::timestamptz AS trend_start_ts
      ),
      filtered_leads AS (
        SELECT l.*
        FROM leads l, date_bounds b
        WHERE NOT l.is_anonymized
          AND (b.start_ts IS NULL OR l.created_at >= b.start_ts)
          AND (b.end_ts IS NULL OR l.created_at <= b.end_ts)
      ),
      kpi AS (
        SELECT
          COUNT(CASE WHEN canonical_status = 'new' THEN 1 END) AS new_count,
          COUNT(CASE WHEN canonical_status = 'contacted' THEN 1 END) AS contacted_count,
          COUNT(CASE WHEN canonical_status = 'follow_up' THEN 1 END) AS follow_up_count,
          COUNT(CASE WHEN canonical_status = 'converted' THEN 1 END) AS converted_count,
          COUNT(CASE WHEN canonical_status = 'rejected' THEN 1 END) AS rejected_count,
          COUNT(CASE WHEN canonical_status = 'unreachable' THEN 1 END) AS unreachable_count,
          COUNT(CASE WHEN canonical_status = 'not_interested' THEN 1 END) AS not_interested_count,
          COUNT(CASE WHEN canonical_status = 'completed' THEN 1 END) AS completed_count,
          COUNT(*) AS total_count
        FROM filtered_leads
      ),
      sources AS (
        SELECT COALESCE(json_agg(s), '[]'::json) AS source_data FROM (
          SELECT source, COUNT(*)::text AS count
          FROM filtered_leads
          GROUP BY source
          ORDER BY COUNT(*) DESC
        ) s
      ),
      entry_points AS (
        SELECT COALESCE(json_agg(e), '[]'::json) AS entry_point_data FROM (
          SELECT COALESCE(entry_point, 'booking_modal') AS entry_point, COUNT(*)::text AS count
          FROM filtered_leads
          GROUP BY COALESCE(entry_point, 'booking_modal')
          ORDER BY COUNT(*) DESC
        ) e
      ),
      trends AS (
        SELECT COALESCE(json_agg(t.created_at), '[]'::json) AS trend_data FROM (
          SELECT l.created_at
          FROM leads l, date_bounds b
          WHERE NOT l.is_anonymized
            AND l.created_at >= b.trend_start_ts
          ORDER BY l.created_at ASC
        ) t
      )
      SELECT kpi.*, sources.source_data, entry_points.entry_point_data, trends.trend_data
      FROM kpi
      LEFT JOIN sources ON true
      LEFT JOIN entry_points ON true
      LEFT JOIN trends ON true
    `;

    const result = await pool.query<{
      new_count: string | number;
      contacted_count: string | number;
      follow_up_count: string | number;
      converted_count: string | number;
      rejected_count: string | number;
      unreachable_count: string | number;
      not_interested_count: string | number;
      completed_count: string | number;
      total_count: string | number;
      source_data: Array<{ source: string; count: string | number }> | null;
      entry_point_data: Array<{ entry_point: string; count: string | number }> | null;
      trend_data: Array<string | Date> | null;
    }>(sql, [startDate, endDate, trendStartTs]);

    const row = result.rows[0] || {
      new_count: 0,
      contacted_count: 0,
      follow_up_count: 0,
      converted_count: 0,
      rejected_count: 0,
      unreachable_count: 0,
      not_interested_count: 0,
      completed_count: 0,
      total_count: 0,
      source_data: [],
      entry_point_data: [],
      trend_data: []
    };

    const totalInPeriod = parseInt(String(row.total_count || '0'), 10);
    const sourceData = Array.isArray(row.source_data) ? row.source_data : [];
    const entryPointData = Array.isArray(row.entry_point_data) ? row.entry_point_data : [];
    const trendData = Array.isArray(row.trend_data) ? row.trend_data : [];

    const sourceBreakdown = sourceData.map((r) => {
      const count = parseInt(String(r.count), 10);
      const percentage = totalInPeriod > 0 ? Math.round((count / totalInPeriod) * 100) : 0;
      return {
        source: r.source,
        count,
        percentage
      };
    });

    const entryPointBreakdown = entryPointData.map((r) => {
      const count = parseInt(String(r.count), 10);
      const percentage = totalInPeriod > 0 ? Math.round((count / totalInPeriod) * 100) : 0;
      return {
        entry_point: r.entry_point,
        count,
        percentage
      };
    });

    const dailyTrendMap: Record<string, number> = {};
    for (const dStr of trendData) {
      const d = new Date(dStr).toISOString().slice(0, 10);
      dailyTrendMap[d] = (dailyTrendMap[d] || 0) + 1;
    }

    const recentTrend = Object.entries(dailyTrendMap).map(([date, count]) => ({
      date,
      count
    }));

    return {
      pipeline: {
        new_count: parseInt(String(row.new_count || '0'), 10),
        contacted_count: parseInt(String(row.contacted_count || '0'), 10),
        follow_up_count: parseInt(String(row.follow_up_count || '0'), 10),
        converted_count: parseInt(String(row.converted_count || '0'), 10),
        rejected_count: parseInt(String(row.rejected_count || '0'), 10),
        unreachable_count: parseInt(String(row.unreachable_count || '0'), 10),
        not_interested_count: parseInt(String(row.not_interested_count || '0'), 10),
        completed_count: parseInt(String(row.completed_count || '0'), 10),
        total_active_leads: totalInPeriod
      },
      source_breakdown: sourceBreakdown,
      entry_point_breakdown: entryPointBreakdown,
      recent_trend: recentTrend,
      total_in_period: totalInPeriod
    };
  }

  /**
   * First-party website telemetry and marketing conversion intelligence.
   * Executes exactly 1 SQL statement per API request. Supports dynamic date-range filtering.
   */
  public static async getWebsiteAnalytics(options?: {
    days?: number;
    startDate?: string;
    endDate?: string;
  }): Promise<{
    total_inquiries: number;
    status_distribution: Record<string, number>;
    service_distribution: Array<{ service: string; count: number }>;
    utm_sources: Array<{ source: string; count: number }>;
    utm_campaigns: Array<{ campaign: string; count: number }>;
    daily_volume: Array<{ date: string; count: number }>;
    conversion_rate: number;
    reporting_window_days: number;
  }> {
    const pool = getPool();
    const days = options?.days !== undefined ? options.days : 14;
    let startDate: Date | null = null;
    let endDate: Date | null = options?.endDate ? new Date(options.endDate) : null;

    if (options?.startDate) {
      startDate = new Date(options.startDate);
    } else if (days > 0) {
      startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    } // If days === 0, startDate remains null (All Time)

    const sql = `
      WITH statuses AS (
        SELECT COALESCE(json_agg(st), '[]'::json) AS status_data FROM (
          SELECT canonical_status, COUNT(*)::text AS count
          FROM leads
          WHERE NOT is_anonymized
            AND ($1::timestamptz IS NULL OR created_at >= $1)
            AND ($2::timestamptz IS NULL OR created_at <= $2)
          GROUP BY canonical_status
        ) st
      ),
      services AS (
        SELECT COALESCE(json_agg(sv), '[]'::json) AS service_data FROM (
          SELECT service_requested, COUNT(*)::text AS count
          FROM leads
          WHERE NOT is_anonymized
            AND ($1::timestamptz IS NULL OR created_at >= $1)
            AND ($2::timestamptz IS NULL OR created_at <= $2)
          GROUP BY service_requested
          ORDER BY COUNT(*) DESC
        ) sv
      ),
      utm_sources AS (
        SELECT COALESCE(json_agg(us), '[]'::json) AS source_data FROM (
          SELECT COALESCE(utm_source, 'direct / organic') AS source, COUNT(*)::text AS count
          FROM leads
          WHERE NOT is_anonymized
            AND ($1::timestamptz IS NULL OR created_at >= $1)
            AND ($2::timestamptz IS NULL OR created_at <= $2)
          GROUP BY COALESCE(utm_source, 'direct / organic')
          ORDER BY COUNT(*) DESC
          LIMIT 10
        ) us
      ),
      utm_campaigns AS (
        SELECT COALESCE(json_agg(uc), '[]'::json) AS campaign_data FROM (
          SELECT COALESCE(utm_campaign, 'none') AS campaign, COUNT(*)::text AS count
          FROM leads
          WHERE NOT is_anonymized
            AND ($1::timestamptz IS NULL OR created_at >= $1)
            AND ($2::timestamptz IS NULL OR created_at <= $2)
          GROUP BY COALESCE(utm_campaign, 'none')
          ORDER BY COUNT(*) DESC
          LIMIT 10
        ) uc
      ),
      daily AS (
        SELECT COALESCE(json_agg(dl.created_at), '[]'::json) AS daily_data FROM (
          SELECT created_at
          FROM leads
          WHERE NOT is_anonymized
            AND ($1::timestamptz IS NULL OR created_at >= $1)
            AND ($2::timestamptz IS NULL OR created_at <= $2)
          ORDER BY created_at ASC
        ) dl
      )
      SELECT statuses.status_data, services.service_data, utm_sources.source_data, utm_campaigns.campaign_data, daily.daily_data
      FROM statuses
      LEFT JOIN services ON true
      LEFT JOIN utm_sources ON true
      LEFT JOIN utm_campaigns ON true
      LEFT JOIN daily ON true
    `;

    const result = await pool.query<{
      status_data: Array<{ canonical_status: string; count: string | number }> | null;
      service_data: Array<{ service_requested: string; count: string | number }> | null;
      source_data: Array<{ source: string; count: string | number }> | null;
      campaign_data: Array<{ campaign: string; count: string | number }> | null;
      daily_data: Array<string | Date> | null;
    }>(sql, [startDate, endDate]);

    const row = result.rows[0] || {
      status_data: [],
      service_data: [],
      source_data: [],
      campaign_data: [],
      daily_data: []
    };

    const statusList = Array.isArray(row.status_data) ? row.status_data : [];
    const serviceList = Array.isArray(row.service_data) ? row.service_data : [];
    const sourceList = Array.isArray(row.source_data) ? row.source_data : [];
    const campaignList = Array.isArray(row.campaign_data) ? row.campaign_data : [];
    const dailyList = Array.isArray(row.daily_data) ? row.daily_data : [];

    const dailyVolumeMap: Record<string, number> = {};
    for (const dStr of dailyList) {
      const d = new Date(dStr).toISOString().slice(0, 10);
      dailyVolumeMap[d] = (dailyVolumeMap[d] || 0) + 1;
    }

    const dailyVolume = Object.entries(dailyVolumeMap).map(([date, count]) => ({
      date,
      count
    }));

    const statusDist: Record<string, number> = {};
    let totalInquiries = 0;
    let convertedCount = 0;

    for (const s of statusList) {
      const c = parseInt(String(s.count), 10);
      statusDist[s.canonical_status] = c;
      totalInquiries += c;
      if (s.canonical_status === 'converted' || s.canonical_status === 'completed') {
        convertedCount += c;
      }
    }

    const conversionRate = totalInquiries > 0
      ? Math.round((convertedCount / totalInquiries) * 1000) / 10
      : 0;

    return {
      total_inquiries: totalInquiries,
      status_distribution: statusDist,
      service_distribution: serviceList.map(r => ({
        service: r.service_requested,
        count: parseInt(String(r.count), 10)
      })),
      utm_sources: sourceList.map(r => ({
        source: r.source,
        count: parseInt(String(r.count), 10)
      })),
      utm_campaigns: campaignList.map(r => ({
        campaign: r.campaign,
        count: parseInt(String(r.count), 10)
      })),
      daily_volume: dailyVolume,
      conversion_rate: conversionRate,
      reporting_window_days: days
    };
  }
}

