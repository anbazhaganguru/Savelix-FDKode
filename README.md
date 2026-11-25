# SAVELIX SYSTEM 2.0 — Master Repository & Deployment Manual

> Authoritative, single-repository codebase for **SAVELIX Psychiatric Clinic & Rehabilitation Centre**, unifying the public website, integrated CRM application, centralized REST API, PostgreSQL database administration, and operational runbooks.

---

## 1. System Architecture & Topology

The platform is consolidated inside a single repository:

* **Public Patient Website (`/`):** React 19, Tailwind CSS, Apple-inspired GSAP ScrollTrigger engine, Cloudflare Turnstile anti-bot verification.
* **Integrated CRM Application (`/crm/*`):** Executive overview, lead management, role-based access control (Admin / Coordinator), Machine-to-Machine Leads Monitoring shell, and Analytics Hub (Website, Instagram Graph API, Facebook Pages, YouTube Analytics).
* **Central Backend API (`backend/api`):** Node.js / Express ES module service providing cryptographic session management, Argon2id password hashing, AES-256-GCM clinical notes encryption, sliding-window rate limiting, and PostgreSQL connection pooling.
* **Shared Types (`packages/shared-types`):** Zod validation schemas and TypeScript contracts shared across services.
* **Authoritative Database:** External PostgreSQL 17+ service (`localhost:5432` / `savelix_crm`).
* **Database Administration (`database/`):** Guarded disaster recovery utilities (`backup.ps1`, `restore.ps1`, `backup.sh`, `restore.sh`).

---

## 2. Directory Structure

```text
Savelix-FDKode/
├── database/                 # Database administration, backup & guarded restore scripts
├── docs/                     # Architectural documentation, threat model, and owner runbooks
│   ├── deployment/           # Production handover guides
│   ├── owner-guide/          # Clinical operational manuals (passwords, OTP, audit log)
│   └── ...                   # API contracts, database schema dictionary, ADRs
├── packages/
│   └── shared-types/         # @savelix/shared-types (contracts & validation schemas)
├── public/                   # Static public assets (images, icons, heroes, favicons)
├── backend/
│   └── api/                  # @savelix/api (authoritative Node.js / Express backend)
│       ├── migrations/       # Authoritative SQL migrations (001, 002)
│       ├── scripts/          # Database provisioning & verification scripts
│       ├── src/              # Controllers, services, crypto, db, routes, middleware
│       ├── tests/            # Vitest unit & integration test suites
│       └── .env.example      # Backend environment variable template
├── src/                      # Unified Frontend Application (Vite / React 19)
│   ├── components/           # Public website UI components & TurnstileWidget
│   ├── crm/                  # Integrated CRM Application
│   │   ├── components/       # Layout, lead drawers, status modals
│   │   ├── pages/            # Dashboard, leads, monitoring, analytics hub
│   │   ├── services/         # API client, auth service, lead service
│   │   └── types/            # Local CRM TypeScript contracts
│   ├── pages/                # Website pages (Home, About, Services, Contact)
│   ├── services/             # leadSubmission.js (public lead ingestion client)
│   └── App.jsx               # Unified router mounting '/' and '/crm/*'
├── tests/                    # Frontend automated verification tests
├── .env.example              # Frontend environment variable template
├── .gitignore                # Merged repository ignore rules
├── AGENTS.md                 # Master Charter & Zero Synthetic Data Policy
├── package.json              # Monorepo workspaces & namespaced scripts
├── tsconfig.base.json        # Shared compiler options for backend & packages
└── vite.config.js            # Frontend build, dev proxy, and CSP configuration
```

---

## 3. Environment Variable Configuration

Real credentials must **never** be committed to version control. Copy templates before deployment:

### A. Frontend Environment (`.env.local`)
Create `.env.local` in repository root:
```ini
# Base path for deployment (e.g. '/' or custom domain)
VITE_BASE_PATH=/

# Central CRM API Base URL (public lead ingestion)
VITE_API_BASE_URL=https://api.savelixclinic.com/api/v1

# Cloudflare Turnstile Site Key (Public)
VITE_TURNSTILE_SITE_KEY=your_cloudflare_turnstile_site_key
```

### B. Backend Environment (`backend/api/.env`)
Create `backend/api/.env`:
```ini
NODE_ENV=production
PORT=4000
API_BASE_URL=https://api.savelixclinic.com
API_VERSION=v1

# PostgreSQL Connection (Port 5432)
DATABASE_URL=postgresql://savelix_app_user:REDACTED_PASSWORD@localhost:5432/savelix_crm?sslmode=disable
DATABASE_POOL_MIN=2
DATABASE_POOL_MAX=10

# CORS Allowed Origins (Comma-separated, HTTPS required in production)
CORS_ALLOWED_ORIGINS=https://savelixclinic.com

# 256-bit Cryptographic Secrets (min 32 characters)
SESSION_SECRET=GENERATE_HIGH_ENTROPY_32_BYTE_HEX_KEY
CSRF_SECRET=GENERATE_HIGH_ENTROPY_32_BYTE_HEX_KEY
SESSION_MAX_AGE_SECONDS=28800
COOKIE_SECURE=true
COOKIE_SAME_SITE=strict

# Two-Factor Authentication
ALLOW_LOCAL_CONSOLE_OTP=false
OTP_PROVIDER=console

# AES-256-GCM Clinical Notes Field-Level Encryption Key Ring
ACTIVE_ENCRYPTION_KEY_ID=kid_2026_v1
ENCRYPTION_KEY_RING={"kid_2026_v1":"64_HEX_CHARACTERS_32_BYTES_KEY"}

# Public Anti-Abuse & Turnstile Verification
RATE_LIMIT_WINDOW_MS=3600000
RATE_LIMIT_MAX_PUBLIC_SUBMISSIONS=5
TRUST_PROXY=1
TURNSTILE_SECRET_KEY=your_cloudflare_turnstile_secret_key

# SMTP Email Configuration (Password Reset Verification Codes)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your_sending_account@gmail.com
SMTP_PASSWORD=your_gmail_app_password
SMTP_FROM_EMAIL=no-reply@savelixclinic.com
```

---

## 4. Database Setup, Migrations & Disaster Recovery

### Initial Provisioning
Ensure PostgreSQL 17 is running on port 5432, then create the database:
```sql
CREATE DATABASE savelix_crm;
CREATE ROLE savelix_app_user WITH LOGIN PASSWORD 'your_secure_password';
GRANT ALL PRIVILEGES ON DATABASE savelix_crm TO savelix_app_user;
```

### Running Forward Migrations
Apply the authoritative schema (`001_initial_schema.sql` and `002_custom_service_and_duplicate_prevention.sql`):
```bash
npm run db:migrate
```

### Database Backup
Execute timestamped, compressed custom-format dumps to `backups/`:
```powershell
# Windows
.\database\backup.ps1

# Linux
./database/backup.sh
```

### Guarded Database Restoration
Restoration enforces safety gates preventing accidental production overwrite:
```powershell
# Windows (requires explicit confirmation if targeting savelix_crm)
.\database\restore.ps1 -BackupFile "backups\savelix_backup_TIMESTAMP.dump" -TargetDatabase "savelix_crm_test"

# Linux
./database/restore.sh -f "backups/savelix_backup_TIMESTAMP.dump" -d "savelix_crm_test"
```

---

## 5. Development & Production Build Commands

### Local Development
```bash
# Start frontend Vite development server (http://localhost:5173)
npm run dev

# Start backend Express API in watch mode (http://localhost:4000)
npm run dev:api
```

### Production Build
```bash
# Build shared types package
npm run build:types

# Build backend API (TypeScript emit to backend/api/dist)
npm run build:api

# Build frontend Single Page Application (emit to dist/)
npm run build

# Composite build (builds all components in topological order)
npm run build:all
```

---

## 6. Verification & Quality Assurance

```bash
# 1. Frontend Oxlint Linter
npm run lint

# 2. Frontend Automated Lead Submission Tests
npm run test:leads

# 3. Frontend Responsive & Sticky Navbar Tests
npm run test:navbar
npm run test:motion

# 4. Backend Unit & In-Memory Integration Test Suites
npm run test:api
```

### Production Health Check Probe
Once the backend API is running, verify system health:
```bash
curl -i http://localhost:4000/api/v1/public/health
```
Expected response:
```json
{
  "status": "pass",
  "version": "1.0.0",
  "database": "connected",
  "timestamp": "2026-11-24T14:40:00.000Z"
}
```

---

## 7. Hosting & Deployment Topologies

### Option A: Unified Nginx Reverse Proxy (Recommended)
Deploy static assets from `dist/` directly via Nginx, and proxy `/api/v1/` to the backend process running under systemd or PM2 on port 4000:
```nginx
server {
    listen 443 ssl http2;
    server_name savelixclinic.com;

    # Static Frontend SPA
    location / {
        root /var/www/savelix/dist;
        try_files $uri $uri/ /index.html;
    }

    # Central Backend API
    location /api/v1/ {
        proxy_pass http://127.0.0.1:4000/api/v1/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Option B: Decoupled Cloud Architecture
* **Frontend:** Deployed to Cloudflare Pages / AWS S3 / Vercel from root `dist/` with `VITE_API_BASE_URL` pointed to the API domain.
* **Backend:** Containerized Node.js service running `node dist/server.js` with access to PostgreSQL.
