# How Worklogger AI Works (100% Zero-LLM Voice Mode & 50-User Scalability Guide)

This document explains how **Zero-LLM Voice Auto-Fill** (for Work Logs and Daily Sync-Ups) works end to end in your browser, why it is instantaneous, and what happens when **50 users use the app simultaneously**.

---

## Part 1: How 100% Zero-LLM Voice Auto-Fill & Sync-Up Transcription Work

Both **Voice Work Log** (`src/components/VoiceWorkLogStudio.tsx`) and **Daily Sync-Up Recorder** (`src/components/DailySyncUpRecorder.tsx`) run **100% inside the employee's browser** with zero `/api/worklogs/parse-voice` or `/api/syncups/transcribe` calls and zero LLM latency.

```text
[User taps Mic & Speaks]
        │
        ├──► MediaStream + Web Audio Analyser  ──► Live audio waveform bars + timer
        │
        └──► Browser Web Speech API            ──► Live continuous transcript (0 server hops)
             (SpeechRecognition / webkitSpeechRecognition)
                     │
   [User taps Stop]  │ (350ms flush waits for final spoken words)
                     ▼
     ┌───────────────────────────────────────────────────┐
     │  src/lib/voiceWorkLogParser.ts (< 5ms, Pure TS)   │
     ├─────────────────────────┬─────────────────────────┤
     │  Work Logs              │  Daily Sync-Ups         │
     │  parseVoiceWorkLog...() │  formatSyncUp...()      │
     └───────────┬─────────────┴────────────┬────────────┘
                 ▼                          ▼
     VoiceConfirmModal.tsx       DailySyncUpRecorder.tsx
     (Auto-filled rows to        (Clean single/bulleted text
      review & save to DB)        ready to edit & save to DB)
```

### Step 1: Hardened Browser Speech-to-Text (`src/hooks/useVoiceRecorder.ts`)
1. **Live Continuous Recognition**: When recording starts, `useVoiceRecorder` starts the browser's native `SpeechRecognition` / `webkitSpeechRecognition` engine (`continuous = true`, `interimResults = true`) alongside the Web Audio level meter.
2. **Pause Auto-Recovery**: Browsers like Chrome sometimes auto-stop `SpeechRecognition` after a brief pause. `onend` checks `isRecordingActiveRef.current` and seamlessly restarts recognition while preserving all previously finalized words.
3. **Final-Word Stop Flush**: When the user clicks **Stop**, `flushSpeechRecognition()` waits up to ~400 ms for the final `onresult`/`onend` event before tearing down the mic stream, preventing the last few words from being cut off.
4. **Field-Level Dictation (`useFieldDictation`)**: In `src/components/WorkLogForm.tsx`, compact **Dictate** buttons next to **Tasks** and **Outcome** use the same browser Web Speech API for direct one-field dictation.
5. **Browser Support Note**: Live voice capture works in **Chrome, Edge, and Safari** over `https://` (or `localhost`). In browsers without `SpeechRecognition` (such as Firefox), the app detects `!recorder.supportsLiveCaptions`, notifies the user cleanly, and lets them type or paste into the summary box (which still runs through the exact same instant deterministic parser).

---

### Step 2: Deterministic Work Log Parser (`parseVoiceWorkLogDeterministically`)

Runs synchronously in `< 5 ms` inside `src/lib/voiceWorkLogParser.ts`:

1. **Spoken Number & Time Normalization (`normalizeSpokenForParsing`)**:
   - Converts spoken numbers and clock phrases into standard digits:
     - `"nine thirty"` -> `"9:30"`, `"eleven fifteen"` -> `"11:15"`, `"nine o'clock"` -> `"9:00"`
     - `"half past nine"` -> `"9:30"`, `"quarter past ten"` -> `"10:15"`, `"quarter to eleven"` -> `"10:45"`
     - `"noon"` -> `"12:00 pm"`, `"midnight"` -> `"00:00"`
     - `"half hour"` / `"half an hour"` -> `"30 minutes"`, `"one and a half hours"` -> `"1.5 hours"`
     - Speech-to-text spacing quirks like `"from 9 30 to 11"` or `"9.30"` -> `"9:30"`.
2. **Multi-Entry Splitting (`splitTranscriptIntoSegments`)**:
   - Splits transcripts at newlines, semicolons (`;`), sequential connectors (`"then"`, `"after that"`, `"next"`, `"followed by"`), and inline time-range openings (e.g., `"from 9:30 to 11 ... from 11 to 12:30 ..."`).
   - Smart guard: Does **not** split at a trailing time range if the preceding clause had no time range yet (so `"Task: Built login. Status: In Progress. From 10 to 12"` remains a single entry).
3. **Time Extraction & Workday AM/PM Inference (`extractTimeRange`, `resolveTimePair`)**:
   - Matches `from X to Y`, `between X and Y`, `X - Y`, `X till Y` (while ignoring non-time ranges like `"step 1 to 3"` or `"page 2 to 5"`).
   - Infers 24-hour `HH:mm` when AM/PM is omitted using standard workday heuristics (`8–11` -> AM, `12` -> PM, `1–7` -> PM, shifting `+12h` if `end <= start` when sensible).
4. **Break & Planned Duration (`extractBreakMinutes`, `extractExplicitPlannedMinutes`)**:
   - Extracts break phrases (`"15 min break"`, `"half hour break"`, `"1 hour lunch break"`) into `breakMinutes` (clamped `0..720`, ensuring `breakMinutes < grossMinutes` when a time span exists).
   - Extracts explicit duration phrases (`"for 2 hours"`, `"planned 90 minutes"`) into `plannedMinutes`, or computes `grossMinutes - breakMinutes` from the extracted start/end time range.
5. **Status Detection (`extractStatus`)**:
   - Supports explicit markers (`"Status: In Progress"`) and natural phrases:
     - `blocked` / `stuck` / `waiting on` -> `Blocked`
     - `on hold` / `paused` / `deferred` -> `On Hold`
     - `in progress` / `working on` / `ongoing` -> `In Progress`
     - `not started` / `to do` / `pending` -> `Not Started`
     - Default / `completed` / `finished` / `done` -> `Completed`
6. **Guided Keywords, Preset Token Matching & Outcome Auto-Fill**:
   - Splits explicit markers (`"Task: ... Outcome: ... Status: ..."`) or natural outcome clauses (`"so that ..."`, `"resulting in ..."`, `"outcome ..."`).
   - Runs token-overlap scoring against the user's saved **Task Presets** and **Outcome Presets** (`categoryName`-weighted) so recurring tasks adopt exact saved wording and default planned minutes without overwriting richer custom descriptions.
   - If no explicit outcome or preset matches, derives a clean editable outcome from the task + status so `VoiceConfirmModal` passes validation immediately.

---

### Step 3: Deterministic Daily Sync-Up Formatter (`formatSyncUpTranscriptDeterministically`)

Runs synchronously in `< 5 ms` when the user taps **Stop & Transcribe** in `src/components/DailySyncUpRecorder.tsx`:

1. Normalizes spoken time/duration expressions and splits multi-part updates at sequential connectors (`"then"`, `"after that"`, `"next"`, `"finally"`, `;`, newlines), new time spans, and blocker cues (`"blockers are..."`, `"no blockers"`, `"waiting on..."`, `"next steps:"`).
2. Fixes pronoun casing (`"i"` -> `"I"`), capitalizes sentence starts, and ensures ending punctuation.
3. Outputs a clean single paragraph for one update, or neat `- Bullet` lines when multiple updates or blockers are spoken, populating the Morning or Evening editor immediately for review and saving to Firestore.

---

## Part 2: Can the App Withstand 50 Simultaneous Users?

**Short answer: Yes for core logging, voice capture, and Auth/Firestore — with 3 important scaling precautions you should apply for smooth 50-user operation.**

| Component | Behavior at 50 Simultaneous Users | Verdict & Bottleneck Analysis |
| :--- | :--- | :--- |
| **Voice Work Log & Sync-Up Transcription** | Runs 100% locally in each user's browser (`SpeechRecognition` + `voiceWorkLogParser.ts`). | **Handles 50+ (or 5,000+) easily.** Zero backend load, zero Gemini RPM limits, zero 503 errors. |
| **Frontend Hosting (Vercel CDN)** | Static Vite/React bundle served from edge cache. | **Handles 50+ easily.** |
| **Firebase Auth & Firestore Reads/Writes** | 50 active employees = ~50 concurrent WebSocket listeners and ~150–300 writes/day. | **Well within Firestore engine capacity**, *but* watch **Spark free-tier read quotas** as history grows (see #1 below). |
| **Google Sheets Background Auto-Sync (`Code.gs`)** | Every work log submit/edit triggers `POST /api/sheets/sync` -> Google Apps Script Web App (`LockService.waitLock(30000)`). | **Primary Bottleneck at 50 concurrent submits.** Apps Script serializes writes with a 30s lock and limits concurrent executions (see #2 below). |
| **Admin Overall AI Reports (`/api/syncups/analyze-overall`)** | Only triggered on-demand by Admins via Gemini (`gemini-3.1-flash-lite` / `gemini-4-hydrogen`). | **Handles fine** (1–3 admins), subject to your Gemini API tier RPM and Vercel function timeout (`60s` configured in `vercel.json`). |

### Concrete Action Items for 50 Simultaneous Users

1. **Upgrade Firebase to Blaze Plan (or Monitor Spark 50k/day Reads)**:
   - Currently in `src/App.tsx`, **Admin** accounts attach real-time `onSnapshot` listeners to the *entire* `users`, `workLogs`, and `dailySyncUps` collections with no date filter.
   - Example math after 3–4 months: 50 users × 3 logs/day × 80 workdays = ~12,000 `workLogs` + ~8,000 `dailySyncUps` = **~20,000 reads every time an Admin opens/refreshes the app**. On Firebase's free Spark tier (50,000 reads/day cap), 3 Admin refreshes in one day can exhaust the daily read quota.
   - **Action**: Upgrade the Firebase project to **Blaze** (first 50k reads/20k writes per day remain free; beyond that is pennies per 100k operations). As a future optimization, scope Admin default listeners to the current month / last 60 days with an optional "Load older history" fetch.

2. **Understand & Manage Google Sheets Auto-Sync Contention**:
   - Look at `google-apps-script/Code.gs`: `doPost` acquires `LockService.getScriptLock().waitLock(30000)` and rewrites the employee tab + `Summary` sheet (~1.5–4s per call).
   - If 30–50 employees all submit their end-of-day work log at the exact same minute (e.g., 6:00 PM), requests waiting >30s on `waitLock` or exceeding Apps Script's ~30 concurrent execution cap will fail that background Sheet sync.
   - **Good news**: `WorkLogForm` and `VoiceWorkLogStudio` call `syncEmployeeSheetFromFirestore(..., { silent: true })` **after** Firestore commits, so **zero Firestore work logs are ever lost**.
   - **Action**: If the team submits in a tight 5-minute window at end of day and you notice missing Sheet updates, have an Admin click **Sync All Employees** in **Reports & Exports** (`ExportReports` batches 5 employees at a time sequentially), or disable per-submit background sync in favor of end-of-day Admin batch sync / a scheduled Apps Script trigger.

3. **Configure Custom SMTP in Firebase Authentication (Before Onboarding 50 Users)**:
   - Firebase's default shared sender (`firebaseapp.com`) has strict per-minute sending caps and is frequently quarantined or dropped by **Outlook / Hotmail / Microsoft 365** inboxes.
   - **Action**: Configure **Custom SMTP** in **Firebase Console → Authentication → Templates → SMTP settings**, and ensure `worklogger-app.vercel.app` is listed under **Authentication → Settings → Authorized domains** before inviting all 50 employees.
