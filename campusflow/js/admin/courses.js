import { mountAdminPage, pageHead, addButton, activeBadge, editButton, failPage, yesNoOptions } from './adminPage.js';
import { createDataTable } from '../components/dataTable.js';
import { openFormDialog } from '../components/formDialog.js';
import { courseSchema } from '../validations/configRules.js';
import { pagedQuery, saveCourse, listDepartments, listProgrammes, listCoursesLite, courseLinks } from '../services/adminService.js';
import { departmentIds } from '../guards/access.js';
import { toast } from '../components/toast.js';
import { el, refreshIcons } from '../utils/dom.js';
import { logError, friendlyError } from '../utils/errors.js';

const range = (n, label) => Array.from({ length: n }, (_, i) => ({ value: String(i + 1), label: `${label} ${i + 1}` }));

(async function init() {
  const page = await mountAdminPage({ title: 'Courses', activeId: 'courses', permission: 'courses.manage' }); if (!page) return;
  const { ctx, role, main } = page;
  let departments, programmes, courses;
  try { [departments, programmes, courses] = await Promise.all([listDepartments(), listProgrammes(), listCoursesLite()]); }
  catch (e) { logError('courses.refs', e); main.append(el('div', { class: 'card error-state', role: 'alert', text: 'Could not load reference data. Please refresh.' })); return; }
  const allowed = role === 'system_admin' ? departments : departments.filter((d) => departmentIds(ctx, 'dept_admin').includes(d.id));

  const table = createDataTable({
    caption: 'Courses', searchLabel: 'Search by code or title', defaultSort: { key: 'code', asc: true }, emptyText: 'No courses yet.',
    fetchPage: (a) => pagedQuery({ table: 'courses', select: 'id,code,title,credit_units,department_id,level,semester_number,course_type,is_active,departments(name)', searchCols: ['code', 'title'],
      filterMap: { department_id: 'department_id', level: 'level', semester_number: 'semester_number', course_type: 'course_type', status: 'is_active' }, ...a }),
    filters: [{ name: 'department_id', label: 'Department', options: departments.map((d) => ({ value: d.id, label: d.name })) },
      { name: 'level', label: 'Level', options: range(10, 'Level') }, { name: 'semester_number', label: 'Semester', options: range(4, 'Semester') },
      { name: 'course_type', label: 'Type', options: [{ value: 'compulsory', label: 'Compulsory' }, { value: 'elective', label: 'Elective' }] },
      { name: 'status', label: 'Status', options: [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }] }],
    columns: [{ label: 'Code', sortKey: 'code', render: (r) => el('strong', { text: r.code }) }, { label: 'Title', sortKey: 'title', render: (r) => r.title },
      { label: 'Credits', sortKey: 'credit_units', render: (r) => String(r.credit_units) }, { label: 'Department', render: (r) => r.departments?.name ?? '—' },
      { label: 'Level', sortKey: 'level', render: (r) => String(r.level) }, { label: 'Sem.', render: (r) => String(r.semester_number) },
      { label: 'Type', render: (r) => el('span', { class: 'badge badge-gold', text: r.course_type }) }, { label: 'Status', render: (r) => activeBadge(r.is_active) },
      { label: 'Actions', render: (r) => el('div', { class: 'row-actions' }, editButton(`Edit ${r.code}`, () => open(r))) }],
  });

  async function open(c = null) {
    const edit = Boolean(c); let links = { programmeIds: [], prereqIds: [] };
    if (edit) { try { links = await courseLinks(c.id); } catch (e) { logError('courses.links', e); toast(friendlyError(e), 'error'); return; } }
    const saved = await openFormDialog({
      title: edit ? `Edit ${c.code}` : 'Create course', schema: courseSchema(edit ? 'edit' : 'create'), submitLabel: edit ? 'Save changes' : 'Create course',
      fields: [
        { id: 'code', label: 'Course code', required: true, value: c?.code ?? '' }, { id: 'title', label: 'Title', required: true, value: c?.title ?? '' },
        { id: 'credit_units', label: 'Credit units', type: 'number', step: '0.5', required: true, value: String(c?.credit_units ?? 3) },
        ...(edit ? [] : [{ id: 'department_id', label: 'Department', required: true, options: [{ value: '', label: 'Select department' }, ...allowed.map((d) => ({ value: d.id, label: d.name }))] }]),
        { id: 'level', label: 'Level', required: true, options: range(10, 'Level'), value: String(c?.level ?? 1) },
        { id: 'semester_number', label: 'Semester', required: true, options: range(4, 'Semester'), value: String(c?.semester_number ?? 1) },
        { id: 'course_type', label: 'Type', required: true, options: [{ value: 'compulsory', label: 'Compulsory' }, { value: 'elective', label: 'Elective' }], value: c?.course_type ?? 'compulsory' },
        ...(edit ? [{ id: 'is_active', label: 'Active', options: yesNoOptions, value: c.is_active ? 'yes' : 'no', hint: 'Courses are deactivated, never deleted, to preserve academic history.' }] : []),
        { id: 'programme_ids', label: 'Offered to programmes', multiple: true, span2: true, hint: 'Hold Ctrl/Cmd to select several. Students can only register for courses mapped to their programme.',
          options: programmes.map((p) => ({ value: p.id, label: p.name })), value: links.programmeIds },
        { id: 'prereq_ids', label: 'Prerequisites', multiple: true, span2: true, options: courses.filter((x) => x.id !== c?.id).map((x) => ({ value: x.id, label: `${x.code} — ${x.title}` })), value: links.prereqIds },
      ],
      async onSubmit(v) {
        const fields = { code: v.code, title: v.title, credit_units: Number(v.credit_units), level: Number(v.level), semester_number: Number(v.semester_number), course_type: v.course_type,
          ...(edit ? { is_active: v.is_active === 'yes' } : { department_id: v.department_id }) };
        await saveCourse(c?.id ?? null, fields, v.programme_ids, v.prereq_ids);
      },
    });
    if (saved) { toast(edit ? 'Course updated.' : 'Course created.', 'success'); table.reload(); if (!edit) listCoursesLite().then((x) => { courses = x; }).catch(() => {}); }
  }
  main.append(pageHead('Courses', 'Course catalogue, programme mapping and prerequisites.', addButton('Create course', () => open())), el('div', { class: 'card' }, table.element));
  refreshIcons(); table.load();
})().catch(failPage('courses'));
