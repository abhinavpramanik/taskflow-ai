import { ParsedVoiceEntry, TASK_STATUSES, TaskStatus } from '../types';

export interface HistoricalWorkLogHint {
  tasks: string;
  outcome: string;
  customOutcome?: string;
  categoryName?: string;
  plannedMinutes?: number;
}

export interface VoiceParseContext {
  selectedCategory?: string;
  categories?: string[];
  taskPresets?: Array<{
    text: string;
    categoryName?: string;
    plannedMinutes?: number;
  }>;
  outcomePresets?: Array<{
    text: string;
    categoryName?: string;
  }>;
  recentLogs?: HistoricalWorkLogHint[];
}

export interface VoiceParseResult {
  transcript: string;
  entries: ParsedVoiceEntry[];
}

const STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'been',
  'by',
  'did',
  'do',
  'for',
  'from',
  'had',
  'has',
  'have',
  'i',
  'in',
  'into',
  'is',
  'it',
  'my',
  'of',
  'on',
  'or',
  'our',
  'some',
  'that',
  'the',
  'their',
  'then',
  'this',
  'to',
  'today',
  'was',
  'we',
  'were',
  'with',
  'worked',
  'working',
]);

const HOUR_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
};

const NUMBER_WORDS: Record<string, number> = {
  ...HOUR_WORDS,
  'twenty one': 21,
  'twenty-one': 21,
  'twenty two': 22,
  'twenty-two': 22,
  'twenty three': 23,
  'twenty-three': 23,
  'twenty four': 24,
  'twenty-four': 24,
  'twenty five': 25,
  'twenty-five': 25,
  thirty: 30,
  'thirty five': 35,
  'thirty-five': 35,
  forty: 40,
  'forty five': 45,
  'forty-five': 45,
  fifty: 50,
  'fifty five': 55,
  'fifty-five': 55,
  sixty: 60,
  ninety: 90,
};

function wordToNumber(token: string): number | null {
  const clean = token.trim().toLowerCase();
  if (/^\d+$/.test(clean)) return Number(clean);
  if (clean in NUMBER_WORDS) return NUMBER_WORDS[clean];
  return null;
}

/**
 * Normalizes spoken time & duration artifacts into consistent digits while
 * preserving the original readable wording elsewhere.
 */
function normalizeSpokenForParsing(raw: string): string {
  let text = raw
    .replace(/\u2013|\u2014/g, '-')
    .replace(/(\b|\d)(a|p)\s*\.\s*m\.?(?=$|[\s,;:\-–/)]|\b)/gi, (_, prefix, mer) => `${prefix}${mer.toLowerCase()}m`)
    .replace(/(\b\d{1,2}(?:[:.]\d{2})?)\s*(am|pm)\.(?=$|[\s,;:\-–/)])/gi, '$1 $2')
    .replace(/\bnoon\b/gi, '12:00 pm')
    .replace(/\bmidnight\b/gi, '00:00');

  // Spoken relative clock expressions: "half past nine", "quarter past ten", "quarter to eleven"
  const hourWordPattern =
    '(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\d{1,2})';
  text = text.replace(
    new RegExp(`\\bhalf\\s+past\\s+${hourWordPattern}\\b`, 'gi'),
    (_, h) => {
      const hr = wordToNumber(h);
      return hr !== null ? `${hr}:30` : _;
    }
  );
  text = text.replace(
    new RegExp(`\\bquarter\\s+past\\s+${hourWordPattern}\\b`, 'gi'),
    (_, h) => {
      const hr = wordToNumber(h);
      return hr !== null ? `${hr}:15` : _;
    }
  );
  text = text.replace(
    new RegExp(`\\bquarter\\s+to\\s+${hourWordPattern}\\b`, 'gi'),
    (_, h) => {
      const hr = wordToNumber(h);
      if (hr === null) return _;
      const prev = hr <= 1 ? 12 : hr - 1;
      return `${prev}:45`;
    }
  );

  // "nine thirty", "ten fifteen", "eleven forty five", "nine o'clock"
  const minuteWordPattern =
    '(fifteen|thirty|forty[-\\s]five|twenty(?:[-\\s]five)?|ten|oh\\s*five|o\\s*five|forty|fifty)';
  text = text.replace(
    new RegExp(`\\b${hourWordPattern}\\s+${minuteWordPattern}\\b`, 'gi'),
    (_, h, m) => {
      const hr = wordToNumber(h);
      const minClean = m.toLowerCase().replace(/^(?:oh|o)\s+/, '');
      const min = wordToNumber(minClean);
      if (hr !== null && hr >= 1 && hr <= 12 && min !== null && min >= 0 && min < 60) {
        return `${hr}:${String(min).padStart(2, '0')}`;
      }
      return _;
    }
  );

  text = text.replace(
    new RegExp(`\\b${hourWordPattern}\\s+o['’]?clock\\b`, 'gi'),
    (_, h) => {
      const hr = wordToNumber(h);
      return hr !== null ? `${hr}:00` : _;
    }
  );

  // Spoken standalone hour inside explicit time connectors: "from nine to eleven", "from two to four pm"
  text = text.replace(
    new RegExp(
      `\\b(from|at|between|to|till|until)\\s+${hourWordPattern}(?=\\s*(?:am|pm|to|till|until|and|-|\\b)|$)`,
      'gi'
    ),
    (full, prep, h) => {
      const hr = wordToNumber(h);
      return hr !== null ? `${prep} ${hr}` : full;
    }
  );

  // Spoken durations / break numbers: "fifteen min break", "one and a half hours", "half an hour"
  text = text
    .replace(/\bone\s+and\s+a\s+half\s+hours?\b/gi, '1.5 hours')
    .replace(/\ban?\s+hour\s+and\s+a\s+half\b/gi, '1.5 hours')
    .replace(/\bhalf\s+(?:an\s+)?hour\b/gi, '30 minutes')
    .replace(/\ban?\s+hour\b/gi, '1 hour');

  const numWordPattern =
    '(twenty[-\\s]five|thirty[-\\s]five|forty[-\\s]five|fifty[-\\s]five|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|ninety)';
  text = text.replace(
    new RegExp(
      `\\b${numWordPattern}\\s+(hours?|hrs?|hr|minutes?|mins?|min|m)\\b`,
      'gi'
    ),
    (full, w, unit) => {
      const n = wordToNumber(w);
      return n !== null ? `${n} ${unit}` : full;
    }
  );

  // Speech-to-text "from 9 30 to 11", "from 9.30 to 11.15", or compact "0930am" inside time phrases
  text = text
    .replace(
      /\b(0?\d|1[0-2])([0-5]\d)\s*(am|pm)\b/gi,
      (_, h, m, mer) => `${Number(h)}:${m} ${mer.toLowerCase()}`
    )
    .replace(
      /\b(\d{1,2})[.\s](\d{2})\s*(am|pm)?(?=\s*(?:to|till|until|-|\b|[.,;]))/gi,
      (full, h, m, mer) => {
        const hr = Number(h);
        const min = Number(m);
        if (hr >= 0 && hr <= 23 && min >= 0 && min <= 59) {
          return `${hr}:${m}${mer ? ` ${mer}` : ''}`;
        }
        return full;
      }
    )
    .replace(/(\b\d{1,2}(?::\d{2})?)\s*(am|pm)\.(?=$|[\s,;:\-–/)])/gi, '$1 $2');

  return text;
}

interface ParsedTimeToken {
  hour: number;
  minute: number;
  meridiem: 'am' | 'pm' | null;
}

function parseTimeToken(raw: string): ParsedTimeToken | null {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(raw.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = m[2] !== undefined ? Number(m[2]) : 0;
  const meridiem = m[3] ? (m[3].toLowerCase() as 'am' | 'pm') : null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  if (meridiem && (hour < 1 || hour > 12)) return null;
  return { hour, minute, meridiem };
}

function to24hMinutes(hour: number, minute: number, meridiem: 'am' | 'pm'): number {
  let h24 = hour;
  if (meridiem === 'am') {
    if (h24 === 12) h24 = 0;
  } else {
    if (h24 < 12) h24 += 12;
  }
  return h24 * 60 + minute;
}

function inferWorkdayMeridiem(hour: number): 'am' | 'pm' {
  if (hour === 12) return 'pm';
  if (hour >= 1 && hour <= 7) return 'pm';
  if (hour >= 8 && hour <= 11) return 'am';
  return 'am';
}

function formatHHmm(totalMinutes: number): string {
  const safe = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function resolveTimePair(startRaw: string, endRaw: string): {
  startTime: string;
  endTime: string;
  grossMinutes: number;
} | null {
  const s = parseTimeToken(startRaw);
  const e = parseTimeToken(endRaw);
  if (!s || !e) return null;

  let startMin: number;
  let endMin: number;

  const startIs24 = s.hour >= 13 || s.hour === 0;
  const endIs24 = e.hour >= 13 || e.hour === 0;

  if (startIs24 || endIs24) {
    startMin = startIs24
      ? s.hour * 60 + s.minute
      : to24hMinutes(s.hour, s.minute, s.meridiem ?? inferWorkdayMeridiem(s.hour));
    endMin = endIs24
      ? e.hour * 60 + e.minute
      : to24hMinutes(e.hour, e.minute, e.meridiem ?? inferWorkdayMeridiem(e.hour));
  } else if (s.meridiem && e.meridiem) {
    startMin = to24hMinutes(s.hour, s.minute, s.meridiem);
    endMin = to24hMinutes(e.hour, e.minute, e.meridiem);
  } else if (e.meridiem && !s.meridiem) {
    endMin = to24hMinutes(e.hour, e.minute, e.meridiem);
    const sameMer = to24hMinutes(s.hour, s.minute, e.meridiem);
    const oppMer = to24hMinutes(s.hour, s.minute, e.meridiem === 'am' ? 'pm' : 'am');
    if (sameMer < endMin && endMin - sameMer <= 12 * 60) {
      startMin = sameMer;
    } else if (oppMer < endMin && endMin - oppMer <= 12 * 60) {
      startMin = oppMer;
    } else {
      startMin = to24hMinutes(s.hour, s.minute, inferWorkdayMeridiem(s.hour));
    }
  } else if (s.meridiem && !e.meridiem) {
    startMin = to24hMinutes(s.hour, s.minute, s.meridiem);
    const sameMer = to24hMinutes(e.hour, e.minute, s.meridiem);
    const oppMer = to24hMinutes(e.hour, e.minute, s.meridiem === 'am' ? 'pm' : 'am');
    if (sameMer > startMin && sameMer - startMin <= 12 * 60) {
      endMin = sameMer;
    } else if (oppMer > startMin && oppMer - startMin <= 12 * 60) {
      endMin = oppMer;
    } else {
      endMin = to24hMinutes(e.hour, e.minute, inferWorkdayMeridiem(e.hour));
    }
  } else {
    // Neither has AM/PM: apply workday heuristic (8-11 AM, 12 PM, 1-7 PM)
    startMin = to24hMinutes(s.hour, s.minute, inferWorkdayMeridiem(s.hour));
    endMin = to24hMinutes(e.hour, e.minute, inferWorkdayMeridiem(e.hour));
    if (endMin <= startMin && endMin + 12 * 60 < 24 * 60 && e.hour >= 8 && e.hour <= 11) {
      endMin += 12 * 60;
    } else if (endMin <= startMin && startMin - 12 * 60 >= 0 && s.hour >= 1 && s.hour <= 7) {
      // e.g. "from 7 to 9" -> 07:00 to 09:00 or 19:00 to 21:00; shift end +12h first if sensible
      if (endMin + 12 * 60 <= 23 * 60 + 59) {
        endMin += 12 * 60;
      }
    }
  }

  let gross = endMin - startMin;
  if (gross <= 0) gross += 1440;
  if (gross <= 0 || gross > 1440) return null;

  return {
    startTime: formatHHmm(startMin),
    endTime: formatHHmm(endMin),
    grossMinutes: gross,
  };
}

const TIME_TOKEN_RE_STR = '(?:\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)?)';
const NO_RANGE_PREFIX =
  '(?<!\\b(?:step|steps|part|parts|page|pages|chapter|chapters|slide|slides|item|items|bug|bugs|ticket|tickets|issue|issues|pr|prs|version|ver|v|day|days|week|weeks|module|unit|level|phase|batch|slot|entry)\\s+)';

const TIME_RANGE_PATTERNS: RegExp[] = [
  new RegExp(
    `\\bfrom\\s+(${TIME_TOKEN_RE_STR})\\s+(?:to|till|until|-)\\s+(${TIME_TOKEN_RE_STR})(?=\\s|\\b|[.,;]|$)`,
    'i'
  ),
  new RegExp(
    `\\bbetween\\s+(${TIME_TOKEN_RE_STR})\\s+and\\s+(${TIME_TOKEN_RE_STR})(?=\\s|\\b|[.,;]|$)`,
    'i'
  ),
  new RegExp(
    `\\bstart(?:\\s+time)?[:\\s]+(${TIME_TOKEN_RE_STR})[,;\\s]+end(?:\\s+time)?[:\\s]+(${TIME_TOKEN_RE_STR})(?=\\s|\\b|[.,;]|$)`,
    'i'
  ),
  new RegExp(
    `${NO_RANGE_PREFIX}\\b(${TIME_TOKEN_RE_STR})\\s*(?:to|till|until|-)\\s*(${TIME_TOKEN_RE_STR})(?=\\s|\\b|[.,;]|$)`,
    'i'
  ),
];

function extractTimeRange(segment: string): {
  startTime: string;
  endTime: string;
  grossMinutes: number;
  cleaned: string;
} {
  for (const pattern of TIME_RANGE_PATTERNS) {
    const match = pattern.exec(segment);
    if (!match) continue;

    const rawStart = match[1];
    const rawEnd = match[2];

    // If neither side has ':' nor 'am/pm' AND pattern wasn't "from/between", require reasonable work hours
    const isExplicitConnector = /^\s*(?:from|between|start)/i.test(match[0]);
    const hasFormatting = /[:]|am|pm/i.test(rawStart) || /[:]|am|pm/i.test(rawEnd);
    if (!isExplicitConnector && !hasFormatting) {
      const sNum = Number(rawStart);
      const eNum = Number(rawEnd);
      if (sNum > 23 || eNum > 23 || (sNum === 0 && eNum === 0)) continue;
    }

    const resolved = resolveTimePair(rawStart, rawEnd);
    if (!resolved) continue;

    const before = segment.slice(0, match.index);
    const after = segment.slice(match.index + match[0].length);
    const cleaned = `${before} ${after}`.replace(/\s+/g, ' ').trim();
    return {
      ...resolved,
      cleaned,
    };
  }

  return {
    startTime: '',
    endTime: '',
    grossMinutes: 0,
    cleaned: segment,
  };
}

function parseDurationExpressionToMinutes(expr: string): number {
  let total = 0;
  let matched = false;
  const hourRe = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|hr|h)\b/gi;
  let hm: RegExpExecArray | null;
  while ((hm = hourRe.exec(expr)) !== null) {
    total += Math.round(Number(hm[1]) * 60);
    matched = true;
  }
  const minRe = /(\d+)\s*(?:minutes?|mins?|min|m)\b/gi;
  let mm: RegExpExecArray | null;
  while ((mm = minRe.exec(expr)) !== null) {
    total += Number(mm[1]);
    matched = true;
  }
  return matched ? total : 0;
}

function extractBreakMinutes(segment: string): {
  breakMinutes: number;
  cleaned: string;
} {
  const breakPatterns: RegExp[] = [
    /(?:with\s+(?:a\s+)?|took\s+(?:a\s+)?|had\s+(?:a\s+)?|including\s+(?:a\s+)?)?(\d+(?:\.\d+)?\s*(?:hours?|hrs?|hr|h)(?:\s*(?:and\s*)?\d+\s*(?:minutes?|mins?|min|m))?|\d+\s*(?:minutes?|mins?|min|m))\s+(?:lunch\s+|tea\s+|coffee\s+|short\s+)?break\b/i,
    /\b(?:lunch\s+|tea\s+|coffee\s+|short\s+)?break(?:\s+(?:of|for|was|is|:))?\s+(\d+(?:\.\d+)?\s*(?:hours?|hrs?|hr|h)(?:\s*(?:and\s*)?\d+\s*(?:minutes?|mins?|min|m))?|\d+\s*(?:minutes?|mins?|min|m))\b/i,
  ];

  let breakMinutes = 0;
  let cleaned = segment;

  for (const re of breakPatterns) {
    const match = re.exec(cleaned);
    if (match) {
      const mins = parseDurationExpressionToMinutes(match[1]);
      if (mins > 0) {
        breakMinutes = Math.max(0, Math.min(720, Math.round(mins)));
        cleaned = `${cleaned.slice(0, match.index)} ${cleaned.slice(match.index + match[0].length)}`
          .replace(/\s+/g, ' ')
          .trim();
        break;
      }
    }
  }

  return { breakMinutes, cleaned };
}

function extractExplicitPlannedMinutes(segment: string): {
  plannedMinutes: number | null;
  cleaned: string;
} {
  const plannedPatterns: RegExp[] = [
    /\bplanned(?:\s+time)?(?:\s+(?:for|of|was|is|:))?\s+(\d+(?:\.\d+)?\s*(?:hours?|hrs?|hr|h)(?:\s*(?:and\s*)?\d+\s*(?:minutes?|mins?|min|m))?|\d+\s*(?:minutes?|mins?|min|m))\b/i,
    /\b(?:for|spent|took)\s+(\d+(?:\.\d+)?\s*(?:hours?|hrs?|hr|h)(?:\s*(?:and\s*)?\d+\s*(?:minutes?|mins?|min|m))?|\d+\s*(?:minutes?|mins?|min|m))\b/i,
  ];

  for (const re of plannedPatterns) {
    const match = re.exec(segment);
    if (match) {
      const mins = parseDurationExpressionToMinutes(match[1]);
      if (mins > 0 && mins <= 1440) {
        const cleaned = `${segment.slice(0, match.index)} ${segment.slice(match.index + match[0].length)}`
          .replace(/\s+/g, ' ')
          .trim();
        return { plannedMinutes: mins, cleaned };
      }
    }
  }

  return { plannedMinutes: null, cleaned: segment };
}

function extractStatus(segment: string): {
  status: TaskStatus;
  cleaned: string;
} {
  let cleaned = segment;

  // Explicit guided status marker: "Status: In Progress" or "status is blocked"
  const explicitMatch = /\bstatus\s*(?::|is|was)?\s*(not started|in progress|completed|blocked|on hold)\b/i.exec(
    cleaned
  );
  if (explicitMatch) {
    const raw = explicitMatch[1].toLowerCase();
    const matchedStatus =
      TASK_STATUSES.find((s) => s.toLowerCase() === raw) || 'Completed';
    cleaned = `${cleaned.slice(0, explicitMatch.index)} ${cleaned.slice(
      explicitMatch.index + explicitMatch[0].length
    )}`
      .replace(/\s+/g, ' ')
      .trim();
    return { status: matchedStatus, cleaned };
  }

  const lower = cleaned.toLowerCase();
  let detected: TaskStatus = 'Completed';

  if (/\b(blocked|stuck|waiting on|waiting for|blocker|dependency)\b/.test(lower)) {
    detected = 'Blocked';
  } else if (/\b(on hold|paused|deferred|postponed)\b/.test(lower)) {
    detected = 'On Hold';
  } else if (
    /\b(in progress|working on|ongoing|partially done|still working|continuing)\b/.test(lower)
  ) {
    detected = 'In Progress';
  } else if (
    /\b(not started|to do|todo|yet to start|haven't started|havent started|pending)\b/.test(lower)
  ) {
    detected = 'Not Started';
  } else if (/\b(completed|finished|done|wrapped up|shipped)\b/.test(lower)) {
    detected = 'Completed';
  }

  // Strip trailing status boilerplate like ", it is completed" / ", status completed"
  cleaned = cleaned
    .replace(/[,.;\s]+(?:it\s+(?:is|was)\s+)?(?:completed|finished|done)\s*$/i, '')
    .trim();

  return { status: detected, cleaned };
}

const NON_GOAL_TO_PREV_WORDS = new Set([
  'want',
  'wants',
  'wanted',
  'need',
  'needs',
  'needed',
  'try',
  'tries',
  'tried',
  'start',
  'starts',
  'started',
  'begin',
  'begins',
  'began',
  'continue',
  'continues',
  'continued',
  'learn',
  'learns',
  'learned',
  'how',
  'able',
  'unable',
  'used',
  'going',
  'have',
  'has',
  'had',
  'got',
  'get',
  'plan',
  'plans',
  'planned',
  'hope',
  'hopes',
  'hoped',
  'decide',
  'decides',
  'decided',
  'agree',
  'agreed',
  'expect',
  'expected',
  'seem',
  'seemed',
  'forgot',
  'forget',
  'remember',
  'remembered',
  'asked',
  'told',
  'ready',
  'about',
  'due',
  'up',
  'back',
  'close',
  'related',
  'prior',
  'next',
  'assigned',
  'supposed',
]);

const GENERIC_FOR_NOUNS = new Set([
  'me',
  'us',
  'him',
  'her',
  'them',
  'it',
  'now',
  'today',
  'tomorrow',
  'yesterday',
  'awhile',
  'long',
  'free',
  'sure',
  'good',
  'example',
]);

function extractOutcomeClause(segment: string): {
  taskText: string;
  explicitOutcome: string;
} {
  // 1. Guided marker with colon (stop before any trailing guided marker if present)
  const colonMarker = /\b(?:outcome|result)\s*:\s*([^;\n]+?)(?=(?:\s+\b(?:task|status|break|start|end)\s*:|$))/i.exec(
    segment
  );
  if (colonMarker) {
    const taskPart = `${segment.slice(0, colonMarker.index)} ${segment.slice(
      colonMarker.index + colonMarker[0].length
    )}`.trim();
    const outPart = colonMarker[1].trim();
    return { taskText: taskPart, explicitOutcome: outPart };
  }

  // 2. Spoken explicit outcome / result / consequence connectors
  const explicitPatterns: RegExp[] = [
    /(?:[,.;]|\s)+\b(?:with\s+(?:the\s+)?outcome|outcome\s+(?:is|was)|the\s+outcome\s+(?:is|was)|outcome)\s+(.+)$/i,
    /(?:[,.;]|\s)+\b(?:with\s+(?:the\s+)?result|result\s+(?:is|was)|resulting\s+in|which\s+resulted\s+in|ended\s+up|result)\s+(.+)$/i,
    /(?:[,.;]|\s)+\b(?:so\s+that|so\s+now|in\s+order\s+to|to\s+achieve|which\s+helped(?:\s+us|\s+me)?)\s+(.+)$/i,
  ];

  for (const re of explicitPatterns) {
    const m = re.exec(segment);
    if (m && m[1].trim().length >= 3) {
      const taskPart = segment.slice(0, m.index).trim();
      const outPart = m[1].trim();
      if (taskPart.length >= 3) {
        return { taskText: taskPart, explicitOutcome: outPart };
      }
    }
  }

  // 3. Approach 1: Natural infinitive purpose clause ("... to know their availability", "... to verify login")
  const toPurposeRe = /\s+\bto\s+([a-z]{2,}\b(?:\s+[^,.;]+)?)$/i;
  const toMatch = toPurposeRe.exec(segment);
  if (toMatch) {
    const beforeTo = segment.slice(0, toMatch.index).trim();
    const afterTo = toMatch[1].trim();
    const prevWordMatch = /([a-zA-Z]+)\s*$/.exec(beforeTo);
    const prevWord = prevWordMatch ? prevWordMatch[1].toLowerCase() : '';
    const beforeWords = tokenizeMeaningful(beforeTo);
    const afterWords = afterTo.split(/\s+/).filter(Boolean);

    if (
      beforeWords.length >= 2 &&
      afterWords.length >= 2 &&
      !NON_GOAL_TO_PREV_WORDS.has(prevWord)
    ) {
      return {
        taskText: beforeTo,
        explicitOutcome: `To ${afterTo}`,
      };
    }
  }

  // 4. Approach 1: Deliverable/event "for <deliverable>" (e.g., "prepared slides for the online demo")
  const forPurposeRe = /\s+\bfor\s+((?:the\s+|our\s+|my\s+|a\s+|an\s+)?[a-z0-9][^,.;]+)$/i;
  const forMatch = forPurposeRe.exec(segment);
  if (forMatch) {
    const beforeFor = segment.slice(0, forMatch.index).trim();
    const target = forMatch[1].trim();
    const targetTokens = target.toLowerCase().split(/\s+/).filter(Boolean);
    const firstNonArticle = targetTokens.find((t) => !['the', 'our', 'my', 'a', 'an'].includes(t)) || '';
    const beforeWords = tokenizeMeaningful(beforeFor);

    if (
      beforeWords.length >= 2 &&
      targetTokens.length >= 2 &&
      !GENERIC_FOR_NOUNS.has(firstNonArticle) &&
      !/^\d+$/.test(firstNonArticle)
    ) {
      return {
        taskText: beforeFor,
        explicitOutcome: `Ready for ${target}`,
      };
    }
  }

  return { taskText: segment, explicitOutcome: '' };
}

function cleanTaskDescription(raw: string): string {
  let text = raw
    // Guided Task / To-do markers
    .replace(/^\s*(?:task|tasks|to\s*do|todo)\s*:\s*/i, '')
    .replace(/^\s*(?:entry|log)\s*\d+\s*:\s*/i, '')
    // Leading connectors
    .replace(/^\s*(?:and\s+then|then|after\s+that|next|followed\s+by|also|and)\b[,:\s]*/i, '')
    // Leading punctuation/connectors left behind after removing time ranges
    .replace(/^\s*[,;.:\-–]+\s*/, '')
    // Leading first-person pronouns / filler phrases
    .replace(
      /^\s*(?:today\s+)?(?:i\s+have\s+|i\s+had\s+|i\s+was\s+|i\s+am\s+|i\s+did\s+|i\s+|we\s+have\s+|we\s+were\s+|we\s+)/i,
      ''
    )
    .replace(/^\s*(?:worked\s+on\s+the\s+task\s+of\s+|worked\s+on\s+)/i, 'Worked on ')
    .replace(/[,;.:\-–\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function cleanOutcomeDescription(raw: string): string {
  const cleaned = raw
    .replace(/^\s*(?:outcome|result)\s*:\s*/i, '')
    .replace(/^\s*[,;.:\-–]+\s*/, '')
    .replace(/[,;.:\-–\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function tokenizeMeaningful(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

function scoreTokenOverlap(queryText: string, presetText: string): {
  jaccard: number;
  presetCoverage: number;
  matchedCount: number;
} {
  const qTokens = new Set(tokenizeMeaningful(queryText));
  const pTokens = new Set(tokenizeMeaningful(presetText));
  if (qTokens.size === 0 || pTokens.size === 0) {
    return { jaccard: 0, presetCoverage: 0, matchedCount: 0 };
  }

  let matchedCount = 0;
  for (const pt of pTokens) {
    if (qTokens.has(pt)) {
      matchedCount++;
    } else {
      // Lightweight prefix/stem match (e.g., "slide"/"slides", "practice"/"practiced")
      for (const qt of qTokens) {
        if (
          qt.length >= 4 &&
          pt.length >= 4 &&
          (qt.startsWith(pt.slice(0, 4)) || pt.startsWith(qt.slice(0, 4)))
        ) {
          matchedCount += 0.85;
          break;
        }
      }
    }
  }

  const union = qTokens.size + pTokens.size - matchedCount;
  const jaccard = union > 0 ? matchedCount / union : 0;
  const presetCoverage = matchedCount / pTokens.size;
  return { jaccard, presetCoverage, matchedCount };
}

function findBestPresetMatch<
  T extends { text: string; categoryName?: string }
>(
  queryText: string,
  presets: T[],
  selectedCategory?: string
): T | null {
  if (!queryText.trim() || presets.length === 0) return null;
  const normCat = (selectedCategory || '').trim().toLowerCase();

  let best: T | null = null;
  let bestScore = 0;

  for (const preset of presets) {
    if (!preset || typeof preset.text !== 'string' || !preset.text.trim()) continue;
    const { jaccard, presetCoverage, matchedCount } = scoreTokenOverlap(queryText, preset.text);
    const sameCategory =
      normCat &&
      preset.categoryName &&
      preset.categoryName.trim().toLowerCase() === normCat;

    // Require meaningful overlap so unrelated tasks are not overwritten
    const qualifies =
      jaccard >= 0.45 ||
      (matchedCount >= 2 && presetCoverage >= 0.65 && jaccard >= 0.35);

    if (!qualifies) continue;

    const score = jaccard * 0.7 + presetCoverage * 0.3 + (sameCategory ? 0.08 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = preset;
    }
  }

  return best;
}

function lowercaseInitialIfNotAcronym(text: string): string {
  const firstWord = text.split(/\s+/)[0] || '';
  if (/^[A-Z]{2,}[a-z0-9]*$/.test(firstWord)) {
    return text;
  }
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function capitalizeInitial(text: string): string {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function stripLeadingPreposition(text: string, preps = ['on', 'with', 'for', 'about', 'at', 'through']): string {
  const re = new RegExp(`^(?:${preps.join('|')})\\s+(.+)$`, 'i');
  const m = re.exec(text.trim());
  return m ? m[1].trim() : text.trim();
}

/**
 * Approach 2: Action-Verb -> Result transformation so outcomes describe
 * tangible deliverables/results instead of echoing "Completed: <task>".
 */
function deriveOutcomeFromTask(tasks: string, status: TaskStatus): string {
  const clean = tasks.trim().replace(/[.]+$/, '');
  if (!clean) return '';

  const verbMatch = /^([a-zA-Z]+(?:\s+up)?)\s+(.+)$/i.exec(clean);
  const verb = verbMatch ? verbMatch[1].toLowerCase() : '';
  const objRaw = verbMatch ? verbMatch[2].trim() : clean;
  const objNoOn = stripLeadingPreposition(objRaw, ['on']);
  const objLower = lowercaseInitialIfNotAcronym(objRaw);
  const objNoOnLower = lowercaseInitialIfNotAcronym(objNoOn);
  const objCap = capitalizeInitial(objRaw);

  if (status === 'Blocked') {
    return verbMatch
      ? `Blocked while handling ${objNoOnLower}; awaiting dependency resolution`
      : `Blocked on ${lowercaseInitialIfNotAcronym(clean)}; awaiting resolution`;
  }
  if (status === 'On Hold') {
    return verbMatch
      ? `Paused work on ${objNoOnLower} pending next priority`
      : `Placed ${lowercaseInitialIfNotAcronym(clean)} on hold`;
  }
  if (status === 'In Progress') {
    return verbMatch
      ? `Made progress on ${objNoOnLower}; remaining work in progress`
      : `Progressed on ${lowercaseInitialIfNotAcronym(clean)}; continuing next`;
  }
  if (status === 'Not Started') {
    return verbMatch
      ? `Scoped and queued ${objNoOnLower} for upcoming execution`
      : `Planned and queued ${lowercaseInitialIfNotAcronym(clean)}`;
  }

  // Completed status: verb-specific deliverable outcomes
  if (/^(try|tried|attempt|attempted)$/.test(verb)) {
    return `Attempted ${objLower} and documented next steps`;
  }
  if (/^(work|worked|focus|focused)$/.test(verb)) {
    return `Completed planned work on ${objNoOnLower}`;
  }
  if (/^(review|reviewed|check|checked|audit|audited|inspect|inspected)$/.test(verb)) {
    return `Completed review and validated ${objNoOnLower}`;
  }
  if (/^(fix|fixed|debug|debugged|resolve|resolved|patch|patched|solve|solved)$/.test(verb)) {
    return `Resolved ${objNoOnLower} and verified behavior`;
  }
  if (/^(build|built|create|created|implement|implemented|develop|developed|add|added|code|coded)$/.test(verb)) {
    return `${objCap} implemented and ready for review`;
  }
  if (/^(update|updated|refactor|refactored|optimize|optimized|improve|improved|enhance|enhanced)$/.test(verb)) {
    return `Updated ${objNoOnLower} and verified changes`;
  }
  if (/^(prepare|prepared|draft|drafted|write|wrote|document|documented|design|designed)$/.test(verb)) {
    return `${objCap} drafted and ready for delivery`;
  }
  if (/^(practice|practiced|study|studied|learn|learned|explore|explored|research|researched)$/.test(verb)) {
    return `Completed hands-on practice on ${objNoOnLower}`;
  }
  if (/^(test|tested|verify|verified|validate|validated|qa)$/.test(verb)) {
    return `Verified ${objNoOnLower} with expected results`;
  }
  if (/^(deploy|deployed|release|released|publish|published|migrate|migrated|ship|shipped)$/.test(verb)) {
    return `Successfully deployed ${objNoOnLower}`;
  }
  if (/^(interact|interacted)$/.test(verb)) {
    const target = stripLeadingPreposition(objRaw, ['with']);
    return `Completed interaction with ${lowercaseInitialIfNotAcronym(target)} and aligned on next steps`;
  }
  if (/^(meet|met|call|called)$/.test(verb)) {
    const target = stripLeadingPreposition(objRaw, ['with']);
    return `Completed discussion with ${lowercaseInitialIfNotAcronym(target)} and aligned on next steps`;
  }
  if (/^(attend|attended|conduct|conducted|host|hosted|facilitate|facilitated)$/.test(verb)) {
    return `Completed ${objLower} and aligned on next steps`;
  }
  if (/^(configure|configured|set up|setup|install|installed)$/.test(verb)) {
    return `${objCap} configured and ready for use`;
  }
  if (/^(analyze|analyzed|investigate|investigated)$/.test(verb)) {
    return `Completed analysis of ${objNoOnLower} with clear findings`;
  }
  if (/^(organize|organized|schedule|scheduled|coordinate|coordinated|plan|planned)$/.test(verb)) {
    return `Finalized plan and schedule for ${objNoOnLower}`;
  }

  return `Delivered outcome for ${lowercaseInitialIfNotAcronym(clean)}`;
}

function findBestHistoryMatch(
  queryText: string,
  recentLogs: HistoricalWorkLogHint[],
  selectedCategory?: string
): { outcome: string; plannedMinutes: number } | null {
  if (!queryText.trim() || recentLogs.length === 0) return null;
  const normCat = (selectedCategory || '').trim().toLowerCase();
  const seen = new Set<string>();

  let best: { outcome: string; plannedMinutes: number } | null = null;
  let bestScore = 0;

  for (const log of recentLogs) {
    const rawTask = (log.tasks || '').trim();
    const rawOutcome = (log.customOutcome || log.outcome || '').trim();
    if (!rawTask || !rawOutcome) continue;
    if (rawOutcome.toLowerCase() === rawTask.toLowerCase()) continue;

    const dedupeKey = `${rawTask.toLowerCase()}||${rawOutcome.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const { jaccard, presetCoverage, matchedCount } = scoreTokenOverlap(queryText, rawTask);
    const qualifies =
      jaccard >= 0.45 ||
      (matchedCount >= 2 && presetCoverage >= 0.6 && jaccard >= 0.35);

    if (!qualifies) continue;

    const sameCategory =
      normCat && log.categoryName && log.categoryName.trim().toLowerCase() === normCat;
    const score = jaccard * 0.7 + presetCoverage * 0.3 + (sameCategory ? 0.08 : 0);

    if (score > bestScore) {
      bestScore = score;
      best = {
        outcome: rawOutcome,
        plannedMinutes: Math.max(0, Math.round(log.plannedMinutes || 0)),
      };
    }
  }

  return best;
}

/**
 * Approach 3: Returns up to 4 distinct, relevant one-tap Outcome suggestions
 * from saved Outcome Presets, past work log history, and verb-to-result synthesis.
 */
export function getOutcomeSuggestionsForEntry(params: {
  tasks: string;
  currentOutcome?: string;
  status?: TaskStatus;
  categoryName?: string;
  outcomePresets?: Array<{ text: string; categoryName?: string }>;
  recentLogs?: HistoricalWorkLogHint[];
}): string[] {
  const {
    tasks,
    currentOutcome = '',
    status = 'Completed',
    categoryName = '',
    outcomePresets = [],
    recentLogs = [],
  } = params;

  const currentNorm = currentOutcome.trim().toLowerCase();
  const normCat = categoryName.trim().toLowerCase();
  const candidates: Array<{ text: string; score: number }> = [];

  // 1. Verb-to-result synthesized alternative
  const derived = deriveOutcomeFromTask(tasks, status);
  if (derived && derived.toLowerCase() !== currentNorm) {
    candidates.push({ text: derived, score: 0.72 });
  }

  // 2. Relevant Outcome Presets
  for (const preset of outcomePresets) {
    const pText = (preset.text || '').trim();
    if (!pText || pText.toLowerCase() === currentNorm) continue;
    const { jaccard, presetCoverage } = scoreTokenOverlap(tasks, pText);
    const sameCat = normCat && preset.categoryName?.trim().toLowerCase() === normCat;
    if (jaccard >= 0.25 || presetCoverage >= 0.4 || sameCat) {
      candidates.push({
        text: pText,
        score: jaccard * 0.65 + presetCoverage * 0.25 + (sameCat ? 0.25 : 0),
      });
    }
  }

  // 3. Historical outcomes from similar past work logs
  for (const log of recentLogs) {
    const pastTask = (log.tasks || '').trim();
    const pastOutcome = (log.customOutcome || log.outcome || '').trim();
    if (!pastTask || !pastOutcome || pastOutcome.toLowerCase() === currentNorm) continue;
    if (pastOutcome.toLowerCase() === pastTask.toLowerCase()) continue;

    const { jaccard, presetCoverage } = scoreTokenOverlap(tasks, pastTask);
    const sameCat = normCat && log.categoryName?.trim().toLowerCase() === normCat;
    if (jaccard >= 0.3 || presetCoverage >= 0.5) {
      candidates.push({
        text: pastOutcome,
        score: 0.35 + jaccard * 0.55 + presetCoverage * 0.2 + (sameCat ? 0.15 : 0),
      });
    }
  }

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const item of candidates.sort((a, b) => b.score - a.score)) {
    const key = item.text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item.text);
    if (deduped.length >= 4) break;
  }

  return deduped;
}

/**
 * Splits a continuous speech transcript into discrete entry clauses at:
 * 1) Newlines / semicolons
 * 2) Sequential connectors ("then", "after that", "next", "followed by")
 * 3) New inline time-range openings ("from 9:30 to 11 ... from 11 to 12:30 ...")
 */
function splitTranscriptIntoSegments(normalizedTranscript: string): string[] {
  const initialChunks = normalizedTranscript
    .split(/[\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const segments: string[] = [];

  for (const chunk of initialChunks) {
    // Split on explicit sequential connectors
    const connectorSplit = chunk
      .split(
        /\s*(?:,\s*(?:and\s+)?then\b|\.\s*(?:and\s+)?then\b|\b(?:after that|followed by)\b|\bthen\b(?=\s+(?:from|at|between|\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*(?:to|till|until|-)|i\b|we\b|task\b|worked|did|completed|finished|started|reviewed|built|prepared|attended|practiced|tested|fixed|created|updated|deployed|met|conducted|learned))|\bnext\b(?=\s+(?:from|at|between|\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*(?:to|till|until|-)|i\b|we\b|task\b)))/i
      )
      .map((s) => s.trim())
      .filter(Boolean);

    for (const part of connectorSplit) {
      // Split whenever a second "from <time> to|till|until|- <time>" or "between <time> and <time>" appears
      const boundaryRegex = new RegExp(
        `(?:\\b(?:and)\\s+)?(?=\\b(?:from\\s+${TIME_TOKEN_RE_STR}\\s+(?:to|till|until|-)|between\\s+${TIME_TOKEN_RE_STR}\\s+and))`,
        'gi'
      );

      const splitIndices: number[] = [];
      let bm: RegExpExecArray | null;
      while ((bm = boundaryRegex.exec(part)) !== null) {
        if (bm.index > 6) {
          splitIndices.push(bm.index);
        }
        if (bm[0].length === 0) {
          boundaryRegex.lastIndex++;
        }
      }

      if (splitIndices.length === 0) {
        segments.push(part);
      } else {
        // Only split at a subsequent time-range opening if the preceding slice already has a time range
        const hasTimeRange = (txt: string) =>
          TIME_RANGE_PATTERNS.some((p) => p.test(txt));

        const confirmedIndices: number[] = [];
        let lastStart = 0;
        for (const idx of splitIndices) {
          const prevSlice = part.slice(lastStart, idx);
          if (hasTimeRange(prevSlice)) {
            confirmedIndices.push(idx);
            lastStart = idx;
          }
        }

        if (confirmedIndices.length === 0) {
          segments.push(part);
        } else {
          let cursor = 0;
          for (const idx of confirmedIndices) {
            const piece = part.slice(cursor, idx).replace(/\b(?:and)\s*$/i, '').trim();
            if (piece) segments.push(piece);
            cursor = idx;
          }
          const tail = part.slice(cursor).replace(/^\s*and\s+/i, '').trim();
          if (tail) segments.push(tail);
        }
      }
    }
  }

  return segments.filter((s) => s.replace(/[,.;:\s]/g, '').length > 0);
}

function detectCategoryFromText(
  segment: string,
  selectedCategory: string,
  categories: string[]
): string {
  if (selectedCategory.trim()) return selectedCategory.trim();
  const lower = segment.toLowerCase();
  for (const cat of categories) {
    if (cat && lower.includes(cat.toLowerCase())) {
      return cat;
    }
  }
  return (
    categories.find((cat) => cat.trim().toLowerCase() === 'grit') ||
    categories[0] ||
    'GRIT'
  );
}

export function parseVoiceWorkLogDeterministically(
  rawTranscript: string,
  context: VoiceParseContext = {}
): VoiceParseResult {
  const transcript = rawTranscript.replace(/\s+/g, ' ').trim();
  if (!transcript) {
    return { transcript: '', entries: [] };
  }

  const normalized = normalizeSpokenForParsing(transcript);
  const segments = splitTranscriptIntoSegments(normalized);
  const selectedCategory = (context.selectedCategory || '').trim();
  const categories = context.categories || [];
  const taskPresets = context.taskPresets || [];
  const outcomePresets = context.outcomePresets || [];
  const recentLogs = context.recentLogs || [];

  const entries: ParsedVoiceEntry[] = [];

  for (const seg of segments) {
    // 1. Time range extraction
    const timeRes = extractTimeRange(seg);
    // 2. Break duration extraction
    const breakRes = extractBreakMinutes(timeRes.cleaned);
    // 3. Explicit duration / planned minutes extraction
    const plannedRes = extractExplicitPlannedMinutes(breakRes.cleaned);
    // 4. Status detection
    const statusRes = extractStatus(plannedRes.cleaned);
    // 5. Guided/natural Goal & Outcome splitting (Approach 1)
    const outcomeRes = extractOutcomeClause(statusRes.cleaned);

    let tasks = cleanTaskDescription(outcomeRes.taskText);
    let outcome = cleanOutcomeDescription(outcomeRes.explicitOutcome);

    // 6. Token-overlap matching against saved Task Presets
    const matchedTaskPreset = findBestPresetMatch(
      tasks || seg,
      taskPresets,
      selectedCategory
    );
    if (matchedTaskPreset) {
      const spokenTokens = tokenizeMeaningful(tasks);
      const presetTokens = tokenizeMeaningful(matchedTaskPreset.text);
      // Use exact preset wording unless the spoken text contains substantial extra detail
      if (spokenTokens.length <= Math.max(presetTokens.length + 3, presetTokens.length * 1.6)) {
        tasks = matchedTaskPreset.text;
      }
    }

    // 7. History match lookup (Approach 3)
    const matchedHistory = findBestHistoryMatch(
      tasks || seg,
      recentLogs,
      selectedCategory
    );

    // 8. Compute break & planned minutes safely
    let breakMinutes = breakRes.breakMinutes;
    if (timeRes.grossMinutes > 0 && breakMinutes >= timeRes.grossMinutes) {
      breakMinutes = 0;
    }

    let plannedMinutes =
      plannedRes.plannedMinutes !== null
        ? plannedRes.plannedMinutes
        : timeRes.grossMinutes > 0
          ? Math.max(0, timeRes.grossMinutes - breakMinutes)
          : matchedTaskPreset?.plannedMinutes || matchedHistory?.plannedMinutes || 0;

    plannedMinutes = Math.max(0, Math.min(1440, Math.round(plannedMinutes)));

    // 9. Auto-fill Outcome: Explicit spoken goal > Outcome Preset > Past History > Verb-to-Result Synthesis (Approach 2)
    if (!outcome) {
      const matchedOutcomePreset = findBestPresetMatch(
        `${tasks} ${seg}`,
        outcomePresets,
        selectedCategory
      );
      if (matchedOutcomePreset) {
        outcome = matchedOutcomePreset.text;
      } else if (matchedHistory && statusRes.status === 'Completed') {
        outcome = matchedHistory.outcome;
      } else {
        outcome = deriveOutcomeFromTask(tasks, statusRes.status);
      }
    }

    // Skip empty punctuation-only fragments
    if (!tasks && !timeRes.startTime && !timeRes.endTime && plannedMinutes === 0) {
      continue;
    }

    entries.push({
      categoryName: detectCategoryFromText(seg, selectedCategory, categories),
      tasks: tasks || 'Work session logged via voice',
      outcome: outcome || deriveOutcomeFromTask(tasks || 'Work session logged via voice', statusRes.status),
      status: statusRes.status,
      startTime: timeRes.startTime,
      endTime: timeRes.endTime,
      plannedMinutes,
      breakMinutes,
    });
  }

  return {
    transcript,
    entries,
  };
}

function capitalizeSentence(text: string): string {
  const cleaned = text
    .replace(/\bi\b/g, 'I')
    .replace(/\bi['’]m\b/gi, "I'm")
    .replace(/\bi['’]ve\b/gi, "I've")
    .replace(/\bi['’]ll\b/gi, "I'll")
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const firstCap = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return /[.!?]$/.test(firstCap) ? firstCap : `${firstCap}.`;
}

/**
 * Formats a browser Web Speech API daily sync-up transcript into clean,
 * readable plain text (with bullet lines when multiple distinct updates/blockers
 * are spoken) in < 5ms with zero LLM/API calls.
 */
export function formatSyncUpTranscriptDeterministically(rawTranscript: string): string {
  const normalized = rawTranscript.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';

  // Split on explicit delimiters, sequential connectors, or blocker markers
  const withTimeHints = normalizeSpokenForParsing(normalized);
  const rawSegments = splitTranscriptIntoSegments(withTimeHints);

  // Also split any segment if a clear "blocker(s): ..." or standalone "waiting on ..." clause appears mid-sentence
  const clauses: string[] = [];
  for (const seg of rawSegments) {
    const blockerSplit = seg
      .split(
        /\s*(?:[,.;]\s*|\s+)(?=\b(?:blockers?\s*(?::|is|are)|no\s+blockers?|priority\s*:|next\s+steps?\s*:))|(?<!\bblockers?\s+(?:is|are))\s*(?:[,.;]\s*|\s+)(?=\b(?:waiting\s+on\b|stuck\s+on\b))/i
      )
      .map((s) => s.trim())
      .filter(Boolean);
    clauses.push(...blockerSplit);
  }

  const cleanedClauses = clauses
    .map((c) =>
      c
        .replace(/^\s*(?:and\s+then|then|after\s+that|next|followed\s+by|secondly|thirdly|finally|also)\b[,:\s]*/i, '')
        .replace(/^\s*[,;:\-–]+\s*/, '')
        .trim()
    )
    .filter((c) => c.replace(/[,.;:\s]/g, '').length > 0)
    .map(capitalizeSentence);

  if (cleanedClauses.length === 0) {
    return capitalizeSentence(normalized);
  }
  if (cleanedClauses.length === 1) {
    return cleanedClauses[0];
  }
  return cleanedClauses.map((line) => `- ${line}`).join('\n');
}

