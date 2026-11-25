# SAVELIX CRM Platform — Disaster Recovery & Reset Operations Runbook

**Document Path:** `docs/owner-guide/RESET_AND_RECOVERY_RUNBOOK.md`  
**Classification:** Incident Response, Disaster Recovery & Emergency Operations  
**Author:** Senior System Architect, Database Administrator & Security Auditor  
**Date:** 2026-10-30  

> [!IMPORTANT]
> **OPERATIONAL CAUTION:** This document outlines recovery procedures. **Do not execute any reset procedure without verified authorization, a pre-change database snapshot, and an active rollback plan.**

---

## Scenario Index

1. [User (Staff / Coordinator) Forgot Password](#scenario-1-user-forgot-password)
2. [Admin (Super Administrator) Forgot Password](#scenario-2-admin-forgot-password)
3. [Admin Account Locked (5 Failed Attempts)](#scenario-3-admin-account-locked)
4. [Registered Management Phone Number Changed](#scenario-4-registered-phone-number-changed)
5. [OTP Service Unavailable (Telecom Outage)](#scenario-5-otp-unavailable-break-glass-recovery)
6. [Emergency Recovery Codes Exhausted](#scenario-6-recovery-codes-exhausted)
7. [Session Hijack or Session Compromise Detected](#scenario-7-session-compromised)
8. [Database Engine Failure or Corruption](#scenario-8-database-corruption-or-failure)
9. [Database Full Backup Restoration](#scenario-9-database-backup-restoration)
10. [Development Test Data Reset](#scenario-10-development-test-data-reset)

---

### Scenario 1: User Forgot Password
*Applicable to Clinical Coordinators or general staff.*

1. **Authorized Actor:** Clinical Coordinator or Super Admin.
2. **Where to Perform:** Web browser at `http://localhost:5174/forgot-password`.
3. **Required Information:** Registered email (`coordinator@savelixclinic.com`), access to registered phone.
4. **Data Changes:**
   - `users.password_hash` updated with new Argon2id hash.
   - All active `user_sessions` for that user set to `is_revoked = TRUE`.
5. **Audit Log Created:** `auth.password_reset.success` in `audit_logs`.
6. **Success Verification:** Coordinator logs in with new password at `/login`.
7. **Rollback Plan:** If OTP fails or user cannot complete, Super Admin can provision a temporary password directly in the database.

---

### Scenario 2: Admin Forgot Password
*Applicable to the primary Super Administrator (`director@savelixclinic.com`).*

1. **Authorized Actor:** Super Administrator.
2. **Where to Perform:** Web browser at `http://localhost:5174/forgot-password`.
3. **Required Information:** Registered admin email, access to management phone for OTP.
4. **Data Changes:**
   - `users.password_hash` updated with new Argon2id hash.
   - All prior admin sessions revoked in `user_sessions`.
   - `users.failed_login_attempts` reset to `0`; `locked_until` cleared.
5. **Audit Log Created:** `auth.password_reset.success`.
6. **Success Verification:** Admin logs in via `/login` and accesses `/settings`.
7. **Rollback Plan:** Use physical safe recovery code via Emergency Break-Glass (Scenario 5).

---

### Scenario 3: Admin Account Locked
*Triggered after 5 consecutive failed login attempts; locked for 15 minutes.*

1. **Authorized Actor:** Database Administrator / Server Operator.
2. **Where to Perform:** Local database server console.
3. **Required Information:** Admin email (`director@savelixclinic.com`).
4. **Data Changes:** `UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE email = $1`.
5. **Audit Log Created:** `auth.account_unlocked_manual`.
6. **Manual Execution Command:**
   ```powershell
   node -e "
   import pg from 'pg';
   const pool = new pg.Pool({ connectionString: 'postgresql://postgres@localhost:5433/savelix_crm_test?sslmode=disable' });
   pool.query(\`
     UPDATE users SET failed_login_attempts = 0, locked_until = NULL 
     WHERE email = 'director@savelixclinic.com' RETURNING email, full_name;
   \`).then(res => { console.log('Account unlocked:', res.rows[0]); pool.end(); });
   "
   ```
7. **Success Verification:** Attempt login immediately; verify HTTP 423 error is no longer returned.
8. **Rollback Plan:** Account will naturally re-lock if 5 wrong passwords are submitted again.

---

### Scenario 4: Registered Phone Number Changed
*Clinic management transitions to a new cellular device.*

1. **Authorized Actor:** System Owner with physical identification verification.
2. **Where to Perform:** Database administrative script.
3. **Required Information:** New E.164 phone number (e.g., `+919876543299`).
4. **Data Changes:** `UPDATE users SET phone_e164 = $1 WHERE email = $2`.
5. **Audit Log Created:** `admin.phone_number_updated` in `audit_logs`.
6. **Manual Execution Command:**
   ```powershell
   node -e "
   import pg from 'pg';
   const pool = new pg.Pool({ connectionString: 'postgresql://postgres@localhost:5433/savelix_crm_test?sslmode=disable' });
   async function update() {
     const email = 'director@savelixclinic.com';
     const newPhone = '+919876543299'; // Owner approved number
     await pool.query('UPDATE users SET phone_e164 = $1 WHERE email = $2', [newPhone, email]);
     console.log('Phone number updated successfully.');
     await pool.end();
   }
   update();
   "
   ```
7. **Success Verification:** Request OTP in Settings; confirm masked phone hint reflects new digits.
8. **Rollback Plan:** Re-run script with prior verified number.

---

### Scenario 5: OTP Unavailable (Break-Glass Recovery)
*Cellular provider outage or SMS gateway failure.*

1. **Authorized Actor:** Super Administrator.
2. **Where to Perform:** Web browser at `http://localhost:5174/login`.
3. **Required Information:** Admin email, admin password, and 1 unconsumed recovery code from the physical vault (`A9K2-87BX-4M`).
4. **Procedure:**
   - On the login screen, click **"Emergency Break-Glass Recovery"**.
   - Enter email, password, and recovery code. Click **"Authenticate via Emergency Recovery"**.
5. **Data Changes:**
   - The used recovery code in `user_recovery_codes` is set to `is_used = TRUE, used_at = NOW()`.
   - New session inserted in `user_sessions`.
6. **Audit Log Created:** `auth.recovery_login.success` (noting remaining recovery code count).
7. **Success Verification:** Lands on Overview dashboard; remaining codes count is decremented.
8. **Rollback Plan:** Consumed codes cannot be un-burned. Re-generate new recovery codes (Scenario 6).

---

### Scenario 6: Recovery Codes Exhausted
*All 5 physical recovery codes have been consumed.*

1. **Authorized Actor:** Super Administrator authenticated on the system or Database Administrator.
2. **Where to Perform:** Database maintenance console.
3. **Required Information:** Admin user ID (`7b8f9e01-23a4-4b5c-6d7e-8f901a2b3c4d`).
4. **Data Changes:** Generates 5 new cryptographically secure recovery codes, stores SHA-256 hashes in `user_recovery_codes`, and revokes all old codes.
5. **Audit Log Created:** `auth.recovery_codes_regenerated`.
6. **Execution Command:**
   ```powershell
   node -e "
   import pg from 'pg';
   import crypto from 'crypto';
   const pool = new pg.Pool({ connectionString: 'postgresql://postgres@localhost:5433/savelix_crm_test?sslmode=disable' });
   async function regen() {
     const email = 'director@savelixclinic.com';
     const userRes = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
     const userId = userRes.rows[0].id;
     await pool.query('DELETE FROM user_recovery_codes WHERE user_id = $1', [userId]);
     
     const newCodes = [];
     for(let i=0; i<5; i++) {
       const code = 'SAVELIX-RC-' + crypto.randomBytes(4).toString('hex').toUpperCase();
       const hash = crypto.createHash('sha256').update(code).digest('hex');
       await pool.query('INSERT INTO user_recovery_codes (user_id, code_hash) VALUES ($1, $2)', [userId, hash]);
       newCodes.push(code);
     }
     console.log('PRINT AND STORE IN PHYSICAL SAFE:');
     console.table(newCodes);
     await pool.end();
   }
   regen();
   "
   ```
7. **Success Verification:** Store printout in physical safe; query `SELECT count(*) FROM user_recovery_codes WHERE is_used = FALSE` (returns 5).
8. **Rollback Plan:** Keep prior backup of codes until new ones are verified.

---

### Scenario 7: Session Compromised
*Admin laptop lost, stolen, or suspicious concurrent IP access identified.*

1. **Authorized Actor:** Any administrator or Database Administrator.
2. **Where to Perform:** Direct database query or CRM Settings.
3. **Required Information:** Compromised user ID or `ALL`.
4. **Data Changes:**
   `UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1;`
5. **Audit Log Created:** `auth.sessions_emergency_revoked`.
6. **Emergency Command:**
   ```powershell
   node -e "
   import pg from 'pg';
   const pool = new pg.Pool({ connectionString: 'postgresql://postgres@localhost:5433/savelix_crm_test?sslmode=disable' });
   pool.query('UPDATE user_sessions SET is_revoked = TRUE').then(res => {
     console.log('ALL active user sessions revoked globally. Count:', res.rowCount);
     pool.end();
   });
   "
   ```
7. **Success Verification:** Refresh CRM dashboard; verify all active browsers are immediately redirected to `/login`.
8. **Rollback Plan:** Users re-authenticate with credentials to establish fresh, uncompromised sessions.

---

### Scenario 8: Database Corruption or Failure
*PostgreSQL cluster process terminates or data files report corruption.*

1. **Authorized Actor:** Database Administrator.
2. **Where to Perform:** Windows PowerShell command line.
3. **Required Information:** Most recent verified `.dump` file from `backups/`.
4. **Procedure:**
   - Stop backend API server (`task-1946`).
   - Stop corrupted database process.
   - Archive corrupted data directory: `Rename-Item .savelix_pgdata .savelix_pgdata_corrupted_<TIMESTAMP>`.
   - Initialize fresh data directory: `initdb.exe -D .savelix_pgdata -U postgres -A trust`.
   - Start database engine on port 5433.
   - Recreate database: `createdb.exe -p 5433 -U postgres savelix_crm_test`.
   - Restore latest snapshot using `pg_restore` (Scenario 9).
5. **Success Verification:** Run test queries and verify record counts match pre-incident audit metrics.

---

### Scenario 9: Database Backup Restoration
*Restoring database from a known good backup file.*

1. **Authorized Actor:** Database Administrator with owner authorization.
2. **Where to Perform:** Database host server.
3. **Required Information:** Target `.dump` file path.
4. **Execution Command:**
   ```powershell
   & "C:\Program Files\PostgreSQL\17\bin\pg_restore.exe" `
     -h localhost `
     -p 5433 `
     -U postgres `
     -d savelix_crm_test `
     -c `
     -v `
     "C:\Users\Sivaneshwari P\SAVELIX-CRM-PLATFORM\backups\<BACKUP_NAME>.dump"
   ```
5. **Success Verification:** `SELECT COUNT(*) FROM leads;` confirms expected record counts.
6. **Rollback Plan:** Re-run restoration pointing to the previous pre-restoration snapshot.

---

### Scenario 10: Development Test Data Reset
*Restoring clean seed data for QA testing without breaking schema.*

1. **Authorized Actor:** Development Engineer / QA Lead.
2. **Where to Perform:** Repository root terminal.
3. **Required Information:** Safe test target assert (`savelix_crm_test`).
4. **Execution Command:**
   ```powershell
   npm run seed:admin --workspace=@savelix/api
   ```
5. **Data Changes:** Upserts Super Admin, Clinical Coordinator, 5 recovery codes, and 4 synthetic test leads with encrypted clinical notes.
6. **Success Verification:** Run `npm run test --workspaces` (127 tests pass).
7. **Rollback Plan:** Re-import latest pre-seed database dump.

