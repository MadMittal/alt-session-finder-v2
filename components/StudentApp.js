'use client';

import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { SECTIONS, addDaysISO, getTodayIST } from '../lib/config.js';
import { queryTimetable, queryUpcomingClashDays } from '../lib/query.js';
import SessionCard from './SessionCard';
import ClashResolverModal from './ClashResolverModal';
import AlternatesView from './AlternatesView';
import SubjectBrowser from './SubjectBrowser';

const RANGE_OPTIONS = [
  { key: 'past', label: 'Past Dates', days: 'past' },
  { key: '2d', label: 'Today & Tomorrow', days: 1 },
  { key: '7d', label: 'Next 7 Days', days: 6 },
  { key: '15d', label: 'Next 15 Days', days: 14 },
  { key: 'all', label: 'All', days: null },
];

class TabErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred while rendering this view.',
    };
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="empty-state">
          <div className="alert-banner is-error" style={{ maxWidth: 520, margin: '0 auto 12px' }}>
            <span>{this.state.message}</span>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              if (this.props.onReset) this.props.onReset();
            }}
          >
            Reset View
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function StudentApp({ initialData, initialError = null }) {
  const [bootstrap, setBootstrap] = useState(initialData);
  const [error, setError] = useState(initialError);
  const [refreshing, setRefreshing] = useState(false);

  const [section, setSection] = useState('A');
  const [activeTab, setActiveTab] = useState('schedule');
  const [rangeKey, setRangeKey] = useState('7d');
  const [selectedDate, setSelectedDate] = useState('');
  const [onlyClashes, setOnlyClashes] = useState(false);

  const [altSessionId, setAltSessionId] = useState('');
  const [clashModal, setClashModal] = useState({
    isOpen: false,
    date: null,
    targetSessionId: null,
  });

  // Restore persisted section from localStorage
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('mu_user_section');
      if (saved && SECTIONS.includes(saved)) {
        setSection(saved);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  function handleSelectSection(sec) {
    setSection(sec);
    try {
      window.localStorage.setItem('mu_user_section', sec);
    } catch {
      // Ignore storage access errors
    }
  }

  const fetchBootstrap = useCallback(async (forceRefresh = false) => {
    setRefreshing(true);
    try {
      const url = forceRefresh ? '/api/bootstrap?refresh=1' : '/api/bootstrap';
      const res = await fetch(url, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to load timetable data.');
      }
      setBootstrap(data);
      setError(null);
    } catch (err) {
      setError(err?.message || 'Failed to refresh timetable.');
    } finally {
      setRefreshing(false);
    }
  }, []);

  const lastStatusRef = useRef({
    version: null,
    generatedAt: initialData?.dataset?.meta?.generatedAt || null,
  });

  // Poll lightweight /api/status every 3 minutes; only fetch full /api/bootstrap if cache changed
  useEffect(() => {
    const id = setInterval(async () => {
      try {
        const res = await fetch('/api/status', { cache: 'no-store' });
        if (!res.ok) return;
        const status = await res.json();
        const cache = status?.cache;
        if (!cache) return;

        const prev = lastStatusRef.current;
        const versionChanged =
          prev.version !== null && cache.version !== undefined && cache.version !== prev.version;
        const generatedChanged =
          cache.generatedAt && prev.generatedAt && cache.generatedAt !== prev.generatedAt;

        lastStatusRef.current = {
          version: cache.version ?? prev.version,
          generatedAt: cache.generatedAt || prev.generatedAt,
        };

        const needsRefresh =
          versionChanged || generatedChanged || cache.fresh === false || cache.cached === false;

        if (needsRefresh) {
          fetchBootstrap(false);
        }
      } catch {
        // Ignore transient status poll errors
      }
    }, 180000);
    return () => clearInterval(id);
  }, [fetchBootstrap]);

  const term = bootstrap?.term;
  const settings = bootstrap?.settings || {
    show_quizzes: false,
    show_tests: false,
    show_edterm: false,
    show_zoom_links: true,
  };
  const dataset = bootstrap?.dataset;
  const showZoomLinks = settings.show_zoom_links !== false;
  const todayISO = useMemo(() => getTodayIST(), []);

  const { fromISO, toISO } = useMemo(() => {
    if (rangeKey === 'custom' && selectedDate) {
      return { fromISO: selectedDate, toISO: selectedDate };
    }
    const opt = RANGE_OPTIONS.find((r) => r.key === rangeKey) || RANGE_OPTIONS[2];
    if (opt.days === 'past') {
      return { fromISO: '2000-01-01', toISO: addDaysISO(todayISO, -1) };
    }
    if (opt.days === null) {
      return { fromISO: todayISO, toISO: '2099-12-31' };
    }
    return { fromISO: todayISO, toISO: addDaysISO(todayISO, opt.days) };
  }, [rangeKey, selectedDate, todayISO]);

  const scheduleDays = useMemo(() => {
    if (!dataset?.sessions) return [];
    try {
      const rawDays = queryTimetable(dataset, section, fromISO, toISO);
      const days = rangeKey === 'past' ? [...rawDays].reverse() : rawDays;
      if (!onlyClashes) return days;
      return days
        .map((d) => ({
          ...d,
          sessions: d.sessions.filter((s) => s.isClashing),
        }))
        .filter((d) => d.sessions.length > 0);
    } catch {
      return [];
    }
  }, [dataset, section, fromISO, toISO, onlyClashes, rangeKey]);

  const upcomingClashDays = useMemo(() => {
    if (!dataset?.sessions) return [];
    try {
      return queryUpcomingClashDays(dataset, section, todayISO);
    } catch {
      return [];
    }
  }, [dataset, section, todayISO]);

  function handleResolveClash(session) {
    setClashModal({
      isOpen: true,
      date: session.date,
      targetSessionId: session.id,
    });
  }

  function handleFindAlternates(session) {
    setAltSessionId(session.id);
    setActiveTab('alternates');
  }

  return (
    <div className="app-shell">
      <header className="top-nav">
        <div className="top-nav-inner">
          <div className="top-nav-brand">
            <img
              src="/masters-union-logo.gif"
              alt="Masters' Union University"
              className="brand-logo-img"
            />
            <span className="brand-divider" aria-hidden="true" />
            <span className="top-nav-title">Alt Session Finder</span>
            {term?.name && (
              <span className="badge badge-neutral" title="Active academic term">
                {term.name}
              </span>
            )}
          </div>

          <nav className="top-nav-actions" aria-label="Primary">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => fetchBootstrap(true)}
              disabled={refreshing}
            >
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
            <Link href="/admin" className="top-nav-link">
              Admin
            </Link>
          </nav>
        </div>
      </header>

      <main className="main-content">
        <div className="container" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="page-header">
            <div>
              <h1 className="page-title">Timetable &amp; Clash Resolver</h1>
              <p className="page-subtitle">
                Section {section} · {dataset?.sessions?.length || 0} sessions loaded
                {bootstrap?.zoomStatus?.enabled
                  ? ` · ${bootstrap.zoomStatus.matchedCount || 0} Zoom links joined`
                  : ''}
              </p>
            </div>

            <div className="segmented-control" role="tablist" aria-label="Views">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'schedule'}
                className={`segmented-tab ${activeTab === 'schedule' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('schedule')}
              >
                Schedule
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'alternates'}
                className={`segmented-tab ${activeTab === 'alternates' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('alternates')}
              >
                Alternates
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'browser'}
                className={`segmented-tab ${activeTab === 'browser' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('browser')}
              >
                Subject Browser
              </button>
            </div>
          </div>

          {error && (
            <div className="alert-banner is-error">
              <span>{error}</span>
            </div>
          )}

          {bootstrap?.dbError && (
            <div className="alert-banner is-warning">
              <span>Using fallback configuration ({bootstrap.dbError})</span>
            </div>
          )}

          <div className="controls-bar">
            <div className="section-pills" role="group" aria-label="Select section">
              {SECTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  className={`section-pill ${section === sec ? 'is-active' : ''}`}
                  onClick={() => handleSelectSection(sec)}
                >
                  Sec {sec}
                </button>
              ))}
            </div>

            {activeTab === 'schedule' && (
              <div className="filter-bar">
                {RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    className={`filter-chip ${rangeKey === opt.key ? 'is-active' : ''}`}
                    onClick={() => setRangeKey(opt.key)}
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  className={`filter-chip ${onlyClashes ? 'is-active' : ''}`}
                  onClick={() => setOnlyClashes((v) => !v)}
                >
                  Only Clashes
                </button>
                <label
                  className={`filter-chip ${rangeKey === 'custom' ? 'is-active' : ''}`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
                  title="Jump to any past or future date"
                >
                  <input
                    type="date"
                    aria-label="Pick a specific date"
                    value={rangeKey === 'custom' ? selectedDate : ''}
                    min={dataset?.meta?.minDate || undefined}
                    max={dataset?.meta?.maxDate || undefined}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val) {
                        setSelectedDate(val);
                        setRangeKey('custom');
                      } else {
                        setSelectedDate('');
                        setRangeKey('7d');
                      }
                    }}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'inherit',
                      font: 'inherit',
                      padding: 0,
                      outline: 'none',
                      cursor: 'pointer',
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          {activeTab === 'schedule' && upcomingClashDays.length > 0 && (
            <div className="alert-banner is-warning" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <span>
                <strong>
                  {upcomingClashDays.length}{' '}
                  {upcomingClashDays.length === 1 ? 'day' : 'days'} with clashes
                </strong>{' '}
                for Section {section}:{' '}
                {upcomingClashDays
                  .slice(0, 3)
                  .map((d) => `${d.dow} ${d.date}`)
                  .join(', ')}
                {upcomingClashDays.length > 3 ? '…' : ''}
              </span>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  setClashModal({
                    isOpen: true,
                    date: upcomingClashDays[0].date,
                    targetSessionId: null,
                  })
                }
              >
                See What to Attend
              </button>
            </div>
          )}

          <TabErrorBoundary resetKey={activeTab} onReset={() => setActiveTab('schedule')}>
            {!dataset ? (
              <div className="empty-state">
                <div className="empty-state-title">Timetable unavailable</div>
                <p className="empty-state-desc">
                  Could not load sessions. Click Refresh above to try again.
                </p>
              </div>
            ) : activeTab === 'schedule' ? (
            scheduleDays.length === 0 ? (
              <div className="empty-state">
                <div className="empty-state-title">
                  {onlyClashes ? 'No clashes in this range' : 'No scheduled sessions'}
                </div>
                <p className="empty-state-desc">
                  {onlyClashes
                    ? `Section ${section} has no overlapping sessions for the selected date range.`
                    : `No active sessions found for Section ${section} in this date range.`}
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                {scheduleDays.map((day) => (
                  <section key={day.date} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
                          {day.dow}, {day.date}
                        </h2>
                        {day.week && <span className="badge badge-neutral">Week {day.week}</span>}
                        {day.date < todayISO && <span className="badge badge-neutral">Past</span>}
                        {day.hasClash && (
                          <span className="badge badge-clash">
                            {day.clashClustersCount}{' '}
                            {day.clashClustersCount === 1 ? 'Clash' : 'Clashes'}
                          </span>
                        )}
                      </div>
                      {day.hasClash && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() =>
                            setClashModal({
                              isOpen: true,
                              date: day.date,
                              targetSessionId: null,
                            })
                          }
                        >
                          See What to Attend
                        </button>
                      )}
                    </div>

                    <div className="session-grid">
                      {day.sessions.map((s) => (
                        <SessionCard
                          key={s.id}
                          session={s}
                          showZoomLinks={showZoomLinks}
                          onResolveClash={handleResolveClash}
                          onFindAlternates={handleFindAlternates}
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )
          ) : activeTab === 'alternates' ? (
            <AlternatesView
              dataset={dataset}
              section={section}
              selectedSessionId={altSessionId}
              onSelectSessionId={setAltSessionId}
              showZoomLinks={showZoomLinks}
              todayISO={todayISO}
            />
            ) : (
              <SubjectBrowser
                dataset={dataset}
                section={section}
                showZoomLinks={showZoomLinks}
                todayISO={todayISO}
              />
            )}
          </TabErrorBoundary>
        </div>
      </main>

      <ClashResolverModal
        isOpen={clashModal.isOpen}
        onClose={() => setClashModal({ isOpen: false, date: null, targetSessionId: null })}
        dataset={dataset}
        section={section}
        date={clashModal.date}
        targetSessionId={clashModal.targetSessionId}
        showZoomLinks={showZoomLinks}
        todayISO={todayISO}
      />
    </div>
  );
}
