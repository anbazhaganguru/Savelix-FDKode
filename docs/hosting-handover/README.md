# SAVELIX SYSTEM 2.0 — Hosting & Production Handover Documentation

**Project:** SAVELIX Psychiatric Clinic & Rehabilitation Centre  
**Platform Version:** 2.0.0 (Consolidated Monorepo)  
**Authoritative Handover Guide:** [`../deployment/PRODUCTION_HANDOVER_GUIDE.md`](../deployment/PRODUCTION_HANDOVER_GUIDE.md)

---

## 1. Handover Package Overview

This directory provides the authoritative reference and execution index for hosting providers, DevOps engineers, and system administrators deploying SAVELIX SYSTEM 2.0 to production infrastructure.

```text
docs/
├── architecture/          # System architecture, ADRs, implementation status
├── api/                   # REST API contracts, endpoints, error response schemas
├── database/              # Schema definition, local setup, PostgreSQL readiness
├── security/              # Security checklist, threat models, RBAC specs
├── deployment/            # Production handover guide, env variables, multi-machine setup
├── hosting-handover/      # (This directory) Hosting overview, credentials & operational SLAs
├── owner-guide/           # Clinic owner operations, daily checklists, disaster recovery
└── history/               # Archival phase gate reviews and historical remediation logs
```

---

## 2. Infrastructure & Hosting Requirements

### A. Frontend (Static SPA / CDN Hosting)
- **Runtime:** Static files emitted to `dist/` via `npm run build`.
- **Supported Hosts:** Cloudflare Pages, GitHub Pages, AWS S3 + CloudFront, Vercel, Netlify.
- **Routing:** SPA HTML5 History API fallback required (`dist/index.html` as 404 handler).
- **Mandatory Build Variable:** `VITE_API_BASE_URL` (must be a valid HTTPS production URL, e.g. `https://api.savelixclinic.com/api/v1`).

### B. Backend API (Node.js Service)
- **Runtime:** Node.js 20.x, 22.x, or 24.x LTS.
- **Process Manager:** PM2, Docker container, or systemd service.
- **Entry Point:** `backend/api/dist/app.js` (compiled via `npm run build:api`).
- **Port:** Configured via `PORT` (default: `4000`).

### C. Database (Authoritative Relational Store)
- **Engine:** PostgreSQL 15, 16, or 17.
- **Required Extensions:** `pgcrypto` (or `uuid-ossp`).
- **Migrations:** Managed via `database/migrations/` using `npm run db:migrate` or raw `psql`.
- **Connection Pool:** Native `pg.Pool` with SSL in production (`DATABASE_SSL=true`).

---

## 3. External Third-Party Dependencies

| Provider | Service | Required Secrets | Purpose |
| :--- | :--- | :--- | :--- |
| **Cloudflare** | Turnstile | `CLOUDFLARE_TURNSTILE_SECRET_KEY` | Anti-bot challenge verification on lead submission |
| **Meta** | Graph API | `META_APP_ID`, `META_APP_SECRET` | Instagram/Facebook analytics & engagement sync |
| **Google** | YouTube / GA4 | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Clinical outreach analytics & video performance |
| **SMTP Provider** | Transactional Mail | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Staff OTP delivery and password reset notifications |

---

## 4. Known Limitations & Operating Boundaries

1. **OTP Delivery Channel:** In accordance with clinical privacy requirements, all authentication OTPs and password recovery codes are dispatched strictly via SMTP email to registered staff addresses. SMS telecommunications integration is intentionally excluded.
2. **PostgreSQL Real Instance Tests:** The Vitest backend suite includes 20 live PostgreSQL tests (concurrent idempotency and AES-256 key rotation) that automatically skip when a live PostgreSQL instance is absent. All 284 core integration and unit tests execute in-memory against `pg-mem` and ephemeral servers.
3. **Turnstile Widget Execution:** In local development without internet connectivity, Turnstile mock mode is supported via development keys (`1x00000000000000000000AA`). Production deployments must supply valid Cloudflare site keys and secrets.
4. **Escrow Key Tooling:** In adherence to security decisions, legacy key escrow generation scripts were intentionally excluded from version control to prevent cryptographic leakage.

---

## 5. Deployment Step Checklist

1. **Verify Environment Variables:** Review [`../deployment/ENVIRONMENT-VARIABLES.md`](../deployment/ENVIRONMENT-VARIABLES.md).
2. **Apply Authoritative Migrations:** Run `npm run db:migrate` against the production database.
3. **Build Frontend & Backend:** Execute `npm run build:all`.
4. **Seed Super Admin Account:** Execute `backend/api/scripts/create_admin.ts` to provision initial clinic admin credentials.
5. **Verify Security Headers:** Ensure HTTPS reverse proxy configures HSTS, CSP, and secure cookie flags.
