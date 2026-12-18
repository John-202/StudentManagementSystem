import { mountAdminPage, pageHead, failPage, yesNoOptions } from './adminPage.js';
import { openFormDialog } from '../components/formDialog.js';
import { confirmDialog } from '../components/modal.js';
import { SETTING_DEFS, toDbValue, fromDbValue, displayValue, settingSchema } from './settingsDefs.js';
import { ruleSchema, scaleSchema } from '../validations/configRules.js';
import { listSettings, saveSetting, listScales, listGradingDepartments, listGradingProgrammes, createScale, saveScale, saveRule, deleteRule, activateScale, deactivateScale, deleteScale, getHodManagementSettings, setHodManagementPermission } from '../services/adminService.js';
import { toast } from '../components/toast.js';
import { el, refreshIcons } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';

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
      const [scales, departments, programmes] = await Promise.all([listScales(), listGradingDepartments(), listGradingProgrammes()]);
      gradeBox.replaceChildren(el('div', { class: 'page-head' }, el('h2', { id: 'gr-h', class: 'card-title', text: 'Grading scales' }),
          el('button', { type: 'button', class: 'btn', text: 'New scale', on: { click: () => scaleForm(departments, programmes) } })),
        el('p', { class: 'muted', text: 'Configure percentage ranges, grade points, remarks and a minimum passing score. More-specific department, programme and level combinations override broader scales; programme scopes take priority when specificity is equal. Ranges must cover every score exactly once. Active or used scales are locked; create a new scale to change their rules.' }),
        ...scales.map((scale) => scaleCard(scale, departments, programmes)));
      if (!scales.length) gradeBox.append(el('div', { class: 'empty', text: 'No grading scales yet.' }));
    } catch (e) { logError('grading.load', e); fail(gradeBox, 'Could not load grading scales.'); }
  }
  const scaleCard = (sc, departments, programmes) => {
    const scope = [
      sc.department_id ? departments.find((d) => d.id === sc.department_id)?.name ?? 'Department scope' : null,
      sc.programme_id ? programmes.find((p) => p.id === sc.programme_id)?.name ?? 'Programme scope' : null,
      sc.level ? `Level ${sc.level}` : null,
    ].filter(Boolean);
    const actions = [
      sc.is_active
        ? el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Deactivate', on: { click: () => deactivate(sc) } })
        : el('button', { type: 'button', class: 'btn btn-sm', text: 'Activate', on: { click: () => activate(sc) } }),
      sc.is_active ? null : el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Edit scale', on: { click: () => scaleForm(departments, programmes, sc) } }),
      sc.is_active ? null : el('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Delete scale', on: { click: () => removeScale(sc) } }),
    ];
    const ruleRows = sc.rules.map((r) => {
      const ruleActions = sc.is_active ? null : el('div', { class: 'row-actions' },
        el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Edit', 'aria-label': `Edit rule ${r.letter}`, on: { click: () => ruleForm(sc, r) } }),
        el('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Delete', 'aria-label': `Delete rule ${r.letter}`, on: { click: () => removeRule(r) } }));
      return el('tr', {},
        el('td', {}, el('strong', { text: r.letter })),
        el('td', { text: String(r.min_score) }),
        el('td', { text: String(r.max_score) }),
        el('td', { text: String(r.grade_point) }),
        el('td', { text: r.remark || '—' }),
        el('td', { text: r.is_pass ? 'Pass' : 'Fail' }),
        el('td', {}, ruleActions));
    });
    const rules = sc.rules.length
      ? table(`${sc.name} rules`, ['Letter', 'From', 'To', 'Grade point', 'Remark', 'Result', ''], ruleRows)
      : el('div', { class: 'empty', text: 'No grade ranges yet.' });
    return el('div', { class: 'card', 'aria-label': `Scale ${sc.name}` },
      el('div', { class: 'page-head' },
        el('h3', {}, sc.name, ' ', el('span', { class: `badge ${sc.is_active ? 'badge-ok' : 'badge-muted'}`, text: sc.is_active ? 'Active' : 'Inactive' }),
          sc.requires_policy_confirmation ? el('span', { class: 'badge badge-gold', text: ' needs confirmation' }) : null),
        el('div', { class: 'row-actions' }, actions)),
      el('p', { class: 'muted', text: `${scope.length ? scope.join(' · ') : 'All departments'} · Minimum passing ${sc.pass_mark}${sc.score_basis === 'percentage' ? '%' : ' marks'}${sc.score_basis === 'points' ? ' · Legacy raw-score scale' : ''}` }),
      sc.is_active ? null : el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Add grade', on: { click: () => ruleForm(sc) } }),
      rules);
  }
  async function scaleForm(departments, programmes, sc = null) {
    const maxPassMark = sc?.score_basis === 'points' ? 999.99 : 100;
    const deptOptions = [{ value: '', label: 'All departments' }, ...departments.map((d) => ({ value: d.id, label: `${d.name}${d.is_active ? '' : ' (inactive)'}` }))];
    const programmeOptions = [{ value: '', label: 'All programmes' }, ...programmes.map((p) => ({ value: p.id, label: `${p.name}${p.is_active ? '' : ' (inactive)'}` }))];
    const saved = await openFormDialog({ title: sc ? `Edit scale ${sc.name}` : 'New grading scale', submitLabel: sc ? 'Save scale' : 'Create scale',
      schema: scaleSchema(maxPassMark), fields: [
        { id: 'name', label: 'Scale name', required: true, value: sc?.name ?? '', hint: 'e.g. 2026 Undergraduate Scale' },
        { id: 'department_id', label: 'Department scope', options: deptOptions, value: sc?.department_id ?? '' },
        { id: 'programme_id', label: 'Programme scope', options: programmeOptions, value: sc?.programme_id ?? '' },
        { id: 'level', label: 'Academic level (optional)', type: 'number', step: '1', min: '1', max: '10', value: sc?.level == null ? '' : String(sc.level) },
        { id: 'pass_mark', label: `Minimum passing ${sc?.score_basis === 'points' ? 'score' : 'percentage'}`, type: 'number', step: '0.01', required: true, value: String(sc?.pass_mark ?? 40) },
      ],
      setup: (inputs) => {
        const filterProgrammes = () => {
          const current = inputs.programme_id.value;
          const departmentId = inputs.department_id.value;
          inputs.programme_id.replaceChildren(...programmeOptions.filter((option) => !option.value || !departmentId || programmes.find((p) => p.id === option.value)?.department_id === departmentId)
            .map((option) => el('option', { value: option.value, text: option.label })));
          if ([...inputs.programme_id.options].some((option) => option.value === current)) inputs.programme_id.value = current;
        };
        inputs.department_id.addEventListener('change', filterProgrammes);
      },
      onSubmit: (f) => {
        const fields = { name: f.name, department_id: f.department_id || null, programme_id: f.programme_id || null,
          level: f.level === '' ? null : Number(f.level), pass_mark: Number(f.pass_mark) };
        return sc ? saveScale(sc.id, fields) : createScale(fields);
      } });
    if (saved) { toast(sc ? 'Grading scale saved.' : 'Scale created. Add its grade ranges, then activate it.', 'success'); loadScales(); }
  }
  async function ruleForm(sc, r = null) {
    const maximum = sc.score_basis === 'percentage' ? 100 : 999.99;
    const saved = await openFormDialog({ title: r ? `Edit rule ${r.letter}` : `Add grade to ${sc.name}`, submitLabel: 'Save grade range', schema: ruleSchema(maximum),
      fields: [{ id: 'letter', label: 'Letter grade', required: true, options: ['A', 'B', 'C', 'D', 'E', 'F'].map((letter) => ({ value: letter, label: letter })), value: r?.letter ?? '' },
        { id: 'grade_point', label: 'Grade point', type: 'number', step: '0.01', required: true, value: String(r?.grade_point ?? '') },
        { id: 'min_score', label: `From (${sc.score_basis === 'percentage' ? '%' : 'marks'})`, type: 'number', step: '0.01', required: true, value: String(r?.min_score ?? '') },
        { id: 'max_score', label: `To (${sc.score_basis === 'percentage' ? '%' : 'marks'})`, type: 'number', step: '0.01', required: true, value: String(r?.max_score ?? '') },
        { id: 'remark', label: 'Remark', required: true, value: r?.remark ?? '' }],
      onSubmit: (f) => saveRule(r?.id ?? null, { scale_id: sc.id, letter: f.letter, min_score: Number(f.min_score), max_score: Number(f.max_score),
        grade_point: Number(f.grade_point), remark: f.remark, is_pass: Number(f.min_score) >= Number(sc.pass_mark) }) });
    if (saved) { toast('Rule saved.', 'success'); loadScales(); }
  }
  async function removeRule(r) {
    if (!(await confirmDialog({ title: `Delete rule ${r.letter}?`, danger: true, confirmText: 'Delete', message: 'This cannot be undone.' }))) return;
    try { await deleteRule(r.id); toast('Rule deleted.', 'success'); loadScales(); } catch (e) { logError('grading.delete', e); toast(friendlyError(e), 'error'); }
  }
  async function activate(sc) {
    if (!(await confirmDialog({ title: `Activate "${sc.name}"?`, confirmText: 'Activate',
      message: 'It becomes the scale used for matching students when results are submitted. Its rules are locked. Ranges must cover every score exactly once and match the minimum passing score.' }))) return;
    try { await activateScale(sc.id); toast('Grading scale activated.', 'success'); loadScales(); } catch (e) { logError('grading.activate', e); toast(friendlyError(e), 'error'); }
  }
  async function deactivate(sc) {
    if (!(await confirmDialog({ title: `Deactivate "${sc.name}"?`, confirmText: 'Deactivate',
      message: 'New results will use a broader active scale if one matches. Existing results keep this scale.' }))) return;
    try { await deactivateScale(sc.id); toast('Grading scale deactivated.', 'success'); loadScales(); } catch (e) { logError('grading.deactivate', e); toast(friendlyError(e), 'error'); }
  }
  async function removeScale(sc) {
    if (!(await confirmDialog({ title: `Delete "${sc.name}"?`, danger: true, confirmText: 'Delete',
      message: 'Only inactive scales that have never been used can be deleted.' }))) return;
    try { await deleteScale(sc.id); toast('Grading scale deleted.', 'success'); loadScales(); } catch (e) { logError('grading.delete-scale', e); toast(friendlyError(e), 'error'); }
  }

  refreshIcons(); loadPolicy(); if (canAssignRoles) loadHodSettings(); if (canGrade) loadScales();
})().catch(failPage('settings'));
