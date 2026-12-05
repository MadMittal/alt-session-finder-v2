// ============================================================
// lib/csv.js — Pure-JS RFC 4180 CSV Parser & Validator
// Supports `courses`, `masters` (professors), and `mappings` (combined side-by-side)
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

function parseTitleAndName(rawName, explicitTitle) {
  let cleanName = String(rawName || '').trim();
  let title = explicitTitle !== undefined && explicitTitle !== null ? String(explicitTitle).trim() : '';

  const prefixMatch = /^(prof\.?|professor|dr\.?|doctor)\s+(.+)$/i.exec(cleanName);
  if (prefixMatch) {
    const rawPrefix = prefixMatch[1].toLowerCase();
    if (!title) {
      title = rawPrefix.startsWith('dr') || rawPrefix.startsWith('doc') ? 'Dr.' : 'Prof.';
    }
    cleanName = prefixMatch[2].trim();
  }

  if (title) {
    const tLow = title.toLowerCase();
    if (tLow === 'none' || tLow === '-') title = '';
    else if (tLow.startsWith('dr') || tLow.startsWith('doc')) title = 'Dr.';
    else if (tLow.startsWith('prof')) title = 'Prof.';
  } else {
    title = 'Prof.';
  }

  return { title, name: cleanName };
}

export function getSampleCsv(type) {
  if (type === 'courses') {
    return [
      'name,code,credits,concentration,aliases',
      'Digital Marketing,MKT-301,2,Marketing,DM|aparna',
      'B2B Marketing,MKT-302,2,Marketing,ashish|harsh',
      'Macro Economics,ECO-301,2,Economics,garima|kunal',
    ].join('\n');
  }
  if (type === 'masters') {
    return [
      'title,professor name,email,department',
      'Prof.,Ashish,ashish@mastersunion.org,Marketing',
      'Prof.,Harsh,harsh@mastersunion.org,Marketing',
      'Dr.,Garima,garima@mastersunion.org,Economics',
    ].join('\n');
  }
  return [
    'Title,Professor Name,Courses,Email,Department',
    'Prof.,Ashish,B2B Marketing,ashish@mastersunion.org,Marketing',
    'Prof.,Harsh,B2B Marketing,harsh@mastersunion.org,Marketing',
    'Dr.,Garima,Macro Economics,garima@mastersunion.org,Economics',
  ].join('\n');
}

/**
 * Parse and validate CSV text for `courses`, `masters`, or `mappings`.
 * Returns structured preview, normalized rows, duplicates, and row-level errors.
 */
export function parseAndValidateCsv(csvText, type) {
  if (type !== 'courses' && type !== 'masters' && type !== 'mappings') {
    return {
      ok: false,
      type,
      headers: [],
      validRows: [],
      errors: [{ row: 0, message: `Unsupported CSV import type "${type}". Expected "courses", "masters", or "mappings".` }],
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
  const colIdx = (aliases) => headers.findIndex(h => aliases.includes(h));

  const dataRows = matrix.slice(1);
  const seenNames = new Set();
  const validRows = [];
  const errors = [];
  const duplicates = [];

  if (type === 'courses') {
    const nameIdx = colIdx(['name', 'course_name', 'course', 'courses', 'subject', 'subject_name']);
    if (nameIdx < 0) {
      return {
        ok: false,
        type,
        headers: rawHeaders,
        validRows: [],
        errors: [{ row: 1, message: 'Missing required "name" or "Courses" header column.' }],
        duplicates: [],
        summary: { total: dataRows.length, valid: 0, errorCount: 1, duplicateCount: 0 },
      };
    }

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
  } else if (type === 'masters') {
    const nameIdx = colIdx(['name', 'master_name', 'master', 'professor_name', 'professor', 'prof_name', 'prof', 'faculty_name', 'faculty']);
    if (nameIdx < 0) {
      return {
        ok: false,
        type,
        headers: rawHeaders,
        validRows: [],
        errors: [{ row: 1, message: 'Missing required "Professor Name" or "name" header column.' }],
        duplicates: [],
        summary: { total: dataRows.length, valid: 0, errorCount: 1, duplicateCount: 0 },
      };
    }

    const titleIdx = colIdx(['title', 'prefix', 'salutation']);
    const emailIdx = colIdx(['email', 'mail']);
    const deptIdx = colIdx(['department', 'dept', 'area']);

    dataRows.forEach((r, idx) => {
      const rowNum = idx + 2;
      const parsedName = parseTitleAndName(r[nameIdx], titleIdx >= 0 ? r[titleIdx] : undefined);
      if (!parsedName.name) {
        errors.push({ row: rowNum, message: 'Professor/Master name is empty.' });
        return;
      }

      const lower = parsedName.name.toLowerCase();
      if (seenNames.has(lower)) {
        duplicates.push({ row: rowNum, name: parsedName.name, message: `Duplicate professor "${parsedName.name}" in CSV.` });
        return;
      }
      seenNames.add(lower);

      const email = emailIdx >= 0 && r[emailIdx] ? r[emailIdx] : null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errors.push({ row: rowNum, message: `Invalid email "${email}" for "${parsedName.name}".` });
        return;
      }

      validRows.push({
        title: parsedName.title,
        name: parsedName.name,
        email,
        department: deptIdx >= 0 && r[deptIdx] ? r[deptIdx] : null,
      });
    });
  } else {
    // Combined side-by-side mapping CSV: Professor Name + Courses
    const profIdx = colIdx(['professor_name', 'professor', 'prof_name', 'prof', 'master_name', 'master', 'faculty_name', 'faculty', 'name']);
    const courseIdx = colIdx(['course', 'courses', 'course_name', 'subject', 'subject_name']);
    if (profIdx < 0 || courseIdx < 0) {
      return {
        ok: false,
        type,
        headers: rawHeaders,
        validRows: [],
        errors: [{
          row: 1,
          message: 'Combined mapping CSV requires both a "Professor Name" (or "Master Name") column and a "Courses" (or "Course") column.',
        }],
        duplicates: [],
        summary: { total: dataRows.length, valid: 0, errorCount: 1, duplicateCount: 0 },
      };
    }

    const titleIdx = colIdx(['title', 'prefix', 'salutation']);
    const emailIdx = colIdx(['email', 'mail']);
    const deptIdx = colIdx(['department', 'dept', 'area']);
    const codeIdx = colIdx(['code', 'course_code']);

    dataRows.forEach((r, idx) => {
      const rowNum = idx + 2;
      const parsedProf = parseTitleAndName(r[profIdx], titleIdx >= 0 ? r[titleIdx] : undefined);
      const courseName = String(r[courseIdx] || '').trim();

      if (!parsedProf.name) {
        errors.push({ row: rowNum, message: 'Professor Name is empty.' });
        return;
      }
      if (!courseName) {
        errors.push({ row: rowNum, message: `Course is empty for "${parsedProf.name}".` });
        return;
      }

      const lowerProf = parsedProf.name.toLowerCase();
      if (seenNames.has(lowerProf)) {
        duplicates.push({
          row: rowNum,
          name: parsedProf.name,
          message: `Duplicate professor "${parsedProf.name}" in mapping CSV (each professor maps to 1 course per term).`,
        });
        return;
      }
      seenNames.add(lowerProf);

      const email = emailIdx >= 0 && r[emailIdx] ? r[emailIdx] : null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errors.push({ row: rowNum, message: `Invalid email "${email}" for "${parsedProf.name}".` });
        return;
      }

      validRows.push({
        title: parsedProf.title,
        professorName: parsedProf.name,
        courseName,
        code: codeIdx >= 0 && r[codeIdx] ? r[codeIdx] : null,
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
