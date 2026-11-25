# SAVELIX CRM Platform — Local Database Setup Guide (Windows)

**Document Version:** 1.0.0  
**Target Audience:** DevOps Engineers, System Administrators, Developers on a Fresh Windows Laptop  
**Governing Standard:** `AGENTS.md` (Authoritative Data Store, Transaction Safety, Migration Control)

---

## 1. Overview

The SAVELIX CRM platform uses **PostgreSQL** (version 15, 16, or 17) as its single authoritative data store. All database changes are version-controlled via ordered SQL migrations located in `database/migrations/`.

This guide walks you through setting up a clean local PostgreSQL database on a fresh Windows laptop, configuring user permissions, enabling required cryptographic extensions, running migrations, and verifying table integrity.

---

## 2. Prerequisites

1. **PostgreSQL Installed:**
   - Download the official PostgreSQL 16 or 17 Windows installer from [EnterpriseDB](https://www.enterprisedb.com/downloads/postgres-postgresql-downloads).
   - During installation, note the port (default: `5432`) and the superuser (`postgres`) password you set.
2. **PostgreSQL CLI in PATH:**
   - Add the PostgreSQL `bin` directory to your Windows System or User PATH:
     `C:\Program Files\PostgreSQL\17\bin` (or version 16).
   - Test in PowerShell:
     ```powershell
     psql --version
     ```
3. **Node.js & npm Installed:**
   - Node.js `v20.6.0+` (LTS v22 recommended).

---

## 3. Step-by-Step Database & User Provisioning

### Step 3.1: Start PowerShell & Connect to PostgreSQL

Open PowerShell and connect as the superuser `postgres`:

```powershell
psql -U postgres -h localhost -p 5432
```
*(Enter your `postgres` superuser password when prompted).*

> [!NOTE]
> If your local PostgreSQL is running on an alternate port (such as `5433`), replace `-p 5432` with `-p 5433`.

---

### Step 3.2: Create Dedicated Application User

To follow the principle of least privilege, create a dedicated application user instead of using the `postgres` superuser for runtime API operations:

```sql
-- Create application user with a secure password
CREATE USER savelix_app_user WITH PASSWORD 'ChangeMeAppPassword2026!';
```

---

### Step 3.3: Create Application Database

```sql
-- Create the authoritative database owned by the application user
CREATE DATABASE savelix_crm OWNER savelix_app_user ENCODING 'UTF8';
```

---

### Step 3.4: Connect to the New Database and Install Extensions

Switch to the `savelix_crm` database and enable the required extensions:

```sql
-- Connect to the newly created database
\c savelix_crm

-- Install UUID and Cryptographic extensions (required by schema)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
```

---

### Step 3.5: Grant Schema Permissions

Ensure `savelix_app_user` has full permissions over the `public` schema:

```sql
GRANT ALL ON SCHEMA public TO savelix_app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO savelix_app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO savelix_app_user;

-- Verify extensions
\dx
```

Exit `psql`:
```sql
\q
```

---

## 4. Configure `DATABASE_URL` in `.env`

In your repository root (or in `services/api/.env`), set `DATABASE_URL`:

```env
# If using dedicated user on port 5432:
DATABASE_URL=postgresql://savelix_app_user:ChangeMeAppPassword2026!@localhost:5432/savelix_crm?sslmode=disable

# Or if using postgres superuser directly on localhost:
DATABASE_URL=postgresql://postgres:YourPostgresPassword@localhost:5432/savelix_crm?sslmode=disable
```

---

## 5. Executing Database Migrations

From the root of the `SAVELIX-CRM-PLATFORM` repository, run:

```powershell
npm run db:migrate
```

*(Alternatively, run: `npm run migrate:up --workspace=@savelix/api`)*

### Expected Output:
```
[INFO] Applying migration: 001_initial_schema.sql
[INFO] Migrations finished. Applied: 1
```

---

## 6. Verifying Schema Integrity

Verify that all 12 core tables have been established in the database:

```powershell
psql -U savelix_app_user -d savelix_crm -h localhost -p 5432 -c "\dt"
```

### Required Table Checklist:
1. `_migrations` — Tracks version-controlled migration state
2. `users` — Administrator & coordinator accounts with Argon2id hashes
3. `user_recovery_codes` — Single-use hashed emergency recovery codes
4. `user_sessions` — Server-managed cryptographic sessions
5. `auth_rate_limits` — Brute-force protection tracking failed login attempts
6. `leads` — Authoritative lead records with AES-256 encrypted clinical notes
7. `lead_status_history` — Append-only audit log of canonical lead status transitions
8. `public_lead_rate_limits` — IP-based sliding window rate limits for public forms
9. `service_accounts` — Machine-to-machine API keys for Leads Monitoring
10. `analytics_metrics` — Segregated analytics data by provider and time granularity
11. `analytics_sync_runs` — Audit tracking of third-party sync operations
12. `audit_logs` — Immutable actor-action-target audit trail

---

## 7. Migration Rollback & Disaster Recovery

If you ever need to test rollback procedures or reset schema changes:

```powershell
# Roll back the most recently applied migration
npm run db:rollback

# Re-apply migrations
npm run db:migrate
```

---

## 8. Windows Troubleshooting Reference

### Issue 1: `psql: error: connection to server on socket failed: Connection refused`
- **Cause:** PostgreSQL Windows service is stopped or running on a different port.
- **Resolution:**
  ```powershell
  # Check PostgreSQL Windows Service
  Get-Service -Name postgresql*
  
  # Start the service if stopped
  Start-Service -Name postgresql-x64-17
  ```

### Issue 2: `password authentication failed for user "postgres"`
- **Cause:** Incorrect superuser password.
- **Resolution:** Check `pg_hba.conf` in your data directory (e.g. `C:\Program Files\PostgreSQL\17\data\pg_hba.conf`). During local setup only, you can temporarily set IPv4 localhost from `scram-sha-256` to `trust` to reset the password, then revert to `scram-sha-256`.

### Issue 3: `permission denied to create extension "uuid-ossp"`
- **Cause:** Only superusers can install extensions.
- **Resolution:** Run `CREATE EXTENSION` while connected as the `postgres` superuser, not as `savelix_app_user`.

