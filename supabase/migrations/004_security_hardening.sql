-- ============================================================
-- 004_security_hardening.sql
-- Restrict anon PostgREST access to masters.email via column-level GRANT
-- ============================================================

REVOKE SELECT ON public.masters FROM anon;
GRANT SELECT (id, term_id, name, title, department, created_at, updated_at) ON public.masters TO anon;
