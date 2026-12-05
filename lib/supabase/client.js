import { createBrowserClient } from '@supabase/ssr';

function isValidHttpUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim());
}

export function isSupabaseClientConfigured() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return isValidHttpUrl(url) && Boolean(anonKey && anonKey.trim());
}

export function createBrowserSupabaseClient() {
  if (!isSupabaseClientConfigured()) {
    return null;
  }
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL.trim(),
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY.trim()
  );
}
