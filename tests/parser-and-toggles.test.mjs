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
