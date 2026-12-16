import { register } from 'node:module'; register('./helpers/hooks.mjs', import.meta.url);
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
import { diffMetadata, clip, shortId } from '../../js/admin/auditLogic.js';
import { sniffImageType, validateAvatarFile, AVATAR_MAX_BYTES } from '../../js/utils/files.js';
const { fake } = await import('./helpers/fake-supabase.mjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 2000) { const end = Date.now() + ms; for (;;) { const r = fn(); if (r) return r; if (Date.now() > end) throw new Error('waitFor timed out'); await sleep(10); } }
function boot(path) {
  const dom = new JSDOM(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'), { url: `https://campus.example/${path}`, pretendToBeVisual: true });
  const proto = dom.window.HTMLDialogElement.prototype; proto.showModal = function () { this.setAttribute('open', ''); }; proto.close = function () { this.removeAttribute('open'); };
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'location']) Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
  return dom.window.document;
}
const btn = (d, t) => [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === t);
const submitForm = (form) => form.dispatchEvent(new window.Event('submit', { cancelable: true }));
let n = 0; const load = (m) => import(`../../js/${m}.js?run${++n}`);
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];

test('diffMetadata: insert/delete show all fields, update shows only changes, noise ignored', () => {
  assert.deepEqual(diffMetadata({ action: 'insert', metadata: { old: null, new: { id: 1, name: 'A', updated_at: 'x' } } }), [{ field: 'id', before: null, after: 1 }, { field: 'name', before: null, after: 'A' }]);
  assert.deepEqual(diffMetadata({ action: 'delete', metadata: { old: { id: 1 }, new: null } }), [{ field: 'id', before: 1, after: null }]);
  assert.deepEqual(diffMetadata({ action: 'update', metadata: { old: { a: 1, b: 2, updated_at: 'x' }, new: { a: 1, b: 3, updated_at: 'y' } } }), [{ field: 'b', before: 2, after: 3 }]);
  assert.deepEqual(diffMetadata({ action: 'update', metadata: {} }), []);
  assert.equal(clip('x'.repeat(300)).length, 201); assert.equal(clip(null), '—'); assert.equal(clip({ a: 1 }), '{"a":1}'); assert.equal(shortId('12345678-aaaa-bbbb-cccc-1234567890ab'), '12345678…'); assert.equal(shortId('42'), '42');
});
test('sniffImageType trusts bytes, not names or declared types', () => {
  assert.equal(sniffImageType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])).ext, 'jpg'); assert.equal(sniffImageType(Uint8Array.from(PNG)).ext, 'png');
  assert.equal(sniffImageType(new TextEncoder().encode('RIFF\0\0\0\0WEBP')).ext, 'webp'); assert.equal(sniffImageType(new TextEncoder().encode('RIFF\0\0\0\0WAVE')), null);
  assert.equal(sniffImageType(new TextEncoder().encode('<svg onload=alert(1)>')), null); assert.equal(sniffImageType(new TextEncoder().encode('GIF89a......')), null); assert.equal(sniffImageType(new Uint8Array(2)), null);
});
test('validateAvatarFile: empty, oversize, wrong type, valid', async () => {
  assert.match((await validateAvatarFile(null)).error, /Choose/); assert.match((await validateAvatarFile(new Blob([]))).error, /empty/);
  assert.match((await validateAvatarFile(new Blob([new Uint8Array(AVATAR_MAX_BYTES + 1)]))).error, /2 MB/); assert.match((await validateAvatarFile(new Blob(['<script>alert(1)</script>'], { type: 'image/png' }))).error, /Only JPEG/);
  const ok = await validateAvatarFile(new Blob([Uint8Array.from(PNG)], { type: 'text/plain' })); assert.deepEqual([ok.ok, ok.ext, ok.mime], [true, 'png', 'image/png']);
});

const base = { user_id: 'u1', email: 'x@u.test', first_name: 'Ada', last_name: 'Lovelace', status: 'active', avatar_path: null };
const ctxAdmin = (...codes) => ({ ...base, roles: [{ code: 'system_admin', department_id: null }], permissions: codes.map((code) => ({ code, scope: 'global', department_id: null })) });
const auditRows = (total) => ({ data: [
  { id: 2, created_at: '2026-10-02T09:00:00Z', actor_id: 'a', actor_name: 'Hal Head', action: 'update', entity_table: 'results', entity_id: '12345678-aaaa-bbbb-cccc-1234567890ab', reason: 'Recheck of script 14', metadata: { old: { grade: 'A', total_score: 80, updated_at: 'x' }, new: { grade: '<img src=x onerror=alert(1)>', total_score: 50, updated_at: 'y' } }, total },
  { id: 1, created_at: '2026-10-01T09:00:00Z', actor_id: null, actor_name: 'System', action: 'insert', entity_table: 'courses', entity_id: '7', reason: null, metadata: { old: null, new: { code: 'CSC101' } }, total }] });

test('Audit viewer: server-side filters/paging with exact RPC args; details render values as text; date range validated', async () => {
  fake.reset(); const d = boot('admin/audit-logs.html'); fake.rpc('get_my_context', () => ({ data: ctxAdmin('audit.view') }));
  fake.rpc('audit_entity_tables', () => ({ data: [{ entity_table: 'results' }, { entity_table: 'students' }] })); fake.rpc('list_audit_logs', () => auditRows(45));
  await load('admin/audit-logs'); await waitFor(() => d.querySelector('button[aria-label="View details of update on results"]'));
  const last = () => fake.rpcCalls.filter((c) => c.name === 'list_audit_logs').at(-1).args;
  assert.deepEqual(last(), { p_search: null, p_action: null, p_table: null, p_from: null, p_to: null, p_limit: 20, p_offset: 0 }); assert.match(d.querySelector('[role=status]').textContent, /Showing 1–20 of 45/);
  assert.match(d.body.textContent, /System/);
  btn(d, 'Next').click(); await waitFor(() => last().p_offset === 20);
  const tsel = [...d.querySelectorAll('select')].find((s) => s.id.endsWith('-table')); tsel.value = 'results'; tsel.dispatchEvent(new window.Event('change')); await waitFor(() => last().p_table === 'results'); assert.equal(last().p_offset, 0, 'filter change resets to page 1');
  d.querySelector('#a-from').value = '2026-10-10T10:00'; d.querySelector('#a-to').value = '2026-10-01T10:00'; btn(d, 'Apply dates').click(); await sleep(20); const calls = fake.rpcCalls.length;
  assert.match(d.querySelector('.alert-error').textContent, /"from" time must not be after/); assert.equal(fake.rpcCalls.length, calls, 'no request for an invalid range');
  d.querySelector('#a-from').value = '2026-10-01T10:00'; d.querySelector('#a-to').value = '2026-10-10T10:00'; btn(d, 'Apply dates').click(); await waitFor(() => last().p_from && last().p_to);
  assert.equal(last().p_from, new Date('2026-10-01T10:00').toISOString());
  await waitFor(() => d.querySelector('button[aria-label="View details of update on results"]')); d.querySelector('button[aria-label="View details of update on results"]').click(); await waitFor(() => d.querySelector('dialog'));
  const dlg = d.querySelector('dialog'); assert.match(dlg.textContent, /Reason: Recheck of script 14/); assert.equal(dlg.querySelectorAll('img').length, 0, 'values are text, not HTML');
  assert.match(dlg.textContent, /<img src=x onerror/); assert.equal(dlg.querySelectorAll('tbody tr').length, 2, 'grade and total_score changed; updated_at ignored');
});
test('Audit viewer: users without audit.view get a permission message and no query', async () => {
  fake.reset(); const d = boot('admin/audit-logs.html'); fake.rpc('get_my_context', () => ({ data: ctxAdmin('users.manage') }));
  await load('admin/audit-logs'); await waitFor(() => d.querySelector('[role=alert]'));
  assert.match(d.querySelector('main').textContent, /do not have permission/); assert.equal(fake.rpcCalls.filter((c) => c.name === 'list_audit_logs').length, 0);
});

const ctxStudent = { ...base, student_id: 'ST1', roles: [{ code: 'student', department_id: null }], permissions: [] };
function accountFixtures() {
  fake.reset(); fake.rpc('get_my_context', () => ({ data: ctxStudent })); fake.rpc('update_own_profile', () => ({ data: null })); fake.rpc('set_my_avatar', () => ({ data: null }));
  fake.table('students', () => ({ data: { student_number: 'CF202600001', first_name: 'Ada', middle_name: null, last_name: 'Lovelace', gender: 'female', date_of_birth: '2005-12-10', phone: '+232 76 111222', address: 'Freetown', level: 2, academic_status: 'active', admission_year: 2025, departments: { name: 'Computer Science' }, programmes: { name: 'BSc CS' } } }));
}
const setFile = (d, blob) => Object.defineProperty(d.getElementById('avatar-file'), 'files', { value: [blob], configurable: true });

test('Account page (student): details, contact update, avatar rules (type/size/sniffing), upload path and cleanup', async () => {
  accountFixtures(); const d = boot('student/profile.html'); await load('pages/account');
  await waitFor(() => d.body.textContent.includes('CF202600001')); assert.match(d.body.textContent, /Computer Science/); assert.equal(d.querySelector('#phone').value, '+232 76 111222');
  d.querySelector('#phone').value = 'abc'; submitForm(d.querySelector('#phone').closest('form')); await sleep(20); assert.match(d.getElementById('phone-error').textContent, /valid phone/);
  assert.equal(fake.rpcCalls.filter((c) => c.name === 'update_own_profile').length, 0);
  d.querySelector('#phone').value = '+232 77 333444'; d.querySelector('#address').value = '12 Hill St'; submitForm(d.querySelector('#phone').closest('form'));
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'update_own_profile')); assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'update_own_profile').args, { p_phone: '+232 77 333444', p_address: '12 Hill St' });
  setFile(d, new Blob(['<svg onload=alert(1)>'], { type: 'image/png' })); btn(d, 'Upload picture').click(); await waitFor(() => d.querySelector('.alert-error')); assert.match(d.querySelector('.alert-error').textContent, /Only JPEG/);
  setFile(d, new Blob([Uint8Array.from(PNG), new Uint8Array(AVATAR_MAX_BYTES)])); btn(d, 'Upload picture').click(); await waitFor(() => /2 MB/.test(d.querySelector('.alert-error')?.textContent ?? ''));
  assert.equal(fake.storage.uploads.length, 0, 'rejected files never reach Storage');
  setFile(d, new Blob([Uint8Array.from(PNG)], { type: 'application/octet-stream' })); btn(d, 'Upload picture').click(); await waitFor(() => fake.storage.uploads.length === 1);
  assert.equal(fake.storage.uploads[0].path, 'u1/avatar.png'); assert.equal(fake.storage.uploads[0].opts.contentType, 'image/png'); assert.equal(fake.storage.uploads[0].opts.upsert, true);
  await waitFor(() => fake.rpcCalls.find((c) => c.name === 'set_my_avatar')); assert.deepEqual(fake.rpcCalls.find((c) => c.name === 'set_my_avatar').args, { p_path: 'u1/avatar.png' });
  await waitFor(() => fake.storage.removed.length === 2); assert.deepEqual(fake.storage.removed.sort(), ['u1/avatar.jpg', 'u1/avatar.webp'], 'stale files with other extensions are removed');
  await waitFor(() => d.querySelector('.avatar-lg img')); assert.match(d.querySelector('.avatar-lg img').src, /signed\/u1\/avatar\.png/);
});
test('Account page: password change verifies the current password first and applies the policy', async () => {
  accountFixtures(); const d = boot('student/profile.html'); await load('pages/account'); await waitFor(() => d.querySelector('#current'));
  const form = d.querySelector('#current').closest('form'); const fill = (c, nw, cf) => { d.querySelector('#current').value = c; d.querySelector('#newpw').value = nw; d.querySelector('#confirm').value = cf; submitForm(form); };
  fill('', 'short', 'x'); await sleep(20); assert.match(d.getElementById('current-error').textContent, /required/); assert.match(d.getElementById('newpw-error').textContent, /at least 10/); assert.match(d.getElementById('confirm-error').textContent, /do not match/);
  fill('OldPassw0rd!', 'OldPassw0rd!', 'OldPassw0rd!'); await sleep(20); assert.match(d.getElementById('newpw-error').textContent, /not used before/);
  fake.auth.signInError = { message: 'Invalid login credentials' }; fill('WrongPassw0rd!', 'NewPassw0rd!x', 'NewPassw0rd!x'); await waitFor(() => d.querySelector('.alert-error'));
  assert.match(d.querySelector('.alert-error').textContent, /current password is incorrect/); assert.equal(fake.auth.updates.length, 0, 'password is not changed when verification fails');
  fake.auth.signInError = null; fill('OldPassw0rd!', 'NewPassw0rd!x', 'NewPassw0rd!x'); await waitFor(() => fake.auth.updates.length === 1); assert.deepEqual(fake.auth.updates[0], { password: 'NewPassw0rd!x' });
  await waitFor(() => d.querySelector('#current').value === ''); assert.equal(d.querySelector('#newpw').value, '', 'fields are cleared after success');
});
test('Account page (non-student): no academic or contact sections, password and picture remain', async () => {
  fake.reset(); fake.rpc('get_my_context', () => ({ data: { ...base, roles: [{ code: 'lecturer', department_id: null }], lecturer_id: 'L1', permissions: [] } }));
  const d = boot('lecturer/account.html'); await load('pages/account'); await waitFor(() => d.querySelector('#current'));
  assert.equal(d.querySelector('#phone'), null); assert.match(d.body.textContent, /Lecturer/); assert.ok(d.querySelector('#avatar-file'));
  assert.ok(d.querySelector('a[href$="/lecturer/account.html"]'), 'profile menu links to the account page');
});
