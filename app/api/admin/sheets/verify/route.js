import { NextResponse } from 'next/server';
import { requireAdmin } from '../../../../../lib/supabase/admin-auth.js';
import { fetchGvizTable, parseZoomTable } from '../../../../../lib/zoom-sheets.js';

export const dynamic = 'force-dynamic';

const SHEET_ID_RE = /^[a-zA-Z0-9_-]{10,128}$/;

export async function POST(request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const sheetId = String(body.sheetId || '').trim();
  const tabName = String(body.tabName || '').trim();
  const kind = body.kind === 'schedule' ? 'schedule' : 'zoom';

  if (!sheetId || !tabName) {
    return NextResponse.json(
      { ok: false, error: 'Both "sheetId" and "tabName" are required.' },
      { status: 400 }
    );
  }
  if (!SHEET_ID_RE.test(sheetId)) {
    return NextResponse.json(
      { ok: false, error: 'Invalid Google Sheet ID format.' },
      { status: 400 }
    );
  }

  try {
    const table = await fetchGvizTable(sheetId, tabName, true);
    const rowCount = table?.rows?.length || 0;

    if (kind === 'zoom') {
      const parsed = parseZoomTable(table);
      return NextResponse.json({
        ok: true,
        sheetId,
        tabName,
        kind,
        rowCount,
        detectedFormat: parsed.format,
        sampleHeaders: (parsed.headers || []).filter(Boolean).slice(0, 22),
        parsedLinksCount: parsed.entries.length,
      });
    }

    const colHeaders = (table?.cols || []).map(c => String(c?.label || '').trim()).filter(Boolean);
    const firstRowHeaders =
      colHeaders.length > 0
        ? colHeaders
        : (table?.rows?.[0]?.c || []).map(c => (c?.v ? String(c.v).trim() : '')).filter(Boolean);

    return NextResponse.json({
      ok: true,
      sheetId,
      tabName,
      kind,
      rowCount,
      detectedFormat: 'schedule_grid',
      sampleHeaders: firstRowHeaders.slice(0, 12),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        sheetId,
        tabName,
        kind,
        error: err?.message || 'Failed to verify Google Sheet tab.',
      },
      { status: 422 }
    );
  }
}
