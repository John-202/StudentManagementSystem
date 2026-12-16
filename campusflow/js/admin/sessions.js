import { mountAdminPage, pageHead, addButton, editButton, failPage } from './adminPage.js';
import { createDataTable } from '../components/dataTable.js';
import { openFormDialog } from '../components/formDialog.js';
import { confirmDialog } from '../components/modal.js';
import { sessionSchema, semesterSchema } from '../validations/configRules.js';
import { pagedQuery, saveSession, saveSemester, listSemesters, setActiveSemester } from '../services/adminService.js';
import { toLocalInput, fromLocalInput } from '../utils/dates.js';
import { toast } from '../components/toast.js';
import { el, refreshIcons, formatDate } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';

const when = (iso) => (iso ? formatDate(iso, { dateStyle: 'medium', timeStyle: 'short' }) : '—');

(async function init() {
  const page = await mountAdminPage({ title: 'Academic Sessions', activeId: 'sessions', permission: 'sessions.manage' }); if (!page) return;
  let selected = null;
  const semBox = el('div', { class: 'card' }, el('p', { class: 'empty', text: 'Select a session to manage its semesters.' }));

  const table = createDataTable({
    caption: 'Academic sessions', searchLabel: 'Search by name', defaultSort: { key: 'start_date', asc: false }, emptyText: 'No academic sessions yet.',
    fetchPage: (a) => pagedQuery({ table: 'academic_sessions', select: 'id,name,start_date,end_date,is_active', searchCols: ['name'], ...a }),
    columns: [{ label: 'Session', sortKey: 'name', render: (r) => el('strong', { text: r.name }) }, { label: 'Start', sortKey: 'start_date', render: (r) => formatDate(r.start_date) },
      { label: 'End', render: (r) => formatDate(r.end_date) }, { label: 'Status', render: (r) => el('span', { class: `badge ${r.is_active ? 'badge-ok' : 'badge-muted'}`, text: r.is_active ? 'Active' : 'Inactive' }) },
      { label: 'Actions', render: (r) => el('div', { class: 'row-actions' },
        el('button', { type: 'button', class: 'btn btn-sm', text: 'Semesters', 'aria-label': `Manage semesters of ${r.name}`, on: { click: () => select(r) } }),
        editButton(`Edit ${r.name}`, () => openSession(r))) }],
  });

  async function openSession(s = null) {
    const edit = Boolean(s);
    const saved = await openFormDialog({
      title: edit ? `Edit ${s.name}` : 'Create academic session', schema: sessionSchema(), submitLabel: edit ? 'Save changes' : 'Create session',
      fields: [{ id: 'name', label: 'Name', required: true, value: s?.name ?? '', hint: 'e.g. 2026/2027' },
        { id: 'start_date', label: 'Start date', type: 'date', required: true, value: s?.start_date ?? '' }, { id: 'end_date', label: 'End date', type: 'date', required: true, value: s?.end_date ?? '' }],
      onSubmit: (v) => saveSession(s?.id ?? null, { name: v.name, start_date: v.start_date, end_date: v.end_date }),
    });
    if (saved) { toast('Session saved.', 'success'); table.reload(); }
  }

  async function openSemester(sem = null) {
    const edit = Boolean(sem);
    const saved = await openFormDialog({
      title: edit ? `Edit ${sem.name}` : `Add semester to ${selected.name}`, schema: semesterSchema(), submitLabel: edit ? 'Save changes' : 'Add semester',
      intro: `Dates must fall within ${formatDate(selected.start_date)} – ${formatDate(selected.end_date)}.`,
      fields: [{ id: 'name', label: 'Name', required: true, value: sem?.name ?? '' }, { id: 'sequence', label: 'Sequence (1, 2…)', type: 'number', required: true, value: String(sem?.sequence ?? 1) },
        { id: 'start_date', label: 'Start date', type: 'date', required: true, value: sem?.start_date ?? '' }, { id: 'end_date', label: 'End date', type: 'date', required: true, value: sem?.end_date ?? '' },
        { id: 'registration_opens_at', label: 'Registration opens', type: 'datetime-local', value: toLocalInput(sem?.registration_opens_at) },
        { id: 'registration_closes_at', label: 'Registration closes', type: 'datetime-local', value: toLocalInput(sem?.registration_closes_at), hint: 'Students cannot register outside this window.' },
        { id: 'result_submission_deadline', label: 'Result submission deadline', type: 'datetime-local', value: toLocalInput(sem?.result_submission_deadline) },
        { id: 'result_publication_date', label: 'Earliest result publication', type: 'datetime-local', value: toLocalInput(sem?.result_publication_date) }],
      onSubmit: (v) => saveSemester(sem?.id ?? null, { session_id: selected.id, name: v.name, sequence: Number(v.sequence), start_date: v.start_date, end_date: v.end_date,
        registration_opens_at: fromLocalInput(v.registration_opens_at), registration_closes_at: fromLocalInput(v.registration_closes_at),
        result_submission_deadline: fromLocalInput(v.result_submission_deadline), result_publication_date: fromLocalInput(v.result_publication_date) }),
    });
    if (saved) { toast('Semester saved.', 'success'); select(selected); }
  }

  async function activate(sem) {
    if (!(await confirmDialog({ title: 'Make this the active semester?', confirmText: 'Make active',
      message: `${sem.name} of ${selected.name} becomes the active semester. Any other active session or semester is deactivated, and date-based rules (registration, results) apply to it.` }))) return;
    try { await setActiveSemester(sem.id); toast('Active semester updated.', 'success'); table.reload(); select(selected); }
    catch (e) { logError('sessions.activate', e); toast(friendlyError(e), 'error'); }
  }

  async function select(s) {
    selected = s; semBox.replaceChildren(el('div', { class: 'skeleton', 'aria-hidden': 'true' }));
    try {
      const sems = await listSemesters(s.id);
      semBox.replaceChildren(
        el('div', { class: 'page-head' }, el('h3', { text: `Semesters: ${s.name}` }), addButton('Add semester', () => openSemester())),
        sems.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: `Semesters of ${s.name}` }),
          el('thead', {}, el('tr', {}, ['Name', 'Dates', 'Registration window', 'Result deadline', 'Publication', 'Status', 'Actions'].map((h) => el('th', { scope: 'col', text: h })))),
          el('tbody', {}, sems.map((m) => el('tr', {}, el('td', {}, el('strong', { text: m.name })), el('td', { text: `${formatDate(m.start_date)} – ${formatDate(m.end_date)}` }),
            el('td', { text: `${when(m.registration_opens_at)} → ${when(m.registration_closes_at)}` }), el('td', { text: when(m.result_submission_deadline) }), el('td', { text: when(m.result_publication_date) }),
            el('td', {}, el('span', { class: `badge ${m.is_active ? 'badge-ok' : 'badge-muted'}`, text: m.is_active ? 'Active' : 'Inactive' })),
            el('td', {}, el('div', { class: 'row-actions' }, editButton(`Edit ${m.name}`, () => openSemester(m)),
              m.is_active ? null : el('button', { type: 'button', class: 'btn btn-sm', text: 'Make active', on: { click: () => activate(m) } })))))))
        ) : el('div', { class: 'empty', text: 'No semesters yet for this session.' }));
      refreshIcons();
    } catch (e) { logError('sessions.semesters', e); semBox.replaceChildren(el('div', { class: 'error-state', role: 'alert', text: 'Could not load semesters.' })); }
  }

  page.main.append(pageHead('Academic Sessions', 'Sessions, semesters, registration windows and result deadlines.', addButton('Create session', () => openSession())),
    el('div', { class: 'card' }, table.element), el('div', { class: 'page-head' }), semBox);
  refreshIcons(); table.load();
})().catch(failPage('sessions'));
