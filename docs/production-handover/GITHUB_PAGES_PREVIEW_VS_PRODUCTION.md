# GitHub Pages Preview Mode vs. Production Deployment

This document clarifies the architecture, capabilities, and boundaries between the **GitHub Pages Static Preview** and the **Company Production Deployment** for SAVELIX SYSTEM 2.0.

---

## 1. Executive Summary

| Attribute | GitHub Pages Preview Mode | Company Production Deployment |
| :--- | :--- | :--- |
| **Hosting Model** | Static file hosting (GitHub Pages) | Company-managed server infrastructure (Linux / Nginx / Node.js) |
| **Backend API** | **Not connected** (No server running) | **Live Node.js Express API** (`services/api`) |
| **Database** | **Not connected** (No PostgreSQL instance) | **Dedicated PostgreSQL 15+ Database** (`savelix_crm`) |
| **Trigger Mechanism** | `npm run build:preview` or Actions workflow when `VITE_API_BASE_URL` is unset | Standard `npm run build` with explicit HTTPS `VITE_API_BASE_URL` |
| **Staff Authentication** | **Phase 5 Clean Removal**: Mock auth and demo login buttons are permanently removed; CRM login requires real API | **Active**; Argon2id hashing, HttpOnly session cookies, CSRF tokens |
| **Lead Ingestion** | **Disabled**; Informational notice on enquiry submission when API is unreachable | **Active**; Ingested to `leads` table, transactional, rate-limited |
| **Purpose** | Public website preview & layout verification | Real clinical operations and patient intake |

---

## 2. GitHub Pages Preview Mode Details (Post-Phase 5 Removal)

### Why Preview Mode Exists
The company server team manages internal server infrastructure and has not yet finalized the public domain/DNS endpoint for the production API (e.g., `https://api.savelixclinic.com/api/v1`). To allow stakeholders, clinicians, and designers to inspect the public clinic website, verify layout responsiveness, review animations, and validate user journeys, the project supports a dedicated preview build.

### Preview Mode Behavior Post-Phase 5
1. **No Fake Backend or Invented Domains**: The application does not invent a fictional domain or attempt to connect to localhost loopbacks in production.
2. **Demo CRM Removal**:
   - In accordance with Phase 5 requirements, the temporary preview demo CRM login button (*"Explore CRM UI (Static Demo)"*) and mock guest authentication have been **permanently excised** from the frontend codebase.
   - The CRM login route (`/crm/login`) now exclusively renders the real administrative login interface. Attempting login without a live backend correctly and honestly reports that the authentication service is unreachable.
   - The top preview demo header banner (`GitHub Pages Static Preview Mode: ...`) has been removed.
3. **Public Enquiries (`AppointmentModal` / `Contact`)**: Submitting an enquiry returns a structured notice if the backend API is not connected.
For comprehensive lifecycle and build isolation rules, see [`DEMO_MODE_LIFECYCLE.md`](./DEMO_MODE_LIFECYCLE.md).

---

## 3. Strict Production Build Guard

To guarantee that an incomplete preview build is never accidentally deployed as the live production system:
1. Standard production builds (`npm run build`) execute a strict configuration check in `vite.config.js`.
2. If `VITE_API_BASE_URL` is empty, undefined, or points to a loopback address (`localhost`, `127.0.0.1`, `0.0.0.0`), the build process **immediately halts with a fatal configuration error**:
   ```
   [FATAL CONFIGURATION ERROR] VITE_API_BASE_URL is missing for production build.
   Production builds require an explicitly configured backend API URL and cannot default to localhost.
   ```
3. Preview mode only activates when explicitly requested via `npm run build:preview` or `mode === 'preview'`.

---

## 4. GitHub Actions Deployment Workflow

In `.github/workflows/deploy.yml`, the build step dynamically inspects the repository variable `vars.VITE_API_BASE_URL`:
- If `vars.VITE_API_BASE_URL` is set: executes `npm run build` (strict production bundle).
- If `vars.VITE_API_BASE_URL` is unset: logs notice and executes `npm run build:preview` (static preview bundle).

---

## 5. Transitioning to Live Production

Once the company server team provisions the production server:
1. Configure DNS (e.g., `api.savelixclinic.com` -> production server IP).
2. Start the backend API process (`npm run start --workspace=@savelix/api`).
3. Set GitHub Repository Variable: `Settings -> Secrets and variables -> Actions -> Variables -> VITE_API_BASE_URL = https://api.savelixclinic.com/api/v1`.
4. Re-run deployment. The build will automatically compile in full production mode connecting to the live API.
