import { mountAdminPage, pageHead, failPage } from '../admin/adminPage.js';
import { myAssignments } from '../services/resultsService.js';
import { appUrl } from '../config/constants.js';
import { el } from '../utils/dom.js';
import { logError } from '../utils/errors.js';

(async function init() {
  const page = await mountAdminPage({ title: 'My Courses', activeId: 'courses', permission: 'results.enter' }); if (!page) return;
  const box = el('div', { class: 'card' }, el('div', { class: 'skeleton', 'aria-hidden': 'true' }));
  page.main.append(pageHead('My Courses', 'Courses assigned to you.'), box);
  try {
    const rows = await myAssignments();
    if (!rows.length) { box.replaceChildren(el('div', { class: 'empty', text: 'No courses are assigned to you yet. Your department administrator assigns courses each semester.' })); return; }
    rows.sort((a, b) => Number(b.semesters?.is_active) - Number(a.semesters?.is_active) || a.courses.code.localeCompare(b.courses.code));
    const link = (path, a, text) => el('a', { class: 'btn btn-sm btn-secondary', href: `${appUrl(path)}?course=${encodeURIComponent(a.course_id)}&semester=${encodeURIComponent(a.semester_id)}`, text });
    box.replaceChildren(el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: 'Assigned courses' }),
      el('thead', {}, el('tr', {}, ['Code', 'Title', 'Credits', 'Semester', 'Actions'].map((h) => el('th', { scope: 'col', text: h })))),
      el('tbody', {}, rows.map((a) => el('tr', {}, el('td', {}, el('strong', { text: a.courses.code })), el('td', { text: a.courses.title }), el('td', { text: String(a.courses.credit_units) }),
        el('td', {}, `${a.semesters?.academic_sessions?.name ?? ''} · ${a.semesters?.name ?? ''} `, a.semesters?.is_active ? el('span', { class: 'badge badge-ok', text: 'Active' }) : null),
        el('td', {}, el('div', { class: 'row-actions' }, link('lecturer/students.html', a, 'Students'), link('lecturer/results-management.html', a, 'Results')))))))));
  } catch (e) { logError('my-courses', e); box.replaceChildren(el('div', { class: 'error-state', role: 'alert', text: 'Could not load your courses.' })); }
})().catch(failPage('my-courses'));
