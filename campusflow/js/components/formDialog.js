// Generic accessible form dialog: inline validation, busy state, double-submit guard, safe error display.
import { el } from '../utils/dom.js';
import { buildField, applyErrors, setBusy, showFormMessage } from './form.js';
import { validate } from '../validations/validators.js';
import { friendlyError, logError } from '../utils/errors.js';

/** fields: buildField options plus { span2 }. Resolves true if saved, false if cancelled. setup(inputs) wires dependent fields. */
export function openFormDialog({ title, intro = '', fields, schema, submitLabel = 'Save', onSubmit, setup }) {
  return new Promise((resolve) => {
    const built = fields.map((f) => ({ ...buildField(f), span2: f.span2, id: f.id }));
    const inputs = Object.fromEntries(built.map((b) => [b.id, b.input]));
    const msg = el('div');
    const submit = el('button', { type: 'submit', class: 'btn', text: submitLabel });
    const cancel = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Cancel' });
    const form = el('form', { novalidate: true },
      intro ? el('p', { class: 'muted', text: intro }) : null, msg,
      el('div', { class: 'form-grid' }, built.map((b) => { if (b.span2) b.wrapper.classList.add('span-2'); return b.wrapper; })),
      el('div', { class: 'modal-actions' }, cancel, submit));
    const dlg = el('dialog', { class: 'modal modal-wide', 'aria-labelledby': 'form-dlg-title' }, el('h2', { id: 'form-dlg-title', text: title }), form);
    let busy = false;
    const finish = (saved) => { dlg.close(); dlg.remove(); resolve(saved); };
    cancel.addEventListener('click', () => !busy && finish(false));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); if (!busy) finish(false); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); if (busy) return;
      const values = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, typeof i.value === 'string' ? i.value.trim() : i.value]));
      if (!applyErrors(form, validate(values, schema))) return;
      busy = true; setBusy(submit, true, 'Saving…'); cancel.disabled = true; showFormMessage(msg, 'error', '');
      try { await onSubmit(values); finish(true); return; }
      catch (err) { logError('formDialog', err); showFormMessage(msg, 'error', friendlyError(err)); }
      busy = false; setBusy(submit, false); cancel.disabled = false;
    });
    document.body.append(dlg); dlg.showModal(); setup?.(inputs);
    built[0]?.input.focus();
  });
}
