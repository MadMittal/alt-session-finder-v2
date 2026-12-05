import { NextResponse } from 'next/server';
import { requireAdmin } from '../../../../lib/supabase/admin-auth.js';
import { invalidateDatasetCache } from '../../../../lib/sheets.js';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { data, error } = await auth.supabase
    .from('terms')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ terms: data || [] });
}

export async function POST(request) {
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

  const name = String(body.name || '').trim();
  const schedule_sheet_id = String(body.schedule_sheet_id || '').trim();
  const schedule_tab_name = String(body.schedule_tab_name || 'C7 PreLMS T3').trim();

  if (!name || !schedule_sheet_id) {
    return NextResponse.json(
      { error: 'Both "name" and "schedule_sheet_id" are required.' },
      { status: 400 }
    );
  }

  const is_active = Boolean(body.is_active);
  if (is_active) {
    const { error: deactErr } = await auth.supabase
      .from('terms')
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq('is_active', true);
    if (deactErr) {
      return NextResponse.json({ error: deactErr.message }, { status: 500 });
    }
  }

  const { data, error } = await auth.supabase
    .from('terms')
    .insert({
      name,
      code: body.code ? String(body.code).trim() : null,
      schedule_sheet_id,
      schedule_tab_name,
      zoom_sheet_id: body.zoom_sheet_id ? String(body.zoom_sheet_id).trim() : null,
      zoom_tab_name: body.zoom_tab_name ? String(body.zoom_tab_name).trim() : null,
      is_active,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  invalidateDatasetCache();
  return NextResponse.json({ term: data }, { status: 201 });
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

  const id = String(body.id || '').trim();
  if (!id) {
    return NextResponse.json({ error: 'Term "id" is required.' }, { status: 400 });
  }

  if (body.is_active === true) {
    const { error: deactErr } = await auth.supabase
      .from('terms')
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq('is_active', true)
      .neq('id', id);
    if (deactErr) {
      return NextResponse.json({ error: deactErr.message }, { status: 500 });
    }
  }

  const updates = { updated_at: new Date().toISOString() };
  const stringFields = [
    'name',
    'code',
    'schedule_sheet_id',
    'schedule_tab_name',
    'zoom_sheet_id',
    'zoom_tab_name',
  ];
  for (const field of stringFields) {
    if (body[field] !== undefined) {
      updates[field] = body[field] === null ? null : String(body[field]).trim();
    }
  }
  if (body.is_active !== undefined) {
    updates.is_active = Boolean(body.is_active);
  }

  const { data, error } = await auth.supabase
    .from('terms')
    .update(updates)
    .eq('id', id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  invalidateDatasetCache();
  return NextResponse.json({ term: data });
}
