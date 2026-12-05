'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { getClashAdvice } from '../lib/query.js';
import ZoomButtons from './ZoomButtons';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatHumanDate(isoDate, dow) {
  if (!isoDate) return dow || '';
  const parts = String(isoDate).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const [, mo, d] = parts;
  return `${dow ? dow + ', ' : ''}${d} ${SHORT_MONTHS[mo - 1] || ''}`.trim();
}

function getHorizonInfo(rec) {
  if (!rec || rec.badgeText === 'Action Required' || (!rec.mode && !rec.attendSessionId)) {
    return { label: 'Action Required', cls: 'is-far' };
  }
  if (!rec.hasClashFreeOption) {
    return { label: 'Partial Overlap', cls: 'is-far' };
  }
  const days = rec.maxDaysAway ?? 0;
  if (days === 0) {
    return { label: 'Resolved Today · 0 Clashes', cls: 'is-today' };
  }
  if (days <= 2) {
    return {
      label: `Resolved in ${days} ${days === 1 ? 'Day' : 'Days'} · 0 Clashes`,
      cls: 'is-near',
    };
  }
  return { label: `Waits ${days} Days`, cls: 'is-far' };
}

function getOptionSteps(rec, cluster, section) {
  if (!rec) return [];

  const evaluated = cluster?.evaluatedSessions || [];

  // Handle Action Required (no alternates available anywhere)
  if (!rec.mode && !rec.attendSessionId) {
    return evaluated
      .map((ev) => ({
        date: ev.session.date || '',
        startMin: ev.session.startMin ?? 0,
        whenLabel: `No other section available — ${rec.reason || 'Contact Academic Operations'}`,
        course: ev.session.course,
        no: ev.session.no || null,
        room: ev.session.room || 'TBD',
        zoomLink: ev.session.zoomLink || null,
        variant: 'is-warn',
      }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
  }

  if (rec.mode === 'chain_swap' && Array.isArray(rec.chainSteps) && rec.chainSteps.length > 0) {
    return rec.chainSteps.map((st) => {
      const dateStr =
        st.dateLabel ||
        formatHumanDate(st.date || st.session?.date, st.alternate?.dow || st.session?.dow);
      return {
        date: st.date || st.session?.date || '',
        startMin: st.startMin ?? st.session?.startMin ?? 0,
        whenLabel:
          st.action === 'attend_own'
            ? `${dateStr} · ${st.timeLabel} · Attend in Your Section ${section}`
            : `${dateStr} · ${st.timeLabel} · Attend in Section ${st.sections.join(', ')} (Other Section)`,
        course: st.session?.course || 'Class',
        no: st.session?.no || null,
        room: st.room || st.session?.room || 'TBD',
        zoomLink: st.zoomLink || st.session?.zoomLink || null,
        variant: st.action === 'attend_own' ? 'is-attend' : 'is-swap',
      };
    });
  }

  if (
    rec.mode === 'all_swap' &&
    Array.isArray(rec.crossSectionSwaps) &&
    rec.crossSectionSwaps.length > 0
  ) {
    return rec.crossSectionSwaps
      .map((swap) => {
        const secList = swap.sections || swap.alternate?.sections || [];
        const dateStr =
          swap.dateLabel || formatHumanDate(swap.alternate?.date, swap.alternate?.dow);
        const timeStr = swap.timeLabel || swap.alternate?.timeFormatted || '';
        return {
          date: swap.alternate?.date || swap.session?.date || '',
          startMin: swap.alternate?.startMin ?? swap.session?.startMin ?? 0,
          whenLabel: `${dateStr} · ${timeStr} · Attend in Section ${secList.join(', ')} (Other Section)`,
          course: swap.session?.course || 'Class',
          no: swap.session?.no || null,
          room: swap.alternate?.room || 'TBD',
          zoomLink: swap.zoomLink || swap.alternate?.zoomLink || null,
          variant: 'is-swap',
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
  }

  const kept = evaluated.find((e) => e.session.id === rec.attendSessionId) || evaluated[0];
  const skipped = evaluated.filter((e) => e.session.id !== kept?.session?.id);
  const steps = [];

  if (kept) {
    const keptDate = formatHumanDate(kept.session.date, kept.session.dow);
    steps.push({
      date: kept.session.date || '',
      startMin: kept.session.startMin ?? 0,
      whenLabel: `${keptDate} · ${kept.session.timeFormatted} · Attend now in Your Section ${section}`,
      course: kept.session.course,
      no: kept.session.no || null,
      room: kept.session.room || 'TBD',
      zoomLink: kept.session.zoomLink || null,
      variant: 'is-attend',
    });
  }

  const swapsBySessionId = new Map();
  if (Array.isArray(rec.crossSectionSwaps)) {
    for (const sw of rec.crossSectionSwaps) {
      if (sw?.session?.id && sw?.alternate) {
        swapsBySessionId.set(sw.session.id, sw.alternate);
      }
    }
  }

  for (const sk of skipped) {
    const alt =
      swapsBySessionId.get(sk.session.id) ||
      (skipped.length === 1 ? rec.bestAlternateForSkipped : null) ||
      sk.bestAlternate ||
      null;
    if (alt?.free) {
      const altDate = formatHumanDate(alt.date, alt.dow);
      steps.push({
        date: alt.date || '',
        startMin: alt.startMin ?? 0,
        whenLabel: `${altDate} · ${alt.timeFormatted} · Skip now & attend in Section ${alt.sections.join(', ')}`,
        course: sk.session.course,
        no: sk.session.no || null,
        room: alt.room || 'TBD',
        zoomLink: alt.zoomLink || null,
        variant: 'is-swap',
      });
    } else if (alt) {
      const altDate = formatHumanDate(alt.date, alt.dow);
      const conflictNames = alt.conflictsWith?.map((c) => c.course).join(', ') || 'another class';
      steps.push({
        date: alt.date || '',
        startMin: alt.startMin ?? 0,
        whenLabel: `${altDate} · ${alt.timeFormatted} · Closest option: Section ${alt.sections.join(', ')} (Clashes with ${conflictNames})`,
        course: sk.session.course,
        no: sk.session.no || null,
        room: alt.room || 'TBD',
        zoomLink: alt.zoomLink || null,
        variant: 'is-warn',
      });
    } else {
      steps.push({
        date: sk.session.date || '',
        startMin: sk.session.startMin ?? 0,
        whenLabel: 'No other section is offering this session right now',
        course: sk.session.course,
        no: sk.session.no || null,
        room: sk.session.room || 'TBD',
        zoomLink: null,
        variant: 'is-warn',
      });
    }
  }

  return steps.sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
}

function getOptionLabel(opt, idx, cluster) {
  if (opt.mode === 'chain_swap') {
    return `${idx === 0 ? 'Best: ' : ''}2-Step Plan — Keep ${opt.attendCourse}`;
  }
  if (opt.mode === 'all_swap') {
    return `${idx === 0 ? 'Best: ' : ''}Attend all in other sections`;
  }
  const kept = cluster?.evaluatedSessions?.find((e) => e.session.id === opt.attendSessionId);
  const noStr = kept?.session?.no ? ` (Session #${kept.session.no})` : '';
  return `Option ${idx + 1}${idx === 0 ? ' (Best)' : ''}: Attend ${opt.attendCourse || 'Class'}${noStr} now`;
}

export default function ClashResolverModal({
  isOpen,
  onClose,
  dataset,
  section,
  date,
  targetSessionId,
  showZoomLinks,
  todayISO,
}) {
  const [selectedIdxByCluster, setSelectedIdxByCluster] = useState({});
  const [showOtherOptionsByCluster, setShowOtherOptionsByCluster] = useState({});
  const [showAlternateSlotsByCluster, setShowAlternateSlotsByCluster] = useState({});
  const [copiedPlan, setCopiedPlan] = useState(false);

  const [showConstraintBar, setShowConstraintBar] = useState(false);
  const [constraintPrompt, setConstraintPrompt] = useState('');
  const [activeConstraints, setActiveConstraints] = useState(null);
  const [constraintSource, setConstraintSource] = useState(null);
  const [applyingConstraint, setApplyingConstraint] = useState(false);
  const [constraintError, setConstraintError] = useState('');

  const modalBodyRef = useRef(null);

  const advice = useMemo(() => {
    if (!isOpen || !dataset || !date || !section) return null;
    try {
      return getClashAdvice(dataset, section, date, todayISO, targetSessionId, activeConstraints);
    } catch {
      return null;
    }
  }, [isOpen, dataset, section, date, todayISO, targetSessionId, activeConstraints]);

  const orderedClusters = useMemo(() => {
    if (!advice?.hasClash || !Array.isArray(advice.clusters)) return [];
    const idx = advice.selectedClusterIndex ?? 0;
    if (idx <= 0 || idx >= advice.clusters.length) return advice.clusters;
    return [
      advice.clusters[idx],
      ...advice.clusters.filter((_, i) => i !== idx),
    ];
  }, [advice]);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIdxByCluster({});
    setShowOtherOptionsByCluster({});
    setShowAlternateSlotsByCluster({});
    setCopiedPlan(false);
    setShowConstraintBar(false);
    setConstraintPrompt('');
    setActiveConstraints(null);
    setConstraintSource(null);
    setConstraintError('');
    if (modalBodyRef.current) {
      modalBodyRef.current.scrollTop = 0;
    }
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, date, targetSessionId, onClose]);

  async function handleApplyConstraint(e) {
    e.preventDefault();
    const trimmed = constraintPrompt.trim();
    if (!trimmed) return;

    setApplyingConstraint(true);
    setConstraintError('');
    try {
      const courseSet = new Set();
      for (const cl of advice?.clusters || []) {
        for (const ev of cl.evaluatedSessions || []) {
          if (ev.session?.course) courseSet.add(ev.session.course);
        }
      }
      for (const c of dataset?.courses || []) {
        const name = typeof c === 'string' ? c : c?.name;
        if (name) courseSet.add(name);
      }

      const res = await fetch('/api/clash-constraints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          courses: Array.from(courseSet),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Could not apply constraint.');
      }
      setActiveConstraints(data.constraints);
      setConstraintSource(data.source === 'gemini' ? 'Gemini AI' : 'Smart Match');
      setSelectedIdxByCluster({});
    } catch (err) {
      setConstraintError(err?.message || 'Failed to parse constraint.');
    } finally {
      setApplyingConstraint(false);
    }
  }

  function handleClearConstraint() {
    setActiveConstraints(null);
    setConstraintSource(null);
    setConstraintPrompt('');
    setConstraintError('');
    setSelectedIdxByCluster({});
  }

  if (!isOpen) return null;

  function buildPlanSummary() {
    if (!advice?.hasClash) return '';
    const lines = [
      `Your Simple Plan — ${formatHumanDate(advice.date, advice.dow)} (Section ${section})`,
      '',
    ];
    for (const cluster of orderedClusters) {
      const options =
        Array.isArray(cluster.evaluatedOptions) && cluster.evaluatedOptions.length > 0
          ? cluster.evaluatedOptions
          : [cluster.recommendation].filter(Boolean);
      const activeIdx = selectedIdxByCluster[cluster.clusterIndex] ?? 0;
      const activeRec = options[activeIdx] || cluster.recommendation;
      const steps = getOptionSteps(activeRec, cluster, section);

      lines.push(`Time Window (${cluster.timeFormatted}):`);
      steps.forEach((st, idx) => {
        const noLabel = st.no ? ` (Session #${st.no})` : '';
        lines.push(`  ${idx + 1}. [${st.whenLabel}] ${st.course}${noLabel} — Room ${st.room}`);
        if (showZoomLinks && st.zoomLink) {
          lines.push(`     Zoom: ${st.zoomLink}`);
        }
      });
      lines.push('');
    }
    return lines.join('\n').trim();
  }

  async function handleCopyPlan() {
    const text = buildPlanSummary();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPlan(true);
      setTimeout(() => setCopiedPlan(false), 2000);
    } catch {
      // Ignore clipboard errors
    }
  }

  const primaryClusterCount = orderedClusters[0]?.evaluatedSessions?.length || 2;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clash-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog">
        <div className="modal-header">
          <div>
            <h2 id="clash-modal-title" className="modal-title">
              See What to Attend
            </h2>
            {advice?.hasClash && (
              <p className="page-subtitle" style={{ marginTop: 2 }}>
                {formatHumanDate(advice.date, advice.dow)} · Section {section} ·{' '}
                {primaryClusterCount} classes at the same time — pick which one to attend
              </p>
            )}
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close modal">
            ×
          </button>
        </div>

        <div className="modal-body" ref={modalBodyRef}>
          {!advice?.hasClash ? (
            <div className="empty-state">
              <div className="empty-state-title">No clashes detected</div>
              <p className="empty-state-desc">
                {advice?.message || 'Your schedule has no overlapping sessions on this date.'}
              </p>
            </div>
          ) : (
            orderedClusters.map((cluster, pos) => {
              const options =
                Array.isArray(cluster.evaluatedOptions) && cluster.evaluatedOptions.length > 0
                  ? cluster.evaluatedOptions
                  : [cluster.recommendation].filter(Boolean);
              const activeIdx = selectedIdxByCluster[cluster.clusterIndex] ?? 0;
              const activeRec = options[activeIdx] || cluster.recommendation;
              const horizon = getHorizonInfo(activeRec);
              const steps = getOptionSteps(activeRec, cluster, section);
              const skippedForAlternates = activeRec?.attendSessionId
                ? (cluster.evaluatedSessions || []).filter(
                    (e) => e.session.id !== activeRec.attendSessionId
                  )
                : cluster.evaluatedSessions || [];
              const totalAltCount = skippedForAlternates.reduce(
                (sum, sk) => sum + (sk.allAlternates?.length || 0),
                0
              );
              const showOtherOptions = Boolean(showOtherOptionsByCluster[cluster.clusterIndex]);
              const showAlternateSlots = Boolean(showAlternateSlotsByCluster[cluster.clusterIndex]);

              return (
                <section key={cluster.clusterIndex} className="clash-cluster">
                  {/* Above-the-fold Hero Box: #1 Best Plan */}
                  <div className="simple-plan-hero">
                    <div className="simple-plan-header">
                      <span className="simple-plan-title">
                        {orderedClusters.length > 1
                          ? `Clash ${pos + 1} of ${orderedClusters.length} · `
                          : 'Your Simple Plan · '}
                        {cluster.timeFormatted}
                      </span>
                      <span className={`horizon-pill ${horizon.cls}`}>{horizon.label}</span>
                    </div>

                    {(activeRec?.mode === 'chain_swap' || activeRec?.mode === 'all_swap') && (
                      <div className="alert-banner is-success" style={{ padding: '8px 12px' }}>
                        <span>Do these {steps.length} classes in order — zero clashes:</span>
                      </div>
                    )}

                    <div className="simple-plan-steps">
                      {steps.map((step, idx) => (
                        <div key={`${step.course}-${idx}`}>
                          {idx > 0 && (
                            <div className="simple-step-connector" aria-hidden="true">
                              ↓
                            </div>
                          )}
                          <div className={`simple-step-card ${step.variant}`}>
                            <div className="simple-step-row">
                              <div className="simple-step-num">{idx + 1}</div>
                              <div className="simple-step-content">
                                <div className="simple-step-label">{step.whenLabel}</div>
                                <div
                                  className="simple-step-heading"
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8,
                                    flexWrap: 'wrap',
                                  }}
                                >
                                  <span>{step.course}</span>
                                  {step.no ? (
                                    <span className="session-num-pill">Session #{step.no}</span>
                                  ) : null}
                                </div>
                                <div className="simple-step-detail">Room {step.room}</div>
                              </div>
                              <ZoomButtons
                                zoomLink={step.zoomLink}
                                showZoomLinks={showZoomLinks}
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Personal Constraint Helper (shown once on primary cluster) */}
                  {pos === 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {!showConstraintBar && !activeConstraints ? (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm disclosure-btn"
                          onClick={() => setShowConstraintBar(true)}
                        >
                          <span>Have a personal constraint? (e.g. evaluation / timing)</span>
                          <span>+ Add</span>
                        </button>
                      ) : (
                        <div
                          style={{
                            padding: '12px 14px',
                            borderRadius: 12,
                            background: 'var(--bg-secondary)',
                            border: '1px solid var(--border-hairline)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                          }}
                        >
                          <form
                            onSubmit={handleApplyConstraint}
                            style={{
                              display: 'flex',
                              gap: 8,
                              flexWrap: 'wrap',
                              alignItems: 'center',
                            }}
                          >
                            <input
                              type="text"
                              maxLength={500}
                              className="form-input"
                              style={{ flex: '1 1 240px', minHeight: 34 }}
                              placeholder="e.g. Evaluation in Category Management, or can't attend 9 AM"
                              value={constraintPrompt}
                              onChange={(e) => setConstraintPrompt(e.target.value)}
                            />
                            <button
                              type="submit"
                              className="btn btn-primary btn-sm"
                              disabled={applyingConstraint || !constraintPrompt.trim()}
                            >
                              {applyingConstraint ? 'Applying…' : 'Apply'}
                            </button>
                            {(activeConstraints || showConstraintBar) && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  handleClearConstraint();
                                  setShowConstraintBar(false);
                                }}
                              >
                                {activeConstraints ? 'Clear' : 'Hide'}
                              </button>
                            )}
                          </form>

                          {constraintError && (
                            <div
                              className="alert-banner is-error"
                              style={{ padding: '6px 10px', fontSize: 12 }}
                            >
                              <span>{constraintError}</span>
                            </div>
                          )}

                          {activeConstraints && (
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                                flexWrap: 'wrap',
                              }}
                            >
                              <span className="badge badge-active">
                                {constraintSource || 'Smart Match'}
                              </span>
                              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                                {activeConstraints.summary ||
                                  'Custom constraint applied to plan ranking.'}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Progressive Disclosure 1: Other ranked options */}
                  {options.length > 1 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm disclosure-btn"
                        aria-expanded={showOtherOptions}
                        onClick={() =>
                          setShowOtherOptionsByCluster((prev) => ({
                            ...prev,
                            [cluster.clusterIndex]: !prev[cluster.clusterIndex],
                          }))
                        }
                      >
                        <span>See other options ({options.length - 1})</span>
                        <span>{showOtherOptions ? '▲' : '▼'}</span>
                      </button>

                      {showOtherOptions && (
                        <div className="plan-option-pills">
                          {options.map((opt, idx) => {
                            const optHorizon = getHorizonInfo(opt);
                            return (
                              <button
                                key={`${opt.mode}-${opt.attendSessionId || idx}-${idx}`}
                                type="button"
                                className={`plan-option-pill ${activeIdx === idx ? 'is-selected' : ''}`}
                                onClick={() =>
                                  setSelectedIdxByCluster((prev) => ({
                                    ...prev,
                                    [cluster.clusterIndex]: idx,
                                  }))
                                }
                              >
                                <span
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                    width: '100%',
                                    flexWrap: 'wrap',
                                  }}
                                >
                                  <span>{getOptionLabel(opt, idx, cluster)}</span>
                                  <span className={`horizon-pill ${optHorizon.cls}`}>
                                    {optHorizon.label}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Progressive Disclosure 2: Other alternate times */}
                  {skippedForAlternates.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm disclosure-btn"
                        aria-expanded={showAlternateSlots}
                        onClick={() =>
                          setShowAlternateSlotsByCluster((prev) => ({
                            ...prev,
                            [cluster.clusterIndex]: !prev[cluster.clusterIndex],
                          }))
                        }
                      >
                        <span>Other times you can attend skipped classes ({totalAltCount})</span>
                        <span>{showAlternateSlots ? '▲' : '▼'}</span>
                      </button>

                      {showAlternateSlots &&
                        skippedForAlternates.map((sk) => (
                          <div
                            key={sk.session.id}
                            style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                                flexWrap: 'wrap',
                                fontSize: 13.5,
                                fontWeight: 600,
                              }}
                            >
                              <span>Other times you can attend {sk.session.course}</span>
                              {sk.session.no ? (
                                <span className="session-num-pill">Session #{sk.session.no}</span>
                              ) : null}
                            </div>
                            {sk.allAlternates.length === 0 ? (
                              <div className="clash-alt-row">
                                <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                                  No other section is offering this session right now.
                                </span>
                              </div>
                            ) : (
                              sk.allAlternates.slice(0, 6).map((alt, idx) => (
                                <div
                                  key={`${alt.groupId || alt.date}-${idx}`}
                                  className="clash-alt-row"
                                >
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                    <div
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 8,
                                        flexWrap: 'wrap',
                                      }}
                                    >
                                      <span style={{ fontWeight: 600, fontSize: 13 }}>
                                        {formatHumanDate(alt.date, alt.dow)} · {alt.timeFormatted}
                                      </span>
                                      {alt.no ? (
                                        <span className="session-num-pill">
                                          Session #{alt.no}
                                        </span>
                                      ) : null}
                                      <span
                                        className={`badge ${
                                          alt.free ? 'badge-active' : 'badge-clash'
                                        }`}
                                      >
                                        {alt.free
                                          ? 'Free — No Clash'
                                          : `Clashes with ${
                                              alt.conflictsWith?.map((c) => c.course).join(', ') ||
                                              'another class'
                                            }`}
                                      </span>
                                    </div>
                                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                                      Section {alt.sections.join(', ')} · Room {alt.room || 'TBD'}
                                    </span>
                                  </div>
                                  <ZoomButtons
                                    zoomLink={alt.zoomLink}
                                    showZoomLinks={showZoomLinks}
                                  />
                                </div>
                              ))
                            )}
                          </div>
                        ))}
                    </div>
                  )}
                </section>
              );
            })
          )}
        </div>

        <div className="modal-footer">
          {advice?.hasClash && (
            <button
              type="button"
              className={`btn btn-copy ${copiedPlan ? 'is-copied' : ''}`}
              onClick={handleCopyPlan}
            >
              {copiedPlan ? 'Plan Copied!' : 'Copy Plan'}
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
