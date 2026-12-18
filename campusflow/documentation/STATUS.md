# CampusFlow Status (final classification)

Evidence base: **246 SQL assertions** (PostgreSQL 16, Supabase auth/storage emulated), **117 JS tests** (jsdom + fake Supabase client + static security invariants), the catalogue security audit, and a 20,000-student load test. **Nothing has been run against a live Supabase project or in a real browser.** "Tested" below means tested at that level.

Legend: **Done** = implemented and tested at the level above. **Config** = implemented; needs a live Supabase project (and a browser pass) before it can be called verified. **Partial**, **Not built**, **Policy** = needs institutional confirmation (the behaviour is implemented and configurable; the *value* is not assumed).

## Backend (migrations 001-025)
| Feature | Class | Notes |
|---|---|---|
| Schema, constraints, indexes, audit and state-machine triggers | Done | 27 tables, RESTRICT on academic history |
| RBAC (5 roles, scoped permissions) and RLS on every table | Done | audit proves RLS everywhere; 44 policies |
| Registration, scoring, approval, publication, amendment, GPA, announcements, assignments, reports, audit queries (RPCs) | Done | 90 API-callable functions; all definers pin `search_path` |
| Account provisioning (`create_account`, `provision_user`, temporary passwords) | Config | database RPCs implemented; live Supabase Auth execution unverified |
| Finance units, scoped finance roles, invoices, receipts, expense/refund/adjustment approval | Config | Added in migration 025; apply to staging and test role/unit isolation before production |
| Avatar bucket + Storage policies | Config | policies tested against an emulation only |
| Scheduled announcement release | Config | needs the pg_cron job (DEPLOYMENT.md 2) |
| Security hardening and RLS performance (016, 017) | Done | 14-24 s queries now 15-16 ms |

## Frontend
| Feature | Class | Notes |
|---|---|---|
| Design system, responsive shell (collapsible sidebar, mobile drawer, top bar, breadcrumbs, notification bell, profile menu, footer) | Config | markup/CSS written for desktop-tablet-phone but **never viewed in a browser** |
| Login, forgot/reset password, invite acceptance, unauthorised, session-expired, remember-me, guards, safe redirects | Config | service and page logic tested; real GoTrue flows unverified. No separate "account verification" page: invitations reuse the reset page |
| Admin: users, roles, students, lecturers, departments, programmes, courses, sessions/semesters, settings, grading scales | Config | page-tested with a fake client |
| Student: dashboard, courses, registration (draft/submit/status/print confirmation), results with GPA/CGPA, announcements, notifications, profile/avatar/password | Config | registration and results rules unit- and SQL-tested |
| Lecturer: my courses, roster (+CSV), score entry/submit, announcements, account | Config | |
| HOD / dept admin: registration review, result approval/reject/publish/amend, announcements, reports | Config | |
| Finance: student fees, non-student receipts, expenses, refunds and adjustments | Config | Five scoped roles; System Admin manages finance accounts and units |
| Reports (7) with filters, charts, search/sort/pagination, CSV/Excel/PDF/print | Config | generated files never opened in a real viewer |
| Audit log viewer | Config | |
| Role dashboards: **system admin, department admin, HOD, lecturer, student** (hero header, KPI tiles, SVG donut/bar charts, progress, activity timelines, deadlines, quick actions, academic calendar, announcements; one scoped RPC per role) | Config | RPCs SQL-tested for scope and values; renderers page-tested per role with edge cases (nothing configured, no registration, rejected registration, failures with retry); every dashboard link verified to exist; **never viewed in a browser** |
| Visual polish: favicon, theme colour, profile pictures in the top bar and student hero, consistent design tokens | Config | |
| Registration confirmation / result statement "download" | **Partial** | browser print dialog, no generated PDF with institutional header |
| Notifications | **Partial** | page-load refresh; Supabase Realtime not implemented |
| Date filters in reports | **Partial** | date range applies to the registration report only |
| HOD "academic performance" page | **Not built** | data available through the performance/grade/GPA reports |
| Global search box in the top bar | **Not built** | per-table search exists everywhere |
| MFA, CAPTCHA, edge rate limiting | **Not built** | see SECURITY.md 5.4 |
| Configurable HOD management permissions | Config | System Admin Settings toggles; disabled by default and enforced by migration 023 RPCs/RLS |

## Requires institutional policy confirmation
Credit minimum/maximum; registration approval on/off; re-registration of passed courses; max CA and exam scores; grading scale and pass marks; GPA/CGPA method (credit-weighted implemented) and retake counting; GPA band presentation; student/staff ID formats; who publishes/amends results; lecturer self-publishing (setting exists, not wired); one HOD per department; eligibility rule for courses (level <= student level, course semester = semester sequence); whether students see CA/exam components (currently totals and grades only); retention of audit logs/backups/PII and applicable data-protection obligations. Configurable settings are stored as NULL until confirmed.

## Known limitations
- Suspension blocks data access immediately but a still-valid JWT lives until expiry; revoke sessions for instant lock-out.
- Reports are grouped aggregates paged/sorted/exported in the browser; a future per-student listing would need server paging.
- ExcelJS is unmaintained (audit findings are in Node-only transitive dependencies); alternative documented in `vendor/README.txt`.
- Cross-department student and lecturer transfers and HOD course assignments are implemented in migration 023; validate them on a staging Supabase project before production.
- Direct database writes outside RPCs are limited to ten administrative configuration tables, including the System Admin-only Finance units table (see `security_audit.sql` section 5).

## Live demo
`QUICKSTART.md` sets up a free Supabase project with demo accounts for all five roles and sample data in about 15 minutes (nothing there is production-ready).

## Before go-live
Follow `documentation/DEPLOYMENT.md` and tick `documentation/PRODUCTION_CHECKLIST.md` on a staging project, including the live acceptance run, a real-browser/mobile/accessibility pass, opening a real Excel and PDF export, and the restore drill.
