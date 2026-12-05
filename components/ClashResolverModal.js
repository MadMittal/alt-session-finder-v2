'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { getClashAdvice } from '../lib/query.js';
import ZoomButtons from './ZoomButtons';

function rankEvaluatedOptions(evaluatedSessions, recommendedId) {
  const list = [...(evaluatedSessions || [])];
  list.sort((a, b) => {
    if (a.session.id === recommendedId) return -1;
    if (b.session.id === recommendedId) return 1;
    return b.freeAlternates - a.freeAlternates || b.totalAlternates - a.totalAlternates;
  });
  return list;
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
  // 'auto' means follow recommended plan (including all_swap if recommended);
  // otherwise stores the chosen sessionId to attend in own section
  const [selectedPlanByCluster, setSelectedPlanByCluster] = useState({});
  const [copiedPlan, setCopiedPlan] = useState(false);
  const modalBodyRef = useRef(null);

  const advice = useMemo(() => {
    if (!isOpen || !dataset || !date || !section) return null;
    try {
      return getClashAdvice(dataset, section, date, todayISO, targetSessionId);
    } catch {
      return null;
    }
  }, [isOpen, dataset, section, date, todayISO, targetSessionId]);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedPlanByCluster({});
    setCopiedPlan(false);
    if (modalBodyRef.current) {
      modalBodyRef.current.scrollTop = 0;
    }
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, date, targetSessionId, onClose]);

  if (!isOpen) return null;

  function buildPlanSummary() {
    if (!advice?.hasClash) return '';
    const lines = [`Your Simple Plan — ${advice.dow}, ${advice.date} (Section ${section})`, ''];
    for (const cluster of advice.clusters) {
      const rec = cluster.recommendation;
      const choice = selectedPlanByCluster[cluster.clusterIndex] || 'auto';
      const usingAllSwap =
        choice === 'auto' &&
        rec?.mode === 'all_swap' &&
        Array.isArray(rec?.crossSectionSwaps) &&
        rec.crossSectionSwaps.length > 0;

      lines.push(`Time Window (${cluster.timeFormatted}):`);
      if (usingAllSwap) {
        rec.crossSectionSwaps.forEach((swap, idx) => {
          const secLabel = (swap.sections || swap.alternate?.sections || []).join(', ');
          const dateStr = swap.dateLabel || `${swap.alternate?.dow || ''}, ${swap.alternate?.date || ''}`;
          const timeStr = swap.timeLabel || swap.alternate?.timeFormatted || '';
          const zLink = swap.zoomLink || swap.alternate?.zoomLink;
          lines.push(
            `  Step ${idx + 1} — Attend ${swap.session?.course || 'Class'} in Section ${secLabel}: ${dateStr} at ${timeStr} (Room ${swap.alternate?.room || 'TBD'})`
          );
          if (showZoomLinks && zLink) {
            lines.push(`    Zoom: ${zLink}`);
          }
        });
        lines.push('');
        continue;
      }

      const recId = rec?.attendSessionId;
      const keepId =
        (choice !== 'auto' ? choice : recId) || cluster.evaluatedSessions[0]?.session?.id;
      const kept =
        cluster.evaluatedSessions.find((e) => e.session.id === keepId) ||
        cluster.evaluatedSessions[0];
      const skipped = cluster.evaluatedSessions.filter((e) => e.session.id !== kept?.session?.id);

      if (kept) {
        lines.push(
          `  Step 1 — Attend now in Section ${section}: ${kept.session.course} (${kept.session.timeFormatted}, Room ${kept.session.room || 'TBD'})`
        );
        if (showZoomLinks && kept.session.zoomLink) {
          lines.push(`    Zoom: ${kept.session.zoomLink}`);
        }
      }
      skipped.forEach((sk, idx) => {
        const alt = sk.bestAlternate;
        if (alt && alt.free) {
          lines.push(
            `  Step ${idx + 2} — Skip ${sk.session.course} now -> Attend with Section ${alt.sections.join(', ')} on ${alt.dow}, ${alt.date} at ${alt.timeFormatted} (Free — No Clash)`
          );
          if (showZoomLinks && alt.zoomLink) {
            lines.push(`    Zoom: ${alt.zoomLink}`);
          }
        } else if (alt) {
          lines.push(
            `  Step ${idx + 2} — No completely free slot for ${sk.session.course} -> Closest option: Section ${alt.sections.join(', ')} on ${alt.dow}, ${alt.date} at ${alt.timeFormatted}`
          );
          if (showZoomLinks && alt.zoomLink) {
            lines.push(`    Zoom: ${alt.zoomLink}`);
          }
        } else {
          lines.push(`  Step ${idx + 2} — No alternate slots found for ${sk.session.course}`);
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

  const firstClusterCount = advice?.clusters?.[0]?.evaluatedSessions?.length || 2;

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
      <div className="modal-dialog" style={{ maxHeight: '90vh' }}>
        <div className="modal-header">
          <div>
            <h2 id="clash-modal-title" className="modal-title">
              See What to Attend
            </h2>
            {advice?.hasClash && (
              <p className="page-subtitle" style={{ marginTop: 2 }}>
                {advice.dow}, {advice.date} · Section {section} · {firstClusterCount} classes at the
                same time — pick which one to attend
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
            advice.clusters.map((cluster) => {
              const rec = cluster.recommendation;
              const ranked = rankEvaluatedOptions(cluster.evaluatedSessions, rec?.attendSessionId);
              const choice = selectedPlanByCluster[cluster.clusterIndex] || 'auto';
              const hasAllSwap =
                rec?.mode === 'all_swap' &&
                Array.isArray(rec?.crossSectionSwaps) &&
                rec.crossSectionSwaps.length > 0;
              const usingAllSwap = choice === 'auto' && hasAllSwap;

              const selectedKeepId =
                (choice !== 'auto' ? choice : rec?.attendSessionId) || ranked[0]?.session?.id;
              const activeKeep =
                ranked.find((item) => item.session.id === selectedKeepId) || ranked[0];
              const skippedItems = ranked.filter(
                (item) => item.session.id !== activeKeep?.session?.id
              );

              return (
                <section key={cluster.clusterIndex} className="clash-cluster">
                  {/* Hero Box: Your Simple Plan */}
                  <div
                    style={{
                      padding: 16,
                      borderRadius: 14,
                      background: 'var(--bg-secondary)',
                      border: `1.5px solid ${
                        rec?.hasClashFreeOption || usingAllSwap
                          ? 'var(--green-border)'
                          : 'var(--amber-border)'
                      }`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 12,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                      }}
                    >
                      <strong style={{ fontSize: 16 }}>
                        Your Simple Plan · {cluster.timeFormatted}
                      </strong>
                      <span
                        className={`badge ${
                          rec?.hasClashFreeOption ? 'badge-active' : 'badge-clash'
                        }`}
                      >
                        {rec?.hasClashFreeOption ? 'Clash-Free Plan' : 'Best Available'}
                      </span>
                    </div>

                    {usingAllSwap ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div className="alert-banner is-success" style={{ padding: '10px 12px' }}>
                          <span>
                            Good news! Attend both classes in other sections with zero clashes:
                          </span>
                        </div>
                        {rec.crossSectionSwaps.map((swap, idx) => {
                          const secList = swap.sections || swap.alternate?.sections || [];
                          const dateStr =
                            swap.dateLabel ||
                            `${swap.alternate?.dow || ''}, ${swap.alternate?.date || ''}`;
                          const timeStr = swap.timeLabel || swap.alternate?.timeFormatted || '';
                          const roomStr = swap.alternate?.room || 'TBD';
                          const zLink = swap.zoomLink || swap.alternate?.zoomLink;
                          return (
                            <div
                              key={`${swap.session?.id || idx}-hero-swap`}
                              style={{
                                padding: '12px 14px',
                                borderRadius: 12,
                                background: 'var(--bg-surface)',
                                border: '1px solid var(--border-hairline)',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                gap: 10,
                              }}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--green-text)' }}>
                                  STEP {idx + 1} — ATTEND IN SECTION {secList.join(', ')}
                                </span>
                                <span style={{ fontSize: 15, fontWeight: 600 }}>
                                  {swap.session?.course}
                                  {swap.session?.no ? ` (Session #${swap.session.no})` : ''}
                                </span>
                                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                                  {dateStr} at {timeStr} · Room {roomStr}
                                </span>
                              </div>
                              <ZoomButtons zoomLink={zLink} showZoomLinks={showZoomLinks} />
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {/* Step 1: Attend now in own section */}
                        {activeKeep && (
                          <div
                            style={{
                              padding: '12px 14px',
                              borderRadius: 12,
                              background: 'var(--bg-surface)',
                              border: '1px solid var(--green-border)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              gap: 10,
                            }}
                          >
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--green-text)' }}>
                                STEP 1 — ATTEND NOW (YOUR SECTION {section})
                              </span>
                              <span style={{ fontSize: 15, fontWeight: 600 }}>
                                {activeKeep.session.course}
                                {activeKeep.session.no ? ` (Session #${activeKeep.session.no})` : ''}
                              </span>
                              <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                                {activeKeep.session.timeFormatted} · Room{' '}
                                {activeKeep.session.room || 'TBD'}
                              </span>
                            </div>
                            <ZoomButtons
                              zoomLink={activeKeep.session.zoomLink}
                              showZoomLinks={showZoomLinks}
                            />
                          </div>
                        )}

                        {/* Step 2+: Skip now & attend later in another section */}
                        {skippedItems.map((sk, idx) => {
                          const alt = sk.bestAlternate;
                          return (
                            <div
                              key={`${sk.session.id}-step`}
                              style={{
                                padding: '12px 14px',
                                borderRadius: 12,
                                background: 'var(--bg-surface)',
                                border: `1px solid ${
                                  alt?.free ? 'var(--border-hairline)' : 'var(--amber-border)'
                                }`,
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                gap: 10,
                              }}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: '1 1 260px' }}>
                                <span
                                  style={{
                                    fontSize: 12,
                                    fontWeight: 700,
                                    color: alt?.free ? 'var(--accent)' : 'var(--amber-text)',
                                  }}
                                >
                                  STEP {idx + 2} — SKIP NOW &amp; ATTEND LATER
                                </span>
                                {alt?.free ? (
                                  <>
                                    <span style={{ fontSize: 14.5, fontWeight: 600 }}>
                                      Skip {sk.session.course} now → Attend with Section{' '}
                                      {alt.sections.join(', ')}
                                    </span>
                                    <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                                      {alt.dow}, {alt.date} at {alt.timeFormatted} · Room{' '}
                                      {alt.room || 'TBD'}
                                    </span>
                                  </>
                                ) : alt ? (
                                  <>
                                    <span style={{ fontSize: 14.5, fontWeight: 600 }}>
                                      No completely free slot for {sk.session.course}
                                    </span>
                                    <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                                      Closest option is Section {alt.sections.join(', ')} on{' '}
                                      {alt.dow}, {alt.date} at {alt.timeFormatted} (clashes with{' '}
                                      {alt.conflictsWith?.map((c) => c.course).join(', ') ||
                                        'another class'}
                                      ) · Room {alt.room || 'TBD'}
                                    </span>
                                  </>
                                ) : (
                                  <span style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
                                    No other section is offering {sk.session.course} right now.
                                  </span>
                                )}
                              </div>
                              {alt && (
                                <ZoomButtons
                                  zoomLink={alt.zoomLink}
                                  showZoomLinks={showZoomLinks}
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Simple Option Switcher */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      Or choose a different plan:
                    </div>
                    <div className="filter-bar">
                      {hasAllSwap && (
                        <button
                          type="button"
                          className={`filter-chip ${usingAllSwap ? 'is-active' : ''}`}
                          onClick={() =>
                            setSelectedPlanByCluster((prev) => ({
                              ...prev,
                              [cluster.clusterIndex]: 'auto',
                            }))
                          }
                        >
                          Best: Attend both in other sections
                        </button>
                      )}
                      {ranked.map((opt, idx) => {
                        const isSelected = !usingAllSwap && opt.session.id === activeKeep?.session?.id;
                        const isBest = !hasAllSwap && idx === 0;
                        return (
                          <button
                            key={opt.session.id}
                            type="button"
                            className={`filter-chip ${isSelected ? 'is-active' : ''}`}
                            onClick={() =>
                              setSelectedPlanByCluster((prev) => ({
                                ...prev,
                                [cluster.clusterIndex]: opt.session.id,
                              }))
                            }
                          >
                            Option {idx + 1}
                            {isBest ? ' (Best)' : ''}: Attend {opt.session.course} now
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Other times you can attend skipped courses */}
                  {!usingAllSwap && skippedItems.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {skippedItems.map((sk) => (
                        <div
                          key={sk.session.id}
                          style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                        >
                          <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                            Other times you can attend {sk.session.course}
                            {sk.session.no ? ` (Session #${sk.session.no})` : ''}
                          </div>
                          {sk.allAlternates.length === 0 ? (
                            <div className="clash-alt-row">
                              <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                                No other section is offering this session right now.
                              </span>
                            </div>
                          ) : (
                            sk.allAlternates.slice(0, 5).map((alt, idx) => (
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
                                      {alt.dow}, {alt.date} · {alt.timeFormatted}
                                    </span>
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
