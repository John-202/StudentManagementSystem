import { el, formatDate } from '../utils/dom.js';
import { heroHeader, statTile, tileGrid, panel, deadlineList, quickActions, statusBadge, labelOf, emptyState } from '../components/widgets.js';
import { announcementsPanel, avatarNode, heroTitle, heroSubtitle, semesterLabel } from './shared.js';
import { windowState, isEditable } from '../student/registrationLogic.js';
import { QUICK_ACTIONS } from './quickActions.js';
import { appUrl } from '../config/constants.js';

const g = (v, d = 2) => (v == null ? '—' : Number(v).toFixed(d));
export function renderStudentDashboard({ ctx, data, announcements, announcementsFailed, avatarUrl = null, now = new Date() }) {
  const p = data.profile, reg = data.registration, gpa = data.gpa, sem = data.semester, lim = data.limits;
  const win = sem ? windowState(sem, now) : { open: false, reason: '' }, status = reg?.status ?? null;
  const limitHint = lim.min != null && lim.max != null ? `Limit ${lim.min}–${lim.max}` : 'Credit limits not set yet';
  const gpaHint = !gpa.configured ? 'GPA method not configured yet' : gpa.cumulative == null ? 'No published results yet' : `${gpa.credits} credit units`;
  const cta = sem?.is_active !== false && isEditable(status) && win.open
    ? el('div', { class: 'panel cta' }, el('div', {}, el('strong', { text: status === 'rejected' ? 'Your registration needs changes' : status === 'draft' ? 'Finish your course registration' : 'Course registration is open' }),
        el('div', { class: 'muted', text: status === 'rejected' && reg.review_comment ? `Reviewer: ${reg.review_comment}` : `Closes ${formatDate(sem.registration_closes_at, { dateStyle: 'medium', timeStyle: 'short' })}` })),
        el('a', { class: 'btn', href: appUrl('student/registration.html'), text: status === 'draft' || status === 'rejected' ? 'Continue registration' : 'Register for courses' })) : null;
  const courses = reg?.courses?.length ? el('ul', { class: 'course-list' }, reg.courses.map((c) => el('li', {}, el('div', {}, el('strong', { text: c.code }), ` ${c.title}`), el('div', { class: 'row-actions' }, el('span', { class: 'badge badge-gold', text: c.type }), el('span', { class: 'muted', text: `${c.credits} cu` })))))
    : emptyState(sem ? 'You have not registered for any courses this semester.' : 'No semester is active yet.', 'library');
  const results = data.recent_results.length ? el('ul', { class: 'course-list' }, data.recent_results.map((r) => el('li', {}, el('div', { class: 'row-actions' }, el('span', { class: 'result-grade', text: r.grade }), el('div', {}, el('strong', { text: r.code }), el('div', { class: 'muted', text: `${r.title} · ${r.semester}` }))), el('strong', { text: String(r.total) }))))
    : emptyState('No published results yet.', 'award');
  return [
    heroHeader({ eyebrow: `Student · ${p.student_number}`, title: heroTitle(ctx, now), subtitle: `${p.programme} · Level ${p.level}`, avatar: avatarNode(ctx, avatarUrl), chips: [p.department, semesterLabel(sem) ?? 'No active semester', labelOf(p.status)] }),
    cta,
    tileGrid([statTile({ label: 'Cumulative GPA', value: g(gpa.cumulative), icon: 'award', tone: 'gold', hint: gpaHint, href: 'student/results.html' }), statTile({ label: 'Semester GPA', value: g(gpa.semester), icon: 'chart-column', tone: 'teal' }),
      statTile({ label: 'Registered credits', value: reg ? g(reg.total_credits, 0) : '0', icon: 'book-marked', tone: 'navy', hint: limitHint, href: 'student/registration.html' }), statTile({ label: 'Registration status', value: status ? labelOf(status) : 'Not started', icon: 'clipboard-check', tone: status === 'approved' ? 'green' : status ? 'amber' : 'grey', href: 'student/registration.html' })]),
    quickActions(QUICK_ACTIONS.student, ctx),
    el('div', { class: 'grid-2' }, panel({ title: 'My courses this semester', icon: 'library', action: { label: 'Registration', href: 'student/registration.html' }, body: courses }),
      panel({ title: 'Recent results', icon: 'award', action: { label: 'All results', href: 'student/results.html' }, body: results })),
    el('div', { class: 'grid-2' }, panel({ title: 'Important deadlines', icon: 'calendar-check', body: deadlineList(data.deadlines, now) }), announcementsPanel(announcements, announcementsFailed, 'student/announcements.html')),
  ];
}
