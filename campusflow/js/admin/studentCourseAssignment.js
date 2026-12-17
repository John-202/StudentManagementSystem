// HOD course assignment dialog. The database RPC revalidates every selected course and approves the registration.
import { el } from '../utils/dom.js';
import { listAllSemesters, studentCourseAssignmentOptions, assignStudentCourses } from '../services/adminService.js';
import { toast } from '../components/toast.js';
import { friendlyError, logError } from '../utils/errors.js';

export async function openStudentCourseAssignment(student) {
  let semesters;
  try { semesters = await listAllSemesters(); }
  catch (e) { logError('student-courses.semesters', e); toast(friendlyError(e), 'error'); return false; }
  if (!semesters.length) { toast('Create an academic session and semester first.', 'warning'); return false; }

  const name = `${student.first_name} ${student.last_name}`;
  const semester = el('select', { class: 'input', id: 'student-course-semester', 'aria-label': 'Semester' },
    semesters.map((s) => el('option', { value: s.id, text: `${s.academic_sessions?.name ?? ''} · ${s.name}${s.is_active ? ' (active)' : ''}` })));
  semester.value = (semesters.find((s) => s.is_active) ?? semesters[0]).id;
  const rows = el('div', { 'aria-live': 'polite' });
  const message = el('div', { 'aria-live': 'polite' });
  const save = el('button', { type: 'button', class: 'btn', text: 'Assign and approve', on: { click: saveSelection } });
  const closeButton = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Close', on: { click: close } });
  const dialog = el('dialog', { class: 'modal modal-wide', 'aria-labelledby': 'student-course-title' },
    el('h2', { id: 'student-course-title', text: `Assign courses: ${name}` }),
    el('p', { class: 'muted', text: 'Select eligible courses. The database checks prerequisites, registration dates and credit limits; a valid assignment is approved immediately.' }),
    el('div', { class: 'field' }, el('label', { for: 'student-course-semester', text: 'Semester' }), semester),
    message, rows,
    el('div', { class: 'modal-actions' }, closeButton, save));
  let resolve;
  const done = new Promise((r) => { resolve = r; });
  let saved = false;
  let optionsLoaded = false;
  function close() { dialog.close(); dialog.remove(); resolve(saved); }
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
  function showMessage(type, text) {
    message.replaceChildren(text ? el('div', { class: `alert alert-${type}`, role: type === 'error' ? 'alert' : 'status', text }) : '');
  }
  async function loadOptions() {
    rows.replaceChildren(el('div', { class: 'skeleton', 'aria-hidden': 'true' }));
    save.disabled = true;
    optionsLoaded = false;
    try {
      const options = await studentCourseAssignmentOptions(student.id, semester.value);
      optionsLoaded = options.length > 0;
      rows.replaceChildren(options.length ? el('ul', { class: 'feed' }, options.map((course) => {
        const input = el('input', { type: 'checkbox', value: course.course_id, checked: course.selected, 'aria-label': `${course.code} — ${course.title}` });
        return el('li', {}, el('label', {}, input, ' ', el('strong', { text: `${course.code} — ${course.title}` }),
          el('span', { class: 'muted', text: ` · ${course.credit_units} credits` })));
      })) : el('div', { class: 'empty', text: 'No eligible courses are available for this student and semester.' }));
    } catch (e) {
      logError('student-courses.options', e);
      rows.replaceChildren(el('div', { class: 'error-state', role: 'alert', text: friendlyError(e) }));
    } finally { save.disabled = !optionsLoaded; }
  }
  async function saveSelection() {
    showMessage('', '');
    const courseIds = [...rows.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value);
    save.disabled = true;
    try {
      await assignStudentCourses(student.id, semester.value, courseIds);
      saved = true;
      toast('Course selection assigned and approved.', 'success');
      close();
    } catch (e) {
      logError('student-courses.assign', e);
      showMessage('error', friendlyError(e));
      save.disabled = false;
    }
  }
  semester.addEventListener('change', () => { showMessage('', ''); loadOptions(); });
  document.body.append(dialog);
  dialog.showModal();
  await loadOptions();
  semester.focus();
  return done;
}
