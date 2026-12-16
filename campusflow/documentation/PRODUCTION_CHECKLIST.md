# CampusFlow Production Readiness Checklist
Tick each box in staging, then production. Items marked (A) need institutional approval.

## Supabase configuration
- [ ] Public sign-ups disabled; email confirmation on; custom SMTP verified (invite + reset delivered)
- [ ] Password rules >= 10 chars; leaked-password protection on if available; MFA enabled for administrators
- [ ] Site URL and redirect allow-list contain only the production origin(s)
- [ ] Migrations 001-018 applied in order; `bash tests/run-db-tests.sh ... --supabase` passes on a branch
- [ ] `tests/security_audit.sql` sections 1-4 empty on the target database
- [ ] `avatars` bucket private, 2 MB, images only; Storage policies present
- [ ] Edge Function `create-user` deployed, JWT verification ON, secrets set, ALLOWED_ORIGIN exact
- [ ] `pg_cron` job `release-announcements` scheduled
- [ ] First administrator created with `scripts/bootstrap-admin.sql`; dev seed NOT loaded

## Frontend / hosting
- [ ] `js/config/env.js` generated from the correct project; no secret-looking value (`generate-env.mjs` enforces)
- [ ] Only the site files published (no `database/ tests/ scripts/ supabase/ .env`)
- [ ] Headers from `deploy/` applied (CSP, HSTS, nosniff, referrer, permissions, COOP); CSP includes custom Supabase domain if any; no CSP violations in the console on any page
- [ ] HTTPS only, HTTP redirects; certificate renewal automated
- [ ] `npm test` passes on the exact commit being deployed

## Policy confirmation (A)
- [ ] Credit minimum and maximum; approval workflow on/off; re-registration of passed courses
- [ ] Maximum CA and exam scores; grading scale boundaries, grade points, pass marks
- [ ] GPA/CGPA method (credit-weighted implemented) and whether retakes all count
- [ ] Student ID and staff number formats; institution name
- [ ] Who publishes and amends results (HOD by default); lecturers may not self-publish
- [ ] One HOD per department; course level/semester eligibility rule (course level <= student level; course semester = semester sequence)
- [ ] Whether students may see CA/exam components (currently totals and grades only)
- [ ] Data retention for audit logs, backups and PII; applicable data-protection obligations reviewed by the institution

## Data and recovery
- [ ] Daily backups enabled (PITR if affordable); independent encrypted `pg_dump` scheduled to another account/region
- [ ] Restore drill completed; RTO/RPO recorded
- [ ] Storage (avatars) backup decision recorded

## Operations
- [ ] Alerts: auth failures, 5xx, DB CPU/connections/disk, Storage growth, Edge Function errors
- [ ] Log retention/drain configured; named owner for security incidents (see SECURITY.md section 6)
- [ ] Administrator list reviewed (few system administrators); procedure for joiners/leavers
- [ ] `tests/perf/` re-run after any RLS change; audit-log growth reviewed monthly

## User acceptance (staging, with real roles)
- [ ] Registration -> approval -> scores -> approval -> publication -> student results and GPA
- [ ] Amendment with separate requester; audit viewer shows it
- [ ] Announcement targeting and scheduled release; notifications received
- [ ] Reports per role show only that role's scope; Excel and PDF exports open correctly
- [ ] Mobile phone and tablet walk-through of student and lecturer screens; keyboard-only and screen-reader pass of login, registration and score entry
- [ ] Suspend a user and confirm lock-out, including session revocation procedure
