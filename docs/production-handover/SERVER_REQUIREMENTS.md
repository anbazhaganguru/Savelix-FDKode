# SAVELIX SYSTEM 2.0 — Production Server Requirements & Sizing Guide

**Target Audience:** Systems Engineers, Network Administrators, SREs
**Governing Standard:** `docs/production-handover/PRODUCTION_HANDOVER.md`

---

## 1. Operating System Compatibility

The SAVELIX SYSTEM 2.0 backend and frontend static builds run on any POSIX-compliant Linux distribution or Windows Server platform supporting Node.js 20.6.0+:

| Operating System | Tier | Recommendation | Notes |
| :--- | :---: | :--- | :--- |
| **Ubuntu 24.04 LTS / 22.04 LTS** | **Tier 1** | **Primary Recommended OS** | Full native support for systemd, Node.js 22, and PostgreSQL 17 |
| **Debian 12 ("Bookworm")** | **Tier 1** | Highly Recommended | Stable enterprise base; excellent compatibility |
| **Red Hat Enterprise Linux (RHEL) 9 / AlmaLinux 9** | **Tier 1** | Fully Supported | Standard SELinux policy adjustments required for port 4000 |
| **Windows Server 2022 / 2025** | **Tier 2** | Supported | Native PowerShell backup/restore scripts provided; run via NSSM or Windows Service |

---

## 2. Hardware Sizing Matrix

### Recommended Production Sizing (Standalone Server: API + PostgreSQL + Nginx)

| Resource | Minimum Specification | Standard Production (Recommended) | High-Traffic / Scaled Production |
| :--- | :--- | :--- | :--- |
| **CPU** | 2 vCPU / Cores (x86_64 or ARM64) | **4 vCPU / Cores** | 8 vCPU / Cores |
| **Memory (RAM)** | 4 GB | **8 GB** | 16 GB+ |
| **Disk Storage** | 20 GB SSD (NVMe preferred) | **50 GB NVMe SSD** | 100 GB+ NVMe SSD |
| **Network Throughput** | 100 Mbps | **1 Gbps** | 1 Gbps+ redundant |
| **Swap Space** | 2 GB | **4 GB** | 4 GB |

> [!NOTE]
> **Resource Allocation Guidance (8 GB RAM Host):**
> - **PostgreSQL:** Allocate up to 2 GB for `shared_buffers` and maintenance work.
> - **Node.js Express Backend:** Typically operates between 150 MB and 400 MB RSS under load. Set `--max-old-space-size=1024`.
> - **OS & Nginx:** ~1 GB overhead.
> - **Remaining Memory:** Page cache for database disk I/O optimization.

---

## 3. Software Dependencies & Runtime Packages

The following runtimes and utilities must be installed on the host before deploying SAVELIX SYSTEM 2.0:

### 1. Node.js & npm
- **Minimum Supported Version:** `Node.js v20.6.0` *(strictly required for native `process.loadEnvFile()`)*.
- **Recommended Production Version:** `Node.js v22.x LTS (Active LTS)` with `npm 10.x+`.
- **Installation via NodeSource (Ubuntu/Debian):**
  ```bash
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
  node -v   # Must report v22.x.x
  npm -v    # Must report 10.x.x
  ```

### 2. PostgreSQL Server & Client Tools
- **Supported Versions:** PostgreSQL 15, 16, or 17 (**PostgreSQL 17.x recommended**).
- **Mandatory Extensions:** `uuid-ossp`, `pgcrypto` (bundled in standard `postgresql-contrib`).
- **Required Client Utilities:** `psql`, `pg_dump`, `pg_restore`.
- **Installation (Ubuntu/Debian):**
  ```bash
  sudo apt-get install -y postgresql-17 postgresql-contrib-17
  ```

### 3. Web Server & Reverse Proxy
- **Recommended:** **Nginx** (v1.20+) or **Caddy** (v2.x).
- **Role:** SSL/TLS termination, HTTP/2 enforcement, static asset serving, reverse proxying `/api/v1` to Node port 4000.
- **Installation:**
  ```bash
  sudo apt-get install -y nginx certbot python3-certbot-nginx
  ```

### 4. Process Manager
- **Recommended for Linux:** **systemd** (native OS service manager) or **PM2** (`npm install -g pm2`).

---

## 4. Network, Port & Firewall Configuration

```mermaid
flowchart LR
    Internet((Public Internet)) -->|Port 443 HTTPS| ReverseProxy["Nginx Reverse Proxy"]
    Internet -.->|Port 80 HTTP (Redirects to 443)| ReverseProxy

    subgraph Localhost ["Localhost / Private Network Only"]
        ReverseProxy -->|"Proxy /api/v1 (Port 4000)"| Backend["Node.js Express API"]
        ReverseProxy -->|"Serve Static dist/"| Frontend["Web / CRM Assets"]
        Backend -->|"Local TCP (Port 5432)"| Postgres["PostgreSQL Server"]
    end
```

| Port | Protocol | Binding Interface | Exposure | Purpose |
| :---: | :---: | :--- | :--- | :--- |
| **80** | TCP | `0.0.0.0` (All interfaces) | **Public** | Plaintext HTTP (301 redirect to HTTPS) |
| **443** | TCP | `0.0.0.0` (All interfaces) | **Public** | Encrypted HTTPS (SSL/TLS termination via Nginx) |
| **4000** | TCP | `127.0.0.1` (Loopback only) | **Strictly Private** | Central Express API (Proxied by Nginx) |
| **5432** | TCP | `127.0.0.1` (Loopback only) | **Strictly Private** | PostgreSQL database service |
| **22** | TCP | Dedicated Admin IP / VPN | **Restricted** | SSH server administration |

> [!CAUTION]
> **Firewall Security Invariant:**
> Ports `4000` and `5432` must **NEVER** be exposed to the public internet. Ensure UFW or AWS Security Groups allow ingress strictly on ports `80` and `443`.
