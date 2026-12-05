'use client';

import { useMemo, useRef, useState } from 'react';
import { getSampleCsv, parseAndValidateCsv } from '../../lib/csv.js';

export default function CsvImportPanel({ term, onImportSuccess }) {
  const [importType, setImportType] = useState('courses');
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  const parsed = useMemo(() => {
    if (!csvText.trim()) return null;
    return parseAndValidateCsv(csvText, importType);
  }, [csvText, importType]);

  function handleFile(file) {
    if (!file) return;
    setFileName(file.name);
    setResult(null);
    setError('');
    const reader = new FileReader();
    reader.onload = (ev) => {
      setCsvText(String(ev.target?.result || ''));
    };
    reader.readAsText(file);
  }

  async function handleImport() {
    if (!term?.id) {
      setError('Select or create a term first before importing CSVs.');
      return;
    }
    if (!parsed || parsed.validRows.length === 0) {
      setError('No valid rows to import.');
      return;
    }

    setImporting(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/admin/csv/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          termId: term.id,
          type: importType,
          csvText,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'CSV import failed.');
      }
      setResult(data);
      if (onImportSuccess) onImportSuccess();
    } catch (err) {
      setError(err?.message || 'CSV import failed.');
    } finally {
      setImporting(false);
    }
  }

  function handleDownloadSample() {
    const content = getSampleCsv(importType);
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      importType === 'courses'
        ? 'sample_courses.csv'
        : importType === 'masters'
        ? 'sample_professors.csv'
        : 'sample_professor_course_mapping.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="admin-card">
      <div className="admin-card-header">
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>CSV Import &amp; Preview</h2>
          <p className="page-subtitle">
            Upload Courses, Professors, or a Combined Professor–Course Mapping CSV (exported from Excel) for{' '}
            <strong>{term?.name || 'selected term'}</strong>.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleDownloadSample}
          >
            Download Sample CSV
          </button>

          <div className="segmented-control">
            {[
              { key: 'courses', label: 'Courses CSV' },
              { key: 'masters', label: 'Professors CSV' },
              { key: 'mappings', label: 'Combined Mapping CSV' },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`segmented-tab ${importType === tab.key ? 'is-active' : ''}`}
                onClick={() => {
                  setImportType(tab.key);
                  setResult(null);
                  setError('');
                  setFileName('');
                  setCsvText('');
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div
        className={`csv-dropzone ${isDragOver ? 'is-dragover' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          const file = e.dataTransfer?.files?.[0];
          handleFile(file);
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          style={{ display: 'none' }}
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <div className="csv-dropzone-title">
          {fileName
            ? `Selected: ${fileName}`
            : `Drop ${
                importType === 'courses'
                  ? 'Courses'
                  : importType === 'masters'
                  ? 'Professors'
                  : 'Combined Mapping'
              } CSV here, or click to browse`}
        </div>
        <div className="csv-dropzone-hint">
          {importType === 'courses'
            ? 'Columns: name (required), code, credits, concentration, aliases'
            : importType === 'masters'
            ? 'Columns: Professor Name / name (required), title (Prof. / Dr.), email, department'
            : 'Columns: Professor Name (required), Courses (required), Title (Prof. / Dr.), Email, Department'}
        </div>
      </div>

      <div className="form-field" style={{ marginTop: 14 }}>
        <label htmlFor="csv-paste" className="form-label">
          Or paste CSV text directly
        </label>
        <textarea
          id="csv-paste"
          className="form-input"
          rows={4}
          placeholder={getSampleCsv(importType)}
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value);
            setResult(null);
            setError('');
          }}
        />
      </div>

      {error && (
        <div className="alert-banner is-error" style={{ marginTop: 14 }}>
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="alert-banner is-success" style={{ marginTop: 14 }}>
          <span>
            Import complete: <strong>{result.inserted}</strong> inserted,{' '}
            <strong>{result.updated}</strong> updated, <strong>{result.skipped}</strong> skipped
            {result.mappedCount ? (
              <>
                , <strong>{result.mappedCount}</strong> mappings saved
              </>
            ) : null}
            .
          </span>
        </div>
      )}

      {parsed && (
        <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span className="badge badge-neutral">Total: {parsed.summary.total}</span>
              <span className="badge badge-active">Valid: {parsed.summary.valid}</span>
              {parsed.summary.errorCount > 0 && (
                <span className="badge badge-cancelled">
                  Errors: {parsed.summary.errorCount}
                </span>
              )}
              {parsed.summary.duplicateCount > 0 && (
                <span className="badge badge-clash">
                  Duplicates: {parsed.summary.duplicateCount}
                </span>
              )}
            </div>

            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={importing || !parsed.ok || parsed.validRows.length === 0 || !term?.id}
              onClick={handleImport}
            >
              {importing
                ? 'Importing…'
                : `Import ${parsed.validRows.length} ${
                    importType === 'courses'
                      ? 'Courses'
                      : importType === 'masters'
                      ? 'Professors'
                      : 'Mappings'
                  }`}
            </button>
          </div>

          {(parsed.errors.length > 0 || parsed.duplicates.length > 0) && (
            <div className="table-wrap">
              <table className="data-table preview-table">
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Issue Type</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.errors.map((errItem, idx) => (
                    <tr key={`err-${idx}`} className="table-row-error">
                      <td>#{errItem.row}</td>
                      <td>
                        <span className="badge badge-cancelled">Error</span>
                      </td>
                      <td>{errItem.message}</td>
                    </tr>
                  ))}
                  {parsed.duplicates.map((dup, idx) => (
                    <tr key={`dup-${idx}`} className="table-row-error">
                      <td>#{dup.row}</td>
                      <td>
                        <span className="badge badge-clash">Duplicate</span>
                      </td>
                      <td>{dup.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {parsed.validRows.length > 50 && (
                <p className="page-subtitle" style={{ padding: '8px 12px', margin: 0 }}>
                  Showing first 50 of {parsed.validRows.length} valid rows.
                </p>
              )}
            </div>
          )}

          {parsed.validRows.length > 0 && (
            <div className="table-wrap">
              <table className="data-table preview-table">
                <thead>
                  {importType === 'courses' ? (
                    <tr>
                      <th>Name</th>
                      <th>Code</th>
                      <th>Credits</th>
                      <th>Concentration</th>
                      <th>Aliases</th>
                    </tr>
                  ) : importType === 'masters' ? (
                    <tr>
                      <th>Title</th>
                      <th>Professor Name</th>
                      <th>Email</th>
                      <th>Department</th>
                    </tr>
                  ) : (
                    <tr>
                      <th>Title</th>
                      <th>Professor Name</th>
                      <th>Course</th>
                      <th>Email</th>
                      <th>Department</th>
                    </tr>
                  )}
                </thead>
                <tbody>
                  {parsed.validRows.slice(0, 50).map((row, idx) =>
                    importType === 'courses' ? (
                      <tr key={idx} className="table-row-new">
                        <td style={{ fontWeight: 600 }}>{row.name}</td>
                        <td>{row.code || '—'}</td>
                        <td>{row.credits ?? '—'}</td>
                        <td>{row.concentration || '—'}</td>
                        <td>{row.aliases?.length ? row.aliases.join(', ') : '—'}</td>
                      </tr>
                    ) : importType === 'masters' ? (
                      <tr key={idx} className="table-row-new">
                        <td>{row.title || '—'}</td>
                        <td style={{ fontWeight: 600 }}>{row.name}</td>
                        <td>{row.email || '—'}</td>
                        <td>{row.department || '—'}</td>
                      </tr>
                    ) : (
                      <tr key={idx} className="table-row-new">
                        <td>{row.title || '—'}</td>
                        <td style={{ fontWeight: 600 }}>{row.professorName}</td>
                        <td>{row.courseName}</td>
                        <td>{row.email || '—'}</td>
                        <td>{row.department || '—'}</td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
              {parsed.validRows.length > 50 && (
                <p className="page-subtitle" style={{ padding: '8px 12px', margin: 0 }}>
                  Showing first 50 of {parsed.validRows.length} valid rows.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
