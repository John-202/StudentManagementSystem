import test from 'node:test'; import assert from 'node:assert/strict';
import * as s from '../../js/lecturer/scoreLogic.js';
import { csvCell, toCsv } from '../../js/utils/csv.js';
import { assignmentPicker } from '../../js/lecturer/assignmentPicker.js';
import { JSDOM } from 'jsdom';

const max = { ca: 40, exam: 60 };
test('parseScore: blank, number, negative, above max, garbage', () => {
  assert.deepEqual(s.parseScore('', 40, 'CA'), { value: null, error: '' }); assert.deepEqual(s.parseScore(' 35.5 ', 40, 'CA'), { value: 35.5, error: '' });
  assert.match(s.parseScore('-1', 40, 'CA').error, /negative/); assert.match(s.parseScore('41', 40, 'CA').error, /cannot exceed 40/); assert.match(s.parseScore('abc', 40, 'CA').error, /number/);
  assert.equal(s.parseScore('40', 40, 'CA').error, ''); assert.equal(s.parseScore('9999', null, 'CA').error, '', 'no maximum configured => no client-side ceiling');
});
test('rowTotal and canEdit', () => {
  assert.equal(s.rowTotal(null, null), null); assert.equal(s.rowTotal(30, null), 30); assert.equal(s.rowTotal(30, 50), 80);
  for (const st of [null, 'draft', 'rejected']) assert.equal(s.canEdit(st), true, String(st)); for (const st of ['submitted', 'approved', 'published']) assert.equal(s.canEdit(st), false, st);
});
test('buildPayload sends only editable rows that have input', () => {
  const rows = [{ itemId: 'a', status: null, ca: '30', exam: '' }, { itemId: 'b', status: 'published', ca: '10', exam: '20' }, { itemId: 'c', status: 'draft', ca: '', exam: '' }, { itemId: 'd', status: 'rejected', ca: ' 5 ', exam: '6' }];
  assert.deepEqual(s.buildPayload(rows), [{ registration_item_id: 'a', ca: '30', exam: '' }, { registration_item_id: 'd', ca: '5', exam: '6' }]);
});
test('submitReadiness covers every rule', () => {
  const ok = [{ itemId: 'a', label: 'A', status: 'draft', ca: '30', exam: '50' }];
  assert.equal(s.submitReadiness(ok, max).ok, true);
  assert.match(s.submitReadiness(ok, { ca: null, exam: 60 }).reason, /not configured/); assert.match(s.submitReadiness(ok, max, true).reason, /deadline/);
  assert.match(s.submitReadiness([], max).reason, /No enrolled/); assert.match(s.submitReadiness([{ ...ok[0], status: 'submitted' }], max).reason, /already submitted/);
  assert.match(s.submitReadiness([{ ...ok[0], exam: '' }], max).reason, /both CA and exam/); assert.match(s.submitReadiness([{ ...ok[0], ca: '41' }], max).reason, /Fix the scores for A/);
});
test('summarise counts statuses', () => {
  assert.deepEqual(s.summarise([{ status: null }, { status: 'draft' }, { status: 'submitted' }, { status: 'submitted' }, { status: 'published' }]), { total: 5, draft: 1, submitted: 2, approved: 0, rejected: 0, published: 1, notEntered: 1 });
});
test('CSV escapes quotes/commas/newlines and neutralises spreadsheet formulas', () => {
  assert.equal(csvCell('a,b'), '"a,b"'); assert.equal(csvCell('say "hi"'), '"say ""hi"""'); assert.equal(csvCell('x\ny'), '"x\ny"'); assert.equal(csvCell(null), '');
  for (const evil of ['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd']) assert.ok(csvCell(evil).replace(/^"/, '').startsWith("'"), evil);
  assert.equal(csvCell(-5), '-5', 'real numbers are not altered');
  assert.equal(toCsv(['A', 'B'], [[1, 'x,y'], ['=1', 2]]), "A,B\r\n1,\"x,y\"\r\n'=1,2");
});
test('assignmentPicker validates query params (no arbitrary values) and preselects a match', () => {
  const dom = new JSDOM('<body></body>'); Object.defineProperty(globalThis, 'document', { value: dom.window.document, configurable: true, writable: true });
  const U1 = '11111111-1111-1111-1111-111111111111', U2 = '22222222-2222-2222-2222-222222222222', U3 = '33333333-3333-3333-3333-333333333333';
  const a = [{ course_id: U1, semester_id: U3, courses: { code: 'B' }, semesters: { is_active: false } }, { course_id: U2, semester_id: U3, courses: { code: 'A' }, semesters: { is_active: true } }];
  let picked; const p = assignmentPicker(a, (x) => { picked = x; }, `?course=${U1}&semester=${U3}`);
  assert.equal(p.current().course_id, U1, 'preselected from query'); assert.equal(assignmentPicker(a, () => {}, '?course=<script>&semester=x').current().course_id, U2, 'invalid params fall back to the active semester');
  assert.equal(assignmentPicker(a, () => {}, `?course=${U3}&semester=${U3}`).current().course_id, U2, 'unknown pair falls back (cannot select someone else\'s course)');
});
