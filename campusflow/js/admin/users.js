import { guardPage } from '../guards/routeGuard.js';
import { mountShell } from '../components/shell.js';
import { createDataTable } from '../components/dataTable.js';
import { confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { openUserForm } from './userForm.js';
import { openRolesDialog } from './rolesDialog.js';
import { listUsers, listDepartments, listFinanceUnits, setAccountStatus, resetToTempPassword } from '../services/adminService.js';
import { areaOf, roleForArea, can } from '../guards/access.js';
import { ROLE_LABEL } from '../config/constants.js';
import { el, icon, refreshIcons } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';

(async function init() {
  const ctx = await guardPage(); if (!ctx) return;
  const role = roleForArea(ctx, areaOf(location.pathname));
  const main = mountShell({ ctx, role, title: 'Users', crumbs: [ROLE_LABEL[role], 'Users'], activeId: 'users' });
  if (!can(ctx, 'users.manage')) { main.append(el('div', { class: 'card empty', role: 'alert', text: 'You do not have permission to manage user accounts.' })); return; }

  let departments, financeUnits;
  try { [departments, financeUnits] = await Promise.all([listDepartments(), listFinanceUnits()]); }
  catch (e) { logError('users.refs', e); main.append(el('div', { class: 'card error-state', role: 'alert', text: 'Could not load reference data. Please refresh.' })); return; }

  const table = createDataTable({
    caption: 'User accounts', searchLabel: 'Search by name or email', defaultSort: { key: 'last_name', asc: true }, fetchPage: listUsers, emptyText: 'No accounts yet.',
    filters: [
      { name: 'role', label: 'Role', options: Object.entries(ROLE_LABEL).map(([value, label]) => ({ value, label })) },
      { name: 'status', label: 'Status', options: ['active', 'suspended', 'pending'].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) })) },
    ],
    columns: [
      { label: 'Name', sortKey: 'last_name', render: (r) => el('strong', { text: `${r.last_name}, ${r.first_name}` }) },
      { label: 'Email', sortKey: 'email', render: (r) => r.email },
      { label: 'Roles', render: (r) => el('div', {}, (r.user_roles ?? []).map((ur) => el('span', { class: 'badge', text: `${ROLE_LABEL[ur.roles?.code] ?? ur.roles?.code} ` }))) },
      { label: 'Status', render: (r) => el('span', { class: `badge ${r.status === 'active' ? 'badge-ok' : r.status === 'suspended' ? 'badge-bad' : 'badge-muted'}`, text: r.status }) },
      { label: 'Actions', render: (r) => el('div', { class: 'row-actions' },
        can(ctx, 'roles.assign') ? el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Roles', 'aria-label': `Manage roles of ${r.first_name} ${r.last_name}`,
          on: { click: async () => { await openRolesDialog({ user: r, departments, financeUnits }); table.reload(); } } }) : null,
        r.id === ctx.user_id ? el('span', { class: 'muted', text: 'You' })
        : el('button', { type: 'button', class: `btn btn-sm ${r.status === 'active' ? 'btn-danger' : ''}`, text: r.status === 'active' ? 'Suspend' : 'Activate',
            'aria-label': `${r.status === 'active' ? 'Suspend' : 'Activate'} ${r.first_name} ${r.last_name}`, on: { click: () => toggle(r) } }),
        r.id === ctx.user_id ? null : el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Reset password', on: { click: () => reset(r) } })) },
    ],
  });
  async function reset(r) {
    if (!(await confirmDialog({ title: 'Reset password?', confirmText: 'Reset', message: `${r.first_name} ${r.last_name} will be signed out and must use a temporary password.` }))) return;
    try { await resetToTempPassword(r.id); table.reload(); }
    catch (e) { logError('users.reset', e); toast(friendlyError(e), 'error'); }
  }
  async function toggle(r) {
    const suspend = r.status === 'active';
    if (!(await confirmDialog({ title: suspend ? 'Suspend account?' : 'Activate account?', danger: suspend, confirmText: suspend ? 'Suspend' : 'Activate',
      message: `${r.first_name} ${r.last_name} (${r.email})` }))) return;
    try { await setAccountStatus(r.id, suspend ? 'suspended' : 'active'); toast(`Account ${suspend ? 'suspended' : 'activated'}.`, 'success'); table.reload(); }
    catch (e) { logError('users.status', e); toast(friendlyError(e), 'error'); }
  }
  main.append(el('div', { class: 'page-head' }, el('div', {}, el('h2', { text: 'User accounts' }), el('p', { class: 'muted', text: 'Create staff accounts and control access.' })),
    el('button', { type: 'button', class: 'btn', on: { click: async () => { if (await openUserForm({ departments, financeUnits })) table.reload(); } } }, icon('plus'), 'Create staff account')),
    el('div', { class: 'card' }, table.element));
  refreshIcons(); table.load();
})().catch((e) => { logError('users', e); document.getElementById('app').replaceChildren(el('p', { class: 'error-state', role: 'alert', text: 'This page could not be loaded. Please refresh.' })); });
