import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  Eye,
  History,
  Search,
  Users,
  X,
} from 'lucide-react';
import { AuditLog, TASK_STATUSES, TaskStatus, UserProfile, WorkLog } from '../types';
import { useAuth } from '../contexts/AuthContext';
import {
  formatDateLong,
  formatDateShort,
  formatDuration,
  formatTime12h,
  getDayOfWeekName,
} from '../lib/dateUtils';
import { fetchAuditLogsForWorkLog } from '../lib/firestoreService';

interface AdminWorkLogsProps {
  employees: UserProfile[];
  workLogs: WorkLog[];
  initialEmployeeUid?: string | null;
  onClearInitialEmployee?: () => void;
}

export const AdminWorkLogs: React.FC<AdminWorkLogsProps> = ({
  employees,
  workLogs,
  initialEmployeeUid = null,
  onClearInitialEmployee,
}) => {
  const { categories } = useAuth();

  const [selectedEmployeeUid, setSelectedEmployeeUid] = useState<string | null>(initialEmployeeUid);
  const [empSearch, setEmpSearch] = useState('');
  const [statusAccountFilter, setStatusAccountFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Day-wise filters for selected employee
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [taskStatusFilter, setTaskStatusFilter] = useState<TaskStatus | 'ALL'>('ALL');
  const [textFilter, setTextFilter] = useState('');

  // Audit inspect modal
  const [selectedLog, setSelectedLog] = useState<WorkLog | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  useEffect(() => {
    if (initialEmployeeUid) {
      setSelectedEmployeeUid(initialEmployeeUid);
    }
  }, [initialEmployeeUid]);

  const submittedLogs = useMemo(
    () => workLogs.filter((l) => l.entryStatus === 'Submitted'),
    [workLogs]
  );

  // Build employee list (from directory + fallback for any logs whose user isn't in directory)
  const employeeDirectoryRows = useMemo(() => {
    const map = new Map<
      string,
      {
        uid: string;
        fullName: string;
        employeeId: string;
        email: string;
        department: string;
        accountStatus: UserProfile['accountStatus'];
        role: UserProfile['role'];
        logsCount: number;
        completedCount: number;
        plannedMinutes: number;
        actualMinutes: number;
        daysLoggedCount: number;
        latestDate: string;
      }
    >();

    employees.forEach((emp) => {
      map.set(emp.uid, {
        uid: emp.uid,
        fullName: emp.fullName,
        employeeId: emp.employeeId,
        email: emp.email,
        department: emp.department || '',
        accountStatus: emp.accountStatus,
        role: emp.role,
        logsCount: 0,
        completedCount: 0,
        plannedMinutes: 0,
        actualMinutes: 0,
        daysLoggedCount: 0,
        latestDate: '',
      });
    });

    const daySets = new Map<string, Set<string>>();
    submittedLogs.forEach((log) => {
      let row = map.get(log.employeeUid);
      if (!row) {
        row = {
          uid: log.employeeUid,
          fullName: log.employeeName,
          employeeId: log.employeeId,
          email: '',
          department: '',
          accountStatus: 'active',
          role: 'employee',
          logsCount: 0,
          completedCount: 0,
          plannedMinutes: 0,
          actualMinutes: 0,
          daysLoggedCount: 0,
          latestDate: '',
        };
        map.set(log.employeeUid, row);
      }
      row.logsCount += 1;
      if (log.status === 'Completed') row.completedCount += 1;
      row.plannedMinutes += log.plannedMinutes || 0;
      row.actualMinutes += log.actualMinutes || 0;
      if (!row.latestDate || log.date > row.latestDate) {
        row.latestDate = log.date;
      }
      let set = daySets.get(log.employeeUid);
      if (!set) {
        set = new Set<string>();
        daySets.set(log.employeeUid, set);
      }
      set.add(log.date);
    });

    map.forEach((row, uid) => {
      row.daysLoggedCount = daySets.get(uid)?.size ?? 0;
    });

    const q = empSearch.trim().toLowerCase();
    return Array.from(map.values())
      .filter((row) => {
        if (statusAccountFilter !== 'all' && row.accountStatus !== statusAccountFilter) {
          return false;
        }
        if (!q) return true;
        return (
          row.fullName.toLowerCase().includes(q) ||
          row.employeeId.toLowerCase().includes(q) ||
          row.email.toLowerCase().includes(q) ||
          row.department.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (b.latestDate !== a.latestDate) return b.latestDate.localeCompare(a.latestDate);
        return a.fullName.localeCompare(b.fullName);
      });
  }, [employees, submittedLogs, empSearch, statusAccountFilter]);

  const selectedEmployee = useMemo(() => {
    if (!selectedEmployeeUid) return null;
    return employeeDirectoryRows.find((r) => r.uid === selectedEmployeeUid) ?? null;
  }, [employeeDirectoryRows, selectedEmployeeUid]);

  const selectedEmployeeLogs = useMemo(() => {
    if (!selectedEmployeeUid) return [];
    const q = textFilter.trim().toLowerCase();
    return submittedLogs.filter((log) => {
      if (log.employeeUid !== selectedEmployeeUid) return false;
      if (startDate && log.date < startDate) return false;
      if (endDate && log.date > endDate) return false;
      if (categoryFilter !== 'ALL' && log.categoryName !== categoryFilter) return false;
      if (taskStatusFilter !== 'ALL' && log.status !== taskStatusFilter) return false;
      if (
        q &&
        !log.tasks.toLowerCase().includes(q) &&
        !log.outcome.toLowerCase().includes(q) &&
        !log.customOutcome.toLowerCase().includes(q) &&
        !log.categoryName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    submittedLogs,
    selectedEmployeeUid,
    startDate,
    endDate,
    categoryFilter,
    taskStatusFilter,
    textFilter,
  ]);

  // Day-wise grouping (Date FIRST, then logs for that date)
  const dayWiseGroups = useMemo(() => {
    const groups = new Map<
      string,
      {
        date: string;
        logs: WorkLog[];
        plannedMinutes: number;
        actualMinutes: number;
        completedCount: number;
      }
    >();

    selectedEmployeeLogs.forEach((log) => {
      let g = groups.get(log.date);
      if (!g) {
        g = {
          date: log.date,
          logs: [],
          plannedMinutes: 0,
          actualMinutes: 0,
          completedCount: 0,
        };
        groups.set(log.date, g);
      }
      g.logs.push(log);
      g.plannedMinutes += log.plannedMinutes || 0;
      g.actualMinutes += log.actualMinutes || 0;
      if (log.status === 'Completed') g.completedCount += 1;
    });

    groups.forEach((g) => {
      g.logs.sort((a, b) => {
        if (a.startTime && b.startTime) return a.startTime.localeCompare(b.startTime);
        if (a.startTime) return -1;
        if (b.startTime) return 1;
        return 0;
      });
    });

    return Array.from(groups.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [selectedEmployeeLogs]);

  const uniqueCategories = useMemo(() => {
    const names = new Set<string>();
    categories.forEach((c) => {
      if (c.name) names.add(c.name);
    });
    submittedLogs.forEach((l) => {
      if (l.categoryName) names.add(l.categoryName);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [categories, submittedLogs]);

  const openDetailModal = async (log: WorkLog) => {
    setSelectedLog(log);
    setAuditLogs([]);
    setAuditLoading(true);
    try {
      const logs = await fetchAuditLogsForWorkLog(log.id);
      setAuditLogs(logs);
    } catch {
      setAuditLogs([]);
    } finally {
      setAuditLoading(false);
    }
  };

  const handleBackToEmployees = () => {
    setSelectedEmployeeUid(null);
    setStartDate('');
    setEndDate('');
    setCategoryFilter('ALL');
    setTaskStatusFilter('ALL');
    setTextFilter('');
    onClearInitialEmployee?.();
  };

  const hasActiveFilters =
    Boolean(textFilter.trim()) ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    categoryFilter !== 'ALL' ||
    taskStatusFilter !== 'ALL';

  const clearLogFilters = () => {
    setTextFilter('');
    setStartDate('');
    setEndDate('');
    setCategoryFilter('ALL');
    setTaskStatusFilter('ALL');
  };

  const getStatusTextClass = (status: TaskStatus): string => {
    switch (status) {
      case 'Completed':
        return 'text-emerald-700';
      case 'In Progress':
        return 'text-blue-700';
      case 'Blocked':
        return 'text-red-700';
      case 'On Hold':
        return 'text-amber-700';
      default:
        return 'text-slate-700';
    }
  };

  // ============================================================================
  // STEP 1: LIST OF EMPLOYEES
  // ============================================================================
  if (!selectedEmployee) {
    return (
      <div className="space-y-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Employee Work Logs</h2>
              <p className="text-xs text-slate-500">
                Select an employee to inspect their day-wise work logs organized by date.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {employeeDirectoryRows.length} employee{employeeDirectoryRows.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={empSearch}
                onChange={(e) => setEmpSearch(e.target.value)}
                placeholder="Search employee name, ID, email, or department..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <select
              value={statusAccountFilter}
              onChange={(e) => setStatusAccountFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="all">All Account Statuses</option>
              <option value="active">Active Only</option>
              <option value="inactive">Inactive Only</option>
            </select>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {employeeDirectoryRows.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No employees match your search.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                    <th className="py-3 px-4">Employee</th>
                    <th className="py-3 px-4">Employee ID</th>
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4 text-right">Days Logged</th>
                    <th className="py-3 px-4 text-right">Work Logs</th>
                    <th className="py-3 px-4 text-right">Actual Hours</th>
                    <th className="py-3 px-4">Latest Work Log</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {employeeDirectoryRows.map((row) => (
                    <tr
                      key={row.uid}
                      onClick={() => setSelectedEmployeeUid(row.uid)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-semibold text-slate-700 shrink-0">
                            {row.fullName.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <p className="font-medium text-slate-900">{row.fullName}</p>
                            {row.email && (
                              <p className="text-xs text-slate-500">{row.email}</p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {row.employeeId}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {row.department || '-'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {row.daysLoggedCount}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900 font-medium">
                        {row.logsCount}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900 font-medium">
                        {formatDuration(row.actualMinutes)}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {row.latestDate ? formatDateShort(row.latestDate) : 'No logs yet'}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedEmployeeUid(row.uid);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 min-h-[36px] whitespace-nowrap shrink-0"
                        >
                          <span>Day-Wise Logs</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // STEP 2: SELECTED EMPLOYEE -> DAY-WISE WORK LOGS (DATE FIRST, THEN TABLE)
  // ============================================================================
  return (
    <div className="space-y-5">
      {/* Back Header + Employee Summary + Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleBackToEmployees}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 min-h-[40px] whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Employees</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-400 shrink-0" />
                <h2 className="text-lg font-semibold text-slate-900 truncate">
                  {selectedEmployee.fullName}
                </h2>
              </div>
              <p className="text-xs font-mono text-slate-500 mt-0.5 truncate">
                {selectedEmployee.employeeId}
                {selectedEmployee.department ? ` · ${selectedEmployee.department}` : ''}
                {selectedEmployee.email ? ` · ${selectedEmployee.email}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-5 text-xs font-mono tabular-nums">
            <div className="text-right">
              <span className="block text-slate-500 font-sans">Days Shown</span>
              <span className="text-sm font-semibold text-slate-900">{dayWiseGroups.length}</span>
            </div>
            <div className="text-right">
              <span className="block text-slate-500 font-sans">Entries</span>
              <span className="text-sm font-semibold text-slate-900">{selectedEmployeeLogs.length}</span>
            </div>
            <div className="text-right">
              <span className="block text-slate-500 font-sans">Actual Hours</span>
              <span className="text-sm font-semibold text-slate-900">
                {formatDuration(
                  selectedEmployeeLogs.reduce((acc, l) => acc + (l.actualMinutes || 0), 0)
                )}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-2 border-t border-slate-100 items-end">
          <div className="sm:col-span-2 lg:col-span-4">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Search
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={textFilter}
                onChange={(e) => setTextFilter(e.target.value)}
                placeholder="Search task, outcome, or category..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              From Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-label="From date"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              To Date
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-label="To date"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Category
            </label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="ALL">All Categories</option>
              {uniqueCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Task Status
            </label>
            <select
              value={taskStatusFilter}
              onChange={(e) => setTaskStatusFilter(e.target.value as TaskStatus | 'ALL')}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="ALL">All Statuses</option>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={clearLogFilters}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Clear Filters
            </button>
          </div>
        )}
      </div>

      {/* Day-Wise Grouped Work Logs (Date First -> Structured Table of Work Logs) */}
      {dayWiseGroups.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          No submitted work logs found for {selectedEmployee.fullName} matching your filters.
        </div>
      ) : (
        <div className="space-y-4">
          {dayWiseGroups.map((dayGroup) => {
            const totalBreakMins = dayGroup.logs.reduce((s, l) => s + (l.breakMinutes || 0), 0);
            return (
              <section
                key={dayGroup.date}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                {/* Date Header */}
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <CalendarDays className="w-4 h-4 text-blue-700 shrink-0" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      {getDayOfWeekName(dayGroup.date)}, {formatDateLong(dayGroup.date)}
                    </h3>
                    <span className="text-xs font-mono text-slate-500">{dayGroup.date}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-slate-600">
                    <span>
                      {dayGroup.logs.length} entr{dayGroup.logs.length === 1 ? 'y' : 'ies'}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span>Planned {formatDuration(dayGroup.plannedMinutes)}</span>
                    {totalBreakMins > 0 && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span>Break {formatDuration(totalBreakMins)}</span>
                      </>
                    )}
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-semibold text-slate-900">
                      Actual {formatDuration(dayGroup.actualMinutes)}
                    </span>
                  </div>
                </div>

                {/* Desktop / Tablet Structured Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-white text-[11px] font-semibold text-slate-500">
                        <th className="py-2.5 px-4 w-36">Category</th>
                        <th className="py-2.5 px-4 min-w-[220px]">Tasks</th>
                        <th className="py-2.5 px-4 min-w-[170px]">Outcome</th>
                        <th className="py-2.5 px-4 w-40">Shift &amp; Break</th>
                        <th className="py-2.5 px-4 w-28">Status</th>
                        <th className="py-2.5 px-4 text-right w-24">Planned</th>
                        <th className="py-2.5 px-4 text-right w-24">Actual</th>
                        <th className="py-2.5 px-4 text-right w-24">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm align-top">
                      {dayGroup.logs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3.5 px-4 font-medium text-slate-900 text-xs">
                            {log.categoryName}
                          </td>
                          <td className="py-3.5 px-4 text-slate-900 whitespace-pre-wrap leading-relaxed">
                            {log.tasks || '-'}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">
                            {log.customOutcome || log.outcome || '-'}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-xs whitespace-nowrap">
                            {log.startTime && log.endTime ? (
                              <div>
                                <span className="text-slate-800 block">
                                  {formatTime12h(log.startTime)} – {formatTime12h(log.endTime)}
                                </span>
                                <span className="text-[11px] text-slate-500 block mt-0.5">
                                  {log.breakMinutes > 0
                                    ? `Break ${formatDuration(log.breakMinutes)}`
                                    : 'No break'}
                                </span>
                              </div>
                            ) : (
                              <div>
                                <span className="text-slate-400 block">-</span>
                                {log.breakMinutes > 0 && (
                                  <span className="text-[11px] text-slate-500 block mt-0.5">
                                    Break {formatDuration(log.breakMinutes)}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-xs font-medium whitespace-nowrap">
                            <span className={getStatusTextClass(log.status)}>{log.status}</span>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                            {formatDuration(log.plannedMinutes)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-900 whitespace-nowrap">
                            {formatDuration(log.actualMinutes)}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => void openDetailModal(log)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 min-h-[34px] whitespace-nowrap shrink-0"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Inspect</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Structured Layout */}
                <div className="md:hidden divide-y divide-slate-200">
                  {dayGroup.logs.map((log) => (
                    <div key={log.id} className="p-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs min-w-0">
                          <span className="font-semibold text-slate-900 truncate">
                            {log.categoryName}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className={`font-medium shrink-0 ${getStatusTextClass(log.status)}`}>
                            {log.status}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void openDetailModal(log)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 min-h-[36px] whitespace-nowrap shrink-0"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Inspect</span>
                        </button>
                      </div>

                      <div className="space-y-2 text-sm">
                        <div>
                          <span className="block text-[11px] font-medium text-slate-500">
                            Tasks
                          </span>
                          <p className="text-slate-900 whitespace-pre-wrap mt-0.5">
                            {log.tasks || '-'}
                          </p>
                        </div>
                        <div>
                          <span className="block text-[11px] font-medium text-slate-500">
                            Outcome
                          </span>
                          <p className="text-xs text-slate-600 whitespace-pre-wrap mt-0.5">
                            {log.customOutcome || log.outcome || '-'}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs font-mono tabular-nums">
                        <div>
                          <span className="block font-sans text-[11px] text-slate-500">Shift</span>
                          <span className="text-slate-800">
                            {log.startTime && log.endTime
                              ? `${formatTime12h(log.startTime)} – ${formatTime12h(log.endTime)}`
                              : '-'}
                          </span>
                        </div>
                        <div>
                          <span className="block font-sans text-[11px] text-slate-500">Break</span>
                          <span className="text-slate-800">
                            {log.breakMinutes > 0 ? formatDuration(log.breakMinutes) : '0m'}
                          </span>
                        </div>
                        <div>
                          <span className="block font-sans text-[11px] text-slate-500">Planned</span>
                          <span className="text-slate-700">{formatDuration(log.plannedMinutes)}</span>
                        </div>
                        <div>
                          <span className="block font-sans text-[11px] text-slate-500">Actual</span>
                          <span className="font-semibold text-slate-900">
                            {formatDuration(log.actualMinutes)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Read-Only Detail & Audit History Modal */}
      {selectedLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  Work Log Details · {selectedLog.employeeName}
                </h3>
                <p className="text-xs font-mono text-slate-500 mt-0.5">
                  {selectedLog.employeeId} · {formatDateShort(selectedLog.date)} ·{' '}
                  {selectedLog.categoryName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                aria-label="Close work log details"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              <div className="space-y-4 text-sm">
                <div>
                  <span className="text-xs font-medium text-slate-500">Tasks</span>
                  <p className="mt-1 text-slate-900 whitespace-pre-wrap leading-relaxed">
                    {selectedLog.tasks || '-'}
                  </p>
                </div>
                <div>
                  <span className="text-xs font-medium text-slate-500">Outcome</span>
                  <p className="mt-1 text-slate-700 whitespace-pre-wrap leading-relaxed">
                    {selectedLog.customOutcome || selectedLog.outcome || '-'}
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-3 border-t border-slate-200">
                  <div>
                    <span className="text-xs text-slate-500">Task Status</span>
                    <p className={`font-medium mt-0.5 ${getStatusTextClass(selectedLog.status)}`}>
                      {selectedLog.status}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500">Time Range</span>
                    <p className="font-mono tabular-nums text-xs text-slate-900 mt-1">
                      {selectedLog.startTime && selectedLog.endTime
                        ? `${formatTime12h(selectedLog.startTime)} – ${formatTime12h(selectedLog.endTime)}`
                        : '-'}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500">Break</span>
                    <p className="font-mono tabular-nums text-slate-900 mt-0.5">
                      {formatDuration(selectedLog.breakMinutes || 0)}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500">Planned</span>
                    <p className="font-mono tabular-nums text-slate-900 mt-0.5">
                      {formatDuration(selectedLog.plannedMinutes)}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500">Actual</span>
                    <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                      {formatDuration(selectedLog.actualMinutes)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <h4 className="text-sm font-semibold text-slate-900 mb-3 flex items-center gap-2">
                  <History className="w-4 h-4 text-slate-500" />
                  Edit Audit History
                </h4>
                {auditLoading ? (
                  <p className="text-xs text-slate-500">Loading audit history...</p>
                ) : auditLogs.length === 0 ? (
                  <p className="text-xs text-slate-500">No edits recorded after submission.</p>
                ) : (
                  <div className="space-y-3">
                    {auditLogs.map((a) => (
                      <div key={a.id} className="p-3.5 rounded-lg border border-slate-200 text-xs">
                        <div className="flex items-center justify-between text-slate-600 mb-2">
                          <span className="font-semibold text-slate-900">
                            {a.changedByName} · {a.action.replace(/_/g, ' ')}
                          </span>
                          <span className="font-mono tabular-nums">
                            {a.timestamp ? a.timestamp.toDate().toLocaleString() : 'Pending'}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="bg-slate-50 p-2.5 rounded border border-slate-100 space-y-1">
                            <span className="font-medium text-slate-700 block">Previous</span>
                            <p className="text-slate-600 whitespace-pre-wrap">
                              {String(a.previousData?.tasks || '-')}
                            </p>
                            {a.previousData?.outcome != null && (
                              <p className="text-slate-500">
                                Outcome: {String(a.previousData.outcome || '-')}
                              </p>
                            )}
                          </div>
                          <div className="bg-blue-50/40 p-2.5 rounded border border-blue-100 space-y-1">
                            <span className="font-medium text-slate-700 block">Updated</span>
                            <p className="text-slate-800 whitespace-pre-wrap">
                              {String(a.updatedData?.tasks || '-')}
                            </p>
                            {a.updatedData?.outcome != null && (
                              <p className="text-slate-600">
                                Outcome: {String(a.updatedData.outcome || '-')}
                              </p>
                            )}
                          </div>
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
