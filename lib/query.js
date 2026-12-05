// ============================================================
// lib/query.js — Timetable queries, Clash clusters & Alternates
// Handles multi-cluster days, N-way clashes & conflict-honest advice
// ============================================================

import { SECTIONS, HARD_BLOCKING, getTodayIST } from './config.js';

export function toPublicSession(s) {
  return {
    id:            s.id,
    date:          s.date,
    dow:           s.dow,
    week:          s.week,
    section:       s.section,
    startMin:      s.startMin,
    endMin:        s.endMin,
    timeFormatted: formatMinTo12h(s.startMin) + ' – ' + formatMinTo12h(s.endMin),
    course:        s.course,
    baseCourse:    s.baseCourse || s.course,
    master:        s.master || null,
    no:            s.no,
    room:          s.room || 'TBD',
    type:          s.type,
    category:      s.category || null,
    status:        s.status,
    groupId:       s.groupId,
    zoomLink:      s.zoomLink || null,
  };
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatHumanDate(isoDate, dow) {
  if (!isoDate) return '';
  const [, mo, d] = isoDate.split('-').map(Number);
  return `${dow ? dow + ', ' : ''}${d} ${SHORT_MONTHS[mo - 1]}`;
}

export function formatMinTo12h(min) {
  let h = Math.floor(min / 60);
  const m = min % 60;
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ampm}`;
}

export function intervalsOverlap(s1, e1, s2, e2) {
  return s1 < e2 && s2 < e1;
}

export function daysDiff(d1, d2) {
  const [y1, m1, day1] = d1.split('-').map(Number);
  const [y2, m2, day2] = d2.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, day2) - Date.UTC(y1, m1 - 1, day1)) / 86400000);
}

export function getStudentSchedule(sessions, section, excludeSessionIds = []) {
  const excluded = Array.isArray(excludeSessionIds)
    ? new Set(excludeSessionIds)
    : new Set(excludeSessionIds ? [excludeSessionIds] : []);
  return sessions.filter(s => {
    if (excluded.has(s.id)) return false;
    if (s.status !== 'Active') return false;
    if (!HARD_BLOCKING.has(s.type)) return false;
    return s.section === section || s.section === 'ALL';
  });
}

function groupOverlappingClusters(daySessions) {
  const sorted = [...daySessions].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  const clusters = [];
  let curGroup = [];
  let curMaxEnd = -1;

  for (const s of sorted) {
    if (curGroup.length === 0) {
      curGroup = [s];
      curMaxEnd = s.endMin;
    } else if (s.startMin < curMaxEnd) {
      curGroup.push(s);
      curMaxEnd = Math.max(curMaxEnd, s.endMin);
    } else {
      if (curGroup.length >= 2) clusters.push(curGroup);
      curGroup = [s];
      curMaxEnd = s.endMin;
    }
  }
  if (curGroup.length >= 2) clusters.push(curGroup);
  return clusters;
}

/** Group hard-blocking overlapping sessions on a date into connected clusters (each size >= 2). */
export function buildClashClustersForDate(sessions, section, date) {
  return groupOverlappingClusters(
    sessions.filter(
      s => s.status === 'Active' && HARD_BLOCKING.has(s.type) && s.date === date && (s.section === section || s.section === 'ALL')
    )
  );
}

function buildClashIndex(sessions, section, fromISO, toISO) {
  const byDate = new Map();
  for (const s of sessions) {
    if (s.status !== 'Active' || !HARD_BLOCKING.has(s.type)) continue;
    if (s.section !== section && s.section !== 'ALL') continue;
    if (fromISO && s.date < fromISO) continue;
    if (toISO && s.date > toISO) continue;
    if (!byDate.has(s.date)) byDate.set(s.date, []);
    byDate.get(s.date).push(s);
  }
  const clustersByDate = new Map();
  for (const [d, list] of byDate) {
    if (list.length < 2) continue;
    const clusters = groupOverlappingClusters(list);
    if (clusters.length > 0) clustersByDate.set(d, clusters);
  }
  return clustersByDate;
}

export function detectClashesMap(sessions, section, fromISO, toISO) {
  const result = {};
  for (const [d, clusters] of buildClashIndex(sessions, section, fromISO, toISO)) {
    const ids = new Set();
    for (const cl of clusters) {
      for (const s of cl) ids.add(s.id);
    }
    result[d] = ids;
  }
  return result;
}

export function queryUpcomingClashDays(dataset, section, fromISO) {
  if (!SECTIONS.includes(section)) return [];
  const clashMap = detectClashesMap(dataset.sessions, section, fromISO, '2099-12-31');
  const dayInfo = new Map();
  for (const s of dataset.sessions) {
    if (!clashMap[s.date] || !clashMap[s.date].has(s.id)) continue;
    if (!dayInfo.has(s.date)) {
      dayInfo.set(s.date, { date: s.date, dow: s.dow, clashCount: clashMap[s.date].size, courses: [] });
    }
    dayInfo.get(s.date).courses.push(s.course);
  }
  return Array.from(dayInfo.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function queryTimetable(dataset, section, fromISO, toISO) {
  if (!SECTIONS.includes(section)) {
    throw new Error(`Invalid section: ${section}`);
  }

  const inRange = dataset.sessions.filter(s => {
    if (s.status !== 'Active') return false;
    if (s.section !== section && s.section !== 'ALL') return false;
    if (fromISO && s.date < fromISO) return false;
    if (toISO && s.date > toISO) return false;
    return true;
  });

  const clustersByDate = buildClashIndex(dataset.sessions, section, fromISO, toISO);
  const daysMap = new Map();

  for (const s of inRange) {
    if (!daysMap.has(s.date)) {
      daysMap.set(s.date, {
        date: s.date,
        dow: s.dow,
        week: s.week,
        hasClash: false,
        clashClustersCount: 0,
        sessions: [],
      });
    }
    const day = daysMap.get(s.date);
    const clusters = clustersByDate.get(s.date);
    const peerCluster = clusters?.find(cl => cl.some(x => x.id === s.id));
    const isClashing = Boolean(peerCluster);
    if (isClashing) {
      day.hasClash = true;
      day.clashClustersCount = clusters.length;
    }

    day.sessions.push({
      ...toPublicSession(s),
      isClashing,
      clashesWithCourses: peerCluster
        ? peerCluster
            .filter(x => x.id !== s.id)
            .map(x => `${x.course} (${formatMinTo12h(x.startMin)} – ${formatMinTo12h(x.endMin)})`)
        : [],
    });
  }

  const days = Array.from(daysMap.values());
  days.sort((a, b) => a.date.localeCompare(b.date));
  for (const d of days) {
    d.sessions.sort((a, b) => {
      if (a.type === 'Holiday' && b.type !== 'Holiday') return -1;
      if (b.type === 'Holiday' && a.type !== 'Holiday') return 1;
      return a.startMin - b.startMin || (a.status === 'Active' ? -1 : 1);
    });
  }
  return days;
}

export function queryAlternates(dataset, section, sessionId, opts = {}) {
  const showPast = opts.showPast || false;
  const todayISO = opts.todayISO || getTodayIST();

  const skipped = dataset.sessions.find(s => s.id === sessionId);
  if (!skipped) {
    throw new Error(`Session not found: ${sessionId}`);
  }

  if (skipped.type !== 'Course' || !skipped.no) {
    const labelByType = {
      Quiz: 'Quizzes must be taken in your scheduled section.',
      Test: 'Tests must be taken in your scheduled section.',
      EdTerm: 'End-Term exams must be taken in your assigned slot.',
      EndTerm: 'End-Term exams must be taken in your assigned slot.',
      ODC: 'Off-Campus (ODC) sessions do not have alternate section swaps.',
    };
    return {
      skipped: toPublicSession(skipped),
      rows: [],
      reason: 'NON_COURSE',
      message: labelByType[skipped.type] || 'Alternates are only available for regular courses with session numbers.',
    };
  }

  const candidates = dataset.sessions.filter(s => {
    if (s.course !== skipped.course) return false;
    if (skipped.masterKey && s.masterKey && s.masterKey !== skipped.masterKey) return false;
    if (s.no !== skipped.no) return false;
    if (s.status !== 'Active') return false;
    if (s.groupId === skipped.groupId) return false;
    if (s.section === section) return false;
    if (!showPast && s.date < todayISO) return false;
    return true;
  });

  if (candidates.length === 0) {
    return {
      skipped: toPublicSession(skipped),
      rows: [],
      reason: 'NO_COPIES',
      message: `No other section is offering Session #${skipped.no} of "${skipped.course}" from today onwards.`,
    };
  }

  const groupMap = new Map();
  for (const c of candidates) {
    const gKey = c.groupId || `${c.date}|${c.startMin}|${c.endMin}|${c.room}`;
    if (!groupMap.has(gKey)) {
      groupMap.set(gKey, {
        groupId:       c.groupId,
        date:          c.date,
        dow:           c.dow,
        week:          c.week,
        startMin:      c.startMin,
        endMin:        c.endMin,
        timeFormatted: `${formatMinTo12h(c.startMin)} – ${formatMinTo12h(c.endMin)}`,
        course:        c.course,
        no:            c.no,
        room:          c.room || 'TBD',
        sections:      new Set(),
        zoomLinks:     {},
      });
    }
    const entry = groupMap.get(gKey);
    entry.sections.add(c.section);
    if (c.zoomLink) {
      entry.zoomLinks[c.section] = c.zoomLink;
    }
  }

  const excludeIds = Array.isArray(opts.excludeSessionIds) && opts.excludeSessionIds.length > 0
    ? opts.excludeSessionIds
    : [skipped.id];
  const ownSchedule = getStudentSchedule(dataset.sessions, section, excludeIds);
  const rows = [];

  for (const item of groupMap.values()) {
    const conflicts = ownSchedule.filter(own => {
      if (own.date !== item.date) return false;
      return intervalsOverlap(item.startMin, item.endMin, own.startMin, own.endMin);
    });

    const overlapMinutes = conflicts.reduce((sum, x) => {
      return sum + Math.max(0, Math.min(item.endMin, x.endMin) - Math.max(item.startMin, x.startMin));
    }, 0);

    const free = conflicts.length === 0;
    const sameDay = item.date === skipped.date;
    const daysOffset = daysDiff(skipped.date, item.date);
    const zoomLinkValues = Object.values(item.zoomLinks);

    rows.push({
      groupId:       item.groupId,
      date:          item.date,
      dow:           item.dow,
      week:          item.week,
      startMin:      item.startMin,
      endMin:        item.endMin,
      timeFormatted: item.timeFormatted,
      course:        item.course,
      no:            item.no,
      room:          item.room,
      sections:      Array.from(item.sections).sort(),
      zoomLinks:     item.zoomLinks,
      zoomLink:      zoomLinkValues[0] || null,
      free,
      sameDay,
      daysDiff:      daysOffset,
      overlapMinutes,
      conflictsWith: conflicts.map(x => ({
        sessionId:     x.id,
        course:        x.course,
        date:          x.date,
        type:          x.type,
        no:            x.no,
        startMin:      x.startMin,
        endMin:        x.endMin,
        timeFormatted: `${formatMinTo12h(x.startMin)} – ${formatMinTo12h(x.endMin)}`,
      })),
      isPast: item.date < todayISO,
    });
  }

  rows.sort((a, b) => {
    if (a.free !== b.free) return a.free ? -1 : 1;
    if (!a.free && !b.free) {
      if (a.conflictsWith.length !== b.conflictsWith.length) {
        return a.conflictsWith.length - b.conflictsWith.length;
      }
      if (a.overlapMinutes !== b.overlapMinutes) {
        return a.overlapMinutes - b.overlapMinutes;
      }
    }
    if (a.sameDay !== b.sameDay) return a.sameDay ? -1 : 1;
    const diffA = Math.abs(a.daysDiff);
    const diffB = Math.abs(b.daysDiff);
    if (diffA !== diffB) return diffA - diffB;
    return a.date.localeCompare(b.date) || a.startMin - b.startMin;
  });

  return {
    skipped: toPublicSession(skipped),
    rows,
    reason: 'OK',
    message: `${rows.length} alternate ${rows.length === 1 ? 'slot' : 'slots'} found across sections.`,
  };
}

function temporalBucket(maxDaysAway) {
  if (maxDaysAway <= 0) return 0; // Same day
  if (maxDaysAway <= 2) return 1; // Near-term (1-2 days)
  if (maxDaysAway <= 7) return 2; // Same week (3-7 days)
  return 3;                       // Far future (> 7 days)
}

/**
 * Bounded 2-hop chain-swap search:
 * When a skipped session's near-term alternate (<= 2 days) is blocked by a single
 * regular Course session C, check if C has a free alternate (<= 2 days) that
 * doesn't collide with the new slot or the kept session.
 */
function violatesTimeConstraint(slot, constraints) {
  if (!slot || !constraints) return false;
  if (constraints.avoidBeforeMin != null && slot.startMin < constraints.avoidBeforeMin) return true;
  if (constraints.avoidAfterMin != null && slot.endMin > constraints.avoidAfterMin) return true;
  return false;
}

function findChainSwapForAlternate(dataset, section, date, todayISO, keptSession, skippedSession, skippedAlts, constraints = null) {
  const candidates = (skippedAlts || []).filter(alt => {
    if (alt.free || !alt.conflictsWith || alt.conflictsWith.length !== 1) return false;
    if (alt.date < todayISO || Math.abs(daysDiff(date, alt.date)) > 2) return false;
    const c = alt.conflictsWith[0];
    return (
      c &&
      c.type === 'Course' &&
      c.no &&
      c.sessionId &&
      c.sessionId !== keptSession.id &&
      c.sessionId !== skippedSession.id
    );
  });

  let bestChain = null;
  for (const alt of candidates) {
    const blocker = alt.conflictsWith[0];
    let cAlts;
    try {
      cAlts = queryAlternates(dataset, section, blocker.sessionId, {
        showPast: false,
        todayISO,
        excludeSessionIds: [skippedSession.id, blocker.sessionId],
      });
    } catch (_) {
      continue;
    }

    const validCAlts = (cAlts.rows || [])
      .filter(cAlt => {
        if (!cAlt.free) return false;
        if (Math.abs(daysDiff(date, cAlt.date)) > 2) return false;
        if (cAlt.date === alt.date && intervalsOverlap(cAlt.startMin, cAlt.endMin, alt.startMin, alt.endMin)) {
          return false;
        }
        if (
          cAlt.date === keptSession.date &&
          intervalsOverlap(cAlt.startMin, cAlt.endMin, keptSession.startMin, keptSession.endMin)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aViol = violatesTimeConstraint(a, constraints) ? 1 : 0;
        const bViol = violatesTimeConstraint(b, constraints) ? 1 : 0;
        if (aViol !== bViol) return aViol - bViol;
        const aSame = a.date === date ? 0 : 1;
        const bSame = b.date === date ? 0 : 1;
        if (aSame !== bSame) return aSame - bSame;
        const da = Math.abs(daysDiff(date, a.date));
        const db = Math.abs(daysDiff(date, b.date));
        if (da !== db) return da - db;
        return a.date.localeCompare(b.date) || a.startMin - b.startMin;
      });

    if (validCAlts.length === 0) continue;
    const cAlt = validCAlts[0];
    const blockerSession = dataset.sessions.find(s => s.id === blocker.sessionId);
    if (!blockerSession) continue;

    const dAlt = Math.abs(daysDiff(date, alt.date));
    const dCAlt = Math.abs(daysDiff(date, cAlt.date));
    const maxDaysAway = Math.max(dAlt, dCAlt);
    const totalDaysAway = dAlt + dCAlt;

    const candidateChain = { alt, blockerSession, cAlt, maxDaysAway, totalDaysAway };
    if (
      !bestChain ||
      candidateChain.maxDaysAway < bestChain.maxDaysAway ||
      (candidateChain.maxDaysAway === bestChain.maxDaysAway && candidateChain.totalDaysAway < bestChain.totalDaysAway) ||
      (candidateChain.maxDaysAway === bestChain.maxDaysAway &&
        candidateChain.totalDaysAway === bestChain.totalDaysAway &&
        (alt.date.localeCompare(bestChain.alt.date) || alt.startMin - bestChain.alt.startMin) < 0)
    ) {
      bestChain = candidateChain;
    }
  }

  return bestChain;
}

function matchesCourseConstraint(courseName, targetCourses) {
  if (!courseName || !Array.isArray(targetCourses) || targetCourses.length === 0) return false;
  const full = String(courseName).toLowerCase().trim();
  const base = full.replace(/\s*\([^)]*\)\s*/g, '').trim();
  return targetCourses.some(t => {
    const tf = String(t || '').toLowerCase().trim();
    const tb = tf.replace(/\s*\([^)]*\)\s*/g, '').trim();
    return tf === full || (tb && tb === base);
  });
}

function scoreRecommendationWithConstraints(rec, clusterSessions, constraints) {
  if (!rec || !constraints) return 0;
  let score = 0;

  if (Array.isArray(constraints.mustKeepCourses) && constraints.mustKeepCourses.length > 0) {
    if (rec.attendCourse && matchesCourseConstraint(rec.attendCourse, constraints.mustKeepCourses)) {
      score += 100;
    } else if (rec.mode === 'chain_swap' && Array.isArray(rec.chainSteps)) {
      const keptOwn = rec.chainSteps.some(
        st => st.action === 'attend_own' && matchesCourseConstraint(st.session?.course, constraints.mustKeepCourses)
      );
      if (keptOwn) score += 100;
    }
  }

  const timeSlots = [];
  if (rec.mode === 'chain_swap' && Array.isArray(rec.chainSteps)) {
    for (const st of rec.chainSteps) timeSlots.push({ startMin: st.startMin, endMin: st.endMin });
  } else if (rec.mode === 'all_swap' && Array.isArray(rec.crossSectionSwaps)) {
    for (const sw of rec.crossSectionSwaps) {
      if (sw.alternate) timeSlots.push({ startMin: sw.alternate.startMin, endMin: sw.alternate.endMin });
    }
  } else {
    if (rec.attendSessionId) {
      const keptSess = (clusterSessions || []).find(s => s.id === rec.attendSessionId);
      if (keptSess) timeSlots.push({ startMin: keptSess.startMin, endMin: keptSess.endMin });
    }
    if (rec.bestAlternateForSkipped) {
      timeSlots.push({ startMin: rec.bestAlternateForSkipped.startMin, endMin: rec.bestAlternateForSkipped.endMin });
    }
  }

  const avoidBefore = constraints.avoidBeforeMin;
  const avoidAfter = constraints.avoidAfterMin;
  if (avoidBefore !== null && avoidBefore !== undefined) {
    if (timeSlots.some(sl => sl.startMin < avoidBefore)) score -= 80;
  }
  if (avoidAfter !== null && avoidAfter !== undefined) {
    if (timeSlots.some(sl => sl.endMin > avoidAfter)) score -= 80;
  }

  if (Array.isArray(constraints.preferredSections) && constraints.preferredSections.length > 0) {
    const usedSections = [];
    if (Array.isArray(rec.chainSteps)) {
      for (const st of rec.chainSteps) {
        if (st.action === 'swap' && Array.isArray(st.sections)) usedSections.push(...st.sections);
      }
    }
    if (Array.isArray(rec.crossSectionSwaps)) {
      for (const sw of rec.crossSectionSwaps) {
        if (Array.isArray(sw.sections)) usedSections.push(...sw.sections);
      }
    }
    if (Array.isArray(rec.bestAlternateForSkipped?.sections)) {
      usedSections.push(...rec.bestAlternateForSkipped.sections);
    }
    if (usedSections.some(s => constraints.preferredSections.includes(s))) {
      score += 15;
    }
  }

  return score;
}

function evaluateClusterAdvice(dataset, section, date, todayISO, clusterSessions, constraints = null) {
  const evaluated = clusterSessions.map(s => {
    let alts = null;
    try {
      alts = queryAlternates(dataset, section, s.id, { showPast: false, todayISO });
    } catch (_) {
      alts = { rows: [], reason: 'ERROR' };
    }
    const rows = alts.rows || [];
    const freeCount = rows.filter(r => r.free).length;
    const totalCount = rows.length;
    const bestFree = rows.find(r => r.free) || null;
    const bestAny = rows[0] || null;

    return {
      session: toPublicSession(s),
      totalAlternates: totalCount,
      freeAlternates: freeCount,
      bestAlternate: bestFree || bestAny,
      hasNoAlternates: totalCount === 0,
      hasFreeAlternates: freeCount > 0,
      allAlternates: rows,
    };
  });

  const rankedPlans = evaluated.map(kept => {
    const others = evaluated.filter(o => o.session.id !== kept.session.id);
    const missingAnyAlt = others.some(o => o.hasNoAlternates);
    const freeSkippedCount = others.filter(o => o.hasFreeAlternates).length;
    const allSkippedFree = others.every(o => o.hasFreeAlternates);
    const totalAltSlack = others.reduce((acc, o) => acc + o.freeAlternates, 0);
    return { kept, others, missingAnyAlt, freeSkippedCount, allSkippedFree, totalAltSlack };
  });

  const typeWeight = t => (t === 'EndTerm' || t === 'EdTerm' || t === 'Quiz' || t === 'Test' ? 2 : t === 'ODC' ? 1 : 0);

  // Build all 0-clash candidates across Direct Swap (1-hop), Chain Swap (2-hop), and All-Swap (N-hop)
  const zeroClashCandidates = [];

  // A. Direct Swap candidates (1-Keep + Swap-Others with 0 conflicts)
  for (const plan of rankedPlans) {
    if (!plan.allSkippedFree) continue;
    const daysArr = plan.others.map(o => Math.abs(daysDiff(date, o.bestAlternate.date)));
    const maxDaysAway = Math.max(0, ...daysArr);
    const totalDaysAway = daysArr.reduce((a, b) => a + b, 0);

    let recommendation;
    if (evaluated.length === 2) {
      const scarce = plan.kept;
      const other = plan.others[0];
      let reasonText = '';
      if (other.bestAlternate && other.bestAlternate.free && other.bestAlternate.date === date) {
        if (other.bestAlternate.startMin < scarce.session.startMin) {
          reasonText = `Good news — you can attend both classes on ${scarce.session.dow}! Attend "${other.session.course}" earlier at ${other.bestAlternate.timeFormatted} (with Section ${other.bestAlternate.sections.join('/')}) and attend "${scarce.session.course}" at ${formatMinTo12h(scarce.session.startMin)} with Section ${section}.`;
        } else {
          reasonText = `Good news — you can attend both classes on ${scarce.session.dow}! Attend "${scarce.session.course}" at ${formatMinTo12h(scarce.session.startMin)} with Section ${section} and attend "${other.session.course}" later at ${other.bestAlternate.timeFormatted} (with Section ${other.bestAlternate.sections.join('/')}).`;
        }
      } else if (scarce.hasNoAlternates && other.bestAlternate) {
        reasonText = `"${scarce.session.course}" has NO alternate sessions in any other section, so attend it in Section ${section}. Catch "${other.session.course}" on ${formatHumanDate(other.bestAlternate.date, other.bestAlternate.dow)} at ${other.bestAlternate.timeFormatted} with Section ${other.bestAlternate.sections.join('/')}.`;
      } else if (other.bestAlternate) {
        reasonText = `Attend "${scarce.session.course}" in Section ${section} at ${formatMinTo12h(scarce.session.startMin)}, and take "${other.session.course}" clash-free on ${formatHumanDate(other.bestAlternate.date, other.bestAlternate.dow)} at ${other.bestAlternate.timeFormatted} with Section ${other.bestAlternate.sections.join('/')}.`;
      }

      recommendation = {
        attendSessionId: scarce.session.id,
        attendCourse: scarce.session.course,
        skipSessionId: other.session.id,
        skipCourse: other.session.course,
        hasClashFreeOption: true,
        mode: 'direct_swap',
        maxDaysAway,
        badgeText: scarce.hasNoAlternates ? 'Must-Attend Match' : 'Recommended Plan',
        reason: reasonText,
        bestAlternateForSkipped: other.bestAlternate,
      };
    } else {
      const kept = plan.kept;
      const otherSummary = plan.others
        .map(o => `"${o.session.course}" (${o.bestAlternate.dow} ${o.bestAlternate.timeFormatted} w/ Sec ${o.bestAlternate.sections.join('/')})`)
        .join(' and ');
      recommendation = {
        attendSessionId: kept.session.id,
        attendCourse: kept.session.course,
        skipSessionId: null,
        skipCourse: null,
        hasClashFreeOption: true,
        mode: 'direct_swap',
        maxDaysAway,
        badgeText: 'Multi-Clash Plan',
        reason: `You have ${evaluated.length} overlapping classes here. Attend "${kept.session.course}" with Section ${section}, and take alternates for ${otherSummary}.`,
        bestAlternateForSkipped: plan.others[0]?.bestAlternate || null,
      };
    }

    zeroClashCandidates.push({
      recommendation,
      maxDaysAway,
      totalDaysAway,
      hops: plan.others.length,
      keptType: plan.kept.session.type,
      keptNoAlts: plan.kept.hasNoAlternates,
      keptTotalAlts: plan.kept.totalAlternates,
      totalAltSlack: plan.totalAltSlack,
    });
  }

  // B. Bounded 2-Hop Chain-Swap candidates (resolves near-term <= 2 days when 1 blocker can move)
  if (evaluated.length === 2) {
    for (const plan of rankedPlans) {
      const kept = plan.kept;
      const other = plan.others[0];
      const chain = findChainSwapForAlternate(
        dataset,
        section,
        date,
        todayISO,
        kept.session,
        other.session,
        other.allAlternates,
        constraints
      );
      if (!chain) continue;

      const { alt, blockerSession, cAlt, maxDaysAway, totalDaysAway } = chain;
      const blockerPub = toPublicSession(blockerSession);
      const chainSteps = [
        {
          action: 'swap',
          session: blockerPub,
          alternate: cAlt,
          date: cAlt.date,
          startMin: cAlt.startMin,
          endMin: cAlt.endMin,
          dateLabel: formatHumanDate(cAlt.date, cAlt.dow),
          timeLabel: cAlt.timeFormatted,
          sections: cAlt.sections,
          room: cAlt.room || 'TBD',
          zoomLink: cAlt.zoomLink || null,
          zoomLinks: cAlt.zoomLinks || {},
        },
        {
          action: 'swap',
          session: other.session,
          alternate: alt,
          date: alt.date,
          startMin: alt.startMin,
          endMin: alt.endMin,
          dateLabel: formatHumanDate(alt.date, alt.dow),
          timeLabel: alt.timeFormatted,
          sections: alt.sections,
          room: alt.room || 'TBD',
          zoomLink: alt.zoomLink || null,
          zoomLinks: alt.zoomLinks || {},
        },
        {
          action: 'attend_own',
          session: kept.session,
          alternate: null,
          date: kept.session.date,
          startMin: kept.session.startMin,
          endMin: kept.session.endMin,
          dateLabel: formatHumanDate(kept.session.date, kept.session.dow),
          timeLabel: kept.session.timeFormatted,
          sections: [section],
          room: kept.session.room || 'TBD',
          zoomLink: kept.session.zoomLink || null,
          zoomLinks: kept.session.zoomLink ? { [section]: kept.session.zoomLink } : {},
        },
      ].sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);

      const stepSummary = chainSteps
        .map(st => `${st.timeLabel}: ${st.session.course} (Sec ${st.sections.join('/')})`)
        .join(' → ');

      zeroClashCandidates.push({
        recommendation: {
          attendSessionId: kept.session.id,
          attendCourse: kept.session.course,
          skipSessionId: other.session.id,
          skipCourse: other.session.course,
          hasClashFreeOption: true,
          mode: 'chain_swap',
          maxDaysAway,
          badgeText: maxDaysAway === 0 ? 'Same-Day Chain Swap' : 'Near-Term Chain Swap',
          reason: `Resolve ${maxDaysAway === 0 ? 'today' : `within ${maxDaysAway} day${maxDaysAway === 1 ? '' : 's'}`} with a 2-step swap (0 clashes): ${stepSummary}.`,
          bestAlternateForSkipped: alt,
          chainSteps,
        },
        maxDaysAway,
        totalDaysAway,
        hops: 2,
        keptType: kept.session.type,
        keptNoAlts: kept.hasNoAlternates,
        keptTotalAlts: kept.totalAlternates,
        totalAltSlack: plan.totalAltSlack,
      });
    }
  }

  // C. Cross-Section All-Swap candidate (swap ALL clashing classes into other sections)
  const clusterIds = clusterSessions.map(s => s.id);
  const freeAltsPerSession = clusterSessions.map(s => {
    try {
      const res = queryAlternates(dataset, section, s.id, {
        showPast: false,
        todayISO,
        excludeSessionIds: clusterIds,
      });
      return (res.rows || []).filter(r => r.free);
    } catch (_) {
      return [];
    }
  });

  let allSwapCombo = null;
  if (freeAltsPerSession.every(list => list.length > 0)) {
    const picked = [];
    const searchCombo = idx => {
      if (idx === freeAltsPerSession.length) {
        allSwapCombo = [...picked];
        return true;
      }
      for (const cand of freeAltsPerSession[idx]) {
        const overlapsPicked = picked.some(
          p => p.date === cand.date && intervalsOverlap(p.startMin, p.endMin, cand.startMin, cand.endMin)
        );
        if (overlapsPicked) continue;
        picked.push(cand);
        if (searchCombo(idx + 1)) return true;
        picked.pop();
      }
      return false;
    };
    searchCombo(0);
  }

  if (allSwapCombo) {
    const crossSectionSwaps = clusterSessions.map((s, idx) => {
      const alt = allSwapCombo[idx];
      return {
        session: toPublicSession(s),
        alternate: alt,
        zoomLink: alt.zoomLink || null,
        zoomLinks: alt.zoomLinks || {},
        sections: alt.sections,
        dateLabel: formatHumanDate(alt.date, alt.dow),
        timeLabel: alt.timeFormatted,
      };
    });
    const daysArr = allSwapCombo.map(a => Math.abs(daysDiff(date, a.date)));
    const maxDaysAway = Math.max(0, ...daysArr);
    const totalDaysAway = daysArr.reduce((a, b) => a + b, 0);
    const summary = crossSectionSwaps
      .map(sw => `"${sw.session.course}" on ${sw.dateLabel} at ${sw.timeLabel} (Sec ${sw.sections.join('/')})`)
      .join(' and ');

    zeroClashCandidates.push({
      recommendation: {
        attendSessionId: null,
        attendCourse: null,
        skipSessionId: null,
        skipCourse: null,
        hasClashFreeOption: true,
        mode: 'all_swap',
        maxDaysAway,
        badgeText: 'Both in Other Sections',
        reason: `Both classes clash in Section ${section}, but you can attend all of them clash-free in other sections: ${summary}.`,
        crossSectionSwaps,
      },
      maxDaysAway,
      totalDaysAway,
      hops: clusterSessions.length,
      keptType: 'Course',
      keptNoAlts: false,
      keptTotalAlts: 999,
      totalAltSlack: 0,
    });
  }

  // Sort all 0-clash candidates by Constraints (if any) -> Temporal Bucket -> Hops -> Assessment/Scarcity -> Exact Days -> Slack
  zeroClashCandidates.sort((a, b) => {
    if (constraints) {
      const cDiff =
        scoreRecommendationWithConstraints(b.recommendation, clusterSessions, constraints) -
        scoreRecommendationWithConstraints(a.recommendation, clusterSessions, constraints);
      if (cDiff !== 0) return cDiff;
    }
    const bA = temporalBucket(a.maxDaysAway);
    const bB = temporalBucket(b.maxDaysAway);
    if (bA !== bB) return bA - bB;
    if (a.hops !== b.hops) return a.hops - b.hops;
    const twDiff = typeWeight(b.keptType) - typeWeight(a.keptType);
    if (twDiff !== 0) return twDiff;
    if (a.keptNoAlts !== b.keptNoAlts) return a.keptNoAlts ? -1 : 1;
    if (a.keptTotalAlts !== b.keptTotalAlts) return a.keptTotalAlts - b.keptTotalAlts;
    if (a.maxDaysAway !== b.maxDaysAway) return a.maxDaysAway - b.maxDaysAway;
    if (a.totalDaysAway !== b.totalDaysAway) return a.totalDaysAway - b.totalDaysAway;
    return b.totalAltSlack - a.totalAltSlack;
  });

  let recommendation = null;
  let evaluatedOptions = zeroClashCandidates.map(c => c.recommendation);

  if (zeroClashCandidates.length > 0) {
    recommendation = zeroClashCandidates[0].recommendation;
  } else if (evaluated.every(e => e.hasNoAlternates)) {
    recommendation = {
      attendSessionId: null,
      attendCourse: null,
      hasClashFreeOption: false,
      maxDaysAway: null,
      badgeText: 'Action Required',
      reason: 'None of these clashing sessions have alternate slots in other sections. Please contact Academic Operations for guidance.',
    };
    evaluatedOptions = [recommendation];
  } else {
    // Tier 3: Least-Conflicting Best-Effort Plan (always give an actionable recommendation)
    const tier3Plans = rankedPlans
      .map(plan => {
        const coveredCount = plan.others.filter(o => !o.hasNoAlternates).length;
        const allOthersHaveAlt = coveredCount === plan.others.length;
        const totalConflicts = plan.others.reduce(
          (sum, o) => sum + (o.bestAlternate ? o.bestAlternate.conflictsWith.length : 99),
          0
        );
        const totalOverlapMin = plan.others.reduce(
          (sum, o) => sum + (o.bestAlternate ? (o.bestAlternate.overlapMinutes ?? 9999) : 9999),
          0
        );
        const daysArr = plan.others
          .filter(o => Boolean(o.bestAlternate))
          .map(o => Math.abs(daysDiff(date, o.bestAlternate.date)));
        const maxDaysAway = daysArr.length > 0 ? Math.max(...daysArr) : null;
        return { ...plan, coveredCount, allOthersHaveAlt, totalConflicts, totalOverlapMin, maxDaysAway };
      })
      .sort((p1, p2) => {
        if (p1.allOthersHaveAlt !== p2.allOthersHaveAlt) return p1.allOthersHaveAlt ? -1 : 1;
        if (p1.coveredCount !== p2.coveredCount) return p2.coveredCount - p1.coveredCount;
        if (p1.totalConflicts !== p2.totalConflicts) return p1.totalConflicts - p2.totalConflicts;
        if (p1.totalOverlapMin !== p2.totalOverlapMin) return p1.totalOverlapMin - p2.totalOverlapMin;
        const twDiff = typeWeight(p2.kept.session.type) - typeWeight(p1.kept.session.type);
        if (twDiff !== 0) return twDiff;
        return p2.totalAltSlack - p1.totalAltSlack;
      });

    evaluatedOptions = tier3Plans.map(plan => {
      const kept = plan.kept;
      const crossSectionSwaps = plan.others
        .filter(o => Boolean(o.bestAlternate))
        .map(o => ({
          session: o.session,
          alternate: o.bestAlternate,
          zoomLink: o.bestAlternate.zoomLink || null,
          zoomLinks: o.bestAlternate.zoomLinks || {},
          sections: o.bestAlternate.sections,
          dateLabel: formatHumanDate(o.bestAlternate.date, o.bestAlternate.dow),
          timeLabel: o.bestAlternate.timeFormatted,
        }));

      const swapDetails = plan.others
        .map(o => {
          if (!o.bestAlternate) {
            return `"${o.session.course}" has no alternate sections available`;
          }
          const conflictNames = o.bestAlternate.conflictsWith?.map(c => c.course).join(', ');
          const overlapNote = conflictNames ? ` (overlaps ${conflictNames})` : '';
          return `attend "${o.session.course}" on ${formatHumanDate(o.bestAlternate.date, o.bestAlternate.dow)} at ${o.bestAlternate.timeFormatted} with Sec ${o.bestAlternate.sections.join('/')}${overlapNote}`;
        })
        .join('; ');

      return {
        attendSessionId: kept.session.id,
        attendCourse: kept.session.course,
        skipSessionId: plan.others.length === 1 ? plan.others[0].session.id : null,
        skipCourse: plan.others.length === 1 ? plan.others[0].session.course : null,
        hasClashFreeOption: false,
        mode: 'partial_overlap',
        maxDaysAway: plan.maxDaysAway,
        badgeText: 'Best Available (Partial Overlap)',
        reason: `No completely clash-free swap exists. Best option: attend "${kept.session.course}" in Section ${section} at ${formatMinTo12h(kept.session.startMin)}, and ${swapDetails}.`,
        bestAlternateForSkipped: plan.others[0]?.bestAlternate || null,
        crossSectionSwaps,
      };
    });

    if (constraints) {
      evaluatedOptions.sort((r1, r2) => {
        return (
          scoreRecommendationWithConstraints(r2, clusterSessions, constraints) -
          scoreRecommendationWithConstraints(r1, clusterSessions, constraints)
        );
      });
    }

    recommendation = evaluatedOptions[0];
  }

  const startMin = Math.min(...clusterSessions.map(s => s.startMin));
  const endMin = Math.max(...clusterSessions.map(s => s.endMin));
  return {
    startMin,
    endMin,
    timeFormatted: `${formatMinTo12h(startMin)} – ${formatMinTo12h(endMin)}`,
    evaluatedSessions: evaluated,
    evaluatedOptions,
    recommendation,
  };
}

export function getClashAdvice(dataset, section, date, todayISO, targetSessionId = null, constraints = null) {
  if (!SECTIONS.includes(section)) {
    throw new Error(`Invalid section: ${section}`);
  }
  todayISO = todayISO || getTodayIST();
  const rawClusters = buildClashClustersForDate(dataset.sessions, section, date);
  if (rawClusters.length === 0) {
    return { hasClash: false, message: 'No clash detected on this date.' };
  }

  const clusters = rawClusters.map((cl, idx) => ({
    clusterIndex: idx,
    date,
    dow: cl[0]?.dow || '',
    ...evaluateClusterAdvice(dataset, section, date, todayISO, cl, constraints),
  }));

  let selectedIndex = 0;
  if (targetSessionId) {
    const found = clusters.findIndex(cl => cl.evaluatedSessions.some(e => e.session.id === targetSessionId));
    if (found >= 0) selectedIndex = found;
  }

  const primary = clusters[selectedIndex];
  return {
    hasClash: true,
    date,
    dow: primary.dow,
    section,
    selectedClusterIndex: selectedIndex,
    clusters,
    startMin: primary.startMin,
    endMin: primary.endMin,
    timeFormatted: primary.timeFormatted,
    evaluatedSessions: primary.evaluatedSessions,
    evaluatedOptions: primary.evaluatedOptions,
    recommendation: primary.recommendation,
  };
}

export function querySubjectSessions(dataset, course, sessionNo, studentSection, todayISO) {
  todayISO = todayISO || getTodayIST();
  const targetNo = parseInt(sessionNo, 10);

  if (isNaN(targetNo) || targetNo < 1) {
    throw new Error('Valid positive sessionNo is required.');
  }

  const matched = dataset.sessions.filter(s => {
    if (s.course !== course) return false;
    if (s.no !== targetNo) return false;
    if (s.status !== 'Active') return false;
    return true;
  });

  const groupMap = new Map();
  for (const s of matched) {
    const gKey = s.groupId || `${s.date}|${s.startMin}|${s.endMin}|${s.room}`;
    if (!groupMap.has(gKey)) {
      groupMap.set(gKey, {
        groupId:       s.groupId,
        date:          s.date,
        dow:           s.dow,
        week:          s.week,
        startMin:      s.startMin,
        endMin:        s.endMin,
        timeFormatted: `${formatMinTo12h(s.startMin)} – ${formatMinTo12h(s.endMin)}`,
        course:        s.course,
        no:            s.no,
        room:          s.room || 'TBD',
        sections:      new Set(),
        zoomLinks:     {},
      });
    }
    const entry = groupMap.get(gKey);
    entry.sections.add(s.section);
    if (s.zoomLink) {
      entry.zoomLinks[s.section] = s.zoomLink;
    }
  }

  const ownSchedule = (studentSection && SECTIONS.includes(studentSection))
    ? getStudentSchedule(dataset.sessions, studentSection, [])
    : null;

  const rows = [];
  for (const item of groupMap.values()) {
    let free = true;
    let conflictsWith = [];

    if (ownSchedule) {
      const conflicts = ownSchedule.filter(own => {
        if (own.date !== item.date) return false;
        return intervalsOverlap(item.startMin, item.endMin, own.startMin, own.endMin);
      });
      free = conflicts.length === 0;
      conflictsWith = conflicts.map(x => ({
        course:        x.course,
        startMin:      x.startMin,
        endMin:        x.endMin,
        timeFormatted: `${formatMinTo12h(x.startMin)} – ${formatMinTo12h(x.endMin)}`,
      }));
    }

    const zoomLinkValues = Object.values(item.zoomLinks);
    rows.push({
      groupId:       item.groupId,
      date:          item.date,
      dow:           item.dow,
      week:          item.week,
      startMin:      item.startMin,
      endMin:        item.endMin,
      timeFormatted: item.timeFormatted,
      course:        item.course,
      no:            item.no,
      room:          item.room,
      sections:      Array.from(item.sections).sort(),
      zoomLinks:     item.zoomLinks,
      zoomLink:      zoomLinkValues[0] || null,
      free,
      conflictsWith,
      isPast:        item.date < todayISO,
    });
  }

  rows.sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
  return rows;
}
