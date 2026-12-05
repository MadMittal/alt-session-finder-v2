// ============================================================
// lib/db-context.js — Load active term, settings & course-master map
// Gracefully falls back to CFG defaults if Supabase is unconfigured
// ============================================================

import { CFG } from './config.js';
import { getReadSupabaseClient, isSupabaseConfigured } from './supabase/server.js';

export const DEFAULT_SETTINGS = {
  id: 1,
  show_quizzes: false,
  show_tests: false,
  show_edterm: false,
  show_zoom_links: true,
};

export function getDefaultTerm() {
  return {
    id: null,
    name: 'Term 3',
    code: 'T3',
    schedule_sheet_id: CFG.SOURCE_SHEET_ID,
    schedule_tab_name: CFG.SHEET_NAME,
    zoom_sheet_id: CFG.ZOOM_SHEET_ID,
    zoom_tab_name: CFG.ZOOM_TAB_NAME,
    is_active: true,
  };
}

export async function loadActiveRuntimeContext() {
  let term = getDefaultTerm();
  let settings = { ...DEFAULT_SETTINGS };
  let courseMasterMap = null;
  let dbError = null;
  const supabaseConfigured = isSupabaseConfigured();

  if (!supabaseConfigured) {
    return { supabaseConfigured: false, term, settings, courseMasterMap, dbError: null };
  }

  try {
    const { client, error } = await getReadSupabaseClient();
    if (!client) {
      return { supabaseConfigured: false, term, settings, courseMasterMap, dbError: error };
    }

    const [settingsRes, termRes] = await Promise.all([
      client.from('app_settings').select('*').eq('id', 1).maybeSingle(),
      client.from('terms').select('*').eq('is_active', true).maybeSingle(),
    ]);

    if (settingsRes.data) {
      settings = {
        id: 1,
        show_quizzes: Boolean(settingsRes.data.show_quizzes),
        show_tests: Boolean(settingsRes.data.show_tests),
        show_edterm: Boolean(settingsRes.data.show_edterm),
        show_zoom_links: settingsRes.data.show_zoom_links !== false,
        updated_at: settingsRes.data.updated_at || null,
      };
    }

    if (termRes.data) {
      term = termRes.data;
    }

    if (term?.id) {
      const { data: mappings, error: mapErr } = await client
        .from('course_master_mappings')
        .select('course_id, master_id, courses(id, name, aliases), masters(id, name, title)')
        .eq('term_id', term.id);

      if (!mapErr && Array.isArray(mappings) && mappings.length > 0) {
        const map = {};
        for (const m of mappings) {
          const courseName = m.courses?.name;
          const masterName = m.masters?.name;
          const masterTitle = m.masters?.title !== undefined && m.masters?.title !== null
            ? String(m.masters.title).trim()
            : 'Prof.';
          if (!courseName) continue;

          let displayName = null;
          if (masterName) {
            const cleanName = masterName.trim();
            displayName = masterTitle && !/^(prof\.?|dr\.?)\s+/i.test(cleanName)
              ? `${masterTitle} ${cleanName}`
              : cleanName;
            const fullMaster = cleanName.toLowerCase();
            if (fullMaster) map[fullMaster] = { course: courseName, displayName };
            const firstToken = fullMaster.replace(/^dr\.?\s+/i, '').split(/[\s,\-]+/)[0];
            if (firstToken && firstToken.length >= 2 && !map[firstToken]) {
              map[firstToken] = { course: courseName, displayName };
            }
          }

          if (Array.isArray(m.courses?.aliases)) {
            for (const alias of m.courses.aliases) {
              const a = String(alias || '').trim().toLowerCase();
              if (a && !map[a]) map[a] = courseName;
            }
          }
        }
        if (Object.keys(map).length > 0) {
          courseMasterMap = map;
        }
      }
    }
  } catch (err) {
    dbError = err?.message || 'Failed to load runtime context from Supabase.';
  }

  return { supabaseConfigured, term, settings, courseMasterMap, dbError };
}
