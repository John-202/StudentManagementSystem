import { el } from '../utils/dom.js';
/** Accessible confirmation dialog (native <dialog>: focus trap, Escape, inert background). Resolves true/false. */
export function confirmDialog({ title, message, confirmText = 'Confirm', cancelText = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    const done = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    const dlg = el('dialog', { class: 'modal', 'aria-labelledby': 'dlg-title' },
      el('h2', { id: 'dlg-title', text: title }), el('p', { text: message }),
      el('div', { class: 'modal-actions' },
        el('button', { type: 'button', class: 'btn btn-secondary', text: cancelText, on: { click: () => done(false) } }),
        el('button', { type: 'button', class: `btn ${danger ? 'btn-danger' : ''}`, text: confirmText, on: { click: () => done(true) } })));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(false); });
    document.body.append(dlg); dlg.showModal();
  });
}
