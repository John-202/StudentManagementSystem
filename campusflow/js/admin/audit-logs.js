import { mountAdminPage, pageHead, failPage } from './adminPage.js';
import { createDataTable } from '../components/dataTable.js';
import { buildField } from '../components/form.js';
import { diffMetadata, clip, shortId, ACTIONS, actionClass } from './auditLogic.js';
import { listAuditLogs, auditTables } from '../services/auditService.js';
import { el, formatDate } from '../utils/dom.js';
import { logError } from '../utils/errors.js';

(async function init() {
  const page = await mountAdminPage({ title: 'Audit Logs', activeId: 'audit', permission: 'audit.view' }); if (!page) return;
  let tables = []; try { tables = await auditTables(); } catch (e) { logError('audit.tables', e); }
  const from = buildField({ id: 'a-from', label: 'From', type: 'datetime-local' }), to = buildField({ id: 'a-to', label: 'To', type: 'datetime-local' });
  const msg = el('div', { 'aria-live': 'polite' });
  const range = () => ({ from: from.input.value ? new Date(from.input.value).toISOString() : null, to: to.input.value ? new Date(to.input.value).toISOString() : null });

  const table = createDataTable({
    caption: 'Audit log', searchLabel: 'Search by actor or record ID', pageSize: 20, emptyText: 'No audit events match.', fetchPage: (a) => listAuditLogs({ ...a, ...range() }),
    filters: [{ name: 'table', label: 'Record type', options: tables.map((t) => ({ value: t, label: t })) }, { name: 'action', label: 'Action', options: ACTIONS.map((a) => ({ value: a, label: a })) }],
    columns: [{ label: 'When', render: (r) => formatDate(r.created_at, { dateStyle: 'medium', timeStyle: 'medium' }) }, { label: 'Actor', render: (r) => r.actor_name },
      { label: 'Action', render: (r) => el('span', { class: `badge ${actionClass(r.action)}`, text: r.action }) },
      { label: 'Record', render: (r) => el('div', {}, el('strong', { text: r.entity_table }), el('div', { class: 'muted', text: shortId(r.entity_id), title: r.entity_id ?? '' })) },
      { label: 'Reason', render: (r) => r.reason ?? '' },
      { label: 'Details', render: (r) => el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'View', 'aria-label': `View details of ${r.action} on ${r.entity_table}`, on: { click: () => details(r) } }) }],
  });
  const apply = el('button', { type: 'button', class: 'btn', text: 'Apply dates', on: { click: () => {
    msg.replaceChildren(); const { from: f, to: t } = range();
    if (f && t && f > t) { msg.append(el('div', { class: 'alert alert-error', role: 'alert', text: 'The "from" time must not be after the "to" time.' })); return; }
    table.reload(); } } });

  function details(r) {
    const diff = diffMetadata(r);
    const dlg = el('dialog', { class: 'modal modal-wide', 'aria-labelledby': 'au-t' }, el('h2', { id: 'au-t', text: `${r.action} · ${r.entity_table}` }),
      el('p', { class: 'muted', text: `${r.actor_name} · ${formatDate(r.created_at, { dateStyle: 'long', timeStyle: 'medium' })}` }), el('p', { class: 'muted', text: `Record: ${r.entity_id ?? '—'}` }),
      r.reason ? el('div', { class: 'alert alert-warning', text: `Reason: ${r.reason}` }) : null,
      diff.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: 'Changed fields' }),
        el('thead', {}, el('tr', {}, ['Field', 'Before', 'After'].map((h) => el('th', { scope: 'col', text: h })))),
        el('tbody', {}, diff.map((d) => el('tr', {}, el('td', {}, el('strong', { text: d.field })), el('td', { class: 'preformatted', text: clip(d.before) }), el('td', { class: 'preformatted', text: clip(d.after) }))))))
        : el('div', { class: 'empty', text: 'No field changes recorded.' }),
      el('div', { class: 'modal-actions' }, el('button', { type: 'button', class: 'btn btn-secondary', text: 'Close', on: { click: () => { dlg.close(); dlg.remove(); } } })));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); dlg.close(); dlg.remove(); }); document.body.append(dlg); dlg.showModal();
  }
  page.main.append(pageHead('Audit Logs', 'Read-only record of who changed what. Entries cannot be edited or deleted.'),
    el('div', { class: 'card' }, el('div', { class: 'toolbar' }, from.wrapper, to.wrapper, apply), msg, table.element)); table.load();
})().catch(failPage('audit-logs'));
