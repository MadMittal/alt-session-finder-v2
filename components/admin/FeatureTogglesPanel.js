'use client';

import { useState } from 'react';

const TOGGLE_ITEMS = [
  {
    key: 'show_quizzes',
    label: 'Quizzes',
    description: 'Include Quiz sessions in student schedules and clash detection.',
  },
  {
    key: 'show_tests',
    label: 'Tests',
    description: 'Include Test / Surprise Test sessions in student schedules.',
  },
  {
    key: 'show_edterm',
    label: 'EdTerm / End-Term',
    description: 'Include End-Term and Mid-Term exam sessions in schedules.',
  },
  {
    key: 'show_zoom_links',
    label: 'Zoom Links',
    description: 'Display Join Zoom & Copy Link buttons across all sessions.',
  },
];

export default function FeatureTogglesPanel({ settings, onSettingsChange }) {
  const [savingKey, setSavingKey] = useState(null);
  const [feedback, setFeedback] = useState(null);

  async function handleToggle(key) {
    const nextValue = !settings[key];
    const previous = { ...settings };

    onSettingsChange({ ...settings, [key]: nextValue });
    setSavingKey(key);
    setFeedback(null);

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: nextValue }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to update setting.');
      }
      onSettingsChange(data.settings);
      setFeedback({ type: 'success', message: 'Settings saved and timetable cache refreshed.' });
    } catch (err) {
      onSettingsChange(previous);
      setFeedback({ type: 'error', message: err?.message || 'Failed to save setting.' });
    } finally {
      setSavingKey(null);
    }
  }

  return (
    <div className="admin-card">
      <div className="admin-card-header">
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>Feature Controls</h2>
          <p className="page-subtitle">
            Toggle visibility of assessments and shared Zoom links in real time.
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`alert-banner ${feedback.type === 'error' ? 'is-error' : 'is-success'}`}
          style={{ marginBottom: 14 }}
        >
          <span>{feedback.message}</span>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {TOGGLE_ITEMS.map((item) => {
          const isOn = Boolean(settings[item.key]);
          const isSaving = savingKey === item.key;

          return (
            <div
              key={item.key}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
                padding: '12px 14px',
                borderRadius: 12,
                background: 'var(--bg-secondary)',
              }}
            >
              <div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{item.label}</div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {item.description}
                </div>
              </div>

              <label className={`ios-toggle ${isOn ? 'is-on' : ''}`}>
                <input
                  type="checkbox"
                  className="ios-toggle-input"
                  checked={isOn}
                  disabled={Boolean(savingKey)}
                  onChange={() => handleToggle(item.key)}
                  aria-label={item.label}
                />
                <span className="ios-toggle-track">
                  <span className="ios-toggle-thumb" />
                </span>
                <span className="ios-toggle-label">
                  {isSaving ? 'Saving…' : isOn ? 'ON' : 'OFF'}
                </span>
              </label>
            </div>
          );
        })}
      </div>
    </div>
  );
}
