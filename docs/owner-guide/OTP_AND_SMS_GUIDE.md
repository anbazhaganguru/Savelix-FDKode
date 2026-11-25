# SAVELIX CRM Platform — OTP, SMS & Cellular Delivery Guide

**Document Path:** `docs/owner-guide/OTP_AND_SMS_GUIDE.md`  
**Classification:** Telecommunications Compliance, SMS Gateway Operations & MFA Verification  
**Author:** Senior System Architect & Application Security Auditor  
**Date:** 2026-10-30  
**Regulatory Framework:** Indian Telecom TRAI DLT Regulations (Commercial Communications Customer Preference Regulations)  

---

## 1. Registered Admin Phone Numbers & Approval Status

The database table `users` contains the telephone numbers to which OTP codes are routed:

| Account Email | Account Full Name | Role | Registered Phone (Masked) | Owner Approval Status | Database Column |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `director@savelixclinic.com` | Dr. Savelix Director | `super_admin` | `+91••••••3210` | **OWNER APPROVAL NOT VERIFIED** *(Synthetic test fixture from seed script)* | `users.phone_e164` |
| `coordinator@savelixclinic.com` | Jane Coordinator | `clinical_coordinator` | `+91••••••3211` | **OWNER APPROVAL NOT VERIFIED** *(Synthetic test fixture from seed script)* | `users.phone_e164` |

> [!WARNING]
> **OWNER APPROVAL NOT VERIFIED:** The phone numbers currently in the test database are development placeholders created by [`services/api/scripts/seed_test_admin.ts`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/services/api/scripts/seed_test_admin.ts). They are **not** real client numbers. Before production deployment, the actual clinic management phone number must be explicitly verified and approved in writing by the platform owner.

---

## 2. Current OTP Delivery Mechanism & Environment Mode

| Parameter | Current Active Configuration (2026-10-30) | Production Requirement |
| :--- | :--- | :--- |
| **`OTP_PROVIDER`** | `console` | `twilio`, `aws_sns`, or `msg91` |
| **`ALLOW_LOCAL_CONSOLE_OTP`** | `true` | `false` **(Strictly enforced by `env.ts` in production)** |
| **Where OTP Goes Currently** | **Local Developer Console & Server Logs** | Direct Cellular Network / SMS / WhatsApp |
| **Real SMS Delivery Implemented?** | **NO (Not yet operational in production)** | **YES (Mandatory via official carrier gateway)** |
| **Provider Credentials Status** | **ABSENT (Placeholders only)** | Must be provisioned in secrets manager |

### How Local Console OTP Operates
Implemented in [`services/api/src/services/OtpDeliveryService.ts`](file:///c:/Users/Sivaneshwari%20P/SAVELIX-CRM-PLATFORM/services/api/src/services/OtpDeliveryService.ts):
```
[LOCAL CONSOLE OTP DELIVERY] To: ••••••3210 | CODE: 609393 (Valid for 5 min)
```
When `ALLOW_LOCAL_CONSOLE_OTP=true`, OTPs are emitted safely to the backend terminal log. In production mode (`NODE_ENV=production`), `env.ts` actively prevents server startup if `ALLOW_LOCAL_CONSOLE_OTP` is enabled, guaranteeing zero leakage of codes to logs.

---

## 3. Indian Telecom TRAI DLT Requirements (Regulatory Blocker)

Under Telecom Regulatory Authority of India (TRAI) regulations, bulk or transactional SMS delivery in India cannot function without verified DLT (Distributed Ledger Technology) registration:

| Required DLT Identifier | Environment Variable | Current Status | Description |
| :--- | :--- | :--- | :--- |
| **Principal Entity ID** | `TRAI_DLT_ENTITY_ID` | **MISSING** | Clinic legal corporate registration ID issued by telecom operator (Jio/Airtel/Vi). |
| **Sender Header ID** | `TRAI_DLT_HEADER_ID` | **MISSING** | 6-character registered sender alphanumeric header (e.g., `SVXCLN`). |
| **Registered Template ID** | `TRAI_DLT_TEMPLATE_ID` | **MISSING** | Pre-approved SMS body template: *"Your SAVELIX CRM verification code is {#var#}. Valid for 5 minutes."* |

> [!IMPORTANT]
> Real cellular SMS dispatch cannot be activated until the clinic management registers on a TRAI DLT portal and provides these three credentials.

---

## 4. OTP Lifecycle, Limits & Rate Limiting

| Parameter | Configured Value | Enforcement Location | Security Purpose |
| :--- | :--- | :--- | :--- |
| **Code Format** | 6 numeric digits (`000000`–`999999`) | `generateOtp()` in `tokens.ts` | Cryptographically random using `crypto.randomInt()`. |
| **Expiry Duration** | 300 seconds (5 minutes) | `otp_challenges.expires_at` | Limits exposure window for intercepted or forwarded codes. |
| **Maximum Verification Attempts** | 3 attempts per challenge | `otp_challenges.max_attempts` | Defends against online brute-force guessing of the 6-digit code. |
| **Resend Cooldown** | 60 seconds | `otp_challenges.resend_available_at` | Prevents telecom API flooding and SMS toll fraud. |
| **Challenge Invalidation** | Atomic single-use burn (`is_verified = TRUE`) | Database transaction in `AuthService.ts` | Eliminates replay attacks and concurrent verification race conditions. |
| **Endpoint Rate Limiting** | 5 requests per 15 minutes per IP | `recoveryRateLimiter` middleware | Blocks automated scripted credential recovery probes. |

---

## 5. Protocol for Updating the Registered Phone Number

Because the registered management phone is the primary hardware trust anchor for password changes and recovery, changing it requires strict operational security:

### Who is Authorized to Change the Number?
1. The **System Owner / Super Administrator** in documented dual-custody.
2. A database administrator with direct server access during an approved maintenance window.

### Secure Update Procedure (Direct Database Maintenance)
```powershell
# 1. Verify owner written authorization and target phone number (+91 E.164 format)
# 2. Update the phone number in the database
node -e "
import pg from 'pg';
const pool = new pg.Pool({ connectionString: 'postgresql://postgres@localhost:5433/savelix_crm_test?sslmode=disable' });
async function updatePhone() {
  const email = 'director@savelixclinic.com';
  const newPhone = '+919999999999'; // Replace with owner-verified number

  await pool.query('UPDATE users SET phone_e164 = $1, updated_at = NOW() WHERE email = $2', [newPhone, email]);
  await pool.query(\`
    INSERT INTO audit_logs (actor_type, actor_id, action, target_type, target_id, details)
    VALUES ('admin_user', 'system_maintenance', 'admin.phone_number_updated', 'user', $1, $2::jsonb)
  \`, [email, JSON.stringify({ updated_phone_hint: '••••••' + newPhone.slice(-4) })]);

  console.log('Phone number updated successfully and audit log recorded.');
  await pool.end();
}
updatePhone();
"
```

### Verification & Rollback
- **Verification:** Log in to CRM, navigate to **Settings** (`/settings`), click "Request Verification OTP", and confirm the masked phone hint matches the new number.
- **Rollback:** Re-run the update script with the prior verified number.

