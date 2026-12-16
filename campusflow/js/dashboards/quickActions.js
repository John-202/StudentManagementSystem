// Quick actions per role. Every href must be a real page (tested) and `perm` hides tiles the role cannot use.
export const QUICK_ACTIONS = {
  system_admin: [
    { label: 'Create staff account', icon: 'user-cog', href: 'admin/users.html', perm: 'users.manage' }, { label: 'Register student', icon: 'graduation-cap', href: 'admin/students.html', perm: 'students.manage' },
    { label: 'Academic sessions', icon: 'calendar-range', href: 'admin/academic-sessions.html', perm: 'sessions.manage' }, { label: 'Policy settings', icon: 'settings', href: 'admin/settings.html', perm: 'settings.manage' },
    { label: 'Reports', icon: 'chart-column', href: 'admin/reports.html', perm: 'reports.view' }, { label: 'Audit logs', icon: 'scroll-text', href: 'admin/audit-logs.html', perm: 'audit.view' }],
  dept_admin: [
    { label: 'Register student', icon: 'graduation-cap', href: 'admin/students.html', perm: 'students.manage' }, { label: 'Review registrations', icon: 'clipboard-check', href: 'admin/registrations.html', perm: 'registrations.review' },
    { label: 'Manage courses', icon: 'library', href: 'admin/courses.html', perm: 'courses.manage' }, { label: 'Lecturers', icon: 'users', href: 'admin/lecturers.html', perm: 'lecturers.read' },
    { label: 'Announcements', icon: 'megaphone', href: 'admin/announcements.html', perm: 'announcements.manage' }, { label: 'Reports', icon: 'chart-column', href: 'admin/reports.html', perm: 'reports.view' }],
  hod: [
    { label: 'Result approvals', icon: 'file-check', href: 'hod/result-approvals.html', perm: 'results.review' }, { label: 'Review registrations', icon: 'clipboard-check', href: 'hod/registrations.html', perm: 'registrations.review' },
    { label: 'Reports', icon: 'chart-column', href: 'hod/reports.html', perm: 'reports.view' }, { label: 'Announcements', icon: 'megaphone', href: 'hod/announcements.html' }],
  lecturer: [
    { label: 'My courses', icon: 'book-open', href: 'lecturer/my-courses.html' }, { label: 'Enter results', icon: 'file-check', href: 'lecturer/results-management.html', perm: 'results.enter' },
    { label: 'Course students', icon: 'graduation-cap', href: 'lecturer/students.html' }, { label: 'Announcements', icon: 'megaphone', href: 'lecturer/announcements.html' }],
  student: [
    { label: 'Register courses', icon: 'clipboard-check', href: 'student/registration.html' }, { label: 'Browse courses', icon: 'library', href: 'student/courses.html' },
    { label: 'My results', icon: 'award', href: 'student/results.html' }, { label: 'My profile', icon: 'user', href: 'student/profile.html' }],
};
