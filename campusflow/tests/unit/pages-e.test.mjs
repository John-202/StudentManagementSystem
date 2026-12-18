import { register } from 'node:module'; register('./helpers/hooks.mjs', import.meta.url);
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
const { fake } = await import('./helpers/fake-supabase.mjs');

const P = (scope, ...codes) => codes.map((code) => ({ code, scope, department_id: scope === 'department' ? 'D1' : null }));
const base = { user_id: 'u1', email: 'x@u.test', first_name: 'Test', last_name: 'User', status: 'active' };
const ctxDeptAdmin = { ...base, roles: [{ code: 'dept_admin', department_id: 'D1' }], permissions: P('department', 'registrations.review', 'registrations.read') };
const ctxLecturer = { ...base, lecturer_id: 'LEC1', roles: [{ code: 'lecturer', department_id: null }], permissions: P('own', 'results.enter') };
const ctxHod = { ...base, roles: [{ code: 'hod', department_id: 'D1' }], permissions: P('department', 'results.review', 'results.publish', 'results.amend', 'registrations.review') };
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
const confirmYes = async (d, label) => { await waitFor(() => d.querySelectorAll('dialog').length >= 1); const dlgs = [...d.querySelectorAll('dialog')]; [...dlgs.at(-1).querySelectorAll('button')].find((b) => b.textContent.trim() === label).click(); };
const fire = (el, type = 'input') => el.dispatchEvent(new window.Event(type, { bubbles: true }));
let n = 0; const load = (m) => import(`../../js/${m}.js?run${++n}`);
const U = { C: '11111111-1111-1111-1111-111111111111', S: '33333333-3333-3333-3333-333333333333' };

test('Registration review: defaults to pending, approve and reject (with required comment) call the RPC', async () => {
  fake.reset(); const d = boot('admin/registrations.html');
  fake.rpc('get_my_context', () => ({ data: ctxDeptAdmin })); fake.rpc('review_registration', () => ({ data: null }));
  fake.table('semesters', () => ({ data: [{ id: 'M1', name: 'Semester 1', is_active: true, academic_sessions: { name: '2026/27' } }] }));
  fake.table('course_registrations', () => ({ count: 1, data: [{ id: 'R1', status: 'pending_approval', total_credits: 6, submitted_at: '2026-10-01T10:00:00Z', review_comment: null,
    students: { student_number: 'CF1', first_name: 'Ann', last_name: 'Bee', level: 1, programmes: { name: 'BSc' } }, semesters: { name: 'Semester 1' }, registration_items: [{ credit_units: 3, courses: { code: 'CSC101', title: 'Intro' } }, { credit_units: 3, courses: { code: 'CSC102', title: 'Basics' } }] }] }));
  await load('admin/registrations');
  await waitFor(() => d.querySelector('button[aria-label^="Review registration"]'));
  const q = fake.calls.find((c) => c.table === 'course_registrations').chain; assert.ok(q.some(([m, a]) => m === 'eq' && a[0] === 'status' && a[1] === 'pending_approval'), 'defaults to pending_approval');
  d.querySelector('button[aria-label^="Review registration"]').click();
  await waitFor(() => d.querySelector('dialog')); assert.match(d.querySelector('dialog').textContent, /CSC101/);
  btn(d, 'Reject…').click(); await waitFor(() => d.querySelectorAll('dialog').length === 2);
  const form = d.querySelectorAll('dialog')[1].querySelector('form'); form.dispatchEvent(new window.Event('submit', { cancelable: true })); await sleep(20);
  assert.match(d.getElementById('comment-error').textContent, /required/); assert.equal(fake.rpcCalls.filter((c) => c.name === 'review_registration').length, 0, 'no call without a comment');
  form.querySelector('#comment').value = 'Exceeds your programme load.'; form.dispatchEvent(new window.Event('submit', { cancelable: true }));
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'review_registration'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'review_registration').args, { p_registration: 'R1', p_approve: false, p_comment: 'Exceeds your programme load.' });
});

function lecturerFixtures({ results = [] } = {}) {
  fake.reset();
  fake.rpc('get_my_context', () => ({ data: ctxLecturer })); fake.rpc('save_scores', () => ({ data: 2 })); fake.rpc('submit_results', () => ({ data: 2 }));
  fake.table('lecturer_courses', () => ({ data: [{ id: 'A1', course_id: U.C, semester_id: U.S, courses: { code: 'CSC101', title: 'Intro', credit_units: 3 }, semesters: { name: 'Semester 1', is_active: true, result_submission_deadline: null, academic_sessions: { name: '2026/27' } } }] }));
  fake.table('system_settings', () => ({ data: [{ key: 'results.max_ca_score', value: 40 }, { key: 'results.max_exam_score', value: 60 }] }));
  fake.rpc('lecturer_roster', () => ({ data: [
    { item_id: 'I1', student_id: 'ST1', student_number: 'CF1', first_name: 'Ann', last_name: 'Bee', level: 1 },
    { item_id: 'I2', student_id: 'ST2', student_number: 'CF2', first_name: 'Cy', last_name: 'Dee', level: 1 }] }));
  fake.table('results', () => ({ data: results })); fake.table('result_approvals', () => ({ data: [] }));
}
test('Lecturer score entry: inline validation, live totals, save draft, submit (save first)', async () => {
  lecturerFixtures(); const d = boot('lecturer/results-management.html');
  await load('lecturer/results-management');
  const ca1 = await waitFor(() => d.querySelector('input[aria-label="CA score for Ann Bee"]'));
  const ex1 = d.querySelector('input[aria-label="Exam score for Ann Bee"]'), ca2 = d.querySelector('input[aria-label="CA score for Cy Dee"]'), ex2 = d.querySelector('input[aria-label="Exam score for Cy Dee"]');
  const submit = btn(d, 'Submit for approval'); assert.equal(submit.disabled, true); assert.match(d.body.textContent, /Maximum: CA 40, Exam 60/);
  ca1.value = '45'; fire(ca1); assert.match(d.body.textContent, /CA cannot exceed 40/); assert.equal(ca1.getAttribute('aria-invalid'), 'true');
  btn(d, 'Save draft').click(); assert.equal(fake.rpcCalls.filter((c) => c.name === 'save_scores').length, 0, 'invalid scores are never sent');
  ca1.value = '30'; fire(ca1); ex1.value = '50'; fire(ex1); assert.equal(ca1.closest('tr').children[4].textContent, '80', 'live total');
  assert.equal(submit.disabled, true, 'still missing Cy Dee');
  ca2.value = '20'; fire(ca2); ex2.value = '35'; fire(ex2); assert.equal(submit.disabled, false);
  btn(d, 'Save draft').click(); await waitFor(() => fake.rpcCalls.find((c) => c.name === 'save_scores'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'save_scores').args, { p_course: U.C, p_semester: U.S, p_scores: [{ registration_item_id: 'I1', ca: '30', exam: '50' }, { registration_item_id: 'I2', ca: '20', exam: '35' }] });
  await sleep(50); fake.rpcCalls.length = 0;
  const ca1b = await waitFor(() => d.querySelector('input[aria-label="CA score for Ann Bee"]')); ca1b.value = '30'; fire(ca1b);
  for (const [l, v] of [['Exam score for Ann Bee', '50'], ['CA score for Cy Dee', '20'], ['Exam score for Cy Dee', '35']]) { const i = d.querySelector(`input[aria-label="${l}"]`); i.value = v; fire(i); }
  btn(d, 'Submit for approval').click(); await confirmYes(d, 'Submit');
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'submit_results'));
  assert.deepEqual(fake.rpcCalls.map((c) => c.name).filter((x) => ['save_scores', 'submit_results'].includes(x)), ['save_scores', 'submit_results'], 'scores are saved before submission');
});
test('Lecturer score entry: submitted and published rows are read-only', async () => {
  lecturerFixtures({ results: [{ id: 'R1', registration_item_id: 'I1', ca_score: 30, exam_score: 50, total_score: 80, grade: 'A', status: 'published' }, { id: 'R2', registration_item_id: 'I2', ca_score: 20, exam_score: 35, total_score: 55, grade: 'C', status: 'submitted' }] });
  const d = boot('lecturer/results-management.html'); await load('lecturer/results-management');
  await waitFor(() => d.querySelector('input[aria-label="CA score for Ann Bee"]'));
  for (const i of d.querySelectorAll('tbody input')) assert.equal(i.disabled, true);
  assert.match(d.querySelector('tbody').textContent, /published/); assert.equal(btn(d, 'Submit for approval').disabled, true); assert.match(d.body.textContent, /already submitted/);
});

test('Lecturer student list explains that HOD approval for the selected course and semester is required', async () => {
  fake.reset();
  fake.rpc('get_my_context', () => ({ data: ctxLecturer }));
  fake.table('lecturer_courses', () => ({ data: [{ id: 'A1', course_id: U.C, semester_id: U.S, courses: { code: 'CSC101', title: 'Intro' }, semesters: { name: 'Semester 1', is_active: true, academic_sessions: { name: '2026/27' } } }] }));
  fake.rpc('lecturer_roster', () => ({ data: [] }));
  const d = boot('lecturer/students.html');
  await load('lecturer/students');
  await waitFor(() => d.body.textContent.includes('No students have an approved registration'));
  assert.match(d.body.textContent, /exact course and semester/);
  assert.match(d.body.textContent, /HOD to approve pending registrations/);
});

test('HOD approvals: approve -> publish -> audited amendment, each through its RPC with exact arguments', async () => {
  fake.reset(); const d = boot('hod/result-approvals.html'); let state = 'submitted';
  fake.rpc('get_my_context', () => ({ data: ctxHod }));
  fake.rpc('result_batches', () => ({ data: [{ course_id: U.C, course_code: 'CSC101', course_title: 'Intro', department_id: 'D1', semester_id: U.S, semester_name: 'Semester 1', session_name: '2026/27', submitted: state === 'submitted' ? 2 : 0, approved: state === 'approved' ? 2 : 0, rejected: 0, published: state === 'published' ? 2 : 0, total: 2 }] }));
  fake.rpc('review_results', () => { state = 'approved'; return { data: 2 }; }); fake.rpc('publish_results', () => { state = 'published'; return { data: 2 }; }); fake.rpc('amend_result', () => ({ data: null }));
  fake.table('results', () => ({ data: [{ id: 'R1', ca_score: 30, exam_score: 50, total_score: 80, maximum_score: 100, percentage_score: 80, grade: 'A', grade_point: 4, remark: 'Excellent', is_pass: true, status: state, students: { student_number: 'CF1', first_name: 'Ann', last_name: 'Bee' } },
    { id: 'R2', ca_score: 20, exam_score: 35, total_score: 55, maximum_score: 100, percentage_score: 55, grade: 'C', grade_point: 2, remark: 'Good', is_pass: true, status: state, students: { student_number: 'CF2', first_name: 'Cy', last_name: 'Dee' } }] }));
  fake.table('system_settings', () => ({ data: [{ key: 'results.max_ca_score', value: 40 }, { key: 'results.max_exam_score', value: 60 }] }));
  fake.table('lecturer_courses', () => ({ data: [{ lecturers: { profile_id: 'PL1', profiles: { first_name: 'Grace', last_name: 'Hopper' } } }] }));
  await load('hod/result-approvals');
  await waitFor(() => d.querySelector('button[aria-label="Open CSC101 Semester 1"]')); d.querySelector('button[aria-label="Open CSC101 Semester 1"]').click();
  await waitFor(() => btn(d, 'Approve 2')); assert.equal(btn(d, 'Publish 2'), undefined, 'cannot publish before approval');
  btn(d, 'Reject…').click(); await waitFor(() => d.querySelectorAll('dialog').length === 2); const rf = d.querySelectorAll('dialog')[1].querySelector('form'); rf.dispatchEvent(new window.Event('submit', { cancelable: true })); await sleep(20);
  assert.match(d.getElementById('comment-error').textContent, /required/); btn(d, 'Cancel', d.querySelectorAll('dialog')[1]).click(); await waitFor(() => d.querySelectorAll('dialog').length === 1);
  btn(d, 'Approve 2').click(); await confirmYes(d, 'Approve'); await waitFor(() => fake.rpcCalls.find((c) => c.name === 'review_results'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'review_results').args, { p_course: U.C, p_semester: U.S, p_approve: true, p_comment: null });
  await waitFor(() => btn(d, 'Publish 2')); btn(d, 'Publish 2').click(); await confirmYes(d, 'Publish'); await waitFor(() => fake.rpcCalls.find((c) => c.name === 'publish_results'));
  await waitFor(() => d.querySelector('button[aria-label="Amend result of Ann Bee"]')); d.querySelector('button[aria-label="Amend result of Ann Bee"]').click();
  await waitFor(() => d.querySelector('#requested_by')); const af = d.querySelector('#requested_by').closest('form');
  af.dispatchEvent(new window.Event('submit', { cancelable: true })); await sleep(20); assert.match(d.getElementById('requested_by-error').textContent, /required/);
  af.querySelector('#ca_score').value = '20'; af.querySelector('#exam_score').value = '30'; af.querySelector('#requested_by').value = 'PL1'; af.querySelector('#reason').value = 'short';
  af.dispatchEvent(new window.Event('submit', { cancelable: true })); await sleep(20); assert.match(d.getElementById('reason-error').textContent, /at least 10/);
  af.querySelector('#reason').value = 'Exam board recheck of script 14'; af.dispatchEvent(new window.Event('submit', { cancelable: true }));
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'amend_result'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'amend_result').args, { p_result: 'R1', p_ca: 20, p_exam: 30, p_requested_by: 'PL1', p_reason: 'Exam board recheck of script 14' });
});

function studentResults(gpaFn) {
  fake.reset(); fake.rpc('get_my_context', () => ({ data: ctxStudent })); fake.rpc('calc_gpa', gpaFn);
  fake.table('results', () => ({ data: [
    { id: 'R1', total_score: 80, maximum_score: 100, percentage_score: 80, grade: 'A', grade_point: 4, remark: 'Excellent', is_pass: true, semester_id: 'M1', courses: { code: 'CSC101', title: 'Intro' }, semesters: { name: 'Semester 1', start_date: '2026-09-01', academic_sessions: { name: '2026/27' } }, registration_items: { credit_units: 3 } },
    { id: 'R2', total_score: 39.99, maximum_score: 100, percentage_score: 39.99, grade: 'F', grade_point: 0, remark: 'Fail', is_pass: false, semester_id: 'M1', courses: { code: 'CSC102', title: 'Basics' }, semesters: { name: 'Semester 1', start_date: '2026-09-01', academic_sessions: { name: '2026/27' } }, registration_items: { credit_units: 3 } },
  ] }));
}
test('Student results: shows only published rows with semester GPA and CGPA from the server', async () => {
  studentResults(() => ({ data: [{ gpa: '3.5', credits: '6' }] })); const d = boot('student/results.html'); await load('student/results');
  await waitFor(() => d.querySelector('.stat-value')); assert.equal(d.querySelector('.stat-value').textContent, '3.50'); assert.match(d.body.textContent, /Semester GPA: 3\.50/); assert.match(d.body.textContent, /CSC101/);
  assert.deepEqual([...d.querySelectorAll('thead th')].map((th) => th.textContent), ['Course / Subject', 'Total marks', 'Percentage score', 'Letter grade', 'Grade point', 'Remark', 'Pass / Fail']);
  assert.match(d.querySelector('tbody').textContent, /80 \/ 100.*80\.00%.*A.*4\.00.*Excellent.*Pass/);
  assert.match(d.querySelector('tbody').textContent, /39\.99 \/ 100.*39\.99%.*F.*0\.00.*Fail.*Fail/);
  assert.doesNotMatch(d.querySelector('table').textContent, /CA|Exam score/, 'component scores are not shown to students');
  assert.ok(btn(d, 'Print result statement'));
});
test('Student results: unconfigured GPA method shows an explanation, not a wrong number', async () => {
  studentResults(() => ({ error: { code: 'P0001', message: 'GPA method is not configured' } })); const d = boot('student/results.html'); await load('student/results');
  await waitFor(() => d.querySelector('.stat-value')); assert.equal(d.querySelector('.stat-value').textContent, '—'); assert.match(d.body.textContent, /GPA method/);
});
