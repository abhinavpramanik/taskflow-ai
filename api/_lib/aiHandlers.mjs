import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const ALLOWED_STATUSES = [
  'Not Started',
  'In Progress',
  'Completed',
  'Blocked',
  'On Hold',
];

function sendJson(res, statusCode, payload) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    const withStatus = res.status(statusCode);
    if (withStatus && typeof withStatus.json === 'function') {
      withStatus.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      try {
        return JSON.parse(req.body) || {};
      } catch {
        return {};
      }
    }
    if (Buffer.isBuffer(req.body)) {
      try {
        return JSON.parse(req.body.toString('utf8')) || {};
      } catch {
        return {};
      }
    }
    if (typeof req.body === 'object') {
      return req.body;
    }
  }

  if (req.readableEnded) {
    return {};
  }

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function getQueryParam(req, key) {
  const fromQuery = req.query?.[key];
  if (Array.isArray(fromQuery)) return fromQuery[0] || '';
  if (typeof fromQuery === 'string') return fromQuery;
  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      return parsed.searchParams.get(key) || '';
    } catch {
      return '';
    }
  }
  return '';
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizeMimeType(rawMime) {
  const base = (rawMime || 'audio/webm').split(';')[0].trim().toLowerCase();
  if (base.startsWith('audio/')) return base;
  return 'audio/webm';
}

function normalizeTimeHHmm(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  const match24 = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (match24) {
    const h = Number(match24[1]);
    const m = Number(match24[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  return '';
}

function computeElapsedMinutes(startTime, endTime) {
  if (!startTime || !endTime) return 0;
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  let diff = eh * 60 + em - (sh * 60 + sm);
  if (diff < 0) diff += 24 * 60;
  return Math.max(0, Math.min(1440, diff));
}

function parseUpstreamMessage(rawMsg) {
  try {
    const parsed = JSON.parse(rawMsg);
    return parsed?.error?.message || parsed?.message || rawMsg;
  } catch {
    return rawMsg;
  }
}

function isTransientError(err) {
  const rawMsg = err instanceof Error ? err.message : String(err);
  return /503|UNAVAILABLE|429|RESOURCE_EXHAUSTED|ECONNRESET|ETIMEDOUT/i.test(rawMsg);
}

async function withRetry(fn, retries = 2, baseDelayMs = 600) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < retries && isTransientError(err)) {
        await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function extractErrorDetails(err) {
  const rawMsg = err instanceof Error ? err.message : String(err);
  if (rawMsg === 'GEMINI_API_KEY_MISSING') {
    return {
      status: 500,
      message:
        'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in your environment variables.',
    };
  }
  const cleanMsg = parseUpstreamMessage(rawMsg);
  if (/PERMISSION_DENIED|API_KEY_INVALID|\b403\b/i.test(rawMsg)) {
    return {
      status: 502,
      message: 'Gemini API rejected the request. Please verify your GEMINI_API_KEY configuration.',
    };
  }
  if (/RESOURCE_EXHAUSTED|\b429\b/i.test(rawMsg)) {
    return {
      status: 429,
      message: 'Gemini API rate limit reached. Please wait a moment and try again.',
    };
  }
  if (/503|UNAVAILABLE/i.test(rawMsg)) {
    return {
      status: 503,
      message: cleanMsg || 'The AI service is temporarily busy. Please try again in a few seconds.',
    };
  }
  return {
    status: 500,
    message: cleanMsg || 'Failed to process voice work log.',
  };
}

export function handleHealth(_req, res) {
  sendJson(res, 200, { ok: true });
}

export async function handleParseVoiceWorkLog(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const ai = getGeminiClient();

    const targetDate =
      typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : new Date().toISOString().slice(0, 10);

    const categories = Array.isArray(body.categories)
      ? body.categories.filter((c) => typeof c === 'string' && c.trim().length > 0).slice(0, 40)
      : [];
    const taskPresets = Array.isArray(body.taskPresets) ? body.taskPresets.slice(0, 50) : [];
    const outcomePresets = Array.isArray(body.outcomePresets)
      ? body.outcomePresets.slice(0, 50)
      : [];

    const liveTranscript =
      typeof body.liveTranscript === 'string' ? body.liveTranscript.trim() : '';

    const rawAudio = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const cleanBase64 = rawAudio.includes(',') ? rawAudio.split(',')[1] : rawAudio;
    const hasAudio = Boolean(cleanBase64 && cleanBase64.length > 100);

    if (!hasAudio && !liveTranscript) {
      sendJson(res, 400, {
        error:
          'No speech was detected in your recording. Please try speaking closer to the microphone or type a quick summary.',
      });
      return;
    }

    const selectedCategory =
      typeof body.selectedCategory === 'string' ? body.selectedCategory.trim().slice(0, 80) : '';

    const contextLines = [
      `Target Work Log Date: ${targetDate}`,
      selectedCategory
        ? `Selected Category (chosen by user — use this exact value for every entry): ${selectedCategory}`
        : categories.length > 0
          ? `Available Organization Categories: ${categories.join(', ')}`
          : 'Available Organization Categories: General, Development, Meetings, Learning',
      taskPresets.length > 0
        ? `User Task Presets:\n${taskPresets
            .map(
              (p) =>
                `- "${p.text}" (category: "${p.categoryName || 'General'}", plannedMinutes: ${p.plannedMinutes || 0})`
            )
            .join('\n')}`
        : 'User Task Presets: None',
      outcomePresets.length > 0
        ? `User Outcome Presets:\n${outcomePresets
            .map((p) => `- "${p.text}" (category: "${p.categoryName || 'General'}")`)
            .join('\n')}`
        : 'User Outcome Presets: None',
      '',
      hasAudio
        ? liveTranscript
          ? `Instruction: Transcribe the attached employee voice recording accurately into "transcript" and extract all structured work log entries into "entries".\nBrowser live-caption hint (prefer the actual audio if they differ):\n"""\n${liveTranscript}\n"""`
          : 'Instruction: Transcribe the attached employee voice recording accurately into "transcript" and extract all structured work log entries into "entries".'
        : `Spoken Work Log Transcript (return this cleanly in "transcript" and extract "entries"):\n"""\n${liveTranscript}\n"""`,
    ].join('\n');

    const requestContents = hasAudio
      ? {
          parts: [
            {
              inlineData: {
                mimeType: normalizeMimeType(body.mimeType),
                data: cleanBase64,
              },
            },
            {
              text: contextLines,
            },
          ],
        }
      : contextLines;

    const structuringInstruction =
      'You convert an employee spoken work log recording or transcript into a verbatim plain-English "transcript" and a structured JSON array "entries" of one or more work log entries for the specified date. ' +
      'Rules:\n' +
      '1. Always populate "transcript" with an accurate plain-English transcription of what the employee said (if no spoken speech is audible in audio and no text was provided, return "" for transcript and [] for entries).\n' +
      '2. If the employee mentions multiple activities or time spans (e.g., "from 9:30 to 11 I did X, then 11 to 12 I did Y"), split them into separate entries in chronological order.\n' +
      '3. Convert spoken times to strict 24-hour "HH:mm" strings (e.g., "09:30", "14:00"). Infer AM/PM naturally from standard workday hours ("9 to 11" -> "09:00" to "11:00", "1 to 3:30" -> "13:00" to "15:30"). If a time was not mentioned, return "" for startTime and endTime.\n' +
      (selectedCategory
        ? `4. Always set "categoryName" to the exact user-selected category "${selectedCategory}" on every entry. Do not auto-select or substitute any other category.\n`
        : '4. Pick the closest category from Available Organization Categories when appropriate, or provide a clear short category name.\n') +
      '5. Match the user\'s Task Presets or Outcome Presets if the spoken entry clearly refers to them; otherwise write a concise, clear task title in "tasks" and a specific, accurate outcome in "outcome" reflecting strictly what the user said.\n' +
      '6. Set "plannedMinutes" to the spoken planned duration if mentioned, else the elapsed minutes between startTime and endTime (or 0 if times are missing).\n' +
      '7. Set "breakMinutes" to any mentioned break duration in minutes (default 0).\n' +
      '8. Set "status" to one of: "Completed", "In Progress", "Not Started", "Blocked", "On Hold". Default to "Completed" for past-tense completed work.';

    const entrySchema = {
      type: Type.OBJECT,
      properties: {
        transcript: { type: Type.STRING },
        entries: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              categoryName: { type: Type.STRING },
              tasks: { type: Type.STRING },
              outcome: { type: Type.STRING },
              status: { type: Type.STRING },
              startTime: { type: Type.STRING },
              endTime: { type: Type.STRING },
              plannedMinutes: { type: Type.INTEGER },
              breakMinutes: { type: Type.INTEGER },
            },
            required: [
              'categoryName',
              'tasks',
              'outcome',
              'status',
              'startTime',
              'endTime',
              'plannedMinutes',
              'breakMinutes',
            ],
          },
        },
      },
      required: ['transcript', 'entries'],
    };

    let parseResponse;
    try {
      parseResponse = await withRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: requestContents,
            config: {
              systemInstruction: structuringInstruction,
              responseMimeType: 'application/json',
              responseSchema: entrySchema,
            },
          }),
        1,
        350
      );
    } catch (primaryErr) {
      if (!isTransientError(primaryErr)) {
        throw primaryErr;
      }
      parseResponse = await withRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: requestContents,
            config: {
              systemInstruction: structuringInstruction,
              responseMimeType: 'application/json',
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseSchema: entrySchema,
            },
          }),
        1,
        400
      );
    }

    const rawJson = (parseResponse.text ?? '{}').trim();
    let parsed = {};
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      parsed = {};
    }

    const transcript =
      (typeof parsed.transcript === 'string' ? parsed.transcript.trim() : '') || liveTranscript;

    if (!transcript && (!Array.isArray(parsed.entries) || parsed.entries.length === 0)) {
      sendJson(res, 400, {
        error:
          'No speech was detected in your recording. Please try speaking closer to the microphone or type a quick summary.',
      });
      return;
    }

    const rawEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
    const defaultCategory = categories[0] || 'General';

    const entries = rawEntries
      .map((item) => {
        const startTime = normalizeTimeHHmm(item.startTime);
        const endTime = normalizeTimeHHmm(item.endTime);
        const elapsed = computeElapsedMinutes(startTime, endTime);
        const breakMinutes = Math.max(
          0,
          Math.min(720, Math.round(Number(item.breakMinutes) || 0))
        );
        const rawPlanned = Math.round(Number(item.plannedMinutes) || 0);
        const plannedMinutes = Math.max(
          0,
          Math.min(1440, rawPlanned > 0 ? rawPlanned : Math.max(0, elapsed - breakMinutes))
        );

        const statusCandidate = String(item.status || 'Completed');
        const status = ALLOWED_STATUSES.includes(statusCandidate)
          ? statusCandidate
          : 'Completed';

        const cleanTask = String(item.tasks || '').trim().slice(0, 4000);
        const cleanOutcome = String(item.outcome || '').trim().slice(0, 1000);

        return {
          categoryName:
            selectedCategory ||
            String(item.categoryName || defaultCategory).trim().slice(0, 80) ||
            defaultCategory,
          tasks: cleanTask || transcript.slice(0, 160),
          outcome: cleanOutcome || cleanTask || transcript.slice(0, 300),
          status,
          startTime,
          endTime,
          plannedMinutes,
          breakMinutes,
        };
      })
      .filter((e) => e.tasks.length > 0);

    if (entries.length === 0 && transcript) {
      entries.push({
        categoryName: selectedCategory || defaultCategory,
        tasks: transcript.slice(0, 160),
        outcome: transcript.slice(0, 400),
        status: 'Completed',
        startTime: '',
        endTime: '',
        plannedMinutes: 0,
        breakMinutes: 0,
      });
    }

    sendJson(res, 200, {
      transcript,
      entries,
    });
  } catch (err) {
    const { status, message } = extractErrorDetails(err);
    sendJson(res, status, { error: message });
  }
}

export async function handleTranscribeSyncUp(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const body = await readJsonBody(req);

    const liveTranscript =
      typeof body.liveTranscript === 'string' ? body.liveTranscript.trim() : '';
    const rawAudio = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const cleanBase64 = rawAudio.includes(',') ? rawAudio.split(',')[1] : rawAudio;
    const hasAudio = Boolean(cleanBase64 && cleanBase64.length > 100);

    if (!hasAudio && !liveTranscript) {
      sendJson(res, 400, {
        error: 'No speech detected. Please speak into the microphone or type your update.',
      });
      return;
    }

    if (!hasAudio) {
      sendJson(res, 200, { transcript: liveTranscript });
      return;
    }

    const ai = getGeminiClient();
    const contents = {
      parts: [
        {
          inlineData: {
            mimeType: normalizeMimeType(body.mimeType),
            data: cleanBase64,
          },
        },
        {
          text:
            (liveTranscript
              ? `Browser caption hint (prefer the actual audio recording): "${liveTranscript}"\n\n`
              : '') +
            'Transcribe this team member daily sync-up voice recording into clean, well-punctuated plain English text.',
        },
      ],
    };

    const transcribeInstruction =
      'You transcribe spoken employee daily sync-up audio into clean, accurate, well-punctuated plain English text. ' +
      'Output ONLY the verbatim transcript text with no intro, labels, quotes, or markdown formatting. ' +
      'If no intelligible speech is audible, output an empty string.';

    let response;
    try {
      response = await withRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents,
            config: {
              systemInstruction: transcribeInstruction,
            },
          }),
        1,
        350
      );
    } catch (primaryErr) {
      if (!isTransientError(primaryErr)) throw primaryErr;
      response = await withRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents,
            config: {
              systemInstruction: transcribeInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
        1,
        400
      );
    }

    const parsedText = (response.text ?? '').trim();
    const transcript = parsedText || liveTranscript;
    if (!transcript) {
      sendJson(res, 400, {
        error: 'No speech was detected in the recording. Please try again or type your update.',
      });
      return;
    }

    sendJson(res, 200, { transcript });
  } catch (err) {
    const { status, message } = extractErrorDetails(err);
    sendJson(res, status, { error: message });
  }
}

export async function handleAnalyzeOverallSyncUps(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  let wantsStream =
    getQueryParam(req, 'stream') === '1' ||
    Boolean(
      typeof req.headers.accept === 'string' && req.headers.accept.includes('text/event-stream')
    );

  const sendSseEvent = (event, payload) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const body = await readJsonBody(req);

    if (body.stream) {
      wantsStream = true;
    }

    const granularity = body.granularity === 'week' ? 'week' : 'day';
    const analysisMode = body.analysisMode === 'deep' ? 'deep' : 'fast';
    const todayIso = new Date().toISOString().slice(0, 10);
    const startDate =
      typeof body.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.startDate)
        ? body.startDate
        : todayIso;
    const endDate =
      typeof body.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.endDate)
        ? body.endDate
        : startDate;
    const periodLabel =
      typeof body.periodLabel === 'string' && body.periodLabel.trim()
        ? body.periodLabel.trim().slice(0, 120)
        : granularity === 'day'
          ? startDate
          : `${startDate} to ${endDate}`;

    const rawEntries = Array.isArray(body.entries) ? body.entries : [];
    const cleanEntries = rawEntries
      .map((e) => ({
        employeeName: String(e.employeeName || 'Employee').trim().slice(0, 120),
        employeeId: String(e.employeeId || '').trim().slice(0, 40),
        date:
          typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date)
            ? e.date
            : startDate,
        session:
          e.session === 'evening' ? 'Evening' : e.session === 'morning' ? 'Morning' : '',
        tasksText: String(e.tasksText || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 2500),
      }))
      .filter((e) => e.tasksText.length > 0)
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        if (a.employeeName !== b.employeeName) return a.employeeName.localeCompare(b.employeeName);
        if (a.session === b.session) return 0;
        return a.session === 'Morning' ? -1 : 1;
      })
      .slice(0, 400);

    if (cleanEntries.length === 0) {
      sendJson(res, 400, {
        error: `No employee sync-up records found for ${periodLabel}.`,
      });
      return;
    }

    const empStatsMap = new Map();
    cleanEntries.forEach((e) => {
      const key = `${e.employeeId}::${e.employeeName}`.toLowerCase();
      const existing = empStatsMap.get(key);
      if (existing) {
        existing.dates.add(e.date);
      } else {
        empStatsMap.set(key, {
          employeeName: e.employeeName,
          employeeId: e.employeeId,
          dates: new Set([e.date]),
        });
      }
    });

    const participatingCount = empStatsMap.size;
    const totalActiveEmployees =
      typeof body.totalActiveEmployees === 'number' && body.totalActiveEmployees > 0
        ? Math.round(body.totalActiveEmployees)
        : participatingCount;

    const ai = getGeminiClient();

    const prompt = [
      `Analysis Granularity: ${granularity === 'day' ? 'Day-Wise Overall Sync-Up Report' : 'Week-Wise Overall Sync-Up Report'}`,
      `Period: ${periodLabel} (${startDate} to ${endDate})`,
      `Participating Employees: ${participatingCount} of ${totalActiveEmployees} active employees`,
      `Total Daily Sync-Up Records (Morning & Evening): ${cleanEntries.length}`,
      '',
      'Employee Daily Sync-Up Records:',
      ...cleanEntries.map(
        (entry, idx) =>
          `${idx + 1}. [${entry.date}${entry.session ? ` · ${entry.session}` : ''}] ${entry.employeeName}${entry.employeeId ? ` (${entry.employeeId})` : ''}: ${entry.tasksText}`
      ),
    ].join('\n');

    const systemInstruction =
      'You analyze employee daily sync-up updates (each employee may submit up to two sync-ups per day: Morning and Evening) for an operations admin and return a concise, accurate JSON report strictly grounded in the submitted text:\n' +
      '1. "executiveSummary": Concise 2-4 sentence overview of overall team progress, completed milestones, and period health.\n' +
      '2. "overallThemes": 2-5 short theme labels observed across employees.\n' +
      '3. "perEmployeeSummaries": Exactly one item per participating employee (combining Morning and Evening updates and multiple dates if weekly) with "employeeName", "employeeId", a concise 1-2 sentence "summary", 1-3 short "keyHighlights", "daysSubmitted" (integer count of distinct dates), and "statusTone" ("On Track", "Needs Attention", or "Blocked").\n' +
      '4. "blockers": Specific blockers/risks mentioned (include employee name in parentheses, or [] if none).\n' +
      '5. "followUps": 1-5 concrete admin follow-up actions grounded strictly in the updates.\n' +
      'Do not invent tasks, dates, or blockers.';

    const reportSchema = {
      type: Type.OBJECT,
      properties: {
        executiveSummary: { type: Type.STRING },
        overallThemes: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        perEmployeeSummaries: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              employeeName: { type: Type.STRING },
              employeeId: { type: Type.STRING },
              summary: { type: Type.STRING },
              keyHighlights: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              statusTone: { type: Type.STRING },
              daysSubmitted: { type: Type.INTEGER },
            },
            required: [
              'employeeName',
              'employeeId',
              'summary',
              'keyHighlights',
              'statusTone',
              'daysSubmitted',
            ],
          },
        },
        blockers: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        followUps: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: [
        'executiveSummary',
        'overallThemes',
        'perEmployeeSummaries',
        'blockers',
        'followUps',
      ],
    };

    const primaryModel = analysisMode === 'deep' ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite';
    const fallbackModel = analysisMode === 'deep' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

    const buildModelConfig = (modelName) =>
      modelName === 'gemini-4-hydrogen'
        ? {
            systemInstruction,
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseSchema: reportSchema,
          }
        : {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: reportSchema,
          };

    const buildReportObject = (rawText) => {
      const raw = JSON.parse((rawText || '{}').trim());

      const overallThemes = (Array.isArray(raw.overallThemes) ? raw.overallThemes : [])
        .map((t) => String(t || '').trim().slice(0, 160))
        .filter(Boolean)
        .slice(0, 20);

      const perEmployeeSummaries = (
        Array.isArray(raw.perEmployeeSummaries) ? raw.perEmployeeSummaries : []
      )
        .slice(0, 150)
        .map((d) => {
          const empName = String(d.employeeName || 'Employee').trim().slice(0, 120);
          const empId = String(d.employeeId || '').trim().slice(0, 40);
          const lookupKey = `${empId}::${empName}`.toLowerCase();
          const matchedStats = empStatsMap.get(lookupKey);
          const computedDays = matchedStats
            ? matchedStats.dates.size
            : Math.max(1, Math.round(Number(d.daysSubmitted) || 1));

          return {
            employeeName: empName,
            employeeId: empId || matchedStats?.employeeId || '',
            summary: String(d.summary || '').trim().slice(0, 1500),
            keyHighlights: (Array.isArray(d.keyHighlights) ? d.keyHighlights : [])
              .map((h) => String(h || '').trim().slice(0, 240))
              .filter(Boolean)
              .slice(0, 6),
            statusTone:
              d.statusTone === 'Blocked' || d.statusTone === 'Needs Attention'
                ? d.statusTone
                : 'On Track',
            daysSubmitted: computedDays,
          };
        });

      const blockers = (Array.isArray(raw.blockers) ? raw.blockers : [])
        .map((b) => String(b || '').trim().slice(0, 400))
        .filter(Boolean)
        .slice(0, 80);

      const followUps = (Array.isArray(raw.followUps) ? raw.followUps : [])
        .map((f) => String(f || '').trim().slice(0, 400))
        .filter(Boolean)
        .slice(0, 80);

      return {
        executiveSummary: String(raw.executiveSummary || '').trim().slice(0, 6000),
        overallThemes,
        perEmployeeSummaries,
        blockers,
        followUps,
        employeeCount: participatingCount,
        entryCount: cleanEntries.length,
        generatedAt: new Date().toISOString(),
      };
    };

    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      if (typeof res.flushHeaders === 'function') {
        res.flushHeaders();
      }

      sendSseEvent('status', {
        stage: 'connecting',
        model: primaryModel,
        entryCount: cleanEntries.length,
        employeeCount: participatingCount,
      });

      const streamModel = async (modelName) => {
        let fullText = '';
        let lastEmitChars = 0;
        const streamResp = await ai.models.generateContentStream({
          model: modelName,
          contents: prompt,
          config: buildModelConfig(modelName),
        });
        for await (const chunk of streamResp) {
          const delta = chunk.text || '';
          if (delta) {
            fullText += delta;
            if (fullText.length - lastEmitChars >= 80) {
              lastEmitChars = fullText.length;
              sendSseEvent('progress', {
                stage: 'streaming',
                chars: fullText.length,
                model: modelName,
              });
            }
          }
        }
        return fullText;
      };

      let rawText = '';
      try {
        rawText = await streamModel(primaryModel);
      } catch (primaryErr) {
        if (!isTransientError(primaryErr)) throw primaryErr;
        sendSseEvent('status', {
          stage: 'fallback',
          model: fallbackModel,
          entryCount: cleanEntries.length,
          employeeCount: participatingCount,
        });
        rawText = await streamModel(fallbackModel);
      }

      const report = buildReportObject(rawText);
      sendSseEvent('complete', { report });
      res.end();
      return;
    }

    let response;
    try {
      response = await withRetry(
        () =>
          ai.models.generateContent({
            model: primaryModel,
            contents: prompt,
            config: buildModelConfig(primaryModel),
          }),
        1,
        350
      );
    } catch (primaryErr) {
      if (!isTransientError(primaryErr)) throw primaryErr;
      response = await withRetry(
        () =>
          ai.models.generateContent({
            model: fallbackModel,
            contents: prompt,
            config: buildModelConfig(fallbackModel),
          }),
        1,
        400
      );
    }

    sendJson(res, 200, {
      report: buildReportObject(response.text ?? '{}'),
    });
  } catch (err) {
    const { status, message } = extractErrorDetails(err);
    if (wantsStream && res.headersSent) {
      sendSseEvent('error', { status, error: message });
      res.end();
      return;
    }
    sendJson(res, status, { error: message });
  }
}

export async function handleAnalyzeEmployeePerformance(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  let wantsStream =
    getQueryParam(req, 'stream') === '1' ||
    Boolean(
      typeof req.headers.accept === 'string' && req.headers.accept.includes('text/event-stream')
    );

  const sendSseEvent = (event, payload) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const body = await readJsonBody(req);
    if (body.stream) {
      wantsStream = true;
    }

    const analysisMode = body.analysisMode === 'deep' ? 'deep' : 'fast';
    const includeSyncUps = Boolean(body.includeSyncUps);
    const todayIso = new Date().toISOString().slice(0, 10);
    const startDate =
      typeof body.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.startDate)
        ? body.startDate
        : todayIso;
    const endDate =
      typeof body.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.endDate)
        ? body.endDate
        : startDate;

    const employeeName = String(body.employeeName || 'Employee').trim().slice(0, 120) || 'Employee';
    const employeeId = String(body.employeeId || 'EMP').trim().slice(0, 40) || 'EMP';
    const department = String(body.department || '').trim().slice(0, 80);
    const periodLabel =
      typeof body.periodLabel === 'string' && body.periodLabel.trim()
        ? body.periodLabel.trim().slice(0, 120)
        : `${startDate} to ${endDate}`;

    const metrics = body.metrics && typeof body.metrics === 'object' ? body.metrics : {};
    const missingWorklogDates = Array.isArray(metrics.missingWorklogDates)
      ? metrics.missingWorklogDates.map((d) => String(d || '').trim().slice(0, 10)).filter(Boolean).slice(0, 366)
      : [];
    const draftOnlyDates = Array.isArray(metrics.draftOnlyDates)
      ? metrics.draftOnlyDates.map((d) => String(d || '').trim().slice(0, 10)).filter(Boolean).slice(0, 366)
      : [];
    const holidayDatesSkipped = Array.isArray(metrics.holidayDatesSkipped)
      ? metrics.holidayDatesSkipped.map((d) => String(d || '').trim().slice(0, 10)).filter(Boolean).slice(0, 366)
      : [];

    const rawLogs = Array.isArray(body.workLogs) ? body.workLogs : [];
    const cleanLogs = rawLogs
      .map((l) => ({
        date:
          typeof l.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(l.date) ? l.date : startDate,
        categoryName: String(l.categoryName || 'General').trim().slice(0, 80),
        tasks: String(l.tasks || '').replace(/\s+/g, ' ').trim().slice(0, 1200),
        outcome: String(l.outcome || '').replace(/\s+/g, ' ').trim().slice(0, 600),
        status: ALLOWED_STATUSES.includes(l.status) ? l.status : 'Completed',
        plannedMinutes: Math.max(0, Math.round(Number(l.plannedMinutes) || 0)),
        actualMinutes: Math.max(0, Math.round(Number(l.actualMinutes) || 0)),
        startTime: String(l.startTime || '').trim().slice(0, 5),
        endTime: String(l.endTime || '').trim().slice(0, 5),
      }))
      .filter((l) => l.tasks.length > 0 || l.outcome.length > 0)
      .sort((a, b) => (a.date !== b.date ? a.date.localeCompare(b.date) : a.startTime.localeCompare(b.startTime)))
      .slice(0, 400);

    const rawSyncUps = includeSyncUps && Array.isArray(body.syncUps) ? body.syncUps : [];
    const cleanSyncUps = rawSyncUps
      .map((s) => ({
        date:
          typeof s.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.date) ? s.date : startDate,
        session: s.session === 'evening' ? 'Evening' : 'Morning',
        tasksText: String(s.tasksText || '').replace(/\s+/g, ' ').trim().slice(0, 1800),
      }))
      .filter((s) => s.tasksText.length > 0)
      .sort((a, b) => (a.date !== b.date ? a.date.localeCompare(b.date) : a.session.localeCompare(b.session)))
      .slice(0, 200);

    if (cleanLogs.length === 0 && missingWorklogDates.length === 0 && cleanSyncUps.length === 0) {
      sendJson(res, 400, {
        error: `No work logs, sync-ups, or unfilled working dates found for ${employeeName} in ${periodLabel}.`,
      });
      return;
    }

    const fmtMins = (mins) => {
      const m = Math.max(0, Math.round(Number(mins) || 0));
      return `${Math.floor(m / 60)}h ${m % 60}m`;
    };

    const categoryBreakdown = Array.isArray(metrics.categoryBreakdown) ? metrics.categoryBreakdown : [];

    const promptSections = [
      `Employee: ${employeeName} (${employeeId})${department ? ` · Department: ${department}` : ''}`,
      `Date Range: ${startDate} to ${endDate} (${periodLabel})`,
      `Include Daily Sync-Ups: ${includeSyncUps ? 'YES' : 'NO'}`,
      '',
      'Verified Deterministic Worklog Metrics:',
      `- Submitted Work Logs: ${cleanLogs.length}`,
      `- Draft (Unsubmitted) Logs: ${Number(metrics.draftLogsCount) || 0}`,
      `- Active Logged Working Days: ${Number(metrics.activeLoggedDays) || 0} of ${Number(metrics.expectedWorkingDays) || 0} expected working days`,
      `- Completed Tasks: ${Number(metrics.completedCount) || 0} · In Progress: ${Number(metrics.inProgressCount) || 0} · Blocked: ${Number(metrics.blockedCount) || 0} (${Number(metrics.completionRate) || 0}% completion)`,
      `- Total Actual Hours: ${fmtMins(metrics.totalActualMinutes)} · Total Planned Hours: ${fmtMins(metrics.totalPlannedMinutes)} · Break Time: ${fmtMins(metrics.totalBreakMinutes)}`,
      `- Holidays / Weekly Sundays Excluded: ${holidayDatesSkipped.length > 0 ? holidayDatesSkipped.join(', ') : 'None'}`,
      `- Draft-Only Dates (Created but NOT Submitted): ${draftOnlyDates.length > 0 ? draftOnlyDates.join(', ') : 'None'}`,
      `- Unfilled / Missing Working Dates (Worklog NOT filled up to ${endDate}): ${missingWorklogDates.length > 0 ? missingWorklogDates.join(', ') : 'None — all working days filled!'}`,
      '',
      categoryBreakdown.length > 0
        ? [
            'Category Hours Breakdown:',
            ...categoryBreakdown.map(
              (c) =>
                `- ${c.categoryName}: ${c.entryCount} entries · Actual ${fmtMins(c.actualMinutes)} / Planned ${fmtMins(c.plannedMinutes)}`
            ),
            '',
          ].join('\n')
        : '',
      cleanLogs.length > 0
        ? [
            'Submitted Work Log Entries (Chronological):',
            ...cleanLogs.map(
              (l, idx) =>
                `${idx + 1}. [${l.date}${l.startTime && l.endTime ? ` ${l.startTime}-${l.endTime}` : ''}] (${l.categoryName} · ${l.status} · Actual ${fmtMins(l.actualMinutes)} / Planned ${fmtMins(l.plannedMinutes)}) Task: ${l.tasks}${l.outcome ? ` | Outcome: ${l.outcome}` : ''}`
            ),
          ].join('\n')
        : 'Submitted Work Log Entries: NONE submitted in this date range.',
    ];

    if (includeSyncUps) {
      promptSections.push('');
      promptSections.push(
        cleanSyncUps.length > 0
          ? [
              'Employee Daily Sync-Up Updates (Morning & Evening):',
              ...cleanSyncUps.map((s, idx) => `${idx + 1}. [${s.date} · ${s.session}]: ${s.tasksText}`),
            ].join('\n')
          : 'Employee Daily Sync-Up Updates: NONE recorded in this date range.'
      );
    }

    const prompt = promptSections.filter((x) => x !== '').join('\n');

    const systemInstruction =
      'You are an executive operations analyst preparing an individual Employee Performance Report for a Super Admin strictly grounded in the provided Work Logs, verified attendance/missing-date audit, and optional Daily Sync-Ups.\n' +
      'Return valid JSON matching the schema with these fields:\n' +
      '1. "performanceRating": Exactly one of "High Performer", "On Track", "Needs Attention", or "Critical Gap". Factor in both delivered output/outcomes AND worklog compliance (missing/unfilled working days).\n' +
      '2. "executiveSummary": Concise 2-4 sentence summary directly answering what the employee accomplished during this period, time/execution discipline, and worklog compliance through the selected end date.\n' +
      '3. "tasksAndActionsDone": Grouped list (1 to 12 items, or [] if zero logs submitted) detailing what tasks & concrete actions the employee performed, with "categoryName", "taskSummary" (clear title of task area), "actionsTaken" (specific steps/work done grounded in logs), "outcomeDelivered" (results achieved), and "statusSummary" (e.g. "Completed", "2 Completed · 1 In Progress").\n' +
      '4. "keyOutcomes": 1-8 crisp, measurable deliverables or outcomes achieved (or [] if zero logs).\n' +
      '5. "missingDatesNote": Explicit 1-3 sentence compliance statement about unfilled worklog dates up to the selected end date. If missingWorklogDates or draftOnlyDates is non-empty, name the exact dates cleanly; if all working days were filled, confirm 100% worklog compliance.\n' +
      '6. "syncUpAlignmentSummary": If Daily Sync-Ups were included, give a 1-3 sentence comparison between Morning/Evening sync-up commitments and actual Work Log execution (or note zero sync-ups recorded). If Include Daily Sync-Ups is NO, return "".\n' +
      '7. "strengths": 1-5 grounded strengths observed from tasks, outcomes, or consistency.\n' +
      '8. "improvementAreas": 1-5 grounded gaps (e.g., unfilled worklog dates, draft-only logs, vague outcomes, estimation variance, or blocked tasks).\n' +
      '9. "managerFollowUps": 1-5 concrete Super Admin follow-up actions for 1:1 review.\n' +
      'Do not invent tasks, outcomes, hours, or dates not present in the input.';

    const reportSchema = {
      type: Type.OBJECT,
      properties: {
        performanceRating: { type: Type.STRING },
        executiveSummary: { type: Type.STRING },
        tasksAndActionsDone: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              categoryName: { type: Type.STRING },
              taskSummary: { type: Type.STRING },
              actionsTaken: { type: Type.STRING },
              outcomeDelivered: { type: Type.STRING },
              statusSummary: { type: Type.STRING },
            },
            required: [
              'categoryName',
              'taskSummary',
              'actionsTaken',
              'outcomeDelivered',
              'statusSummary',
            ],
          },
        },
        keyOutcomes: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        missingDatesNote: { type: Type.STRING },
        syncUpAlignmentSummary: { type: Type.STRING },
        strengths: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        improvementAreas: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        managerFollowUps: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: [
        'performanceRating',
        'executiveSummary',
        'tasksAndActionsDone',
        'keyOutcomes',
        'missingDatesNote',
        'syncUpAlignmentSummary',
        'strengths',
        'improvementAreas',
        'managerFollowUps',
      ],
    };

    const primaryModel = analysisMode === 'deep' ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';
    const fallbackModel = analysisMode === 'deep' ? 'gemini-3.5-flash-lite' : 'gemini-4-hydrogen';

    const buildModelConfig = (modelName) =>
      modelName === 'gemini-4-hydrogen'
        ? {
            systemInstruction,
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseSchema: reportSchema,
          }
        : {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: reportSchema,
          };

    const buildPerformanceObject = (rawText) => {
      const raw = JSON.parse((rawText || '{}').trim());
      const validRating =
        raw.performanceRating === 'High Performer' ||
        raw.performanceRating === 'Needs Attention' ||
        raw.performanceRating === 'Critical Gap'
          ? raw.performanceRating
          : 'On Track';

      const tasksAndActionsDone = (
        Array.isArray(raw.tasksAndActionsDone) ? raw.tasksAndActionsDone : []
      )
        .slice(0, 60)
        .map((t) => ({
          categoryName: String(t.categoryName || 'General').trim().slice(0, 80),
          taskSummary: String(t.taskSummary || '').trim().slice(0, 500),
          actionsTaken: String(t.actionsTaken || '').trim().slice(0, 800),
          outcomeDelivered: String(t.outcomeDelivered || '').trim().slice(0, 600),
          statusSummary: String(t.statusSummary || 'Completed').trim().slice(0, 80),
        }))
        .filter((t) => t.taskSummary || t.actionsTaken);

      const clampArray = (arr, maxItems = 30, maxLen = 400) =>
        (Array.isArray(arr) ? arr : [])
          .map((item) => String(item || '').trim().slice(0, maxLen))
          .filter(Boolean)
          .slice(0, maxItems);

      return {
        performanceRating: validRating,
        executiveSummary: String(raw.executiveSummary || '').trim().slice(0, 6000),
        tasksAndActionsDone,
        keyOutcomes: clampArray(raw.keyOutcomes, 40, 400),
        missingDatesNote: String(raw.missingDatesNote || '').trim().slice(0, 2000),
        syncUpAlignmentSummary: includeSyncUps
          ? String(raw.syncUpAlignmentSummary || '').trim().slice(0, 3000)
          : '',
        strengths: clampArray(raw.strengths, 30, 400),
        improvementAreas: clampArray(raw.improvementAreas, 30, 400),
        managerFollowUps: clampArray(raw.managerFollowUps, 30, 400),
        generatedAt: new Date().toISOString(),
      };
    };

    const ai = getGeminiClient();

    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      if (typeof res.flushHeaders === 'function') {
        res.flushHeaders();
      }

      sendSseEvent('status', {
        stage: 'connecting',
        model: primaryModel,
        logCount: cleanLogs.length,
        missingDaysCount: missingWorklogDates.length,
      });

      const streamModel = async (modelName) => {
        let fullText = '';
        let lastEmitChars = 0;
        const streamResp = await ai.models.generateContentStream({
          model: modelName,
          contents: prompt,
          config: buildModelConfig(modelName),
        });
        for await (const chunk of streamResp) {
          const delta = chunk.text || '';
          if (delta) {
            fullText += delta;
            if (fullText.length - lastEmitChars >= 80) {
              lastEmitChars = fullText.length;
              sendSseEvent('progress', {
                stage: 'streaming',
                chars: fullText.length,
                model: modelName,
              });
            }
          }
        }
        return fullText;
      };

      let rawText = '';
      try {
        rawText = await streamModel(primaryModel);
      } catch (primaryErr) {
        if (!isTransientError(primaryErr)) throw primaryErr;
        sendSseEvent('status', {
          stage: 'fallback',
          model: fallbackModel,
          logCount: cleanLogs.length,
          missingDaysCount: missingWorklogDates.length,
        });
        rawText = await streamModel(fallbackModel);
      }

      const report = buildPerformanceObject(rawText);
      sendSseEvent('complete', { report });
      res.end();
      return;
    }

    let response;
    try {
      response = await withRetry(
        () =>
          ai.models.generateContent({
            model: primaryModel,
            contents: prompt,
            config: buildModelConfig(primaryModel),
          }),
        1,
        350
      );
    } catch (primaryErr) {
      if (!isTransientError(primaryErr)) throw primaryErr;
      response = await withRetry(
        () =>
          ai.models.generateContent({
            model: fallbackModel,
            contents: prompt,
            config: buildModelConfig(fallbackModel),
          }),
        1,
        400
      );
    }

    sendJson(res, 200, {
      report: buildPerformanceObject(response.text ?? '{}'),
    });
  } catch (err) {
    const { status, message } = extractErrorDetails(err);
    if (wantsStream && res.headersSent) {
      sendSseEvent('error', { status, error: message });
      res.end();
      return;
    }
    sendJson(res, status, { error: message });
  }
}
