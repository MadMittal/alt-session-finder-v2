'use client';

import { useEffect, useMemo, useState } from 'react';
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
  const [selectedKeepByCluster, setSelectedKeepByCluster] = useState({});
  const [copiedPlan, setCopiedPlan] = useState(false);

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
    setSelectedKeepByCluster({});
    setCopiedPlan(false);
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, date, targetSessionId, onClose]);

  if (!isOpen) return null;

  function buildPlanSummary() {
    if (!advice?.hasClash) return '';
    const lines = [`Clash Plan — ${advice.dow}, ${advice.date} (Section ${section})`, ''];
    for (const cluster of advice.clusters) {
      const rec = cluster.recommendation;
      const manualKeepId = selectedKeepByCluster[cluster.clusterIndex];

      lines.push(`Cluster (${cluster.timeFormatted}):`);
      if (!manualKeepId && rec?.mode === 'all_swap' && Array.isArray(rec?.crossSectionSwaps) && rec.crossSectionSwaps.length > 0) {
        lines.push(`  PLAN: ${rec.badgeText || 'Both in Other Sections'}`);
        for (const swap of rec.crossSectionSwaps) {
          const secLabel = (swap.sections || swap.alternate?.sections || []).join('/');
          const dateStr = swap.dateLabel || `${swap.alternate?.dow || ''}, ${swap.alternate?.date || ''}`;
          const timeStr = swap.timeLabel || swap.alternate?.timeFormatted || '';
          const zLink = swap.zoomLink || swap.alternate?.zoomLink;
          lines.push(`  SWAP: ${swap.session?.course || 'Class'} -> ${dateStr} ${timeStr} w/ Sec ${secLabel}`);
          if (showZoomLinks && zLink) {
            lines.push(`    Alt Zoom: ${zLink}`);
          }
        }
        lines.push('');
        continue;
      }

      const recId = rec?.attendSessionId;
      const keepId = manualKeepId || recId || cluster.evaluatedSessions[0]?.session?.id;
      const kept = cluster.evaluatedSessions.find((e) => e.session.id === keepId) || cluster.evaluatedSessions[0];
      const skipped = cluster.evaluatedSessions.filter((e) => e.session.id !== kept?.session?.id);

      if (kept) {
        lines.push(`  KEEP: ${kept.session.course} (${kept.session.timeFormatted}, Room ${kept.session.room || 'TBD'})`);
        if (showZoomLinks && kept.session.zoomLink) {
          lines.push(`    Zoom: ${kept.session.zoomLink}`);
        }
      }
      for (const sk of skipped) {
        const alt = sk.bestAlternate;
        if (alt) {
          lines.push(
            `  SWAP: ${sk.session.course} -> ${alt.date} (${alt.dow}) ${alt.timeFormatted} w/ Sec ${alt.sections.join('/')} [${alt.free ? 'Clash-Free' : 'Overlaps'}]`
          );
          if (showZoomLinks && alt.zoomLink) {
            lines.push(`    Alt Zoom: ${alt.zoomLink}`);
          }
        } else {
          lines.push(`  SKIP: ${sk.session.course} (No alternate slots found)`);
        }
      }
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
              Clash Resolver
            </h2>
            {advice?.hasClash && (
              <p className="page-subtitle" style={{ marginTop: 2 }}>
                {advice.dow}, {advice.date} · Section {section} · {advice.clusters.length}{' '}
                {advice.clusters.length === 1 ? 'clash cluster' : 'clash clusters'}
              </p>
            )}
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close modal">
            ×
          </button>
        </div>

        <div className="modal-body">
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
              const selectedKeepId =
                selectedKeepByCluster[cluster.clusterIndex] ||
                rec?.attendSessionId ||
                ranked[0]?.session?.id;
              const activeKeep =
                ranked.find((item) => item.session.id === selectedKeepId) || ranked[0];
              const skippedItems = ranked.filter(
                (item) => item.session.id !== activeKeep?.session?.id
              );

              return (
                <section key={cluster.clusterIndex} className="clash-cluster">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                  >
                    <strong style={{ fontSize: 15 }}>
                      Overlap Window · {cluster.timeFormatted}
                    </strong>
                    <span
                      className={`badge ${
                        rec?.hasClashFreeOption ? 'badge-active' : 'badge-clash'
                      }`}
                    >
                      {rec?.badgeText || 'Review Options'}
                    </span>
                  </div>

                  {rec?.reason && (
                    <div
                      className={`alert-banner ${
                        rec.hasClashFreeOption ? 'is-success' : 'is-warning'
                      }`}
                    >
                      <span>{rec.reason}</span>
                    </div>
                  )}

                  {rec?.mode === 'all_swap' &&
                    Array.isArray(rec?.crossSectionSwaps) &&
                    rec.crossSectionSwaps.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            color: 'var(--text-secondary)',
                            textTransform: 'uppercase',
                            letterSpacing: '0.04em',
                          }}
                        >
                          Recommended Cross-Section Plan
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
                              key={`${swap.session?.id || idx}-swap`}
                              className="clash-alt-row"
                              style={{
                                borderColor: 'var(--green-border)',
                                background: 'var(--bg-surface)',
                              }}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8,
                                    flexWrap: 'wrap',
                                  }}
                                >
                                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>
                                    {swap.session?.course}
                                    {swap.session?.no ? ` (#${swap.session.no})` : ''}
                                  </span>
                                  <span className="badge badge-active">Sec {secList.join(', ')}</span>
                                </div>
                                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                                  {dateStr} · {timeStr} · Room {roomStr}
                                </span>
                              </div>
                              <ZoomButtons zoomLink={zLink} showZoomLinks={showZoomLinks} />
                            </div>
                          );
                        })}
                      </div>
                    )}

                  <div className="clash-plan-list">
                    {ranked.map((opt) => {
                      const isSelected = opt.session.id === activeKeep?.session?.id;
                      const isRecommended = opt.session.id === rec?.attendSessionId;
                      return (
                        <div
                          key={opt.session.id}
                          role="button"
                          tabIndex={0}
                          className={`clash-plan-card ${isSelected ? 'is-selected' : ''}`}
                          onClick={() =>
                            setSelectedKeepByCluster((prev) => ({
                              ...prev,
                              [cluster.clusterIndex]: opt.session.id,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedKeepByCluster((prev) => ({
                                ...prev,
                                [cluster.clusterIndex]: opt.session.id,
                              }));
                            }
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'flex-start',
                              gap: 12,
                              flexWrap: 'wrap',
                            }}
                          >
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 600 }}>
                                  Keep: {opt.session.course}
                                </span>
                                {isRecommended && (
                                  <span
                                    className={`badge ${
                                      rec?.hasClashFreeOption ? 'badge-active' : 'badge-clash'
                                    }`}
                                  >
                                    {rec?.hasClashFreeOption ? 'Recommended' : 'Best Available'}
                                  </span>
                                )}
                                {opt.session.category && (
                                  <span className="badge badge-quiz">{opt.session.category}</span>
                                )}
                              </div>
                              <div className="session-meta" style={{ marginTop: 4 }}>
                                <span>{opt.session.timeFormatted}</span>
                                <span>Room: {opt.session.room || 'TBD'}</span>
                                {opt.session.no ? <span>Session #{opt.session.no}</span> : null}
                              </div>
                            </div>
                            <div onClick={(e) => e.stopPropagation()}>
                              <ZoomButtons
                                zoomLink={opt.session.zoomLink}
                                showZoomLinks={showZoomLinks}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {skippedItems.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Alternate Slots for Skipped Sessions
                      </div>
                      {skippedItems.map((sk) => (
                        <div
                          key={sk.session.id}
                          style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                        >
                          <div style={{ fontSize: 13, fontWeight: 600 }}>
                            {sk.session.course}
                            {sk.session.no ? ` (Session #${sk.session.no})` : ''} —{' '}
                            {sk.allAlternates.length} alternate{' '}
                            {sk.allAlternates.length === 1 ? 'slot' : 'slots'}
                          </div>
                          {sk.allAlternates.length === 0 ? (
                            <div className="clash-alt-row">
                              <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                                No alternate slots available in other sections.
                              </span>
                            </div>
                          ) : (
                            sk.allAlternates.slice(0, 5).map((alt, idx) => (
                              <div
                                key={`${alt.groupId || alt.date}-${idx}`}
                                className="clash-alt-row"
                              >
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                    <span style={{ fontWeight: 600, fontSize: 13 }}>
                                      {alt.dow}, {alt.date} · {alt.timeFormatted}
                                    </span>
                                    <span
                                      className={`badge ${
                                        alt.free ? 'badge-active' : 'badge-clash'
                                      }`}
                                    >
                                      {alt.free ? 'Clash-Free' : 'Overlaps'}
                                    </span>
                                  </div>
                                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                                    Sec {alt.sections.join(', ')} · Room {alt.room || 'TBD'}
                                    {!alt.free && alt.conflictsWith?.length
                                      ? ` · Conflicts with ${alt.conflictsWith
                                          .map((c) => c.course)
                                          .join(', ')}`
                                      : ''}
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
