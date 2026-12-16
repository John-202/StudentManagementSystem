// Institutional policy settings: how each key is edited, validated and displayed. Pure (unit-tested).
import * as v from '../validations/validators.js';

export const SETTING_DEFS = {
  'registration.min_credits': { label: 'Minimum credit units per semester', type: 'number', step: '0.5' },
  'registration.max_credits': { label: 'Maximum credit units per semester', type: 'number', step: '0.5' },
  'registration.approval_required': { label: 'Course registrations require approval', type: 'boolean' },
  'registration.block_completed_courses': { label: 'Block re-registration of completed (passed) courses', type: 'boolean' },
  'results.max_ca_score': { label: 'Maximum continuous-assessment score', type: 'number', step: '0.5' },
  'results.max_exam_score': { label: 'Maximum examination score', type: 'number', step: '0.5' },
  'results.lecturer_may_publish': { label: 'Lecturers may publish their own results', type: 'boolean' },
  'gpa.calculation_method': { label: 'GPA / CGPA method', type: 'enum', options: [{ value: 'credit_weighted', label: 'Credit-weighted average' }] },
  'institution.name': { label: 'Institution name', type: 'text' },
  'student.id_format': { label: 'Student ID format', type: 'format', hint: 'Use {YYYY} for the admission year and {SEQ:n} for an n-digit counter, e.g. CF{YYYY}{SEQ:5}' },
  'lecturer.id_format': { label: 'Lecturer staff number format', type: 'format', hint: 'e.g. STF{SEQ:4}' },
};

/** Form string -> JSON value for the database. '' means "not configured" (null). */
export function toDbValue(def, raw) {
  if (raw === '' || raw == null) return null;
  if (def.type === 'number') return Number(raw);
  if (def.type === 'boolean') return raw === 'yes';
  return String(raw).trim();
}
export function fromDbValue(def, value) {
  if (value == null) return '';
  if (def.type === 'boolean') return value ? 'yes' : 'no';
  return String(value);
}
export function displayValue(def, value) {
  if (value == null) return null;
  if (def.type === 'boolean') return value ? 'Yes' : 'No';
  if (def.type === 'enum') return def.options.find((o) => o.value === value)?.label ?? String(value);
  return String(value);
}
export function settingSchema(def) {
  const rules = { number: [(x) => (x === '' ? '' : v.numberBetween(x, 0, 1000, 'Value'))],
    boolean: [(x) => (x === '' ? '' : v.oneOf(x, ['yes', 'no'], 'Option'))],
    enum: [(x) => (x === '' ? '' : v.oneOf(x, def.options?.map((o) => o.value) ?? [], 'Option'))],
    format: [(x) => (x === '' ? '' : v.pattern(x, /\{SEQ:[0-9]+\}/, 'Must contain {SEQ:n}, e.g. CF{YYYY}{SEQ:5}.'))],
    text: [(x) => (x.length <= 200 ? '' : 'At most 200 characters.')] }[def.type];
  return { value: rules, confirmed: [(x) => v.oneOf(x, ['yes', 'no'], 'Option')] };
}
