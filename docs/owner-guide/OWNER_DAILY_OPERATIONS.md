# SAVELIX CRM Platform — Daily Operations & Administrator Manual

**Document Path:** `docs/owner-guide/OWNER_DAILY_OPERATIONS.md`  
**Classification:** Day-to-Day Administration, Health Checks & System Monitoring  
**Target Audience:** System Owner, Executive Management, Clinic Operations Leads  
**Date:** 2026-10-30  

---

## 1. Daily Startup Procedure (In Plain English)

To run the SAVELIX CRM system locally on your computer, three components must be started in this exact order:

```
[ Step 1: Database Engine ]  ──►  [ Step 2: Backend API ]  ──►  [ Step 3: CRM Dashboard ]
   PostgreSQL (Port 5433)            Express (Port 4000)             Vite (Port 5174)
```

### Step 1: Start the Database Engine
Open **PowerShell** and run:
```powershell
& "C:\Program Files\PostgreSQL\17\bin\postgres.exe" -D "C:\Users\Sivaneshwari P\.savelix_pgdata" -p 5433
```
*What this does:* Starts the local database cluster where all patient enquiries, accounts, and audit trails live.

### Step 2: Start the Backend API Server
Open a **second PowerShell window**, navigate to the project directory, and run:
```powershell
cd "C:\Users\Sivaneshwari P\SAVELIX-CRM-PLATFORM"
node backend/api/dist/server.js
```
*Expected terminal output:*
`[INFO] SAVELIX Central API server listening on port 4000 {"env":"development","port":4000,"version":"v1"}`

### Step 3: Start the CRM Frontend Dashboard
Open a **third PowerShell window**, navigate to the project directory, and run:
```powershell
cd "C:\Users\Sivaneshwari P\SAVELIX-CRM-PLATFORM"
npm run dev --workspace=@savelix/crm
```
*Expected terminal output:*
`VITE v8.3.5 ready in ... ms`  
`➜ Local: http://localhost:5174/`

Now open your web browser and navigate to **`http://localhost:5174`**.

---

## 2. Quick Health Check (Are All Services Running?)

To verify all three components are healthy without opening multiple terminals, open your browser or run this one-line command:

```powershell
curl http://localhost:5174/api/v1/public/health
```

### What You Should See (Healthy System):
```json
{
  "status": "pass",
  "version": "1.0.0",
  "database": "connected",
  "timestamp": "2026-10-30T10:20:16.773Z"
}
```

- **`status: "pass"`:** The backend API is alive and processing requests.
- **`database: "connected"`:** The backend has a healthy connection to PostgreSQL.
- **Port 5174 responded:** The Vite frontend proxy is functioning properly.

---

## 3. How to Log In & Access the System

1. Navigate to: **`http://localhost:5174/login`**
2. Enter your credentials:
   - **Super Administrator:** `director@savelixclinic.com` / `CorrectHorseBatteryStaple!2026`
   - **Clinical Coordinator:** `coordinator@savelixclinic.com` / `CoordinatorPassword2026!`
3. Click **"Sign In to CRM Dashboard"**.
4. You will immediately land on the **Overview Dashboard** (`/`). Normal login requires no OTP.

---

## 4. How to Inspect System Logs & Identify Errors

When diagnosing issues (e.g., someone cannot log in or an enquiry is missing), review the live server terminal where `server.js` is running:

| Log Message Pattern | What It Means in Plain English | Recommended Action |
| :--- | :--- | :--- |
| `[AUDIT] auth.login.success` | An administrator successfully logged into the platform. | None; normal operation. |
| `[AUDIT] auth.login.failed (PASSWORD_MISMATCH)` | Someone entered the wrong password for an account. | If frequent from one IP, check for typo or potential intrusion attempt. |
| `[WARN] Operational error: Account temporarily locked` | A user entered 5 wrong passwords. Account is locked for 15 minutes. | Wait 15 minutes or use Scenario 3 in [`RESET_AND_RECOVERY_RUNBOOK.md`](./RESET_AND_RECOVERY_RUNBOOK.md). |
| `[AUDIT] auth.otp_dispatched` | A 6-digit OTP code was generated for password change or reset. | In local testing, the code is printed right above this line in the console! |
| `[LOCAL CONSOLE OTP DELIVERY] To: ••••••3210 \| CODE: 123456` | The active verification code for testing. | Enter this 6-digit code into the web interface. |
| `[AUDIT] lead.public_submission` | A customer successfully submitted an enquiry form on the website. | Review the new lead on the **Leads** page in the CRM. |

---

## 5. How to Confirm Lead Data Is Being Saved

To verify that customer submissions are properly stored in the authoritative database:

1. **Option A (Via CRM Dashboard):**
   - Click **Leads** in the CRM navigation sidebar (`/leads`).
   - Confirm that recent submissions appear at the top of the table with reference codes formatted like `SVX-2026-XXXXX`.
   - Click **"View Details"** on any lead to confirm intake details, contact phone, and requested clinical service.

2. **Option B (Direct Database Query):**
   ```powershell
   node -e "
   import pg from 'pg';
   const pool = new pg.Pool({ connectionString: 'postgresql://postgres@localhost:5433/savelix_crm_test?sslmode=disable' });
   pool.query('SELECT reference_code, full_name, phone, canonical_status, created_at FROM leads ORDER BY created_at DESC LIMIT 5').then(res => {
     console.table(res.rows);
     pool.end();
   });
   "
   ```

---

## 6. How to Stop and Restart Services Safely

### Stopping Services
In each PowerShell terminal running a service, press:
```
Ctrl + C
```
- **PostgreSQL:** Closes client connections and commits write buffers to disk cleanly.
- **Express Backend:** Stops accepting incoming requests.
- **CRM Frontend:** Stops the local web development server.

### Restarting Services
To restart any stopped service, simply rerun its corresponding startup command from Section 1. Data will not be lost.

