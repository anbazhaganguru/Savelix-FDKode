#!/usr/bin/env bash
# ==============================================================================
# SAVELIX SYSTEM 2.0 — Guarded Database Restore Utility (Bash / Linux)
# ==============================================================================
set -euo pipefail

BACKUP_FILE=""
TARGET_DB=""
DB_HOST="${PGHOST:-localhost}"
DB_PORT="${PGPORT:-5432}"
DB_USER="${PGUSER:-postgres}"
FORCE_OVERWRITE=false

while [[ $# -gt 0 ]]; do
  case $1 in
    -f|--file)
      BACKUP_FILE="$2"
      shift 2
      ;;
    -d|--database)
      TARGET_DB="$2"
      shift 2
      ;;
    -h|--host)
      DB_HOST="$2"
      shift 2
      ;;
    -p|--port)
      DB_PORT="$2"
      shift 2
      ;;
    -u|--user)
      DB_USER="$2"
      shift 2
      ;;
    --force-production-overwrite)
      FORCE_OVERWRITE=true
      shift
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [ -z "$BACKUP_FILE" ] || [ -z "$TARGET_DB" ]; then
  echo "Usage: $0 -f <backup_file.dump> -d <target_database> [--force-production-overwrite]" >&2
  exit 1
fi

echo "============================================================"
echo " SAVELIX CRM Platform — Guarded Database Restore Utility (Linux)"
echo "============================================================"

# Safety Gate 1: Backup File Validation
if [ ! -f "$BACKUP_FILE" ]; then
  echo "SAFETY ABORT [Gate 1]: Specified backup file does not exist: '$BACKUP_FILE'" >&2
  exit 1
fi

if [ ! -s "$BACKUP_FILE" ]; then
  echo "SAFETY ABORT [Gate 1]: Specified backup file is empty (< 1 byte)." >&2
  exit 1
fi

HEADER="$(head -c 5 "$BACKUP_FILE")"
if [ "$HEADER" != "PGDMP" ]; then
  echo "SAFETY ABORT [Gate 1]: File is not a valid PostgreSQL custom-format archive (expected PGDMP, got '$HEADER')." >&2
  exit 1
fi
echo "[Gate 1 PASS] Backup file integrity validated: '$BACKUP_FILE'"

# Safety Gate 2 & 3: Production Overwrite Guard
if [ "$TARGET_DB" = "savelix_crm" ] && [ "$FORCE_OVERWRITE" != "true" ]; then
  echo ""
  echo "[ALERT] You are attempting to restore directly to the PRODUCTION database ('savelix_crm')!"
  echo "Restoration will DROP and RECREATE all tables, obliterating all current records."
  read -r -p "Type 'CONFIRM_OVERWRITE_PRODUCTION_SAVELIX_CRM' to proceed: " CONFIRMATION
  if [ "$CONFIRMATION" != "CONFIRM_OVERWRITE_PRODUCTION_SAVELIX_CRM" ]; then
    echo "SAFETY ABORT [Gate 3]: Confirmation not provided. Aborting." >&2
    exit 1
  fi
fi
echo "[Gate 3 PASS] Target authorization confirmed: '$TARGET_DB'"

echo "[IMPORTANT] Ensure backend daemons are stopped before running restore."
echo "[Exec] Invoking pg_restore on '$TARGET_DB'..."

pg_restore \
  -h "$DB_HOST" \
  -p "$DB_PORT" \
  -U "$DB_USER" \
  -d "$TARGET_DB" \
  -c \
  -v \
  --exit-on-error \
  "$BACKUP_FILE"

echo "✓ Database restoration complete: '$TARGET_DB' restored from '$BACKUP_FILE'."
