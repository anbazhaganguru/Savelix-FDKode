# SAVELIX SYSTEM 2.0 — Production Environment Variable Inventory

**Target Audience:** DevOps Engineers, System Administrators, Security Officers
**Governing Standard:** `backend/api/src/config/env.ts`, `vite.config.js`

---

## 1. Overview & Security Rules

All configuration parameters in SAVELIX SYSTEM 2.0 are managed strictly via environment variables conforming to 12-Factor App design.

### Mandatory Operational Security Rules
1. **Never Commit Secrets:** Real passwords, session secrets, API tokens, and private encryption keys must never be committed to Git.
2. **File Isolation:** Production secrets are loaded from `backend/api/.env` on the host server. This path is strictly gitignored.
3. **Frontend Invariant:** Variables prefixed with `VITE_` are embedded into static JavaScript bundles at build time. Never place database passwords, session secrets, or private keys into `VITE_` variables.

---

## 2. Complete Backend Environment Variable Inventory (`backend/api/.env`)

| Variable Name | Required in Prod? | Type | Default Value | Security Risk | Description & Production Value Guidance |
| :--- | :---: | :---: | :--- | :---: | :--- |
| `NODE_ENV` | **YES** | Enum | `development` | Low | Set strictly to `production`. Enforces HTTPS cookies, enables error masking, and disables dev endpoints. |
| `PORT` | Optional | Number | `4000` | Low | TCP port Express API listens on. Keep `4000` (reverse-proxied by Nginx). |
| `API_BASE_URL` | **YES** | URL | `http://localhost:4000` | Low | Canonical public API URL (e.g. `https://api.yourdomain.com`). |
| `API_VERSION` | Optional | String | `v1` | Low | API route prefix (default: `v1`). |
| `DATABASE_URL` | **YES** | URI | None (Hardcoded dev fallback) | **CRITICAL** | PostgreSQL connection URI. Format: `postgresql://user:pass@127.0.0.1:5432/savelix_crm?sslmode=disable`. |
| `DATABASE_POOL_MIN` | Optional | Number | `1` | Low | Minimum idle connections retained in `pg.Pool`. Recommended: `2`. |
| `DATABASE_POOL_MAX` | Optional | Number | `10` | Medium | Maximum concurrent connections in `pg.Pool`. Recommended: `10`–`20`. |
| `DATABASE_CONNECTION_TIMEOUT_MS` | Optional | Number | `5000` | Low | Milliseconds before client checkout aborts if pool is exhausted. |
| `DATABASE_STATEMENT_TIMEOUT_MS` | Optional | Number | `10000` | Low | Milliseconds before slow SQL queries abort automatically. |
| `DATABASE_POOL_IDLE_TIMEOUT_MS` | Optional | Number | `30000` | Low | Milliseconds before idle clients are disconnected from PostgreSQL. |
| `CORS_ALLOWED_ORIGINS` | **YES** | String | None | **HIGH** | Comma-separated allowed web origins. Example: `https://yourdomain.com,https://crm.yourdomain.com`. Wildcards forbidden. |
| `SESSION_SECRET` | **YES** | String | None | **CRITICAL** | Minimum 32-character high-entropy secret for Argon2 session signing. Generate via CSPRNG. |
| `CSRF_SECRET` | **YES** | String | None | **CRITICAL** | Minimum 32-character cryptographically random secret for double-submit cookie tokens. |
| `SESSION_MAX_AGE_SECONDS` | Optional | Number | `28800` | Medium | Inactivity session duration in seconds (28800 = 8 hours). |
| `COOKIE_SECURE` | **YES** | Boolean | `false` | **HIGH** | Set strictly to `true` in production to enforce HTTPS-only cookies. |
| `COOKIE_SAME_SITE` | Optional | Enum | `strict` | Medium | Cookie SameSite policy (`strict`, `lax`, or `none`). Set `strict` when on same domain; `none` if cross-domain. |
| `ALLOW_LOCAL_CONSOLE_OTP` | **YES** | Boolean | `true` | **CRITICAL** | **MUST BE `false` IN PRODUCTION.** Hardcoded Zod invariant crashes API if `true` in production. |
| `OTP_PROVIDER` | **YES** | Enum | `console` | Medium | SMS delivery provider: `msg91`, `twilio`, or `aws_sns`. |
| `OTP_EXPIRY_SECONDS` | Optional | Number | `300` | Low | OTP validity duration (default: 300 seconds = 5 minutes). |
| `OTP_RESEND_COOLDOWN_SECONDS` | Optional | Number | `60` | Low | Cooldown between OTP resend requests (default: 60 seconds). |
| `OTP_MAX_ATTEMPTS` | Optional | Number | `3` | Low | Maximum failed OTP attempts before challenge is burned. |
| `ACTIVE_ENCRYPTION_KEY_ID` | **YES** | String | `kid_2026_v1` | **HIGH** | Key identifier used for encrypting new clinical notes. |
| `ENCRYPTION_KEY_RING` | **YES** | JSON | None | **CRITICAL** | JSON dictionary mapping key IDs to 256-bit (64 hex character) AES keys. |
| `RATE_LIMIT_WINDOW_MS` | Optional | Number | `3600000` | Low | Window for public lead rate limiting (default: 1 hour). |
| `RATE_LIMIT_MAX_PUBLIC_SUBMISSIONS` | Optional | Number | `5` | Medium | Max inquiries per IP per hour (default: 5). |
| `TRUST_PROXY` | **YES** | String | `loopback` | **HIGH** | Express trust-proxy setting. Set to `loopback` when behind local Nginx. |
| `TURNSTILE_SECRET_KEY` | **YES** | String | None | **HIGH** | Cloudflare Turnstile private server secret key. |
| `SMTP_HOST` | Optional | String | None | Low | Outgoing SMTP server hostname for password reset emails. |
| `SMTP_PORT` | Optional | Number | `587` | Low | SMTP port (587 for STARTTLS, 465 for TLS). |
| `SMTP_SECURE` | Optional | Boolean | `false` | Low | Whether SMTP connection uses implicit TLS (port 465). |
| `SMTP_USER` | Optional | String | None | Medium | SMTP authentication username. |
| `SMTP_PASSWORD` | Optional | String | None | **HIGH** | SMTP authentication password or app password. |
| `SMTP_FROM_EMAIL` | Optional | String | None | Low | Sender email address (e.g. `noreply@yourdomain.com`). |

---

## 3. Frontend Environment Variable Inventory (Build-Time)

| Variable Name | Required in Prod? | Type | Default Value | Description |
| :--- | :---: | :---: | :--- | :--- |
| `VITE_API_BASE_URL` | **YES** | URL | None | Mandatory public HTTPS endpoint where browser dispatches API calls (e.g. `https://api.yourdomain.com/api/v1` or `/api/v1`). |
| `VITE_TURNSTILE_SITE_KEY` | **YES** | String | None | Cloudflare Turnstile public site key for anti-bot widget. |
| `VITE_BASE_PATH` | Optional | Path | `/` | Base URL path for static asset hosting (e.g. `/` for root custom domain). |

---

## 4. Production Secrets Generation Runbook

The server administrator should generate production-grade 256-bit random secrets using the Node.js native crypto module:

```bash
# 1. Generate SESSION_SECRET (64 hex characters)
node -e "console.log(crypto.randomBytes(32).toString('hex'))"

# 2. Generate CSRF_SECRET (64 hex characters)
node -e "console.log(crypto.randomBytes(32).toString('hex'))"

# 3. Generate AES-256-GCM Encryption Key (64 hex characters)
node -e "console.log(crypto.randomBytes(32).toString('hex'))"
```

### Production `.env` Template (`backend/api/.env`)
```env
NODE_ENV=production
PORT=4000
API_BASE_URL=https://api.yourdomain.com
API_VERSION=v1

DATABASE_URL=postgresql://savelix_app_user:GeneratedSecurePassword123!@127.0.0.1:5432/savelix_crm?sslmode=disable
DATABASE_POOL_MIN=2
DATABASE_POOL_MAX=15

CORS_ALLOWED_ORIGINS=https://yourdomain.com,https://crm.yourdomain.com

SESSION_SECRET=paste_generated_64_hex_session_secret_here
CSRF_SECRET=paste_generated_64_hex_csrf_secret_here
SESSION_MAX_AGE_SECONDS=28800
COOKIE_SECURE=true
COOKIE_SAME_SITE=strict

ALLOW_LOCAL_CONSOLE_OTP=false
OTP_PROVIDER=msg91
OTP_EXPIRY_SECONDS=300
OTP_RESEND_COOLDOWN_SECONDS=60
OTP_MAX_ATTEMPTS=3

ACTIVE_ENCRYPTION_KEY_ID=kid_2026_v1
ENCRYPTION_KEY_RING={"kid_2026_v1":"paste_generated_64_hex_aes_key_here"}

RATE_LIMIT_WINDOW_MS=3600000
RATE_LIMIT_MAX_PUBLIC_SUBMISSIONS=5
TRUST_PROXY=loopback
TURNSTILE_SECRET_KEY=0x4AAAAAA...your_cloudflare_secret

SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=alerts@yourdomain.com
SMTP_PASSWORD=your_smtp_app_password
SMTP_FROM_EMAIL=SAVELIX Security <alerts@yourdomain.com>
```
