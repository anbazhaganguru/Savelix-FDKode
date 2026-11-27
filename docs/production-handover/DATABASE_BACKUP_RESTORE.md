# SAVELIX SYSTEM 2.0 — Production Database Backup & Restore Runbook

**Target Audience:** Infrastructure Engineers, SREs, Database Administrators
**Authoritative Scripts:** [`database/scripts/backup.sh`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/database/scripts/backup.sh), [`database/scripts/restore.sh`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/database/scripts/restore.sh), [`database/scripts/backup.ps1`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/database/scripts/backup.ps1), [`database/scripts/restore.ps1`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/database/scripts/restore.ps1)

---

## 1. Backup Strategy Overview

> [!WARNING]
> **Verification Status — Execution Unverified:**
> The backup and restore procedures and scripts (`backup.sh`, `restore.sh`, `backup.ps1`, `restore.ps1`) documented here have been engineered to standard PostgreSQL specification. However, **actual physical backup creation and full restore execution remain UNVERIFIED** until a complete restore test is successfully performed on an isolated test database.
> The company infrastructure and DBA team must perform an isolated end-to-end restore drill before declaring backup operations production-certified.

> [!CAUTION]
> **PROHIBITION ON RESTORING DEVELOPMENT DUMPS TO PRODUCTION:**
> Development and pre-cleanup backups (such as `backups/savelix_crm_pre_cleanup_*.dump`) contain synthetic testing history and local test identities. They must **never** be restored into the company's production database. Fresh production environments must be initialized solely via schema migrations (`npm run db:migrate`) and `create_admin.ts`.

| Parameter | Policy |
| :--- | :--- |
| **Backup Format** | PostgreSQL Custom Compressed Format (`pg_dump -F c -b -v`) |
| **Backup Frequency** | **Daily automated snapshot** (recommended at 02:00 AM off-peak) |
| **Retention Policy** | Retain daily backups for 30 days; weekly backups for 90 days; monthly for 1 year |
| **Storage Target** | Encrypted local directory + replicated to offsite S3 / Azure Blob / NAS storage |
| **Consistency** | Transactionally consistent snapshot (ACID multi-version concurrency control) |

---

## 2. Linux / Bash Automated Backup (`backup.sh`)

### Script Usage
```bash
# Basic execution (saves to default 'backups/' directory):
./database/scripts/backup.sh

# Execution with custom destination directory:
./database/scripts/backup.sh /var/backups/savelix_crm
```

### Script Mechanism
The script automatically:
1. Detects `DATABASE_URL` from the environment if present, or falls back to `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`.
2. Generates an ISO-timestamped filename: `savelix_savelix_crm_backup_YYYYMMDD_HHMMSS.dump`.
3. Invokes `pg_dump -F c -b -v -f <output_file>`.
4. Verifies output file size > 0 bytes.
5. Reports MD5 checksum and file size upon completion.

### Production Cron Automation (`crontab -e`)
Add the following line to the `postgres` system user's crontab:

```text
# Run SAVELIX CRM database backup every morning at 02:00 AM
0 2 * * * /path/to/Savelix-FDKode/database/scripts/backup.sh /var/backups/savelix >> /var/log/savelix_backup.log 2>&1
```

---

## 3. Windows Server PowerShell Backup (`backup.ps1`)

On Windows environments:

```powershell
# In administrative PowerShell:
.\database\scripts\backup.ps1 -BackupDir "C:\Backups\savelix_crm"
```

---

## 4. Manual `pg_dump` Reference Commands

If running `pg_dump` directly without the wrapper scripts:

```bash
# 1. Custom Compressed Dump (Recommended for general backups & restores):
pg_dump -h 127.0.0.1 -p 5432 -U savelix_app_user -d savelix_crm -F c -b -v -f savelix_crm_$(date +%F_%H%M).dump

# 2. Plain SQL Dump (Human-readable text file):
pg_dump -h 127.0.0.1 -p 5432 -U savelix_app_user -d savelix_crm -F p -v -f savelix_crm_$(date +%F_%H%M).sql

# 3. Schema-Only Dump (DDL without data):
pg_dump -h 127.0.0.1 -p 5432 -U savelix_app_user -d savelix_crm --schema-only -F p -f savelix_crm_schema_$(date +%F).sql
```

---

## 5. Guarded Database Restore Procedure (`restore.sh`)

> [!CAUTION]
> **Production Safety Gate:**
> Restoring a database drops or overwrites existing records. The restore utility includes active safety checks. Overwriting a database named `savelix_crm` strictly requires the `--force-production-overwrite` flag.

### Syntax
```bash
./database/scripts/restore.sh -f <backup_file.dump> -d <target_database> [OPTIONS]
```

### Safety Flags & Parameters
- `-f, --file`: Path to the `.dump` backup file (**mandatory**).
- `-d, --database`: Name of target database to restore into (**mandatory**).
- `-h, --host`: Host address (default: `localhost`).
- `-p, --port`: TCP port (default: `5432`).
- `-u, --user`: Database user (default: `postgres` or `savelix_app_user`).
- `--force-production-overwrite`: Explicit consent to restore into non-test production database.

### Example 1: Restoring into a Staging or Test Database (Safe)
```bash
# Safe test restore:
createdb -h 127.0.0.1 -U postgres savelix_crm_recovery_test
./database/scripts/restore.sh -f backups/savelix_savelix_crm_backup_20261125_120000.dump -d savelix_crm_recovery_test
```

### Example 2: Emergency Disaster Recovery into Production
```bash
./database/scripts/restore.sh \
  -f /var/backups/savelix/savelix_savelix_crm_backup_20261125_020000.dump \
  -d savelix_crm \
  -u postgres \
  --force-production-overwrite
```

### Manual `pg_restore` Command Reference
```bash
pg_restore -h 127.0.0.1 -p 5432 -U postgres -d savelix_crm --clean --if-exists -v /path/to/backup_file.dump
```

---

## 6. Disaster Recovery Verification Checklist

After performing any database restoration:
1. Verify connection:
   ```bash
   psql -h 127.0.0.1 -U savelix_app_user -d savelix_crm -c "SELECT COUNT(*) FROM users; SELECT COUNT(*) FROM leads;"
   ```
2. Verify migration tracking table:
   ```bash
   psql -h 127.0.0.1 -U savelix_app_user -d savelix_crm -c "SELECT * FROM _migrations;"
   ```
3. Test API health check:
   ```bash
   curl -i http://127.0.0.1:4000/api/v1/health
   ```
   *Expected HTTP response: `200 OK` with `{"status":"pass","database":"connected"}`.*
