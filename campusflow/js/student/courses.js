import { mountStudentPage, failStudentPage } from './studentPage.js';
import { activeSemester, availableCourses } from '../services/studentService.js';
import { el } from '../utils/dom.js';
import { logError } from '../utils/errors.js';

(async function init() {
  const page = await mountStudentPage({ title: 'Courses', activeId: 'courses' }); if (!page) return;
  const box = el('div', { class: 'card' }, el('div', { class: 'skeleton', 'aria-hidden': 'true' })); page.main.append(box);
  try {
    const sem = await activeSemester();
    if (!sem) { box.replaceChildren(el('div', { class: 'empty', text: 'There is no active semester yet.' })); return; }
    const courses = await availableCourses(sem.id);
    const search = el('input', { class: 'input', type: 'search', id: 'cs', placeholder: 'Search code or title…', autocomplete: 'off' });
    const tbody = el('tbody');
    const draw = () => {
      const t = search.value.trim().toLowerCase(), rows = courses.filter((c) => !t || c.code.toLowerCase().includes(t) || c.title.toLowerCase().includes(t));
      tbody.replaceChildren(...(rows.length ? rows.map((c) => el('tr', {}, el('td', {}, el('strong', { text: c.code })), el('td', { text: c.title }), el('td', { text: String(c.credit_units) }), el('td', { text: c.course_type }),
        el('td', { text: c.level ? String(c.level) : '' }), el('td', { text: c.prerequisites ?? '—' }), el('td', { text: c.lecturers ?? '—' }))) : [el('tr', {}, el('td', { colspan: '7' }, el('div', { class: 'empty', text: 'No courses match.' })))]));
    };
    search.addEventListener('input', draw); draw();
    box.replaceChildren(el('p', { class: 'muted', text: `${sem.academic_sessions?.name ?? ''} · ${sem.name}: courses open to your programme and level.` }),
      el('div', { class: 'field' }, el('label', { for: 'cs', text: 'Search' }), search),
      el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: 'Courses' }),
        el('thead', {}, el('tr', {}, ['Code', 'Title', 'Credits', 'Type', 'Level', 'Prerequisites', 'Lecturer'].map((h) => el('th', { scope: 'col', text: h })))), tbody)));
  } catch (e) { logError('student.courses', e); box.replaceChildren(el('div', { class: 'error-state', role: 'alert', text: 'Could not load courses.' })); }
})().catch(failStudentPage('student.courses'));
