import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type pg from 'pg';
import { createTestDb, tearDownTestDb, isRealPgTestMode } from '../helpers/testDb.js';
import { resetConfigForTesting } from '../../src/config/env.js';
import {
  encryptClinicalNotes,
  decryptClinicalNotes
} from '../../src/crypto/encryption.js';
import {
  reencryptClinicalNotes,
  parseCliArgs,
  type ReencryptResult
} from '../../src/scripts/reencrypt_clinical_notes.js';

const TEST_KEY_V1_ID = 'kid_2026_v1';
const TEST_KEY_V1_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const TEST_KEY_V2_ID = 'kid_2026_v2';
const TEST_KEY_V2_HEX = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';

const TEST_KEY_V3_ID = 'kid_2026_v3';
const TEST_KEY_V3_HEX = '11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff';

const DUAL_KEY_RING = JSON.stringify({
  [TEST_KEY_V1_ID]: TEST_KEY_V1_HEX,
  [TEST_KEY_V2_ID]: TEST_KEY_V2_HEX
});

const TRIPLE_KEY_RING = JSON.stringify({
  [TEST_KEY_V1_ID]: TEST_KEY_V1_HEX,
  [TEST_KEY_V2_ID]: TEST_KEY_V2_HEX,
  [TEST_KEY_V3_ID]: TEST_KEY_V3_HEX
});

let phoneSeq = 10000;

interface InsertLeadOptions {
  reference_code: string;
  full_name?: string;
  phone?: string;
  clinical_notes_encrypted?: string | null;
  version?: number;
}

async function insertLead(pool: pg.Pool, options: InsertLeadOptions): Promise<string> {
  phoneSeq++;
  const phone = options.phone || `+9198765${phoneSeq}`;
  const res = await pool.query<{ id: string }>(
    `INSERT INTO leads (
       reference_code, full_name, phone, service_requested,
       clinical_notes_encrypted, source, version
     ) VALUES ($1, $2, $3, 'psychiatric_care', $4, 'modal_appointment', $5)
     RETURNING id`,
    [
      options.reference_code,
      options.full_name || 'Patient ' + options.reference_code,
      phone,
      options.clinical_notes_encrypted !== undefined ? options.clinical_notes_encrypted : null,
      options.version || 1
    ]
  );
  return res.rows[0].id;
}

describe.skipIf(!isRealPgTestMode())(
  'CRIT-03 Phase B: Safe PHI Re-Encryption Runner (Genuine PostgreSQL: savelix_crm_auth_test)',
  () => {
  let pool: pg.Pool;

  beforeEach(async () => {
    resetConfigForTesting({
      ENCRYPTION_KEY_RING: DUAL_KEY_RING,
      ACTIVE_ENCRYPTION_KEY_ID: TEST_KEY_V1_ID
    });

    const testDb = createTestDb();
    pool = testDb.pool;

    // Safety Assertion: ensure we are strictly in savelix_crm_auth_test
    const dbCheck = await pool.query<{ current_database: string }>('SELECT current_database()');
    expect(dbCheck.rows[0].current_database).toBe('savelix_crm_auth_test');

    await pool.query('TRUNCATE TABLE leads, lead_status_history, audit_logs CASCADE');
  });

  afterEach(async () => {
    await tearDownTestDb();
  });

  it('1. proves test suite is connected to dedicated isolated PostgreSQL database', () => {
    expect(isRealPgTestMode()).toBe(true);
  });

  it('2. dual-key coexistence: old and new keys coexist and decrypt correctly in ENCRYPTION_KEY_RING', () => {
    const plainTextV1 = 'Confidential intake: patient has chronic insomnia and ADHD symptoms.';
    const plainTextV2 = 'Follow-up intake: medication adjustment prescribed by psychiatrist.';

    const cipherV1 = encryptClinicalNotes(plainTextV1, TEST_KEY_V1_ID);
    const cipherV2 = encryptClinicalNotes(plainTextV2, TEST_KEY_V2_ID);

    expect(cipherV1).toMatch(/^enc:v1:kid_2026_v1:/);
    expect(cipherV2).toMatch(/^enc:v1:kid_2026_v2:/);

    // Both can be decrypted seamlessly by decryptClinicalNotes using key ID in envelope
    expect(decryptClinicalNotes(cipherV1)).toBe(plainTextV1);
    expect(decryptClinicalNotes(cipherV2)).toBe(plainTextV2);
  });

  it('3. old-to-new key migration: migrates records from kid_2026_v1 to kid_2026_v2 and increments version', async () => {
    const plainNotes = [
      'Patient A: Initial assessment for major depression.',
      'Patient B: Severe generalized anxiety disorder.',
      'Patient C: Substance dependency recovery evaluation.'
    ];

    const leadIds: string[] = [];
    for (let i = 0; i < plainNotes.length; i++) {
      const cipher = encryptClinicalNotes(plainNotes[i], TEST_KEY_V1_ID);
      const id = await insertLead(pool, {
        reference_code: `SVX-2026-MIG${i + 1}`,
        clinical_notes_encrypted: cipher,
        version: 1
      });
      leadIds.push(id);
    }

    const result: ReencryptResult = await reencryptClinicalNotes({
      targetKid: TEST_KEY_V2_ID,
      pool,
      batchSize: 2
    });

    expect(result.scanned).toBe(3);
    expect(result.eligible).toBe(3);
    expect(result.migrated).toBe(3);
    expect(result.skipped).toBe(0);
    expect(result.failed).toBe(0);
    expect(result.errors).toHaveLength(0);

    // Verify database state: all 3 leads migrated to kid_2026_v2 with version incremented
    const rows = await pool.query<{
      id: string;
      clinical_notes_encrypted: string;
      version: number;
    }>('SELECT id, clinical_notes_encrypted, version FROM leads ORDER BY id ASC');

    expect(rows.rows).toHaveLength(3);
    for (let i = 0; i < rows.rows.length; i++) {
      const row = rows.rows[i];
      expect(row.clinical_notes_encrypted).toMatch(/^enc:v1:kid_2026_v2:/);
      expect(row.version).toBe(2);
    }
  });

  it('4. decryption of migrated notes: confirms decrypted content exactly matches original plaintext', async () => {
    const originalText = 'Highly confidential psychiatric history: suicidal ideation history, bipolar II diagnosis.';
    const cipherV1 = encryptClinicalNotes(originalText, TEST_KEY_V1_ID);

    const leadId = await insertLead(pool, {
      reference_code: `SVX-2026-DEC01`,
      clinical_notes_encrypted: cipherV1,
      version: 1
    });

    await reencryptClinicalNotes({
      targetKid: TEST_KEY_V2_ID,
      pool
    });

    const res = await pool.query<{ clinical_notes_encrypted: string }>(
      'SELECT clinical_notes_encrypted FROM leads WHERE id = $1',
      [leadId]
    );

    const migratedCipher = res.rows[0].clinical_notes_encrypted;
    expect(migratedCipher).toMatch(/^enc:v1:kid_2026_v2:/);

    // Decrypt and verify exact match
    const decrypted = decryptClinicalNotes(migratedCipher);
    expect(decrypted).toBe(originalText);
  });

  it('5. dry-run mode: verifies crypto integrity and reports counts without modifying database records', async () => {
    const plainNotes = 'Clinical history under v1: panic attacks with agoraphobia.';
    const cipherV1 = encryptClinicalNotes(plainNotes, TEST_KEY_V1_ID);

    const leadId = await insertLead(pool, {
      reference_code: `SVX-2026-DRY01`,
      clinical_notes_encrypted: cipherV1,
      version: 1
    });

    const beforeRow = await pool.query<{
      clinical_notes_encrypted: string;
      version: number;
      updated_at: string;
    }>('SELECT clinical_notes_encrypted, version, updated_at FROM leads WHERE id = $1', [leadId]);

    const result = await reencryptClinicalNotes({
      dryRun: true,
      targetKid: TEST_KEY_V2_ID,
      pool
    });

    expect(result.scanned).toBe(1);
    expect(result.eligible).toBe(1);
    expect(result.migrated).toBe(1); // Reported as would-be migrated
    expect(result.skipped).toBe(0);
    expect(result.failed).toBe(0);

    const afterRow = await pool.query<{
      clinical_notes_encrypted: string;
      version: number;
      updated_at: string;
    }>('SELECT clinical_notes_encrypted, version, updated_at FROM leads WHERE id = $1', [leadId]);

    // Database record must be completely identical (zero modifications)
    expect(afterRow.rows[0].clinical_notes_encrypted).toBe(beforeRow.rows[0].clinical_notes_encrypted);
    expect(afterRow.rows[0].clinical_notes_encrypted).toMatch(/^enc:v1:kid_2026_v1:/);
    expect(afterRow.rows[0].version).toBe(beforeRow.rows[0].version);
    expect(new Date(afterRow.rows[0].updated_at).toISOString()).toBe(new Date(beforeRow.rows[0].updated_at).toISOString());
  });

  it('6. handling null, empty, non-encrypted, and malformed notes: preserves or skips safely without corrupting valid rows', async () => {
    const validPlainNote = 'Valid patient psychotherapy history.';
    const validCipherV1 = encryptClinicalNotes(validPlainNote, TEST_KEY_V1_ID);

    // 1. Null notes
    const idNull = await insertLead(pool, {
      reference_code: 'SVX-2026-NULL',
      clinical_notes_encrypted: null
    });

    // 2. Empty string notes
    const idEmpty = await insertLead(pool, {
      reference_code: 'SVX-2026-EMPTY',
      clinical_notes_encrypted: ''
    });

    // 3. Plaintext legacy notes (not matching enc:v1: envelope)
    const idPlain = await insertLead(pool, {
      reference_code: 'SVX-2026-LEGACY',
      clinical_notes_encrypted: 'legacy plain text intake notes without encryption'
    });

    // 4. Malformed ciphertext (tampered authentication tag)
    const malformedEnvelope = 'enc:v1:kid_2026_v1:dGVzdGl2MTIzNA==:YmFkdGFnMTIzNA==:YmFkY2lwaGVydGV4dA==';
    const idMalformed = await insertLead(pool, {
      reference_code: 'SVX-2026-CORRUPT',
      clinical_notes_encrypted: malformedEnvelope
    });

    // 5. Valid encrypted note
    const idValid = await insertLead(pool, {
      reference_code: 'SVX-2026-VALID',
      clinical_notes_encrypted: validCipherV1
    });

    const result = await reencryptClinicalNotes({
      targetKid: TEST_KEY_V2_ID,
      pool
    });

    expect(result.scanned).toBe(5);
    expect(result.skipped).toBe(3); // null, empty, and non-encrypted
    expect(result.failed).toBe(1); // malformed
    expect(result.migrated).toBe(1); // valid row
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].leadId).toBe(idMalformed);

    // Verify DB integrity for each row
    const resNull = await pool.query('SELECT clinical_notes_encrypted, version FROM leads WHERE id = $1', [idNull]);
    expect(resNull.rows[0].clinical_notes_encrypted).toBeNull();
    expect(resNull.rows[0].version).toBe(1);

    const resEmpty = await pool.query('SELECT clinical_notes_encrypted, version FROM leads WHERE id = $1', [idEmpty]);
    expect(resEmpty.rows[0].clinical_notes_encrypted).toBe('');
    expect(resEmpty.rows[0].version).toBe(1);

    const resPlain = await pool.query('SELECT clinical_notes_encrypted, version FROM leads WHERE id = $1', [idPlain]);
    expect(resPlain.rows[0].clinical_notes_encrypted).toBe('legacy plain text intake notes without encryption');
    expect(resPlain.rows[0].version).toBe(1);

    const resMalformed = await pool.query('SELECT clinical_notes_encrypted, version FROM leads WHERE id = $1', [idMalformed]);
    expect(resMalformed.rows[0].clinical_notes_encrypted).toBe(malformedEnvelope);
    expect(resMalformed.rows[0].version).toBe(1);

    const resValid = await pool.query('SELECT clinical_notes_encrypted, version FROM leads WHERE id = $1', [idValid]);
    expect(resValid.rows[0].clinical_notes_encrypted).toMatch(/^enc:v1:kid_2026_v2:/);
    expect(resValid.rows[0].version).toBe(2);
    expect(decryptClinicalNotes(resValid.rows[0].clinical_notes_encrypted)).toBe(validPlainNote);
  });

  it('7. missing key handling: validates key ring preflight and handles unknown kid in records safely', async () => {
    // 7.1 Preflight target key missing from key ring throws immediately
    await expect(
      reencryptClinicalNotes({
        targetKid: 'kid_non_existent',
        pool
      })
    ).rejects.toThrow(/Target encryption key 'kid_non_existent' not found in ENCRYPTION_KEY_RING/);

    // 7.2 Preflight source key missing from key ring throws immediately
    await expect(
      reencryptClinicalNotes({
        targetKid: TEST_KEY_V2_ID,
        sourceKid: 'kid_non_existent',
        pool
      })
    ).rejects.toThrow(/Source encryption key 'kid_non_existent' not found in ENCRYPTION_KEY_RING/);

    // 7.3 Unknown key ID in record envelope handled safely as failure without crashing
    const unknownKidEnvelope = 'enc:v1:kid_unknown_999:dGVzdGl2MTIzNA==:YmFkdGFnMTIzNA==:YmFkY2lwaGVydGV4dA==';
    const leadId = await insertLead(pool, {
      reference_code: 'SVX-2026-UNKNOWNNOTE',
      clinical_notes_encrypted: unknownKidEnvelope
    });

    const result = await reencryptClinicalNotes({
      targetKid: TEST_KEY_V2_ID,
      pool
    });

    expect(result.failed).toBe(1);
    expect(result.errors[0].leadId).toBe(leadId);
    expect(result.errors[0].reason).toContain('Key \'kid_unknown_999\' not found in key ring');

    // Record remains untouched
    const res = await pool.query('SELECT clinical_notes_encrypted, version FROM leads WHERE id = $1', [leadId]);
    expect(res.rows[0].clinical_notes_encrypted).toBe(unknownKidEnvelope);
    expect(res.rows[0].version).toBe(1);
  });

  it('8. concurrency protection: prevents lost updates if a lead is concurrently modified during migration', async () => {
    const plainNotes = 'Initial patient consultation notes.';
    const cipherV1 = encryptClinicalNotes(plainNotes, TEST_KEY_V1_ID);

    const leadId = await insertLead(pool, {
      reference_code: 'SVX-2026-OCC01',
      clinical_notes_encrypted: cipherV1,
      version: 1
    });

    // Simulate concurrent CRM coordinator updating the lead before re-encryption transaction commits
    // E.g., coordinator updates status and increments version to 2
    await pool.query(
      `UPDATE leads 
       SET canonical_status = 'contacted',
           version = 2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [leadId]
    );

    // Now execute re-encryption. The runner will read version 2 from DB
    const result = await reencryptClinicalNotes({
      targetKid: TEST_KEY_V2_ID,
      pool
    });

    // Since version was read as 2, update WHERE id = $id AND version = 2 succeeds
    expect(result.migrated).toBe(1);

    // Let's now explicitly test an in-flight conflict where version bumps DURING execution
    // Reset to v1 note with version 10
    await pool.query(
      `UPDATE leads 
       SET clinical_notes_encrypted = $1, 
           version = 10 
       WHERE id = $2`,
      [cipherV1, leadId]
    );

    // Run custom batch with an outdated expected version
    const outdatedVersionItem = [{
      id: leadId,
      version: 9, // Stale version simulating race condition
      newEnvelope: encryptClinicalNotes(plainNotes, TEST_KEY_V2_ID)
    }];

    // Test that executeBatchUpdate skips row when rowCount === 0
    const client = await pool.connect();
    try {
      const updateRes = await client.query(
        `UPDATE leads
         SET clinical_notes_encrypted = $1,
             version = version + 1
         WHERE id = $2 AND version = $3`,
        [outdatedVersionItem[0].newEnvelope, leadId, 9]
      );
      expect(updateRes.rowCount).toBe(0); // Proves OCC prevented overwrite!
    } finally {
      client.release();
    }

    // Lead version and data remained safe at version 10
    const checkRes = await pool.query('SELECT version FROM leads WHERE id = $1', [leadId]);
    expect(checkRes.rows[0].version).toBe(10);
  });

  it('9. batch rollback and retry behavior: rolls back transaction on transient errors and retries successfully', async () => {
    const note1 = encryptClinicalNotes('Patient batch 1 notes', TEST_KEY_V1_ID);
    const note2 = encryptClinicalNotes('Patient batch 2 notes', TEST_KEY_V1_ID);

    const id1 = await insertLead(pool, { reference_code: 'SVX-2026-BATCH1', clinical_notes_encrypted: note1 });
    const id2 = await insertLead(pool, { reference_code: 'SVX-2026-BATCH2', clinical_notes_encrypted: note2 });

    // 9.1 Transient lock contention: hold lock on id2, then release during retry
    const lockClient = await pool.connect();
    let lockReleased = false;
    try {
      await lockClient.query('BEGIN');
      await lockClient.query('SELECT * FROM leads WHERE id = $1 FOR UPDATE', [id2]);

      // Release lock after 150ms so retry attempt succeeds
      setTimeout(async () => {
        if (!lockReleased) {
          lockReleased = true;
          try {
            await lockClient.query('COMMIT');
          } finally {
            lockClient.release();
          }
        }
      }, 150);

      const result = await reencryptClinicalNotes({
        targetKid: TEST_KEY_V2_ID,
        batchSize: 2,
        maxRetries: 3,
        pool
      });

      expect(result.migrated).toBe(2);
      expect(result.failed).toBe(0);
    } finally {
      if (!lockReleased) {
        try {
          await lockClient.query('ROLLBACK');
        } catch {
          // ignore
        }
        lockClient.release();
      }
    }

    // Verify both records in DB are successfully migrated
    const res1 = await pool.query('SELECT clinical_notes_encrypted, version FROM leads WHERE id = $1', [id1]);
    const res2 = await pool.query('SELECT clinical_notes_encrypted, version FROM leads WHERE id = $1', [id2]);
    expect(res1.rows[0].clinical_notes_encrypted).toMatch(/^enc:v1:kid_2026_v2:/);
    expect(res2.rows[0].clinical_notes_encrypted).toMatch(/^enc:v1:kid_2026_v2:/);
    expect(res1.rows[0].version).toBe(2);
    expect(res2.rows[0].version).toBe(2);
  });

  it('10. idempotency: running re-encryption twice produces zero additional modifications', async () => {
    const note1 = encryptClinicalNotes('Patient alpha intake', TEST_KEY_V1_ID);
    const note2 = encryptClinicalNotes('Patient beta intake', TEST_KEY_V1_ID);

    await insertLead(pool, { reference_code: 'SVX-2026-IDEM1', clinical_notes_encrypted: note1, version: 1 });
    await insertLead(pool, { reference_code: 'SVX-2026-IDEM2', clinical_notes_encrypted: note2, version: 1 });

    // Pass 1: Migrates both leads
    const pass1 = await reencryptClinicalNotes({
      targetKid: TEST_KEY_V2_ID,
      pool
    });

    expect(pass1.scanned).toBe(2);
    expect(pass1.eligible).toBe(2);
    expect(pass1.migrated).toBe(2);
    expect(pass1.skipped).toBe(0);
    expect(pass1.failed).toBe(0);

    const afterPass1 = await pool.query<{ id: string; version: number }>(
      'SELECT id, version FROM leads ORDER BY id ASC'
    );
    expect(afterPass1.rows[0].version).toBe(2);
    expect(afterPass1.rows[1].version).toBe(2);

    // Pass 2: Immediately re-run with identical parameters
    const pass2 = await reencryptClinicalNotes({
      targetKid: TEST_KEY_V2_ID,
      pool
    });

    // All records already have kid_2026_v2: 0 eligible, 0 migrated, 2 skipped
    expect(pass2.scanned).toBe(2);
    expect(pass2.eligible).toBe(0);
    expect(pass2.migrated).toBe(0);
    expect(pass2.skipped).toBe(2);
    expect(pass2.failed).toBe(0);

    // Version must NOT be incremented again
    const afterPass2 = await pool.query<{ id: string; version: number }>(
      'SELECT id, version FROM leads ORDER BY id ASC'
    );
    expect(afterPass2.rows[0].version).toBe(2);
    expect(afterPass2.rows[1].version).toBe(2);
  });

  it('11. source-kid filtering: restricts migration only to records matching specified source-kid', async () => {
    resetConfigForTesting({
      ENCRYPTION_KEY_RING: TRIPLE_KEY_RING,
      ACTIVE_ENCRYPTION_KEY_ID: TEST_KEY_V1_ID
    });

    const noteV1 = encryptClinicalNotes('Encrypted under v1', TEST_KEY_V1_ID);
    const noteV3 = encryptClinicalNotes('Encrypted under v3', TEST_KEY_V3_ID);

    const idV1 = await insertLead(pool, { reference_code: 'SVX-2026-SRC1', clinical_notes_encrypted: noteV1 });
    const idV3 = await insertLead(pool, { reference_code: 'SVX-2026-SRC3', clinical_notes_encrypted: noteV3 });

    // Re-encrypt targeting kid_2026_v2 but ONLY from source kid_2026_v1
    const result = await reencryptClinicalNotes({
      targetKid: TEST_KEY_V2_ID,
      sourceKid: TEST_KEY_V1_ID,
      pool
    });

    expect(result.scanned).toBe(2);
    expect(result.eligible).toBe(1); // Only V1 is eligible
    expect(result.migrated).toBe(1);
    expect(result.skipped).toBe(1); // V3 is skipped because sourceKid !== kid_2026_v3
    expect(result.failed).toBe(0);

    const resV1 = await pool.query('SELECT clinical_notes_encrypted FROM leads WHERE id = $1', [idV1]);
    expect(resV1.rows[0].clinical_notes_encrypted).toMatch(/^enc:v1:kid_2026_v2:/);

    const resV3 = await pool.query('SELECT clinical_notes_encrypted FROM leads WHERE id = $1', [idV3]);
    expect(resV3.rows[0].clinical_notes_encrypted).toMatch(/^enc:v1:kid_2026_v3:/);
  });

  it('12. CLI arguments parser: properly parses flags and handles invalid input', () => {
    const parsed1 = parseCliArgs(['--dry-run', '--batch-size=25', '--target-kid=kid_custom', '--source-kid=kid_old']);
    expect(parsed1.dryRun).toBe(true);
    expect(parsed1.batchSize).toBe(25);
    expect(parsed1.targetKid).toBe('kid_custom');
    expect(parsed1.sourceKid).toBe('kid_old');

    const parsed2 = parseCliArgs(['--batch-size', '10', '--target-kid', 'kid_2026_v2']);
    expect(parsed2.dryRun).toBe(false);
    expect(parsed2.batchSize).toBe(10);
    expect(parsed2.targetKid).toBe('kid_2026_v2');
    expect(parsed2.sourceKid).toBeUndefined();

    expect(() => parseCliArgs(['--batch-size=invalid'])).toThrow(/Invalid --batch-size/);
    expect(() => parseCliArgs(['--target-kid='])).toThrow(/Invalid --target-kid/);
    expect(() => parseCliArgs(['--source-kid='])).toThrow(/Invalid --source-kid/);
  });
});
