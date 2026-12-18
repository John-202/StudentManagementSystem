// Role navigation. `href: null` = module planned but not built yet (rendered disabled, never a dead link).
const D = { id: 'dashboard', label: 'Dashboard', icon: 'layout-dashboard' };
const FINANCE_NAV = [
  { id: 'fees', label: 'Finance & Transactions', icon: 'wallet', href: 'finance/fees.html' },
  { id: 'notifications', label: 'Notifications', icon: 'bell', href: 'finance/notifications.html' },
];
export const NAV = {
  system_admin: [
    { ...D, href: 'admin/dashboard.html' },
    { id: 'users', label: 'Users', icon: 'user-cog', href: 'admin/users.html' }, { id: 'students', label: 'Students', icon: 'graduation-cap', href: 'admin/students.html' },
    { id: 'lecturers', label: 'Lecturers', icon: 'users', href: 'admin/lecturers.html' }, { id: 'departments', label: 'Departments', icon: 'building-2', href: 'admin/departments.html' },
    { id: 'programmes', label: 'Programmes', icon: 'book-open', href: 'admin/programmes.html' }, { id: 'courses', label: 'Courses', icon: 'library', href: 'admin/courses.html' },
    { id: 'sessions', label: 'Academic Sessions', icon: 'calendar-range', href: 'admin/academic-sessions.html' }, { id: 'announcements', label: 'Announcements', icon: 'megaphone', href: 'admin/announcements.html' },
    { id: 'reports', label: 'Reports', icon: 'chart-column', href: 'admin/reports.html' }, { id: 'fees', label: 'Finance', icon: 'wallet', href: 'finance/fees.html' }, { id: 'audit', label: 'Audit Logs', icon: 'scroll-text', href: 'admin/audit-logs.html' },
    { id: 'settings', label: 'Settings', icon: 'settings', href: 'admin/settings.html' }, { id: 'notifications', label: 'Notifications', icon: 'bell', href: 'admin/notifications.html' },
  ],
  dept_admin: [
    { ...D, href: 'admin/dashboard.html' },
    { id: 'students', label: 'Students', icon: 'graduation-cap', href: 'admin/students.html' }, { id: 'lecturers', label: 'Lecturers', icon: 'users', href: 'admin/lecturers.html' },
    { id: 'courses', label: 'Courses', icon: 'library', href: 'admin/courses.html' }, { id: 'registrations', label: 'Registrations', icon: 'clipboard-check', href: 'admin/registrations.html' },
    { id: 'announcements', label: 'Announcements', icon: 'megaphone', href: 'admin/announcements.html' }, { id: 'reports', label: 'Reports', icon: 'chart-column', href: 'admin/reports.html' },
    { id: 'notifications', label: 'Notifications', icon: 'bell', href: 'admin/notifications.html' },
  ],
  hod: [
    { ...D, href: 'hod/dashboard.html' },
    { id: 'approvals', label: 'Result Approvals', icon: 'file-check', href: 'hod/result-approvals.html' }, { id: 'registrations', label: 'Registrations', icon: 'clipboard-check', href: 'hod/registrations.html' }, { id: 'announcements', label: 'Announcements', icon: 'megaphone', href: 'hod/announcements.html' }, { id: 'performance', label: 'Academic Performance', icon: 'award' },
    { id: 'students', label: 'Students', icon: 'graduation-cap', href: 'admin/students.html', permission: 'students.read' },
    { id: 'lecturers', label: 'Lecturers', icon: 'users', href: 'admin/lecturers.html', permission: 'lecturers.read' },
    { id: 'courses', label: 'Courses', icon: 'library', href: 'admin/courses.html', permission: 'courses.read' },
    { id: 'reports', label: 'Reports', icon: 'chart-column', href: 'hod/reports.html' },
    { id: 'notifications', label: 'Notifications', icon: 'bell', href: 'hod/notifications.html' },
  ],
  lecturer: [
    { ...D, href: 'lecturer/dashboard.html' },
    { id: 'courses', label: 'My Courses', icon: 'book-open', href: 'lecturer/my-courses.html' }, { id: 'students', label: 'Students', icon: 'graduation-cap', href: 'lecturer/students.html' },
    { id: 'results', label: 'Results', icon: 'file-check', href: 'lecturer/results-management.html' }, { id: 'announcements', label: 'Announcements', icon: 'megaphone', href: 'lecturer/announcements.html' },
    { id: 'notifications', label: 'Notifications', icon: 'bell', href: 'lecturer/notifications.html' },
  ],
  finance_officer: FINANCE_NAV,
  finance_manager: FINANCE_NAV,
  finance_supervisor: FINANCE_NAV,
  finance_accountant: FINANCE_NAV,
  finance_cashier: FINANCE_NAV,
  finance_auditor: FINANCE_NAV,
  student: [
    { ...D, href: 'student/dashboard.html' },
    { id: 'profile', label: 'My Profile', icon: 'user', href: 'student/profile.html' }, { id: 'courses', label: 'Courses', icon: 'library', href: 'student/courses.html' },
    { id: 'registration', label: 'Registration', icon: 'clipboard-check', href: 'student/registration.html' }, { id: 'results', label: 'Results', icon: 'award', href: 'student/results.html' },
    { id: 'fees', label: 'Fees', icon: 'wallet', href: 'student/fees.html' },
    { id: 'announcements', label: 'Announcements', icon: 'megaphone', href: 'student/announcements.html' },
    { id: 'notifications', label: 'Notifications', icon: 'bell', href: 'student/notifications.html' },
  ],
};
