// Report catalogue and pure helpers (argument building, chart aggregation, filter description, in-memory table paging).
const STATUS = ['active', 'suspended', 'deferred', 'withdrawn', 'graduated'];
const col = (key, label, numeric = false) => ({ key, label, numeric });
export const REPORTS = [
  { id: 'population', label: 'Student population', rpc: 'report_population', filters: ['department', 'programme', 'level', 'status'],
    columns: [col('department', 'Department'), col('programme', 'Programme'), col('level', 'Level', true), col('status', 'Status'), col('students', 'Students', true)],
    chart: { title: 'Students by programme', label: 'programme', value: 'students', aggregate: 'sum' } },
  { id: 'registrations', label: 'Course registration statistics', rpc: 'report_registrations', filters: ['session', 'semester', 'department', 'programme', 'level', 'from', 'to'],
    columns: [col('department', 'Department'), col('programme', 'Programme'), col('level', 'Level', true), col('status', 'Status'), col('registrations', 'Registrations', true), col('total_credits', 'Total credits', true), col('avg_credits', 'Avg credits', true)],
    chart: { title: 'Registrations by status', label: 'status', value: 'registrations', aggregate: 'sum' } },
  { id: 'lecturers', label: 'Lecturer course assignments', rpc: 'report_lecturer_assignments', filters: ['session', 'semester', 'department'],
    columns: [col('lecturer', 'Lecturer'), col('staff_number', 'Staff no.'), col('department', 'Department'), col('course_code', 'Course'), col('course_title', 'Title'), col('session', 'Session'), col('semester', 'Semester'), col('enrolled', 'Enrolled', true)] },
  { id: 'performance', label: 'Academic performance by course', rpc: 'report_course_performance', filters: ['session', 'semester', 'department', 'programme', 'level'],
    columns: [col('department', 'Department'), col('course_code', 'Course'), col('course_title', 'Title'), col('session', 'Session'), col('semester', 'Semester'), col('students', 'Students', true), col('mean_score', 'Mean %', true), col('min_score', 'Min %', true), col('max_score', 'Max %', true), col('pass_rate', 'Pass rate %', true)],
    chart: { title: 'Mean score by course', label: 'course_code', value: 'mean_score', aggregate: 'avg' } },
  { id: 'grades', label: 'Grade distribution', rpc: 'report_grade_distribution', filters: ['session', 'semester', 'department', 'programme', 'level'],
    columns: [col('grade', 'Grade'), col('grade_point', 'Grade point', true), col('students', 'Results', true)], chart: { title: 'Results by grade', label: 'grade', value: 'students', aggregate: 'sum' } },
  { id: 'gpa', label: 'GPA distribution', rpc: 'report_gpa_distribution', filters: ['session', 'semester', 'department', 'programme', 'level'],
    columns: [col('band', 'GPA band'), col('students', 'Students', true)], chart: { title: 'Students by GPA band', label: 'band', value: 'students', aggregate: 'sum' },
    note: 'Bands are four equal quarters of the active grading scale\'s top grade point. Leave the semester empty for cumulative GPA.' },
  { id: 'approvals', label: 'Result approval statistics', rpc: 'report_result_status', filters: ['session', 'semester', 'department'],
    columns: [col('department', 'Department'), col('course_code', 'Course'), col('course_title', 'Title'), col('session', 'Session'), col('semester', 'Semester'), col('draft', 'Draft', true), col('submitted', 'Submitted', true), col('approved', 'Approved', true), col('rejected', 'Rejected', true), col('published', 'Published', true)] },
];
export const STUDENT_STATUSES = STATUS;
const PARAM = { department: 'p_department', programme: 'p_programme', level: 'p_level', status: 'p_status', semester: 'p_semester', from: 'p_from', to: 'p_to' };

/** Maps form values to RPC arguments. '' -> null, level -> number, dates -> ISO bounds; UI-only filters (session) are dropped. */
export function buildArgs(def, values) {
  const args = {};
  for (const f of def.filters) {
    const p = PARAM[f]; if (!p) continue;
    const raw = values[f] ?? '';
    if (raw === '') args[p] = null;
    else if (f === 'level') args[p] = Number(raw);
    else if (f === 'from') args[p] = new Date(`${raw}T00:00:00`).toISOString();
    else if (f === 'to') args[p] = new Date(`${raw}T23:59:59.999`).toISOString();
    else args[p] = raw;
  }
  return args;
}
export function aggregate(rows, { label, value, aggregate: how }) {
  const m = new Map();
  for (const r of rows) { const k = String(r[label]); const v = Number(r[value]); const e = m.get(k) ?? { sum: 0, n: 0 }; e.sum += Number.isFinite(v) ? v : 0; e.n += 1; m.set(k, e); }
  return [...m.entries()].map(([name, e]) => ({ label: name, value: how === 'avg' ? Math.round((e.sum / e.n) * 10) / 10 : e.sum }));
}
/** Human description of the active filters for export headers, e.g. "Department: Computer Science; Level: 2". */
export function describeFilters(def, values, names = {}) {
  const parts = def.filters.filter((f) => values[f]).map((f) => `${({ session: 'Session', semester: 'Semester', department: 'Department', programme: 'Programme', level: 'Level', status: 'Status', from: 'From', to: 'To' })[f]}: ${names[f]?.[values[f]] ?? values[f]}`);
  return parts.length ? parts.join('; ') : 'No filters (everything you are authorised to see)';
}
export const tableRows = (def, rows) => rows.map((r) => def.columns.map((c) => r[c.key] ?? ''));
export function memoryPage(rows, { page, pageSize, search, sort }) {
  let out = rows;
  const t = String(search ?? '').trim().toLowerCase();
  if (t) out = out.filter((r) => Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(t)));
  if (sort) {
    const dir = sort.asc ? 1 : -1;
    out = [...out].sort((a, b) => { const x = a[sort.key], y = b[sort.key]; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true })) * dir; });
  }
  return { rows: out.slice((page - 1) * pageSize, page * pageSize), total: out.length };
}
