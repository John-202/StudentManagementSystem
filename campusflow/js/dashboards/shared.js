import { el, icon, formatDate } from '../utils/dom.js';
import { panel, emptyState, relativeTime } from '../components/widgets.js';
import { greeting } from '../utils/time.js';
import { ROLE_LABEL } from '../config/constants.js';

export const fullDate = (now = new Date()) => now.toLocaleDateString(undefined, { dateStyle: 'full' });
export const semesterLabel = (s) => (s ? `${s.session} · ${s.semester}${s.is_active === false ? ' (latest)' : ''}` : null);
export const heroTitle = (ctx, now) => `${greeting(now)}, ${ctx.first_name}`;
export const heroSubtitle = (role, now) => `${ROLE_LABEL[role]} · ${fullDate(now)}`;
export const initialsOf = (ctx) => `${ctx.first_name?.[0] ?? ''}${ctx.last_name?.[0] ?? ''}`.toUpperCase();
export function avatarNode(ctx, url) { const a = el('div', { class: 'avatar avatar-lg', 'aria-hidden': 'true' }); if (url) a.append(el('img', { class: 'avatar-img', src: url, alt: '' })); else a.textContent = initialsOf(ctx); return a; }

export function announcementsPanel(rows, failed, href) {
  const body = failed ? el('div', { class: 'error-state', role: 'alert', text: 'Could not load announcements.' })
    : rows.length ? el('ul', { class: 'timeline' }, rows.map((a) => el('li', { class: 'tl-gold' }, el('span', { class: 'tl-dot', 'aria-hidden': 'true' }),
        el('div', {}, el('div', { class: 'tl-title', text: a.title }), el('div', { class: 'tl-meta', text: `${relativeTime(a.publish_at)} · ${a.body.length > 110 ? `${a.body.slice(0, 110)}…` : a.body}` })))))
    : emptyState('No announcements right now.', 'megaphone');
  return panel({ title: 'Latest announcements', icon: 'megaphone', action: { label: 'View all', href }, body });
}
const dt = (iso) => (iso ? formatDate(iso, { dateStyle: 'medium', timeStyle: 'short' }) : 'Not set');
export function semesterPanel(sem) {
  if (!sem) return panel({ title: 'Academic calendar', icon: 'calendar-range', body: emptyState('No active semester is configured yet.', 'calendar-x') });
  const now = new Date(), open = sem.registration_opens_at && sem.registration_closes_at && now >= new Date(sem.registration_opens_at) && now <= new Date(sem.registration_closes_at);
  const row = (k, v) => [el('dt', { text: k }), el('dd', { text: v })];
  return panel({ title: 'Academic calendar', icon: 'calendar-range', body: el('div', {}, el('p', {}, el('strong', { text: `${sem.session} · ${sem.semester}` }), ' ', el('span', { class: `badge ${open ? 'badge-green' : 'badge-grey'}`, text: open ? 'Registration open' : 'Registration closed' })),
    el('dl', { class: 'kv' }, ...row('Semester', `${formatDate(sem.starts)} – ${formatDate(sem.ends)}`), ...row('Registration opens', dt(sem.registration_opens_at)), ...row('Registration closes', dt(sem.registration_closes_at)),
      ...row('Result submission deadline', dt(sem.result_submission_deadline)), ...row('Results published from', dt(sem.result_publication_date)))) });
}
export const loadingSkeleton = () => el('div', { 'aria-busy': 'true', 'aria-label': 'Loading dashboard' }, el('div', { class: 'skeleton hero-skel', 'aria-hidden': 'true' }), el('div', { class: 'tile-grid' }, [1, 2, 3, 4].map(() => el('div', { class: 'skeleton tile-skel', 'aria-hidden': 'true' }))));
export const errorPanel = (retry) => el('div', { class: 'card error-state', role: 'alert' }, el('p', { text: 'The dashboard could not be loaded.' }), el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Retry', on: { click: retry } }), icon('refresh-cw'));
