import { register } from 'node:module'; register('./helpers/hooks.mjs', import.meta.url);
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
const { fake } = await import('./helpers/fake-supabase.mjs');

const P = (...codes) => codes.map((code) => ({ code, scope: 'global', department_id: null }));
const adminCtx = (...codes) => ({ user_id: 'u1', email: 'a@u.test', first_name: 'Ada', last_name: 'Admin', status: 'active', roles: [{ code: 'system_admin', department_id: null }], permissions: P(...codes) });
const studentCtx = { user_id: 's1', email: 's@u.test', first_name: 'Stu', last_name: 'Dent', status: 'active', student_id: 'ST1', roles: [{ code: 'student', department_id: null }], permissions: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 2000) { const end = Date.now() + ms; for (;;) { const r = fn(); if (r) return r; if (Date.now() > end) throw new Error('waitFor timed out'); await sleep(10); } }
function boot(path) {
  const dom = new JSDOM(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'), { url: `https://campus.example/${path}`, pretendToBeVisual: true });
  const proto = dom.window.HTMLDialogElement.prototype; proto.showModal = function () { this.setAttribute('open', ''); }; proto.close = function () { this.removeAttribute('open'); };
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'location']) Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
  return dom.window.document;
}
const btn = (d, text) => [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
let n = 0; const load = (m) => import(`../../js/${m}.js?run${++n}`);
const has = (chain, name) => chain.some(([m]) => m === name);

test('Lecturers page: opens assignments and assigns a course via the RPC', async () => {
  fake.reset(); const d = boot('admin/lecturers.html');
  fake.rpc('get_my_context', () => ({ data: adminCtx('lecturers.read', 'lecturers.manage', 'courses.assign_lecturer') }));
  fake.table('departments', () => ({ data: [{ id: 'D1', code: 'CSC', name: 'Computer Science' }, { id: 'D2', code: 'MTH', name: 'Mathematics' }] }));
  fake.table('lecturers', () => ({ data: [{ id: 'L1', profile_id: 'p1', staff_number: 'STF0001', title: 'Dr.', department_id: 'D1', employment_status: 'active', departments: { name: 'Computer Science' }, profiles: { first_name: 'Grace', last_name: 'Hopper', email: 'g@u.test', status: 'active' } }], count: 1 }));
  fake.table('semesters', () => ({ data: [{ id: 'M1', name: 'Semester 1', is_active: true, start_date: '2026-09-01', academic_sessions: { name: '2026/27' } }] }));
  fake.table('courses', () => ({ data: [{ id: 'C1', code: 'CSC101', title: 'Intro', department_id: 'D1' }] }));
  fake.table('lecturer_courses', () => ({ data: [] }));
  fake.rpc('assign_lecturer', () => ({ data: 'new' }));
  fake.rpc('update_lecturer', () => ({ data: null }));
  await load('admin/lecturers');
  await waitFor(() => d.querySelector('button[aria-label="Manage courses of Grace Hopper"]'));
  assert.match(d.querySelector('tbody').textContent, /Dr\. Grace Hopper/);
  d.querySelector('button[aria-label="Manage courses of Grace Hopper"]').click();
  await waitFor(() => d.querySelector('#asg-course'));
  await waitFor(() => d.body.textContent.includes('No courses assigned'));
  btn(d, 'Assign').click(); assert.match(d.querySelector('dialog .alert-error').textContent, /Select a course/, 'validates before calling the server');
  d.querySelector('#asg-course').value = 'C1'; btn(d, 'Assign').click();
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'assign_lecturer'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'assign_lecturer').args, { p_lecturer: 'L1', p_course: 'C1', p_semester: 'M1' });
  btn(d, 'Close').click();
  d.querySelector('button[aria-label="Edit Grace Hopper"]').click();
  const form = await waitFor(() => d.querySelector('dialog form'));
  form.querySelector('#department_id').value = 'D2';
  form.dispatchEvent(new window.Event('submit', { cancelable: true }));
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'update_lecturer'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'update_lecturer').args,
    { p_id: 'L1', p_fields: { title: 'Dr.', employment_status: 'active', department_id: 'D2' } });
});

test('HOD student page supports cross-department transfers and validated course assignment', async () => {
  fake.reset(); const d = boot('admin/students.html');
  const hodCtx = {
    user_id: 'h1', email: 'hod@u.test', first_name: 'Head', last_name: 'Of Dept', status: 'active',
    roles: [{ code: 'hod', department_id: 'D1' }],
    permissions: [
      { code: 'students.read', scope: 'department', department_id: 'D1' },
      { code: 'students.manage', scope: 'global', department_id: null },
      { code: 'registrations.manage', scope: 'global', department_id: null },
    ],
  };
  fake.rpc('get_my_context', () => ({ data: hodCtx }));
  fake.rpc('update_student', () => ({ data: null }));
  fake.rpc('student_course_assignment_options', () => ({ data: [
    { course_id: 'C1', code: 'CSC101', title: 'Intro', credit_units: 3, selected: true, eligible: true, reason: null },
    { course_id: 'C2', code: 'CSC102', title: 'Basics', credit_units: 3, selected: false, eligible: true, reason: null },
    { course_id: 'C3', code: 'CSC301', title: 'Advanced', credit_units: 3, selected: false, eligible: false, reason: 'Course is above the student level' },
  ] }));
  fake.rpc('assign_student_courses', () => ({ data: 2 }));
  fake.table('departments', () => ({ data: [{ id: 'D1', code: 'CSC', name: 'Computer Science' }, { id: 'D2', code: 'MTH', name: 'Mathematics' }] }));
  fake.table('programmes', () => ({ data: [
    { id: 'P1', code: 'BSC', name: 'BSc CS', department_id: 'D1', max_level: 4 },
    { id: 'P2', code: 'BSCM', name: 'BSc Math', department_id: 'D2', max_level: 4 },
  ] }));
  fake.table('students', () => ({ data: [{
    id: 'ST1', profile_id: 'p1', student_number: 'CF202600001', first_name: 'Ada', middle_name: null, last_name: 'Lovelace',
    gender: 'female', date_of_birth: '2000-01-01', phone: '', address: '', department_id: 'D1', programme_id: 'P1',
    level: 1, admission_year: 2026, academic_status: 'active',
    departments: { name: 'Computer Science' }, programmes: { name: 'BSc CS' },
    profiles: { email: 'ada@u.test', status: 'active' },
  }], count: 1 }));
  fake.table('semesters', () => ({ data: [{ id: 'M1', name: 'Semester 1', is_active: true, start_date: '2026-09-01', academic_sessions: { name: '2026/27' } }] }));
  await load('admin/students');
  await waitFor(() => d.querySelector('button[aria-label="Edit Ada Lovelace"]'));
  d.querySelector('button[aria-label="Edit Ada Lovelace"]').click();
  const form = await waitFor(() => d.querySelector('dialog form'));
  form.querySelector('#department_id').value = 'D2';
  form.querySelector('#department_id').dispatchEvent(new window.Event('change'));
  form.querySelector('#programme_id').value = 'P2';
  form.dispatchEvent(new window.Event('submit', { cancelable: true }));
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'update_student'));
  assert.equal(fake.rpcCalls.find((c) => c.name === 'update_student').args.p_fields.department_id, 'D2');
  assert.equal(fake.rpcCalls.find((c) => c.name === 'update_student').args.p_fields.programme_id, 'P2');
  d.querySelector('button[aria-label="Assign courses to Ada Lovelace"]').click();
  await waitFor(() => d.querySelector('dialog input[type=checkbox]'));
  assert.equal(d.querySelector('dialog input[value="C3"]').disabled, true);
  assert.match(d.querySelector('dialog').textContent, /Course is above the student level/);
  d.querySelector('dialog input[value="C2"]').checked = true;
  btn(d, 'Assign and approve').click();
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'assign_student_courses'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'assign_student_courses').args,
    { p_student: 'ST1', p_semester: 'M1', p_course_ids: ['C1', 'C2'] });
});

test('Users page roles dialog: assign requires department for HOD; revoke goes through confirm + RPC', async () => {
  fake.reset(); const d = boot('admin/users.html');
  fake.rpc('get_my_context', () => ({ data: adminCtx('users.manage', 'roles.assign') }));
  fake.table('departments', () => ({ data: [{ id: 'D1', code: 'CSC', name: 'Computer Science' }] }));
  fake.table('profiles', () => ({ data: [{ id: 'p2', email: 'h@u.test', first_name: 'Hal', last_name: 'Head', status: 'active', user_roles: [] }], count: 1 }));
  fake.table('user_roles', () => ({ data: [{ id: 'ur1', department_id: 'D1', roles: { code: 'hod' }, departments: { name: 'Computer Science' } }] }));
  fake.rpc('assign_role', () => ({ data: 'x' })); fake.rpc('revoke_role', () => ({ data: null }));
  await load('admin/users');
  await waitFor(() => d.querySelector('button[aria-label="Manage roles of Hal Head"]'));
  const profileQuery = fake.calls.find((c) => c.table === 'profiles');
  assert.match(profileQuery.chain.find(([method]) => method === 'select')[1][0], /user_roles!user_roles_user_id_fkey/,
    'user_roles embeds must identify the user_id relationship, not granted_by');
  assert.deepEqual(profileQuery.chain.find(([method]) => method === 'range')[1], [0, 9], 'only the first page is requested');
  d.querySelector('button[aria-label="Manage roles of Hal Head"]').click();
  await waitFor(() => d.querySelector('button[aria-label="Revoke Head of Department"]'));
  d.querySelector('#rd-role').value = 'hod'; d.querySelector('#rd-role').dispatchEvent(new window.Event('change')); btn(d, 'Assign role').click();
  assert.match(d.querySelector('dialog .alert-error').textContent, /Select a department/); assert.equal(fake.rpcCalls.filter((c) => c.name === 'assign_role').length, 0);
  d.querySelector('#rd-dept').value = 'D1'; btn(d, 'Assign role').click();
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'assign_role'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'assign_role').args, { p_user: 'p2', p_role: 'hod', p_department: 'D1' });
  d.querySelector('button[aria-label="Revoke Head of Department"]').click();
  await waitFor(() => [...d.querySelectorAll('dialog')].length === 2);
  [...d.querySelectorAll('dialog')].at(-1).querySelectorAll('button')[1].click();
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'revoke_role'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'revoke_role').args, { p_user_role: 'ur1' });
});

function registrationFixtures({ closes, regStatus = null }) {
  fake.reset();
  fake.rpc('get_my_context', () => ({ data: studentCtx }));
  fake.table('semesters', () => ({ data: { id: 'M1', name: 'Semester 1', academic_sessions: { name: '2026/27' }, registration_opens_at: '2020-01-01T00:00:00Z', registration_closes_at: closes } }));
  fake.table('system_settings', () => ({ data: [{ key: 'registration.min_credits', value: 6 }, { key: 'registration.max_credits', value: 9 }, { key: 'registration.approval_required', value: true }, { key: 'registration.block_completed_courses', value: true }] }));
  fake.table('course_registrations', (chain) => (has(chain, 'maybeSingle')
    ? { data: regStatus ? { id: 'R1', status: regStatus, total_credits: 6, review_comment: 'Too many electives', registration_items: [{ course_id: 'C1', credit_units: 3, courses: { code: 'CSC101', title: 'Intro', course_type: 'compulsory' } }] } : null }
    : { data: [] }));
  fake.table('students', () => ({ data: { student_number: 'CF202600001', first_name: 'Stu', last_name: 'Dent', level: 1, departments: { name: 'CS' }, programmes: { name: 'BSc' } } }));
  fake.rpc('get_available_courses', () => ({ data: [
    { course_id: 'C1', code: 'CSC101', title: 'Intro', credit_units: 3, course_type: 'compulsory', level: 1, lecturers: 'Grace Hopper', prerequisites: null, already_passed: false },
    { course_id: 'C2', code: 'CSC102', title: 'Basics', credit_units: 3, course_type: 'compulsory', level: 1, lecturers: null, prerequisites: null, already_passed: false },
    { course_id: 'C3', code: 'MTH101', title: 'Calculus', credit_units: 3, course_type: 'elective', level: 1, lecturers: null, prerequisites: null, already_passed: true }] }));
  fake.rpc('save_registration_draft', () => ({ data: 'R1' })); fake.rpc('submit_registration', () => ({ data: 'pending_approval' }));
}

test('Registration page: live credit rules, completed course blocked, save + submit via RPCs', async () => {
  registrationFixtures({ closes: '2099-01-01T00:00:00Z' }); const d = boot('student/registration.html');
  await load('student/registration');
  await waitFor(() => d.querySelector('#c-C1'));
  assert.equal(d.querySelector('#c-C3').disabled, true, 'completed course cannot be selected (policy: block)'); assert.match(d.body.textContent, /Completed/);
  const submit = btn(d, 'Submit registration'); assert.equal(submit.disabled, true); assert.match(d.body.textContent, /Select at least one course/);
  d.querySelector('#c-C1').checked = true; d.querySelector('#c-C1').dispatchEvent(new window.Event('change'));
  assert.match(d.body.textContent, /3 credit units · 1 course/); assert.match(d.body.textContent, /at least 6/); assert.equal(submit.disabled, true);
  d.querySelector('#c-C2').checked = true; d.querySelector('#c-C2').dispatchEvent(new window.Event('change'));
  assert.equal(submit.disabled, false); assert.match(d.body.textContent, /6 credit units · 2 courses \(max 9\)/);
  btn(d, 'Save draft').click(); await waitFor(() => fake.rpcCalls.find((c) => c.name === 'save_registration_draft'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'save_registration_draft').args, { p_semester: 'M1', p_course_ids: ['C1', 'C2'] });
  await waitFor(() => !btn(d, 'Save draft')?.disabled || true); await sleep(30);
  fake.rpcCalls.length = 0; await waitFor(() => d.querySelector('#c-C1')); d.querySelector('#c-C1').checked = true; d.querySelector('#c-C1').dispatchEvent(new window.Event('change'));
  d.querySelector('#c-C2').checked = true; d.querySelector('#c-C2').dispatchEvent(new window.Event('change'));
  btn(d, 'Submit registration').click();
  await waitFor(() => d.querySelector('dialog')); [...d.querySelectorAll('dialog button')].find((b) => b.textContent === 'Submit').click();
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'submit_registration'));
  assert.deepEqual(fake.rpcCalls.map((c) => c.name).filter((x) => x.includes('registration')), ['save_registration_draft', 'submit_registration'], 'draft is persisted before submission');
});

test('Registration page: closed window disables selection and actions with an explanation', async () => {
  registrationFixtures({ closes: '2021-01-01T00:00:00Z' }); const d = boot('student/registration.html');
  await load('student/registration');
  await waitFor(() => d.querySelector('#c-C1'));
  assert.match(d.body.textContent, /registration period has closed/); assert.equal(d.querySelector('#c-C1').disabled, true);
  assert.equal(btn(d, 'Submit registration').disabled, true); assert.equal(btn(d, 'Save draft').disabled, true);
});

test('Registration page: submitted registration is read-only with printable confirmation; rejection shows reviewer comment and stays editable', async () => {
  registrationFixtures({ closes: '2099-01-01T00:00:00Z', regStatus: 'pending_approval' }); let d = boot('student/registration.html');
  await load('student/registration');
  await waitFor(() => d.querySelector('#confirmation'));
  assert.match(d.querySelector('#confirmation').textContent, /CSC101/); assert.equal(d.querySelectorAll('input[type=checkbox]').length, 0); assert.ok(btn(d, 'Print confirmation')); assert.match(d.body.textContent, /awaiting approval/);
  registrationFixtures({ closes: '2099-01-01T00:00:00Z', regStatus: 'rejected' }); d = boot('student/registration.html');
  await load('student/registration');
  await waitFor(() => d.querySelector('#c-C1'));
  assert.match(d.body.textContent, /rejected: Too many electives/); assert.equal(d.querySelector('#c-C1').checked, true, 'previous selection is restored');
});

test('Registration page: no active semester shows an explanation, never an empty form', async () => {
  registrationFixtures({ closes: '2099-01-01T00:00:00Z' }); fake.table('semesters', () => ({ data: null })); const d = boot('student/registration.html');
  await load('student/registration');
  await waitFor(() => d.body.textContent.includes('no active semester'));
  assert.equal(d.querySelectorAll('input[type=checkbox]').length, 0);
});
