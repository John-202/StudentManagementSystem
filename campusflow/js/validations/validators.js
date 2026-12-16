// Pure validators: return an error string, or '' when valid. Server-side rules are authoritative; these give fast feedback.
import { PASSWORD_MIN_LENGTH } from '../config/constants.js';

export const required = (v, label = 'This field') => (String(v ?? '').trim() ? '' : `${label} is required.`);
export const email = (v) => (/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(String(v ?? '').trim()) && String(v).length <= 254 ? '' : 'Enter a valid email address.');
export const phone = (v) => (!v || /^\+?[0-9 ()-]{7,20}$/.test(String(v).trim()) ? '' : 'Enter a valid phone number.');
export const minLength = (v, n, label = 'Value') => (String(v ?? '').length >= n ? '' : `${label} must be at least ${n} characters.`);
export function password(v) {
  const s = String(v ?? '');
  if (s.length < PASSWORD_MIN_LENGTH) return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (!/[a-z]/.test(s) || !/[A-Z]/.test(s) || !/[0-9]/.test(s)) return 'Use upper-case, lower-case and a number.';
  return '';
}
export const matches = (a, b, label = 'Passwords') => (a === b ? '' : `${label} do not match.`);
export const positiveNumber = (v, label = 'Value') => (Number.isFinite(Number(v)) && Number(v) > 0 ? '' : `${label} must be a positive number.`);
export const scoreInRange = (v, max, label = 'Score') => {
  const n = Number(v);
  if (v === '' || v == null || !Number.isFinite(n)) return `${label} is required.`;
  if (n < 0) return `${label} cannot be negative.`;
  return n > max ? `${label} cannot exceed ${max}.` : '';
};
export const isoDate = (v, label = 'Date') => (!Number.isNaN(Date.parse(v)) && /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? '' : `${label} must be a valid date.`);
/** Runs [validator, ...] per field and returns {field: message} for failures. */
export function validate(values, schema) {
  const errors = {};
  for (const [field, rules] of Object.entries(schema)) {
    for (const rule of rules) { const m = rule(values[field], values); if (m) { errors[field] = m; break; } }
  }
  return errors;
}

export const integerInRange = (v, min, max, label = 'Value') => {
  const n = Number(v);
  return v !== '' && Number.isInteger(n) && n >= min && n <= max ? '' : `${label} must be a whole number between ${min} and ${max}.`;
};
export const notFutureDate = (v, label = 'Date') => (isoDate(v, label) || (new Date(v) < new Date() ? '' : `${label} cannot be in the future.`));
export const oneOf = (v, list, label = 'Value') => (list.includes(v) ? '' : `Choose a valid ${label.toLowerCase()}.`);

export const pattern = (v, re, message) => (re.test(String(v ?? '').trim()) ? '' : message);
export const numberBetween = (v, min, max, label = 'Value') => {
  const n = Number(v); return v !== '' && v != null && Number.isFinite(n) && n >= min && n <= max ? '' : `${label} must be between ${min} and ${max}.`;
};
/** Empty is allowed; otherwise both must be valid and `later` must come after `earlier`. */
export const laterThan = (later, earlier, label = 'This date') => (!later || !earlier || new Date(later) > new Date(earlier) ? '' : `${label} must be after the start.`);
