import { openFormDialog } from '../components/formDialog.js';
import { staffSchema } from '../validations/studentRules.js';
import { createAccount } from '../services/adminService.js';
import { ROLE_LABEL } from '../config/constants.js';
import { toast } from '../components/toast.js';

/** Creates staff accounts (students are registered from the Students page). */
export function openUserForm({ departments, financeUnits }) {
  const financeRoles = ['finance_manager', 'finance_supervisor', 'finance_accountant', 'finance_cashier', 'finance_auditor'];
  return openFormDialog({
    title: 'Create staff account', submitLabel: 'Create account',
    intro: 'You will be shown a temporary password to give to the user. They must change it at first sign-in.',
    fields: [
      { id: 'email', label: 'Email', type: 'email', required: true, span2: true },
      { id: 'first_name', label: 'First name', required: true }, { id: 'last_name', label: 'Last name', required: true },
      { id: 'phone', label: 'Phone', type: 'tel' },
      { id: 'role', label: 'Role', required: true, options: ['lecturer', 'dept_admin', 'hod', ...financeRoles, 'system_admin'].map((r) => ({ value: r, label: ROLE_LABEL[r] })) },
      { id: 'department_id', label: 'Department', options: [{ value: '', label: 'Select department' }, ...departments.map((d) => ({ value: d.id, label: d.name }))],
        hint: 'Used for academic staff, not Finance staff or System Administrators.' },
      { id: 'finance_unit_id', label: 'Finance unit', options: [{ value: '', label: 'Select Finance unit' }, ...financeUnits.map((u) => ({ value: u.id, label: u.name }))],
        hint: 'Finance accounts are limited to their assigned unit, except Finance Managers.' },
    ],
    schema: staffSchema(),
    setup(inputs) {
      const sync = () => {
        const role = inputs.role.value, finance = financeRoles.includes(role);
        const academic = ['lecturer', 'dept_admin', 'hod'].includes(role);
        inputs.department_id.disabled = !academic;
        if (!academic) inputs.department_id.value = '';
        inputs.finance_unit_id.disabled = !finance;
        if (!finance) inputs.finance_unit_id.value = '';
      };
      inputs.role.addEventListener('change', sync); sync();
    },
    async onSubmit(v) {
      const res = await createAccount({
        email: v.email, first_name: v.first_name, last_name: v.last_name, phone: v.phone,
        role: v.role, department_id: v.department_id || null, finance_unit_id: v.finance_unit_id || null,
      });
      toast(`Account created${res.identifier ? ` (${res.identifier})` : ''}.`, 'success', 8000);
    },
  });
}
