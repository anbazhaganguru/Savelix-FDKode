# SAVELIX CRM Platform — Phase 2B Final Security Gate Review

**Document:** `docs/PHASE_2B_FINAL_GATE_REVIEW.md`  
**Review Type:** Independent Senior Software & Security Engineering Review  
**Evaluated Target:** Phase 2B Backend Lead Ingestion Pipeline, Canonical State Machine, PHI Field-Level Encryption, Persistent Idempotency, and Leads Monitoring M2M Integration  
**Date:** 2026-10-29  
**Master Charter:** [`AGENTS.md`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/AGENTS.md)  
**Implementation Report:** [`docs/PHASE_2B_IMPLEMENTATION_REPORT.md`](./PHASE_2B_IMPLEMENTATION_REPORT.md)  
**Status Tracker:** [`docs/IMPLEMENTATION_STATUS.md`](../architecture/IMPLEMENTATION_STATUS.md)  

---

## 1. Executive Verdict & Gate Status

### Final Status: **PASS WITH CONDITIONS**

- **Backend Application & Domain Implementation:** **PASS (VERIFIED)**  
  All Phase 2B endpoints, encryption controls, state machine transitions, optimistic locking, distributed idempotency, honeypot defenses, Turnstile verification, and M2M service accounts are implemented and verified with **89 automated tests passing across 14 test suites (100% pass rate)**.
- **Dependency Provenance & Vulnerability Scan:** **PASS (VERIFIED)**  
  `npm audit` reports **0 vulnerabilities** across the entire monorepo workspace.
- **PostgreSQL Database Verification Target:** **PENDING (HOST CREDENTIALS REQUIRED)**  
  Automated tests execute against an in-memory PostgreSQL engine (`pg-mem`) verifying the exact SQL schema DDL and transaction logic. Testing against a real local PostgreSQL instance on port 5432 remains **PENDING** until the repository owner configures dedicated credentials for `savelix_crm_test`. Per the Master Charter, `pg-mem` execution is never claimed as a substitute for real PostgreSQL compatibility.
- **Project Boundary Compliance:** **PASS (VERIFIED)**  
  The existing public website repository (`C:\Users\Sivaneshwari P\Savelix-FDKode`) was left 100% untouched and unread. Zero synthetic test data was mixed with production systems. Zero production credentials were committed.

---

## 2. Command Execution Evidence Log

| Command Executed | Tool Summary | Exit Code | Outcome Summary |
| :--- | :--- | :---: | :--- |
| `npm run build --workspaces` | Build all workspaces | **0** | Clean TypeScript build for `@savelix/shared-types` and `@savelix/api`. Zero type errors. |
| `npm test --workspace=@savelix/api` | Run automated test suite | **0** | **89 passed out of 89 tests across 14 test files** in 10.01s. Zero test failures. |
| `npm audit` | Run npm audit | **0** | **found 0 vulnerabilities**. |

### Detailed Test Execution Log
```text
 RUN  v4.1.12 C:/Users/Sivaneshwari P/SAVELIX-CRM-PLATFORM/services/api

 ✓ tests/unit/leadStatusMachine.test.ts (6 tests)
 ✓ tests/unit/encryption.test.ts (8 tests)
 ✓ tests/unit/env.test.ts (6 tests)
 ✓ tests/unit/logger.test.ts (4 tests)
 ✓ tests/unit/password.test.ts (4 tests)
 ✓ tests/unit/tokens.test.ts (6 tests)
 ✓ tests/smoke.test.ts (3 tests)
 ✓ tests/integration/migrations.test.ts (3 tests)
 ✓ tests/integration/rbac.test.ts (4 tests)
 ✓ tests/integration/recovery.test.ts (4 tests)
 ✓ tests/integration/publicLead.test.ts (7 tests)
 ✓ tests/integration/crmLead.test.ts (11 tests)
 ✓ tests/integration/monitoring.test.ts (10 tests)
 ✓ tests/integration/auth.test.ts (13 tests)

 Test Files  14 passed (14)
      Tests  89 passed (89)
   Duration  10.01s
```

---

## 3. Comprehensive Security & Engineering Control Review

### 3.1 Idempotency Key Uniqueness, Expiry & Concurrency Handling
- **Database Schema:** `idempotency_keys` table uses `key VARCHAR(64) PRIMARY KEY`, preventing duplicate key entries at the storage layer.
- **Request Hashing:** Uses canonicalized JSON payload sorting to guarantee deterministic SHA-256 request hashes across varying key ordering.
- **Collision Detection (SEC-VAL-09):** If an existing unexpired key is sent with a modified request payload, the server returns HTTP 422 `IDEMPOTENCY_CONFLICT`.
- **Exact Retry Replay:** An exact match replay returns the cached HTTP status code and response payload with header `X-Idempotency-Replay: true` without executing duplicate database writes.
- **TTL Expiry:** Keys older than 24 hours (`expires_at <= NOW()`) are purged and treated as fresh submissions.
- **Concurrent Request Defense:** `LeadService.createPublicLead` executes an in-transaction double-check within the ACID transaction block (`withTransaction`), ensuring that simultaneous duplicate requests cannot race to insert two canonical leads.

### 3.2 Turnstile Verification, Provider Failure & Timeout Behavior
- **Interface:** [`CaptchaService.ts`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/services/api/src/services/CaptchaService.ts) evaluates `cf_turnstile_token`.
- **Negative Verification:** Invalid tokens return HTTP 400 `INVALID_CAPTCHA`.
- **Timeout Protection:** The outbound verification `fetch` request enforces an explicit 5-second timeout via `AbortSignal.timeout(5000)`. If Cloudflare's API hangs or is unreachable, the request aborts cleanly and returns HTTP 502 `CAPTCHA_SERVICE_UNAVAILABLE` rather than exhausting server socket connections.
- **Safe Development Bypass:** When `NODE_ENV === 'test'` or `TURNSTILE_SECRET_KEY` is set to the dummy development key, mock validation succeeds while strictly rejecting `test-invalid-token`.

### 3.3 Distributed Rate-Limiting Behavior
- **Public Lead Intake:** Sliding-window rate limiter set to 5 inquiries per hour per IP. 6th attempt triggers HTTP 429 `RATE_LIMIT_EXCEEDED` with `Retry-After` headers.
- **Single-Node vs. Multi-Node Trade-Off:** The current implementation uses an in-memory sliding-window map (`store = new Map()`). This is zero-dependency, fast, and sufficient for single-instance container deployment.
- **Production Scalability Note:** For multi-instance clustered deployments behind a round-robin load balancer, a centralized store (such as Redis or a PostgreSQL rate-limit table) must be plugged into `createRateLimiter` to share state across worker instances.

### 3.4 Encryption-Key Rotation & Sensitive-Data Leakage
- **Authenticated Envelope Format (ADR-008):** Patient clinical notes are encrypted at rest using AES-256-GCM. Plaintext notes are formatted as `enc:v1:<kid>:<iv_b64>:<tag_b64>:<ciphertext_b64>`.
- **Zero-Downtime Key Ring:** Encryption uses `ACTIVE_ENCRYPTION_KEY_ID`. Decryption parses `<kid>` from the envelope and retrieves the key from `ENCRYPTION_KEY_RING`. When keys rotate annually (e.g. from `kid_2026_v1` to `kid_2027_v1`), historical patient notes continue decrypting seamlessly as long as the retired key remains in the ring dictionary.
- **Structured Log Scrubbing (SEC-CRYP-03):** [`logger.ts`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/services/api/src/utils/logger.ts) automatically masks `clinical_notes`, `clinical_notes_encrypted`, `password`, `otp`, `recovery_code`, `api_key`, `x_api_key`, E.164 phone numbers, and email addresses using recursive sanitization before printing to console or audit streams.

### 3.5 Lead Status Transitions & Optimistic Locking
- **State Machine Enforcement:** All lead status mutations run through [`leadStateMachine.ts`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/services/api/src/services/leadStateMachine.ts). Skipping lifecycle stages (e.g. `new` $\rightarrow$ `converted` or `new` $\rightarrow$ `completed`) is rejected with HTTP 422 `INVALID_STATUS_TRANSITION`.
- **Terminal States:** Statuses `rejected` and `completed` are immutable terminal states; transitions out of them are forbidden.
- **Optimistic Concurrency Control (ADR-010):** All status updates (`PATCH /crm/leads/:id/status` and `PATCH /monitoring/leads/:id/status`) require the client's known `version`. Updates use `WHERE id = $1 AND version = $2`. Collisions return HTTP 409 `LEAD_VERSION_CONFLICT`.
- **Append-Only History:** All status updates record transitions in `lead_status_history` (`from_status`, `to_status`, `actor_type`, `actor_id`, `reason`, `metadata`).

### 3.6 Atomic Anonymization, Privacy Retention & Audit Correctness
- **Super Admin Only:** Anonymization (`POST /crm/leads/:id/anonymize`) requires `requireRole('super_admin')`. Clinical coordinators receive HTTP 403 `FORBIDDEN_ROLE`.
- **Permanent PII Expungement:** Sets `full_name = 'REDACTED'`, `phone = '+910000000000'`, `email = NULL`, `clinical_notes_encrypted = NULL`, and `is_anonymized = TRUE`.
- **Compliance Retention:** Appends a status history record with the erasure justification while retaining lifecycle timestamps for clinical audit compliance. Re-anonymizing an already anonymized lead returns HTTP 409 `LEAD_ALREADY_ANONYMIZED`.

### 3.7 Monitoring API Scopes, Key Hashing, Rotation & Replay Risks
- **Authentication:** Enforced by [`monitoringAuth.ts`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/services/api/src/middleware/monitoringAuth.ts) requiring `X-API-Key: <client_id>.<secret>`.
- **Secret Storage:** Secrets are generated with 24 bytes of CSPRNG entropy (`svx_sec_...`) and stored in PostgreSQL as SHA-256 hashes (`secret_hash`).
- **Timing Attack Defense:** Hashes are evaluated using Node.js `crypto.timingSafeEqual`.
- **Zero-Downtime Rotation (ADR-006):** Rotating a key sets `previous_secret_hash` with a 48-hour grace window (`previous_secret_expires_at`). During this period, both the new key and previous key authenticate successfully.
- **Instant Revocation:** Revoking a service account sets `is_active = FALSE`, immediately blocking further API access with HTTP 401 `REVOKED_API_KEY`.
- **Scope Isolation:** Triage queue endpoint (`GET /api/v1/monitoring/leads`) strictly strips clinical notes, marketing UTM attribution, IP hashes, and user agents.

### 3.8 Route Authorization & CSRF Audit
- **Public Routes:** `/api/v1/public/health` (open), `/api/v1/public/leads` (rate-limited, Turnstile verified).
- **Authentication Routes:** `/api/v1/auth/login`, `/verify-otp`, `/recovery-login`, `/resend-otp` (public); `/me` requires `requireAuth`; `/logout` requires `requireAuth` + `enforceCsrf`.
- **CRM Administrative Routes:** Router-level `crmRouter.use(requireAuth)` protects all routes. State-changing mutations (`PATCH /leads/:id`, `PATCH /leads/:id/status`, `POST /leads/:id/anonymize`, `POST /service-accounts/*`, `DELETE /service-accounts/*`) strictly enforce `enforceCsrf`.
- **Monitoring M2M Routes:** Machine-to-machine routes use `requireMonitoringAuth` with scoped permissions (`leads:read`, `leads:status_write`). Cookie/CSRF headers are not used for machine identities.

### 3.9 Error Handling & Information Leakage Defense
- **RFC 7807 Format:** All error responses follow standard structured error objects: `{ success: false, error: { code, message, details, timestamp, request_id } }`.
- **Internal Database Errors (SEC-LOG-01):** Centralized [`errorHandler.ts`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/services/api/src/middleware/errorHandler.ts) intercepts SQL syntax errors, connection timeouts, and unhandled exceptions. Full error details are written to internal server logs, but external HTTP responses return generic HTTP 500 `INTERNAL_SERVER_ERROR` without SQL snippets or stack traces.

---

## 4. Test Environment Distinction & Host PostgreSQL Status

### 4.1 In-Memory PostgreSQL Emulator (`pg-mem`)
- **Status:** **89 tests passing**.
- **Scope Covered:** Executes the complete DDL script (`migrations/001_initial_schema.sql`), verifies all 12 tables, constraints, foreign keys, triggers, enum types, transaction rollbacks, optimistic concurrency collisions, and business logic.
- **Known Limitations:** In-memory emulator does not replicate multi-node connection pool exhaustion, host network latency, or PostgreSQL 17-specific SCRAM-SHA-256 authentication.

### 4.2 Real Host PostgreSQL Instance Target
- **Port 5432 Status:** Active on localhost.
- **Target Database:** `savelix_crm_test`.
- **Authentication:** SCRAM-SHA-256.
- **Verification Gate:** **PENDING OWNER CREDENTIALS**. In strict accordance with the Senior Engineering Working Standard, we do not guess passwords, modify host `pg_hba.conf`, or execute unverified commands against unidentified databases. Once the owner provides a dedicated `.env` with test credentials, real PostgreSQL migration and rollback checks will be performed.

---

## 5. Unresolved Dependencies & Pre-Phase 3 Blockers

| Dependency / Blocker | Current State | Impact on Phase 3 | Action Required |
| :--- | :--- | :--- | :--- |
| **Real Host PostgreSQL Verification** | `pg-mem` verified; host instance pending credentials | Does not block Phase 3 code creation; blocks final production sign-off | Owner to supply local credentials for `savelix_crm_test` |
| **TRAI DLT Registration & SMS Gateway** | Console OTP active (`ALLOW_LOCAL_CONSOLE_OTP=true`) | Does not block Phase 3; website submits to public intake | Owner to register on Indian telecom DLT portal before production |
| **Leads Monitoring External Repository** | M2M API foundation complete in backend | No impact on Phase 3; evaluated in Phase 5 | Third-party developer to provide repository or API documentation |
| **Clinic Legal Confirmation of Anonymization** | Anonymization protocol implemented | No impact on Phase 3; needed before production launch | Clinic legal counsel to confirm right-to-erasure retention rules |

---

## 6. Final Gate Sign-Off Recommendation

Phase 2 (2A & 2B) has satisfied all architectural, cryptographic, and automated test requirements.

### Final Verdict: **PASS WITH CONDITIONS**
- **Condition:** Real host PostgreSQL verification is deferred until owner provides credentials for `savelix_crm_test`.
- **Recommended Next Step:** **Proceed to Phase 3: Existing Website Integration** upon explicit owner approval. Phase 3 will connect the public appointment modal and contact forms in `Savelix-FDKode` to the verified `/api/v1/public/leads` endpoint without modifying approved website design or routes.

