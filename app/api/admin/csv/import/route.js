import { NextResponse } from 'next/server';
import { requireAdmin } from '../../../../../lib/supabase/admin-auth.js';
import { parseAndValidateCsv } from '../../../../../lib/csv.js';
import { invalidateDatasetCache } from '../../../../../lib/sheets.js';

export const dynamic = 'force-dynamic';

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

  const termId = String(body.termId || '').trim();
  const type = String(body.type || '').trim();
  const csvText = String(body.csvText || '');
  const dryRun = Boolean(body.dryRun);

  if (csvText.length > 2 * 1024 * 1024) {
    return NextResponse.json(
      { ok: false, error: 'CSV payload exceeds the 2 MB limit.' },
      { status: 413 }
    );
  }

  const parsed = parseAndValidateCsv(csvText, type);
  if (parsed.validRows.length > 5000) {
    return NextResponse.json(
      { ok: false, error: 'CSV exceeds the maximum limit of 5000 rows per import.' },
      { status: 400 }
    );
  }
  if (dryRun) {
    return NextResponse.json({
      ok: parsed.ok,
      type,
      headers: parsed.headers,
      preview: parsed.validRows,
      summary: parsed.summary,
      errors: parsed.errors,
      duplicates: parsed.duplicates,
    });
  }

  if (!termId) {
    return NextResponse.json({ error: '"termId" is required for CSV import.' }, { status: 400 });
  }

  if (!parsed.ok || parsed.validRows.length === 0) {
    return NextResponse.json(
      {
        ok: false,
        inserted: 0,
        updated: 0,
        skipped: 0,
        errors: parsed.errors,
        duplicates: parsed.duplicates,
        summary: parsed.summary,
      },
      { status: 400 }
    );
  }

  if (type === 'mappings') {
    const [coursesRes, mastersRes] = await Promise.all([
      auth.supabase.from('courses').select('*').eq('term_id', termId),
      auth.supabase.from('masters').select('*').eq('term_id', termId),
    ]);
    const loadErr = coursesRes.error || mastersRes.error;
    if (loadErr) {
      return NextResponse.json({ error: loadErr.message }, { status: 500 });
    }

    const courseByLower = new Map(
      (coursesRes.data || []).map((c) => [String(c.name || '').trim().toLowerCase(), c])
    );
    const masterByLower = new Map(
      (mastersRes.data || []).map((m) => [String(m.name || '').trim().toLowerCase(), m])
    );

    const newCourses = [];
    const seenNewCourse = new Set();
    const newMasters = [];
    const mastersToUpdate = [];

    for (const item of parsed.validRows) {
      const cKey = item.courseName.toLowerCase();
      if (!courseByLower.has(cKey) && !seenNewCourse.has(cKey)) {
        seenNewCourse.add(cKey);
        newCourses.push({
          term_id: termId,
          name: item.courseName,
          code: item.code || null,
        });
      }

      const mKey = item.professorName.toLowerCase();
      const existingMaster = masterByLower.get(mKey);
      if (!existingMaster) {
        newMasters.push({
          term_id: termId,
          name: item.professorName,
          title: item.title,
          email: item.email,
          department: item.department,
        });
      } else if (
        existingMaster.title !== item.title ||
        (item.email && existingMaster.email !== item.email) ||
        (item.department && existingMaster.department !== item.department)
      ) {
        mastersToUpdate.push({
          id: existingMaster.id,
          title: item.title,
          email: item.email || existingMaster.email,
          department: item.department || existingMaster.department,
          updated_at: new Date().toISOString(),
        });
      }
    }

    let inserted = 0;
    let updated = 0;

    if (newCourses.length > 0) {
      const { data: insC, error: insCErr } = await auth.supabase
        .from('courses')
        .insert(newCourses)
        .select('*');
      if (insCErr) return NextResponse.json({ error: insCErr.message }, { status: 500 });
      for (const c of insC || []) {
        courseByLower.set(String(c.name || '').trim().toLowerCase(), c);
      }
      inserted += (insC || []).length;
    }

    if (newMasters.length > 0) {
      const { data: insM, error: insMErr } = await auth.supabase
        .from('masters')
        .insert(newMasters)
        .select('*');
      if (insMErr) return NextResponse.json({ error: insMErr.message }, { status: 500 });
      for (const m of insM || []) {
        masterByLower.set(String(m.name || '').trim().toLowerCase(), m);
      }
      inserted += (insM || []).length;
    }

    for (const upd of mastersToUpdate) {
      const { id, ...fields } = upd;
      const { error: updErr } = await auth.supabase.from('masters').update(fields).eq('id', id);
      if (updErr) return NextResponse.json({ error: updErr.message }, { status: 500 });
      updated++;
    }

    const mappingByMaster = new Map();
    for (const item of parsed.validRows) {
      const c = courseByLower.get(item.courseName.toLowerCase());
      const m = masterByLower.get(item.professorName.toLowerCase());
      if (!c || !m) continue;
      mappingByMaster.set(m.id, {
        term_id: termId,
        course_id: c.id,
        master_id: m.id,
        updated_at: new Date().toISOString(),
      });
    }
    const mappingUpserts = Array.from(mappingByMaster.values());

    if (mappingUpserts.length > 0) {
      const { error: mapErr } = await auth.supabase
        .from('course_master_mappings')
        .upsert(mappingUpserts, { onConflict: 'term_id,master_id' });
      if (mapErr) return NextResponse.json({ error: mapErr.message }, { status: 500 });
    }

    invalidateDatasetCache();
    return NextResponse.json({
      ok: true,
      type,
      termId,
      inserted,
      updated,
      skipped: parsed.duplicates.length,
      mappedCount: mappingUpserts.length,
      errors: parsed.errors,
      duplicates: parsed.duplicates,
    });
  }

  const table = type === 'courses' ? 'courses' : 'masters';
  const { data: existingRows, error: fetchErr } = await auth.supabase
    .from(table)
    .select('*')
    .eq('term_id', termId);

  if (fetchErr) {
    return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  }

  const existingByLowerName = new Map();
  for (const row of existingRows || []) {
    existingByLowerName.set(String(row.name || '').trim().toLowerCase(), row);
  }

  const toInsert = [];
  const toUpdate = [];
  let skipped = parsed.duplicates.length;

  for (const item of parsed.validRows) {
    const key = item.name.toLowerCase();
    const existing = existingByLowerName.get(key);
    if (!existing) {
      toInsert.push({ term_id: termId, ...item });
    } else {
      const changed =
        type === 'courses'
          ? existing.code !== item.code ||
            Number(existing.credits ?? null) !== Number(item.credits ?? null) ||
            existing.concentration !== item.concentration ||
            JSON.stringify(existing.aliases || []) !== JSON.stringify(item.aliases || [])
          : existing.title !== item.title || existing.email !== item.email || existing.department !== item.department;

      if (changed) {
        toUpdate.push({
          id: existing.id,
          ...item,
          updated_at: new Date().toISOString(),
        });
      } else {
        skipped++;
      }
    }
  }

  let inserted = 0;
  let updated = 0;

  if (toInsert.length > 0) {
    const { error: insErr } = await auth.supabase.from(table).insert(toInsert);
    if (insErr) {
      return NextResponse.json({ error: insErr.message }, { status: 500 });
    }
    inserted = toInsert.length;
  }

  for (const upd of toUpdate) {
    const { id, ...fields } = upd;
    const { error: updErr } = await auth.supabase.from(table).update(fields).eq('id', id);
    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 500 });
    }
    updated++;
  }

  invalidateDatasetCache();
  return NextResponse.json({
    ok: true,
    inserted,
    updated,
    skipped,
    errors: parsed.errors,
    duplicates: parsed.duplicates,
  });
}
