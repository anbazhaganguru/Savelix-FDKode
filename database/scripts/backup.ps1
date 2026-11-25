<#
.SYNOPSIS
  SAVELIX SYSTEM 2.0 — Safe Database Backup Script (PowerShell)
.DESCRIPTION
  Creates a timestamped custom-format compressed PostgreSQL database dump using pg_dump.
  Reads connection configuration from DATABASE_URL or parameters.
#>

[CmdletBinding()]
param(
    [string]$BackupDir = "backups",
    [string]$DatabaseName,
    [string]$HostName,
    [int]$Port = 0,
    [string]$UserName
)

$ErrorActionPreference = "Stop"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host " SAVELIX CRM Platform — Database Backup Utility" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

# Parse DATABASE_URL if individual connection parameters are omitted
if ($env:DATABASE_URL -and (-not $DatabaseName -or -not $HostName)) {
    try {
        $uri = [System.Uri]$env:DATABASE_URL.Replace("postgresql://", "http://").Replace("postgres://", "http://")
        if (-not $HostName -and $uri.Host) { $HostName = $uri.Host }
        if ($Port -eq 0 -and $uri.Port -gt 0) { $Port = $uri.Port }
        if (-not $DatabaseName -and $uri.AbsolutePath) { $DatabaseName = $uri.AbsolutePath.TrimStart('/') }
        if (-not $UserName -and $uri.UserInfo) {
            $userParts = $uri.UserInfo.Split(':')
            $UserName = $userParts[0]
        }
    } catch {
        Write-Warning "Could not parse DATABASE_URL. Using standard defaults."
    }
}

# Apply authoritative defaults
if (-not $HostName) { $HostName = "localhost" }
if ($Port -le 0) { $Port = 5432 }
if (-not $DatabaseName) { $DatabaseName = "savelix_crm" }
if (-not $UserName) { $UserName = "postgres" }

# Resolve backup directory relative to repository root (two levels up from database/scripts)
$repoRoot = Split-Path (Split-Path -Path $PSScriptRoot -Parent) -Parent
$targetBackupDir = if ([System.IO.Path]::IsPathRooted($BackupDir)) { $BackupDir } else { Join-Path $repoRoot $BackupDir }

if (-not (Test-Path $targetBackupDir)) {
    New-Item -ItemType Directory -Path $targetBackupDir -Force | Out-Null
    Write-Host "[Info] Created backup directory: $targetBackupDir" -ForegroundColor Gray
}

# Timestamped filename
$timestamp = (Get-Date).ToString("yyyyMMdd_HHmmss")
$backupFileName = "savelix_${DatabaseName}_backup_${timestamp}.dump"
$backupFilePath = Join-Path $targetBackupDir $backupFileName

Write-Host "[Target] Database: '$DatabaseName' on ${HostName}:${Port}" -ForegroundColor Gray
Write-Host "[Target] User:     '$UserName'" -ForegroundColor Gray
Write-Host "[Target] File:     '$backupFilePath'" -ForegroundColor Gray

# Locate pg_dump binary
$pgDumpPath = "pg_dump"
$standardPgPaths = @(
    "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe",
    "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe",
    "C:\Program Files\PostgreSQL\15\bin\pg_dump.exe"
)
foreach ($candidate in $standardPgPaths) {
    if (Test-Path $candidate) {
        $pgDumpPath = $candidate
        break
    }
}

Write-Host "[Exec] Invoking $pgDumpPath ..." -ForegroundColor Cyan
& $pgDumpPath `
    -h $HostName `
    -p $Port `
    -U $UserName `
    -d $DatabaseName `
    -F c `
    -b `
    -v `
    -f $backupFilePath

if ($LASTEXITCODE -ne 0) {
    Write-Error "pg_dump failed with exit code $LASTEXITCODE."
    exit $LASTEXITCODE
}

if (-not (Test-Path $backupFilePath) -or (Get-Item $backupFilePath).Length -eq 0) {
    Write-Error "Backup failed: output file is missing or 0 bytes."
    exit 1
}

$fileSizeKb = [math]::Round((Get-Item $backupFilePath).Length / 1KB, 2)
Write-Host "`n✓ Backup completed successfully! ($fileSizeKb KB)" -ForegroundColor Green
Write-Host "✓ Location: $backupFilePath`n" -ForegroundColor Green
