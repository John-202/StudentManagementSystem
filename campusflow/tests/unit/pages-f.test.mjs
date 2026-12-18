import { register } from 'node:module'; register('./helpers/hooks.mjs', import.meta.url);
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
import { audienceLabel, statusActions } from '../../js/admin/announcementLogic.js';
const { fake } = await import('./helpers/fake-supabase.mjs');

const base = { user_id: 'u1', email: 'x@u.test', first_name: 'Test', last_name: 'User', status: 'active' };
const ctxDeptAdmin = { ...base, roles: [{ code: 'dept_admin', department_id: 'D1' }], permissions: [{ code: 'announcements.manage', scope: 'department', department_id: 'D1' }] };
const ctxStudent = { ...base, student_id: 'ST1', roles: [{ code: 'student', department_id: null }], permissions: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 2000) { const end = Date.now() + ms; for (;;) { const r = fn(); if (r) return r; if (Date.now() > end) throw new Error('waitFor timed out'); await sleep(10); } }
function boot(path) {
  const dom = new JSDOM(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'), { url: `https://campus.example/${path}`, pretendToBeVisual: true });
  const proto = dom.window.HTMLDialogElement.prototype; proto.showModal = function () { this.setAttribute('open', ''); }; proto.close = function () { this.removeAttribute('open'); };
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'location']) Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
  return dom.window.document;
}
const btn = (d, text, root = d) => [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
const submit = (d) => d.querySelector('dialog form').dispatchEvent(new window.Event('submit', { cancelable: true }));
let n = 0; const load = (m) => import(`../../js/${m}.js?run${++n}`);
const has = (chain, name) => chain.some(([m]) => m === name);

test('announcement helpers', () => {
  assert.equal(audienceLabel({ departments: null, programmes: null, level: null }), 'All departments · All levels');
  assert.equal(audienceLabel({ departments: { name: 'CS' }, programmes: { name: 'BSc' }, level: 2 }), 'CS · BSc · Level 2');
  assert.deepEqual(statusActions('draft'), { edit: true, publish: true, archive: true }); assert.deepEqual(statusActions('published'), { edit: false, publish: false, archive: true });
  assert.deepEqual(statusActions('archived'), { edit: false, publish: false, archive: false }); assert.equal(statusActions('scheduled').publish, true);
});

function adminFixtures() {
  fake.reset();
  fake.rpc('get_my_context', () => ({ data: ctxDeptAdmin })); fake.rpc('save_announcement', () => ({ data: 'new' })); fake.rpc('publish_announcement', () => ({ data: 'scheduled' })); fake.rpc('archive_announcement', () => ({ data: null }));
  fake.table('departments', () => ({ data: [{ id: 'D1', code: 'CSC', name: 'Computer Science' }, { id: 'D2', code: 'MTH', name: 'Mathematics' }] }));
  fake.table('programmes', () => ({ data: [{ id: 'P1', code: 'BSC', name: 'BSc CS', department_id: 'D1', max_level: 4 }, { id: 'P2', code: 'BSM', name: 'BSc Maths', department_id: 'D2', max_level: 4 }] }));
  fake.table('announcements', () => ({ count: 2, data: [
    { id: 'A1', title: 'Draft notice', body: 'Body one', status: 'draft', department_id: 'D1', programme_id: null, level: 2, publish_at: null, expires_at: null, departments: { name: 'Computer Science' }, programmes: null },
    { id: 'A2', title: 'Global notice', body: 'For all', status: 'published', department_id: null, programme_id: null, level: null, publish_at: '2026-10-01T08:00:00Z', expires_at: null, departments: null, programmes: null }] }));
}
test('Announcements admin: scoped actions, validation, draft/schedule/archive via RPCs, releases due items on load', async () => {
  adminFixtures(); const d = boot('admin/announcements.html'); await load('admin/announcements');
  await waitFor(() => d.querySelector('button[aria-label="View Draft notice"]'));
  for (const a of ['Edit', 'Publish', 'Archive']) assert.ok(d.querySelector(`button[aria-label="${a} Draft notice"]`), `${a} on own-department draft`);
  for (const a of ['Edit', 'Publish', 'Archive']) assert.equal(d.querySelector(`button[aria-label="${a} Global notice"]`), null, `no ${a} on an institution-wide notice for a department admin`);
  assert.ok(d.querySelector('button[aria-label="View Global notice"]'));
  await waitFor(() => fake.rpcCalls.some((c) => c.name === 'release_due_announcements'));
  btn(d, 'New announcement').click(); await waitFor(() => d.querySelector('dialog form'));
  const opts = [...d.querySelectorAll('#department_id option')].map((o) => o.value); assert.deepEqual(opts, ['', 'D1'], 'department admin can only target their department and cannot pick "All departments"');
  submit(d); await sleep(20); assert.match(d.getElementById('title-error').textContent, /required/); assert.match(d.getElementById('department_id-error').textContent, /Choose a department/);
  d.querySelector('#title').value = 'Lab safety'; d.querySelector('#body').value = 'Wear goggles.\n<img src=x onerror=alert(1)>'; d.querySelector('#department_id').value = 'D1'; d.querySelector('#department_id').dispatchEvent(new window.Event('change'));
  assert.deepEqual([...d.querySelectorAll('#programme_id option')].map((o) => o.value), ['', 'P1'], 'programme list follows the department'); d.querySelector('#level').value = '2'; submit(d);
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'save_announcement'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'save_announcement').args, { p_id: null, p_fields: { title: 'Lab safety', body: 'Wear goggles.\n<img src=x onerror=alert(1)>', department_id: 'D1', programme_id: '', level: '2', expires_at: null } });
  await waitFor(() => !d.querySelector('dialog'));
  d.querySelector('button[aria-label="Publish Draft notice"]').click(); await waitFor(() => d.querySelector('#publish_at'));
  d.querySelector('#publish_at').value = '2001-01-01T10:00'; submit(d); await sleep(20); assert.match(d.getElementById('publish_at-error').textContent, /future/);
  const future = '2099-05-05T10:00'; d.querySelector('#publish_at').value = future; submit(d);
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'publish_announcement'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'publish_announcement').args, { p_id: 'A1', p_publish_at: new Date(future).toISOString() });
  await waitFor(() => !d.querySelector('dialog')); d.querySelector('button[aria-label="Archive Draft notice"]').click(); await waitFor(() => d.querySelector('dialog'));
  btn(d, 'Archive', d.querySelector('dialog')).click(); await waitFor(() => fake.rpcCalls.find((c) => c.name === 'archive_announcement'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'archive_announcement').args, { p_id: 'A1' });
});
test('Announcements admin: viewing shows the body as text, never as HTML', async () => {
  adminFixtures(); fake.table('announcements', () => ({ count: 1, data: [{ id: 'A3', title: 'XSS try', body: '<img src=x onerror=alert(1)><script>alert(2)</script>', status: 'published', department_id: null, publish_at: '2026-10-01T08:00:00Z', departments: null, programmes: null }] }));
  const d = boot('admin/announcements.html'); await load('admin/announcements');
  await waitFor(() => d.querySelector('button[aria-label="View XSS try"]')); d.querySelector('button[aria-label="View XSS try"]').click();
  await waitFor(() => d.querySelector('dialog .preformatted')); const pre = d.querySelector('dialog .preformatted');
  assert.equal(pre.querySelectorAll('img,script').length, 0); assert.match(pre.textContent, /<img src=x/);
});

test('Feed: queries only live, unexpired items; renders bodies as text; shell links to the notification centre', async () => {
  fake.reset(); const d = boot('student/announcements.html'); fake.rpc('get_my_context', () => ({ data: ctxStudent }));
  fake.table('announcements', () => ({ count: 9, data: [{ id: 'A1', title: 'Welcome back', body: 'Line 1\nLine 2 <b>bold?</b>', status: 'published', publish_at: '2026-10-01T08:00:00Z', departments: { name: 'CS' }, programmes: null, level: null }] }));
  await load('pages/announcements-feed');
  await waitFor(() => d.querySelector('article'));
  const chain = fake.calls.find((c) => c.table === 'announcements').chain;
  assert.ok(chain.some(([m, a]) => m === 'in' && a[0] === 'status' && a[1].includes('published')), 'status filter'); assert.ok(has(chain, 'lte'), 'only items already due'); assert.ok(chain.some(([m, a]) => m === 'or' && /expires_at\.is\.null/.test(a[0])), 'excludes expired');
  assert.equal(d.querySelectorAll('article b').length, 0); assert.match(d.querySelector('article').textContent, /<b>bold\?<\/b>/); assert.match(d.querySelector('[role=status]').textContent, /Page 1 of 2 · 9 announcements/);
  assert.equal(btn(d, 'Newer').disabled, true); assert.equal(btn(d, 'Older').disabled, false);
  assert.ok(d.querySelector('a[href$="/student/notifications.html"]'), 'bell menu links to the role\'s notification page');
  assert.match(d.querySelector('.topbar a[aria-label="Notifications"]')?.getAttribute('href') ?? '', /\/student\/notifications\.html$/);
  assert.ok(d.querySelector('button[aria-label="Open recent notifications"]'), 'recent-notifications preview remains available separately');
});

test('Finance staff notification route opens the notification centre from the bell', async () => {
  fake.reset();
  const ctxFinance = { ...base, roles: [{ code: 'finance_cashier', finance_unit_id: 'F1' }], permissions: [{ code: 'finance.read', scope: 'department', finance_unit_id: 'F1' }] };
  const d = boot('finance/notifications.html');
  fake.rpc('get_my_context', () => ({ data: ctxFinance }));
  fake.rpc('release_due_announcements', () => ({ data: 0 }));
  fake.table('notifications', () => ({ count: 0, data: [] }));
  await load('pages/notifications');
  await waitFor(() => d.querySelector('h1')?.textContent === 'Notifications');
  assert.match(d.querySelector('.topbar a[aria-label="Notifications"]')?.getAttribute('href') ?? '', /\/finance\/notifications\.html$/);
  assert.match(d.querySelector('.nav a[aria-current="page"]')?.getAttribute('href') ?? '', /\/finance\/notifications\.html$/);
});

test('Notification centre: filters by unread, marks one and all as read with scoped updates', async () => {
  fake.reset(); const d = boot('student/notifications.html'); fake.rpc('get_my_context', () => ({ data: ctxStudent }));
  fake.table('notifications', (chain) => (has(chain, 'update') ? { data: [{ id: 'N1' }] } : { count: 2, data: [
    { id: 'N1', title: 'Results published', body: 'CSC101', category: 'results', read_at: null, created_at: '2026-10-02T09:00:00Z' },
    { id: 'N2', title: 'Registration approved', body: null, category: 'registration', read_at: '2026-10-01T09:00:00Z', created_at: '2026-10-01T08:00:00Z' }] }));
  await load('pages/notifications');
  await waitFor(() => d.querySelector('button[aria-label^="Mark \\"Results published\\""]') || d.querySelector('tbody td strong'));
  assert.equal(d.querySelectorAll('tbody tr').length, 2); assert.equal(d.querySelectorAll('button[aria-label^="Mark \\""]').length, 1, 'read items have no action');
  const sel = [...d.querySelectorAll('select')].find((s) => s.id.endsWith('-state')); sel.value = 'unread'; sel.dispatchEvent(new window.Event('change')); await sleep(30);
  const last = fake.calls.filter((c) => c.table === 'notifications' && has(c.chain, 'range')).at(-1).chain; assert.ok(last.some(([m, a]) => m === 'is' && a[0] === 'read_at' && a[1] === null), 'unread filter');
  fake.calls.length = 0; d.querySelector('button[aria-label^="Mark \\""]').click(); await waitFor(() => fake.calls.find((c) => has(c.chain, 'update')));
  const upd = fake.calls.find((c) => has(c.chain, 'update')).chain; assert.ok(upd.some(([m, a]) => m === 'eq' && a[0] === 'id' && a[1] === 'N1'), 'scoped to one id'); assert.ok(upd.some(([m, a]) => m === 'is' && a[0] === 'read_at'), 'only unread rows');
  assert.match(Object.keys(upd.find(([m]) => m === 'update')[1][0]).join(), /read_at/); assert.equal(Object.keys(upd.find(([m]) => m === 'update')[1][0]).length, 1, 'only read_at is written');
  fake.calls.length = 0; btn(d, 'Mark all as read').click(); await waitFor(() => fake.calls.find((c) => has(c.chain, 'update')));
});
