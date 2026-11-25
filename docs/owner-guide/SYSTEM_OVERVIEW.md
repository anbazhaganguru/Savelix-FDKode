# SAVELIX CRM Platform — System Architecture & Component Overview

**Document Path:** `docs/owner-guide/SYSTEM_OVERVIEW.md`  
**Classification:** Owner Operations & Architectural Governance  
**Author:** Senior System Architect, Database Administrator & Security Auditor  
**Date:** 2026-10-30  
**Project Charter:** [`AGENTS.md`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/AGENTS.md)  

---

## 1. High-Level Architectural Vision

The **SAVELIX CRM Platform** is a centralized, privacy-first healthcare lead management and triage ecosystem designed to eliminate fragmented client data, enforce healthcare privacy standards (OWASP ASVS / HIPAA-aligned PHI protections), and provide an authoritative single source of truth for all customer enquiries originating across the public web.

```
                              PUBLIC INTERNET
                                     │
                 ┌───────────────────┴───────────────────┐
                 │                                       │
                 ▼                                       ▼
    ┌─────────────────────────┐             ┌─────────────────────────┐
    │  Public Savelix Website  │             │   Private CRM Frontend  │
    │     (Savelix-FDKode)    │             │       (apps/crm)        │
    │  Port 5173 / GitHub Pages│             │     Port 5174 (Vite)    │
    └────────────┬────────────┘             └────────────┬────────────┘
                 │                                       │
                 │ JSON / HTTPS                          │ Cookie / REST
                 │ Public Ingestion                      │ RBAC + CSRF
                 ▼                                       ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │                   SAVELIX Central Backend API                       │
  │                        (backend/api)                                │
  │                 Node.js 22 + Express 4.21 + TypeScript              │
  │                              Port 4000                              │
  └──────────────────────────────────┬──────────────────────────────────┘
                                     │
                                     │ TCP / Parameterized SQL
                                     │ Native Connection Pool (pg)
                                     ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │                 Authoritative PostgreSQL 17.5                       │
  │                    Database: savelix_crm_test                       │
  │                     Cluster Port: 5433 (Local)                      │
  │          12 Core Relational Tables • AES-256-GCM Notes              │
  └──────────────────────────────────┬──────────────────────────────────┘
                                     │
                 ┌───────────────────┴───────────────────┐
                 │                                       │
                 ▼                                       ▼
  ┌─────────────────────────┐             ┌─────────────────────────┐
  │ Leads Monitoring App*   │             │   Third-Party Providers │
  │   (External Developer)  │             │  • Cloudflare Turnstile │
  │ M2M Scoped REST / API-Key│             │  • Telecom TRAI DLT SMS │
  │   (Phase 5 - Pending)   │             │  • Analytics (Phase 6)  │
  └─────────────────────────┘             └─────────────────────────┘
```
*\* External application maintained by another developer. Integration contract defined; pending repository access.*

---

## 2. Core Subsystems & Technical Stack

| Subsystem | Workspace / Path | Framework / Runtime | Default Port | Primary Function |
| :--- | :--- | :--- | :--- | :--- |
| **Public Website** | `C:\Users\Sivaneshwari P\Savelix-FDKode` | React 19, Vite, Tailwind CSS | `5173` | Patient-facing website; appointment modal and contact forms. |
| **CRM Dashboard** | `apps/crm` | React 18, Vite 8, TypeScript, Tailwind CSS | `5174` | Private administrative triage UI; search, filter, status changes, and settings. |
| **Central Backend API** | `backend/api` | Node.js 22, Express 4.21, TypeScript | `4000` | REST API; validation, authentication, rate limiting, and database abstraction. |
| **Shared Contracts** | `packages/shared-types` | TypeScript, Zod | N/A (Library) | Shared schemas for auth, leads, monitoring, and analytics contracts. |
| **Relational Database** | Local PostgreSQL Cluster | PostgreSQL 17.5 x64 | `5433` | Single authoritative storage engine; 12 tables, immutable audit logs. |

---

## 3. Communication Matrix & Trust Boundaries

| Source Service | Destination Service | Protocol & Port | Authentication / Access Control | Data Transmitted |
| :--- | :--- | :--- | :--- | :--- |
| **Public Website** | **Backend API** | `POST http://localhost:4000/api/v1/public/leads` | Cloudflare Turnstile CAPTCHA + Distributed Idempotency Key (`Idempotency-Key` header) | Contact intake: Name, Phone, Email, Requested Service, Clinical Notes, UTM attribution. |
| **CRM Frontend** | **Backend API** | `HTTP /api/v1/*` (proxied via port 5174) | Server-side HttpOnly cookie (`savelix_session`) + In-Memory CSRF Token (`X-CSRF-Token`) | Admin login credentials, lead triage queries, status transitions, coordinator assignment. |
| **Backend API** | **PostgreSQL Database** | TCP `localhost:5433` | Parameterized SQL queries via `pg.Pool` with local cluster credentials | All platform entities: users, hashed credentials, sessions, encrypted leads, and audit logs. |
| **Monitoring App** *(Future)* | **Backend API** | `GET/PATCH /api/v1/monitoring/leads/*` | SHA-256 hashed API Keys via `X-API-Key: <client_id>.<secret>` | Permitted lead status queries and status transitions. Zero PII/clinical note exposure. |
| **Backend API** | **Telecom SMS Gateway** | HTTPS | TRAI DLT Principal Entity ID, Header ID, Template ID *(Production only)* | 6-digit OTP verification challenges for password changes and recovery. |

---

## 4. Local Development vs. Production Architecture

| Architectural Feature | Local Development Environment | Target Production Environment |
| :--- | :--- | :--- |
| **Database Instance** | Dedicated isolated PostgreSQL 17.5 cluster on port `5433` (`.savelix_pgdata`) | Managed PostgreSQL (AWS RDS / Supabase / Railway) with Private VPC Peering and SSL/TLS enforced. |
| **Database Credentials** | Standard local process execution (`sslmode=disable`) | Strict least-privilege credentials; runtime user cannot run DDL/drop tables. SSL `verify-full`. |
| **OTP Delivery** | `ALLOW_LOCAL_CONSOLE_OTP=true` (logged to developer terminal / server logs) | `ALLOW_LOCAL_CONSOLE_OTP=false` (Mandatory); Cellular SMS/WhatsApp via DLT-approved Indian telecom gateway. |
| **Cookie Security** | `COOKIE_SECURE=false` (allows `http://localhost:5174` during development) | `COOKIE_SECURE=true` (Rejects unencrypted HTTP; enforced by `env.ts` production assertion). |
| **Secrets Management** | Local `.env` file (strictly excluded from version control via `.gitignore`) | Hardware Security Module (AWS Secrets Manager / Vault / Cloudflare Secrets). Zero plain text secrets. |
| **CORS Origins** | Allowlist: `http://localhost:5174`, `http://localhost:5173`, `http://localhost:4173` | Strict production domain allowlist: `https://crm.savelixclinic.com`, `https://savelixclinic.com`. |
| **Process Management** | Local PowerShell / Node background daemons | Containerized orchestrator (Docker / Kubernetes / Systemd) with automated restart policies. |

---

## 5. Active Processes, Ports, and Startup Commands

### Current Operational Process Table (Verified 2026-10-30)

| Process ID / Task ID | Binary / Command | Port | Working Directory / Config |
| :--- | :--- | :--- | :--- |
| **task-1289** (Daemon) | `postgres.exe -D "C:\Users\Sivaneshwari P\.savelix_pgdata" -p 5433` | `5433` | `C:\Program Files\PostgreSQL\17\bin` |
| **task-1946** (Daemon) | `node backend/api/dist/server.js` | `4000` | `D:\SAVELIX SYSTEM 2.0\Savelix-FDKode` |
| **Vite Dev Server** | `npm run dev --workspace=@savelix/crm` | `5174` | `C:\Users\Sivaneshwari P\SAVELIX-CRM-PLATFORM\apps\crm` |

### Complete Startup Command Sequence (Fresh Machine / Restart)

```powershell
# 1. Start the Isolated PostgreSQL Cluster (Port 5433)
& "C:\Program Files\PostgreSQL\17\bin\postgres.exe" -D "C:\Users\Sivaneshwari P\.savelix_pgdata" -p 5433

# 2. Build TypeScript Packages (from repository root)
npm run build --workspace=@savelix/shared-types
npm run build --workspace=@savelix/api
npm run build --workspace=@savelix/crm

# 3. Start the Express API Backend (Port 4000)
node backend/api/dist/server.js

# 4. Start the CRM Frontend Development Server (Port 5174)
npm run dev --workspace=@savelix/crm
```

---

## 6. Service Stop & Failure Impact Analysis

| Stopped Subsystem | Immediate System Impact | User / Client Experience | Data Safety Status | Recovery Action |
| :--- | :--- | :--- | :--- | :--- |
| **PostgreSQL Database** (Port 5433) | API cannot query or mutate data. Pool health checks report `FAIL`. | Public website shows "Service temporarily unavailable"; CRM dashboard displays error toast. | **Safe.** Existing committed records are preserved on disk in `.savelix_pgdata`. Transactions in progress rollback cleanly. | Restart database process: `& "C:\Program Files\PostgreSQL\17\bin\postgres.exe" -D "C:\Users\Sivaneshwari P\.savelix_pgdata" -p 5433`. |
| **Express Backend API** (Port 4000) | Vite proxy returns `HTTP 502 Bad Gateway`. Public lead submission fails. | CRM shows network connection failure; website form submissions fail gracefully. | **Safe.** Zero database corruption. Browser cookies remain valid until expiration. | Restart API server: `node backend/api/dist/server.js`. |
| **CRM Frontend** (Port 5174) | Browser cannot load CRM assets at `http://localhost:5174`. | Administrators cannot load triage dashboard. Backend API remains fully operational. | **Safe.** Zero impact on leads or background ingestion. Public web submissions continue normally. | Restart Vite server: `npm run dev --workspace=@savelix/crm`. |
| **Public Website** (Port 5173) | Patients cannot access the public marketing site. | Website unreachable. CRM dashboard and backend remain fully functional. | **Safe.** Zero impact on existing lead records or admin triage. | Restart website development server or redeploy static build. |

