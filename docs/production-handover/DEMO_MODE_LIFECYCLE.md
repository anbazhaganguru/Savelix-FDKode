# SAVELIX SYSTEM 2.0 — Production Demo Mode Lifecycle & Build Isolation Guide

**Document Version:** 1.0.0
**Target Audience:** Frontend Engineers, DevOps/CI/CD Engineers, Security Auditors, QA Team
**Governing Standard:** `vite.config.js`, `.github/workflows/deploy.yml`, `src/crm/context/AuthContext.tsx`
**Classification:** Confidential — Internal Architecture Standard

---

## 1. Executive Overview & Lifecycle Invariants

The **Demo Mode Lifecycle** defines how static frontend preview functionality is managed across project phases, ensuring that stakeholders, clients, and design reviewers have continuous access to interactive demonstrations without compromising production security, credential handling, or real patient data.

### Core Lifecycle Invariants
1. **Continuous Preview Availability:** The GitHub Pages static preview must remain fully active and deployable throughout active development and stakeholder review.
2. **Phase 3 Stability:** Phase 3 (Website Integration) must **not** modify or remove existing preview demo functionality.
3. **Phase 4 UI Preparation:** During Phase 4 (CRM Dashboard Hardening), the production UI must be structured so that demo session triggers and static demo buttons are excluded from production builds at compile time via dead-code elimination.
4. **Phase 5 Production Verification:** During Phase 5, automated tests and manual verification gates must prove that production bundles contain zero demo authentication logic, no demo UI controls, and that all authentication strictly communicates with the live backend API over secure session cookies and CSRF protection.
5. **Airtight Build Isolation:** Preview-only demo functionality must remain completely isolated from production bundles.

---

## 2. Phase-by-Phase Demo Mode Lifecycle

```mermaid
flowchart TD
    subgraph Current ["Current & Phase 3 (Development & Integration)"]
        P2_Dev["GitHub Pages Static Demo Active"]
        P3_Int["Phase 3: Connect CTA Forms to Public API"]
        P3_Preserve["DO NOT modify or remove Preview Demo Mode"]
    end

    subgraph Phase4 ["Phase 4 (CRM Dashboard Hardening)"]
        P4_UI["Structure CRM Production UI"]
        P4_Gate["Gate Demo Buttons behind compile-time VITE_PREVIEW_MODE check"]
        P4_DCE["Enable Rollup Dead-Code Elimination for Production Bundles"]
    end

    subgraph Phase5 ["Phase 5 (Production Hardening & Verification)"]
        P5_Auth["Verify Production Builds Contain Zero Demo Auth"]
        P5_UI["Verify No Demo Access Buttons Render in Production"]
        P5_API["Verify Real Login Uses Live Node.js / Express API"]
        P5_Sec["Verify HttpOnly Session Cookies, CSRF & Argon2id"]
    end

    Current --> Phase4 --> Phase5
```

### Detailed Phase Requirements:

| Project Phase | Demo Mode Status | Required Actions & Guardrails |
| :--- | :--- | :--- |
| **Current / Active Review** | **Active on GitHub Pages** | Keep static demo available for client and executive review. Show clear preview notices on forms and CRM login. |
| **Phase 3: Website Integration** | **Preserve & Untouched** | **Do not remove or alter preview demo functionality.** Enhance live website CTA forms and validation without breaking preview build behaviors or existing demo sessions. |
| **Phase 4: CRM Dashboard Hardening** | **Compile-Time Isolated** | Prepare production UI components. Gate the *"Explore CRM UI (Static Demo)"* button and preview alerts behind `import.meta.env.VITE_PREVIEW_MODE === 'true'`. In production builds (`npm run build`), the flag evaluates to `false`, stripping the entire block from the bundle. |
| **Phase 5: Production Verification** | **Rigorous Audit & Verification** | Execute production build verification suite to prove: <br>1. Production build output (`dist/assets/*.js`) contains no demo user credentials or demo login handlers.<br>2. Real staff login exclusively targets `POST /api/v1/auth/login`.<br>3. Session cookies (`savelix_session`), CSRF tokens (`X-CSRF-Token`), and account lockouts function end-to-end.<br>4. No demo UI access buttons are exposed in production. |

---

## 3. Exact Build Configurations & Isolation Mechanics

The build system utilizes Vite's `define` and mode system to enforce physical separation of preview code from production assets.

### 3.1 Static Preview Build (`npm run build:preview`)

- **Execution Command:**
  ```bash
  npm run build:preview
  # Executes: vite build --mode preview
  ```
- **Environment Flags:**
  - `mode`: `'preview'`
  - `VITE_PREVIEW_MODE`: `'true'`
  - `VITE_API_BASE_URL`: `""` (Empty / Not required)
- **Vite Compilation Config:**
  ```javascript
  define: {
    'import.meta.env.VITE_PREVIEW_MODE': JSON.stringify('true')
  }
  ```
- **Runtime Behavior:**
  - `LoginPage.tsx`: Renders the amber preview notice and the *"Explore CRM UI (Static Demo)"* button.
  - `AuthContext.tsx`: `enterPreviewDemo()` allows read-only exploration with an ephemeral guest user. `login()` displays an informational notice that live authentication requires a connected backend.
  - `AppShell.tsx`: Renders a persistent top header banner: `GitHub Pages Static Preview Mode`.
  - `leadSubmission.js`: Submitting public enquiries returns a structured notice: `GitHub Pages Preview Mode: Backend API is not connected.`

### 3.2 Strict Production Build (`npm run build`)

- **Execution Command:**
  ```bash
  npm run build
  # Executes: vite build
  ```
- **Environment Flags:**
  - `mode`: `'production'`
  - `VITE_PREVIEW_MODE`: Unset / `""`
  - `VITE_API_BASE_URL`: Mandatorily configured (e.g. `https://api.savelixclinic.com/api/v1`)
- **Vite Compilation Config:**
  ```javascript
  define: {
    'import.meta.env.VITE_PREVIEW_MODE': JSON.stringify('false')
  }
  ```
- **Strict Production Build Guard:**
  - If `VITE_API_BASE_URL` is omitted, empty, or points to `localhost` / `127.0.0.1`, `vite.config.js` **immediately halts compilation with a fatal error (Exit code 1)**:
    ```text
    [FATAL CONFIGURATION ERROR] VITE_API_BASE_URL is missing for production build.
    Production builds require an explicitly configured backend API URL and cannot default to localhost.
    ```
- **Runtime Behavior:**
  - `LoginPage.tsx`: Demo button and amber preview alert are completely pruned by Rollup tree-shaking (`false && ...`).
  - `AuthContext.tsx`: `enterPreviewDemo()` immediately returns as a no-op:
    ```typescript
    if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_PREVIEW_MODE !== 'true') {
      return; // Absolute no-op in production
    }
    ```
  - `apiClient.ts`: All requests dispatch directly to `VITE_API_BASE_URL` with `credentials: 'include'` and `X-CSRF-Token`.
  - `AppShell.tsx`: Persistent preview banner is pruned and not rendered.

---

## 4. GitHub Actions CI/CD Pipeline Logic

In `.github/workflows/deploy.yml`, deployment dynamically adapts based on repository configuration:

```yaml
- name: Build production bundle
  run: |
    if [ -n "${{ vars.VITE_API_BASE_URL }}" ]; then
      echo "Building with configured production VITE_API_BASE_URL"
      npm run build
    else
      echo "VITE_API_BASE_URL not configured. Building static preview bundle for GitHub Pages"
      npm run build:preview
    fi
  env:
    VITE_BASE_PATH: ${{ steps.pages.outputs.base_path }}
    VITE_API_BASE_URL: ${{ vars.VITE_API_BASE_URL }}
```

- When deployed on GitHub Pages before server provisioning: compiles in **preview mode**.
- When deployed with company server DNS: automatically switches to **strict production build**.

---

## 5. Phase 5 Verification & Final Handover Status

All Phase 5 verification gates have been formally executed and verified on the local production build:

- [x] **1. Source-Level Pruning:** `enterPreviewDemo`, preview guest mock auth, preview banner checks, and the *"Explore CRM UI (Static Demo)"* button were permanently excised from `src/crm/pages/auth/LoginPage.tsx`, `src/crm/context/AuthContext.tsx`, and `src/crm/components/layout/AppShell.tsx`.
- [x] **2. Production Bundle Audit:** Executed automated string audit across emitted production JavaScript bundles (`dist/assets/*.js`):
  - `preview-guest`: **NOT FOUND (0 occurrences — SECURE)**
  - `Explore CRM UI`: **NOT FOUND (0 occurrences — SECURE)**
  - `Static Demo`: **NOT FOUND (0 occurrences — SECURE)**
  - `DATABASE_URL`: **NOT FOUND (0 occurrences — SECURE)**
  - `POSTGRES_PASSWORD`: **NOT FOUND (0 occurrences — SECURE)**
  - `SESSION_SECRET`: **NOT FOUND (0 occurrences — SECURE)**
- [x] **3. UI & Responsive Verification:** Open production build in browser across 5 viewports (1440×900, 1366×768, 768×1024, 390×844, 360×800); verified **zero horizontal overflow**, zero demo buttons, and zero preview banners on `/crm/login`.
- [x] **4. Strict Production Build Guard:** Verified that building with missing or localhost `VITE_API_BASE_URL` reliably aborts with exit code 1; building with valid HTTPS URL succeeds cleanly.
- [x] **5. Real Authentication Preservation:** All production authentication pathways (`POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`, emergency break-glass recovery, CSRF protection, Argon2id password hashing, and HttpOnly session cookies) remain 100% active and uncompromised.
