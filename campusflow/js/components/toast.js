import { el } from '../utils/dom.js';
let region;
export function toast(message, type = 'info', ms = 5000) {
  region ??= document.body.appendChild(el('div', { class: 'toast-region', role: 'region', 'aria-live': 'polite', 'aria-label': 'Notifications' }));
  const node = el('div', { class: `toast toast-${type}`, role: type === 'error' ? 'alert' : 'status' },
    el('span', { text: message }),
    el('button', { type: 'button', 'aria-label': 'Dismiss', text: '×', on: { click: () => node.remove() } }));
  region.append(node);
  if (ms) setTimeout(() => node.remove(), ms);
}
