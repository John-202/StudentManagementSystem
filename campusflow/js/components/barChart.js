// Accessible horizontal bar chart: an image with a text summary; the report table below is the full data alternative.
import { el } from '../utils/dom.js';
export function barChart({ title, items }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const summary = `${title}: ${items.map((i) => `${i.label} ${i.value}`).join(', ')}`;
  const rows = items.map((i) => { const bar = el('div', { class: 'bar' }); bar.style.width = `${Math.max(2, (i.value / max) * 100)}%`;
    return el('div', { class: 'bar-row' }, el('span', { class: 'bar-label', text: i.label }), el('div', { class: 'bar-track' }, bar), el('span', { class: 'bar-value', text: String(i.value) })); });
  return el('figure', { class: 'chart', role: 'img', 'aria-label': summary }, el('figcaption', { text: title }), ...rows);
}
