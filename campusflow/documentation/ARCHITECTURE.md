# CampusFlow Architecture

## Layers
```
Browser (static HTML + CSS + vanilla ES modules, no build)
  pages/*.js, admin/*.js, lecturer/*.js, hod/*.js, student/*.js   <- screens (build DOM with textContent only)
  components/  (shell, dataTable, formDialog, modal, toast, dropdown, barChart, notifications)
  services/    (supabaseClient, adminService, studentService, resultsService, announcementService, reportService, profileService, auditService)
  auth/ guards/ validations/ utils/ config/                     <- sessions, route guards (UX), pure rules, helpers
        |  HTTPS (publishable key + user JWT)
Supabase:  Auth (GoTrue)  |  PostgREST (tables via RLS, RPC)  |  Storage (avatars)  |  Edge Function create-user (service role)
        |
PostgreSQL: 27 tables, 44 RLS policies, 107 callable functions, 40 triggers  <- the authority for every rule
```
## Principles
1. **Database is the authority.** Permission checks, state machines (registration, results, announcements), credit/score limits, immutability and audit are enforced in SQL. The JS duplicates some rules only for instant feedback (e.g. `registrationLogic.js`, `scoreLogic.js`).
2. **Reads by RLS, writes by RPC.** Only nine administrative-configuration tables accept direct writes; everything else goes through `SECURITY DEFINER` functions that re-check the caller, validate, write atomically and audit.
3. **Policy is configuration, not code.** Credit limits, score maxima, grading scale, GPA method, ID formats and approval rules live in `system_settings` / `grading_*` and are NULL until an administrator sets them.
4. **No build step.** Plain ES modules, self-hosted pinned libraries with SRI, strict CSP (no inline script/style). Heavy libraries (Excel/PDF) load on demand.
5. **Set-based RLS.** Policies compute "departments I may act on" once per query (`permitted_departments`) and use hashed semi-joins; per-row function calls on large tables are a performance and DoS risk (see SECURITY.md finding 1).

## Key flows
- **Sign-in**: `signInWithPassword` -> `get_my_context()` (profile status, roles, permissions from the DB; never from the browser) -> redirect by role precedence. Every protected page calls `guardPage()`: server-validated user, active account, area allowed, else redirect.
- **Account creation**: admin UI -> Edge Function (verifies JWT, pre-authorises, invites by email) -> `provision_user()` (authorises again in SQL, creates profile/role/student or lecturer atomically, generates the ID) -> compensating delete of the auth user on failure.
- **Registration**: `get_available_courses` -> `save_registration_draft` (window, programme/level/semester fit, prerequisites, credit max) -> `submit_registration` (min credits, policy configured) -> `review_registration` (department admin/HOD) -> approved.
- **Results**: lecturer `save_scores` -> `submit_results` (scale frozen on each result) -> HOD `review_results` -> `publish_results` (students and notifications) -> `amend_result` (reason, different requester, audited, grade recomputed from the frozen scale).
- **Announcements**: `save_announcement` (draft) -> `publish_announcement` (now or scheduled; set-based notification fan-out) -> `release_due_announcements` (pg_cron/app) -> `archive_announcement`.

## Directory map
`css/` design system (variables, layout, components, forms, tables, auth, dashboards, responsive) | `js/` application | `database/migrations/` 001-018 | `database/seed/` dev data | `supabase/functions/create-user` | `vendor/` pinned third-party code | `deploy/` headers | `scripts/` env generator, first-admin bootstrap | `tests/` SQL suite, audit, perf benchmark, unit/jsdom tests | `documentation/`.
