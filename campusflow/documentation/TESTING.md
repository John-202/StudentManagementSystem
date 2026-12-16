# CampusFlow Testing

## How to run
| What | Command | Needs |
|---|---|---|
| Database: all migrations + 246 assertions + security audit | `bash tests/run-db-tests.sh "<empty scratch db url>"` (add `--supabase` on a Supabase branch) | PostgreSQL 14+ (16 used), `psql`, Bash (Git Bash or WSL on Windows) |
| Frontend unit + jsdom page tests (117) | `npm ci` then `npm test` | Node 20+ |
| Catalogue security audit only | `psql -d <db> -f tests/security_audit.sql` | any migrated DB |
| RLS performance benchmark | see `tests/perf/README.md` | scratch DB |

## What the suites cover
- **SQL suite** impersonates real roles through the `authenticated`/`anon` Postgres roles with JWT claims set, so RLS is exercised for real: isolation per role, registration rules, score/grade/GPA, result lifecycle and immutability, provisioning, avatar storage policies, assignments, announcements, reports scope, audit viewer, hardening.
- **JS suites** run the real page modules under jsdom against an in-memory Supabase fake (a Node module hook replaces the client): they verify what each screen *sends* (exact RPC arguments), *renders* (as text) and *blocks* (validation before any request). Static tests enforce security invariants across every file.
- Frontend tests do not need Supabase credentials. For live staging checks, use only the public project URL and publishable/anon key in the ignored `.env` file; never use a service-role/secret key in the browser.

## Coverage against the specification's test list (section 13)
| Area | Item | Status |
|---|---|---|
| Authentication | Valid login / invalid login / inactive account | Service + login page tested (fake auth) |
| | Logout, session expiry redirect, password recovery link flow | Logic present; **flows not exercised against real GoTrue**; reset-request, change-password and guard logic unit-tested |
| | Unauthorised access | Guard unit-tested; admin/HOD page access redirect observed in page tests |
| Role access | Student cannot use lecturer/admin functions; lecturer cannot administer; dept admin/HOD limited to department | **Tested in SQL** (RLS + RPC), plus client guard logic |
| Academic | Registration, duplicates, prerequisites, credits, deadlines | SQL tested |
| | Score, grade, GPA calculation; approval, publication, amendment authorisation | SQL tested (+ pure JS rules) |
| Security | Direct API access attempts, RLS, unauthorised modification | SQL tested at the database role level; **not through real PostgREST HTTP** |
| | SQL injection | Parameterised access; search sanitisation and LIKE escaping tested |
| | XSS | No sinks (static), values rendered as text (DOM tests) |
| | Session security, sensitive key exposure | Key exposure: static test. Session storage/refresh: reviewed, **not tested live** |
| Interface | Form validation, pagination, search/filter, modals, navigation | jsdom tested |
| | **Desktop/tablet/mobile responsiveness, cross-browser, accessibility audit** | **Not tested** (no browser available); CSS is responsive by design, semantic markup and ARIA used |
| Performance | Realistic data volume | 20k students / 120k results benchmark; found and fixed a 14-24 s query |

## Known limitations
No real-browser, mobile, screen-reader or visual-regression testing; no live Supabase run (Auth emails, Storage, PostgREST error shapes, Edge Function); generated PDF/Excel files were verified through stubs, not opened in viewers; no load test through the HTTP API; no third-party penetration test.
