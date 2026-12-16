import { mountStudentPage, failStudentPage } from './studentPage.js';
import { activeSemester, availableCourses, myRegistration, myRegistrationHistory, registrationPolicy, saveDraft, submitRegistration, myStudentRecord } from '../services/studentService.js';
import { windowState, totalCredits, submitCheck, isEditable, statusLabel, statusClass } from './registrationLogic.js';
import { confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { el, formatDate, refreshIcons, icon } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';

const when = (iso) => (iso ? formatDate(iso, { dateStyle: 'medium', timeStyle: 'short' }) : '—');

(async function init() {
  const page = await mountStudentPage({ title: 'Course Registration', activeId: 'registration' }); if (!page) return;
  const { ctx, main } = page;
  const root = el('div'); main.append(root);

  async function render() {
    root.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'skeleton', 'aria-hidden': 'true' })));
    let sem, policy, history, me;
    try { [sem, policy, history, me] = await Promise.all([activeSemester(), registrationPolicy(), myRegistrationHistory(), myStudentRecord(ctx.student_id)]); }
    catch (e) { logError('registration.load', e); root.replaceChildren(el('div', { class: 'card error-state', role: 'alert', text: 'Could not load registration data.' })); return; }
    if (!sem) { root.replaceChildren(el('div', { class: 'card empty', text: 'There is no active semester yet. Registration opens once one is configured.' })); return; }

    let reg, courses;
    try { [reg, courses] = await Promise.all([myRegistration(sem.id), availableCourses(sem.id)]); }
    catch (e) { logError('registration.courses', e); root.replaceChildren(el('div', { class: 'card error-state', role: 'alert', text: 'Could not load your courses.' })); return; }

    const status = reg?.status ?? null, editable = isEditable(status), win = windowState(sem);
    const selected = new Set((reg?.registration_items ?? []).map((i) => i.course_id));
    const summary = el('strong'), warn = el('div', { 'aria-live': 'polite', class: 'field-hint' });
    const saveBtn = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Save draft' }), submitBtn = el('button', { type: 'button', class: 'btn', text: 'Submit registration' });

    const check = () => {
      const total = totalCredits(selected, courses);
      summary.textContent = `${total} credit units · ${selected.size} course${selected.size === 1 ? '' : 's'}${policy.max != null ? ` (max ${policy.max})` : ''}`;
      const res = submitCheck({ total, count: selected.size, policy, win, editable });
      submitBtn.disabled = !res.ok; saveBtn.disabled = !(editable && win.open); warn.textContent = res.ok ? '' : res.reason;
      return total;
    };

    const header = el('section', { class: 'card', 'aria-labelledby': 'reg-h' }, el('h2', { id: 'reg-h', class: 'card-title' }, icon('clipboard-check'), `${sem.academic_sessions?.name ?? ''} · ${sem.name}`),
      el('dl', { class: 'kv' }, el('dt', { text: 'Status' }), el('dd', {}, el('span', { class: `badge ${statusClass(status)}`, text: statusLabel(status) })),
        el('dt', { text: 'Registration window' }), el('dd', { text: `${when(sem.registration_opens_at)} → ${when(sem.registration_closes_at)}` }),
        el('dt', { text: 'Credit limits' }), el('dd', { text: policy.min != null && policy.max != null ? `${policy.min} – ${policy.max}` : 'Not configured yet' })),
      !win.open && editable ? el('div', { class: 'alert alert-warning', role: 'status', text: win.reason }) : null,
      status === 'rejected' ? el('div', { class: 'alert alert-error', role: 'alert', text: `Your registration was rejected${reg.review_comment ? `: ${reg.review_comment}` : '.'} Update your selection and submit again.` }) : null,
      status === 'pending_approval' ? el('div', { class: 'alert alert-warning', role: 'status', text: 'Your registration is awaiting approval. It can no longer be changed.' }) : null,
      status === 'approved' ? el('div', { class: 'alert alert-success', role: 'status', text: 'Your registration is approved.' }) : null);

    let body;
    if (!editable) {
      const items = reg.registration_items ?? [];
      body = el('section', { class: 'card', id: 'confirmation', 'aria-labelledby': 'conf-h' }, el('h2', { id: 'conf-h', class: 'card-title', text: 'Registered courses' }),
        el('p', { class: 'muted', text: `${me.first_name} ${me.last_name} · ${me.student_number} · ${me.departments?.name ?? ''} · ${me.programmes?.name ?? ''} · Level ${me.level}` }),
        el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: 'Registered courses' }),
          el('thead', {}, el('tr', {}, ['Code', 'Title', 'Type', 'Credits'].map((h) => el('th', { scope: 'col', text: h })))),
          el('tbody', {}, items.map((i) => el('tr', {}, el('td', {}, el('strong', { text: i.courses?.code })), el('td', { text: i.courses?.title }), el('td', { text: i.courses?.course_type }), el('td', { text: String(i.credit_units) })))))),
        el('p', {}, el('strong', { text: `Total: ${reg.total_credits} credit units` })),
        el('button', { type: 'button', class: 'btn btn-secondary no-print', on: { click: () => window.print() } }, icon('file-check'), 'Print confirmation'));
    } else {
      const rows = courses.map((c) => {
        const blocked = c.already_passed && policy.blockCompleted;
        const box = el('input', { type: 'checkbox', id: `c-${c.course_id}`, 'aria-label': `Select ${c.code}`, disabled: blocked || !win.open || null, checked: selected.has(c.course_id) || null,
          on: { change: () => { if (box.checked) selected.add(c.course_id); else selected.delete(c.course_id); check(); } } });
        return el('tr', {}, el('td', {}, box), el('td', {}, el('strong', { text: c.code })), el('td', { text: c.title }), el('td', { text: String(c.credit_units) }),
          el('td', {}, el('span', { class: 'badge badge-gold', text: c.course_type })), el('td', { text: c.prerequisites ?? '—' }), el('td', { text: c.lecturers ?? '—' }),
          el('td', {}, c.already_passed ? el('span', { class: 'badge badge-ok', text: 'Completed' }) : ''));
      });
      body = el('section', { class: 'card', 'aria-labelledby': 'av-h' }, el('h2', { id: 'av-h', class: 'card-title', text: 'Available courses' }),
        courses.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: 'Available courses' }),
          el('thead', {}, el('tr', {}, ['Select', 'Code', 'Title', 'Credits', 'Type', 'Prerequisites', 'Lecturer', ''].map((h) => el('th', { scope: 'col', text: h })))), el('tbody', {}, rows)))
          : el('div', { class: 'empty', text: 'No courses are available for your programme and level this semester.' }),
        el('div', { class: 'pager no-print' }, el('div', {}, summary, warn), el('div', { class: 'row-actions' }, saveBtn, submitBtn)));
      saveBtn.addEventListener('click', () => run(async () => { await saveDraft(sem.id, [...selected]); toast('Draft saved.', 'success'); }));
      submitBtn.addEventListener('click', async () => {
        if (!(await confirmDialog({ title: 'Submit registration?', confirmText: 'Submit', message: `You are registering ${selected.size} course(s), ${totalCredits(selected, courses)} credit units. You cannot change it after submission.` }))) return;
        run(async () => { await saveDraft(sem.id, [...selected]); const s = await submitRegistration(sem.id); toast(s === 'approved' ? 'Registration approved.' : 'Registration submitted for approval.', 'success'); });
      });
      async function run(fn) {
        saveBtn.disabled = submitBtn.disabled = true;
        try { await fn(); await render(); } catch (e) { logError('registration.action', e); toast(friendlyError(e), 'error', 8000); check(); }
      }
    }

    const hist = el('section', { class: 'card no-print', 'aria-labelledby': 'hist-h' }, el('h2', { id: 'hist-h', class: 'card-title', text: 'Registration history' }),
      history.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: 'Registration history' }),
        el('thead', {}, el('tr', {}, ['Session', 'Semester', 'Credits', 'Status'].map((h) => el('th', { scope: 'col', text: h })))),
        el('tbody', {}, history.map((h) => el('tr', {}, el('td', { text: h.semesters?.academic_sessions?.name ?? '' }), el('td', { text: h.semesters?.name ?? '' }), el('td', { text: String(h.total_credits) }),
          el('td', {}, el('span', { class: `badge ${statusClass(h.status)}`, text: statusLabel(h.status) }))))))) : el('div', { class: 'empty', text: 'No registrations yet.' }));
    root.replaceChildren(header, el('div', { class: 'page-head' }), body, el('div', { class: 'page-head' }), hist);
    check(); refreshIcons();
  }
  render();
})().catch(failStudentPage('registration'));
