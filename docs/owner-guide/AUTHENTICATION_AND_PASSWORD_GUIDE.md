# SAVELIX CRM Platform — Authentication, Session & Password Lifecycle Guide

**Document Path:** `docs/owner-guide/AUTHENTICATION_AND_PASSWORD_GUIDE.md`  
**Classification:** Security Architecture, Identity Verification & Access Control  
**Author:** Senior System Architect & Application Security Auditor  
**Date:** 2026-10-30  
**Compliance Standard:** OWASP ASVS v4.0 (Authentication & Session Management)  

---

## 1. Executive Status of Authentication Implementation

Per the owner's explicit mandate, the authentication subsystem was recently updated and audited through direct code inspection and live integration tests:

| Authentication Flow | Requested Specification | Implementation Status | Verification Evidence |
| :--- | :--- | :--- | :--- |
| **Normal Login** | Username/Email + Password only. **No OTP challenge.** Returns session cookie & redirects to dashboard. | **COMPLETE & VERIFIED** | `POST /api/v1/auth/login` returns HTTP 200, sets `savelix_session`, returns `X-CSRF-Token`, passes 14 integration tests in [`auth.test.ts`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/services/api/tests/integration/auth.test.ts). |
| **Password Change** | Authenticated user requires **Current Password + New Password + Confirm Password + 6-digit OTP**. | **COMPLETE & VERIFIED** | Implemented via `POST /api/v1/auth/change-password/request-otp` and `POST /api/v1/auth/change-password`. Revokes other sessions; passes automated tests. |
| **Forgot Password** | Unauthenticated user requires **Registered Email + OTP verification** before resetting password. | **COMPLETE & VERIFIED** | Implemented via `POST /api/v1/auth/forgot-password/request-otp` and `POST /api/v1/auth/forgot-password/reset`. Revokes all sessions; anti-enumeration protected. |

---

## 2. Password Security & Argon2id Hashing

Passwords are never stored in plaintext or reversible encryption. They are processed using **Argon2id**, the gold standard recommended by OWASP and NIST for password storage.

### Argon2id Configuration Parameters
Implemented in [`services/api/src/crypto/password.ts`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/services/api/src/crypto/password.ts):
- **Algorithm Type:** Argon2id (hybrid defense against side-channel and GPU/ASIC brute-force attacks)
- **Memory Cost (`m`):** 65,536 KiB (64 MiB RAM per hash calculation)
- **Time Cost (`t`):** 3 iterations
- **Parallelism (`p`):** 4 concurrent threads
- **Salt:** 16 cryptographically secure random bytes generated via `crypto.randomBytes(16)`
- **Storage Location:** Database table `users`, column `password_hash` (`VARCHAR(255)`)
- **Hash String Format:** `$argon2id$v=19$m=65536,t=3,p=4$<salt_base64>$<hash_base64>`

---

## 3. Detailed Authentication Flows

### 3.1 Normal Login Flow (Step-by-Step)

```
User (Browser)               CRM Frontend (Vite)          Backend API (Express)        PostgreSQL (DB)
     │                                │                            │                         │
     ├─── 1. Submits Email & Pass ────►                            │                         │
     │    (director@savelixclinic.com)│                            │                         │
     │                                ├── 2. POST /auth/login ─────►                         │
     │                                │      { email, password }   │                         │
     │                                │                            ├── 3. SELECT user ───────►
     │                                │                            │      WHERE email = $1   │
     │                                │                            ◄── 4. Returns user row ──┘
     │                                │                            │
     │                                │                            ├── 5. verifyPassword()
     │                                │                            │      (Argon2id compare)
     │                                │                            │
     │                                │                            ├── 6. Reset failed_attempts = 0
     │                                │                            ├── 7. INSERT user_sessions
     │                                │                            ├── 8. INSERT audit_logs
     │                                │                            │
     │                                ◄── 9. HTTP 200 OK ──────────┘
     │                                │      Set-Cookie: savelix_session
     │                                │      Header: X-CSRF-Token
     │                                │      Data: { user, csrf_token }
     ◄── 10. Redirect to Dashboard ───┘
```

1. User enters Email and Password at `http://localhost:5174/login`.
2. Frontend dispatches `POST /api/v1/auth/login`.
3. Backend checks account existence and `locked_until` timestamp.
4. Backend verifies submitted password against `users.password_hash` via `argon2.verify()`.
5. On success:
   - Resets `failed_login_attempts = 0` and `locked_until = NULL`.
   - Generates high-entropy 32-byte cryptographic session token.
   - Computes SHA-256 session hash and stores in `user_sessions`.
   - Issues `savelix_session` HttpOnly cookie.
   - Generates in-memory cryptographic CSRF token tied to the session.
   - Records `auth.login.success` in `audit_logs`.
6. Frontend receives user identity, sets in-memory CSRF token, and redirects immediately to `/`.

---

### 3.2 Authenticated Password Change Flow (Mandatory OTP)

1. Authenticated user navigates to **Settings** (`/settings`) and clicks **"Request Verification OTP"**.
2. Frontend dispatches `POST /api/v1/auth/change-password/request-otp` with session cookie and `X-CSRF-Token`.
3. Backend:
   - Validates active session and CSRF signature.
   - Looks up registered management phone (`user.phone_e164`).
   - Generates 6-digit numeric OTP and 24-byte challenge token (`chg_...`).
   - Stores SHA-256 hashes in `otp_challenges` (expires in 300 seconds).
   - Dispatches OTP via `OtpDeliveryService`.
   - Returns `{ challenge_token, phone_hint: "••••••3210", expires_in_seconds: 300 }`.
4. User enters Current Password, New Password (min. 12 chars), Confirm New Password, and 6-digit OTP.
5. Frontend dispatches `POST /api/v1/auth/change-password` with `{ current_password, new_password, challenge_token, otp }`.
6. Backend:
   - Verifies `current_password` via Argon2id. Rejects with HTTP 401 if incorrect.
   - Asserts `new_password !== current_password`. Rejects with HTTP 400 if identical.
   - Verifies OTP challenge atomically (burns OTP; marks `is_verified = TRUE`).
   - Hashes `new_password` with Argon2id and updates `users.password_hash`.
   - **Session Invalidation:** Invalidates all *other* sessions for this user:
     `UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1 AND session_token_hash != $2`.
   - The user's *current* browser session remains valid.
   - Dispatches a security notification alert and records `auth.password_changed` in `audit_logs`.

---

### 3.3 Forgot Password Flow (Unauthenticated Recovery + Mandatory OTP)

1. User clicks **"Forgot Password?"** on the login screen, navigating to `/forgot-password`.
2. User enters registered email and clicks **"Dispatch Verification Code"**.
3. Frontend dispatches `POST /api/v1/auth/forgot-password/request-otp` with `{ email }`.
4. Backend:
   - Rate limited by `recoveryRateLimiter` (5 requests / 15 minutes per IP).
   - Looks up user. If user does *not* exist or is inactive, returns a dummy challenge token to eliminate user enumeration.
   - If user exists: generates 6-digit OTP, inserts into `otp_challenges`, dispatches to registered phone, and returns `{ challenge_token, phone_hint: "••••••3210" }`.
5. User enters 6-digit OTP, New Password, and Confirm Password.
6. Frontend dispatches `POST /api/v1/auth/forgot-password/reset` with `{ challenge_token, otp, new_password }`.
7. Backend:
   - Validates OTP against `otp_challenges`.
   - Hashes `new_password` with Argon2id.
   - Updates `users.password_hash`, resets `failed_login_attempts = 0`, and clears `locked_until = NULL`.
   - **Invalidates ALL existing sessions:**
     `UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1`.
   - Records `auth.password_reset.success` in `audit_logs`.
8. Frontend displays success confirmation and redirects to `/login`.

---

## 4. Session Cookie Architecture & CSRF Defenses

| Attribute | Value / Configuration | Security Purpose |
| :--- | :--- | :--- |
| **Cookie Name** | `savelix_session` | Holds high-entropy 32-byte opaque session identifier. |
| **Path** | `/api/v1` | Cookie is sent only to API endpoints; never exposed to third-party assets. |
| **HttpOnly** | `true` | Prevents Cross-Site Scripting (XSS) scripts from reading the session token. |
| **SameSite** | `Lax` (configurable to `Strict`) | Mitigates Cross-Site Request Forgery (CSRF) on cross-origin requests. |
| **Secure** | `false` in development; `true` in production | Ensures cookies are transmitted strictly over TLS/HTTPS in deployed environments. |
| **Max-Age** | 28,800 seconds (8 hours) | Maximum absolute session lifetime. |
| **Revocation Flag** | `user_sessions.is_revoked = TRUE` | Instant server-side revocation on logout, password change, or reset. |
| **CSRF Defense** | Cryptographic HMAC Token (`X-CSRF-Token`) | Mandatory for all state-changing mutations (`POST`, `PATCH`, `PUT`, `DELETE`). |

---

## 5. Account Lockout & Brute-Force Defenses

To defend against automated credential stuffing and brute-force attacks:
- **Lockout Threshold:** 5 consecutive failed login attempts.
- **Lockout Duration:** 15 minutes (`locked_until = NOW() + INTERVAL '15 minutes'`).
- **HTTP Response:** HTTP 423 Locked (`code: "ACCOUNT_LOCKED"`).
- **IP Rate Limiting:** Enforced at Express middleware layer (`loginRateLimiter`: max 5 requests per 15 minutes per IP).
- **Anti-Enumeration:** Generic error messages (`"Invalid email or password."`) prevent attackers from confirming whether an email exists.

---

## 6. Emergency Break-Glass Recovery Codes

When cellular telecom gateways fail or an administrator cannot access SMS/WhatsApp OTP:
- **Total Provisioned Codes:** 5 codes per administrator (provisioned via `seed_test_admin.ts`).
- **Format:** 12 alphanumeric characters (`A9K2-87BX-4M`).
- **Storage:** SHA-256 hashed in `user_recovery_codes.code_hash`. Plaintext is never stored.
- **Single-Use Burn:** Once entered via `POST /api/v1/auth/recovery-login`, the record is immediately marked `is_used = TRUE` with `used_at = NOW()`. Re-use is strictly rejected.
- **Audit Alarm:** Triggers high-priority `auth.recovery_login.success` audit event noting remaining code count.

