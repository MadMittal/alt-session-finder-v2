'use client';

import { useCallback, useEffect, useState } from 'react';

export default function CourseMasterMappingPanel({ term, refreshSignal }) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [courses, setCourses] = useState([]);
  const [masters, setMasters] = useState([]);
  const [selectionMap, setSelectionMap] = useState({});
  const [titleMap, setTitleMap] = useState({});
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const loadMappings = useCallback(async () => {
    if (!term?.id) {
      setCourses([]);
      setMasters([]);
      setSelectionMap({});
      setDirty(false);
      setFeedback('');
      setError('');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/mappings?termId=${encodeURIComponent(term.id)}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to load mappings.');

      setCourses(data.courses || []);
      setMasters(data.masters || []);
      const nextTitles = {};
      for (const master of data.masters || []) {
        nextTitles[master.id] = master.title !== undefined && master.title !== null ? master.title : 'Prof.';
      }
      setTitleMap(nextTitles);
      const nextMap = {};
      for (const m of data.mappings || []) {
        if (m.master_id) {
          nextMap[m.master_id] = m.course_id || '';
        }
      }
      setSelectionMap(nextMap);
      setDirty(false);
    } catch (err) {
      setError(err?.message || 'Failed to load mappings.');
    } finally {
      setLoading(false);
    }
  }, [term?.id]);

  useEffect(() => {
    loadMappings();
  }, [loadMappings, refreshSignal]);

  function handleChange(masterId, courseId) {
    setSelectionMap((prev) => ({ ...prev, [masterId]: courseId }));
    setDirty(true);
    setFeedback('');
  }

  function handleTitleChange(masterId, title) {
    setTitleMap((prev) => ({ ...prev, [masterId]: title }));
    setDirty(true);
    setFeedback('');
  }

  async function handleSave() {
    if (!term?.id) return;
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      const mappings = masters.map((m) => ({
        master_id: m.id,
        course_id: selectionMap[m.id] || null,
      }));
      const masterTitles = masters.map((m) => ({
        master_id: m.id,
        title: titleMap[m.id] !== undefined ? titleMap[m.id] : 'Prof.',
      }));
      const res = await fetch('/api/admin/mappings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ termId: term.id, mappings, masterTitles }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to save mappings.');
      setDirty(false);
      setFeedback(
        `Saved ${data.savedCount} mapping(s)` +
          (data.removedCount ? ` and cleared ${data.removedCount} unassigned.` : '.')
      );
    } catch (err) {
      setError(err?.message || 'Failed to save mappings.');
    } finally {
      setSaving(false);
    }
  }

  const mappedCount = masters.filter((m) => Boolean(selectionMap[m.id])).length;

  return (
    <div className="admin-card">
      <div className="admin-card-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>Course–Master Mapping</h2>
            {term?.id && masters.length > 0 && (
              <span className="badge badge-neutral">
                {mappedCount} / {masters.length} masters mapped
              </span>
            )}
          </div>
          <p className="page-subtitle">
            Assign each faculty master in <strong>{term?.name || 'selected term'}</strong> to their
            course. Multiple masters can be mapped to the same course.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={saving || !dirty || masters.length === 0}
          onClick={handleSave}
        >
          {saving ? 'Saving…' : 'Save Mappings'}
        </button>
      </div>

      {error && (
        <div className="alert-banner is-error" style={{ marginBottom: 14 }}>
          <span>{error}</span>
        </div>
      )}
      {feedback && (
        <div className="alert-banner is-success" style={{ marginBottom: 14 }}>
          <span>{feedback}</span>
        </div>
      )}

      {loading ? (
        <div className="skeleton" style={{ height: 140 }} />
      ) : !term?.id ? (
        <div className="empty-state">
          <div className="empty-state-title">No term selected</div>
          <p className="empty-state-desc">Select or create a term first.</p>
        </div>
      ) : masters.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-title">No masters imported for {term.name}</div>
          <p className="empty-state-desc">
            Import a Masters CSV and Courses CSV first, then map each master to their course here.
          </p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table mapping-table">
            <thead>
              <tr>
                <th style={{ width: 110 }}>Title</th>
                <th>Master</th>
                <th>Department</th>
                <th>Email</th>
                <th>Assigned Course</th>
              </tr>
            </thead>
            <tbody>
              {masters.map((master) => {
                const title = titleMap[master.id] !== undefined ? titleMap[master.id] : 'Prof.';
                const hasPrefix = /^(prof\.?|dr\.?)\s+/i.test(master.name);
                const displayName = hasPrefix || !title ? master.name : `${title} ${master.name}`;
                return (
                <tr key={master.id}>
                  <td>
                    <select
                      className="form-select"
                      style={{ minWidth: 92, padding: '6px 10px' }}
                      aria-label={`Title prefix for ${master.name}`}
                      value={title}
                      onChange={(e) => handleTitleChange(master.id, e.target.value)}
                    >
                      <option value="Prof.">Prof.</option>
                      <option value="Dr.">Dr.</option>
                      <option value="">None</option>
                    </select>
                  </td>
                  <td style={{ fontWeight: 600 }}>{displayName}</td>
                  <td>{master.department || '—'}</td>
                  <td>{master.email || '—'}</td>
                  <td>
                    <select
                      className="mapping-select"
                      aria-label={`Assign course for ${displayName}`}
                      value={selectionMap[master.id] || ''}
                      onChange={(e) => handleChange(master.id, e.target.value)}
                    >
                      <option value="">— Unassigned —</option>
                      {courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.code ? ` (${c.code})` : ''}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
