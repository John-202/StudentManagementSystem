// Department dashboard for Department Administrators and Heads of Department (same data, different emphasis).
import { el } from '../utils/dom.js';
import { heroHeader, statTile, tileGrid, panel, donutChart, barList, progress, activityFeed, quickActions, TONE_BY_STATUS, labelOf, relativeTime, emptyState } from '../components/widgets.js';
import { announcementsPanel, semesterPanel, heroTitle, heroSubtitle, semesterLabel } from './shared.js';
import { QUICK_ACTIONS } from './quickActions.js';

const num = (v) => (v == null ? 0 : Number(v));
const lecturerTable = (rows) => (rows.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: 'Lecturer activity this semester' }),
  el('thead', {}, el('tr', {}, ['Lecturer', 'Courses', 'Results submitted'].map((h) => el('th', { scope: 'col', text: h })))),
  el('tbody', {}, rows.map((r) => el('tr', {}, el('td', { text: r.lecturer }), el('td', { text: String(r.courses) }), el('td', { text: `${r.submitted} / ${r.results}` })))))) : emptyState('No lecturer assignments this semester.', 'users'));
const verb = { submitted: 'submitted', approved: 'approved', rejected: 'rejected', published: 'published' };

export function renderDepartmentDashboard({ ctx, role, data, announcements, announcementsFailed, now = new Date() }) {
  const c = data.counts, reg = data.registrations, res = data.results, perf = data.performance ?? {}, hod = role === 'hod';
  const regDonut = donutChart({ title: 'Registrations by status', centerLabel: 'registrations', items: Object.entries(reg).map(([k, v]) => ({ label: labelOf(k), value: v, tone: TONE_BY_STATUS[k] })) });
  const regFeed = activityFeed(data.recent_registrations.map((r) => ({ title: `${r.student}: ${labelOf(r.status)}`, meta: relativeTime(r.at, now), tone: TONE_BY_STATUS[r.status] ?? 'teal' })), 'No registrations submitted yet.');
  const eventFeed = activityFeed(data.recent_result_events.map((e) => ({ title: `${e.course}: ${e.results} result${e.results === 1 ? '' : 's'} ${verb[e.action] ?? e.action}`, meta: relativeTime(e.at, now), tone: TONE_BY_STATUS[e.action] ?? 'teal' })), 'No result activity yet.');
  const dept = data.departments.join(', ');
  const hero = heroHeader({ eyebrow: dept || 'Department', title: heroTitle(ctx, now), subtitle: heroSubtitle(role, now), chips: [semesterLabel(data.semester) ?? 'No active semester'] });
  if (hod) {
    const pipeline = ['submitted', 'approved', 'published', 'rejected'].map((s) => ({ s, n: num(res[s]) })), total = pipeline.reduce((a, b) => a + b.n, 0) + num(res.draft);
    return [hero,
      tileGrid([statTile({ label: 'Awaiting your review', value: num(res.submitted), icon: 'file-check', tone: num(res.submitted) ? 'amber' : 'green', href: 'hod/result-approvals.html', hint: num(res.submitted) ? 'Results submitted by lecturers' : 'Nothing pending' }),
        statTile({ label: 'Pending registrations', value: num(reg.pending_approval), icon: 'clipboard-check', tone: num(reg.pending_approval) ? 'amber' : 'green', href: 'hod/registrations.html' }),
        statTile({ label: 'Pass rate', value: perf.pass_rate == null ? '—' : `${perf.pass_rate}%`, icon: 'award', tone: 'green', hint: 'Published results, current semester' }),
        statTile({ label: 'Mean score', value: perf.mean ?? '—', icon: 'chart-column', tone: 'gold' }), statTile({ label: 'Students', value: c.students, icon: 'graduation-cap', tone: 'teal' }), statTile({ label: 'Lecturers', value: c.lecturers, icon: 'users', tone: 'navy' })]),
      quickActions(QUICK_ACTIONS.hod, ctx),
      el('div', { class: 'grid-2' },
        panel({ title: 'Academic performance', icon: 'award', action: { label: 'Reports', href: 'hod/reports.html' }, body: el('div', {}, perf.results ? progress({ label: 'Pass rate', value: num(perf.pass_rate), max: 100, tone: 'green', note: `${perf.pass_rate}%` }) : null,
          barList({ title: 'Grade distribution', items: data.grade_distribution.map((g) => ({ label: g.grade, value: g.results, tone: 'teal' })) })) }),
        panel({ title: 'Result approval pipeline', icon: 'file-check', body: total ? el('div', {}, ...pipeline.map((p) => progress({ label: labelOf(p.s), value: p.n, max: total, tone: TONE_BY_STATUS[p.s] === 'amber' ? 'amber' : TONE_BY_STATUS[p.s] === 'red' ? 'red' : 'green' }))) : emptyState('No results this semester yet.', 'file-check') })),
      el('div', { class: 'grid-2' }, panel({ title: 'Lecturer activity', icon: 'users', body: lecturerTable(data.lecturer_activity) }), panel({ title: 'Recent result activity', icon: 'activity', body: eventFeed })),
      el('div', { class: 'grid-2' }, panel({ title: 'Registrations by status', icon: 'clipboard-check', action: { label: 'Review', href: 'hod/registrations.html' }, body: regDonut }), semesterPanel(data.semester)),
      announcementsPanel(announcements, announcementsFailed, 'hod/announcements.html')];
  }
  return [hero,
    tileGrid([statTile({ label: 'Students', value: c.students, icon: 'graduation-cap', tone: 'teal', href: 'admin/students.html' }), statTile({ label: 'Lecturers', value: c.lecturers, icon: 'users', tone: 'navy', href: 'admin/lecturers.html' }),
      statTile({ label: 'Active courses', value: c.courses, icon: 'library', tone: 'amber', href: 'admin/courses.html' }), statTile({ label: 'Pending registrations', value: num(reg.pending_approval), icon: 'clipboard-check', tone: num(reg.pending_approval) ? 'amber' : 'green', href: 'admin/registrations.html', hint: 'This semester' }),
      statTile({ label: 'Approved registrations', value: num(reg.approved), icon: 'badge-check', tone: 'green' }), statTile({ label: 'Published results', value: num(res.published), icon: 'award', tone: 'gold' })]),
    quickActions(QUICK_ACTIONS.dept_admin, ctx),
    el('div', { class: 'grid-2' }, panel({ title: 'Registrations by status', icon: 'clipboard-check', action: { label: 'Review', href: 'admin/registrations.html' }, body: regDonut }),
      panel({ title: 'Students by programme', icon: 'book-open', body: barList({ title: 'Students by programme', items: data.students_by_programme.map((p) => ({ label: p.name, value: p.students })) }) })),
    el('div', { class: 'grid-2' }, panel({ title: 'Students by level', icon: 'graduation-cap', body: barList({ title: 'Students by level', items: Object.entries(data.students_by_level).map(([l, n]) => ({ label: `Level ${l}`, value: n, tone: 'navy' })) }) }),
      panel({ title: 'Recent registrations', icon: 'activity', body: regFeed })),
    el('div', { class: 'grid-2' }, panel({ title: 'Lecturer activity', icon: 'users', action: { label: 'Lecturers', href: 'admin/lecturers.html' }, body: lecturerTable(data.lecturer_activity) }), panel({ title: 'Recent result activity', icon: 'file-check', body: eventFeed })),
    el('div', { class: 'grid-2' }, semesterPanel(data.semester), announcementsPanel(announcements, announcementsFailed, 'admin/announcements.html'))];
}
