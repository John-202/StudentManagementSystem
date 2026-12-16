import test from 'node:test'; import assert from 'node:assert/strict';
import { friendlyError, AppError } from '../../js/utils/errors.js';

test('maps auth and network errors to safe messages', () => {
  assert.equal(friendlyError({ message: 'Invalid login credentials' }), 'Incorrect email or password.');
  assert.match(friendlyError(new TypeError('Failed to fetch')), /Network problem/);
  assert.match(friendlyError({ message: 'x', status: 429 }), /Too many attempts/);
  assert.match(friendlyError({ code: '42501', message: 'permission denied for table results' }), /do not have permission/);
});
test('business-rule errors pass through; AppError passes through', () => {
  assert.equal(friendlyError({ code: 'P0001', message: 'Credit limit exceeded (9 > 6)' }), 'Credit limit exceeded (9 > 6)');
  assert.equal(friendlyError(new AppError('Account suspended')), 'Account suspended');
});
test('never leaks internals', () => {
  const m = friendlyError({ message: 'relation "public.results" does not exist at character 15; SELECT * FROM results' });
  assert.doesNotMatch(m, /relation|SELECT|results/); assert.match(m, /Something went wrong/);
});
