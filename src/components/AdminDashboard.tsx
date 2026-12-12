import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { eachDayOfInterval, format, startOfWeek, subDays } from 'date-fns';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { DailySyncUp, UserProfile, WorkLog } from '../types';
import { useAuth } from '../contexts/AuthContext';
import {
  formatDateLong,
  formatDateShort,
  formatDuration,
  formatTime12h,
  getDayOfWeekName,
  getTodayInTimezone,
} from '../lib/dateUtils';
import { adminUpdateEmployeeStatus, getSyncUpSession } from '../lib/firestoreService';
import {
  fetchGoogleSheetsStatus,
  syncEmployeesToGoogleSheets,
} from '../lib/googleSheetsService';

interface AdminDashboardProps {
  employees: UserProfile[];
  workLogs: WorkLog[];
  dailySyncUps?: DailySyncUp[];
  showEmployeesTableOnly?: boolean;
  onInspectEmployeeWorkLogs?: (employeeUid: string) => void;
  onInspectEmployeeSyncUps?: (employeeUid: string) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  employees,
  workLogs,
  dailySyncUps = [],
  showEmployeesTableOnly = false,
  onInspectEmployeeWorkLogs,
  onInspectEmployeeSyncUps,
}) => {
  const { userProfile, settings, holidays } = useAuth();
  const today = getTodayInTimezone(settings.timezone);
  const isAdminUser =
    userProfile?.role === 'admin' || userProfile?.role === 'super_admin';

  const [activityGranularity, setActivityGranularity] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [empSearch, setEmpSearch] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState<UserProfile | null>(null);
  const [statusUpdatingUid, setStatusUpdatingUid] = useState<string | null>(null);

  // Google Sheets Sync state (Admins only)
  const [sheetsConfigured, setSheetsConfigured] = useState<boolean | null>(null);
  const [sheetViewUrl, setSheetViewUrl] = useState<string>('');
  const [syncingSheets, setSyncingSheets] = useState(false);
  const [syncProgress, setSyncProgress] = useState<{ completed: number; total: number } | null>(null);
  const [syncMessage, setSyncMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!isAdminUser || showEmployeesTableOnly) return;
    let active = true;
    void fetchGoogleSheetsStatus({ includeUrl: true }).then((status) => {
      if (!active) return;
      setSheetsConfigured(status.configured);
      if (status.sheetViewUrl) setSheetViewUrl(status.sheetViewUrl);
    });
    return () => {
      active = false;
    };
  }, [isAdminUser, showEmployeesTableOnly]);

  const submittedLogs = useMemo(
    () => workLogs.filter((l) => l.entryStatus === 'Submitted'),
    [workLogs]
  );

  const overview = useMemo(() => {
    const activeEmployees = employees.filter((e) => e.accountStatus === 'active').length;
    const todayLogs = submittedLogs.filter((l) => l.date === today).length;
    const completedTasks = submittedLogs.filter((l) => l.status === 'Completed').length;
    const inProgressTasks = submittedLogs.filter((l) => l.status === 'In Progress').length;
    const totalPlannedMins = submittedLogs.reduce((s, l) => s + (l.plannedMinutes || 0), 0);
    const totalActualMins = submittedLogs.reduce((s, l) => s + (l.actualMinutes || 0), 0);

    return {
      totalEmployees: employees.length,
      activeEmployees,
      todayLogs,
      completedTasks,
      inProgressTasks,
      totalPlannedMins,
      totalActualMins,
    };
  }, [employees, submittedLogs, today]);

  const activityChartData = useMemo(() => {
    const todayDate = new Date(`${today}T00:00:00`);
    if (activityGranularity === 'daily') {
      const days = eachDayOfInterval({ start: subDays(todayDate, 13), end: todayDate });
      return days.map((d) => {
        const iso = format(d, 'yyyy-MM-dd');
        const logsOnDay = submittedLogs.filter((l) => l.date === iso);
        return {
          label: format(d, 'dd MMM'),
          submissions: logsOnDay.length,
          plannedHours: Number((logsOnDay.reduce((s, l) => s + l.plannedMinutes, 0) / 60).toFixed(1)),
          actualHours: Number((logsOnDay.reduce((s, l) => s + l.actualMinutes, 0) / 60).toFixed(1)),
        };
      });
    }

    if (activityGranularity === 'weekly') {
      const buckets = new Map<string, { label: string; submissions: number; plannedHours: number; actualHours: number }>();
      for (let i = 7; i >= 0; i--) {
        const weekStart = startOfWeek(subDays(todayDate, i * 7), { weekStartsOn: 1 });
        const key = format(weekStart, 'yyyy-MM-dd');
        buckets.set(key, {
          label: format(weekStart, 'dd MMM'),
          submissions: 0,
          plannedHours: 0,
          actualHours: 0,
        });
      }
      submittedLogs.forEach((l) => {
        const wk = format(startOfWeek(new Date(`${l.date}T00:00:00`), { weekStartsOn: 1 }), 'yyyy-MM-dd');
        const bucket = buckets.get(wk);
        if (bucket) {
          bucket.submissions += 1;
          bucket.plannedHours = Number((bucket.plannedHours + l.plannedMinutes / 60).toFixed(1));
          bucket.actualHours = Number((bucket.actualHours + l.actualMinutes / 60).toFixed(1));
        }
      });
      return Array.from(buckets.values());
    }

    const monthBuckets = new Map<string, { label: string; submissions: number; plannedHours: number; actualHours: number }>();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(todayDate.getFullYear(), todayDate.getMonth() - i, 1);
      const key = format(d, 'yyyy-MM');
      monthBuckets.set(key, {
        label: format(d, 'MMM yyyy'),
        submissions: 0,
        plannedHours: 0,
        actualHours: 0,
      });
    }
    submittedLogs.forEach((l) => {
      const key = l.date.slice(0, 7);
      const bucket = monthBuckets.get(key);
      if (bucket) {
        bucket.submissions += 1;
        bucket.plannedHours = Number((bucket.plannedHours + l.plannedMinutes / 60).toFixed(1));
        bucket.actualHours = Number((bucket.actualHours + l.actualMinutes / 60).toFixed(1));
      }
    });
    return Array.from(monthBuckets.values());
  }, [activityGranularity, submittedLogs, today]);

  const syncUpChartData = useMemo(() => {
    const todayDate = new Date(`${today}T00:00:00`);
    if (activityGranularity === 'daily') {
      const days = eachDayOfInterval({ start: subDays(todayDate, 13), end: todayDate });
      return days.map((d) => {
        const iso = format(d, 'yyyy-MM-dd');
        const entriesOnDay = dailySyncUps.filter((s) => s.date === iso);
        const morning = entriesOnDay.filter((s) => getSyncUpSession(s) === 'morning').length;
        const evening = entriesOnDay.filter((s) => getSyncUpSession(s) === 'evening').length;
        return {
          label: format(d, 'dd MMM'),
          morning,
          evening,
        };
      });
    }

    if (activityGranularity === 'weekly') {
      const buckets = new Map<string, { label: string; morning: number; evening: number }>();
      for (let i = 7; i >= 0; i--) {
        const weekStart = startOfWeek(subDays(todayDate, i * 7), { weekStartsOn: 1 });
        const key = format(weekStart, 'yyyy-MM-dd');
        buckets.set(key, {
          label: format(weekStart, 'dd MMM'),
          morning: 0,
          evening: 0,
        });
      }
      dailySyncUps.forEach((s) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date)) return;
        const wk = format(startOfWeek(new Date(`${s.date}T00:00:00`), { weekStartsOn: 1 }), 'yyyy-MM-dd');
        const bucket = buckets.get(wk);
        if (bucket) {
          if (getSyncUpSession(s) === 'evening') bucket.evening += 1;
          else bucket.morning += 1;
        }
      });
      return Array.from(buckets.values());
    }

    const monthBuckets = new Map<string, { label: string; morning: number; evening: number }>();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(todayDate.getFullYear(), todayDate.getMonth() - i, 1);
      const key = format(d, 'yyyy-MM');
      monthBuckets.set(key, {
        label: format(d, 'MMM yyyy'),
        morning: 0,
        evening: 0,
      });
    }
    dailySyncUps.forEach((s) => {
      const key = (s.date || '').slice(0, 7);
      const bucket = monthBuckets.get(key);
      if (bucket) {
        if (getSyncUpSession(s) === 'evening') bucket.evening += 1;
        else bucket.morning += 1;
      }
    });
    return Array.from(monthBuckets.values());
  }, [activityGranularity, dailySyncUps, today]);

  const syncUpSummary = useMemo(() => {
    const todayEntries = dailySyncUps.filter((s) => s.date === today);
    const todayMorning = todayEntries.filter((s) => getSyncUpSession(s) === 'morning').length;
    const todayEvening = todayEntries.filter((s) => getSyncUpSession(s) === 'evening').length;
    const periodMorning = syncUpChartData.reduce((sum, item) => sum + item.morning, 0);
    const periodEvening = syncUpChartData.reduce((sum, item) => sum + item.evening, 0);
    return {
      todayMorning,
      todayEvening,
      periodMorning,
      periodEvening,
      periodTotal: periodMorning + periodEvening,
    };
  }, [dailySyncUps, syncUpChartData, today]);

  const employeeStats = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    return employees
      .map((emp) => {
        const logs = submittedLogs.filter((l) => l.employeeUid === emp.uid);
        const completed = logs.filter((l) => l.status === 'Completed').length;
        const plannedMins = logs.reduce((s, l) => s + (l.plannedMinutes || 0), 0);
        const actualMins = logs.reduce((s, l) => s + (l.actualMinutes || 0), 0);
        const latestDate = logs.length > 0 ? logs[0].date : '';
        return {
          emp,
          totalTasks: logs.length,
          completedTasks: completed,
          plannedMins,
          actualMins,
          latestDate,
        };
      })
      .filter((row) => {
        if (!q) return true;
        return (
          row.emp.fullName.toLowerCase().includes(q) ||
          row.emp.employeeId.toLowerCase().includes(q) ||
          row.emp.email.toLowerCase().includes(q)
        );
      });
  }, [employees, submittedLogs, empSearch]);

  const employeeChartDistribution = useMemo(
    () =>
      employeeStats.slice(0, 10).map((row) => ({
        name: row.emp.fullName.split(' ')[0] || row.emp.employeeId,
        tasks: row.totalTasks,
        completed: row.completedTasks,
        plannedHours: Number((row.plannedMins / 60).toFixed(1)),
        actualHours: Number((row.actualMins / 60).toFixed(1)),
      })),
    [employeeStats]
  );

  const selectedEmployeeDetails = useMemo(() => {
    if (!selectedEmployee) return null;
    const logs = submittedLogs.filter((l) => l.employeeUid === selectedEmployee.uid);
    const todayCount = logs.filter((l) => l.date === today).length;
    const weekStart = format(startOfWeek(new Date(`${today}T00:00:00`), { weekStartsOn: 1 }), 'yyyy-MM-dd');
    const weeklyMins = logs.filter((l) => l.date >= weekStart).reduce((s, l) => s + l.actualMinutes, 0);
    const monthPrefix = today.slice(0, 7);
    const monthlyMins = logs
      .filter((l) => l.date.startsWith(monthPrefix))
      .reduce((s, l) => s + l.actualMinutes, 0);

    const dayGroupsMap = new Map<string, WorkLog[]>();
    logs.forEach((l) => {
      const existing = dayGroupsMap.get(l.date);
      if (existing) existing.push(l);
      else dayGroupsMap.set(l.date, [l]);
    });
    const dayGroups = Array.from(dayGroupsMap.entries())
      .map(([date, dayLogs]) => ({ date, logs: dayLogs }))
      .sort((a, b) => b.date.localeCompare(a.date));

    return {
      logs,
      dayGroups,
      todayCount,
      weeklyMins,
      monthlyMins,
    };
  }, [selectedEmployee, submittedLogs, today]);

  const handleToggleEmployeeStatus = async (emp: UserProfile) => {
    if (emp.role !== 'employee') return;
    setStatusUpdatingUid(emp.uid);
    try {
      const next = emp.accountStatus === 'active' ? 'inactive' : 'active';
      await adminUpdateEmployeeStatus(emp.uid, next);
      if (selectedEmployee?.uid === emp.uid) {
        setSelectedEmployee({ ...emp, accountStatus: next });
      }
      toast.success(`${emp.fullName} marked as ${next}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update employee status.');
    } finally {
      setStatusUpdatingUid(null);
    }
  };

  const handleSyncAllToGoogleSheets = async () => {
    if (!isAdminUser || employees.length === 0 || syncingSheets) return;
    setSyncingSheets(true);
    setSyncMessage(null);
    setSyncProgress({ completed: 0, total: employees.length });
    try {
      const result = await syncEmployeesToGoogleSheets({
        employees,
        workLogs,
        holidays,
        timezone: settings.timezone,
        onProgress: (completed, total) => setSyncProgress({ completed, total }),
      });

      if (result.spreadsheetUrl) {
        setSheetViewUrl(result.spreadsheetUrl);
      }

      if (result.ok) {
        setSheetsConfigured(true);
        const msg = `Synced ${result.syncedCount} employee tab${result.syncedCount === 1 ? '' : 's'} to Google Sheets.`;
        setSyncMessage({
          type: 'success',
          text: msg,
        });
        toast.success(msg);
      } else {
        const msg = result.errors[0] || `Synced ${result.syncedCount}/${result.total} employee tabs.`;
        setSyncMessage({
          type: 'error',
          text: msg,
        });
        toast.error(msg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to sync with Google Sheets.';
      setSyncMessage({
        type: 'error',
        text: msg,
      });
      toast.error(msg);
    } finally {
      setSyncingSheets(false);
    }
  };

  return (
    <div className="space-y-6">
      {!showEmployeesTableOnly && (
        <>
          {/* Admin Quick Google Sheets Sync Bar */}
          {isAdminUser && (
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Google Sheets Worklog Sync
                    </h3>
                    <p className="text-xs text-slate-500">
                      Sync all submitted employee worklogs into separate date-wise tabs.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  {sheetViewUrl && (
                    <a
                      href={sheetViewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open Google Sheet
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={syncingSheets || employees.length === 0 || sheetsConfigured === false}
                    onClick={() => void handleSyncAllToGoogleSheets()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-45 whitespace-nowrap"
                  >
                    {syncingSheets ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        {syncProgress
                          ? `Syncing ${syncProgress.completed}/${syncProgress.total}...`
                          : 'Syncing...'}
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-3.5 h-3.5" />
                        Sync All Employees ({employees.length})
                      </>
                    )}
                  </button>
                </div>
              </div>

              {sheetsConfigured === false && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 flex items-center gap-2 text-xs text-amber-900">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    Configure <code className="font-mono bg-amber-100 px-1 rounded">GOOGLE_APPS_SCRIPT_URL</code> and{' '}
                    <code className="font-mono bg-amber-100 px-1 rounded">GOOGLE_APPS_SCRIPT_SECRET</code> in{' '}
                    <code className="font-mono bg-amber-100 px-1 rounded">.env</code> to enable Google Sheets sync.
                  </span>
                </div>
              )}

              {syncMessage && (
                <div
                  className={`p-2.5 rounded-lg border flex items-center gap-2 text-xs ${
                    syncMessage.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  {syncMessage.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  )}
                  <span>{syncMessage.text}</span>
                </div>
              )}
            </section>
          )}

          {/* 7 Overview Metrics */}
          <section className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
            {[
              { label: 'Total Employees', value: overview.totalEmployees },
              { label: 'Active Employees', value: overview.activeEmployees },
              { label: 'Logs Today', value: overview.todayLogs },
              { label: 'Completed Tasks', value: overview.completedTasks },
              { label: 'In Progress', value: overview.inProgressTasks },
              { label: 'Planned Hours', value: formatDuration(overview.totalPlannedMins) },
              { label: 'Actual Hours', value: formatDuration(overview.totalActualMins) },
            ].map((m) => (
              <div key={m.label} className="bg-white border border-slate-200 rounded-xl p-3.5">
                <p className="text-[11px] font-medium text-slate-500 truncate">{m.label}</p>
                <p className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1.5">
                  {m.value}
                </p>
              </div>
            ))}
          </section>

          {/* Shared Period Controls for Time-Series Charts */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Organization Activity &amp; Analytics
              </h3>
              <p className="text-xs text-slate-500">
                {activityGranularity === 'daily'
                  ? 'Last 14 days breakdown'
                  : activityGranularity === 'weekly'
                    ? 'Last 8 weeks breakdown'
                    : 'Last 6 months breakdown'}
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
              {(['daily', 'weekly', 'monthly'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setActivityGranularity(g)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                    activityGranularity === g
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          {/* Charts Row 1: Daily Sync-Up Cadence (Morning vs Evening) + Work Log Activity */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="mb-4">
                <h3 className="text-base font-semibold text-slate-900">
                  Morning &amp; Evening Daily Sync-Ups
                </h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  Today: {syncUpSummary.todayMorning} Morning · {syncUpSummary.todayEvening} Evening · Period: {syncUpSummary.periodMorning} Morning · {syncUpSummary.periodEvening} Evening
                </p>
              </div>
              {syncUpSummary.periodTotal === 0 ? (
                <div className="h-64 w-full flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50 px-4">
                  <p className="text-sm font-medium text-slate-700">
                    No daily sync-ups recorded in this period
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Morning and evening check-in trends will appear here once employees submit sync-ups.
                  </p>
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={syncUpChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="morning" name="Morning Sync-Ups" fill="#D97706" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="evening" name="Evening Sync-Ups" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="mb-4">
                <h3 className="text-base font-semibold text-slate-900">Work Log Activity</h3>
                <p className="text-xs text-slate-500">Submitted work log entries over time</p>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={activityChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="submissions" name="Work Logs" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Charts Row 2: Planned vs Actual Hours + Employee Task Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="mb-4">
                <h3 className="text-base font-semibold text-slate-900">Planned vs Actual Hours</h3>
                <p className="text-xs text-slate-500">Hours comparison for the selected period</p>
              </div>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={activityChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="plannedHours" name="Planned (h)" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="actualHours" name="Actual (h)" fill="#0F766E" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <h3 className="text-base font-semibold text-slate-900 mb-1">
                Employee Task Distribution
              </h3>
              <p className="text-xs text-slate-500 mb-4">Total vs completed tasks per employee</p>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={employeeChartDistribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="tasks" name="Total" fill="#1E3A8A" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="completed" name="Completed" fill="#16A34A" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>
        </>
      )}

      {/* Employee Directory Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Employee Activity Directory</h3>
            <p className="text-xs text-slate-500">
              Click any employee row to view their profile, day-wise work logs, and hours summary.
            </p>
          </div>
          <input
            type="text"
            value={empSearch}
            onChange={(e) => setEmpSearch(e.target.value)}
            placeholder="Search name, ID, or email..."
            className="px-3.5 py-2 text-sm border border-slate-300 rounded-lg sm:w-72"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Employee ID</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Total Tasks</th>
                <th className="py-3 px-4 text-right">Completed</th>
                <th className="py-3 px-4 text-right">Planned</th>
                <th className="py-3 px-4 text-right">Actual</th>
                <th className="py-3 px-4">Latest Entry</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {employeeStats.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No employees found.
                  </td>
                </tr>
              ) : (
                employeeStats.map((row) => (
                  <tr
                    key={row.emp.uid}
                    onClick={() => setSelectedEmployee(row.emp)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {row.emp.fullName}
                      {row.emp.role !== 'employee' && (
                        <span className="ml-2 text-[11px] font-mono text-blue-700">
                          {row.emp.role === 'super_admin' ? 'Super Admin' : 'Admin'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {row.emp.employeeId}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{row.emp.email}</td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span
                        className={
                          row.emp.accountStatus === 'active'
                            ? 'text-emerald-700 font-medium'
                            : 'text-red-700 font-medium'
                        }
                      >
                        {row.emp.accountStatus === 'active' ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{row.totalTasks}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {row.completedTasks}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatDuration(row.plannedMins)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatDuration(row.actualMins)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {row.latestDate ? formatDateShort(row.latestDate) : '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Detailed Employee Profile Drawer */}
      {selectedEmployee && selectedEmployeeDetails && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="bg-white w-full max-w-3xl h-full overflow-y-auto border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  {selectedEmployee.fullName}
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  {selectedEmployee.employeeId} · {selectedEmployee.email} · {selectedEmployee.role}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {selectedEmployee.role === 'employee' && (
                  <button
                    type="button"
                    disabled={statusUpdatingUid === selectedEmployee.uid}
                    onClick={() => void handleToggleEmployeeStatus(selectedEmployee)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border ${
                      selectedEmployee.accountStatus === 'active'
                        ? 'border-red-200 text-red-700 hover:bg-red-50'
                        : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                    }`}
                  >
                    {selectedEmployee.accountStatus === 'active' ? (
                      <>
                        <UserX className="w-3.5 h-3.5" />
                        Deactivate Employee
                      </>
                    ) : (
                      <>
                        <UserCheck className="w-3.5 h-3.5" />
                        Activate Employee
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedEmployee(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-6">
              {/* Quick Drilldown Actions */}
              {(onInspectEmployeeWorkLogs || onInspectEmployeeSyncUps) && (
                <div className="flex flex-wrap items-center gap-2">
                  {onInspectEmployeeWorkLogs && (
                    <button
                      type="button"
                      onClick={() => {
                        const uid = selectedEmployee.uid;
                        setSelectedEmployee(null);
                        onInspectEmployeeWorkLogs(uid);
                      }}
                      className="px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100"
                    >
                      Open Full Day-Wise Work Logs
                    </button>
                  )}
                  {onInspectEmployeeSyncUps && (
                    <button
                      type="button"
                      onClick={() => {
                        const uid = selectedEmployee.uid;
                        setSelectedEmployee(null);
                        onInspectEmployeeSyncUps(uid);
                      }}
                      className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
                    >
                      Open Day-Wise Sync-Ups
                    </button>
                  )}
                </div>
              )}

              {/* Daily / Weekly / Monthly Summary */}
              <div className="grid grid-cols-3 gap-4">
                <div className="border border-slate-200 rounded-lg p-3.5">
                  <span className="text-xs text-slate-500">Tasks Today</span>
                  <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {selectedEmployeeDetails.todayCount}
                  </p>
                </div>
                <div className="border border-slate-200 rounded-lg p-3.5">
                  <span className="text-xs text-slate-500">Weekly Actual Hours</span>
                  <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {formatDuration(selectedEmployeeDetails.weeklyMins)}
                  </p>
                </div>
                <div className="border border-slate-200 rounded-lg p-3.5">
                  <span className="text-xs text-slate-500">Monthly Actual Hours</span>
                  <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {formatDuration(selectedEmployeeDetails.monthlyMins)}
                  </p>
                </div>
              </div>

              {/* Day-Wise Work Log History (Date First, Then Work Logs of That Day) */}
              <div>
                <h4 className="text-sm font-semibold text-slate-900 mb-3">
                  Day-Wise Work Log History ({selectedEmployeeDetails.logs.length})
                </h4>
                {selectedEmployeeDetails.dayGroups.length === 0 ? (
                  <p className="text-xs text-slate-500">No work logs recorded yet.</p>
                ) : (
                  <div className="space-y-3 max-h-[28rem] overflow-y-auto pr-1">
                    {selectedEmployeeDetails.dayGroups.map((group) => (
                      <div key={group.date} className="border border-slate-200 rounded-lg overflow-hidden">
                        <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                            <CalendarDays className="w-3.5 h-3.5 text-blue-700" />
                            {getDayOfWeekName(group.date)}, {formatDateLong(group.date)}
                          </span>
                          <span className="font-mono text-slate-500">{group.date}</span>
                        </div>
                        <div className="divide-y divide-slate-200">
                          {group.logs.map((log) => (
                            <div key={log.id} className="p-3.5 space-y-2 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-slate-900">{log.categoryName}</span>
                                  <span className="text-slate-300" aria-hidden="true">·</span>
                                  <span
                                    className={`font-medium ${
                                      log.status === 'Completed'
                                        ? 'text-emerald-700'
                                        : log.status === 'Blocked'
                                          ? 'text-red-700'
                                          : 'text-slate-700'
                                    }`}
                                  >
                                    {log.status}
                                  </span>
                                </div>
                                <span className="font-mono tabular-nums text-slate-600">
                                  {log.startTime && log.endTime
                                    ? `${formatTime12h(log.startTime)} – ${formatTime12h(log.endTime)} · `
                                    : ''}
                                  Planned {formatDuration(log.plannedMinutes)} · Actual{' '}
                                  <span className="font-semibold text-slate-900">
                                    {formatDuration(log.actualMinutes)}
                                  </span>
                                  {log.breakMinutes > 0 ? ` · Break ${formatDuration(log.breakMinutes)}` : ''}
                                </span>
                              </div>
                              <p className="text-sm text-slate-900 whitespace-pre-wrap">{log.tasks}</p>
                              <p className="text-xs text-slate-600">
                                <span className="font-medium text-slate-500">Outcome:</span>{' '}
                                {log.customOutcome || log.outcome || '-'}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
