import * as v from './validators.js';

export const GENDERS = ['female', 'male', 'other', 'undisclosed'];
export const STUDENT_STATUSES = ['active', 'suspended', 'deferred', 'withdrawn', 'graduated'];
export const STAFF_ROLES = ['lecturer', 'dept_admin', 'hod', 'system_admin'];
export const FINANCE_ROLES = ['finance_manager', 'finance_supervisor', 'finance_accountant', 'finance_cashier', 'finance_auditor'];

export function studentSchema(mode) {
  const schema = {
    first_name: [(x) => v.required(x, 'First name')], last_name: [(x) => v.required(x, 'Last name')],
    gender: [(x) => v.oneOf(x, GENDERS, 'Gender')], date_of_birth: [(x) => v.required(x, 'Date of birth'), (x) => v.notFutureDate(x, 'Date of birth')],
    phone: [v.phone], programme_id: [(x) => v.required(x, 'Programme')], level: [(x) => v.integerInRange(x, 1, 10, 'Level')],
  };
  if (mode === 'create') {
    schema.email = [(x) => v.required(x, 'Email'), v.email];
    schema.department_id = [(x) => v.required(x, 'Department')];
    schema.admission_year = [(x) => v.integerInRange(x, 1950, new Date().getFullYear() + 1, 'Admission year')];
  } else {
    schema.department_id = [(x) => v.required(x, 'Department')];
    schema.academic_status = [(x) => v.oneOf(x, STUDENT_STATUSES, 'Status')];
  }
  return schema;
}
export function staffSchema() {
  return {
    email: [(x) => v.required(x, 'Email'), v.email], first_name: [(x) => v.required(x, 'First name')], last_name: [(x) => v.required(x, 'Last name')],
    phone: [v.phone], role: [(x) => v.oneOf(x, [...STAFF_ROLES, ...FINANCE_ROLES], 'Role')],
    department_id: [(x, all) => (['lecturer', 'dept_admin', 'hod'].includes(all.role) ? v.required(x, 'Department') : '')],
    finance_unit_id: [(x, all) => (FINANCE_ROLES.includes(all.role) ? v.required(x, 'Finance unit') : '')],
  };
}
