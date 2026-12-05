import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isNonAcademicSession,
  FACULTY_MAP,
} from '../lib/config.js';
import {
  classifySession,
  resolveFacultyCourse,
  splitCellEntries,
  SLOT_TIMES,
} from '../lib/parser.js';
import { buildDataset } from '../lib/build.js';
import {
  queryTimetable,
  queryUpcomingClashDays,
  queryAlternates,
  getClashAdvice,
  querySubjectSessions,
} from '../lib/query.js';
import { joinZoomLinksToSessions } from '../lib/zoom-sheets.js';

test('Toggles: show_quizzes, show_tests, show_edterm ON/OFF behavior', () => {
  // OFF by default -> dropped as Non-Academic
  assert.equal(isNonAcademicSession('Bhupesh Quiz', '', {}), true);
  assert.equal(isNonAcademicSession('Pranav Surprise Test', '', {}), true);
  assert.equal(isNonAcademicSession('End Term Exam', '', {}), true);

  assert.equal(classifySession('Bhupesh Quiz', '', { toggles: {} }).type, 'Non-Academic');
  assert.equal(classifySession('Pranav Test', '', { toggles: {} }).type, 'Non-Academic');
  assert.equal(classifySession('End Term', '', { toggles: {} }).type, 'Non-Academic');

  // ON -> classified with category and included
  const quiz = classifySession('Bhupesh Quiz', '', {
    toggles: { show_quizzes: true },
  });
  assert.equal(quiz.type, 'Quiz');
  assert.equal(quiz.category, 'Quiz');
  assert.equal(quiz.course, 'Market Research 1 Quiz');

  const testSess = classifySession('Pranav Surprise Test', '', {
    toggles: { show_tests: true },
  });
  assert.equal(testSess.type, 'Test');
  assert.equal(testSess.category, 'Test');
  assert.equal(testSess.course, 'Financial Modelling Test');

  const edterm = classifySession('Bhupesh End-Term', '', {
    toggles: { show_edterm: true },
  });
  assert.equal(edterm.type, 'EdTerm');
  assert.equal(edterm.category, 'EdTerm');
  assert.equal(edterm.course, 'Market Research 1 EdTerm');

  // Strictly non-academic sessions remain dropped even when all toggles are ON
  const allOn = { show_quizzes: true, show_tests: true, show_edterm: true };
  for (const label of ['CXO Talk', 'Outclass Session', 'CEP', 'Re-Exam', 'Workshop']) {
    assert.equal(isNonAcademicSession(label, '', allOn), true);
    assert.equal(classifySession(label, '', { toggles: allOn }).type, 'Non-Academic');
  }
});

test('buildDataset respects toggles and dynamic courseMasterMap vs FACULTY_MAP fallback', () => {
  const rawEvents = [
    {
      date: '2026-06-10',
      dow: 'Wed',
      week: 1,
      section: 'A',
      startMin: 540,
      endMin: 660,
      course: 'Market Research 1',
      type: 'Course',
      status: 'Active',
      room: 'CDS 1',
      rawText: '9.00 am to 11.00 am - Bhupesh',
    },
    {
      date: '2026-06-10',
      dow: 'Wed',
      week: 1,
      section: 'A',
      startMin: 675,
      endMin: 795,
      course: 'Financial Modelling',
      type: 'Course',
      status: 'Active',
      room: 'CDS 2',
      rawText: '11.15 am to 1.15 pm - Pranav',
    },
    {
      date: '2026-06-10',
      dow: 'Wed',
      week: 1,
      section: 'A',
      startMin: 855,
      endMin: 975,
      course: 'Market Research 1 Quiz',
      type: 'Quiz',
      category: 'Quiz',
      status: 'Active',
      room: 'CDS 1',
      rawText: '2.15 pm to 4.15 pm - Bhupesh Quiz',
    },
    {
      date: '2026-06-10',
      dow: 'Wed',
      week: 1,
      section: 'A',
      startMin: 990,
      endMin: 1110,
      course: 'Financial Modelling Test',
      type: 'Test',
      category: 'Test',
      status: 'Active',
      room: 'CDS 2',
      rawText: '4.30 pm to 6.30 pm - Pranav Test',
    },
  ];

  // Toggles OFF -> Quiz and Test filtered out
  const dsOff = buildDataset(rawEvents, {
    toggles: { show_quizzes: false, show_tests: false, show_edterm: false },
  });
  assert.equal(dsOff.sessions.length, 2);
  assert.deepEqual(
    dsOff.sessions.map(s => s.course),
    ['Market Research 1', 'Financial Modelling']
  );

  // Toggles ON + dynamic courseMasterMap overriding 'bhupesh', falling back to FACULTY_MAP for 'pranav'
  const courseMasterMap = { bhupesh: 'Consumer Insights Lab' };
  const resolvedOverride = resolveFacultyCourse('Bhupesh', courseMasterMap);
  assert.equal(resolvedOverride.course, 'Consumer Insights Lab');
  assert.equal(resolvedOverride.master, 'Prof. Bhupesh');
  assert.equal(resolvedOverride.masterKey, 'bhupesh');

  const resolvedFallback = resolveFacultyCourse('Pranav', courseMasterMap);
  assert.equal(resolvedFallback.course, FACULTY_MAP.pranav);
  assert.equal(resolvedFallback.master, 'Prof. Pranav');
  assert.equal(resolvedFallback.masterKey, 'pranav');

  // Dynamic courseMasterMap with custom title prefix ('Dr.')
  const drResolved = resolveFacultyCourse('Garima', {
    garima: { course: 'Macro Economics', displayName: 'Dr. Garima' },
  });
  assert.equal(drResolved.course, 'Macro Economics');
  assert.equal(drResolved.master, 'Dr. Garima');
  assert.equal(drResolved.masterKey, 'garima');

  const dsOn = buildDataset(rawEvents, {
    toggles: { show_quizzes: true, show_tests: true, show_edterm: false },
    courseMasterMap,
  });
  assert.equal(dsOn.sessions.length, 4);
  const mrOverride = dsOn.sessions.find(s => s.startMin === 540);
  const fmFallback = dsOn.sessions.find(s => s.startMin === 675);
  assert.equal(mrOverride.course, 'Consumer Insights Lab');
  assert.equal(mrOverride.no, 1);
  assert.equal(fmFallback.course, 'Financial Modelling');
  assert.equal(dsOn.sessions.some(s => s.type === 'Quiz' && s.category === 'Quiz'), true);
  assert.equal(dsOn.sessions.some(s => s.type === 'Test' && s.category === 'Test'), true);
});

test('Parser splitCellEntries handles multiple entries and strikethrough ratios', () => {
  const text = '9.00 am to 11.00 am - Bhupesh\nCDS 101';
  const strikes = new Array(text.length).fill(false);
  const entries = splitCellEntries(text, strikes, SLOT_TIMES[0]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, 'Bhupesh');
  assert.equal(entries[0].startMin, 540);
  assert.equal(entries[0].endMin, 660);
  assert.equal(entries[0].strikeRatio, 0);
});

test('Clash detection, queryAlternates, and getClashAdvice', () => {
  const rawEvents = [
    // Section A has a clash on 2026-06-15 at 09:00-11:00 between Course X and Course Y
    {
      date: '2026-06-15',
      dow: 'Mon',
      week: 2,
      section: 'A',
      startMin: 540,
      endMin: 660,
      course: 'Course X',
      type: 'Course',
      status: 'Active',
      room: 'CDS 1',
    },
    {
      date: '2026-06-15',
      dow: 'Mon',
      week: 2,
      section: 'A',
      startMin: 540,
      endMin: 660,
      course: 'Course Y',
      type: 'Course',
      status: 'Active',
      room: 'CDS 2',
    },
    // Section B offers Course Y #1 on the same day at 14:15-16:15 (free for Sec A)
    {
      date: '2026-06-15',
      dow: 'Mon',
      week: 2,
      section: 'B',
      startMin: 855,
      endMin: 975,
      course: 'Course Y',
      type: 'Course',
      status: 'Active',
      room: 'CDS 3',
      zoomLink: 'https://zoom.us/j/123456789',
    },
    // Section A also has a Quiz on 2026-06-16 (non-swappable)
    {
      date: '2026-06-16',
      dow: 'Tue',
      week: 2,
      section: 'A',
      startMin: 540,
      endMin: 660,
      course: 'Course X Quiz',
      type: 'Quiz',
      category: 'Quiz',
      status: 'Active',
      room: 'CDS 1',
    },
  ];

  const dataset = buildDataset(rawEvents, {
    toggles: { show_quizzes: true },
  });
  // Attach zoomLink back onto Sec B session (buildDataset preserves extra fields)
  const secBSess = dataset.sessions.find(s => s.section === 'B' && s.course === 'Course Y');
  assert.ok(secBSess);
  assert.equal(secBSess.zoomLink, 'https://zoom.us/j/123456789');

  const tt = queryTimetable(dataset, 'A', '2026-06-15', '2026-06-16');
  assert.equal(tt.length, 2);
  assert.equal(tt[0].hasClash, true);
  assert.equal(tt[0].clashClustersCount, 1);
  assert.equal(tt[0].sessions[0].isClashing, true);
  assert.equal(tt[0].sessions[1].isClashing, true);
  assert.equal(tt[1].hasClash, false);

  const clashDays = queryUpcomingClashDays(dataset, 'A', '2026-06-15');
  assert.equal(clashDays.length, 1);
  assert.equal(clashDays[0].date, '2026-06-15');

  const secAY = dataset.sessions.find(s => s.section === 'A' && s.course === 'Course Y');
  const alts = queryAlternates(dataset, 'A', secAY.id, { todayISO: '2026-06-15' });
  assert.equal(alts.reason, 'OK');
  assert.equal(alts.rows.length, 1);
  assert.equal(alts.rows[0].free, true);
  assert.equal(alts.rows[0].sameDay, true);
  assert.deepEqual(alts.rows[0].sections, ['B']);
  assert.equal(alts.rows[0].zoomLink, 'https://zoom.us/j/123456789');

  const quizSess = dataset.sessions.find(s => s.type === 'Quiz');
  const quizAlts = queryAlternates(dataset, 'A', quizSess.id, { todayISO: '2026-06-15' });
  assert.equal(quizAlts.reason, 'NON_COURSE');
  assert.equal(quizAlts.rows.length, 0);

  const advice = getClashAdvice(dataset, 'A', '2026-06-15', '2026-06-15');
  assert.equal(advice.hasClash, true);
  assert.equal(advice.recommendation.hasClashFreeOption, true);
  assert.equal(advice.recommendation.attendCourse, 'Course X');
  assert.equal(advice.recommendation.skipCourse, 'Course Y');
  assert.equal(advice.recommendation.badgeText, 'Must-Attend Match');
});

test('Multi-professor course separation across parser, build, query, and Zoom join', () => {
  // 1. Typo normalization: 'tathagath' -> master: 'Tathagata', masterKey: 'tathagata'
  const tath = resolveFacultyCourse('Tathagath');
  assert.deepEqual(tath, {
    course: 'HRM',
    master: 'Prof. Tathagata',
    masterKey: 'tathagata',
  });

  // 2. Classify B2B Marketing with Ashish vs Harsh, plus single-prof Market Research 1 (Bhupesh)
  const ashishCls = classifySession('Ashish');
  const harshCls = classifySession('Harsh');
  const bhupeshCls = classifySession('Bhupesh');
  assert.equal(ashishCls.baseCourse, 'B2B Marketing');
  assert.equal(ashishCls.master, 'Prof. Ashish');
  assert.equal(ashishCls.masterKey, 'ashish');
  assert.equal(harshCls.baseCourse, 'B2B Marketing');
  assert.equal(harshCls.master, 'Prof. Harsh');
  assert.equal(harshCls.masterKey, 'harsh');
  assert.equal(bhupeshCls.baseCourse, 'Market Research 1');
  assert.equal(bhupeshCls.master, 'Prof. Bhupesh');

  const rawEvents = [
    // Section A: Clashing slot on 2026-06-20 at 09:00-11:00 between B2B Marketing (Ashish) and Market Research 1 (Bhupesh)
    {
      date: '2026-06-20',
      dow: 'Sat',
      week: 3,
      section: 'A',
      startMin: 540,
      endMin: 660,
      course: ashishCls.course,
      baseCourse: ashishCls.baseCourse,
      master: ashishCls.master,
      masterKey: ashishCls.masterKey,
      type: 'Course',
      status: 'Active',
      room: 'CDS 1',
      rawText: '9.00 am to 11.00 am - Ashish',
    },
    {
      date: '2026-06-20',
      dow: 'Sat',
      week: 3,
      section: 'A',
      startMin: 540,
      endMin: 660,
      course: bhupeshCls.course,
      baseCourse: bhupeshCls.baseCourse,
      master: bhupeshCls.master,
      masterKey: bhupeshCls.masterKey,
      type: 'Course',
      status: 'Active',
      room: 'CDS 2',
      rawText: '9.00 am to 11.00 am - Bhupesh',
    },
    // Section B: B2B Marketing with Harsh (DIFFERENT professor — must NEVER be suggested to Ashish's student)
    {
      date: '2026-06-20',
      dow: 'Sat',
      week: 3,
      section: 'B',
      startMin: 855,
      endMin: 975,
      course: harshCls.course,
      baseCourse: harshCls.baseCourse,
      master: harshCls.master,
      masterKey: harshCls.masterKey,
      type: 'Course',
      status: 'Active',
      room: 'CDS 3',
      rawText: '2.15 pm to 4.15 pm - Harsh',
    },
    // Section C: B2B Marketing with Ashish (SAME professor — valid alternate)
    {
      date: '2026-06-21',
      dow: 'Sun',
      week: 3,
      section: 'C',
      startMin: 675,
      endMin: 795,
      course: ashishCls.course,
      baseCourse: ashishCls.baseCourse,
      master: ashishCls.master,
      masterKey: ashishCls.masterKey,
      type: 'Course',
      status: 'Active',
      room: 'CDS 4',
      rawText: '11.15 am to 1.15 pm - Ashish',
    },
  ];

  const dataset = buildDataset(rawEvents);

  // Multi-prof courses are qualified; single-prof course stays unqualified
  const courseNames = dataset.courses.map(c => c.name);
  assert.deepEqual(courseNames, [
    'B2B Marketing (Prof. Ashish)',
    'B2B Marketing (Prof. Harsh)',
    'Market Research 1',
  ]);

  const secAAshish = dataset.sessions.find(s => s.section === 'A' && s.masterKey === 'ashish');
  assert.equal(secAAshish.course, 'B2B Marketing (Prof. Ashish)');
  assert.equal(secAAshish.baseCourse, 'B2B Marketing');
  assert.equal(secAAshish.master, 'Prof. Ashish');

  // queryAlternates for Ashish's Sec A session must ONLY return Sec C (Ashish), NEVER Sec B (Harsh)
  const alts = queryAlternates(dataset, 'A', secAAshish.id, { todayISO: '2026-06-20' });
  assert.equal(alts.reason, 'OK');
  assert.equal(alts.rows.length, 1);
  assert.deepEqual(alts.rows[0].sections, ['C']);
  assert.equal(alts.rows[0].course, 'B2B Marketing (Prof. Ashish)');

  // getClashAdvice must recommend Market Research 1 in Sec A + B2B Marketing (Prof. Ashish) in Sec C (never Harsh in Sec B)
  const advice = getClashAdvice(dataset, 'A', '2026-06-20', '2026-06-20');
  assert.equal(advice.hasClash, true);
  assert.equal(advice.recommendation.hasClashFreeOption, true);
  assert.equal(advice.recommendation.attendCourse, 'Market Research 1');
  assert.equal(advice.recommendation.skipCourse, 'B2B Marketing (Prof. Ashish)');
  assert.deepEqual(advice.recommendation.bestAlternateForSkipped.sections, ['C']);

  // querySubjectSessions keeps Ashish and Harsh strictly separate
  const ashishSubject = querySubjectSessions(dataset, 'B2B Marketing (Prof. Ashish)', 1, 'A', '2026-06-20');
  assert.equal(ashishSubject.length, 2);
  assert.deepEqual(
    ashishSubject.flatMap(r => r.sections).sort(),
    ['A', 'C']
  );

  const harshSubject = querySubjectSessions(dataset, 'B2B Marketing (Prof. Harsh)', 1, 'A', '2026-06-20');
  assert.equal(harshSubject.length, 1);
  assert.deepEqual(harshSubject[0].sections, ['B']);

  // joinZoomLinksToSessions attaches Zoom links using baseCourse ('B2B Marketing') onto qualified courses
  const zoomEntries = [
    {
      date: '2026-06-20',
      section: 'A',
      course: 'B2B Marketing',
      normalizedCourse: 'b2b marketing',
      startMin: 540,
      endMin: 660,
      zoomLink: 'https://zoom.us/j/555000111',
    },
    {
      date: '2026-06-20',
      section: 'B',
      course: 'B2B Marketing',
      normalizedCourse: 'b2b marketing',
      startMin: 855,
      endMin: 975,
      zoomLink: 'https://zoom.us/j/555000222',
    },
  ];
  const joined = joinZoomLinksToSessions(dataset.sessions, zoomEntries);
  assert.equal(joined.matchedCount, 2);
  const joinedAshish = joined.sessions.find(s => s.section === 'A' && s.masterKey === 'ashish');
  const joinedHarsh = joined.sessions.find(s => s.section === 'B' && s.masterKey === 'harsh');
  assert.equal(joinedAshish.zoomLink, 'https://zoom.us/j/555000111');
  assert.equal(joinedHarsh.zoomLink, 'https://zoom.us/j/555000222');
});

test('Tier 2 Clash Advice: "Both in Other Sections" when 1-keep fails but all-swap is clash-free', () => {
  const rawEvents = [
    // Sec A cluster: Course A (09:00-11:00) overlaps Course B (10:00-12:00)
    { date: '2026-06-22', dow: 'Mon', week: 4, section: 'A', startMin: 540, endMin: 660, course: 'Course A', type: 'Course', status: 'Active', room: 'LT 1', rawText: 'Course A' },
    { date: '2026-06-22', dow: 'Mon', week: 4, section: 'A', startMin: 600, endMin: 720, course: 'Course B', type: 'Course', status: 'Active', room: 'LT 2', rawText: 'Course B' },
    // Course A alt in Sec B at 11:15-13:15 (overlaps Course B in Sec A)
    { date: '2026-06-22', dow: 'Mon', week: 4, section: 'B', startMin: 675, endMin: 795, course: 'Course A', type: 'Course', status: 'Active', room: 'LT 3', zoomLink: 'https://zoom.us/j/tier2a', rawText: 'Course A' },
    // Course B alt in Sec C at 08:30-09:30 (overlaps Course A in Sec A)
    { date: '2026-06-22', dow: 'Mon', week: 4, section: 'C', startMin: 510, endMin: 570, course: 'Course B', type: 'Course', status: 'Active', room: 'LT 4', zoomLink: 'https://zoom.us/j/tier2b', rawText: 'Course B' },
  ];

  const dataset = buildDataset(rawEvents);
  const advice = getClashAdvice(dataset, 'A', '2026-06-22', '2026-06-22');
  assert.equal(advice.hasClash, true);
  assert.equal(advice.recommendation.hasClashFreeOption, true);
  assert.equal(advice.recommendation.mode, 'all_swap');
  assert.equal(advice.recommendation.badgeText, 'Both in Other Sections');
  assert.equal(advice.recommendation.crossSectionSwaps.length, 2);
  assert.deepEqual(advice.recommendation.crossSectionSwaps[0].sections, ['B']);
  assert.equal(advice.recommendation.crossSectionSwaps[0].zoomLink, 'https://zoom.us/j/tier2a');
  assert.deepEqual(advice.recommendation.crossSectionSwaps[1].sections, ['C']);
  assert.equal(advice.recommendation.crossSectionSwaps[1].zoomLink, 'https://zoom.us/j/tier2b');
});

test('Tier 3 Clash Advice: "Best Available (Partial Overlap)" and conflict-count sorting', () => {
  const rawEvents = [
    // Sec A cluster at 09:00-11:00: Course P (no alts) + Course Q
    { date: '2026-06-23', dow: 'Tue', week: 4, section: 'A', startMin: 540, endMin: 660, course: 'Course P', type: 'Course', status: 'Active', room: 'LT 1', rawText: 'Course P' },
    { date: '2026-06-23', dow: 'Tue', week: 4, section: 'A', startMin: 540, endMin: 660, course: 'Course Q', type: 'Course', status: 'Active', room: 'LT 2', rawText: 'Course Q' },
    // Sec A has 2 overlapping classes at 11:15-13:15 and 1 class at 14:15-16:15
    { date: '2026-06-23', dow: 'Tue', week: 4, section: 'A', startMin: 675, endMin: 795, course: 'Course R1', type: 'Course', status: 'Active', room: 'LT 3', rawText: 'Course R1' },
    { date: '2026-06-23', dow: 'Tue', week: 4, section: 'A', startMin: 675, endMin: 795, course: 'Course R2', type: 'Course', status: 'Active', room: 'LT 4', rawText: 'Course R2' },
    { date: '2026-06-23', dow: 'Tue', week: 4, section: 'A', startMin: 855, endMin: 975, course: 'Course S1', type: 'Course', status: 'Active', room: 'LT 5', rawText: 'Course S1' },
    // Course Q alts: Sec B at 11:15-13:15 (2 conflicts), Sec C at 14:15-16:15 (1 conflict)
    { date: '2026-06-23', dow: 'Tue', week: 4, section: 'B', startMin: 675, endMin: 795, course: 'Course Q', type: 'Course', status: 'Active', room: 'LT 6', rawText: 'Course Q' },
    { date: '2026-06-23', dow: 'Tue', week: 4, section: 'C', startMin: 855, endMin: 975, course: 'Course Q', type: 'Course', status: 'Active', room: 'LT 7', zoomLink: 'https://zoom.us/j/tier3q', rawText: 'Course Q' },
  ];

  const dataset = buildDataset(rawEvents);
  const secAQ = dataset.sessions.find(s => s.section === 'A' && s.course === 'Course Q');
  const alts = queryAlternates(dataset, 'A', secAQ.id, { todayISO: '2026-06-23' });
  assert.equal(alts.rows.length, 2);
  assert.equal(alts.rows[0].free, false);
  assert.deepEqual(alts.rows[0].sections, ['C']);
  assert.equal(alts.rows[0].conflictsWith.length, 1);
  assert.equal(alts.rows[1].conflictsWith.length, 2);

  const advice = getClashAdvice(dataset, 'A', '2026-06-23', '2026-06-23');
  assert.equal(advice.hasClash, true);
  assert.equal(advice.recommendation.hasClashFreeOption, false);
  assert.equal(advice.recommendation.mode, 'partial_overlap');
  assert.equal(advice.recommendation.badgeText, 'Best Available (Partial Overlap)');
  assert.equal(advice.recommendation.attendCourse, 'Course P');
  assert.equal(advice.recommendation.skipCourse, 'Course Q');
  assert.equal(advice.recommendation.crossSectionSwaps.length, 1);
  assert.deepEqual(advice.recommendation.crossSectionSwaps[0].sections, ['C']);
  assert.equal(advice.recommendation.crossSectionSwaps[0].zoomLink, 'https://zoom.us/j/tier3q');
});

test('Bounded 2-Hop Chain Swap: same-day 2-hop chain outranks 42-day-later direct swap (2026-12-05 Sec G case)', () => {
  // Reproduces real 2026-12-05 Section G scenario:
  // - Sec G 11:15-13:15: AI in Business - 3 (#5)
  // - Sec G 14:15-16:15: Unit Economics (Prof. Rohit) (#2) clashes with Category Management (Prof. Ritesh) (#4)
  // - Category Management #4 has today 11:15-13:15 (Sec E/F, blocked by AI in Business - 3 #5) AND 2027-01-16 (42d later, free)
  // - AI in Business - 3 #5 has today 09:00-11:00 (Sec F, free)
  const rawEvents = [
    // AI in Business - 3: make Sec G session #5 by having 4 earlier active sessions, plus Sec F #5 today at 09:00
    ...[1, 2, 3, 4].map(d => ({
      date: `2026-12-0${d}`,
      dow: 'Mon',
      week: 1,
      section: 'G',
      startMin: 540,
      endMin: 660,
      course: 'AI in Business - 3',
      type: 'Course',
      status: 'Active',
      room: 'Capital 1003',
      rawText: 'Praxel',
    })),
    ...[1, 2, 3, 4].map(d => ({
      date: `2026-12-0${d}`,
      dow: 'Mon',
      week: 1,
      section: 'F',
      startMin: 540,
      endMin: 660,
      course: 'AI in Business - 3',
      type: 'Course',
      status: 'Active',
      room: 'Capital 1001',
      rawText: 'Praxel',
    })),
    {
      date: '2026-12-05',
      dow: 'Sat',
      week: 2,
      section: 'G',
      startMin: 675,
      endMin: 795,
      course: 'AI in Business - 3',
      type: 'Course',
      status: 'Active',
      room: 'Capital 1003',
      rawText: 'Praxel',
    },
    {
      date: '2026-12-05',
      dow: 'Sat',
      week: 2,
      section: 'F',
      startMin: 540,
      endMin: 660,
      course: 'AI in Business - 3',
      type: 'Course',
      status: 'Active',
      room: 'Capital 1001',
      zoomLink: 'https://zoom.us/j/aibus5f',
      rawText: 'Praxel',
    },

    // Unit Economics (Prof. Rohit): #1 earlier, #2 today at 14:15-16:15 in Sec G (only 1 total alt: 42 days later)
    {
      date: '2026-12-01',
      dow: 'Tue',
      week: 1,
      section: 'G',
      startMin: 855,
      endMin: 975,
      course: 'Unit Economics (Prof. Rohit)',
      baseCourse: 'Unit Economics',
      master: 'Prof. Rohit',
      masterKey: 'rohit',
      type: 'Course',
      status: 'Active',
      room: 'Capital 1002',
      rawText: 'Rohit',
    },
    {
      date: '2026-12-05',
      dow: 'Sat',
      week: 2,
      section: 'G',
      startMin: 855,
      endMin: 975,
      course: 'Unit Economics (Prof. Rohit)',
      baseCourse: 'Unit Economics',
      master: 'Prof. Rohit',
      masterKey: 'rohit',
      type: 'Course',
      status: 'Active',
      room: 'Capital 1002',
      zoomLink: 'https://zoom.us/j/ue2g',
      rawText: 'Rohit',
    },

    // Category Management (Prof. Ritesh): #1-#3 earlier, #4 today at 14:15-16:15 in Sec G,
    // plus #4 today at 11:15-13:15 in Sec E/F, plus #4 42 days later (2027-01-16) in Sec C
    ...[1, 2, 3].map(d => ({
      date: `2026-12-0${d}`,
      dow: 'Mon',
      week: 1,
      section: 'G',
      startMin: 990,
      endMin: 1110,
      course: 'Category Management (Prof. Ritesh)',
      baseCourse: 'Category Management',
      master: 'Prof. Ritesh',
      masterKey: 'ritesh',
      type: 'Course',
      status: 'Active',
      room: 'Capital 1005',
      rawText: 'Ritesh',
    })),
    ...[1, 2, 3].map(d => ({
      date: `2026-12-0${d}`,
      dow: 'Mon',
      week: 1,
      section: 'E',
      startMin: 990,
      endMin: 1110,
      course: 'Category Management (Prof. Ritesh)',
      baseCourse: 'Category Management',
      master: 'Prof. Ritesh',
      masterKey: 'ritesh',
      type: 'Course',
      status: 'Active',
      room: 'Capital 1004',
      rawText: 'Ritesh',
    })),
    ...[1, 2, 3].map(d => ({
      date: `2026-12-0${d}`,
      dow: 'Mon',
      week: 1,
      section: 'C',
      startMin: 990,
      endMin: 1110,
      course: 'Category Management (Prof. Ritesh)',
      baseCourse: 'Category Management',
      master: 'Prof. Ritesh',
      masterKey: 'ritesh',
      type: 'Course',
      status: 'Active',
      room: 'Capital 1006',
      rawText: 'Ritesh',
    })),
    {
      date: '2026-12-05',
      dow: 'Sat',
      week: 2,
      section: 'G',
      startMin: 855,
      endMin: 975,
      course: 'Category Management (Prof. Ritesh)',
      baseCourse: 'Category Management',
      master: 'Prof. Ritesh',
      masterKey: 'ritesh',
      type: 'Course',
      status: 'Active',
      room: 'Capital 1005',
      rawText: 'Ritesh',
    },
    {
      date: '2026-12-05',
      dow: 'Sat',
      week: 2,
      section: 'E',
      startMin: 675,
      endMin: 795,
      course: 'Category Management (Prof. Ritesh)',
      baseCourse: 'Category Management',
      master: 'Prof. Ritesh',
      masterKey: 'ritesh',
      type: 'Course',
      status: 'Active',
      room: 'Capital 1004',
      zoomLink: 'https://zoom.us/j/cat4e',
      rawText: 'Ritesh',
    },
    {
      date: '2027-01-16',
      dow: 'Sat',
      week: 8,
      section: 'C',
      startMin: 540,
      endMin: 660,
      course: 'Category Management (Prof. Ritesh)',
      baseCourse: 'Category Management',
      master: 'Prof. Ritesh',
      masterKey: 'ritesh',
      type: 'Course',
      status: 'Active',
      room: 'Capital 1006',
      rawText: 'Ritesh',
    },
  ];

  const dataset = buildDataset(rawEvents);
  const advice = getClashAdvice(dataset, 'G', '2026-12-05', '2026-12-05');

  assert.equal(advice.hasClash, true);
  assert.equal(advice.recommendation.hasClashFreeOption, true);
  assert.equal(advice.recommendation.mode, 'chain_swap');
  assert.equal(advice.recommendation.badgeText, 'Same-Day Chain Swap');
  assert.equal(advice.recommendation.maxDaysAway, 0);
  assert.equal(advice.recommendation.attendCourse, 'Unit Economics (Prof. Rohit)');
  assert.equal(advice.recommendation.skipCourse, 'Category Management (Prof. Ritesh)');

  // Chronological 3-step chain: 09:00 AM AI in Business - 3 #5 -> 11:15 AM Category Management #4 -> 02:15 PM Unit Economics #2
  const steps = advice.recommendation.chainSteps;
  assert.equal(steps.length, 3);
  assert.equal(steps[0].session.course, 'AI in Business - 3');
  assert.equal(steps[0].session.no, 5);
  assert.equal(steps[0].startMin, 540);
  assert.deepEqual(steps[0].sections, ['F']);
  assert.equal(steps[0].zoomLink, 'https://zoom.us/j/aibus5f');

  assert.equal(steps[1].session.course, 'Category Management (Prof. Ritesh)');
  assert.equal(steps[1].session.no, 4);
  assert.equal(steps[1].startMin, 675);
  assert.deepEqual(steps[1].sections, ['E']);
  assert.equal(steps[1].zoomLink, 'https://zoom.us/j/cat4e');

  assert.equal(steps[2].action, 'attend_own');
  assert.equal(steps[2].session.course, 'Unit Economics (Prof. Rohit)');
  assert.equal(steps[2].session.no, 2);
  assert.equal(steps[2].startMin, 855);
  assert.deepEqual(steps[2].sections, ['G']);

  // Verify the 42-day-later direct swap is still present as a lower-ranked option in evaluatedOptions
  assert.ok(advice.evaluatedOptions.length >= 2);
  assert.equal(advice.evaluatedOptions[0].mode, 'chain_swap');
  assert.ok(advice.evaluatedOptions.some(o => o.mode === 'direct_swap' && o.maxDaysAway === 42));
});

test('Personal Constraints: parseConstraintsFallback and getClashAdvice prioritize mustKeepCourses & avoidBeforeMin', async () => {
  const { parseConstraintsFallback } = await import('../lib/constraints.js');

  const parsed = parseConstraintsFallback(
    "I have an evaluation in Category Management and can't attend 9 am, prefer Sec H",
    ['Unit Economics (Prof. Rohit)', 'Category Management (Prof. Ritesh)']
  );
  assert.deepEqual(parsed.mustKeepCourses, ['Category Management (Prof. Ritesh)']);
  assert.equal(parsed.avoidBeforeMin, 541);
  assert.deepEqual(parsed.preferredSections, ['H']);

  // Build dataset where Category Management clashes with Unit Economics at 14:15,
  // and AI in Business - 3 has both 09:00 AM (Sec F) and 16:30 PM (Sec H) alternates.
  // Unit Economics has an alternate at 11:15 AM (blocked by AI in Business - 3).
  const rawEvents = [
    { date: '2026-12-05', dow: 'Sat', week: 2, section: 'G', startMin: 675, endMin: 795, course: 'AI in Business - 3', type: 'Course', status: 'Active', room: 'LT 1', rawText: 'Praxel' },
    { date: '2026-12-05', dow: 'Sat', week: 2, section: 'F', startMin: 540, endMin: 660, course: 'AI in Business - 3', type: 'Course', status: 'Active', room: 'LT 2', rawText: 'Praxel' },
    { date: '2026-12-05', dow: 'Sat', week: 2, section: 'H', startMin: 990, endMin: 1110, course: 'AI in Business - 3', type: 'Course', status: 'Active', room: 'LT 3', zoomLink: 'https://zoom.us/j/aih', rawText: 'Praxel' },

    { date: '2026-12-05', dow: 'Sat', week: 2, section: 'G', startMin: 855, endMin: 975, course: 'Category Management (Prof. Ritesh)', type: 'Course', status: 'Active', room: 'LT 4', rawText: 'Ritesh' },
    { date: '2026-12-05', dow: 'Sat', week: 2, section: 'G', startMin: 855, endMin: 975, course: 'Unit Economics (Prof. Rohit)', type: 'Course', status: 'Active', room: 'LT 5', rawText: 'Rohit' },
    { date: '2026-12-05', dow: 'Sat', week: 2, section: 'A', startMin: 675, endMin: 795, course: 'Unit Economics (Prof. Rohit)', type: 'Course', status: 'Active', room: 'LT 6', zoomLink: 'https://zoom.us/j/uea', rawText: 'Rohit' },
  ];

  const dataset = buildDataset(rawEvents);
  const advice = getClashAdvice(dataset, 'G', '2026-12-05', '2026-12-05', null, parsed);

  assert.equal(advice.hasClash, true);
  assert.equal(advice.recommendation.attendCourse, 'Category Management (Prof. Ritesh)');
  assert.equal(advice.recommendation.mode, 'chain_swap');
  // Should avoid 09:00 AM (Sec F) and pick 04:30 PM (Sec H) for AI in Business - 3!
  const aiStep = advice.recommendation.chainSteps.find(st => st.session.course === 'AI in Business - 3');
  assert.ok(aiStep);
  assert.equal(aiStep.startMin, 990);
  assert.deepEqual(aiStep.sections, ['H']);
});

test('Constraint edge cases, multi-cluster reservedSlots, and 3-way direct_swap mutual non-overlap', async () => {
  const { parseConstraintsFallback } = await import('../lib/constraints.js');

  // 1. Negative attend intent + "before 11 am" + qualified prof specificity
  const c1 = parseConstraintsFallback("can't attend Category Management and can't attend before 11 am", [
    'Category Management (Prof. Ritesh)',
    'Unit Economics (Prof. Rohit)',
  ]);
  assert.deepEqual(c1.mustKeepCourses, []);
  assert.equal(c1.avoidBeforeMin, 660);
  assert.equal(c1.avoidAfterMin, null);

  const c2 = parseConstraintsFallback('Evaluation in B2B Marketing (Prof. Ashish)', [
    'B2B Marketing (Prof. Ashish)',
    'B2B Marketing (Prof. Rao)',
  ]);
  assert.deepEqual(c2.mustKeepCourses, ['B2B Marketing (Prof. Ashish)']);

  // 2. Multi-cluster reservedSlots: Cluster 1 takes 14:15-16:15 slot, Cluster 2 must pick 16:30-18:30 instead
  const multiClusterEvents = [
    // Cluster 1 at 09:00-11:00: Course A (no alts) + Course B (alts at 14:15 and 16:30)
    { date: '2026-06-25', dow: 'Thu', week: 5, section: 'A', startMin: 540, endMin: 660, course: 'Course A', type: 'Course', status: 'Active', room: 'LT 1', rawText: 'Course A' },
    { date: '2026-06-25', dow: 'Thu', week: 5, section: 'A', startMin: 540, endMin: 660, course: 'Course B', type: 'Course', status: 'Active', room: 'LT 2', rawText: 'Course B' },
    { date: '2026-06-25', dow: 'Thu', week: 5, section: 'B', startMin: 855, endMin: 975, course: 'Course B', type: 'Course', status: 'Active', room: 'LT 3', rawText: 'Course B' },
    // Cluster 2 at 11:15-13:15: Course C (no alts) + Course D (alts at 14:15 and 16:30)
    { date: '2026-06-25', dow: 'Thu', week: 5, section: 'A', startMin: 675, endMin: 795, course: 'Course C', type: 'Course', status: 'Active', room: 'LT 4', rawText: 'Course C' },
    { date: '2026-06-25', dow: 'Thu', week: 5, section: 'A', startMin: 675, endMin: 795, course: 'Course D', type: 'Course', status: 'Active', room: 'LT 5', rawText: 'Course D' },
    { date: '2026-06-25', dow: 'Thu', week: 5, section: 'B', startMin: 855, endMin: 975, course: 'Course D', type: 'Course', status: 'Active', room: 'LT 6', rawText: 'Course D' },
    { date: '2026-06-25', dow: 'Thu', week: 5, section: 'C', startMin: 990, endMin: 1110, course: 'Course D', type: 'Course', status: 'Active', room: 'LT 7', rawText: 'Course D' },
  ];
  const mcDataset = buildDataset(multiClusterEvents);
  const mcAdvice = getClashAdvice(mcDataset, 'A', '2026-06-25', '2026-06-25');
  assert.equal(mcAdvice.clusters.length, 2);
  assert.equal(mcAdvice.clusters[0].recommendation.bestAlternateForSkipped.startMin, 855);
  assert.equal(mcAdvice.clusters[1].recommendation.bestAlternateForSkipped.startMin, 990);

  // 3. 3-way direct_swap: avoids colliding alternates for 2 skipped courses
  const threeWayEvents = [
    { date: '2026-06-26', dow: 'Fri', week: 5, section: 'A', startMin: 540, endMin: 660, course: 'C1', type: 'Course', status: 'Active', room: 'LT 1', rawText: 'C1' },
    { date: '2026-06-26', dow: 'Fri', week: 5, section: 'A', startMin: 540, endMin: 660, course: 'C2', type: 'Course', status: 'Active', room: 'LT 2', rawText: 'C2' },
    { date: '2026-06-26', dow: 'Fri', week: 5, section: 'A', startMin: 540, endMin: 660, course: 'C3', type: 'Course', status: 'Active', room: 'LT 3', rawText: 'C3' },
    // C2 has alts at 14:15 (Sec B)
    { date: '2026-06-26', dow: 'Fri', week: 5, section: 'B', startMin: 855, endMin: 975, course: 'C2', type: 'Course', status: 'Active', room: 'LT 4', rawText: 'C2' },
    // C3 has alts at 14:15 (Sec B) AND 16:30 (Sec C) -> must pick 16:30 to avoid colliding with C2!
    { date: '2026-06-26', dow: 'Fri', week: 5, section: 'B', startMin: 855, endMin: 975, course: 'C3', type: 'Course', status: 'Active', room: 'LT 5', rawText: 'C3' },
    { date: '2026-06-26', dow: 'Fri', week: 5, section: 'C', startMin: 990, endMin: 1110, course: 'C3', type: 'Course', status: 'Active', room: 'LT 6', rawText: 'C3' },
  ];
  const twDataset = buildDataset(threeWayEvents);
  const twAdvice = getClashAdvice(twDataset, 'A', '2026-06-26', '2026-06-26');
  assert.equal(twAdvice.recommendation.mode, 'direct_swap');
  assert.equal(twAdvice.recommendation.attendCourse, 'C1');
  assert.equal(twAdvice.recommendation.crossSectionSwaps.length, 2);
  const sTimes = twAdvice.recommendation.crossSectionSwaps.map(sw => sw.alternate.startMin).sort((a, b) => a - b);
  assert.deepEqual(sTimes, [855, 990]);
});
