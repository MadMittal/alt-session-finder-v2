import { NextResponse } from 'next/server';
import { getCacheStatus } from '../../../lib/sheets.js';
import { isSupabaseConfigured, isServiceRoleConfigured } from '../../../lib/supabase/server.js';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      timestamp: new Date().toISOString(),
      supabaseConfigured: isSupabaseConfigured(),
      serviceRoleConfigured: isServiceRoleConfigured(),
      cache: getCacheStatus(),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
