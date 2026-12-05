'use client';

import { useMemo, useState } from 'react';
import { querySubjectSessions } from '../lib/query.js';
import ZoomButtons from './ZoomButtons';

export default function SubjectBrowser({ dataset, section, showZoomLinks, todayISO }) {
  const courses = useMemo(() => {
    if (dataset?.courses?.length) {
      return dataset.courses
        .map((c) => (typeof c === 'string' ? c : c?.name))
        .filter(Boolean);
    }
    const set = new Set((dataset?.sessions || []).map((s) => s.course).filter(Boolean));
    return Array.from(set).sort();
  }, [dataset]);

  const [selectedCourse, setSelectedCourse] = useState(courses[0] || '');
  const activeCourse = courses.includes(selectedCourse) ? selectedCourse : courses[0] || '';

  const availableSessionNos = useMemo(() => {
    if (!dataset?.sessions || !activeCourse) return [];
    const nos = new Set();
    for (const s of dataset.sessions) {
      if (s.course === activeCourse && s.status === 'Active' && s.no) {
        nos.add(s.no);
      }
    }
    return Array.from(nos).sort((a, b) => a - b);
  }, [dataset, activeCourse]);

  const [selectedNo, setSelectedNo] = useState('');
  const activeNo =
    selectedNo && availableSessionNos.includes(Number(selectedNo))
      ? Number(selectedNo)
      : availableSessionNos[0] || '';

  const rows = useMemo(() => {
    if (!dataset || !activeCourse || !activeNo) return [];
    try {
      return querySubjectSessions(dataset, activeCourse, activeNo, section, todayISO);
    } catch {
      return [];
    }
  }, [dataset, activeCourse, activeNo, section, todayISO]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="admin-card" style={{ padding: 18 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          <div className="form-field" style={{ flex: '2 1 280px' }}>
            <label htmlFor="browser-course" className="form-label">
              Course / Subject
            </label>
            <select
              id="browser-course"
              className="form-select"
              value={activeCourse}
              onChange={(e) => {
                setSelectedCourse(e.target.value);
                setSelectedNo('');
              }}
            >
              {courses.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field" style={{ flex: '1 1 160px' }}>
            <label htmlFor="browser-session-no" className="form-label">
              Session Number
            </label>
            <select
              id="browser-session-no"
              className="form-select"
              value={activeNo}
              onChange={(e) => setSelectedNo(e.target.value)}
            >
              {availableSessionNos.length === 0 ? (
                <option value="">No numbered sessions</option>
              ) : (
                availableSessionNos.map((n) => (
                  <option key={n} value={n}>
                    Session #{n}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-title">No offerings found</div>
          <p className="empty-state-desc">
            Select a course and session number to view all section timings and Zoom links.
          </p>
        </div>
      ) : (
        <div className="session-grid">
          {rows.map((row, idx) => (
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
                    {row.free ? `Free for Sec ${section}` : `Clashes w/ Sec ${section}`}
                  </span>
                  {row.isPast && <span className="badge badge-neutral">Past</span>}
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
                    Overlaps Sec {section}:{' '}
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
      )}
    </div>
  );
}
