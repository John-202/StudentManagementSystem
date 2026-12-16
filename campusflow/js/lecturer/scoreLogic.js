// Pure score-entry rules (UI feedback only; save_scores/submit_results enforce them again in the database).
export const EDITABLE = ['draft', 'rejected'];
export const canEdit = (status) => !status || EDITABLE.includes(status);

/** '' => null (not entered). Returns { value, error }. */
export function parseScore(raw, max, label) {
  const s = String(raw ?? '').trim();
  if (s === '') return { value: null, error: '' };
  const n = Number(s);
  if (!Number.isFinite(n)) return { value: null, error: `${label} must be a number.` };
  if (n < 0) return { value: n, error: `${label} cannot be negative.` };
  if (max != null && n > max) return { value: n, error: `${label} cannot exceed ${max}.` };
  return { value: n, error: '' };
}
export const rowTotal = (ca, exam) => (ca == null && exam == null ? null : (ca ?? 0) + (exam ?? 0));

/** rows: [{ itemId, status, ca, exam }] with raw string inputs. */
export function buildPayload(rows) {
  return rows.filter((r) => canEdit(r.status) && (String(r.ca).trim() !== '' || String(r.exam).trim() !== '')).map((r) => ({ registration_item_id: r.itemId, ca: String(r.ca).trim(), exam: String(r.exam).trim() }));
}
export function summarise(rows) {
  const c = { total: rows.length, draft: 0, submitted: 0, approved: 0, rejected: 0, published: 0, notEntered: 0 };
  for (const r of rows) { if (!r.status) c.notEntered += 1; else c[r.status] += 1; }
  return c;
}
export function submitReadiness(rows, max, deadlinePassed = false) {
  if (max.ca == null || max.exam == null) return { ok: false, reason: 'Maximum scores are not configured yet. Ask your administrator.' };
  if (deadlinePassed) return { ok: false, reason: 'The result submission deadline has passed.' };
  const editable = rows.filter((r) => canEdit(r.status));
  if (!rows.length) return { ok: false, reason: 'No enrolled students for this course.' };
  if (!editable.length) return { ok: false, reason: 'Results are already submitted.' };
  for (const r of rows) {
    const ca = parseScore(r.ca, max.ca, 'CA'), ex = parseScore(r.exam, max.exam, 'Exam');
    if (ca.error || ex.error) return { ok: false, reason: `Fix the scores for ${r.label}.` };
    if (ca.value == null || ex.value == null) return { ok: false, reason: 'Enter both CA and exam scores for every student.' };
  }
  return { ok: true, reason: '' };
}
