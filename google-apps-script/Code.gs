/**
 * Worklogger AI — Google Apps Script Sync Receiver
 *
 * Setup:
 * 1. Open your Google Spreadsheet -> Extensions -> Apps Script.
 * 2. Replace the default Code.gs content with this entire file.
 * 3. Either set a Script Property named SYNC_SECRET (Project Settings -> Script Properties)
 *    OR replace 'CHANGE_ME_TO_A_STRONG_SECRET' below with your own secret string.
 * 4. Click Deploy -> New deployment -> Web app:
 *      - Execute as: Me
 *      - Who has access: Anyone
 * 5. Copy the Web App URL into GOOGLE_APPS_SCRIPT_URL in your app's .env file,
 *    and put the same secret into GOOGLE_APPS_SCRIPT_SECRET.
 */

const FALLBACK_SYNC_SECRET = 'CHANGE_ME_TO_A_STRONG_SECRET';
const SUMMARY_SHEET_NAME = 'Summary';

const COLUMN_HEADERS = [
  'Date',
  'Category',
  'Tasks',
  'Outcome\n(As specific as Possible)',
  'Status',
  'Total Planned Time',
  'Start Time',
  'End Time',
  'Total Actual Time',
];

const COLUMN_WIDTHS = [80, 170, 290, 380, 120, 145, 105, 105, 145];

const SUMMARY_HEADERS = [
  'Employee Name',
  'Employee ID',
  'Report Period',
  'Total Working Days',
  'Total Sundays',
  'Total Company Holidays',
  'Total Work Logs',
  'Completed Tasks',
  'In-Progress Tasks',
  'Total Planned Hours',
  'Total Actual Hours',
  'Employee Tab',
  'Last Synced',
];

function getExpectedSecret_() {
  const propSecret = PropertiesService.getScriptProperties().getProperty('SYNC_SECRET');
  if (propSecret && String(propSecret).trim()) {
    return String(propSecret).trim();
  }
  return FALLBACK_SYNC_SECRET;
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonResponse_({
    ok: true,
    service: 'Worklogger AI Google Sheets Sync',
    timestamp: new Date().toISOString(),
  });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const payload = JSON.parse(rawBody);

    const expectedSecret = getExpectedSecret_();
    if (!expectedSecret || expectedSecret === 'CHANGE_ME_TO_A_STRONG_SECRET') {
      return jsonResponse_({
        ok: false,
        error: 'SYNC_SECRET is not configured in Apps Script.',
      });
    }

    if (!payload || payload.secret !== expectedSecret) {
      return jsonResponse_({
        ok: false,
        error: 'Unauthorized: invalid sync secret.',
      });
    }

    const employees = Array.isArray(payload.employees) ? payload.employees : [];
    if (employees.length === 0) {
      return jsonResponse_({
        ok: false,
        error: 'No employee payloads provided.',
      });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const syncedTabs = [];
    const summaryEntries = [];

    for (var i = 0; i < employees.length; i++) {
      const emp = employees[i];
      if (!emp || !emp.employeeId) continue;

      const sheet = upsertEmployeeSheet_(ss, emp);
      syncedTabs.push({
        employeeId: emp.employeeId,
        employeeName: emp.employeeName || '',
        tabName: sheet.getName(),
        sheetId: sheet.getSheetId(),
      });

      if (emp.summary) {
        summaryEntries.push({
          summary: emp.summary,
          sheetId: sheet.getSheetId(),
          tabName: sheet.getName(),
        });
      }
    }

    if (summaryEntries.length > 0) {
      upsertSummarySheet_(ss, summaryEntries);
    }

    return jsonResponse_({
      ok: true,
      syncedCount: syncedTabs.length,
      syncedTabs: syncedTabs,
      spreadsheetUrl: ss.getUrl(),
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  } finally {
    lock.releaseLock();
  }
}

function sanitizeTabName_(rawName) {
  return String(rawName || 'Employee')
    .replace(/[\[\]\*\/\\\?\:]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

function buildEmployeeTabName_(employeeName, employeeId) {
  const cleanId = sanitizeTabName_(employeeId || 'EMP');
  const suffix = ' (' + cleanId + ')';
  const maxNameLen = Math.max(10, 100 - suffix.length);
  const cleanName = sanitizeTabName_(employeeName || 'Employee').slice(0, maxNameLen).trim();
  return (cleanName + suffix).slice(0, 100);
}

function findOrCreateEmployeeSheet_(ss, employeeName, employeeId) {
  const targetName = buildEmployeeTabName_(employeeName, employeeId);
  const idSuffixLower = ('(' + String(employeeId || '').trim() + ')').toLowerCase();
  const sheets = ss.getSheets();

  // First try exact match or suffix match by Employee ID so renames don't create duplicate tabs
  for (var i = 0; i < sheets.length; i++) {
    const existingName = sheets[i].getName();
    if (existingName === SUMMARY_SHEET_NAME) continue;
    if (existingName === targetName || existingName.toLowerCase().endsWith(idSuffixLower)) {
      if (existingName !== targetName) {
        try {
          sheets[i].setName(targetName);
        } catch (_renameErr) {
          // Keep existing name if target name collides
        }
      }
      return sheets[i];
    }
  }

  const created = ss.insertSheet(targetName);
  // Remove default starter "Sheet1" if it is completely empty and we just created our first employee tab
  const defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
    try {
      ss.deleteSheet(defaultSheet);
    } catch (_delErr) {
      // Ignore if cannot delete
    }
  }
  return created;
}

function getStatusColors_(status) {
  switch (status) {
    case 'Completed':
      return { bg: '#DCFCE7', text: '#166534', bold: true };
    case 'In Progress':
      return { bg: '#DBEAFE', text: '#1E40AF', bold: true };
    case 'Blocked':
      return { bg: '#FEE2E2', text: '#991B1B', bold: true };
    case 'On Hold':
      return { bg: '#FEF3C7', text: '#92400E', bold: true };
    case 'Not Started':
      return { bg: '#F1F5F9', text: '#334155', bold: false };
    default:
      return { bg: '#FFFFFF', text: '#0F172A', bold: false };
  }
}

function getSpecialRowColors_(rowType) {
  switch (rowType) {
    case 'holiday':
      return { bg: '#CCFBF1', text: '#115E59' };
    case 'sunday':
      return { bg: '#F1F5F9', text: '#334155' };
    case 'leave_approved':
      return { bg: '#D1FAE5', text: '#065F46' };
    case 'leave_pending':
      return { bg: '#FEF3C7', text: '#92400E' };
    case 'empty':
    default:
      return { bg: '#F8FAFC', text: '#64748B' };
  }
}

function upsertEmployeeSheet_(ss, emp) {
  const sheet = findOrCreateEmployeeSheet_(ss, emp.employeeName, emp.employeeId);
  sheet.clear();

  const inputRows = Array.isArray(emp.rows) ? emp.rows : [];
  const colCount = COLUMN_HEADERS.length;

  const values = [COLUMN_HEADERS];
  const backgrounds = [Array(colCount).fill('#C9DAF8')];
  const fontColors = [Array(colCount).fill('#0F172A')];
  const fontWeights = [Array(colCount).fill('bold')];
  const alignments = [Array(colCount).fill('center')];
  const wraps = [Array(colCount).fill(true)];
  const spacerRowIndices = [];

  for (var r = 0; r < inputRows.length; r++) {
    const row = inputRows[r] || {};
    const cells = Array.isArray(row.cells) ? row.cells.slice(0, colCount) : [];
    while (cells.length < colCount) cells.push('');

    const rowType = row.rowType || 'log';
    const sheetRowNum = r + 2; // 1-indexed, header is row 1

    values.push(cells);

    if (rowType === 'spacer') {
      spacerRowIndices.push(sheetRowNum);
      backgrounds.push(Array(colCount).fill('#FFFFFF'));
      fontColors.push(Array(colCount).fill('#0F172A'));
      fontWeights.push(Array(colCount).fill('normal'));
      alignments.push(Array(colCount).fill('left'));
      wraps.push(Array(colCount).fill(false));
      continue;
    }

    if (rowType === 'log') {
      const statusStyle = getStatusColors_(row.status || cells[4]);
      const rowBgs = [
        '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF',
        statusStyle.bg,
        '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF',
      ];
      const rowColors = [
        '#0F172A', '#0F172A', '#0F172A', '#0F172A',
        statusStyle.text,
        '#0F172A', '#0F172A', '#0F172A', '#0F172A',
      ];
      const rowWeights = [
        'normal', 'normal', 'normal', 'normal',
        statusStyle.bold ? 'bold' : 'normal',
        'normal', 'normal', 'normal', 'bold',
      ];
      const rowAligns = [
        'right', 'left', 'left', 'left',
        'center',
        'right', 'right', 'right', 'right',
      ];
      const rowWraps = [
        false, true, true, true,
        false,
        false, false, false, false,
      ];

      backgrounds.push(rowBgs);
      fontColors.push(rowColors);
      fontWeights.push(rowWeights);
      alignments.push(rowAligns);
      wraps.push(rowWraps);
    } else {
      // Holiday, Sunday, Leave, or No Work Log Submitted
      const special = getSpecialRowColors_(rowType);
      backgrounds.push(Array(colCount).fill(special.bg));
      fontColors.push(Array(colCount).fill(special.text));
      fontWeights.push([
        'normal', 'bold', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal',
      ]);
      alignments.push([
        'right', 'left', 'left', 'left', 'center', 'right', 'right', 'right', 'right',
      ]);
      wraps.push([
        false, true, false, false, false, false, false, false, false,
      ]);
    }
  }

  const totalRows = values.length;
  const range = sheet.getRange(1, 1, totalRows, colCount);
  range.setValues(values);
  range.setBackgrounds(backgrounds);
  range.setFontColors(fontColors);
  range.setFontWeights(fontWeights);
  range.setHorizontalAlignments(alignments);
  range.setWraps(wraps);
  range.setVerticalAlignment('middle');
  range.setFontFamily('Calibri');
  range.setFontSize(10);
  range.setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);

  sheet.setFrozenRows(1);
  sheet.setRowHeight(1, 34);

  for (var c = 0; c < COLUMN_WIDTHS.length; c++) {
    sheet.setColumnWidth(c + 1, COLUMN_WIDTHS[c]);
  }

  for (var s = 0; s < spacerRowIndices.length; s++) {
    sheet.setRowHeight(spacerRowIndices[s], 14);
  }

  return sheet;
}

function upsertSummarySheet_(ss, summaryEntries) {
  let summarySheet = ss.getSheetByName(SUMMARY_SHEET_NAME);
  if (!summarySheet) {
    summarySheet = ss.insertSheet(SUMMARY_SHEET_NAME, 0);
  } else {
    ss.setActiveSheet(summarySheet);
    ss.moveActiveSheet(1);
  }

  // Read existing summary rows keyed by Employee ID (column B) so single-employee syncs preserve others
  const existingMap = {};
  const lastRow = summarySheet.getLastRow();
  if (lastRow >= 2) {
    const existingCols = Math.min(SUMMARY_HEADERS.length, summarySheet.getLastColumn());
    const existingVals = summarySheet.getRange(2, 1, lastRow - 1, existingCols).getValues();
    const existingFormulas = summarySheet.getRange(2, 12, lastRow - 1, 1).getFormulas();
    for (var i = 0; i < existingVals.length; i++) {
      const r = existingVals[i];
      const empId = String(r[1] || '').trim();
      if (!empId) continue;
      while (r.length < SUMMARY_HEADERS.length) r.push('');
      if (existingFormulas[i] && existingFormulas[i][0]) {
        r[11] = existingFormulas[i][0];
      }
      existingMap[empId] = r;
    }
  }

  const nowLabel = Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone() || 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');
  for (var j = 0; j < summaryEntries.length; j++) {
    const item = summaryEntries[j];
    const s = item.summary;
    const empId = String(s.employeeId || '').trim();
    if (!empId) continue;

    existingMap[empId] = [
      s.employeeName || '',
      empId,
      s.reportPeriod || '',
      Number(s.totalWorkingDays || 0),
      Number(s.totalSundays || 0),
      Number(s.totalCompanyHolidays || 0),
      Number(s.totalWorkLogs || 0),
      Number(s.completedTasks || 0),
      Number(s.inProgressTasks || 0),
      s.totalPlannedHours || '0m (0.00h)',
      s.totalActualHours || '0m (0.00h)',
      '=HYPERLINK("#gid=' + item.sheetId + '", "Open Tab")',
      nowLabel,
    ];
  }

  const sortedRows = Object.keys(existingMap)
    .map(function (k) { return existingMap[k]; })
    .sort(function (a, b) {
      return String(a[0] || '').localeCompare(String(b[0] || ''));
    });

  summarySheet.clear();

  const colCount = SUMMARY_HEADERS.length;
  const allRows = [SUMMARY_HEADERS].concat(sortedRows);
  const bgs = [Array(colCount).fill('#C9DAF8')];
  const weights = [Array(colCount).fill('bold')];
  const aligns = [Array(colCount).fill('center')];

  for (var idx = 0; idx < sortedRows.length; idx++) {
    const bg = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
    bgs.push(Array(colCount).fill(bg));
    weights.push([
      'bold', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'bold', 'bold', 'normal',
    ]);
    aligns.push([
      'left', 'center', 'center', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'center', 'center',
    ]);
  }

  const range = summarySheet.getRange(1, 1, allRows.length, colCount);
  range.setValues(allRows);
  range.setBackgrounds(bgs);
  range.setFontWeights(weights);
  range.setHorizontalAlignments(aligns);
  range.setVerticalAlignment('middle');
  range.setFontFamily('Calibri');
  range.setFontSize(10);
  range.setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);

  summarySheet.setFrozenRows(1);
  summarySheet.setRowHeight(1, 32);

  const summaryWidths = [180, 110, 175, 130, 110, 155, 115, 120, 130, 155, 155, 105, 135];
  for (var sc = 0; sc < summaryWidths.length; sc++) {
    summarySheet.setColumnWidth(sc + 1, summaryWidths[sc]);
  }
}
