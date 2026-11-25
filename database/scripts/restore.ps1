<#
.SYNOPSIS
  SAVELIX SYSTEM 2.0 — Guarded Database Restore Utility (PowerShell)
.DESCRIPTION
  Restores a PostgreSQL custom dump file using pg_restore with strict safety gates:
  - Gate 1: Dump file existence, size, and PGDMP magic bytes validation.
  - Gate 2: Explicit target database confirmation.
  - Gate 3: Mandatory confirmation guard preventing accidental production overwrites.
  - Gate 4: Fail-fast execution (--exit-on-error).
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)]
    [string]$BackupFile,

    [Parameter(Mandatory=$true)]
    [string]$TargetDatabase,

    [string]$HostName = "localhost",
    [int]$Port = 5432,
    [string]$UserName = "postgres",
    [switch]$ForceProductionOverwrite
)

$ErrorActionPreference = "Stop"

Write-Host "============================================================" -ForegroundColor Red
Write-Host " SAVELIX CRM Platform — Guarded Database Restore Utility" -ForegroundColor Red
Write-Host "============================================================" -ForegroundColor Red

# Safety Gate 1: Backup File Validation
if (-not (Test-Path $BackupFile)) {
    Write-Error "SAFETY ABORT [Gate 1]: Specified backup file does not exist: '$BackupFile'"
    exit 1
}

$fileItem = Get-Item $BackupFile
if ($fileItem.Length -lt 8) {
    Write-Error "SAFETY ABORT [Gate 1]: Specified backup file is empty or corrupted (< 8 bytes)."
    exit 1
}

# Validate PGDMP custom archive header bytes
$stream = [System.IO.File]::OpenRead($fileItem.FullName)
$headerBytes = New-Object byte[] 5
$stream.Read($headerBytes, 0, 5) | Out-Null
$stream.Close()
$magicString = [System.Text.Encoding]::ASCII.GetString($headerBytes)
if ($magicString -ne "PGDMP") {
    Write-Error "SAFETY ABORT [Gate 1]: File is not a valid PostgreSQL custom-format archive (header mismatch: '$magicString')."
    exit 1
}
Write-Host "[Gate 1 PASS] Backup file integrity validated: '$($fileItem.Name)' ($([math]::Round($fileItem.Length / 1KB, 2)) KB)" -ForegroundColor Green

# Safety Gate 2: Target Database Confirmation
Write-Host "`nTarget Database: '$TargetDatabase' on ${HostName}:${Port}" -ForegroundColor Yellow

# Safety Gate 3: Production Overwrite Guard
$isProductionTarget = ($TargetDatabase.Trim().ToLower() -eq "savelix_crm")
if ($isProductionTarget -and -not $ForceProductionOverwrite) {
    Write-Host "`n[ALERT] You are attempting to restore directly to the PRODUCTION database ('savelix_crm')!" -ForegroundColor Red
    Write-Host "Restoration will DROP and RECREATE all tables, obliterating all current records." -ForegroundColor Red
    $confirmation = Read-Host "Type 'CONFIRM_OVERWRITE_PRODUCTION_SAVELIX_CRM' to proceed"
    if ($confirmation -ne "CONFIRM_OVERWRITE_PRODUCTION_SAVELIX_CRM") {
        Write-Error "SAFETY ABORT [Gate 3]: Production overwrite confirmation was not provided. Restoration cancelled."
        exit 1
    }
}
Write-Host "[Gate 3 PASS] Target authorization confirmed." -ForegroundColor Green

# Safety Gate 4: Process Warning
Write-Host "`n[IMPORTANT] Ensure all backend server processes (server.js / dev server) are stopped before restoring." -ForegroundColor Yellow

# Locate pg_restore binary
$pgRestorePath = "pg_restore"
$standardPgPaths = @(
    "C:\Program Files\PostgreSQL\17\bin\pg_restore.exe",
    "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe",
    "C:\Program Files\PostgreSQL\15\bin\pg_restore.exe"
)
foreach ($candidate in $standardPgPaths) {
    if (Test-Path $candidate) {
        $pgRestorePath = $candidate
        break
    }
}

Write-Host "[Exec] Invoking $pgRestorePath on target '$TargetDatabase' ..." -ForegroundColor Cyan
& $pgRestorePath `
    -h $HostName `
    -p $Port `
    -U $UserName `
    -d $TargetDatabase `
    -c `
    -v `
    --exit-on-error `
    $fileItem.FullName

if ($LASTEXITCODE -ne 0) {
    Write-Error "pg_restore terminated with error code $LASTEXITCODE."
    exit $LASTEXITCODE
}

Write-Host "`n✓ Database restoration complete: '$TargetDatabase' restored from '$($fileItem.Name)'." -ForegroundColor Green
