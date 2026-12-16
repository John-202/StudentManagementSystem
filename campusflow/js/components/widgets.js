// Dashboard widget library. DOM is built with textContent only; charts are inline SVG with an accessible text summary.
import { el, icon } from '../utils/dom.js';
import { untilLabel, relativeTime } from '../utils/time.js';
import { appUrl } from '../config/constants.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => { const n = document.createElementNS(SVG_NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); for (const c of kids.flat()) if (c) n.append(c); return n; };
export const PALETTE = ['teal', 'gold', 'navy', 'green', 'amber', 'red', 'grey'];
export const TONE_BY_STATUS = { active: 'green', approved: 'green', published: 'green', graduated: 'navy', pending: 'amber', pending_approval: 'amber', submitted: 'amber', draft: 'grey', deferred: 'amber', suspended: 'red', rejected: 'red', withdrawn: 'red', closed: 'grey' };
export const labelOf = (s) => String(s).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export const emptyState = (text, iconName = 'inbox') => el('div', { class: 'empty empty-rich' }, icon(iconName), el('span', { text }));

export function heroHeader({ eyebrow, title, subtitle, chips = [], avatar = null, actions = [] }) {
  return el('section', { class: 'hero', 'aria-label': 'Overview' },
    avatar, el('div', { class: 'hero-text' }, eyebrow ? el('div', { class: 'hero-eyebrow', text: eyebrow }) : null, el('h2', { class: 'hero-title', text: title }), subtitle ? el('p', { class: 'hero-sub', text: subtitle }) : null,
      chips.length ? el('div', { class: 'chips' }, chips.filter(Boolean).map((c) => el('span', { class: 'chip', text: c }))) : null), actions.length ? el('div', { class: 'hero-actions' }, actions) : null);
}
export function statTile({ label, value, icon: iconName, tone = 'teal', hint = '', href = null }) {
  const inner = [el('div', { class: `tile-icon tone-${tone}` }, icon(iconName)), el('div', { class: 'tile-body' }, el('div', { class: 'tile-value', text: String(value ?? '—') }), el('div', { class: 'tile-label', text: label }), hint ? el('div', { class: 'tile-hint', text: hint }) : null)];
  return href ? el('a', { class: 'tile tile-link', href: appUrl(href), 'aria-label': `${label}: ${value ?? '—'}` }, inner) : el('div', { class: 'tile' }, inner);
}
export const tileGrid = (tiles) => el('div', { class: 'tile-grid' }, tiles);
export function panel({ title, icon: iconName, action = null, body, className = '' }) {
  return el('section', { class: `panel ${className}`.trim(), 'aria-label': title }, el('header', { class: 'panel-head' }, el('h3', { class: 'panel-title' }, iconName ? icon(iconName) : null, title),
    action ? el('a', { class: 'panel-link', href: appUrl(action.href), text: action.label }) : null), el('div', { class: 'panel-body' }, body));
}
export function donutChart({ title, items, centerLabel = 'total' }) {
  const data = items.filter((i) => Number(i.value) > 0), total = data.reduce((s, i) => s + Number(i.value), 0);
  if (!total) return emptyState('No data yet.', 'chart-pie');
  let acc = 0; const segs = data.map((it, i) => { const pct = (Number(it.value) / total) * 100, tone = it.tone ?? PALETTE[i % PALETTE.length]; const c = svg('circle', { class: `donut-seg seg-${tone}`, cx: 21, cy: 21, r: 15.9155, fill: 'none', 'stroke-width': 5, 'stroke-dasharray': `${pct.toFixed(3)} ${(100 - pct).toFixed(3)}`, 'stroke-dashoffset': (25 - acc).toFixed(3) }); acc += pct; return { c, tone, it, pct }; });
  const chart = svg('svg', { viewBox: '0 0 42 42', class: 'donut', 'aria-hidden': 'true', focusable: 'false' }, svg('circle', { class: 'donut-ring', cx: 21, cy: 21, r: 15.9155, fill: 'none', 'stroke-width': 5 }), segs.map((s) => s.c),
    svg('text', { x: 21, y: 21.5, class: 'donut-total', 'text-anchor': 'middle' }, document.createTextNode(String(total))), svg('text', { x: 21, y: 26.5, class: 'donut-caption', 'text-anchor': 'middle' }, document.createTextNode(centerLabel)));
  return el('figure', { class: 'donut-figure', role: 'img', 'aria-label': `${title}: ${data.map((d) => `${d.label} ${d.value}`).join(', ')}` }, chart,
    el('ul', { class: 'legend' }, segs.map((s) => el('li', {}, el('span', { class: `swatch dot-${s.tone}`, 'aria-hidden': 'true' }), el('span', { class: 'legend-label', text: s.it.label }), el('strong', { text: String(s.it.value) }), el('span', { class: 'muted', text: ` ${Math.round(s.pct)}%` })))));
}
export function barList({ title, items, unit = '' }) {
  if (!items.length) return emptyState('No data yet.', 'chart-column');
  const max = Math.max(1, ...items.map((i) => Number(i.value)));
  return el('div', { class: 'barlist', role: 'img', 'aria-label': `${title}: ${items.map((i) => `${i.label} ${i.value}${unit}`).join(', ')}` }, items.map((i) => {
    const bar = el('div', { class: `bar bar-${i.tone ?? 'teal'}` }); bar.style.width = `${Math.max(2, (Number(i.value) / max) * 100)}%`;
    return el('div', { class: 'bar-row' }, el('span', { class: 'bar-label', text: i.label }), el('div', { class: 'bar-track' }, bar), el('span', { class: 'bar-value', text: `${i.value}${unit}` })); }));
}
export function progress({ label, value, max, tone = 'teal', note = '' }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0, bar = el('div', { class: `bar bar-${tone}` }); bar.style.width = `${pct}%`;
  return el('div', { class: 'progress' }, el('div', { class: 'progress-head' }, el('span', { text: label }), el('span', { class: 'muted', text: note || `${value} / ${max}` })),
    el('div', { class: 'bar-track', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(max), 'aria-valuenow': String(value) }, bar));
}
export function activityFeed(items, emptyText = 'No recent activity.') {
  if (!items.length) return emptyState(emptyText, 'activity');
  return el('ul', { class: 'timeline' }, items.map((i) => el('li', { class: `tl-${i.tone ?? 'teal'}` }, el('span', { class: 'tl-dot', 'aria-hidden': 'true' }), el('div', {}, el('div', { class: 'tl-title', text: i.title }), el('div', { class: 'tl-meta', text: i.meta ?? '' })))));
}
export function deadlineList(items, now = new Date()) {
  const rows = items.filter((d) => d.at).sort((a, b) => new Date(a.at) - new Date(b.at));
  if (!rows.length) return emptyState('No upcoming deadlines.', 'calendar-check');
  return el('ul', { class: 'deadlines' }, rows.map((d) => { const when = untilLabel(d.at, now); return el('li', {}, el('div', {}, el('strong', { text: d.label }), el('div', { class: 'muted', text: new Date(d.at).toLocaleDateString(undefined, { dateStyle: 'medium' }) })),
    el('span', { class: `badge ${when === 'today' || when === 'tomorrow' ? 'badge-bad' : 'badge-gold'}`, text: when })); }));
}
/** Tiles for actions the user is allowed to see. `perm` = permission held in ANY scope (the database still enforces the real scope). */
export function quickActions(actions, ctx) {
  const holds = (code) => (ctx?.permissions ?? []).some((p) => p.code === code), shown = actions.filter((a) => !a.perm || holds(a.perm));
  return el('nav', { class: 'quick', 'aria-label': 'Quick actions' }, shown.map((a) => el('a', { class: 'quick-tile', href: appUrl(a.href) }, el('span', { class: 'quick-icon' }, icon(a.icon)), el('span', { text: a.label }))));
}
export const statusBadge = (status) => el('span', { class: `badge badge-${TONE_BY_STATUS[status] ?? 'muted'}`, text: labelOf(status) });
export { relativeTime };
