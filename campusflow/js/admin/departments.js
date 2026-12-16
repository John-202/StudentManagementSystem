import { mountAdminPage, pageHead, addButton, activeBadge, editButton, failPage, yesNoOptions } from './adminPage.js';
import { createDataTable } from '../components/dataTable.js';
import { openFormDialog } from '../components/formDialog.js';
import { departmentSchema } from '../validations/configRules.js';
import { pagedQuery, saveDepartment } from '../services/adminService.js';
import { toast } from '../components/toast.js';
import { el, refreshIcons } from '../utils/dom.js';

(async function init() {
  const page = await mountAdminPage({ title: 'Departments', activeId: 'departments', permission: 'departments.manage' }); if (!page) return;
  const table = createDataTable({
    caption: 'Departments', searchLabel: 'Search by code or name', defaultSort: { key: 'code', asc: true }, emptyText: 'No departments yet. Create the first one.',
    fetchPage: (a) => pagedQuery({ table: 'departments', select: 'id,code,name,is_active', searchCols: ['code', 'name'], filterMap: { status: 'is_active' }, ...a }),
    filters: [{ name: 'status', label: 'Status', options: [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }] }],
    columns: [{ label: 'Code', sortKey: 'code', render: (r) => el('strong', { text: r.code }) }, { label: 'Name', sortKey: 'name', render: (r) => r.name },
      { label: 'Status', render: (r) => activeBadge(r.is_active) },
      { label: 'Actions', render: (r) => el('div', { class: 'row-actions' }, editButton(`Edit ${r.name}`, () => open(r))) }],
  });
  async function open(d = null) {
    const edit = Boolean(d);
    const saved = await openFormDialog({
      title: edit ? `Edit ${d.name}` : 'Create department', schema: departmentSchema(edit ? 'edit' : 'create'), submitLabel: edit ? 'Save changes' : 'Create department',
      fields: [{ id: 'code', label: 'Code', required: true, value: d?.code ?? '', hint: 'e.g. CSC. Letters, numbers, hyphens.' }, { id: 'name', label: 'Name', required: true, value: d?.name ?? '' },
        ...(edit ? [{ id: 'is_active', label: 'Active', options: yesNoOptions, value: d.is_active ? 'yes' : 'no' }] : [])],
      onSubmit: (v) => saveDepartment(d?.id ?? null, { code: v.code.toUpperCase(), name: v.name, ...(edit ? { is_active: v.is_active === 'yes' } : {}) }),
    });
    if (saved) { toast(edit ? 'Department updated.' : 'Department created.', 'success'); table.reload(); }
  }
  page.main.append(pageHead('Departments', 'Organise the institution into departments.', addButton('Create department', () => open())), el('div', { class: 'card' }, table.element));
  refreshIcons(); table.load();
})().catch(failPage('departments'));
