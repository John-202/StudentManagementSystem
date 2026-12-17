# CampusFlow Deployment Guide

CampusFlow is a static site (no build step) plus a Supabase project. Nothing below has been executed against a real Supabase project by the authors of this repository: follow it in a **staging** project first and tick `PRODUCTION_CHECKLIST.md`.

## 1. Supabase project
1. Create a project (choose a region close to users; paid plan recommended for daily backups/PITR, no pausing, and custom SMTP limits).
2. **Authentication > Providers > Email**: enable, **disable public sign-ups** (the toggle is called "Allow new users to sign up" / "Enable signups" depending on dashboard version) because every account is created by an administrator through the Edge Function. Keep "Confirm email" on.
3. **Authentication > Password**: minimum length >= 10 and required character classes (the client policy is 10 chars with upper/lower/digit); enable leaked-password protection if your plan offers it.
4. **Authentication > URL configuration**: Site URL = your production origin; Redirect URLs allow-list: `https://<origin>/reset-password.html` (used for password reset and invitations). Remove wildcard entries.
5. **Authentication > SMTP**: configure a real SMTP provider (the built-in mailer is for testing only and heavily rate-limited). Customise the Invite and Reset templates. Test both.
6. **Authentication > Sessions/JWT**: default JWT expiry is 1 h. Shorter expiry shortens the window in which a suspended user's token still works (see SECURITY.md 5.2); weigh against refresh traffic.
7. Enable MFA (TOTP) for administrator accounts if available (not yet surfaced in the CampusFlow UI).

## 2. Database
```
# from a trusted machine, with the project's database connection string (Settings > Database)
for f in database/migrations/*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"; done
```
Or use the Supabase CLI (`supabase link`, copy migrations into `supabase/migrations/` with timestamp prefixes, `supabase db push`). Verify on a **branch/staging database first**: `bash tests/run-db-tests.sh "<scratch db url>" --supabase` (246 assertions + audit). Then:
- Confirm RLS everywhere: run `tests/security_audit.sql`; sections 1-4 must print nothing.
- Confirm the `avatars` bucket exists, is private, 2 MB, image MIME types only (migration 008). Storage policies are on `storage.objects`.
- **Schedule scheduled-announcement release** (Database > Extensions > enable `pg_cron`):
  `select cron.schedule('release-announcements', '* * * * *', $$select public.release_due_announcements()$$);`
- Do **not** run `database/seed/dev_seed.sql` in production (it refuses unless explicitly opted in).

## 3. First administrator
Create the user in **Authentication > Users > Add user** (auto-confirm, strong password), then as the database owner:
```
psql "$DATABASE_URL" -v admin_email='you@example.edu' -v first='Ada' -v last='Admin' -f scripts/bootstrap-admin.sql
```
It refuses (exit code 3) if the user does not exist or an administrator already exists. All other accounts are created from the UI.

## 4. Edge Function (account creation)
```
supabase link --project-ref <project-ref>   # once, if the CLI is not linked
supabase functions deploy create-user          # keep JWT verification ON
supabase secrets set ALLOWED_ORIGIN=https://<origin> INVITE_REDIRECT_URL=https://<origin>/reset-password.html
```
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected by the platform. The service-role key must never appear in the repository, the static host or the browser.
For local testing, set `ALLOWED_ORIGIN` to the exact origin in the browser address bar (for example `http://127.0.0.1:8080`) and set/allow the matching reset-password redirect URL. Invitation emails also require working Supabase Auth SMTP settings. Run `database/account_provisioning_check.sql` in SQL Editor to verify database prerequisites; it does not deploy the Edge Function.

## 5. Frontend
1. `cp .env.example .env`; set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (Settings > API; the publishable/anon key is public by design).
2. `node scripts/generate-env.mjs` (refuses secret-looking keys) -> writes `js/config/env.js`. Do this in CI for each environment.
3. Publish the repository root to a static host **excluding** `database/`, `tests/`, `scripts/`, `supabase/`, `documentation/`, `deploy/`, `node_modules/`, `.env` (nginx example does this; for Netlify/Cloudflare Pages publish a `dist` copy of: `*.html`, `css/`, `js/`, `vendor/`, `admin/`, `hod/`, `lecturer/`, `student/`).
4. Apply security headers from `deploy/_headers` (Netlify / Cloudflare Pages) or `deploy/nginx.conf`. The Nginx example enables gzip for text assets; these static hosts provide compression automatically. CSS and JS files are cached for repeat visits, while HTML and the generated Supabase config are revalidated. They carry the same CSP as the page meta tags plus `frame-ancestors 'none'`, HSTS and others. **If you use a Supabase custom domain, add it to `connect-src` / `img-src` in both the headers and every HTML page's CSP meta** (`tests/unit/security-static.test.mjs` checks they stay consistent).
5. HTTPS only; redirect HTTP to HTTPS; enable HSTS only after confirming HTTPS works for all subdomains you use.

## 6. First-run configuration (as System Administrator, in this order)
1. Departments -> Programmes.
2. **Settings**: credit min/max, approval workflow, completed-course rule, max CA/exam scores, GPA method, student and staff ID formats, institution name. Mark each as approved only when the institution has confirmed it. Nothing is assumed: dependent features refuse until configured.
3. **Grading scale**: create, add rules (2-decimal boundaries from 0 to max CA+exam), activate.
4. Academic session -> semester (registration window, result deadline, publication date) -> make active.
5. Courses (programme mapping, prerequisites) -> Lecturers (register, assign courses) -> Users (department admins, HODs) -> Students.

## 7. Smoke test after every deployment
Sign in as each role; student registers -> dept admin approves -> lecturer enters and submits scores -> HOD approves, publishes -> student sees results and GPA; export one Excel and one PDF report; upload an avatar; change a password; send and receive one announcement; suspend and reactivate a test student. Check the browser console for CSP violations.

## 8. Backups and recovery
- Enable daily backups (and PITR if affordable) in Supabase. They cover the database, **not Storage objects** (avatars): back those up separately if they matter.
- Take an independent logical backup nightly: `pg_dump --format=custom "$DATABASE_URL" > campusflow-$(date +%F).dump` to storage in a different account/region, encrypted (it contains PII). Keep at least 30 days.
- **Restore drill** (do before go-live and each term): restore into a new project, apply no migrations (the dump includes the schema), run `tests/security_audit.sql`, sign in, spot-check results counts. Record the time it took (your RTO).
- Rollback: the frontend is stateless (redeploy the previous artefact). Migrations are forward-only; write and test a compensating migration instead of editing applied files.

## 9. Monitoring and operations
- Supabase dashboard: API, Auth and Postgres logs; enable a log drain for retention. Alert on: auth failure spikes, 5xx rate, database CPU/connections/disk, Storage growth, Edge Function errors.
- Client errors: all caught errors go through `logError()` in `js/utils/errors.js`. To forward them to an error-monitoring service, add the provider's script to `vendor/` (SRI-pinned), allow its host in CSP `connect-src`, and call it from `logError`.
- `audit_logs` grows with every change: review size monthly; plan retention/partitioning before bulk imports.
- Re-run `tests/perf/` after changing any RLS policy (a per-row function call can turn a 15 ms query into 15 s).

## 10. Upgrades
Staging first: apply new migrations -> `bash tests/run-db-tests.sh ... --supabase` -> `npm test` -> deploy frontend. When re-vendoring libraries, update `vendor/SHA384.txt`, the SRI attributes in HTML (re-run the page generator or edit), and `js/config/vendor.js`.
