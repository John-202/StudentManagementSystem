// Registration review for department administrators and HODs (same module, area derived from the URL).
import { mountAdminPage, pageHead, failPage } from './adminPage.js';
import { createDataTable } from '../components/dataTable.js';
import { openFormDialog } from '../components/formDialog.js';
import { confirmDialog } from '../components/modal.js';
import { listRegistrations, reviewRegistration } from '../services/resultsService.js';
import { listAllSemesters } from '../services/adminService.js';
import { statusLabel, statusClass } from '../student/registrationLogic.js';
import { toast } from '../components/toast.js';
import { el, formatDate } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';
import * as v from '../validations/validators.js';

(async function init() {
  const page = await mountAdminPage({ title: 'Registrations', activeId: 'registrations', permission: 'registrations.review' }); if (!page) return;
  let semesters = []; try { semesters = await listAllSemesters(); } catch (e) { logError('registrations.refs', e); }
  const STATUSES = ['draft', 'pending_approval', 'approved', 'rejected', 'closed'];
  const table = createDataTable({
    caption: 'Course registrations', searchable: false, emptyText: 'No registrations match.', fetchPage: listRegistrations, defaultFilters: { status: 'pending_approval' },
    filters: [{ name: 'status', label: 'Status', options: STATUSES.map((s) => ({ value: s, label: statusLabel(s) })) },
      { name: 'semester_id', label: 'Semester', options: semesters.map((s) => ({ value: s.id, label: `${s.academic_sessions?.name ?? ''} · ${s.name}` })) }],
    columns: [
      { label: 'Student', render: (r) => el('div', {}, el('strong', { text: `${r.students?.last_name}, ${r.students?.first_name}` }), el('div', { class: 'muted', text: r.students?.student_number })) },
      { label: 'Programme', render: (r) => `${r.students?.programmes?.name ?? '—'} · L${r.students?.level ?? ''}` }, { label: 'Semester', render: (r) => r.semesters?.name ?? '' },
      { label: 'Credits', render: (r) => String(r.total_credits) }, { label: 'Submitted', sortKey: 'submitted_at', render: (r) => (r.submitted_at ? formatDate(r.submitted_at, { dateStyle: 'medium', timeStyle: 'short' }) : '—') },
      { label: 'Status', render: (r) => el('span', { class: `badge ${statusClass(r.status)}`, text: statusLabel(r.status) }) },
      { label: 'Actions', render: (r) => el('button', { type: 'button', class: `btn btn-sm ${r.status === 'pending_approval' ? '' : 'btn-secondary'}`, text: r.status === 'pending_approval' ? 'Review' : 'View',
          'aria-label': `${r.status === 'pending_approval' ? 'Review' : 'View'} registration of ${r.students?.first_name} ${r.students?.last_name}`, on: { click: () => review(r) } }) }],
  });

  function review(r) {
    const pending = r.status === 'pending_approval';
    const dlg = el('dialog', { class: 'modal modal-wide', 'aria-labelledby': 'rv-t' }, el('h2', { id: 'rv-t', text: `${r.students?.first_name} ${r.students?.last_name} · ${r.semesters?.name}` }),
      el('p', { class: 'muted', text: `${r.students?.student_number} · ${r.total_credits} credit units · ${statusLabel(r.status)}` }),
      r.review_comment ? el('div', { class: 'alert alert-warning', text: `Reviewer comment: ${r.review_comment}` }) : null,
      el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: 'Registered courses' }),
        el('thead', {}, el('tr', {}, ['Code', 'Title', 'Credits'].map((h) => el('th', { scope: 'col', text: h })))),
        el('tbody', {}, (r.registration_items ?? []).map((i) => el('tr', {}, el('td', { text: i.courses?.code }), el('td', { text: i.courses?.title }), el('td', { text: String(i.credit_units) })))))),
      el('div', { class: 'modal-actions' }, el('button', { type: 'button', class: 'btn btn-secondary', text: 'Close', on: { click: () => close() } }),
        pending ? el('button', { type: 'button', class: 'btn btn-danger', text: 'Reject…', on: { click: reject } }) : null, pending ? el('button', { type: 'button', class: 'btn', text: 'Approve', on: { click: approve } }) : null));
    const close = () => { dlg.close(); dlg.remove(); };
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    async function approve() {
      if (!(await confirmDialog({ title: 'Approve registration?', confirmText: 'Approve', message: `${r.total_credits} credit units for ${r.students?.first_name} ${r.students?.last_name}.` }))) return;
      try { await reviewRegistration(r.id, true); toast('Registration approved.', 'success'); close(); table.reload(); } catch (e) { logError('registrations.approve', e); toast(friendlyError(e), 'error'); }
    }
    async function reject() {
      const saved = await openFormDialog({ title: 'Reject registration', submitLabel: 'Reject', intro: 'The student sees this comment and can revise and resubmit.',
        schema: { comment: [(x) => v.required(x, 'A comment'), (x) => v.minLength(x.trim(), 5, 'Comment')] }, fields: [{ id: 'comment', label: 'Reason', rows: 3, required: true, span2: true }],
        onSubmit: (f) => reviewRegistration(r.id, false, f.comment) });
      if (saved) { toast('Registration rejected.', 'success'); close(); table.reload(); }
    }
    document.body.append(dlg); dlg.showModal();
  }
  page.main.append(pageHead('Registrations', 'Review course registrations submitted for approval.'), el('div', { class: 'card' }, table.element));
  table.load();
})().catch(failPage('registrations'));
