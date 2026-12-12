# Taskflow AI – Employee Work Log & Daily Sync-Up Management System

**Live Deployment:** [https://taskflow-ai-seven-eta.vercel.app/](https://taskflow-ai-seven-eta.vercel.app/)

**Taskflow AI** is a full-stack enterprise productivity and team reporting web application built with **React 19**, **TypeScript**, **Tailwind CSS v4**, **Express**, **Firebase (Auth & Cloud Firestore)**, and optional **Google Gemini** (`@google/genai` for Admin overall reports). It enables authenticated employees to record structured daily work logs and daily sync-ups instantaneously in the browser (**100% Zero-LLM voice capture & deterministic parsing**), while giving Admins an organized **Employee → Day-Wise** drilldown and real-time streamed AI-powered **Day-Wise & Week-Wise Overall Sync-Up Reports**.

> **Guides & Deep Dive:** See [USER_GUIDE.md](./USER_GUIDE.md) for employee Do's & Don'ts, ideal voice/text templates, and time/break rules, and [HOW_IT_WORKS.md](./HOW_IT_WORKS.md) for the Zero-LLM architecture and **50-simultaneous-user** scaling checklist.

---

## Table of Contents

1. [Key Features](#key-features)
2. [Architecture & Tech Stack](#architecture--tech-stack)
3. [Project Structure](#project-structure)
4. [Firestore Data Model & Security](#firestore-data-model--security)
5. [Server & Vercel Serverless API Endpoints](#server--vercel-serverless-api-endpoints)
6. [Getting Started & Configuration](#getting-started--configuration)
7. [Usability Assessment](#usability-assessment)
8. [Feasibility & 50-User Scaling Analysis](#feasibility--50-user-scaling-analysis)

---

## Key Features

### 1. 100% Zero-LLM Voice-First Daily Work Logger
- **Natural Voice Capture**: Employees select a date (defaults to today) and explicitly choose a work category (or custom category), then record spoken updates such as *"From 9:30 to 11:30 I finished the API validation, then from 12 to 2 I reviewed PRs with a 15 min break."*
- **Instant Browser Speech-to-Text (`useVoiceRecorder`)**: Uses the browser's native Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition` in Chrome, Edge, and Safari) with pause auto-recovery, final-word stop flushing, and a Web Audio live waveform meter—requiring **zero audio upload and zero LLM API calls** (`$0` cost, `< 5 ms` extraction, never fails with `503`).
- **Deterministic Multi-Entry Parser (`voiceWorkLogParser.ts`)**: Splits transcripts at sequential connectors (`then`, `after that`, `next`, `;`, newlines) and inline time boundaries, parses spoken/numeric times with workday AM/PM inference, extracts breaks & durations, maps task status keywords, supports guided voice markers (`Task:`, `Outcome:`, `Status:`), and matches saved Task & Outcome Presets automatically.
- **Review & Edit Modal**: A confirmation dialog (`VoiceConfirmModal`) lets users inspect and edit tasks, outcomes, statuses, time spans, and break minutes before saving to Firestore.
- **Manual Form, Field Dictation & Quick Entry Tools**: Supports full manual entry with inline **Dictate** mic buttons next to **Tasks** and **Outcome**, automatic draft saving (`Draft` vs. `Submitted`), break/elapsed minute validation, and duplicating past entries via **Copy Previous**.

### 2. Separate Task & Outcome Presets
- Users can maintain independent **Task Presets** (with optional default category and planned minutes) and **Outcome Presets** in **My Presets** (`UserPresetsManager`).
- Presets appear cleanly inside the Work Log form and are matched by token overlap during voice auto-fill so recurring tasks and outcomes populate with exact saved wording.

### 3. Daily Sync-Up Recorder (Instant Zero-LLM Capture, Morning & Evening)
- **Authenticated Dual Daily Capture (Morning & Evening)**: Signed-in employees record and save up to **2 plain-text sync-ups per date** — **1 Morning Sync-Up** (`dailySyncUps/{employeeUid}_{date}_morning`) and **1 Evening Sync-Up** (`dailySyncUps/{employeeUid}_{date}_evening`) — and can edit or update their own entries at any time.
- **Instant Voice Record & Format**: Employees select **Morning** or **Evening**, type directly or tap **Record Morning / Record Evening** (`useVoiceRecorder` + `formatSyncUpTranscriptDeterministically`) to capture spoken updates instantaneously in the browser, neatly formatted into punctuated sentences or bulleted action/blocker lines, then save.
- **Day-Wise Personal History**: Displays the employee's saved Morning and Evening sync-ups chronologically grouped by date (**date shown first**, `1/2` or `2/2 recorded`).

### 4. Dashboards, History & Audit Trail
- **Employee Dashboard**: Daily/weekly logged hours, submission status, quick actions, and upcoming holidays.
- **Work Log History**: Searchable/filterable log history with edit history inspection (`auditLogs`) whenever a submitted log is revised.
- **Holiday Calendar**: Organization-wide holiday schedule (*Public*, *Company*, *Special*, *Weekly*).
- **Export Reports**: Styled Excel (`.xlsx` via `xlsx-js-style`) and CSV exports (`TaskflowAI_*`) for individual employees or the entire organization.

### 5. Admin-Centric Drilldown & Streamed Overall AI Reports
- **Role Switching**: Admins and Super Admins have an `Employee | Admin` workspace switcher in the sidebar.
- **Employee → Day-Wise Work Logs (`AdminWorkLogs`)**: Admins browse the **List of Employees**, click any employee, and view their **Day-Wise Work Logs** grouped with the **date mentioned first**, followed by the tasks logged on that date and an **Inspect** audit history modal.
- **Employee → Day-Wise Daily Sync-Ups (`AdminSyncUps`)**: Admins browse the **List of Employees** (with today's `2/2 (Morning & Evening)` / `1/2` submission indicator and count), click any employee, and inspect their **Day-Wise Sync-Ups** grouped by date with both Morning and Evening panels.
- **Overall AI Reports (Day-Wise & Week-Wise)** with **SSE Streaming & Analysis Modes**:
  - Admins select **Day-Wise** or **Week-Wise (Mon–Sun)** and choose between **Fast Summary** (`gemini-3.1-flash-lite`, default low-latency) and **Deep Analysis** (`gemini-4-hydrogen` with `ThinkingLevel.LOW`).
  - Live progress streams over Server-Sent Events (`/api/syncups/analyze-overall?stream=1`) and persists the structured report to `syncUpReports` without redundant pre-reads:
    - **Executive Summary** & **Organization Focus Themes**
    - **Per-Employee Digest** (summary, key highlights, days submitted, and status tone: *On Track*, *Needs Attention*, or *Blocked*)
    - **Blockers & Risks** and **Recommended Follow-Ups**
    - **Multi-Format Export**: Styled **Excel (`.xlsx`)**, **CSV**, and **Markdown** clipboard export.
- **Admin Dashboard, Categories, Holidays & Settings**: Organization KPIs and `recharts` analytics, employee activation/deactivation, work category & holiday CRUD, and Super Admin settings.

### 6. Automated Google Sheets Sync (Admin-Only Sheet Access)
- **Separate Tab per Employee**: Syncs all submitted worklogs into one master Google Spreadsheet, creating and maintaining a dedicated tab (`Full Name (EmployeeID)`) for each employee plus a `Summary` index tab with clickable tab hyperlinks.
- **Exact Date-Wise Sheet Format**: Mirrors the `.xlsx` export layout—latest date at the top, `MM/dd` date and category deduplication, status badge color coding, holiday/Sunday/leave highlighting, and a blank spacer row after every day.
- **Automatic Background Sync**: Whenever an employee submits, edits, batch-submits via voice, or deletes a submitted worklog, their dedicated tab updates automatically via the server-side proxy (`/api/sheets/sync`) without exposing the Sheet URL or webhook secret to employees.
- **Admin-Only Controls**: Only Admins and Super Admins see the **Google Sheets Sync** panel in **Reports & Exports** (`ExportReports`) with **Open Google Sheet**, **Sync All Employees**, and **Sync Selected Employee** actions.

---

## Architecture & Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend UI** | React 19, TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide Icons, Motion, Recharts |
| **Voice & Parsing** | Browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) + pure TypeScript deterministic parser (`src/lib/voiceWorkLogParser.ts`) — **100% Zero-LLM** |
| **Build & Tooling** | Vite 8, `tsx` (dev), Node.js 22 `--experimental-strip-types` (prod), ESLint |
| **Backend Server** | Express (`server.ts`) & Vercel Serverless Functions (`api/`) for Admin AI overall reports, Google Sheets sync proxy, and health checks |
| **AI Services (Admin Reports)** | `@google/genai` (`gemini-3.1-flash-lite` Fast Summary; `gemini-4-hydrogen` with `ThinkingLevel.LOW` for Deep Analysis) |
| **Database & Auth** | Firebase Authentication (Google Sign-In & Email/Password) + Cloud Firestore |
| **Exports & Sheets** | `xlsx` & `xlsx-js-style` (`.xlsx` workbooks), RFC-4180 CSV, Markdown clipboard export, Google Apps Script Web App (`google-apps-script/Code.gs`) |
| **Date & Timezone** | `date-fns`, `date-fns-tz` |

---

## Project Structure

```text
.
├── api/
│   ├── _lib/
│   │   ├── aiHandlers.mjs          # Shared Gemini handlers (Vercel ESM + Express)
│   │   └── sheetsHandlers.mjs      # Shared Google Apps Script proxy handlers
│   ├── health.ts                   # Vercel Serverless Function: GET /api/health
│   ├── sheets/
│   │   ├── status.ts               # Vercel Serverless Function: GET /api/sheets/status
│   │   └── sync.ts                 # Vercel Serverless Function: POST /api/sheets/sync
│   ├── worklogs/parse-voice.ts     # Legacy server route (bypassed by Zero-LLM client mode)
│   └── syncups/
│       ├── transcribe.ts           # Legacy server route (bypassed by Zero-LLM client mode)
│       └── analyze-overall.ts      # Vercel Serverless Function: POST /api/syncups/analyze-overall
├── google-apps-script/
│   └── Code.gs                     # Apps Script Web App receiver for per-employee Google Sheet tabs
├── HOW_IT_WORKS.md                 # Detailed Zero-LLM voice architecture & 50-user scaling guide
├── vercel.json                     # Vercel function timeout config (60s for AI routes)
├── server.ts                       # Local/Node Express server + Vite/static serving
├── firebase-applet-config.json     # Firebase client configuration & database ID
├── firebase-blueprint.json         # Firestore schema & collection blueprint (IR)
├── firestore.rules                 # Hardened Firestore security rules
├── eslint.config.mjs               # ESLint config incl. @firebase/eslint-plugin-security-rules
├── .env.example                    # Environment variable template (Gemini + Google Sheets sync)
├── metadata.json                   # Taskflow AI metadata & microphone capability declaration
└── src/
    ├── App.tsx                     # Root router (auth gates & employee/admin workspace)
    ├── types/index.ts              # Shared TypeScript interfaces, validation limits, admin helpers
    ├── contexts/AuthContext.tsx    # Auth state, user profile, presets, categories, holidays, notifications
    ├── hooks/useVoiceRecorder.ts   # Hardened Web Speech API continuous + field dictation hook & level meter
    ├── lib/
    │   ├── voiceWorkLogParser.ts   # Zero-LLM deterministic Work Log parser & Sync-Up formatter
    │   ├── firebase.ts             # Firebase SDK init, connection test, structured error reporter
    │   ├── firestoreService.ts     # CRUD, batch writes, Daily Sync-Up & AI Report persistence
    │   ├── exportUtils.ts          # Styled Excel (.xlsx), CSV, Markdown, and Google Sheet row formatters
    │   ├── googleSheetsService.ts  # Per-employee & batch Google Sheets sync client
    │   ├── dateUtils.ts            # Timezone-aware date & duration utilities
    │   └── seedService.ts          # Initial categories & settings bootstrapper
    └── components/
        ├── AuthPages.tsx           # Sign In, Registration, Password Reset, Profile & Email Gates
        ├── Layout.tsx              # Sidebar navigation, mobile drawer, notifications, workspace switch
        ├── EmployeeDashboard.tsx   # Employee overview & metrics
        ├── WorkLogForm.tsx         # Combined Voice + Manual work log entry with per-field dictation
        ├── VoiceWorkLogStudio.tsx  # Zero-LLM voice recording UI with category selector & instant parsing
        ├── VoiceConfirmModal.tsx   # Review/edit modal for parsed multi-task entries
        ├── WorkLogHistory.tsx      # Personal log table, audit trail viewer, duplicate/delete
        ├── UserPresetsManager.tsx  # Separate Task & Outcome preset management
        ├── DailySyncUpRecorder.tsx # Instant Zero-LLM Daily Sync-Up voice/text recorder & history
        ├── HolidayCalendar.tsx     # Employee & Admin holiday calendar
        ├── ExportReports.tsx       # Excel/CSV report generator & Admin-only Google Sheets sync panel
        ├── AdminDashboard.tsx      # Organization analytics & user management
        ├── AdminWorkLogs.tsx       # Admin Employee -> Day-Wise work log browser
        ├── AdminSyncUps.tsx        # Admin Employee -> Day-Wise sync-ups & streamed Day/Week AI Reports
        ├── AdminCategoriesOutcomes.tsx # Category CRUD management
        ├── ProfileSettings.tsx     # Profile & organization settings
        ├── CopyPreviousModal.tsx   # Duplicate previous work log picker
        └── ErrorBoundary.tsx       # Global React error boundary
```

---

## Firestore Data Model & Security

Defined in `firebase-blueprint.json` and enforced by `firestore.rules`:

- `/users/{userId}` — Employee/Admin profiles, role (`employee`, `admin`, `super_admin`), and account status (`active`, `inactive`).
- `/employeeIdIndex/{empId}` — Enforces unique Employee IDs across the organization.
- `/workLogs/{logId}` — Daily work log entries (`Draft` / `Submitted`), time spans, break minutes, tasks, and outcomes.
- `/userPresets/{presetId}` — User-owned Task and Outcome presets (`presetType: 'task' | 'outcome'`).
- `/categories/{categoryId}` — Organization work categories managed by admins.
- `/holidays/{holidayId}` — Organization holiday calendar managed by admins.
- `/auditLogs/{auditId}` — Immutable edit audit trail for submitted work logs.
- `/notifications/{notificationId}` — User notifications.
- `/settings/{settingId}` — Organization settings managed by Super Admins.
- `/dailySyncUps/{syncUpId}` — Authenticated employee Morning & Evening daily sync-up updates keyed deterministically by `${employeeUid}_${date}_${session}` (`morning` | `evening`, with legacy `${employeeUid}_${date}` compatibility); employees read/write only their own records, while Admins can inspect all employees' records.
- `/syncUpReports/{reportId}` — Admin-only Day-Wise (`day_${YYYY-MM-DD}`) and Week-Wise (`week_${YYYY-MM-DD}`) overall AI analysis reports.

---

## Server & Vercel Serverless API Endpoints

All Admin AI report and Google Sheets proxy calls run strictly server-side (via Vercel Serverless Functions under `api/` in Vercel deployments, and via the shared handlers in `server.ts` for local/Node runs) so `GEMINI_API_KEY` and `GOOGLE_APPS_SCRIPT_SECRET` are never exposed to the browser. **Employee voice work-log parsing and daily sync-up transcription run 100% in the browser (Zero-LLM) and do not invoke backend AI endpoints.**

- `GET /api/health` — Server health check.
- `GET /api/sheets/status` — Reports whether Google Apps Script sync is configured (`{ ok, configured, sheetViewUrl }`; `sheetViewUrl` is only returned when `?includeUrl=1` is requested by the Admin UI).
- `POST /api/sheets/sync` — Proxies up to 20 employee sheet payloads per batch to `GOOGLE_APPS_SCRIPT_URL`, attaching `GOOGLE_APPS_SCRIPT_SECRET` strictly server-side.
- `POST /api/syncups/analyze-overall` — Analyzes compacted employee daily sync-ups for a day or week (`analysisMode: 'fast' | 'deep'`). Supports both JSON and real-time Server-Sent Events (`?stream=1` / `Accept: text/event-stream`) returning `{ report }` (`executiveSummary`, `overallThemes`, `perEmployeeSummaries`, `blockers`, `followUps`, `employeeCount`, `entryCount`, `generatedAt`).
- `POST /api/worklogs/parse-voice` & `POST /api/syncups/transcribe` — Legacy Gemini endpoints retained in `api/` for optional server use; bypassed by the default Zero-LLM browser UI.

---

## Getting Started & Configuration

### Prerequisites
- Node.js 22+
- A Firebase project with Cloud Firestore and Firebase Authentication enabled (configured in `firebase-applet-config.json`)
- A Google Gemini API key (`GEMINI_API_KEY`)

### Environment Variables
Copy `.env.example` to `.env` and configure runtime secrets:
```env
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
APP_URL="http://localhost:3000"

# Optional: Google Sheets Sync (via Google Apps Script Web App)
GOOGLE_APPS_SCRIPT_URL="https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec"
GOOGLE_APPS_SCRIPT_SECRET="YOUR_SYNC_SECRET"
GOOGLE_SHEET_URL="https://docs.google.com/spreadsheets/d/YOUR_SHEET_ID/edit"
```

### Google Sheets Sync Setup (Google Apps Script)
1. Create a Google Spreadsheet and open **Extensions → Apps Script**.
2. Paste the contents of `google-apps-script/Code.gs` into `Code.gs`.
3. In Apps Script **Project Settings → Script Properties**, add `SYNC_SECRET` with a strong secret matching `GOOGLE_APPS_SCRIPT_SECRET` in your `.env` (and Vercel environment variables if deployed).
4. Click **Deploy → New deployment → Web app**, set **Execute as: Me** and **Who has access: Anyone**, and copy the `/exec` URL into `GOOGLE_APPS_SCRIPT_URL`.
5. Restart the server, sign in as an **Admin**, open **Reports & Exports**, and click **Sync All Employees** to backfill existing worklogs. Subsequent submitted worklog creates, edits, and deletions sync automatically.

### Firebase Authentication Setup
- **Google Sign-In**: Enabled by default via `signInWithPopup`.
- **Super Admin Email/Password Accounts (`abhinav@admin.com`, `varun@admin.com`)**:
  1. In **Firebase Console → Authentication → Sign-in method**, enable **Email/Password**.
  2. In **Firebase Console → Authentication → Users**, add the super admin account (`abhinav@admin.com` or `varun@admin.com`) with your chosen password.
  3. Public self-registration blocks these bootstrapped admin emails so only accounts created in Firebase Console can sign in with them.
- **Adding & Removing Admins**:
  1. Have the user sign in once (Google Sign-In or Create Account) and complete their employee profile.
  2. As a **Super Admin**, switch to the **Admin** workspace and open **Settings → Role & Administrator Management**.
  3. Change the user's **Role** dropdown to **Admin** (or **Super Admin**) to grant access, or change it back to **Employee** (or set **Account Status** to **Inactive**) to remove access.

### Commands
```bash
# Install dependencies
npm install

# Run full-stack development server (Express + Vite on port 3000)
npm run dev

# Type-check TypeScript
npm run lint

# Lint Firestore security rules
npx eslint firestore.rules

# Build frontend for production
npm run build

# Start production server
npm start
```

---

## Usability Assessment

| Dimension | Assessment | Details |
| :--- | :--- | :--- |
| **Onboarding & Access** | **High** | Employees sign in once via Google or Email/Password; authenticated employee profiles automatically attach name & Employee ID to every daily work log and sync-up. |
| **Daily Input Effort** | **High** | Browser Web Speech API + deterministic TypeScript parsing auto-fills multi-task work logs and Morning/Evening sync-ups in `< 5 ms` with zero network wait or `503` errors. |
| **Admin Oversight & Drilldown** | **High** | Structured **Employees List → Day-Wise (Date First)** navigation for both Work Logs and Daily Sync-Ups eliminates flat-table clutter and preserves context per person and date. |
| **Mobile & Desktop Ergonomics** | **High** | Responsive sidebar + mobile drawer; prominent `44px` touch targets on **Record & Transcribe** and **Save Daily Sync-Up** buttons; live SSE report progress feedback. |
| **Reporting & Handoff** | **High** | One-click `.xlsx`, `.csv`, and Markdown exports plus fast/deep AI Day-Wise & Week-Wise executive digests turn raw employee updates into leadership-ready summaries. |

**Usability Caveats:**
- **Browser Microphone & Speech Support**: Live voice transcription uses the browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) over HTTPS (or `localhost`) in Chrome, Edge, and Safari; Firefox and non-mic environments fall back smoothly to direct text entry + deterministic parsing.

---

## Feasibility & 50-User Scaling Analysis

### 1. Technical Feasibility — **Proven & Production-Ready**
- **Zero-LLM Voice Pipeline**: Work Log voice auto-fill and Daily Sync-Up transcription execute 100% client-side, eliminating server cold starts, audio upload overhead, and AI capacity spikes.
- **Unified Runtime**: Local/Node `server.ts` and Vercel Serverless Functions (`api/`) handle Admin overall AI reports and Google Sheets sync cleanly.

### 2. Concurrency & Cost Feasibility (50 Simultaneous Users)
- **Voice & Frontend Scale**: Static CDN hosting + browser-native voice parsing easily support **50+ simultaneous users** at `$0` voice/transcription cost.
- **Firestore Quotas**: 50 concurrent listeners are trivial for Cloud Firestore, though Admin dashboards subscribe to full `workLogs` and `dailySyncUps` collections—upgrading Firebase to the **Blaze** plan avoids hitting the Spark 50k reads/day cap as history accumulates across months.
- **Google Sheets Contention**: `google-apps-script/Code.gs` uses `LockService.getScriptLock()` (`30s` wait) on each write. If all 50 employees submit simultaneously at end-of-day, some background Sheet syncs may throttle (Firestore saves still succeed safely because Sheets sync is non-blocking; Admins can run **Sync All Employees** in **Reports & Exports** to reconcile anytime).
- **Email Onboarding**: Configure **Custom SMTP** in Firebase Console before inviting 50 users so Microsoft/Outlook inboxes receive verification and password-reset emails reliably.

See [HOW_IT_WORKS.md](./HOW_IT_WORKS.md) for the complete technical breakdown.

### 3. Security & Privacy Feasibility — **Strong**
- **Secret Isolation**: `GEMINI_API_KEY` and `GOOGLE_APPS_SCRIPT_SECRET` stay strictly server-side; no credentials are embedded in client bundles.
- **Strict Authenticated Access**: Unauthenticated link sharing is completely disabled; every `dailySyncUps` record is tied to `request.auth.uid` and deterministic `${employeeUid}_${date}_${session}` keys, while `syncUpReports` and cross-employee reads are strictly restricted to verified Admins (`isAdmin()`).

### 4. Organizational Adoption Feasibility — **High**
- Employees use one unified account for both daily Work Logs and Daily Sync-Ups, while Admins gain near-instant Day-Wise and Week-Wise AI intelligence across the entire workforce.
