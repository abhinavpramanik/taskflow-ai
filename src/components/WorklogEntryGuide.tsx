import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  BookOpen,
  Check,
  Copy,
  Sparkles,
  X,
} from 'lucide-react';

interface WorklogEntryGuideProps {
  isOpen: boolean;
  isVoiceMode: boolean;
  onClose: () => void;
  onUseVoiceExample?: (text: string) => void;
}

type GuideTab = 'formats' | 'keywords' | 'rules' | 'dos-donts' | 'sync-ups';

interface FormatExample {
  id: string;
  label: string;
  description: string;
  phrase: string;
  resultSummary: string;
}

const FORMAT_EXAMPLES: FormatExample[] = [
  {
    id: 'single',
    label: 'Ideal Single Entry (Action + Purpose)',
    description: 'State when you worked, what you did, and why (using "to ..." or "for ...").',
    phrase:
      'From 9:30 AM to 11:00 AM I interacted with students to know their availability.',
    resultSummary:
      '09:30 – 11:00 (1h 30m) · Tasks: Interacted with students · Outcome: To know their availability · Status: Completed',
  },
  {
    id: 'break',
    label: 'Entry With Break Included',
    description: 'Mention your break naturally anywhere in the sentence.',
    phrase:
      'From 11:00 AM to 12:30 PM I prepared slides for the online demo with a 15 minute break.',
    resultSummary:
      'Tasks: Prepared slides · Outcome: Ready for the online demo · Break: 15m · Actual: 1h 15m',
  },
  {
    id: 'multi',
    label: 'Multiple Tasks in One Recording',
    description: 'Separate tasks using "then", "after that", "next", or a new "from <time> to <time>".',
    phrase:
      'From 9:30 AM to 11:00 AM I reviewed GRIT submissions to track Novice badges, then from 11:15 AM to 1:00 PM I conducted student mentoring with a 15 minute break.',
    resultSummary: 'Splits automatically into 2 editable rows in the confirmation modal.',
  },
  {
    id: 'guided',
    label: 'Guided Keyword Format (Exact Control)',
    description: 'Use explicit Task:, Outcome:, and Status: markers when you want exact wording.',
    phrase:
      'From 2:00 PM to 3:30 PM. Task: Audited student attendance sheet. Outcome: Flagged 6 inactive learners for follow-up. Status: Completed.',
    resultSummary:
      '14:00 – 15:30 · Exact Task, Outcome, and Status preserved verbatim.',
  },
];

const KEYWORD_ROWS = [
  {
    field: 'Time Ranges',
    phrases:
      'From 9:30 AM to 11:00 AM · 9:30 a.m. to 10:30 a.m. · 9:30 to 11 · 14:00 - 16:00 · between 2 and 4 pm · nine thirty to eleven',
  },
  {
    field: 'Duration Only',
    phrases: 'for 2 hours · for 45 minutes · for one and a half hours · half an hour',
  },
  {
    field: 'Breaks',
    phrases: 'with a 15 min break · took a 30 minute lunch break · 1 hour break · half hour break',
  },
  {
    field: 'Status',
    phrases:
      'completed / done (default) · in progress / working on · blocked / stuck / waiting on · on hold / paused · not started / todo',
  },
  {
    field: 'Goal / Outcome Split',
    phrases: '... to <goal> · ... for <deliverable> · ... outcome ... · ... result ... · ... so that ...',
  },
];

const TIME_RULES = [
  {
    title: 'Both Start & End Time Required Together',
    detail: 'Either fill both Start Time and End Time, or leave both empty (for Planned-only / Draft entries).',
  },
  {
    title: 'No Zero-Length Ranges',
    detail: 'Start Time and End Time cannot be identical.',
  },
  {
    title: 'Break Must Be Less Than Elapsed Duration',
    detail:
      'Break can be 0 up to 12 hours, and must be strictly less than total elapsed time (Actual = Elapsed − Break).',
  },
  {
    title: 'Overnight Shift Support',
    detail: 'If End Time is earlier than Start Time (e.g., 22:00 to 02:00), it is calculated across midnight (+24h).',
  },
  {
    title: '24-Hour Planned Cap & Auto-Save',
    detail:
      'Maximum 24h (1440m) per entry. Manual edits auto-save as Drafts until you submit, which syncs your Google Sheet.',
  },
];

const DOS_DONTS_ROWS = [
  {
    doText: 'Include what you did + why ("... to confirm availability", "... for the client demo").',
    dontText: 'Write vague 1-word tasks like "Worked" or "Meeting" with no result or outcome.',
  },
  {
    doText: 'Separate multiple tasks with "then", "next", "after that", or a new time range.',
    dontText: 'Rattle off 4–5 unrelated tasks in one run-on sentence without separators.',
  },
  {
    doText: 'State AM / PM explicitly for early mornings (6–7 AM) or late evenings (8–11 PM).',
    dontText: 'Leave Start Time filled without End Time, or set Break ≥ total shift duration.',
  },
  {
    doText: 'Review the confirmation modal (and Quick outcomes suggestions) before saving.',
    dontText: 'Copy-paste the exact Task into Outcome — Outcome should state the result or deliverable.',
  },
  {
    doText: 'Save recurring tasks and outcomes in My Presets so voice auto-fill reuses your phrasing.',
    dontText: 'Register or log in with non-Google emails (use a Gmail or Google Workspace email ID).',
  },
];

export const WorklogEntryGuide: React.FC<WorklogEntryGuideProps> = ({
  isOpen,
  isVoiceMode,
  onClose,
  onUseVoiceExample,
}) => {
  const [activeTab, setActiveTab] = useState<GuideTab>('formats');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success('Example copied to clipboard.');
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2000);
    } catch {
      toast.error('Unable to copy automatically — please select and copy the text.');
    }
  };

  const tabs: Array<{ id: GuideTab; label: string }> = [
    { id: 'formats', label: 'What to Say & Formats' },
    { id: 'keywords', label: 'Recognized Keywords' },
    { id: 'rules', label: 'Time & Break Rules' },
    { id: 'dos-donts', label: "Do's & Don'ts" },
    { id: 'sync-ups', label: 'Daily Sync-Ups' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="worklog-guide-modal-title"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3">
            <BookOpen className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
            <div>
              <h3 id="worklog-guide-modal-title" className="text-base font-semibold text-slate-900">
                Worklogger Guide, Ideal Formats &amp; Do&apos;s and Don&apos;ts
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Default category is <span className="font-medium text-slate-700">GRIT</span> · Use a Google-affiliated email (Gmail / Google Workspace) · Voice parsing runs locally in your browser.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Worklogger Guide"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {/* Segmented Section Tabs */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit max-w-full">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Tab 1: Ideal Voice & Text Formats */}
          {activeTab === 'formats' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {FORMAT_EXAMPLES.map((ex) => (
                <div
                  key={ex.id}
                  className="border border-slate-200 rounded-lg p-4 bg-slate-50/60 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-semibold text-slate-900">{ex.label}</h4>
                    <p className="text-xs text-slate-500">{ex.description}</p>
                    <p className="text-xs sm:text-sm text-slate-900 bg-white border border-slate-200 rounded-md px-3 py-2 font-medium leading-relaxed">
                      &ldquo;{ex.phrase}&rdquo;
                    </p>
                    <p className="text-[11px] text-slate-600 font-mono tabular-nums pt-0.5">
                      {ex.resultSummary}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleCopy(ex.id, ex.phrase)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap"
                    >
                      {copiedId === ex.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </>
                      )}
                    </button>

                    {isVoiceMode && onUseVoiceExample && (
                      <button
                        type="button"
                        onClick={() => {
                          onUseVoiceExample(ex.phrase);
                          onClose();
                          toast.success('Sample loaded into the Voice summary box.');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 whitespace-nowrap"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Try in Voice Box
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Tab 2: Recognized Keywords & AM/PM Inference */}
          {activeTab === 'keywords' && (
            <div className="space-y-4">
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                      <th className="py-2.5 px-4 w-44">Field</th>
                      <th className="py-2.5 px-4">Spoken / Typed Phrases Recognized</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
                    {KEYWORD_ROWS.map((row) => (
                      <tr key={row.field} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap align-top">
                          {row.field}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 leading-relaxed">
                          {row.phrases}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
                <span className="font-semibold text-slate-900">AM/PM Smart Inference:</span>{' '}
                When AM/PM isn&apos;t spoken, <span className="font-mono">8–11</span> defaults to{' '}
                <span className="font-semibold">AM</span>, <span className="font-mono">12</span>{' '}
                defaults to <span className="font-semibold">PM</span>, and{' '}
                <span className="font-mono">1–7</span> defaults to{' '}
                <span className="font-semibold">PM</span> (so &ldquo;from 1 to 3&rdquo; becomes{' '}
                <span className="font-mono">13:00–15:00</span>).
              </p>
            </div>
          )}

          {/* Tab 3: Time & Break Validation Rules */}
          {activeTab === 'rules' && (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
              {TIME_RULES.map((rule, index) => (
                <div key={rule.title} className="px-4 py-3 flex items-start gap-3">
                  <span className="text-xs font-mono tabular-nums font-semibold text-slate-500 mt-0.5 shrink-0">
                    0{index + 1}.
                  </span>
                  <div>
                    <p className="text-xs sm:text-sm font-semibold text-slate-900">{rule.title}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{rule.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Tab 4: Do's and Don'ts */}
          {activeTab === 'dos-donts' && (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold">
                    <th className="py-2.5 px-4 text-emerald-800 w-1/2">Do&apos;s</th>
                    <th className="py-2.5 px-4 text-red-800 w-1/2">Don&apos;ts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
                  {DOS_DONTS_ROWS.map((row, idx) => (
                    <tr key={idx} className="align-top">
                      <td className="py-3 px-4 text-slate-800 bg-emerald-50/20">
                        <span className="font-semibold text-emerald-700">DO </span>
                        {row.doText.replace(/^DO\s*/i, '')}
                      </td>
                      <td className="py-3 px-4 text-slate-700 bg-red-50/20">
                        <span className="font-semibold text-red-700">DON&apos;T </span>
                        {row.dontText.replace(/^DON'T\s*/i, '')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Tab 5: Morning & Evening Daily Sync-Ups */}
          {activeTab === 'sync-ups' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/60 space-y-2">
                <h4 className="text-xs font-semibold text-slate-900">
                  Morning Sync-Up (Start of Day — Plan &amp; Focus)
                </h4>
                <p className="text-xs text-slate-600">
                  Share your planned priorities and time blocks for the day in the Daily Sync-Up tab.
                </p>
                <p className="text-xs sm:text-sm text-slate-900 bg-white border border-slate-200 rounded-md px-3 py-2 font-medium">
                  &ldquo;Today I will interact with GRIT batch A students from 10 AM to 12 PM, then prepare slides for the afternoon workshop.&rdquo;
                </p>
              </div>

              <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/60 space-y-2">
                <h4 className="text-xs font-semibold text-slate-900">
                  Evening Sync-Up (End of Day — Progress &amp; Blockers)
                </h4>
                <p className="text-xs text-slate-600">
                  Share what you finished, outcomes achieved, and any blockers or dependencies.
                </p>
                <p className="text-xs sm:text-sm text-slate-900 bg-white border border-slate-200 rounded-md px-3 py-2 font-medium">
                  &ldquo;Completed GRIT student follow-ups and finalized workshop slides; blocker is waiting on updated cohort list from operations.&rdquo;
                </p>
              </div>

              <p className="md:col-span-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
                <span className="font-semibold text-slate-900">2 Sync-Ups Per Day Limit:</span>{' '}
                Each employee can store 1 Morning and 1 Evening sync-up per date. Selecting the same date and session loads your existing update so you can revise it without creating duplicates.
              </p>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
