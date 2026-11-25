# SAVELIX CRM Platform — Architecture Decision Records (ADRs)

**Document:** `docs/DECISIONS.md`  
**Status:** Living Document / Phase 1 Architecture Gate (Remediated)  
**Last Updated:** 2026-10-28  
**Master Charter:** [`AGENTS.md`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/AGENTS.md)  
**Remediation Log:** [`docs/PHASE_1_REMEDIATION_LOG.md`](../history/PHASE_1_REMEDIATION_LOG.md)

---

## Decision Record Index

| ADR ID | Title | Date | Status | Phase Gate |
| :--- | :--- | :--- | :--- | :--- |
| **ADR-001** | Repository Architecture: Monorepo vs. Multi-Repository | 2026-10-28 | **PROPOSED (Pending Owner Review)** | Phase 1 |
| **ADR-002** | Central Backend Runtime & API Framework | 2026-10-28 | **PROPOSED (Pending Owner Review)** | Phase 1 |
| **ADR-003** | Authoritative Database Engine & Migration Tooling | 2026-10-28 | **PROPOSED (Pending Owner Review)** | Phase 1 |
| **ADR-004** | Single Source of Truth for Leads & Status History | 2026-10-28 | **PROPOSED (Pending Owner Review)** | Phase 1 |
| **ADR-005** | Two-Factor Admin Authentication: Password + Phone OTP | 2026-10-28 | **REMEDIATED (Pending Sign-Off)** | Phase 1 |
| **ADR-006** | Leads Monitoring Machine-to-Machine Integration Protocol | 2026-10-28 | **REMEDIATED (Pending Sign-Off)** | Phase 1 |
| **ADR-007** | Logical Separation & Ingestion Strategy for Analytics | 2026-10-28 | **REMEDIATED (Pending Sign-Off)** | Phase 1 |
| **ADR-008** | Protection of Protected Health Information (PHI) & PII | 2026-10-28 | **REMEDIATED (Pending Sign-Off)** | Phase 1 |
| **ADR-009** | Abuse Prevention, Rate Limiting & Ingestion Spam Defense | 2026-10-28 | **PROPOSED (Pending Owner Review)** | Phase 1 |
| **ADR-010** | Optimistic Concurrency Control for Canonical Lead State | 2026-10-28 | **PROPOSED (Pending Owner Review)** | Phase 1 |
| **ADR-011** | Emergency Break-Glass Account Recovery Architecture | 2026-10-28 | **NEW / REMEDIATED** | Phase 1 |
| **ADR-012** | Versioned Key Identifiers & Key Ring Strategy for Clinical PHI | 2026-10-28 | **NEW / REMEDIATED** | Phase 1 |
| **ADR-013** | Persistent Distributed Idempotency Strategy for Public Ingestion | 2026-10-28 | **NEW / REMEDIATED** | Phase 1 |
| **ADR-014** | Privacy-Preserving Lead Anonymization vs. Hard Deletion | 2026-10-28 | **NEW / REMEDIATED** | Phase 1 |
| **ADR-015** | Indian Telecom TRAI DLT Verification & Multi-Channel OTP Fallback | 2026-10-28 | **NEW / REMEDIATED** | Phase 1 |
| **ADR-016** | Dual-Environment Testing Strategy & Production Console OTP Invariant | 2026-10-29 | **ACCEPTED** | Phase 2A |
| **ADR-017** | Authentication Lifecycle: Credential-Only Normal Login & Mandatory OTP on Password Modification | 2026-10-30 | **ACCEPTED** | Phase 4 |
| **ADR-018** | Fresh Machine Portability, Zero-Secret Admin Provisioning & Native Node.js Env Resolution | 2026-10-30 | **ACCEPTED** | Phase 4C |

---

## ADR-001: Repository Architecture: Monorepo vs. Multi-Repository

### Context
The SAVELIX platform consists of:
1. An existing public React 19 website (`savelix-fkode`), currently deployed via GitHub Pages.
2. A new private CRM administrative dashboard.
3. A central backend API service and database migration suite.
4. Shared contract definitions (TypeScript schemas, enum definitions, DTOs).
5. A third-party Leads Monitoring application developed and hosted independently.

### Decision
**Adopt Option B (Monorepo with Workspaces).** The `SAVELIX-CRM-PLATFORM` repository houses:
- `services/api` — Central Node.js/Express/TypeScript backend and database migrations.
- `apps/crm` — Private CRM administrative dashboard (React + Vite + TypeScript).
- `packages/shared-types` — Canonical TypeScript types, Zod schemas, and enum values.
- `docs/` — Authoritative documentation, architecture, and threat models.

The public website remains in its independent repository (`savelix-fkode`) and will consume the central API via the versioned public contract in Phase 3.

---

## ADR-002: Central Backend Runtime & API Framework

### Decision
**Adopt Node.js 20 LTS + Express + TypeScript.**
Layered clean architecture:
- `routes/` — Route definitions and middleware bindings.
- `controllers/` — HTTP transport adapters, request parsing, and response formatting.
- `services/` — Pure business logic (LeadService, AuthService, OtpService, CryptoService, AuditService).
- `repositories/` — Data access layer using parameterized PostgreSQL queries.
- `validators/` — Server-side input validation using Zod schemas.

---

## ADR-003: Authoritative Database Engine & Migration Tooling

### Decision
**Adopt PostgreSQL 16+ with Version-Controlled SQL Migrations.** Sequential forward/backward migration scripts (`*.up.sql`, `*.down.sql`) run within explicit transaction boundaries.

---

## ADR-004: Single Source of Truth for Leads & Status History

### Decision
1. **Canonical Table:** A single `leads` table in the central PostgreSQL database represents the definitive current state of any inquiry.
2. **Append-Only History:** A complementary `lead_status_history` table records every single status transition. Status updates are executed inside an atomic transaction appending state transitions.
3. **No Direct DB Access for Third Parties:** Neither the public website, nor the CRM frontend, nor the external Monitoring application may connect directly to PostgreSQL.

---

## ADR-005: Two-Factor Admin Authentication: Password + Phone OTP

### Context & Remediation
Remediated to include active challenge invalidation and clear CSRF rehydration semantics on page reload.

### Decision
1. **Step 1 (Credential Verification):**
   - User submits email + password. Server verifies hash using **Argon2id** (memory: 64MB, iterations: 3, parallelism: 4).
   - Server invalidates all pre-existing unverified challenges for that user.
   - Generates cryptographically random `challenge_token` (string prefixed `chg_`, SHA-256 hashed in DB).
   - Dispatches 6-digit OTP via TRAI DLT approved SMS template or WhatsApp.
2. **Step 2 (OTP Verification):**
   - Submits `challenge_token` + `otp`.
   - Max 3 attempts; 5-minute expiry.
   - Upon success, marks challenge verified, sets `savelix_session` cookie (`HttpOnly; Secure; SameSite=Strict`), and emits `X-CSRF-Token`.
3. **CSRF Rehydration:**
   - On page reload, the client calls `GET /api/v1/auth/me`, which validates the session, re-emits `X-CSRF-Token`, and returns `csrf_token` in body.

---

## ADR-006: Leads Monitoring Machine-to-Machine Integration Protocol

### Context & Remediation
Remediated to provide zero-downtime key rotation with a 48-hour grace period and administrative management contracts.

### Decision
1. **Scoped API Key:** Monitoring app authenticates via `X-API-Key: <client_id>.<secret>`.
2. **Zero-Downtime Rotation:** Table `api_service_accounts` maintains `secret_hash`, `previous_secret_hash`, and `previous_secret_expires_at`. When rotated, the old key remains valid for 48 hours to prevent breaking production sync.
3. **Super Admin Management Endpoints:** Added `/crm/service-accounts` CRUD, rotation, and revocation endpoints.

---

## ADR-007: Logical Separation & Ingestion Strategy for Analytics

### Context & Remediation
Remediated to replace the invalid/fragile B-tree unique constraint on raw JSONB with a deterministic dimension hash.

### Decision
1. **Schema Isolation:** Marketing data stored in dedicated `analytics_*` tables.
2. **Deterministic Uniqueness:** Replaced `UNIQUE (..., dimensions)` with `dimensions_hash VARCHAR(64)` generated from canonicalized dimensions JSON string.
3. **No Fabrication:** Unconfigured integrations return `status: "NOT_CONFIGURED"` and `metrics: null`.

---

## ADR-008: Protection of Protected Health Information (PHI) & PII

### Context & Remediation
Remediated to introduce Key Identifiers (`kid`) and key ring rotation.

### Decision
1. **Versioned Field-Level Encryption:** `clinical_notes_encrypted` formatted as `enc:v1:<kid>:<iv_b64>:<tag_b64>:<ciphertext_b64>`.
2. **Key Ring Support:** Server loads active key ID and historical key ring dictionary from environment vault.
3. **Log Scrubbing:** Automatic PII/PHI masking across all log sinks.

---

## ADR-009: Abuse Prevention, Rate Limiting & Ingestion Spam Defense

### Decision
Enforce sliding-window rate limits (5 req/hr), Cloudflare Turnstile verification, invisible honeypot check, and 10 kB body size limits.

---

## ADR-010: Optimistic Concurrency Control for Canonical Lead State

### Decision
Enforce integer `version` checking in SQL `WHERE` clause on all status mutation endpoints, returning `409 Conflict` on collisions.

---

## ADR-011: Emergency Break-Glass Account Recovery Architecture

### Context
If the clinic director's phone is lost, damaged, stolen, or telecom services suffer an extended outage, standard 2FA OTP is blocked. Without an engineered recovery path, the clinic is locked out.

### Decision
1. **Recovery Code Storage:** Add `user_recovery_codes` table storing SHA-256 hashes of pre-generated 10-character alphanumeric codes.
2. **Single-Use Burn:** Once verified, `is_used` is set to `TRUE` atomically. Replay fails immediately.
3. **Dedicated Recovery Endpoint:** `POST /api/v1/auth/recovery-login` accepting email, password, and recovery code.
4. **Rate Limiting & Alerts:** Strictly limited to 3 attempts per hour. Successful recovery access triggers an immediate alert email to the clinic director.

---

## ADR-012: Versioned Key Identifiers & Key Ring Strategy for Clinical PHI

### Context
Rotating the AES-256-GCM encryption key without metadata corrupts all historical clinical notes.

### Decision
1. **Ciphertext Envelope:** Standardize format as `enc:v1:<kid>:<iv_base64>:<tag_base64>:<ciphertext_base64>`.
2. **Key Ring Dictionary:** Server loads `ENCRYPTION_KEY_RING={"kid_2026_v1": "...", "kid_2027_v1": "..."}`.
3. **Zero-Downtime Migration Utility:** Batch script re-encrypts legacy records row-by-row in background transactions.

---

## ADR-013: Persistent Distributed Idempotency Strategy for Public Ingestion

### Context
Network retries and double form clicks create duplicate lead records in clinical queues.

### Decision
1. **Persistent Table:** Create `idempotency_keys` storing `key`, `request_hash`, `response_status`, `response_body`, and `expires_at` (24h TTL).
2. **Behavior:** Identical payload replays cached response with `X-Cache-Lookup: HIT`. Conflicting payload with reused key returns HTTP `422 Unprocessable Entity` (`IDEMPOTENCY_CONFLICT`).

---

## ADR-014: Privacy-Preserving Lead Anonymization vs. Hard Deletion

### Context
Under India's Digital Personal Data Protection (DPDP) Act, patients may exercise their right to erasure. However, hard-deleting rows triggers database foreign key violations (`ON DELETE RESTRICT` on `lead_status_history`) and distorts clinical intake statistics.

### Decision
1. **Anonymization over Deletion:** Execute an atomic update setting `full_name = 'REDACTED'`, `phone = '+910000000000'`, `email = NULL`, `clinical_notes_encrypted = NULL`, and `is_anonymized = TRUE`.
2. **Audit Preservation:** Append status event recording legal erasure request while preserving operational history.
3. **Legal Disclaimer:** Documented as an architectural capability pending formal review by clinic legal counsel prior to production launch.

---

## ADR-015: Indian Telecom TRAI DLT Verification & Multi-Channel OTP Fallback

### Context
TRAI regulations in India enforce strict Distributed Ledger Technology (DLT) template registration. Unregistered OTP SMS traffic is 100% blocked by telecom carriers.

### Decision
1. **Mandatory DLT Registration:** Pre-register Principal Entity ID, Sender Header (`SVXCLN`), and 19-digit Template ID with Indian telco portal.
2. **Multi-Channel Fallback:** Automatic fallback to WhatsApp Business API if SMS times out (>30s) or fails.
3. **Break-Glass Offline Codes:** Physical safe recovery codes serve as ultimate disaster recovery.

---

## ADR-016: Dual-Environment Testing Strategy & Production Console OTP Invariant

### Context
In Phase 2A, the backend runtime requires automated testing of PostgreSQL DDL, transactions, constraints, and authentication without depending on insecure external network access or fragile database setups during local development and CI. Furthermore, console OTP delivery must never be accidentally active in production.

### Decision
1. **In-Memory PostgreSQL (`pg-mem`) Harness:** Automated integration tests run against an in-memory PostgreSQL engine configured with an `impure: true` CSPRNG UUID generator and transactional pool adapters, verifying DDL migrations, rollbacks, and session lifecycles in sub-second test runs.
2. **Fatal Production Invariant:** In `src/config/env.ts`, Zod schema validation explicitly enforces that `ALLOW_LOCAL_CONSOLE_OTP=true` immediately aborts process startup if `NODE_ENV=production`.
3. **Session-Bound CSRF Architecture:** CSRF tokens are computed deterministically via HMAC-SHA256 from the active session token and server secret, enabling stateless rehydration on `GET /api/v1/auth/me` without extra database writes.

---

## ADR-017: Authentication Lifecycle: Credential-Only Normal Login & Mandatory OTP on Password Modification

### Context
Following owner directive in Phase 4, the daily administrator authentication experience needed streamlining while retaining defense-in-depth against unauthorized password modification and account takeover:
1. Normal administrative login was burdened by mandatory 2FA OTP on every sign-in.
2. High-risk lifecycle events (password change and password reset) require strict out-of-band verification to registered administrative phone numbers.

### Decision
1. **Normal Login:** Requires valid Email/Username and Password only. After Argon2id hash verification and account lockout check, creates a secure server session and issues an anti-CSRF token directly.
2. **Password Change:** Strictly enforces multi-factor verification. Requires `currentPassword`, `newPassword` (minimum 12 chars), and a verified numeric OTP dispatched to the administrator's registered E.164 phone. Invalids all other active sessions upon success.
3. **Forgot Password:** Requires registered email lookup and SMS/Console OTP verification before accepting a new password. Dispatches an automated security notification alert.
4. **Defense in Depth:** Retains 5-attempt brute-force account lockout (HTTP 423), sliding-window IP rate limiting (HTTP 429), `HttpOnly` `SameSite=Strict` session cookies, and single-use emergency recovery codes.

---

## ADR-018: Fresh Machine Portability, Zero-Secret Admin Provisioning & Native Node.js Env Resolution

### Context
In Phase 4C, the platform must be fully portable to a fresh Windows laptop cloned from the private GitHub repository (`https://github.com/anbazhaganguru/SAVELIX-CRM-PLATFORM`), without relying on hardcoded test credentials in source code or fragile path assumptions.

### Decision
1. **Zero Hardcoded Secrets in Git:** Admin provisioning on a new machine or staging environment is decoupled from test seeders. A dedicated provisioning utility (`services/api/scripts/create_admin.ts`) accepts CLI arguments or environment variables, generates 5 random Crockford-style single-use recovery codes, hashes the password with Argon2id, and outputs codes once for password manager storage.
2. **Native Environment Resolution:** Uses Node.js 20.6+ native `process.loadEnvFile()` with hierarchical fallbacks (`process.cwd()`, `services/api/.env`, `../../.env`), eliminating external runtime `dotenv` dependencies and ensuring migrations and CLI utilities work seamlessly from both root and workspace subdirectories.
3. **Root Monorepo Convenience Scripts:** Added standardized root package scripts (`npm run db:migrate`, `npm run db:rollback`, `npm run admin:create`, `npm run seed:test`, `npm run dev:api`, `npm run dev:crm`) to guarantee uniform execution across different workstations.
4. **Port & Extension Documentation:** Documented standard PostgreSQL port 5432 and required extensions (`uuid-ossp`, `pgcrypto`) in [`docs/LOCAL-DATABASE-SETUP.md`](../database/LOCAL-DATABASE-SETUP.md) and [`docs/SECOND-LAPTOP-SETUP.md`](../deployment/SECOND-LAPTOP-SETUP.md).

---

## Owner Review & Gate Sign-off

- **Architecture Decisions Remediated By:** Senior Software Engineer, Security Engineer, System Architect
- **Current Status:** Phase 2A Completed & Verified — Awaiting Project Owner Review & Approval before proceeding to Phase 2B.
- **Approved by Owner:** `[PENDING REVIEW]`
- **Approval Date:** `[PENDING REVIEW]`
