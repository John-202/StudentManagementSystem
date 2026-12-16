import { mountAdminPage, pageHead, addButton, failPage } from './adminPage.js';
import { createDataTable } from '../components/dataTable.js';
import { confirmDialog } from '../components/modal.js';
import { openAnnouncementForm, openPublishDialog } from './announcementForm.js';
import { audienceLabel, statusActions, statusBadge } from './announcementLogic.js';
import { listAnnouncements, archiveAnnouncement } from '../services/announcementService.js';
import { listDepartments, listProgrammes } from '../services/adminService.js';
import { can, departmentIds } from '../guards/access.js';
import { toast } from '../components/toast.js';
import { el, formatDate, refreshIcons } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';

const when = (iso) => (iso ? formatDate(iso, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
(async function init() {
  const page = await mountAdminPage({ title: 'Announcements', activeId: 'announcements', permission: 'announcements.manage' }); if (!page) return;
  const { ctx, role, main } = page;
  let departments, programmes;
  try { [departments, programmes] = await Promise.all([listDepartments(), listProgrammes()]); } catch (e) { logError('announcements.refs', e); main.append(el('div', { class: 'card error-state', role: 'alert', text: 'Could not load reference data. Please refresh.' })); return; }
  const allowAll = can(ctx, 'announcements.manage');                       // global scope => may post institution-wide
  const targetable = allowAll ? departments : departments.filter((d) => departmentIds(ctx, 'dept_admin').includes(d.id));
  const manageable = (a) => can(ctx, 'announcements.manage', a.department_id);

  const table = createDataTable({
    caption: 'Announcements', searchLabel: 'Search by title', defaultSort: { key: 'created_at', asc: false }, emptyText: 'No announcements yet.', fetchPage: listAnnouncements,
    filters: [{ name: 'status', label: 'Status', options: ['draft', 'scheduled', 'published', 'archived'].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) })) }],
    columns: [{ label: 'Title', sortKey: 'title', render: (r) => el('strong', { text: r.title }) }, { label: 'Audience', render: (r) => audienceLabel(r) },
      { label: 'Status', render: (r) => el('span', { class: `badge ${statusBadge(r.status)}`, text: r.status }) }, { label: 'Publishes', sortKey: 'publish_at', render: (r) => when(r.publish_at) }, { label: 'Expires', render: (r) => when(r.expires_at) },
      { label: 'Actions', render: (r) => { const act = statusActions(r.status), can_ = manageable(r); return el('div', { class: 'row-actions' },
        el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'View', 'aria-label': `View ${r.title}`, on: { click: () => view(r) } }),
        can_ && act.edit ? el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Edit', 'aria-label': `Edit ${r.title}`, on: { click: async () => { if (await openAnnouncementForm({ announcement: r, departments: targetable, programmes, allowAll })) table.reload(); } } }) : null,
        can_ && act.publish ? el('button', { type: 'button', class: 'btn btn-sm', text: 'Publish', 'aria-label': `Publish ${r.title}`, on: { click: async () => { if (await openPublishDialog(r)) table.reload(); } } }) : null,
        can_ && act.archive ? el('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Archive', 'aria-label': `Archive ${r.title}`, on: { click: () => archive(r) } }) : null); } }],
  });
  function view(r) {
    const dlg = el('dialog', { class: 'modal modal-wide', 'aria-labelledby': 'av-t' }, el('h2', { id: 'av-t', text: r.title }), el('p', { class: 'muted', text: `${audienceLabel(r)} · ${r.status}` }),
      el('div', { class: 'preformatted', text: r.body }), el('div', { class: 'modal-actions' }, el('button', { type: 'button', class: 'btn btn-secondary', text: 'Close', on: { click: () => { dlg.close(); dlg.remove(); } } })));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); dlg.close(); dlg.remove(); }); document.body.append(dlg); dlg.showModal();
  }
  async function archive(r) {
    if (!(await confirmDialog({ title: 'Archive announcement?', danger: true, confirmText: 'Archive', message: `"${r.title}" will disappear from recipients' feeds. This cannot be undone.` }))) return;
    try { await archiveAnnouncement(r.id); toast('Announcement archived.', 'success'); table.reload(); } catch (e) { logError('announcements.archive', e); toast(friendlyError(e), 'error'); }
  }
  main.append(pageHead('Announcements', 'Write, target, schedule and archive announcements.', addButton('New announcement', async () => { if (await openAnnouncementForm({ departments: targetable, programmes, allowAll })) table.reload(); })), el('div', { class: 'card' }, table.element));
  refreshIcons(); table.load();
})().catch(failPage('announcements'));
