// Pure registration helpers (UI feedback only). The database RPCs enforce every rule again.
export const LOCKED_STATUSES = ['submitted', 'pending_approval', 'approved', 'closed'];
export const isEditable = (status) => !status || status === 'draft' || status === 'rejected';

export function windowState(sem, now = new Date()) {
  if (!sem?.registration_opens_at || !sem?.registration_closes_at) return { open: false, reason: 'The registration period has not been configured yet.' };
  const o = new Date(sem.registration_opens_at), c = new Date(sem.registration_closes_at);
  if (now < o) return { open: false, reason: 'Registration has not opened yet.' };
  if (now > c) return { open: false, reason: 'The registration period has closed.' };
  return { open: true, reason: '' };
}
export const totalCredits = (selectedIds, courses) => courses.filter((c) => selectedIds.has(c.course_id)).reduce((s, c) => s + Number(c.credit_units), 0);

/** policy: { min, max, approval } numbers/booleans or null when unconfigured. */
export function submitCheck({ total, count, policy, win, editable }) {
  if (!editable) return { ok: false, reason: 'This registration can no longer be changed.' };
  if (!win.open) return { ok: false, reason: win.reason };
  if (policy.min == null || policy.max == null || policy.approval == null) return { ok: false, reason: 'Registration policy is not configured yet. Contact your department.' };
  if (!count) return { ok: false, reason: 'Select at least one course.' };
  if (total > policy.max) return { ok: false, reason: `Selected credits (${total}) exceed the maximum of ${policy.max}.` };
  if (total < policy.min) return { ok: false, reason: `Select at least ${policy.min} credit units (currently ${total}).` };
  return { ok: true, reason: '' };
}
export const statusLabel = (s) => ({ draft: 'Draft', submitted: 'Submitted', pending_approval: 'Pending approval', approved: 'Approved', rejected: 'Rejected', closed: 'Closed' }[s] ?? 'Not started');
export const statusClass = (s) => (s === 'approved' ? 'badge-ok' : s === 'rejected' ? 'badge-bad' : s === 'pending_approval' || s === 'submitted' ? 'badge-gold' : 'badge-muted');
