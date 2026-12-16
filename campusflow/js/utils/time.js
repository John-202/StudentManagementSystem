// Pure time helpers for dashboards.
const MIN = 60000, HOUR = 3600000, DAY = 86400000;
export function relativeTime(iso, now = new Date()) {
  if (!iso) return ''; const t = new Date(iso).getTime(); if (Number.isNaN(t)) return '';
  const d = now.getTime() - t;
  if (d < 0) return 'upcoming'; if (d < MIN) return 'just now'; if (d < HOUR) return `${Math.floor(d / MIN)} min ago`; if (d < DAY) return `${Math.floor(d / HOUR)} h ago`;
  if (d < 7 * DAY) { const n = Math.floor(d / DAY); return n === 1 ? 'yesterday' : `${n} days ago`; }
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });
}
/** Whole calendar days from `now` until `iso` (negative = past), using local midnight boundaries. */
export function daysUntil(iso, now = new Date()) {
  const a = new Date(iso), b = new Date(now); if (Number.isNaN(a.getTime())) return NaN;
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  return Math.round((start(a) - start(b)) / DAY);
}
export function untilLabel(iso, now = new Date()) {
  const n = daysUntil(iso, now); if (Number.isNaN(n)) return '';
  if (n < 0) return `${-n} day${n === -1 ? '' : 's'} ago`; if (n === 0) return 'today'; if (n === 1) return 'tomorrow'; return `in ${n} days`;
}
export const greeting = (now = new Date()) => { const h = now.getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
