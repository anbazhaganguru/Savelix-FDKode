# SAVELIX SYSTEM 2.0 — Production Handover & Master Architecture Guide

**System Name:** SAVELIX Clinic Management & CRM Platform 2.0
**Target Audience:** Infrastructure, Operations, DevOps, and Server Administration Teams
**Date of Handover Audit:** November 2026
**Document Classification:** Confidential — Internal Infrastructure Documentation

---

## 1. Executive Summary & Ownership Boundaries

SAVELIX SYSTEM 2.0 is an enterprise-grade clinical management, patient consultation intake, and CRM platform. The application is delivered as a consolidated modular monorepo comprising:
- A high-performance, public-facing patient portal and marketing website.
- A secure administrative CRM application for lead management, triage queue, and clinical audit tracking.
- A hardened Node.js/Express REST API backend with PostgreSQL authoritative storage.
- A shared cryptographic and type-contract package.

### Scope of Responsibility

```mermaid
flowchart LR
    subgraph SoftwareEngineering ["Software Engineering Team Delivery"]
        direction TB
        Code["Tested Monorepo Source Code"]
        Migrations["Versioned SQL Migrations"]
        BuildArtifacts["Compiled Types, API & Frontend"]
        Docs["Runbooks, Schemas & Handover Suite"]
    end

    subgraph ServerTeam ["Company Server & Infrastructure Team"]
        direction TB
        Infra["Hardware / VM / Cloud Server Provisioning"]
        OS["Linux / Windows OS & Runtime Maintenance"]
        DBEngine["PostgreSQL Engine Host & Storage Volume"]
        ReverseProxy["Nginx / Reverse Proxy & TLS Certificates"]
        DNS["Domain Names & DNS Records"]
        SecVault["Production Secrets & Key Ring Generation"]
        SmtpSms["Telecom DLT Registration & SMTP Gateway"]
        Backups["Automated Offsite Backup Scheduling"]
    end

    SoftwareEngineering -->|"Handover Package"| ServerTeam
```

- **Application Development Responsibility (Complete):** Delivering complete, hardened, and locally verified application code, schema definitions, migration scripts, and operational instructions. (All builds, 298 API tests, and schema migrations are verified on local development PostgreSQL 17; 20 skipped tests, physical backup restore drills, and production hardware execution remain pending server team provisioning).
- **Infrastructure Team Responsibility:** Server provisioning, reverse proxy configuration, DNS assignment, TLS/SSL certificate issuance, production secrets management, physical migration execution on production hardware, restore drills, and offsite database backup storage.

---

## 2. Monorepo Repository Structure

The authoritative repository root is structured as follows:

```text
Savelix-FDKode/
├── .github/
│   └── workflows/
│       └── deploy.yml              # GitHub Actions CI/CD pipeline (Node 22)
├── backend/
│   └── api/                        # Central REST API Workspace (@savelix/api)
│       ├── package.json            # Backend scripts and dependencies
│       ├── tsconfig.json           # API TypeScript build configuration
│       ├── vitest.config.ts        # Automated unit and integration test config
│       ├── scripts/                # Database admin and test scripts
│       │   ├── create_admin.ts     # Interactive super-admin creation utility
│       │   ├── seed_test_admin.ts  # Test fixture generator (non-production)
│       │   └── verify_real_postgres.ts # Real PostgreSQL live validation suite
│       ├── src/                    # API source code
│       │   ├── server.ts           # Server bootstrap and graceful shutdown
│       │   ├── app.ts              # Express application assembly & middleware
│       │   ├── config/             # CORS and Zod environment schemas
│       │   ├── controllers/        # Request handling & HTTP response mapping
│       │   ├── crypto/             # Argon2id, AES-256-GCM, tokens, CSRF
│       │   ├── db/                 # Connection pool (pg.Pool) & migration runner
│       │   ├── errors/             # Custom AppError taxonomy
│       │   ├── middleware/         # Auth, CSRF, rate-limiting, error handling
│       │   ├── routes/             # Express route routers
│       │   ├── services/           # Business logic, state machine, audits
│       │   └── utils/              # Structured logger, client IP normalization
│       └── tests/                  # Integration, unit, and smoke test suites
├── database/                       # Single Authoritative Database Management Root
│   ├── migrations/                 # Ordered, version-controlled SQL migrations
│   │   ├── 001_initial_schema.sql
│   │   ├── 001_initial_schema.down.sql
│   │   ├── 002_custom_service_and_duplicate_prevention.sql
│   │   └── 002_custom_service_and_duplicate_prevention.down.sql
│   ├── scripts/                    # Platform backup and restore tools
│   │   ├── backup.sh / backup.ps1
│   │   └── restore.sh / restore.ps1
│   └── README.md                   # Database governance rules
├── packages/
│   └── shared-types/               # Shared Type Contracts Workspace (@savelix/shared-types)
│       ├── package.json
│       ├── tsconfig.json
│       └── src/                    # Zod schemas, TypeScript types, enums
├── src/                            # Web Application Frontend Source
│   ├── App.jsx                     # Root React Router entry point
│   ├── main.jsx                    # Application bootstrapping & DOM mount
│   ├── website/                    # Public Patient Portal Components & Pages
│   │   ├── components/             # Teasers, layouts, UI widgets, Turnstile
│   │   ├── pages/                  # Home, About, Services, Contact, etc.
│   │   └── services/               # Resilient lead ingestion HTTP client
│   ├── crm/                        # Authenticated Administrative CRM Portal
│   │   ├── components/             # Data tables, drawers, metrics cards
│   │   ├── pages/                  # Leads, Analytics, Settings, Auth
│   │   ├── services/               # API client with credentials & CSRF
│   │   └── types/                  # Local CRM UI contract types
│   └── shared/                     # Shared Frontend Assets & Styling
│       ├── components/             # ErrorBoundary
│       └── styles/                 # Tailwind / CSS stylesheets
├── docs/                           # Documentation Root
│   └── production-handover/        # Complete Server Handover Documentation Suite
├── package.json                    # Monorepo workspaces manifest & scripts
├── vite.config.js                  # Frontend Vite bundler configuration
└── tailwind.config.js              # Styling & design system tokens
```

---

## 3. Technology Stack & Component Architecture

| Component | Technology | Version | Purpose |
| :--- | :--- | :--- | :--- |
| **Runtime Engine** | Node.js (Active LTS) | **v22.x** (v20.6.0+ minimum) | High-concurrency asynchronous runtime |
| **Database** | PostgreSQL | **15, 16, or 17** (17.x recommended) | Single source of authoritative persistence |
| **API Framework** | Express.js | 4.21.x | REST API server with middleware chain |
| **Type System** | TypeScript | 5.7.x | Strict static typing across API and contracts |
| **Frontend Framework** | React | 19.2.x | Client SPA architecture (Website + CRM) |
| **Frontend Bundler** | Vite | 8.3.x | Production asset bundling and minification |
| **CSS Architecture** | Tailwind CSS | 3.4.x | Utility-first responsive design system |
| **Password Hashing** | Argon2id (`@node-rs/argon2`) | 2.0.x | Memory-hard cryptographic hashing |
| **Clinical Encryption** | Node.js `crypto` (AES-256-GCM) | Native | Authenticated envelope encryption |
| **Schema Validation** | Zod | 4.6.x | Strict request and environment validation |
| **Database Driver** | `pg` (node-postgres) | 8.13.x | Connection pooling and parameterization |

---

## 4. Handover Deliverables Directory Map

The documentation suite in `docs/production-handover/` contains targeted runbooks for each operational discipline:

1. [`PRODUCTION_HANDOVER.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/PRODUCTION_HANDOVER.md) — Master architectural overview and ownership matrix.
2. [`SERVER_REQUIREMENTS.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/SERVER_REQUIREMENTS.md) — Hardware, OS, runtime, and network specifications.
3. [`ENVIRONMENT_VARIABLES.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/ENVIRONMENT_VARIABLES.md) — Exhaustive inventory of all 29 configuration variables.
4. [`DATABASE_SETUP.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DATABASE_SETUP.md) — Step-by-step PostgreSQL provisioning, extensions, and user permissions.
5. [`DATABASE_MIGRATIONS.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DATABASE_MIGRATIONS.md) — Schema documentation, ER diagram, and migration execution guide.
6. [`DATABASE_BACKUP_RESTORE.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DATABASE_BACKUP_RESTORE.md) — Automated backup scripts, manual dumps, and disaster recovery.
7. [`API_DOCUMENTATION.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/API_DOCUMENTATION.md) — Full REST endpoint catalog, request/response contracts, and error schemas.
8. [`SECURITY_CONFIGURATION.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/SECURITY_CONFIGURATION.md) — Authentication, sessions, RBAC, CORS, CSRF, encryption, and rate limiting.
9. [`DEPLOYMENT_RUNBOOK.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DEPLOYMENT_RUNBOOK.md) — Clean installation, build, PM2/systemd setup, and Nginx reverse proxy.
10. [`TROUBLESHOOTING.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/TROUBLESHOOTING.md) — Diagnostic decision trees and remediation for operational errors.
11. [`TEST_VERIFICATION_REPORT.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/TEST_VERIFICATION_REPORT.md) — Pre-handover test execution evidence (298 API tests, 30 lead tests, 25 attribution tests).
12. [`HANDOVER_CHECKLIST.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/HANDOVER_CHECKLIST.md) — Formal sign-off checklist and infrastructure prerequisite register.
13. [`GITHUB_PAGES_PREVIEW_VS_PRODUCTION.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/GITHUB_PAGES_PREVIEW_VS_PRODUCTION.md) — Architectural boundary between static preview and production deployment.
14. [`DEMO_MODE_LIFECYCLE.md`](file:///D:/SAVELIX%20SYSTEM%202.0/Savelix-FDKode/docs/production-handover/DEMO_MODE_LIFECYCLE.md) — Demo mode lifecycle across development, review, Phase 4 UI gating, and Phase 5 verification.
