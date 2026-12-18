import test from 'node:test'; import assert from 'node:assert/strict'; import { JSDOM } from 'jsdom';
import * as v from '../../js/validations/validators.js';
import * as r from '../../js/validations/configRules.js';
import { SETTING_DEFS, toDbValue, fromDbValue, displayValue, settingSchema } from '../../js/admin/settingsDefs.js';
import { toLocalInput, fromLocalInput } from '../../js/utils/dates.js';
import { friendlyError } from '../../js/utils/errors.js';

test('settings defs cover every policy key seeded in migration 005/008 (no unmanaged keys)', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../../database/migrations/005_seed_config.sql', import.meta.url), 'utf8') + readFileSync(new URL('../../database/migrations/008_context_provisioning_storage.sql', import.meta.url), 'utf8');
  const keys = [...sql.matchAll(/\('([a-z_]+\.[a-z_]+)', null/g)].map((m) => m[1]);
  assert.ok(keys.length >= 11, `found ${keys.length}`);
  for (const k of keys) assert.ok(SETTING_DEFS[k], `no UI definition for setting ${k}`);
});
test('toDbValue / fromDbValue / displayValue round-trip', () => {
  const n = SETTING_DEFS['registration.max_credits'], b = SETTING_DEFS['registration.approval_required'], e = SETTING_DEFS['gpa.calculation_method'];
  assert.equal(toDbValue(n, '24'), 24); assert.equal(toDbValue(n, ''), null); assert.equal(toDbValue(b, 'yes'), true); assert.equal(toDbValue(b, 'no'), false); assert.equal(toDbValue(b, ''), null);
  assert.equal(fromDbValue(b, true), 'yes'); assert.equal(fromDbValue(b, false), 'no'); assert.equal(fromDbValue(n, null), ''); assert.equal(fromDbValue(n, 24), '24');
  assert.equal(displayValue(b, false), 'No'); assert.equal(displayValue(n, null), null); assert.equal(displayValue(e, 'credit_weighted'), 'Credit-weighted average');
});
test('settingSchema validates per type and allows clearing', () => {
  const f = SETTING_DEFS['student.id_format'], n = SETTING_DEFS['results.max_exam_score'];
  assert.ok(v.validate({ value: 'CF-2026', confirmed: 'yes' }, settingSchema(f)).value); assert.deepEqual(v.validate({ value: 'CF{YYYY}{SEQ:5}', confirmed: 'yes' }, settingSchema(f)), {});
  assert.deepEqual(v.validate({ value: '', confirmed: 'no' }, settingSchema(n)), {}); assert.ok(v.validate({ value: '-3', confirmed: 'no' }, settingSchema(n)).value);
  assert.ok(v.validate({ value: '5', confirmed: 'maybe' }, settingSchema(n)).confirmed);
});
test('config schemas', () => {
  assert.deepEqual(v.validate({ code: 'csc', name: 'Computer Science' }, r.departmentSchema('create')), {});
  assert.ok(v.validate({ code: 'c', name: 'Computer Science' }, r.departmentSchema('create')).code); assert.ok(v.validate({ code: 'CS C', name: 'X' }, r.departmentSchema('create')).code);
  assert.ok(v.validate({ code: 'CSC1', name: 'N', duration_years: '9', max_level: '4', department_id: 'd' }, r.programmeSchema('create')).duration_years);
  const course = { code: 'CSC 101', title: 'Intro', credit_units: '3', level: '1', semester_number: '1', course_type: 'compulsory', department_id: 'd' };
  assert.deepEqual(v.validate(course, r.courseSchema('create')), {}); assert.ok(v.validate({ ...course, credit_units: '0' }, r.courseSchema('create')).credit_units);
  assert.ok(v.validate({ ...course, credit_units: '21' }, r.courseSchema('create')).credit_units); assert.ok(v.validate({ ...course, semester_number: '5' }, r.courseSchema('create')).semester_number);
  assert.ok(v.validate({ name: 'S', start_date: '2026-09-01', end_date: '2026-08-01' }, r.sessionSchema()).end_date);
  const sem = { name: 'S1', sequence: '1', start_date: '2026-09-01', end_date: '2027-01-31', registration_opens_at: '2026-09-02T08:00', registration_closes_at: '2026-09-01T08:00' };
  assert.ok(v.validate(sem, r.semesterSchema()).registration_closes_at); assert.deepEqual(v.validate({ ...sem, registration_closes_at: '2026-09-10T08:00' }, r.semesterSchema()), {});
  assert.ok(v.validate({ letter: 'A', min_score: '70', max_score: '60', grade_point: '4', remark: 'Excellent' }, r.ruleSchema()).max_score);
  assert.ok(v.validate({ letter: 'G', min_score: '0', max_score: '39.99', grade_point: '0', remark: 'Fail' }, r.ruleSchema()).letter);
  assert.deepEqual(v.validate({ name: 'Undergraduate A-F', pass_mark: '40', level: '' }, r.scaleSchema()), {});
  assert.ok(v.validate({ name: 'Scale', pass_mark: '101', level: '2' }, r.scaleSchema()).pass_mark);
  assert.ok(v.validate({ name: 'Scale', pass_mark: '40.001', level: '' }, r.scaleSchema()).pass_mark);
  assert.ok(v.validate({ name: '', pass_mark: '40', level: '1.5' }, r.scaleSchema()).name);
});
test('datetime-local conversion round-trips', () => {
  assert.equal(toLocalInput(''), ''); assert.equal(toLocalInput('garbage'), ''); assert.equal(fromLocalInput(''), null);
  const iso = '2026-10-05T09:30:00.000Z'; assert.equal(fromLocalInput(toLocalInput(iso)), iso);
});
test('database error codes map to safe messages', () => {
  assert.match(friendlyError({ code: '23505', message: 'duplicate key value violates unique constraint "courses_code_key"' }), /already in use/);
  assert.doesNotMatch(friendlyError({ code: '23505', message: 'duplicate key ... courses_code_key' }), /courses_code_key/);
  assert.match(friendlyError({ code: '23503', message: 'x' }), /linked to other data/); assert.match(friendlyError({ code: '23514', message: 'x' }), /allowed range/);
});
test('buildField multiselect exposes an array value and preselects', async () => {
  const dom = new JSDOM('<body></body>'); Object.defineProperty(globalThis, 'document', { value: dom.window.document, configurable: true, writable: true });
  const { buildField } = await import('../../js/components/form.js');
  const { input } = buildField({ id: 'p', label: 'P', multiple: true, options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }], value: ['a', 'c'] });
  assert.deepEqual(input.value, ['a', 'c']); input.options[1].selected = true; assert.deepEqual(input.value, ['a', 'b', 'c']); input.value = []; assert.deepEqual(input.value, []);
});
