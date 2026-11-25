Ran inspect project root directory
Analyzed package.json:L1-32
Analyzed .env.example:L1-11
Ran check for environment files
Analyzed vite.config.js:L1-51
Ran list .github workflows
Analyzed deploy.yml:L1-59
Ran list src directory contents
Ran list all source, doc, and test files
Ran list public directory files
Analyzed README.md:L1-144
Analyzed main.jsx:L1-21
Analyzed App.jsx:L1-67
Analyzed Layout.jsx:L1-80
Ran search for forms and submission handlers · Exited with code 1
Ran search for forms and submission handlers
Ran search for input elements
Ran search for network calls and URLs
Ran search for client storage usage
Analyzed AppointmentModal.jsx:L1-418
Analyzed Contact.jsx:L1-302
Ran search for CTA occurrences
Analyzed EducationInternship.jsx:L1-100
Analyzed EducationInternship.jsx:L101-260
Analyzed Navbar.jsx:L1-100
Analyzed Navbar.jsx:L300-340
Analyzed Footer.jsx:L1-161
Analyzed FounderProfile.jsx:L80-130
Analyzed FounderNameplate.jsx:L1-130
Analyzed sw.js:L1-22
Analyzed serviceWorkerRegistration.js:L1-101
Analyzed index.html:L1-26
Analyzed verify-performance-and-reveals.mjs:L1-60
Analyzed balancia-reference-fidelity-audit.md:L1-50
Ran search docs for backend/crm/enquiry references
Ran check recent git commits
Ran check git remotes
Ran check git status
Analyzed navigation.js:L1-87
Analyzed tokens.js:L1-39
Analyzed index.css:L1-60
Ran run Oxlint linter
Checked task Run Oxlint linter
Ran run production build check
Checked task Run production build check
Analyzed navigation.js:L1-83
Analyzed ErrorBoundary.jsx:L1-100
Analyzed verify-navbar-sticky.mjs:L1-50
Analyzed .gitignore:L1-51
Ran list all git branches
Ran list git tags
Ran inspect .agents directory
Ran check for other savelix folders
Ran check for crm folders
Ran check for monitor folders
Created SAVELIX_PHASE_0_AUDIT_REPORT.md
Ran verify git status unchanged

# SAVELIX Web Platform — Phase 0 Read-Only Technical & Security Audit Report

**Audit Type:** Phase 0 Architecture, Lead-Flow & Security Assessment  
**Project:** SAVELIX Psychiatric Clinic & Rehabilitation Centre (`savelix-fkode`)  
**Workspace Path:** `C:\Users\Sivaneshwari P\Savelix-FDKode`  
**Git Remote:** `https://github.com/anbazhaganguru/Savelix-FDKode.git` (Branch: `main`)  
**Audit Document Artifact:** [`SAVELIX_PHASE_0_AUDIT_REPORT.md`](file:///C:/Users/Sivaneshwari%20P/.gemini/antigravity/brain/e9317965-834d-4bd0-9056-6ff14cd235dc/SAVELIX_PHASE_0_AUDIT_REPORT.md)  
**Auditor Roles:** Senior Full-Stack Engineer, Software Architect, Security Reviewer  
**Audit Mode:** Strict Read-Only (Zero code modifications, zero dependency changes, zero database mutations)

---

## A. Executive Summary

This Phase 0 audit provides an exhaustive, evidence-backed evaluation of the existing SAVELIX web platform ahead of designing and integrating a separate centralized CRM and Leads Monitoring platform.

### Key Audit Conclusions
1. **Architecture Classification:** The project is a pure static client-side Single Page Application (SPA) built with React 19.2.8, Vite 8.3.0, Tailwind CSS 3.4.19, React Router DOM 7.18.4, and GSAP 3.15.0. It contains zero server-side code, zero backend endpoints, zero database drivers, and zero cloud API connections.
2. **Current Lead Capture Destination (CRITICAL FINDING):** **No leads are persisted.** The website features two distinct inquiry forms:
   - Global [`AppointmentModal`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/ui/AppointmentModal.jsx)
   - Inline Consultation Form on `/contact` ([`Contact.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/Contact.jsx))
   
   Both submission handlers perform simulated in-memory state transitions (`setTimeout` or direct `useState` updates) and immediately present success screens. The submitted patient data (full name, phone/email, selected psychiatric service, and clinical notes) **remains exclusively in transient browser RAM and is completely wiped** when the user dismisses the dialog, reloads, or navigates away. No API request is dispatched, no email is sent, and no browser storage (`localStorage`/`sessionStorage`/`indexedDB`) is used.
3. **Clinical & Operational Safety Concern:** From a healthcare communication perspective, visitors are shown reassuring messages (*"Your consultation request... has been securely noted. Our clinical coordinator will reach out to you..."*), while in reality the clinic never receives the inquiry. This creates an immediate risk of unserviced clinical inquiries or lost urgent consultations until the backend CRM API is connected.
4. **Build & Code Health:** The repository passes linting with 0 errors and 0 warnings (`oxlint .` over 57 files). The production build compiles cleanly in 4.00s via Vite into a static distribution bundle with an SPA fallback (`404.html`) configured for GitHub Pages hosting.
5. **Phase 0 Status:** **PASS** for Phase 0 architectural audit completion; **BLOCKED** for production lead acquisition until a central CRM Lead Ingestion API is provisioned and integrated.

---

## B. Verified Current Architecture

```
[ Visitor Browser ]
       │
       ▼
[ GitHub Pages CDN / Static Host ]
       │  (Serves static assets: HTML, CSS, JS, SVG, WebP)
       ▼
[ React 19 SPA Client Engine ]
       │
       ├── Layout Shell (src/components/layout/Layout.jsx)
       │     ├── Sticky / Scroll-Aware Navbar (Navbar.jsx)
       │     ├── Motion Orchestrator (MotionOrchestrator.jsx -> GSAP 3)
       │     ├── Smooth Scroll Provider (SmoothScrollProvider.jsx)
       │     ├── Error Boundary (ErrorBoundary.jsx)
       │     ├── Persistent Clinical Footer (Footer.jsx)
       │     └── Global Modal Shell (AppointmentModal.jsx)
       │
       ├── React Router DOM (v7.18.4) — 14 Routes
       │     ├── Static Public Pages (Home, About, Services, Conditions, etc.)
       │     └── 7 Service Detail Pages (Psychiatric Care, Rehab, etc.)
       │
       └── Form Handling (AppointmentModal.jsx & Contact.jsx)
             │
             └── [ Transient React useState Memory ]
                   ├── fullName / name
                   ├── contactInfo / contact
                   ├── service / serviceInterest
                   └── notes / message
                         │
                         ▼
                   [ DISCARDED ON MODAL CLOSE / REFRESH ]
                   (No HTTP POST / No Database / No Email)
```

### 1. Framework & Runtime Versions
- **Node Environment Target:** Node.js 20 ([`.github/workflows/deploy.yml#L31-L35`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/.github/workflows/deploy.yml#L31-L35))
- **UI Framework:** React `19.2.8` & React DOM `19.2.8` ([`package.json#L18-L19`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/package.json#L18-L19))
- **Application Router:** React Router DOM `7.18.4` ([`package.json#L20`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/package.json#L20))
- **Build Tool & Bundler:** Vite `8.3.0` with `@vitejs/plugin-react` `6.1.1` ([`package.json#L25,L30`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/package.json#L25-L30))
- **Animation Framework:** GSAP `3.15.0` & `@gsap/react` `2.1.2` ([`package.json#L15-L16`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/package.json#L15-L16))
- **Iconography:** `lucide-react` `1.57.0` ([`package.json#L17`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/package.json#L17))
- **CSS Architecture:** Tailwind CSS `3.4.19`, PostCSS `8.5.30`, Autoprefixer `10.6.1` ([`package.json#L26,L28,L29`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/package.json#L26-L29))
- **Static Linter:** Oxlint `1.81.0` ([`package.json#L27`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/package.json#L27), [`.oxlintrc.json`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/.oxlintrc.json))

### 2. Application Route Map (14 Verified Routes)
Declared in [`src/App.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/App.jsx#L28-L65):
| Route Path | Page Component | File Path | Lead Capture Mechanism |
| :--- | :--- | :--- | :--- |
| `/` | `Home` | [`src/pages/Home.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/Home.jsx) | Hero CTA & Final CTA -> opens `AppointmentModal` |
| `/about` | `About` | [`src/pages/About.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/About.jsx) | Hero CTA & Section CTA -> opens `AppointmentModal` |
| `/services` | `Services` | [`src/pages/Services.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/Services.jsx) | Hero CTA & Section CTA -> opens `AppointmentModal` |
| `/services/psychiatric-care` | `PsychiatricCare` | [`src/pages/services/PsychiatricCare.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/services/PsychiatricCare.jsx) | Hero CTA & Section CTA -> opens `AppointmentModal` |
| `/services/psychological-counselling` | `PsychologicalCounselling` | [`src/pages/services/PsychologicalCounselling.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/services/PsychologicalCounselling.jsx) | Hero CTA & Section CTA -> opens `AppointmentModal` |
| `/services/psychiatric-rehabilitation` | `PsychiatricRehabilitation` | [`src/pages/services/PsychiatricRehabilitation.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/services/PsychiatricRehabilitation.jsx) | Hero CTA & Section CTA -> opens `AppointmentModal` |
| `/services/family-counselling` | `FamilyCounselling` | [`src/pages/services/FamilyCounselling.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/services/FamilyCounselling.jsx) | Hero CTA & Section CTA -> opens `AppointmentModal` |
| `/services/substance-use-support` | `SubstanceUseSupport` | [`src/pages/services/SubstanceUseSupport.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/services/SubstanceUseSupport.jsx) | Hero CTA & Section CTA -> opens `AppointmentModal` |
| `/services/child-adolescent-counselling` | `ChildAdolescentCounselling` | [`src/pages/services/ChildAdolescentCounselling.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/services/ChildAdolescentCounselling.jsx) | Hero CTA & Section CTA -> opens `AppointmentModal` |
| `/services/inpatient-safety-monitoring` | `InpatientSafetyMonitoring` | [`src/pages/services/InpatientSafetyMonitoring.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/services/InpatientSafetyMonitoring.jsx) | Hero CTA & Section CTA -> opens `AppointmentModal` |
| `/conditions` | `Conditions` | [`src/pages/Conditions.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/Conditions.jsx) | Hero CTA & Section CTA -> opens `AppointmentModal` |
| `/education-internship` | `EducationInternship` | [`src/pages/EducationInternship.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/EducationInternship.jsx) | Links to `/contact` & opens `AppointmentModal` |
| `/why-savelix` | `WhySavelix` | [`src/pages/WhySavelix.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/WhySavelix.jsx) | Hero CTA & Section CTA -> opens `AppointmentModal` |
| `/contact` | `Contact` | [`src/pages/Contact.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/Contact.jsx) | **Inline Contact Form** + Hero Modal Launcher |
| `*` (Catch-all) | `NotFound` | [`src/pages/NotFound.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/NotFound.jsx) | Fallback navigation buttons to `/` |

---

## C. Project Structure & Important Files

```text
Savelix-FDKode/
├── .github/workflows/deploy.yml        # CI/CD GitHub Pages deployment workflow
├── docs/
│   └── balancia-reference-fidelity-audit.md # Architectural design blueprint
├── public/
│   ├── assets/                         # Responsive imagery, logos, brand emblems
│   ├── favicon.svg                     # Browser favicon
│   ├── icons.svg                       # SVG sprite sheet
│   └── sw.js                           # Passive Service Worker stub
├── src/
│   ├── components/
│   │   ├── about/FounderProfile.jsx    # Founder bio & Instagram anchor link
│   │   ├── common/
│   │   │   ├── BackButton.jsx          # History-aware back navigation
│   │   │   ├── ErrorBoundary.jsx       # Global React runtime boundary
│   │   │   ├── MotionOrchestrator.jsx  # GSAP ScrollTrigger timeline manager
│   │   │   └── ScrollToTop.jsx         # Scroll reset on route transition
│   │   ├── home/                       # Homepage feature sections & teasers
│   │   │   ├── Hero.jsx                # Top hero with Appointment CTA
│   │   │   ├── FinalCta.jsx            # Pre-footer appointment callout
│   │   │   └── founder/                # Portrait & identity plaque
│   │   ├── layout/
│   │   │   ├── Footer.jsx              # Global footer with appointment launcher
│   │   │   ├── Layout.jsx              # Application shell & modal provider
│   │   │   ├── Navbar.jsx              # Global sticky navigation with CTA
│   │   │   └── PageHero.jsx            # Shared inner page hero layout
│   │   └── ui/
│   │       ├── AppointmentModal.jsx    # PRIMARY INQUIRY FORM MODAL
│   │       ├── Logo.jsx                # Vector brand mark & wordmark
│   │       └── decor/                  # Decorative background SVGs
│   ├── config/
│   │   ├── navigation.js               # Route paths, service metadata, CTA config
│   │   └── tokens.js                   # Color palette, spacing, typography constants
│   ├── context/
│   │   ├── SmoothScrollContext.js      # Scroll coordination context
│   │   └── SmoothScrollProvider.jsx    # Modal scroll-lock coordination
│   ├── hooks/
│   │   └── useSmoothScroll.js          # Hook for scroll locking
│   ├── lib/gsap.js                     # GSAP ScrollTrigger registration & easing tokens
│   ├── pages/                          # Page views (including 7 service detail pages)
│   │   └── Contact.jsx                 # SECONDARY INLINE INQUIRY FORM
│   ├── services/
│   │   └── serviceWorkerRegistration.js# PWA registration lifecycle manager
│   ├── styles/index.css                # Tailwind directives & CSS custom properties
│   ├── utils/navigation.js             # Session history tracker
│   ├── App.jsx                         # Main route configuration
│   └── main.jsx                        # React root bootstrap & error boundary
├── tests/
│   ├── verify-navbar-sticky.mjs        # CDP sticky navigation test suite
│   └── verify-performance-and-reveals.mjs # CDP GSAP motion verification suite
├── .env.example                        # Template for VITE_BASE_PATH
├── .gitignore                          # Standard git ignore definitions
├── .oxlintrc.json                      # Oxlint linter configuration
├── index.html                          # HTML5 shell & Google Fonts preconnect
├── package.json                        # Scripts & dependencies
├── postcss.config.js                   # PostCSS configuration
├── tailwind.config.js                  # Tailwind palette & token mapping
└── vite.config.js                      # Base path resolver & 404 SPA fallback plugin
```

---

## D. CTA & Contact Form Inventory

| Form / CTA Identifier | File Location | UI Element Type | Trigger / Location | Fields Collected | Validation Type | Submission Destination |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Form 1: Appointment & Enquiry Modal** | [`src/components/ui/AppointmentModal.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/ui/AppointmentModal.jsx#L16-L418) | Accessible Modal Overlay (`<form>`) | Launched by: <br>• Navbar CTA button<br>• Mobile drawer CTA<br>• Hero "Book an Appointment"<br>• Inner PageHero CTAs (11 pages)<br>• FinalCta section<br>• Footer CTA button<br>• Contact page button | 1. `fullName` (text)<br>2. `contactInfo` (text: phone/email)<br>3. `service` (dropdown: 7 services)<br>4. `notes` (textarea: optional) | Client-side JS (`validateField`):<br>• `fullName`: length >= 2<br>• `contactInfo`: length >= 5 | **Transient React State Only** (`formData`). Wiped on close or refresh. |
| **Form 2: Consultation & Enquiry Form** | [`src/pages/Contact.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/Contact.jsx#L173-L295) | Inline Page Section (`<form>`) | `/contact` route (Right column) | 1. `name` (text)<br>2. `contact` (text: phone/email)<br>3. `serviceInterest` (dropdown: 8 options)<br>4. `message` (textarea: optional) | Browser Native HTML5 only:<br>• `required` on name and contact.<br>• No format/regex validation. | **Transient React State Only** (`formData`). Wiped on submit-another or refresh. |
| **CTA 3: Internship Enquiry** | [`src/pages/EducationInternship.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/EducationInternship.jsx#L75-L81) | Link (`<Link to="/contact">`) | Hero banner of `/education-internship` | None (Navigation CTA) | N/A | Navigates to `/contact` (explicit source note in code states application destination is missing). |
| **CTA 4: Instagram Link** | [`src/components/about/FounderProfile.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/about/FounderProfile.jsx#L106-L130) | External Anchor (`<a>`) | Founder profile section on `/about` | None (External Social Link) | N/A | Opens `https://www.instagram.com/manasu_mukkiyam/` in new tab (`rel="noopener noreferrer"`). |

---

## E. Lead-Flow Trace for Each Form

### 1. Form 1: `AppointmentModal.jsx`
```
[ User Clicks "Book an Appointment" ]
       │
       ▼
[ Modal Opens ] ─── (Body scroll locked via SmoothScrollProvider)
       │
       ▼
[ User Fills Fields ]
  • fullName: "Jane Doe"
  • contactInfo: "+91 9876543210"
  • service: "Psychiatric Care"
  • notes: "Initial consultation request"
       │
       ▼
[ User Clicks "Submit Request" ]
       │
       ▼
[ Validation: validateField() (AppointmentModal.jsx:105-115) ]
  ├── If fullName.trim().length < 2 ──► Returns error; Focuses firstInputRef
  ├── If contactInfo.trim().length < 5 ──► Returns error; Focuses input
  └── If Valid ──► Continues
       │
       ▼
[ Submission Handler: handleSubmit() (AppointmentModal.jsx:134-154) ]
  • Calls e.preventDefault()
  • Sets isSubmitting = true
  • Executes setTimeout(() => { setIsSubmitting(false); setFormSubmitted(true); }, 450)
       │
       ▼
[ Network / Service / API Call ]
  • VERIFIED: ZERO HTTP calls (No fetch, No axios, No XMLHttpRequest, No WebSocket)
  • VERIFIED: ZERO Email dispatches (No mailto, No SendGrid/EmailJS)
  • VERIFIED: ZERO Webhooks or 3rd-party scripts
       │
       ▼
[ Success View Rendered (AppointmentModal.jsx:210-249) ]
  • Displays: "Appointment Request Received"
  • Mentions: "Thank you, Jane Doe... Our clinical coordinator will reach out to you via +91 9876543210"
       │
       ▼
[ Final Destination ]
  • Lead data resides ONLY in React memory: useState(formData)
  • User clicks "Done" or Close (X) or Backdrop or Escape
  • handleClose() executes resetForm() (AppointmentModal.jsx:32-43)
  • DESTINATION: COMPLETELY DISCARDED / DELETED FROM MEMORY
```

### 2. Form 2: `Contact.jsx`
```
[ User Navigates to /contact ]
       │
       ▼
[ User Fills Form (Contact.jsx:212-294) ]
  • contact-name: "John Smith"
  • contact-detail: "john@example.com"
  • contact-service: "Substance Use & Addiction Support"
  • contact-message: "Seeking inpatient evaluation info"
       │
       ▼
[ User Clicks "Send Confidential Enquiry" ]
       │
       ▼
[ Validation ]
  • Native HTML5 input validation checks presence of required fields.
  • No syntax validation on phone or email.
       │
       ▼
[ Submission Handler: handleSubmit() (Contact.jsx:35-38) ]
  • Calls e.preventDefault()
  • Calls setFormSubmitted(true)
       │
       ▼
[ Network / Service / API Call ]
  • VERIFIED: ZERO HTTP calls
  • VERIFIED: ZERO Background workers or queue messages
       │
       ▼
[ Success Card Rendered (Contact.jsx:185-210) ]
  • Displays: "Enquiry Received. Thank you, John Smith. Your consultation enquiry... has been recorded."
       │
       ▼
[ Final Destination ]
  • User clicks "Submit Another Enquiry" or refreshes page
  • State reset to initial empty object (Contact.jsx:197-205)
  • DESTINATION: COMPLETELY DISCARDED / NEVER PERSISTED
```

---

## F. Existing Backend, Database, and External Service Findings

| Architectural Dimension | Verified Finding | Evidence in Codebase |
| :--- | :--- | :--- |
| **Backend Framework** | **None.** Zero Node.js, Express, NestJS, Next.js API routes, Python, or Go server backends exist. | No server entry point; `src/` contains only static React client files. |
| **API Endpoints** | **None.** Zero API routes defined. | Codebase scan for `fetch`, `axios`, `XMLHttpRequest`, and `api/` returns 0 application endpoints. |
| **Database Integrations** | **None.** Zero database drivers, ORMs, schemas, migrations, or connections. | [`package.json`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/package.json) contains no database dependencies (`pg`, `mysql`, `prisma`, `mongoose`, `supabase`, `firebase`). |
| **Client-Side Storage** | **None.** The application does not read or write to `localStorage`, `sessionStorage`, `indexedDB`, or `document.cookie`. | Global codebase grep for storage APIs returned 0 matches. |
| **External CDN Services** | **Google Fonts CDN.** Preconnected and loaded in `index.html`. | [`index.html#L15-L20`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/index.html#L15-L20) loads Plus Jakarta Sans, Baskervville, Playfair Display, and Outfit. |
| **External Social Links** | **Instagram.** Verified outbound link to Founder's profile. | [`src/components/about/FounderProfile.jsx#L107`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/about/FounderProfile.jsx#L107) links to `https://www.instagram.com/manasu_mukkiyam/`. |
| **Service Worker** | **Passive local cache stub.** `sw.js` in `public/` and lifecycle manager in `src/services/serviceWorkerRegistration.js`. | [`public/sw.js#L19-L22`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/public/sw.js#L19-L22) implements empty `fetch` listener (`return;`). Only active on production or localhost. |
| **Third-Party CRM / Lead Webhooks** | **None.** No Zapier, Make, Formspree, Formkeep, Netlify Forms, EmailJS, HubSpot, or Salesforce scripts. | No third-party SDKs, script tags, or webhook endpoints exist. |

---

## G. Deployment & Environment Configuration Findings

### 1. Hosting Target: GitHub Pages
- **Deployment Workflow:** [`.github/workflows/deploy.yml`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/.github/workflows/deploy.yml)
  - Triggers on `push` to `main` branch or manual `workflow_dispatch`.
  - Runs on `ubuntu-latest` with Node.js 20.
  - Installs cleanly via `npm ci`.
  - Executes static lint check via `npx oxlint .`.
  - Executes production build via `npm run build` passing `VITE_BASE_PATH`.
  - Deploys the generated `./dist` folder using `@actions/deploy-pages@v4`.
- **SPA Routing Fallback:**
  - Standard static hosts like GitHub Pages return 404 when directly requesting deep URLs (e.g. `/services/psychiatric-care`).
  - [`vite.config.js#L38-L48`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/vite.config.js#L38-L48) implements a build plugin `copy-404-for-github-pages` that duplicates `dist/index.html` as `dist/404.html`, ensuring GitHub Pages routes all subpaths into the React SPA router on page refresh.
- **Dynamic Base Path Resolution:**
  - [`vite.config.js#L16-L30`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/vite.config.js#L16-L30) function `getBase()` checks:
    1. Explicit `process.env.VITE_BASE_PATH`.
    2. Derives `/${repoName}/` from `process.env.GITHUB_REPOSITORY` in GitHub Actions.
    3. Defaults to `'/'` for standard local development.

### 2. Environment Variables & Secret Hygiene
- **Existing Template:** [`.env.example`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/.env.example) declares only one variable:
  ```bash
  VITE_BASE_PATH=
  ```
- **Secret Scan:**
  - No `.env` or `.env.local` files exist in the repository.
  - No API tokens, private keys, database connection strings, or cloud credentials are hardcoded anywhere in the codebase.
  - `.gitignore` properly excludes `.env`, `.env.*`, `*.local`, `*.pem`, `*.key`, and `*.cert`.

---

## H. Security Findings, Classified by Severity and Evidence

| Finding Ref | Severity | Title | Evidence in Codebase | Security & Operational Impact | Recommended Remediation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | **HIGH** *(Operational & Clinical)* | **Silent Lead Data Loss for Prospective Healthcare Inquiries** | [`src/components/ui/AppointmentModal.jsx#L134-L154`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/ui/AppointmentModal.jsx#L134-L154) & [`src/pages/Contact.jsx#L35-L38`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/Contact.jsx#L35-L38) | Prospective patients submit medical and personal concerns believing a clinical coordinator will contact them. Because the handler only alters local React state and discards data upon closing, inquiries vanish. For psychiatric and addiction patients, silent drop of communication carries clinical liability. | Connect forms to a robust, authenticated central CRM ingestion API with database transactions, retry handling, and verifiable delivery confirmation. |
| **SEC-02** | **MEDIUM** *(Privacy / PHI)* | **Unencrypted Ingestion of Special Category Health Data** | [`src/components/ui/AppointmentModal.jsx#L21-L26`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/ui/AppointmentModal.jsx#L21-L26) & [`src/pages/Contact.jsx#L28-L33`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/Contact.jsx#L28-L33) | Fields capture name, phone/email, and specific psychiatric service interest (e.g., "Substance Use & Addiction Support", "Psychiatric Rehabilitation"). Associating an identifiable individual with a mental health or substance use disorder is Protected Health Information (PHI) / Special Category Data under DPDP Act & GDPR. Currently there is no transport encryption policy (HSTS/CSP) defined on the client. | Ensure future API endpoints enforce TLS 1.3, field-level encryption, role-based access control (RBAC), and explicit patient consent collection with a clear privacy notice. |
| **SEC-03** | **MEDIUM** | **Absence of Content Security Policy (CSP)** | [`index.html#L1-L26`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/index.html#L1-L26) | No `<meta http-equiv="Content-Security-Policy">` exists in `index.html`, and no CSP response headers are injected. Although there is currently no dynamic HTML injection (`dangerouslySetInnerHTML` is not used), lack of a CSP leaves the application vulnerable to script injection if future third-party scripts or libraries are introduced. | Add a strict CSP meta tag or HTTP response header restricting script-src, connect-src (to future CRM domain), and style-src. |
| **SEC-04** | **LOW** | **Lack of Input Sanitization and Regex Validation** | [`src/pages/Contact.jsx#L220-L246`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/Contact.jsx#L220-L246) & [`src/components/ui/AppointmentModal.jsx#L105-L115`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/ui/AppointmentModal.jsx#L105-L115) | `Contact.jsx` uses only basic HTML5 `required` without regex validation for phone numbers or email format. `AppointmentModal.jsx` accepts any string >= 5 chars for `contactInfo` without distinguishing phone vs email. While not directly exploitable in static state, submitting raw malformed input to a future backend could cause ingestion failures or injection vulnerabilities if the backend lacks validation. | Implement client-side schema validation (e.g., Zod) with strict phone (E.164) and email (RFC 5322) formatting before dispatching to the CRM API. |
| **SEC-05** | **INFORMATIONAL** | **Single Bundle Chunker Warning** | Production build output: `dist/assets/index-aoG1LZ4E.js` is 633.27 kB minified. | All 14 routes and page components are statically imported in `App.jsx`, preventing route-based code splitting. Does not pose an immediate security exploit, but increases initial load time and memory footprint on mobile devices. | Implement `React.lazy()` and `React.Suspense` for service detail and inner pages during Phase 1 cleanup. |

---

## I. Reusable Components & Required Future Changes

### 1. Existing Code to Reuse (100% Retainable)
1. **Design Tokens & Theme Styling:** [`src/config/tokens.js`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/config/tokens.js), [`tailwind.config.js`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/tailwind.config.js), and [`src/styles/index.css`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/styles/index.css). The clinical brand palette (Pale Lilac, Soft Lavender, Muted Purple, Deep Plum) is polished and consistent.
2. **Navigation Shell & Responsive Layout:** [`src/components/layout/Navbar.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/layout/Navbar.jsx), [`Footer.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/layout/Footer.jsx), and [`Layout.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/layout/Layout.jsx).
3. **Motion Architecture:** [`src/lib/gsap.js`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/lib/gsap.js) and [`src/components/common/MotionOrchestrator.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/common/MotionOrchestrator.jsx). High-performance hardware-accelerated ScrollTrigger animations that respect reduced motion.
4. **Modal Dialog Shell & Accessibility:** Focus trapping, ESC key dismiss, backdrop blur, scroll locking, and ARIA attributes in [`src/components/ui/AppointmentModal.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/ui/AppointmentModal.jsx).
5. **Form UI Presentation:** Clean input styling, clear labels, and responsive layout across both modal and contact page.

### 2. Required Form & API Changes for CRM Integration
1. **API Client Module:** Create a dedicated API service module (e.g. `src/services/leadsApi.js`) handling HTTP POST requests, response serialization, timeouts, and error catching.
2. **Form Submission Handlers:**
   - In `AppointmentModal.jsx:134`: Replace the `setTimeout` mock with an asynchronous call to `leadsApi.submitAppointment(payload)`.
   - In `Contact.jsx:35`: Replace the synchronous `setFormSubmitted(true)` with `leadsApi.submitEnquiry(payload)`.
3. **Submission State Management:**
   - Add error state rendering (`errorBanner`, retry button) if the network request fails.
   - Prevent duplicate submissions with optimistic UI locking (`isSubmitting`).
4. **Data Normalization:**
   - Separate `contactInfo` into structured fields (`phoneNumber` and `emailAddress`) or normalize into standardized E.164 phone / lowercase email.
   - Capture acquisition source metadata automatically:
     - `sourcePage`: e.g. `/services/substance-use-support`
     - `referrer`: `document.referrer`
     - `utmParams`: `utm_source`, `utm_medium`, `utm_campaign` parsed from URL search params
     - `submissionTimestamp`: ISO 8601 UTC timestamp
5. **Anti-Spam & Rate Limiting:**
   - Integrate a non-intrusive challenge (e.g. Cloudflare Turnstile) to protect the CRM ingestion endpoint from bot flooding.

### 3. CORS, Environment & Deployment Dependencies
1. **Environment Configuration:**
   - Add `VITE_API_BASE_URL` to `.env.example` and project environment settings.
   - Update GitHub Actions workflow (`deploy.yml`) to inject `VITE_API_BASE_URL` during production builds.
2. **Cross-Origin Resource Sharing (CORS):**
   - The CRM backend API must configure CORS headers explicitly allowing:
     - Production Origin: `https://anbazhaganguru.github.io` (or official SAVELIX custom domain)
     - Local Dev Origins: `http://localhost:5173`, `http://localhost:4173`
     - Allowed Methods: `POST`, `OPTIONS`
     - Allowed Headers: `Content-Type`, `X-Requested-With`, `X-API-Key` (if client token is used)
3. **Content Security Policy (CSP):**
   - Ensure the CSP `connect-src` directive includes the CRM backend API host.

---

## J. Unknowns, Blockers & Access Required

### 1. Critical Unknowns in Existing Project
- **Production Domain & URL Strategy:** Currently deploys to `anbazhaganguru.github.io/Savelix-FDKode/`. If SAVELIX adopts a custom domain (e.g. `savelixclinic.com`), base path and DNS configurations will need updating.
- **Clinic Official Contact Information:** As noted in [`src/pages/Contact.jsx#L167`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/Contact.jsx#L167), official telephone numbers, email addresses, and physical street addresses are marked pending administrative confirmation.

### 2. Blockers for Central CRM Integration
- **Absence of Central CRM Ingestion API:** There is currently no active endpoint to receive leads.
- **Absence of Data Contract / API Schema:** The fields, enum values, and validation rules expected by the centralized CRM platform have not yet been defined.

### 3. Requirements to Audit the Separate Leads Monitoring Application
As noted in the audit scope, the Leads Monitoring application is maintained separately and was not audited here. To conduct an equivalent rigorous Phase 0 audit on the Monitoring application, the following artifacts must be provided:
1. **Source Code Repository Access:** Git repository URL and read access for the Monitoring application codebase.
2. **Architecture & Framework Stack Documentation:** Specification of framework (e.g. React, Next.js, Vue, Angular), backend runtime, and hosting platform.
3. **Database & Data Store Information:** Database engine (PostgreSQL, MongoDB, Supabase, MySQL), schema migrations, and ORM configuration.
4. **Authentication & Authorization Design:** Auth provider (Supabase Auth, Auth0, Firebase Auth, custom JWT), session storage mechanism, and Role-Based Access Control (RBAC) tiers (e.g. Clinical Director, Receptionist, Intake Coordinator).
5. **Lead Lifecycle & Status Definitions:** The official state machine enum used by the clinic (e.g. `NEW` -> `CONTACTED` -> `CONSULTATION_SCHEDULED` -> `ADMITTED` -> `DISCHARGED` -> `ARCHIVED`).
6. **Integration / Ingestion Webhook Docs:** Existing ingestion contracts, API keys, or webhooks currently supported by the Monitoring application.

---

## K. Recommended Phase 1 Architecture Decisions to Investigate

```
                                      ┌────────────────────────────────────────────────┐
                                      │              CENTRAL CRM BACKEND               │
                                      │                                                │
[ SAVELIX Public Website ]           │  POST /api/v1/leads/public                     │
  (React 19 / GitHub Pages)          │  ├── 1. Rate Limiting / Turnstile Token Verify │
         │                            │  ├── 2. Input Validation (Zod Schema)          │
         │ HTTPS POST                 │  ├── 3. PII / Health Data Encryption (AES-GCM) │
         ▼                            │  └── 4. ACID Database Write (PostgreSQL)       │
┌───────────────────────────┐         │                                                │
│ Public Ingestion Endpoint │ ───────►│  Database: `leads` & `lead_audit_logs`         │
└───────────────────────────┘         │                                                │
                                      │  Notification Engine:                          │
                                      │  ├── Instant SMS/WhatsApp to Clinical Admin    │
                                      │  └── Confirmation Email to Patient             │
                                      └───────────────────────┬────────────────────────┘
                                                              │
                                                              │ Authenticated Read (RBAC + MFA)
                                                              ▼
                                      ┌────────────────────────────────────────────────┐
                                      │          LEADS MONITORING APPLICATION          │
                                      │                                                │
                                      │  • Receptionist / Intake Triage Dashboard      │
                                      │  • Real-time WebSocket or Polled Inquiries     │
                                      │  • Stage Machine: NEW -> CONTACTED -> BOOKED   │
                                      │  • Strict Audit Log for Every Lead Access      │
                                      └────────────────────────────────────────────────┘
```

1. **Decoupled Serverless / Micro-Backend Ingestion:**
   - Deploy an edge or serverless API endpoint (e.g. Cloudflare Worker, AWS Lambda, or Supabase Edge Function) dedicated to receiving public inquiries.
   - *Advantage:* Minimal cost, near-zero maintenance, instant horizontal scaling, and isolated attack surface completely decoupled from the internal Monitoring dashboard.
2. **Central Database Design:**
   - Use a relational database (e.g., PostgreSQL with Row-Level Security) to ensure ACID compliance for medical inquiry records.
   - Recommended table structure:
     - `lead_id` (UUIDv7, timestamp-ordered)
     - `created_at` (TIMESTAMPTZ)
     - `source` (ENUM: 'modal_appointment', 'contact_page', 'internship_enquiry')
     - `full_name` (VARCHAR(150))
     - `contact_phone` (VARCHAR(25), E.164 formatted)
     - `contact_email` (VARCHAR(255), lowercase)
     - `service_requested` (ENUM matching approved clinic services)
     - `clinical_notes` (TEXT, encrypted at rest)
     - `status` (ENUM: 'NEW', 'IN_REVIEW', 'CONTACTED', 'APPOINTMENT_FIXED', 'CLOSED_UNRESPONSIVE', 'SPAM')
     - `assigned_staff_id` (UUID, nullable)
     - `audit_trail` (JSONB)
3. **Data Protection & Healthcare Compliance:**
   - Field-level encryption for `clinical_notes` using AES-256-GCM.
   - Dedicated audit logging: Every time a staff member views or modifies a lead in the Monitoring application, log `staff_user_id`, `timestamp`, `action`, and `ip_address`.
4. **Immediate Notification Webhooks:**
   - Trigger an internal notification (via WhatsApp Business API or transactional SMTP) to the clinical on-duty coordinator the moment a psychiatric inquiry is logged.

---

## L. Acceptance Checklist for Completing Phase 0

- [x] **Project Structure & Dependencies Audited:** React 19.2.8, Vite 8.3.0, Tailwind CSS 3.4.19, GSAP 3.15.0 verified.
- [x] **All Routes & Components Mapped:** 14 routes identified and verified in [`src/App.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/App.jsx).
- [x] **Form & CTA Inventory Completed:** 2 interactive forms ([`AppointmentModal.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/components/ui/AppointmentModal.jsx) & [`Contact.jsx`](file:///c:/Users/Sivaneshwari%20P/Savelix-FDKode/src/pages/Contact.jsx)) and 2 navigation CTAs audited.
- [x] **Lead Flow Traced:** Confirmed 100% ephemeral in-memory state; zero persistence established.
- [x] **Backend & Database Integrations Verified:** Confirmed 0 backend endpoints and 0 database connections exist.
- [x] **Deployment & Hosting Configuration Inspected:** GitHub Pages CI/CD workflow and SPA 404 fallback verified.
- [x] **Security & Privacy Risks Evaluated:** 5 verified findings classified by severity and evidence (SEC-01 through SEC-05).
- [x] **CRM Readiness & Integration Dependencies Documented:** CORS, payload contracts, environment variables, and sanitization defined.
- [x] **Monitoring Application Pre-requisites Listed:** Required repositories, schemas, and API docs enumerated.
- [x] **Zero Code Changes Enforced:** Project remains completely unmodified in strict read-only mode.

---

## Audit Status & Next Steps

### Overall Status: **PASS (Phase 0 Audit Complete / Production Lead Ingestion BLOCKED)**

#### Evidence Supporting Status:
1. **Phase 0 Audit Criteria Met (PASS):** A complete, verified, read-only inspection of the entire codebase was conducted without creating, modifying, deleting, or reconfiguring any application code, configuration, or dependencies.
2. **Production Lead Integration Status (BLOCKED):** All customer inquiries on the live website are currently dropped into transient browser memory and immediately discarded. The website cannot function as a viable commercial lead generator until a central CRM ingestion backend is developed and connected.

#### Exact Next Steps:
1. **Obtain Access to Separate Monitoring App Repository:** Secure read access to the Leads Monitoring repository and its API documentation to inspect its schema and status lifecycle.
2. **Agree on Lead Data Contract:** Define the JSON schema for `POST /api/v1/leads` between the website team and the CRM backend team.
3. **Provision Ingestion API & Database:** Set up the centralized backend database (PostgreSQL) and public ingestion endpoint with CORS enabled for the website domain.
4. **Proceed to Phase 1 Implementation:** Wire `AppointmentModal.jsx` and `Contact.jsx` to the newly provisioned CRM API, introduce client validation and error states, and configure `VITE_API_BASE_URL`.

*(The full audit report has also been archived to [`SAVELIX_PHASE_0_AUDIT_REPORT.md`](file:///C:/Users/Sivaneshwari%20P/.gemini/antigravity/brain/e9317965-834d-4bd0-9056-6ff14cd235dc/SAVELIX_PHASE_0_AUDIT_REPORT.md) in the audit artifact directory).*