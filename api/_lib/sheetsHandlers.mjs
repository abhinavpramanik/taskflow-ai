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

function getSheetsConfig() {
  const webhookUrl = (process.env.GOOGLE_APPS_SCRIPT_URL || '').trim();
  const secret = (process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim();
  const sheetViewUrl = (process.env.GOOGLE_SHEET_URL || '').trim();
  return {
    webhookUrl,
    secret,
    sheetViewUrl,
    configured: Boolean(webhookUrl && secret),
  };
}

export function handleSheetsStatus(req, res) {
  const cfg = getSheetsConfig();
  let includeUrl = false;
  if (req?.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      includeUrl = parsed.searchParams.get('includeUrl') === '1';
    } catch {
      includeUrl = false;
    }
  }
  sendJson(res, 200, {
    ok: true,
    configured: cfg.configured,
    sheetViewUrl: includeUrl ? cfg.sheetViewUrl : '',
  });
}

export async function handleSheetsSync(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed. Use POST.' });
    return;
  }

  const cfg = getSheetsConfig();
  if (!cfg.configured) {
    sendJson(res, 503, {
      ok: false,
      configured: false,
      error:
        'Google Apps Script sync is not configured. Set GOOGLE_APPS_SCRIPT_URL and GOOGLE_APPS_SCRIPT_SECRET in .env.',
    });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const employees = Array.isArray(body?.employees) ? body.employees : [];

    if (employees.length === 0) {
      sendJson(res, 400, { ok: false, error: 'At least one employee payload is required.' });
      return;
    }

    if (employees.length > 20) {
      sendJson(res, 400, {
        ok: false,
        error: 'Too many employees in a single sync request (max 20 per batch).',
      });
      return;
    }

    const upstream = await fetch(cfg.webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        secret: cfg.secret,
        employees,
      }),
      redirect: 'follow',
    });

    const rawText = await upstream.text();
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      sendJson(res, 502, {
        ok: false,
        error:
          'Apps Script did not return JSON. Ensure the Web App is deployed with "Who has access: Anyone" and the URL ends in /exec.',
      });
      return;
    }

    if (!upstream.ok || !parsed?.ok) {
      sendJson(res, 502, {
        ok: false,
        error: parsed?.error || `Apps Script returned HTTP ${upstream.status}.`,
      });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      configured: true,
      syncedCount: parsed.syncedCount ?? employees.length,
      syncedTabs: parsed.syncedTabs ?? [],
      spreadsheetUrl: parsed.spreadsheetUrl || cfg.sheetViewUrl || '',
      syncedAt: parsed.syncedAt || new Date().toISOString(),
    });
  } catch (err) {
    sendJson(res, 500, {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to sync with Google Sheets.',
    });
  }
}
