// Dialog: manage a lecturer's course assignments for a semester. Authorisation and rules are enforced by the RPCs.
import { el } from '../utils/dom.js';
import { listAllSemesters, listActiveCourses, listAssignments, assignLecturer, unassignLecturer } from '../services/adminService.js';
import { confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { friendlyError, logError } from '../utils/errors.js';

/** allowedDepartments: null = any department; otherwise limit the course picker (UX only; the RPC re-checks). */
export async function openAssignments({ lecturer, allowedDepartments = null }) {
  let semesters, courses;
  try { [semesters, courses] = await Promise.all([listAllSemesters(), listActiveCourses()]); } catch (e) { logError('assignments.load', e); toast(friendlyError(e), 'error'); return; }
  if (!semesters.length) { toast('Create an academic session and semester first.', 'warning'); return; }
  const pickable = allowedDepartments ? courses.filter((c) => allowedDepartments.includes(c.department_id)) : courses;
  const name = `${lecturer.profiles.first_name} ${lecturer.profiles.last_name}`;

  const semSel = el('select', { class: 'input', id: 'asg-sem', 'aria-label': 'Semester' }, semesters.map((s) => el('option', { value: s.id, text: `${s.academic_sessions?.name ?? ''} · ${s.name}${s.is_active ? ' (active)' : ''}` })));
  semSel.value = (semesters.find((s) => s.is_active) ?? semesters[0]).id;
  const courseSel = el('select', { class: 'input', id: 'asg-course', 'aria-label': 'Course to assign' }, [el('option', { value: '', text: 'Select a course' }), ...pickable.map((c) => el('option', { value: c.id, text: `${c.code} — ${c.title}` }))]);
  const list = el('div', { 'aria-live': 'polite' }), msg = el('div');
  const addBtn = el('button', { type: 'button', class: 'btn', text: 'Assign', on: { click: add } });
  const closeBtn = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Close', on: { click: () => close() } });
  const dlg = el('dialog', { class: 'modal modal-wide', 'aria-labelledby': 'asg-title' }, el('h2', { id: 'asg-title', text: `Course assignments: ${name}` }),
    el('div', { class: 'field' }, el('label', { for: 'asg-sem', text: 'Semester' }), semSel), msg, list,
    el('div', { class: 'toolbar' }, el('div', { class: 'field grow' }, el('label', { for: 'asg-course', text: 'Assign a course' }), courseSel), addBtn),
    el('div', { class: 'modal-actions' }, closeBtn));
  let resolve; const done = new Promise((r) => { resolve = r; });
  const close = () => { dlg.close(); dlg.remove(); resolve(); };
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  const say = (type, text) => msg.replaceChildren(text ? el('div', { class: `alert alert-${type}`, role: type === 'error' ? 'alert' : 'status', text }) : '');

  async function refresh() {
    list.replaceChildren(el('div', { class: 'skeleton', 'aria-hidden': 'true' }));
    try {
      const rows = await listAssignments(lecturer.id, semSel.value);
      list.replaceChildren(rows.length ? el('ul', { class: 'feed' }, rows.map((r) => el('li', {}, el('div', { class: 'row-actions' }, el('strong', { text: `${r.courses?.code} — ${r.courses?.title}` }),
        el('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Remove', 'aria-label': `Remove ${r.courses?.code}`, on: { click: () => remove(r) } })))))
        : el('div', { class: 'empty', text: 'No courses assigned for this semester.' }));
    } catch (e) { logError('assignments.list', e); list.replaceChildren(el('div', { class: 'error-state', role: 'alert', text: 'Could not load assignments.' })); }
  }
  async function add() {
    say('error', ''); if (!courseSel.value) { say('error', 'Select a course to assign.'); courseSel.focus(); return; }
    addBtn.disabled = true;
    try { await assignLecturer(lecturer.id, courseSel.value, semSel.value); courseSel.value = ''; say('success', 'Course assigned.'); await refresh(); }
    catch (e) { logError('assignments.add', e); say('error', friendlyError(e)); } finally { addBtn.disabled = false; }
  }
  async function remove(r) {
    if (!(await confirmDialog({ title: 'Remove assignment?', danger: true, confirmText: 'Remove', message: `${r.courses?.code} will no longer be taught by ${name} this semester.` }))) return;
    try { await unassignLecturer(r.id); say('success', 'Assignment removed.'); await refresh(); } catch (e) { logError('assignments.remove', e); say('error', friendlyError(e)); }
  }
  semSel.addEventListener('change', () => { say('error', ''); refresh(); });
  document.body.append(dlg); dlg.showModal(); refresh(); semSel.focus();
  return done;
}
