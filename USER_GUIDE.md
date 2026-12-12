# Worklogger AI — User Guide, Ideal Formats & Do's and Don'ts

A practical handbook for employees and admins using **Worklogger AI** for daily **Work Logs** and **Morning / Evening Daily Sync-Ups**.

---

## 1. Account & Login Essentials

- **Email Requirement:** Register and sign in using a **Google-affiliated email ID (Gmail or Google Workspace)**. Google Sign-In works immediately with one click.
- **First-Time Setup:** Complete your **Full Name**, **Employee ID**, and **Department** accurately—your Employee ID cannot overlap with another team member and appears in all Admin reports and Google Sheet tabs.
- **Default Category:** **GRIT** is selected by default across Voice Logger, Manual Form, and Presets. Switch it whenever logging work under another category (or choose `+ Custom category...`).

---

## 2. Work Logger — Ideal Voice & Text Formats ("What to Say")

The Voice Work Logger runs **100% in your browser** (Chrome, Edge, or Safari recommended) and extracts **Category, Tasks, Outcome, Status, Start Time, End Time, Planned Time, and Break** automatically.

### A. Ideal Single-Entry Format (Action + Purpose/Goal)
Include **when you worked**, **what you did**, and **why / what resulted** (`to ...` or `for ...`):

> *"From 9:30 AM to 11:00 AM I interacted with students to know their availability."*

**Auto-filled fields:**
- **Start / End Time:** `09:30` – `11:00` (`1h 30m` Planned & Actual)
- **Tasks:** `Interacted with students`
- **Outcome:** `To know their availability`
- **Status:** `Completed`

More strong examples:
- *"From 11:00 AM to 12:30 PM I prepared slides for the online demo with a 15 minute break."*
  → Tasks: `Prepared slides` · Outcome: `Ready for the online demo` · Break: `15m` · Actual: `1h 15m`
- *"From 2:00 PM to 4:00 PM I fixed the login redirect issue, status is completed."*
  → Tasks: `Fixed the login redirect issue` · Outcome: `Resolved the login redirect issue and verified behavior`

---

### B. Ideal Multi-Entry Format (Logging Multiple Tasks in One Recording)
Separate tasks using **`then`**, **`after that`**, **`next`**, or a new **`from <time> to <time>`** phrase:

> *"From 9:30 AM to 11:00 AM I reviewed GRIT submissions to track Novice badges, then from 11:15 AM to 1:00 PM I conducted student mentoring with a 15 minute break."*

**Result:** Creates **2 separate rows** inside the **Confirm & Edit Parsed Work Log** modal so you can verify both before saving.

---

### C. Guided Keyword Format (Maximum Precision)
If you want 100% control over exact Task and Outcome wording while speaking or typing:

> *"From 2:00 PM to 3:30 PM. Task: Audited student attendance sheet. Outcome: Flagged 6 inactive learners for follow-up. Status: Completed."*

Supported guided markers: `Task:`, `Outcome:` / `Result:`, `Status:`.

---

### D. Recognized Keywords Reference

| Field | Spoken / Typed Phrases Recognized |
| :--- | :--- |
| **Time Ranges** | `From 9:30 AM to 11:00 AM`, `9:30 to 11`, `9:30 a.m. to 10:30 a.m.`, `14:00 - 16:00`, `between 2 and 4 pm`, `nine thirty to eleven`, `half past nine to eleven` |
| **Duration Only** | `for 2 hours`, `for 45 minutes`, `for one and a half hours`, `half an hour` |
| **Breaks** | `with a 15 min break`, `took a 30 minute lunch break`, `1 hour break`, `half hour break` |
| **Status** | `completed` / `done` / `finished` *(default)* · `in progress` / `working on` · `blocked` / `stuck` / `waiting on` · `on hold` / `paused` · `not started` / `todo` |
| **Goal / Outcome Split** | `... to <action/goal>`, `... for <deliverable/event>`, `... outcome ...`, `... result ...`, `... so that ...` |

*AM/PM Smart Inference:* When AM/PM isn't spoken, `8–11` defaults to **AM**, `12` defaults to **PM**, and `1–7` defaults to **PM** (so `"from 1 to 3"` becomes `13:00`–`15:00`).

---

## 3. Work Log Time & Break Rules

1. **Both Start & End Time Required Together:** Either fill both Start Time and End Time, or leave both empty (Planned-only / Draft entry).
2. **No Zero-Length Ranges:** Start Time and End Time cannot be identical.
3. **Break Must Be Less Than Shift Duration:** Break can be `0` up to `12 hours`, and **must be strictly less than total elapsed time** (`Actual = Elapsed − Break`). For example, a `1h 00m` slot cannot have a `1h 00m` or longer break.
4. **Overnight Support:** If End Time is earlier than Start Time (e.g., `22:00` to `02:00`), the app treats it as an overnight shift (`+24h`).
5. **Planned Cap:** Maximum `24 hours` (`1440 minutes`) per individual work log entry.
6. **Drafts Auto-Save, Manual Submit Syncs:** Manual Form edits auto-save as Drafts until you click **Save Work Log**. Submitting syncs automatically to the organization Google Sheet.

---

## 4. Daily Sync-Ups — Morning & Evening Guide

Employees can record **up to 2 sync-ups per date**: **1 Morning** and **1 Evening**.

- **Morning Sync-Up (Start of Day — Plan & Focus):**
  Share your planned priorities and time blocks for today.
  > *Example:* `"Today I will interact with GRIT batch A students from 10 AM to 12 PM, then prepare slides for the afternoon workshop."`
- **Evening Sync-Up (End of Day — Progress & Blockers):**
  Share what you finished, key outcomes, and any blockers or dependencies.
  > *Example:* `"Completed GRIT student follow-ups and finalized workshop slides; blocker is waiting on updated cohort list from operations."`
- **Updating an Existing Slot:** Selecting the same date and **Morning** (or **Evening**) loads your existing update so you can revise it cleanly without creating duplicates.

---

## 5. Do's and Don'ts

| Do's | Don'ts |
| :--- | :--- |
| **DO** speak clearly at a normal pace in Chrome, Edge, or Safari (or type in the summary box on Firefox). | **DON'T** rattle off 5 unrelated tasks without saying `"then"`, `"next"`, or a new `"from <time> to <time>"`. |
| **DO** include **what you did + why** (`"... to confirm availability"`, `"... for the client demo"`). | **DON'T** write vague 1-word entries like `"Worked"` or `"Meeting"` without context or outcome. |
| **DO** confirm **AM / PM** explicitly if working early morning (`6–7 AM`) or late evening (`8–11 PM`). | **DON'T** leave Start Time filled without End Time, or enter a Break equal to or larger than the time span. |
| **DO** review the **Confirm & Edit Parsed Work Log** modal and use the one-tap **Quick outcomes** suggestions before saving. | **DON'T** click confirm blindly if a number or name was misheard by the browser microphone. |
| **DO** save recurring tasks and outcomes in **My Presets** so voice auto-fill reuses your exact wording. | **DON'T** copy-paste the exact Task text into Outcome—Outcome should describe the **result, deliverable, or status**. |
| **DO** submit **both** your **Morning** plan and **Evening** wrap-up in **Daily Sync-Up**. | **DON'T** combine work logs and sync-up blockers into the wrong section or register with non-Google email IDs. |
