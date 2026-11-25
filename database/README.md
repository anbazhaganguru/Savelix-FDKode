# SAVELIX SYSTEM 2.0 — Database Administration & Recovery Manual

This directory contains database management and disaster recovery tooling for the SAVELIX CRM Platform authoritative PostgreSQL 17 database.

---

## 1. Architecture & Authoritative Standards

* **Database Engine:** PostgreSQL 17+
* **Default Port:** `5432`
* **Authoritative Production Database:** `savelix_crm`
* **Dedicated Test Database:** `savelix_crm_test` or `savelix_crm_auth_test`
* **Application Role:** `savelix_app_user`
* **Authoritative Migrations:** Located strictly in [`database/migrations/`](./migrations/)
  * `001_initial_schema.sql` (12 core relational tables, 11 enums, triggers, indexes)
  * `002_custom_service_and_duplicate_prevention.sql` (custom service text, partial unique index)

---

## 2. Database Backup Procedures

Backups are taken using PostgreSQL's native `pg_dump` binary in custom compressed format (`-F c -b -v`).

### Running Backups via PowerShell (Windows)
```powershell
# Uses DATABASE_URL or defaults to localhost:5432/savelix_crm
.\database\scripts\backup.ps1

# Optional overrides:
.\database\scripts\backup.ps1 -DatabaseName "savelix_crm" -Port 5432 -HostName "localhost" -UserName "postgres"
```

### Running Backups via Bash (Linux / Production Server)
```bash
# Uses DATABASE_URL or defaults to localhost:5432/savelix_crm
chmod +x ./database/scripts/backup.sh
./database/scripts/backup.sh
```

Backups are output to `backups/savelix_backup_YYYYMMDD_HHMMSS.dump`.

---

## 3. Database Restoration Procedures & Safety Gates

> [!CAUTION]
> Restoring a database drops and recreates schema objects (`-c` flag). Never run a restore on a live production database without a verified pre-restoration snapshot.

To prevent accidental data loss, the restore scripts enforce **strict safety gates**:

1. **Gate 1 (File Integrity):** Validates the `.dump` file exists, is non-empty, and verifies PostgreSQL custom header bytes.
2. **Gate 2 (Explicit Target Name):** Prompts the operator for the exact target database name.
3. **Gate 3 (Production Overwrite Guard):** If the target is `savelix_crm`, restoration is **aborted** unless the operator explicitly passes `-ForceProductionOverwrite` or types `CONFIRM_OVERWRITE_PRODUCTION_SAVELIX_CRM`.
4. **Gate 4 (Active Process Warning):** Checks for active connections and warns the administrator to stop backend daemons (`server.js`) prior to restore.
5. **Gate 5 (Fail-Fast):** Enforces `--exit-on-error`, terminating immediately on any SQL or schema fault.

### Running Restore via PowerShell (Windows)
```powershell
# Restore to a local test database (e.g. savelix_crm_test)
.\database\scripts\restore.ps1 -BackupFile "backups\savelix_backup_20261124_120000.dump" -TargetDatabase "savelix_crm_test"

# Restoring to production requires explicit override:
.\database\scripts\restore.ps1 -BackupFile "backups\savelix_backup_20261124_120000.dump" -TargetDatabase "savelix_crm" -ForceProductionOverwrite
```

### Running Restore via Bash (Linux / Production Server)
```bash
chmod +x ./database/scripts/restore.sh
./database/scripts/restore.sh -f "backups/savelix_backup_20261124_120000.dump" -d "savelix_crm_test"
```

---

## 4. Schema Migration Management

Migrations are strictly managed by the backend migrator CLI (`backend/api/src/db/migrator.ts`).

```bash
# Apply pending forward migrations
npm run db:migrate

# Roll back the most recently applied migration
npm run db:rollback
```
