import { mountStudentPage, failStudentPage } from './studentPage.js';
import { myResults, gpa } from '../services/resultsService.js';
import { el, icon, refreshIcons } from '../utils/dom.js';
import { logError } from '../utils/errors.js';

const fmt = (g) => (g?.unavailable ? '—' : g?.gpa == null ? '—' : g.gpa.toFixed(2));
(async function init() {
  const page = await mountStudentPage({ title: 'Results', activeId: 'results' }); if (!page) return;
  const { ctx, main } = page, box = el('div'); main.append(box);
  box.append(el('div', { class: 'card' }, el('div', { class: 'skeleton', 'aria-hidden': 'true' })));
  try {
    const rows = await myResults();
    if (!rows.length) { box.replaceChildren(el('div', { class: 'card empty', text: 'No published results yet. Results appear here once your department publishes them.' })); return; }
    const bySem = new Map();
    for (const r of rows) { const k = r.semester_id; if (!bySem.has(k)) bySem.set(k, { sem: r.semesters, rows: [] }); bySem.get(k).rows.push(r); }
    const sems = [...bySem.entries()].sort((a, b) => String(b[1].sem?.start_date).localeCompare(String(a[1].sem?.start_date)));
    const [cgpa, ...semGpas] = await Promise.all([gpa(ctx.student_id), ...sems.map(([id]) => gpa(ctx.student_id, id))]);
    box.replaceChildren(
      el('div', { class: 'stat-grid' }, el('div', { class: 'card stat' }, el('div', { class: 'stat-icon' }, icon('award')), el('div', {}, el('div', { class: 'stat-value', text: fmt(cgpa) }), el('div', { class: 'stat-label', text: 'Cumulative GPA (CGPA)' }))),
        el('div', { class: 'card stat' }, el('div', { class: 'stat-icon' }, icon('book-marked')), el('div', {}, el('div', { class: 'stat-value', text: cgpa.credits ? String(cgpa.credits) : '—' }), el('div', { class: 'stat-label', text: 'Credit units earned' })))),
      cgpa.unavailable ? el('div', { class: 'alert alert-warning', role: 'status', text: 'GPA is not shown yet because the institution has not configured the GPA method.' }) : null,
      ...sems.map(([id, g], i) => {
        const resultRows = g.rows.map((r) => {
          const passStatus = r.is_pass === true ? 'Pass' : r.is_pass === false ? 'Fail' : '—';
          const badge = r.is_pass === true ? 'badge-ok' : r.is_pass === false ? 'badge-bad' : 'badge-muted';
          return el('tr', {},
            el('td', {}, el('strong', { text: r.courses?.code }), el('div', { text: r.courses?.title })),
            el('td', { text: `${r.total_score} / ${r.maximum_score}` }),
            el('td', { text: r.percentage_score == null ? '—' : `${Number(r.percentage_score).toFixed(2)}%` }),
            el('td', {}, el('strong', { text: r.grade ?? '—' })),
            el('td', { text: r.grade_point == null ? '—' : Number(r.grade_point).toFixed(2) }),
            el('td', { text: r.remark ?? '—' }),
            el('td', {}, el('span', { class: `badge ${badge}`, text: passStatus })));
        });
        return el('section', { class: 'card', 'aria-label': g.sem?.name },
          el('div', { class: 'page-head' }, el('h2', { class: 'card-title', text: `${g.sem?.academic_sessions?.name ?? ''} · ${g.sem?.name ?? ''}` }),
            el('span', { class: 'badge', text: `Semester GPA: ${fmt(semGpas[i])}` })),
          el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
            el('caption', { class: 'sr-only', text: `Results for ${g.sem?.name}` }),
            el('thead', {}, el('tr', {}, ['Course / Subject', 'Total marks', 'Percentage score', 'Letter grade', 'Grade point', 'Remark', 'Pass / Fail'].map((h) => el('th', { scope: 'col', text: h })))),
            el('tbody', {}, resultRows))));
      }),
      el('button', { type: 'button', class: 'btn btn-secondary no-print', on: { click: () => window.print() } }, icon('file-check'), 'Print result statement'));
    refreshIcons();
  } catch (e) { logError('student.results', e); box.replaceChildren(el('div', { class: 'card error-state', role: 'alert', text: 'Could not load your results.' })); }
})().catch(failStudentPage('student.results'));
