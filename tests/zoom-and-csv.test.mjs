import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidZoomUrl,
  normalizeCourseForZoom,
  parseZoomTable,
  joinZoomLinksToSessions,
  fetchGvizTable,
  fetchZoomLinks,
} from '../lib/zoom-sheets.js';
import { getLiveDataset, invalidateDatasetCache } from '../lib/sheets.js';
import { querySubjectSessions } from '../lib/query.js';
import { parseAndValidateCsv, getSampleCsv } from '../lib/csv.js';

test('isValidZoomUrl validates https URLs strictly', () => {
  assert.equal(isValidZoomUrl('https://zoom.us/j/9876543210'), true);
  assert.equal(isValidZoomUrl('https://mastersunion.zoom.us/j/111?pwd=abc'), true);
  assert.equal(isValidZoomUrl('http://zoom.us/j/123'), false);
  assert.equal(isValidZoomUrl('javascript:alert(1)'), false);
  assert.equal(isValidZoomUrl('not a url'), false);
  assert.equal(isValidZoomUrl(''), false);
  assert.equal(isValidZoomUrl(null), false);
});

test('parseZoomTable parses 22-col wide matrix layout', () => {
  const rowCells = new Array(22).fill(null);
  rowCells[0] = { v: 'Date(2026,5,15)', f: '15-06-2026' };
  rowCells[1] = { v: 'Mon' };
  rowCells[2] = { v: 'Makers Lab' };
  // Sec A time (col 6) & Zoom (col 14)
  rowCells[6] = { v: '09:00 AM - 11:00 AM' };
  rowCells[14] = { v: 'https://zoom.us/j/100000001' };
  // Sec C time (col 8) & Zoom (col 16)
  rowCells[8] = { v: '11:15 AM - 01:15 PM' };
  rowCells[16] = { v: 'https://zoom.us/j/100000003' };
  // Sec D invalid URL should be ignored
  rowCells[9] = { v: '02:15 PM - 04:15 PM' };
  rowCells[17] = { v: 'http://insecure.example.com' };

  const table = {
    cols: [
      { label: 'Date' },
      { label: 'Day' },
      { label: 'Course' },
      { label: 'Master' },
      { label: 'Room' },
      { label: 'Notes' },
      { label: 'Session Time A' },
      { label: 'Session Time B' },
      { label: 'Session Time C' },
      { label: 'Session Time D' },
      { label: 'Session Time E' },
      { label: 'Session Time F' },
      { label: 'Session Time G' },
      { label: 'Session Time H' },
      { label: 'Zoom Link A' },
      { label: 'Zoom Link B' },
      { label: 'Zoom Link C' },
      { label: 'Zoom Link D' },
      { label: 'Zoom Link E' },
      { label: 'Zoom Link F' },
      { label: 'Zoom Link G' },
      { label: 'Zoom Link H' },
    ],
    rows: [{ c: rowCells }],
  };

  const parsed = parseZoomTable(table);
  assert.equal(parsed.format, 'matrix_22col');
  assert.equal(parsed.entries.length, 2);
  assert.equal(parsed.entries[0].section, 'A');
  assert.equal(parsed.entries[0].date, '2026-06-15');
  assert.equal(parsed.entries[0].startMin, 540);
  assert.equal(parsed.entries[0].endMin, 660);
  assert.equal(parsed.entries[0].normalizedCourse, 'prod lab');
  assert.equal(parsed.entries[1].section, 'C');
  assert.equal(parsed.entries[1].startMin, 675);
  assert.equal(parsed.entries[1].endMin, 795);
});

test('parseZoomTable parses 13-col template layout', () => {
  const cols = [
    { label: 'Date' },
    { label: 'Day' },
    { label: 'Week' },
    { label: 'Section' },
    { label: 'Time' },
    { label: 'Room' },
    { label: 'Course' },
    { label: 'Faculty' },
    { label: 'Type' },
    { label: 'Zoom Link' },
    { label: 'Host' },
    { label: 'Passcode' },
    { label: 'Notes' },
  ];
  const r1 = new Array(13).fill(null);
  r1[0] = { v: '2026-06-16' };
  r1[3] = { v: 'Sec B' };
  r1[4] = { v: '2:15 pm to 4:15 pm' };
  r1[6] = { v: 'Digital Marketing' };
  r1[9] = { v: 'https://zoom.us/j/200000002' };

  const parsed = parseZoomTable({ cols, rows: [{ c: r1 }] });
  assert.equal(parsed.format, 'template_13col');
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0].section, 'B');
  assert.equal(parsed.entries[0].startMin, 855);
  assert.equal(parsed.entries[0].endMin, 975);
  assert.equal(parsed.entries[0].zoomLink, 'https://zoom.us/j/200000002');
});

test('joinZoomLinksToSessions handles Makers Lab <-> Prod Lab alias and cross-section visibility', () => {
  assert.equal(normalizeCourseForZoom('Makers Lab'), 'prod lab');
  assert.equal(normalizeCourseForZoom('Prod Lab'), 'prod lab');

  const sessions = [
    {
      id: 's1',
      date: '2026-06-15',
      dow: 'Mon',
      week: 1,
      section: 'A',
      startMin: 540,
      endMin: 660,
      course: 'Prod Lab',
      no: 1,
      type: 'Course',
      status: 'Active',
      groupId: 'g1',
    },
    {
      id: 's2',
      date: '2026-06-15',
      dow: 'Mon',
      week: 1,
      section: 'B',
      startMin: 855,
      endMin: 975,
      course: 'Prod Lab',
      no: 1,
      type: 'Course',
      status: 'Active',
      groupId: 'g2',
    },
  ];

  const zoomEntries = [
    {
      date: '2026-06-15',
      section: 'A',
      course: 'Makers Lab',
      normalizedCourse: 'prod lab',
      startMin: 540,
      endMin: 660,
      zoomLink: 'https://zoom.us/j/300000001',
    },
    {
      date: '2026-06-15',
      section: 'B',
      course: 'Makers Lab',
      normalizedCourse: 'prod lab',
      startMin: null, // fallback match by (date, section, normalizedCourse)
      endMin: null,
      zoomLink: 'https://zoom.us/j/300000002',
    },
  ];

  const { sessions: enriched, matchedCount } = joinZoomLinksToSessions(sessions, zoomEntries);
  assert.equal(matchedCount, 2);
  assert.equal(enriched[0].zoomLink, 'https://zoom.us/j/300000001');
  assert.equal(enriched[1].zoomLink, 'https://zoom.us/j/300000002');

  // Unrestricted cross-section visibility: Section A student querying Prod Lab #1 sees Section B's Zoom link
  const subjectRows = querySubjectSessions({ sessions: enriched }, 'Prod Lab', 1, 'A', '2026-06-15');
  assert.equal(subjectRows.length, 2);
  const secBRow = subjectRows.find(r => r.sections.includes('B'));
  assert.equal(secBRow.zoomLink, 'https://zoom.us/j/300000002');
});

test('Strict tab isolation: fetchGvizTable refuses missing tabName', async () => {
  await assert.rejects(
    () => fetchGvizTable('1q0bLvItgsp4pa79oON8qV8FHS5Z6vVhOwKy43jfi-ao', ''),
    /Refusing to default to Sheet1/
  );
  await assert.rejects(
    () => fetchGvizTable('1q0bLvItgsp4pa79oON8qV8FHS5Z6vVhOwKy43jfi-ao', null),
    /Refusing to default to Sheet1/
  );
});

test('Live public sheet verification: Zoom tab, Schedule + Zoom join, and invalid tab error', async () => {
  const ZOOM_SHEET_ID = '1q0bLvItgsp4pa79oON8qV8FHS5Z6vVhOwKy43jfi-ao';
  const ZOOM_TAB = 'Term 3 Zoom links';
  const SCHEDULE_SHEET_ID = '1esfFF_aoab5VoxNUg7IWLqYgwO-sEJUDtVIQ1k78Olk';
  const SCHEDULE_TAB = 'C7 PreLMS T3';

  // 1. Live Zoom tab fetch & parse
  const zoomTable = await fetchGvizTable(ZOOM_SHEET_ID, ZOOM_TAB, true);
  assert.ok(Array.isArray(zoomTable.rows) && zoomTable.rows.length > 0, 'Zoom sheet should have rows');
  const parsedZoom = parseZoomTable(zoomTable);
  assert.equal(parsedZoom.format, 'matrix_22col');
  assert.ok(parsedZoom.entries.length > 0, 'Should parse live Zoom links');

  // 2. Live Schedule + Zoom join via getLiveDataset
  invalidateDatasetCache();
  const dataset = await getLiveDataset({
    forceRefresh: true,
    sheetId: SCHEDULE_SHEET_ID,
    tabName: SCHEDULE_TAB,
    zoomSheetId: ZOOM_SHEET_ID,
    zoomTabName: ZOOM_TAB,
    showZoomLinks: true,
  });
  assert.ok(dataset.sessions.length > 0, 'Schedule dataset should contain sessions');
  assert.equal(dataset.meta.zoomStatus.ok, true);
  assert.equal(dataset.meta.zoomStatus.format, 'matrix_22col');
  assert.ok(dataset.meta.zoomStatus.totalLinks > 0);
  assert.ok(dataset.meta.zoomStatus.matchedCount > 0, 'Should join live Zoom links onto sessions');

  // 3. Missing/invalid tab returns graceful error
  const badZoom = await fetchZoomLinks({
    zoomSheetId: ZOOM_SHEET_ID,
    zoomTabName: 'NonExistentTab_QA_999',
    forceRefresh: true,
  });
  assert.equal(badZoom.ok, false);
  assert.ok(badZoom.error && badZoom.error.length > 0);
});

test('CSV parser: valid Courses/Masters, missing header, empty name, duplicates, quoted fields', () => {
  // Valid Courses CSV with quoted fields & escaped quotes
  const coursesCsv = [
    'name,code,credits,concentration,aliases',
    '"AI in Business, Part ""3""",AI301,2.0,Technology,"Praxel;AI3"',
    'Digital Marketing,MKT201,1.5,Marketing,Aparna|Vivek',
  ].join('\n');
  const coursesRes = parseAndValidateCsv(coursesCsv, 'courses');
  assert.equal(coursesRes.ok, true);
  assert.equal(coursesRes.validRows.length, 2);
  assert.equal(coursesRes.validRows[0].name, 'AI in Business, Part "3"');
  assert.deepEqual(coursesRes.validRows[0].aliases, ['Praxel', 'AI3']);
  assert.equal(coursesRes.validRows[1].credits, 1.5);

  // Valid Masters CSV (extracts Dr. prefix into title)
  const mastersCsv = 'name,email,department\nDr. Bhupesh,bhupesh@example.com,Marketing\n';
  const mastersRes = parseAndValidateCsv(mastersCsv, 'masters');
  assert.equal(mastersRes.ok, true);
  assert.equal(mastersRes.validRows.length, 1);
  assert.equal(mastersRes.validRows[0].title, 'Dr.');
  assert.equal(mastersRes.validRows[0].name, 'Bhupesh');
  assert.equal(mastersRes.validRows[0].email, 'bhupesh@example.com');

  // Missing required header
  const missingHeader = parseAndValidateCsv('code,credits\nMKT101,2', 'courses');
  assert.equal(missingHeader.ok, false);
  assert.match(missingHeader.errors[0].message, /Missing required "name".*header/);

  // Empty name row
  const emptyName = parseAndValidateCsv('name,code\n,MKT101\nHRM,HRM101', 'courses');
  assert.equal(emptyName.ok, false);
  assert.equal(emptyName.errors.length, 1);
  assert.equal(emptyName.errors[0].row, 2);
  assert.equal(emptyName.validRows.length, 1);

  // Duplicate row detection (case-insensitive)
  const dupCsv = 'name,email\nPranav,p1@example.com\npranav,p2@example.com';
  const dupRes = parseAndValidateCsv(dupCsv, 'masters');
  assert.equal(dupRes.ok, true);
  assert.equal(dupRes.validRows.length, 1);
  assert.equal(dupRes.duplicates.length, 1);
  assert.equal(dupRes.duplicates[0].row, 3);

  // Combined side-by-side mapping CSV ("Professor Name", "Courses")
  const combinedCsv = [
    'Professor Name,Courses',
    'Prof. Ashish,B2B Marketing',
    'Harsh,B2B Marketing',
    'Dr. Garima,Macro Economics',
  ].join('\n');
  const combinedRes = parseAndValidateCsv(combinedCsv, 'mappings');
  assert.equal(combinedRes.ok, true);
  assert.equal(combinedRes.validRows.length, 3);
  assert.deepEqual(combinedRes.validRows[0], {
    title: 'Prof.',
    professorName: 'Ashish',
    courseName: 'B2B Marketing',
    code: null,
    email: null,
    department: null,
  });
  assert.equal(combinedRes.validRows[2].title, 'Dr.');
  assert.equal(combinedRes.validRows[2].professorName, 'Garima');

  // Sample CSVs validate cleanly for all 3 types
  for (const t of ['courses', 'masters', 'mappings']) {
    const sample = parseAndValidateCsv(getSampleCsv(t), t);
    assert.equal(sample.ok, true, `Sample CSV for ${t} should be valid`);
    assert.ok(sample.validRows.length >= 3);
  }
});
