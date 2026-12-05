import { NextResponse } from 'next/server';
import { requireAdmin } from '../../../../lib/supabase/admin-auth.js';
import { invalidateDatasetCache } from '../../../../lib/sheets.js';

export const dynamic = 'force-dynamic';

async function resolveTermId(supabase, requestedTermId) {
  if (requestedTermId) return requestedTermId;
  const { data } = await supabase
    .from('terms')
    .select('id')
    .eq('is_active', true)
    .maybeSingle();
  return data?.id || null;
}

export async function GET(request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const termId = await resolveTermId(auth.supabase, searchParams.get('termId'));
  if (!termId) {
    return NextResponse.json({ error: 'No active or specified term found.' }, { status: 404 });
  }

  const [coursesRes, mastersRes, mappingsRes] = await Promise.all([
    auth.supabase.from('courses').select('*').eq('term_id', termId).order('name'),
    auth.supabase.from('masters').select('*').eq('term_id', termId).order('name'),
    auth.supabase.from('course_master_mappings').select('*').eq('term_id', termId),
  ]);

  const firstErr = coursesRes.error || mastersRes.error || mappingsRes.error;
  if (firstErr) {
    return NextResponse.json({ error: firstErr.message }, { status: 500 });
  }

  return NextResponse.json({
    termId,
    courses: coursesRes.data || [],
    masters: mastersRes.data || [],
    mappings: mappingsRes.data || [],
  });
}

export async function PUT(request) {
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

  const termId = await resolveTermId(auth.supabase, body.termId);
  if (!termId) {
    return NextResponse.json({ error: '"termId" is required (no active term found).' }, { status: 400 });
  }

  if (!Array.isArray(body.mappings)) {
    return NextResponse.json({ error: '"mappings" array is required.' }, { status: 400 });
  }

  const toUpsert = [];
  const toDeleteMasterIds = [];

  for (const item of body.mappings) {
    if (!item?.master_id) continue;
    if (!item.course_id) {
      toDeleteMasterIds.push(item.master_id);
    } else {
      toUpsert.push({
        term_id: termId,
        master_id: item.master_id,
        course_id: item.course_id,
        updated_at: new Date().toISOString(),
      });
    }
  }

  if (toDeleteMasterIds.length > 0) {
    const { error: delErr } = await auth.supabase
      .from('course_master_mappings')
      .delete()
      .eq('term_id', termId)
      .in('master_id', toDeleteMasterIds);
    if (delErr) {
      return NextResponse.json({ error: delErr.message }, { status: 500 });
    }
  }

  let savedCount = 0;
  if (toUpsert.length > 0) {
    const { error: upsErr } = await auth.supabase
      .from('course_master_mappings')
      .upsert(toUpsert, { onConflict: 'term_id,master_id' });
    if (upsErr) {
      return NextResponse.json({ error: upsErr.message }, { status: 500 });
    }
    savedCount = toUpsert.length;
  }

  const ALLOWED_TITLES = new Set(['Prof.', 'Dr.', '']);
  if (Array.isArray(body.masterTitles) && body.masterTitles.length > 0) {
    const titleUpdates = body.masterTitles
      .filter((t) => t?.master_id && ALLOWED_TITLES.has(String(t.title ?? '')))
      .map((t) =>
        auth.supabase
          .from('masters')
          .update({ title: String(t.title), updated_at: new Date().toISOString() })
          .eq('id', t.master_id)
          .eq('term_id', termId)
      );
    if (titleUpdates.length > 0) {
      const results = await Promise.all(titleUpdates);
      const errRes = results.find((r) => r.error);
      if (errRes?.error) {
        return NextResponse.json({ error: errRes.error.message }, { status: 500 });
      }
    }
  }

  invalidateDatasetCache();
  return NextResponse.json({ ok: true, termId, savedCount, removedCount: toDeleteMasterIds.length });
}
