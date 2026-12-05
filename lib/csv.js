// ============================================================
// lib/csv.js — Pure-JS RFC 4180 CSV Parser & Validator
// Supports `courses` (name required; code, credits, concentration, aliases)
// and `masters` (name required; email, department)
// ============================================================

/** Parse raw CSV text into a 2D array of trimmed strings. */
export function parseCsvMatrix(csvText) {
  const input = String(csvText || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  // Drop completely empty trailing/blank lines
  return rows.filter(r => r.some(cell => cell !== ''));
}

function normalizeHeader(h) {
  return String(h || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function parseAliases(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[;|,]/)
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * Parse and validate CSV text for either `courses` or `masters`.
 * Returns structured preview, normalized rows, duplicates, and row-level errors.
 */
export function parseAndValidateCsv(csvText, type) {
  if (type !== 'courses' && type !== 'masters') {
    return {
      ok: false,
      type,
      headers: [],
      validRows: [],
      errors: [{ row: 0, message: `Unsupported CSV import type "${type}". Expected "courses" or "masters".` }],
      duplicates: [],
      summary: { total: 0, valid: 0, errorCount: 1, duplicateCount: 0 },
    };
  }

  const matrix = parseCsvMatrix(csvText);
  if (matrix.length === 0) {
    return {
      ok: false,
      type,
      headers: [],
      validRows: [],
      errors: [{ row: 0, message: 'CSV file is empty.' }],
      duplicates: [],
      summary: { total: 0, valid: 0, errorCount: 1, duplicateCount: 0 },
    };
  }

  const rawHeaders = matrix[0];
  const headers = rawHeaders.map(normalizeHeader);
  const nameIdx = headers.findIndex(h => h === 'name' || h === 'course_name' || h === 'master_name' || h === 'faculty_name');

  if (nameIdx < 0) {
    return {
      ok: false,
      type,
      headers: rawHeaders,
      validRows: [],
      errors: [{ row: 1, message: 'Missing required "name" header column.' }],
      duplicates: [],
      summary: { total: Math.max(0, matrix.length - 1), valid: 0, errorCount: 1, duplicateCount: 0 },
    };
  }

  const dataRows = matrix.slice(1);
  const seenNames = new Set();
  const validRows = [];
  const errors = [];
  const duplicates = [];

  const colIdx = (aliases) => headers.findIndex(h => aliases.includes(h));

  if (type === 'courses') {
    const codeIdx = colIdx(['code', 'course_code']);
    const creditsIdx = colIdx(['credits', 'credit']);
    const concIdx = colIdx(['concentration', 'track', 'area']);
    const aliasesIdx = colIdx(['aliases', 'alias']);

    dataRows.forEach((r, idx) => {
      const rowNum = idx + 2;
      const name = String(r[nameIdx] || '').trim();
      if (!name) {
        errors.push({ row: rowNum, message: 'Course "name" is empty.' });
        return;
      }

      const lower = name.toLowerCase();
      if (seenNames.has(lower)) {
        duplicates.push({ row: rowNum, name, message: `Duplicate course "${name}" in CSV.` });
        return;
      }
      seenNames.add(lower);

      let credits = null;
      if (creditsIdx >= 0 && r[creditsIdx]) {
        const num = Number(r[creditsIdx]);
        if (Number.isNaN(num) || num < 0) {
          errors.push({ row: rowNum, message: `Invalid credits value "${r[creditsIdx]}" for "${name}".` });
          return;
        }
        credits = num;
      }

      validRows.push({
        name,
        code: codeIdx >= 0 && r[codeIdx] ? r[codeIdx] : null,
        credits,
        concentration: concIdx >= 0 && r[concIdx] ? r[concIdx] : null,
        aliases: aliasesIdx >= 0 ? parseAliases(r[aliasesIdx]) : [],
      });
    });
  } else {
    const emailIdx = colIdx(['email', 'mail']);
    const deptIdx = colIdx(['department', 'dept', 'area']);

    dataRows.forEach((r, idx) => {
      const rowNum = idx + 2;
      const name = String(r[nameIdx] || '').trim();
      if (!name) {
        errors.push({ row: rowNum, message: 'Master "name" is empty.' });
        return;
      }

      const lower = name.toLowerCase();
      if (seenNames.has(lower)) {
        duplicates.push({ row: rowNum, name, message: `Duplicate master "${name}" in CSV.` });
        return;
      }
      seenNames.add(lower);

      const email = emailIdx >= 0 && r[emailIdx] ? r[emailIdx] : null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errors.push({ row: rowNum, message: `Invalid email "${email}" for "${name}".` });
        return;
      }

      validRows.push({
        name,
        email,
        department: deptIdx >= 0 && r[deptIdx] ? r[deptIdx] : null,
      });
    });
  }

  return {
    ok: errors.length === 0,
    type,
    headers: rawHeaders,
    validRows,
    errors,
    duplicates,
    summary: {
      total: dataRows.length,
      valid: validRows.length,
      errorCount: errors.length,
      duplicateCount: duplicates.length,
    },
  };
}
