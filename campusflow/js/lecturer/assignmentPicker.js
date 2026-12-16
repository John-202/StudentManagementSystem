import { el } from '../utils/dom.js';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const assignmentLabel = (a) => `${a.courses?.code} — ${a.courses?.title} · ${a.semesters?.academic_sessions?.name ?? ''} ${a.semesters?.name ?? ''}`.trim();

/** Dropdown of the lecturer's own assignments. Preselects ?course=&semester= (validated) else the active semester's first course. */
export function assignmentPicker(assignments, onChange, search = location.search) {
  const q = new URLSearchParams(search), c = q.get('course'), s = q.get('semester');
  const sorted = [...assignments].sort((a, b) => Number(b.semesters?.is_active) - Number(a.semesters?.is_active) || String(a.courses?.code).localeCompare(String(b.courses?.code)));
  const sel = el('select', { class: 'input', id: 'assignment', 'aria-label': 'Course and semester' }, sorted.map((a, i) => el('option', { value: String(i), text: assignmentLabel(a) })));
  const pre = c && s && UUID.test(c) && UUID.test(s) ? sorted.findIndex((a) => a.course_id === c && a.semester_id === s) : -1;
  sel.value = String(pre >= 0 ? pre : 0);
  sel.addEventListener('change', () => onChange(sorted[Number(sel.value)]));
  return { element: el('div', { class: 'field' }, el('label', { for: 'assignment', text: 'Course' }), sel), current: () => sorted[Number(sel.value)] };
}
