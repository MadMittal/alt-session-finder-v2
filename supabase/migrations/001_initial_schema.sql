-- ============================================================
-- 001_initial_schema.sql
-- Alt Session Finder v2 — Core Schema, RLS & Seed Data
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Terms (each academic term has its own schedule & zoom sheet config)
CREATE TABLE IF NOT EXISTS terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text,
  schedule_sheet_id text NOT NULL,
  schedule_tab_name text NOT NULL DEFAULT 'C7 PreLMS T3',
  zoom_sheet_id text,
  zoom_tab_name text,
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- At most one active term at any time
CREATE UNIQUE INDEX IF NOT EXISTS terms_single_active_idx
  ON terms (is_active)
  WHERE is_active = true;

-- 2. App Settings (singleton id = 1)
CREATE TABLE IF NOT EXISTS app_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  show_quizzes boolean NOT NULL DEFAULT false,
  show_tests boolean NOT NULL DEFAULT false,
  show_edterm boolean NOT NULL DEFAULT false,
  show_zoom_links boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Courses (scoped per term)
CREATE TABLE IF NOT EXISTS courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id uuid NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
  name text NOT NULL,
  code text,
  credits numeric,
  concentration text,
  aliases text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS courses_term_lower_name_idx
  ON courses (term_id, lower(name));

-- 4. Masters / Faculty (scoped per term)
CREATE TABLE IF NOT EXISTS masters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id uuid NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text,
  department text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS masters_term_lower_name_idx
  ON masters (term_id, lower(name));

-- 5. Course <-> Master Mappings (one primary master per course per term)
CREATE TABLE IF NOT EXISTS course_master_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id uuid NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  master_id uuid NOT NULL REFERENCES masters(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT course_master_mappings_term_course_unique UNIQUE (term_id, course_id)
);

-- 6. Admin Users (links to Supabase Auth users)
CREATE TABLE IF NOT EXISTS admin_users (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  role text NOT NULL DEFAULT 'admin',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- Row-Level Security (RLS)
-- ============================================================

ALTER TABLE terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE masters ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_master_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;

-- Public read policies (non-sensitive catalog & active config)
DROP POLICY IF EXISTS "Public read terms" ON terms;
CREATE POLICY "Public read terms"
  ON terms FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Public read app_settings" ON app_settings;
CREATE POLICY "Public read app_settings"
  ON app_settings FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Public read courses" ON courses;
CREATE POLICY "Public read courses"
  ON courses FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Public read masters" ON masters;
CREATE POLICY "Public read masters"
  ON masters FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Public read course_master_mappings" ON course_master_mappings;
CREATE POLICY "Public read course_master_mappings"
  ON course_master_mappings FOR SELECT
  USING (true);

-- Admin users can read their own admin_users row (never public)
DROP POLICY IF EXISTS "Admin read own membership" ON admin_users;
CREATE POLICY "Admin read own membership"
  ON admin_users FOR SELECT
  USING (auth.uid() = user_id);

-- Admin-only write policies
DROP POLICY IF EXISTS "Admin insert terms" ON terms;
CREATE POLICY "Admin insert terms"
  ON terms FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admin update terms" ON terms;
CREATE POLICY "Admin update terms"
  ON terms FOR UPDATE
  USING (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admin delete terms" ON terms;
CREATE POLICY "Admin delete terms"
  ON terms FOR DELETE
  USING (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admin insert app_settings" ON app_settings;
CREATE POLICY "Admin insert app_settings"
  ON app_settings FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admin update app_settings" ON app_settings;
CREATE POLICY "Admin update app_settings"
  ON app_settings FOR UPDATE
  USING (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admin insert courses" ON courses;
CREATE POLICY "Admin insert courses"
  ON courses FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admin update courses" ON courses;
CREATE POLICY "Admin update courses"
  ON courses FOR UPDATE
  USING (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admin delete courses" ON courses;
CREATE POLICY "Admin delete courses"
  ON courses FOR DELETE
  USING (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admin insert masters" ON masters;
CREATE POLICY "Admin insert masters"
  ON masters FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admin update masters" ON masters;
CREATE POLICY "Admin update masters"
  ON masters FOR UPDATE
  USING (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admin delete masters" ON masters;
CREATE POLICY "Admin delete masters"
  ON masters FOR DELETE
  USING (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admin insert course_master_mappings" ON course_master_mappings;
CREATE POLICY "Admin insert course_master_mappings"
  ON course_master_mappings FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admin update course_master_mappings" ON course_master_mappings;
CREATE POLICY "Admin update course_master_mappings"
  ON course_master_mappings FOR UPDATE
  USING (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admin delete course_master_mappings" ON course_master_mappings;
CREATE POLICY "Admin delete course_master_mappings"
  ON course_master_mappings FOR DELETE
  USING (EXISTS (SELECT 1 FROM admin_users WHERE user_id = auth.uid()));

-- Table Grants for PostgREST roles (RLS enforces row-level access)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT ON public.terms, public.app_settings, public.courses, public.masters, public.course_master_mappings
  TO anon, authenticated;

GRANT INSERT, UPDATE, DELETE ON public.terms, public.app_settings, public.courses, public.masters, public.course_master_mappings
  TO authenticated;

GRANT SELECT ON public.admin_users
  TO authenticated;

GRANT ALL ON public.terms, public.app_settings, public.courses, public.masters, public.course_master_mappings, public.admin_users
  TO service_role;

-- ============================================================
-- Seed Data
-- ============================================================

INSERT INTO app_settings (id, show_quizzes, show_tests, show_edterm, show_zoom_links)
VALUES (1, false, false, false, true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO terms (name, code, schedule_sheet_id, schedule_tab_name, zoom_sheet_id, zoom_tab_name, is_active)
SELECT
  'Term 3',
  'T3',
  '1esfFF_aoab5VoxNUg7IWLqYgwO-sEJUDtVIQ1k78Olk',
  'C7 PreLMS T3',
  '1q0bLvItgsp4pa79oON8qV8FHS5Z6vVhOwKy43jfi-ao',
  'Term 3 Zoom links',
  true
WHERE NOT EXISTS (
  SELECT 1 FROM terms WHERE is_active = true
);
