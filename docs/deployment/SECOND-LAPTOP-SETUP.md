# SAVELIX CRM Platform — Fresh Machine Setup & Portability Runbook

**Document Version:** 1.0.0  
**Target Environment:** Fresh Windows Laptop (Windows 10 / 11 64-bit)  
**Repository URL:** `https://github.com/anbazhaganguru/SAVELIX-CRM-PLATFORM`  
**Governing Standard:** `AGENTS.md` (Reproducibility, Security by Design, Verified Working Software)

---

## 1. System Requirements & Prerequisites

Before cloning the repository on a second laptop, verify the following prerequisites are installed:

| Component | Minimum Version | Recommended Version | Verification Command |
| :--- | :--- | :--- | :--- |
| **Operating System** | Windows 10 (Build 19041+) | Windows 11 (64-bit) | `[System.Environment]::OSVersion` |
| **Git for Windows** | Git 2.40+ | Latest Stable | `git --version` |
| **Node.js** | **v20.6.0+** *(Required for native ESM & env loading)* | **Node.js v22.x LTS** | `node -v` |
| **npm** | npm 10.0+ | npm 10.9+ | `npm -v` |
| **PostgreSQL** | PostgreSQL 15 | **PostgreSQL 16 or 17** | `psql --version` |
| **Shell** | Windows PowerShell 5.1 | PowerShell 7+ | `$PSVersionTable.PSVersion` |

> [!IMPORTANT]
> **Node.js Version Requirement:** Node.js version **20.6.0 or higher is strictly required** because the API runtime and migration runner rely on native `process.loadEnvFile()` and modern ECMAScript module resolution without external dotenv dependencies.

---

## 2. Port Availability Checklist

Ensure the following local TCP ports are free before starting:

- **Port 5432:** Authoritative PostgreSQL Server (or 5433 if custom port configured)
- **Port 4000:** Central Express API Backend
- **Port 5174:** Vite CRM Frontend Dev Server

To check port availability in PowerShell:
```powershell
Get-NetTCPConnection -LocalPort 4000, 5174, 5432 -ErrorAction SilentlyContinue
```
*(If no output is returned, all three ports are available).*

---

## 3. Step-by-Step Installation Procedure

### Step 3.1: Clone the Repository

Open PowerShell and navigate to your development folder (e.g. `C:\Users\<YourUser>\`):

```powershell
git clone https://github.com/anbazhaganguru/SAVELIX-CRM-PLATFORM.git
cd SAVELIX-CRM-PLATFORM
```

---

### Step 3.2: Install Dependencies from Root

Install all dependencies across the entire monorepo with a single command from the root directory:

```powershell
npm install
```

This installs dependencies for all three workspaces:
1. `packages/shared-types` (Zod schemas, shared interfaces)
2. `backend/api` (Central API, PostgreSQL pool, authentication, cryptography)
3. `apps/crm` (React 19 + Vite CRM Admin UI)

---

### Step 3.3: Configure Environment Variables

Create your local `.env` file by copying the tracked template:

```powershell
Copy-Item .env.example .env
```
*(On Linux/macOS or Git Bash: `cp .env.example .env`)*

#### Essential Local Settings in `.env`:
Open `.env` in an editor (e.g., VS Code or Notepad) and verify:
1. **`DATABASE_URL`**: Update with your PostgreSQL credentials:
   ```env
   DATABASE_URL=postgresql://postgres:YourPostgresPassword@localhost:5432/savelix_crm?sslmode=disable
   ```
2. **`NODE_ENV`**: Set to `development`.
3. **`ALLOW_LOCAL_CONSOLE_OTP`**: Set to `true` (prints OTP codes directly to terminal for easy login).
4. **`COOKIE_SECURE`**: Set to `false` (permits HTTP cookies on `localhost`).

*(For full documentation of all 26 variables, see [`docs/ENVIRONMENT-VARIABLES.md`](./ENVIRONMENT-VARIABLES.md)).*

---

### Step 3.4: Provision Local PostgreSQL Database & Migrations

If you have not already created the `savelix_crm` database, follow [`docs/LOCAL-DATABASE-SETUP.md`](../database/LOCAL-DATABASE-SETUP.md).

Quick setup via `psql`:
```powershell
psql -U postgres -h localhost -p 5432 -c "CREATE DATABASE savelix_crm;"
psql -U postgres -h localhost -p 5432 -d savelix_crm -c "CREATE EXTENSION IF NOT EXISTS \"uuid-ossp\"; CREATE EXTENSION IF NOT EXISTS \"pgcrypto\";"
```

Once the database exists, run all migrations in the correct sequence:

```powershell
npm run db:migrate
```

*(Expected output: `[INFO] Applying migration: 001_initial_schema.sql`)*

---

### Step 3.5: Provision the First Super Admin Account

Create your primary administrator account without hardcoding credentials in Git:

```powershell
npx tsx backend/api/scripts/create_admin.ts --email=adminsavelix@gmail.com --password="YourSecurePassword123!" --name="Dr. Director" --phone="+919876543210"
```

#### What this command does:
1. Validates email and phone (E.164 format).
2. Hashes password using **Argon2id** (64MB memory, 3 iterations, 4 parallelism).
3. Inserts or updates the administrator in `users` with `role = 'super_admin'`.
4. Generates **5 cryptographically random single-use recovery codes** (e.g. `XXXX-XXXX-XX`), hashes them with SHA-256, and stores them in `user_recovery_codes`.
5. Prints the recovery codes once to your terminal.

> [!CAUTION]
> **Store Recovery Codes:** Immediately copy the 5 displayed recovery codes and store them in your secure password manager. They cannot be retrieved again once the command finishes.

---

### Step 3.6: Build All Packages

Verify that TypeScript compilation and asset bundling succeed across all workspaces:

```powershell
npm run build
```

*(Build order: `@savelix/shared-types` $\rightarrow$ `@savelix/api` $\rightarrow$ `@savelix/crm`).*

---

### Step 3.7: Run Automated Tests

Execute the complete test suite across the repository:

```powershell
npm test
```

Expected output:
- `@savelix/api`: 15 test files passed (98 tests)
- `@savelix/crm`: 4 test files passed (29 tests)
- **Total: 127 automated tests passing (100%)**

---

## 4. Starting Local Development Servers

Open two separate PowerShell terminal windows:

### Terminal 1: Start Backend API
```powershell
npm run dev:api
```
- **Listening URL:** `http://localhost:4000`
- **Health Check:** `http://localhost:4000/api/v1/public/health`

### Terminal 2: Start CRM Frontend
```powershell
npm run dev:crm
```
- **Listening URL:** `http://localhost:5174`
- **Proxy:** Vite automatically proxies all `/api` requests to `http://localhost:4000`.

---

## 5. Local Verification & Sanity Checks

### Verification 1: Backend API Health
In a terminal, test the API health endpoint:
```powershell
Invoke-RestMethod -Uri http://localhost:4000/api/v1/public/health
```
**Expected Response:**
```json
{
  "status": "pass",
  "version": "1.0.0",
  "database": "connected",
  "timestamp": "2026-10-30T..."
}
```

### Verification 2: CRM Dashboard Login
1. Open your browser and navigate to: `http://localhost:5174`
2. You will be redirected to `http://localhost:5174/login`.
3. Enter your provisioned Super Admin credentials:
   - **Email:** `adminsavelix@gmail.com`
   - **Password:** `YourSecurePassword123!`
4. Click **Sign In**.
5. **Expected Result:**
   - Normal login succeeds with credentials only (no OTP challenge required).
   - Server sets an `HttpOnly`, `SameSite=Strict` session cookie.
   - You are redirected to `/dashboard/leads`.

### Verification 3: Leads Triage & Details
1. In the CRM sidebar, click **Leads**.
2. Verify search, status filters (`All`, `New`, `Contacted`, `Follow-up`, etc.), and pagination work.
3. Click a lead row to open the slide-over details panel and view the status history timeline.

---

## 6. Portability Blockers, Gotchas & Troubleshooting

### Gotcha 1: PowerShell Script Execution Policy
- **Symptom:** `npm` or `tsx` errors stating `running scripts is disabled on this system`.
- **Fix:** In an Administrator PowerShell terminal, run:
  ```powershell
  Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
  ```

### Gotcha 2: Node.js Native Module Compilation (`@node-rs/argon2`)
- **Note:** `@node-rs/argon2` provides prebuilt native binaries for Windows x64. It does **not** require Visual Studio C++ build tools or python-gyp. If you encounter issues on an ARM64 Windows machine, ensure you are running the Node.js x64 or ARM64 native build.

### Gotcha 3: Git CRLF Line Endings
- **Note:** On Windows, Git may convert LF to CRLF. The repository includes an explicit `.gitattributes` or `.gitignore` preserving script integrity. To ensure consistent behavior:
  ```powershell
  git config core.autocrlf true
  ```

### Gotcha 4: Production Telecom (DLT) Prerequisite
- **Note:** In local development, `ALLOW_LOCAL_CONSOLE_OTP=true` and `OTP_PROVIDER=console` bypass SMS gateway requirements. Before deploying to production in India, the business owner must register on an Indian Telecom DLT portal (e.g. Jio, Airtel, Vodafone Idea) to obtain Principal Entity ID, Sender Header, and approved OTP SMS Templates under TRAI regulations.

