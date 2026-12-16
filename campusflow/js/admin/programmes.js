import { mountAdminPage, pageHead, addButton, activeBadge, editButton, failPage, yesNoOptions } from './adminPage.js';
import { createDataTable } from '../components/dataTable.js';
import { openFormDialog } from '../components/formDialog.js';
import { programmeSchema } from '../validations/configRules.js';
import { pagedQuery, saveProgramme, listDepartments } from '../services/adminService.js';
import { toast } from '../components/toast.js';
import { el, refreshIcons } from '../utils/dom.js';
import { logError } from '../utils/errors.js';

(async function init() {
  const page = await mountAdminPage({ title: 'Programmes', activeId: 'programmes', permission: 'programmes.manage' }); if (!page) return;
  let departments;
  try { departments = await listDepartments(); } catch (e) { logError('programmes.refs', e); page.main.append(el('div', { class: 'card error-state', role: 'alert', text: 'Could not load departments. Please refresh.' })); return; }
  const table = createDataTable({
    caption: 'Programmes', searchLabel: 'Search by code or name', defaultSort: { key: 'code', asc: true }, emptyText: 'No programmes yet.',
    fetchPage: (a) => pagedQuery({ table: 'programmes', select: 'id,code,name,department_id,duration_years,max_level,is_active,departments(name)', searchCols: ['code', 'name'],
      filterMap: { department_id: 'department_id', status: 'is_active' }, ...a }),
    filters: [{ name: 'department_id', label: 'Department', options: departments.map((d) => ({ value: d.id, label: d.name })) },
      { name: 'status', label: 'Status', options: [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }] }],
    columns: [{ label: 'Code', sortKey: 'code', render: (r) => el('strong', { text: r.code }) }, { label: 'Name', sortKey: 'name', render: (r) => r.name },
      { label: 'Department', render: (r) => r.departments?.name ?? '—' }, { label: 'Duration', render: (r) => `${r.duration_years} yr` }, { label: 'Levels', render: (r) => `1–${r.max_level}` },
      { label: 'Status', render: (r) => activeBadge(r.is_active) },
      { label: 'Actions', render: (r) => el('div', { class: 'row-actions' }, editButton(`Edit ${r.name}`, () => open(r))) }],
  });
  async function open(p = null) {
    const edit = Boolean(p);
    const saved = await openFormDialog({
      title: edit ? `Edit ${p.name}` : 'Create programme', schema: programmeSchema(edit ? 'edit' : 'create'), submitLabel: edit ? 'Save changes' : 'Create programme',
      fields: [
        ...(edit ? [] : [{ id: 'department_id', label: 'Department', required: true, options: [{ value: '', label: 'Select department' }, ...departments.map((d) => ({ value: d.id, label: d.name }))] }]),
        { id: 'code', label: 'Code', required: true, value: p?.code ?? '' }, { id: 'name', label: 'Name', required: true, value: p?.name ?? '' },
        { id: 'duration_years', label: 'Duration (years)', type: 'number', required: true, value: String(p?.duration_years ?? 4) },
        { id: 'max_level', label: 'Highest level', type: 'number', required: true, value: String(p?.max_level ?? 4) },
        ...(edit ? [{ id: 'is_active', label: 'Active', options: yesNoOptions, value: p.is_active ? 'yes' : 'no' }] : [])],
      onSubmit: (v) => saveProgramme(p?.id ?? null, { code: v.code.toUpperCase(), name: v.name, duration_years: Number(v.duration_years), max_level: Number(v.max_level),
        ...(edit ? { is_active: v.is_active === 'yes' } : { department_id: v.department_id }) }),
    });
    if (saved) { toast(edit ? 'Programme updated.' : 'Programme created.', 'success'); table.reload(); }
  }
  page.main.append(pageHead('Programmes', 'Academic programmes offered by each department.', addButton('Create programme', () => open())), el('div', { class: 'card' }, table.element));
  refreshIcons(); table.load();
})().catch(failPage('programmes'));
