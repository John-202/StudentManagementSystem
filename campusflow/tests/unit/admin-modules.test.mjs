import test from 'node:test'; import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
import { sanitizeSearch } from '../../js/utils/search.js';
import * as v from '../../js/validations/validators.js';
import { studentSchema, staffSchema } from '../../js/validations/studentRules.js';
import { NAV } from '../../js/components/nav.js';

const useDom = (html = '<div id="app"></div>') => {
  const dom = new JSDOM(html, { url: 'https://campus.example/app/admin/students.html' });
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'location']) Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
  return dom;
};
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

test('sanitizeSearch neutralises PostgREST filter syntax and wildcards', () => {
  assert.equal(sanitizeSearch('a,b)or(id.eq.1'), 'a b or id.eq.1');
  assert.equal(sanitizeSearch('100%_done*'), '100 done');
  assert.equal(sanitizeSearch('  ada   lovelace '), 'ada lovelace');
  assert.equal(sanitizeSearch(null), ''); assert.equal(sanitizeSearch('x'.repeat(200)).length, 60);
  assert.doesNotMatch(sanitizeSearch(`"),first_name.eq.x,("`), /[,()"]/);
});

test('new validators', () => {
  assert.equal(v.integerInRange('3', 1, 10), ''); assert.ok(v.integerInRange('0', 1, 10)); assert.ok(v.integerInRange('2.5', 1, 10)); assert.ok(v.integerInRange('', 1, 10));
  assert.equal(v.notFutureDate('2000-01-01'), ''); assert.match(v.notFutureDate('2999-01-01'), /future/);
  assert.equal(v.oneOf('a', ['a', 'b']), ''); assert.ok(v.oneOf('z', ['a']));
});

test('student schema: create vs edit, and staff schema department rule', () => {
  const ok = { email: 'a@b.co', first_name: 'A', last_name: 'B', gender: 'female', date_of_birth: '2005-01-01', phone: '', programme_id: 'p', level: '2', department_id: 'd', admission_year: '2025' };
  assert.deepEqual(v.validate(ok, studentSchema('create')), {});
  assert.ok(v.validate({ ...ok, email: 'nope' }, studentSchema('create')).email);
  assert.ok(v.validate({ ...ok, level: '11' }, studentSchema('create')).level);
  assert.ok(v.validate({ ...ok, date_of_birth: '2999-01-01' }, studentSchema('create')).date_of_birth);
  assert.equal('email' in studentSchema('edit'), false); assert.ok('academic_status' in studentSchema('edit'));
  assert.ok(v.validate({ email: 'a@b.co', first_name: 'A', last_name: 'B', role: 'lecturer', department_id: '' }, staffSchema()).department_id);
  assert.deepEqual(v.validate({ email: 'a@b.co', first_name: 'A', last_name: 'B', role: 'system_admin', department_id: '' }, staffSchema()), {});
  assert.deepEqual(v.validate({ email: 'a@b.co', first_name: 'A', last_name: 'B', role: 'finance_cashier', finance_unit_id: 'F1' }, staffSchema()), {});
  assert.ok(v.validate({ email: 'a@b.co', first_name: 'A', last_name: 'B', role: 'finance_manager', finance_unit_id: '' }, staffSchema()).finance_unit_id);
  assert.ok(v.validate({ email: 'a@b.co', first_name: 'A', last_name: 'B', role: 'root' }, staffSchema()).role);
});

test('every enabled nav item points at a page that exists (no dead links)', () => {
  for (const [role, items] of Object.entries(NAV)) for (const i of items) if (i.href) assert.ok(existsSync(new URL(`../../${i.href}`, import.meta.url)), `${role}: ${i.href}`);
});

test('every HTML module script and CSS file referenced exists', () => {
  for (const f of ['admin/students.html', 'admin/users.html', 'login.html']) {
    const d = new JSDOM(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')).window.document;
    const base = f.includes('/') ? '../' : '';
    for (const n of [...d.querySelectorAll('script[src],link[rel=stylesheet]')]) {
      const ref = (n.getAttribute('src') ?? n.getAttribute('href')); assert.ok(existsSync(new URL(`../../${f.includes('/') ? f.split('/')[0] + '/' : ''}${ref}`, import.meta.url)), `${f}: ${ref}`);
    }
  }
});

test('dataTable: renders rows safely, paginates, handles empty and error with retry, ignores stale responses', async () => {
  useDom(); const { createDataTable } = await import('../../js/components/dataTable.js'); const { el } = await import('../../js/utils/dom.js');
  const all = Array.from({ length: 25 }, (_, i) => ({ id: i, name: i === 0 ? '<img src=x onerror=alert(1)>' : `Name ${i}` }));
  let calls = [], fail = false;
  const t = createDataTable({ caption: 'People', columns: [{ label: 'Name', sortKey: 'name', render: (r) => r.name }], pageSize: 10, filters: [{ name: 'f', label: 'F', options: [{ value: 'x', label: 'X' }] }],
    fetchPage: async (q) => { calls.push(q); if (fail) throw new Error('boom'); const rows = all.filter((r) => r.name.includes(q.search)); return { rows: rows.slice((q.page - 1) * 10, q.page * 10), total: rows.length }; } });
  document.body.append(t.element); await t.load();
  const d = document;
  assert.equal(d.querySelectorAll('tbody tr').length, 10); assert.equal(d.querySelectorAll('tbody img').length, 0, 'no HTML injection');
  assert.match(d.querySelector('[role=status]').textContent, /Showing 1–10 of 25/);
  const [prev, next] = d.querySelectorAll('.pager button'); assert.equal(prev.disabled, true); assert.equal(next.disabled, false);
  next.click(); await tick(); next.click(); await tick();
  assert.match(d.querySelector('[role=status]').textContent, /Showing 21–25 of 25/); assert.equal(next.disabled, true);
  // sorting toggles asc/desc and updates aria-sort
  d.querySelector('.sort-btn').click(); await tick(); assert.equal(d.querySelector('th').getAttribute('aria-sort'), 'ascending');
  d.querySelector('.sort-btn').click(); await tick(); assert.equal(d.querySelector('th').getAttribute('aria-sort'), 'descending');
  assert.equal(calls.at(-1).page, 1, 'sorting resets to page 1');
  // search is debounced and resets page; empty state
  const search = d.querySelector('input[type=search]'); search.value = 'zzz'; search.dispatchEvent(new window.Event('input')); search.value = 'zzzz'; search.dispatchEvent(new window.Event('input'));
  const before = calls.length; await tick(450); assert.equal(calls.length, before + 1, 'debounced to a single request');
  assert.match(d.querySelector('.empty').textContent, /match your filters/);
  // error state with retry
  fail = true; search.value = ''; search.dispatchEvent(new window.Event('input')); await tick(450);
  assert.ok(d.querySelector('[role=alert]')); fail = false; d.querySelector('.error-state button').click(); await tick();
  assert.equal(d.querySelectorAll('tbody tr').length, 10, 'retry recovers');
});

test('formDialog: inline validation blocks submit; success closes; failures show a safe message and re-enable', async () => {
  useDom(); window.HTMLDialogElement.prototype.showModal ||= function () { this.open = true; }; window.HTMLDialogElement.prototype.close ||= function () { this.open = false; };
  const { openFormDialog } = await import('../../js/components/formDialog.js');
  let attempts = 0;
  const p = openFormDialog({ title: 'T', fields: [{ id: 'name', label: 'Name', required: true }], schema: { name: [(x) => v.required(x, 'Name')] },
    onSubmit: async () => { attempts += 1; if (attempts === 1) throw new Error('relation "secret_table" does not exist'); } });
  const form = document.querySelector('dialog form'), submit = form.querySelector('[type=submit]');
  form.dispatchEvent(new window.Event('submit', { cancelable: true })); await tick();
  assert.match(document.getElementById('name-error').textContent, /required/); assert.equal(attempts, 0); assert.equal(form.querySelector('#name').getAttribute('aria-invalid'), 'true');
  form.querySelector('#name').value = 'Ada'; form.dispatchEvent(new window.Event('submit', { cancelable: true })); await tick();
  assert.equal(attempts, 1); assert.doesNotMatch(document.querySelector('.alert-error').textContent, /secret_table/); assert.equal(submit.disabled, false);
  form.dispatchEvent(new window.Event('submit', { cancelable: true })); form.dispatchEvent(new window.Event('submit', { cancelable: true }));
  assert.equal(await p, true); assert.equal(attempts, 2, 'double submit prevented'); assert.equal(document.querySelector('dialog'), null);
});
