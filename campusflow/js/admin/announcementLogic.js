// Pure helpers for announcement screens.
export const LEVELS = Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: `Level ${i + 1}` }));
export function audienceLabel(a) {
  const parts = [a.departments?.name ?? 'All departments'];
  if (a.programmes?.name) parts.push(a.programmes.name);
  parts.push(a.level ? `Level ${a.level}` : 'All levels');
  return parts.join(' · ');
}
/** Which actions make sense for a status (permission is checked separately, and again by the server). */
export const statusActions = (status) => ({ edit: status === 'draft' || status === 'scheduled', publish: status === 'draft' || status === 'scheduled', archive: status !== 'archived' });
export const statusBadge = (s) => ({ draft: 'badge-muted', scheduled: 'badge-gold', published: 'badge-ok', archived: 'badge-muted' }[s] ?? 'badge-muted');
