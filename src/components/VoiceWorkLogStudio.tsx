import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  AlertCircle,
  Loader2,
  Mic,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import { Holiday, ParsedVoiceEntry, UserPreset, WorkLog } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { formatDateLong, getTodayInTimezone, isSundayDate } from '../lib/dateUtils';
import { batchSubmitWorkLogs, WorkLogInputPayload } from '../lib/firestoreService';
import { syncEmployeeSheetFromFirestore } from '../lib/googleSheetsService';
import { getDefaultCategoryName, sortCategoryNamesWithDefaultFirst } from '../lib/categoryUtils';
import { parseVoiceWorkLogDeterministically } from '../lib/voiceWorkLogParser';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import { VoiceConfirmModal } from './VoiceConfirmModal';

interface VoiceWorkLogStudioProps {
  holidays: Holiday[];
  recentLogs?: WorkLog[];
  injectedSample?: { text: string; key: number } | null;
  onSavedSuccess: () => void;
  onSwitchToManual: () => void;
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const CUSTOM_CATEGORY_VALUE = '__custom__';

export const VoiceWorkLogStudio: React.FC<VoiceWorkLogStudioProps> = ({
  holidays,
  recentLogs = [],
  injectedSample,
  onSavedSuccess,
  onSwitchToManual,
}) => {
  const { userProfile, settings, categories, userPresets } = useAuth();
  const today = getTodayInTimezone(settings.timezone);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.active),
    [categories]
  );

  const taskPresets = useMemo(
    () => userPresets.filter((p) => p.presetType === 'task'),
    [userPresets]
  );

  const outcomePresets = useMemo(
    () => userPresets.filter((p) => p.presetType === 'outcome'),
    [userPresets]
  );

  const categorySuggestions = useMemo(() => {
    const names: string[] = [];
    activeCategories.forEach((c) => names.push(c.name));
    userPresets.forEach((p) => {
      if (p.categoryName) names.push(p.categoryName);
    });
    return sortCategoryNamesWithDefaultFirst(names);
  }, [activeCategories, userPresets]);

  const defaultCategoryName = useMemo(
    () => getDefaultCategoryName(categorySuggestions),
    [categorySuggestions]
  );

  const [date, setDate] = useState<string>(today);
  const [categorySelection, setCategorySelection] = useState<string>(() => defaultCategoryName);
  const [customCategory, setCustomCategory] = useState<string>('');
  const [textNote, setTextNote] = useState<string>('');
  const [parsing, setParsing] = useState<boolean>(false);
  const [parseError, setParseError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [parsedTranscript, setParsedTranscript] = useState<string>('');
  const [parsedEntries, setParsedEntries] = useState<ParsedVoiceEntry[]>([]);

  const recorder = useVoiceRecorder();

  useEffect(() => {
    if (!categorySelection) {
      setCategorySelection(defaultCategoryName);
    }
  }, [categorySelection, defaultCategoryName]);

  useEffect(() => {
    if (injectedSample && recorder.state !== 'recording' && !parsing) {
      setTextNote(injectedSample.text);
      setParseError(null);
    }
  }, [injectedSample, recorder.state, parsing]);

  const selectedCategory =
    categorySelection === CUSTOM_CATEGORY_VALUE
      ? customCategory.trim()
      : categorySelection.trim();

  const dateContextNotices = useMemo(() => {
    const notices: string[] = [];
    if (isSundayDate(date)) {
      notices.push('Selected date is a Sunday (Weekly Holiday). Work logs are optional.');
    }
    holidays
      .filter((h) => h.active && h.date === date)
      .forEach((h) => {
        notices.push(`Holiday on ${date}: ${h.name} (${h.type}). Work logs are optional.`);
      });
    return notices;
  }, [date, holidays]);

  const parseTranscriptLocally = (rawTranscript: string) => {
    if (!selectedCategory) {
      const msg = 'Please select a category before recording or extracting your work log.';
      setParseError(msg);
      toast.error(msg);
      return;
    }

    const cleanTranscript = rawTranscript.trim();
    if (!cleanTranscript) {
      const msg = recorder.supportsLiveCaptions
        ? 'No speech transcript was captured. Speak clearly near your microphone or type your work summary below.'
        : 'Live speech recognition is not supported in this browser (use Chrome, Edge, or Safari) — please type your work summary below.';
      setParseError(msg);
      toast.error(msg);
      return;
    }

    setParsing(true);
    setParseError(null);
    try {
      const result = parseVoiceWorkLogDeterministically(cleanTranscript, {
        selectedCategory,
        categories: categorySuggestions,
        taskPresets: taskPresets.map((p: UserPreset) => ({
          text: p.text,
          categoryName: p.categoryName,
          plannedMinutes: p.plannedMinutes,
        })),
        outcomePresets: outcomePresets.map((p: UserPreset) => ({
          text: p.text,
          categoryName: p.categoryName,
        })),
        recentLogs: recentLogs.slice(0, 120).map((l) => ({
          tasks: l.tasks,
          outcome: l.outcome,
          customOutcome: l.customOutcome,
          categoryName: l.categoryName,
          plannedMinutes: l.plannedMinutes,
        })),
      });

      if (result.entries.length === 0) {
        const msg = 'No work log entries could be extracted. Please add task details and try again.';
        setParseError(msg);
        toast.error(msg);
        return;
      }

      const entries = result.entries.map((entry) => ({
        ...entry,
        categoryName: selectedCategory,
      }));

      setTextNote(result.transcript);
      setParsedTranscript(result.transcript);
      setParsedEntries(entries);
      setModalOpen(true);
      toast.success(
        `Extracted ${entries.length} work log ${entries.length === 1 ? 'entry' : 'entries'}.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to parse your voice work log.';
      setParseError(msg);
      toast.error(msg);
    } finally {
      setParsing(false);
    }
  };

  const handleToggleMic = async () => {
    if (parsing) return;
    setParseError(null);

    if (recorder.state === 'recording') {
      try {
        const result = await recorder.stopRecording();
        const combinedTranscript = (result.liveTranscript || textNote).trim();
        parseTranscriptLocally(combinedTranscript);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to stop recording cleanly.';
        setParseError(msg);
        toast.error(msg);
      }
      return;
    }

    if (recorder.state === 'idle') {
      if (!selectedCategory) {
        const msg = 'Please select a category before recording.';
        setParseError(msg);
        toast.error(msg);
        return;
      }
      if (!recorder.supportsLiveCaptions) {
        const msg =
          'Live browser speech recognition is unavailable in this browser. Use Chrome, Edge, or Safari for voice capture, or type your summary below.';
        setParseError(msg);
        toast.error(msg);
        return;
      }
      await recorder.startRecording();
    }
  };

  const handleParseTextNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textNote.trim() || parsing || recorder.state === 'recording') return;
    parseTranscriptLocally(textNote.trim());
  };

  const handleConfirmSave = async (inputs: WorkLogInputPayload[]) => {
    if (!userProfile) return;
    await batchSubmitWorkLogs({ user: userProfile, inputs });
    void syncEmployeeSheetFromFirestore({
      employee: userProfile,
      holidays,
      timezone: settings.timezone,
      silent: true,
    });
    setModalOpen(false);
    toast.success(
      `${inputs.length} work log ${inputs.length === 1 ? 'entry' : 'entries'} saved!`
    );
    onSavedSuccess();
  };

  const handleReRecord = () => {
    if (!selectedCategory) {
      setModalOpen(false);
      setParseError('Please select a category before recording.');
      return;
    }
    if (!recorder.supportsLiveCaptions) {
      setModalOpen(false);
      setParseError(
        'Live browser speech recognition is unavailable in this browser. Use Chrome, Edge, or Safari, or edit the text summary below.'
      );
      return;
    }
    setModalOpen(false);
    setParsedEntries([]);
    setParseError(null);
    void recorder.startRecording();
  };

  const isRecording = recorder.state === 'recording';
  const displayedTranscript = isRecording ? recorder.liveTranscript : textNote;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Date & Category Selection Bar */}
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Voice Work Log
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select the date and category, tap the microphone, and speak naturally — transcribed &amp; auto-filled instantly in your browser.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="voice-work-date"
                className="text-xs font-medium text-slate-600 whitespace-nowrap"
              >
                Work Date
              </label>
              <input
                id="voice-work-date"
                type="date"
                value={date}
                disabled={isRecording || parsing}
                onChange={(e) => setDate(e.target.value)}
                className="px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-60"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="voice-category-select"
                className="text-xs font-medium text-slate-600 whitespace-nowrap"
              >
                Category
              </label>
              <select
                id="voice-category-select"
                value={categorySelection}
                disabled={isRecording || parsing}
                onChange={(e) => {
                  setCategorySelection(e.target.value);
                  setParseError(null);
                }}
                className={`px-3 py-1.5 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-60 ${
                  !selectedCategory ? 'border-amber-400 text-slate-700' : 'border-slate-300 text-slate-900'
                }`}
              >
                <option value="">Select category...</option>
                {categorySuggestions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
                <option value={CUSTOM_CATEGORY_VALUE}>+ Custom category...</option>
              </select>

              {categorySelection === CUSTOM_CATEGORY_VALUE && (
                <input
                  type="text"
                  value={customCategory}
                  maxLength={80}
                  disabled={isRecording || parsing}
                  onChange={(e) => {
                    setCustomCategory(e.target.value);
                    setParseError(null);
                  }}
                  placeholder="Enter category name..."
                  className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-60 w-44"
                />
              )}
            </div>
          </div>
        </div>

        {dateContextNotices.length > 0 && (
          <div className="mx-6 mt-4 p-3.5 rounded-lg bg-blue-50 border border-blue-200 space-y-1 text-xs text-blue-900">
            {dateContextNotices.map((msg, idx) => (
              <p key={idx}>{msg}</p>
            ))}
          </div>
        )}

        {(parseError || recorder.error) && (
          <div className="mx-6 mt-4 p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <span>{parseError || recorder.error}</span>
          </div>
        )}

        {/* Primary Mic Capture Stage */}
        <div className="p-6 sm:p-8 flex flex-col items-center text-center space-y-5">
          <div className="text-xs text-slate-500 font-mono">
            Logging for {formatDateLong(date)}
            {' · '}
            {selectedCategory ? (
              <span className="font-semibold text-slate-800">{selectedCategory}</span>
            ) : (
              <span className="text-amber-700 font-medium">Select a category above before recording</span>
            )}
          </div>

          {/* Interactive Mic / Stop Button */}
          <div className="flex flex-col items-center gap-3">
            <button
              type="button"
              disabled={parsing || recorder.state === 'stopping'}
              onClick={() => void handleToggleMic()}
              aria-label={isRecording ? 'Stop recording and extract work log' : 'Start voice recording'}
              className={`w-20 h-20 rounded-2xl flex items-center justify-center transition-transform active:scale-95 disabled:opacity-60 shadow-sm ${
                isRecording
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : selectedCategory
                    ? 'bg-blue-700 hover:bg-blue-800 text-white'
                    : 'bg-slate-200 hover:bg-slate-300 text-slate-600'
              }`}
            >
              {parsing ? (
                <Loader2 className="w-8 h-8 animate-spin" />
              ) : isRecording ? (
                <Square className="w-7 h-7 fill-current" />
              ) : (
                <Mic className="w-8 h-8" />
              )}
            </button>

            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                {parsing
                  ? 'Parsing speech & auto-filling your work log...'
                  : isRecording
                    ? 'Listening — tap Stop when finished'
                    : !recorder.supportsLiveCaptions
                      ? 'Browser speech recognition unavailable — type your summary below'
                      : selectedCategory
                        ? 'Tap the microphone and speak naturally'
                        : 'Choose a category above to start recording'}
              </p>

              {isRecording ? (
                <div className="flex items-center justify-center gap-3">
                  <span className="text-xs font-mono tabular-nums font-semibold text-red-600">
                    {formatTimer(recorder.elapsedSeconds)}
                  </span>
                  <div className="flex items-end gap-0.5 h-5" aria-hidden="true">
                    {recorder.audioLevels.map((lvl, idx) => (
                      <span
                        key={idx}
                        className="w-1 bg-red-500 rounded-full transition-transform duration-75 origin-bottom"
                        style={{
                          height: '18px',
                          transform: `scaleY(${Math.max(0.15, lvl)})`,
                        }}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => recorder.cancelRecording()}
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
                  >
                    <X className="w-3.5 h-3.5" />
                    Cancel
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-500 max-w-lg">
                  Example: &ldquo;From 9:30 to 11 I interacted with students to confirm availability, then from 11 to 12:30 I prepared slides for the online demo with a 15 min break.&rdquo;
                </p>
              )}
            </div>
          </div>

          {/* Live Transcript / Editable Summary Fallback */}
          <form
            onSubmit={handleParseTextNote}
            className="w-full max-w-2xl text-left space-y-2.5 pt-2"
          >
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-600">
                {isRecording
                  ? recorder.supportsLiveCaptions
                    ? 'Live Caption Preview'
                    : 'Recording Audio...'
                  : 'Or type / edit your spoken summary directly'}
              </label>
              {!isRecording && textNote.trim() && (
                <button
                  type="button"
                  onClick={() => setTextNote('')}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  Clear
                </button>
              )}
            </div>

            <textarea
              rows={3}
              readOnly={isRecording}
              disabled={parsing}
              value={displayedTranscript}
              onChange={(e) => setTextNote(e.target.value)}
              placeholder={
                isRecording
                  ? 'Speak now (e.g., "From 10 AM to 12 PM I built the login workflow and tested authentication...")'
                  : 'Say or type: "From 9:30 to 11 I reviewed math implementation, then 11 to 12:30 I conducted Python demo..."'
              }
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 bg-slate-50/50"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                disabled={isRecording || parsing}
                onClick={onSwitchToManual}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2 disabled:opacity-40"
              >
                Switch to Manual Form
              </button>

              <button
                type="submit"
                disabled={isRecording || parsing || !textNote.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40"
              >
                <Wand2 className="w-4 h-4" />
                {parsing ? 'Extracting...' : 'Extract & Review Work Log'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Confirmation & Edit Modal */}
      {modalOpen && (
        <VoiceConfirmModal
          key={`${date}-${selectedCategory}-${parsedEntries.length}-${parsedTranscript.slice(0, 20)}`}
          isOpen={modalOpen}
          date={date}
          defaultCategory={selectedCategory}
          transcript={parsedTranscript}
          initialEntries={parsedEntries}
          categorySuggestions={categorySuggestions}
          activeCategories={activeCategories}
          taskPresets={taskPresets}
          outcomePresets={outcomePresets}
          recentLogs={recentLogs}
          onClose={() => setModalOpen(false)}
          onReRecord={handleReRecord}
          onConfirmSave={handleConfirmSave}
        />
      )}
    </div>
  );
};
