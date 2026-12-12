import React, { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import {
  CalendarDays,
  CheckCircle2,
  Loader2,
  Mic,
  Save,
  Square,
  Sun,
  Sunset,
  Trash2,
  X,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { DailySyncUp, SyncUpSession, VALIDATION_LIMITS } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  deleteDailySyncUp,
  getSyncUpSession,
  saveDailySyncUp,
  sortDailySyncUpsDesc,
} from '../lib/firestoreService';
import {
  formatDateLong,
  getDayOfWeekName,
  getTodayInTimezone,
} from '../lib/dateUtils';
import { formatSyncUpTranscriptDeterministically } from '../lib/voiceWorkLogParser';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';

export const DailySyncUpRecorder: React.FC = () => {
  const { userProfile, settings } = useAuth();
  const today = getTodayInTimezone(settings.timezone);

  const [mySyncUps, setMySyncUps] = useState<DailySyncUp[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedSession, setSelectedSession] = useState<SyncUpSession>('morning');
  const [tasksText, setTasksText] = useState('');
  const [transcribing, setTranscribing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const hasAutoPickedInitialSession = useRef(false);
  const recorder = useVoiceRecorder();

  useEffect(() => {
    if (!userProfile) return;
    setLoading(true);
    const q = query(
      collection(db, 'dailySyncUps'),
      where('employeeUid', '==', userProfile.uid)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<DailySyncUp, 'id'>),
        }));
        const sorted = sortDailySyncUpsDesc(list);
        setMySyncUps(sorted);
        setLoading(false);

        if (!hasAutoPickedInitialSession.current) {
          hasAutoPickedInitialSession.current = true;
          const todayMorning = sorted.find(
            (s) => s.date === today && getSyncUpSession(s) === 'morning'
          );
          const todayEvening = sorted.find(
            (s) => s.date === today && getSyncUpSession(s) === 'evening'
          );
          if (todayMorning && !todayEvening) {
            setSelectedSession('evening');
          }
        }
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'dailySyncUps');
      }
    );
    return () => unsub();
  }, [userProfile, today]);

  const morningForSelectedDate = useMemo(
    () =>
      mySyncUps.find(
        (s) => s.date === selectedDate && getSyncUpSession(s) === 'morning'
      ) ?? null,
    [mySyncUps, selectedDate]
  );

  const eveningForSelectedDate = useMemo(
    () =>
      mySyncUps.find(
        (s) => s.date === selectedDate && getSyncUpSession(s) === 'evening'
      ) ?? null,
    [mySyncUps, selectedDate]
  );

  const existingForSelectedSlot =
    selectedSession === 'evening' ? eveningForSelectedDate : morningForSelectedDate;

  // Sync editor content whenever the user switches date or Morning/Evening slot
  useEffect(() => {
    setTasksText(existingForSelectedSlot?.tasksText ?? '');
    setFeedback(null);
  }, [selectedDate, selectedSession, existingForSelectedSlot?.id]);

  // Group history by date (showing Morning and Evening together for each date)
  const dayWiseHistory = useMemo(() => {
    const map = new Map<
      string,
      {
        date: string;
        morning: DailySyncUp | null;
        evening: DailySyncUp | null;
      }
    >();

    mySyncUps.forEach((entry) => {
      let group = map.get(entry.date);
      if (!group) {
        group = { date: entry.date, morning: null, evening: null };
        map.set(entry.date, group);
      }
      const sess = getSyncUpSession(entry);
      if (sess === 'evening') {
        group.evening = entry;
      } else {
        group.morning = entry;
      }
    });

    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [mySyncUps]);

  const handleStartRecording = async () => {
    setFeedback(null);
    if (!recorder.supportsLiveCaptions) {
      const msg =
        'Live browser speech recognition is unavailable in this browser. Use Chrome, Edge, or Safari for voice capture, or type your update below.';
      setFeedback({ type: 'error', text: msg });
      toast.error(msg);
      return;
    }
    await recorder.startRecording();
  };

  const handleStopAndTranscribe = async () => {
    setFeedback(null);
    setTranscribing(true);
    try {
      const recording = await recorder.stopRecording();
      const rawTranscript = (recording.liveTranscript || '').trim();
      if (!rawTranscript) {
        throw new Error(
          recorder.supportsLiveCaptions
            ? 'No speech was captured. Please speak closer to your microphone or type your update below.'
            : 'Live browser speech recognition is unavailable in this browser. Please type your update below.'
        );
      }

      const formatted = formatSyncUpTranscriptDeterministically(rawTranscript);
      setTasksText((prev) => (prev.trim() ? `${prev.trim()}\n${formatted}` : formatted));
      const msg = `Voice update captured for your ${selectedSession === 'morning' ? 'Morning' : 'Evening'} sync-up.`;
      setFeedback({
        type: 'success',
        text: `${msg} Review or edit below and save.`,
      });
      toast.success(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Transcription failed. Please try again.';
      setFeedback({
        type: 'error',
        text: msg,
      });
      toast.error(msg);
    } finally {
      setTranscribing(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    if (!selectedDate) {
      const msg = 'Please select a date for your sync-up.';
      setFeedback({ type: 'error', text: msg });
      toast.error(msg);
      return;
    }
    if (!tasksText.trim()) {
      const msg = 'Record your voice update or enter your tasks before saving.';
      setFeedback({
        type: 'error',
        text: msg,
      });
      toast.error(msg);
      return;
    }

    const sessionLabel = selectedSession === 'morning' ? 'Morning' : 'Evening';
    setSaving(true);
    setFeedback(null);
    try {
      await saveDailySyncUp({
        user: userProfile,
        date: selectedDate,
        session: selectedSession,
        tasksText,
        isExisting: Boolean(existingForSelectedSlot),
        existingDocId: existingForSelectedSlot?.id,
      });
      const msg = existingForSelectedSlot
        ? `Updated ${sessionLabel} sync-up for ${formatDateLong(selectedDate)}.`
        : `Saved ${sessionLabel} sync-up for ${formatDateLong(selectedDate)}.`;
      setFeedback({
        type: 'success',
        text: msg,
      });
      toast.success(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save your daily sync-up.';
      setFeedback({
        type: 'error',
        text: msg,
      });
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteId) return;
    setDeleting(true);
    try {
      await deleteDailySyncUp(confirmDeleteId);
      if (existingForSelectedSlot?.id === confirmDeleteId) {
        setTasksText('');
      }
      setConfirmDeleteId(null);
      toast.success('Daily sync-up deleted.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete sync-up.');
    } finally {
      setDeleting(false);
    }
  };

  const isBusy = transcribing || recorder.state === 'stopping' || saving;
  const elapsedMin = Math.floor(recorder.elapsedSeconds / 60);
  const elapsedSec = recorder.elapsedSeconds % 60;
  const elapsedStr = `${String(elapsedMin).padStart(2, '0')}:${String(elapsedSec).padStart(2, '0')}`;
  const sessionLabel = selectedSession === 'morning' ? 'Morning' : 'Evening';

  return (
    <div className="space-y-6">
      {/* Daily Sync-Up Capture Card */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Daily Sync-Up Recorder</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Record up to 2 sync-ups per day (1 Morning plan &amp; 1 Evening wrap-up). Admins review day-wise updates and generate team reports.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="syncup-date" className="text-xs font-medium text-slate-600">
              Sync-Up Date
            </label>
            <input
              id="syncup-date"
              type="date"
              value={selectedDate}
              max={today}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[40px]"
            />
          </div>
        </div>

        {/* 2-Slot Daily Sync-Up Selector (Morning & Evening) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={recorder.state === 'recording' || transcribing}
            onClick={() => setSelectedSession('morning')}
            className={`text-left p-3.5 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
              selectedSession === 'morning'
                ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            } disabled:opacity-60`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                  selectedSession === 'morning'
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                <Sun className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">1. Morning Sync-Up</p>
                <p className="text-xs text-slate-500 truncate">Daily plan, priorities &amp; goals</p>
              </div>
            </div>
            <span
              className={`text-xs font-medium shrink-0 ${
                morningForSelectedDate ? 'text-emerald-700' : 'text-slate-400'
              }`}
            >
              {morningForSelectedDate ? 'Recorded' : 'Pending'}
            </span>
          </button>

          <button
            type="button"
            disabled={recorder.state === 'recording' || transcribing}
            onClick={() => setSelectedSession('evening')}
            className={`text-left p-3.5 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
              selectedSession === 'evening'
                ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            } disabled:opacity-60`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                  selectedSession === 'evening'
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                <Sunset className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">2. Evening Sync-Up</p>
                <p className="text-xs text-slate-500 truncate">Completed work, outcomes &amp; blockers</p>
              </div>
            </div>
            <span
              className={`text-xs font-medium shrink-0 ${
                eveningForSelectedDate ? 'text-emerald-700' : 'text-slate-400'
              }`}
            >
              {eveningForSelectedDate ? 'Recorded' : 'Pending'}
            </span>
          </button>
        </div>

        {/* Prominent Voice Record & Transcribe Control */}
        <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Mic className="w-4 h-4 text-blue-700" />
                <span className="text-sm font-semibold text-slate-900">
                  {sessionLabel} Voice Recording &amp; Transcription
                </span>
                {existingForSelectedSlot && (
                  <span className="text-xs font-medium text-emerald-700">
                    · Saved for {selectedDate}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600">
                {selectedSession === 'morning'
                  ? `Speak naturally about your plan, priorities, and focus areas for ${formatDateLong(selectedDate)}.`
                  : `Speak naturally about what you completed on ${formatDateLong(selectedDate)}, outcomes, or any blockers.`}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {recorder.state === 'recording' ? (
                <>
                  <button
                    type="button"
                    disabled={transcribing}
                    onClick={() => void handleStopAndTranscribe()}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-red-600 rounded-xl hover:bg-red-700 shadow-sm min-h-[44px] whitespace-nowrap"
                  >
                    <Square className="w-4 h-4 fill-current" />
                    <span>Stop &amp; Transcribe ({elapsedStr})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => recorder.cancelRecording()}
                    className="inline-flex items-center justify-center p-2.5 text-slate-600 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 min-h-[44px] min-w-[44px]"
                    title="Cancel recording"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleStartRecording()}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-700 rounded-xl hover:bg-blue-800 shadow-sm disabled:opacity-50 min-h-[44px] whitespace-nowrap"
                >
                  {transcribing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Formatting Update...</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-4 h-4" />
                      <span>Record {sessionLabel}</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {recorder.state === 'recording' && (
            <div className="bg-white border border-blue-200 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-red-700">
                  Listening — instant browser transcription active...
                </span>
                <div className="flex items-end gap-1 h-5">
                  {recorder.audioLevels.map((lvl, idx) => (
                    <span
                      key={idx}
                      className="w-1 rounded-full bg-blue-600 transition-all duration-75"
                      style={{ height: `${Math.max(4, Math.round(lvl * 20))}px` }}
                    />
                  ))}
                </div>
              </div>
              {recorder.liveTranscript ? (
                <p className="text-xs text-slate-600 italic leading-relaxed">
                  &ldquo;{recorder.liveTranscript}&rdquo;
                </p>
              ) : (
                <p className="text-xs text-slate-400">
                  Speak naturally — your words will appear here live...
                </p>
              )}
            </div>
          )}

          {recorder.error && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {recorder.error}
            </p>
          )}
        </div>

        {/* Editable Sync-Up Text */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label htmlFor="syncup-tasks-text" className="text-sm font-medium text-slate-900">
              {sessionLabel} Sync-Up Text ({getDayOfWeekName(selectedDate)}, {formatDateLong(selectedDate)})
            </label>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {tasksText.length} / {VALIDATION_LIMITS.SYNCUP_TASKS_MAX}
            </span>
          </div>
          <textarea
            id="syncup-tasks-text"
            rows={6}
            value={tasksText}
            onChange={(e) => setTasksText(e.target.value)}
            maxLength={VALIDATION_LIMITS.SYNCUP_TASKS_MAX}
            placeholder={
              selectedSession === 'morning'
                ? 'Your transcribed morning update appears here, or type your planned tasks and priorities for today...'
                : 'Your transcribed evening update appears here, or type what you completed today, outcomes, and any blockers...'
            }
            className="w-full px-3.5 py-3 text-sm text-slate-900 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 leading-relaxed"
          />
        </div>

        {feedback && (
          <div
            className={`px-4 py-3 rounded-lg border text-sm flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {feedback.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-slate-500">
            2 sync-ups are supported per day (Morning &amp; Evening). Saving updates your {sessionLabel.toLowerCase()} record for {selectedDate}.
          </p>
          <button
            type="submit"
            disabled={isBusy || !tasksText.trim()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 min-h-[42px] whitespace-nowrap"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>
              {existingForSelectedSlot
                ? `Update ${sessionLabel} Sync-Up`
                : `Save ${sessionLabel} Sync-Up`}
            </span>
          </button>
        </div>
      </form>

      {/* Subordinate's Day-Wise Sync-Up History (Date First -> Morning & Evening Slots) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">My Day-Wise Sync-Up History</h3>
            <p className="text-xs text-slate-500">
              Your saved Morning and Evening sync-ups organized chronologically by date.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {dayWiseHistory.length} day{dayWiseHistory.length === 1 ? '' : 's'} · {mySyncUps.length} entry{mySyncUps.length === 1 ? '' : ' entries'}
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading your sync-up history...</div>
        ) : dayWiseHistory.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No daily sync-ups recorded yet. Record or write your Morning or Evening update above.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {dayWiseHistory.map((day) => {
              const count = (day.morning ? 1 : 0) + (day.evening ? 1 : 0);
              return (
                <div key={day.date} className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <CalendarDays className="w-4 h-4 text-blue-700 shrink-0" />
                      <span className="text-sm font-semibold text-slate-900">
                        {getDayOfWeekName(day.date)}, {formatDateLong(day.date)}
                      </span>
                      <span className="text-xs font-mono text-slate-500">{day.date}</span>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-600">
                      {count}/2 recorded
                    </span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {(['morning', 'evening'] as const).map((slot) => {
                      const entry = slot === 'morning' ? day.morning : day.evening;
                      const label = slot === 'morning' ? 'Morning Sync-Up' : 'Evening Sync-Up';
                      return (
                        <div
                          key={slot}
                          className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 flex flex-col justify-between gap-3"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                                {slot === 'morning' ? (
                                  <Sun className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                ) : (
                                  <Sunset className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                                )}
                                <span>{label}</span>
                              </div>
                              {entry ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedDate(entry.date);
                                      setSelectedSession(slot);
                                      setTasksText(entry.tasksText);
                                      window.scrollTo({ top: 0, behavior: 'smooth' });
                                    }}
                                    className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 rounded-md hover:bg-blue-100"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(entry.id)}
                                    className="p-1 text-red-600 rounded-md hover:bg-red-50"
                                    title={`Delete ${label}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedDate(day.date);
                                    setSelectedSession(slot);
                                    setTasksText('');
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                  }}
                                  className="text-xs font-medium text-blue-700 hover:underline"
                                >
                                  + Record
                                </button>
                              )}
                            </div>

                            {entry ? (
                              <p className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                                {entry.tasksText}
                              </p>
                            ) : (
                              <p className="text-xs text-slate-400 italic">
                                Not recorded for this date.
                              </p>
                            )}
                          </div>

                          {entry && entry.updatedAt && (
                            <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                              Updated {entry.updatedAt.toDate().toLocaleString()}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6">
            <h3 className="text-base font-semibold text-slate-900 mb-2">Delete Sync-Up Entry?</h3>
            <p className="text-sm text-slate-600 mb-6">
              This sync-up record will be permanently deleted.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
