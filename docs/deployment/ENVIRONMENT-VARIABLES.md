# SAVELIX CRM Platform — Master Environment Variables Reference

**Document Version:** 1.0.0  
**Target Release:** Phase 4C Portability & Deployment Baseline  
**Governing Standard:** `AGENTS.md` (Security by Design, Least Privilege, Secret Isolation)

---

## 1. Overview & Security Rules

All configuration in the SAVELIX CRM Platform is strictly governed by environment variables validated at startup by an explicit server-side Zod schema in [`services/api/src/config/env.ts`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/services/api/src/config/env.ts).

### Core Security Rules
1. **Never Commit Secrets:** Real passwords, private keys, database credentials, or API tokens must never be committed to Git. Only `.env.example` templates with safe placeholders are tracked.
2. **Fail Fast on Invalid Config:** The backend server and migration runner will terminate immediately on startup if any required environment variable is missing or violates format constraints.
3. **No Frontend Exposure of Backend Secrets:** Never prefix backend secrets with `VITE_`. Frontend environment variables are bundled directly into public client JavaScript and are public by definition.
4. **Production Invariants:**
   - `ALLOW_LOCAL_CONSOLE_OTP` **must be `false`** when `NODE_ENV=production`.
   - `COOKIE_SECURE` **must be `true`** when `NODE_ENV=production`.
   - Default development secrets (`development_*`) are **strictly prohibited** in production.

---

## 2. Complete Environment Variables Master Matrix

| Variable Name | Required | Default (Dev) | Type / Format | Description & Purpose |
| :--- | :---: | :---: | :---: | :--- |
| `NODE_ENV` | Optional | `development` | `enum('development', 'test', 'production')` | Application execution environment mode. |
| `PORT` | Optional | `4000` | `integer` (1–65535) | TCP port for the Central Express API server. |
| `API_BASE_URL` | Optional | `http://localhost:4000` | `URL` | Public base URL of the Central API server. |
| `API_VERSION` | Optional | `v1` | `string` | API version prefix (endpoints mounted at `/api/v1`). |
| `DATABASE_URL` | Optional | *(Local test cluster)* | `PostgreSQL connection string` | Authoritative PostgreSQL connection string. |
| `DATABASE_POOL_MIN` | Optional | `1` | `integer` ($\ge 0$) | Minimum number of idle connections maintained in pool. |
| `DATABASE_POOL_MAX` | Optional | `10` | `integer` ($\ge 1$) | Maximum number of concurrent connections in pool. |
| `CORS_ALLOWED_ORIGINS` | Optional | *(Local dev origins)* | `comma-separated URLs` | Whitelisted origins permitted to perform cross-origin requests. |
| `SESSION_SECRET` | **Mandatory in Prod** | *(Dev placeholder)* | `string` ($\ge 32$ chars) | 256-bit cryptographically random secret for HMAC session signing. |
| `CSRF_SECRET` | **Mandatory in Prod** | *(Dev placeholder)* | `string` ($\ge 32$ chars) | 256-bit cryptographically random secret for HMAC CSRF protection. |
| `SESSION_MAX_AGE_SECONDS` | Optional | `28800` (8 hours) | `integer` (seconds) | Authenticated admin session lifetime before mandatory re-login. |
| `COOKIE_SECURE` | Optional | `false` (Dev) / `true` (Prod) | `boolean` (`true` / `false`) | Enforces `Secure` flag on cookies (requires HTTPS in production). |
| `COOKIE_SAME_SITE` | Optional | `strict` | `enum('strict', 'lax', 'none')` | `SameSite` cookie attribute protecting against cross-site leakage. |
| `OTP_EXPIRY_SECONDS` | Optional | `300` (5 minutes) | `integer` (seconds) | Validity window for 6-digit OTP challenges. |
| `OTP_RESEND_COOLDOWN_SECONDS` | Optional | `60` (1 minute) | `integer` (seconds) | Minimum throttling cooldown before requesting another OTP. |
| `OTP_MAX_ATTEMPTS` | Optional | `3` | `integer` | Maximum failed attempts allowed before an OTP challenge is invalidated. |
| `ALLOW_LOCAL_CONSOLE_OTP` | Optional | `true` (Dev) / `false` (Prod) | `boolean` (`true` / `false`) | When `true`, logs generated OTPs to terminal stdout. Prohibited in prod. |
| `OTP_PROVIDER` | Optional | `console` | `enum('console', 'twilio', 'aws_sns', 'msg91')` | Delivery driver for two-factor authentication and password reset OTPs. |
| `TRAI_DLT_ENTITY_ID` | Optional (Prod) | *None* | `string` (14 digits) | Registered Principal Entity ID under TRAI Indian telecom regulations. |
| `TRAI_DLT_HEADER_ID` | Optional (Prod) | *None* | `string` (6 characters) | Registered Header / Sender ID approved on Indian telecom DLT portal. |
| `TRAI_DLT_TEMPLATE_ID` | Optional (Prod) | *None* | `string` (19 digits) | Approved DLT Content Template ID for transactional OTP dispatch. |
| `ACTIVE_ENCRYPTION_KEY_ID` | Optional | `kid_2026_v1` | `string` | Identifier of active encryption key within `ENCRYPTION_KEY_RING`. |
| `ENCRYPTION_KEY_RING` | Optional | *(Dev key ring)* | `JSON string` | JSON mapping of key IDs to 64-character (32-byte) hex AES-256 keys. |
| `RATE_LIMIT_WINDOW_MS` | Optional | `3600000` (1 hour) | `integer` (milliseconds) | Sliding window timeframe for public lead ingestion abuse limits. |
| `RATE_LIMIT_MAX_PUBLIC_SUBMISSIONS`| Optional | `5` | `integer` | Maximum public form submissions permitted per IP per window. |
| `TURNSTILE_SECRET_KEY` | **Mandatory in Prod** | `dev_turnstile_dummy_secret` | `string` | Cloudflare Turnstile secret key for server-side CAPTCHA verification. |
| `TURNSTILE_ALLOWED_HOSTNAMES` | Optional | Extracted from `CORS_ALLOWED_ORIGINS` | `comma-separated hostnames` | Allowed hostnames in Cloudflare Siteverify response. Wildcards strictly forbidden. |
| `TURNSTILE_EXPECTED_ACTION` | Optional | `public_lead` | `string` | Expected action identifier in Turnstile verification payload. |
| `VITE_API_BASE_URL` | Optional | `/api/v1` | `string` | Relative or absolute API base URL for CRM UI requests. |

---

## 3. Detailed Variable Specifications

### 3.1 Server & Network

#### `NODE_ENV`
- **Values:** `development` | `test` | `production`
- **Default:** `development`
- **Behavior:** In `production`, runtime strictly enforces HTTPS cookies, non-default secrets, and forbids console OTP output.

#### `PORT`
- **Values:** Any available TCP port (e.g., `4000`)
- **Default:** `4000`
- **Behavior:** Port on which Express HTTP server listens.

#### `CORS_ALLOWED_ORIGINS`
- **Format:** Comma-separated absolute URLs without trailing slashes.
- **Example (Local):** `http://localhost:5174,http://localhost:5173`
- **Example (Production):** `https://crm.savelixclinic.com,https://savelixclinic.com`

---

### 3.2 Database (`DATABASE_URL`)

- **Format:** `postgresql://[user]:[password]@[host]:[port]/[database]?sslmode=[mode]`
- **Local Development Default:** `postgresql://postgres:postgres@localhost:5432/savelix_crm?sslmode=disable`
- **Production Standard:** `postgresql://savelix_app:SECURE_VAULT_PW@pg-cluster.internal:5432/savelix_crm?sslmode=require`
- **Security Notes:**
  - Password must be URL-encoded if it contains special characters (`@`, `:`, `/`, `?`, `#`).
  - Production databases must enforce TLS (`sslmode=require` or `sslmode=verify-full`).

---

### 3.3 Authentication & Session Security

#### `SESSION_SECRET`
- **Requirement:** Cryptographically secure 256-bit string (minimum 32 characters).
- **Generation Command:**
  ```bash
  node -e "console.log(crypto.randomBytes(32).toString('hex'))"
  ```
- **Purpose:** Signs session identifiers to prevent client-side cookie forgery.

#### `CSRF_SECRET`
- **Requirement:** Cryptographically secure 256-bit string (minimum 32 characters).
- **Generation Command:**
  ```bash
  node -e "console.log(crypto.randomBytes(32).toString('hex'))"
  ```
- **Purpose:** Used for HMAC derivation of per-session anti-CSRF tokens.

#### `COOKIE_SECURE`
- **Values:** `true` | `false`
- **Local Dev:** `false` (allows plain HTTP on `localhost`)
- **Production:** `true` (enforces `Secure` flag on browser cookies over HTTPS)

---

### 3.4 Cryptography & Field-Level Encryption

#### `ACTIVE_ENCRYPTION_KEY_ID` & `ENCRYPTION_KEY_RING`
- **Purpose:** Performs authenticated AES-256-GCM encryption on sensitive patient clinical notes.
- **Format of Key Ring:** Must be a valid JSON dictionary where each key is a key ID (e.g. `kid_2026_v1`) and the value is a **64-character hexadecimal string** (representing a 32-byte / 256-bit key).
- **Generation of AES-256 Key:**
  ```bash
  node -e "console.log(crypto.randomBytes(32).toString('hex'))"
  ```
- **Example:**
  ```env
  ACTIVE_ENCRYPTION_KEY_ID=kid_2026_v1
  ENCRYPTION_KEY_RING={"kid_2026_v1":"a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90"}
  ```

---

### 3.5 Two-Factor Authentication & SMS Delivery

#### `ALLOW_LOCAL_CONSOLE_OTP`
- **Values:** `true` | `false`
- **Local Development:** `true` — Prints OTP challenges directly to terminal stdout for zero-friction testing.
- **Production:** `false` — Strictly enforced. The server will refuse to start if set to `true` in `production`.

#### `OTP_PROVIDER`
- **Values:** `console` | `twilio` | `aws_sns` | `msg91`
- **Local Dev:** `console`
- **Production Telecom Compliance:** When dispatching to Indian phone numbers (`+91`), SMS gateways require DLT registration under TRAI regulations (`TRAI_DLT_ENTITY_ID`, `TRAI_DLT_HEADER_ID`, `TRAI_DLT_TEMPLATE_ID`).

---

### 3.6 Bot Protection & CAPTCHA Verification (Cloudflare Turnstile)

SAVELIX uses Cloudflare Turnstile to protect public lead generation endpoints against automated bot attacks without intrusive user puzzles. The configuration is split between backend verification and frontend presentation:

#### `TURNSTILE_SECRET_KEY` (Backend API — Private Secret Key)
- **Scope:** Central API (`services/api`)
- **Required:** **Mandatory in Production**
- **Default (Dev):** `dev_turnstile_dummy_secret` (Startup strictly aborts in `production` if this default is detected)
- **Format:** `0x4AAAAAA...` (Secret key issued in Cloudflare Turnstile dashboard)
- **Behavior:** The API contacts Cloudflare's server-to-server verification endpoint (`https://challenges.cloudflare.com/turnstile/v0/siteverify`) with a 5000ms timeout. It passes the secret key, visitor's client IP, and submitted challenge token. Single-use replay protection is enforced both via Cloudflare and in-memory.

#### `TURNSTILE_ALLOWED_HOSTNAMES` (Backend API — Response Domain Validation)
- **Scope:** Central API (`services/api`)
- **Required:** Optional (defaults to hostnames derived from `CORS_ALLOWED_ORIGINS`)
- **Format:** Comma-separated domain names or origin URLs (e.g. `savelixclinic.com, www.savelixclinic.com`)
- **Behavior:** The API inspects the `hostname` field returned in Cloudflare's `siteverify` JSON response. If the returned hostname does not match an approved hostname, verification fails closed with HTTP 400 `INVALID_CAPTCHA` (`Domain unauthorized`).
- **Security Rule:** Wildcards (`*` or `*.domain.com`) are **strictly prohibited** and rejected at startup with a fatal configuration error.

#### `TURNSTILE_EXPECTED_ACTION` (Backend API — Response Action Binding)
- **Scope:** Central API (`services/api`)
- **Required:** Optional
- **Default:** `public_lead`
- **Format:** `string`
- **Behavior:** Binds Turnstile tokens to the specific form action (`action: 'public_lead'`) rendered by the frontend widget. The API verifies that `siteverify` returns `action === 'public_lead'`, preventing cross-action token substitution attacks.

#### `VITE_TURNSTILE_SITE_KEY` / `VITE_CF_TURNSTILE_SITE_KEY` (Public Website — Public Site Key)
- **Scope:** Public Website Client (`Savelix-FDKode`)
- **Required:** **Mandatory in Production Builds**
- **Format:** `0x4AAAAAA...` (Public site key issued in Cloudflare Turnstile dashboard)
- **Behavior:** Rendered into visitor forms (Appointment modal and Contact page). Produces an ephemeral single-use challenge token that is submitted with the lead payload. In local development (`import.meta.env.DEV`), if left unset, a Dev Mode simulation button is provided for testing.
- **Supported Aliases:** Both `VITE_TURNSTILE_SITE_KEY` and `VITE_CF_TURNSTILE_SITE_KEY` are supported interchangeably.

---

## 4. Frontend Environment Variables (`apps/crm`)

The CRM dashboard uses Vite with proxy configuration.
- In development, Vite automatically proxies all requests from `/api` to `http://localhost:4000`.
- **`VITE_API_BASE_URL`**: Defaults to `/api/v1`.
- **STRICT PROHIBITION:** Do **NOT** place session secrets, database passwords, or private encryption keys in `apps/crm/.env` or any `VITE_*` variable. Anything prefixed with `VITE_` is compiled directly into browser client assets.

