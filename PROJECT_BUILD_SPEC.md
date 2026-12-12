# Worklogger AI — Complete From-Scratch Project Specification & AI Agent Build Blueprint

This document contains every architectural, data-model, security, backend, frontend, AI-pipeline, and UX specification required for an AI coding agent (or engineer) to build **Worklogger AI** completely from scratch and match its full production functionality.

---

## 1. Product Overview & Core Principles

**Worklogger AI** is a full-stack enterprise employee work logging, daily sync-up, and AI performance reporting web application.

### Core Architectural Principles
1. **Zero-LLM Browser Voice Capture for Employees**: Daily work log voice capture and Morning/Evening Daily Sync-Up voice capture run **100% locally in the browser** via the Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) + Web Audio API waveform meter + deterministic TypeScript parsing (`src/lib/voiceWorkLogParser.ts`). Zero audio uploads or LLM calls are needed for employee daily logging (`< 5 ms` parsing, `$0` per-log cost, scales cleanly to 50+ concurrent users).
2. **Server-Side Gemini AI for Management Reports (Optional Voice Fallback Too)**: Admin Day-Wise / Week-Wise Sync-Up Reports and Super Admin Employee Performance Reports use server-side `@google/genai` endpoints streaming **Server-Sent Events (SSE)** with structured JSON `responseSchema`, Fast vs. Deep model switching, and transient fallback.
3. **Real-Time Firebase Auth + Cloud Firestore**: All records persist in Cloud Firestore with real-time `onSnapshot` subscriptions and strict entity/field/role validation in `firestore.rules`.
4. **Role-Based Access Control (3 Roles)**:
   - `employee`: Personal dashboard, Work Log entry (Voice & Manual), Work Log History, Daily Sync-Up (Morning/Evening), My Presets, Holiday Calendar (read-only), Personal Export Reports, Profile.
   - `admin`: Everything an employee can access + Admin Overview, Employees status management, All Work Logs inspection, Daily Sync-Ups & Overall Day/Week AI Reports, Holiday Management, Work Categories, Organization Exports & Google Sheets Sync.
   - `super_admin`: Everything an admin can access + **Super Admin–only Employee Performance Reports** (`performanceReports` collection & `admin-performance-reports` view), Role management (`employee` / `admin` / `super_admin`), and Organization Settings (`settings/app`).

---

## 2. Tech Stack & Dependencies

### Runtime & Framework
- **Frontend**: React `19.x`, TypeScript, Vite `8.x`, Tailwind CSS `v4` (`@tailwindcss/vite`, imported via `@import "tailwindcss";` in `src/index.css`).
- **Backend / Dev Server**: Express `4.x` (`server.ts`) running Vite in middleware mode in development (`tsx server.ts`) and serving `dist/` in production (`node server.ts`) on port `3000`, plus Vercel serverless route wrappers in `/api/**/*.ts`.
- **Database & Auth**: Firebase JS SDK (`firebase` `13.x` — Auth + Cloud Firestore).
- **AI SDK**: `@google/genai` `^3.6.1` (server-side only in `/api/_lib/aiHandlers.mjs`).
- **UI & Utilities**:
  - `lucide-react` (icons)
  - `react-hot-toast` (toast notifications — avoid `window.alert`, `window.confirm`, `window.open` popups)
  - `date-fns` & `date-fns-tz` (timezone-aware date math, default `Asia/Kolkata`)
  - `recharts` (optional/future charts)
  - `xlsx-js-style` (styled multi-sheet `.xlsx` Excel exports)
  - `dotenv` (`dotenv/config` in `server.ts`)
- **Dev & Rules Testing**: `typescript`, `tsx`, `esbuild`, `eslint`, `@firebase/eslint-plugin-security-rules`, `@types/node`, `@types/react`, `@types/react-dom`, `@types/express`.

### Typography & Visual Design System (`index.html` & `src/index.css`)
- **Fonts (Google Fonts)**:
  - Display headings (`h1..h4`, `.font-display`): `Plus Jakarta Sans` (500, 600, 700)
  - Body text: `DM Sans` (400–700)
  - Monospace / tabular numbers / IDs / dates / durations: `JetBrains Mono` (400, 500, 600) with `.tabular-nums { font-variant-numeric: tabular-nums; }`
- **Palette**: Clean light SaaS workspace (`bg-slate-50`, cards `bg-white border border-slate-200 rounded-xl`, primary CTA `bg-blue-700 hover:bg-blue-800`, dark utility `bg-slate-900`, semantic emerald/amber/red status states).

---

## 3. Environment Variables, Config & Deployment Files

### `.env.example`
```env
GEMINI_API_KEY="MY_GEMINI_API_KEY"
APP_URL="MY_APP_URL"

# Optional Google Sheets Sync via Google Apps Script Web App
GOOGLE_APPS_SCRIPT_URL=""
GOOGLE_APPS_SCRIPT_SECRET=""
GOOGLE_SHEET_URL=""
```

### `metadata.json`
```json
{
  "name": "Worklogger AI",
  "description": "Worklogger AI: Enterprise employee work log management, voice-to-worklog AI capture, daily sync-up recording, admin day/week AI reports, and formatted Excel/CSV reporting.",
  "requestFramePermissions": ["microphone"],
  "majorCapabilities": ["MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API"]
}
```

### `vercel.json`
Set max function duration to `60` seconds for `api/**/*.ts`:
```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "functions": {
    "api/**/*.ts": {
      "maxDuration": 60
    }
  }
}
```

### `package.json` Scripts
- `"dev": "tsx server.ts"`
- `"build": "vite build"`
- `"start": "node server.ts"`
- `"preview": "vite preview"`
- `"lint": "tsc --noEmit"`

---

## 4. Project Directory & File Structure

```text
/
├── index.html
├── metadata.json
├── package.json
├── server.ts                          # Express app + Vite middleware + /api/* routes
├── tsconfig.json
├── vite.config.ts                     # React + Tailwind v4 + @ alias
├── vercel.json
├── .env.example
├── firebase-applet-config.json        # Provisioned Firebase client config + firestoreDatabaseId
├── firebase-blueprint.json            # Canonical schema blueprint
├── firestore.rules                    # Strict Firestore security & validation rules
├── google-apps-script/
│   └── Code.gs                        # Google Sheets Apps Script webhook receiver
├── api/                               # Vercel serverless handlers (re-exporting _lib handlers)
│   ├── _lib/
│   │   ├── aiHandlers.mjs             # Gemini AI + SSE streaming handlers
│   │   └── sheetsHandlers.mjs         # Google Apps Script proxy handlers
│   ├── health.ts
│   ├── reports/
│   │   └── employee-performance.ts
│   ├── sheets/
│   │   ├── status.ts
│   │   └── sync.ts
│   ├── syncups/
│   │   ├── analyze-overall.ts
│   │   └── transcribe.ts
│   └── worklogs/
│       └── parse-voice.ts
└── src/
    ├── main.tsx
    ├── index.css
    ├── App.tsx                        # Router, role guards, Firestore real-time workspace streams
    ├── types/
    │   └── index.ts                   # All domain models, enums, constants, validation limits
    ├── contexts/
    │   └── AuthContext.tsx            # Firebase auth, userProfile, settings, categories, presets, holidays, notifications
    ├── hooks/
    │   └── useVoiceRecorder.ts        # useVoiceRecorder + useFieldDictation (Web Speech API + Web Audio meter)
    ├── lib/
    │   ├── firebase.ts                # initializeApp, getFirestore(app, firestoreDatabaseId), getAuth, error logging
    │   ├── firestoreService.ts        # All typed CRUD + sanitization + clamping matching firestore.rules
    │   ├── seedService.ts             # Seeds 12 initial categories (GRIT first) + settings/app
    │   ├── categoryUtils.ts           # GRIT default helpers + sorting
    │   ├── dateUtils.ts               # Timezone helpers, 12h/24h formatting, overnight & break duration math
    │   ├── voiceWorkLogParser.ts      # Deterministic multi-entry voice parser + outcome synthesizer + sync-up formatter
    │   ├── exportUtils.ts             # Date-wise Excel (xlsx-js-style), CSV, Markdown, Google Sheet payload builders
    │   └── googleSheetsService.ts     # Client helper for /api/sheets/status & batched /api/sheets/sync
    └── components/
        ├── AuthPages.tsx              # Sign-in, Sign-up, EmailVerificationGate, CompleteProfileGate, InactiveAccountGate
        ├── Layout.tsx                 # Responsive sidebar + mobile drawer + header + notifications bell + Super Admin nav filtering
        ├── ErrorBoundary.tsx
        ├── EmployeeDashboard.tsx
        ├── WorkLogForm.tsx            # Voice/Manual toggle, Draft auto-save, GRIT default, Presets, Dictate, Guide button
        ├── VoiceWorkLogStudio.tsx     # Mic UI, waveform bars, live transcript, deterministic parsing -> modal
        ├── VoiceConfirmModal.tsx      # Review/edit multiple parsed entries, inline outcome suggestions, add/remove rows
        ├── WorklogEntryGuide.tsx      # In-window popup modal with Formats, Keywords, Time/Break Rules, Do's/Don'ts, Sync-Ups
        ├── CopyPreviousModal.tsx      # Duplicate a past work log
        ├── WorkLogHistory.tsx         # Filter/search/edit/delete/duplicate employee work logs
        ├── UserPresetsManager.tsx     # Separate Task Presets & Outcome Presets CRUD
        ├── DailySyncUpRecorder.tsx    # Morning & Evening Daily Sync-Up recorder + Day-wise personal history
        ├── HolidayCalendar.tsx        # Employee read-only + Admin holiday CRUD
        ├── ExportReports.tsx          # Date-wise Excel/CSV export + Google Sheets sync
        ├── ProfileSettings.tsx        # User profile edit + Super Admin organization settings & user role management
        ├── AdminDashboard.tsx         # Org KPIs, employee table, status toggle, drilldowns
        ├── AdminWorkLogs.tsx          # Org-wide work log explorer
        ├── AdminCategoriesOutcomes.tsx# Admin categories CRUD
        ├── AdminSyncUps.tsx           # Tab 1: Employee -> Day-wise Sync-Ups; Tab 2: Day/Week AI Reports (Close + Delete Modal)
        └── SuperAdminPerformanceReports.tsx # Super Admin–only Employee Performance Reports (Searchable employee, X..Y dates, Sync-Up toggle, Unfilled Dates Audit, SSE AI, Full-width view, Close + Delete Modal, Saved Reports section)
```

---

## 5. Firestore Data Model & Security Rules

Use a **named Firestore database** (`firebaseConfig.firestoreDatabaseId`, passed as 2nd argument to `getFirestore(app, firestoreDatabaseId)`).

### Collections & Document ID Conventions

| Collection | Document ID Convention | Read Access | Write Access |
|---|---|---|---|
| `users/{uid}` | Firebase Auth `uid` | Owner or Admin | Create: Self (`role: 'employee'` unless bootstrapped Super Admin); Update: Self (`fullName`, `department`), Admin (`employee` status/name/dept), Super Admin (`role`, status/name/dept); Delete: `false` |
| `employeeIdIndex/{EMP_ID}` | Uppercase normalized `employeeId` | Signed-in `get` (`list: false`) | Create: Self (`uid == auth.uid`); Update/Delete: `false` |
| `workLogs/{logId}` | Auto ID | Owner or Admin (verified) | Owner (verified & active); owner can edit/delete drafts & submitted logs (`employeeUid`, `employeeId`, `createdAt` immutable) |
| `userPresets/{presetId}` | Auto ID | Owner only | Owner only (`presetType: 'task' \| 'outcome'`) |
| `categories/{categoryId}` | `cat_grit` or Auto ID | Any verified user | Admin or Super Admin |
| `holidays/{holidayId}` | Auto ID | Any verified user | Admin or Super Admin |
| `leaveRequests/{leaveId}` | Auto ID | Owner or Admin | Create: Self (`Pending`); Update: Self (withdraw/edit pending) or Admin (approve/reject non-self); Delete: `false` |
| `auditLogs/{auditId}` | Auto ID | Owner (`employeeUid`) or Admin | Create: Active owner or Admin; Update/Delete: `false` |
| `notifications/{notificationId}` | Auto ID | Recipient (`recipientUid == auth.uid`) | Create: Admin or self; Update: Recipient (`read` only); Delete: Recipient |
| `settings/{settingId}` | `'app'` | Any verified user | **Super Admin only** (`create`, `update`); Delete: `false` |
| `dailySyncUps/{syncUpId}` | `${uid}_${YYYY-MM-DD}_${morning\|evening}` | Owner or Admin | Owner create/update/delete (`tasksText` 1–8000 chars) |
| `syncUpReports/{reportId}` | `day_${YYYY-MM-DD}` or `week_${YYYY-MM-DD}` | **Admin / Super Admin** | **Admin / Super Admin** (`generatedByUid == auth.uid`) |
| `performanceReports/{reportId}` | `${empUid}_${startDate}_${endDate}_${sync\|logs}` | **Super Admin only** | **Super Admin only** (`generatedByUid == auth.uid`) |

### Key Validation Rules & Constants (`src/types/index.ts` & `firestore.rules`)
- **Bootstrapped Super Admins**:
  - `BOOTSTRAPPED_SUPER_ADMIN_EMAILS`: `['abhinav@admin.com', 'varun@admin.com', 'abhinavpramanikatwork@gmail.com']`
  - `CONSOLE_ADMIN_EMAILS` (exempt from email verification gate): `['abhinav@admin.com', 'varun@admin.com']`
  - Note: `abhinavpramanikatwork@gmail.com` requires `email_verified == true` for bootstrapped Super Admin privileges.
- **Task Statuses**: `'Not Started' | 'In Progress' | 'Completed' | 'Blocked' | 'On Hold'`
- **Entry Statuses**: `'Draft' | 'Submitted'`
- **Performance Ratings**: `'High Performer' | 'On Track' | 'Needs Attention' | 'Critical Gap'`
- **Holiday Types**: `'Weekly Holiday' | 'Public Holiday' | 'Company Holiday' | 'Special Holiday'`
- **Validation Limits**:
  - `FULL_NAME`: 2–120 chars; `EMPLOYEE_ID`: 2–40 chars matching `/^[a-zA-Z0-9_-]+$/`; `DEPARTMENT`: max 80
  - `TASKS_MAX`: 4000; `OUTCOME_MAX`: 1000; `CUSTOM_OUTCOME_MAX`: 500
  - `SYNCUP_TASKS_MAX`: 8000
  - `plannedMinutes` / `actualMinutes`: `0..1440`; `breakMinutes`: `0..720`
  - Every entity uses strict `keys().hasAll(...)` and `keys().hasOnly(...)` in `firestore.rules` AND matching `clampString` / array truncation in `src/lib/firestoreService.ts`.

---

## 6. Server-Side API Routes (`/api/*` & `server.ts`)

Both Express (`server.ts`) and Vercel (`api/**/*.ts`) delegate to shared ESM modules in `api/_lib/`:

1. `GET /api/health` → `{ ok: true }`
2. `POST /api/reports/employee-performance` (supports `?stream=1` or `Accept: text/event-stream` or `{ stream: true }`):
   - **Used by**: Super Admin Employee Performance Reports (`SuperAdminPerformanceReports.tsx`).
   - **Models**: Fast = `gemini-3.5-flash-lite` (fallback `gemini-4-hydrogen`); Deep Audit = `gemini-4-hydrogen` with `thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }` (fallback `gemini-3.5-flash-lite`).
   - **Payload**: `{ analysisMode, stream, includeSyncUps, employeeName, employeeId, department, startDate, endDate, periodLabel, metrics, workLogs, syncUps }`.
   - **Input Guard**: If `cleanLogs.length === 0 && missingWorklogDates.length === 0 && cleanSyncUps.length === 0`, return HTTP `400`.
   - **Structured Schema (`Type.OBJECT`)**:
     - `performanceRating` (`"High Performer" | "On Track" | "Needs Attention" | "Critical Gap"`)
     - `executiveSummary`
     - `tasksAndActionsDone`: `Array<{ categoryName, taskSummary, actionsTaken, outcomeDelivered, statusSummary }>`
     - `keyOutcomes`: `string[]`
     - `missingDatesNote`: explicitly addresses unfilled worklog dates and draft-only dates up to `endDate`
     - `syncUpAlignmentSummary`: compares Morning/Evening Sync-Ups vs Work Logs when `includeSyncUps === true` (returns `""` if excluded)
     - `strengths`: `string[]`
     - `improvementAreas`: `string[]`
     - `managerFollowUps`: `string[]`
   - **SSE Events**: `status` (`{ stage: 'connecting' | 'fallback', model, logCount, missingDaysCount }`), `progress` (`{ stage: 'streaming', chars, model }`), `complete` (`{ report }`), `error` (`{ status, error }`).
3. `POST /api/syncups/analyze-overall` (supports SSE `?stream=1`):
   - **Used by**: Admin Daily Sync-Ups → Overall AI Reports (`AdminSyncUps.tsx`).
   - **Models**: Fast = `gemini-3.1-flash-lite`; Deep = `gemini-4-hydrogen` (`ThinkingLevel.LOW`), with transient fallback between them.
   - **Input**: `{ granularity: 'day' | 'week', analysisMode: 'fast' | 'deep', startDate, endDate, periodLabel, totalActiveEmployees, entries: [{ employeeName, employeeId, date, session, tasksText }] }`.
   - **Output**: `{ executiveSummary, overallThemes, perEmployeeSummaries: [{ employeeName, employeeId, summary, keyHighlights, statusTone, daysSubmitted }], blockers, followUps, employeeCount, entryCount, generatedAt }`.
4. `POST /api/worklogs/parse-voice` & `POST /api/syncups/transcribe`:
   - Optional server-side Gemini audio/text transcription & structuring endpoints (client uses Zero-LLM browser speech + deterministic parser by default).
5. `GET /api/sheets/status` (`?includeUrl=1`) & `POST /api/sheets/sync`:
   - Server-side proxy (`api/_lib/sheetsHandlers.mjs`) forwarding batches (max 20 employees/request) to `GOOGLE_APPS_SCRIPT_URL` with `GOOGLE_APPS_SCRIPT_SECRET`.
6. **Gemini Client Requirements**:
   - Use `new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } })`.
   - Retry transient `503`/`429`/`ECONNRESET`/`ETIMEDOUT` errors with exponential backoff (`withRetry`) + automatic fallback model switching.

---

## 7. Detailed Feature & Module Specifications

### A. Authentication, Verification & Role Bootstrapping (`AuthPages.tsx`, `AuthContext.tsx`)
- Supports Email/Password Sign-Up and Sign-In.
- Sign-Up checks `isEmployeeIdAvailable(employeeId)` against `employeeIdIndex/{EMP_ID}` and atomically claims both `employeeIdIndex/{EMP_ID}` and `users/{uid}` in a Firestore `writeBatch`.
- **Gates**:
  1. Unauthenticated → `AuthPages`
  2. Authenticated without `users/{uid}` doc → `CompleteProfileGate`
  3. `!emailVerified && !isEmailVerificationExempt(email)` → `EmailVerificationGate` (with "Resend verification email" and "I have verified" reload button)
  4. `userProfile.accountStatus === 'inactive'` → `InactiveAccountGate`
- **Auto-Seeding (`seedService.ts`)**: When an Admin or Super Admin logs in, ensures 12 initial categories exist (`GRIT`, `Development`, `Testing`, `Debugging`, `Meetings`, `Documentation`, `Learning`, `Research`, `Code Review`, `Support`, `Deployment`, `Other`), always ensuring `GRIT` is present and sorted first (`categoryUtils.ts`). Super Admin also seeds `settings/app` if absent.

### B. Work Log Entry, GRIT Default & In-Window Guide (`WorkLogForm.tsx`, `VoiceWorkLogStudio.tsx`, `VoiceConfirmModal.tsx`, `WorklogEntryGuide.tsx`)
- **Default Category**: Always defaults to **GRIT** (`getDefaultCategoryName`), sorted at the top of category dropdowns.
- **Two Modes**:
  1. **Voice Mode (`VoiceWorkLogStudio`)**:
     - Employee picks **Target Date** (defaults to today in org timezone) and **Category** (defaults to `GRIT`).
     - Records via `useVoiceRecorder()` (browser `SpeechRecognition` + `MediaRecorder` stream + 16-bar Web Audio level meter + pause auto-recovery + 350ms stop flush for trailing words) OR types/pastes text into the transcript box.
     - Parses instantaneously in browser (`parseVoiceWorkLogDeterministically`) and opens `VoiceConfirmModal` with editable rows, add/remove row, Re-record, inline **Outcome Suggestions** (`getOutcomeSuggestionsForEntry`), and total actual time preview.
     - Confirming saves all entries as `Submitted` work logs to Firestore and triggers silent background Google Sheets sync.
  2. **Manual Mode**:
     - Single entry form with Date, Category (with inline `"Custom"` option), Task Status, Tasks (with inline **Dictate** mic button + **Insert Task Preset** picker), Outcome (with inline **Dictate** mic button + **Insert Outcome Preset** picker + `"Other"` custom outcome), Planned Time (`h`/`m`), Start/End Time (`HH:mm`), Break (`h`/`m`), live calculated Actual Time (supports overnight wraparound; validates `break < elapsed` and `startTime !== endTime`), **Save Draft** (auto-saves drafts as you edit), **Copy Previous**, and **Submit Work Log**.
- **Worklog Entry Guide (`WorklogEntryGuide.tsx`)**:
  - Accessible via a **Worklog Guide** button right in the `WorkLogForm` header, opening as an **in-window modal popup** (`fixed inset-0 z-50`).
  - Contains 5 structured tabs:
    1. **Ideal Formats**: Click-to-copy & "Try in Voice Studio" sample phrases (Single Entry Action+Purpose, Entry With Break, Multi-Task Sequence, Guided Keyword Format `Task:` / `Outcome:` / `Status:`).
    2. **Trigger Keywords**: Time phrases, breaks, sequential splitters (`then`, `after that`, `next`), status phrases, outcome connectors (`to ...`, `for ...`, `so that ...`).
    3. **Time & Break Rules**: `9:30 am.` / `09:30am` / `9.30` / spoken words (`half past nine`), workday AM/PM inference (8–11 AM, 12–7 PM), break deduction math, overnight handling.
    4. **Do's & Don'ts**: Side-by-side practical best practices and common mistakes to avoid.
    5. **Daily Sync-Ups**: Morning vs. Evening recording tips.

### C. Deterministic Voice Parser (`src/lib/voiceWorkLogParser.ts`)
Must handle all edge cases cleanly in pure TypeScript:
1. **`normalizeSpokenForParsing(raw)`**:
   - Normalizes en/em dashes (`–`, `—`) to `-`.
   - Normalizes `"a.m."`, `"p.m."`, `"am."`, `"pm."` (e.g., `"From 9:30 am. to 10:30 am"` — strips trailing period after `am`/`pm` so punctuation doesn't break time matching!).
   - Converts `"noon"` → `12:00 pm`, `"midnight"` → `00:00`.
   - Converts `"half past nine"` → `9:30`, `"quarter past ten"` → `10:15`, `"quarter to eleven"` → `10:45`, `"nine thirty"` → `9:30`, `"nine o'clock"` → `9:00`, `"from nine to eleven"` → `from 9 to 11`.
   - Converts `"one and a half hours"` → `1.5 hours`, `"half an hour"` → `30 minutes`, spoken number words before `hours`/`minutes`.
   - Converts compact `"0930am"` → `9:30 am` and space/dot times like `"9 30"` or `"9.30"` → `9:30`.
2. **Multi-Entry Segmentation (`splitTranscriptIntoSegments`)**:
   - Splits on newlines, semicolons, sequential connectors (`then`, `after that`, `next`, `followed by`), and subsequent `"from <time> to|till|until|- <time>"` or `"between <time> and <time>"` openings when the preceding slice already has a time range.
3. **Time Extraction (`extractTimeRange`, `resolveTimePair`)**:
   - Supports `from X to Y`, `between X and Y`, `start: X, end: Y`, and bare `X to Y` (with negative lookbehind `NO_RANGE_PREFIX` so `"step 1 to 3"`, `"page 2 to 5"`, `"ticket 10 to 12"` are never misread as times!).
   - Applies workday AM/PM inference when meridiem is omitted (8–11 → AM, 12–7 → PM; inherits meridiem across pairs naturally).
4. **Break, Planned Duration & Status Extraction**:
   - Extracts `"with a 15 minute break"`, `"break of 30 mins"`, etc.
   - Extracts `"for 2 hours"`, `"planned 90 mins"`, otherwise computes `grossMinutes - breakMinutes`.
   - Detects `Status:` marker or status keywords (`blocked`, `on hold`, `in progress`, `not started`, `completed`).
5. **Goal/Outcome Extraction & Verb-to-Result Synthesis**:
   - Splits `Outcome:` / `Result:` markers, `"so that"`, `"with the outcome"`, infinitive `"to <verb>..."` purpose clauses, and `"for <deliverable>"` clauses.
   - Matches against user **Task Presets**, **Outcome Presets**, and **recent Work Logs** via weighted Jaccard + prefix stem overlap (`findBestPresetMatch`, `findBestHistoryMatch`).
   - Synthesizes tangible outcomes from action verbs (`deriveOutcomeFromTask`) instead of echoing tasks.
6. **`formatSyncUpTranscriptDeterministically`**:
   - Cleans spoken sync-up text, splits clauses/blockers, capitalizes `"I"`, returns clean single paragraph or `- Bullet` lines.

### D. Daily Sync-Up Recorder (`DailySyncUpRecorder.tsx`) & Admin Sync-Ups (`AdminSyncUps.tsx`)
- **Employee View (`sync-up-record`)**:
  - Toggle between **Morning Sync-Up** and **Evening Sync-Up** for any date (defaults to today).
  - Document ID: `${uid}_${date}_${session}` (supports reading legacy `${uid}_${date}` as morning).
  - Instant voice recording (`useVoiceRecorder` + `formatSyncUpTranscriptDeterministically`) or direct text editing + save/delete.
  - Chronological Day-Wise history showing Morning + Evening side-by-side per date.
- **Admin View (`admin-syncups`)**:
  - **Tab 1 — Employee Sync-Ups (Day-Wise)**: Searchable employee directory showing Morning/Evening completion badges for today → click any employee to drill down by date range.
  - **Tab 2 — Overall AI Reports (Day & Week)**:
    - Controls: `Fast AI` / `Deep Audit`, `Day-Wise Report` / `Week-Wise Report`, anchor date picker, live employee/record count, `Analyze & Generate Report` CTA (SSE streaming to `/api/syncups/analyze-overall`, saved to `syncUpReports/{day|week}_{startDate}`).
    - Report Header Actions: **Export Excel**, **CSV**, **Copy Markdown**, **Delete** (opens in-app **Delete Confirmation Modal**), and **Close** (dismisses open report cleanly).
    - **Saved AI Sync-Up Reports** list below: Click any row to reopen; each row includes a **Delete** trash icon opening the same **Delete Confirmation Modal**.

### E. Super Admin Employee Performance Reports (`SuperAdminPerformanceReports.tsx`)
- **Strict Access Control**:
  - Sidebar item (`Performance Reports`, placed immediately after `Daily Sync-Ups` in `ADMIN_NAV`) only renders when `userProfile.role === 'super_admin'`.
  - `App.tsx` enforces route guard in both `handleNavigate` and `safeView` (`super_admin` only).
  - `SuperAdminPerformanceReports.tsx` enforces component-level check.
  - `firestore.rules` locks `performanceReports/{reportId}` (`get`, `list`, `create`, `update`, `delete`) strictly to `isSuperAdmin()`.
- **Decluttered Generator Controls**:
  - Header: `Saved Reports (N)` quick-jump button + `Fast AI` / `Deep Audit` segmented toggle.
  - Single aligned control row:
    - **Searchable Employee Combobox**: Trigger button displays selected employee (`Name · ID · Dept`); clicking opens a popover dropdown with auto-focused search input (matches name, employee ID, email, or department), `{filtered}/{total}` counter, and employee selection list.
    - **Period (`From X` to `To Y`)**: `From` and `To` date inputs + inline quick presets (`This Week`, `Last Week`, `Last 14 Days`, `This Month`), up to 180 days.
  - Calm footer strip:
    - Checkbox: **Include Daily Sync-Ups (Morning & Evening)** with live count of sync-ups in range.
    - Single-line tabular pre-flight audit summary: `Logs: N · Actual / Planned: Xh Ym / Xh Ym · Working Days: A/B · Unfilled Days: M` (red highlight when `M > 0`).
    - Primary CTA: **Generate Performance Report** (streams SSE from `/api/reports/employee-performance`, saves to `performanceReports/{uid}_{start}_{end}_{sync|logs}`).
- **Deterministic Unfilled Dates Audit**:
  - Enumerates every date from `startDate` to `endDate`.
  - Skips Sundays (`isSundayDate`) and active Holidays (`holidays` where `active === true`).
  - Checks whether at least 1 `Submitted` work log exists for each working day.
  - Records `missingWorklogDates`, `draftOnlyDates` (dates that only have unsubmitted `Draft` logs), and `holidayDatesSkipped`.
- **Full-Width Report Display**:
  - Header: Employee name, Performance Rating badge (`High Performer`, `On Track`, `Needs Attention`, `Critical Gap`), metadata (`employeeId`, `department`, `periodLabel`, `generatedByName`, `Sync-Ups: Included (N) | Excluded`), plus actions: **Markdown**, **CSV**, **Excel**, **Delete** (confirmation modal), **Close**.
  - 4-column KPI strip: Actual / Planned Hours, Submitted Tasks & Completion Rate, Working Days Logged, Unfilled Dates till `endDate`.
  - Executive Summary.
  - Worklog Compliance & Missing Dates Audit card (lists every unfilled working date with day-of-week and `Not filled` vs `Draft only` badge).
  - **Tasks & Actions Done in This Period** cards (`taskSummary`, `categoryName`, `statusSummary`, `actionsTaken`, `outcomeDelivered`).
  - Category Time Split table + Key Outcomes list.
  - Optional Daily Sync-Up vs Work Log Alignment section (rendered when `includeSyncUps === true`).
  - 3-column Strengths, Improvement Areas, Super Admin Follow-Ups.
  - Underlying Submitted Work Logs chronological table.
- **Full-Width Saved Performance Reports Section (Below Report)**:
  - Searchable history list (`#saved-performance-reports`) with rating badge, date range, log count, missing day count, `+Sync-Ups` indicator, click-to-open (scrolls to top & displays full width), and **Delete** button opening an in-app **Delete Confirmation Modal**.

### F. Exports & Google Sheets Sync (`exportUtils.ts`, `googleSheetsService.ts`, `google-apps-script/Code.gs`)
- **Date-Wise Excel (`.xlsx` via `xlsx-js-style`) & CSV**:
  - Columns: `Date (MM/dd)`, `Category`, `Tasks`, `Outcome (As specific as Possible)`, `Status`, `Total Planned Time`, `Start Time (12h)`, `End Time (12h)`, `Total Actual Time`.
  - Automatic day classification rows: `Weekly Sunday Holiday`, `Company/Public Holiday`, `Approved Leave`, `Pending Leave`, `Working Day`, plus `Summary` sheet across employees.
  - Dedicated exports also exist for `SyncUpOverallReport` (Excel/CSV/Markdown) and `EmployeePerformanceReport` (Excel/CSV/Markdown).
- **Google Sheets Integration**:
  - Employees sync their tab silently in the background on Work Log submit/delete if configured.
  - Admins trigger full or selected-employee batch sync from `ExportReports.tsx` with real-time progress bar and "Open Google Sheet" link.

---

## 8. Step-by-Step Build Order for an AI Agent

1. **Bootstrap Project & Dependencies**: Initialize React + Vite + Tailwind CSS v4 + TypeScript + Express (`server.ts`) + Vercel `api/` directory + `metadata.json` + `index.html` + `src/index.css`.
2. **Provision Firebase & Deploy Security Schema**: Initialize Firebase (`src/lib/firebase.ts` using named `firestoreDatabaseId`), define `src/types/index.ts`, author `firebase-blueprint.json` and `firestore.rules`, validate with ESLint (`@firebase/eslint-plugin-security-rules`), and deploy rules.
3. **Implement Core Libraries**: Write `dateUtils.ts`, `categoryUtils.ts`, `firestoreService.ts` (matching all rules & field limits), `seedService.ts`, `voiceWorkLogParser.ts`, `useVoiceRecorder.ts`, `exportUtils.ts`, and `googleSheetsService.ts`.
4. **Implement Server-Side AI & Sheets APIs**: Write `api/_lib/aiHandlers.mjs` (`@google/genai` with `User-Agent: aistudio-build`, structured schemas, SSE streaming, transient fallback), `api/_lib/sheetsHandlers.mjs`, `server.ts` routes, and `/api/**/*.ts` wrappers + `google-apps-script/Code.gs`.
5. **Build Auth & App Shell**: Implement `AuthContext.tsx`, `AuthPages.tsx` (login/signup/verification/profile/inactive gates + bootstrapped Super Admin claim), `ErrorBoundary.tsx`, and `Layout.tsx` (employee & admin navs, `Performance Reports` strictly filtered to `super_admin` immediately after `Daily Sync-Ups`).
6. **Build Employee Features**: Implement `EmployeeDashboard.tsx`, `WorkLogForm.tsx`, `VoiceWorkLogStudio.tsx`, `VoiceConfirmModal.tsx`, `WorklogEntryGuide.tsx` (in-window popup), `CopyPreviousModal.tsx`, `WorkLogHistory.tsx`, `UserPresetsManager.tsx`, `DailySyncUpRecorder.tsx`, `HolidayCalendar.tsx`, `ExportReports.tsx`, and `ProfileSettings.tsx`.
7. **Build Admin & Super Admin Features**: Implement `AdminDashboard.tsx`, `AdminWorkLogs.tsx`, `AdminCategoriesOutcomes.tsx`, `AdminSyncUps.tsx` (with Close & Delete Confirmation Modal), and `SuperAdminPerformanceReports.tsx` (strictly `super_admin`-gated, searchable employee combobox, From/To dates, Sync-Up checkbox, unfilled dates audit, SSE streaming, full-width report, Close & Delete Confirmation Modal, Saved Reports section below).
8. **Wire Router & Verify**: Wire all views and role guards in `src/App.tsx`, run `npx eslint firestore.rules`, `npm run lint` (`tsc --noEmit`), and `npm run build` (`vite build`) to verify zero errors.
