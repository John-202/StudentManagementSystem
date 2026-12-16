// Announcement feed for every role (RLS limits it to the announcements addressed to the signed-in user).
import { mountAdminPage, pageHead, failPage } from '../admin/adminPage.js';
import { feed } from '../services/announcementService.js';
import { audienceLabel } from '../admin/announcementLogic.js';
import { el, formatDate } from '../utils/dom.js';
import { logError } from '../utils/errors.js';

(async function init() {
  const page = await mountAdminPage({ title: 'Announcements', activeId: 'announcements' }); if (!page) return;
  const size = 8; let current = 1;
  const list = el('div', { class: 'feed-list', 'aria-live': 'polite' }), status = el('div', { role: 'status' });
  const prev = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Newer', on: { click: () => { current -= 1; load(); } } });
  const next = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Older', on: { click: () => { current += 1; load(); } } });
  page.main.append(pageHead('Announcements', 'Messages from your department and the institution.'), list, el('nav', { class: 'pager', 'aria-label': 'Announcements pagination' }, status, el('div', { class: 'row-actions' }, prev, next)));
  async function load() {
    list.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'skeleton', 'aria-hidden': 'true' })));
    try {
      const { rows, total } = await feed({ page: current, pageSize: size });
      list.replaceChildren(...(rows.length ? rows.map((a) => el('article', { class: 'card', 'aria-label': a.title }, el('h2', { class: 'card-title', text: a.title }),
        el('p', { class: 'muted' }, el('time', { datetime: a.publish_at, text: formatDate(a.publish_at, { dateStyle: 'long', timeStyle: 'short' }) }), ` · ${audienceLabel(a)}`), el('div', { class: 'preformatted', text: a.body })))
        : [el('div', { class: 'card empty', text: 'No announcements right now.' })]));
      const pages = Math.max(1, Math.ceil(total / size)); status.textContent = total ? `Page ${current} of ${pages} · ${total} announcement${total === 1 ? '' : 's'}` : ''; prev.disabled = current <= 1; next.disabled = current >= pages;
    } catch (e) { logError('feed', e); list.replaceChildren(el('div', { class: 'card error-state', role: 'alert', text: 'Could not load announcements.' })); }
  }
  load();
})().catch(failPage('announcements-feed'));
