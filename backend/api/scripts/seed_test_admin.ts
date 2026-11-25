/**
 * SAVELIX CRM — Safe Test Admin & Synthetic Data Provisioning Script
 * 
 * Target Database: savelix_crm_test (Port 5433)
 * Safety Constraint: Refuses to run against production databases or non-test targets.
 */
if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile();
  } catch {
    // ignore if not present
  }
}

import { getPool, closePool } from '../src/db/pool.js';
import { hashPassword } from '../src/crypto/password.js';
import { sha256 } from '../src/crypto/tokens.js';
import { encryptClinicalNotes } from '../src/crypto/encryption.js';

export const APPROVED_TEST_ADMIN = {
  id: '7b8f9e01-23a4-4b5c-6d7e-8f901a2b3c4d',
  email: 'director@savelixclinic.com',
  password: 'CorrectHorseBatteryStaple!2026',
  fullName: 'Dr. Savelix Director',
  phoneE164: '+919876543210',
  role: 'super_admin' as const,
  recoveryCodes: [
    'A9K2-87BX-4M',
    'B8L3-98CY-5N',
    'C7M4-09DZ-6P',
    'D6N5-10EA-7R',
    'E5P6-21FB-8S'
  ]
};

export const APPROVED_TEST_COORDINATOR = {
  id: '8c9f0a12-34b5-4c6d-8e8f-9a012b3c4d5e',
  email: 'coordinator@savelixclinic.com',
  password: 'CoordinatorPassword2026!',
  fullName: 'Jane Coordinator',
  phoneE164: '+919876543211',
  role: 'clinical_coordinator' as const
};

export async function seedTestDatabase() {
  const pool = getPool();

  // Safety Assertion: Verify target database is savelix_crm_test
  const dbCheck = await pool.query<{ current_database: string }>('SELECT current_database()');
  const dbName = dbCheck.rows[0]?.current_database;
  if (!dbName || !dbName.includes('test')) {
    throw new Error(`SAFETY ABORT: Attempted to seed non-test database: '${dbName}'. Operation halted.`);
  }

  console.log(`[SEED] Target database verified: ${dbName}`);

  // 1. Provision Super Admin Account
  const adminPasswordHash = await hashPassword(APPROVED_TEST_ADMIN.password);
  await pool.query(
    `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, TRUE)
     ON CONFLICT (id) DO UPDATE SET
       email = EXCLUDED.email,
       password_hash = EXCLUDED.password_hash,
       full_name = EXCLUDED.full_name,
       phone_e164 = EXCLUDED.phone_e164,
       role = EXCLUDED.role,
       is_active = TRUE`,
    [
      APPROVED_TEST_ADMIN.id,
      APPROVED_TEST_ADMIN.email,
      adminPasswordHash,
      APPROVED_TEST_ADMIN.fullName,
      APPROVED_TEST_ADMIN.phoneE164,
      APPROVED_TEST_ADMIN.role
    ]
  );
  console.log(`[SEED] Provisioned Super Admin: ${APPROVED_TEST_ADMIN.email}`);

  // 2. Provision Single-Use Recovery Codes
  await pool.query('DELETE FROM user_recovery_codes WHERE user_id = $1', [APPROVED_TEST_ADMIN.id]);
  for (const code of APPROVED_TEST_ADMIN.recoveryCodes) {
    await pool.query(
      `INSERT INTO user_recovery_codes (user_id, code_hash, is_used)
       VALUES ($1, $2, FALSE)`,
      [APPROVED_TEST_ADMIN.id, sha256(code)]
    );
  }
  console.log(`[SEED] Provisioned ${APPROVED_TEST_ADMIN.recoveryCodes.length} single-use recovery codes`);

  // 3. Provision Clinical Coordinator Account
  const coordPasswordHash = await hashPassword(APPROVED_TEST_COORDINATOR.password);
  await pool.query(
    `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, TRUE)
     ON CONFLICT (id) DO UPDATE SET
       email = EXCLUDED.email,
       password_hash = EXCLUDED.password_hash,
       full_name = EXCLUDED.full_name,
       phone_e164 = EXCLUDED.phone_e164,
       role = EXCLUDED.role,
       is_active = TRUE`,
    [
      APPROVED_TEST_COORDINATOR.id,
      APPROVED_TEST_COORDINATOR.email,
      coordPasswordHash,
      APPROVED_TEST_COORDINATOR.fullName,
      APPROVED_TEST_COORDINATOR.phoneE164,
      APPROVED_TEST_COORDINATOR.role
    ]
  );
  console.log(`[SEED] Provisioned Clinical Coordinator: ${APPROVED_TEST_COORDINATOR.email}`);

  // 4. Provision Synthetic Test Leads
  const syntheticLeads = [
    {
      id: '11111111-2222-3333-4444-555555555551',
      reference_code: 'SVX-2026-N1W99',
      full_name: 'Aarav Sharma',
      phone: '+919876543201',
      email: 'aarav.sharma@example.com',
      service_requested: 'psychiatric_care',
      clinical_notes: 'Experiencing chronic insomnia and generalized anxiety symptoms for 3 months.',
      canonical_status: 'new',
      source: 'modal_appointment',
      source_page: '/services/psychiatry'
    },
    {
      id: '11111111-2222-3333-4444-555555555552',
      reference_code: 'SVX-2026-C2NT8',
      full_name: 'Priya Patel',
      phone: '+919876543202',
      email: 'priya.patel@example.com',
      service_requested: 'psychological_counselling',
      clinical_notes: 'Seeking individual CBT therapy sessions for academic and workplace stress.',
      canonical_status: 'contacted',
      source: 'contact_page',
      source_page: '/contact'
    },
    {
      id: '11111111-2222-3333-4444-555555555553',
      reference_code: 'SVX-2026-F3UP7',
      full_name: 'Vikram Sundaram',
      phone: '+919876543203',
      email: 'vikram.s@example.com',
      service_requested: 'family_counselling',
      clinical_notes: 'Initial callback completed. Follow-up scheduled for upcoming Tuesday 4 PM.',
      canonical_status: 'follow_up',
      source: 'modal_appointment',
      source_page: '/services/family-counselling'
    },
    {
      id: '11111111-2222-3333-4444-555555555554',
      reference_code: 'SVX-2026-C4NV6',
      full_name: 'Ananya Iyer',
      phone: '+919876543204',
      email: 'ananya.iyer@example.com',
      service_requested: 'child_adolescent_counselling',
      clinical_notes: 'Confirmed intake assessment slot with senior child psychologist.',
      canonical_status: 'converted',
      source: 'phone_inquiry',
      source_page: null
    }
  ];

  for (const lead of syntheticLeads) {
    const encryptedNotes = encryptClinicalNotes(lead.clinical_notes);
    await pool.query(
      `INSERT INTO leads (
        id, reference_code, full_name, phone, email, service_requested,
        clinical_notes_encrypted, canonical_status, source, source_page,
        is_anonymized, version, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, FALSE, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT (id) DO UPDATE SET
        canonical_status = EXCLUDED.canonical_status,
        version = EXCLUDED.version`,
      [
        lead.id,
        lead.reference_code,
        lead.full_name,
        lead.phone,
        lead.email,
        lead.service_requested,
        encryptedNotes,
        lead.canonical_status,
        lead.source,
        lead.source_page
      ]
    );

    // Ensure status history exists
    const histCheck = await pool.query('SELECT id FROM lead_status_history WHERE lead_id = $1', [lead.id]);
    if (histCheck.rows.length === 0) {
      await pool.query(
        `INSERT INTO lead_status_history (
          lead_id, from_status, to_status, actor_type, actor_id, reason, metadata
        ) VALUES ($1, NULL, $2, 'system', 'seed_process', 'Initial synthetic intake', '{}')`,
        [lead.id, lead.canonical_status]
      );
    }
  }
  console.log(`[SEED] Provisioned ${syntheticLeads.length} synthetic leads with encrypted clinical notes`);
}

// Execute directly
seedTestDatabase()
  .then(async () => {
    console.log('[SEED] Success: Database seeding completed.');
    await closePool();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('[SEED] Fatal error during seed:', err);
    await closePool();
    process.exit(1);
  });
