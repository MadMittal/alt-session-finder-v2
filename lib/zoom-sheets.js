// ============================================================
// lib/zoom-sheets.js — Zoom Links Google Sheet Ingestion & Session Joiner
// Supports:
//  1) Live 22-col wide section-matrix ("Term 3 Zoom links": A-F meta+Date, G-N Time A-H, O-V Zoom Link A-H)
//  2) 13-col Zoom_Links_Template.xlsx layout
// Never falls back to 'Sheet1'; always queries the exact configured tab.
// ============================================================

import { SECTIONS } from './config.js';
import { parseRange } from './parser.js';
import { listWorkbookTabsFromXlsx } from './sheets.js';

const COURSE_ALIAS_MAP = {
  'makers lab': 'prod lab',
  'makerslab': 'prod lab',
  'prod lab': 'prod lab',
  'prodlab': 'prod lab',
};

/** Normalize course names for Zoom matching (lowercase, collapsed spaces, alias mapping). */
export function normalizeCourseForZoom(name) {
  let clean = String(name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  if (COURSE_ALIAS_MAP[clean]) {
    clean = COURSE_ALIAS_MAP[clean];
  }
  return clean;
}

/** Validate that a string is a safe https:// URL (e.g. Zoom link). */
export function isValidZoomUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!/^https:\/\/[^\s]+$/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

/** Parse gviz Date(y,m,d) or ISO / DD-MM-YYYY string into YYYY-MM-DD. */
export function parseGvizDate(cell) {
  if (!cell) return null;
  const rawV = cell.v !== undefined && cell.v !== null ? String(cell.v) : '';
  const rawF = cell.f !== undefined && cell.f !== null ? String(cell.f) : '';

  for (const s of [rawV, rawF]) {
    const dm = s.match(/Date\((\d{4}),\s*(\d{1,2}),\s*(\d{1,2})\)/);
    if (dm) {
      return `${dm[1]}-${String(Number(dm[2]) + 1).padStart(2, '0')}-${String(dm[3]).padStart(2, '0')}`;
    }
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

    const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
    if (dmy) {
      const y = parseInt(dmy[3], 10) < 100 ? 2000 + parseInt(dmy[3], 10) : parseInt(dmy[3], 10);
      return `${y}-${String(parseInt(dmy[2], 10)).padStart(2, '0')}-${String(parseInt(dmy[1], 10)).padStart(2, '0')}`;
    }
  }
  return null;
}

/** Parse time range supporting both "9:00 AM to 11:00 AM" and "09:00 - 11:00" / "11:15 AM - 1:15 PM". */
export function parseZoomTimeRange(str) {
  if (!str) return null;
  const s = String(str).trim();
  const direct = parseRange(s);
  if (direct) return direct;

  // Replace single dash/en-dash separator with ' to ' so parseRange can handle it
  const dashMatch = s.match(/^(.+?)\s*[-–]\s*(.+)$/);
  if (dashMatch) {
    return parseRange(`${dashMatch[1].trim()} to ${dashMatch[2].trim()}`);
  }
  return null;
}

function cellText(cell) {
  if (!cell) return '';
  if (cell.f !== undefined && cell.f !== null && String(cell.f).trim() !== '') {
    return String(cell.f).trim();
  }
  if (cell.v !== undefined && cell.v !== null) {
    return String(cell.v).trim();
  }
  return '';
}

/**
 * Fetch and parse a gviz JSON table for a specific tab name (never falls back to Sheet1).
 * Also verifies against the workbook's actual tab list when XLSX export is accessible,
 * because Google Sheets' gviz endpoint silently returns the first tab for unknown sheet names.
 */
export async function fetchGvizTable(sheetId, tabName, forceRefresh = false) {
  if (!sheetId || !String(sheetId).trim()) {
    throw new Error('Google Sheet ID is missing.');
  }
  if (!tabName || !String(tabName).trim()) {
    throw new Error('Google Sheet tab name is missing. Refusing to default to Sheet1.');
  }

  const cleanId = String(sheetId).trim();
  const cleanTab = String(tabName).trim();

  // Verify tab name exists in the workbook if XLSX export is reachable
  try {
    const xlsxUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(cleanId)}/export?format=xlsx`;
    const xlsxRes = await fetch(xlsxUrl, {
      ...(forceRefresh ? { cache: 'no-store' } : { next: { revalidate: 300 } }),
      signal: AbortSignal.timeout(15000),
    });
    if (xlsxRes && xlsxRes.ok) {
      const buf = Buffer.from(await xlsxRes.arrayBuffer());
      const tabs = listWorkbookTabsFromXlsx(buf);
      if (tabs.length > 0) {
        const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const wanted = norm(cleanTab);
        if (!tabs.some(t => norm(t) === wanted)) {
          throw new Error(
            `Tab "${cleanTab}" not found in Google Sheet. Available tabs: ${tabs.join(', ')}`
          );
        }
      }
    }
  } catch (tabCheckErr) {
    // Re-throw explicit tab-not-found errors; ignore if XLSX export wasn't mocked/available
    if (tabCheckErr?.message?.includes('not found in Google Sheet')) {
      throw tabCheckErr;
    }
  }

  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(cleanId)}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(cleanTab)}`;
  const res = await fetch(url, {
    ...(forceRefresh ? { cache: 'no-store' } : { next: { revalidate: 300 } }),
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching tab "${cleanTab}" from Google Sheets.`);
  }

  const text = await res.text();
  if (/<!doctype html|<html/i.test(text)) {
    throw new Error(`Sheet "${cleanId}" returned HTML instead of gviz JSON. Ensure the sheet is shared ("Anyone with the link can view").`);
  }

  const jsonStr = text.replace(/^[^{]*/, '').replace(/[^}]*$/, '');
  let parsed;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    throw new Error(`Invalid gviz JSON response for tab "${cleanTab}".`);
  }

  if (parsed.status === 'error') {
    const msg = (parsed.errors || []).map(e => e.detailed_message || e.message).filter(Boolean).join('; ');
    throw new Error(msg || `Tab "${cleanTab}" could not be read from Google Sheets.`);
  }

  return parsed.table || { cols: [], rows: [] };
}

/**
 * Detect whether a gviz table is the 22-column section-matrix layout
 * or the 13-column Zoom_Links_Template layout, and extract Zoom entries.
 */
export function parseZoomTable(table) {
  const cols = table?.cols || [];
  const rows = table?.rows || [];

  const colLabels = cols.map(c => String(c?.label || '').trim());
  let headerRowIdx = -1;
  let headers = colLabels;

  // If colLabels are mostly empty, look for header row in first 5 rows
  const nonEmptyColLabels = colLabels.filter(Boolean).length;
  if (nonEmptyColLabels < 3) {
    for (let r = 0; r < Math.min(5, rows.length); r++) {
      const cells = (rows[r]?.c || []).map(cellText);
      const joined = cells.join(' ').toLowerCase();
      if (/\bdate\b/.test(joined) && (/\bzoom\b|\blink\b|\burl\b/.test(joined) || /\bsession\b/.test(joined))) {
        headerRowIdx = r;
        headers = cells;
        break;
      }
    }
  }

  const maxRowCols = rows.reduce((m, r) => Math.max(m, (r?.c || []).length), cols.length);
  const dataRows = headerRowIdx >= 0 ? rows.slice(headerRowIdx + 1) : rows;

  const isMatrix22 =
    maxRowCols >= 22 ||
    headers.some(h => /session\s*time\s*[a-h]/i.test(h)) ||
    headers.some(h => /zoom\s*link\s*[a-h]/i.test(h));

  if (isMatrix22) {
    return {
      format: 'matrix_22col',
      headers,
      entries: parseMatrix22ZoomRows(dataRows, headers),
    };
  }

  return {
    format: 'template_13col',
    headers,
    entries: parseTemplate13ZoomRows(dataRows, headers),
  };
}

function parseMatrix22ZoomRows(dataRows, headers) {
  // Cols A-F (0..5) hold metadata + Date + Course
  let dateColIdx = headers.findIndex((h, idx) => idx < 6 && /\bdate\b/i.test(h));
  let courseColIdx = headers.findIndex((h, idx) => idx < 6 && /\b(course|subject|module|class|topic)\b/i.test(h));

  // Fallback column inference from data rows if headers weren't labeled
  if (dateColIdx < 0) {
    for (const r of dataRows.slice(0, 10)) {
      const c = r?.c || [];
      for (let i = 0; i < Math.min(6, c.length); i++) {
        if (parseGvizDate(c[i])) {
          dateColIdx = i;
          break;
        }
      }
      if (dateColIdx >= 0) break;
    }
  }
  if (dateColIdx < 0) dateColIdx = 0;

  if (courseColIdx < 0) {
    courseColIdx = headers.findIndex((h, idx) => idx < 6 && idx !== dateColIdx && /\b(name|title)\b/i.test(h));
  }
  if (courseColIdx < 0) {
    // Pick the first non-date column among 0..5 that has non-numeric text
    for (let i = 0; i < 6; i++) {
      if (i === dateColIdx) continue;
      const sample = dataRows.slice(0, 10).map(r => cellText(r?.c?.[i])).find(Boolean);
      if (sample && !/^\d+$/.test(sample) && !/^(mon|tue|wed|thu|fri|sat|sun)/i.test(sample)) {
        courseColIdx = i;
        break;
      }
    }
  }
  if (courseColIdx < 0) courseColIdx = dateColIdx === 0 ? 1 : 0;

  const entries = [];
  for (const r of dataRows) {
    const c = r?.c || [];
    const dateISO = parseGvizDate(c[dateColIdx]);
    if (!dateISO) continue;

    const course = cellText(c[courseColIdx]);
    if (!course) continue;
    const normalizedCourse = normalizeCourseForZoom(course);

    // G-N (6..13): Session Time A-H, O-V (14..21): Zoom Link A-H
    for (let sIdx = 0; sIdx < SECTIONS.length; sIdx++) {
      const section = SECTIONS[sIdx];
      const timeStr = cellText(c[6 + sIdx]);
      const rawUrl = cellText(c[14 + sIdx]);
      if (!isValidZoomUrl(rawUrl)) continue;

      const range = parseZoomTimeRange(timeStr);
      entries.push({
        date: dateISO,
        section,
        course,
        normalizedCourse,
        startMin: range ? range.start : null,
        endMin: range ? range.end : null,
        zoomLink: rawUrl.trim(),
      });
    }
  }
  return entries;
}

function parseTemplate13ZoomRows(dataRows, headers) {
  const findCol = (rx, fallback = -1) => {
    const idx = headers.findIndex(h => rx.test(h));
    return idx >= 0 ? idx : fallback;
  };

  const dateCol = findCol(/\bdate\b/i, 0);
  const sectionCol = findCol(/\bsec(tion)?\b/i, 3);
  const courseCol = findCol(/\b(course|subject|module|class)\b/i, 6);
  const startCol = findCol(/\bstart\b/i, -1);
  const endCol = findCol(/\bend\b/i, -1);
  const timeCol = findCol(/\b(time|slot)\b/i, 4);
  const linkCol = findCol(/\b(zoom|link|url|join)\b/i, 9);

  const entries = [];
  for (const r of dataRows) {
    const c = r?.c || [];
    const dateISO = parseGvizDate(c[dateCol]);
    if (!dateISO) continue;

    const rawSec = cellText(c[sectionCol]).toUpperCase().replace(/^SEC(?:TION)?\s*/i, '');
    const section = SECTIONS.includes(rawSec) ? rawSec : (rawSec === 'ALL' ? 'ALL' : null);
    if (!section) continue;

    const course = cellText(c[courseCol]);
    if (!course) continue;

    const rawUrl = cellText(c[linkCol]);
    if (!isValidZoomUrl(rawUrl)) continue;

    let range = null;
    if (startCol >= 0 && endCol >= 0) {
      const sTxt = cellText(c[startCol]);
      const eTxt = cellText(c[endCol]);
      if (sTxt && eTxt) range = parseRange(`${sTxt} to ${eTxt}`);
    } else if (timeCol >= 0) {
      range = parseZoomTimeRange(cellText(c[timeCol]));
    }

    entries.push({
      date: dateISO,
      section,
      course,
      normalizedCourse: normalizeCourseForZoom(course),
      startMin: range ? range.start : null,
      endMin: range ? range.end : null,
      zoomLink: rawUrl.trim(),
    });
  }
  return entries;
}

/**
 * Fetch Zoom links from the configured sheet & tab.
 * Returns { ok, format, entries, totalLinks, error }.
 */
export async function fetchZoomLinks({ zoomSheetId, zoomTabName, forceRefresh = false } = {}) {
  if (!zoomSheetId || !zoomTabName) {
    return {
      ok: false,
      format: null,
      entries: [],
      totalLinks: 0,
      error: 'Zoom Sheet ID or Tab Name is not configured.',
    };
  }

  try {
    const table = await fetchGvizTable(zoomSheetId, zoomTabName, forceRefresh);
    const parsed = parseZoomTable(table);
    return {
      ok: true,
      format: parsed.format,
      headers: parsed.headers,
      entries: parsed.entries,
      totalLinks: parsed.entries.length,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      format: null,
      entries: [],
      totalLinks: 0,
      error: err?.message || 'Failed to fetch Zoom links.',
    };
  }
}

/**
 * Join Zoom links onto sessions regardless of student enrollment/section.
 * Matches by (dateISO, section, normalizedCourse, startMin/endMin) first,
 * then falls back to (dateISO, section, normalizedCourse).
 */
export function joinZoomLinksToSessions(sessions, zoomEntries = []) {
  if (!Array.isArray(sessions) || sessions.length === 0 || !Array.isArray(zoomEntries) || zoomEntries.length === 0) {
    return { sessions, matchedCount: 0 };
  }

  const exactMap = new Map();
  const fallbackMap = new Map();

  for (const z of zoomEntries) {
    if (!z.zoomLink) continue;
    const baseKey = `${z.date}|${z.section}|${z.normalizedCourse}`;
    if (!fallbackMap.has(baseKey)) {
      fallbackMap.set(baseKey, z.zoomLink);
    }
    if (z.startMin !== null && z.endMin !== null) {
      const exactKey = `${baseKey}|${z.startMin}|${z.endMin}`;
      if (!exactMap.has(exactKey)) {
        exactMap.set(exactKey, z.zoomLink);
      }
    }
  }

  let matchedCount = 0;
  const enriched = sessions.map(s => {
    const normCourse = normalizeCourseForZoom(s.baseCourse || s.course);
    const baseKey = `${s.date}|${s.section}|${normCourse}`;
    const exactKey = `${baseKey}|${s.startMin}|${s.endMin}`;
    const zoomLink = exactMap.get(exactKey) || fallbackMap.get(baseKey) || null;
    if (zoomLink) matchedCount++;
    return { ...s, zoomLink };
  });

  return { sessions: enriched, matchedCount };
}
