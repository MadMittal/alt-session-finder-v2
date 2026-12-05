# Alt Session Finder v2 — Masters' Union

A modern Next.js 14 (App Router) + Supabase timetable navigator, clash resolver, and Zoom session finder for Masters' Union cohorts.

---

## Key Features

### Student Experience
- **Section Timetable & Clash Highlighting:** Pick your section (`A`–`H`, persisted in `localStorage`) and filter by Today & Tomorrow, Next 7 Days, Next 15 Days, or All. Overlapping sessions are automatically grouped and flagged.
- **One-Tap Clash Resolver:** Evaluates overlapping session clusters, recommends the optimal keep-vs-skip plan (preserving Quizzes, End-Terms, and ODCs when possible), shows clash-free alternate slots, and provides a 1-click formatted copy for WhatsApp/Notes.
- **Alternates & Subject Browser:** Find clash-free alternate sections for any missed class ranked by availability, same-day preference, and date/time distance, or browse all section offerings for any course and session number.
- **Unrestricted Shared Zoom Access:** When enabled by an admin, every matching session displays **Join Zoom** and **Copy Link** buttons across Schedule, Alternates, Clash Resolver, and Subject Browser—regardless of the student's enrolled section.
- **Strikethrough Cancellation Detection:** Parses Google Sheets XLSX exports to detect strikethrough formatting so cancelled sessions do not cause false clashes or consume syllabus session numbers.

### Admin Dashboard (`/admin`)
- **Feature Toggles:** Four independent iOS-style toggles (`Quizzes`, `Tests`, `EdTerm`, `Zoom links`) persisted in Supabase `app_settings` with automatic dataset cache invalidation.
- **Configurable Google Sheets Tabs:** Create, edit, and switch the active academic term (`terms`), configure `schedule_sheet_id` / `schedule_tab_name` and `zoom_sheet_id` / `zoom_tab_name`, and verify live tab connectivity with **Verify Tab** (strictly isolated to the configured tab).
- **CSV Upload & Preview:** Drag-and-drop or upload **Courses CSV** and **Masters CSV** with client-side validation (missing headers, empty names, duplicate detection) before importing into Supabase.
- **Course-to-Master Mapping:** Assign or update the primary Master (faculty) for each course in a term using dropdown selectors, dynamically overriding the static fallback map.

---

## Project Structure

```text
alt-session-finder-v2/
├── app/
│   ├── page.js                         # SSR bootstrap (loads active term, settings & live dataset)
│   ├── layout.js                       # Root layout & metadata
│   ├── globals.css                     # Apple-inspired light-first design system
│   ├── admin/
│   │   ├── page.js                     # Admin-protected dashboard
│   │   └── login/page.js               # Supabase Auth email/password login
│   └── api/
│       ├── bootstrap/route.js          # Public dataset + settings endpoint
│       ├── status/route.js             # Health & cache status
│       └── admin/                      # Admin-only endpoints (requireAdmin)
│           ├── settings/route.js       # GET/PATCH app_settings
│           ├── terms/route.js          # GET/POST/PATCH terms
│           ├── sheets/verify/route.js  # POST live Google Sheet tab check
│           ├── csv/import/route.js     # POST validated Courses/Masters CSV upsert
│           └── mappings/route.js       # GET/PUT course_master_mappings
├── components/
│   ├── StudentApp.js                   # Main student SPA shell
│   ├── SessionCard.js                  # Session card with semantic badges
│   ├── ZoomButtons.js                  # Join Zoom + Copy Link actions
│   ├── ClashResolverModal.js           # Cluster-based clash resolver & plan copy
│   ├── AlternatesView.js               # Ranked alternate slots view
│   ├── SubjectBrowser.js               # Course & session number browser
│   └── admin/                          # AdminDashboard + 4 management panels
├── lib/
│   ├── config.js                       # Sections, faculty fallback map, IST date helpers
│   ├── parser.js                       # Time range, strikethrough, and session classifier
│   ├── build.js                        # Deduplication, session numbering, merged groups
│   ├── query.js                        # Timetable, clash clusters, alternates, subject queries
│   ├── sheets.js                       # Schedule XLSX/gviz fetcher, cache, and dataset builder
│   ├── zoom-sheets.js                  # Zoom tab fetcher (22-col matrix & 13-col template) & joiner
│   ├── csv.js                          # Pure-JS RFC 4180 CSV parser & validator
│   ├── db-context.js                   # Runtime Supabase context loader with safe fallback
│   └── supabase/                       # client.js, server.js, admin-auth.js
├── supabase/migrations/
│   └── 001_initial_schema.sql          # Schema, indexes, RLS policies, and Term 3 seed data
├── tests/
│   ├── parser-and-toggles.test.mjs
│   ├── zoom-and-csv.test.mjs
│   └── api-security.test.mjs
├── .env.local.example
├── DESIGN_SYSTEM.md
└── package.json
```

---

## Local Setup

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.local.example` to `.env.local`:
```bash
cp .env.local.example .env.local
```
Fill in your Supabase project credentials and default Google Sheet settings:
- `NEXT_PUBLIC_SUPABASE_URL` — Your Supabase Project URL
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Your Supabase `anon` public key
- `SUPABASE_SERVICE_ROLE_KEY` — Your Supabase `service_role` key (server-side only, never exposed to the browser)
- `DEFAULT_SCHEDULE_SHEET_ID` — Fallback Google Sheet ID for the master timetable
- `DEFAULT_SCHEDULE_TAB_NAME` — Fallback tab name (e.g., `C7 PreLMS T3`)
- `DEFAULT_ZOOM_SHEET_ID` — Fallback Google Sheet ID for Zoom links
- `DEFAULT_ZOOM_TAB_NAME` — Fallback tab name (e.g., `Term 3 Zoom links`)
- `GOOGLE_SERVICE_ACCOUNT_KEY` — *(Optional)* Service account JSON if reading private sheets

> **Note:** If Supabase environment variables are omitted during local UI development, the public student app gracefully falls back to `DEFAULT_*` sheet settings and static defaults; `/admin` requires Supabase to be configured.

### 3. Run the Database Migration in Supabase
1. Open your Supabase Dashboard → **SQL Editor**.
2. Paste and run the contents of `supabase/migrations/001_initial_schema.sql`.
3. This creates `terms`, `app_settings`, `courses`, `masters`, `course_master_mappings`, and `admin_users` with Row-Level Security (RLS) enabled and seeds the default `app_settings` row and active `Term 3` configuration.

### 4. Create an Admin User
1. In your Supabase Dashboard, go to **Authentication → Users → Add user** (email + password) and copy the generated user UUID.
2. In the **SQL Editor**, grant admin access by inserting that user into `admin_users`:
   ```sql
   INSERT INTO admin_users (user_id, email, role)
   VALUES ('<AUTH_USER_UUID>', 'admin@example.com', 'admin');
   ```
3. You can now sign in at `/admin/login` and manage settings, terms, CSV imports, and mappings at `/admin`.

---

## Development, Testing & Build

```bash
# Start local development server (http://localhost:3000)
npm run dev

# Run automated test suite (node --test tests/*.test.mjs)
npm test

# Create production build
npm run build

# Start production server
npm start
```

---

## Deploying to Vercel

1. Push the `alt-session-finder-v2` directory to a GitHub/GitLab/Bitbucket repository.
2. In the [Vercel Dashboard](https://vercel.com/dashboard), click **Add New → Project** and import the repository.
3. Under **Project Settings → Environment Variables**, add:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `DEFAULT_SCHEDULE_SHEET_ID`
   - `DEFAULT_SCHEDULE_TAB_NAME`
   - `DEFAULT_ZOOM_SHEET_ID`
   - `DEFAULT_ZOOM_TAB_NAME`
4. Click **Deploy**. Vercel will automatically build with `next build` and serve the App Router application.
