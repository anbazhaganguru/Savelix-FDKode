# SAVELIX CRM Platform — System Architecture & Data Flow

**Document:** `docs/architecture.md`  
**Phase:** Phase 1 (Architecture, Data Model & API Contracts — Remediated Specification)  
**Status:** Living Architectural Specification / Remediated for Phase 1 Gate Sign-Off  
**Last Updated:** 2026-10-28  
**Master Charter:** [`AGENTS.md`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/AGENTS.md)  
**Remediation Log:** [`docs/PHASE_1_REMEDIATION_LOG.md`](../history/PHASE_1_REMEDIATION_LOG.md)

---

## 1. Executive Architectural Overview

The SAVELIX CRM Platform is a secure, centralized healthcare lead management and reporting system engineered specifically for SAVELIX Psychiatric Clinic & Rehabilitation Centre. 

The core operational objective of the architecture is to establish **one authoritative source of truth** for all prospective patient inquiries across the clinic's digital touchpoints, eliminating data loss and conflicting status records across administrative staff and third-party monitoring teams.

### Core Architectural Pillars
1. **Single Source of Truth:** Canonical lead records and their status history reside exclusively in an authoritative PostgreSQL database managed by a centralized Node.js/Express/TypeScript backend.
2. **Zero Direct Frontend Database Access:** No browser client, mobile app, or external service may connect directly to the database. All interactions must pass through strictly validated, authenticated, and rate-limited RESTful API endpoints.
3. **Decoupled Client Ecosystem:**
   - **Public Website (`savelix-fkode`):** Client-side React 19 SPA running on GitHub Pages, submitting anonymous inquiries to a public rate-limited ingestion endpoint.
   - **CRM Admin Dashboard (`apps/crm`):** Private React + TypeScript web application for clinic directors and intake triage coordinators, guarded by Argon2id password authentication + SMS/WhatsApp OTP verification with offline break-glass recovery.
   - **External Leads Monitoring Application:** Third-party application accessing permitted lead operational queues via a dedicated machine-to-machine (M2M) API service identity with zero-downtime key rotation.
   - **Analytics Integrations:** Asynchronous batch synchronization with GA4, Google Ads, Meta Ads, and YouTube APIs, storing metrics in an isolated analytical schema using deterministic dimension hashing.
4. **Privacy-by-Design & Clinical Data Protection:** Versioned field-level encryption (`enc:v1:<kid>:...` via AES-256-GCM) for clinical notes, immutable audit logs for all administrative accesses, strict log-scrubbing for PII, and an explicit privacy anonymization protocol (`is_anonymized = TRUE`) for right-to-erasure requests.

---

## 2. High-Level Component Topology

```mermaid
flowchart TB
    subgraph PublicInternet["Zone 0: Public Untrusted Internet"]
        Visitor["Prospective Patient / Visitor Browser"]
        PublicSite["SAVELIX Public Website\n(React 19 / GitHub Pages)"]
        Visitor -->|Visits & Fills Form| PublicSite
    end

    subgraph ExternalServices["Zone 1: External Services & Providers"]
        SMSProvider["Indian Telecom DLT Gateway\n(Twilio / AWS SNS / MSG91)\n+ WhatsApp Business Fallback"]
        Turnstile["Cloudflare Turnstile\nBot Challenge"]
        ExtAnalytics["External Marketing APIs\n(GA4, Google Ads, Meta, YouTube)"]
        MonitoringApp["External Leads Monitoring App\n(Third-Party Developer)"]
    end

    subgraph DMZ["Zone 2: Edge & API Gateway / Backend"]
        IngestionAPI["Public Ingestion API\n(Rate Limit, Honeypot, Turnstile, Idempotency)"]
        AuthAPI["Authentication & Recovery Service\n(Argon2id + OTP + Recovery Codes)"]
        CrmAPI["CRM Admin API\n(RBAC, Session Cookie, CSRF Token)"]
        MonitoringAPI["Monitoring M2M API\n(API Key, Scoped Views, Grace Period)"]
        AnalyticsWorker["Analytics Sync Engine\n(Scheduled Worker)"]
    end

    subgraph InternalNetwork["Zone 3: Secure Internal Data Store"]
        PostgresDB[(Authoritative PostgreSQL 16+ Database)]
        
        subgraph DBSchema["Logical Database Boundaries"]
            LeadsCore["Canonical Leads & Status History\n(Versioned AES-GCM, Version Locking, Idempotency Keys)"]
            AuthStore["Users, Sessions, Recovery Codes & OTP Challenges\n(Argon2id, Session Revocation)"]
            AuditTrail["System & Security Audit Logs\n(Append-Only)"]
            AnalyticsStore["Isolated Analytics Store\n(Metrics, Sync Logs, Dimension Hashing)"]
        end
    end

    subgraph PrivateAdmin["Zone 4: Private Administrative Boundary"]
        AdminBrowser["Clinic Administrator / Coordinator\n(Modern Web Browser)"]
        CRMUI["SAVELIX CRM Admin Dashboard\n(React + TypeScript + Vite)"]
        AdminBrowser -->|Authenticated Session| CRMUI
    end

    %% Communications
    PublicSite -->|1. HTTPS POST /public/leads\n(Idempotency Key + Turnstile Token + Lead)| IngestionAPI
    IngestionAPI -.->|Verify Bot Token| Turnstile
    IngestionAPI -->|2. Validate & Write Lead| LeadsCore
    IngestionAPI -->|Log Ingestion Event| AuditTrail

    CRMUI -->|HTTPS POST /auth/login| AuthAPI
    AuthAPI -->|Dispatch DLT-Approved OTP| SMSProvider
    SMSProvider -.->|SMS/WhatsApp| AdminBrowser
    CRMUI -->|HTTPS POST /auth/verify-otp| AuthAPI
    AuthAPI -->|Validate & Issue Session Cookie + CSRF| AuthStore

    AdminBrowser -.->|Phone Lost: Offline Recovery Code| AuthAPI

    CRMUI -->|HTTPS REST (HttpOnly Cookie + CSRF)| CrmAPI
    CrmAPI -->|Read/Update Leads & History| LeadsCore
    CrmAPI -->|Query Audit Trail| AuditTrail
    CrmAPI -->|Query Analytics Summary| AnalyticsStore

    MonitoringApp -->|HTTPS REST (X-API-Key)| MonitoringAPI
    MonitoringAPI -->|Fetch Queue & Update Status| LeadsCore
    MonitoringAPI -->|Log M2M Mutations| AuditTrail

    AnalyticsWorker -->|Periodic Batch Fetch| ExtAnalytics
    AnalyticsWorker -->|Write Partitioned Metrics| AnalyticsStore
    AnalyticsWorker -->|Record Sync Status| AuditTrail

    PostgresDB --- DBSchema
```

---

## 3. Trust Boundaries & Security Zones

| Boundary ID | Source (Untrusted/Semi-Trusted) | Destination (Protected) | Authentication & Controls Applied |
| :--- | :--- | :--- | :--- |
| **TB-1** | Public Visitor / Bot | Public Ingestion Endpoint (`/api/v1/public/leads`) | • Sliding window rate limit (5 req/hr/IP)<br>• Honeypot anti-spam verification<br>• Cloudflare Turnstile token validation<br>• Persistent idempotency via `idempotency_keys`<br>• Versioned AES-256-GCM encryption on `clinical_notes`<br>• CORS restricted to public website origin |
| **TB-2** | Admin User Browser | CRM Admin API (`/api/v1/crm/*`) | • First factor: Username/Email + Argon2id password hash<br>• Second factor: Short-lived 6-digit OTP dispatched to management phone (+91)<br>• Break-Glass: Single-use offline recovery codes (`user_recovery_codes`)<br>• Server-managed session stored in DB (`HttpOnly`, `Secure`, `SameSite=Strict` cookie)<br>• CSRF token rehydrated on `/auth/me`<br>• Session revocation on logout or privilege change |
| **TB-3** | External Leads Monitoring App | Monitoring Service API (`/api/v1/monitoring/*`) | • Scoped M2M API Key (`X-API-Key`) verified via SHA-256 hash<br>• Zero-downtime key rotation with 48h grace period<br>• Endpoints restricted to triage queue (`GET /leads`) and status updates (`PATCH /leads/:id/status`)<br>• Unneeded clinical notes and personal identifiers redacted from response<br>• Status transitions validated against canonical state machine<br>• Optimistic concurrency control (`version` check) |
| **TB-4** | Backend Services | PostgreSQL Database | • Database isolated in private VPC/internal network<br>• Strict TLS 1.3 encrypted connections (`sslmode=verify-full`)<br>• Parameterized queries (SQL injection immunity)<br>• Least-privilege runtime DB user (no DDL permissions in runtime; separate migration runner user) |
| **TB-5** | Analytics Worker | External APIs (GA4, Google Ads, Meta, YouTube) | • Outbound HTTPS only using official client libraries / REST APIs<br>• OAuth2 refresh tokens stored securely in environment vault<br>• Retries with exponential backoff<br>• Ingestion failure circuit-breaking; zero mock metrics |

---

## 4. End-to-End Data Flow Architectures

### 4.1 Lead Ingestion Flow with Persistent Idempotency

```mermaid
sequenceDiagram
    autonumber
    actor Visitor as Prospective Patient
    participant Form as React Website Form (Modal/Contact)
    participant Edge as Public Ingestion API
    participant Turnstile as Cloudflare Turnstile
    participant Crypto as Crypto Utility (AES-256-GCM)
    participant DB as PostgreSQL Core DB
    participant IdemTable as idempotency_keys
    participant Audit as Audit Log Table

    Visitor->>Form: Fills form (Name, Phone, Service, Notes)
    Form->>Form: Generates client UUID (Idempotency-Key)
    Form->>Turnstile: Generates client bot challenge token
    Form->>Edge: POST /api/v1/public/leads (Payload + Turnstile Token + Idempotency-Key)
    
    activate Edge
    Edge->>Edge: Check IP Rate Limit (Sliding Window)
    alt Rate Limit Exceeded
        Edge-->>Form: 429 Too Many Requests (Retry-After header)
    end

    Edge->>IdemTable: SELECT * FROM idempotency_keys WHERE key = $1
    alt Key Found & Request Hash Matches
        Edge-->>Form: Cached HTTP Status & Body (X-Cache-Lookup: HIT)
    else Key Found & Request Hash Mismatches
        Edge-->>Form: 422 Unprocessable Entity (IDEMPOTENCY_CONFLICT)
    end

    Edge->>Edge: Verify Honeypot field (must be empty)
    alt Honeypot Filled (Bot Detected)
        Edge-->>Form: 201 Created (Silent drop - Discard bot payload)
    end

    Edge->>Turnstile: Verify Turnstile Token
    alt Token Invalid
        Edge-->>Form: 400 Bad Request (Invalid verification challenge)
    end

    Edge->>Edge: Validate Zod Schema (Normalize E.164 Phone, Trim Name)
    alt Schema Validation Fails
        Edge-->>Form: 422 Unprocessable Entity (Field error details)
    end

    Edge->>Crypto: Encrypt clinical_notes using active key (enc:v1:kid_2026_v1:...)
    Crypto-->>Edge: Returns versioned envelope
    
    Edge->>DB: BEGIN TRANSACTION
    Edge->>DB: INSERT INTO leads (id, reference_code, full_name, phone, email, service_requested, clinical_notes_encrypted, source, canonical_status, version) VALUES (...)
    Edge->>DB: INSERT INTO lead_status_history (lead_id, from_status, to_status, actor_type, reason) VALUES (id, NULL, 'new', 'system', 'Public web inquiry submitted')
    Edge->>Audit: INSERT INTO audit_logs (action: 'lead.public_submission', target_id: id, outcome: 'SUCCESS')
    Edge->>IdemTable: INSERT INTO idempotency_keys (key, request_hash, response_status: 201, response_body: {...}, expires_at: +24h)
    Edge->>DB: COMMIT TRANSACTION
    
    Edge-->>Form: 201 Created { reference_code: "SVX-2026-X89K2", message: "Inquiry received" }
    deactivate Edge
    
    Form->>Visitor: Shows accessible confirmation screen with reference code
```

---

### 4.2 Two-Factor Administrative Authentication Flow (Harmonized)

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Clinic Director / Coordinator
    participant UI as CRM Dashboard UI
    participant Auth as Auth Controller & Service
    participant SMS as Indian Telecom DLT Gateway
    participant DB as PostgreSQL DB
    participant Session as Session Store Table

    Admin->>UI: Enters Email & Password
    UI->>Auth: POST /api/v1/auth/login { email, password }
    
    activate Auth
    Auth->>Auth: Rate Limit Check (5 attempts / 15 min per IP/Email)
    Auth->>DB: SELECT id, password_hash, phone, role, is_active FROM users WHERE email = $1
    
    alt User Not Found or Password Mismatch (Argon2id)
        Auth->>DB: Increment failed_login_attempts
        Auth-->>UI: 401 Unauthorized ("Invalid credentials")
    end

    Note over Auth,DB: Security Rule: Invalidate all existing unverified OTP challenges for this user
    Auth->>DB: UPDATE otp_challenges SET is_verified = TRUE WHERE user_id = $1 AND is_verified = FALSE

    Auth->>Auth: Generate cryptographically random challenge token (chg_...)
    Auth->>Auth: Generate 6-digit numeric OTP & hash with SHA-256
    Auth->>DB: INSERT INTO otp_challenges (user_id, challenge_token_hash, otp_hash, expires_at: +5min, attempts: 0)
    Auth->>SMS: Dispatch DLT-Registered Template via SMS (+91...) or WhatsApp
    Auth-->>UI: 200 OK { challenge_token: "chg_9a8b...", expires_in: 300 }
    deactivate Auth

    Admin->>UI: Receives SMS on phone, enters 6-digit OTP
    UI->>Auth: POST /api/v1/auth/verify-otp { challenge_token, otp }
    
    activate Auth
    Auth->>DB: SELECT * FROM otp_challenges WHERE challenge_token_hash = SHA256(challenge_token) AND is_verified = FALSE
    
    alt Challenge Expired or Attempts >= 3
        Auth-->>UI: 400 Bad Request ("OTP expired or max attempts exceeded")
    end

    Auth->>Auth: Compare SHA-256(submitted_otp) with stored otp_hash
    alt Hash Mismatch
        Auth->>DB: UPDATE otp_challenges SET attempts = attempts + 1
        Auth-->>UI: 401 Unauthorized ("Invalid verification code")
    end

    Auth->>DB: UPDATE otp_challenges SET is_verified = TRUE, verified_at = NOW()
    Auth->>Auth: Generate secure 256-bit session token & CSRF token
    Auth->>Session: INSERT INTO user_sessions (user_id, session_token_hash, expires_at: +8hr)
    Auth->>DB: INSERT INTO audit_logs (actor_id: user_id, action: 'auth.login.success')
    
    Auth-->>UI: 200 OK (Sets HttpOnly, Secure cookie `savelix_session` & Header `X-CSRF-Token`) { user: { name, role }, csrf_token }
    deactivate Auth
    
    UI->>Admin: Redirects to authenticated CRM Overview Dashboard
```

---

### 4.3 Admin Emergency Break-Glass Recovery Flow (Phone Lost/Damaged)

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Clinic Director (Phone Lost)
    participant UI as CRM Dashboard UI
    participant Auth as Auth Controller & Service
    participant DB as PostgreSQL DB
    participant Session as Session Store Table
    participant Audit as Audit Logs

    Note over Admin: Retrieves physical emergency recovery code from clinic safe
    Admin->>UI: Enters Email, Password & Recovery Code (e.g. A9K2-87BX-4M)
    UI->>Auth: POST /api/v1/auth/recovery-login { email, password, recovery_code }
    
    activate Auth
    Auth->>Auth: Strict Rate Limit Check (3 attempts / hour per IP/Email)
    Auth->>DB: SELECT id, password_hash, role FROM users WHERE email = $1
    Auth->>Auth: Verify Argon2id password hash
    
    Auth->>DB: SELECT id FROM user_recovery_codes WHERE user_id = $1 AND code_hash = SHA256(recovery_code) AND is_used = FALSE
    alt Code Invalid or Already Used
        Auth->>Audit: INSERT INTO audit_logs (action: 'auth.recovery_login.failed', actor_id: user.id)
        Auth-->>UI: 401 Unauthorized ("Invalid credentials or recovery code")
    end

    Auth->>DB: BEGIN TRANSACTION
    Auth->>DB: UPDATE user_recovery_codes SET is_used = TRUE, used_at = NOW() WHERE id = code.id
    Auth->>Auth: Generate session token & CSRF token
    Auth->>Session: INSERT INTO user_sessions (user_id, session_token_hash, expires_at: +8hr)
    Auth->>Audit: INSERT INTO audit_logs (action: 'auth.recovery_login.success', actor_id: user.id, details: { warning: 'Emergency safe code used' })
    Auth->>DB: COMMIT TRANSACTION

    Auth-->>UI: 200 OK (Sets session cookie + X-CSRF-Token) { user, remaining_recovery_codes: 4 }
    deactivate Auth
    UI->>Admin: Logs into CRM with high-priority banner reminding to generate new recovery codes
```

---

### 4.4 Lead Status Lifecycle & Monitoring App Bi-Directional Sync

```mermaid
sequenceDiagram
    autonumber
    actor Staff as CRM Admin (or Monitoring App via M2M API)
    participant API as CRM Admin / Monitoring API
    participant Engine as State Machine Validator
    participant DB as PostgreSQL Core DB
    participant History as lead_status_history
    participant Audit as audit_logs

    Staff->>API: PATCH /api/v1/(crm|monitoring)/leads/:id/status { status: "contacted", version: 1, reason: "Patient contacted via phone" }
    
    activate API
    API->>API: Authenticate Actor (Session Cookie or X-API-Key)
    API->>DB: SELECT id, canonical_status, version FROM leads WHERE id = $1 FOR UPDATE
    
    alt Lead Not Found
        API-->>Staff: 404 Not Found
    end

    API->>API: Verify Optimistic Concurrency (current.version == request.version)
    alt Version Mismatch (Concurrent Update by Other Party)
        API-->>Staff: 409 Conflict { error: "Lead was modified by another user", current_status, current_version }
    end

    API->>Engine: Validate State Transition (from: "new" -> to: "contacted")
    alt Transition Disallowed by State Machine
        API-->>Staff: 422 Unprocessable Entity { error: "Cannot transition status from 'new' to 'rejected' without intermediate contact" }
    end

    API->>DB: BEGIN TRANSACTION
    API->>DB: UPDATE leads SET canonical_status = 'contacted', version = version + 1, updated_at = NOW() WHERE id = $1
    API->>History: INSERT INTO lead_status_history (lead_id, from_status, to_status, actor_type, actor_id, reason) VALUES ($1, 'new', 'contacted', actor_type, actor_id, reason)
    API->>Audit: INSERT INTO audit_logs (action: 'lead.status_updated', target_id: $1, actor_id: actor_id)
    API->>DB: COMMIT TRANSACTION

    API-->>Staff: 200 OK { id, canonical_status: "contacted", version: 2, updated_at }
    deactivate API
```

---

### 4.5 Versioned Key Rotation & Re-Encryption Flow

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Super Admin
    participant Script as Re-Encryption Migration Runner
    participant DB as PostgreSQL DB
    participant Crypto as Crypto Engine

    Admin->>Script: Triggers annual re-encryption migration (New active key: kid_2027_v1)
    Script->>DB: SELECT id, clinical_notes_encrypted FROM leads WHERE clinical_notes_encrypted NOT LIKE 'enc:v1:kid_2027_v1:%' FOR UPDATE SKIP LOCKED LIMIT 100
    
    loop For Each Legacy Encrypted Row
        Script->>Crypto: Decrypt with legacy key (parsed from envelope: kid_2026_v1)
        Crypto-->>Script: Returns plaintext clinical notes
        Script->>Crypto: Re-encrypt with new active key (kid_2027_v1)
        Crypto-->>Script: Returns new envelope enc:v1:kid_2027_v1:...
        Script->>DB: UPDATE leads SET clinical_notes_encrypted = new_envelope WHERE id = lead.id
    end
    
    Note over Script,DB: Completed with zero downtime; key ring supports both keys throughout transition
```

---

### 4.6 Privacy-Preserving Lead Anonymization Flow (Right to Erasure)

```mermaid
sequenceDiagram
    autonumber
    actor Director as Clinic Director (Super Admin)
    participant UI as CRM Dashboard UI
    participant API as CRM Admin API
    participant DB as PostgreSQL DB
    participant History as lead_status_history
    participant Audit as audit_logs

    Director->>UI: Confirms formal patient deletion request under privacy policy
    UI->>API: POST /api/v1/crm/leads/:id/anonymize { reason: "Patient written consent withdrawal" }
    
    activate API
    API->>API: Enforce Super Admin authorization
    API->>DB: BEGIN TRANSACTION
    API->>DB: UPDATE leads SET full_name = 'REDACTED', phone = '+910000000000', email = NULL, clinical_notes_encrypted = NULL, is_anonymized = TRUE, version = version + 1 WHERE id = $1
    API->>History: INSERT INTO lead_status_history (lead_id, from_status, to_status, actor_type, reason: "PII expunged per right-to-erasure")
    API->>Audit: INSERT INTO audit_logs (action: 'lead.anonymized', target_id: $1, actor_id: user.id)
    API->>DB: COMMIT TRANSACTION
    
    API-->>UI: 200 OK { id, reference_code, is_anonymized: true }
    deactivate API
```

---

## 5. Role-Based Access Control (RBAC) Matrix (Remediated)

| Resource / Endpoint | Anonymous Visitor | Clinic Intake Coordinator | Super Admin (Director) | Leads Monitoring App (M2M) |
| :--- | :---: | :---: | :---: | :---: |
| `POST /public/leads` (Submit Inquiry) | ✅ Allowed | ✅ Allowed | ✅ Allowed | ❌ Denied |
| `POST /auth/login` & `/verify-otp` | ✅ Allowed | ✅ Allowed | ✅ Allowed | ❌ Denied (Uses M2M API Key) |
| `POST /auth/recovery-login` (Emergency) | ✅ Allowed | ❌ Denied (Director only)| ✅ Allowed | ❌ Denied |
| `GET /crm/leads` (List All Leads) | ❌ Denied | ✅ Allowed | ✅ Allowed | ❌ Denied |
| `GET /crm/leads/:id` (Full Details) | ❌ Denied | ✅ Allowed (View only) | ✅ Allowed (Full View/Edit) | ❌ Denied |
| `PATCH /crm/leads/:id` (Update Assignee)| ❌ Denied | ✅ Allowed | ✅ Allowed | ❌ Denied |
| `PATCH /crm/leads/:id/status` (Update) | ❌ Denied | ✅ Allowed | ✅ Allowed | ❌ Denied (Uses M2M endpoint) |
| `POST /crm/leads/:id/anonymize` (Erasure)| ❌ Denied | ❌ Denied | ✅ Allowed | ❌ Denied |
| `GET /crm/service-accounts` (Manage M2M)| ❌ Denied | ❌ Denied | ✅ Allowed | ❌ Denied |
| `POST /crm/service-accounts/:id/rotate` | ❌ Denied | ❌ Denied | ✅ Allowed | ❌ Denied |
| `GET /crm/audit-logs` (View Audit Trail)| ❌ Denied | ❌ Denied | ✅ Allowed | ❌ Denied |
| `GET /crm/analytics/*` (View Analytics)| ❌ Denied | ⚠️ Read Summary Only | ✅ Full Access / Sync | ❌ Denied |
| `GET /monitoring/leads` (Queue Sync) | ❌ Denied | ❌ Denied | ❌ Denied | ✅ Allowed (Scoped fields only) |
| `PATCH /monitoring/leads/:id/status` | ❌ Denied | ❌ Denied | ❌ Denied | ✅ Allowed (Canonical update) |

---

## 6. Indian SMS OTP Delivery & TRAI DLT Verification

In India, commercial SMS messages (Service Implicit / Explicit) are strictly regulated by the Telecom Regulatory Authority of India (TRAI) under the Telecom Commercial Communications Customer Preference Regulations (TCCCPR). Unregistered SMS messages face **100% carrier drop rates** on Indian networks (+91).

### Mandatory Deployment Dependencies:
1. **DLT Registration:** The clinic must register on a recognized Indian telecom DLT portal (e.g. Jio, Airtel, Vodafone Idea, or BSNL) and provide:
   - **Principal Entity (PE) ID:** Approved commercial enterprise identifier (14-digit number).
   - **Header / Sender ID:** Approved 6-character alphabetic header (e.g., `SVXCLN` or `SAVELX`).
   - **Content Template ID:** Explicitly registered OTP message template (19-digit number):
     ```text
     Your SAVELIX CRM administrative verification code is {#var#}. Valid for 5 minutes. Do not share this OTP with anyone. - SAVELIX CLINIC
     ```
2. **Provider Integration:** The backend delivery service (`OtpService`) must pass `TRAI_DLT_ENTITY_ID` and `TRAI_DLT_TEMPLATE_ID` with every SMS payload via Twilio, AWS SNS, or MSG91.
3. **Multi-Channel Fallback:** If SMS delivery fails or carrier delays exceed 30 seconds, the delivery engine automatically falls back to the **WhatsApp Business API** (utilizing an approved Meta WhatsApp template) before requiring physical offline recovery codes.
