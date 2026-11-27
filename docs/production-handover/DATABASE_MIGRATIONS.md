# SAVELIX SYSTEM 2.0 — Production Database Schema & Migrations Guide

**Target Audience:** DBAs, Backend Engineers, Operations Team
**Authoritative Migration Directory:** `database/migrations/`
**Migration Runner:** `backend/api/src/db/migrator.ts`

---

## 1. Schema Architecture & Entity-Relationship (ER) Diagram

The SAVELIX SYSTEM 2.0 authoritative database schema contains **13 core relational tables** with strict foreign keys, unique idempotency constraints, cryptographic hashes, and append-only audit tracking:

```mermaid
erDiagram
    users ||--o{ user_sessions : "has"
    users ||--o{ user_recovery_codes : "owns"
    users ||--o{ otp_challenges : "receives"
    users ||--o{ leads : "assigned_to"

    leads ||--o{ lead_status_history : "tracks_transitions"

    analytics_sources ||--o{ analytics_metric_records : "generates"
    analytics_sources ||--o{ analytics_sync_history : "records_syncs"

    users {
        uuid id PK
        varchar email UK
        varchar password_hash
        varchar full_name
        varchar phone_e164
        user_role role
        boolean is_active
        integer failed_login_attempts
        timestamptz locked_until
        timestamptz created_at
        timestamptz updated_at
    }

    user_sessions {
        uuid id PK
        uuid user_id FK
        varchar session_token_hash UK
        inet ip_address
        text user_agent
        timestamptz expires_at
        boolean is_revoked
    }

    user_recovery_codes {
        uuid id PK
        uuid user_id FK
        varchar code_hash UK
        boolean is_used
        timestamptz used_at
    }

    otp_challenges {
        uuid id PK
        uuid user_id FK
        varchar challenge_token_hash UK
        varchar otp_hash
        varchar purpose
        integer attempts
        boolean is_verified
        timestamptz expires_at
    }

    leads {
        uuid id PK
        varchar reference_code UK
        varchar full_name
        varchar phone
        varchar email
        service_offering service_requested
        varchar custom_service_description
        text clinical_notes_encrypted
        lead_source source
        lead_status canonical_status
        uuid assigned_to_user_id FK
        boolean is_anonymized
        integer version
        timestamptz created_at
        timestamptz updated_at
    }

    lead_status_history {
        uuid id PK
        uuid lead_id FK
        lead_status from_status
        lead_status to_status
        actor_type actor_type
        varchar actor_id
        text reason
        jsonb metadata
        timestamptz created_at
    }

    api_service_accounts {
        uuid id PK
        varchar service_name UK
        varchar client_id UK
        varchar secret_hash
        varchar previous_secret_hash
        timestamptz previous_secret_expires_at
        service_role role
        boolean is_active
    }

    idempotency_keys {
        varchar key PK
        varchar request_hash
        integer response_status
        jsonb response_body
        timestamptz expires_at
    }

    audit_logs {
        uuid id PK
        timestamptz timestamp
        actor_type actor_type
        varchar actor_id
        varchar action
        varchar target_type
        varchar target_id
        audit_outcome outcome
        varchar error_code
        jsonb details
    }

    analytics_sources {
        uuid id PK
        analytics_source_type source_type UK
        varchar display_name
        boolean is_enabled
        varchar credentials_vault_ref
        sync_health sync_status
    }

    analytics_metric_records {
        uuid id PK
        uuid source_id FK
        varchar metric_key
        numeric metric_value
        jsonb dimensions
        varchar dimensions_hash
        date reporting_period_start
        date reporting_period_end
        metric_granularity granularity
    }

    analytics_sync_history {
        uuid id PK
        uuid source_id FK
        timestamptz started_at
        timestamptz completed_at
        sync_outcome status
        integer records_ingested
    }
```

---

## 2. Ordered Migration Inventory

Migrations are located in [`database/migrations/`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/database/migrations/) and must be executed in alphanumeric sequence:

| Migration File | Description | Rollback Companion |
| :--- | :--- | :--- |
| **`001_initial_schema.sql`** | Core relational foundation: 12 tables, 11 enums, triggers for automatic `updated_at`, foreign keys, and indexes. | `001_initial_schema.down.sql` |
| **`002_custom_service_and_duplicate_prevention.sql`** | Schema enhancement: Adds `custom_service_description` column to `leads`, adds conditional unique partial indexes on `phone` and `email` for active non-anonymized leads. | `002_custom_service_and_duplicate_prevention.down.sql` |
| **`003_lead_source_and_entry_point_tracking.sql`** | Lead Attribution Normalization: Adds `entry_point` column and index, converts `source` to `VARCHAR(50)`, and backfills attribution metadata on legacy records without deleting any records. | `003_lead_source_and_entry_point_tracking.down.sql` |

### Data Preservation, Metadata Backfill & Clean State Guarantee
- **Historical Migration 003 Backfill:** During Phase 2, Migration 003 successfully updated and backfilled legacy records to populate `entry_point` (e.g. `'booking_modal'`, `'contact_page'`, `'website_form'`) and normalize legacy source aliases (`'modal_appointment'` -> `'website'`, `'meta_ads'` -> `'facebook'`, `'google_ads'` -> `'google'`) with zero data loss.
- **Pre-Handover Test Data Cleanup:** Following migration verification, the local development database was safely purged of all 24 synthetic test leads and dependent history records inside an atomic transaction (verified pre-cleanup backup archived at `backups/savelix_crm_pre_cleanup_20261126_081831.dump`). The local database currently contains strictly **0 leads**.
- **Fresh Production Schema Invariant:** When migrations `001`, `002`, and `003` are executed against a fresh production database, they establish the complete authoritative schema with **zero records**. Company infrastructure engineers must **never import development database dumps** into production; the production environment must be initialized solely via `npm run db:migrate` and `create_admin.ts`.

### Tracking Mechanism
The migrator creates and manages a tracking table:
```sql
CREATE TABLE IF NOT EXISTS _migrations (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL UNIQUE,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

---

## 3. Fresh Database Migration Execution

Once PostgreSQL and `backend/api/.env` are configured (see [`DATABASE_SETUP.md`](./DATABASE_SETUP.md)):

```bash
# Navigate to repository root
cd /path/to/Savelix-FDKode

# Execute forward migrations across the database
npm run db:migrate
```

*Expected Terminal Output:*
```text
> @savelix/api@1.0.0 migrate:up
> node dist/db/migrator.js up

[INFO] Ensuring migration tracking table _migrations exists...
[INFO] Applying migration: 001_initial_schema.sql
[INFO] Applying migration: 002_custom_service_and_duplicate_prevention.sql
[INFO] Applying migration: 003_lead_source_and_entry_point_tracking.sql
[INFO] Migrations complete. Applied: 3
```

---

## 4. Existing Database Upgrade Procedure

When rolling out an application update with newly added migration files:

1. **Pre-Migration Safety Backup:**
   Always take an immediate snapshot before applying migrations:
   ```bash
   ./database/scripts/backup.sh backups/pre_upgrade
   ```
2. **Execute Migrations:**
   ```bash
   npm run db:migrate
   ```
   The runner checks `_migrations` and only applies migrations that have not yet been recorded. Each migration runs inside an **atomic database transaction (`BEGIN...COMMIT`)**. If any statement fails, the entire migration rolls back automatically, leaving the database clean.
3. **Verify Upgrade:**
   ```bash
   psql -h 127.0.0.1 -U savelix_app_user -d savelix_crm -c "SELECT id, name, applied_at FROM _migrations ORDER BY id ASC;"
   ```

---

## 5. Migration Rollback Procedure

If a deployed migration must be rolled back:

```bash
# Rolls back the single most recently applied migration
npm run db:rollback
```

*Expected Terminal Output:*
```text
[INFO] Reverting migration: 002_custom_service_and_duplicate_prevention.sql
[INFO] Rollback complete. Reverted: 002_custom_service_and_duplicate_prevention.sql
```

---

## 6. Initial Super-Admin Provisioning

After migrations complete on a fresh database, establish the initial `super_admin` account using the secure provisioning CLI:

```bash
cd /path/to/Savelix-FDKode/backend/api

# Run admin creation CLI (interactive or via flags)
npx tsx scripts/create_admin.ts \
  --email="admin@yourdomain.com" \
  --password="YourInitialSecurePassword123!" \
  --name="System Administrator" \
  --phone="+919876543210" \
  --role="super_admin"
```

*Output:*
```text
=============================================================================
SAVELIX CRM — Super Administrator Provisioning
=============================================================================
✓ User created successfully:
  ID:        c1a2b3c4-d5e6-7f8a-9b0c-1d2e3f4a5b6c
  Email:     admin@yourdomain.com
  Full Name: System Administrator
  Role:      super_admin
  Phone:     +919876543210

EMERGENCY BREAK-GLASS RECOVERY CODES:
-----------------------------------------------------------------------------
1: A1B2-C3D4-E5F6
2: G7H8-I9J0-K1L2
3: M3N4-O5P6-Q7R8
4: S9T0-U1V2-W3X4
5: Y5Z6-A7B8-C9D0
-----------------------------------------------------------------------------
SAVE THESE CODES IN A SECURE PASSWORD MANAGER. THEY WILL NOT BE SHOWN AGAIN.
```
