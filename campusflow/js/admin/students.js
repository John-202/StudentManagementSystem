import { guardPage } from '../guards/routeGuard.js';
import { mountShell } from '../components/shell.js';
import { createDataTable } from '../components/dataTable.js';
import { confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { openStudentForm } from './studentForm.js';
import { openStudentCourseAssignment } from './studentCourseAssignment.js';
import { listStudents, listDepartments, listProgrammes, setAccountStatus } from '../services/adminService.js';
import { areaOf, roleForArea, departmentIds, can } from '../guards/access.js';
import { ROLE_LABEL } from '../config/constants.js';
import { STUDENT_STATUSES } from '../validations/studentRules.js';
import { el, icon, refreshIcons } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';

(async function init() {
  const ctx = await guardPage(); if (!ctx) return;
  const role = roleForArea(ctx, areaOf(location.pathname));
  const main = mountShell({ ctx, role, title: 'Students', crumbs: [ROLE_LABEL[role], 'Students'], activeId: 'students' });
  const canManage = ctx.permissions.some((p) => p.code === 'students.manage');
  const canAssignCourses = ctx.permissions.some((p) => p.code === 'registrations.manage');

  let departments, programmes;
  try { [departments, programmes] = await Promise.all([listDepartments(), listProgrammes()]); }
  catch (e) { logError('students.refs', e); main.append(el('div', { class: 'card error-state', role: 'alert', text: 'Could not load reference data. Please refresh.' })); return; }
  const allowedIds = role === 'hod' ? departmentIds(ctx, 'hod') : departmentIds(ctx, 'dept_admin');
  const allowed = role === 'system_admin' || can(ctx, 'students.manage')
    ? departments : departments.filter((d) => allowedIds.includes(d.id));

  const table = createDataTable({
    caption: 'Students', searchLabel: 'Search by name or student ID', defaultSort: { key: 'last_name', asc: true },
    emptyText: 'No students registered yet.', fetchPage: listStudents,
    filters: [
      { name: 'department_id', label: 'Department', options: allowed.map((d) => ({ value: d.id, label: d.name })) },
      { name: 'programme_id', label: 'Programme', options: programmes.filter((p) => allowed.some((d) => d.id === p.department_id)).map((p) => ({ value: p.id, label: p.name })) },
      { name: 'level', label: 'Level', options: Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: `Level ${i + 1}` })) },
      { name: 'academic_status', label: 'Status', options: STUDENT_STATUSES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) })) },
    ],
    columns: [
      { label: 'Student ID', sortKey: 'student_number', render: (r) => r.student_number },
      { label: 'Name', sortKey: 'last_name', render: (r) => el('div', {}, el('strong', { text: `${r.last_name}, ${r.first_name}${r.middle_name ? ` ${r.middle_name}` : ''}` }), el('div', { class: 'muted', text: r.profiles?.email ?? '' })) },
      { label: 'Department', render: (r) => r.departments?.name ?? '—' }, { label: 'Programme', render: (r) => r.programmes?.name ?? '—' },
      { label: 'Level', sortKey: 'level', render: (r) => String(r.level) },
      { label: 'Status', render: (r) => el('div', {}, el('span', { class: 'badge', text: r.academic_status }),
          r.profiles?.status !== 'active' ? el('span', { class: 'badge badge-bad', text: ` ${r.profiles?.status ?? 'no account'}` }) : null) },
      ...(canManage || canAssignCourses ? [{ label: 'Actions', render: (r) => el('div', { class: 'row-actions' },
        canAssignCourses ? el('button', { type: 'button', class: 'btn btn-sm', text: 'Assign courses', 'aria-label': `Assign courses to ${r.first_name} ${r.last_name}`,
          on: { click: async () => { if (await openStudentCourseAssignment(r)) table.reload(); } } }) : null,
        canManage ? el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Edit', 'aria-label': `Edit ${r.first_name} ${r.last_name}`,
          on: { click: async () => { if (await openStudentForm({ mode: 'edit', student: r, departments: allowed, programmes })) table.reload(); } } }) : null,
        canManage ? el('button', { type: 'button', class: `btn btn-sm ${r.profiles?.status === 'active' ? 'btn-danger' : ''}`, 'aria-label': `${r.profiles?.status === 'active' ? 'Suspend' : 'Activate'} ${r.first_name} ${r.last_name}`,
          text: r.profiles?.status === 'active' ? 'Suspend' : 'Activate', on: { click: () => toggleAccount(r) } }) : null) }] : []),
    ],
  });

  async function toggleAccount(r) {
    const suspend = r.profiles?.status === 'active';
    const ok = await confirmDialog({ title: suspend ? 'Suspend account?' : 'Activate account?', danger: suspend, confirmText: suspend ? 'Suspend' : 'Activate',
      message: suspend ? `${r.first_name} ${r.last_name} will be unable to use CampusFlow until reactivated.` : `${r.first_name} ${r.last_name} will regain access.` });
    if (!ok) return;
    try { await setAccountStatus(r.profile_id, suspend ? 'suspended' : 'active'); toast(`Account ${suspend ? 'suspended' : 'activated'}.`, 'success'); table.reload(); }
    catch (e) { logError('students.status', e); toast(friendlyError(e), 'error'); }
  }

  main.append(el('div', { class: 'page-head' }, el('div', {}, el('h2', { text: 'Students' }), el('p', { class: 'muted', text: 'Register, search and manage student records.' })),
    canManage ? el('button', { type: 'button', class: 'btn', on: { click: async () => { if (await openStudentForm({ mode: 'create', departments: allowed, programmes })) table.reload(); } } }, icon('plus'), 'Register student') : null),
    el('div', { class: 'card' }, table.element));
  refreshIcons(); table.load();
})().catch((e) => { logError('students', e); document.getElementById('app').replaceChildren(el('p', { class: 'error-state', role: 'alert', text: 'This page could not be loaded. Please refresh.' })); });
