import { createClient } from '@supabase/supabase-js';
import {
  isSupabaseConfigured,
  createServerSupabaseClient,
  createServiceRoleClient,
} from './server.js';

/**
 * Verify that the incoming request is authenticated as a Supabase user
 * who is also a member of the `admin_users` table.
 * Supports both `Authorization: Bearer <access_token>` and SSR cookie sessions.
 */
export async function requireAdmin(request) {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      status: 503,
      error: 'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.',
    };
  }

  const authHeader = request?.headers?.get?.('authorization') || '';
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const bearerToken = bearerMatch ? bearerMatch[1].trim() : null;

  let authClient = null;
  let user = null;
  let authError = null;

  if (bearerToken) {
    authClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL.trim(),
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY.trim(),
      {
        global: { headers: { Authorization: `Bearer ${bearerToken}` } },
        auth: { autoRefreshToken: false, persistSession: false },
      }
    );
    const res = await authClient.auth.getUser(bearerToken);
    user = res.data?.user || null;
    authError = res.error;
  } else {
    const serverRes = await createServerSupabaseClient();
    if (!serverRes.client) {
      return {
        ok: false,
        status: 503,
        error: serverRes.error || 'Supabase server client unavailable.',
      };
    }
    authClient = serverRes.client;
    const res = await authClient.auth.getUser();
    user = res.data?.user || null;
    authError = res.error;
  }

  if (authError || !user) {
    return {
      ok: false,
      status: 401,
      error: 'Authentication required. Please sign in as an administrator.',
    };
  }

  const serviceRes = createServiceRoleClient();
  const dbClient = serviceRes.client || authClient;

  const { data: adminRow, error: adminErr } = await dbClient
    .from('admin_users')
    .select('user_id, email, role')
    .eq('user_id', user.id)
    .maybeSingle();

  if (adminErr) {
    return {
      ok: false,
      status: 500,
      error: `Failed to verify admin membership: ${adminErr.message}`,
    };
  }

  if (!adminRow) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: your account does not have administrator access.',
    };
  }

  return {
    ok: true,
    status: 200,
    user,
    admin: adminRow,
    supabase: dbClient,
  };
}
