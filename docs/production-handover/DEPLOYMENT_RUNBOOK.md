# SAVELIX SYSTEM 2.0 — Production Deployment Runbook

This runbook provides the complete, step-by-step instructions for deploying, configuring, and maintaining the **SAVELIX SYSTEM 2.0** production application on the company's internal server infrastructure.

---

## 1. Deployment Topology & Architecture

The standard production deployment model provisions the Node.js backend API and PostgreSQL database on internal server infrastructure, fronted by an Nginx reverse proxy serving TLS termination and static frontend assets:

```mermaid
flowchart TD
    Internet([Public Internet]) -->|HTTPS:443| Nginx[Nginx Reverse Proxy & Static Web Server]

    subgraph HostServer ["Production Host Server (Ubuntu 22.04 / 24.04 LTS)"]
        Nginx -->|Static Assets| Dist["Frontend SPA (/var/www/savelix/dist)"]
        Nginx -->|Reverse Proxy /api/v1| API["Node.js Express API (localhost:4000)"]
        API -->|savelix-api.service| Systemd[Systemd Process Supervisor]
        API -->|TCP / UNIX Socket| DB[("PostgreSQL 16 / 17 (localhost:5432)")]
    end
```

---

## 2. Pre-Deployment Infrastructure Checklist

Before initiating deployment, verify that the target server satisfies the following requirements:

- [ ] **Operating System:** Ubuntu 22.04 LTS or 24.04 LTS (x86_64 or ARM64)
- [ ] **Node.js:** Node.js 22 LTS installed (`node -v` $\ge$ `v22.0.0`)
- [ ] **npm:** npm installed (`npm -v` $\ge$ `10.0.0`)
- [ ] **PostgreSQL:** PostgreSQL 16 or 17 installed and active (`systemctl status postgresql`)
- [ ] **Nginx:** Nginx installed (`nginx -v` $\ge$ `1.20`)
- [ ] **Certbot / SSL:** Valid TLS certificate obtained (Let's Encrypt or corporate enterprise CA)
- [ ] **Domain & DNS:** DNS A/AAAA records point to the server public IP
- [ ] **Firewall (UFW):** Ports 80 and 443 open; port 4000 and 5432 blocked externally

---

## 3. Step-by-Step Deployment Procedure

### Step 1: Code Extraction & Directory Setup

Clone or copy the application source tree to the designated application deployment path (e.g. `/var/www/savelix`):

```bash
# Create application directory
sudo mkdir -p /var/www/savelix
sudo chown -R $USER:$USER /var/www/savelix

# Clone repository or copy code release package
cd /var/www/savelix
# (git clone or extract release archive here)
```

Verify directory structure:
```bash
ls -la
# Confirms package.json, backend/, src/, packages/, docs/ are present
```

---

### Step 2: Install Dependencies

Execute a clean, deterministic package installation using `npm ci`:

```bash
cd /var/www/savelix
npm ci
```

---

### Step 3: Configure Environment Variables

Create the production environment file at `/var/www/savelix/backend/api/.env` using the template provided in [ENVIRONMENT_VARIABLES.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/ENVIRONMENT_VARIABLES.md).

```bash
# Copy example file
cp /var/www/savelix/backend/api/.env.example /var/www/savelix/backend/api/.env

# Restrict permissions so only the application user can read it
chmod 600 /var/www/savelix/backend/api/.env
```

Edit `/var/www/savelix/backend/api/.env` and populate:
1. `DATABASE_URL`: `postgresql://savelix_app_user:<STRONG_DB_PASSWORD>@127.0.0.1:5432/savelix_crm?sslmode=disable`
2. `CSRF_SECRET`: Generated 64-character random hex string (`openssl rand -hex 32`)
3. `ENCRYPTION_KEY_RING`: JSON object with active 256-bit encryption key
4. `ACTIVE_ENCRYPTION_KEY_ID`: Matching key ID (e.g. `key_2026_a`)
5. `CORS_ALLOWED_ORIGINS`: Your actual frontend domain(s) (e.g. `https://savelixclinic.com,https://crm.savelixclinic.com`)
6. `SMTP_*`: Corporate mail server credentials for OTP delivery
7. `TURNSTILE_SECRET_KEY`: Cloudflare Turnstile secret key

---

### Step 4: Initialize PostgreSQL Database & Run Migrations

Follow the instructions in [DATABASE_SETUP.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DATABASE_SETUP.md) to create the database, extensions, and user:

```bash
# 1. Connect as postgres superuser and run setup script
sudo -u postgres psql -f /var/www/savelix/backend/api/db/init_db.sql

# 2. Run automated schema migrations
npm run db:migrate
```

Expected output:
```text
[MIGRATOR] Connected to database: savelix_crm on 127.0.0.1:5432
[MIGRATOR] Executing migration: 001_initial_schema.sql ...
[MIGRATOR] Migration 001_initial_schema.sql applied successfully.
[MIGRATOR] Executing migration: 002_custom_service_and_duplicate_prevention.sql ...
[MIGRATOR] Migration 002_custom_service_and_duplicate_prevention.sql applied successfully.
[MIGRATOR] All pending migrations successfully applied.
```

---

### Step 5: Provision the Initial Super-Administrator Account

Seed the first administrator account to allow staff to access the CRM portal:

```bash
npm run create-admin
```

The interactive prompt will request:
- **Full Name:** `Chief Medical Officer`
- **Email:** `admin@savelixclinic.com`
- **Password:** *(Minimum 12 characters, secure)*

The CLI output will display the user UUID and 5 break-glass emergency recovery codes:
```text
============================================================
EMERGENCY RECOVERY CODES FOR admin@savelixclinic.com
Store these in a secure password manager or physical vault:
  1: A9B2-C3D4-E5
  2: F6G7-H8J9-K1
  ...
============================================================
```

---

### Step 6: Build the Production Application

Compile all TypeScript packages, the Node.js API backend, and the Vite frontend:

```bash
# 1. Compile shared types package
npm run build:types

# 2. Compile Express backend API to JavaScript in backend/api/dist
npm run build:api

# 3. Compile frontend single-page application into dist/
# (VITE_API_BASE_URL must point to your production API URL)
VITE_API_BASE_URL="https://savelixclinic.com/api/v1" npm run build
```

Verify that the build outputs exist:
- `backend/api/dist/index.js`
- `dist/index.html`
- `dist/assets/*.js` and `dist/assets/*.css`

---

### Step 7: Configure Systemd Service (`savelix-api.service`)

Create a dedicated systemd service to manage the Node.js backend daemon with automatic recovery and process sandboxing.

Create the file `/etc/systemd/system/savelix-api.service`:

```ini
[Unit]
Description=SAVELIX SYSTEM 2.0 Backend API Service
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=simple
User=www-data
Group=www-data
WorkingDirectory=/var/www/savelix/backend/api
EnvironmentFile=/var/www/savelix/backend/api/.env
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=5s

# Security Hardening Directives
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/www/savelix/backend/api
PrivateTmp=true
ProtectKernelTunables=true
ProtectControlGroups=true
LimitNOFILE=65536

# Logging
StandardOutput=journal
StandardError=journal
SyslogIdentifier=savelix-api

[Install]
WantedBy=multi-user.target
```

Ensure permissions are set:
```bash
sudo chown -R www-data:www-data /var/www/savelix
sudo chmod 600 /var/www/savelix/backend/api/.env
```

Enable and start the service:
```bash
sudo systemctl daemon-reload
sudo systemctl enable savelix-api
sudo systemctl start savelix-api
sudo systemctl status savelix-api
```

Check logs to verify clean startup:
```bash
journalctl -u savelix-api -n 50 --no-pager
```

Expected log output:
```text
{"level":"info","message":"SAVELIX SYSTEM 2.0 API server listening on port 4000 in production mode"}
{"level":"info","message":"PostgreSQL connection pool initialized (127.0.0.1:5432/savelix_crm)"}
```

---

### Step 8: Configure Nginx Reverse Proxy & TLS

Create the Nginx server configuration block at `/etc/nginx/sites-available/savelix.conf`:

```nginx
# Rate limiting zone for public endpoints
limit_req_zone $binary_remote_addr zone=savelix_public:10m rate=10r/m;

server {
    listen 80;
    listen [::]:80;
    server_name savelixclinic.com www.savelixclinic.com;

    # Redirect all plain HTTP traffic to HTTPS
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name savelixclinic.com www.savelixclinic.com;

    # SSL Certificates (Managed by Let's Encrypt / Certbot)
    ssl_certificate /etc/letsencrypt/live/savelixclinic.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/savelixclinic.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 1d;

    # Security Headers
    add_header X-Frame-Options "DENY" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    # Root Directory for Static Frontend Assets
    root /var/www/savelix/dist;
    index index.html;

    # Frontend Single Page Application (SPA) Routing
    location / {
        try_files $uri $uri/ /index.html;
        expires -1;
    }

    # Static Asset Long-Term Caching
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        access_log off;
    }

    # Reverse Proxy to Express Backend API
    location /api/v1/ {
        proxy_pass http://127.0.0.1:4000/api/v1/;
        proxy_http_version 1.1;

        # Header Forwarding for Client IP and Protocol Resolution
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Timeouts and Buffers
        proxy_connect_timeout 10s;
        proxy_read_timeout 30s;
        proxy_send_timeout 30s;
        client_max_body_size 100k;
    }

    # Public Lead Ingestion Rate Limiting
    location /api/v1/public/leads {
        limit_req zone=savelix_public burst=5 nodelay;
        proxy_pass http://127.0.0.1:4000/api/v1/public/leads;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Enable the configuration and reload Nginx:
```bash
sudo ln -sf /etc/nginx/sites-available/savelix.conf /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

---

## 4. Post-Deployment Verification & Smoke Tests

Execute these verification checks immediately following deployment:

### 1. Backend Liveness & Database Connectivity
```bash
curl -i https://savelixclinic.com/api/v1/public/health
```
**Expected Response:** HTTP 200 OK with `{"status":"pass","database":"connected"}`.

### 2. Website & CRM Single-Page Routing
- Open `https://savelixclinic.com` in a browser. Confirm home page renders and assets load without 404s.
- Navigate directly to `https://savelixclinic.com/crm`. Confirm CRM login screen renders.
- Perform a hard refresh (`Ctrl + F5`) on `/crm`. Confirm Nginx correctly returns `index.html` without 404.

### 3. Staff Authentication Flow
- Log in using the admin account created in Step 5.
- Confirm OTP email arrives in inbox.
- Enter OTP code and verify dashboard loads KPI metrics.

---

## 5. Maintenance, Upgrades & Rollbacks

### 5.1 Routine Application Upgrades
To deploy code updates with zero downtime:

```bash
cd /var/www/savelix

# 1. Pull latest verified release
git fetch origin && git checkout v2.1.0

# 2. Install any updated dependencies
npm ci

# 3. Apply any new database migrations
npm run db:migrate

# 4. Rebuild types, backend, and frontend
npm run build:types
npm run build:api
VITE_API_BASE_URL="https://savelixclinic.com/api/v1" npm run build

# 5. Restart backend daemon
sudo systemctl restart savelix-api

# 6. Verify health
curl -s http://127.0.0.1:4000/api/v1/public/health | grep '"status":"pass"'
```

### 5.2 Rollback Procedure
If an issue occurs post-deployment:

```bash
cd /var/www/savelix

# 1. Check out previous release tag or commit
git checkout <PREVIOUS_COMMIT_HASH>

# 2. Rebuild
npm ci
npm run build:types
npm run build:api
VITE_API_BASE_URL="https://savelixclinic.com/api/v1" npm run build

# 3. Restart service
sudo systemctl restart savelix-api
```
*(Note: If a database migration needs to be rolled back, refer to [DATABASE_MIGRATIONS.md](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DATABASE_MIGRATIONS.md) Section 5).*
