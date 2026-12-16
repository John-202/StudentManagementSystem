import { register } from 'node:module'; register('./helpers/hooks.mjs', import.meta.url);
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { resolveObjectURL } from 'node:buffer'; import { JSDOM } from 'jsdom';
import { REPORTS, buildArgs, aggregate, describeFilters, tableRows, memoryPage } from '../../js/reports/definitions.js';
import { barChart } from '../../js/components/barChart.js';
import { VENDOR } from '../../js/config/vendor.js';
const { fake } = await import('./helpers/fake-supabase.mjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 2000) { const end = Date.now() + ms; for (;;) { const r = fn(); if (r) return r; if (Date.now() > end) throw new Error('waitFor timed out'); await sleep(10); } }
function boot(path = 'hod/reports.html') {
  const dom = new JSDOM(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'), { url: `https://campus.example/${path}`, pretendToBeVisual: true });
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'location']) Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
  return dom.window.document;
}
const by = (id) => REPORTS.find((r) => r.id === id);

test('catalogue: every report maps to a real RPC in migration 014 and every column/filter is known', () => {
  const sql = readFileSync(new URL('../../database/migrations/014_reports.sql', import.meta.url), 'utf8');
  for (const r of REPORTS) { assert.match(sql, new RegExp(`function public\\.${r.rpc}\\(`), r.rpc); assert.ok(r.columns.length && r.filters.length, r.id); }
  assert.deepEqual(new Set(REPORTS.map((r) => r.id)).size, REPORTS.length);
});
test('buildArgs: empty -> null, level numeric, date bounds, UI-only session dropped, only declared params', () => {
  assert.deepEqual(buildArgs(by('population'), { department: 'D1', programme: '', level: '2', status: '' }), { p_department: 'D1', p_programme: null, p_level: 2, p_status: null });
  const a = buildArgs(by('registrations'), { session: '2026/27', semester: 'M1', from: '2026-09-01', to: '2026-09-30' });
  assert.equal('session' in a, false); assert.equal(a.p_semester, 'M1'); assert.ok(a.p_from.startsWith('2026-09-01') || a.p_from.startsWith('2026-08-31'));
  assert.ok(new Date(a.p_to) > new Date(a.p_from)); assert.equal(a.p_department, null);
  assert.deepEqual(Object.keys(buildArgs(by('lecturers'), {})).sort(), ['p_department', 'p_semester']);
});
test('aggregate sums or averages by label', () => {
  const rows = [{ programme: 'A', students: 3 }, { programme: 'A', students: 4 }, { programme: 'B', students: 1 }];
  assert.deepEqual(aggregate(rows, { label: 'programme', value: 'students', aggregate: 'sum' }), [{ label: 'A', value: 7 }, { label: 'B', value: 1 }]);
  assert.deepEqual(aggregate([{ c: 'X', m: 50 }, { c: 'X', m: 61 }], { label: 'c', value: 'm', aggregate: 'avg' }), [{ label: 'X', value: 55.5 }]);
});
test('describeFilters names the chosen filters, and says so when there are none', () => {
  assert.equal(describeFilters(by('population'), { department: 'D1', level: '2' }, { department: { D1: 'Computer Science' } }), 'Department: Computer Science; Level: 2');
  assert.match(describeFilters(by('population'), {}), /No filters/);
});
test('memoryPage: search, numeric-aware sort, paging', () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({ name: `Course ${i + 1}`, score: i + 1 }));
  assert.equal(memoryPage(rows, { page: 1, pageSize: 10 }).total, 25); assert.equal(memoryPage(rows, { page: 3, pageSize: 10 }).rows.length, 5);
  assert.equal(memoryPage(rows, { page: 1, pageSize: 10, search: 'course 2' }).total, 7);                      // 2, 20..25
  assert.equal(memoryPage(rows, { page: 1, pageSize: 3, sort: { key: 'score', asc: false } }).rows[0].score, 25);
  assert.equal(memoryPage(rows, { page: 1, pageSize: 3, sort: { key: 'name', asc: true } }).rows[1].name, 'Course 2', 'natural string ordering');
  assert.deepEqual(tableRows(by('grades'), [{ grade: 'A', grade_point: 4, students: 2 }]), [['A', 4, 2]]);
});
test('barChart: accessible summary, bars scale to the maximum, labels are text', () => {
  const d = boot(); const c = barChart({ title: 'By grade', items: [{ label: '<b>A</b>', value: 8 }, { label: 'B', value: 4 }] });
  assert.equal(c.getAttribute('role'), 'img'); assert.match(c.getAttribute('aria-label'), /By grade: <b>A<\/b> 8, B 4/); assert.equal(c.querySelectorAll('b').length, 0);
  const bars = [...c.querySelectorAll('.bar')]; assert.equal(bars[0].style.width, '100%'); assert.equal(bars[1].style.width, '50%');
});
test('vendor manifest lists SRI hashes for the lazily loaded libraries', () => {
  for (const v of Object.values(VENDOR)) { assert.match(v.integrity, /^sha384-/); assert.ok(readFileSync(new URL(`../../vendor/${v.file}`, import.meta.url)).length > 10000, v.file); }
});

// ---- exporters ---------------------------------------------------------------------------------------------------------
async function withDownloadSpy(d, fn) {
  const saved = []; window.HTMLAnchorElement.prototype.click = function () { saved.push({ name: this.download, blob: resolveObjectURL(this.href) }); };   // read before the URL is revoked
  await fn(); return saved;
}
test('CSV export: header + rows, formulas neutralised, filename sanitised', async () => {
  const d = boot(); const { exportCsv } = await import('../../js/utils/exporters.js');
  const saved = await withDownloadSpy(d, async () => exportCsv({ filename: 'student population!', headers: ['Programme', 'Students'], rows: [['=HYPERLINK("x")', 3], ['BSc, CS', 5]] }));
  assert.match(saved[0].name, /^student_population-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = await saved[0].blob.text();
  assert.ok(text.includes('Programme,Students\r\n')); assert.ok(text.includes(`"'=HYPERLINK(""x"")",3`), 'formula neutralised with a leading apostrophe and quoted'); assert.ok(text.includes('"BSc, CS",5'));
});
test('Excel export: plain string values (never formulas), styled header, sheet name sanitised', async () => {
  const d = boot(); const log = { rows: [], sheet: null, widths: 0 };
  window.ExcelJS = { Workbook: class { constructor() { this.xlsx = { writeBuffer: async () => new Uint8Array([80, 75]) }; }
    addWorksheet(n) { log.sheet = n; return { addRow: (r) => { log.rows.push(r); return { eachCell() {}, font: {} }; }, getColumn: () => { log.widths += 1; return {}; } }; } } };
  const { exportXlsx } = await import('../../js/utils/exporters.js');
  const saved = await withDownloadSpy(d, () => exportXlsx({ filename: 'x', title: 'Perf: [2026]/27*', subtitle: 'No filters', headers: ['Course', 'Mean'], rows: [['=1+1', 50]] }));
  assert.equal(log.sheet, 'Perf   2026  27'); assert.deepEqual(log.rows[3], ['Course', 'Mean']); assert.deepEqual(log.rows[4], ['=1+1', 50]); assert.equal(typeof log.rows[4][0], 'string'); assert.equal(log.widths, 2); assert.match(saved[0].name, /\.xlsx$/);
});
test('PDF export: landscape for wide tables, header and body passed through, file saved', async () => {
  const d = boot(); const docs = [];
  class Doc { constructor(o) { this.o = o; docs.push(this); this.internal = { pageSize: { getWidth: () => 842, getHeight: () => 595 }, getNumberOfPages: () => 1 }; } setFontSize() {} setTextColor() {} text() {} splitTextToSize(t) { return [t]; }
    autoTable(opt) { this.table = opt; opt.didDrawPage?.(); } save(n) { this.saved = n; } }
  Doc.API = { autoTable() {} }; window.jspdf = { jsPDF: Doc };
  const { exportPdf } = await import('../../js/utils/exporters.js');
  await exportPdf({ filename: 'perf', title: 'T', subtitle: 'S', headers: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], rows: [[1, null, 'x', 'y', 'z', 'w', 'v']] });
  assert.equal(docs[0].o.orientation, 'landscape'); assert.deepEqual(docs[0].table.head, [['a', 'b', 'c', 'd', 'e', 'f', 'g']]); assert.deepEqual(docs[0].table.body, [['1', '', 'x', 'y', 'z', 'w', 'v']]); assert.match(docs[0].saved, /^perf-.*\.pdf$/);
});

// ---- page --------------------------------------------------------------------------------------------------------------
const ctxHod = { user_id: 'u1', email: 'h@u.test', first_name: 'Hal', last_name: 'Head', status: 'active', roles: [{ code: 'hod', department_id: 'D1' }], permissions: [{ code: 'reports.view', scope: 'department', department_id: 'D1' }] };
function pageFixtures(rpcRows) {
  fake.reset(); fake.rpc('get_my_context', () => ({ data: ctxHod }));
  fake.table('departments', () => ({ data: [{ id: 'D1', code: 'CSC', name: 'Computer Science' }, { id: 'D2', code: 'MTH', name: 'Mathematics' }] }));
  fake.table('programmes', () => ({ data: [{ id: 'P1', code: 'B', name: 'BSc CS', department_id: 'D1', max_level: 4 }, { id: 'P2', code: 'M', name: 'BSc Maths', department_id: 'D2', max_level: 4 }] }));
  fake.table('semesters', () => ({ data: [{ id: 'M1', name: 'Semester 1', is_active: true, start_date: '2026-09-01', academic_sessions: { name: '2026/27' } }] }));
  for (const r of REPORTS) fake.rpc(r.rpc, () => rpcRows(r));
}
const btn = (d, t) => [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === t);
let n = 0;
test('Reports page: scoped filter lists, run with exact RPC args, chart + table, CSV/Excel/PDF/Print', async () => {
  pageFixtures(() => ({ data: [{ department: 'Computer Science', programme: '=cmd|calc', level: 1, status: 'active', students: 12 }, { department: 'Computer Science', programme: 'BSc CS', level: 2, status: 'active', students: 8 }] }));
  const d = boot(); await import(`../../js/admin/reports.js?run${++n}`);
  await waitFor(() => d.querySelector('#f-department'));
  assert.deepEqual([...d.querySelectorAll('#f-department option')].map((o) => o.value), ['', 'D1'], 'a department-scoped user is only offered their own department');
  d.querySelector('#f-department').value = 'D1'; d.querySelector('#f-department').dispatchEvent(new window.Event('change'));
  assert.deepEqual([...d.querySelectorAll('#f-programme option')].map((o) => o.value), ['', 'P1'], 'programmes follow the department');
  d.querySelector('#f-level').value = '2'; btn(d, 'Run report').click();
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'report_population'));
  assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'report_population').args, { p_department: 'D1', p_programme: null, p_level: 2, p_status: null });
  await waitFor(() => d.querySelector('figure.chart')); assert.match(d.querySelector('figure.chart').getAttribute('aria-label'), /Students by programme: =cmd\|calc 12, BSc CS 8/); assert.equal(d.querySelectorAll('tbody tr').length, 2);
  assert.match(d.querySelector('.print-only').textContent, /Department: Computer Science; Level: 2/);
  const saved = []; window.HTMLAnchorElement.prototype.click = function () { saved.push(this.download); };
  btn(d, 'CSV').click(); await waitFor(() => saved.length === 1); assert.match(saved[0], /^population-.*\.csv$/);
  const rowsSeen = []; window.ExcelJS = { Workbook: class { constructor() { this.xlsx = { writeBuffer: async () => new Uint8Array([1]) }; } addWorksheet() { return { addRow: (r) => { rowsSeen.push(r); return { eachCell() {}, font: {} }; }, getColumn: () => ({}) }; } } };
  btn(d, 'Excel').click(); await waitFor(() => saved.length === 2); assert.deepEqual(rowsSeen.at(-2), ['Computer Science', '=cmd|calc', 1, 'active', 12], 'all rows are exported, values untouched');
  class Doc { constructor() { this.internal = { pageSize: { getWidth: () => 595, getHeight: () => 842 }, getNumberOfPages: () => 1 }; } setFontSize() {} setTextColor() {} text() {} splitTextToSize(t) { return [t]; } autoTable() {} save(nm) { saved.push(nm); } } Doc.API = { autoTable() {} }; window.jspdf = { jsPDF: Doc };
  btn(d, 'PDF').click(); await waitFor(() => saved.length === 3); assert.match(saved[2], /\.pdf$/);
  let printed = 0; window.print = () => { printed += 1; }; btn(d, 'Print').click(); await waitFor(() => printed === 1);
});
test('Reports page: date range is validated before any request; GPA configuration errors are explained', async () => {
  pageFixtures((r) => (r.id === 'gpa' ? { error: { code: 'P0001', message: 'GPA method is not configured (supported: credit_weighted)' } } : { data: [] }));
  const d = boot(); await import(`../../js/admin/reports.js?run${++n}`); await waitFor(() => d.querySelector('#report-type'));
  d.querySelector('#report-type').value = 'registrations'; d.querySelector('#report-type').dispatchEvent(new window.Event('change'));
  d.querySelector('#f-from').value = '2026-10-10'; d.querySelector('#f-to').value = '2026-10-01'; btn(d, 'Run report').click(); await sleep(30);
  assert.match(d.querySelector('.alert-error').textContent, /"from" date must not be after/); assert.equal(fake.rpcCalls.filter((c) => c.name === 'report_registrations').length, 0, 'no request with an invalid range');
  d.querySelector('#report-type').value = 'gpa'; d.querySelector('#report-type').dispatchEvent(new window.Event('change')); btn(d, 'Run report').click();
  await waitFor(() => d.querySelector('.alert-error')); assert.match(d.querySelector('.alert-error').textContent, /GPA method is not configured/); assert.equal(btn(d, 'CSV'), undefined, 'no export buttons without data');
});
test('Reports page: an empty result says so and still exports nothing misleading', async () => {
  pageFixtures(() => ({ data: [] })); const d = boot(); await import(`../../js/admin/reports.js?run${++n}`); await waitFor(() => d.querySelector('#report-type'));
  btn(d, 'Run report').click(); await waitFor(() => d.querySelector('.empty'));
  assert.match(d.querySelector('.empty').textContent, /No data matches/); assert.equal(d.querySelector('figure.chart'), null); assert.match(d.querySelector('[role=status]').textContent, /0 rows/);
});
