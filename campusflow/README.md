# CampusFlow: Your Academic Journey, Connected.
Student Information Management System for a university or college department: vanilla HTML/CSS/JavaScript (ES modules, no build step, no frameworks) on Supabase (Auth, PostgreSQL with Row Level Security, and Storage).

Roles: System Administrator, Department Administrator, Head of Department, Lecturer, Student. Modules: authentication, students, departments/programmes, lecturers, courses, registration with approval, results with grading/approval/publication/amendment, academic sessions, announcements, notifications, reports with Excel/PDF export, audit logs, account settings.

**Status: feature-complete except the items listed as partial/not built in [documentation/STATUS.md](documentation/STATUS.md). Verified on PostgreSQL 16 and jsdom; not yet verified on a live Supabase project or in real browsers: do the staging run in the deployment guide before use.**

**Want to see it running? Follow [QUICKSTART.md](QUICKSTART.md) (about 15 minutes, free Supabase project, demo accounts and sample data for every role).**

## Quick start (staging)
1. Create a Supabase project; apply `database/migrations/*.sql` in numeric order (`documentation/DEPLOYMENT.md`).
2. `bash tests/run-db-tests.sh "<scratch db url>" --supabase` on a branch database.
3. Create the first administrator: `scripts/bootstrap-admin.sql`. Account creation and ID sign-in use database RPCs.
4. `cp .env.example .env` (public URL + publishable key only), `node scripts/generate-env.mjs`, serve the site over HTTPS with `deploy/_headers` or `deploy/nginx.conf`.
5. Configure policy in Settings (nothing is assumed) before registration and results are usable.

## Tests
`bash tests/run-db-tests.sh <scratch db url>` (246 SQL assertions + security audit) and `npm install && npm test` (117 tests). See `documentation/TESTING.md`.

## Documentation
See [documentation/README.md](documentation/README.md): status, requirements traceability, architecture, database, permissions, security review, testing, deployment, production checklist.
