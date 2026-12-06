import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  createServerSupabaseClient,
  createServiceRoleClient,
  isSupabaseConfigured,
} from '../../lib/supabase/server.js';
import { DEFAULT_SETTINGS } from '../../lib/db-context.js';
import AdminDashboard from '../../components/admin/AdminDashboard';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  if (!isSupabaseConfigured()) {
    return (
      <div className="app-shell">
        <main className="main-content">
          <div className="container" style={{ maxWidth: 560 }}>
            <div className="admin-card" style={{ marginTop: 32 }}>
              <img
                src="/masters-union-logo.gif"
                alt="Masters' Union University"
                className="brand-logo-login"
              />
              <h1 className="page-title" style={{ fontSize: 22 }}>
                Supabase Not Configured
              </h1>
              <p className="page-subtitle" style={{ marginTop: 6 }}>
                Set <code>NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
                <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in <code>.env.local</code> to enable
                the Admin Dashboard.
              </p>
              <div style={{ marginTop: 16 }}>
                <Link href="/" className="btn btn-primary btn-sm">
                  Back to Timetable
                </Link>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const { client } = await createServerSupabaseClient();
  if (!client) {
    redirect('/admin/login');
  }

  const {
    data: { user },
  } = await client.auth.getUser();

  if (!user) {
    redirect('/admin/login');
  }

  const serviceRes = createServiceRoleClient();
  const dbClient = serviceRes.client || client;

  const { data: adminRow } = await dbClient
    .from('admin_users')
    .select('user_id, email, role')
    .eq('user_id', user.id)
    .maybeSingle();

  if (!adminRow) {
    return (
      <div className="app-shell">
        <main className="main-content">
          <div className="container" style={{ maxWidth: 540 }}>
            <div className="admin-card" style={{ marginTop: 32 }}>
              <img
                src="/masters-union-logo.gif"
                alt="Masters' Union University"
                className="brand-logo-login"
              />
              <h1 className="page-title" style={{ fontSize: 22 }}>
                Access Denied
              </h1>
              <p className="page-subtitle" style={{ marginTop: 6 }}>
                Signed in as <strong>{user.email}</strong>, which is not listed in{' '}
                <code>admin_users</code>.
              </p>
              <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
                <Link href="/" className="btn btn-primary btn-sm">
                  Back to Timetable
                </Link>
                <Link href="/admin/login" className="btn btn-secondary btn-sm">
                  Switch Account
                </Link>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const [settingsRes, termsRes] = await Promise.all([
    dbClient.from('app_settings').select('*').eq('id', 1).maybeSingle(),
    dbClient.from('terms').select('*').order('created_at', { ascending: false }),
  ]);

  const initialSettings = settingsRes.data || { ...DEFAULT_SETTINGS };
  const initialTerms = termsRes.data || [];

  return (
    <AdminDashboard
      userEmail={user.email}
      userRole={adminRow.role || 'admin'}
      initialSettings={initialSettings}
      initialTerms={initialTerms}
    />
  );
}
