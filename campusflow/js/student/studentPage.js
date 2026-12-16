// Scaffold for student pages (guard -> shell -> student check).
import { guardPage } from '../guards/routeGuard.js';
import { mountShell } from '../components/shell.js';
import { el } from '../utils/dom.js';
import { logError } from '../utils/errors.js';

export async function mountStudentPage({ title, activeId }) {
  const ctx = await guardPage(); if (!ctx) return null;
  const main = mountShell({ ctx, role: 'student', title, crumbs: ['Student', title], activeId });
  if (!ctx.student_id) { main.append(el('div', { class: 'card empty', role: 'alert', text: 'No student record is linked to this account.' })); return null; }
  return { ctx, main };
}
export const failStudentPage = (scope) => (e) => { logError(scope, e); document.getElementById('app').replaceChildren(el('p', { class: 'error-state', role: 'alert', text: 'This page could not be loaded. Please refresh.' })); };
