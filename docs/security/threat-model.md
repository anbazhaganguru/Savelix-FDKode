# SAVELIX CRM Platform — Security Threat Model & Risk Analysis

**Document:** `docs/threat-model.md`  
**Phase:** Phase 1 (Architecture, Data Model & API Contracts — Remediated Specification)  
**Methodology:** STRIDE Threat Modeling + OWASP Top 10 (2021) + Healthcare Data Protection Standards  
**Status:** Living Document / Remediated for Phase 1 Gate Sign-Off  
**Last Updated:** 2026-10-28  
**Master Charter:** [`AGENTS.md`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/AGENTS.md)  
**Remediation Log:** [`docs/PHASE_1_REMEDIATION_LOG.md`](../history/PHASE_1_REMEDIATION_LOG.md)

---

## 1. Scope, Objectives & Healthcare Context

SAVELIX is a psychiatric clinic and rehabilitation center. The centralized CRM and lead management platform handles sensitive prospective patient inquiries, including names, contact details, requested psychiatric services (e.g. addiction support, psychiatric rehab, inpatient monitoring), and clinical inquiry notes. 

Associating an identifiable individual with a mental health or substance use disorder constitutes **Protected Health Information (PHI) / Special Category Personal Data** under data protection regulations (such as India's Digital Personal Data Protection Act and international frameworks). 

The primary objective of this threat model is to systematically identify attack surfaces, anticipate adversary tactics, and engineer defense-in-depth mitigations across all application layers before implementing code.

---

## 2. Asset Classification & Impact Valuation

| Asset ID | Asset Name | Data Classification | Confidentiality Impact | Integrity Impact | Availability Impact | Primary Storage / Exposure Surface |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **AST-01** | **Patient Clinical Notes** | Critical (PHI) | **CRITICAL** | High | Low | `leads.clinical_notes_encrypted` (Versioned AES-256-GCM) |
| **AST-02** | **Patient PII** (Name, Phone, Email) | High (PII) | **HIGH** | High | Low | `leads` table, CRM UI, Monitoring API |
| **AST-03** | **Admin Credentials** (Passwords, OTPs) | High (Auth Secret) | **CRITICAL** | Critical | High | `users.password_hash` (Argon2id), `otp_challenges.otp_hash` (SHA-256) |
| **AST-04** | **Admin Emergency Recovery Codes** | High (Break-Glass) | **CRITICAL** | Critical | High | `user_recovery_codes.code_hash` (SHA-256) |
| **AST-05** | **Admin Session Tokens & CSRF** | High (Session Secret) | **HIGH** | Critical | Medium | Client `savelix_session` cookie, `user_sessions` table, CSRF header |
| **AST-06** | **Monitoring M2M API Keys** | High (Service Secret) | **HIGH** | High | Low | `api_service_accounts.secret_hash` (SHA-256) |
| **AST-07** | **Canonical Lead Status State** | Operational | Medium | **CRITICAL** | High | `leads.canonical_status`, `lead_status_history` |
| **AST-08** | **System Audit Trail** | Compliance | Medium | **CRITICAL** | Medium | `audit_logs` (Append-only table) |
| **AST-09** | **Idempotency Execution Records** | Operational | Low | **HIGH** | Medium | `idempotency_keys` table |
| **AST-10** | **Marketing Analytics Tokens** | Operational | Low | Medium | Low | Cloud vault / `.env` secrets |

---

## 3. Trust Boundaries & Attack Surfaces

```
[ UNTRUSTED ZONE: Public Internet / Bots / Prospective Patients ]
                          │
                   Trust Boundary 1
                          ▼
[ INGESTION DMZ: /api/v1/public/leads (Rate Limit, Honeypot, Turnstile, Idempotency) ]
                          │
                   Trust Boundary 2
                          ▼
[ AUTH & APP BOUNDARY: /api/v1/crm/* (2FA Cookie + CSRF) & /api/v1/monitoring/* (API Key) ]
                          │
                   Trust Boundary 3
                          ▼
[ PERSISTENCE BOUNDARY: Private VPC / Parameterized SQL / TLS 1.3 ]
                          │
                          ▼
[ AUTHORITATIVE DATA STORE: PostgreSQL 16+ (Versioned Encrypted PHI, Strict FKs, TTL Purge) ]
```

---

## 4. Comprehensive STRIDE Threat Matrix (Remediated)

| STRIDE Category | Threat ID | Threat Description | Affected Assets | Inherent Risk | Engineered Architectural Mitigation | Residual Risk |
| :--- | :--- | :--- | :--- | :---: | :--- | :---: |
| **Spoofing** | **THR-01** | Attacker impersonates clinic admin using stolen or guessed credentials | AST-03, AST-05 | **HIGH** | Mandatory Two-Factor Authentication (Argon2id password + 6-digit phone OTP); max 5 password attempts per 15 min; generic error responses. | Low |
| **Spoofing** | **THR-02** | External actor impersonates the Leads Monitoring app to scrape patient leads | AST-02, AST-06 | **HIGH** | High-entropy 256-bit API keys (`X-API-Key`); SHA-256 hashed storage in DB; rate limited to 120 req/min per key; zero-downtime rotation with 48h grace period. | Low |
| **Spoofing** | **THR-03** | Attacker spoofs public lead submissions using bot farms | AST-07, Availability | **MEDIUM** | Cloudflare Turnstile bot verification + invisible honeypot field + IP sliding-window rate limit (5 req/hr). | Low |
| **Spoofing** | **THR-15** | Attacker brute-forces emergency recovery codes (`/auth/recovery-login`) | AST-04, AST-05 | **CRITICAL** | Recovery codes are high-entropy (10 alphanumeric chars); strictly single-use (`is_used = TRUE`); hashed with SHA-256; rate limited to 3 attempts/hour; high-priority security alert dispatched. | Very Low |
| **Tampering** | **THR-04** | Malicious injection in inquiry form alters database queries (SQLi) | AST-01, AST-02, DB | **CRITICAL** | 100% parameterized queries; Zod schema validation rejecting unexpected characters; strict ORM/database constraints. | Very Low |
| **Tampering** | **THR-05** | Unauthorized actor tampers with lead status or skips state machine stages | AST-07 | **HIGH** | Server-side finite state machine enforces allowed status transitions; unauthorized jumps rejected with HTTP 422; optimistic locking (`version` check). | Low |
| **Tampering** | **THR-06** | Attacker alters or deletes audit log records to conceal malicious activity | AST-08 | **HIGH** | Append-only table permissions for runtime DB user (`INSERT` and `SELECT` only; `UPDATE` and `DELETE` revoked on `audit_logs`). | Very Low |
| **Tampering** | **THR-17** | Duplicate form submissions cause double processing or state corruption | AST-07, AST-09 | **MEDIUM** | Persistent `idempotency_keys` table with SHA-256 request hashing. Matching requests replay cached response; conflicting payloads return HTTP 422. | Low |
| **Tampering** | **THR-20** | Admin or coordinator updates lead status via general endpoint bypassing history | AST-07, AST-08 | **HIGH** | Strict allowlisting on `PATCH /crm/leads/:id`; explicit rejection with HTTP 422 if `status` or `canonical_status` is provided. | Very Low |
| **Repudiation** | **THR-07** | Admin staff or external developer denies updating a lead's status | AST-07, AST-08 | **MEDIUM** | Every status update transaction atomized with mandatory write to `lead_status_history` capturing `actor_type`, `actor_id`, `from_status`, `to_status`, timestamp, and reason. | Very Low |
| **Information Disclosure** | **THR-08** | Database snapshot compromised; patient mental health notes exposed | AST-01 | **CRITICAL** | Versioned field-level encryption using **AES-256-GCM** (`enc:v1:<kid>:...`). Database dump contains only ciphertext, IV, and auth tag. | Low |
| **Information Disclosure** | **THR-09** | Sensitive patient PII or OTP codes leaked in server logs or stack traces | AST-01, AST-02, AST-03 | **HIGH** | Structured logging middleware with automated redaction regex for passwords, OTPs, phone numbers, and clinical notes; production error handlers suppress stack traces. | Low |
| **Information Disclosure** | **THR-10** | Session token intercepted via network sniffing or cross-site scripting | AST-05 | **HIGH** | Session cookie marked `HttpOnly` (inaccessible to JavaScript), `Secure` (HTTPS only), `SameSite=Strict`. Transport encrypted via TLS 1.3 with HSTS enabled. | Low |
| **Information Disclosure** | **THR-16** | Encryption key rotation corrupts legacy records or causes complete data loss | AST-01 | **CRITICAL** | Key ring architecture with Key ID (`kid`) prefixing. Legacy rows decrypted with legacy key and re-encrypted with active key during zero-downtime background migration. | Very Low |
| **Information Disclosure** | **THR-21** | Patient exercises Right-to-Erasure under DPDP Act, but DB constraint blocks delete | AST-02, AST-08 | **HIGH** | Privacy-preserving anonymization protocol: PII overwritten with `'REDACTED'`, status history retained for legal compliance and reporting integrity; `is_anonymized = TRUE`. | Low |
| **Denial of Service** | **THR-11** | Attacker floods `/api/v1/public/leads` causing database storage exhaustion | Availability, DB | **HIGH** | Sliding-window IP rate limiting (5 submissions/hr); honeypot drops bots without DB writes; request body size limited to 10 kB. | Low |
| **Denial of Service** | **THR-12** | Attacker repeatedly requests OTPs to exhaust clinic SMS gateway credits (Toll Fraud) | Availability, Cost | **MEDIUM** | Cooldown of 60 seconds between OTP resends; maximum 3 OTP requests per hour per user; invalidation of prior active challenges on new login attempts. | Low |
| **Denial of Service** | **THR-19** | Indian telecom carriers drop SMS OTPs due to TRAI DLT non-compliance | Availability, Auth | **HIGH** | Mandatory TRAI DLT Principal Entity & Template ID registration; automated fallback to WhatsApp Business API; emergency offline recovery codes. | Low |
| **Elevation of Privilege** | **THR-13** | Coordinator accesses Director-only audit logs or analytics controls | AST-08, AST-10 | **HIGH** | Server-side Role-Based Access Control (RBAC) middleware verifying session role claims on every protected route. UI button hiding is never treated as security. | Very Low |
| **Elevation of Privilege** | **THR-14** | Monitoring App M2M API key used to access full CRM Admin endpoints | AST-01, AST-03 | **CRITICAL** | Route-level middleware separation (`/api/v1/monitoring/*` vs `/api/v1/crm/*`); M2M keys strictly rejected on administrative endpoints. | Very Low |

---

## 5. Deep-Dive Threat Analysis for Remediated Attack Vectors

### 5.1 Emergency Break-Glass Account Recovery Defense
- **Threat Scenario:** Adversary attempts to guess emergency recovery codes on `POST /api/v1/auth/recovery-login` to bypass phone OTP.
- **Engineered Defenses:**
  1. **High Entropy:** Recovery codes are 10-character alphanumeric strings formatted as `XXXX-XXXX-XX` (providing $>10^{15}$ combinations).
  2. **Single-Use Burn:** Once a recovery code is verified, `is_used` is set to `TRUE` in an atomic transaction; replaying the same code fails immediately.
  3. **Aggressive Rate Limiting:** Maximum 3 attempts per hour per IP and per account. Three failed attempts trigger a 60-minute hard IP block.
  4. **Immediate Clinical Alert:** Any successful or failed recovery login attempt dispatches an immediate priority alert email to the clinic director.

### 5.2 Versioned Encryption Key Ring & Zero-Downtime Re-Encryption
- **Threat Scenario:** Periodic master key rotation or compromise requires updating encryption keys. Under a naive implementation, legacy encrypted rows become permanently corrupted.
- **Engineered Defenses:**
  1. **Envelope Versioning:** Every ciphertext string stores its key ID: `enc:v1:kid_2026_v1:<iv>:<tag>:<ciphertext>`.
  2. **Dual-Key In-Memory Ring:** The server loads a key ring JSON object containing both the new active key (`kid_2027_v1`) and legacy keys (`kid_2026_v1`).
  3. **Zero-Downtime Migration:** A background batch script re-encrypts historical rows row-by-row using `FOR UPDATE SKIP LOCKED` without interrupting live CRM operations.

### 5.3 Indian Telecom DLT Compliance & Multi-Channel OTP Fallback
- **Threat Scenario:** Indian telecom providers block OTP SMS dispatches because message templates lack TRAI DLT approval, preventing administrative login.
- **Engineered Defenses:**
  1. **DLT Pre-Registration:** The deployment configuration requires approved Principal Entity ID, Sender Header (`SVXCLN`), and 19-digit Template ID passed directly to the SMS gateway.
  2. **WhatsApp Business Fallback:** If SMS dispatch fails or carrier timeout occurs (>30s), the backend dispatches the OTP via the WhatsApp Business API.
  3. **Break-Glass Fallback:** If both SMS and WhatsApp fail due to nationwide telecom disruptions, the director uses an offline recovery code from the clinic safe.

### 5.4 Privacy-Preserving Erasure vs. Relational Integrity
- **Threat Scenario:** A patient exercises their legal Right to Erasure under the India DPDP Act. A direct SQL `DELETE` is blocked by the database due to `ON DELETE RESTRICT` foreign keys on `lead_status_history`.
- **Engineered Defenses:**
  1. **Anonymization over Hard Deletion:** The system expunges all PII (`full_name = 'REDACTED'`, `phone = '+910000000000'`, `email = NULL`, `clinical_notes_encrypted = NULL`) and sets `is_anonymized = TRUE`.
  2. **Preservation of Auditability:** The status history, timestamp, and requested service are preserved in anonymized form, satisfying healthcare statutory compliance while fully protecting patient privacy.
