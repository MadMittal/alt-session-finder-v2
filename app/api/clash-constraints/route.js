import { NextResponse } from 'next/server';
import { extractConstraintsWithGemini } from '../../../lib/constraints.js';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400 });
  }

  const prompt = String(body?.prompt || '').trim();
  if (!prompt) {
    return NextResponse.json({ ok: false, error: 'Prompt is required.' }, { status: 400 });
  }
  if (prompt.length > 500) {
    return NextResponse.json({ ok: false, error: 'Prompt must be 500 characters or fewer.' }, { status: 400 });
  }

  const courses = Array.isArray(body?.courses) ? body.courses.slice(0, 50) : [];
  const { source, constraints } = await extractConstraintsWithGemini(prompt, courses);

  return NextResponse.json(
    {
      ok: true,
      source,
      constraints,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
