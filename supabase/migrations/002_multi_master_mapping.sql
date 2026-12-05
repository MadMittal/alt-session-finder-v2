-- ============================================================
-- 002_multi_master_mapping.sql
-- Allow multiple Masters (faculty) to map to the same Course
-- within a term, while each Master maps to at most 1 Course.
-- ============================================================

ALTER TABLE course_master_mappings
  DROP CONSTRAINT IF EXISTS course_master_mappings_term_course_unique;

ALTER TABLE course_master_mappings
  DROP CONSTRAINT IF EXISTS course_master_mappings_term_master_unique;

ALTER TABLE course_master_mappings
  ADD CONSTRAINT course_master_mappings_term_master_unique UNIQUE (term_id, master_id);
