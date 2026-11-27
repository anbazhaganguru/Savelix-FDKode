# SAVELIX SYSTEM 2.0 — Production PostgreSQL Database Setup Runbook

**Target Audience:** Database Administrators (DBAs), Site Reliability Engineers (SREs), Infrastructure Team
**Governing Standard:** `database/migrations/`, `backend/api/src/db/migrator.ts`
**Supported PostgreSQL Versions:** PostgreSQL 15, 16, or 17 (**PostgreSQL 17 recommended**)

---

## 1. Architectural Principles & Security Invariants

The SAVELIX CRM platform employs a strict **single-source-of-truth** data persistence model governed by three rules:

1. **Principle of Least Privilege:** Runtime API execution must connect using a dedicated non-superuser account (`savelix_app_user`). The PostgreSQL `postgres` superuser is strictly restricted to initialization, extension installation, and disaster recovery.
2. **Deterministic Versioned Migrations:** Manual `CREATE TABLE` or DDL modifications are strictly forbidden. All schema changes must be applied via forward migrations in `database/migrations/`.
3. **No Hardcoded Credentials:** Real credentials, database passwords, and connection URIs must never be committed to source control or logged in telemetry.

---

## 2. Step-by-Step Fresh Database Provisioning

Execute the following commands as the `postgres` administrative user on the database server.

### Step 2.1: Log in via `psql`
```bash
# On Linux / Debian / Ubuntu:
sudo -u postgres psql

# On Windows (PowerShell):
psql -U postgres -h localhost -p 5432
```

### Step 2.2: Create Dedicated Application User
Create `savelix_app_user` with a cryptographically secure, high-entropy password:

```sql
-- Generate a 32+ character random password before running this command
CREATE USER savelix_app_user WITH PASSWORD 'ReplaceWithStrongGeneratedPassword2026!';
```

### Step 2.3: Create Application Database
Create the authoritative database owned by the application user:

```sql
CREATE DATABASE savelix_crm
    WITH OWNER = savelix_app_user
    ENCODING = 'UTF8'
    LC_COLLATE = 'en_US.UTF-8'
    LC_CTYPE = 'en_US.UTF-8'
    TABLESPACE = pg_default
    CONNECTION LIMIT = -1;
```

### Step 2.4: Connect to Target Database & Install Mandatory Extensions
Switch context to `savelix_crm` and install required cryptographic and UUID extensions:

```sql
\c savelix_crm

-- Mandatory cryptographic and UUID extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Verify extensions are active
\dx
```
*Expected output: Both `uuid-ossp` and `pgcrypto` listed in the output table.*

### Step 2.5: Configure Schema Permissions & Default Privileges
Ensure `savelix_app_user` has full permissions over the `public` schema and all objects generated during migrations:

```sql
-- Grant schema-level permissions
GRANT ALL ON SCHEMA public TO savelix_app_user;

-- Grant default privileges so newly created tables/sequences inherit permissions
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO savelix_app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO savelix_app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO savelix_app_user;

-- Exit psql
\q
```

---

## 3. Network Authentication & `pg_hba.conf` Configuration

Configure `pg_hba.conf` (located at `/etc/postgresql/17/main/pg_hba.conf` on Linux or `C:\Program Files\PostgreSQL\17\data\pg_hba.conf` on Windows) to enforce `scram-sha-256` password authentication:

```text
# TYPE  DATABASE        USER              ADDRESS                 METHOD
# "local" is for Unix domain socket connections only
local   all             postgres                                  peer
local   all             all                                       scram-sha-256

# IPv4 local connections:
host    savelix_crm     savelix_app_user  127.0.0.1/32            scram-sha-256
host    all             postgres          127.0.0.1/32            scram-sha-256

# IPv6 local connections:
host    savelix_crm     savelix_app_user  ::1/128                 scram-sha-256
```

Reload PostgreSQL after updating `pg_hba.conf`:
```bash
sudo systemctl reload postgresql
```

---

## 4. Connection Verification Test

Verify that `savelix_app_user` connects cleanly over TCP without requiring superuser rights:

```bash
# Test command (you will be prompted for the password):
psql -h 127.0.0.1 -p 5432 -U savelix_app_user -d savelix_crm -c "SELECT current_database(), current_user, version();"
```

*Expected Result:*
```text
 current_database |   current_user   |                          version
------------------+------------------+-----------------------------------------------------------
 savelix_crm      | savelix_app_user | PostgreSQL 17.x on x86_64...
(1 row)
```

---

## 5. Application Connection String Assembly

In `backend/api/.env`, format the `DATABASE_URL` using the credentials established above:

```env
# Standard Localhost Connection Format:
DATABASE_URL=postgresql://savelix_app_user:YourConfiguredPasswordHere@127.0.0.1:5432/savelix_crm?sslmode=disable

# Remote Host with TLS/SSL Required Format:
# DATABASE_URL=postgresql://savelix_app_user:YourConfiguredPasswordHere@db.internal:5432/savelix_crm?sslmode=require
```

Proceed to [`DATABASE_MIGRATIONS.md`](./DATABASE_MIGRATIONS.md) to apply the authoritative schema.

---

## 6. Pre-Handover Test Data Cleanup & Fresh Production DB Invariant

### 6.1 Local Development Database Cleanup (Zero Test Leads)
Prior to production handover, the local PostgreSQL development database (`savelix_crm`) underwent an exhaustive, verified pre-handover data cleanup:
1. **Pre-Cleanup Snapshot:** A verified standalone backup was generated before any data modification (`backups/savelix_crm_pre_cleanup_20261126_081831.dump`, 61.52 KB, verified with `pg_restore --list`).
2. **Atomic Purge Transaction:** In an atomic `BEGIN ... COMMIT;` transaction, all **24 synthetic test leads**, **34 status transitions** (`lead_status_history`), **22 test idempotency keys** (`idempotency_keys`), and **57 test lead audit events** (`audit_logs`) were permanently and cleanly removed.
3. **Preservation of System Records:** The primary administrative user (`adminsavelix@gmail.com`), core system authentication audit logs (60 entries), all 13 tables, 13 indexes, and 3 migration tracking records were strictly preserved.
4. **Current Local Lead Count:** Exactly **0 leads** (`SELECT count(*) FROM leads;` returns `0`).

### 6.2 Fresh Production Database Invariant (Strict Rule for Company Server Team)
When provisioning the production database on company server hardware:

> [!CAUTION]
> **PROHIBITION ON IMPORTING DEVELOPMENT DATABASE DUMPS:**
> Under **no circumstances** should local developer database dumps (`.dump` or `.sql` files) be imported or restored into the company's production PostgreSQL database. Development dumps contain ephemeral testing keys, synthetic patient identities, and mock history.

To ensure pristine production integrity, follow this standard provisioning protocol:
1. **Initialize Clean Schema via Migrations:** Run `npm run db:migrate` against the newly provisioned empty `savelix_crm` database. This applies migrations `001`, `002`, and `003`, establishing all 13 tables, 11 enums, triggers, and indexes with **zero records**.
2. **Bootstrap Authoritative Super Administrator:** Run `npx tsx scripts/create_admin.ts` (or `npm run create-admin`) with the company-authorized production credentials to establish the initial `super_admin` account.
3. **Verify Zero Leads:** Query `SELECT count(*) FROM leads;` to verify that the initial production database contains strictly **0 leads** prior to launch.
