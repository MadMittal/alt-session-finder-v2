import { NextResponse } from 'next/server';
import { apiCacheHeaders } from '../../../lib/config.js';
import { loadActiveRuntimeContext } from '../../../lib/db-context.js';
import { getLiveDataset, toPublicDataset } from '../../../lib/sheets.js';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const forceRefresh = searchParams.get('refresh') === '1' || searchParams.get('force') === '1';

    const { supabaseConfigured, term, settings, courseMasterMap, dbError } =
      await loadActiveRuntimeContext();

    const dataset = await getLiveDataset({
      forceRefresh,
      sheetId: term.schedule_sheet_id,
      tabName: term.schedule_tab_name,
      toggles: settings,
      courseMasterMap,
      zoomSheetId: term.zoom_sheet_id,
      zoomTabName: term.zoom_tab_name,
      showZoomLinks: settings.show_zoom_links,
    });

    const publicDataset = toPublicDataset(dataset);
    if (!settings.show_zoom_links) {
      publicDataset.sessions = publicDataset.sessions.map(({ zoomLink, ...rest }) => ({
        ...rest,
        zoomLink: null,
      }));
    }

    return NextResponse.json(
      {
        term,
        settings,
        dataset: publicDataset,
        zoomStatus: dataset.meta?.zoomStatus || {
          enabled: settings.show_zoom_links,
          ok: true,
          totalLinks: 0,
          matchedCount: 0,
          error: null,
        },
        supabaseConfigured,
        dbError: dbError ? 'Database configuration fallback active.' : null,
      },
      { headers: apiCacheHeaders(forceRefresh) }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: err?.message || 'Failed to bootstrap timetable dataset.',
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
