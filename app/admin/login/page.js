'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  createBrowserSupabaseClient,
  isSupabaseClientConfigured,
} from '../../../lib/supabase/client.js';

export default function AdminLoginPage() {
  const router = useRouter();
  const configured = isSupabaseClientConfigured();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setError('Supabase is not configured in environment variables.');
      return;
    }

    setLoading(true);
    try {
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInErr) {
        setError(signInErr.message);
        return;
      }
      router.push('/admin');
      router.refresh();
    } catch (err) {
      setError(err?.message || 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="app-shell">
      <header className="top-nav">
        <div className="top-nav-inner">
          <div className="top-nav-brand">
            <img
              src="/masters-union-logo.png"
              alt="Masters' Union University"
              className="brand-logo-img"
            />
            <span className="brand-divider" aria-hidden="true" />
            <span className="top-nav-title">Alt Session Finder</span>
            <span className="badge badge-neutral">Admin</span>
          </div>
          <div className="top-nav-actions">
            <Link href="/" className="top-nav-link">
              Back to Timetable
            </Link>
          </div>
        </div>
      </header>

      <main className="main-content">
        <div className="container" style={{ maxWidth: 460 }}>
          <div className="admin-card" style={{ marginTop: 24 }}>
            <img
              src="/masters-union-logo.png"
              alt="Masters' Union University"
              className="brand-logo-login"
            />
            <div className="admin-card-header">
              <div>
                <h1 className="page-title" style={{ fontSize: 22 }}>
                  Administrator Sign In
                </h1>
                <p className="page-subtitle">
                  Sign in with your Supabase admin account to manage terms, toggles, and mappings.
                </p>
              </div>
            </div>

            {!configured ? (
              <div className="alert-banner is-warning">
                <div>
                  <strong>Supabase is not configured.</strong> Set{' '}
                  <code>NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
                  <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in <code>.env.local</code> to enable
                  admin authentication.
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleSubmit}
                style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
              >
                {error && (
                  <div className="alert-banner is-error">
                    <span>{error}</span>
                  </div>
                )}

                <div className="form-field">
                  <label htmlFor="admin-email" className="form-label">
                    Email
                  </label>
                  <input
                    id="admin-email"
                    type="email"
                    required
                    autoComplete="email"
                    className="form-input"
                    placeholder="admin@mastersunion.org"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="admin-password" className="form-label">
                    Password
                  </label>
                  <input
                    id="admin-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    className="form-input"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>

                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={loading}
                  style={{ marginTop: 6 }}
                >
                  {loading ? 'Signing in…' : 'Sign In'}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
