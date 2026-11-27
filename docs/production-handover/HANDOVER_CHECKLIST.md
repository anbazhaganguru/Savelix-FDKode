# SAVELIX SYSTEM 2.0 — Production Handover & Sign-Off Checklist

This checklist establishes the formal handover agreement between the **SAVELIX Software Engineering Team** and the **Company Infrastructure & Server Team**. It verifies that all production application code, database materials, configuration templates, security controls, and documentation are complete and verified prior to production deployment.

---

## Part A: Deliverables Provided by Software Engineering Team

The engineering team confirms that the following production assets have been prepared, tested, and handed over:

| Deliverable | Status | Location / Reference |
| :--- | :---: | :--- |
| **Complete Source Code Repository** | Verified | `D:\SAVELIX SYSTEM 2.0\Savelix-FDKode` |
| **Shared Type Contracts & Schemas** | Verified | `packages/shared-types/` |
| **Backend Express API Source** | Verified | `backend/api/src/` |
| **Frontend Website & CRM Source** | Verified | `src/` |
| **Database Initialization Script** | Authored & Syntax Validated | `backend/api/db/init_db.sql` |
| **Database Migration Engine & SQL** | Verified Locally on Dev DB (Production server execution pending) | `backend/api/src/db/migrations/` |
| **Admin Seed Script** | Verified Locally | `backend/api/scripts/create_admin.ts` |
| **Automated Verification Suites** | Partially Verified (298 API tests passed, 20 skipped pending isolated DB; 30 lead tests, 25 attribution tests) | `tests/` & `backend/api/tests/` |
| **Lead Data State & Fresh DB Invariant** | Verified Clean (All 24 test leads purged in atomic transaction; local DB contains strictly 0 leads; migrations 001-003 establish 0 records on fresh DB) | `database/migrations/` & `backups/` |
| **Backup & Restore Scripts** | Execution Unverified (Pending isolated physical restore test) | `database/scripts/` |
| **Linter Compliance (Zero Warnings)** | Verified | `npx oxlint .` (0 errors, 0 warnings) |
| **Production Handover Documentation Suite** | Verified | `docs/production-handover/` (14 documents) |

### Documentation Suite Inventory:
1. [PRODUCTION_HANDOVER.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/PRODUCTION_HANDOVER.md) — Master architectural handover guide and ownership matrix
2. [SERVER_REQUIREMENTS.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/SERVER_REQUIREMENTS.md) — Hardware, OS, network, and dependency specifications
3. [ENVIRONMENT_VARIABLES.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/ENVIRONMENT_VARIABLES.md) — Inventory of 29 variables, security classifications, and `.env` template
4. [DATABASE_SETUP.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DATABASE_SETUP.md) — Fresh database setup, least-privilege user, and `pg_hba.conf`
5. [DATABASE_MIGRATIONS.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DATABASE_MIGRATIONS.md) — ER diagram, migration inventory, upgrade/rollback runbooks
6. [DATABASE_BACKUP_RESTORE.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DATABASE_BACKUP_RESTORE.md) — Automated backup scripts, cron schedules, and restore drills
7. [API_DOCUMENTATION.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/API_DOCUMENTATION.md) — Complete REST endpoint catalog, schemas, and error codes
8. [SECURITY_CONFIGURATION.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/SECURITY_CONFIGURATION.md) — Argon2id, AES-256-GCM, CSRF, cookies, and RBAC
9. [DEPLOYMENT_RUNBOOK.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DEPLOYMENT_RUNBOOK.md) — Systemd service, Nginx configuration, and step-by-step launch
10. [TROUBLESHOOTING.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/TROUBLESHOOTING.md) — Diagnostic matrix for database, CORS, CSRF, and process issues
11. [TEST_VERIFICATION_REPORT.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/TEST_VERIFICATION_REPORT.md) — Evidence of 298 passing tests (20 pending isolated DB), 30 lead tests, and clean builds
12. [HANDOVER_CHECKLIST.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/HANDOVER_CHECKLIST.md) — This dual sign-off checklist and infrastructure prerequisites
13. [GITHUB_PAGES_PREVIEW_VS_PRODUCTION.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/GITHUB_PAGES_PREVIEW_VS_PRODUCTION.md) — Architectural boundary between static preview and production deployment
14. [DEMO_MODE_LIFECYCLE.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DEMO_MODE_LIFECYCLE.md) — Demo mode lifecycle across phases, build configurations, and Phase 4/5 production isolation

---

## Part B: Responsibilities & Items to be Provided by Company Infrastructure Team

The company infrastructure team owns and operates the production host environments. Before going live, the infrastructure team must provide and configure the following:

- [ ] **1. Production Server Infrastructure:**
  - Provision physical or virtual server matching [SERVER_REQUIREMENTS.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/SERVER_REQUIREMENTS.md) (min. 2 vCPU, 4 GB RAM, 40 GB NVMe SSD).
  - Install Ubuntu 22.04 LTS or 24.04 LTS with latest security patches.
  - Install Node.js 22 LTS, npm 10+, and PostgreSQL 16 or 17.

- [ ] **2. Domain, DNS & Network Routing:**
  - Allocate and configure production domain (e.g. `savelixclinic.com`).
  - Configure DNS A/AAAA records pointing to the server's public IP address.
  - Configure firewall (UFW) to allow inbound ports `80` (HTTP) and `443` (HTTPS); block port `4000` (Node API) and `5432` (PostgreSQL) from public access.

- [ ] **3. TLS / SSL Certificates:**
  - Obtain and configure production TLS certificates (via Let's Encrypt / Certbot or corporate enterprise CA).
  - Configure automatic TLS renewal hooks.

- [ ] **4. Production Secrets & Environment Configuration:**
  - Generate high-entropy production secrets (`CSRF_SECRET`, `ENCRYPTION_KEY_RING`, `ACTIVE_ENCRYPTION_KEY_ID`).
  - Define production database password for `savelix_app_user`.
  - Populate `/var/www/savelix/backend/api/.env` and set permissions to `chmod 600`.
  - Provide production SMTP credentials for staff 2FA OTP delivery.
  - Provide Cloudflare Turnstile production site key and secret key.
  - Configure GitHub repository variable `vars.VITE_API_BASE_URL` in CI/CD pipeline if automated deployment is utilized.

- [ ] **5. Daemon Management & Reverse Proxy:**
  - Install and activate systemd service `/etc/systemd/system/savelix-api.service`.
  - Configure Nginx reverse proxy using template in [DEPLOYMENT_RUNBOOK.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DEPLOYMENT_RUNBOOK.md).

- [ ] **6. Automated Database Backup Automation:**
  - Install daily database backup cron job `/etc/cron.daily/savelix-backup` as detailed in [DATABASE_BACKUP_RESTORE.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DATABASE_BACKUP_RESTORE.md).
  - Configure secondary off-server backup replication.

---

## Part C: Pre-Flight Verification & Smoke Testing Checklist

Prior to public traffic routing, both teams execute the following smoke tests:

- [ ] **Probe 1: Backend Health Check:** `curl -i http://127.0.0.1:4000/api/v1/public/health` returns `200 OK` with `{"status":"pass","database":"connected"}`.
- [ ] **Probe 2: Nginx HTTPS Health Check:** `curl -i https://<domain>/api/v1/public/health` returns `200 OK`.
- [ ] **Probe 3: Static Asset Delivery:** Web browser loads `https://<domain>` with valid SSL certificate, zero mixed-content warnings, and zero 404 console errors.
- [ ] **Probe 4: SPA Route Refresh:** Navigating directly to `https://<domain>/crm` and pressing `Ctrl+F5` loads the CRM portal correctly.
- [ ] **Probe 5: Staff 2FA Login:** Administrator logs in via email and password, receives OTP email, enters OTP, and lands on CRM dashboard.
- [ ] **Probe 6: Lead Submission:** Submitting a test consultation from the public website generates reference code `SVX-...`, appears in the CRM triage queue, and stores encrypted clinical notes.

---

## Part D: Dual Production Handover Sign-Off

### Software Engineering Team Sign-Off
I hereby certify that the SAVELIX SYSTEM 2.0 application source code, database migration scripts, security primitives, build pipelines, and documentation deliverables have been prepared and validated locally against developer PostgreSQL 17. Furthermore, the local development database has been safely purged of all 24 synthetic test leads in a verified atomic transaction (pre-cleanup backup archived safely outside version control), leaving strictly 0 leads in the local database. The company production deployment protocol mandates schema-only migration (`npm run db:migrate`) followed by secure admin creation (`create_admin.ts`), strictly prohibiting the import of development test data into production.

Live deployment, live authentication against production users, external service connectivity (live SMTP, production Turnstile, live OAuth), company server OS compatibility, the 20 skipped isolated API tests, and physical database restore drills remain pending execution by the company infrastructure team on their production server environments.

- **Lead Engineer Name:** __________________________________
- **Title / Role:** Lead Software Architect
- **Signature:** ___________________________________________
- **Date:** 2026-11-25

---

### Company Infrastructure & Server Team Acceptance
I hereby confirm receipt of the SAVELIX SYSTEM 2.0 application deliverables, database setup scripts, and handover documentation suite. I acknowledge the operational prerequisites in Part B and accept responsibility for hosting, environment configuration, server maintenance, and backups.

- **Infrastructure Lead Name:** ___________________________
- **Title / Role:** Infrastructure & Operations Lead
- **Signature:** ___________________________________________
- **Date:** ________________________
