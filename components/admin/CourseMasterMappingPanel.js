'use client';

import { useCallback, useEffect, useState } from 'react';

export default function CourseMasterMappingPanel({ term, refreshSignal }) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [courses, setCourses] = useState([]);
  const [masters, setMasters] = useState([]);
  const [selectionMap, setSelectionMap] = useState({});
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const loadMappings = useCallback(async () => {
    if (!term?.id) {
      setCourses([]);
      setMasters([]);
      setSelectionMap({});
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
      const nextMap = {};
      for (const m of data.mappings || []) {
        nextMap[m.course_id] = m.master_id || '';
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

  function handleChange(courseId, masterId) {
    setSelectionMap((prev) => ({ ...prev, [courseId]: masterId }));
    setDirty(true);
    setFeedback('');
  }

  async function handleSave() {
    if (!term?.id) return;
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      const mappings = courses.map((c) => ({
        course_id: c.id,
        master_id: selectionMap[c.id] || null,
      }));
      const res = await fetch('/api/admin/mappings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ termId: term.id, mappings }),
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

  return (
    <div className="admin-card">
      <div className="admin-card-header">
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>Course–Master Mapping</h2>
          <p className="page-subtitle">
            Assign each course in <strong>{term?.name || 'selected term'}</strong> to its faculty
            master for automatic timetable name resolution.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={saving || !dirty || courses.length === 0}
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
      ) : courses.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-title">No courses imported for {term.name}</div>
          <p className="empty-state-desc">
            Import a Courses CSV and Masters CSV first, then map them here.
          </p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table mapping-table">
            <thead>
              <tr>
                <th>Course</th>
                <th>Code</th>
                <th>Aliases</th>
                <th>Assigned Master</th>
              </tr>
            </thead>
            <tbody>
              {courses.map((course) => (
                <tr key={course.id}>
                  <td style={{ fontWeight: 600 }}>{course.name}</td>
                  <td>{course.code || '—'}</td>
                  <td>{course.aliases?.length ? course.aliases.join(', ') : '—'}</td>
                  <td>
                    <select
                      className="mapping-select"
                      aria-label={`Assign master for ${course.name}`}
                      value={selectionMap[course.id] || ''}
                      onChange={(e) => handleChange(course.id, e.target.value)}
                    >
                      <option value="">— Unassigned —</option>
                      {masters.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                          {m.department ? ` (${m.department})` : ''}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
