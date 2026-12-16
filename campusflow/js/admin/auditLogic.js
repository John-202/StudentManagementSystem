// Pure helpers for the audit viewer.
const NOISE = new Set(['updated_at']);
export const clip = (v, n = 200) => { const s = v == null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v); return s.length > n ? `${s.slice(0, n)}…` : s; };
export const shortId = (id) => (id == null ? '—' : String(id).length > 13 ? `${String(id).slice(0, 8)}…` : String(id));
/** Changed fields for one audit entry: insert => new values, delete => old values, update => only fields whose value changed. */
export function diffMetadata(entry) {
  const o = entry.metadata?.old ?? null, n = entry.metadata?.new ?? null;
  if (entry.action === 'insert') return Object.entries(n ?? {}).filter(([k]) => !NOISE.has(k)).map(([field, after]) => ({ field, before: null, after }));
  if (entry.action === 'delete') return Object.entries(o ?? {}).filter(([k]) => !NOISE.has(k)).map(([field, before]) => ({ field, before, after: null }));
  const keys = new Set([...Object.keys(o ?? {}), ...Object.keys(n ?? {})]);
  return [...keys].filter((k) => !NOISE.has(k) && JSON.stringify(o?.[k]) !== JSON.stringify(n?.[k])).map((field) => ({ field, before: o?.[field] ?? null, after: n?.[field] ?? null }));
}
export const ACTIONS = ['insert', 'update', 'delete'];
export const actionClass = (a) => (a === 'insert' ? 'badge-ok' : a === 'delete' ? 'badge-bad' : 'badge-gold');
