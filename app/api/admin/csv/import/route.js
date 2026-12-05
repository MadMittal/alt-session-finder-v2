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

  const parsed = parseAndValidateCsv(csvText, type);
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
          : existing.email !== item.email || existing.department !== item.department;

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
