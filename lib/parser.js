// ============================================================
// lib/parser.js — Pure string, cell, and classification logic
// Supports dynamic courseMasterMap + toggles (quizzes, tests, edterm)
// ============================================================

import {
  FACULTY_MAP,
  QUIZ_PATTERN,
  TEST_PATTERN,
  EDTERM_PATTERN,
  isNonAcademicSession,
} from './config.js';

const FACULTY_REGEXES = Object.entries(FACULTY_MAP).map(([key, course]) => [
  new RegExp(`\\b${escapeRegex(key)}\\b`, 'i'),
  course,
]);

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const SLOT_TIMES = [
  { start: 540, end: 660 },   // 09:00 - 11:00
  { start: 675, end: 795 },   // 11:15 - 13:15
  { start: 855, end: 975 },   // 14:15 - 16:15
  { start: 990, end: 1110 },  // 16:30 - 18:30
];
export const EVENING_SLOT = { start: 1125, end: 1245 };

const TIME_LINE_RE = /^\s*(\d{1,2}(?:[.:]\d{2})?\s*(?:am|pm)?\s*to\s*\d{1,2}(?:[.:]\d{2})?\s*(?:am|pm)?)\s*[-–]\s*(.+)$/i;
const TIME_ONLY_RE = /^\s*\d{1,2}(?:[.:]\d{2})?\s*(?:am|pm)?\s*to\s*\d{1,2}(?:[.:]\d{2})?\s*(?:am|pm)?\s*$/i;

function toMinutes(token, ampm) {
  const clean = String(token || '').replace(/am|pm/gi, '').trim().replace(/^(\d{1,2})\.(\d{2})$/, '$1:$2');
  const parts = clean.split(':');
  const h = parseInt(parts[0], 10);
  const m = parts.length > 1 ? parseInt(parts[1], 10) : 0;
  if (isNaN(h) || isNaN(m) || h < 1 || h > 23 || m < 0 || m > 59) return null;
  if (h > 12) return h * 60 + m;
  let h24 = h % 12;
  if (ampm === 'pm') h24 += 12;
  return h24 * 60 + m;
}

/** Parse time range like "11.15 am to 1.15 pm" or "5:00 pm to 6:00" into minutes since midnight. */
export function parseRange(str) {
  if (!str) return null;
  const s = String(str).trim();
  const idx = s.toLowerCase().indexOf(' to ');
  if (idx >= 0) {
    const startStr = s.slice(0, idx).trim();
    const endStr = s.slice(idx + 4).trim();
    const startHasAm = /am/i.test(startStr);
    const startHasPm = /pm/i.test(startStr);
    const endHasAm = /am/i.test(endStr);
    const endHasPm = /pm/i.test(endStr);

    let startAmPm = startHasAm ? 'am' : startHasPm ? 'pm' : null;
    let endAmPm = endHasAm ? 'am' : endHasPm ? 'pm' : null;

    if (!startAmPm && endAmPm) {
      if (endAmPm === 'am') {
        startAmPm = 'am';
      } else {
        const amProbe = toMinutes(startStr, 'am');
        startAmPm = (amProbe !== null && amProbe >= 480) ? 'am' : 'pm';
      }
    } else if (startAmPm && !endAmPm) {
      endAmPm = startAmPm;
    } else if (!startAmPm && !endAmPm) {
      const sProbe = toMinutes(startStr, 'am');
      startAmPm = (sProbe !== null && sProbe >= 480) ? 'am' : 'pm';
      endAmPm = startAmPm;
    }

    const startMin = toMinutes(startStr, startAmPm);
    let endMin = toMinutes(endStr, endAmPm);
    if (startMin === null || endMin === null) return null;
    if (endMin <= startMin && startAmPm === 'am' && !endHasAm && !endHasPm) {
      endMin = toMinutes(endStr, 'pm');
    }
    if (endMin === null || endMin <= startMin) return null;
    return { start: startMin, end: endMin };
  }
  return null;
}

/** Fraction of non-whitespace characters marked with strikethrough. */
export function strikeRatio(text, strikeMap) {
  if (!text || !strikeMap || strikeMap.length === 0) return 0.0;
  let nonSpaceTotal = 0;
  let struckTotal = 0;
  const len = Math.min(text.length, strikeMap.length);
  for (let i = 0; i < len; i++) {
    const ch = text[i];
    if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r') {
      nonSpaceTotal++;
      if (strikeMap[i]) struckTotal++;
    }
  }
  return nonSpaceTotal === 0 ? 0.0 : struckTotal / nonSpaceTotal;
}

/** Extract normalized lowercase faculty key from a display string. */
export function facultyKey(name) {
  const cleaned = String(name || '')
    .replace(/\([^)]*\)/g, '')
    .trim()
    .replace(/^[-–:\s]+/, '')
    .replace(/^dr\.?\s+/i, '')
    .trim();
  return (cleaned.split(/[\s,\-]+/)[0] || '').toLowerCase();
}

const MASTER_KEY_ALIASES = {
  tathagath: 'tathagata',
};

function normalizeMasterKey(key) {
  const lower = String(key || '').toLowerCase().trim();
  return MASTER_KEY_ALIASES[lower] || lower;
}

function formatMasterDisplay(key) {
  const norm = normalizeMasterKey(key);
  if (!norm) return null;
  const titled = norm
    .split(/\s+/)
    .filter(Boolean)
    .map(w => capitalize(w))
    .join(' ');
  if (/^(prof\.?|dr\.?)\s+/i.test(titled)) return titled;
  return `Prof. ${titled}`;
}

/**
 * Resolve a faculty/master string to `{ course, master, masterKey }`.
 * Checks dynamic `courseMasterMap` (from DB) first, then falls back to `FACULTY_MAP`.
 * Returns `null` if unmapped.
 */
export function resolveFacultyCourse(name, courseMasterMap = null) {
  const fKey = normalizeMasterKey(facultyKey(name));
  const lowerName = String(name || '').toLowerCase().trim();

  if (courseMasterMap) {
    const entries = courseMasterMap instanceof Map
      ? Array.from(courseMasterMap.entries())
      : Object.entries(courseMasterMap);

    // 1. Exact first-token match
    for (const [k, entry] of entries) {
      const nk = normalizeMasterKey(k);
      if (nk && nk === fKey) {
        const course = typeof entry === 'string' ? entry : entry?.course;
        const displayName = typeof entry === 'object' && entry?.displayName ? entry.displayName : formatMasterDisplay(k);
        if (course) return { course, master: displayName, masterKey: nk };
      }
    }
    // 2. Word-boundary match anywhere in raw name
    for (const [k, entry] of entries) {
      const cleanKey = String(k).toLowerCase().trim();
      if (!cleanKey) continue;
      if (new RegExp(`\\b${escapeRegex(cleanKey)}\\b`, 'i').test(lowerName)) {
        const nk = normalizeMasterKey(cleanKey);
        const course = typeof entry === 'string' ? entry : entry?.course;
        const displayName = typeof entry === 'object' && entry?.displayName ? entry.displayName : formatMasterDisplay(cleanKey);
        if (course) return { course, master: displayName, masterKey: nk };
      }
    }
  }

  if (fKey && FACULTY_MAP[fKey]) {
    return {
      course: FACULTY_MAP[fKey],
      master: formatMasterDisplay(fKey),
      masterKey: fKey,
    };
  }
  for (const [rx, cName] of FACULTY_REGEXES) {
    if (rx.test(lowerName)) {
      const rawKey = rx.source.replace(/^\\b|\\b$/g, '').replace(/\\(.)/g, '$1');
      const nk = normalizeMasterKey(rawKey);
      return {
        course: cName,
        master: formatMasterDisplay(nk),
        masterKey: nk,
      };
    }
  }
  return null;
}

/**
 * Classify a session entry into structured { type, course, baseCourse, master, masterKey, category }.
 * Supports `toggles` (`show_quizzes`, `show_tests`, `show_edterm`) and `courseMasterMap`.
 */
export function classifySession(rawName, rawText = '', options = {}) {
  const { toggles = {}, courseMasterMap = null } = options;
  const name = String(rawName || '').trim();
  const full = (name + ' ' + String(rawText || '')).trim();

  if (isNonAcademicSession(name, rawText, toggles)) {
    return { type: 'Non-Academic', course: 'Non-Academic', baseCourse: 'Non-Academic', master: null, masterKey: null, category: null };
  }
  if (/^\s*holiday\s*$/i.test(name) || /\bholiday\b/i.test(name)) {
    return { type: 'Holiday', course: 'Holiday', baseCourse: 'Holiday', master: null, masterKey: null, category: null };
  }
  if (/^tenta[ti]/i.test(name) || /\breserved\s+for\s+end/i.test(name)) {
    return { type: 'Tentative', course: 'Tentative', baseCourse: 'Tentative', master: null, masterKey: null, category: null };
  }
  if (/\bterm\s*break\b/i.test(full)) {
    return { type: 'Term Break', course: 'Term Break', baseCourse: 'Term Break', master: null, masterKey: null, category: null };
  }

  // Toggled assessment categories: Quiz, Test, EdTerm
  const cleanLabel = name.replace(/^[-–:]\s*/, '').trim();
  if (toggles?.show_quizzes && QUIZ_PATTERN.test(full)) {
    const mapped = resolveFacultyCourse(name, courseMasterMap);
    const label = mapped ? `${mapped.course} Quiz` : (cleanLabel ? capitalize(cleanLabel) : 'Quiz');
    return {
      type: 'Quiz',
      course: label,
      baseCourse: label,
      master: mapped?.master || null,
      masterKey: mapped?.masterKey || null,
      category: 'Quiz',
    };
  }
  if (toggles?.show_tests && TEST_PATTERN.test(full)) {
    const mapped = resolveFacultyCourse(name, courseMasterMap);
    const label = mapped ? `${mapped.course} Test` : (cleanLabel ? capitalize(cleanLabel) : 'Test');
    return {
      type: 'Test',
      course: label,
      baseCourse: label,
      master: mapped?.master || null,
      masterKey: mapped?.masterKey || null,
      category: 'Test',
    };
  }
  if (toggles?.show_edterm && EDTERM_PATTERN.test(full)) {
    const mapped = resolveFacultyCourse(name, courseMasterMap);
    const label = mapped ? `${mapped.course} EdTerm` : (cleanLabel ? capitalize(cleanLabel) : 'EdTerm');
    return {
      type: 'EdTerm',
      course: label,
      baseCourse: label,
      master: mapped?.master || null,
      masterKey: mapped?.masterKey || null,
      category: 'EdTerm',
    };
  }

  // Separate ODCs BEFORE faculty mapping so they never inflate Course Session #s
  if (/\bodc\b/i.test(name)) {
    const subj = resolveFacultyCourse(name, courseMasterMap);
    const clean = name.replace(/\bodc\b/i, '').trim();
    const label = subj ? `${subj.course} ODC` : (clean ? `${clean} ODC` : 'ODC');
    return {
      type: 'ODC',
      course: label,
      baseCourse: label,
      master: subj?.master || null,
      masterKey: subj?.masterKey || null,
      category: null,
    };
  }
  if (/^elective\b/i.test(name)) {
    return { type: 'Elective', course: 'Elective', baseCourse: 'Elective', master: null, masterKey: null, category: null };
  }
  if (/\bactivity\b/i.test(full)) {
    return { type: 'Out of Class Activity', course: 'Out of Class Activity', baseCourse: 'Out of Class Activity', master: null, masterKey: null, category: null };
  }

  const mappedCourse = resolveFacultyCourse(name, courseMasterMap);
  if (mappedCourse) {
    return {
      type: 'Course',
      course: mappedCourse.course,
      baseCourse: mappedCourse.course,
      master: mappedCourse.master,
      masterKey: mappedCourse.masterKey,
      category: null,
    };
  }

  const fallbackCourse = cleanLabel ? capitalize(cleanLabel) : 'Academic Class';
  return {
    type: 'Course',
    course: fallbackCourse,
    baseCourse: fallbackCourse,
    master: null,
    masterKey: null,
    category: null,
  };
}

/** Extract room identifier from continuation/raw cell text. */
export function extractRoom(raw) {
  const m = /\b(CDS\s*\d+|C\.\s*\d+|LT\s*\d+|Lab\s*\d+|Room\s*\d+)\b/i.exec(String(raw || ''));
  if (!m) return 'TBD';
  const room = m[1].replace(/\s+/g, ' ').trim();
  if (/^c\.\s*/i.test(room)) {
    return room.replace(/^c\.\s*/i, 'Capital ');
  }
  return room.toUpperCase();
}

/** Split one cell (with optional per-character strikethrough flags) into parsed session entries. */
export function splitCellEntries(text, strikeArr, slot) {
  const str = String(text || '');
  const strikes = Array.isArray(strikeArr) ? strikeArr : [];
  const lines = str.split('\n');
  const entries = [];
  let cur = null;
  let charPos = 0;

  const finalize = () => {
    if (!cur || !cur.name || cur.name.length < 2) return;
    const raw = str.slice(cur.charStart, cur.charEnd);
    const slice = strikes.slice(cur.charStart, cur.charEnd);
    entries.push({
      name: cur.name,
      raw,
      startMin: cur.startMin,
      endMin: cur.endMin,
      strikeRatio: strikeRatio(raw, slice),
      untimed: cur.untimed || false,
    });
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineStart = charPos;
    const lineEnd = charPos + line.length;
    charPos = lineEnd + (i < lines.length - 1 ? 1 : 0);

    if (TIME_ONLY_RE.test(line)) {
      finalize();
      cur = null;
      continue;
    }

    const tm = TIME_LINE_RE.exec(line);
    if (tm) {
      finalize();
      const range = parseRange(tm[1]);
      cur = {
        name: tm[2].trim(),
        charStart: lineStart,
        charEnd: lineEnd,
        startMin: range ? range.start : slot.start,
        endMin: range ? range.end : slot.end,
        untimed: false,
      };
    } else if (cur && line.trim()) {
      cur.charEnd = lineEnd;
    } else if (!cur && /^\s*holiday\s*$/i.test(line)) {
      cur = {
        name: 'Holiday',
        charStart: lineStart,
        charEnd: lineEnd,
        startMin: slot.start,
        endMin: slot.end,
        untimed: true,
      };
    }
  }

  finalize();
  return entries;
}

function capitalize(str) {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}
