# CampusFlow Security

Status: internal engineering review (F1) completed on 2026-12 against migrations 001-018. **No independent penetration test has been performed.** Evidence listed here was produced by automated tests and by running the system on PostgreSQL 16 with a Supabase emulation, not on a live Supabase project.

## 1. Architecture and trust boundaries
Browser (static site, vanilla JS) -> Supabase (Auth, PostgREST, Storage) -> PostgreSQL. Privileged operations (account creation) pass through one Edge Function that holds the only service-role key. **The browser is untrusted**: every authorisation decision is made in PostgreSQL (RLS and `SECURITY DEFINER` RPCs). Client route guards and hidden buttons are usability only.

## 2. Controls
| Area | Control | Evidence |
|---|---|---|
| Authentication | Supabase Auth, PKCE, invite-based accounts (no self-signup), status checked at sign-in and in every own-row policy | `auth-flow.test.mjs`; SQL suspended-account tests |
| Authorisation | Permission-based RBAC with global/department/own scope; one definition (`has_permission`, `permitted_departments`) | 246 SQL assertions across 5 roles + anon |
| Data isolation | RLS on all 27 tables; direct writes only on 9 admin-config tables; all other writes via RPC | `security_audit.sql` sections 1, 5, 6 |
| Integrity | State machines in triggers (results, registrations, announcements); published results immutable even for superusers; grading rules frozen once used | SQL tests |
| Audit | Row-level audit on 20+ tables incl. account status; append-only (trigger + revoked privileges); viewer limited to `audit.view` | SQL tests; audit audit |
| XSS | No HTML sinks in app code (tested), all dynamic text via `textContent`, strict CSP (`script-src 'self'`, no inline script/style), self-hosted pinned libraries with SRI | `security-static.test.mjs` |
| CSRF | Not applicable: bearer tokens in headers, no cookie auth; CORS on the Edge Function is an explicit origin | Edge Function review |
| Injection | Parameterised RPC/PostgREST calls; user search text sanitised before `or()` filters; LIKE wildcards escaped in the audit search | unit + SQL tests |
| Open redirect | Post-login `next` accepted only if same-origin, inside the app path, not an auth page | `access.test.mjs` |
| Uploads | Avatars: magic-byte sniffing, 2 MB limit, own-folder path, private bucket, signed URLs; bucket enforces size and MIME | `pages-g.test.mjs`; migration 008 |
| Exports | CSV formula-injection guard; Excel cells written as plain strings | `reports.test.mjs` |
| Secrets | Browser holds only the public URL + publishable key; service key only in Edge Function env; tests fail on JWT-like strings or `service_role` outside SQL grants | static tests |
| Sessions | Auto-refresh, server-side token validation on each page load (`getUser`), session-expired page, optional per-tab sessions | guard + auth tests |

## 3. F1 review findings (all fixed unless noted)
| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | **RLS performance / DoS.** `results` policies called a permission function per row: an unfiltered read took **14 s (student) / 24 s (lecturer)** at 120k rows. Any user could repeat it. The student dashboard issued this query on every load. | Migration 017: per-query InitPlan + hashed semi-joins. Now **16 ms / 15 ms**. Benchmark in `tests/perf/`. |
| 2 | High | Internal helpers executable by every signed-in user: `_notify` (create notifications for anyone = in-app phishing), `_has_passed`, `_validate_registration` (disclose other students' pass status/eligibility). | 016: privileges revoked; tests assert `permission denied`. |
| 3 | High | Direct `UPDATE`/`INSERT` on `students`/`lecturers` let a department admin repoint `profile_id` at another account (identity hijack). | 016: direct writes revoked; RPC-only; column-level grant for lecturer title/employment. |
| 4 | Medium | Lecturers could read full student rows (date of birth, address, phone) for everyone they teach. | 016: restricted `lecturer_roster` RPC (no PII); direct read removed; UI switched. |
| 5 | Medium | Account status changes (`profiles`), registration contents and course links were not audited. | 016: audit triggers + composite entity keys. |
| 6 | Low | Trigger functions executable by PUBLIC. | 016: blanket revoke + default privileges. |
| 7 | Medium | A suspended user's JWT kept reading their own rows. | 006: `is_active_account()` in every own-row policy. **Residual:** a suspended user's existing JWT remains valid until expiry for non-policy operations (see 5). |
| 8 | Low | Fan-out insert used a text literal for an enum (functional bug), same class as two earlier RPC bugs. | Cast fixed; enum assignment now covered by tests. |

## 4. Verification run in this review
`tests/run-db-tests.sh` (246 assertions + catalogue audit), `npm test` (117 tests incl. static security invariants), load test at 20,000 students / 120,000 results (`tests/perf`). The catalogue audit proves: RLS on every table, every `SECURITY DEFINER` function pins `search_path`, no function or table privilege for `anon`/PUBLIC, and lists every direct-write table for review.

## 5. Residual risks and accepted trade-offs
1. **Token storage.** Supabase stores tokens in browser storage. An XSS bug would expose them; mitigated by CSP, no HTML sinks and vendored scripts, but not eliminated. Keep third-party scripts out of the pages.
2. **Suspension latency.** Suspending an account blocks all RLS-governed data immediately, but the JWT stays valid until it expires (default 1 h). For instant lock-out, also revoke sessions in the Supabase dashboard/Auth admin API. Consider shortening JWT expiry.
3. **Privileged administrators.** A system administrator can edit `role_permissions` and assign roles (including to themselves). Every change is audited, but nothing prevents it. Restrict the number of system administrators; enable MFA for them.
4. **No MFA / CAPTCHA / edge rate limiting** in the app. Supabase Auth rate limits apply; enable MFA (TOTP) for administrators and a WAF or CDN rate limit in front of the static host.
5. **Invitation email abuse** by an authorised administrator is possible (bounded by their own permission). Use custom SMTP with sending limits.
6. **PII scope.** Department administrators and HODs can read full student records of their department by design. A System Admin can explicitly enable global HOD student/lecturer management in Settings; those permissions also allow the read access needed to administer those records. Audit-log details contain before/after values (PII); the audit viewer is system-administrator-only.
7. **Dependencies.** App code has no runtime npm dependencies. Vendored: supabase-js 2.119.0, lucide 1.73.0, jspdf 4.2.1, jspdf-autotable 5.0.9 (no audit findings) and exceljs 4.4.0 (unmaintained since 2023; 7 moderate `npm audit` findings, all in Node-only transitive dependencies not reachable in the browser bundle; replace with SheetJS if you want a maintained library). Dev-only: jsdom. Add dependency scanning to CI.
8. **Avatars are untrusted images.** Storage validates declared type and size, not content; the app sniffs magic bytes client-side only. They are only ever shown through short-lived signed URLs in `<img>`.
9. **Not verified live:** behaviour through real PostgREST/GoTrue (embeds, error codes), real Storage policies, invitation/reset emails, CSP in real browsers. Do the acceptance run in `PRODUCTION_CHECKLIST.md` before go-live.

## 6. Incident response quick reference
Suspect account -> suspend (Users page) **and** revoke its sessions in Supabase. Suspect admin -> revoke role (Users > Roles), review `audit_logs` for the actor. Leaked service key -> rotate in Supabase, redeploy the Edge Function secrets. Data exposure concern -> audit viewer filtered by actor/table/time window; Supabase API and Postgres logs.
