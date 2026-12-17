import { mountAdminPage, pageHead, addButton, editButton, failPage } from './adminPage.js';
import { createDataTable } from '../components/dataTable.js';
import { openLecturerCreate, openLecturerEdit } from './lecturerForm.js';
import { openAssignments } from './assignments.js';
import { listLecturers, listDepartments } from '../services/adminService.js';
import { departmentIds, can } from '../guards/access.js';
import { el, refreshIcons } from '../utils/dom.js';
import { logError } from '../utils/errors.js';

(async function init() {
  const page = await mountAdminPage({ title: 'Lecturers', activeId: 'lecturers', permission: 'lecturers.read' }); if (!page) return;
  const { ctx, role, main } = page;
  const perm = (c) => ctx.permissions.some((p) => p.code === c);
  let departments;
  try { departments = await listDepartments(); } catch (e) { logError('lecturers.refs', e); main.append(el('div', { class: 'card error-state', role: 'alert', text: 'Could not load departments. Please refresh.' })); return; }
  const manageEverywhere = can(ctx, 'lecturers.manage') && ctx.permissions.some((p) => p.code === 'lecturers.manage' && p.scope === 'global' && p.department_id == null);
  const assignEverywhere = role === 'system_admin' || ctx.permissions.some((p) => p.code === 'courses.assign_lecturer' && p.scope === 'global' && p.department_id == null);
  const mine = role === 'system_admin' || manageEverywhere ? null : departmentIds(ctx, role === 'hod' ? 'hod' : 'dept_admin');
  const allowed = role === 'system_admin' || manageEverywhere || assignEverywhere ? departments : departments.filter((d) => mine.includes(d.id));
  const assignmentDepartments = assignEverywhere ? null : mine;
  const statusBadge = (s) => el('span', { class: `badge ${s === 'active' ? 'badge-ok' : 'badge-muted'}`, text: s.replace('_', ' ') });

  const table = createDataTable({
    caption: 'Lecturers', searchLabel: 'Search by name or email', defaultSort: { key: 'staff_number', asc: true }, emptyText: 'No lecturers registered yet.', fetchPage: listLecturers,
    filters: [{ name: 'department_id', label: 'Department', options: allowed.map((d) => ({ value: d.id, label: d.name })) },
      { name: 'employment_status', label: 'Employment', options: ['active', 'on_leave', 'suspended', 'retired', 'terminated'].map((s) => ({ value: s, label: s.replace('_', ' ') })) }],
    columns: [{ label: 'Staff no.', sortKey: 'staff_number', render: (r) => el('strong', { text: r.staff_number }) },
      { label: 'Name', render: (r) => el('div', {}, el('div', { text: `${r.title ? `${r.title} ` : ''}${r.profiles.first_name} ${r.profiles.last_name}` }), el('div', { class: 'muted', text: r.profiles.email })) },
      { label: 'Department', render: (r) => r.departments?.name ?? '—' }, { label: 'Employment', render: (r) => statusBadge(r.employment_status) },
      { label: 'Actions', render: (r) => el('div', { class: 'row-actions' },
        perm('courses.assign_lecturer') ? el('button', { type: 'button', class: 'btn btn-sm', text: 'Courses', 'aria-label': `Manage courses of ${r.profiles.first_name} ${r.profiles.last_name}`, on: { click: () => openAssignments({ lecturer: r, allowedDepartments: assignmentDepartments }) } }) : null,
        perm('lecturers.manage') ? editButton(`Edit ${r.profiles.first_name} ${r.profiles.last_name}`, async () => { if (await openLecturerEdit(r, { departments: allowed })) table.reload(); }) : null) }],
  });
  main.append(pageHead('Lecturers', 'Register lecturers, manage employment status and course assignments.',
    perm('lecturers.manage') ? addButton('Register lecturer', async () => { if (await openLecturerCreate({ departments: allowed })) table.reload(); }) : null), el('div', { class: 'card' }, table.element));
  refreshIcons(); table.load();
})().catch(failPage('lecturers'));
