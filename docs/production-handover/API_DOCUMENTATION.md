# SAVELIX SYSTEM 2.0 — Production API Documentation & Endpoint Catalog

This document provides the authoritative REST API specification for **SAVELIX SYSTEM 2.0**. It documents all public, authentication, staff CRM, external monitoring, and multi-channel analytics endpoints, including authentication schemes, headers, request bodies, response envelopes, and error codes.

---

## 1. Architectural Overview & API Conventions

### 1.1 Base URLs
- **Production Public API Base:** `https://<domain>/api/v1` (or dedicated subpath/subdomain configured by the infrastructure team)
- **Local Development Base:** `http://localhost:4000/api/v1`

### 1.2 Content Negotiation & Media Types
- All request bodies containing payloads must send: `Content-Type: application/json`
- All responses return: `Content-Type: application/json; charset=utf-8`
- Maximum allowed JSON payload size: `100 KB` (enforced at reverse proxy and Express middleware)

### 1.3 Uniform Response Formats

#### Standard Success Envelope
```json
{
  "success": true,
  "data": { ... }
}
```

#### Standard Error Envelope
```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE_STRING",
    "message": "Human-readable explanation of error.",
    "details": {}
  }
}
```

### 1.4 Authentication Schemes

| Scheme | Target Endpoints | Mechanism | Required Headers / Cookies |
| :--- | :--- | :--- | :--- |
| **Public Lead Submission** | `/api/v1/public/leads` | Cloudflare Turnstile CAPTCHA validation | `turnstile_token` in body |
| **Staff CRM Session** | `/api/v1/crm/*`, `/api/v1/auth/*` | Cryptographically signed session cookie (`savelix_session`) + Double-Submit CSRF | Cookie: `savelix_session=<token>`<br>Header (for mutations): `X-CSRF-Token: <token>` |
| **M2M Monitoring** | `/api/v1/monitoring/*` | Machine-to-Machine API Bearer Token | `Authorization: Bearer <api_secret_key>` |
| **Health Probes** | `/api/v1/public/health` | Unauthenticated public liveness probe | None |

---

## 2. Public Endpoints (`/api/v1/public`)

### 2.1 Health Probe
Checks application server liveness and PostgreSQL database connectivity.

- **Method / Path:** `GET /api/v1/public/health`
- **Auth:** None (Public)
- **Rate Limit:** Unthrottled
- **Responses:**
  - `200 OK` (Healthy):
    ```json
    {
      "status": "pass",
      "version": "1.0.0",
      "database": "connected",
      "timestamp": "2026-11-25T10:00:00.000Z"
    }
    ```
  - `503 Service Unavailable` (Database unreachable):
    ```json
    {
      "status": "fail",
      "version": "1.0.0",
      "database": "disconnected",
      "timestamp": "2026-11-25T10:00:00.000Z"
    }
    ```

---

### 2.2 Public Lead Submission
Ingests consultation requests from the public clinic website. Implements bot protection (Turnstile), duplicate suppression, sliding-window rate limiting, and optional idempotency.

- **Method / Path:** `POST /api/v1/public/leads`
- **Auth:** Public with Turnstile token
- **Headers:**
  - `Content-Type: application/json`
  - `Idempotency-Key: <uuid>` *(Optional, recommended)*
- **Rate Limit:** 10 requests / hour per client IP (validation errors are forgiven and do not consume quota)
- **Request Body (`PublicLeadSubmissionSchema`):**
  ```json
  {
    "full_name": "Aarav Sharma",
    "phone": "+91 98765 43210",
    "email": "aarav.sharma@example.com",
    "preferred_service": "pediatric_speech",
    "custom_service": null,
    "message": "Inquiring about consultation for 4-year-old child.",
    "turnstile_token": "0.X.abc12345...",
    "utm_source": "google",
    "utm_medium": "cpc",
    "utm_campaign": "speech_therapy_chennai",
    "utm_term": "speech clinic",
    "utm_content": "ad_variant_a"
  }
  ```
- **Responses:**
  - `201 Created` (New lead created):
    ```json
    {
      "success": true,
      "reference_code": "SVX-2611-A1B2",
      "message": "Thank you for reaching out. A clinical coordinator will contact you shortly."
    }
    ```
  - `200 OK` (Existing lead duplicate identified within 24h or replayed via Idempotency-Key):
    - Header returned: `X-Idempotency-Replay: true` (if idempotent replay)
    ```json
    {
      "success": true,
      "reference_code": "SVX-2611-A1B2",
      "message": "We have received your previous submission. Our team is reviewing it."
    }
    ```
  - `400 Bad Request` (`VALIDATION_ERROR` or `CAPTCHA_FAILED`):
    ```json
    {
      "success": false,
      "error": {
        "code": "VALIDATION_ERROR",
        "message": "Invalid submission data",
        "details": { "phone": ["Invalid phone number format"] }
      }
    }
    ```
  - `429 Too Many Requests` (`TOO_MANY_REQUESTS`):
    ```json
    {
      "success": false,
      "error": {
        "code": "TOO_MANY_REQUESTS",
        "message": "Too many consultation inquiries submitted from this IP address. Please try again in an hour."
      }
    }
    ```

---

## 3. Authentication & Session Endpoints (`/api/v1/auth`)

### 3.1 Step 1: Staff Login (Password Verification)
Verifies email and Argon2id password hash. Upon success, generates a transient challenge token and dispatches a 6-digit OTP to the user's verified staff email.

- **Method / Path:** `POST /api/v1/auth/login`
- **Rate Limit:** 5 attempts / 15 minutes per IP + Email combination
- **Request Body:**
  ```json
  {
    "email": "doctor@savelixclinic.com",
    "password": "CorrectHorseBatteryStaple123!"
  }
  ```
- **Response (`200 OK`):**
  ```json
  {
    "success": true,
    "data": {
      "challenge_token": "ct_9f8e7d6c5b4a3...",
      "email_hint": "d***r@savelixclinic.com",
      "expires_in_seconds": 600,
      "resend_available_in_seconds": 60
    }
  }
  ```

---

### 3.2 Step 2: OTP Verification & Session Establishment
Validates the 6-digit OTP against the active challenge token. Issues the `savelix_session` HttpOnly cookie and returns a session-bound CSRF token.

- **Method / Path:** `POST /api/v1/auth/verify-otp`
- **Rate Limit:** 10 attempts / 15 minutes per IP + Challenge Token
- **Request Body:**
  ```json
  {
    "challenge_token": "ct_9f8e7d6c5b4a3...",
    "otp": "492817"
  }
  ```
- **Response (`200 OK`):**
  - **Set-Cookie:** `savelix_session=<hex_token>; Path=/api/v1; HttpOnly; SameSite=Lax; Secure; Max-Age=28800`
  - **Header:** `X-CSRF-Token: csrf_<hmac_sha256_hash>`
  ```json
  {
    "success": true,
    "data": {
      "user": {
        "id": "c1f7a0b3-82d4-4f01-9f2b-7c4e5a9b1c2d",
        "full_name": "Dr. Sarah Mitchell",
        "email": "doctor@savelixclinic.com",
        "role": "clinical_coordinator"
      },
      "csrf_token": "csrf_e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      "session_expires_at": "2026-11-25T18:00:00.000Z"
    }
  }
  ```

---

### 3.3 Resend Login OTP
Dispatches a fresh OTP if the previous code expired or was not delivered.

- **Method / Path:** `POST /api/v1/auth/resend-otp`
- **Rate Limit:** 5 requests / 15 minutes
- **Request Body:**
  ```json
  {
    "challenge_token": "ct_9f8e7d6c5b4a3..."
  }
  ```
- **Response (`200 OK`):**
  ```json
  {
    "success": true,
    "data": {
      "challenge_token": "ct_new_token...",
      "message": "A fresh 6-digit OTP has been dispatched to registered email address d***r@savelixclinic.com.",
      "email_hint": "d***r@savelixclinic.com",
      "expires_in_seconds": 600,
      "resend_available_in_seconds": 60
    }
  }
  ```

---

### 3.4 Break-Glass Recovery Login
Permits emergency administrator access using pre-generated offline recovery codes (e.g. if email SMTP gateway is down).

- **Method / Path:** `POST /api/v1/auth/recovery-login`
- **Rate Limit:** 3 attempts / 1 hour
- **Request Body:**
  ```json
  {
    "email": "admin@savelixclinic.com",
    "password": "Password123!",
    "recovery_code": "ABCD-EFGH-12"
  }
  ```
- **Response (`200 OK`):** Establishes session and returns user object and CSRF token identical to Section 3.2.

---

### 3.5 Staff Logout
Revokes the current session record in PostgreSQL and clears the authentication cookie.

- **Method / Path:** `POST /api/v1/auth/logout`
- **Auth:** Authenticated Session Cookie + `X-CSRF-Token`
- **Response (`200 OK`):**
  - **Set-Cookie:** `savelix_session=; Path=/api/v1; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
  ```json
  {
    "success": true,
    "message": "Logged out successfully"
  }
  ```

---

### 3.6 Session Introspection (`/me`)
Returns the identity and role of the currently authenticated user.

- **Method / Path:** `GET /api/v1/auth/me`
- **Auth:** Authenticated Session Cookie
- **Response (`200 OK`):**
  ```json
  {
    "success": true,
    "data": {
      "user": {
        "id": "c1f7a0b3-82d4-4f01-9f2b-7c4e5a9b1c2d",
        "full_name": "Dr. Sarah Mitchell",
        "email": "doctor@savelixclinic.com",
        "role": "clinical_coordinator"
      }
    }
  }
  ```

---

### 3.7 Session Management
- `GET /api/v1/auth/sessions`: Lists all active browser sessions for the logged-in staff member.
- `DELETE /api/v1/auth/sessions/:id`: Revokes a specific remote session by UUID (CSRF enforced).

---

### 3.8 Password Modification (In-App)
- `POST /api/v1/auth/change-password/request-otp`: Sends verification OTP to staff email.
- `POST /api/v1/auth/change-password`: Verifies current password, OTP, and sets new Argon2id password hash (CSRF enforced).

---

### 3.9 Forgot Password Recovery (Unauthenticated)
- `POST /api/v1/auth/forgot-password/request-otp`: Initiates password reset for staff email.
- `POST /api/v1/auth/forgot-password/verify-otp`: Validates reset OTP.
- `POST /api/v1/auth/forgot-password/reset`: Completes password update using reset token.

---

## 4. CRM Core Endpoints (`/api/v1/crm`)

All CRM endpoints require an active staff session cookie. Mutating requests (`POST`, `PATCH`, `DELETE`) require the `X-CSRF-Token` header.

### 4.1 Dashboard KPI Metrics (Consolidated Single-Query)
Fetches aggregated funnel counts, conversion ratios, and status distribution in a single optimized database query.

- **Method / Path:** `GET /api/v1/crm/dashboard/metrics`
- **Auth:** Authenticated Staff (`clinical_coordinator`, `admin`, `super_admin`)
- **Response (`200 OK`):**
  ```json
  {
    "success": true,
    "data": {
      "total_leads": 128,
      "unreviewed_count": 14,
      "in_progress_count": 32,
      "scheduled_count": 45,
      "completed_count": 25,
      "archived_count": 12,
      "conversion_rate_percent": 19.5,
      "avg_triage_time_hours": 3.2,
      "leads_by_service": [
        { "service": "pediatric_speech", "count": 64 },
        { "service": "adult_neuro", "count": 42 },
        { "service": "voice_therapy", "count": 22 }
      ],
      "leads_by_source": [
        { "source": "website", "count": 82 },
        { "source": "meta", "count": 31 },
        { "source": "youtube", "count": 15 }
      ]
    }
  }
  ```

---

### 4.2 Lead Listing (Paginated with Filters)
Retrieves a filtered, paginated list of leads. Excludes encrypted clinical notes for listing efficiency.

- **Method / Path:** `GET /api/v1/crm/leads`
- **Auth:** Authenticated Staff
- **Query Parameters:**
  - `status`: Filter by status (`new`, `contacted`, `in_triage`, `consultation_scheduled`, `completed`, `cancelled`, `archived`)
  - `source`: Filter by attribution (`website`, `meta`, `youtube`, `phone`, `referral`)
  - `service`: Filter by clinical service offering
  - `search`: Search across full name, email, phone, reference code
  - `page`: Page index (default: `1`)
  - `limit`: Items per page (default: `20`, max: `100`)
  - `sort`: Sort parameter (e.g. `created_at:desc`, `created_at:asc`)
- **Response (`200 OK`):**
  ```json
  {
    "success": true,
    "data": {
      "leads": [
        {
          "id": "e4b2d1c0-7f3e-4b2a-8c1d-9e0f1a2b3c4d",
          "reference_code": "SVX-2611-A1B2",
          "full_name": "Aarav Sharma",
          "phone": "+91 98765 43210",
          "email": "aarav.sharma@example.com",
          "status": "new",
          "preferred_service": "pediatric_speech",
          "custom_service": null,
          "source": "website",
          "priority": "medium",
          "assigned_to": null,
          "created_at": "2026-11-25T08:30:00.000Z",
          "updated_at": "2026-11-25T08:30:00.000Z",
          "version": 1
        }
      ],
      "pagination": {
        "total": 128,
        "page": 1,
        "limit": 20,
        "total_pages": 7
      }
    }
  }
  ```

---

### 4.3 Lead Details & Clinical PHI Decryption
Fetches complete patient details, automatically decrypting the AES-256-GCM clinical notes. Every retrieval writes an audit log record.

- **Method / Path:** `GET /api/v1/crm/leads/:id`
- **Auth:** Authenticated Staff
- **Response (`200 OK`):**
  ```json
  {
    "success": true,
    "data": {
      "id": "e4b2d1c0-7f3e-4b2a-8c1d-9e0f1a2b3c4d",
      "reference_code": "SVX-2611-A1B2",
      "full_name": "Aarav Sharma",
      "phone": "+91 98765 43210",
      "email": "aarav.sharma@example.com",
      "status": "new",
      "preferred_service": "pediatric_speech",
      "custom_service": null,
      "message": "Inquiring about consultation for 4-year-old child.",
      "clinical_notes": "Patient previously underwent mild articulation screening in preschool.",
      "priority": "medium",
      "assigned_to": null,
      "follow_up_scheduled_at": null,
      "created_at": "2026-11-25T08:30:00.000Z",
      "updated_at": "2026-11-25T08:30:00.000Z",
      "version": 1
    }
  }
  ```

---

### 4.4 Lead Status Mutation (State Machine Enforced)
Transitions a lead to a new status. Enforces valid state machine transitions, optimistic concurrency via `version`, and audit logging.

- **Method / Path:** `PATCH /api/v1/crm/leads/:id/status`
- **Auth:** Authenticated Staff + `X-CSRF-Token`
- **Request Body (`UpdateLeadStatusSchema`):**
  ```json
  {
    "status": "contacted",
    "version": 1,
    "reason": "Initial telephone triage call completed with parent."
  }
  ```
- **Responses:**
  - `200 OK`: Returns updated lead record with incremented version (`version: 2`).
  - `409 Conflict`: Version mismatch (concurrent modification detected).

---

### 4.5 Lead Details & Clinical Notes Update
Updates clinical notes (re-encrypting under active AES-256-GCM key), priority, and follow-up appointment date.

- **Method / Path:** `PATCH /api/v1/crm/leads/:id`
- **Auth:** Authenticated Staff + `X-CSRF-Token`
- **Request Body (`UpdateLeadDetailsSchema`):**
  ```json
  {
    "clinical_notes": "Child displays phonological simplification patterns. Scheduled for formal assessment.",
    "priority": "high",
    "follow_up_scheduled_at": "2026-12-01T10:00:00.000Z",
    "version": 2
  }
  ```
- **Response (`200 OK`):** Updated lead details.

---

### 4.6 Patient Anonymization (Right to Erasure / GDPR / HIPAA)
Permanently redacts patient identifying information (`full_name`, `email`, `phone`, `clinical_notes`, `ip_address`, `user_agent`), replacing them with cryptographic hashes or tombstone values.

- **Method / Path:** `POST /api/v1/crm/leads/:id/anonymize`
- **Auth:** Super Admin Only (`requireRole('super_admin')`) + `X-CSRF-Token`
- **Response (`200 OK`):**
  ```json
  {
    "success": true,
    "message": "Lead data successfully anonymized according to clinical compliance policies."
  }
  ```

---

### 4.7 Security Audit Logs
Provides immutable read-only inspection of staff actions, logins, status mutations, and patient record access.

- **Method / Path:** `GET /api/v1/crm/audit-logs`
- **Auth:** Authenticated Staff
- **Query Parameters:** `page`, `limit`, `user_id`, `lead_id`, `action`, `from_date`, `to_date`
- **Response (`200 OK`):** Paginated audit events.

---

### 4.8 M2M Service Account Management (Super Admin Only)
- `GET /api/v1/crm/service-accounts`: List active and rotated M2M API accounts.
- `POST /api/v1/crm/service-accounts`: Generate a new machine account with custom scopes (`leads:read`, `leads:status_write`).
- `POST /api/v1/crm/service-accounts/:id/rotate`: Rotate secret key with configurable dual-secret grace period (default: 48h).
- `DELETE /api/v1/crm/service-accounts/:id`: Immediately revoke an API account.

---

## 5. Analytics Endpoints (`/api/v1/crm/analytics`)

### 5.1 Website Consultation Funnel Metrics
- **Method / Path:** `GET /api/v1/crm/analytics/website?startDate=2026-11-01&endDate=2026-11-25`
- **Auth:** Authenticated Staff
- **Response (`200 OK`):** Total inquiries, unique sessions, bounce rate, top UTM campaigns, device distribution.

### 5.2 Unified Multi-Channel Overview
- **Method / Path:** `GET /api/v1/crm/analytics/overview`
- **Auth:** Authenticated Staff
- **Response (`200 OK`):** Aggregated metrics across Meta, YouTube, and First-Party Website channels, including synchronization health.

### 5.3 OAuth Integration URLs & Callbacks
- `GET /api/v1/crm/analytics/oauth/:platform/url`: Generates authorization URL for `'meta'` or `'google'`.
- `GET /api/v1/crm/analytics/oauth/:platform/callback`: Captures OAuth redirect and stores encrypted access tokens.
- `POST /api/v1/crm/analytics/:sourceType/sync`: Manually initiates metric synchronization (CSRF enforced).
- `POST /api/v1/crm/analytics/:sourceType/disconnect`: Revokes stored tokens and terminates integration (CSRF enforced).

---

## 6. External Monitoring Endpoints (`/api/v1/monitoring`)

Designed for machine-to-machine integrations, medical monitoring bots, or external triage software.

### 6.1 Triage Queue Extraction
Fetches leads requiring clinical triage. Automatically sanitizes and omits sensitive PHI and marketing attribution.

- **Method / Path:** `GET /api/v1/monitoring/leads`
- **Auth:** Bearer Token with scope `leads:read`
- **Header:** `Authorization: Bearer <service_account_api_key>`
- **Response (`200 OK`):**
  ```json
  {
    "success": true,
    "data": {
      "leads": [
        {
          "id": "e4b2d1c0-7f3e-4b2a-8c1d-9e0f1a2b3c4d",
          "reference_code": "SVX-2611-A1B2",
          "status": "new",
          "preferred_service": "pediatric_speech",
          "priority": "medium",
          "version": 1,
          "created_at": "2026-11-25T08:30:00.000Z"
        }
      ]
    }
  }
  ```

---

### 6.2 External Status Transition
Allows external monitoring tools to advance a lead's workflow status. Supports idempotency keys to safely retry without duplicate side-effects.

- **Method / Path:** `PATCH /api/v1/monitoring/leads/:id/status`
- **Auth:** Bearer Token with scope `leads:status_write`
- **Headers:**
  - `Authorization: Bearer <service_account_api_key>`
  - `Idempotency-Key: <unique_uuid>` *(Optional, recommended)*
- **Request Body (`MonitoringStatusUpdateSchema`):**
  ```json
  {
    "status": "in_triage",
    "version": 1,
    "reason": "Automated triage bot queued case for speech pathologist review.",
    "external_agent_id": "bot_agent_v2"
  }
  ```
- **Responses:**
  - `200 OK`: Lead status updated.
  - `409 Conflict`: Lead version outdated.

---

## 7. Comprehensive Error Code Catalog

| Error Code | HTTP Status | Description | Recommended Client Action |
| :--- | :---: | :--- | :--- |
| `VALIDATION_ERROR` | `400` | Input schema validation failed via Zod. | Inspect `details` object in error body and correct invalid fields. |
| `CAPTCHA_FAILED` | `400` | Cloudflare Turnstile token invalid or expired. | Refresh CAPTCHA widget and obtain new token. |
| `UNAUTHORIZED` | `401` | Missing or invalid authentication credentials. | Prompt user to log in or provide valid API key. |
| `SESSION_MISSING` | `401` | No `savelix_session` cookie supplied. | Redirect to `/crm/login`. |
| `SESSION_EXPIRED` | `401` | Session token expired in database or revoked. | Clear client session storage and redirect to login. |
| `INVALID_CREDENTIALS`| `401` | Email or password incorrect. | Verify credentials. |
| `OTP_INVALID` | `401` | Submitted OTP is incorrect. | Re-enter OTP code. |
| `OTP_EXPIRED` | `401` | Submitted OTP exceeded its 10-minute validity. | Click "Resend Code" to issue a fresh OTP. |
| `FORBIDDEN_ROLE` | `403` | User does not possess the required RBAC role. | Check user permissions; operation requires higher privilege (e.g. Super Admin). |
| `CSRF_TOKEN_MISSING`| `403` | Mutating request lacks `X-CSRF-Token` header. | Obtain CSRF token from login response and attach to request. |
| `CSRF_TOKEN_INVALID`| `403` | CSRF token does not match active session token. | Refresh CSRF token by calling `/api/v1/auth/me`. |
| `NOT_FOUND` | `404` | Requested lead, user, or endpoint does not exist.| Verify UUID or endpoint path. |
| `CONFLICT` | `409` | Concurrent edit collision (`version` mismatch). | Fetch latest lead state, re-apply changes, and submit with updated version. |
| `INVALID_STATE_TRANSITION` | `422` | Requested status transition violates state machine. | Follow permitted state transition pathways (e.g. Cannot jump from `archived` to `in_triage`). |
| `TOO_MANY_REQUESTS`| `429` | Sliding-window rate limit exceeded. | Observe `Retry-After` header before retrying. |
| `DATABASE_ERROR` | `500` | PostgreSQL query execution failure. | Check backend application logs and database connectivity. |
| `CRYPTO_ERROR` | `500` | Envelope malformed or encryption key missing. | Verify `ENCRYPTION_KEY_RING` and `ACTIVE_ENCRYPTION_KEY_ID` in `.env`. |
| `CRYPTO_TAMPERED` | `500` | AES-256-GCM authentication tag verification failed.| Data corruption or wrong decryption key; inspect audit logs. |
