// Writes js/config/env.js from .env (SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY). Run in CI/deploy: node scripts/generate-env.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const vars = { ...process.env };
if (existsSync('.env')) for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m && !(m[1] in vars)) vars[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const url = vars.SUPABASE_URL, key = vars.SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) { console.error('SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are required'); process.exit(1); }
if (/service_role|sb_secret_/i.test(key)) { console.error('Refusing: that looks like a SECRET key. Use the publishable/anon key only.'); process.exit(1); }
writeFileSync('js/config/env.js', `export const ENV = ${JSON.stringify({ SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key }, null, 2)};\n`);
console.log('js/config/env.js written');
