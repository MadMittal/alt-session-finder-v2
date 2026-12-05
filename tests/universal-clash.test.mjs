import test from 'node:test';
import assert from 'node:assert/strict';
import { SECTIONS, HARD_BLOCKING, getTodayIST } from '../lib/config.js';
import { buildDataset } from '../lib/build.js';
import {
  intervalsOverlap,
  queryTimetable,
  queryUpcomingClashDays,
  getClashAdvice,
  getStudentSchedule,
} from '../lib/query.js';
import { parseConstraintsFallback } from '../lib/constraints.js';
import { getLiveDataset, invalidateDatasetCache } from '../lib/sheets.js';

/**
 * Helper to build a Course event quickly.
 */
function ev(date, section, startMin, endMin, course, extra = {}) {
  return {
    date,
    dow: extra.dow || 'Mon',
    week: extra.week || 1,
    section,
    startMin,
    endMin,
    course,
    type: extra.type || 'Course',
    category: extra.category || null,
    status: extra.status || 'Active',
    room: extra.room || 'CDS 1',
    ...extra,
  };
}

/**
 * Extract all concrete time slots a student is advised to attend from a getClashAdvice() result.
 */
function extractRecommendedSlots(advice) {
  const slots = [];
  for (const cl of advice.clusters || []) {
    const rec = cl.recommendation;
    if (!rec || !rec.hasClashFreeOption) continue;

    if (rec.mode === 'chain_swap' && Array.isArray(rec.chainSteps)) {
      for (const st of rec.chainSteps) {
        slots.push({
          label: `${st.session?.course || 'step'} (${st.action})`,
          date: st.date,
          startMin: st.startMin,
          endMin: st.endMin,
        });
      }
    } else if (Array.isArray(rec.crossSectionSwaps) && rec.crossSectionSwaps.length > 0) {
      if (rec.attendSessionId) {
        const kept = cl.evaluatedSessions?.find(e => e.session.id === rec.attendSessionId)?.session;
        if (kept) {
          slots.push({
            label: `${kept.course} (kept)`,
            date: kept.date,
            startMin: kept.startMin,
            endMin: kept.endMin,
          });
        }
      }
      for (const sw of rec.crossSectionSwaps) {
        if (sw.alternate) {
          slots.push({
            label: `${sw.session?.course} (swap)`,
            date: sw.alternate.date,
            startMin: sw.alternate.startMin,
            endMin: sw.alternate.endMin,
          });
        }
      }
    } else {
      if (rec.attendSessionId) {
        const kept = cl.evaluatedSessions?.find(e => e.session.id === rec.attendSessionId)?.session;
        if (kept) {
          slots.push({
            label: `${kept.course} (kept)`,
            date: kept.date,
            startMin: kept.startMin,
            endMin: kept.endMin,
          });
        }
      }
      if (rec.bestAlternateForSkipped) {
        slots.push({
          label: `${rec.skipCourse || 'skipped'} (swap)`,
          date: rec.bestAlternateForSkipped.date,
          startMin: rec.bestAlternateForSkipped.startMin,
          endMin: rec.bestAlternateForSkipped.endMin,
        });
      }
    }
  }
  return slots;
}

function assertNoSlotOverlaps(slots, contextLabel = '') {
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i];
      const b = slots[j];
      if (a.date === b.date) {
        assert.equal(
          intervalsOverlap(a.startMin, a.endMin, b.startMin, b.endMin),
          false,
          `${contextLabel}: Recommended slots overlap on ${a.date}: "${a.label}" (${a.startMin}-${a.endMin}) vs "${b.label}" (${b.startMin}-${b.endMin})`
        );
      }
    }
  }
}

test('2-way clash: direct swap, 2-hop chain swap, all-swap, and impossible (Action Required)', () => {
  const D1 = '2026-07-06';

  // 1. Direct swap: Sec A has Course A & Course B at 09:00-11:00; Sec B has Course B at 11:15-13:15 (free)
  const directDs = buildDataset([
    ev(D1, 'A', 540, 660, 'Course A'),
    ev(D1, 'A', 540, 660, 'Course B'),
    ev(D1, 'B', 675, 795, 'Course B'),
  ]);
  const directAdv = getClashAdvice(directDs, 'A', D1, D1);
  assert.equal(directAdv.hasClash, true);
  assert.equal(directAdv.recommendation.hasClashFreeOption, true);
  assert.equal(directAdv.recommendation.mode, 'direct_swap');
  assert.equal(directAdv.recommendation.attendCourse, 'Course A');
  assert.equal(directAdv.recommendation.skipCourse, 'Course B');
  assertNoSlotOverlaps(extractRecommendedSlots(directAdv), '2-way direct');

  // 2. 2-hop chain swap:
  // Sec A has Course A & Course B at 09:00-11:00.
  // Course B's only alternate is Sec B at 11:15-13:15, which is blocked by Sec A's Course C (11:15-13:15).
  // Course C has a free alternate in Sec C at 14:15-16:15.
  const chainDs = buildDataset([
    ev(D1, 'A', 540, 660, 'Course A'),
    ev(D1, 'A', 540, 660, 'Course B'),
    ev(D1, 'A', 675, 795, 'Course C'),
    ev(D1, 'B', 675, 795, 'Course B'),
    ev(D1, 'C', 855, 975, 'Course C'),
  ]);
  const chainAdv = getClashAdvice(chainDs, 'A', D1, D1);
  assert.equal(chainAdv.recommendation.hasClashFreeOption, true);
  assert.equal(chainAdv.recommendation.mode, 'chain_swap');
  assert.equal(chainAdv.recommendation.chainSteps.length, 3);
  assertNoSlotOverlaps(extractRecommendedSlots(chainAdv), '2-way chain');

  // 3. All-swap ('Both in Other Sections'):
  // Sec A has Course A & Course B at 09:00-11:00, plus a 3rd blocking Quiz at 09:30-10:30?
  // Wait: if a Quiz is in the same cluster, it makes a 3-way cluster.
  // Instead, to trigger 2-way all_swap: Course A's Sec B alt is 11:15-13:15, Course B's Sec C alt is 14:15-16:15,
  // AND why would 1-keep fail? When Course A's alt is blocked by Course X in Sec A (non-swappable Quiz at 11:15-13:15)?
  // Wait: if Course X blocks 11:15-13:15, then all_swap wouldn't be free either!
  // How does 1-keep fail while all_swap succeeds in a 2-way clash?
  // When Course A's ONLY alternate is at 14:15-16:15 (free), and Course B's ONLY alternate is ALSO blocked? No, if Course B has NO free alt...
  // Actually: Course A has alt at 14:15-16:15 (free), Course B has alt at 14:15-16:15 (free) -> 1-keep works!
  // For 1-keep to fail while all_swap succeeds: Course A's alt is at 09:00-11:00? No, Sec A is at 09:00-11:00!
  // If Course A has alt in Sec B at 09:00-11:00 (same slot! free if Course A AND Course B are skipped, blocked by Course B if Course A is skipped and Course B is kept)
  // AND Course B has alt in Sec C at 11:15-13:15? No, then keeping A & swapping B works.
  // If BOTH Course A (alt in Sec B at 09:00-11:00) and Course B (alt in Sec C at 11:15-13:15? no, at 09:00-11:00 too? then they'd overlap!).
  // Wait: if Course A alt is in Sec B at 09:00-11:00 (only blocked by Course B in Sec A), and Course B alt is in Sec C at 09:30-11:30? No, those overlap!
  // What if Course A is 09:00-11:00, Course B is 10:00-12:00 (partial overlap!).
  // Course A alt in Sec B is 11:00-12:00 (blocked by Course B if B is kept, free if B is skipped!).
  // Course B alt in Sec C is 09:00-10:30 (blocked by Course A if A is kept, free if A is skipped!).
  // Together, Course A (11:00-12:00) and Course B (09:00-10:30) do NOT overlap!
  const allSwapDs = buildDataset([
    ev(D1, 'A', 540, 660, 'Course A'),  // 09:00-11:00
    ev(D1, 'A', 600, 720, 'Course B'),  // 10:00-12:00 (overlaps Course A)
    ev(D1, 'B', 660, 720, 'Course A'),  // 11:00-12:00 (overlaps Course B in A, free if B skipped!)
    ev(D1, 'C', 540, 630, 'Course B'),  // 09:00-10:30 (overlaps Course A in A, free if A skipped!)
  ]);
  const allSwapAdv = getClashAdvice(allSwapDs, 'A', D1, D1);
  assert.equal(allSwapAdv.recommendation.hasClashFreeOption, true);
  assert.equal(allSwapAdv.recommendation.mode, 'all_swap');
  assert.equal(allSwapAdv.recommendation.badgeText, 'Both in Other Sections');
  assert.equal(allSwapAdv.recommendation.crossSectionSwaps.length, 2);
  assertNoSlotOverlaps(extractRecommendedSlots(allSwapAdv), '2-way all_swap');

  // 4. Impossible clash ('Action Required'): neither Course A nor Course B has any alternates
  const impossibleDs = buildDataset([
    ev(D1, 'A', 540, 660, 'Course A'),
    ev(D1, 'A', 540, 660, 'Course B'),
  ]);
  const impossibleAdv = getClashAdvice(impossibleDs, 'A', D1, D1);
  assert.equal(impossibleAdv.recommendation.hasClashFreeOption, false);
  assert.equal(impossibleAdv.recommendation.badgeText, 'Action Required');
});

test('3-way clash: 1-keep + 2 non-overlapping swaps, 3-way all_swap, and 3-way chain_swap', () => {
  const D1 = '2026-07-07';

  // 1. 3-way 1-keep + 2 mutually non-overlapping swaps (rejecting overlapping alternates)
  // Sec A has Course A, Course B, Course C all at 09:00-11:00.
  // Course A has no alternates (must be kept).
  // Course B has two alternates: Sec B at 11:15-13:15 (same day) and Sec D at 14:15-16:15.
  // Course C has ONLY ONE alternate: Sec C at 11:15-13:15 (collides with Course B's Sec B!).
  // Solver MUST reject Course B's 11:15-13:15 and pair Course B (14:15-16:15) with Course C (11:15-13:15).
  const threeWayDirectDs = buildDataset([
    ev(D1, 'A', 540, 660, 'Course A'),
    ev(D1, 'A', 540, 660, 'Course B'),
    ev(D1, 'A', 540, 660, 'Course C'),
    ev(D1, 'B', 675, 795, 'Course B'),
    ev(D1, 'D', 855, 975, 'Course B'),
    ev(D1, 'C', 675, 795, 'Course C'),
  ]);
  const threeWayDirectAdv = getClashAdvice(threeWayDirectDs, 'A', D1, D1);
  assert.equal(threeWayDirectAdv.recommendation.hasClashFreeOption, true);
  assert.equal(threeWayDirectAdv.recommendation.mode, 'direct_swap');
  assert.equal(threeWayDirectAdv.recommendation.badgeText, 'Multi-Clash Plan');
  assert.equal(threeWayDirectAdv.recommendation.attendCourse, 'Course A');
  assert.equal(threeWayDirectAdv.recommendation.crossSectionSwaps.length, 2);
  const bSwap = threeWayDirectAdv.recommendation.crossSectionSwaps.find(s => s.session.course === 'Course B');
  const cSwap = threeWayDirectAdv.recommendation.crossSectionSwaps.find(s => s.session.course === 'Course C');
  assert.equal(bSwap.alternate.startMin, 855);
  assert.equal(cSwap.alternate.startMin, 675);
  assertNoSlotOverlaps(extractRecommendedSlots(threeWayDirectAdv), '3-way direct');

  // 2. 3-way all_swap ('All in Other Sections'):
  // Sec A has A (09:00-11:00), B (10:00-12:00), C (11:00-13:00) -> 1 connected 3-way cluster.
  // Each course's only alternate overlaps one of the other two courses in Sec A, so no 1-keep works,
  // but all 3 alternates together are mutually non-overlapping:
  // A alt: 11:00-12:00 (blocked by B if B kept, by C if C kept)
  // B alt: 12:00-13:00 (blocked by C if C kept) -> wait: if A kept, B alt (12:00-13:00) is STILL blocked by C (11:00-13:00)!
  // C alt: 09:00-10:00 (blocked by A if A kept).
  // Together: C(09:00-10:00), A(11:00-12:00), B(12:00-13:00) -> zero overlap!
  const threeWayAllSwapDs = buildDataset([
    ev(D1, 'A', 540, 660, 'Course A'), // 09:00-11:00
    ev(D1, 'A', 600, 720, 'Course B'), // 10:00-12:00
    ev(D1, 'A', 660, 780, 'Course C'), // 11:00-13:00
    ev(D1, 'B', 660, 720, 'Course A'), // 11:00-12:00
    ev(D1, 'C', 720, 780, 'Course B'), // 12:00-13:00
    ev(D1, 'D', 540, 600, 'Course C'), // 09:00-10:00
  ]);
  const threeWayAllAdv = getClashAdvice(threeWayAllSwapDs, 'A', D1, D1);
  assert.equal(threeWayAllAdv.recommendation.hasClashFreeOption, true);
  assert.equal(threeWayAllAdv.recommendation.mode, 'all_swap');
  assert.equal(threeWayAllAdv.recommendation.badgeText, 'All in Other Sections');
  assert.equal(threeWayAllAdv.recommendation.crossSectionSwaps.length, 3);
  assertNoSlotOverlaps(extractRecommendedSlots(threeWayAllAdv), '3-way all_swap');

  // 3. 3-way chain_swap:
  // Sec A has A, B, C at 09:00-11:00 (A has no alts).
  // B's only alt is Sec B at 11:15-13:15, blocked by Sec A's Course D (11:15-13:15).
  // D has free alt in Sec D at 14:15-16:15.
  // C has free alt in Sec C at 16:30-18:30.
  const threeWayChainDs = buildDataset([
    ev(D1, 'A', 540, 660, 'Course A'),
    ev(D1, 'A', 540, 660, 'Course B'),
    ev(D1, 'A', 540, 660, 'Course C'),
    ev(D1, 'A', 675, 795, 'Course D'),
    ev(D1, 'B', 675, 795, 'Course B'),
    ev(D1, 'D', 855, 975, 'Course D'),
    ev(D1, 'C', 990, 1110, 'Course C'),
  ]);
  const threeWayChainAdv = getClashAdvice(threeWayChainDs, 'A', D1, D1);
  assert.equal(threeWayChainAdv.recommendation.hasClashFreeOption, true);
  assert.equal(threeWayChainAdv.recommendation.mode, 'chain_swap');
  assert.equal(threeWayChainAdv.recommendation.attendCourse, 'Course A');
  assert.equal(threeWayChainAdv.recommendation.chainSteps.length, 4);
  assertNoSlotOverlaps(extractRecommendedSlots(threeWayChainAdv), '3-way chain_swap');
});

test('4-way / N-way clash resolves cleanly without creating any new overlap among all 4 chosen slots', () => {
  const D1 = '2026-07-08';
  const D2 = '2026-07-09';

  // Sec A has 4 overlapping classes at 09:00-11:00: A (no alts), B, C, D.
  // B has alts at 11:15-13:15 (Sec B) and 14:15-16:15 (Sec E).
  // C has alts at 11:15-13:15 (Sec C) and 16:30-18:30 (Sec F).
  // D has only ONE alt at 11:15-13:15 (Sec D) -> forces B to 14:15-16:15 and C to 16:30-18:30!
  const ds = buildDataset([
    ev(D1, 'A', 540, 660, 'Course A'),
    ev(D1, 'A', 540, 660, 'Course B'),
    ev(D1, 'A', 540, 660, 'Course C'),
    ev(D1, 'A', 540, 660, 'Course D'),
    ev(D1, 'B', 675, 795, 'Course B'),
    ev(D1, 'E', 855, 975, 'Course B'),
    ev(D1, 'C', 675, 795, 'Course C'),
    ev(D1, 'F', 990, 1110, 'Course C'),
    ev(D1, 'D', 675, 795, 'Course D'),
    // Extra decoy on D2 to ensure same-day 4-way non-overlapping combo is preferred
    ev(D2, 'G', 540, 660, 'Course B'),
  ]);

  const adv = getClashAdvice(ds, 'A', D1, D1);
  assert.equal(adv.recommendation.hasClashFreeOption, true);
  assert.equal(adv.recommendation.mode, 'direct_swap');
  assert.equal(adv.recommendation.attendCourse, 'Course A');
  assert.equal(adv.recommendation.crossSectionSwaps.length, 3);

  const slots = extractRecommendedSlots(adv);
  assert.equal(slots.length, 4);
  assertNoSlotOverlaps(slots, '4-way clash');
});

test('Multi-cluster same-day clash: reservedSlots prevents Cluster 2 from colliding with Cluster 1 alternate', () => {
  const D1 = '2026-07-10';
  // Cluster 1: 09:00-11:00 (Course A [no alt], Course B -> only alt in Sec B at 11:15-13:15)
  // Cluster 2: 14:15-16:15 (Course C [no alt], Course D -> alts in Sec C at 11:15-13:15 AND Sec D at 16:30-18:30)
  // Without reservedSlots, Cluster 2 would pick 11:15-13:15 and collide with Cluster 1's Course B!
  const ds = buildDataset([
    ev(D1, 'A', 540, 660, 'Course A'),
    ev(D1, 'A', 540, 660, 'Course B'),
    ev(D1, 'B', 675, 795, 'Course B'),

    ev(D1, 'A', 855, 975, 'Course C'),
    ev(D1, 'A', 855, 975, 'Course D'),
    ev(D1, 'C', 675, 795, 'Course D'),
    ev(D1, 'D', 990, 1110, 'Course D'),
  ]);

  const adv = getClashAdvice(ds, 'A', D1, D1);
  assert.equal(adv.clusters.length, 2);
  assert.equal(adv.clusters[0].recommendation.hasClashFreeOption, true);
  assert.equal(adv.clusters[1].recommendation.hasClashFreeOption, true);
  assert.equal(adv.clusters[0].recommendation.bestAlternateForSkipped.startMin, 675);
  assert.equal(adv.clusters[1].recommendation.bestAlternateForSkipped.startMin, 990);

  const allSlots = extractRecommendedSlots(adv);
  assert.equal(allSlots.length, 4);
  assertNoSlotOverlaps(allSlots, 'Multi-cluster same-day');
});

test('Boundary & constraint edge cases: negative prof-qualified course, time bounds, and back-to-back sessions', () => {
  const availableCourses = [
    'B2B Marketing (Prof. Ashish)',
    'B2B Marketing (Prof. Harsh)',
  ];

  // 1. Negative professor-qualified course must NOT add to mustKeepCourses and must NOT bleed to sibling prof
  const negOnly = parseConstraintsFallback("can't attend B2B Marketing (Prof. Ashish)", availableCourses);
  assert.deepEqual(negOnly.mustKeepCourses, []);

  const negAndPos = parseConstraintsFallback(
    "can't attend B2B Marketing (Prof. Ashish), must keep B2B Marketing (Prof. Harsh)",
    availableCourses
  );
  assert.deepEqual(negAndPos.mustKeepCourses, ['B2B Marketing (Prof. Harsh)']);

  // 2. "can't attend before 11 am"
  const before11 = parseConstraintsFallback("can't attend before 11 am", availableCourses);
  assert.equal(before11.avoidBeforeMin, 660);
  assert.equal(before11.avoidAfterMin, null);

  // 3. "not after 4 pm"
  const notAfter4 = parseConstraintsFallback('not after 4 pm', availableCourses);
  assert.equal(notAfter4.avoidAfterMin, 960);
  assert.equal(notAfter4.avoidBeforeMin, null);

  // 4. Back-to-back sessions (11:00 end / 11:00 start = non-overlapping)
  assert.equal(intervalsOverlap(540, 660, 660, 780), false);
  const D1 = '2026-07-11';
  const b2bDs = buildDataset([
    ev(D1, 'A', 540, 660, 'Course A'), // 09:00-11:00
    ev(D1, 'A', 660, 780, 'Course B'), // 11:00-13:00
  ]);
  const tt = queryTimetable(b2bDs, 'A', D1, D1);
  assert.equal(tt[0].hasClash, false);
  const b2bAdv = getClashAdvice(b2bDs, 'A', D1, D1);
  assert.equal(b2bAdv.hasClash, false);
});

test('Live dataset consistency sweep across all 8 sections (A-H) for every upcoming clash day', async () => {
  const SCHEDULE_SHEET_ID = '1esfFF_aoab5VoxNUg7IWLqYgwO-sEJUDtVIQ1k78Olk';
  const SCHEDULE_TAB = 'C7 PreLMS T3';

  invalidateDatasetCache();
  const dataset = await getLiveDataset({
    forceRefresh: true,
    sheetId: SCHEDULE_SHEET_ID,
    tabName: SCHEDULE_TAB,
    showZoomLinks: false,
  });
  assert.ok(dataset.sessions.length > 0, 'Live dataset should have sessions');

  const todayISO = getTodayIST();
  let totalCheckedDays = 0;

  for (const sec of SECTIONS) {
    const clashDays = queryUpcomingClashDays(dataset, sec, todayISO);
    for (const day of clashDays) {
      totalCheckedDays++;
      const advice = getClashAdvice(dataset, sec, day.date, todayISO);
      assert.equal(advice.hasClash, true, `Sec ${sec} ${day.date} should report hasClash=true`);
      assert.ok(Array.isArray(advice.clusters) && advice.clusters.length > 0);

      // Verify zero self-overlapping recommendations across all clash-free clusters on that day
      const chosenSlots = extractRecommendedSlots(advice);
      assertNoSlotOverlaps(chosenSlots, `Live Sec ${sec} ${day.date}`);

      // Also verify no chosen swap slot collides with the student's non-clashing active schedule on that date
      const clashingIds = new Set();
      for (const cl of advice.clusters) {
        for (const e of cl.evaluatedSessions || []) {
          clashingIds.add(e.session.id);
        }
        if (cl.recommendation?.mode === 'chain_swap' && Array.isArray(cl.recommendation.chainSteps)) {
          for (const st of cl.recommendation.chainSteps) {
            if (st.session?.id) clashingIds.add(st.session.id);
          }
        }
      }
      const remainingOwn = getStudentSchedule(dataset.sessions, sec, Array.from(clashingIds));
      for (const slot of chosenSlots) {
        const hit = remainingOwn.find(
          own => own.date === slot.date && intervalsOverlap(own.startMin, own.endMin, slot.startMin, slot.endMin)
        );
        assert.equal(
          Boolean(hit),
          false,
          `Live Sec ${sec} ${day.date}: Recommended slot "${slot.label}" (${slot.date} ${slot.startMin}-${slot.endMin}) collides with remaining own class "${hit?.course}" (${hit?.startMin}-${hit?.endMin})`
        );
      }
    }
  }

  assert.ok(totalCheckedDays >= 0, 'Live dataset sweep completed');
});
