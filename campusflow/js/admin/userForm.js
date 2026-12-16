import { openFormDialog } from '../components/formDialog.js';
import { staffSchema } from '../validations/studentRules.js';
import { createAccount } from '../services/adminService.js';
import { ROLE_LABEL } from '../config/constants.js';
import { toast } from '../components/toast.js';

/** Creates staff accounts (students are registered from the Students page). */
export function openUserForm({ departments }) {
  return openFormDialog({
    title: 'Create staff account', submitLabel: 'Create account',
    intro: 'The user receives an email invitation to set their own password.',
    fields: [
      { id: 'email', label: 'Email', type: 'email', required: true, span2: true },
      { id: 'first_name', label: 'First name', required: true }, { id: 'last_name', label: 'Last name', required: true },
      { id: 'phone', label: 'Phone', type: 'tel' },
      { id: 'role', label: 'Role', required: true, options: ['lecturer', 'dept_admin', 'hod', 'system_admin'].map((r) => ({ value: r, label: ROLE_LABEL[r] })) },
      { id: 'department_id', label: 'Department', options: [{ value: '', label: 'Select department' }, ...departments.map((d) => ({ value: d.id, label: d.name }))],
        hint: 'Not used for System Administrators.' },
    ],
    schema: staffSchema(),
    setup(inputs) {
      const sync = () => { const none = inputs.role.value === 'system_admin'; inputs.department_id.disabled = none; if (none) inputs.department_id.value = ''; };
      inputs.role.addEventListener('change', sync); sync();
    },
    async onSubmit(v) {
      const res = await createAccount({ email: v.email, first_name: v.first_name, last_name: v.last_name, phone: v.phone, role: v.role, department_id: v.department_id || null });
      toast(`Account created${res.identifier ? ` (${res.identifier})` : ''}. An invitation email was sent.`, 'success', 8000);
    },
  });
}
