import { openFormDialog } from '../components/formDialog.js';
import { createAccount, assignFinanceRole } from '../services/adminService.js';
import { FINANCE_ROLES, staffSchema } from '../validations/studentRules.js';
import * as v from '../validations/validators.js';
import { ROLE_LABEL } from '../config/constants.js';
import { supabase } from '../services/supabaseClient.js';
import { AppError } from '../utils/errors.js';
import { toast } from '../components/toast.js';

const roleOptions = FINANCE_ROLES.map((role) => ({ value: role, label: ROLE_LABEL[role] }));
const unitOptions = (units) => [{ value: '', label: 'Select Finance unit' }, ...units.map((unit) => ({ value: unit.id, label: unit.name }))];

export function openFinanceAccountForm({ financeUnits }) {
  return openFormDialog({
    title: 'Create Finance account',
    submitLabel: 'Create account',
    intro: 'The account will be assigned to the selected Finance unit. A temporary password will be shown once.',
    fields: [
      { id: 'email', label: 'Email', type: 'email', required: true, span2: true },
      { id: 'first_name', label: 'First name', required: true },
      { id: 'last_name', label: 'Last name', required: true },
      { id: 'phone', label: 'Phone', type: 'tel' },
      { id: 'role', label: 'Finance role', required: true, options: roleOptions },
      { id: 'finance_unit_id', label: 'Finance unit', required: true, options: unitOptions(financeUnits) },
    ],
    schema: staffSchema(),
    async onSubmit(values) {
      const account = await createAccount({
        email: values.email, first_name: values.first_name, last_name: values.last_name,
        phone: values.phone, role: values.role, department_id: null, finance_unit_id: values.finance_unit_id,
      });
      toast(`Finance account created${account.identifier ? ` (${account.identifier})` : ''}.`, 'success', 8000);
    },
  });
}

export function openAssignFinanceRoleForm({ financeUnits, email = '' }) {
  return openFormDialog({
    title: 'Assign Finance role',
    submitLabel: 'Assign role',
    intro: 'Enter an existing active account and assign it to a Finance unit.',
    fields: [
      { id: 'email', label: 'Account email', type: 'email', required: true, span2: true, value: email },
      { id: 'role', label: 'Finance role', required: true, options: roleOptions },
      { id: 'finance_unit_id', label: 'Finance unit', required: true, options: unitOptions(financeUnits) },
    ],
    schema: {
      email: [(value) => v.required(value, 'Email'), v.email],
      role: [(value) => v.oneOf(value, FINANCE_ROLES, 'Finance role')],
      finance_unit_id: [(value) => v.required(value, 'Finance unit')],
    },
    async onSubmit(values) {
      const { data: profile, error } = await supabase.from('profiles')
        .select('id,status').eq('email', values.email.toLowerCase()).maybeSingle();
      if (error) throw error;
      if (!profile) throw new AppError('No account was found with that email.');
      if (profile.status !== 'active') throw new AppError('Activate the account before assigning Finance access.');
      await assignFinanceRole(profile.id, values.role, values.finance_unit_id);
      toast('Finance role assigned.', 'success');
    },
  });
}
