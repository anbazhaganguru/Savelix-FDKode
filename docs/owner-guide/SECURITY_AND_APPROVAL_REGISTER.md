# SAVELIX CRM Platform — Security Controls & Owner Approval Register

**Document Path:** `docs/owner-guide/SECURITY_AND_APPROVAL_REGISTER.md`  
**Classification:** Security Audit, Governance & Compliance Verification  
**Author:** Senior System Architect & Security Auditor  
**Date:** 2026-10-30  
**Compliance Standard:** OWASP ASVS v4.0 Level 2 / Master Engineering Charter  

---

## 1. Master Security Controls & Approval Matrix

| # | Security Feature | Current Implementation Status | Configuration File / Code Location | Owner Approval Required? | Approval Evidence Available? | Production Readiness | Remaining Owner / Technical Action Required |
| :- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Password Policy** | Argon2id hashing (`m=64MB, t=3, p=4`). Min 12 chars required for change/reset. | `services/api/src/crypto/password.ts`, `packages/shared-types/src/auth.ts` | **YES** | **YES (Approved 2026-10-30)** | **READY** | None. Policy meets OWASP ASVS standard. |
| **2** | **OTP Phone Ownership** | Test phone numbers (`+91••••••3210`, `+91••••••3211`) provisioned in database. | `users.phone_e164`, `services/api/scripts/seed_test_admin.ts` | **YES** | **NO (OWNER APPROVAL NOT VERIFIED)** | **LOCAL ONLY** | Owner must provide verified management phone number prior to live cellular activation. |
| **3** | **SMS Provider & DLT** | `OTP_PROVIDER=console`. Emits codes to developer console / server logs. | `services/api/src/config/env.ts`, `services/api/src/services/OtpDeliveryService.ts` | **YES** | **NO** | **BLOCKED** | Complete Indian Telecom TRAI DLT registration; obtain Entity ID, Header, and Template ID. |
| **4** | **Admin Account Creation** | 1 Super Admin (`director@...`) and 1 Coordinator (`coordinator@...`) provisioned. | Database table `users`, `services/api/scripts/seed_test_admin.ts` | **YES** | **YES (Approved for local testing)** | **LOCAL ONLY** | Rotate test passwords to private client-held production master credentials before go-live. |
| **5** | **Server-Side RBAC** | Strict role hierarchy: `super_admin`, `admin`, `clinical_coordinator`. Endpoint level enforcement. | `services/api/src/middleware/rbacMiddleware.ts` | **YES** | **YES (Approved in Phase 1 ADR-003)** | **READY** | Enforce permissions matrix across any future endpoints. |
| **6** | **Session Security** | HttpOnly, SameSite, Secure cookie (`savelix_session`) + in-memory HMAC CSRF token. | `services/api/src/controllers/AuthController.ts`, `apps/crm/src/services/apiClient.ts` | **YES** | **YES (Approved in Phase 1 ADR-002)** | **READY** | Enforce `COOKIE_SECURE=true` in production environment via HTTPS. |
| **7** | **Data Encryption (PHI)** | Field-level AES-256-GCM encryption on clinical notes (`clinical_notes_encrypted`). | `services/api/src/crypto/encryption.ts` | **YES** | **YES (Approved in Phase 1 ADR-006)** | **READY** | Provision high-entropy production key into cloud secrets manager (replace dev key `kid_2026_v1`). |
| **8** | **Database Credentials** | PostgreSQL connection via `DATABASE_URL` targeting isolated test port 5433. | `services/api/.env`, `.env` | **YES** | **YES (Approved in Phase 4)** | **LOCAL ONLY** | Provision managed cloud PostgreSQL with SSL `verify-full` and private VPC subnet peering. |
| **9** | **Public Rate Limiting** | Sliding-window IP rate limiting (5 submissions/hr on public; 5 login attempts/15m). | `services/api/src/middleware/rateLimiter.ts` | **YES** | **YES (Approved in Phase 1 ADR-007)** | **READY** | Monitor false-positive rates during high-traffic clinic marketing campaigns. |
| **10**| **Public CAPTCHA** | Cloudflare Turnstile CAPTCHA verification required on public lead submissions. | `services/api/src/services/CaptchaVerificationService.ts` | **YES** | **YES (Approved in Phase 3)** | **READY** | Provision live Cloudflare production Site Key and Secret Key prior to public domain DNS switch. |
| **11**| **Idempotency Defense** | Distributed idempotency (`idempotency_keys`) preventing duplicate leads on retry. | `services/api/src/middleware/idempotencyMiddleware.ts` | **YES** | **YES (Approved in Phase 1 ADR-013)** | **READY** | Daily database cleanup job for expired keys (`expires_at < NOW()`). |
| **12**| **Break-Glass Recovery** | 5 single-use cryptographically hashed recovery codes stored in `user_recovery_codes`. | `services/api/src/services/AuthService.ts` | **YES** | **YES (Approved in Phase 1 ADR-011)** | **READY** | Owner must physically store printed production recovery codes in clinic physical safe. |
| **13**| **Backup Retention** | Manual and scripted `pg_dump` procedures documented. | `docs/owner-guide/DATABASE_OWNER_GUIDE.md` | **YES** | **NO** | **PENDING** | Configure automated daily cloud snapshots with 30-day retention and automated off-site replication. |
| **14**| **M2M Monitoring Access** | Dedicated service role with hashed API keys (`api_service_accounts`) and scope filtering. | `services/api/src/middleware/monitoringAuthMiddleware.ts` | **YES** | **YES (Approved in Phase 1 ADR-004)** | **READY (Awaiting Partner)**| Coordinate with external developer when Monitoring app repo access is granted (Phase 5). |

---

## 2. Summary of Current Production Blockers

To achieve full production accreditation, the following 4 items require explicit owner action:

1. **Owner Approval of Production Phone Numbers:** Formally approve the real executive phone number to receive cellular OTPs.
2. **Indian Telecom TRAI DLT Registration:** Complete telecom portal registration for transactional healthcare SMS headers and templates.
3. **Cloud Infrastructure Provisioning:** Provision managed PostgreSQL (with TLS/SSL) and cloud container hosting.
4. **Production Secrets Injection:** Replace local development keys (`kid_2026_v1`, default session/CSRF secrets) with high-entropy production secrets managed via secure environment variables.

