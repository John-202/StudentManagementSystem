import { mountAdminPage, pageHead, failPage, yesNoOptions } from './adminPage.js';
import { openFormDialog } from '../components/formDialog.js';
import { confirmDialog } from '../components/modal.js';
import { SETTING_DEFS, toDbValue, fromDbValue, displayValue, settingSchema } from './settingsDefs.js';
import { ruleSchema } from '../validations/configRules.js';
import { listSettings, saveSetting, listScales, createScale, saveRule, deleteRule, activateScale, getHodManagementSettings, setHodManagementPermission } from '../services/adminService.js';
import { toast } from '../components/toast.js';
import { el, refreshIcons } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';
import * as v from '../validations/validators.js';

(async function init() {
  const page = await mountAdminPage({ title: 'Settings', activeId: 'settings', permission: 'settings.manage' }); if (!page) return;
  const canGrade = page.ctx.permissions.some((p) => p.code === 'grading.manage');
  const canAssignRoles = page.ctx.permissions.some((p) => p.code === 'roles.assign');
  const policyBox = el('section', { class: 'card', 'aria-labelledby': 'pol-h' });
  const gradeBox = el('section', { class: 'card', 'aria-labelledby': 'gr-h' });
  const hodBox = el('section', { class: 'card', 'aria-labelledby': 'hod-h' });
  page.main.append(pageHead('Settings', 'Institutional policy. Nothing is assumed: features that depend on a value stay disabled until it is configured and confirmed.'),
    policyBox, canAssignRoles ? hodBox : null, el('div', { class: 'page-head' }), canGrade ? gradeBox : null);

  const table = (caption, heads, rows) => el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: caption }),
    el('thead', {}, el('tr', {}, heads.map((h) => el('th', { scope: 'col', text: h })))), el('tbody', {}, rows)));
  const fail = (box, msg) => box.replaceChildren(el('div', { class: 'error-state', role: 'alert', text: msg }));

  // ---- Policy settings ----
  async function loadPolicy() {
    policyBox.replaceChildren(el('h2', { id: 'pol-h', class: 'card-title', text: 'Institutional policy' }), el('div', { class: 'skeleton', 'aria-hidden': 'true' }));
    try {
      const rows = await listSettings();
      policyBox.replaceChildren(el('h2', { id: 'pol-h', class: 'card-title', text: 'Institutional policy' }),
        table('Policy settings', ['Setting', 'Value', 'Confirmation', 'Actions'], rows.map((s) => {
          const def = SETTING_DEFS[s.key], shown = def ? displayValue(def, s.value) : (s.value == null ? null : JSON.stringify(s.value));
          return el('tr', {}, el('td', {}, el('strong', { text: def?.label ?? s.key }), el('div', { class: 'muted', text: s.key })),
            el('td', {}, shown == null ? el('span', { class: 'badge badge-gold', text: 'Not configured' }) : el('span', { text: shown })),
            el('td', {}, shown == null ? '—' : el('span', { class: `badge ${s.requires_policy_confirmation ? 'badge-gold' : 'badge-ok'}`, text: s.requires_policy_confirmation ? 'Needs confirmation' : 'Confirmed' })),
            el('td', {}, def ? el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Edit', 'aria-label': `Edit ${def.label}`, on: { click: () => editSetting(s, def) } }) : el('span', { class: 'muted', text: 'Read-only' })));
        })));
    } catch (e) { logError('settings.load', e); fail(policyBox, 'Could not load settings.'); }
  }
  const HOD_PERMISSIONS = [
    { code: 'students.manage', label: 'Manage students across departments', description: 'Create student accounts, edit student records and move students between departments.' },
    { code: 'registrations.manage', label: 'Assign courses to students', description: 'Choose eligible courses for a student. Validated HOD assignments are approved immediately.' },
    { code: 'lecturers.manage', label: 'Manage lecturers across departments', description: 'Create lecturer accounts, edit lecturer details and move lecturers between departments.' },
    { code: 'courses.assign_lecturer', label: 'Assign lecturers to courses across departments', description: 'Manage lecturer-course assignments in any department.' },
  ];
  async function loadHodSettings() {
    hodBox.replaceChildren(el('h2', { id: 'hod-h', class: 'card-title', text: 'HOD management permissions' }), el('div', { class: 'skeleton', 'aria-hidden': 'true' }));
    try {
      const current = new Map((await getHodManagementSettings()).map((row) => [row.permission_code, row.enabled]));
      hodBox.replaceChildren(
        el('h2', { id: 'hod-h', class: 'card-title', text: 'HOD management permissions' }),
        el('p', { class: 'muted', text: 'These permissions are disabled by default. Changes are enforced by the database and apply to every HOD.' }),
        ...HOD_PERMISSIONS.map((item) => {
          const input = el('input', { type: 'checkbox', checked: current.get(item.code) === true, 'aria-label': item.label });
          input.addEventListener('change', async () => {
            input.disabled = true;
            try {
              await setHodManagementPermission(item.code, input.checked);
              toast(`${item.label} ${input.checked ? 'enabled' : 'disabled'}.`, 'success');
            } catch (e) {
              input.checked = !input.checked;
              logError('settings.hod-permission', e);
              toast(friendlyError(e), 'error');
            } finally { input.disabled = false; }
          });
          return el('div', { class: 'field' },
            el('label', {}, input, ' ', item.label),
            el('p', { class: 'muted', text: item.description }));
        }));
    } catch (e) { logError('settings.hod.load', e); fail(hodBox, 'Could not load HOD management settings.'); }
  }
  async function editSetting(s, def) {
    const field = def.type === 'boolean' ? { options: [{ value: '', label: 'Not configured' }, ...yesNoOptions] }
      : def.type === 'enum' ? { options: [{ value: '', label: 'Not configured' }, ...def.options] } : { type: def.type === 'number' ? 'number' : 'text', step: def.step ?? null };
    const saved = await openFormDialog({
      title: def.label, schema: settingSchema(def), submitLabel: 'Save setting', intro: 'Leave empty to mark as not configured. Confirm only when the institution has approved this value.',
      fields: [{ id: 'value', label: 'Value', value: fromDbValue(def, s.value), hint: def.hint ?? '', ...field },
        { id: 'confirmed', label: 'Approved by the institution', options: yesNoOptions, value: s.requires_policy_confirmation ? 'no' : 'yes' }],
      onSubmit: (f) => { const value = toDbValue(def, f.value); return saveSetting(s.key, { value, requires_policy_confirmation: value == null ? true : f.confirmed === 'no' }); },
    });
    if (saved) { toast('Setting saved.', 'success'); loadPolicy(); }
  }

  // ---- Grading scales ----
  async function loadScales() {
    gradeBox.replaceChildren(el('h2', { id: 'gr-h', class: 'card-title', text: 'Grading scales' }), el('div', { class: 'skeleton', 'aria-hidden': 'true' }));
    try {
      const scales = await listScales();
      gradeBox.replaceChildren(el('div', { class: 'page-head' }, el('h2', { id: 'gr-h', class: 'card-title', text: 'Grading scales' }),
          el('button', { type: 'button', class: 'btn', text: 'New scale', on: { click: newScale } })),
        el('p', { class: 'muted', text: 'Rules of an active or already-used scale are locked. To change grading, create a new scale and activate it. Boundaries use 2-decimal steps (e.g. 0–49.99, 50–59.99).' }),
        ...scales.map(scaleCard));
      if (!scales.length) gradeBox.append(el('div', { class: 'empty', text: 'No grading scales yet.' }));
    } catch (e) { logError('grading.load', e); fail(gradeBox, 'Could not load grading scales.'); }
  }
  const scaleCard = (sc) => el('div', { class: 'card', 'aria-label': `Scale ${sc.name}` },
    el('div', { class: 'page-head' }, el('h3', {}, sc.name, ' ', el('span', { class: `badge ${sc.is_active ? 'badge-ok' : 'badge-muted'}`, text: sc.is_active ? 'Active' : 'Inactive' }),
        sc.requires_policy_confirmation ? el('span', { class: 'badge badge-gold', text: ' needs confirmation' }) : null),
      el('div', { class: 'row-actions' }, sc.is_active ? null : el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Add rule', on: { click: () => ruleForm(sc) } }),
        sc.is_active ? null : el('button', { type: 'button', class: 'btn btn-sm', text: 'Activate', on: { click: () => activate(sc) } }))),
    sc.rules.length ? table(`${sc.name} rules`, ['Letter', 'From', 'To', 'Grade point', 'Pass', ''], sc.rules.map((r) => el('tr', {},
      el('td', {}, el('strong', { text: r.letter })), el('td', { text: String(r.min_score) }), el('td', { text: String(r.max_score) }), el('td', { text: String(r.grade_point) }),
      el('td', { text: r.is_pass ? 'Yes' : 'No' }),
      el('td', {}, sc.is_active ? null : el('div', { class: 'row-actions' }, el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Edit', 'aria-label': `Edit rule ${r.letter}`, on: { click: () => ruleForm(sc, r) } }),
        el('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Delete', 'aria-label': `Delete rule ${r.letter}`, on: { click: () => removeRule(r) } }))))))
      : el('div', { class: 'empty', text: 'No rules yet.' }));

  async function newScale() {
    const saved = await openFormDialog({ title: 'New grading scale', submitLabel: 'Create scale', schema: { name: [(x) => v.required(x, 'Name')] },
      fields: [{ id: 'name', label: 'Name', required: true, hint: 'e.g. 2026 Undergraduate Scale' }], onSubmit: (f) => createScale(f.name) });
    if (saved) { toast('Scale created. Add its rules, then activate it.', 'success'); loadScales(); }
  }
  async function ruleForm(sc, r = null) {
    const saved = await openFormDialog({ title: r ? `Edit rule ${r.letter}` : `Add rule to ${sc.name}`, schema: ruleSchema(), submitLabel: 'Save rule',
      fields: [{ id: 'letter', label: 'Letter grade', required: true, value: r?.letter ?? '' }, { id: 'grade_point', label: 'Grade point', type: 'number', step: '0.01', required: true, value: String(r?.grade_point ?? '') },
        { id: 'min_score', label: 'From (score)', type: 'number', step: '0.01', required: true, value: String(r?.min_score ?? '') }, { id: 'max_score', label: 'To (score)', type: 'number', step: '0.01', required: true, value: String(r?.max_score ?? '') },
        { id: 'is_pass', label: 'Counts as a pass', options: yesNoOptions, value: r ? (r.is_pass ? 'yes' : 'no') : 'yes' }],
      onSubmit: (f) => saveRule(r?.id ?? null, { scale_id: sc.id, letter: f.letter.toUpperCase(), min_score: Number(f.min_score), max_score: Number(f.max_score), grade_point: Number(f.grade_point), is_pass: f.is_pass === 'yes' }) });
    if (saved) { toast('Rule saved.', 'success'); loadScales(); }
  }
  async function removeRule(r) {
    if (!(await confirmDialog({ title: `Delete rule ${r.letter}?`, danger: true, confirmText: 'Delete', message: 'This cannot be undone.' }))) return;
    try { await deleteRule(r.id); toast('Rule deleted.', 'success'); loadScales(); } catch (e) { logError('grading.delete', e); toast(friendlyError(e), 'error'); }
  }
  async function activate(sc) {
    if (!(await confirmDialog({ title: `Activate "${sc.name}"?`, confirmText: 'Activate',
      message: 'It becomes the scale used when lecturers submit results, and its rules are locked. The boundaries must cover every possible score without gaps or overlaps.' }))) return;
    try { await activateScale(sc.id); toast('Grading scale activated.', 'success'); loadScales(); } catch (e) { logError('grading.activate', e); toast(friendlyError(e), 'error'); }
  }

  refreshIcons(); loadPolicy(); if (canAssignRoles) loadHodSettings(); if (canGrade) loadScales();
})().catch(failPage('settings'));
