import { register } from 'node:module'; register('./helpers/hooks.mjs', import.meta.url);
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, existsSync } from 'node:fs'; import { fileURLToPath } from 'node:url'; import { JSDOM } from 'jsdom';
import { relativeTime, daysUntil, untilLabel, greeting } from '../../js/utils/time.js';
import { QUICK_ACTIONS } from '../../js/dashboards/quickActions.js';
import { needsSubmission } from '../../js/dashboards/lecturer.js';
const { fake } = await import('./helpers/fake-supabase.mjs');
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 2000) { const end = Date.now() + ms; for (;;) { const r = fn(); if (r) return r; if (Date.now() > end) throw new Error('waitFor timed out'); await sleep(10); } }
function boot(path) {
  const dom = new JSDOM(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'), { url: `https://campus.example/${path}`, pretendToBeVisual: true });
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'location']) Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
  return dom.window.document;
}
let n = 0; const run = () => import(`../../js/pages/dashboard.js?run${++n}`);

// ---- time + widgets ----------------------------------------------------------------------------------------------
test('time helpers', () => {
  const now = new Date('2026-10-05T12:00:00');
  assert.equal(relativeTime('2026-10-05T11:59:40', now), 'just now'); assert.equal(relativeTime('2026-10-05T11:30:00', now), '30 min ago'); assert.equal(relativeTime('2026-10-05T09:00:00', now), '3 h ago');
  assert.equal(relativeTime('2026-10-04T09:00:00', now), 'yesterday'); assert.equal(relativeTime('2026-10-01T09:00:00', now), '4 days ago'); assert.equal(relativeTime('', now), ''); assert.equal(relativeTime('2026-12-01T00:00:00', now), 'upcoming');
  assert.equal(untilLabel('2026-10-05T23:00:00', now), 'today'); assert.equal(untilLabel('2026-10-06T01:00:00', now), 'tomorrow'); assert.equal(untilLabel('2026-10-12T09:00:00', now), 'in 7 days'); assert.equal(untilLabel('2026-10-03T09:00:00', now), '2 days ago');
  assert.equal(daysUntil('2026-10-05T00:00:01', new Date('2026-10-05T23:59:00')), 0); assert.ok(Number.isNaN(daysUntil('garbage', now)));
  assert.equal(greeting(new Date('2026-01-01T08:00:00')), 'Good morning'); assert.equal(greeting(new Date('2026-01-01T13:00:00')), 'Good afternoon'); assert.equal(greeting(new Date('2026-01-01T20:00:00')), 'Good evening');
});
test('widgets: donut proportions and accessibility, bar scaling, progress, deadlines, quick actions, XSS-safe labels', async () => {
  const d = boot('login.html'); const w = await import('../../js/components/widgets.js');
  const donut = w.donutChart({ title: 'Accounts', centerLabel: 'accounts', items: [{ label: '<img src=x onerror=alert(1)>', value: 3 }, { label: 'B', value: 1 }, { label: 'Zero', value: 0 }] });
  assert.equal(donut.getAttribute('role'), 'img'); assert.match(donut.getAttribute('aria-label'), /Accounts: <img src=x onerror=alert\(1\)> 3, B 1$/); assert.equal(donut.querySelectorAll('img').length, 0);
  const segs = [...donut.querySelectorAll('.donut-seg')]; assert.equal(segs.length, 2, 'zero-value items are dropped'); assert.equal(segs[0].getAttribute('stroke-dasharray').startsWith('75.000'), true); assert.equal(segs[0].getAttribute('stroke-dashoffset'), '25.000'); assert.equal(segs[1].getAttribute('stroke-dashoffset'), '-50.000');
  assert.equal(donut.querySelector('.donut-total').textContent, '4'); assert.equal(donut.querySelectorAll('.legend li').length, 2);
  assert.match(w.donutChart({ title: 'x', items: [{ label: 'a', value: 0 }] }).textContent, /No data yet/);
  const bars = w.barList({ title: 'T', items: [{ label: 'A', value: 8 }, { label: 'B', value: 2 }], unit: '%' }); const bs = [...bars.querySelectorAll('.bar')]; assert.equal(bs[0].style.width, '100%'); assert.equal(bs[1].style.width, '25%'); assert.match(bars.getAttribute('aria-label'), /A 8%, B 2%/);
  const p = w.progress({ label: 'Submitted', value: 3, max: 4 }); assert.equal(p.querySelector('[role=progressbar]').getAttribute('aria-valuenow'), '3'); assert.equal(p.querySelector('.bar').style.width, '75%');
  assert.equal(w.progress({ label: 'x', value: 5, max: 0 }).querySelector('.bar').style.width, '0%'); assert.equal(w.progress({ label: 'x', value: 9, max: 4 }).querySelector('.bar').style.width, '100%', 'capped at 100%');
  const now = new Date('2026-10-05T12:00:00'); const dl = w.deadlineList([{ label: 'Later', at: '2026-10-20T09:00:00' }, { label: 'Soon', at: '2026-10-06T09:00:00' }, { label: 'Unset', at: null }], now);
  assert.deepEqual([...dl.querySelectorAll('strong')].map((x) => x.textContent), ['Soon', 'Later']); assert.match(dl.textContent, /tomorrow/); assert.match(dl.textContent, /in 15 days/); assert.match(w.deadlineList([]).textContent, /No upcoming deadlines/);
  const qa = w.quickActions([{ label: 'A', icon: 'user', href: 'student/results.html' }, { label: 'B', icon: 'user', href: 'admin/users.html', perm: 'users.manage' }, { label: 'C', icon: 'user', href: 'admin/settings.html', perm: 'settings.manage' }], { permissions: [{ code: 'users.manage' }] });
  assert.deepEqual([...qa.querySelectorAll('a')].map((a) => a.textContent), ['A', 'B'], 'tiles needing a permission the user lacks are hidden');
  assert.equal(w.statTile({ label: 'X', value: null, icon: 'users' }).querySelector('.tile-value').textContent, '—');
});
test('quick actions: every target is a real page, labels unique per role, permissions exist in the seeded catalogue', () => {
  const seeded = new Set([...readFileSync(`${ROOT}database/migrations/005_seed_config.sql`, 'utf8').matchAll(/\('([a-z_]+\.[a-z_]+)',\s*'/g)].map((m) => m[1]));
  for (const [role, list] of Object.entries(QUICK_ACTIONS)) { assert.equal(new Set(list.map((a) => a.label)).size, list.length, `${role}: duplicate labels`);
    for (const a of list) { assert.ok(existsSync(`${ROOT}${a.href}`), `${role}: missing page ${a.href}`); if (a.perm) assert.ok(seeded.has(a.perm), `${role}: unknown permission ${a.perm}`); } }
});
test('lecturer: a course needs submission only when active, has students and not every result is submitted', () => {
  assert.equal(needsSubmission({ active: true, enrolled: 4, results: { draft: 2, submitted: 2 } }), true); assert.equal(needsSubmission({ active: true, enrolled: 4, results: { submitted: 3, published: 1 } }), false);
  assert.equal(needsSubmission({ active: false, enrolled: 4, results: {} }), false); assert.equal(needsSubmission({ active: true, enrolled: 0, results: {} }), false); assert.equal(needsSubmission({ active: true, enrolled: '4', results: {} }), true);
});

// ---- page-level: one test per role --------------------------------------------------------------------------------
const sem = { id: 'M1', semester: 'Semester 1', session: '2026/27', starts: '2026-09-01', ends: '2027-01-31', is_active: true, registration_opens_at: '2020-01-01T00:00:00Z', registration_closes_at: '2099-01-01T00:00:00Z', result_submission_deadline: '2099-02-01T00:00:00Z', result_publication_date: '2099-03-01T00:00:00Z' };
const ann = [{ id: 'A1', title: 'Exam timetable <b>out</b>', body: 'Exams start Monday', status: 'published', publish_at: '2026-10-01T08:00:00Z', departments: null, programmes: null, level: null }];
const base = { user_id: 'u1', email: 'x@u.test', first_name: 'Ada', last_name: 'Lovelace', status: 'active', avatar_path: null };
const P = (scope, ...codes) => codes.map((code) => ({ code, scope, department_id: scope === 'department' ? 'D1' : null }));
function setup(path, ctx, rpcName, data) {
  fake.reset(); const d = boot(path); fake.rpc('get_my_context', () => ({ data: ctx })); fake.rpc(rpcName, () => ({ data }));
  fake.table('announcements', () => ({ count: 1, data: ann })); return d;
}
function assertLinksResolve(d) {
  const links = [...d.querySelector('main').querySelectorAll('a[href]')]; assert.ok(links.length > 4, 'dashboard has navigation links');
  for (const a of links) { const u = new URL(a.href); assert.equal(u.protocol, 'file:', `unexpected link ${a.href}`); assert.ok(existsSync(fileURLToPath(new URL(u.pathname, 'file:///')) ), `broken link ${a.href}`); }
}
const tileText = (d, label) => [...d.querySelectorAll('.tile')].find((t) => t.textContent.includes(label))?.querySelector('.tile-value').textContent;
const clean = (d) => { const t = d.querySelector('main').textContent; assert.doesNotMatch(t, /undefined|NaN|\[object/, 'no broken placeholders'); assert.equal(d.querySelectorAll('main img[src*="onerror"], main script').length, 0); };

test('System administrator dashboard: tiles, charts, policy warning, activity, calendar, announcements, valid links', async () => {
  const data = { counts: { students: 120, lecturers: 9, departments: 4, programmes: 11, courses: 80, accounts: 140 }, accounts_by_status: { active: 130, suspended: 6, pending: 4 }, students_by_status: { active: 110, graduated: 10 },
    accounts_by_role: { student: 120, lecturer: 9, system_admin: 2 }, students_by_department: [{ name: 'Computer Science', students: 70 }, { name: 'Mathematics', students: 50 }], semester: sem, unconfigured_settings: 3,
    recent_activity: [{ created_at: new Date().toISOString(), actor: 'Hal <i>Head</i>', action: 'insert', entity_table: 'academic_sessions' }] };
  const d = setup('admin/dashboard.html', { ...base, roles: [{ code: 'system_admin', department_id: null }], permissions: P('global', 'users.manage', 'students.manage', 'sessions.manage', 'settings.manage', 'reports.view', 'audit.view') }, 'dashboard_admin', data);
  await run(); await waitFor(() => d.querySelector('.hero'));
  assert.match(d.querySelector('.hero-title').textContent, /^Good (morning|afternoon|evening), Ada$/); assert.match(d.querySelector('.hero-sub').textContent, /System Administrator/);
  assert.equal(tileText(d, 'Students'), '120'); assert.equal(tileText(d, 'User accounts'), '140'); assert.equal(tileText(d, 'Courses'), '80');
  assert.match(d.querySelector('.alert-warning').textContent, /3 institutional policy settings are not configured/);
  assert.match(d.querySelector('[role=img][aria-label^="Accounts by status"]').getAttribute('aria-label'), /Active 130, Suspended 6, Pending 4/); assert.ok(d.querySelector('[role=img][aria-label^="Students by department"]')); assert.match(d.querySelector('[role=img][aria-label^="Accounts by role"]').getAttribute('aria-label'), /System Administrator 2/);
  assert.match(d.body.textContent, /created academic sessions/); assert.equal(d.querySelectorAll('.quick-tile').length, 6); assert.match(d.body.textContent, /Registration open/); assert.match(d.body.textContent, /Exam timetable/);
  assertLinksResolve(d); clean(d); assert.equal(d.querySelectorAll('main i:not([data-lucide])').length, 0, 'markup in an actor name is inert text');
});
test('Department administrator dashboard: registrations, programmes, levels, lecturer table, scoped quick actions', async () => {
  const data = { departments: ['Computer Science'], counts: { students: 70, lecturers: 5, courses: 30, programmes: 2 }, students_by_level: { 1: 30, 2: 25, 3: 15 }, students_by_programme: [{ name: 'BSc CS', students: 50 }, { name: 'Diploma', students: 20 }],
    registrations: { approved: 40, pending_approval: 12, rejected: 2 }, results: { published: 90, submitted: 10 }, performance: { results: 90, mean: 61.2, pass_rate: 88.5 }, grade_distribution: [{ grade: 'A', results: 20 }], lecturer_activity: [{ lecturer: 'Grace Hopper', courses: 3, results: 120, submitted: 90 }],
    recent_registrations: [{ student: 'Ann Bee', status: 'pending_approval', at: new Date().toISOString() }], recent_result_events: [{ course: 'CSC101', action: 'submitted', at: new Date().toISOString(), results: 40 }], semester: sem };
  const d = setup('admin/dashboard.html', { ...base, roles: [{ code: 'dept_admin', department_id: 'D1' }], permissions: P('department', 'students.read', 'students.manage', 'registrations.review', 'courses.manage', 'lecturers.read', 'announcements.manage', 'reports.view') }, 'dashboard_department', data);
  await run(); await waitFor(() => d.querySelector('.hero'));
  assert.match(d.querySelector('.hero-eyebrow').textContent, /Computer Science/); assert.equal(tileText(d, 'Pending registrations'), '12'); assert.equal(tileText(d, 'Students'), '70'); assert.equal(tileText(d, 'Published results'), '90');
  assert.match(d.querySelector('[role=img][aria-label^="Registrations by status"]').getAttribute('aria-label'), /Approved 40, Pending approval 12, Rejected 2/); assert.match(d.querySelector('[role=img][aria-label^="Students by level"]').getAttribute('aria-label'), /Level 1 30/);
  assert.match(d.body.textContent, /Grace Hopper/); assert.match(d.body.textContent, /90 \/ 120/); assert.match(d.body.textContent, /Ann Bee: Pending approval/); assert.match(d.body.textContent, /CSC101: 40 results submitted/);
  assert.equal(d.querySelectorAll('.quick-tile').length, 6); assertLinksResolve(d); clean(d);
});
test('Head of Department dashboard: review queue, pass rate, grade distribution, approval pipeline', async () => {
  const data = { departments: ['Computer Science'], counts: { students: 70, lecturers: 5, courses: 30, programmes: 2 }, students_by_level: {}, students_by_programme: [], registrations: { pending_approval: 3 }, results: { submitted: 40, approved: 10, published: 50, rejected: 0, draft: 20 },
    performance: { results: 50, mean: 63.4, pass_rate: 91.0 }, grade_distribution: [{ grade: 'A', results: 10 }, { grade: 'B', results: 25 }, { grade: 'F', results: 5 }], lecturer_activity: [], recent_registrations: [], recent_result_events: [], semester: sem };
  const d = setup('hod/dashboard.html', { ...base, roles: [{ code: 'hod', department_id: 'D1' }], permissions: P('department', 'students.read', 'results.review', 'registrations.review', 'reports.view') }, 'dashboard_department', data);
  await run(); await waitFor(() => d.querySelector('.hero'));
  assert.equal(tileText(d, 'Awaiting your review'), '40'); assert.equal(tileText(d, 'Pass rate'), '91%'); assert.equal(tileText(d, 'Mean score'), '63.4'); assert.equal(tileText(d, 'Pending registrations'), '3');
  assert.ok(d.querySelector('[role=progressbar][aria-label="Submitted"]')); assert.equal(d.querySelector('[role=progressbar][aria-label="Submitted"]').getAttribute('aria-valuenow'), '40'); assert.match(d.querySelector('[role=img][aria-label^="Grade distribution"]').getAttribute('aria-label'), /A 10, B 25, F 5/);
  assert.match(d.body.textContent, /No lecturer assignments this semester/); assertLinksResolve(d); clean(d);
});
test('Lecturer dashboard: course cards with submission progress, deadlines, activity, deep links with ids', async () => {
  const data = { assignments: [
    { course_id: 'c1', semester_id: 'M1', code: 'CSC101', title: 'Intro to Computing', credits: 3, semester: 'Semester 1', session: '2026/27', active: true, deadline: '2099-02-01T00:00:00Z', enrolled: 40, results: { draft: 10, submitted: 30 } },
    { course_id: 'c2', semester_id: 'M0', code: 'CSC090', title: 'Old course', credits: 3, semester: 'Semester 2', session: '2025/26', active: false, deadline: null, enrolled: 20, results: { published: 20 } }],
    recent_events: [{ course: 'CSC090', action: 'published', at: new Date().toISOString(), results: 20 }], students_this_semester: 40, semester: sem };
  const d = setup('lecturer/dashboard.html', { ...base, lecturer_id: 'L1', roles: [{ code: 'lecturer', department_id: null }], permissions: P('own', 'results.enter') }, 'dashboard_lecturer', data);
  await run(); await waitFor(() => d.querySelector('.hero'));
  assert.equal(tileText(d, 'Courses this semester'), '1'); assert.equal(tileText(d, 'Students taught'), '40'); assert.equal(tileText(d, 'Awaiting submission'), '1'); assert.equal(tileText(d, 'Published results'), '20');
  assert.match(d.body.textContent, /30 \/ 40/); assert.match(d.body.textContent, /CSC101 result submission/);
  const results = [...d.querySelector('main').querySelectorAll('a')].find((a) => a.textContent === 'Results'); assert.match(results.href, /lecturer\/results-management\.html\?course=c1&semester=M1/); assert.match(d.body.textContent, /CSC090: 20 results published/);
  assertLinksResolve(d); clean(d);
});
test('Student dashboard: hero with picture and facts, GPA tiles, registration call-to-action, courses, results, deadlines', async () => {
  const data = { profile: { student_number: 'CF202600001', first_name: 'Ada', last_name: 'Lovelace', level: 2, status: 'active', department: 'Computer Science', programme: 'BSc Computer Science' }, semester: sem,
    registration: { status: 'draft', total_credits: 6, review_comment: null, courses: [{ code: 'CSC201', title: 'Data Structures', credits: 3, type: 'compulsory' }, { code: 'CSC202', title: 'Algorithms', credits: 3, type: 'elective' }] },
    gpa: { configured: true, semester: 3.5, cumulative: 3.25, credits: 30 }, limits: { min: 12, max: 24 }, recent_results: [{ code: 'CSC101', title: 'Intro', total: 78, grade: 'A', grade_point: 4, semester: 'Semester 1', published_at: '2026-01-20T10:00:00Z' }],
    deadlines: [{ label: 'Registration closes', at: '2099-06-01T00:00:00Z' }] };
  const d = setup('student/dashboard.html', { ...base, avatar_path: 'u1/avatar.png', student_id: 'S1', roles: [{ code: 'student', department_id: null }], permissions: [] }, 'dashboard_student', data);
  await run(); await waitFor(() => d.querySelector('.hero'));
  assert.match(d.querySelector('.hero-eyebrow').textContent, /CF202600001/); assert.match(d.querySelector('.hero-sub').textContent, /BSc Computer Science · Level 2/); assert.match([...d.querySelectorAll('.chip')].map((c) => c.textContent).join('|'), /Computer Science\|2026\/27 · Semester 1\|Active/);
  await waitFor(() => d.querySelector('.hero img')); assert.match(d.querySelector('.hero img').src, /signed\/u1\/avatar\.png/);
  assert.equal(tileText(d, 'Cumulative GPA'), '3.25'); assert.equal(tileText(d, 'Semester GPA'), '3.50'); assert.equal(tileText(d, 'Registered credits'), '6'); assert.equal(tileText(d, 'Registration status'), 'Draft'); assert.match(d.body.textContent, /Limit 12–24/);
  assert.match(d.querySelector('.cta').textContent, /Finish your course registration/); assert.match(d.querySelector('.cta a').href, /student\/registration\.html$/);
  assert.match(d.body.textContent, /CSC201/); assert.match(d.body.textContent, /Data Structures/); assert.match(d.querySelector('.result-grade').textContent, /^A$/); assert.match(d.body.textContent, /Registration closes/); assert.doesNotMatch(d.body.textContent, /CA score|Exam score/);
  assertLinksResolve(d); clean(d);
});
test('Student dashboard: honest states when GPA is unconfigured, nothing registered, registration closed, and a rejected registration', async () => {
  const empty = { profile: { student_number: 'CF1', first_name: 'A', last_name: 'B', level: 1, status: 'active', department: 'D', programme: 'P' }, semester: { ...sem, registration_closes_at: '2021-01-01T00:00:00Z' }, registration: null,
    gpa: { configured: false, semester: null, cumulative: null, credits: null }, limits: { min: null, max: null }, recent_results: [], deadlines: [] };
  let d = setup('student/dashboard.html', { ...base, student_id: 'S1', roles: [{ code: 'student', department_id: null }], permissions: [] }, 'dashboard_student', empty); await run(); await waitFor(() => d.querySelector('.hero'));
  assert.equal(tileText(d, 'Cumulative GPA'), '—'); assert.match(d.body.textContent, /GPA method not configured yet/); assert.match(d.body.textContent, /Credit limits not set yet/); assert.equal(tileText(d, 'Registration status'), 'Not started');
  assert.equal(d.querySelector('.cta'), null, 'no call-to-action when registration is closed'); assert.match(d.body.textContent, /not registered for any courses/); assert.match(d.body.textContent, /No published results yet/); assert.match(d.body.textContent, /No upcoming deadlines/); clean(d);
  const rejected = { ...empty, semester: sem, registration: { status: 'rejected', total_credits: 9, review_comment: 'Too few credits', courses: [] }, gpa: { configured: true, semester: null, cumulative: null, credits: null } };
  d = setup('student/dashboard.html', { ...base, student_id: 'S1', roles: [{ code: 'student', department_id: null }], permissions: [] }, 'dashboard_student', rejected); await run(); await waitFor(() => d.querySelector('.hero'));
  assert.match(d.querySelector('.cta').textContent, /needs changes/); assert.match(d.querySelector('.cta').textContent, /Too few credits/); assert.match(d.body.textContent, /No published results yet/);
});
test('Dashboard failure shows a retry panel instead of a blank page, and Retry reloads', async () => {
  fake.reset(); const d = boot('student/dashboard.html'); fake.rpc('get_my_context', () => ({ data: { ...base, student_id: 'S1', roles: [{ code: 'student', department_id: null }], permissions: [] } }));
  fake.rpc('dashboard_student', () => ({ error: { code: 'XX000', message: 'boom: relation "secret" missing' } })); fake.table('announcements', () => ({ data: [], count: 0 })); await run();
  await waitFor(() => d.querySelector('main [role=alert]')); assert.match(d.querySelector('main').textContent, /could not be loaded/); assert.doesNotMatch(d.body.textContent, /secret|boom/);
  const calls = () => fake.rpcCalls.filter((c) => c.name === 'dashboard_student').length, before = calls(); [...d.querySelectorAll('button')].find((b) => b.textContent === 'Retry').click(); await waitFor(() => calls() > before);
});
test('every page ships the favicon and theme colour, and the file exists', () => {
  const walk = (dir, out = []) => { for (const f of readdirSyncSafe(dir)) { if (['node_modules', '.git', 'vendor', 'tests', 'database'].includes(f.name)) continue; const p = `${dir}${f.name}`; f.isDirectory() ? walk(`${p}/`, out) : p.endsWith('.html') && out.push(p); } return out; };
  const pages = walk(ROOT); assert.ok(pages.length >= 42);
  for (const p of pages) { const doc = new JSDOM(readFileSync(p, 'utf8')).window.document, link = doc.querySelector('link[rel=icon]'); assert.ok(link, p); assert.ok(doc.querySelector('meta[name=theme-color]'), p); assert.ok(existsSync(fileURLToPath(new URL(link.getAttribute('href'), `file://${p}`))), `${p}: favicon file missing`); }
});
import { readdirSync } from 'node:fs'; const readdirSyncSafe = (d) => readdirSync(d, { withFileTypes: true });
