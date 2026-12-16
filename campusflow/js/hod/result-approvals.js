import { mountAdminPage, pageHead, failPage } from '../admin/adminPage.js';
import { resultBatches } from '../services/resultsService.js';
import { openBatchDialog } from './batchDialog.js';
import { el } from '../utils/dom.js';
import { logError } from '../utils/errors.js';

const FILTERS = { review: (b) => b.submitted > 0, publish: (b) => b.approved > 0, published: (b) => b.published > 0, all: () => true };
(async function init() {
  const page = await mountAdminPage({ title: 'Result Approvals', activeId: 'approvals', permission: 'results.review' }); if (!page) return;
  const perm = (c) => page.ctx.permissions.some((p) => p.code === c);
  const sel = el('select', { class: 'input', id: 'bf', on: { change: () => draw() } }, [['review', 'Awaiting review'], ['publish', 'Approved, awaiting publication'], ['published', 'Published'], ['all', 'All']].map(([v, t]) => el('option', { value: v, text: t })));
  const out = el('div', { 'aria-live': 'polite' });
  page.main.append(pageHead('Result Approvals', 'Review, approve, reject, publish and amend departmental results.'), el('div', { class: 'card' }, el('div', { class: 'toolbar' }, el('div', { class: 'field' }, el('label', { for: 'bf', text: 'Show' }), sel)), out));
  let batches = [];
  const badge = (n, label, cls) => (n ? el('span', { class: `badge ${cls}`, text: `${n} ${label}` }) : null);
  function draw() {
    const rows = batches.filter(FILTERS[sel.value]);
    out.replaceChildren(rows.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: 'Result batches' }),
      el('thead', {}, el('tr', {}, ['Course', 'Semester', 'Progress', 'Actions'].map((h) => el('th', { scope: 'col', text: h })))),
      el('tbody', {}, rows.map((b) => el('tr', {}, el('td', {}, el('strong', { text: b.course_code }), el('div', { class: 'muted', text: b.course_title })), el('td', { text: `${b.session_name} · ${b.semester_name}` }),
        el('td', {}, el('div', { class: 'row-actions' }, badge(b.submitted, 'submitted', 'badge-gold'), badge(b.approved, 'approved', 'badge-ok'), badge(b.rejected, 'rejected', 'badge-bad'), badge(b.published, 'published', 'badge-muted'))),
        el('td', {}, el('button', { type: 'button', class: 'btn btn-sm', text: 'Open', 'aria-label': `Open ${b.course_code} ${b.semester_name}`, on: { click: () => openBatchDialog({ batch: b, canPublish: perm('results.publish'), canAmend: perm('results.amend'), onChange: load }) } })))))))
      : el('div', { class: 'empty', text: 'Nothing here right now.' }));
  }
  async function load() {
    try { batches = await resultBatches(); draw(); } catch (e) { logError('approvals.load', e); out.replaceChildren(el('div', { class: 'error-state', role: 'alert', text: 'Could not load result batches.' })); }
  }
  out.append(el('div', { class: 'skeleton', 'aria-hidden': 'true' })); load();
})().catch(failPage('result-approvals'));
