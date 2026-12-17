import { mountAdminPage, pageHead, failPage } from '../admin/adminPage.js';
import { myAssignments, courseRoster } from '../services/resultsService.js';
import { assignmentPicker } from './assignmentPicker.js';
import { toCsv, downloadCsv } from '../utils/csv.js';
import { toast } from '../components/toast.js';
import { el } from '../utils/dom.js';
import { logError } from '../utils/errors.js';

(async function init() {
  const page = await mountAdminPage({ title: 'Students', activeId: 'students', permission: 'results.enter' }); if (!page) return;
  const list = el('div', { 'aria-live': 'polite' }), top = el('div', { class: 'card' }, list);
  page.main.append(pageHead('Course Students', 'Students appear after their registration for this exact course and semester is approved by the HOD.'));
  let assignments; try { assignments = await myAssignments(); } catch (e) { logError('students.assign', e); page.main.append(el('div', { class: 'card error-state', role: 'alert', text: 'Could not load your courses.' })); return; }
  if (!assignments.length) { page.main.append(el('div', { class: 'card empty', text: 'No courses are assigned to you yet.' })); return; }
  let rows = [], cur;
  const csvBtn = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Download CSV', disabled: true, on: { click: () => {
    downloadCsv(`${cur.courses.code}-${cur.semesters?.name ?? 'semester'}-students.csv`.replace(/[^\w.-]+/g, '_'),
      toCsv(['Student ID', 'Last name', 'First name', 'Level'], rows.map((s) => [s.student_number, s.last_name, s.first_name, s.level]))); toast('Student list downloaded.', 'success'); } } });
  async function load(a) {
    cur = a; csvBtn.disabled = true; list.replaceChildren(el('div', { class: 'skeleton', 'aria-hidden': 'true' }));
    try {
      const items = await courseRoster(a.course_id, a.semester_id);
      rows = items.map((i) => i.student).filter(Boolean).sort((x, y) => x.last_name.localeCompare(y.last_name));
      list.replaceChildren(rows.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: 'Enrolled students' }),
        el('thead', {}, el('tr', {}, ['Student ID', 'Name', 'Level'].map((h) => el('th', { scope: 'col', text: h })))),
        el('tbody', {}, rows.map((s) => el('tr', {}, el('td', { text: s.student_number }), el('td', { text: `${s.last_name}, ${s.first_name}` }), el('td', { text: String(s.level) }))))))
        : el('div', { class: 'empty', text: 'No students have an approved registration for this exact course and semester. Ask the HOD to approve pending registrations.' }));
      csvBtn.disabled = !rows.length;
    } catch (e) { logError('students.roster', e); list.replaceChildren(el('div', { class: 'error-state', role: 'alert', text: 'Could not load the student list.' })); }
  }
  const picker = assignmentPicker(assignments, load);
  top.prepend(el('div', { class: 'toolbar' }, el('div', { class: 'grow' }, picker.element), csvBtn));
  page.main.append(top); load(picker.current());
})().catch(failPage('lecturer.students'));
