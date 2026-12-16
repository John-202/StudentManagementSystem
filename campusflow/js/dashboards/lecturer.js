import { el } from '../utils/dom.js';
import { heroHeader, statTile, tileGrid, panel, progress, activityFeed, deadlineList, quickActions, TONE_BY_STATUS, labelOf, relativeTime, emptyState } from '../components/widgets.js';
import { announcementsPanel, heroTitle, heroSubtitle, semesterLabel } from './shared.js';
import { QUICK_ACTIONS } from './quickActions.js';
import { appUrl } from '../config/constants.js';

const n = (v) => Number(v ?? 0);
const entered = (r) => ['draft', 'submitted', 'approved', 'rejected', 'published'].reduce((s, k) => s + n(r[k]), 0);
const submittedCount = (r) => ['submitted', 'approved', 'rejected', 'published'].reduce((s, k) => s + n(r[k]), 0);
/** A course in the active semester needs action when it has students but not every result has been submitted. */
export const needsSubmission = (a) => a.active && n(a.enrolled) > 0 && submittedCount(a.results) < n(a.enrolled);
const verb = { submitted: 'submitted', approved: 'approved', rejected: 'rejected', published: 'published' };

export function renderLecturerDashboard({ ctx, data, announcements, announcementsFailed, now = new Date() }) {
  const active = data.assignments.filter((a) => a.active), pending = active.filter(needsSubmission), published = data.assignments.reduce((s, a) => s + n(a.results.published), 0);
  const link = (path, a, text) => el('a', { class: 'btn btn-sm btn-secondary', href: `${appUrl(path)}?course=${encodeURIComponent(a.course_id)}&semester=${encodeURIComponent(a.semester_id)}`, text });
  const courses = data.assignments.length ? el('ul', { class: 'course-list' }, data.assignments.map((a) => el('li', {}, el('div', { class: 'grow' },
      el('div', {}, el('strong', { text: a.code }), ` ${a.title} `, a.active ? el('span', { class: 'badge badge-green', text: 'Active' }) : el('span', { class: 'badge badge-grey', text: `${a.session} · ${a.semester}` })),
      progress({ label: `Results submitted (${n(a.enrolled)} students)`, value: submittedCount(a.results), max: n(a.enrolled), tone: needsSubmission(a) ? 'amber' : 'green', note: n(a.enrolled) ? `${submittedCount(a.results)} / ${n(a.enrolled)}` : 'No students yet' })),
      el('div', { class: 'row-actions' }, link('lecturer/students.html', a, 'Students'), link('lecturer/results-management.html', a, 'Results'))))) : emptyState('No courses are assigned to you yet. Your department administrator assigns courses each semester.', 'book-open');
  const deadlines = active.filter((a) => a.deadline && new Date(a.deadline) > now).map((a) => ({ label: `${a.code} result submission`, at: a.deadline }));
  return [
    heroHeader({ eyebrow: 'Lecturer', title: heroTitle(ctx, now), subtitle: heroSubtitle('lecturer', now), chips: [semesterLabel(data.semester) ?? 'No active semester'] }),
    tileGrid([statTile({ label: 'Courses this semester', value: active.length, icon: 'book-open', tone: 'teal', href: 'lecturer/my-courses.html' }), statTile({ label: 'Students taught', value: n(data.students_this_semester), icon: 'graduation-cap', tone: 'navy', href: 'lecturer/students.html' }),
      statTile({ label: 'Awaiting submission', value: pending.length, icon: 'file-check', tone: pending.length ? 'amber' : 'green', href: 'lecturer/results-management.html', hint: pending.length ? 'Courses with results still to submit' : 'All submitted' }), statTile({ label: 'Published results', value: published, icon: 'award', tone: 'gold' })]),
    quickActions(QUICK_ACTIONS.lecturer, ctx),
    panel({ title: 'My courses', icon: 'book-open', action: { label: 'All courses', href: 'lecturer/my-courses.html' }, body: courses, className: 'span-all' }),
    el('div', { class: 'grid-2' }, panel({ title: 'Submission deadlines', icon: 'calendar-check', body: deadlineList(deadlines, now) }),
      panel({ title: 'Recent result activity', icon: 'activity', body: activityFeed(data.recent_events.map((e) => ({ title: `${e.course}: ${e.results} result${n(e.results) === 1 ? '' : 's'} ${verb[e.action] ?? e.action}`, meta: relativeTime(e.at, now), tone: TONE_BY_STATUS[e.action] ?? 'teal' })), 'No result activity yet.') })),
    announcementsPanel(announcements, announcementsFailed, 'lecturer/announcements.html'),
  ];
}
