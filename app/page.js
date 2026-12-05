import { loadActiveRuntimeContext } from '../lib/db-context.js';
import { getLiveDataset, toPublicDataset } from '../lib/sheets.js';
import StudentApp from '../components/StudentApp';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  let initialData = null;
  let initialError = null;

  try {
    const { supabaseConfigured, term, settings, courseMasterMap, dbError } =
      await loadActiveRuntimeContext();

    const dataset = await getLiveDataset({
      forceRefresh: false,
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

    initialData = {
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
      dbError,
    };
  } catch (err) {
    initialError = err?.message || 'Failed to load initial timetable dataset.';
  }

  return <StudentApp initialData={initialData} initialError={initialError} />;
}
