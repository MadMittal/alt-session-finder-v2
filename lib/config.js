// ============================================================
// lib/config.js — Core Configuration, Constants & IST Date Helpers
// Alt Session Finder v2
// ============================================================

export const SECTIONS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export const HARD_BLOCKING = new Set([
  'Course',
  'Unmapped',
  'ReExam',
  'EndTerm',
  'EdTerm',
  'Quiz',
  'Test',
  'CXO',
  'Outclass',
  'SA',
  'ODC',
  'Workshop',
  'CEP',
]);

export const FACULTY_MAP = {
  'bhupesh':   'Market Research 1',
  'praxel':    'AI in Business - 3',
  'makers':    'Prod Lab',
  'aparna':    'Digital Marketing',
  'vivek':     'Digital Marketing',
  'jit':       'Digital Marketing',
  'pranav':    'Financial Modelling',
  'mayank':    'Financial Modelling',
  'avantika':  'HRM',
  'tathagata': 'HRM',
  'tathagath': 'HRM',
  'arindham':  'HRM',
  'saurabh':   'Science of Selling',
  'rishabh':   'Science of Selling',
  'garima':    'Macro Economics',
  'kunal':     'Macro Economics',
  'ashish':    'B2B Marketing',
  'harsh':     'B2B Marketing',
  'shreyas':   'Unit Economics',
  'rohit':     'Unit Economics',
  'sachi':     'Category Management',
  'ritesh':    'Category Management',
  'payal':     'Business Valuation',
  'tarun':     'IAPM',
  'bhanu':     'Product Growth',
  'sainath':   'Diversity, Equity & Inclusion',
};

export const QUIZ_PATTERN = /\bquiz(?:zes)?\b/i;
export const TEST_PATTERN = /\b(?:surprise\s*)?test\b/i;
export const EDTERM_PATTERN = /\b(?:end\s*[-–]?\s*term|endterm|ed\s*[-–]?\s*term|edterm|mid\s*[-–]?\s*term|midterm)\b/i;

// Strictly non-academic or excluded sessions regardless of toggles
export const ALWAYS_NON_ACADEMIC_PATTERNS = [
  /\b(?:out\s*class|outclclass|outclass|out\s*of\s*class)\b/i,
  /\b(?:cep|kushagra)\b/i,
  /\b(?:sa|student\s*affairs|case\s*union)\b/i,
  /\bpracticum\b/i,
  /\bc(?:e)?xo\b/i,
  /\b(?:re\s*[-–]?\s*exam(?:ination)?|reexam(?:ination)?)\b/i,
  /\b(?:workshop|masterclass|guest\s*lecture|bootcamp)\b/i,
];

export const NON_ACADEMIC_PATTERNS = [
  ...ALWAYS_NON_ACADEMIC_PATTERNS,
  EDTERM_PATTERN,
  QUIZ_PATTERN,
  TEST_PATTERN,
];

/**
 * Determine whether a session is non-academic (and should be dropped),
 * respecting admin toggles for quizzes, tests, and end-term/edterm exams.
 */
export function isNonAcademicSession(course, rawText = '', toggles = {}) {
  const t = (String(course || '') + ' ' + String(rawText || '')).trim();
  if (!t) return false;
  if (ALWAYS_NON_ACADEMIC_PATTERNS.some(rx => rx.test(t))) return true;
  if (!toggles?.show_quizzes && QUIZ_PATTERN.test(t)) return true;
  if (!toggles?.show_tests && TEST_PATTERN.test(t)) return true;
  if (!toggles?.show_edterm && EDTERM_PATTERN.test(t)) return true;
  return false;
}

const IST_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Return current calendar date in IST (Asia/Kolkata) formatted as YYYY-MM-DD. */
export function getTodayIST(date = new Date()) {
  return IST_DATE_FMT.format(date);
}

/** Add signed days to a YYYY-MM-DD ISO string using pure UTC arithmetic. */
export function addDaysISO(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

export const CFG = {
  SOURCE_SHEET_ID:
    (typeof process !== 'undefined' && (process.env?.DEFAULT_SCHEDULE_SHEET_ID || process.env?.SOURCE_SHEET_ID)) ||
    '1esfFF_aoab5VoxNUg7IWLqYgwO-sEJUDtVIQ1k78Olk',
  SHEET_NAME:
    (typeof process !== 'undefined' && (process.env?.DEFAULT_SCHEDULE_TAB_NAME || process.env?.SHEET_NAME)) ||
    'C7 PreLMS T3',
  ZOOM_SHEET_ID:
    (typeof process !== 'undefined' && process.env?.DEFAULT_ZOOM_SHEET_ID) ||
    '1q0bLvItgsp4pa79oON8qV8FHS5Z6vVhOwKy43jfi-ao',
  ZOOM_TAB_NAME:
    (typeof process !== 'undefined' && process.env?.DEFAULT_ZOOM_TAB_NAME) ||
    'Term 3 Zoom links',
  TIMEZONE: 'Asia/Kolkata',
  DEFAULT_RANGE_DAYS: 14,
  CACHE_TTL_MS: 5 * 60 * 1000, // 5 minutes in-memory cache
  STRIKE_RATIO: 0.5,
  TERM_LABEL: 'Cohort 7 — Term 3',
};

/** HTTP caching headers for API JSON responses. */
export function apiCacheHeaders(forceRefresh = false) {
  return forceRefresh
    ? { 'Cache-Control': 'no-store' }
    : {
        'Cache-Control': 'public, max-age=0, must-revalidate',
        'Vercel-CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=60',
      };
}
