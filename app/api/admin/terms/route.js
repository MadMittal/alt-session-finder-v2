import { NextResponse } from 'next/server';
import { requireAdmin } from '../../../../lib/supabase/admin-auth.js';
import { invalidateDatasetCache } from '../../../../lib/sheets.js';

export const dynamic = 'force-dynamic';

const SHEET_ID_RE = /^[a-zA-Z0-9_-]{10,128}$/;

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
  const zoom_sheet_id = body.zoom_sheet_id ? String(body.zoom_sheet_id).trim() : null;

  if (!name || !schedule_sheet_id) {
    return NextResponse.json(
      { error: 'Both "name" and "schedule_sheet_id" are required.' },
      { status: 400 }
    );
  }
  if (!SHEET_ID_RE.test(schedule_sheet_id)) {
    return NextResponse.json({ error: 'Invalid "schedule_sheet_id" format.' }, { status: 400 });
  }
  if (zoom_sheet_id && !SHEET_ID_RE.test(zoom_sheet_id)) {
    return NextResponse.json({ error: 'Invalid "zoom_sheet_id" format.' }, { status: 400 });
  }

  const is_active = Boolean(body.is_active);
  let prevActiveId = null;

  if (is_active) {
    const { data: prev } = await auth.supabase
      .from('terms')
      .select('id')
      .eq('is_active', true)
      .maybeSingle();
    prevActiveId = prev?.id || null;

    if (prevActiveId) {
      const { error: deactErr } = await auth.supabase
        .from('terms')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('id', prevActiveId);
      if (deactErr) {
        return NextResponse.json({ error: deactErr.message }, { status: 500 });
      }
    }
  }

  const { data, error } = await auth.supabase
    .from('terms')
    .insert({
      name,
      code: body.code ? String(body.code).trim() : null,
      schedule_sheet_id,
      schedule_tab_name,
      zoom_sheet_id,
      zoom_tab_name: body.zoom_tab_name ? String(body.zoom_tab_name).trim() : null,
      is_active,
    })
    .select()
    .single();

  if (error) {
    if (prevActiveId) {
      await auth.supabase
        .from('terms')
        .update({ is_active: true, updated_at: new Date().toISOString() })
        .eq('id', prevActiveId);
    }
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

  if (body.name !== undefined && !String(body.name || '').trim()) {
    return NextResponse.json({ error: '"name" cannot be empty.' }, { status: 400 });
  }
  if (body.schedule_sheet_id !== undefined) {
    const sid = String(body.schedule_sheet_id || '').trim();
    if (!sid || !SHEET_ID_RE.test(sid)) {
      return NextResponse.json({ error: 'Invalid or empty "schedule_sheet_id".' }, { status: 400 });
    }
  }
  if (body.zoom_sheet_id !== undefined && body.zoom_sheet_id !== null) {
    const zid = String(body.zoom_sheet_id).trim();
    if (zid && !SHEET_ID_RE.test(zid)) {
      return NextResponse.json({ error: 'Invalid "zoom_sheet_id" format.' }, { status: 400 });
    }
  }

  let prevActiveId = null;
  if (body.is_active === true) {
    const { data: prev } = await auth.supabase
      .from('terms')
      .select('id')
      .eq('is_active', true)
      .neq('id', id)
      .maybeSingle();
    prevActiveId = prev?.id || null;

    if (prevActiveId) {
      const { error: deactErr } = await auth.supabase
        .from('terms')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('id', prevActiveId);
      if (deactErr) {
        return NextResponse.json({ error: deactErr.message }, { status: 500 });
      }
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
      updates[field] = body[field] === null ? null : (String(body[field]).trim() || null);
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
    if (prevActiveId) {
      await auth.supabase
        .from('terms')
        .update({ is_active: true, updated_at: new Date().toISOString() })
        .eq('id', prevActiveId);
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  invalidateDatasetCache();
  return NextResponse.json({ term: data });
}

export async function DELETE(request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const id = String(searchParams.get('id') || '').trim();
  if (!id) {
    return NextResponse.json({ error: 'Term "id" query parameter is required.' }, { status: 400 });
  }

  const { data: existing, error: fetchErr } = await auth.supabase
    .from('terms')
    .select('id, is_active')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr) {
    return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: 'Term not found.' }, { status: 404 });
  }
  if (existing.is_active) {
    return NextResponse.json(
      { error: 'Cannot delete the currently active term. Switch active term first.' },
      { status: 400 }
    );
  }

  const { error: delErr } = await auth.supabase.from('terms').delete().eq('id', id);
  if (delErr) {
    return NextResponse.json({ error: delErr.message }, { status: 500 });
  }

  invalidateDatasetCache();
  return NextResponse.json({ ok: true, deletedId: id });
}
