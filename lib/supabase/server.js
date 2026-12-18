import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

function isValidHttpUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim());
}

// Opt every Supabase REST/Auth request out of Next.js 14's persistent Data Cache
// so admin toggle & term changes take effect immediately on dynamic routes.
function noStoreFetch(url, options = {}) {
  return fetch(url, { ...options, cache: 'no-store' });
}

export function isSupabaseConfigured() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return isValidHttpUrl(url) && Boolean(anonKey && anonKey.trim());
}

export function isServiceRoleConfigured() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return isValidHttpUrl(url) && Boolean(serviceKey && serviceKey.trim());
}

export async function createServerSupabaseClient() {
  if (!isSupabaseConfigured()) {
    return {
      client: null,
      error: 'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.',
    };
  }

  try {
    const cookieStore = await cookies();
    const client = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL.trim(),
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY.trim(),
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet) {
            try {
              cookiesToSet.forEach(({ name, value, options }) => {
                cookieStore.set(name, value, options);
              });
            } catch {
              // Ignored in Server Components where response cookies are read-only.
            }
          },
        },
        global: {
          fetch: noStoreFetch,
        },
      }
    );
    return { client, error: null };
  } catch (err) {
    return {
      client: null,
      error: err?.message || 'Failed to initialize Supabase server client.',
    };
  }
}

export function createServiceRoleClient() {
  if (!isServiceRoleConfigured()) {
    return {
      client: null,
      error: 'Supabase service role is not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
    };
  }

  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL.trim(),
    process.env.SUPABASE_SERVICE_ROLE_KEY.trim(),
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        fetch: noStoreFetch,
      },
    }
  );
  return { client, error: null };
}

export async function getReadSupabaseClient() {
  const service = createServiceRoleClient();
  if (service.client) return service;
  return createServerSupabaseClient();
}
