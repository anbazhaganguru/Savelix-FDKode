# SAVELIX Healthcare CRM — Production Handover & Deployment Guide

**Canonical Master Reference:** AGENTS.md | Master Charter  
**Version:** 2.0.0 (Production Release)  
**Classification:** Confidential — SAVELIX Clinic Internal Operations  

---

## 1. System Overview & Architecture

SAVELIX Healthcare CRM is a HIPAA/DISHA-aligned clinical intake and triage platform consisting of two strictly independent repositories:

```
SAVELIX SYSTEM/
├── Savelix-FDKode/              (Public Website: Vite + React SPA)
│   ├── src/services/attributionTracker.js  (UTM & referrer capture via sessionStorage)
│   └── src/services/leadSubmission.js      (Direct API dispatch to /api/v1/public/leads)
└── SAVELIX-CRM-PLATFORM/        (Private Operations Platform)
    ├── apps/crm/                (Admin Dashboard: Vite + React SPA)
    ├── backend/api/             (Central REST API: Node.js + Express + TypeScript)
    ├── packages/shared-types/   (Shared Zod schemas and TypeScript interfaces)
    └── docs/                    (Technical specifications and runbooks)
```

### Core Invariants
1. **Single Source of Truth:** There is exactly one canonical PostgreSQL database (`savelix_crm`). No frontend connects directly to database infrastructure.
2. **Encrypted Protected Health Information (PHI):** All patient clinical notes are encrypted using AES-256-GCM envelope encryption prior to persistence.
3. **Mandatory Patient Contact Verification:** Phone numbers are strictly required and formatted to E.164 (`+91...`). Duplicate active leads are rejected (HTTP 409 `DUPLICATE_LEAD`).
4. **Append-Only Auditing:** Every authentication attempt, patient lead read, triage mutation, and session change is recorded immutably in `audit_logs`.

---

## 2. PostgreSQL 17 Database Provisioning

### Step 2.1: Initialize Database
```sql
-- Connect as postgres superuser
CREATE DATABASE savelix_crm WITH ENCODING = 'UTF8';
\c savelix_crm;

-- Ensure necessary extensions exist
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
```

### Step 2.2: Least-Privilege Database Roles
In production, do not run application services as the `postgres` superuser. Create dedicated least-privilege roles:

```sql
-- Application runtime user (DML only, no DDL drops)
CREATE ROLE savelix_app WITH LOGIN PASSWORD 'GENERATE_STRONG_RANDOM_PASSWORD';
GRANT CONNECT ON DATABASE savelix_crm TO savelix_app;
GRANT USAGE ON SCHEMA public TO savelix_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO savelix_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO savelix_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO savelix_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO savelix_app;

-- Migration executor user (DDL schema management)
CREATE ROLE savelix_migrator WITH LOGIN PASSWORD 'GENERATE_MIGRATION_PASSWORD';
GRANT ALL PRIVILEGES ON DATABASE savelix_crm TO savelix_migrator;
GRANT ALL ON SCHEMA public TO savelix_migrator;
```

---

## 3. Database Migration Sequence

Migrations are located in `database/migrations/` and must be applied in exact ascending order:

| Step | Migration File | Description | Rollback Script |
|---|---|---|---|
| **001** | `001_initial_schema.sql` | Core tables: `users`, `user_sessions`, `leads`, `lead_status_history`, `idempotency_keys`, `audit_logs`, `analytics_sources` | `001_initial_schema.down.sql` |
| **002** | `002_custom_service_and_duplicate_prevention.sql` | Adds `custom_service_description`, creates unique partial indexes for duplicate prevention | `002_custom_service_and_duplicate_prevention.down.sql` |

### Execution Command:
```bash
# Using PostgreSQL CLI psql
psql -U savelix_migrator -d savelix_crm -f database/migrations/001_initial_schema.sql
psql -U savelix_migrator -d savelix_crm -f database/migrations/002_custom_service_and_duplicate_prevention.sql

# Or using the built-in migration runner
npm run db:migrate
```

---

## 4. Production Environment Variables Reference

Create a secure `.env` file inside `backend/api/` with the following configuration:

```ini
# ==============================================================================
# SAVELIX Central API — Production Environment Configuration
# ==============================================================================
NODE_ENV=production
PORT=4000
API_BASE_URL=https://crm.savelixclinic.com/api/v1
API_VERSION=v1

# Production PostgreSQL Database Connection (SSL Required)
DATABASE_URL=postgresql://savelix_app:STRONG_PASSWORD@db.savelixclinic.internal:5432/savelix_crm?sslmode=require
DATABASE_POOL_MIN=2
DATABASE_POOL_MAX=20

# CORS Allowed Origins (Strict HTTPS domains, no wildcards)
CORS_ALLOWED_ORIGINS=https://savelixclinic.com,https://www.savelixclinic.com,https://crm.savelixclinic.com

# Cryptographic Secrets (Must be 32+ bytes random hex)
# Generate via: node -e "console.log(crypto.randomBytes(32).toString('hex'))"
SESSION_SECRET=GENERATE_64_CHAR_HEX_SESSION_SECRET
CSRF_SECRET=GENERATE_64_CHAR_HEX_CSRF_SECRET
SESSION_MAX_AGE_SECONDS=28800
COOKIE_SECURE=true
COOKIE_SAME_SITE=strict

# Two-Factor Authentication (OTP)
OTP_EXPIRY_SECONDS=300
OTP_RESEND_COOLDOWN_SECONDS=60
OTP_MAX_ATTEMPTS=3
ALLOW_LOCAL_CONSOLE_OTP=false
OTP_PROVIDER=twilio

# Twilio SMS Telecommunications Provider
TWILIO_ACCOUNT_SID=ACXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
TWILIO_AUTH_TOKEN=YYYYYYYYYYYYYYYYYYYYYYYYYYYYYYYY
TWILIO_PHONE_NUMBER=+1234567890

# Patient Clinical Notes Encryption (AES-256-GCM Envelope Format)
ACTIVE_ENCRYPTION_KEY_ID=kid_prod_2026_v1
ENCRYPTION_KEY_RING={"kid_prod_2026_v1":"GENERATE_64_CHAR_HEX_ENCRYPTION_KEY"}

# Public Ingestion Anti-Abuse & Rate Limiting
# Production: 5 submissions per hour per IP (strict spam defense)
RATE_LIMIT_WINDOW_MS=3600000
RATE_LIMIT_MAX_PUBLIC_SUBMISSIONS=5

# Reverse Proxy Trust (Set to match your load balancer hops)
TRUST_PROXY=1
```

---

## 5. Reverse Proxy & TLS Configuration (Nginx Example)

```nginx
# Nginx Reverse Proxy Configuration for SAVELIX CRM
server {
    listen 443 ssl http2;
    server_name crm.savelixclinic.com;

    ssl_certificate /etc/letsencrypt/live/crm.savelixclinic.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/crm.savelixclinic.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;

    # Security Headers
    add_header X-Frame-Options "DENY" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none';" always;

    # Backend API Proxy
    location /api/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 100k;
    }

    # Frontend Static SPA Assets
    location / {
        root /var/www/savelix-crm/apps/crm/dist;
        index index.html;
        try_files $uri $uri/ /index.html;
    }
}
```

---

## 6. Verification & Health Monitoring Endpoints

Verify production service readiness using the following checks:

| Purpose | Method | Endpoint | Expected Status |
|---|---|---|---|
| **Health Check** | `GET` | `/api/v1/public/health` | `HTTP 200 { "status": "healthy", "timestamp": "..." }` |
| **Public Ingestion** | `POST` | `/api/v1/public/leads` | `HTTP 201 { "success": true, "data": { "reference_code": "SVX-..." } }` |
| **Auth Session Check** | `GET` | `/api/v1/auth/me` | `HTTP 200` (authenticated) or `HTTP 401` |
| **Dashboard Metrics** | `GET` | `/api/v1/crm/dashboard/metrics` | `HTTP 200 { "pipeline": { ... } }` |
| **Website Telemetry** | `GET` | `/api/v1/crm/analytics/website` | `HTTP 200 { "total_inquiries": ... }` |

---

## 7. Emergency Break-Glass Recovery Runbook

If SMS OTP infrastructure fails and administrative staff are locked out:
1. Access the physical clinic security safe to retrieve the printed emergency recovery code.
2. Navigate to `https://crm.savelixclinic.com/login`.
3. Select **"Emergency Break-Glass Login"**.
4. Enter the director's email, password, and single-use recovery code.
5. Upon successful entry, the system automatically invalidates that recovery code, generates an immediate high-priority audit record (`auth.recovery_login.success`), and logs the actor.
