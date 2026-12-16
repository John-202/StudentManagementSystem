// Shared scaffold for admin pages: guard -> shell -> permission check -> consistent failure handling.
import { guardPage } from '../guards/routeGuard.js';
import { mountShell } from '../components/shell.js';
import { areaOf, roleForArea } from '../guards/access.js';
import { ROLE_LABEL } from '../config/constants.js';
import { el, icon, refreshIcons } from '../utils/dom.js';
import { logError } from '../utils/errors.js';

export async function mountAdminPage({ title, activeId, permission }) {
  const ctx = await guardPage(); if (!ctx) return null;
  const role = roleForArea(ctx, areaOf(window.location.pathname));
  const main = mountShell({ ctx, role, title, crumbs: [ROLE_LABEL[role], title], activeId });
  if (permission && !ctx.permissions.some((p) => p.code === permission)) {
    main.append(el('div', { class: 'card empty', role: 'alert', text: 'You do not have permission to view this page.' })); return null;
  }
  return { ctx, role, main };
}
export const pageHead = (title, subtitle, ...actions) => el('div', { class: 'page-head' }, el('div', {}, el('h2', { text: title }), el('p', { class: 'muted', text: subtitle })), el('div', { class: 'row-actions' }, actions));
export const addButton = (label, onClick) => { const b = el('button', { type: 'button', class: 'btn', on: { click: onClick } }, icon('plus'), label); queueMicrotask(refreshIcons); return b; };
export const activeBadge = (on) => el('span', { class: `badge ${on ? 'badge-ok' : 'badge-muted'}`, text: on ? 'Active' : 'Inactive' });
export const editButton = (label, onClick) => el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Edit', 'aria-label': label, on: { click: onClick } });
export function failPage(scope) {
  return (e) => { logError(scope, e); document.getElementById('app').replaceChildren(el('p', { class: 'error-state', role: 'alert', text: 'This page could not be loaded. Please refresh.' })); };
}
export const yesNoOptions = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];
