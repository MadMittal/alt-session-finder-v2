-- ============================================================
-- 004_security_hardening.sql
-- Restrict anon PostgREST access to masters.email
-- ============================================================

REVOKE SELECT (email) ON public.masters FROM anon;
