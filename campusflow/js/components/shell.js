// Reusable application layout: sidebar + top bar + footer around <main>.
import { el, icon, refreshIcons, formatDate } from '../utils/dom.js';
import { APP, ROLE_LABEL, ROLE_HOME, appUrl } from '../config/constants.js';
import { NAV } from './nav.js';
import { attachDropdown } from './dropdown.js';
import { signOut } from '../auth/authService.js';
import * as notifications from './notifications.js';
import { toast } from './toast.js';
import { friendlyError, logError } from '../utils/errors.js';
import { signedAvatarUrl } from '../services/profileService.js';

const COLLAPSE_KEY = 'cf.sidebarCollapsed'; // UI preference only; carries no authority

export function mountShell({ ctx, role, title, crumbs = [], activeId = 'dashboard' }) {
  const root = document.getElementById('app');
  const app = el('div', { class: `app${localStorage.getItem(COLLAPSE_KEY) === '1' ? ' collapsed' : ''}` });

  // Sidebar
  const navItems = NAV[role].filter((i) => !i.permission || (ctx.permissions ?? []).some((p) => p.code === i.permission));
  const nav = el('ul', { class: 'nav' }, navItems.map((i) => el('li', {}, i.href
    ? el('a', { href: appUrl(i.href), 'aria-current': i.id === activeId ? 'page' : null }, icon(i.icon), el('span', { class: 'nav-label', text: i.label }))
    : el('span', { class: 'nav-disabled', 'aria-disabled': 'true', title: 'This module is not available yet' }, icon(i.icon),
        el('span', { class: 'nav-label', text: i.label }), el('span', { class: 'soon', text: 'Soon' })))));
  const collapseBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-block collapse-btn', 'aria-label': 'Collapse sidebar',
    on: { click: () => { app.classList.toggle('collapsed'); localStorage.setItem(COLLAPSE_KEY, app.classList.contains('collapsed') ? '1' : '0'); } } },
    icon('chevron-left'), el('span', { class: 'nav-label', text: 'Collapse' }));
  const sidebar = el('aside', { class: 'sidebar', id: 'sidebar', 'aria-label': 'Primary' },
    el('div', { class: 'brand' }, el('span', { class: 'brand-mark', 'aria-hidden': 'true', text: 'CF' }), el('span', { class: 'brand-name', text: 'CAMPUSFLOW' })),
    el('nav', { 'aria-label': 'Main navigation' }, nav), el('div', { class: 'sidebar-foot' }, collapseBtn));

  // Top bar
  const menuBtn = el('button', { type: 'button', class: 'icon-btn menu-btn', 'aria-label': 'Open navigation', 'aria-controls': 'sidebar', 'aria-expanded': 'false',
    on: { click: () => { const o = app.classList.toggle('nav-open'); menuBtn.setAttribute('aria-expanded', String(o)); } } }, icon('menu'));
  const dot = el('span', { class: 'count-dot hidden', 'aria-hidden': 'true' });
  const notificationsUrl = appUrl(`${ROLE_HOME[role].split('/')[0]}/notifications.html`);
  const bellBtn = el('a', { class: 'icon-btn', href: notificationsUrl, 'aria-label': 'Notifications' }, icon('bell'), dot);
  const previewBtn = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Open recent notifications', 'aria-haspopup': 'true', 'aria-expanded': 'false' }, icon('chevron-down'));
  const notifList = el('div', { 'aria-live': 'polite' });
  const markAll = el('button', { type: 'button', class: 'dropdown-item', text: 'Mark all as read',
    on: { click: async () => { try { await notifications.markAllRead(); dot.classList.add('hidden'); await loadNotifs(); } catch (e) { logError('notif.markAll', e); toast(friendlyError(e), 'error'); } } } });
  const viewAll = el('a', { class: 'dropdown-item', href: notificationsUrl, text: 'View all notifications' });
  const bellMenu = el('div', { class: 'dropdown-menu hidden', role: 'region', 'aria-label': 'Recent notifications' }, notifList, markAll, viewAll);

  async function loadNotifs() {
    try {
      const items = await notifications.recent();
      notifList.replaceChildren(...(items.length ? items.map((n) => el('div', { class: `notif-item${n.read_at ? '' : ' unread'}` },
        el('strong', { text: n.title }), n.body ? el('div', { text: n.body }) : null, el('small', { text: formatDate(n.created_at, { dateStyle: 'medium', timeStyle: 'short' }) })))
        : [el('div', { class: 'empty', text: 'No notifications yet.' })]));
    } catch (e) { logError('notif.load', e); notifList.replaceChildren(el('div', { class: 'error-state', text: 'Could not load notifications.' })); }
  }
  async function refreshDot() {
    try { const n = await notifications.unreadCount(); dot.textContent = n > 99 ? '99+' : String(n); dot.classList.toggle('hidden', n === 0); } catch (e) { logError('notif.count', e); }
  }

  const initials = `${ctx.first_name?.[0] ?? ''}${ctx.last_name?.[0] ?? ''}`.toUpperCase();
  const avatar = el('span', { class: 'avatar', 'aria-hidden': 'true', text: initials });
  const profBtn = el('button', { type: 'button', class: 'profile-btn', 'aria-haspopup': 'true', 'aria-expanded': 'false' },
    avatar,
    el('span', { class: 'profile-meta' }, el('div', { text: `${ctx.first_name} ${ctx.last_name}` }), el('small', { class: 'muted', text: ROLE_LABEL[role] })));
  const profMenu = el('div', { class: 'dropdown-menu hidden' },
    el('div', { class: 'notif-item' }, el('strong', { text: `${ctx.first_name} ${ctx.last_name}` }), el('small', { text: ctx.email }), el('span', { class: 'badge', text: ROLE_LABEL[role] })),
    el('a', { class: 'dropdown-item', href: appUrl(role === 'student' ? 'student/profile.html' : `${ROLE_HOME[role].split('/')[0]}/account.html`), text: 'My account' }),
    el('button', { type: 'button', class: 'dropdown-item', on: { click: () => signOut() } }, icon('log-out'), 'Sign out'));

  const topbar = el('header', { class: 'topbar' }, menuBtn,
    el('div', { class: 'topbar-title' },
      el('div', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, crumbs.map((c) => el('span', { text: c }))), el('h1', { text: title })),
    el('div', { class: 'topbar-actions' },
      bellBtn, el('div', { class: 'dropdown' }, previewBtn, bellMenu), el('div', { class: 'dropdown' }, profBtn, profMenu)));
  attachDropdown(previewBtn, bellMenu, loadNotifs); attachDropdown(profBtn, profMenu);

  const main = el('main', { class: 'main', id: 'main', tabindex: '-1' });
  const footer = el('footer', { class: 'footer' }, el('span', { text: `${APP.name} · ${APP.tagline}` }), el('span', { text: `v${APP.version} · © ${new Date().getFullYear()} ${APP.name}` }));
  const scrim = el('div', { class: 'scrim', on: { click: () => { app.classList.remove('nav-open'); menuBtn.setAttribute('aria-expanded', 'false'); } } });

  app.append(sidebar, topbar, main, footer, scrim);
  root.replaceChildren(app);
  refreshIcons();
  if (ctx.avatar_path) signedAvatarUrl(ctx.avatar_path).then((u) => { if (u) { avatar.textContent = ''; avatar.append(el('img', { class: 'avatar-img', src: u, alt: '' })); } }).catch((e) => logError('shell.avatar', e));
  notifications.releaseDue().catch((e) => logError('notif.release', e)).finally(refreshDot);
  return main;
}
