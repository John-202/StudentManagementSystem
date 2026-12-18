// Dialog for one course/semester result batch: review (approve/reject), publish, and audited amendments.
import { el } from '../utils/dom.js';
import { batchResults, reviewResults, publishResults, amendResult, courseLecturers, resultSettings } from '../services/resultsService.js';
import { openFormDialog } from '../components/formDialog.js';
import { confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { friendlyError, logError } from '../utils/errors.js';
import * as v from '../validations/validators.js';

const CLS = { submitted: 'badge-gold', approved: 'badge-ok', published: 'badge-ok', rejected: 'badge-bad' };

export function openBatchDialog({ batch, canPublish, canAmend, onChange }) {
  const list = el('div', { 'aria-live': 'polite' }), actions = el('div', { class: 'modal-actions' });
  const dlg = el('dialog', { class: 'modal modal-wide', 'aria-labelledby': 'bd-t' }, el('h2', { id: 'bd-t', text: `${batch.course_code} — ${batch.course_title}` }),
    el('p', { class: 'muted', text: `${batch.session_name} · ${batch.semester_name}` }), list, actions);
  const close = () => { dlg.close(); dlg.remove(); onChange?.(); };
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  const run = async (fn, okMsg) => { try { await fn(); toast(okMsg, 'success'); await draw(); onChange?.(); } catch (e) { logError('batch.action', e); toast(friendlyError(e), 'error', 8000); } };

  async function amend(r) {
    let max, lecturers;
    try { [max, lecturers] = await Promise.all([resultSettings(), courseLecturers(batch.course_id, batch.semester_id)]); } catch (e) { logError('batch.amend.load', e); toast(friendlyError(e), 'error'); return; }
    const people = lecturers.map((l) => l.lecturers).filter(Boolean);
    if (!people.length) { toast('No lecturer is assigned to this course, so no requester can be recorded.', 'warning'); return; }
    const saved = await openFormDialog({
      title: `Amend result: ${r.students?.student_number}`, submitLabel: 'Record amendment', intro: 'Amendments are audited. The requester must be a different person from you.',
      schema: { ca_score: [(x) => v.numberBetween(x, 0, max.ca ?? 1000, 'CA')], exam_score: [(x) => v.numberBetween(x, 0, max.exam ?? 1000, 'Exam')], requested_by: [(x) => v.required(x, 'Requester')], reason: [(x) => v.required(x, 'Reason'), (x) => v.minLength(x.trim(), 10, 'Reason')] },
      fields: [{ id: 'ca_score', label: `CA score${max.ca != null ? ` (max ${max.ca})` : ''}`, type: 'number', step: '0.01', required: true, value: String(r.ca_score) },
        { id: 'exam_score', label: `Exam score${max.exam != null ? ` (max ${max.exam})` : ''}`, type: 'number', step: '0.01', required: true, value: String(r.exam_score) },
        { id: 'requested_by', label: 'Requested by', required: true, span2: true, options: [{ value: '', label: 'Select lecturer' }, ...people.map((p) => ({ value: p.profile_id, label: `${p.profiles?.first_name} ${p.profiles?.last_name}` }))] },
        { id: 'reason', label: 'Reason (at least 10 characters)', rows: 3, required: true, span2: true }],
      onSubmit: (f) => amendResult(r.id, Number(f.ca_score), Number(f.exam_score), f.requested_by, f.reason),
    });
    if (saved) { toast('Amendment recorded.', 'success'); await draw(); onChange?.(); }
  }
  async function reject() {
    const saved = await openFormDialog({ title: 'Reject results', submitLabel: 'Reject results', intro: 'The lecturer sees this comment and can correct and resubmit.',
      schema: { comment: [(x) => v.required(x, 'A comment'), (x) => v.minLength(x.trim(), 5, 'Comment')] }, fields: [{ id: 'comment', label: 'Reason', rows: 3, required: true, span2: true }],
      onSubmit: (f) => reviewResults(batch.course_id, batch.semester_id, false, f.comment) });
    if (saved) { toast('Results rejected.', 'success'); await draw(); onChange?.(); }
  }
  async function draw() {
    list.replaceChildren(el('div', { class: 'skeleton', 'aria-hidden': 'true' }));
    try {
      const rows = await batchResults(batch.course_id, batch.semester_id);
      const n = (s) => rows.filter((r) => r.status === s).length;
      list.replaceChildren(el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: 'Results' }),
        el('thead', {}, el('tr', {}, ['Student ID', 'Name', 'CA', 'Exam', 'Total marks', 'Percentage', 'Grade', 'Grade point', 'Remark', 'Pass / Fail', 'Status', ''].map((h) => el('th', { scope: 'col', text: h })))),
        el('tbody', {}, rows.map((r) => el('tr', {}, el('td', { text: r.students?.student_number }), el('td', { text: `${r.students?.last_name}, ${r.students?.first_name}` }), el('td', { text: String(r.ca_score) }), el('td', { text: String(r.exam_score) }),
          el('td', { text: `${r.total_score} / ${r.maximum_score}` }), el('td', { text: r.percentage_score == null ? '—' : `${Number(r.percentage_score).toFixed(2)}%` }),
          el('td', {}, el('strong', { text: r.grade ?? '—' })), el('td', { text: r.grade_point == null ? '—' : Number(r.grade_point).toFixed(2) }),
          el('td', { text: r.remark ?? '—' }), el('td', {}, el('span', { class: `badge ${r.is_pass === true ? 'badge-ok' : r.is_pass === false ? 'badge-bad' : 'badge-muted'}`, text: r.is_pass === true ? 'Pass' : r.is_pass === false ? 'Fail' : '—' })),
          el('td', {}, el('span', { class: `badge ${CLS[r.status] ?? 'badge-muted'}`, text: r.status })),
          el('td', {}, canAmend && r.status === 'published' ? el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Amend', 'aria-label': `Amend result of ${r.students?.first_name} ${r.students?.last_name}`, on: { click: () => amend(r) } }) : null)))))));
      actions.replaceChildren(el('button', { type: 'button', class: 'btn btn-secondary', text: 'Close', on: { click: close } }),
        n('submitted') ? el('button', { type: 'button', class: 'btn btn-danger', text: 'Reject…', on: { click: reject } }) : null,
        n('submitted') ? el('button', { type: 'button', class: 'btn', text: `Approve ${n('submitted')}`, on: { click: async () => { if (await confirmDialog({ title: 'Approve results?', confirmText: 'Approve', message: `${n('submitted')} submitted results will be approved.` })) run(() => reviewResults(batch.course_id, batch.semester_id, true), 'Results approved.'); } } }) : null,
        canPublish && n('approved') ? el('button', { type: 'button', class: 'btn', text: `Publish ${n('approved')}`, on: { click: async () => { if (await confirmDialog({ title: 'Publish results?', confirmText: 'Publish', message: `${n('approved')} approved results become visible to students and notifications are sent.` })) run(() => publishResults(batch.course_id, batch.semester_id), 'Results published.'); } } }) : null);
    } catch (e) { logError('batch.draw', e); list.replaceChildren(el('div', { class: 'error-state', role: 'alert', text: 'Could not load results.' })); }
  }
  document.body.append(dlg); dlg.showModal(); draw();
}
