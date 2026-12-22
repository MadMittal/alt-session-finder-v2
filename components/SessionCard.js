'use client';

import ZoomButtons from './ZoomButtons';

function getCategoryBadge(session) {
  const cat = session.category || session.type;
  if (cat === 'Quiz') return <span className="badge badge-quiz">Quiz</span>;
  if (cat === 'Test') return <span className="badge badge-test">Test</span>;
  if (cat === 'EdTerm' || cat === 'EndTerm') return <span className="badge badge-edterm">EdTerm</span>;
  if (session.type === 'ODC') return <span className="badge badge-neutral">ODC</span>;
  return null;
}

export default function SessionCard({
  session,
  showZoomLinks,
  onResolveClash,
  onFindAlternates,
}) {
  const isCancelled = session.status === 'Cancelled';
  const cardClasses = [
    'session-card',
    session.isClashing ? 'is-clash' : '',
    isCancelled ? 'is-cancelled' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const canFindAlternates = session.type === 'Course' && Boolean(session.no) && !isCancelled;

  return (
    <article className={cardClasses}>
      <div className="session-card-header">
        <span className="session-time">{session.timeFormatted}</span>
        <div className="session-badges">
          {session.no ? (
            <span className="session-num-pill">Session #{session.no}</span>
          ) : null}
          {session.isClashing ? (
            <span className="badge badge-clash">Clash</span>
          ) : isCancelled ? (
            <span className="badge badge-cancelled">Cancelled</span>
          ) : (
            <span className="badge badge-active">Active</span>
          )}
          {getCategoryBadge(session)}
          {showZoomLinks && session.zoomLink && (
            <span className="badge badge-zoom">Zoom</span>
          )}
        </div>
      </div>

      <h3 className="session-course">{session.course}</h3>

      <div className="session-meta">
        <span className="session-meta-item">Room: {session.room || 'TBD'}</span>
        <span className="session-meta-item">Sec {session.section}</span>
        {session.master && (
          <span className="session-meta-item">{session.master}</span>
        )}
      </div>

      {session.isClashing && session.clashesWithCourses?.length > 0 && (
        <div className="alert-banner is-warning" style={{ padding: '8px 10px', fontSize: '12px' }}>
          <span>Overlaps with: {session.clashesWithCourses.join(', ')}</span>
        </div>
      )}

      <div className="session-footer">
        <ZoomButtons zoomLink={session.zoomLink} showZoomLinks={showZoomLinks} />
        <div className="session-actions">
          {session.isClashing && onResolveClash && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onResolveClash(session)}
            >
              See What to Attend
            </button>
          )}
          {!session.isClashing && canFindAlternates && onFindAlternates && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onFindAlternates(session)}
            >
              Find Alternates
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
