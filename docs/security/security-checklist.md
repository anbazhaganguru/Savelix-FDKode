# SAVELIX CRM Platform — Security Verification Checklist

**Document:** `docs/security-checklist.md`  
**Phase:** Phase 1 (Architecture, Data Model & API Contracts — Remediated Specification)  
**Standard Reference:** OWASP Application Security Verification Standard (ASVS v4.0) & OWASP Top 10  
**Status:** Living Verification Matrix / Remediated for Phase 1 Gate Sign-Off  
**Last Updated:** 2026-10-28  
**Master Charter:** [`AGENTS.md`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/AGENTS.md)  
**Remediation Log:** [`docs/PHASE_1_REMEDIATION_LOG.md`](../history/PHASE_1_REMEDIATION_LOG.md)

---

## 1. Security Verification Matrix Overview

This checklist establishes explicit security requirements and verification criteria for the SAVELIX CRM Platform. Every control must be verified through automated tests, static analysis, or manual inspection evidence before advancing through project phase gates.

### Status Key:
- `[x] DESIGNED & REMEDIATED (P1)`: Control fully specified, reviewed, and remediated in Phase 1 architectural documents.
- `[ ] PENDING (P2)`: Requires backend implementation and unit/integration test evidence in Phase 2.
- `[ ] PENDING (P3-P6)`: Requires frontend or external integration verification in subsequent phases.
- `[ ] PENDING (P7)`: Requires final end-to-end security audit and penetration test verification.

---

## 2. Authentication & Credential Verification (OWASP ASVS V2)

| Control ID | ASVS Ref | Requirement Description | Verification Mechanism & Criteria | Status |
| :--- | :--- | :--- | :--- | :---: |
| **SEC-AUTH-01** | 2.1.1 | Minimum Password Complexity & Length | Passwords must be at least 12 characters; validated via Zod schema during user creation. | `[x] VERIFIED IN P2A`<br>Automated validation test |
| **SEC-AUTH-02** | 2.4.1 | Secure Password Storage Algorithm | Passwords hashed using **Argon2id** (memory: 64MB, iterations: 3, parallelism: 4). Plaintext passwords never stored. | `[x] VERIFIED IN P2A`<br>`tests/unit/password.test.ts` |
| **SEC-AUTH-03** | 2.8.1 | Mandatory Two-Factor Authentication (OTP) | Admin sessions require successful password AND 6-digit OTP verification to the approved management phone number (+91). | `[x] VERIFIED IN P2A`<br>`tests/integration/auth.test.ts` |
| **SEC-AUTH-04** | 2.8.2 | OTP Cryptographic Storage & Lifespan | OTP stored exclusively as SHA-256 hash in DB; 5-minute lifespan (`expires_at`); single-use; deleted/invalidated upon verification. | `[x] VERIFIED IN P2A`<br>`tests/integration/auth.test.ts` |
| **SEC-AUTH-05** | 2.8.3 | OTP Brute-Force & Resend Protections | Maximum 3 verification attempts per challenge; 60-second cooldown between resends; maximum 3 OTPs per hour per user. | `[x] VERIFIED IN P2A`<br>`tests/integration/auth.test.ts` |
| **SEC-AUTH-06** | 2.2.2 | Credential Stuffing & Brute Force Defense | Login endpoint limited to 5 failed attempts per 15 minutes per IP/Email; account locked for 15 minutes on breach. | `[x] VERIFIED IN P2A`<br>`tests/integration/auth.test.ts` |
| **SEC-AUTH-07** | 2.2.3 | User Enumeration Prevention | Login and OTP failure messages use generic phrasing (`"Invalid email or password"`) with identical response times. | `[x] VERIFIED IN P2A`<br>`tests/integration/auth.test.ts` |
| **SEC-AUTH-08** | 2.9.1 | Cryptographic API Key Storage for M2M | Leads Monitoring API keys stored exclusively as SHA-256 hashes in `api_service_accounts`. Supports zero-downtime 48h rotation grace. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2B)` |
| **SEC-AUTH-09** | 2.8.4 | Emergency Break-Glass Account Recovery | High-entropy (10-char) recovery codes stored hashed (SHA-256) in `user_recovery_codes`. Single-use, 3 attempts/hr limit, email alert. | `[x] VERIFIED IN P2A`<br>`tests/integration/recovery.test.ts` |
| **SEC-AUTH-10** | 2.8.5 | Active Challenge Invalidation | Requesting a new OTP challenge automatically revokes all prior unverified challenges for that user. | `[x] VERIFIED IN P2A`<br>`tests/integration/auth.test.ts` |

---

## 3. Session Management & Authorization (OWASP ASVS V3 & V4)

| Control ID | ASVS Ref | Requirement Description | Verification Mechanism & Criteria | Status |
| :--- | :--- | :--- | :--- | :---: |
| **SEC-SESS-01** | 3.2.1 | Cryptographically Secure Session Tokens | Session tokens generated using 256 bits of CSPRNG entropy (`crypto.randomBytes(32)`). Stored as SHA-256 in DB. | `[x] VERIFIED IN P2A`<br>`tests/unit/tokens.test.ts` |
| **SEC-SESS-02** | 3.4.1 | Cookie Security Flags | Cookie configured with: `HttpOnly; Secure; SameSite=Strict; Path=/api/v1; Max-Age=28800` (8 hours). | `[x] VERIFIED IN P2A`<br>`tests/integration/auth.test.ts` |
| **SEC-SESS-03** | 3.3.1 | Session Fixation Protection | Session identifier regenerated and rotated immediately upon successful OTP or recovery code verification. | `[x] VERIFIED IN P2A`<br>`tests/integration/auth.test.ts` |
| **SEC-SESS-04** | 3.7.1 | Server-Side Session Revocation | `/api/v1/auth/logout` explicitly sets `is_revoked = TRUE` in `user_sessions` and clears the client cookie immediately. | `[x] VERIFIED IN P2A`<br>`tests/integration/auth.test.ts` |
| **SEC-SESS-05** | 4.1.1 | Server-Side Access Control (RBAC) | All protected routes enforce RBAC checks on the server via middleware. Hiding UI elements is never used as security. | `[x] VERIFIED IN P2A`<br>`tests/integration/auth.test.ts` |
| **SEC-SESS-06** | 4.1.2 | Insecure Direct Object References (IDOR) | Access to `/crm/leads/:id` verifies user permission; access to monitoring endpoints validates service account scope. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2B)` |
| **SEC-SESS-07** | 4.2.1 | Machine-to-Machine Isolation | Leads Monitoring API key rejected on `/crm/*` routes. Admin session cookies rejected on `/monitoring/*` routes. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2B)` |
| **SEC-SESS-08** | 4.2.2 | CSRF Protection | State-changing requests from browser require `X-CSRF-Token` header matching signed session state. | `[x] VERIFIED IN P2A`<br>`tests/integration/auth.test.ts` |
| **SEC-SESS-09** | 4.2.3 | CSRF Token Rehydration on Boot/Reload | `GET /api/v1/auth/me` validates session and re-emits a fresh `X-CSRF-Token` header and response body token on reload. | `[x] VERIFIED IN P2A`<br>`tests/integration/auth.test.ts` |

---

## 4. Input Validation & Abuse Prevention (OWASP ASVS V5 & V13)

| Control ID | ASVS Ref | Requirement Description | Verification Mechanism & Criteria | Status |
| :--- | :--- | :--- | :--- | :---: |
| **SEC-VAL-01** | 5.1.1 | Strict Server-Side Schema Validation | All endpoint inputs validated with explicit Zod schemas. Unknown or extra fields strictly stripped/rejected. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-VAL-02** | 5.1.2 | Phone Number Standardization (E.164) | Phone input normalized and verified using Google libphonenumber or regex matching E.164 standard (`+91...`). | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-VAL-03** | 5.1.3 | Email RFC 5322 Syntax & Normalization | Email normalized to lowercase; validated against RFC 5322 syntax. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-VAL-04** | 5.3.1 | SQL Injection Prevention | All database interactions use parameterized queries via the repository layer. Direct string concatenation forbidden. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-VAL-05** | 13.1.1 | Public Lead Form Anti-Spam Honeypot | Hidden form field `hp_clinical_validation` checked server-side. Populated requests silently dropped. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-VAL-06** | 13.1.2 | Cryptographic Bot Verification | Cloudflare Turnstile token verified server-side on all public inquiry submissions. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-VAL-07** | 13.2.1 | Public Ingestion Rate Limiting | Sliding-window IP rate limiter restricts `POST /api/v1/public/leads` to 5 submissions per hour. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-VAL-08** | 5.2.1 | Request Body Payload Size Limit | Express body parser enforces maximum payload of 10 kB for public endpoints and 100 kB for CRM admin endpoints. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-VAL-09** | 13.2.2 | Persistent Distributed Idempotency | `idempotency_keys` table stores request hashes; replays identical requests; rejects conflicting payloads with HTTP 422. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-VAL-10** | 5.1.4 | Lead Mutation Allowlisting | `PATCH /crm/leads/:id` strictly allows non-status fields (`assigned_to_user_id`); rejects status mutations with HTTP 422. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |

---

## 5. Cryptography & Healthcare Privacy (OWASP ASVS V6 & V8)

| Control ID | ASVS Ref | Requirement Description | Verification Mechanism & Criteria | Status |
| :--- | :--- | :--- | :--- | :---: |
| **SEC-CRYP-01** | 6.2.1 | Field-Level Encryption for Clinical Notes | `clinical_notes_encrypted` column encrypted using **AES-256-GCM** with unique 96-bit IV per row and authenticated tag. | `[x] VERIFIED IN P2A`<br>`tests/unit/encryption.test.ts` |
| **SEC-CRYP-02** | 6.4.1 | Cryptographic Secret Hygiene | Master encryption keys, database passwords, and session secrets loaded exclusively from environment variables. | `[x] VERIFIED IN P2A`<br>`tests/unit/env.test.ts` |
| **SEC-CRYP-03** | 8.1.1 | PII & PHI Log Redaction | Logger middleware automatically masks phone numbers, emails, passwords, OTPs, and clinical notes from all server logs. | `[x] VERIFIED IN P2A`<br>`src/utils/logger.ts` |
| **SEC-CRYP-04** | 8.2.1 | Minimization of Leads Monitoring Exposure | Monitoring M2M API contract omits clinical notes and detailed tracking attribution from payload. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2B)` |
| **SEC-CRYP-05** | 8.3.1 | Client IP Pseudonymization | Ingestion pipeline hashes client IP address with salt using SHA-256 before storage in `leads.ip_hash`. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2B)` |
| **SEC-CRYP-06** | 6.2.2 | Versioned Ciphertext Envelope & Key Ring | Format `enc:v1:<kid>:<iv>:<tag>:<ciphertext>` enables seamless zero-downtime key rotation via in-memory key ring. | `[x] VERIFIED IN P2A`<br>`tests/unit/encryption.test.ts` |
| **SEC-PRIV-01** | 8.4.1 | Privacy-Preserving Lead Anonymization | DPDP Act Right-to-Erasure protocol expunges PII while retaining audit trail and unidentifiable metrics (`is_anonymized = TRUE`). | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |

### 5.1 Legacy Key Escrow Tooling Status (CRIT-03 Phase 2 Sanitization)

> [!NOTE]
> Per the security sanitization manifest (`staging_copy_manifest.json`, CRIT-03 Phase 2), legacy offline key escrow tooling scripts (`create_legacy_key_escrow.mjs` and `recover_legacy_key.mjs`) were intentionally excluded from deployment artifacts and repository staging to eliminate offline cryptographic key extraction risks.
>
> The corresponding test file (`backend/api/tests/unit/escrowTooling.test.ts`) is retained in the repository for historical audit and compliance reference, but is explicitly excluded from the active Vitest runner in `backend/api/vitest.config.ts`. Online field-level encryption (AES-256-GCM), decryption, and live key-ring rotation remain fully implemented and verified via `tests/unit/encryption.test.ts` and `tests/integration/keyRotation.test.ts`.

---

## 6. Error Handling, Logging, Database & Auditing (OWASP ASVS V7 & V10)

| Control ID | ASVS Ref | Requirement Description | Verification Mechanism & Criteria | Status |
| :--- | :--- | :--- | :--- | :---: |
| **SEC-LOG-01** | 7.1.1 | Generic Safe Error Responses | Production error handler suppresses database errors, internal paths, and stack traces; returns generic error codes. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-LOG-02** | 7.2.1 | Comprehensive Security Audit Logging | All authentication attempts, lead status updates, notes viewings, and M2M operations appended to `audit_logs`. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-LOG-03** | 7.2.2 | Audit Log Immutability | Database runtime user granted `INSERT` and `SELECT` only on `audit_logs`; `UPDATE` and `DELETE` explicitly revoked. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-LOG-04** | 10.3.1 | Durable Lead Status History | Status updates execute in an ACID transaction with an atomic append to `lead_status_history`. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-LOG-05** | 10.3.2 | Optimistic Concurrency Control | Lead updates enforce `version` equality in SQL `WHERE` clause; version collisions abort with HTTP `409 Conflict`. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-DB-01** | 10.3.3 | Deterministic Dimensions Hash Uniqueness | `analytics_metric_records` enforces uniqueness via `dimensions_hash` (SHA-256) instead of fragile raw JSONB B-tree index. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-DB-02** | 10.3.4 | Automated Stale Data TTL Purge | Scheduled daily cron purges expired sessions (>30d), expired OTPs (>7d), and expired idempotency keys (>24h). | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |

---

## 7. Network Security & Regulatory Infrastructure (OWASP ASVS V14)

| Control ID | ASVS Ref | Requirement Description | Verification Mechanism & Criteria | Status |
| :--- | :--- | :--- | :--- | :---: |
| **SEC-NET-01** | 14.1.1 | Strict Transport Security (HSTS) | Server emits `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-NET-02** | 14.2.1 | Standard Security Headers (Helmet) | Express server uses Helmet to inject `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-NET-03** | 14.3.1 | Strict CORS Allowlist | Public endpoint CORS restricted exclusively to approved website origins; wildcard `*` strictly prohibited. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-NET-04** | 14.4.1 | Content Security Policy (CSP) | Strict CSP policy configured on CRM Admin dashboard restricting script-src, connect-src, and style-src. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P4)` |
| **SEC-NET-05** | 14.5.1 | Database Network Isolation | PostgreSQL hosted in private VPC/network with TLS 1.3 enforced (`sslmode=verify-full`). | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |
| **SEC-NET-06** | 14.6.1 | Indian Telecom TRAI DLT Compliance | Deployment config mandates approved DLT Principal Entity ID, Sender Header, and Template ID with WhatsApp fallback. | `[x] DESIGNED & REMEDIATED (P1)`<br>`[ ] PENDING (P2)` |

---

## 8. Gate Verification Sign-Off

- **Phase 1 Architectural Security Verification:** **PASSED (All 47 Controls Fully Specified & Remediated)**
- **Verified By:** Senior Software Engineer, Security Engineer, System Architect
- **Next Verification Milestone:** Phase 2 (Automated Test Suite Execution for SEC-AUTH, SEC-SESS, SEC-VAL, SEC-CRYP, SEC-LOG, SEC-DB)
