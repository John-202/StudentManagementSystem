export const APP = Object.freeze({ name: 'CampusFlow', tagline: 'Your Academic Journey, Connected.', version: '0.1.0' });
// App root = folder containing index.html (this file lives in js/config/).
export const APP_ROOT = new URL('../../', import.meta.url);
export const appUrl = (path) => new URL(path, APP_ROOT).href;

export const ROLE_LABEL = Object.freeze({
  system_admin: 'System Administrator', dept_admin: 'Department Administrator', hod: 'Head of Department', lecturer: 'Lecturer', student: 'Student',
  finance_manager: 'Finance Manager', finance_supervisor: 'Finance Supervisor', finance_accountant: 'Finance Accountant',
  finance_cashier: 'Finance Cashier / Junior Officer', finance_auditor: 'Finance Auditor', finance_officer: 'Finance Officer (legacy)',
});
// Landing precedence for users holding several roles.
export const ROLE_PRECEDENCE = Object.freeze([
  'system_admin', 'hod', 'dept_admin', 'lecturer', 'finance_manager', 'finance_supervisor',
  'finance_accountant', 'finance_cashier', 'finance_auditor', 'finance_officer', 'student',
]);
export const ROLE_HOME = Object.freeze({
  system_admin: 'admin/dashboard.html', dept_admin: 'admin/dashboard.html', hod: 'hod/dashboard.html',
  lecturer: 'lecturer/dashboard.html', student: 'student/dashboard.html', finance_officer: 'finance/fees.html',
  finance_manager: 'finance/fees.html', finance_supervisor: 'finance/fees.html', finance_accountant: 'finance/fees.html',
  finance_cashier: 'finance/fees.html', finance_auditor: 'finance/fees.html',
});
// URL area -> roles allowed to open pages in it (UX guard only; the database enforces the real rules).
export const AREA_ROLES = Object.freeze({
  admin: ['system_admin', 'dept_admin', 'hod'], hod: ['hod'], lecturer: ['lecturer'], student: ['student'],
  finance: ['system_admin', 'finance_manager', 'finance_supervisor', 'finance_accountant', 'finance_cashier', 'finance_auditor', 'finance_officer'],
});
export const PASSWORD_MIN_LENGTH = 10; // Align with Supabase Auth > Password settings.
