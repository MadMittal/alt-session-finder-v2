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
} from '../lib/query.js';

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
  assert.equal(resolveFacultyCourse('Bhupesh', courseMasterMap), 'Consumer Insights Lab');
  assert.equal(resolveFacultyCourse('Pranav', courseMasterMap), FACULTY_MAP.pranav);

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
