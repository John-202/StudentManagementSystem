// Runs real admin page modules under jsdom against an in-memory fake Supabase client.
import { register } from 'node:module'; register('./helpers/hooks.mjs', import.meta.url);
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
const { fake } = await import('./helpers/fake-supabase.mjs');

const PERMS = (...codes) => codes.map((code) => ({ code, scope: 'global', department_id: null }));
const ctxFor = (...codes) => ({ user_id: 'u1', email: 'a@u.test', first_name: 'Ada', last_name: 'Admin', status: 'active', roles: [{ code: 'system_admin', department_id: null }], permissions: PERMS(...codes) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 2000) { const end = Date.now() + ms; for (;;) { const r = fn(); if (r) return r; if (Date.now() > end) throw new Error('waitFor timed out'); await sleep(10); } }
function boot(path) {
  const dom = new JSDOM(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'), { url: `https://campus.example/${path}`, pretendToBeVisual: true });
  const proto = dom.window.HTMLDialogElement.prototype;   // jsdom lacks <dialog> modal methods; browsers implement them natively
  proto.showModal = function showModal() { this.setAttribute('open', ''); }; proto.close = function close() { this.removeAttribute('open'); };
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'location']) Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
  return dom.window.document;
}
const submitDialog = (d) => d.querySelector('dialog form').dispatchEvent(new window.Event('submit', { cancelable: true }));
let n = 0; const load = (m) => import(`../../js/admin/${m}.js?run${++n}`);

test('Departments page: renders rows, creates a department with normalised payload', async () => {
  fake.reset(); const d = boot('admin/departments.html');
  fake.rpc('get_my_context', () => ({ data: ctxFor('departments.manage') }));
  fake.table('departments', (chain) => (chain.some(([m]) => m === 'insert') ? { data: [{ id: 'new' }] } : { data: [{ id: '1', code: 'CSC', name: 'Computer Science', is_active: true }, { id: '2', code: 'MTH', name: 'Mathematics', is_active: false }], count: 2 }));
  await load('departments');
  await waitFor(() => d.querySelectorAll('tbody tr').length === 2);
  assert.match(d.querySelector('tbody').textContent, /Computer Science/); assert.ok(d.querySelector('.nav a[aria-current="page"]'));
  [...d.querySelectorAll('button')].find((b) => b.textContent.includes('Create department')).click();
  const form = await waitFor(() => d.querySelector('dialog form'));
  submitDialog(d); await sleep(20); assert.match(d.getElementById('name-error').textContent, /required/, 'inline validation blocks empty submit');
  form.querySelector('#code').value = 'phy'; form.querySelector('#name').value = 'Physics'; submitDialog(d);
  await waitFor(() => fake.calls.some((c) => c.chain.some(([m]) => m === 'insert')));
  const insert = fake.calls.find((c) => c.chain.some(([m]) => m === 'insert')).chain.find(([m]) => m === 'insert')[1][0];
  assert.deepEqual(insert, { code: 'PHY', name: 'Physics' });
});

test('Admin pages show a permission message (not data) when the permission is missing', async () => {
  fake.reset(); const d = boot('admin/departments.html');
  fake.rpc('get_my_context', () => ({ data: ctxFor('students.read') }));
  await load('departments');
  await waitFor(() => d.querySelector('[role=alert]'));
  assert.match(d.querySelector('main').textContent, /do not have permission/); assert.equal(d.querySelectorAll('table').length, 0);
  assert.equal(fake.calls.filter((c) => c.table === 'departments').length, 0, 'no department query was even issued');
});

test('Courses page: create sends atomic RPC with programme and prerequisite arrays', async () => {
  fake.reset(); const d = boot('admin/courses.html');
  fake.rpc('get_my_context', () => ({ data: ctxFor('courses.manage') })); fake.rpc('upsert_course', () => ({ data: 'cid' }));
  fake.table('departments', () => ({ data: [{ id: 'D1', code: 'CSC', name: 'Computer Science' }] }));
  fake.table('programmes', () => ({ data: [{ id: 'P1', code: 'BSC', name: 'BSc CS', department_id: 'D1', max_level: 4 }, { id: 'P2', code: 'DIP', name: 'Diploma', department_id: 'D1', max_level: 2 }] }));
  fake.table('courses', (chain) => (chain.some(([m]) => m === 'limit') ? { data: [{ id: 'C1', code: 'CSC101', title: 'Intro' }] } : { data: [], count: 0 }));
  await load('courses');
  await waitFor(() => d.querySelector('.empty'));
  [...d.querySelectorAll('button')].find((b) => b.textContent.includes('Create course')).click();
  const form = await waitFor(() => d.querySelector('dialog form'));
  form.querySelector('#code').value = 'csc 201'; form.querySelector('#title').value = 'Data Structures'; form.querySelector('#department_id').value = 'D1';
  form.querySelector('#programme_ids').options[0].selected = true; form.querySelector('#prereq_ids').options[0].selected = true;
  submitDialog(d);
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'upsert_course'));
  const { args } = fake.rpcCalls.find((c) => c.name === 'upsert_course');
  assert.equal(args.p_id, null); assert.deepEqual(args.p_programme_ids, ['P1']); assert.deepEqual(args.p_prereq_ids, ['C1']);
  assert.deepEqual(args.p_fields, { code: 'csc 201', title: 'Data Structures', credit_units: 3, level: 1, semester_number: 1, course_type: 'compulsory', department_id: 'D1' });
});

test('Settings page: unconfigured policy is flagged, saving a number sends typed value + confirmation flag', async () => {
  fake.reset(); const d = boot('admin/settings.html');
  fake.rpc('get_my_context', () => ({ data: ctxFor('settings.manage', 'grading.manage') }));
  fake.table('system_settings', (chain) => (chain.some(([m]) => m === 'update') ? { data: [{ key: 'x' }] }
    : { data: [{ key: 'registration.max_credits', value: null, requires_policy_confirmation: true }, { key: 'registration.approval_required', value: true, requires_policy_confirmation: false }] }));
  fake.table('grading_scales', () => ({ data: [{ id: 'S1', name: 'Draft scale', is_active: false, requires_policy_confirmation: true }] })); fake.table('grading_rules', () => ({ data: [] }));
  await load('settings');
  await waitFor(() => d.querySelectorAll('.badge-gold').length >= 1 && d.body.textContent.includes('Draft scale'));
  assert.match(d.body.textContent, /Not configured/); assert.match(d.body.textContent, /Confirmed/);
  d.querySelector('button[aria-label="Edit Maximum credit units per semester"]').click();
  const form = await waitFor(() => d.querySelector('dialog form'));
  form.querySelector('#value').value = '24'; form.querySelector('#confirmed').value = 'yes'; submitDialog(d);
  await waitFor(() => fake.calls.some((c) => c.table === 'system_settings' && c.chain.some(([m]) => m === 'update')));
  const upd = fake.calls.find((c) => c.table === 'system_settings' && c.chain.some(([m]) => m === 'update'));
  assert.deepEqual(upd.chain.find(([m]) => m === 'update')[1][0], { value: 24, requires_policy_confirmation: false });
  assert.deepEqual(upd.chain.find(([m]) => m === 'eq')[1], ['key', 'registration.max_credits']);
});

test('Settings page: creates a percentage scale scoped to a department, programme and level', async () => {
  fake.reset(); const d = boot('admin/settings.html');
  fake.rpc('get_my_context', () => ({ data: ctxFor('settings.manage', 'grading.manage') }));
  fake.table('system_settings', () => ({ data: [] }));
  fake.table('grading_scales', (chain) => (chain.some(([m]) => m === 'insert')
    ? { data: [{ id: 'S2' }] }
    : { data: [{ id: 'S1', name: 'Default A-F', is_active: true, pass_mark: 40, score_basis: 'percentage' }] }));
  fake.table('grading_rules', () => ({ data: [] }));
  fake.table('departments', () => ({ data: [{ id: 'D1', name: 'Computing' }] }));
  fake.table('programmes', () => ({ data: [{ id: 'P1', name: 'BSc Computing', department_id: 'D1' }] }));
  await load('settings');
  await waitFor(() => [...d.querySelectorAll('button')].some((button) => button.textContent === 'New scale'));
  [...d.querySelectorAll('button')].find((button) => button.textContent === 'New scale').click();
  const form = await waitFor(() => d.querySelector('dialog form'));
  form.querySelector('#name').value = 'Computing level 2';
  form.querySelector('#department_id').value = 'D1'; form.querySelector('#department_id').dispatchEvent(new window.Event('change'));
  form.querySelector('#programme_id').value = 'P1';
  form.querySelector('#level').value = '2'; form.querySelector('#pass_mark').value = '40';
  submitDialog(d);
  await waitFor(() => fake.calls.some((call) => call.table === 'grading_scales' && call.chain.some(([method]) => method === 'insert')));
  const inserted = fake.calls.find((call) => call.table === 'grading_scales' && call.chain.some(([method]) => method === 'insert'));
  assert.deepEqual(inserted.chain.find(([method]) => method === 'insert')[1][0], {
    name: 'Computing level 2', department_id: 'D1', programme_id: 'P1', level: 2, pass_mark: 40, is_active: false, score_basis: 'percentage',
  });
});

test('Settings page: System Admin can enable and disable HOD management permissions', async () => {
  fake.reset(); const d = boot('admin/settings.html');
  fake.rpc('get_my_context', () => ({ data: ctxFor('settings.manage', 'roles.assign') }));
  fake.rpc('get_hod_management_settings', () => ({ data: [
    { permission_code: 'students.manage', enabled: false },
    { permission_code: 'registrations.manage', enabled: false },
    { permission_code: 'lecturers.manage', enabled: false },
    { permission_code: 'courses.assign_lecturer', enabled: false },
  ] }));
  fake.rpc('set_hod_management_permission', () => ({ data: null }));
  fake.table('system_settings', () => ({ data: [] }));
  await load('settings');
  await waitFor(() => d.querySelectorAll('input[type=checkbox]').length === 4);
  const toggle = [...d.querySelectorAll('input[type=checkbox]')].find((input) => input.getAttribute('aria-label') === 'Assign courses to students');
  assert.ok(toggle); assert.equal(toggle.checked, false);
  toggle.click();
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'set_hod_management_permission'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'set_hod_management_permission').args,
    { p_code: 'registrations.manage', p_enabled: true });
});

test('Sessions page: loads semesters for a selected session and shows registration windows', async () => {
  fake.reset(); const d = boot('admin/academic-sessions.html');
  fake.rpc('get_my_context', () => ({ data: ctxFor('sessions.manage') }));
  fake.table('academic_sessions', () => ({ data: [{ id: 'A', name: '2026/27', start_date: '2026-09-01', end_date: '2027-07-31', is_active: true }], count: 1 }));
  fake.table('semesters', () => ({ data: [{ id: 'M1', name: 'Semester 1', sequence: 1, start_date: '2026-09-01', end_date: '2027-01-31', registration_opens_at: '2026-09-01T08:00:00Z', registration_closes_at: '2026-09-20T08:00:00Z', is_active: false }] }));
  await load('sessions');
  await waitFor(() => d.querySelector('button[aria-label="Manage semesters of 2026/27"]'));
  d.querySelector('button[aria-label="Manage semesters of 2026/27"]').click();
  await waitFor(() => d.body.textContent.includes('Semester 1'));
  assert.ok([...d.querySelectorAll('button')].some((b) => b.textContent === 'Make active'));
  [...d.querySelectorAll('button')].find((b) => b.textContent === 'Make active').click();
  await waitFor(() => d.querySelector('dialog'));
  [...d.querySelectorAll('dialog button')].find((b) => b.textContent === 'Make active').click();
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'set_active_semester'));
  assert.equal(fake.rpcCalls.find((c) => c.name === 'set_active_semester').args.p_semester, 'M1');
});
