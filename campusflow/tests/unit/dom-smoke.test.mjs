// Executes real page modules under jsdom (no browser needed). Not a substitute for cross-browser/E2E tests.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';

const html = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
function boot(file) {
  const dom = new JSDOM(html(file), { url: 'https://campus.example/app/login.html' });
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'location']) Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
  return dom;
}

test('login page without Supabase config shows the banner and disables the form (no fake login)', async () => {
  const dom = boot('login.html');
  await import('../../js/pages/login.js?smoke1');
  const d = dom.window.document;
  assert.equal(d.getElementById('config-banner').classList.contains('hidden'), false);
  assert.equal(d.getElementById('submit-btn').disabled, true);
  assert.equal(d.getElementById('email').disabled, true);
});

test('login markup: labelled inputs, required indicators, error regions, CSP present', () => {
  const d = new JSDOM(html('login.html')).window.document;
  for (const id of ['email', 'password']) {
    assert.ok(d.querySelector(`label[for="${id}"]`), `label for ${id}`);
    assert.ok(d.getElementById(`${id}-error`), `error region for ${id}`);
  }
  assert.ok(d.querySelector('meta[http-equiv="Content-Security-Policy"]'));
  assert.equal(d.querySelectorAll('[onclick],[onsubmit],[onload]').length, 0, 'no inline handlers');
  assert.equal(d.querySelectorAll('script:not([src])').length, 0, 'no inline scripts');
});

test('every page loads vendored scripts with SRI and no external origins', () => {
  for (const f of ['login.html', 'forgot-password.html', 'reset-password.html', 'student/dashboard.html', 'admin/dashboard.html', 'hod/dashboard.html', 'lecturer/dashboard.html']) {
    const d = new JSDOM(html(f)).window.document;
    for (const s of d.querySelectorAll('script[src]')) {
      assert.doesNotMatch(s.getAttribute('src'), /^https?:|^\/\//, `${f}: external script`);
      if (s.getAttribute('src').includes('vendor/')) assert.match(s.getAttribute('integrity') ?? '', /^sha384-/, `${f}: SRI`);
    }
  }
});

test('shell renders role navigation; unbuilt modules are disabled, never dead links', async () => {
  const dom = new JSDOM('<div id="app"></div>', { url: 'https://campus.example/app/student/dashboard.html' });
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'location']) Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
  const { mountShell } = await import('../../js/components/shell.js');
  const main = mountShell({ ctx: { first_name: 'Ada', last_name: 'Lovelace', email: 'a@u.test' }, role: 'hod', title: 'Dashboard', crumbs: ['Head of Department', 'Dashboard'] });
  const d = dom.window.document;
  assert.equal(main.id, 'main');
  const links = [...d.querySelectorAll('.nav a')];
  assert.ok(links.length >= 4, 'built modules are enabled links'); assert.ok(links.every((a) => a.getAttribute('href').includes('/hod/')));
  assert.equal(links.filter((a) => a.getAttribute('aria-current') === 'page').length, 1);
  assert.ok(d.querySelectorAll('.nav .nav-disabled[aria-disabled="true"]').length >= 1, 'unbuilt modules (e.g. HOD academic performance) stay disabled');
  assert.equal(d.querySelector('.avatar').textContent, 'AL');
  assert.ok(d.querySelector('.topbar [aria-label="Notifications"]'));
});

test('el() never interprets untrusted text as HTML', async () => {
  const dom = new JSDOM('<div id="x"></div>');
  Object.defineProperty(globalThis, 'document', { value: dom.window.document, configurable: true, writable: true });
  const { el } = await import('../../js/utils/dom.js');
  const evil = '<img src=x onerror=alert(1)><script>alert(2)</script>';
  const n = el('div', { text: evil }, el('span', {}, evil));
  assert.equal(n.querySelectorAll('img,script').length, 0);
  assert.equal(n.textContent.includes('<img'), true);
});
