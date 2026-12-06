---
description: Domain, scheduling, Google Sheets, Supabase, and UX invariants for Alt Session Finder v2.
---

# Alt Session Finder v2 — Project Guardrails

1. **Original Repo Is Read-Only:** Never modify, overwrite, or delete files in `../Auto clash finder v1`.
2. **Multi-Professor Separation:** Never collapse different professors teaching the same course into one undifferentiated alternate pool. Preserve `baseCourse`, `master`, and `masterKey`; qualify multi-professor courses as `Course (Title Name)` in `buildDataset`, while using `baseCourse` for Zoom link matching.
3. **Universal Clash Resolution & Temporal Priority:**
   - Keep clash solving 100% deterministic in `lib/query.js` (do not use LLMs for schedule math).
   - Rank 0-clash plans by temporal horizon (`Same Day` > `1–2 Days` > `This Week` > `Far Future`) so bounded 2-hop same-day chain swaps outrank far-future direct swaps.
   - Enforce mutual non-overlap across all chosen alternates in 3+/N-way clashes and pass `reservedSlots` sequentially across multi-cluster days so resolving one clash never creates another.
4. **Google Sheets Tab Isolation:** `/gviz/tq?sheet=<tab>` silently falls back to the first tab if `<tab>` is missing. Always validate the requested tab name against `xl/workbook.xml` and never read or expose `Sheet1` (which may contain host credentials).
5. **Supabase PostgREST Grants:** SQL migrations creating tables must include explicit `GRANT` statements for `anon`, `authenticated`, and `service_role` alongside RLS policies. To hide columns (e.g. `masters.email`) from `anon`, use column-level `GRANT SELECT (col1, col2, ...)` rather than `REVOKE SELECT (col)` after a table-level grant.
6. **Student UX & Branding:** Show the #1 Best Plan above the fold with explicit `Session #N` pills and chronological steps; collapse secondary options behind progressive disclosure. Render `public/masters-union-logo.png` in its original colors (no `brightness(0)` inversion).
