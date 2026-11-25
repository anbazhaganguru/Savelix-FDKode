# SAVELIX CRM Platform — REST API Contracts & Endpoint Specifications

**Document:** `docs/api-contracts.md`  
**Phase:** Phase 1 (Architecture, Data Model & API Contracts — Remediated Specification)  
**Specification Standard:** RESTful JSON API (RFC 7807 Problem Details Aligned)  
**Base Path:** `/api/v1`  
**Status:** Living Specification / Remediated for Phase 1 Gate Sign-Off  
**Last Updated:** 2026-10-28  
**Master Charter:** [`AGENTS.md`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/AGENTS.md)  
**Remediation Log:** [`docs/PHASE_1_REMEDIATION_LOG.md`](../history/PHASE_1_REMEDIATION_LOG.md)

---

## 1. Global API Conventions & Standards

### 1.1 HTTP Headers & Encodings
- **Content Type:** `application/json; charset=utf-8` on all request and response bodies.
- **Client Identification:** Public requests may pass `X-Client-Version` (e.g., `savelix-web/1.0.0`).
- **Timestamp Standard:** All timestamps in ISO 8601 UTC format (e.g., `2026-10-28T10:15:30.000Z`).

### 1.2 Persistent Idempotency Handling
State-mutating endpoints (`POST /api/v1/public/leads`, `PATCH /api/v1/crm/leads/:id/status`, `PATCH /api/v1/monitoring/leads/:id/status`) support and enforce distributed idempotency via the `Idempotency-Key` header:
- **Header:** `Idempotency-Key: <UUID>` (Client-generated v4 UUID).
- **Processing Flow:**
  1. **Cache Lookup:** Server queries `idempotency_keys` table for the provided key.
  2. **Cache Hit (Identical Request):** If the key exists and `request_hash` matches `SHA-256(path + normalized_body)`, the server replays the stored `response_status` and `response_body` with header `X-Cache-Lookup: HIT`. Zero secondary mutations are executed.
  3. **Idempotency Conflict (Payload Mismatch):** If the key exists but `request_hash` differs, the server rejects the request with HTTP `422 Unprocessable Entity` (`IDEMPOTENCY_CONFLICT`: *"Idempotency key was previously used with a different request payload"*).
  4. **Cache Miss:** The server acquires an atomic advisory lock on the key, executes the transaction, writes the resulting status and body to `idempotency_keys` with a 24-hour expiration (`expires_at`), and returns the response with `X-Cache-Lookup: MISS`.

### 1.3 Authentication & CSRF Schemes
1. **Public Ingestion (`/api/v1/public/*`):**
   - No credentials required.
   - Protected by Cloudflare Turnstile token (`cf_turnstile_token`), honeypot check, and sliding window IP rate limiting.
2. **CRM Admin Dashboard (`/api/v1/crm/*` and `/api/v1/auth/*`):**
   - Transported via secure cookie: `savelix_session=<session_token>`.
   - Cookie Attributes: `HttpOnly; Secure; SameSite=Strict; Path=/api/v1; Max-Age=28800`.
   - **CSRF Defense & Token Lifecycle:** Mutation requests (`POST`, `PATCH`, `PUT`, `DELETE`) require header `X-CSRF-Token: <token>`.
     - *Issuance:* Emitted as header `X-CSRF-Token` upon successful login (`/auth/verify-otp` or `/auth/recovery-login`).
     - *Refresh on Page Reload:* When the client reloads, `GET /api/v1/auth/me` validates the session cookie, emits a fresh `X-CSRF-Token` header, and includes `csrf_token` in the response body.
3. **Leads Monitoring Service M2M (`/api/v1/monitoring/*`):**
   - Machine-to-machine authentication via header: `X-API-Key: <client_id>.<secret>`.
   - Validated against `api_service_accounts.secret_hash` or unexpired `previous_secret_hash`.

### 1.4 Standard Error Envelope
All error responses adhere to a consistent structured schema:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "The request payload failed schema validation.",
    "details": [
      {
        "field": "phone",
        "message": "Phone number must be a valid E.164 formatted string (+91...)"
      }
    ],
    "timestamp": "2026-10-28T10:15:30.000Z",
    "request_id": "req_88f91a2e-4b67"
  }
}
```

---

## 2. Public Ingestion Endpoints

### 2.1 Public Lead Submission
Receives patient inquiries from [`AppointmentModal.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/ui/AppointmentModal.jsx) and [`Contact.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/Contact.jsx).

- **Method / Path:** `POST /api/v1/public/leads`
- **Rate Limit:** 5 requests per hour per IP.
- **CORS Allowed Origins:** `https://anbazhaganguru.github.io`, `http://localhost:5173`, approved custom domain.

#### Request Headers
```http
Content-Type: application/json
Idempotency-Key: 7b8f9e01-23a4-4b5c-6d7e-8f901a2b3c4d
```

#### Request Payload Schema
```json
{
  "full_name": "Jane Doe",
  "phone": "+919876543210",
  "email": "jane.doe@example.com",
  "service_requested": "psychiatric_care",
  "notes": "Requesting consultation for persistent anxiety and sleep disturbances.",
  "source": "modal_appointment",
  "source_page": "/services/psychiatric-care",
  "utm_source": "google",
  "utm_medium": "cpc",
  "utm_campaign": "chennai_psychiatry_2026",
  "utm_content": "hero_cta",
  "utm_term": "psychiatrist near me",
  "referrer": "https://www.google.com/",
  "cf_turnstile_token": "0.XXXXX.YYYYY",
  "hp_clinical_validation": ""
}
```

| Field Name | Type | Required | Constraints |
| :--- | :--- | :---: | :--- |
| `full_name` | string | **Yes** | Min 2, max 150 chars. Trimmed, sanitized. |
| `phone` | string | **Yes** | E.164 standard phone format (e.g. `+919876543210`). |
| `email` | string | No | Valid RFC 5322 email syntax, lowercase. Max 255 chars. |
| `service_requested` | enum | **Yes** | One of: `psychiatric_care`, `psychological_counselling`, `psychiatric_rehabilitation`, `family_counselling`, `substance_use_support`, `child_adolescent_counselling`, `inpatient_safety_monitoring`, `general_enquiry`. |
| `notes` | string | No | Max 2000 chars. Encrypted at rest via AES-256-GCM (`enc:v1:<kid>:...`). |
| `source` | enum | **Yes** | One of: `modal_appointment`, `contact_page`, `internship_enquiry`. |
| `source_page` | string | No | Path string, max 255 chars. |
| `utm_*` | string | No | Max 150 chars each. |
| `referrer` | string | No | Max 500 chars. |
| `cf_turnstile_token` | string | **Yes** | Turnstile bot verification challenge token. |
| `hp_clinical_validation` | string | No | **Honeypot field.** Must be empty. If populated, request is silently dropped. |

#### Response: 201 Created
```json
{
  "success": true,
  "data": {
    "reference_code": "SVX-2026-X89K2",
    "message": "Your consultation enquiry has been securely received by SAVELIX Clinic. Our clinical coordinator will reach out to you shortly.",
    "created_at": "2026-10-28T10:15:30.000Z"
  }
}
```

---

### 2.2 Health Check Endpoint
- **Method / Path:** `GET /api/v1/public/health`
- **Access:** Public (Monitoring / Uptime checks)

#### Response: 200 OK
```json
{
  "status": "pass",
  "version": "1.0.0",
  "database": "connected",
  "timestamp": "2026-10-28T10:15:30.000Z"
}
```

---

## 3. Two-Factor Authentication & Recovery Endpoints (CRM Admin)

### 3.1 Step 1: Admin Password Authentication & OTP Dispatch
- **Method / Path:** `POST /api/v1/auth/login`
- **Rate Limit:** 5 requests per 15 minutes per IP / email.
- **Security Rule (Active Challenge Invalidation):** Prior to creating a new challenge, the backend invalidates all existing unverified OTP challenges for this `user_id`.

#### Request Payload
```json
{
  "email": "director@savelixclinic.com",
  "password": "CorrectHorseBatteryStaple!2026"
}
```

#### Response: 200 OK (OTP Dispatched)
```json
{
  "success": true,
  "data": {
    "challenge_token": "chg_9a8b7c6d5e4f3a2b1c0d",
    "message": "Credentials verified. A 6-digit OTP has been dispatched to registered management phone ending in •••• 3210.",
    "phone_hint": "••••••3210",
    "expires_in_seconds": 300,
    "resend_available_in_seconds": 60
  }
}
```

---

### 3.2 Step 2: OTP Verification & Session Establishment
- **Method / Path:** `POST /api/v1/auth/verify-otp`
- **Rate Limit:** 3 attempts per challenge.

#### Request Payload
```json
{
  "challenge_token": "chg_9a8b7c6d5e4f3a2b1c0d",
  "otp": "849201"
}
```

#### Response: 200 OK
**Response Headers:**
```http
Set-Cookie: savelix_session=s_e9a18f4c...; Path=/api/v1; HttpOnly; Secure; SameSite=Strict; Max-Age=28800
X-CSRF-Token: csrf_b7e61a...
```

**Response Body:**
```json
{
  "success": true,
  "data": {
    "user": {
      "id": "7b8f9e01-23a4-4b5c-6d7e-8f901a2b3c4d",
      "full_name": "Dr. Savelix Director",
      "email": "director@savelixclinic.com",
      "role": "super_admin"
    },
    "csrf_token": "csrf_b7e61a...",
    "session_expires_at": "2026-10-28T18:15:30.000Z"
  }
}
```

---

### 3.3 Emergency Break-Glass Account Recovery
Allows administrative access when the management phone is lost, damaged, or carrier SMS/WhatsApp services are completely unavailable.

- **Method / Path:** `POST /api/v1/auth/recovery-login`
- **Rate Limit:** 3 attempts per hour per IP / email.
- **Audit Logging:** Emits high-priority audit record: `action: 'auth.recovery_login.success'`, triggering an automated notification email to the clinic director.

#### Request Payload
```json
{
  "email": "director@savelixclinic.com",
  "password": "CorrectHorseBatteryStaple!2026",
  "recovery_code": "A9K2-87BX-4M"
}
```

#### Response: 200 OK
**Response Headers:**
```http
Set-Cookie: savelix_session=s_e9a18f4c...; Path=/api/v1; HttpOnly; Secure; SameSite=Strict; Max-Age=28800
X-CSRF-Token: csrf_b7e61a...
```
**Response Body:**
```json
{
  "success": true,
  "data": {
    "user": {
      "id": "7b8f9e01-23a4-4b5c-6d7e-8f901a2b3c4d",
      "full_name": "Dr. Savelix Director",
      "email": "director@savelixclinic.com",
      "role": "super_admin"
    },
    "csrf_token": "csrf_b7e61a...",
    "notice": "EMERGENCY ACCESS GRANTED. Recovery code consumed. 4 valid recovery codes remaining in safe.",
    "remaining_recovery_codes": 4,
    "session_expires_at": "2026-10-28T18:15:30.000Z"
  }
}
```

#### Error Responses
- `401 Unauthorized`: Invalid credentials or code already consumed.
- `423 Locked`: Too many failed attempts; endpoint locked for 60 minutes.

---

### 3.4 Resend OTP
- **Method / Path:** `POST /api/v1/auth/resend-otp`

#### Request Payload
```json
{
  "challenge_token": "chg_9a8b7c6d5e4f3a2b1c0d"
}
```

---

### 3.5 Logout
- **Method / Path:** `POST /api/v1/auth/logout`
- **Headers:** `Cookie: savelix_session=...`, `X-CSRF-Token: ...`

#### Response: 200 OK
**Response Headers:**
```http
Set-Cookie: savelix_session=; Path=/api/v1; HttpOnly; Secure; SameSite=Strict; Max-Age=0
```

---

### 3.6 Current User Profile & CSRF Token Rehydration (`/auth/me`)
Used on application boot and page refresh to rehydrate user identity and fetch a valid CSRF token.

- **Method / Path:** `GET /api/v1/auth/me`
- **Headers:** `Cookie: savelix_session=...`

#### Response: 200 OK
**Response Headers:**
```http
X-CSRF-Token: csrf_fresh_token_8829...
```
**Response Body:**
```json
{
  "success": true,
  "data": {
    "user": {
      "id": "7b8f9e01-23a4-4b5c-6d7e-8f901a2b3c4d",
      "full_name": "Dr. Savelix Director",
      "email": "director@savelixclinic.com",
      "role": "super_admin",
      "phone_e164": "+91••••••3210"
    },
    "csrf_token": "csrf_fresh_token_8829..."
  }
}
```

---

## 4. CRM Administrative Lead Management Endpoints

### 4.1 List Leads (Search, Filter, Paginate)
- **Method / Path:** `GET /api/v1/crm/leads`
- **Access:** Authenticated Admin / Clinical Coordinator
- **Query Parameters:** `status`, `source`, `service`, `search`, `page`, `limit`, `sort`.

---

### 4.2 Get Lead Details & Decrypted Clinical Notes
- **Method / Path:** `GET /api/v1/crm/leads/:id`
- **Access:** Authenticated Admin / Clinical Coordinator (Audited Action)

#### Response: 200 OK
```json
{
  "success": true,
  "data": {
    "id": "1e2f3a4b-5c6d-7e8f-9a0b-1c2d3e4f5a6b",
    "reference_code": "SVX-2026-X89K2",
    "full_name": "Jane Doe",
    "phone": "+919876543210",
    "email": "jane.doe@example.com",
    "service_requested": "psychiatric_care",
    "clinical_notes": "Requesting consultation for persistent anxiety and sleep disturbances.",
    "canonical_status": "new",
    "source": "modal_appointment",
    "source_page": "/services/psychiatric-care",
    "is_anonymized": false,
    "assigned_to": null,
    "version": 1,
    "created_at": "2026-10-28T10:15:30.000Z",
    "updated_at": "2026-10-28T10:15:30.000Z"
  }
}
```

---

### 4.3 Update General Lead Details (Strictly Non-Status Fields)
Updates non-status lead metadata such as staff assignment. Status changes through this endpoint are strictly forbidden.

- **Method / Path:** `PATCH /api/v1/crm/leads/:id`
- **Access:** Authenticated Admin / Clinical Coordinator
- **Headers:** `Cookie: savelix_session=...`, `X-CSRF-Token: ...`

#### Request Payload Schema
```json
{
  "version": 1,
  "assigned_to_user_id": "7b8f9e01-23a4-4b5c-6d7e-8f901a2b3c4d"
}
```

| Field Name | Type | Required | Constraints |
| :--- | :--- | :---: | :--- |
| `version` | integer | **Yes** | Known version for optimistic locking. |
| `assigned_to_user_id` | UUID / null | No | Must reference active user, or null to unassign. |
| `status` / `canonical_status` | any | **FORBIDDEN** | **Must NOT be present.** If supplied, rejected with HTTP 422. |

#### Error Response: 422 Unprocessable Entity (Status Mutation Attempted)
```json
{
  "success": false,
  "error": {
    "code": "STATUS_MUTATION_DISALLOWED",
    "message": "Lead status cannot be modified via this endpoint. All status transitions must be executed via PATCH /api/v1/crm/leads/:id/status to enforce state machine validation and audit history recording."
  }
}
```

---

### 4.4 Update Canonical Lead Status (State Machine Enforcement)
- **Method / Path:** `PATCH /api/v1/crm/leads/:id/status`
- **Access:** Authenticated Admin / Clinical Coordinator

#### Request Payload
```json
{
  "status": "contacted",
  "version": 1,
  "reason": "Coordinator contacted patient via telephone. Initial assessment scheduled."
}
```

---

### 4.5 Privacy-Preserving Lead Anonymization (Right to Erasure)
Executes the data expungement protocol for patients exercising privacy erasure rights under data protection laws.

- **Method / Path:** `POST /api/v1/crm/leads/:id/anonymize`
- **Access:** `super_admin` only
- **Headers:** `Cookie: savelix_session=...`, `X-CSRF-Token: ...`

#### Request Payload
```json
{
  "reason": "Patient submitted formal written deletion request under privacy policy"
}
```

#### Response: 200 OK
```json
{
  "success": true,
  "data": {
    "id": "1e2f3a4b-5c6d-7e8f-9a0b-1c2d3e4f5a6b",
    "reference_code": "SVX-2026-X89K2",
    "is_anonymized": true,
    "message": "Patient personal identifying information (PII) and clinical notes permanently expunged. Status history retained for audit compliance.",
    "updated_at": "2026-10-28T11:00:00.000Z"
  }
}
```

---

## 5. Leads Monitoring Machine-to-Machine (M2M) API & Admin Management

### 5.1 Service Account Management (Super Admin Only)

#### 5.1.1 List Service Accounts
- **Method / Path:** `GET /api/v1/crm/service-accounts`
- **Access:** `super_admin` only

#### 5.1.2 Provision Service Account
- **Method / Path:** `POST /api/v1/crm/service-accounts`
- **Payload:** `{ "service_name": "leads_monitoring_prod", "rate_limit_per_minute": 120 }`
- **Response: 201 Created:** Returns `{ client_id: "...", api_key: "svx_sec_..." }` (Key displayed ONCE).

#### 5.1.3 Rotate Service Account Credentials (Zero-Downtime Grace Period)
Rotates the secret key while keeping the previous key valid for a 48-hour grace window to prevent breaking production monitoring:
- **Method / Path:** `POST /api/v1/crm/service-accounts/:id/rotate`
- **Access:** `super_admin` only
- **Payload:** `{ "grace_period_hours": 48 }`
- **Response: 200 OK:** Returns new `api_key` and `previous_key_expires_at: "2026-10-30T11:00:00.000Z"`.

#### 5.1.4 Revoke Service Account
- **Method / Path:** `DELETE /api/v1/crm/service-accounts/:id`
- **Access:** `super_admin` only (Sets `is_active = FALSE` immediately).

---

### 5.2 Monitoring Service Operational Endpoints (M2M Authentication)

#### 5.2.1 Fetch Active Triage Queue
- **Method / Path:** `GET /api/v1/monitoring/leads`
- **Authentication:** `X-API-Key: <client_id>.<secret>`
- **Response:** Strips internal attribution and clinical notes.

#### 5.2.2 Update Lead Status from Monitoring Application
- **Method / Path:** `PATCH /api/v1/monitoring/leads/:id/status`
- **Authentication:** `X-API-Key: <client_id>.<secret>`
- **Headers:** `Idempotency-Key: <UUID>`

#### Request Payload
```json
{
  "status": "contacted",
  "version": 1,
  "reason": "Monitoring coordinator initiated triage call",
  "external_agent_id": "agent_42"
}
```

---

## 6. Separate Analytics Endpoints (CRM Views)

### 6.1 Get Analytics Overview
- **Method / Path:** `GET /api/v1/crm/analytics/overview`
- **Response:** Partitioned strictly by source (`ga4`, `google_ads`, `meta_ads`, `meta_organic`, `youtube`), reporting period, and `dimensions_hash`. Unconfigured integrations return `NOT_CONFIGURED` with `metrics: null`.

---

## 7. Audit Log Inspection Endpoints (Super Admin Only)

### 7.1 Query Security & Action Audit Logs
- **Method / Path:** `GET /api/v1/crm/audit-logs`
- **Access:** `super_admin` only
