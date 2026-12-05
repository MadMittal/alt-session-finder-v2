-- ============================================================
-- 003_master_title_prefix.sql
-- Add configurable title prefix ('Prof.', 'Dr.', or '') to masters
-- ============================================================

ALTER TABLE masters
  ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT 'Prof.';
