'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createBrowserSupabaseClient } from '../../lib/supabase/client.js';
import FeatureTogglesPanel from './FeatureTogglesPanel';
import TermSheetsPanel from './TermSheetsPanel';
import CsvImportPanel from './CsvImportPanel';
import CourseMasterMappingPanel from './CourseMasterMappingPanel';
import AdminUsersPanel from './AdminUsersPanel';

const NAV_SECTIONS = [
  { key: 'toggles', label: 'Feature Controls' },
  { key: 'terms', label: 'Terms & Sheets' },
  { key: 'csv', label: 'CSV Import' },
  { key: 'mappings', label: 'Course–Master Map' },
  { key: 'admins', label: 'Admins' },
];

export default function AdminDashboard({
  userEmail,
  userRole,
  initialSettings,
  initialTerms,
}) {
  const router = useRouter();
  const [activeSection, setActiveSection] = useState('toggles');
  const [settings, setSettings] = useState(initialSettings);
  const [terms, setTerms] = useState(initialTerms || []);
  const [selectedTermId, setSelectedTermId] = useState(
    () => (initialTerms || []).find((t) => t.is_active)?.id || initialTerms?.[0]?.id || ''
  );
  const [mappingRefreshSignal, setMappingRefreshSignal] = useState(0);

  const selectedTerm = terms.find((t) => t.id === selectedTermId) || terms[0] || null;

  async function handleSignOut() {
    const supabase = createBrowserSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    router.push('/admin/login');
    router.refresh();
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
            <span className="badge badge-active">Admin Console</span>
          </div>

          <div className="top-nav-actions">
            {userEmail && (
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{userEmail}</span>
            )}
            <Link href="/" className="top-nav-link">
              Student View
            </Link>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleSignOut}>
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        <div className="container">
          <div className="admin-layout">
            <aside className="admin-sidebar">
              <nav className="admin-nav" aria-label="Admin sections">
                {NAV_SECTIONS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={`admin-nav-item ${activeSection === item.key ? 'is-active' : ''}`}
                    onClick={() => setActiveSection(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </nav>
            </aside>

            <div className="admin-main">
              {activeSection === 'toggles' && (
                <FeatureTogglesPanel settings={settings} onSettingsChange={setSettings} />
              )}

              {activeSection === 'terms' && (
                <TermSheetsPanel
                  terms={terms}
                  selectedTermId={selectedTermId}
                  onSelectTermId={setSelectedTermId}
                  onTermsUpdated={setTerms}
                />
              )}

              {activeSection === 'csv' && (
                <CsvImportPanel
                  term={selectedTerm}
                  onImportSuccess={() => setMappingRefreshSignal((n) => n + 1)}
                />
              )}

              {activeSection === 'mappings' && (
                <CourseMasterMappingPanel
                  term={selectedTerm}
                  refreshSignal={mappingRefreshSignal}
                />
              )}

              {activeSection === 'admins' && (
                <AdminUsersPanel userEmail={userEmail} userRole={userRole} />
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
