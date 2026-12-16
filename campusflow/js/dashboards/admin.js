import { el } from '../utils/dom.js';
import { heroHeader, statTile, tileGrid, panel, donutChart, barList, activityFeed, quickActions, TONE_BY_STATUS, labelOf, relativeTime } from '../components/widgets.js';
import { announcementsPanel, semesterPanel, heroTitle, heroSubtitle, semesterLabel } from './shared.js';
import { QUICK_ACTIONS } from './quickActions.js';
import { ROLE_LABEL, appUrl } from '../config/constants.js';

const VERB = { insert: 'created', update: 'updated', delete: 'deleted' };
const what = (t) => t.replace(/_/g, ' ');
export function renderAdminDashboard({ ctx, data, announcements, announcementsFailed, now = new Date() }) {
  const c = data.counts;
  return [
    heroHeader({ eyebrow: 'System overview', title: heroTitle(ctx, now), subtitle: heroSubtitle('system_admin', now), chips: [semesterLabel(data.semester) ?? 'No active semester'] }),
    data.unconfigured_settings > 0 ? el('div', { class: 'alert alert-warning', role: 'status' }, `${data.unconfigured_settings} institutional policy setting${data.unconfigured_settings === 1 ? ' is' : 's are'} not configured yet, so registration, results or ID generation may be unavailable. `, el('a', { href: appUrl('admin/settings.html'), text: 'Open settings' })) : null,
    tileGrid([statTile({ label: 'Students', value: c.students, icon: 'graduation-cap', tone: 'teal', href: 'admin/students.html' }), statTile({ label: 'Lecturers', value: c.lecturers, icon: 'users', tone: 'navy', href: 'admin/lecturers.html' }),
      statTile({ label: 'Departments', value: c.departments, icon: 'building-2', tone: 'gold', href: 'admin/departments.html' }), statTile({ label: 'Programmes', value: c.programmes, icon: 'book-open', tone: 'green', href: 'admin/programmes.html' }),
      statTile({ label: 'Courses', value: c.courses, icon: 'library', tone: 'amber', href: 'admin/courses.html' }), statTile({ label: 'User accounts', value: c.accounts, icon: 'user-cog', tone: 'navy', href: 'admin/users.html' })]),
    quickActions(QUICK_ACTIONS.system_admin, ctx),
    el('div', { class: 'grid-2' },
      panel({ title: 'Account status', icon: 'shield-check', action: { label: 'Manage users', href: 'admin/users.html' }, body: donutChart({ title: 'Accounts by status', centerLabel: 'accounts', items: Object.entries(data.accounts_by_status).map(([k, v]) => ({ label: labelOf(k), value: v, tone: TONE_BY_STATUS[k] })) }) }),
      panel({ title: 'Students by department', icon: 'building-2', body: barList({ title: 'Students by department', items: data.students_by_department.map((d) => ({ label: d.name, value: d.students })) }) })),
    el('div', { class: 'grid-2' },
      panel({ title: 'Student academic status', icon: 'graduation-cap', body: donutChart({ title: 'Students by academic status', centerLabel: 'students', items: Object.entries(data.students_by_status).map(([k, v]) => ({ label: labelOf(k), value: v, tone: TONE_BY_STATUS[k] })) }) }),
      panel({ title: 'Accounts by role', icon: 'users', body: barList({ title: 'Accounts by role', items: Object.entries(data.accounts_by_role).map(([k, v]) => ({ label: ROLE_LABEL[k] ?? k, value: v, tone: 'navy' })) }) })),
    el('div', { class: 'grid-2' },
      panel({ title: 'Recent system activity', icon: 'activity', action: { label: 'Audit log', href: 'admin/audit-logs.html' },
        body: activityFeed(data.recent_activity.map((a) => ({ title: `${a.actor} ${VERB[a.action] ?? a.action} ${what(a.entity_table)}`, meta: relativeTime(a.created_at, now), tone: a.action === 'delete' ? 'red' : a.action === 'insert' ? 'green' : 'teal' })), 'No activity recorded yet.') }),
      semesterPanel(data.semester)),
    announcementsPanel(announcements, announcementsFailed, 'admin/announcements.html'),
  ];
}
