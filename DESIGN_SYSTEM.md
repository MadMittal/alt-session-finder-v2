# Alt Session Finder v2 — Design System

Apple-inspired minimalist light-first design system built in [`app/globals.css`](file:///c:/Users/mitta/OneDrive/Desktop/MadhurProject/alt-session-finder-v2/app/globals.css).

## 1. Design Tokens (`:root`)

| Category | Token | Value | Usage |
| :--- | :--- | :--- | :--- |
| **Surfaces** | `--bg-canvas` | `#FBFBFD` | Page background canvas |
| | `--bg-surface` | `#FFFFFF` | Elevated cards, modals, inputs |
| | `--bg-secondary` | `#F5F5F7` | Segmented tracks, table headers, subtle pills |
| | `--bg-tertiary` | `#EEEEF2` | Hover state for secondary surfaces |
| | `--bg-glass` | `rgba(251, 251, 253, 0.82)` | Sticky frosted-glass top nav |
| **Borders** | `--border-hairline` | `rgba(0, 0, 0, 0.08)` | Default card/nav/table dividers |
| | `--border-strong` | `rgba(0, 0, 0, 0.14)` | Hover borders and form inputs |
| **Text** | `--text-primary` | `#1D1D1F` | Headings, course titles, primary values |
| | `--text-secondary` | `#6E6E73` | Subtitles, metadata, inactive tabs |
| | `--text-tertiary` | `#86868B` | Muted hints |
| **Accent** | `--accent` | `#0071E3` | Primary CTAs, active section pills, Zoom Join |
| | `--accent-hover` | `#0077ED` | Hover state for `--accent` |
| | `--accent-soft` | `rgba(0, 113, 227, 0.10)` | Active filter chips, Zoom badges, selected plan |
| | `--focus-ring` | `0 0 0 3px rgba(0, 113, 227, 0.32)` | Accessible `:focus-visible` ring |
| **Semantic** | `--green-text` / `--green-bg` / `--green-border` | `#1B7A38` / `rgba(52, 199, 89, 0.14)` | Active badge, copied state, iOS toggle ON (`#34C759`) |
| | `--amber-text` / `--amber-bg` / `--amber-border` | `#A84B00` / `rgba(255, 149, 0, 0.15)` | Clash badge, clash card highlight |
| | `--red-text` / `--red-bg` / `--red-border` | `#C92A2A` / `rgba(255, 59, 48, 0.12)` | Cancelled badge, destructive actions, error rows |
| | `--purple-text` / `--purple-bg` / `--purple-border` | `#6E38B8` / `rgba(175, 82, 222, 0.13)` | Quiz, Test, EdTerm badges |
| **Typography** | `--font-sans` | `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif` | Global UI font |
| | `--font-mono` | `ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace` | Session times, Zoom IDs/passcodes |
| **Motion** | `--transition-fast` | `180ms cubic-bezier(0.2, 0.8, 0.2, 1)` | Micro-transitions across buttons, cards, toggles |
| **Layout** | `--container-max` | `1180px` | Desktop container max-width |

## 2. Semantic Component Classes

### Navigation & Shell
- `.app-shell`, `.container`, `.main-content`, `.page-header`, `.page-title`, `.page-subtitle`
- `.top-nav`, `.top-nav-inner`, `.top-nav-brand`, `.top-nav-logo`, `.top-nav-title`, `.top-nav-actions`, `.top-nav-link` (+ `.is-active`)

### Segmented Tabs & Section Controls
- `.segmented-control`, `.segmented-tab` (+ `.is-active`)
- `.controls-bar`, `.section-pills`, `.section-pill` (+ `.is-active`)
- `.filter-bar`, `.filter-chip` (+ `.is-active`)

### Session Cards & Badges
- `.session-grid`, `.session-card` (+ `.is-clash`, `.is-cancelled`)
- `.session-card-header`, `.session-time`, `.session-course`, `.session-badges`, `.session-meta`, `.session-meta-item`, `.session-footer`, `.session-actions`
- `.badge`, `.badge-active`, `.badge-clash`, `.badge-cancelled`, `.badge-quiz`, `.badge-test`, `.badge-edterm`, `.badge-zoom`, `.badge-neutral`

### Buttons & Zoom Actions
- `.btn`, `.btn-sm`, `.btn-primary`, `.btn-secondary`, `.btn-ghost`, `.btn-danger`
- `.btn-zoom` (Apple-blue Join Session pill), `.btn-copy` (+ `.is-copied`), `.zoom-meta`

### Clash Resolver Modal
- `.modal-backdrop`, `.modal-dialog`, `.modal-header`, `.modal-title`, `.modal-close`, `.modal-body`, `.modal-footer`
- `.clash-cluster`, `.clash-plan-list`, `.clash-plan-card` (+ `.is-selected`), `.clash-alt-row`

### Admin Console, Toggles, CSV Dropzone & Mapping Table
- `.admin-layout`, `.admin-sidebar`, `.admin-nav`, `.admin-nav-item` (+ `.is-active`), `.admin-main`, `.admin-card`, `.admin-card-header`
- `.ios-toggle` (+ `.is-on`), `.ios-toggle-input`, `.ios-toggle-track`, `.ios-toggle-thumb`, `.ios-toggle-label`
- `.csv-dropzone` (+ `.is-dragover`), `.csv-dropzone-title`, `.csv-dropzone-hint`
- `.table-wrap`, `.data-table`, `.preview-table`, `.mapping-table`, `.table-row-error`, `.table-row-new`
- `.form-field`, `.form-label`, `.form-input`, `.form-select`, `.mapping-select`

### Feedback & States
- `.alert-banner` (+ `.is-info`, `.is-warning`, `.is-error`, `.is-success`)
- `.empty-state`, `.empty-state-title`, `.empty-state-desc`, `.skeleton`

## 3. Responsive Breakpoints
- **Desktop:** `max-width: 1180px` container, 240px sticky admin sidebar, auto-fill `330px+` session grid.
- **Tablet (`<= 1024px`):** Admin sidebar collapses into a horizontal wrapped nav bar above `.admin-main`.
- **Mobile (`<= 768px`):** 16px horizontal padding, single-column `.session-grid`, scrollable `.segmented-control`, stacked `.page-header`.
