import test from 'node:test'; import assert from 'node:assert/strict';
import * as v from '../../js/validations/validators.js';

test('required', () => { assert.equal(v.required('x'), ''); assert.match(v.required('  ', 'Email'), /Email is required/); assert.ok(v.required(null)); });
test('email', () => { for (const ok of ['a@b.co', 'first.last@uni.edu.sl']) assert.equal(v.email(ok), ''); for (const bad of ['', 'a@b', 'a b@c.com', '@x.com', 'x@y']) assert.ok(v.email(bad), bad); });
test('password policy', () => {
  assert.ok(v.password('Short1')); assert.ok(v.password('alllowercase123')); assert.ok(v.password('NOLOWERCASE123'));
  assert.ok(v.password('NoDigitsHereAtAll')); assert.equal(v.password('Str0ngPassw0rd'), '');
});
test('phone', () => { assert.equal(v.phone(''), ''); assert.equal(v.phone('+232 76 123456'), ''); assert.ok(v.phone('abc')); assert.ok(v.phone('12')); });
test('scoreInRange', () => {
  assert.equal(v.scoreInRange('40', 40), ''); assert.equal(v.scoreInRange('0', 40), '');
  assert.match(v.scoreInRange('41', 40), /cannot exceed 40/); assert.match(v.scoreInRange('-1', 40), /negative/);
  assert.ok(v.scoreInRange('', 40)); assert.ok(v.scoreInRange('abc', 40));
});
test('positiveNumber & isoDate & matches', () => {
  assert.equal(v.positiveNumber('3'), ''); assert.ok(v.positiveNumber('0')); assert.ok(v.positiveNumber('-2'));
  assert.equal(v.isoDate('2026-12-02'), ''); assert.ok(v.isoDate('2026-13-45')); assert.ok(v.isoDate('12/02/2026'));
  assert.equal(v.matches('a', 'a'), ''); assert.ok(v.matches('a', 'b'));
});
test('validate returns first failing rule per field', () => {
  const errs = v.validate({ email: '', password: 'x' }, { email: [(x) => v.required(x, 'Email'), v.email], password: [v.password] });
  assert.match(errs.email, /required/); assert.ok(errs.password);
  assert.deepEqual(v.validate({ email: 'a@b.co' }, { email: [v.email] }), {});
});
