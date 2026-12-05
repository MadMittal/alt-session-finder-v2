'use client';

import { useEffect, useState } from 'react';

export default function TermSheetsPanel({
  terms,
  selectedTermId,
  onSelectTermId,
  onTermsUpdated,
}) {
  const activeTerm = terms.find((t) => t.id === selectedTermId) || terms[0] || null;

  const [form, setForm] = useState({
    name: '',
    code: '',
    schedule_sheet_id: '',
    schedule_tab_name: '',
    zoom_sheet_id: '',
    zoom_tab_name: '',
  });
  const [newTerm, setNewTerm] = useState({
    name: '',
    code: '',
    schedule_sheet_id: '',
    schedule_tab_name: 'C7 PreLMS T3',
    zoom_sheet_id: '',
    zoom_tab_name: 'Term 3 Zoom links',
    is_active: false,
  });
  const [showCreate, setShowCreate] = useState(false);

  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(null);
  const [verifyResult, setVerifyResult] = useState(null);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (activeTerm) {
      setForm({
        name: activeTerm.name || '',
        code: activeTerm.code || '',
        schedule_sheet_id: activeTerm.schedule_sheet_id || '',
        schedule_tab_name: activeTerm.schedule_tab_name || '',
        zoom_sheet_id: activeTerm.zoom_sheet_id || '',
        zoom_tab_name: activeTerm.zoom_tab_name || '',
      });
      setVerifyResult(null);
      setFeedback(null);
    }
  }, [activeTerm?.id, activeTerm?.updated_at]);

  async function handleSaveTerm(e) {
    e.preventDefault();
    if (!activeTerm) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/terms', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: activeTerm.id, ...form }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to update term.');
      onTermsUpdated(terms.map((t) => (t.id === data.term.id ? data.term : t)));
      setFeedback({ type: 'success', message: `Saved "${data.term.name}" configuration.` });
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to save term.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleSetActive(termId) {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/terms', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: termId, is_active: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to switch active term.');
      onTermsUpdated(
        terms.map((t) => ({ ...t, is_active: t.id === data.term.id }))
      );
      setFeedback({ type: 'success', message: `Switched active term to "${data.term.name}".` });
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to switch term.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateTerm(e) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/terms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newTerm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to create term.');
      const nextTerms = data.term.is_active
        ? [data.term, ...terms.map((t) => ({ ...t, is_active: false }))]
        : [data.term, ...terms];
      onTermsUpdated(nextTerms);
      onSelectTermId(data.term.id);
      setShowCreate(false);
      setNewTerm({
        name: '',
        code: '',
        schedule_sheet_id: '',
        schedule_tab_name: 'C7 PreLMS T3',
        zoom_sheet_id: '',
        zoom_tab_name: 'Term 3 Zoom links',
        is_active: false,
      });
      setFeedback({ type: 'success', message: `Created term "${data.term.name}".` });
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to create term.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteTerm(term) {
    if (!term?.id || term.is_active) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        `Delete term "${term.name}"? This will also remove its imported courses, masters, and mappings.`
      )
    ) {
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/terms?id=${encodeURIComponent(term.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to delete term.');
      const remaining = terms.filter((t) => t.id !== term.id);
      onTermsUpdated(remaining);
      const nextSelected = remaining.find((t) => t.is_active)?.id || remaining[0]?.id || '';
      onSelectTermId(nextSelected);
      setFeedback({ type: 'success', message: `Deleted term "${term.name}".` });
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to delete term.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleVerify(kind) {
    const sheetId = kind === 'zoom' ? form.zoom_sheet_id : form.schedule_sheet_id;
    const tabName = kind === 'zoom' ? form.zoom_tab_name : form.schedule_tab_name;
    setVerifying(kind);
    setVerifyResult(null);
    try {
      const res = await fetch('/api/admin/sheets/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId, tabName, kind }),
      });
      const data = await res.json();
      setVerifyResult(data);
    } catch (err) {
      setVerifyResult({ ok: false, kind, error: err?.message || 'Verification request failed.' });
    } finally {
      setVerifying(null);
    }
  }

  return (
    <div className="admin-card">
      <div className="admin-card-header">
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>Term &amp; Google Sheets</h2>
          <p className="page-subtitle">
            Manage academic terms, active selection, and verify Google Sheet tabs.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setShowCreate((v) => !v)}
        >
          {showCreate ? 'Cancel' : '+ New Term'}
        </button>
      </div>

      {feedback && (
        <div
          className={`alert-banner ${feedback.type === 'error' ? 'is-error' : 'is-success'}`}
          style={{ marginBottom: 14 }}
        >
          <span>{feedback.message}</span>
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreateTerm}
          style={{
            padding: 16,
            borderRadius: 12,
            background: 'var(--bg-secondary)',
            marginBottom: 18,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <strong style={{ fontSize: 14 }}>Create New Term</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div className="form-field">
              <label className="form-label">Term Name *</label>
              <input
                className="form-input"
                required
                placeholder="Term 4"
                value={newTerm.name}
                onChange={(e) => setNewTerm({ ...newTerm, name: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label">Code</label>
              <input
                className="form-input"
                placeholder="T4"
                value={newTerm.code}
                onChange={(e) => setNewTerm({ ...newTerm, code: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label">Schedule Sheet ID *</label>
              <input
                className="form-input"
                required
                value={newTerm.schedule_sheet_id}
                onChange={(e) => setNewTerm({ ...newTerm, schedule_sheet_id: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label">Schedule Tab Name</label>
              <input
                className="form-input"
                value={newTerm.schedule_tab_name}
                onChange={(e) => setNewTerm({ ...newTerm, schedule_tab_name: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label">Zoom Sheet ID</label>
              <input
                className="form-input"
                value={newTerm.zoom_sheet_id}
                onChange={(e) => setNewTerm({ ...newTerm, zoom_sheet_id: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label">Zoom Tab Name</label>
              <input
                className="form-input"
                value={newTerm.zoom_tab_name}
                onChange={(e) => setNewTerm({ ...newTerm, zoom_tab_name: e.target.value })}
              />
            </div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={newTerm.is_active}
              onChange={(e) => setNewTerm({ ...newTerm, is_active: e.target.checked })}
            />
            Set as active term immediately
          </label>
          <div>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? 'Creating…' : 'Create Term'}
            </button>
          </div>
        </form>
      )}

      {terms.length > 0 && (
        <div className="filter-bar" style={{ marginBottom: 16 }}>
          {terms.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`filter-chip ${t.id === activeTerm?.id ? 'is-active' : ''}`}
              onClick={() => onSelectTermId(t.id)}
            >
              {t.name} {t.is_active ? '● Active' : ''}
            </button>
          ))}
        </div>
      )}

      {activeTerm ? (
        <form onSubmit={handleSaveTerm} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontWeight: 600 }}>{activeTerm.name}</span>
              {activeTerm.is_active ? (
                <span className="badge badge-active">Active Term</span>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleSetActive(activeTerm.id)}
                  disabled={saving}
                >
                  Set Active
                </button>
              )}
            </div>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={saving || activeTerm.is_active}
              title={activeTerm.is_active ? 'Cannot delete the active term' : 'Delete this term'}
              onClick={() => handleDeleteTerm(activeTerm)}
            >
              Delete
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
            <div className="form-field">
              <label className="form-label">Term Name</label>
              <input
                className="form-input"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label">Code</label>
              <input
                className="form-input"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label">Schedule Sheet ID</label>
              <input
                className="form-input"
                required
                value={form.schedule_sheet_id}
                onChange={(e) => setForm({ ...form, schedule_sheet_id: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label">Schedule Tab Name</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="form-input"
                  style={{ flex: 1 }}
                  value={form.schedule_tab_name}
                  onChange={(e) => setForm({ ...form, schedule_tab_name: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={verifying === 'schedule'}
                  onClick={() => handleVerify('schedule')}
                >
                  {verifying === 'schedule' ? 'Verifying…' : 'Verify Tab'}
                </button>
              </div>
            </div>
            <div className="form-field">
              <label className="form-label">Zoom Sheet ID</label>
              <input
                className="form-input"
                value={form.zoom_sheet_id}
                onChange={(e) => setForm({ ...form, zoom_sheet_id: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label">Zoom Tab Name</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="form-input"
                  style={{ flex: 1 }}
                  value={form.zoom_tab_name}
                  onChange={(e) => setForm({ ...form, zoom_tab_name: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={verifying === 'zoom'}
                  onClick={() => handleVerify('zoom')}
                >
                  {verifying === 'zoom' ? 'Verifying…' : 'Verify Tab'}
                </button>
              </div>
            </div>
          </div>

          {verifyResult && (
            <div className={`alert-banner ${verifyResult.ok ? 'is-success' : 'is-error'}`}>
              {verifyResult.ok ? (
                <div>
                  <strong>Verified ({verifyResult.kind}):</strong> {verifyResult.rowCount} rows ·
                  Format: <code>{verifyResult.detectedFormat}</code>
                  {verifyResult.parsedLinksCount !== undefined
                    ? ` · ${verifyResult.parsedLinksCount} Zoom links parsed`
                    : ''}
                  {verifyResult.sampleHeaders?.length > 0 && (
                    <div style={{ fontSize: 12, marginTop: 4 }}>
                      Headers: {verifyResult.sampleHeaders.slice(0, 8).join(', ')}
                    </div>
                  )}
                </div>
              ) : (
                <span>
                  <strong>Verification failed:</strong> {verifyResult.error}
                </span>
              )}
            </div>
          )}

          <div>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? 'Saving…' : 'Save Term Settings'}
            </button>
          </div>
        </form>
      ) : (
        <div className="empty-state">
          <div className="empty-state-title">No terms found</div>
          <p className="empty-state-desc">Create your first academic term above.</p>
        </div>
      )}
    </div>
  );
}
