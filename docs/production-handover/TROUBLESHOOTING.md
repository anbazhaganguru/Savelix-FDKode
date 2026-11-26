# SAVELIX SYSTEM 2.0 — Production Troubleshooting Matrix & Diagnostic Guide

This guide provides diagnostic procedures and step-by-step remediation instructions for operational issues that may arise during installation, deployment, or maintenance of **SAVELIX SYSTEM 2.0**.

---

## 1. Fast Diagnostic Triage

When an incident occurs, execute this sequence of commands on the host server:

```bash
# 1. Check systemd service status and latest logs
sudo systemctl status savelix-api --no-pager
sudo journalctl -u savelix-api -n 50 --no-pager

# 2. Test local backend health probe directly on loopback
curl -i http://127.0.0.1:4000/api/v1/public/health

# 3. Test public reverse-proxy endpoint via HTTPS
curl -i https://<domain>/api/v1/public/health

# 4. Check PostgreSQL service status and socket listening
sudo systemctl status postgresql --no-pager
sudo ss -tulpn | grep 5432
```

---

## 2. PostgreSQL & Database Connection Issues

### 2.1 Error: `password authentication failed for user "postgres"` or `"savelix_app_user"` (`28P01`)

- **Symptoms:** Backend crashes on startup or `/api/v1/auth/login` returns HTTP 500 with PostgreSQL error `28P01`.
- **Root Cause:**
  1. The password specified in `DATABASE_URL` does not match the actual PostgreSQL role password.
  2. The backend is configured to use the `postgres` superuser instead of `savelix_app_user`.
  3. `pg_hba.conf` is configured for `peer` authentication on localhost instead of `scram-sha-256` or `md5`.
- **Diagnostic Commands:**
  ```bash
  # Test connection using psql directly from the terminal
  psql "postgresql://savelix_app_user@127.0.0.1:5432/savelix_crm"
  ```
- **Remediation:**
  1. Verify the password in `backend/api/.env`.
  2. Confirm `pg_hba.conf` allows password authentication for local TCP connections:
     ```text
     # /etc/postgresql/16/main/pg_hba.conf
     host    savelix_crm     savelix_app_user     127.0.0.1/32            scram-sha-256
     ```
  3. Reload PostgreSQL: `sudo systemctl reload postgresql`.

---

### 2.2 Error: `database "savelix_crm" does not exist` (`3D000`)

- **Symptoms:** Backend fails on startup with `FATAL: database "savelix_crm" does not exist`.
- **Root Cause:** The database was not created prior to starting the application or running migrations.
- **Remediation:**
  ```bash
  sudo -u postgres psql -c "CREATE DATABASE savelix_crm OWNER savelix_app_user;"
  npm run db:migrate
  ```

---

### 2.3 Error: `The server does not support SSL connections`

- **Symptoms:** Backend log displays: `Error: The server does not support SSL connections` during connection pool initialization.
- **Root Cause:**
  1. Missing newline in `backend/api/.env` concatenated adjacent parameters into the query string (e.g. `?sslmode=disableDATABASE_POOL_MIN=1`).
  2. `DATABASE_URL` explicitly omitted `?sslmode=disable` when connecting to a local PostgreSQL instance that does not have TLS enabled.
- **Remediation:**
  1. Open `backend/api/.env` and verify that `DATABASE_URL` ends with `?sslmode=disable` and is followed immediately by a newline before the next variable.
  2. Ensure `PGSSLMODE=disable` is set if using individual PG variables.

---

### 2.4 Error: `relation "leads" does not exist` (`42P01`)

- **Symptoms:** Queries fail with `relation "..." does not exist`.
- **Root Cause:** Migrations have not been executed on the target database.
- **Remediation:**
  ```bash
  cd /var/www/savelix
  npm run db:migrate
  ```

---

## 3. CORS & Reverse Proxy Networking Issues

### 3.1 Error: `FATAL SECURITY VIOLATION: CORS_ALLOWED_ORIGINS cannot be empty in production`

- **Symptoms:** Node.js process exits immediately during `createApp()` initialization.
- **Root Cause:** In production (`NODE_ENV=production`), `CORS_ALLOWED_ORIGINS` is unset or empty. The backend intentionally halts startup to prevent accidental open access or security bypass.
- **Remediation:**
  1. Open `backend/api/.env`.
  2. Define `CORS_ALLOWED_ORIGINS` with comma-separated absolute origins:
     ```bash
     CORS_ALLOWED_ORIGINS="https://savelixclinic.com,https://crm.savelixclinic.com"
     ```
  3. Restart the service: `sudo systemctl restart savelix-api`.

---

### 3.2 Browser Error: `Blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present`

- **Symptoms:** Frontend API requests in the browser console fail with CORS errors.
- **Root Cause:**
  1. The browser's active origin (e.g. `https://savelixclinic.com`) is not included in `CORS_ALLOWED_ORIGINS`.
  2. Origin string has a trailing slash (e.g. `https://savelixclinic.com/`), which fails exact origin matching.
- **Remediation:**
  1. Ensure origin in `.env` has no trailing slash and matches the exact scheme and port:
     ```bash
     # Correct:
     CORS_ALLOWED_ORIGINS="https://savelixclinic.com"
     # Incorrect:
     # CORS_ALLOWED_ORIGINS="https://savelixclinic.com/"
     ```

---

## 4. Authentication, Session & CSRF Issues

### 4.1 Issue: User logs in successfully, but immediate subsequent requests return `401 Unauthorized` (`SESSION_MISSING`)

- **Symptoms:** Login completes, but navigating to `/crm/dashboard` immediately redirects back to the login screen.
- **Root Cause:**
  1. `COOKIE_SECURE` is set to `true`, but the application is being accessed over plain HTTP (e.g. during preliminary staging without SSL). The browser refuses to store secure cookies over unencrypted connections.
  2. Frontend domain and backend domain differ, and `COOKIE_SAME_SITE` is set to `lax` instead of `none`.
  3. `COOKIE_DOMAIN` is misconfigured.
- **Remediation:**
  1. Ensure deployment is accessed exclusively over HTTPS (`https://...`).
  2. If the frontend and backend reside on different subdomains (e.g. `app.domain.com` and `api.domain.com`), configure `COOKIE_SAME_SITE=none` and ensure `COOKIE_SECURE=true`.

---

### 4.2 Error: `403 Forbidden` (`CSRF_TOKEN_MISSING` or `CSRF_TOKEN_INVALID`)

- **Symptoms:** Mutating operations (`PATCH /leads/:id`, `POST /service-accounts`) fail with HTTP 403.
- **Root Cause:**
  1. The client request did not attach the `X-CSRF-Token` HTTP header.
  2. The server was restarted with a new `CSRF_SECRET`, invalidating existing active CSRF tokens derived under the old secret.
- **Remediation:**
  1. Verify the frontend sends `X-CSRF-Token: <token>` on all mutating requests.
  2. Instruct the staff user to log out and log in again to receive a fresh token pair.
  3. Ensure `CSRF_SECRET` in `backend/api/.env` remains static and persistent across restarts.

---

### 4.3 Error: `429 Too Many Requests` (`TOO_MANY_REQUESTS`)

- **Symptoms:** Login or public inquiry fails with HTTP 429 and `Retry-After` header.
- **Root Cause:** The rate limiter threshold was exceeded by repeated failed attempts from the same IP address.
- **Remediation:**
  1. Wait for the lockout period to elapse (e.g. 15 minutes for login, 1 hour for recovery).
  2. In an emergency, restart the backend process to flush the in-memory rate limiter table:
     ```bash
     sudo systemctl restart savelix-api
     ```

---

## 5. Cryptographic & Clinical Data Decryption Issues

### 5.1 Error: `500 Internal Server Error` (`CRYPTO_KEY_MISSING`)

- **Symptoms:** Viewing lead details fails with: `Decryption failed: Key '...' not found in key ring`.
- **Root Cause:** The lead was encrypted under a key ID that is missing from the active `ENCRYPTION_KEY_RING` environment variable.
- **Remediation:**
  1. Inspect the error log to identify the requested key identifier (`kid`).
  2. Verify that `ENCRYPTION_KEY_RING` in `backend/api/.env` contains the historical key corresponding to that `kid`.
  3. Never delete historical keys from `ENCRYPTION_KEY_RING`; always append new keys during rotation.

---

### 5.2 Error: `500 Internal Server Error` (`CRYPTO_TAMPERED`)

- **Symptoms:** Lead viewing fails with `Decryption failed: Integrity check or authentication tag mismatch`.
- **Root Cause:**
  1. The AES-256-GCM authentication tag or ciphertext stored in `leads.clinical_notes` was modified directly in the database.
  2. The encryption key buffer in `ENCRYPTION_KEY_RING` does not match the original key used during encryption.
- **Remediation:**
  1. Check `audit_logs` for any direct database manipulations.
  2. Restore the original encryption key in `backend/api/.env`.

---

## 6. Process Supervisor & Node.js Systemd Issues

### 6.1 Issue: `savelix-api.service: Main process exited, code=exited, status=1/FAILURE`

- **Symptoms:** Backend service fails to start or continuously restarts in a crash loop.
- **Diagnostic Command:**
  ```bash
  sudo journalctl -u savelix-api -n 100 --no-pager
  ```
- **Common Causes & Fixes:**
  - **Syntax Error or Missing Build:** `backend/api/dist/index.js` does not exist. Run `npm run build:api`.
  - **Port Conflict (`EADDRINUSE: address already in use :::4000`):** Another process is occupying port 4000. Run `sudo lsof -i :4000` or `sudo fuser -k 4000/tcp`.
  - **Permission Denied on `.env`:** The `www-data` user cannot read `/var/www/savelix/backend/api/.env`. Fix with `sudo chown -R www-data:www-data /var/www/savelix`.
