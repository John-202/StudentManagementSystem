// Dialog: view, appoint and revoke administrative roles for one user (department admin / HOD / system admin).
import { el } from '../utils/dom.js';
import { listUserRoles, assignRole, assignFinanceRole, revokeRole } from '../services/adminService.js';
import { ROLE_LABEL } from '../config/constants.js';
import { confirmDialog } from '../components/modal.js';
import { friendlyError, logError } from '../utils/errors.js';

const FINANCE_ROLES = ['finance_manager', 'finance_supervisor', 'finance_accountant', 'finance_cashier', 'finance_auditor'];
const ASSIGNABLE = ['dept_admin', 'hod', 'system_admin', ...FINANCE_ROLES];
export function openRolesDialog({ user, departments, financeUnits }) {
  const list = el('div', { 'aria-live': 'polite' }), msg = el('div');
  const roleSel = el('select', { class: 'input', id: 'rd-role', 'aria-label': 'Role' }, ASSIGNABLE.map((r) => el('option', { value: r, text: ROLE_LABEL[r] })));
  const deptSel = el('select', { class: 'input', id: 'rd-dept', 'aria-label': 'Department' }, [el('option', { value: '', text: 'Select department' }), ...departments.map((d) => el('option', { value: d.id, text: d.name }))]);
  const financeSel = el('select', { class: 'input', id: 'rd-finance-unit', 'aria-label': 'Finance unit' }, [el('option', { value: '', text: 'Select Finance unit' }), ...financeUnits.map((u) => el('option', { value: u.id, text: u.name }))]);
  const addBtn = el('button', { type: 'button', class: 'btn', text: 'Assign role', on: { click: add } });
  const dlg = el('dialog', { class: 'modal modal-wide', 'aria-labelledby': 'rd-title' }, el('h2', { id: 'rd-title', text: `Roles: ${user.first_name} ${user.last_name}` }), el('p', { class: 'muted', text: user.email }), msg, list,
    el('div', { class: 'toolbar' }, el('div', { class: 'field' }, el('label', { for: 'rd-role', text: 'Role' }), roleSel),
      el('div', { class: 'field grow' }, el('label', { for: 'rd-dept', text: 'Academic department' }), deptSel),
      el('div', { class: 'field grow' }, el('label', { for: 'rd-finance-unit', text: 'Finance unit' }), financeSel), addBtn),
    el('div', { class: 'modal-actions' }, el('button', { type: 'button', class: 'btn btn-secondary', text: 'Close', on: { click: () => close() } })));
  let resolve; const done = new Promise((r) => { resolve = r; });
  const close = () => { dlg.close(); dlg.remove(); resolve(); };
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  const say = (type, text) => msg.replaceChildren(text ? el('div', { class: `alert alert-${type}`, role: type === 'error' ? 'alert' : 'status', text }) : '');
  const sync = () => {
    const finance = FINANCE_ROLES.includes(roleSel.value), academic = ['dept_admin', 'hod'].includes(roleSel.value);
    deptSel.disabled = !academic;
    financeSel.disabled = !finance;
    if (!academic) deptSel.value = '';
    if (!finance) financeSel.value = '';
  };
  roleSel.addEventListener('change', sync); sync();

  async function refresh() {
    try {
      const rows = await listUserRoles(user.id);
      list.replaceChildren(rows.length ? el('ul', { class: 'feed' }, rows.map((r) => {
        const base = ['student', 'lecturer'].includes(r.roles?.code);
        const scopeName = r.finance_units?.name ?? r.departments?.name;
        return el('li', {}, el('div', { class: 'row-actions' }, el('span', {}, el('strong', { text: ROLE_LABEL[r.roles?.code] ?? r.roles?.code }), scopeName ? ` · ${scopeName}` : ''),
          base ? el('span', { class: 'badge badge-muted', text: 'From record' }) : el('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Revoke', 'aria-label': `Revoke ${ROLE_LABEL[r.roles?.code]}`, on: { click: () => revoke(r) } })));
      })) : el('div', { class: 'empty', text: 'No roles.' }));
    } catch (e) { logError('roles.list', e); list.replaceChildren(el('div', { class: 'error-state', role: 'alert', text: 'Could not load roles.' })); }
  }
  async function add() {
    say('error', '');
    if (FINANCE_ROLES.includes(roleSel.value) ? !financeSel.value : ['dept_admin', 'hod'].includes(roleSel.value) && !deptSel.value) {
      say('error', FINANCE_ROLES.includes(roleSel.value) ? 'Select a Finance unit for this role.' : 'Select a department for this role.');
      (FINANCE_ROLES.includes(roleSel.value) ? financeSel : deptSel).focus(); return;
    }
    addBtn.disabled = true;
    try {
      if (FINANCE_ROLES.includes(roleSel.value)) await assignFinanceRole(user.id, roleSel.value, financeSel.value);
      else await assignRole(user.id, roleSel.value, deptSel.value);
      say('success', 'Role assigned.'); await refresh();
    } catch (e) { logError('roles.add', e); say('error', friendlyError(e)); } finally { addBtn.disabled = false; }
  }
  async function revoke(r) {
    if (!(await confirmDialog({ title: 'Revoke role?', danger: true, confirmText: 'Revoke', message: `${ROLE_LABEL[r.roles?.code]} will be removed from ${user.first_name} ${user.last_name}.` }))) return;
    try { await revokeRole(r.id); say('success', 'Role revoked.'); await refresh(); } catch (e) { logError('roles.revoke', e); say('error', friendlyError(e)); }
  }
  document.body.append(dlg); dlg.showModal(); refresh();
  return done;
}
