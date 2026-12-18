import { mountAdminPage, pageHead, failPage } from '../admin/adminPage.js';
import { myAssignments, courseRoster, courseResults, resultSettings, saveScores, submitResults, lastRejection } from '../services/resultsService.js';
import { assignmentPicker } from './assignmentPicker.js';
import { parseScore, rowTotal, canEdit, buildPayload, summarise, submitReadiness } from './scoreLogic.js';
import { confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { el } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';

const STATUS_CLASS = { draft: 'badge-muted', submitted: 'badge-gold', approved: 'badge-ok', published: 'badge-ok', rejected: 'badge-bad' };

(async function init() {
  const page = await mountAdminPage({ title: 'Results', activeId: 'results', permission: 'results.enter' }); if (!page) return;
  page.main.append(pageHead('Results Management', 'Enter assessment and examination scores, then submit for approval.'));
  let assignments; try { assignments = await myAssignments(); } catch (e) { logError('results.assign', e); page.main.append(el('div', { class: 'card error-state', role: 'alert', text: 'Could not load your courses.' })); return; }
  if (!assignments.length) { page.main.append(el('div', { class: 'card empty', text: 'No courses are assigned to you yet.' })); return; }
  const card = el('div', { class: 'card' }), body = el('div', { 'aria-live': 'polite' });
  const picker = assignmentPicker(assignments, load);
  card.append(picker.element, body); page.main.append(card);

  async function load(a) {
    body.replaceChildren(el('div', { class: 'skeleton', 'aria-hidden': 'true' }));
    let max, roster, results;
    try { [max, roster, results] = await Promise.all([resultSettings(), courseRoster(a.course_id, a.semester_id), courseResults(a.course_id, a.semester_id)]); }
    catch (e) { logError('results.load', e); body.replaceChildren(el('div', { class: 'error-state', role: 'alert', text: 'Could not load this course.' })); return; }
    const byItem = new Map(results.map((r) => [r.registration_item_id, r]));
    const rows = roster.map((i) => { const st = i.student, r = byItem.get(i.itemId);
      return { itemId: i.itemId, st, label: `${st.student_number} ${st.last_name}`, status: r?.status ?? null, ca: r?.ca_score ?? '', exam: r?.exam_score ?? '',
        percentage: r?.percentage_score, grade: r?.grade, gradePoint: r?.grade_point, remark: r?.remark, isPass: r?.is_pass }; })
      .sort((x, y) => x.st.last_name.localeCompare(y.st.last_name));
    const deadline = a.semesters?.result_submission_deadline, late = deadline ? new Date() > new Date(deadline) : false;
    let rejection = null; try { rejection = await lastRejection(results.filter((r) => r.status === 'rejected').map((r) => r.id)); } catch (e) { logError('results.rejection', e); }

    const summary = el('div', { class: 'field-hint', 'aria-live': 'polite' }), note = el('div', { class: 'field-hint' });
    const saveBtn = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Save draft' }), submitBtn = el('button', { type: 'button', class: 'btn', text: 'Submit for approval' });
    const cells = rows.map((r) => {
      const total = el('td', { text: '' }), caErr = el('div', { class: 'field-error', 'aria-live': 'polite' }), exErr = el('div', { class: 'field-error', 'aria-live': 'polite' });
      const percentage = el('td'), grade = el('td'), gradePoint = el('td'), remark = el('td');
      const passBadge = el('span', { class: 'badge badge-muted', text: '—' }), passStatus = el('td', {}, passBadge);
      const mk = (key, mx, label, err) => { const i = el('input', { class: 'input', type: 'number', inputmode: 'decimal', step: '0.01', min: '0', max: mx ?? null, value: String(r[key]), disabled: !canEdit(r.status) || mx == null || null,
        'aria-label': `${label} score for ${r.st.first_name} ${r.st.last_name}`, on: { input: () => { r[key] = i.value; r.percentage = r.grade = r.gradePoint = r.remark = r.isPass = null; upd(); } } });
        const upd = () => { const p = parseScore(i.value, mx, label); err.textContent = p.error; i.setAttribute('aria-invalid', p.error ? 'true' : 'false'); refresh(); }; return i; };
      const ca = mk('ca', max.ca, 'CA', caErr), ex = mk('exam', max.exam, 'Exam', exErr);
      const refreshTotal = () => { const t = rowTotal(parseScore(r.ca, max.ca, 'CA').value, parseScore(r.exam, max.exam, 'Exam').value); total.textContent = t == null ? '—' : String(t); };
      const refreshDetails = () => {
        percentage.textContent = r.percentage == null ? '—' : `${Number(r.percentage).toFixed(2)}%`;
        grade.textContent = r.grade ?? '—';
        gradePoint.textContent = r.gradePoint == null ? '—' : Number(r.gradePoint).toFixed(2);
        remark.textContent = r.remark ?? '—';
        passBadge.className = `badge ${r.isPass === true ? 'badge-ok' : r.isPass === false ? 'badge-bad' : 'badge-muted'}`;
        passBadge.textContent = r.isPass === true ? 'Pass' : r.isPass === false ? 'Fail' : '—';
      };
      r.refreshTotal = refreshTotal; r.refreshDetails = refreshDetails; refreshTotal(); refreshDetails();
      return el('tr', {}, el('td', { text: r.st.student_number }), el('td', { text: `${r.st.last_name}, ${r.st.first_name}` }), el('td', {}, ca, caErr), el('td', {}, ex, exErr), total,
        percentage, grade, gradePoint, remark, passStatus,
        el('td', {}, el('span', { class: `badge ${STATUS_CLASS[r.status] ?? 'badge-muted'}`, text: r.status ?? 'not entered' })));
    });
    function refresh() {
      rows.forEach((r) => { r.refreshTotal(); r.refreshDetails(); });
      const sm = summarise(rows), res = submitReadiness(rows, max, late), anyEditable = rows.some((r) => canEdit(r.status));
      summary.textContent = `${sm.total} students · ${sm.notEntered} not entered · ${sm.draft} draft · ${sm.submitted} submitted · ${sm.approved} approved · ${sm.published} published${sm.rejected ? ` · ${sm.rejected} rejected` : ''}`;
      note.textContent = res.ok ? '' : res.reason; submitBtn.disabled = !res.ok; saveBtn.disabled = !anyEditable || max.ca == null || max.exam == null || late;
    }
    const act = async (fn) => { saveBtn.disabled = submitBtn.disabled = true; try { await fn(); await load(picker.current()); } catch (e) { logError('results.action', e); toast(friendlyError(e), 'error', 8000); refresh(); } };
    const invalid = () => rows.some((r) => canEdit(r.status) && (parseScore(r.ca, max.ca, 'CA').error || parseScore(r.exam, max.exam, 'Exam').error));
    saveBtn.addEventListener('click', () => { if (invalid()) { toast('Fix the highlighted scores first.', 'error'); return; }
      const payload = buildPayload(rows); if (!payload.length) { toast('Nothing to save yet.', 'warning'); return; }
      act(async () => { const n = await saveScores(a.course_id, a.semester_id, payload); toast(`Saved ${n} score${n === 1 ? '' : 's'}.`, 'success'); }); });
    submitBtn.addEventListener('click', async () => {
      if (!(await confirmDialog({ title: 'Submit results for approval?', confirmText: 'Submit', message: `${rows.length} students in ${a.courses.code}. Grades are calculated from the active grading scale. You cannot edit scores after submission unless they are rejected.` }))) return;
      act(async () => { await saveScores(a.course_id, a.semester_id, buildPayload(rows)); const n = await submitResults(a.course_id, a.semester_id); toast(`Submitted ${n} results for approval.`, 'success'); });
    });
    body.replaceChildren(
      max.ca == null || max.exam == null ? el('div', { class: 'alert alert-warning', role: 'status', text: 'Maximum scores are not configured yet, so scores cannot be entered. Ask your administrator.' }) : el('p', { class: 'muted', text: `Maximum: CA ${max.ca}, Exam ${max.exam}.${deadline ? ` Submission deadline: ${new Date(deadline).toLocaleString()}.` : ''}` }),
      rejection ? el('div', { class: 'alert alert-error', role: 'alert', text: `Returned for correction${rejection.comment ? `: ${rejection.comment}` : '.'}` }) : null,
      rows.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: 'Score entry' }),
        el('thead', {}, el('tr', {}, ['Student ID', 'Name', 'CA', 'Exam', 'Total marks', 'Percentage', 'Grade', 'Grade point', 'Remark', 'Pass / Fail', 'Status'].map((h) => el('th', { scope: 'col', text: h })))), el('tbody', {}, cells)))
        : el('div', { class: 'empty', text: 'No students have an approved registration for this exact course and semester. Pending registrations cannot receive grades until the HOD approves them.' }),
      el('div', { class: 'pager' }, el('div', {}, summary, note), el('div', { class: 'row-actions' }, saveBtn, submitBtn)));
    refresh();
  }
  load(picker.current());
})().catch(failPage('lecturer.results'));
