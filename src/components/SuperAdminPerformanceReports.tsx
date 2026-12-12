import React, { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { addDays, format, startOfMonth, startOfWeek } from 'date-fns';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Copy,
  Download,
  FileSpreadsheet,
  FolderKanban,
  History,
  Loader2,
  MessageSquareText,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import { collection, onSnapshot } from 'firebase/firestore';
import {
  DailySyncUp,
  EmployeePerformanceReport,
  Holiday,
  PerformanceCategoryBreakdown,
  PerformanceRating,
  PerformanceTaskActionItem,
  UserProfile,
  WorkLog,
} from '../types';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  deleteEmployeePerformanceReport,
  getSyncUpSession,
  saveEmployeePerformanceReport,
} from '../lib/firestoreService';
import {
  enumerateDateRange,
  formatDateShort,
  formatDuration,
  formatDurationHrs,
  formatTime12h,
  getDayOfWeekName,
  getTodayInTimezone,
  isSundayDate,
} from '../lib/dateUtils';
import {
  exportEmployeePerformanceCsv,
  exportEmployeePerformanceExcel,
  formatEmployeePerformanceMarkdown,
} from '../lib/exportUtils';

interface SuperAdminPerformanceReportsProps {
  employees: UserProfile[];
  workLogs: WorkLog[];
  dailySyncUps: DailySyncUp[];
  holidays: Holiday[];
}

interface DeterministicAuditSummary {
  submittedLogs: WorkLog[];
  draftLogs: WorkLog[];
  syncUpsInRange: DailySyncUp[];
  totalLogs: number;
  completedCount: number;
  inProgressCount: number;
  blockedCount: number;
  draftLogsCount: number;
  activeLoggedDays: number;
  expectedWorkingDays: number;
  missingWorklogDates: string[];
  draftOnlyDates: string[];
  holidayDatesSkipped: string[];
  totalPlannedMinutes: number;
  totalActualMinutes: number;
  totalBreakMinutes: number;
  completionRate: number;
  categoryBreakdown: PerformanceCategoryBreakdown[];
}

function getRatingStyles(rating: PerformanceRating): string {
  switch (rating) {
    case 'High Performer':
      return 'text-emerald-800 bg-emerald-50 border-emerald-200';
    case 'On Track':
      return 'text-blue-800 bg-blue-50 border-blue-200';
    case 'Needs Attention':
      return 'text-amber-800 bg-amber-50 border-amber-200';
    case 'Critical Gap':
      return 'text-red-800 bg-red-50 border-red-200';
    default:
      return 'text-slate-700 bg-slate-50 border-slate-200';
  }
}

export const SuperAdminPerformanceReports: React.FC<SuperAdminPerformanceReportsProps> = ({
  employees,
  workLogs,
  dailySyncUps,
  holidays,
}) => {
  const { userProfile, settings } = useAuth();
  const isSuperAdmin = userProfile?.role === 'super_admin';
  const today = getTodayInTimezone(settings.timezone);

  // Default X = Monday of current week, Y = today
  const defaultStart = useMemo(() => {
    try {
      const parsed = new Date(`${today}T00:00:00`);
      return format(startOfWeek(parsed, { weekStartsOn: 1 }), 'yyyy-MM-dd');
    } catch {
      return today;
    }
  }, [today]);

  const sortedEmployees = useMemo(() => {
    return [...employees].sort((a, b) => {
      if (a.accountStatus !== b.accountStatus) {
        return a.accountStatus === 'active' ? -1 : 1;
      }
      return a.fullName.localeCompare(b.fullName);
    });
  }, [employees]);

  const [empSearch, setEmpSearch] = useState('');
  const [empMenuOpen, setEmpMenuOpen] = useState(false);
  const [selectedEmployeeUid, setSelectedEmployeeUid] = useState<string>('');
  const [startDate, setStartDate] = useState<string>(defaultStart);
  const [endDate, setEndDate] = useState<string>(today);
  const [includeSyncUps, setIncludeSyncUps] = useState<boolean>(false);
  const [analysisMode, setAnalysisMode] = useState<'fast' | 'deep'>('fast');

  const [savedReports, setSavedReports] = useState<EmployeePerformanceReport[]>([]);
  const [reportsLoading, setReportsLoading] = useState<boolean>(true);
  const [historyFilter, setHistoryFilter] = useState<string>('');
  const [activeReportId, setActiveReportId] = useState<string | null>(null);

  const [generating, setGenerating] = useState<boolean>(false);
  const [streamStatus, setStreamStatus] = useState<string>('');
  const [reportError, setReportError] = useState<string | null>(null);
  const [copiedMarkdown, setCopiedMarkdown] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDeleteReport, setPendingDeleteReport] =
    useState<EmployeePerformanceReport | null>(null);
  const [reportClosed, setReportClosed] = useState<boolean>(false);

  const empDropdownRef = useRef<HTMLDivElement | null>(null);
  const empSearchInputRef = useRef<HTMLInputElement | null>(null);
  const savedSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!empMenuOpen) return;
    const timer = window.setTimeout(() => {
      empSearchInputRef.current?.focus();
    }, 10);
    const handlePointerDown = (e: MouseEvent) => {
      if (empDropdownRef.current && !empDropdownRef.current.contains(e.target as Node)) {
        setEmpMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEmpMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [empMenuOpen]);

  // Select initial employee once employees load
  useEffect(() => {
    if (!selectedEmployeeUid && sortedEmployees.length > 0) {
      const firstEmp =
        sortedEmployees.find((e) => e.role === 'employee' && e.accountStatus === 'active') ??
        sortedEmployees[0];
      if (firstEmp) setSelectedEmployeeUid(firstEmp.uid);
    }
  }, [sortedEmployees, selectedEmployeeUid]);

  // Realtime listener for saved Super Admin performance reports
  useEffect(() => {
    if (!isSuperAdmin) {
      setReportsLoading(false);
      return;
    }
    setReportsLoading(true);
    const unsub = onSnapshot(
      collection(db, 'performanceReports'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<EmployeePerformanceReport, 'id'>),
          }))
          .sort((a, b) => {
            const ta = a.updatedAt?.toMillis() ?? 0;
            const tb = b.updatedAt?.toMillis() ?? 0;
            if (tb !== ta) return tb - ta;
            return b.endDate.localeCompare(a.endDate);
          });
        setSavedReports(list);
        setReportsLoading(false);
      },
      (err) => {
        setReportsLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'performanceReports');
      }
    );
    return () => unsub();
  }, [isSuperAdmin]);

  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return sortedEmployees;
    return sortedEmployees.filter(
      (e) =>
        e.fullName.toLowerCase().includes(q) ||
        e.employeeId.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q) ||
        (e.department || '').toLowerCase().includes(q)
    );
  }, [sortedEmployees, empSearch]);

  const selectedEmployee = useMemo(
    () => sortedEmployees.find((e) => e.uid === selectedEmployeeUid) ?? null,
    [sortedEmployees, selectedEmployeeUid]
  );

  const isDateRangeValid = Boolean(
    startDate &&
      endDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(startDate) &&
      /^\d{4}-\d{2}-\d{2}$/.test(endDate) &&
      endDate >= startDate
  );

  const calendarDaysCount = useMemo(() => {
    if (!isDateRangeValid) return 0;
    return enumerateDateRange(startDate, endDate).length;
  }, [isDateRangeValid, startDate, endDate]);

  // Pre-compute deterministic metrics & unfilled worklog dates for selected employee + [X, Y]
  const liveAudit = useMemo<DeterministicAuditSummary>(() => {
    const empty: DeterministicAuditSummary = {
      submittedLogs: [],
      draftLogs: [],
      syncUpsInRange: [],
      totalLogs: 0,
      completedCount: 0,
      inProgressCount: 0,
      blockedCount: 0,
      draftLogsCount: 0,
      activeLoggedDays: 0,
      expectedWorkingDays: 0,
      missingWorklogDates: [],
      draftOnlyDates: [],
      holidayDatesSkipped: [],
      totalPlannedMinutes: 0,
      totalActualMinutes: 0,
      totalBreakMinutes: 0,
      completionRate: 0,
      categoryBreakdown: [],
    };
    if (!selectedEmployee || !isDateRangeValid) return empty;

    const rangeLogs = workLogs.filter(
      (l) =>
        l.employeeUid === selectedEmployee.uid && l.date >= startDate && l.date <= endDate
    );
    const submittedLogs = rangeLogs
      .filter((l) => l.entryStatus === 'Submitted')
      .sort((a, b) =>
        a.date !== b.date ? a.date.localeCompare(b.date) : a.startTime.localeCompare(b.startTime)
      );
    const draftLogs = rangeLogs.filter((l) => l.entryStatus === 'Draft');

    const syncUpsInRange = dailySyncUps
      .filter(
        (s) =>
          s.employeeUid === selectedEmployee.uid && s.date >= startDate && s.date <= endDate
      )
      .sort((a, b) => a.date.localeCompare(b.date));

    const submittedByDate = new Set(submittedLogs.map((l) => l.date));
    const draftByDate = new Set(draftLogs.map((l) => l.date));
    const activeHolidayDates = new Set(
      holidays.filter((h) => h.active).map((h) => h.date)
    );

    const allDates = enumerateDateRange(startDate, endDate).slice(0, 180);
    const missingWorklogDates: string[] = [];
    const draftOnlyDates: string[] = [];
    const holidayDatesSkipped: string[] = [];
    let expectedWorkingDays = 0;

    allDates.forEach((d) => {
      if (isSundayDate(d) || activeHolidayDates.has(d)) {
        holidayDatesSkipped.push(d);
        return;
      }
      expectedWorkingDays += 1;
      if (!submittedByDate.has(d)) {
        missingWorklogDates.push(d);
        if (draftByDate.has(d)) {
          draftOnlyDates.push(d);
        }
      }
    });

    const completedCount = submittedLogs.filter((l) => l.status === 'Completed').length;
    const inProgressCount = submittedLogs.filter((l) => l.status === 'In Progress').length;
    const blockedCount = submittedLogs.filter(
      (l) => l.status === 'Blocked' || l.status === 'On Hold'
    ).length;

    const totalPlannedMinutes = submittedLogs.reduce((acc, l) => acc + (l.plannedMinutes || 0), 0);
    const totalActualMinutes = submittedLogs.reduce((acc, l) => acc + (l.actualMinutes || 0), 0);
    const totalBreakMinutes = submittedLogs.reduce((acc, l) => acc + (l.breakMinutes || 0), 0);
    const completionRate =
      submittedLogs.length > 0 ? Math.round((completedCount / submittedLogs.length) * 100) : 0;

    const catMap = new Map<string, PerformanceCategoryBreakdown>();
    submittedLogs.forEach((l) => {
      const catName = (l.categoryName || 'General').trim() || 'General';
      const existing = catMap.get(catName);
      if (existing) {
        existing.entryCount += 1;
        existing.actualMinutes += l.actualMinutes || 0;
        existing.plannedMinutes += l.plannedMinutes || 0;
      } else {
        catMap.set(catName, {
          categoryName: catName,
          entryCount: 1,
          actualMinutes: l.actualMinutes || 0,
          plannedMinutes: l.plannedMinutes || 0,
        });
      }
    });
    const categoryBreakdown = Array.from(catMap.values()).sort(
      (a, b) => b.actualMinutes - a.actualMinutes || b.entryCount - a.entryCount
    );

    return {
      submittedLogs,
      draftLogs,
      syncUpsInRange,
      totalLogs: submittedLogs.length,
      completedCount,
      inProgressCount,
      blockedCount,
      draftLogsCount: draftLogs.length,
      activeLoggedDays: submittedByDate.size,
      expectedWorkingDays,
      missingWorklogDates,
      draftOnlyDates,
      holidayDatesSkipped,
      totalPlannedMinutes,
      totalActualMinutes,
      totalBreakMinutes,
      completionRate,
      categoryBreakdown,
    };
  }, [selectedEmployee, isDateRangeValid, workLogs, dailySyncUps, holidays, startDate, endDate]);

  const targetReportId = useMemo(() => {
    if (!selectedEmployee || !isDateRangeValid) return '';
    return `${selectedEmployee.uid}_${startDate}_${endDate}_${includeSyncUps ? 'sync' : 'logs'}`;
  }, [selectedEmployee, isDateRangeValid, startDate, endDate, includeSyncUps]);

  const displayedReport = useMemo(() => {
    if (reportClosed) return null;
    if (activeReportId) {
      const found = savedReports.find((r) => r.id === activeReportId);
      if (found) return found;
    }
    if (targetReportId) {
      return savedReports.find((r) => r.id === targetReportId) ?? null;
    }
    return null;
  }, [reportClosed, activeReportId, targetReportId, savedReports]);

  const displayedReportRawLogs = useMemo(() => {
    if (!displayedReport) return [];
    return workLogs
      .filter(
        (l) =>
          l.employeeUid === displayedReport.employeeUid &&
          l.date >= displayedReport.startDate &&
          l.date <= displayedReport.endDate &&
          l.entryStatus === 'Submitted'
      )
      .sort((a, b) =>
        a.date !== b.date ? a.date.localeCompare(b.date) : a.startTime.localeCompare(b.startTime)
      );
  }, [displayedReport, workLogs]);

  const filteredSavedReports = useMemo(() => {
    const q = historyFilter.trim().toLowerCase();
    if (!q) return savedReports;
    return savedReports.filter(
      (r) =>
        r.employeeName.toLowerCase().includes(q) ||
        r.employeeId.toLowerCase().includes(q) ||
        r.startDate.includes(q) ||
        r.endDate.includes(q)
    );
  }, [savedReports, historyFilter]);

  const applyQuickPreset = (preset: 'this-week' | 'last-week' | 'last-14' | 'this-month') => {
    const base = new Date(`${today}T00:00:00`);
    if (preset === 'this-week') {
      setStartDate(format(startOfWeek(base, { weekStartsOn: 1 }), 'yyyy-MM-dd'));
      setEndDate(today);
    } else if (preset === 'last-week') {
      const thisMon = startOfWeek(base, { weekStartsOn: 1 });
      const lastMon = addDays(thisMon, -7);
      const lastSun = addDays(thisMon, -1);
      setStartDate(format(lastMon, 'yyyy-MM-dd'));
      setEndDate(format(lastSun, 'yyyy-MM-dd'));
    } else if (preset === 'last-14') {
      setStartDate(format(addDays(base, -13), 'yyyy-MM-dd'));
      setEndDate(today);
    } else if (preset === 'this-month') {
      setStartDate(format(startOfMonth(base), 'yyyy-MM-dd'));
      setEndDate(today);
    }
    setReportError(null);
    setReportClosed(false);
  };

  const handleGenerateReport = async () => {
    if (!userProfile || !isSuperAdmin || !selectedEmployee) return;
    if (!isDateRangeValid) {
      const msg = 'Please select a valid From (X) and To (Y) date range where To >= From.';
      setReportError(msg);
      toast.error(msg);
      return;
    }
    if (calendarDaysCount > 180) {
      const msg = 'Please limit the performance report range to 180 days or fewer.';
      setReportError(msg);
      toast.error(msg);
      return;
    }
    if (
      liveAudit.totalLogs === 0 &&
      liveAudit.missingWorklogDates.length === 0 &&
      (!includeSyncUps || liveAudit.syncUpsInRange.length === 0)
    ) {
      const msg = `No work logs, sync-ups, or unfilled working dates found for ${selectedEmployee.fullName} in this range.`;
      setReportError(msg);
      toast.error(msg);
      return;
    }

    const periodLabel = `${formatDateShort(startDate)} – ${formatDateShort(endDate)}`;

    setGenerating(true);
    setReportClosed(false);
    setReportError(null);
    setStreamStatus(
      analysisMode === 'fast'
        ? `Analyzing ${liveAudit.totalLogs} work log(s) & ${liveAudit.missingWorklogDates.length} missing day(s) with Fast AI...`
        : `Running deep performance audit for ${selectedEmployee.fullName}...`
    );

    try {
      const resp = await fetch('/api/reports/employee-performance?stream=1', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
        },
        body: JSON.stringify({
          analysisMode,
          stream: true,
          includeSyncUps,
          employeeName: selectedEmployee.fullName,
          employeeId: selectedEmployee.employeeId,
          department: selectedEmployee.department || '',
          startDate,
          endDate,
          periodLabel,
          metrics: {
            totalLogs: liveAudit.totalLogs,
            completedCount: liveAudit.completedCount,
            inProgressCount: liveAudit.inProgressCount,
            blockedCount: liveAudit.blockedCount,
            draftLogsCount: liveAudit.draftLogsCount,
            activeLoggedDays: liveAudit.activeLoggedDays,
            expectedWorkingDays: liveAudit.expectedWorkingDays,
            missingWorklogDates: liveAudit.missingWorklogDates,
            draftOnlyDates: liveAudit.draftOnlyDates,
            holidayDatesSkipped: liveAudit.holidayDatesSkipped,
            totalPlannedMinutes: liveAudit.totalPlannedMinutes,
            totalActualMinutes: liveAudit.totalActualMinutes,
            totalBreakMinutes: liveAudit.totalBreakMinutes,
            completionRate: liveAudit.completionRate,
            categoryBreakdown: liveAudit.categoryBreakdown,
          },
          workLogs: liveAudit.submittedLogs.map((l) => ({
            date: l.date,
            categoryName: l.categoryName,
            tasks: l.tasks,
            outcome: l.customOutcome || l.outcome || '',
            status: l.status,
            plannedMinutes: l.plannedMinutes,
            actualMinutes: l.actualMinutes,
            startTime: l.startTime,
            endTime: l.endTime,
          })),
          syncUps: includeSyncUps
            ? liveAudit.syncUpsInRange.map((s) => ({
                date: s.date,
                session: getSyncUpSession(s),
                tasksText: s.tasksText,
              }))
            : [],
        }),
      });

      type AiReportPayload = {
        performanceRating: PerformanceRating;
        executiveSummary: string;
        tasksAndActionsDone: PerformanceTaskActionItem[];
        keyOutcomes: string[];
        missingDatesNote: string;
        syncUpAlignmentSummary: string;
        strengths: string[];
        improvementAreas: string[];
        managerFollowUps: string[];
        generatedAt: string;
      };

      let generatedAi: AiReportPayload | undefined;
      const contentType = resp.headers.get('content-type') || '';

      if (contentType.includes('text/event-stream') && resp.body) {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const processBlock = (block: string) => {
          const lines = block.split('\n');
          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
          }
          if (dataLines.length === 0) return;
          const parsed = JSON.parse(dataLines.join('\n')) as {
            stage?: string;
            chars?: number;
            logCount?: number;
            report?: AiReportPayload;
            error?: string;
          };

          if (eventName === 'status') {
            if (parsed.stage === 'fallback') {
              setStreamStatus('Primary model busy, switching to backup model...');
            } else {
              setStreamStatus(
                `Analyzing ${parsed.logCount ?? liveAudit.totalLogs} work log(s)...`
              );
            }
          } else if (eventName === 'progress') {
            setStreamStatus(
              `Drafting report (${Math.max(1, Math.round((parsed.chars || 0) / 100) / 10)}k chars received)...`
            );
          } else if (eventName === 'complete' && parsed.report) {
            generatedAi = parsed.report;
          } else if (eventName === 'error') {
            throw new Error(parsed.error || 'Failed to generate employee performance report.');
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let sepIdx = buffer.indexOf('\n\n');
          while (sepIdx !== -1) {
            const block = buffer.slice(0, sepIdx).trim();
            buffer = buffer.slice(sepIdx + 2);
            if (block) processBlock(block);
            sepIdx = buffer.indexOf('\n\n');
          }
        }
        if (buffer.trim()) processBlock(buffer.trim());
      } else {
        const data = (await resp.json().catch(() => ({}))) as {
          report?: AiReportPayload;
          error?: string;
        };
        if (!resp.ok || !data.report) {
          throw new Error(data.error || 'Failed to generate employee performance report.');
        }
        generatedAi = data.report;
      }

      if (!generatedAi) {
        throw new Error('Failed to generate employee performance report.');
      }

      setStreamStatus('Saving performance report to Firestore...');
      const existingMatch = savedReports.find((r) => r.id === targetReportId);
      await saveEmployeePerformanceReport({
        reportId: targetReportId,
        isExisting: Boolean(existingMatch),
        report: {
          employeeUid: selectedEmployee.uid,
          employeeName: selectedEmployee.fullName,
          employeeId: selectedEmployee.employeeId,
          department: selectedEmployee.department || '',
          startDate,
          endDate,
          periodLabel,
          includeSyncUps,
          syncUpCount: includeSyncUps ? liveAudit.syncUpsInRange.length : 0,
          totalLogs: liveAudit.totalLogs,
          completedCount: liveAudit.completedCount,
          inProgressCount: liveAudit.inProgressCount,
          blockedCount: liveAudit.blockedCount,
          draftLogsCount: liveAudit.draftLogsCount,
          activeLoggedDays: liveAudit.activeLoggedDays,
          expectedWorkingDays: liveAudit.expectedWorkingDays,
          missingWorklogDates: liveAudit.missingWorklogDates,
          draftOnlyDates: liveAudit.draftOnlyDates,
          holidayDatesSkipped: liveAudit.holidayDatesSkipped,
          totalPlannedMinutes: liveAudit.totalPlannedMinutes,
          totalActualMinutes: liveAudit.totalActualMinutes,
          totalBreakMinutes: liveAudit.totalBreakMinutes,
          completionRate: liveAudit.completionRate,
          categoryBreakdown: liveAudit.categoryBreakdown,
          performanceRating: generatedAi.performanceRating,
          executiveSummary: generatedAi.executiveSummary,
          tasksAndActionsDone: generatedAi.tasksAndActionsDone,
          keyOutcomes: generatedAi.keyOutcomes,
          missingDatesNote: generatedAi.missingDatesNote,
          syncUpAlignmentSummary: generatedAi.syncUpAlignmentSummary,
          strengths: generatedAi.strengths,
          improvementAreas: generatedAi.improvementAreas,
          managerFollowUps: generatedAi.managerFollowUps,
          generatedByUid: userProfile.uid,
          generatedByName: userProfile.fullName,
          generatedAt: generatedAi.generatedAt,
        },
      });
      setActiveReportId(targetReportId);
      toast.success(`Performance report generated and saved for ${selectedEmployee.fullName}.`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to generate employee performance report.';
      setReportError(msg);
      toast.error(msg);
    } finally {
      setGenerating(false);
      setStreamStatus('');
    }
  };

  const handleSelectSavedReport = (rep: EmployeePerformanceReport) => {
    setActiveReportId(rep.id);
    setSelectedEmployeeUid(rep.employeeUid);
    setStartDate(rep.startDate);
    setEndDate(rep.endDate);
    setIncludeSyncUps(rep.includeSyncUps);
    setReportError(null);
    setReportClosed(false);
  };

  const confirmDeleteSavedReport = async () => {
    if (!pendingDeleteReport) return;
    const target = pendingDeleteReport;
    setDeletingId(target.id);
    try {
      await deleteEmployeePerformanceReport(target.id);
      if (activeReportId === target.id) setActiveReportId(null);
      toast.success('Performance report deleted.');
      setPendingDeleteReport(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete performance report.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyMarkdown = async (rep: EmployeePerformanceReport) => {
    const md = formatEmployeePerformanceMarkdown(rep, displayedReportRawLogs);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedMarkdown(true);
      toast.success('Performance report Markdown copied.');
      window.setTimeout(() => setCopiedMarkdown(false), 2000);
    } catch {
      toast.error('Failed to copy report to clipboard.');
    }
  };

  if (!isSuperAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <AlertCircle className="w-8 h-8 text-red-600 mx-auto mb-2" />
        <h2 className="text-base font-semibold text-slate-900">Super Admin Access Required</h2>
        <p className="text-sm text-slate-500 mt-1">
          Only Super Admins can generate or view individual Employee Performance Reports.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Decluttered Configuration & Employee Selection Card */}
      <section className="bg-white border border-slate-200 rounded-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              AI Employee Performance Report Generator
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Analyze tasks, actions, unfilled worklog dates, and optional Daily Sync-Ups for any employee.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                savedSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5 text-slate-500" />
              <span>Saved Reports ({savedReports.length})</span>
            </button>

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setAnalysisMode('fast')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  analysisMode === 'fast'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Fast AI
              </button>
              <button
                type="button"
                onClick={() => setAnalysisMode('deep')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  analysisMode === 'deep'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Deep Audit
              </button>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {/* Primary Controls: Searchable Employee Dropdown + From Date + To Date */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
            {/* Searchable Employee Combobox */}
            <div ref={empDropdownRef} className="lg:col-span-5 relative">
              <label
                id="perf-emp-label"
                className="block text-xs font-medium text-slate-600 mb-1.5"
              >
                Employee
              </label>
              <button
                type="button"
                aria-labelledby="perf-emp-label"
                aria-expanded={empMenuOpen}
                onClick={() => setEmpMenuOpen((prev) => !prev)}
                className="w-full px-3.5 py-2 text-left text-sm bg-white border border-slate-300 rounded-lg hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 flex items-center justify-between gap-2 min-h-[40px]"
              >
                <div className="min-w-0 flex items-center gap-2 truncate">
                  {selectedEmployee ? (
                    <>
                      <span className="font-medium text-slate-900 truncate">
                        {selectedEmployee.fullName}
                      </span>
                      <span className="text-xs font-mono text-slate-500 shrink-0">
                        {selectedEmployee.employeeId}
                        {selectedEmployee.department ? ` · ${selectedEmployee.department}` : ''}
                      </span>
                    </>
                  ) : (
                    <span className="text-slate-400">Select an employee...</span>
                  )}
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                    empMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {empMenuOpen && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg z-30 overflow-hidden">
                  <div className="p-2.5 border-b border-slate-100 flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        ref={empSearchInputRef}
                        type="text"
                        value={empSearch}
                        onChange={(e) => setEmpSearch(e.target.value)}
                        placeholder="Search name, ID, email, or dept..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                      {filteredEmployees.length}/{sortedEmployees.length}
                    </span>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {filteredEmployees.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        No matching employees found.
                      </div>
                    ) : (
                      filteredEmployees.map((emp) => {
                        const isSelected = emp.uid === selectedEmployeeUid;
                        return (
                          <button
                            key={emp.uid}
                            type="button"
                            onClick={() => {
                              setSelectedEmployeeUid(emp.uid);
                              setActiveReportId(null);
                              setReportClosed(false);
                              setReportError(null);
                              setEmpMenuOpen(false);
                              setEmpSearch('');
                            }}
                            className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-3 transition-colors ${
                              isSelected
                                ? 'bg-blue-50 text-blue-900'
                                : 'hover:bg-slate-50 text-slate-800'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium truncate">
                                {emp.fullName}
                                {emp.accountStatus === 'inactive' ? ' (Inactive)' : ''}
                              </p>
                              <p className="text-xs text-slate-500 font-mono truncate">
                                {emp.employeeId}
                                {emp.department ? ` · ${emp.department}` : ''}
                                {emp.role !== 'employee' ? ` · ${emp.role.replace('_', ' ')}` : ''}
                              </p>
                            </div>
                            {isSelected && <Check className="w-4 h-4 text-blue-700 shrink-0" />}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Period From X -> To Y + Inline Quick Presets */}
            <div className="lg:col-span-7 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600">Period (From X to Y)</span>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => applyQuickPreset('this-week')}
                    className="px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors whitespace-nowrap"
                  >
                    This Week
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickPreset('last-week')}
                    className="px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors whitespace-nowrap"
                  >
                    Last Week
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickPreset('last-14')}
                    className="px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors whitespace-nowrap"
                  >
                    Last 14 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickPreset('this-month')}
                    className="px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors whitespace-nowrap"
                  >
                    This Month
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="relative">
                  <label htmlFor="perf-start-date" className="sr-only">
                    From Date (X)
                  </label>
                  <span className="text-[11px] font-medium text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                    From
                  </span>
                  <input
                    id="perf-start-date"
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      setActiveReportId(null);
                      setReportClosed(false);
                      setReportError(null);
                    }}
                    className="w-full pl-12 pr-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[40px]"
                  />
                </div>
                <div className="relative">
                  <label htmlFor="perf-end-date" className="sr-only">
                    To Date (Y)
                  </label>
                  <span className="text-[11px] font-medium text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                    To
                  </span>
                  <input
                    id="perf-end-date"
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setActiveReportId(null);
                      setReportClosed(false);
                      setReportError(null);
                    }}
                    className="w-full pl-9 pr-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[40px]"
                  />
                </div>
              </div>
            </div>
          </div>

          {!isDateRangeValid && (
            <p className="text-xs text-red-700 font-medium">
              To Date (Y) must be on or after From Date (X).
            </p>
          )}

          {/* Calm Footer Row: Sync-Up Option + Inline Pre-Flight Summary + CTA */}
          <div className="pt-4 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-2">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeSyncUps}
                  onChange={(e) => {
                    setIncludeSyncUps(e.target.checked);
                    setActiveReportId(null);
                    setReportClosed(false);
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span className="text-sm font-medium text-slate-800">
                  Include Daily Sync-Ups (Morning &amp; Evening)
                </span>
                {selectedEmployee && isDateRangeValid && (
                  <span className="text-xs font-mono text-slate-500">
                    ({liveAudit.syncUpsInRange.length} in range)
                  </span>
                )}
              </label>

              {selectedEmployee && isDateRangeValid && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 font-mono tabular-nums">
                  <span>
                    Logs: <strong className="text-slate-900">{liveAudit.totalLogs}</strong>
                  </span>
                  <span>
                    Actual / Planned:{' '}
                    <strong className="text-slate-900">
                      {formatDuration(liveAudit.totalActualMinutes)}
                    </strong>{' '}
                    / {formatDuration(liveAudit.totalPlannedMinutes)}
                  </span>
                  <span>
                    Working Days:{' '}
                    <strong className="text-slate-900">
                      {liveAudit.activeLoggedDays}/{liveAudit.expectedWorkingDays}
                    </strong>
                  </span>
                  <span
                    className={
                      liveAudit.missingWorklogDates.length > 0
                        ? 'text-red-700 font-semibold'
                        : 'text-emerald-700 font-medium'
                    }
                  >
                    Unfilled Days: {liveAudit.missingWorklogDates.length}
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={generating || !selectedEmployee || !isDateRangeValid}
              onClick={() => void handleGenerateReport()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Generating Report...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  {displayedReport && displayedReport.id === targetReportId
                    ? 'Regenerate Performance Report'
                    : 'Generate Performance Report'}
                </>
              )}
            </button>
          </div>

          {generating && streamStatus && (
            <div className="p-3.5 rounded-lg bg-blue-50 border border-blue-200 flex items-center gap-2.5 text-xs font-medium text-blue-900">
              <Loader2 className="w-4 h-4 animate-spin text-blue-700 shrink-0" />
              <span>{streamStatus}</span>
            </div>
          )}

          {reportError && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-sm text-red-800">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{reportError}</span>
            </div>
          )}
        </div>
      </section>

      {/* Full-Width Active Performance Report Display */}
      <div className="space-y-6">
        {!displayedReport ? (
          <section className="bg-white border border-slate-200 rounded-xl p-10 text-center">
            <ClipboardCheck className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-slate-900">
              No Performance Report Selected
            </h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto mt-1">
              Select an employee and date range above, then click{' '}
              <span className="font-medium text-slate-700">Generate Performance Report</span> — or
              open any saved report below.
            </p>
          </section>
        ) : (
            <div className="space-y-6">
              {/* Report Header + Export Controls */}
              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-slate-200 pb-5">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-lg font-bold text-slate-900">
                        {displayedReport.employeeName}
                      </h3>
                      <span
                        className={`px-2.5 py-0.5 text-xs font-semibold border rounded-md ${getRatingStyles(
                          displayedReport.performanceRating
                        )}`}
                      >
                        {displayedReport.performanceRating}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 font-mono">
                      {displayedReport.employeeId}
                      {displayedReport.department ? ` · ${displayedReport.department}` : ''}
                      {' · '}
                      {displayedReport.periodLabel} ({displayedReport.startDate} to{' '}
                      {displayedReport.endDate})
                    </p>
                    <p className="text-xs text-slate-500">
                      Generated by {displayedReport.generatedByName} · Sync-Ups:{' '}
                      <span className="font-medium text-slate-700">
                        {displayedReport.includeSyncUps
                          ? `Included (${displayedReport.syncUpCount})`
                          : 'Excluded'}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyMarkdown(displayedReport)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                    >
                      {copiedMarkdown ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Markdown
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        exportEmployeePerformanceCsv(displayedReport, displayedReportRawLogs)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        exportEmployeePerformanceExcel(displayedReport, displayedReportRawLogs)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Excel
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === displayedReport.id}
                      onClick={() => setPendingDeleteReport(displayedReport)}
                      title="Delete saved report"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 whitespace-nowrap disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveReportId(null);
                        setReportClosed(true);
                      }}
                      title="Close report"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      Close
                    </button>
                  </div>
                </div>

                {/* 4-Column Tabular KPI Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="border border-slate-200 rounded-lg p-3.5">
                    <p className="text-xs font-medium text-slate-500">Actual / Planned Hours</p>
                    <p className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-1">
                      {formatDuration(displayedReport.totalActualMinutes)}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      Planned {formatDuration(displayedReport.totalPlannedMinutes)}
                    </p>
                  </div>
                  <div className="border border-slate-200 rounded-lg p-3.5">
                    <p className="text-xs font-medium text-slate-500">Submitted Tasks</p>
                    <p className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-1">
                      {displayedReport.totalLogs}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {displayedReport.completionRate}% completed ({displayedReport.completedCount}/
                      {displayedReport.totalLogs})
                    </p>
                  </div>
                  <div className="border border-slate-200 rounded-lg p-3.5">
                    <p className="text-xs font-medium text-slate-500">Working Days Logged</p>
                    <p className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-1">
                      {displayedReport.activeLoggedDays} / {displayedReport.expectedWorkingDays}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {displayedReport.holidayDatesSkipped.length} holiday/Sun skipped
                    </p>
                  </div>
                  <div
                    className={`border rounded-lg p-3.5 ${
                      displayedReport.missingWorklogDates.length > 0
                        ? 'border-red-200 bg-red-50/40'
                        : 'border-emerald-200 bg-emerald-50/40'
                    }`}
                  >
                    <p
                      className={`text-xs font-medium ${
                        displayedReport.missingWorklogDates.length > 0
                          ? 'text-red-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      Unfilled Dates (till {formatDateShort(displayedReport.endDate)})
                    </p>
                    <p
                      className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                        displayedReport.missingWorklogDates.length > 0
                          ? 'text-red-800'
                          : 'text-emerald-800'
                      }`}
                    >
                      {displayedReport.missingWorklogDates.length}
                    </p>
                    <p className="text-xs text-slate-600 font-mono tabular-nums mt-0.5">
                      {displayedReport.draftOnlyDates.length > 0
                        ? `${displayedReport.draftOnlyDates.length} draft-only`
                        : displayedReport.missingWorklogDates.length === 0
                          ? '100% filled'
                          : 'Needs follow-up'}
                    </p>
                  </div>
                </div>

                {/* Executive Summary */}
                <div className="space-y-1.5">
                  <h4 className="text-xs font-semibold text-slate-600">Executive Summary</h4>
                  <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                    {displayedReport.executiveSummary}
                  </p>
                </div>

                {/* Unfilled Worklog Dates & Compliance Audit */}
                <div
                  className={`border rounded-lg p-4 space-y-3 ${
                    displayedReport.missingWorklogDates.length > 0
                      ? 'border-red-200 bg-red-50/30'
                      : 'border-emerald-200 bg-emerald-50/30'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {displayedReport.missingWorklogDates.length > 0 ? (
                      <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    )}
                    <h4 className="text-xs font-semibold text-slate-900">
                      Worklog Compliance &amp; Missing Dates Audit ({displayedReport.startDate} to{' '}
                      {displayedReport.endDate})
                    </h4>
                  </div>

                  {displayedReport.missingDatesNote && (
                    <p className="text-xs sm:text-sm text-slate-800 leading-relaxed">
                      {displayedReport.missingDatesNote}
                    </p>
                  )}

                  {displayedReport.missingWorklogDates.length > 0 ? (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-red-800">
                        Unfilled Working Dates ({displayedReport.missingWorklogDates.length}):
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                        {displayedReport.missingWorklogDates.map((d) => {
                          const isDraftOnly = displayedReport.draftOnlyDates.includes(d);
                          return (
                            <div
                              key={d}
                              className="px-2.5 py-1.5 bg-white border border-red-200 rounded-md text-xs font-mono tabular-nums text-red-900"
                            >
                              <div>{formatDateShort(d)}</div>
                              <div className="text-[11px] text-red-700 font-sans">
                                {getDayOfWeekName(d)}
                                {isDraftOnly ? ' · Draft only' : ' · Not filled'}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs font-medium text-emerald-800">
                      All expected working days between {formatDateShort(displayedReport.startDate)}{' '}
                      and {formatDateShort(displayedReport.endDate)} have submitted work logs.
                    </p>
                  )}
                </div>
              </section>

              {/* Tasks & Actions Done Section */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-blue-700" />
                    <h4 className="text-sm font-semibold text-slate-900">
                      Tasks &amp; Actions Done in This Period
                    </h4>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {displayedReport.tasksAndActionsDone.length} focus area(s)
                  </span>
                </div>

                {displayedReport.tasksAndActionsDone.length === 0 ? (
                  <div className="p-6 text-sm text-slate-500">
                    No submitted tasks were recorded by {displayedReport.employeeName} in this date range.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {displayedReport.tasksAndActionsDone.map((item, idx) => (
                      <div key={idx} className="p-5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h5 className="text-sm font-semibold text-slate-900">
                            {item.taskSummary}
                          </h5>
                          <span className="text-xs text-slate-500 font-medium">
                            {item.categoryName} · {item.statusSummary}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-700">
                          <span className="font-semibold text-slate-900">Actions Taken: </span>
                          {item.actionsTaken}
                        </p>
                        <p className="text-xs sm:text-sm text-slate-700">
                          <span className="font-semibold text-slate-900">Outcome Delivered: </span>
                          {item.outcomeDelivered}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Category Hours Breakdown + Key Outcomes */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
                    <FolderKanban className="w-4 h-4 text-slate-500" />
                    <h4 className="text-sm font-semibold text-slate-900">Category Time Split</h4>
                  </div>
                  {displayedReport.categoryBreakdown.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500">No category hours logged.</div>
                  ) : (
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                          <th className="py-2 px-4">Category</th>
                          <th className="py-2 px-4 text-right">Logs</th>
                          <th className="py-2 px-4 text-right">Actual</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
                        {displayedReport.categoryBreakdown.map((cat) => (
                          <tr key={cat.categoryName}>
                            <td className="py-2.5 px-4 font-medium text-slate-900">
                              {cat.categoryName}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                              {cat.entryCount}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                              {formatDuration(cat.actualMinutes)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>

                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
                    <Award className="w-4 h-4 text-emerald-700" />
                    <h4 className="text-sm font-semibold text-slate-900">Key Outcomes</h4>
                  </div>
                  {displayedReport.keyOutcomes.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500">No delivered outcomes recorded.</div>
                  ) : (
                    <ul className="p-5 space-y-2 text-xs sm:text-sm text-slate-700 list-disc pl-8">
                      {displayedReport.keyOutcomes.map((ko, i) => (
                        <li key={i}>{ko}</li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {/* Optional Daily Sync-Up Alignment */}
              {displayedReport.includeSyncUps && displayedReport.syncUpAlignmentSummary && (
                <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                  <div className="flex items-center gap-2">
                    <MessageSquareText className="w-4 h-4 text-blue-700" />
                    <h4 className="text-sm font-semibold text-slate-900">
                      Daily Sync-Up vs Work Log Alignment
                    </h4>
                  </div>
                  <p className="text-sm text-slate-700 leading-relaxed">
                    {displayedReport.syncUpAlignmentSummary}
                  </p>
                </section>
              )}

              {/* Strengths, Improvement Areas, Super Admin Follow-Ups */}
              <section className="bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-emerald-800">Strengths</h4>
                  <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 list-disc pl-4">
                    {displayedReport.strengths.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-amber-800">Improvement Areas</h4>
                  <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 list-disc pl-4">
                    {displayedReport.improvementAreas.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-blue-800">Super Admin Follow-Ups</h4>
                  <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 list-disc pl-4">
                    {displayedReport.managerFollowUps.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </div>
              </section>

              {/* Underlying Submitted Work Logs */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-slate-900">
                    Underlying Submitted Work Logs ({displayedReportRawLogs.length})
                  </h4>
                  <span className="text-xs font-mono text-slate-500">
                    {displayedReport.startDate} to {displayedReport.endDate}
                  </span>
                </div>
                {displayedReportRawLogs.length === 0 ? (
                  <div className="p-6 text-xs sm:text-sm text-slate-500">
                    No submitted work logs exist in this period.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                          <th className="py-2.5 px-4">Date</th>
                          <th className="py-2.5 px-4">Category</th>
                          <th className="py-2.5 px-4">Tasks &amp; Outcome</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4 text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
                        {displayedReportRawLogs.map((log) => (
                          <tr key={log.id} className="align-top hover:bg-slate-50/70">
                            <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap text-slate-700">
                              <div>{formatDateShort(log.date)}</div>
                              {log.startTime && log.endTime && (
                                <div className="text-[11px] text-slate-500">
                                  {formatTime12h(log.startTime)}–{formatTime12h(log.endTime)}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                              {log.categoryName}
                            </td>
                            <td className="py-2.5 px-4 text-slate-700 space-y-1">
                              <p className="font-medium text-slate-900">{log.tasks}</p>
                              {(log.customOutcome || log.outcome) && (
                                <p className="text-xs text-slate-600">
                                  Outcome: {log.customOutcome || log.outcome}
                                </p>
                              )}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap text-slate-700">
                              {log.status}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap text-slate-900">
                              {formatDurationHrs(log.actualMinutes)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
        )}
      </div>

      {/* Saved Reports History Section (Full Width Below Report) */}
      <section
        id="saved-performance-reports"
        ref={savedSectionRef}
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-slate-500" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Saved Performance Reports ({savedReports.length})
              </h3>
              <p className="text-xs text-slate-500">
                Click any saved performance report to view it in full width above.
              </p>
            </div>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={historyFilter}
              onChange={(e) => setHistoryFilter(e.target.value)}
              placeholder="Filter saved reports..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {reportsLoading ? (
          <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-20 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredSavedReports.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            <CalendarDays className="w-6 h-6 text-slate-300 mx-auto mb-2" />
            No saved performance reports yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredSavedReports.map((rep) => {
              const isActive = displayedReport?.id === rep.id;
              return (
                <div
                  key={rep.id}
                  className={`px-6 py-3.5 transition-colors flex flex-wrap items-center justify-between gap-4 ${
                    isActive ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectSavedReport(rep);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="text-left min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-4"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {rep.employeeName}
                        </span>
                        <span className="text-xs font-mono text-slate-500">{rep.employeeId}</span>
                        <span
                          className={`px-2 py-0.5 text-[11px] font-medium border rounded ${getRatingStyles(
                            rep.performanceRating
                          )}`}
                        >
                          {rep.performanceRating}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-slate-500 mt-0.5">
                        {rep.startDate} → {rep.endDate} · {rep.totalLogs} logs ·{' '}
                        <span
                          className={
                            rep.missingWorklogDates.length > 0
                              ? 'text-red-700 font-medium'
                              : 'text-emerald-700 font-medium'
                          }
                        >
                          {rep.missingWorklogDates.length} missing day(s)
                        </span>
                        {rep.includeSyncUps ? ' · +Sync-Ups' : ''}
                      </p>
                    </div>
                    <span className="text-xs font-medium text-blue-700 shrink-0">
                      {isActive ? 'Viewing Above' : 'Open Report'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={deletingId === rep.id}
                    onClick={() => setPendingDeleteReport(rep)}
                    title="Delete saved report"
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50 shrink-0 disabled:opacity-40"
                  >
                    {deletingId === rep.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Delete Confirmation Modal */}
      {pendingDeleteReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
          onClick={() => {
            if (!deletingId) setPendingDeleteReport(null);
          }}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-md w-full p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-600" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900">
                  Delete Performance Report?
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  This will permanently delete the saved report for{' '}
                  <span className="font-medium text-slate-900">
                    {pendingDeleteReport.employeeName}
                  </span>{' '}
                  ({pendingDeleteReport.employeeId}) covering{' '}
                  <span className="font-mono text-slate-800">
                    {pendingDeleteReport.startDate} → {pendingDeleteReport.endDate}
                  </span>
                  .
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setPendingDeleteReport(null)}
                className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => void confirmDeleteSavedReport()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50"
              >
                {deletingId ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Report
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
