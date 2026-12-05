'use client';

import { useEffect, useState } from 'react';

export default function AdminUsersPanel({ userEmail, userRole }) {
  const [admins, setAdmins] = useState([]);
  const [currentRole, setCurrentRole] = useState(userRole || 'admin');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('admin');
  const [status, setStatus] = useState(null);

  const isSuperAdmin = currentRole === 'super_admin';

  async function loadAdmins() {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/admins');
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load administrators.');
      }
      setAdmins(data.admins || []);
      if (data.currentRole) {
        setCurrentRole(data.currentRole);
      }
    } catch (err) {
      setStatus({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAdmins();
  }, []);

  async function handleAddAdmin(e) {
    e.preventDefault();
    setSubmitting(true);
    setStatus(null);
    try {
      const res = await fetch('/api/admin/admins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password: password || undefined,
          role,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to add administrator.');
      }
      setEmail('');
      setPassword('');
      setRole('admin');
      setStatus({
        type: 'success',
        text: data.createdAuthUser
          ? `Created account and granted ${data.admin.role} access to ${data.admin.email}.`
          : `Granted ${data.admin.role} access to ${data.admin.email}.`,
      });
      await loadAdmins();
    } catch (err) {
      setStatus({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemoveAdmin(admin) {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Remove admin access for ${admin.email || admin.user_id}?`)
    ) {
      return;
    }
    setRemovingId(admin.user_id);
    setStatus(null);
    try {
      const res = await fetch(`/api/admin/admins?userId=${encodeURIComponent(admin.user_id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to remove administrator.');
      }
      setStatus({ type: 'success', text: `Removed admin access for ${admin.email || admin.user_id}.` });
      await loadAdmins();
    } catch (err) {
      setStatus({ type: 'error', text: err.message });
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section className="admin-card">
        <div className="admin-card-header">
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600 }}>Administrators</h2>
            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 2 }}>
              Signed in as <strong>{userEmail}</strong> ({currentRole}).{' '}
              {isSuperAdmin
                ? 'You can add, promote, or remove administrators.'
                : 'Only a super_admin can add or remove administrators.'}
            </p>
          </div>
          <span className={`badge ${isSuperAdmin ? 'badge-active' : 'badge-neutral'}`}>
            {currentRole}
          </span>
        </div>

        {status && (
          <div className={`alert-banner ${status.type === 'error' ? 'is-error' : 'is-success'}`} style={{ marginBottom: 16 }}>
            {status.text}
          </div>
        )}

        {loading ? (
          <div className="skeleton" style={{ height: 96, borderRadius: 12 }} />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Added</th>
                  {isSuperAdmin && <th style={{ width: 110 }}>Action</th>}
                </tr>
              </thead>
              <tbody>
                {admins.map((item) => {
                  const isSelf =
                    String(item.email || '').toLowerCase() === String(userEmail || '').toLowerCase();
                  return (
                    <tr key={item.user_id}>
                      <td>
                        <strong>{item.email || item.user_id}</strong>
                        {isSelf && (
                          <span className="badge badge-neutral" style={{ marginLeft: 8 }}>
                            You
                          </span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            item.role === 'super_admin' ? 'badge-active' : 'badge-neutral'
                          }`}
                        >
                          {item.role}
                        </span>
                      </td>
                      <td style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                        {item.created_at ? new Date(item.created_at).toLocaleDateString() : '—'}
                      </td>
                      {isSuperAdmin && (
                        <td>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={isSelf || removingId === item.user_id}
                            onClick={() => handleRemoveAdmin(item)}
                          >
                            {removingId === item.user_id ? 'Removing…' : 'Remove'}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {isSuperAdmin && (
        <section className="admin-card">
          <div className="admin-card-header">
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 600 }}>Add or Promote Admin</h3>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                Enter an existing user&apos;s email to grant access, or provide an initial password
                to create a new confirmed account immediately.
              </p>
            </div>
          </div>

          <form onSubmit={handleAddAdmin} style={{ display: 'grid', gap: 14, maxWidth: 520 }}>
            <div className="form-field">
              <label className="form-label" htmlFor="new-admin-email">
                Email Address
              </label>
              <input
                id="new-admin-email"
                type="email"
                required
                className="form-input"
                placeholder="colleague@mastersunion.org"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="new-admin-password">
                Initial Password (optional for existing users)
              </label>
              <input
                id="new-admin-password"
                type="password"
                minLength={6}
                className="form-input"
                placeholder="At least 6 characters to create a new account"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="new-admin-role">
                Role
              </label>
              <select
                id="new-admin-role"
                className="form-select"
                value={role}
                onChange={(e) => setRole(e.target.value)}
              >
                <option value="admin">Admin (manage toggles, terms, CSV & mappings)</option>
                <option value="super_admin">Super Admin (full access + manage admins)</option>
              </select>
            </div>

            <div>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Saving…' : 'Add Administrator'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
