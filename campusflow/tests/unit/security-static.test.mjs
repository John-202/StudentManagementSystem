// Static security invariants. These fail the build if a future change weakens the browser or database security posture.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'; import { join, relative } from 'node:path'; import { fileURLToPath } from 'node:url'; import { JSDOM } from 'jsdom';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const walk = (dir, out = []) => { for (const f of readdirSync(dir)) { if (['node_modules', '.git', 'vendor'].includes(f)) continue; const p = join(dir, f); statSync(p).isDirectory() ? walk(p, out) : out.push(p); } return out; };
const all = walk(ROOT), rel = (p) => relative(ROOT, p).replaceAll('\\', '/');
const jsFiles = all.filter((p) => rel(p).startsWith('js/') && p.endsWith('.js')), htmlFiles = all.filter((p) => p.endsWith('.html'));
const read = (p) => readFileSync(p, 'utf8');

test('no dangerous DOM/JS sinks in application code', () => {
  const bad = [/\.innerHTML\b/, /\.outerHTML\b/, /insertAdjacentHTML/, /document\.write/, /\beval\s*\(/, /new\s+Function\s*\(/, /set(Timeout|Interval)\s*\(\s*['"`]/, /javascript:/i, /\bconsole\.log\(/];
  for (const f of jsFiles) for (const re of bad) assert.ok(!re.test(read(f)), `${rel(f)} matches ${re}`);
  assert.ok(jsFiles.length > 40);
});
test('browser storage is limited to namespaced, non-secret UI keys', () => {
  const allowed = new Set(['cf.remember', 'cf.sidebarCollapsed', 'cf.userLogout', 'cf.releaseDue']), seen = new Set();
  for (const f of jsFiles) for (const m of read(f).matchAll(/['"`](cf\.[A-Za-z.]+)['"`]/g)) seen.add(m[1]);
  for (const k of seen) assert.ok(allowed.has(k), `unexpected storage key ${k}`);
  for (const f of jsFiles) assert.doesNotMatch(read(f), /(local|session)Storage\.setItem\(\s*['"`](?!cf\.)/, `${rel(f)} writes a non-cf.* key`);
});
test('no secrets or service-role material outside the Edge Function', () => {
  const jwt = /eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/;
  for (const f of all) {
    const r = rel(f); if (/\.(png|jpg|ico|woff2?)$/.test(r) || r.startsWith('tests/')) continue;
    const t = read(f); assert.doesNotMatch(t, jwt, `${r} contains a JWT-like token`);
    if (!r.startsWith('supabase/') && !r.startsWith('documentation/') && !r.startsWith('scripts/') && !r.startsWith('database/') && r !== 'README.md' && r !== 'QUICKSTART.md' && r !== '.env.example') assert.doesNotMatch(t, /service_role|sb_secret_/i, `${r} mentions a service/secret key`);
  }
  const env = read(join(ROOT, 'js/config/env.js')).replace(/sb_publishable_[A-Za-z0-9_-]+/g, ''); assert.doesNotMatch(env, /eyJ|sb_/); assert.match(read(join(ROOT, '.gitignore')), /^\.env$/m);
});
test('every page ships one strict CSP meta, no inline script/style/handlers, no external resources, SRI on vendor scripts', () => {
  const required = ["default-src 'self'", "script-src 'self'", "style-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"];
  assert.ok(htmlFiles.length >= 40, `found ${htmlFiles.length} pages`);
  for (const f of htmlFiles) {
    const d = new JSDOM(read(f)).window.document, r = rel(f);
    const csp = [...d.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')]; assert.equal(csp.length, 1, `${r}: one CSP meta`);
    const c = csp[0].getAttribute('content'); for (const x of required) assert.ok(c.includes(x), `${r}: CSP lacks ${x}`);
    assert.doesNotMatch(c, /unsafe-inline|unsafe-eval|script-src[^;]*(\*|http:|data:)/, `${r}: weak CSP`);
    assert.equal(d.querySelectorAll('script:not([src])').length, 0, `${r}: inline script`); assert.equal(d.querySelectorAll('[style]').length, 0, `${r}: inline style`); assert.equal(d.querySelectorAll('style').length, 0, `${r}: <style>`);
    for (const el of d.querySelectorAll('*')) for (const a of el.attributes) assert.ok(!/^on/i.test(a.name), `${r}: inline handler ${a.name}`);
    for (const el of d.querySelectorAll('[src],[href]')) { const u = el.getAttribute('src') ?? el.getAttribute('href'); assert.doesNotMatch(u, /^(https?:)?\/\//, `${r}: external resource ${u}`); }
    for (const s of d.querySelectorAll('script[src*="vendor/"]')) assert.match(s.getAttribute('integrity') ?? '', /^sha384-/, `${r}: SRI`);
    for (const a of d.querySelectorAll('a[target="_blank"]')) assert.match(a.getAttribute('rel') ?? '', /noopener/, `${r}: target=_blank without noopener`);
    assert.ok(d.documentElement.getAttribute('lang') && d.querySelector('meta[name=viewport]') && d.querySelector('title')?.textContent.trim(), `${r}: lang/viewport/title`);
  }
});
test('deployment headers carry the same CSP as the pages plus frame-ancestors, and the standard hardening headers', () => {
  const pageCsp = new JSDOM(read(join(ROOT, 'login.html'))).window.document.querySelector('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  for (const file of ['deploy/_headers', 'deploy/nginx.conf']) {
    const t = read(join(ROOT, file)); const m = t.match(/Content-Security-Policy[:\s"]+([^"\n]+)/); assert.ok(m, `${file}: CSP header present`);
    for (const d of pageCsp.split(';').map((x) => x.trim()).filter(Boolean)) assert.ok(m[1].includes(d), `${file}: missing "${d}"`);
    assert.match(m[1], /frame-ancestors 'none'/);
    for (const h of ['Strict-Transport-Security', 'X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy', 'Cross-Origin-Opener-Policy']) assert.ok(t.includes(h), `${file}: ${h}`);
  }
  assert.match(read(join(ROOT, 'deploy/nginx.conf')), /database\|tests\|scripts\|supabase/, 'nginx refuses to serve source/tooling directories');
});
test('every protected page loads a module that enforces the route guard; public pages are the known list', () => {
  const publicPages = new Set(['index.html', 'login.html', 'forgot-password.html', 'reset-password.html', 'unauthorized.html', 'session-expired.html']);
  for (const f of htmlFiles) {
    const r = rel(f), d = new JSDOM(read(f)).window.document; if (publicPages.has(r)) continue;
    assert.match(r, /^(admin|hod|lecturer|student|finance)\//, `unexpected page ${r}`);
    const src = d.querySelector('script[type=module]')?.getAttribute('src'); assert.ok(src, `${r}: module script`);
    assert.match(read(join(ROOT, 'js', src.replace(/^.*?js\//, ''))), /mountAdminPage|mountStudentPage|guardPage\(/, `${r}: does not enforce the guard`);
  }
});
test('database: every SECURITY DEFINER function pins search_path; nothing is granted to anon; no service key in SQL', () => {
  const dir = join(ROOT, 'database/migrations'); let defs = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql'))) {
    const sql = read(join(dir, f));
    for (const block of sql.split(/create (?:or replace )?function /i).slice(1)) { if (/security\s+definer/i.test(block.slice(0, 600))) { defs += 1; assert.match(block.slice(0, 700), /set search_path\s*=\s*''/i, `${f}: definer function without search_path: ${block.slice(0, 60)}`); } }
    assert.doesNotMatch(sql.replace('grant execute on function public.login_email(text, text) to anon, authenticated;', ''), /grant\s[^;]*\bto\b[^;]*\banon\b/i, `${f}: grants to anon`);
  }
  assert.ok(defs > 40, `checked ${defs} definer functions`);
});
test('database: service_role appears only as a GRANT target (never as data or a credential)', () => {
  const dir = join(ROOT, 'database/migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql'))) for (const line of read(join(dir, f)).split('\n')) if (/service_role/i.test(line)) assert.match(line, /grant\s+execute.*\bto\s+service_role/i, `${f}: ${line.trim().slice(0, 80)}`);
});
test('finance migration scopes statement visibility and keeps approval/audit RPCs server-side', () => {
  const sql = read(join(ROOT, 'database/migrations/025_finance_workflows.sql'));
  const viewStart = sql.indexOf('create view public.fee_statement with (security_barrier = true)');
  const viewEnd = sql.indexOf('revoke all on public.fee_statement', viewStart);
  assert.ok(viewStart >= 0 && viewEnd > viewStart, 'finance statement uses an owner-secured, bounded view');
  assert.match(sql.slice(viewStart, viewEnd), /where public\.is_active_account\(\)[\s\S]*public\.has_finance_permission\('finance\.read', i\.finance_unit_id\)/i);
  assert.match(sql, /if v_transaction\.created_by = auth\.uid\(\) then raise exception 'You cannot approve your own transaction'/i);
  assert.match(sql, /create function public\.list_finance_audit/i);
  assert.doesNotMatch(sql, /grant\s+(?:insert|update|delete|all)\s+on\s+public\.finance_transactions/i);
});
