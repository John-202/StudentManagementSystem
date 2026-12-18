import test from 'node:test'; import assert from 'node:assert/strict';
import * as a from '../../js/guards/access.js';

const root = new URL('https://campus.example/app/');
const ctx = (...codes) => ({ roles: codes.map((c) => (typeof c === 'string' ? { code: c, department_id: null } : c)) });

test('primaryRole precedence & home', () => {
  assert.equal(a.primaryRole(ctx('student', 'lecturer')), 'lecturer');
  assert.equal(a.primaryRole(ctx('dept_admin', 'hod')), 'hod');
  assert.equal(a.primaryRole(ctx('system_admin', 'student')), 'system_admin');
  assert.equal(a.primaryRole(ctx()), null); assert.equal(a.primaryRole(null), null);
  assert.equal(a.homePath(ctx('student')), 'student/dashboard.html'); assert.equal(a.homePath(ctx('dept_admin')), 'admin/dashboard.html');
});
test('area access', () => {
  assert.equal(a.areaOf('/app/student/dashboard.html'), 'student'); assert.equal(a.areaOf('/login.html'), null);
  assert.equal(a.canAccessArea(ctx('student'), 'student'), true);
  assert.equal(a.canAccessArea(ctx('student'), 'admin'), false);
  assert.equal(a.canAccessArea(ctx('lecturer'), 'hod'), false);
  assert.equal(a.canAccessArea(ctx('dept_admin'), 'admin'), true);
  assert.equal(a.canAccessArea(ctx({ code: 'hod', department_id: 'D1' }), 'admin'), true);
  assert.equal(a.canAccessArea(ctx('student'), null), true);
  assert.equal(a.roleForArea(ctx('dept_admin', 'system_admin'), 'admin'), 'system_admin');
  assert.equal(a.roleForArea(ctx('student'), 'admin'), null);
  assert.equal(a.canAccessArea(ctx('finance_cashier'), 'finance'), true);
  assert.equal(a.roleForArea(ctx('finance_auditor'), 'finance'), 'finance_auditor');
});
test('can() mirrors SQL scope semantics', () => {
  const c = { permissions: [
    { code: 'users.manage', scope: 'global', department_id: null },
    { code: 'students.read', scope: 'department', department_id: 'D1' },
    { code: 'results.enter', scope: 'own', department_id: null }] };
  assert.equal(a.can(c, 'users.manage'), true);
  assert.equal(a.can(c, 'students.read', 'D1'), true);
  assert.equal(a.can(c, 'students.read', 'D2'), false);
  assert.equal(a.can(c, 'students.read'), false);          // department scope needs a department
  assert.equal(a.can(c, 'audit.view'), false);
  assert.equal(a.can({ permissions: [{ code: 'x', scope: 'global', department_id: 'D1' }] }, 'x'), false); // scoped grant is not global
  assert.equal(a.can({ permissions: [{ code: 'registrations.manage', scope: 'global', department_id: null }] }, 'registrations.manage'), true);
});
test('finance permissions are scoped to assigned finance units unless global', () => {
  const c = { permissions: [
    { code: 'finance.read', scope: 'department', finance_unit_id: 'F1' },
    { code: 'finance.reports.view', scope: 'global', finance_unit_id: null },
  ] };
  assert.equal(a.canFinance(c, 'finance.read', 'F1'), true);
  assert.equal(a.canFinance(c, 'finance.read', 'F2'), false);
  assert.equal(a.canFinance(c, 'finance.read'), false);
  assert.equal(a.canFinance(c, 'finance.reports.view', 'F2'), true);
});
test('safeNext blocks open redirects', () => {
  assert.equal(a.safeNext('/app/student/results.html', root), '/app/student/results.html');
  assert.equal(a.safeNext('student/results.html?x=1', root), '/app/student/results.html?x=1');
  for (const bad of ['https://evil.example/app/x', '//evil.example/app/x', '/other/x', 'javascript:alert(1)', '/app/login.html', null, '']) assert.equal(a.safeNext(bad, root), null, String(bad));
});
test('departmentIds', () => {
  assert.deepEqual(a.departmentIds(ctx({ code: 'hod', department_id: 'D1' }, { code: 'dept_admin', department_id: 'D2' }), 'hod'), ['D1']);
});
