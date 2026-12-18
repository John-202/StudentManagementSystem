// Pure access-control helpers (no DOM, no network) so they can be unit-tested.
// UX ONLY: hiding a link never protects data. Row Level Security does.
import { AREA_ROLES, ROLE_HOME, ROLE_PRECEDENCE } from '../config/constants.js';

export const roleCodes = (ctx) => (ctx?.roles ?? []).map((r) => r.code);
export const primaryRole = (ctx) => ROLE_PRECEDENCE.find((r) => roleCodes(ctx).includes(r)) ?? null;
export const homePath = (ctx) => { const r = primaryRole(ctx); return r ? ROLE_HOME[r] : null; };
export const areaOf = (pathname) => pathname.match(/\/(admin|hod|lecturer|student|finance)\/[^/]*$/)?.[1] ?? null;
export const canAccessArea = (ctx, area) => !area || AREA_ROLES[area].some((r) => roleCodes(ctx).includes(r));
export const roleForArea = (ctx, area) => ROLE_PRECEDENCE.find((r) => AREA_ROLES[area]?.includes(r) && roleCodes(ctx).includes(r)) ?? null;

/** Mirrors SQL has_permission(): global needs an unscoped permission grant; department needs a matching department. */
export function can(ctx, code, department = null) {
  return (ctx?.permissions ?? []).some((p) => p.code === code && (
    (p.scope === 'global' && p.department_id == null) ||
    (p.scope === 'department' && department != null && p.department_id === department) ||
    p.scope === 'own'));
}
export function canFinance(ctx, code, financeUnit = null) {
  return (ctx?.permissions ?? []).some((p) => p.code === code && (
    p.scope === 'global' || (p.scope === 'department' && financeUnit != null && p.finance_unit_id === financeUnit)
  ));
}
export const departmentIds = (ctx, roleCode) => (ctx?.roles ?? []).filter((r) => r.code === roleCode && r.department_id).map((r) => r.department_id);

/** Only same-app relative targets are allowed after login (prevents open redirects). */
export function safeNext(next, appRoot) {
  if (!next) return null;
  try {
    const u = new URL(next, appRoot);
    if (u.origin !== appRoot.origin || !u.pathname.startsWith(appRoot.pathname)) return null;
    if (/\/(login|forgot-password|reset-password|unauthorized|session-expired)\.html$/.test(u.pathname)) return null;
    return u.pathname + u.search + u.hash;
  } catch { return null; }
}
