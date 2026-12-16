import { el } from '../utils/dom.js';
export function setFieldError(input, message) {
  const box = document.getElementById(`${input.id}-error`);
  input.setAttribute('aria-invalid', message ? 'true' : 'false');
  if (box) { box.textContent = message || ''; input.setAttribute('aria-describedby', box.id); }
}
export function applyErrors(form, errors) {
  let first = null;
  for (const input of form.querySelectorAll('[name]')) {
    const msg = errors[input.name] ?? '';
    setFieldError(input, msg);
    if (msg && !first) first = input;
  }
  first?.focus();
  return !first;
}
export function setBusy(button, busy, busyLabel = 'Please wait…') {
  if (busy) { button.dataset.label = button.textContent; button.replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }), ` ${busyLabel}`); }
  else if (button.dataset.label) button.textContent = button.dataset.label;
  button.disabled = busy; button.setAttribute('aria-busy', String(busy));
}
export function showFormMessage(container, type, message) {
  container.replaceChildren(message ? el('div', { class: `alert alert-${type}`, role: type === 'error' ? 'alert' : 'status', text: message }) : '');
}
/** Wires a password field's show/hide toggle button. */
export function wirePasswordToggle(input, button) {
  button.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    button.setAttribute('aria-pressed', String(show));
  });
}

/** Builds a labelled field with an error region. Returns { wrapper, input }. options: [{value,label}] makes it a <select>. */
export function buildField({ id, label, type = 'text', required = false, options = null, value = '', autocomplete = 'off', hint = '', rows = 0, multiple = false, step = null }) {
  const input = options ? el('select', { class: 'input', id, name: id }, options.map((o) => el('option', { value: o.value, text: o.label })))
    : rows ? el('textarea', { class: 'input', id, name: id, rows, autocomplete })
    : el('input', { class: 'input', id, name: id, type, autocomplete, step, required: required || null });
  if (multiple && options) {            // <select multiple> whose .value is the array of selected values
    input.multiple = true; input.size = Math.min(Math.max(options.length, 3), 6);
    Object.defineProperty(input, 'value', { get: () => [...input.selectedOptions].map((o) => o.value), set: (arr) => { for (const o of input.options) o.selected = (arr ?? []).includes(o.value); } });
  }
  if (value !== '' && value != null && !(Array.isArray(value) && !value.length)) input.value = value;
  if (required) input.setAttribute('aria-required', 'true');
  const wrapper = el('div', { class: 'field' },
    el('label', { for: id }, label, required ? el('span', { class: 'req', 'aria-hidden': 'true', text: ' *' }) : null),
    input, hint ? el('div', { class: 'field-hint', text: hint }) : null, el('div', { class: 'field-error', id: `${id}-error`, 'aria-live': 'polite' }));
  return { wrapper, input };
}
