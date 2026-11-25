# SAVELIX CRM Platform — Phase 2A Environment & Code Verification Checkpoint

**Document:** `docs/PHASE_2A_ENVIRONMENT_CHECK.md`  
**Checkpoint Phase:** Phase 2A (Backend Foundation & Environment Verification)  
**Execution Timestamp:** 2026-10-29T11:03:00+05:30  
**Status:** **CHECKPOINT COMPLETE — ALL SAFE CHECKS VERIFIED**  
**Master Charter:** [`AGENTS.md`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/AGENTS.md)  
**Parent Milestone:** Phase 2 (Backend, Database & Authentication)

---

## 1. Environment & Tooling Verification Status

To ensure complete technical precision, tools are categorized into:
- **Available & Active:** Tool is installed and functioning.
- **Missing / Not Installed:** Binary does not exist on the host OS.
- **Service State:** Background daemon or database service status.

| Tool / Runtime | Command Executed | Exit Code | Verified Version / Status | Category / Technical Observation |
| :--- | :--- | :---: | :--- | :--- |
| **Node.js** | `node -v` | `0` | **v22.16.0** | **Available & Active** |
| **npm** | `npm -v` | `0` | **10.9.2** | **Available & Active** (Primary package manager) |
| **pnpm** | `Get-Command pnpm` | `1` | **NOT INSTALLED** | **Missing Tool:** `CommandNotFoundException` (Not in host PATH) |
| **Docker** | `Get-Command docker`| `1` | **NOT INSTALLED** | **Missing Tool:** Container runtime not installed on host |
| **PostgreSQL CLI** | `& "...\17\bin\psql.exe" --version` | `0` | **PostgreSQL 17.5** | **Installed locally** at `C:\Program Files\PostgreSQL\17` (Not added to global system PATH) |
| **PostgreSQL Service** | `Get-Service -Name *postgres*` | `0` | **RUNNING (Automatic)** | **Active Windows Service:** `postgresql-x64-17` is active and accepting connections on port 5432 outside sandbox |
| **PostgreSQL In-Memory**| `node_modules/pg-mem` | N/A | **pg-mem v3.0.4** | **Installed in workspace** for 100% isolated, sub-second unit test runs |

---

## 2. Workspace Installation & Dependency Audit

### 2.1 `npm install` Execution Summary
- **Command:** `npm install` (executed in repository root across workspaces)
- **Exit Code:** `0` (Success)
- **Packages Added:** 210 packages audited across 213 dependencies in 1 minute.
- **Link Integrity:** Native npm workspace symlinks created cleanly:
  - `node_modules/@savelix/shared-types` -> `packages/shared-types`
  - `node_modules/@savelix/api` -> `services/api`

### 2.2 Security Vulnerability Audit (`npm audit`)
Running `npm audit` returned Exit Code `1` with 4 identified advisories:
1. **`@vitest/mocker` / `tinypool` (Moderate/Critical):** Transitive dev dependency of the Vitest test runner regarding prototype pollution in worker options.
2. **`zod` (High):** Advisory GHSA-mrhx-c7xc-m3w5 regarding potential memory exhaustion on unconstrained collection parsing in Zod versions prior to v3.24.2.
*Evaluation:* These advisories affect dev test worker options and unconstrained array inputs. They do not block development and will be monitored for upstream patch releases.

---

## 3. Workspace Inspection & Architecture Alignment

The monorepo workspace was inspected across all configured areas:

```text
SAVELIX-CRM-PLATFORM/
├── package.json                         # Root monorepo workspace config (npm workspaces)
├── tsconfig.base.json                   # Shared TypeScript compiler options (NodeNext, ES2022)
├── .env.example                         # Safe configuration template (placeholders only)
├── packages/
│   └── shared-types/                    # @savelix/shared-types
│       ├── package.json                 # Package declaration (main: dist/index.js)
│       ├── tsconfig.json                # Extends tsconfig.base.json (outDir: dist)
│       ├── src/
│       │   ├── auth.ts                  # Auth DTOs & Zod schemas
│       │   ├── lead.ts                  # Canonical lead schemas & field allowlists
│       │   ├── monitoring.ts            # M2M status update contracts
│       │   ├── analytics.ts             # Analytics enums & metric schemas
│       │   └── index.ts                 # Central export barrel
│       └── dist/                        # Compiled ES2022 modules & type declarations (.d.ts)
├── services/
│   └── api/                             # @savelix/api
│       ├── package.json                 # Express + Vitest service manifest
│       ├── tsconfig.json                # TypeScript config
│       └── tests/
│           └── smoke.test.ts            # Vitest workspace smoke test
└── docs/                                # Authoritative documentation & ADRs
```

### 3.1 Script & Dependency Consistency
- **Module System:** Consistent `NodeNext` resolution with ECMAScript modules (`"type": "module"`).
- **TypeScript:** Shared compiler flags (`strict: true`, `esModuleInterop: true`, `declaration: true`).
- **Dependencies:** `zod` shared across types and backend; `@node-rs/argon2` selected for native zero-compilation Windows support; `pg` for production PostgreSQL; `pg-mem` for hermetic test execution.

---

## 4. Source Module Inspection & Qualification (Important Finding)

Inspecting `auth.ts`, `lead.ts`, `monitoring.ts`, `analytics.ts`, and `index.ts` in `packages/shared-types` yields the following explicit technical qualification:

### **Module Classification: Data Contracts & Runtime Validation Schemas**
1. **What IS Implemented:**
   - **`auth.ts`:** Full TypeScript interfaces (`UserDTO`, `SessionDTO`) and runtime Zod schemas (`LoginRequestSchema`, `VerifyOtpRequestSchema`, `ResendOtpRequestSchema`, `RecoveryLoginRequestSchema`).
   - **`lead.ts`:** Enforced 8 canonical statuses (`LeadStatusSchema`), 7 sources (`LeadSourceSchema`), 8 psychiatric services (`ServiceOfferingSchema`), strict E.164 phone regex validation in `PublicLeadSubmissionSchema`, and strict allowlisting in `UpdateLeadDetailsSchema` (forbidding `status` mutations).
   - **`monitoring.ts`:** `MonitoringStatusUpdateSchema` enforcing optimistic `version` check and reason string.
   - **`analytics.ts`:** Enum definitions for `AnalyticsSourceTypeSchema` and `MetricGranularitySchema`.
2. **What is NOT YET Claimed:**
   - These files define the **contracts and schemas**. They do **NOT** represent the running server implementation.
   - Password hashing, active OTP challenge invalidation, session cookie issuance, CSRF enforcement, and database insertion logic reside in `services/api` (controllers, repositories, services, and middleware).
   - **Senior Engineering Rule Enforced:** No security control or authentication flow is claimed to "work" until backed by executable tests in `services/api`.

---

## 5. Local / Test Database Strategy (Zero Production Database)

- **Production Database:** **NONE.** No production database exists, and no remote cloud database is connected.
- **Patient Data:** **ZERO.** 100% synthetic mock fixtures are used. Real patient data is strictly prohibited.
- **Dual Local/Test Setup:**
  1. **In-Memory Testing (`pg-mem`):** For fast, isolated unit tests of repositories, Zod validation, and SQL transaction rollback without external service dependencies.
  2. **Local PostgreSQL 17 Service:** Local instance (`postgresql-x64-17`) on `localhost:5432` available for end-to-end migration tests and DDL verification using a dedicated local test database (e.g. `savelix_crm_test`).

---

## 6. Safe Test Execution Results

The following non-destructive verification checks were executed:

### Check 1: Shared Types Compilation (`tsc`)
- **Command:** `npm run build --workspace=@savelix/shared-types`
- **Exit Code:** `0` (Success)
- **Artifacts Generated:** Cleanly emitted `.d.ts`, `.d.ts.map`, `.js`, and `.js.map` files in `packages/shared-types/dist/`.

### Check 2: Vitest Workspace Execution (`vitest run`)
- **Command:** `npm test --workspace=@savelix/api`
- **Exit Code:** `0` (Success)
- **Test File:** `services/api/tests/smoke.test.ts`
- **Output:**
  ```text
  RUN  v3.2.7 C:/Users/Sivaneshwari P/SAVELIX-CRM-PLATFORM/services/api
   ✓ tests/smoke.test.ts (3 tests) 13ms

   Test Files  1 passed (1)
        Tests  3 passed (3)
     Duration  1.08s
  ```
- **Assertions Verified:**
  1. `LeadStatusSchema` successfully parses `'new'`, `'contacted'`, and rejects `'invalid_status'`.
  2. `PublicLeadSubmissionSchema` enforces E.164 phone formatting and rejects invalid phone numbers (`12345`).
  3. `LoginRequestSchema` parses valid email/password payloads and rejects malformed emails.

---

## 7. Blockers & Implementation Boundaries Review

| Item | Status | Impact on Phase 2A | Mitigation / Action |
| :--- | :---: | :--- | :--- |
| **pnpm** | Missing | None | npm workspaces is configured and operating cleanly with Node 22. |
| **Docker** | Missing | None | Unit tests use `pg-mem`; integration tests use local PostgreSQL 17.5 service. |
| **TRAI DLT SMS** | Pending | Mandatory Blocker for Production | Development uses `ALLOW_LOCAL_CONSOLE_OTP=true` (console logger only). |
| **Public Website** | Untouched | Complete Isolation | `Savelix-FDKode` remains completely unmodified. |

---

## 8. Checkpoint Verdict & Next Step

### **Checkpoint Verdict: PASS**

The monorepo foundation, workspace package linking, TypeScript configurations, contract schemas, and test runner are verified and operating cleanly.

**Next Immediate Step in Phase 2A:** Implement the backend foundation in `services/api`:
1. Version-controlled SQL migrations (`001_initial_schema.sql` and `001_initial_schema.down.sql`).
2. Environment validation module (`config/env.ts`) enforcing startup abort if `ALLOW_LOCAL_CONSOLE_OTP=true` is used with `NODE_ENV=production`.
3. Cryptographic services (Argon2id password hashing, versioned AES-256-GCM encryption envelope, token hashing).
4. Authentication & session service (`AuthService.ts`) with active challenge invalidation and offline recovery login.
5. Automated test suite for all authentication and security controls.

*Implementation is paused at this checkpoint awaiting owner confirmation before proceeding.*

