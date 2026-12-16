// Reports & analytics for administrators, department administrators and HODs (scope enforced by the RPCs).
import { mountAdminPage, pageHead, failPage } from './adminPage.js';
import { createDataTable } from '../components/dataTable.js';
import { barChart } from '../components/barChart.js';
import { buildField } from '../components/form.js';
import { REPORTS, STUDENT_STATUSES, buildArgs, aggregate, describeFilters, tableRows, memoryPage } from '../reports/definitions.js';
import { runReport } from '../services/reportService.js';
import { listDepartments, listProgrammes, listAllSemesters } from '../services/adminService.js';
import { exportCsv, exportXlsx, exportPdf } from '../utils/exporters.js';
import { toast } from '../components/toast.js';
import { el, formatDate } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';

const LABELS = { session: 'Academic session', semester: 'Semester', department: 'Department', programme: 'Programme', level: 'Level', status: 'Student status', from: 'From date', to: 'To date' };

(async function init() {
  const page = await mountAdminPage({ title: 'Reports', activeId: 'reports', permission: 'reports.view' }); if (!page) return;
  const { ctx, main } = page;
  let departments, programmes, semesters;
  try { [departments, programmes, semesters] = await Promise.all([listDepartments(), listProgrammes(), listAllSemesters()]); }
  catch (e) { logError('reports.refs', e); main.append(el('div', { class: 'card error-state', role: 'alert', text: 'Could not load report filters. Please refresh.' })); return; }
  const grants = ctx.permissions.filter((p) => p.code === 'reports.view');
  const global = grants.some((g) => g.scope === 'global' && g.department_id == null);
  const myDepts = global ? departments : departments.filter((d) => grants.some((g) => g.department_id === d.id));   // UX only; RPCs enforce scope
  const sessions = [...new Map(semesters.map((s) => [s.academic_sessions?.name, s.academic_sessions?.name])).keys()].filter(Boolean);
  const names = { department: Object.fromEntries(departments.map((d) => [d.id, d.name])), programme: Object.fromEntries(programmes.map((p) => [p.id, p.name])),
    semester: Object.fromEntries(semesters.map((s) => [s.id, `${s.academic_sessions?.name ?? ''} · ${s.name}`])) };

  const reportSel = el('select', { class: 'input', id: 'report-type' }, REPORTS.map((r) => el('option', { value: r.id, text: r.label })));
  const filterBox = el('div', { class: 'form-grid' }), note = el('p', { class: 'muted' }), msg = el('div', { 'aria-live': 'polite' }), out = el('div', { 'aria-live': 'polite' });
  const runBtn = el('button', { type: 'button', class: 'btn', text: 'Run report' });
  let inputs = {}, state = { def: REPORTS[0], rows: null, values: {} };

  const opt = (label, list) => [{ value: '', label }, ...list];
  function buildFilters() {
    filterBox.replaceChildren(); inputs = {}; const def = state.def;
    const fields = {
      session: { options: opt('All sessions', sessions.map((s) => ({ value: s, label: s }))) },
      semester: { options: opt('All semesters', semesters.map((s) => ({ value: s.id, label: `${s.academic_sessions?.name ?? ''} · ${s.name}` }))) },
      department: { options: opt(global ? 'All departments' : 'All my departments', myDepts.map((d) => ({ value: d.id, label: d.name }))) },
      programme: { options: opt('All programmes', programmes.map((p) => ({ value: p.id, label: p.name }))) },
      level: { options: opt('All levels', Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: `Level ${i + 1}` }))) },
      status: { options: opt('All statuses', STUDENT_STATUSES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))) },
      from: { type: 'date' }, to: { type: 'date' },
    };
    for (const f of def.filters) { const { wrapper, input } = buildField({ id: `f-${f}`, label: LABELS[f], ...fields[f] }); inputs[f] = input; filterBox.append(wrapper); }
    inputs.department?.addEventListener('change', () => {          // programmes follow the chosen department
      if (!inputs.programme) return; const d = inputs.department.value;
      inputs.programme.replaceChildren(...opt('All programmes', programmes.filter((p) => !d || p.department_id === d).map((p) => ({ value: p.id, label: p.name }))).map((o) => Object.assign(document.createElement('option'), { value: o.value, textContent: o.label })));
    });
    inputs.session?.addEventListener('change', () => {              // semesters follow the chosen session (UI-only filter)
      if (!inputs.semester) return; const s = inputs.session.value;
      inputs.semester.replaceChildren(...opt('All semesters', semesters.filter((m) => !s || m.academic_sessions?.name === s).map((m) => ({ value: m.id, label: `${m.academic_sessions?.name ?? ''} · ${m.name}` }))).map((o) => Object.assign(document.createElement('option'), { value: o.value, textContent: o.label })));
    });
    note.textContent = def.note ?? ''; out.replaceChildren(); msg.replaceChildren(); state.rows = null;
  }

  function exportPayload() {
    const def = state.def;
    return { filename: def.id, title: def.label, subtitle: `${describeFilters(def, state.values, names)} · Generated ${new Date().toLocaleString()}`, headers: def.columns.map((c) => c.label), rows: tableRows(def, state.rows) };
  }
  const exportBtn = (label, fn) => { const b = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: label, on: { click: async () => {
    b.disabled = true; try { await fn(exportPayload()); } catch (e) { logError(`reports.export.${label}`, e); toast(friendlyError(e), 'error'); } finally { b.disabled = false; } } } }); return b; };

  function render() {
    const { def, rows, values } = state;
    const table = createDataTable({ caption: def.label, searchLabel: 'Filter these results', pageSize: 15, emptyText: 'No data matches these filters.',
      fetchPage: async (a) => memoryPage(rows, a), columns: def.columns.map((c) => ({ label: c.label, sortKey: c.key, render: (r) => (r[c.key] == null ? '' : String(r[c.key])) })) });
    out.replaceChildren(
      el('div', { class: 'print-only' }, el('h2', { text: def.label }), el('p', { text: describeFilters(def, values, names) }), el('p', { text: `Generated ${formatDate(new Date().toISOString(), { dateStyle: 'long', timeStyle: 'short' })}` })),
      el('div', { class: 'toolbar report-toolbar' }, el('span', { class: 'muted', role: 'status', text: `${rows.length} row${rows.length === 1 ? '' : 's'}` }),
        el('div', { class: 'row-actions' }, exportBtn('CSV', async (p) => { exportCsv(p); }), exportBtn('Excel', exportXlsx), exportBtn('PDF', exportPdf), exportBtn('Print', async () => window.print()))),
      def.chart && rows.length ? barChart({ title: def.chart.title, items: aggregate(rows, def.chart) }) : null, table.element);
    table.load();
  }

  runBtn.addEventListener('click', async () => {
    msg.replaceChildren();
    const values = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value]));
    if (values.from && values.to && values.from > values.to) { msg.append(el('div', { class: 'alert alert-error', role: 'alert', text: 'The "from" date must not be after the "to" date.' })); return; }
    runBtn.disabled = true; runBtn.textContent = 'Running…'; out.replaceChildren(el('div', { class: 'skeleton', 'aria-hidden': 'true' }));
    try { state.rows = await runReport(state.def, buildArgs(state.def, values)); state.values = values; render(); }
    catch (e) { logError('reports.run', e); out.replaceChildren(); msg.append(el('div', { class: 'alert alert-error', role: 'alert', text: friendlyError(e) })); state.rows = null; }
    finally { runBtn.disabled = false; runBtn.textContent = 'Run report'; }
  });
  reportSel.addEventListener('change', () => { state.def = REPORTS.find((r) => r.id === reportSel.value); buildFilters(); });
  buildFilters();
  main.append(pageHead('Reports', 'Operational and academic reports, limited to the data you are authorised to see.'),
    el('div', { class: 'card report-toolbar' }, el('div', { class: 'field' }, el('label', { for: 'report-type', text: 'Report' }), reportSel), note, filterBox, msg, el('div', { class: 'row-actions' }, runBtn)), el('div', { class: 'card' }, out));
})().catch(failPage('reports'));
