'use client';

import { useEffect, useMemo, useState } from 'react';
import { queryAlternates } from '../lib/query.js';
import ZoomButtons from './ZoomButtons';

export default function AlternatesView({
  dataset,
  section,
  selectedSessionId,
  onSelectSessionId,
  showZoomLinks,
  todayISO,
}) {
  const [showPast, setShowPast] = useState(false);

  // Auto-include past dates when jumped to a past session
  useEffect(() => {
    if (!selectedSessionId || !dataset?.sessions) return;
    const s = dataset.sessions.find((x) => x.id === selectedSessionId);
    if (s && todayISO && s.date < todayISO) {
      setShowPast(true);
    }
  }, [selectedSessionId, dataset, todayISO]);

  const selectableSessions = useMemo(() => {
    if (!dataset?.sessions) return [];
    return dataset.sessions
      .filter(
        (s) =>
          s.status === 'Active' &&
          s.type === 'Course' &&
          s.no &&
          (s.section === section || s.section === 'ALL') &&
          (showPast || s.date >= todayISO)
      )
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
  }, [dataset, section, showPast, todayISO]);

  const activeId =
    selectedSessionId && selectableSessions.some((s) => s.id === selectedSessionId)
      ? selectedSessionId
      : selectableSessions[0]?.id || '';

  const result = useMemo(() => {
    if (!dataset || !activeId) return null;
    try {
      return queryAlternates(dataset, section, activeId, { showPast, todayISO });
    } catch {
      return null;
    }
  }, [dataset, section, activeId, showPast, todayISO]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="admin-card" style={{ padding: 18 }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 14,
            alignItems: 'flex-end',
            justifyContent: 'space-between',
          }}
        >
          <div className="form-field" style={{ flex: '1 1 320px' }}>
            <label htmlFor="alt-session-select" className="form-label">
              Select a Section {section} session to swap
            </label>
            <select
              id="alt-session-select"
              className="form-select"
              value={activeId}
              onChange={(e) => onSelectSessionId(e.target.value)}
            >
              {selectableSessions.length === 0 ? (
                <option value="">No upcoming Course sessions for Section {section}</option>
              ) : (
                selectableSessions.map((s) => {
                  const timeLabel = s.time || s.timeFormatted || '';
                  return (
                    <option key={s.id} value={s.id}>
                      {s.date} ({s.dow}){timeLabel ? ` · ${timeLabel}` : ''} — {s.course} #{s.no}
                    </option>
                  );
                })
              )}
            </select>
          </div>

          <button
            type="button"
            className={`filter-chip ${showPast ? 'is-active' : ''}`}
            onClick={() => setShowPast((v) => !v)}
          >
            {showPast ? 'Showing Past Dates' : 'Include Past Dates'}
          </button>
        </div>
      </div>

      {!result ? (
        <div className="empty-state">
          <div className="empty-state-title">No session selected</div>
          <p className="empty-state-desc">
            Choose a course session above or click &ldquo;Find Alternates&rdquo; on any card in your Schedule.
          </p>
        </div>
      ) : result.rows.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-title">No alternate slots found</div>
          <p className="empty-state-desc">{result.message}</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="alert-banner is-info">
            <span>
              Showing <strong>{result.rows.length}</strong> alternate{' '}
              {result.rows.length === 1 ? 'slot' : 'slots'} for{' '}
              <strong>
                {result.skipped.course} (Session #{result.skipped.no})
              </strong>
              . Zoom links are open across all sections.
            </span>
          </div>

          <div className="session-grid">
            {result.rows.map((row, idx) => (
              <article
                key={`${row.groupId || row.date}-${idx}`}
                className={`session-card ${!row.free ? 'is-clash' : ''}`}
              >
                <div className="session-card-header">
                  <span className="session-time">
                    {row.dow}, {row.date} · {row.timeFormatted}
                  </span>
                  <div className="session-badges">
                    <span className={`badge ${row.free ? 'badge-active' : 'badge-clash'}`}>
                      {row.free ? 'Clash-Free' : 'Overlaps'}
                    </span>
                    {row.sameDay && <span className="badge badge-neutral">Same Day</span>}
                    {showZoomLinks && row.zoomLink && (
                      <span className="badge badge-zoom">Zoom</span>
                    )}
                  </div>
                </div>

                <h3 className="session-course">
                  {row.course} · Session #{row.no}
                </h3>

                <div className="session-meta">
                  <span>Sections: {row.sections.join(', ')}</span>
                  <span>Room: {row.room || 'TBD'}</span>
                </div>

                {!row.free && row.conflictsWith?.length > 0 && (
                  <div className="alert-banner is-warning" style={{ padding: '8px 10px', fontSize: 12 }}>
                    <span>
                      Conflicts with:{' '}
                      {row.conflictsWith.map((c) => `${c.course} (${c.timeFormatted})`).join(', ')}
                    </span>
                  </div>
                )}

                <div className="session-footer">
                  <ZoomButtons zoomLink={row.zoomLink} showZoomLinks={showZoomLinks} />
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
