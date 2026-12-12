import { collection, getDocs, query, where } from 'firebase/firestore';
import { DEFAULT_TIMEZONE, Holiday, LeaveRequest, UserProfile, WorkLog } from '../types';
import { getTodayInTimezone, timestampToDateInTimezone } from './dateUtils';
import {
  buildDateWiseReportDataset,
  buildGoogleSheetEmployeePayload,
  GoogleSheetEmployeePayload,
} from './exportUtils';
import { db } from './firebase';

export interface GoogleSheetsStatusResponse {
  ok: boolean;
  configured: boolean;
  sheetViewUrl: string;
}

export interface GoogleSheetsSyncResponse {
  ok: boolean;
  configured?: boolean;
  syncedCount?: number;
  syncedTabs?: Array<{
    employeeId: string;
    employeeName: string;
    tabName: string;
    sheetId: number;
  }>;
  spreadsheetUrl?: string;
  syncedAt?: string;
  error?: string;
}

export async function fetchGoogleSheetsStatus(options?: {
  includeUrl?: boolean;
}): Promise<GoogleSheetsStatusResponse> {
  try {
    const url = options?.includeUrl ? '/api/sheets/status?includeUrl=1' : '/api/sheets/status';
    const res = await fetch(url);
    if (!res.ok) {
      return { ok: false, configured: false, sheetViewUrl: '' };
    }
    const data = (await res.json()) as Partial<GoogleSheetsStatusResponse>;
    return {
      ok: Boolean(data.ok),
      configured: Boolean(data.configured),
      sheetViewUrl: data.sheetViewUrl || '',
    };
  } catch {
    return { ok: false, configured: false, sheetViewUrl: '' };
  }
}

export function buildSingleEmployeeSheetPayload(params: {
  employee: UserProfile;
  workLogs: WorkLog[];
  holidays: Holiday[];
  leaves?: LeaveRequest[];
  timezone?: string;
  startDateOverride?: string;
  endDateOverride?: string;
  includeDrafts?: boolean;
}): GoogleSheetEmployeePayload | null {
  const {
    employee,
    workLogs,
    holidays,
    leaves = [],
    timezone = DEFAULT_TIMEZONE,
    startDateOverride,
    endDateOverride,
    includeDrafts = false,
  } = params;

  const today = getTodayInTimezone(timezone);
  const empLogs = workLogs.filter(
    (l) => l.employeeUid === employee.uid && (includeDrafts || l.entryStatus === 'Submitted')
  );

  const createdDate = timestampToDateInTimezone(employee.createdAt, timezone);
  const logDates = empLogs
    .map((l) => l.date)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();

  const earliestLogDate = logDates.length > 0 ? logDates[0] : null;
  const latestLogDate = logDates.length > 0 ? logDates[logDates.length - 1] : null;

  const startDate =
    startDateOverride ||
    createdDate ||
    earliestLogDate ||
    today;

  const naturalEnd = latestLogDate && latestLogDate > today ? latestLogDate : today;
  const endDate = endDateOverride || (naturalEnd < startDate ? startDate : naturalEnd);

  const dataset = buildDateWiseReportDataset({
    filters: {
      startDate,
      endDate,
      employeeUid: employee.uid,
      categoryId: 'ALL',
      taskStatus: 'ALL',
      includeDrafts,
      timezone,
    },
    allLogs: empLogs,
    allHolidays: holidays,
    allLeaves: leaves,
    employees: [employee],
  });

  return buildGoogleSheetEmployeePayload(dataset);
}

async function postEmployeePayloads(
  employees: GoogleSheetEmployeePayload[]
): Promise<GoogleSheetsSyncResponse> {
  const res = await fetch('/api/sheets/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ employees }),
  });

  const data = (await res.json()) as GoogleSheetsSyncResponse;
  if (!res.ok || !data.ok) {
    return {
      ok: false,
      configured: data.configured,
      error: data.error || `Sync failed with HTTP ${res.status}`,
    };
  }
  return data;
}

/**
 * Fetches the employee's current submitted worklogs from Firestore and syncs their
 * dedicated tab in Google Sheets. Designed to run safely in the background after
 * submit/edit/delete without blocking the user if Sheets sync is unconfigured.
 */
export async function syncEmployeeSheetFromFirestore(params: {
  employee: UserProfile;
  holidays: Holiday[];
  timezone?: string;
  silent?: boolean;
}): Promise<GoogleSheetsSyncResponse> {
  const { employee, holidays, timezone = DEFAULT_TIMEZONE, silent = true } = params;

  try {
    const status = await fetchGoogleSheetsStatus();
    if (!status.configured) {
      return {
        ok: false,
        configured: false,
        error: 'Google Apps Script sync is not configured.',
      };
    }

    const snap = await getDocs(
      query(collection(db, 'workLogs'), where('employeeUid', '==', employee.uid))
    );
    const logs = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<WorkLog, 'id'>),
    }));

    const payload = buildSingleEmployeeSheetPayload({
      employee,
      workLogs: logs,
      holidays,
      timezone,
    });

    if (!payload) {
      return { ok: false, error: 'Could not build employee sheet payload.' };
    }

    const result = await postEmployeePayloads([payload]);
    if (!result.ok && silent) {
      console.warn('Background Google Sheets sync failed:', result.error);
    }
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Google Sheets sync error';
    if (silent) {
      console.warn('Background Google Sheets sync error:', message);
      return { ok: false, error: message };
    }
    throw err;
  }
}

/**
 * Syncs one or all employees' full worklog history to Google Sheets in batches.
 */
export async function syncEmployeesToGoogleSheets(params: {
  employees: UserProfile[];
  workLogs: WorkLog[];
  holidays: Holiday[];
  timezone?: string;
  startDateOverride?: string;
  endDateOverride?: string;
  includeDrafts?: boolean;
  batchSize?: number;
  onProgress?: (completed: number, total: number) => void;
}): Promise<{
  ok: boolean;
  syncedCount: number;
  total: number;
  spreadsheetUrl: string;
  errors: string[];
}> {
  const {
    employees,
    workLogs,
    holidays,
    timezone = DEFAULT_TIMEZONE,
    startDateOverride,
    endDateOverride,
    includeDrafts = false,
    batchSize = 5,
    onProgress,
  } = params;

  const payloads: GoogleSheetEmployeePayload[] = [];
  for (const emp of employees) {
    const payload = buildSingleEmployeeSheetPayload({
      employee: emp,
      workLogs,
      holidays,
      timezone,
      startDateOverride,
      endDateOverride,
      includeDrafts,
    });
    if (payload) {
      payloads.push(payload);
    }
  }

  const total = payloads.length;
  let syncedCount = 0;
  let spreadsheetUrl = '';
  const errors: string[] = [];

  onProgress?.(0, total);

  for (let i = 0; i < payloads.length; i += batchSize) {
    const batch = payloads.slice(i, i + batchSize);
    const res = await postEmployeePayloads(batch);
    if (res.ok) {
      syncedCount += res.syncedCount ?? batch.length;
      if (res.spreadsheetUrl) spreadsheetUrl = res.spreadsheetUrl;
    } else {
      errors.push(res.error || 'Batch sync failed.');
      if (res.configured === false) {
        break;
      }
    }
    onProgress?.(Math.min(i + batch.length, total), total);
  }

  return {
    ok: errors.length === 0 && syncedCount === total,
    syncedCount,
    total,
    spreadsheetUrl,
    errors,
  };
}
