import test from 'node:test'; import assert from 'node:assert/strict';
import * as r from '../../js/student/registrationLogic.js';

const now = new Date('2026-10-05T12:00:00Z');
const sem = (o, c) => ({ registration_opens_at: o, registration_closes_at: c });
const policy = { min: 6, max: 12, approval: true };
const open = { open: true, reason: '' };
const base = { total: 9, count: 3, policy, win: open, editable: true };

test('windowState: unconfigured, not yet open, open, closed', () => {
  assert.equal(r.windowState(sem(null, null), now).open, false); assert.match(r.windowState(sem(null, null), now).reason, /not been configured/);
  assert.match(r.windowState(sem('2026-10-06T00:00:00Z', '2026-10-20T00:00:00Z'), now).reason, /not opened/);
  assert.equal(r.windowState(sem('2026-10-01T00:00:00Z', '2026-10-20T00:00:00Z'), now).open, true);
  assert.match(r.windowState(sem('2026-09-01T00:00:00Z', '2026-10-01T00:00:00Z'), now).reason, /closed/);
  assert.equal(r.windowState(null, now).open, false);
});
test('totalCredits sums only selected courses, supporting half credits', () => {
  const courses = [{ course_id: 'a', credit_units: '3' }, { course_id: 'b', credit_units: 2.5 }, { course_id: 'c', credit_units: 4 }];
  assert.equal(r.totalCredits(new Set(['a', 'b']), courses), 5.5); assert.equal(r.totalCredits(new Set(), courses), 0); assert.equal(r.totalCredits(new Set(['zzz']), courses), 0);
});
test('submitCheck enforces each rule in priority order', () => {
  assert.equal(r.submitCheck(base).ok, true);
  assert.match(r.submitCheck({ ...base, editable: false }).reason, /no longer/);
  assert.match(r.submitCheck({ ...base, win: { open: false, reason: 'The registration period has closed.' } }).reason, /closed/);
  assert.match(r.submitCheck({ ...base, policy: { min: null, max: 12, approval: true } }).reason, /not configured/);
  assert.match(r.submitCheck({ ...base, policy: { min: 6, max: 12, approval: null } }).reason, /not configured/);
  assert.match(r.submitCheck({ ...base, count: 0, total: 0 }).reason, /at least one/);
  assert.match(r.submitCheck({ ...base, total: 13 }).reason, /exceed the maximum of 12/);
  assert.match(r.submitCheck({ ...base, total: 4 }).reason, /at least 6/);
  assert.equal(r.submitCheck({ ...base, total: 12 }).ok, true); assert.equal(r.submitCheck({ ...base, total: 6 }).ok, true);
});
test('status helpers', () => {
  assert.equal(r.isEditable(null), true); assert.equal(r.isEditable('draft'), true); assert.equal(r.isEditable('rejected'), true);
  for (const s of ['submitted', 'pending_approval', 'approved', 'closed']) assert.equal(r.isEditable(s), false, s);
  assert.equal(r.statusLabel('pending_approval'), 'Pending approval'); assert.equal(r.statusLabel(null), 'Not started');
  assert.equal(r.statusClass('approved'), 'badge-ok'); assert.equal(r.statusClass('rejected'), 'badge-bad');
});
