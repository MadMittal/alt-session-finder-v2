import { NextResponse } from 'next/server';
import { requireAdmin } from '../../../../lib/supabase/admin-auth.js';
import { DEFAULT_SETTINGS } from '../../../../lib/db-context.js';
import { invalidateDatasetCache } from '../../../../lib/sheets.js';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { data, error } = await auth.supabase
    .from('app_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ settings: data || { ...DEFAULT_SETTINGS } });
}

export async function PATCH(request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const allowedKeys = ['show_quizzes', 'show_tests', 'show_edterm', 'show_zoom_links'];
  const patch = { id: 1, updated_at: new Date().toISOString() };
  let hasField = false;

  for (const key of allowedKeys) {
    if (body[key] !== undefined) {
      if (typeof body[key] !== 'boolean') {
        return NextResponse.json({ error: `Field "${key}" must be a boolean.` }, { status: 400 });
      }
      patch[key] = body[key];
      hasField = true;
    }
  }

  if (!hasField) {
    return NextResponse.json({ error: 'No valid settings fields provided.' }, { status: 400 });
  }

  const { data, error } = await auth.supabase
    .from('app_settings')
    .upsert(patch, { onConflict: 'id' })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  invalidateDatasetCache();
  return NextResponse.json({ settings: data });
}
