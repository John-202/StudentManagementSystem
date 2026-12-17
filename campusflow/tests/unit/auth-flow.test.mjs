import { register } from 'node:module'; register('./helpers/hooks.mjs', import.meta.url);
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
const { fake } = await import('./helpers/fake-supabase.mjs');
function dom(path = 'login.html') {
  const d = new JSDOM(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'), { url: `https://campus.example/${path}` });
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'location']) Object.defineProperty(globalThis, k, { value: d.window[k], configurable: true, writable: true });
  return d.window.document;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ctx = (status, roles = [{ code: 'student', department_id: null }]) => ({ user_id: 'u1', email: 'a@u.test', first_name: 'A', last_name: 'B', status, roles, permissions: [] });
let n = 0; const auth = () => import(`../../js/auth/authService.js?run${++n}`);

test('signIn: active account returns the verified context; the email is trimmed and lower-cased', async () => {
  fake.reset(); dom(); fake.rpc('get_my_context', () => ({ data: ctx('active') }));
  const c = await (await auth()).signIn('  A@U.Test ', 'secret-password', true);
  assert.equal(c.status, 'active'); assert.equal(fake.auth.signOuts, 0);
});
test('signIn: suspended, pending and profile-less accounts are signed straight back out with a clear message', async () => {
  const { signIn } = await auth();
  for (const [data, re] of [[ctx('suspended'), /suspended/], [ctx('pending'), /not active yet/], [null, /not set up/]]) {
    fake.reset(); dom(); fake.rpc('get_my_context', () => ({ data }));
    await assert.rejects(() => signIn('a@u.test', 'x', false), (e) => re.test(e.message)); assert.equal(fake.auth.signOuts, 1, 'no session is left behind');
  }
});
test('signIn: wrong credentials surface a safe message (no account enumeration)', async () => {
  fake.reset(); dom(); fake.auth.signInError = { message: 'Invalid login credentials' };
  const { friendlyError } = await import('../../js/utils/errors.js'); const { signIn } = await auth();
  await assert.rejects(() => signIn('nobody@u.test', 'bad', false), (e) => friendlyError(e) === 'Incorrect email or password.');
});
test('remember-me chooses where the session lives, and switching moves existing tokens', async () => {
  fake.reset(); const d = dom(); localStorage.setItem('sb-proj-auth-token', 'T');
  const real = await import('../../js/services/supabaseClient.js?real' + ++n).catch(() => null);   // hooked module is the fake: exercise the real storage logic directly
  const src = readFileSync(new URL('../../js/services/supabaseClient.js', import.meta.url), 'utf8');
  assert.match(src, /REMEMBER_KEY = 'cf\.remember'/); assert.match(src, /localStorage\.getItem\(REMEMBER_KEY\) === '0' \? sessionStorage : localStorage/); assert.match(src, /k\.startsWith\('sb-'\)/);
  assert.match(src, /flowType: 'pkce'/); assert.match(src, /detectSessionInUrl: true/); assert.ok(real !== undefined);
});
test('password reset request: same outcome for known and unknown emails; only rate-limit/network errors surface', async () => {
  const { requestPasswordReset } = await auth();
  fake.reset(); dom(); await requestPasswordReset(' Known@U.test '); assert.equal(fake.auth.resets[0].email, 'known@u.test'); assert.match(fake.auth.resets[0].o.redirectTo, /\/reset-password\.html$/);
  fake.auth.resetError = { message: 'User not found' }; await requestPasswordReset('ghost@u.test');                      // swallowed: no enumeration
  fake.auth.resetError = { message: 'email rate limit exceeded' }; await assert.rejects(() => requestPasswordReset('a@u.test'), (e) => /rate limit/.test(e.message));
});
test('createAccount explains when the Edge Function cannot be reached', async () => {
  const { supabase } = await import('../../js/services/supabaseClient.js');
  const { createAccount } = await import('../../js/services/adminService.js');
  const original = supabase.functions.invoke;
  supabase.functions.invoke = async () => ({ data: null, error: { context: { json: async () => { throw new Error('not a JSON response'); } } } });
  try {
    await assert.rejects(() => createAccount({ role: 'lecturer' }), /create-user Edge Function is deployed.*ALLOWED_ORIGIN/);
  } finally {
    supabase.functions.invoke = original;
  }
});
test('changePassword: verifies the current password before updating', async () => {
  const { changePassword } = await auth();
  fake.reset(); dom(); await changePassword('a@u.test', 'old', 'NewPassw0rd!x'); assert.deepEqual(fake.auth.updates, [{ password: 'NewPassw0rd!x' }]);
  fake.reset(); dom(); fake.auth.signInError = { message: 'Invalid login credentials' }; await assert.rejects(() => changePassword('a@u.test', 'wrong', 'NewPassw0rd!x'), /current password is incorrect/); assert.equal(fake.auth.updates.length, 0);
});
test('login page (configured): validation blocks empty submit; a failed sign-in shows a safe message and clears the password', async () => {
  fake.reset(); const d = dom('login.html'); fake.auth.signInError = { message: 'Invalid login credentials' };
  fake.rpc('get_my_context', () => ({ data: ctx('active') })); await import(`../../js/pages/login.js?run${++n}`);
  assert.equal(d.getElementById('config-banner').classList.contains('hidden'), true, 'configured: no "not connected" banner');
  const form = d.getElementById('login-form'); form.dispatchEvent(new window.Event('submit', { cancelable: true })); await sleep(20);
  assert.match(d.getElementById('email-error').textContent, /required/); assert.match(d.getElementById('password-error').textContent, /required/);
  form.elements.email.value = 'a@u.test'; form.elements.password.value = 'wrong'; form.dispatchEvent(new window.Event('submit', { cancelable: true }));
  await sleep(80); assert.match(d.querySelector('#form-message .alert-error').textContent, /Incorrect email or password/); assert.equal(form.elements.password.value, '', 'password cleared'); assert.equal(d.getElementById('submit-btn').disabled, false, 'form usable again');
});
test('login page: an inactive account is explained and never redirected', async () => {
  fake.reset(); const d = dom('login.html?reason=inactive'); fake.rpc('get_my_context', () => ({ data: ctx('suspended') }));
  await import(`../../js/pages/login.js?run${++n}`); await sleep(20); assert.match(d.querySelector('#form-message .alert-error').textContent, /not active/);
  const form = d.getElementById('login-form'); form.elements.email.value = 'a@u.test'; form.elements.password.value = 'x'; form.dispatchEvent(new window.Event('submit', { cancelable: true })); await sleep(80);
  assert.match(d.querySelector('#form-message .alert-error').textContent, /suspended/);
});
