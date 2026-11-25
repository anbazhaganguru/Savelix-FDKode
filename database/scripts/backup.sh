#!/usr/bin/env bash
# ==============================================================================
# SAVELIX SYSTEM 2.0 — Safe Database Backup Script (Bash / Linux)
# ==============================================================================
set -euo pipefail

BACKUP_DIR="${1:-backups}"
DB_HOST="${PGHOST:-localhost}"
DB_PORT="${PGPORT:-5432}"
DB_NAME="${PGDATABASE:-savelix_crm}"
DB_USER="${PGUSER:-postgres}"

# Parse DATABASE_URL if defined
if [ -n "${DATABASE_URL:-}" ]; then
  # regex parse url
  proto="$(echo "$DATABASE_URL" | grep :// | sed -e's,^\(.*://\).*,\1,g')"
  url="$(echo "$DATABASE_URL" | sed -e"s,$proto,,g")"
  userpass="$(echo "$url" | grep @ | cut -d@ -f1 || true)"
  if [ -n "$userpass" ]; then
    DB_USER="$(echo "$userpass" | cut -d: -f1)"
  fi
  hostport="$(echo "$url" | sed -e"s,$userpass@,,g" | cut -d/ -f1)"
  DB_HOST="$(echo "$hostport" | cut -d: -f1)"
  if echo "$hostport" | grep -q :; then
    DB_PORT="$(echo "$hostport" | cut -d: -f2)"
  fi
  DB_NAME="$(echo "$url" | grep / | cut -d/ -f2- | cut -d? -f1)"
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
TARGET_DIR="$REPO_ROOT/$BACKUP_DIR"

mkdir -p "$TARGET_DIR"

TIMESTAMP="$(date +"%Y%m%d_%H%M%S")"
BACKUP_FILE="$TARGET_DIR/savelix_${DB_NAME}_backup_${TIMESTAMP}.dump"

echo "============================================================"
echo " SAVELIX CRM Platform — Database Backup Utility (Linux)"
echo "============================================================"
echo "[Target] Database: '$DB_NAME' on $DB_HOST:$DB_PORT"
echo "[Target] User:     '$DB_USER'"
echo "[Target] File:     '$BACKUP_FILE'"

pg_dump \
  -h "$DB_HOST" \
  -p "$DB_PORT" \
  -U "$DB_USER" \
  -d "$DB_NAME" \
  -F c \
  -b \
  -v \
  -f "$BACKUP_FILE"

if [ ! -s "$BACKUP_FILE" ]; then
  echo "Error: Backup output file is missing or 0 bytes." >&2
  exit 1
fi

echo "✓ Backup completed successfully: $BACKUP_FILE"
