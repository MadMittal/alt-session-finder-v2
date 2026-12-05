// ============================================================
// lib/constraints.js — Personal Clash Constraint Extractor
// Deterministic pure-JS fallback + optional Gemini 2.5 Flash
// ============================================================

import { SECTIONS } from './config.js';

const POSITIVE_KEEP_INTENT_RE = /\b(eval(?:uation)?|quiz|exam|test|mid\s*term|end\s*term|ed\s*term|must\s*(?:attend|keep)|keep|important|mandatory|can'?t\s*miss|cannot\s*miss)\b/i;
const POSITIVE_ATTEND_RE = /(?<!\b(?:can'?t|cannot|don'?t|do\s+not|won'?t|not|unable\s+to)\s+)\battend\b/i;

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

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

function hasNegativePrefixBeforeMatch(text, matchIndex) {
  const prefix = text.slice(Math.max(0, matchIndex - 40), matchIndex);
  return /\b(?:can'?t|cannot|don'?t|do\s+not|won'?t|unable\s+to|avoid|skip|drop|move|not\s+(?:able\s+to\s+)?)\s*(?:attend|make\s+it\s+to|take|keep|do)?\s*$/i.test(prefix);
}

/**
 * Pure-JS deterministic constraint extractor from natural-language prompt.
 */
export function parseConstraintsFallback(prompt, availableCourses = []) {
  const text = String(prompt || '').trim();

  const mustKeepCourses = [];
  if (text && Array.isArray(availableCourses) && availableCourses.length > 0) {
    const hasPositiveIntent = POSITIVE_KEEP_INTENT_RE.test(text) || POSITIVE_ATTEND_RE.test(text);
    const normalizedList = availableCourses
      .map(c => (typeof c === 'string' ? c : c?.name))
      .filter(Boolean);

    const matchedFullBases = new Set();

    // Pass 1: Exact full-name word-boundary matches (prevents sibling-prof bleed)
    for (const courseName of normalizedList) {
      const fullTrim = courseName.trim();
      const fullRx = new RegExp(`(?<!\\w)${escapeRegex(fullTrim)}(?!\\w)`, 'i');
      const m = fullRx.exec(text);
      if (m) {
        const baseLower = fullTrim.replace(/\s*\([^)]*\)\s*/g, '').toLowerCase().trim();
        matchedFullBases.add(baseLower);
        if (!hasNegativePrefixBeforeMatch(text, m.index) && (hasPositiveIntent || normalizedList.length <= 5)) {
          if (!mustKeepCourses.includes(courseName)) mustKeepCourses.push(courseName);
        }
      }
    }

    // Pass 2: Base-name word-boundary matches (only when no qualified full match claimed that base)
    for (const courseName of normalizedList) {
      if (mustKeepCourses.includes(courseName)) continue;
      const baseName = courseName.replace(/\s*\([^)]*\)\s*/g, '').trim();
      const baseLower = baseName.toLowerCase();
      if (baseLower.length < 3 || matchedFullBases.has(baseLower)) continue;

      const baseRx = new RegExp(`\\b${escapeRegex(baseName)}\\b`, 'i');
      const m = baseRx.exec(text);
      if (m) {
        if (!hasNegativePrefixBeforeMatch(text, m.index) && (hasPositiveIntent || normalizedList.length <= 5)) {
          mustKeepCourses.push(courseName);
        }
      }
    }
  }

  let avoidBeforeMin = null;
  let avoidBeforeLabel = null;

  // Range boundary first: "can't attend before 11 am", "not before 11 am", "only after 11 am", "after 11 am"
  const afterMatch = /(?:(?:can'?t|cannot|unable\s+to|won'?t|don'?t)\s+(?:attend|make\s+it|come|do)\s+before|not\s+before|only\s+after|(?<!\bnot\s+)after|starting\s+(?:at|from))\s+(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm))/i.exec(text);
  // Specific avoided slot: "can't attend 9 am", "no 9 am", "skip 9 am"
  const cantAtMatch = /(?:can'?t|cannot|unable\s+to|won'?t|don'?t\s+want\s+to|no|skip|avoid)\s+(?:attend|make\s+it|do|come|take)?\s*(?:at\s+)?(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm))/i.exec(text);

  if (afterMatch) {
    const tMin = parseTimeTokenToMinutes(afterMatch[1]);
    if (tMin !== null) {
      avoidBeforeMin = tMin;
      avoidBeforeLabel = `After ${formatMinShort(tMin)}`;
    }
  } else if (cantAtMatch) {
    const tMin = parseTimeTokenToMinutes(cantAtMatch[1]);
    if (tMin !== null) {
      avoidBeforeMin = tMin + 1;
      avoidBeforeLabel = `Avoid ${formatMinShort(tMin)}`;
    }
  }

  let avoidAfterMin = null;
  // Strip any matched avoidBefore phrase so "can't attend before 11 am" never triggers avoidAfterMin
  const textForAfter = afterMatch ? text.replace(afterMatch[0], ' ') : text;
  const beforeEndMatch = /(?:not\s+after|leave\s+by|done\s+by|before|until)\s+(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm))/i.exec(textForAfter);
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
  if (avoidBeforeLabel) parts.push(avoidBeforeLabel);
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
    '- mustKeepCourses: array of exact course names from the available courses list that the student wants to keep/prioritize (e.g. evaluation, quiz, exam, mandatory). Never include courses the student wants to skip or cannot attend.',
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
