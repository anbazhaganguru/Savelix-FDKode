# SAVELIX CRM Platform — Owner Dashboard & Administration UI Recommendations

**Document Path:** `docs/owner-guide/OWNER_DASHBOARD_RECOMMENDATIONS.md`  
**Classification:** Product Design, Security UX & Administrative Operations  
**Author:** Senior System Architect, UI/UX Architect & Security Auditor  
**Date:** 2026-10-30  
**Target Subsystem:** `apps/crm/src/pages/settings/SettingsPage.tsx`  

---

## 1. Architectural Philosophy: The "Zero-Secret" Owner Console

The Owner Settings & Governance Console must empower clinic leadership to audit platform operations, monitor team access, and enforce account hygiene in real-time, without introducing security vulnerabilities.

### Mandatory Security Constraints (OWASP ASVS Standard)
1. **Never Render Plaintext Passwords or Hashes:** `users.password_hash` must never be sent in API JSON payloads or rendered in the DOM.
2. **Never Render Active OTP Codes or Recovery Codes:** OTP challenges and emergency codes must never appear in frontend state or network responses.
3. **Never Expose Infrastructure Credentials:** Database passwords, encryption key strings, session secrets, and DLT API secrets must remain strictly on the backend.
4. **Always Mask PII / Phone Numbers:** Management phone numbers must always be masked (e.g., `+91••••••3210`) to defend against shoulder-surfing and screenshot leakage.

---

## 2. Recommended Functional Modules

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       SAVELIX OWNER GOVERNANCE CONSOLE                      │
├──────────────────────────┬──────────────────────────┬───────────────────────┤
│ 1. SYSTEM HEALTH WIDGET  │ 2. TELECOM & DLT STATUS  │ 3. BACKUP REPOSITORY  │
│ • Database: Connected    │ • Provider: Console/SMS  │ • Last Backup: 2h ago │
│ • Engine: PostgreSQL 17  │ • TRAI DLT: Pending      │ • Status: Verified    │
│ • API Server: Online     │ • Phone: +91••••••3210   │ • Retained Dumps: 7   │
├──────────────────────────┴──────────────────────────┴───────────────────────┤
│ 4. AUTHORIZED STAFF & ROLES DIRECTORY                                       │
│ • Dr. Savelix Director (Super Admin) - Active [Revoke Sessions]             │
│ • Jane Coordinator (Clinical Coordinator) - Active [Deactivate]             │
├─────────────────────────────────────────────────────────────────────────────┤
│ 5. ACTIVE BROWSER SESSIONS MANAGEMENT                                       │
│ • Chrome / Windows 11 (IP: 127.0.0.1) - Current Session (Expires in 7h)     │
│ • Safari / macOS (IP: 192.168.1.10) - Last active 3h ago   [Revoke]         │
│ • [Button: Revoke All Other Sessions Globally]                              │
├─────────────────────────────────────────────────────────────────────────────┤
│ 6. REAL-TIME SECURITY AUDIT LOG VIEWER                                      │
│ Timestamp        Actor       Action                 Outcome    IP Hash      │
│ 16:11:14         Director    auth.login.success     SUCCESS    ip_7f8a...   │
│ 16:10:52         Anonymous   auth.login.failed      FAILURE    ip_7f8a...   │
│ 16:05:01         System      lead.public_submission SUCCESS    ip_a3c1...   │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Detailed Module Specifications

### Module 1: System Health & Connectivity Telemetry
- **Purpose:** Gives the owner instant visibility into operational infrastructure.
- **Fields Displayed:**
  - Database status (`CONNECTED` badge in emerald; `DISCONNECTED` in red).
  - PostgreSQL version and host (`PostgreSQL 17.5 on localhost:5433`).
  - Active connection pool utilization (e.g., `3 / 10 connections active`).
  - API uptime and current release version (`v1.0.0`).
- **Backend API:** `GET /api/v1/public/health` and `GET /api/v1/crm/admin/system-health`.

### Module 2: Telecom DLT & OTP Dispatch Telemetry
- **Purpose:** Tracks whether real SMS OTP dispatch is functional or relying on development fallbacks.
- **Fields Displayed:**
  - Active OTP Provider (`console` vs `twilio` / `aws_sns` / `msg91`).
  - TRAI DLT Regulatory Registration Status (`CONFIGURED` vs `PENDING REGISTRATION`).
  - Masked Recipient Phone: `+91••••••3210`.
  - OTP delivery success rate over the past 24 hours.
- **Security Rule:** Does not display actual OTP challenge values.

### Module 3: Database Backup & Recovery Telemetry
- **Purpose:** Assures the owner that disaster recovery snapshots are fresh and verified.
- **Fields Displayed:**
  - Timestamp of last successful full backup (e.g., `Today at 12:00 PM`).
  - File size of last backup (e.g., `4.2 MB`).
  - Total automated snapshots currently retained.
  - Action button: **"Download Encrypted Backup"** (requires re-authentication).

### Module 4: Staff Directory & Access Control
- **Purpose:** Full visibility into who has access to patient leads.
- **Fields Displayed:**
  - Staff Full Name and Role Badge (`super_admin`, `clinical_coordinator`).
  - Email address and registered phone hint.
  - Account status (`Active` vs `Deactivated`).
  - Failed login attempts counter (`0 / 5`).
- **Owner Actions:**
  - **"Deactivate Account":** Toggles `is_active = FALSE` in `users`, instantly terminating access.
  - **"Force Password Reset":** Invalidates all sessions and requires user to reset via OTP.

### Module 5: Active Sessions & Session Hijack Defense
- **Purpose:** Allows the owner to see all devices currently logged in and terminate rogue access.
- **Fields Displayed:**
  - Browser and Operating System (derived from `user_agent`).
  - IP Address.
  - Sign-in timestamp and Last Accessed timestamp.
  - Current Session indicator (`"This Device"`).
- **Owner Actions:**
  - **"Revoke Session":** Calls `UPDATE user_sessions SET is_revoked = TRUE WHERE id = $1`.
  - **"Revoke All Other Sessions Globally":** Immediate nuclear session purge across all staff devices.

### Module 6: Live Compliance & Security Audit Trail
- **Purpose:** Immutable forensic accountability for statutory medical compliance.
- **Fields Displayed:**
  - Timestamp (ISO 8601 / localized).
  - Actor Identity (Full name or System identity).
  - Action Code (`auth.login.success`, `auth.password_changed`, `lead.view_details`, `lead.status_updated`).
  - Target Entity ID (`SVX-2026-N1W99` or User UUID).
  - Outcome (`SUCCESS` / `FAILURE`).
- **Filter Controls:** Filter by Actor, Action Type, or Date Range.
- **Security Rule:** Clinical note content and full phone numbers are never included in audit rows.

---

## 4. Implementation Feasibility & Endpoint Mapping

All data required to populate these 6 modules already exists in the PostgreSQL schema:

| Recommended UI Component | Underlying Database Table | Recommended API Route |
| :--- | :--- | :--- |
| System Health Widget | Internal Health & Pool Metrics | `GET /api/v1/crm/admin/health` |
| Staff Directory | `users` | `GET /api/v1/crm/admin/users` |
| Active Sessions Viewer | `user_sessions` | `GET /api/v1/crm/admin/sessions` |
| Session Revocation | `user_sessions` | `POST /api/v1/crm/admin/sessions/:id/revoke` |
| Audit Trail Table | `audit_logs` | `GET /api/v1/crm/admin/audit-logs` |
| Backup Status | File System / Storage Metadata | `GET /api/v1/crm/admin/backups` |

This dashboard can be integrated into `apps/crm/src/pages/settings/SettingsPage.tsx` under a dedicated "Owner Administration" tab restricted strictly to the `super_admin` role.
