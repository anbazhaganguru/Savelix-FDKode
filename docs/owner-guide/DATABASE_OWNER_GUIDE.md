# SAVELIX CRM Platform — Database Administrator & Owner Guide

**Document Path:** `docs/owner-guide/DATABASE_OWNER_GUIDE.md`  
**Classification:** Database Administration, Data Security & Backup Governance  
**Author:** Senior System Architect & Database Administrator  
**Date:** 2026-10-30  
**Database Engine:** PostgreSQL 17.5 (64-bit)  

---

## 1. Database Identification & Connection Source

The SAVELIX CRM Platform strictly mandates an **authoritative single source of truth** (Master Charter Section 1). Neither the public website nor the CRM frontend ever connects directly to PostgreSQL. All interactions pass exclusively through the parameterized backend API.

| Parameter | Current Active Configuration (Verified 2026-10-30) |
| :--- | :--- |
| **Engine & Version** | PostgreSQL 17.5 x64 |
| **Database Name** | `savelix_crm_test` |
| **Host / Interface** | `localhost` / `127.0.0.1` |
| **Port** | `5433` (Dedicated local isolated cluster) |
| **Data Directory on Disk** | `C:\Users\Sivaneshwari P\.savelix_pgdata` |
| **PostgreSQL Binary Directory** | `C:\Program Files\PostgreSQL\17\bin` |
| **Configuration Source** | File: `services/api/.env` and Monorepo Root `.env` |
| **Environment Variable** | `DATABASE_URL=postgresql://[user]@[host]:5433/savelix_crm_test?sslmode=disable` |
| **Connection Pooling** | Native Node.js `pg.Pool` (Min: 1, Max: 10 connections) |

> [!NOTE]
> Database connection credentials are never stored in source code. They are loaded exclusively from local environment variables managed outside version control.

---

## 2. Relational Schema & Table Inventory

The schema is initialized via [`database/migrations/001_initial_schema.sql`](../../database/migrations/001_initial_schema.sql) and contains **12 core relational tables** and **11 custom PostgreSQL enums**:

| # | Table Name | Business Purpose | Sensitivity Classification | Cryptographic Protection |
| :--- | :--- | :--- | :--- | :--- |
| **1** | `users` | Administrator and staff accounts, roles, phone numbers, and lockout states. | **RESTRICTED (PII / Auth)** | **Argon2id** password hash; E.164 phone number. |
| **2** | `user_recovery_codes` | Single-use emergency break-glass codes for disaster recovery when SMS telecommunications fail. | **CRITICAL (Auth Credentials)** | **SHA-256** hashed (`code_hash`); plaintext is never stored. |
| **3** | `user_sessions` | Active and revoked server-managed user sessions with IP and user-agent tracking. | **HIGH (Session State)** | **SHA-256** hashed session token (`session_token_hash`). |
| **4** | `otp_challenges` | Short-lived 6-digit OTP verification challenges for password changes and recovery. | **HIGH (MFA State)** | **SHA-256** hashed challenge token and **SHA-256** hashed OTP. |
| **5** | `api_service_accounts` | Machine-to-Machine service credentials for external Leads Monitoring integration. | **HIGH (M2M Credentials)** | **SHA-256** hashed API secret; rotation grace period fields. |
| **6** | `idempotency_keys` | Distributed request deduplication preventing duplicate form submissions upon network retries. | **MEDIUM (Operational)** | **SHA-256** request payload hash; cached response payload. |
| **7** | `leads` | Canonical customer and patient intake records, assigned coordinator, and current status. | **CRITICAL (PHI / PII)** | **AES-256-GCM** authenticated envelope encryption on clinical notes. |
| **8** | `lead_status_history` | Append-only immutable timeline of all lead status changes, actors, and reasons. | **HIGH (Medical Audit Trail)** | Read-only append; foreign keys with `ON DELETE RESTRICT`. |
| **9** | `audit_logs` | Immutable security audit log of authentication events, lead reads, and status transitions. | **HIGH (Compliance Trail)** | Append-only; hashed IP address (`ip_address_hashed`). |
| **10**| `analytics_sources` | Integration registries for Google Analytics, Google Ads, Meta Ads, and YouTube. | **MEDIUM (Integrations)** | Credential vault references; sync health states. |
| **11**| `analytics_metric_records` | Aggregated performance metrics partitioned by reporting period and dimensions. | **LOW (Aggregated Metrics)** | **SHA-256** deterministic `dimensions_hash`. |
| **12**| `analytics_sync_history` | Historical audit of automated background synchronization jobs and outcomes. | **LOW (Operational)** | Records ingested, error logs, execution duration. |

---

## 3. Cryptography: Encryption vs. Hashing

To ensure maximum security and compliance with healthcare data protection principles, sensitive fields are protected with strict cryptographic boundaries:

```
                            SENSITIVE DATA STORAGE
                                       │
                ┌──────────────────────┴──────────────────────┐
                ▼                                             ▼
       ONE-WAY HASHING                               AUTHENTICATED ENCRYPTION
 (Reversible: NO • Searchable: YES)             (Reversible: YES • With Key Ring)
                │                                             │
   ┌────────────┴────────────┐                                ▼
   ▼                         ▼                       AES-256-GCM (v1)
Argon2id (Native)         SHA-256 (64 Hex)             Versioned Envelopes
• User Passwords          • Recovery Codes            • Clinical Notes
  (Memory: 64 MB,           (`user_recovery_codes`)     (`clinical_notes_encrypted`)
   Time Cost: 3 iterations, • Session Tokens          • Format:
   Parallelism: 4)          (`user_sessions`)           enc:v1:<kid>:<iv>:<cipher>:<tag>
                          • OTP Challenges
                            (`otp_challenges`)
                          • M2M API Secrets
                            (`api_service_accounts`)
```

### Encryption Key Ring Architecture
- **Active Key ID:** `kid_2026_v1`
- **Algorithm:** AES-256-GCM (Authenticated Encryption with Associated Data)
- **Envelope Format:** `enc:v1:<key_id>:<12_byte_iv_hex>:<ciphertext_hex>:<16_byte_auth_tag_hex>`
- **Key Rotation:** Supports zero-downtime key rotation via `ENCRYPTION_KEY_RING` environment variable without re-encrypting existing database rows until re-encryption migrations are scheduled.

---

## 4. Safe Record Inspection (Read-Only)

To inspect records without launching the full web stack, use safe read-only queries against the local cluster. **Never run unindexed table scans or queries containing secrets.**

### Safe Inspection Command via Node.js
```powershell
node -e "
import pg from 'pg';
const pool = new pg.Pool({ connectionString: 'postgresql://postgres@localhost:5433/savelix_crm_test?sslmode=disable' });
async function run() {
  const users = await pool.query('SELECT email, full_name, role, phone_e164, is_active FROM users');
  console.table(users.rows);
  const leads = await pool.query('SELECT reference_code, full_name, phone, canonical_status, version, created_at FROM leads ORDER BY created_at DESC LIMIT 10');
  console.table(leads.rows);
  await pool.end();
}
run();
"
```

---

## 5. Database Backup & Restore Procedures

### 5.1 Creating a Database Backup
Backups must be executed using PostgreSQL's native `pg_dump` utility. We recommend custom directory format (`-F c`) with compression:

```powershell
# Create backups directory if missing
New-Item -ItemType Directory -Force -Path "C:\Users\Sivaneshwari P\SAVELIX-CRM-PLATFORM\backups"

# Timestamped full schema and data backup
$TIMESTAMP = (Get-Date).ToString("yyyyMMdd_HHmmss")
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" `
  -h localhost `
  -p 5433 `
  -U postgres `
  -d savelix_crm_test `
  -F c `
  -b `
  -v `
  -f "C:\Users\Sivaneshwari P\SAVELIX-CRM-PLATFORM\backups\savelix_backup_$TIMESTAMP.dump"
```

### 5.2 Restoring a Database Backup
> [!CAUTION]
> Restoring a database drops and recreates existing tables. Ensure all application daemons (`server.js`) are temporarily stopped before initiating a restore.

```powershell
# 1. Terminate active backend connections to the database
node -e "
import pg from 'pg';
const pool = new pg.Pool({ connectionString: 'postgresql://postgres@localhost:5433/postgres?sslmode=disable' });
pool.query(\`
  SELECT pg_terminate_backend(pid) 
  FROM pg_stat_activity 
  WHERE datname = 'savelix_crm_test' AND pid <> pg_backend_pid();
\`).then(() => pool.end());
"

# 2. Execute pg_restore (clean existing objects first)
& "C:\Program Files\PostgreSQL\17\bin\pg_restore.exe" `
  -h localhost `
  -p 5433 `
  -U postgres `
  -d savelix_crm_test `
  -c `
  -v `
  "C:\Users\Sivaneshwari P\SAVELIX-CRM-PLATFORM\backups\savelix_backup_<TIMESTAMP>.dump"
```

---

## 6. Deleting Test Data vs. Resetting the Entire Database

Understanding the difference between cleaning test records and schema teardown is vital:

| Operation | Command / Script | What Happens | When to Use | Recovery Path |
| :--- | :--- | :--- | :--- | :--- |
| **Purge Test Leads Only** | Truncate leads table: `TRUNCATE leads, lead_status_history, idempotency_keys CASCADE;` | Removes all ingested enquiry forms and status history. **User accounts, sessions, and audit logs are preserved.** | When clearing test form submissions before a demonstration. | Irreversible unless restored from backup. |
| **Full Data Seed Re-run** | `npm run seed:admin --workspace=@savelix/api` | Safely re-provisions standard test admin (`director@savelixclinic.com`), coordinator, and 4 test leads. Overwrites existing accounts idempotently. | When credentials need to be reset to known local development state. | Safe; preserves database schema. |
| **Full Schema Reset (Teardown)** | `psql -f migrations/001_initial_schema.down.sql` followed by `migrations/001_initial_schema.sql` | **Destructive.** Drops all 12 tables, all enums, all sequences, and all records. Re-creates blank tables from scratch. | When structural schema migrations have changed during development. | Restores empty structure; all previous data is deleted. |

---

## 7. Production Database Readiness Checklist

The local PostgreSQL cluster on port 5433 is completely isolated and verified for development and QA testing. To transition to a production-ready posture, the following infrastructure prerequisites must be fulfilled:

- [ ] **Dedicated Cloud Managed Database:** Provision AWS RDS for PostgreSQL or Supabase enterprise tier running PostgreSQL 16+ or 17+.
- [ ] **Private VPC / Network Isolation:** Database must not have a public IP address. Accessible only from the backend API private subnet.
- [ ] **TLS / SSL Invariant:** Connection string must enforce `sslmode=verify-full` with trusted CA certificates.
- [ ] **Least-Privilege Roles:** Separate runtime user (`savelix_api_app` with `SELECT, INSERT, UPDATE, DELETE`) from migration user (`savelix_migrator` with `CREATE, ALTER, DROP`).
- [ ] **Automated Snapshot Policy:** Daily automated snapshots with 30-day retention and point-in-time recovery (WAL archiving).
- [ ] **Quarterly Backup Restoration Drills:** Verify restore procedure on a dedicated staging replica.

