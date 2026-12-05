// ============================================================
// lib/constraints.js — Personal Clash Constraint Extractor
// Deterministic pure-JS fallback + optional Gemini 2.5 Flash
// ============================================================

import { SECTIONS } from './config.js';

const KEEP_INTENT_RE = /\b(eval(?:uation)?|quiz|exam|test|mid\s*term|end\s*term|ed\s*term|must\s*(?:attend|keep)|keep|attend|important|mandatory|can'?t\s*miss|cannot\s*miss)\b/i;

function parseTimeTokenToMinutes(token) {
  const m = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\s*$/i.exec(String(token || ''));
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = m[2] ? parseInt(m[2], 10) : 0;
  const ampm = m[3] ? m[3].toLowerCase() : null;
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  if (ampm) {
    h = h % 12;
    if (ampm === 'pm') h += 12;
  } else if (h >= 1 && h <= 7) {
    // Academic hours 1..7 without am/pm are afternoon/evening
    h += 12;
  }
  return h * 60 + min;
}

function formatMinShort(min) {
  const h24 = Math.floor(min / 60);
  const m = min % 60;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h12} ${ampm}` : `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

/**
 * Pure-JS deterministic constraint extractor from natural-language prompt.
 */
export function parseConstraintsFallback(prompt, availableCourses = []) {
  const text = String(prompt || '').trim();
  const lower = text.toLowerCase();

  const mustKeepCourses = [];
  if (text && Array.isArray(availableCourses) && availableCourses.length > 0) {
    const hasKeepIntent = KEEP_INTENT_RE.test(text);
    for (const rawCourse of availableCourses) {
      const courseName = typeof rawCourse === 'string' ? rawCourse : rawCourse?.name;
      if (!courseName) continue;
      const fullLower = courseName.toLowerCase().trim();
      const baseLower = courseName.replace(/\s*\([^)]*\)\s*/g, '').toLowerCase().trim();

      const matched =
        (fullLower && lower.includes(fullLower)) ||
        (baseLower && baseLower.length >= 3 && lower.includes(baseLower));

      if (matched) {
        // Avoid adding if explicitly preceded by "skip <course>"
        const escapedBase = baseLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const skipRe = new RegExp(`\\b(?:skip|drop|move)\\s+${escapedBase}`, 'i');
        if (!skipRe.test(text) && (hasKeepIntent || availableCourses.length <= 5)) {
          if (!mustKeepCourses.includes(courseName)) {
            mustKeepCourses.push(courseName);
          }
        }
      }
    }
  }

  let avoidBeforeMin = null;
  // Specific avoided morning slot: "can't attend 9 am", "no 9 am", "not at 9 am"
  const cantAtMatch = /(?:can'?t|cannot|unable\s+to|won'?t|don'?t\s+want\s+to|no|skip|avoid)\s+(?:attend|make\s+it|do|come|take)?\s*(?:at\s+)?(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm))/i.exec(text);
  // Range boundary: "not before 11 am", "after 11 am", "only after 11:15 am"
  const afterMatch = /(?:not\s+before|only\s+after|after|starting\s+(?:at|from))\s+(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm))/i.exec(text);

  if (afterMatch) {
    avoidBeforeMin = parseTimeTokenToMinutes(afterMatch[1]);
  } else if (cantAtMatch) {
    const tMin = parseTimeTokenToMinutes(cantAtMatch[1]);
    if (tMin !== null) {
      // +1 so a class starting exactly at that hour (e.g. 9:00 AM = 540) is excluded
      avoidBeforeMin = tMin + 1;
    }
  }

  let avoidAfterMin = null;
  const beforeEndMatch = /(?:not\s+after|leave\s+by|done\s+by|before|until)\s+(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm))/i.exec(text);
  if (beforeEndMatch) {
    avoidAfterMin = parseTimeTokenToMinutes(beforeEndMatch[1]);
  }

  const preferredSections = [];
  const secGroupRe = /\bsec(?:tion)?s?\s+([A-H](?:\s*(?:,|\/|&|\bor\b|\band\b)\s*[A-H])*)/gi;
  let sm;
  while ((sm = secGroupRe.exec(text)) !== null) {
    const letters = sm[1].toUpperCase().match(/[A-H]/g) || [];
    for (const l of letters) {
      if (SECTIONS.includes(l) && !preferredSections.includes(l)) {
        preferredSections.push(l);
      }
    }
  }

  const parts = [];
  if (mustKeepCourses.length > 0) parts.push(`Keep: ${mustKeepCourses.join(', ')}`);
  if (avoidBeforeMin !== null) {
    const displayMin = avoidBeforeMin % 5 === 1 ? avoidBeforeMin - 1 : avoidBeforeMin;
    parts.push(avoidBeforeMin % 5 === 1 ? `Avoid ${formatMinShort(displayMin)}` : `After ${formatMinShort(displayMin)}`);
  }
  if (avoidAfterMin !== null) parts.push(`Before ${formatMinShort(avoidAfterMin)}`);
  if (preferredSections.length > 0) parts.push(`Prefer Sec ${preferredSections.join('/')}`);

  return {
    mustKeepCourses,
    avoidBeforeMin,
    avoidAfterMin,
    preferredSections,
    summary: parts.length > 0 ? parts.join(' · ') : 'No specific constraints detected',
  };
}

/**
 * Extract structured clash constraints using Gemini 2.5 Flash when GEMINI_API_KEY
 * is configured, falling back gracefully to parseConstraintsFallback.
 */
export async function extractConstraintsWithGemini(prompt, availableCourses = []) {
  const apiKey = typeof process !== 'undefined' ? process.env?.GEMINI_API_KEY?.trim() : '';
  if (!apiKey) {
    return {
      source: 'fallback',
      constraints: parseConstraintsFallback(prompt, availableCourses),
    };
  }

  const courseList = (availableCourses || [])
    .map(c => (typeof c === 'string' ? c : c?.name))
    .filter(Boolean);

  const systemPrompt = [
    'You extract student timetable constraints into strict JSON.',
    `Available courses in this clash/day: ${JSON.stringify(courseList)}.`,
    'Return ONLY a JSON object with keys:',
    '- mustKeepCourses: array of exact course names from the available courses list that the student wants to keep/prioritize (e.g. evaluation, quiz, exam, mandatory).',
    '- avoidBeforeMin: integer minutes since midnight (e.g. 9:00 AM avoided => 541, "not before 11 AM" => 660), or null.',
    '- avoidAfterMin: integer minutes since midnight (e.g. "not after 5 PM" => 1020), or null.',
    '- preferredSections: array of uppercase section letters A-H, or [].',
    '- summary: short plain-English summary under 80 chars.',
  ].join('\n');

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\nStudent request: "${String(prompt || '').trim()}"` }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0,
        },
      }),
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      throw new Error(`Gemini HTTP ${res.status}`);
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) throw new Error('Empty Gemini response');

    const parsed = JSON.parse(rawText);
    const mustKeepCourses = Array.isArray(parsed.mustKeepCourses)
      ? parsed.mustKeepCourses.filter(c => typeof c === 'string' && c.trim())
      : [];
    const avoidBeforeMin = typeof parsed.avoidBeforeMin === 'number' && Number.isFinite(parsed.avoidBeforeMin)
      ? parsed.avoidBeforeMin
      : null;
    const avoidAfterMin = typeof parsed.avoidAfterMin === 'number' && Number.isFinite(parsed.avoidAfterMin)
      ? parsed.avoidAfterMin
      : null;
    const preferredSections = Array.isArray(parsed.preferredSections)
      ? parsed.preferredSections
          .map(s => String(s || '').toUpperCase().trim())
          .filter(s => SECTIONS.includes(s))
      : [];
    const summary = typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim()
      : parseConstraintsFallback(prompt, availableCourses).summary;

    return {
      source: 'gemini',
      constraints: {
        mustKeepCourses,
        avoidBeforeMin,
        avoidAfterMin,
        preferredSections,
        summary,
      },
    };
  } catch {
    return {
      source: 'fallback',
      constraints: parseConstraintsFallback(prompt, availableCourses),
    };
  }
}
