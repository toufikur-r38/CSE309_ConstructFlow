/* Smoke test for a running ConstructFlow, local or live:
     node tests/smoke.cjs https://constructflow.onrender.com
   Reads SEED_PASSWORD (and SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY for the Data API check) from .env.demo,
   or from .env when .env.demo does not exist. Prints PASS/FAIL per check and exits 1 on any failure. */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const envFile = fs.existsSync(path.join(ROOT, '.env.demo')) ? '.env.demo' : '.env';
require('dotenv').config({path: path.join(ROOT, envFile), quiet: true});

const base = (process.argv[2] || '').replace(/\/+$/, '');
if (!/^https?:\/\//.test(base)) {
  console.error('Usage: node tests/smoke.cjs https://your-app.onrender.com');
  process.exit(1);
}
const ROLES = ['administrator', 'md', 'pm', 'sales', 'accounts', 'viewer'];
let failed = 0;

// check(): prints one result line.
function check(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
}

// call(): one request with JSON headers and the site's own Origin, unless overridden.
const call = (route, options = {}) => fetch(base + route, {
  ...options,
  headers: {accept: 'application/json', 'content-type': 'application/json', origin: base, ...options.headers},
  redirect: 'manual'
});

// main(): health, error page, security spot checks, then sign-in and records for every demo role.
async function main() {
  console.log(`Smoke test of ${base} (settings from ${envFile})\n`);
  const started = Date.now();
  const health = await call('/api/health');
  check('health check answers with the database connected', health.status === 200 && (await health.json()).database === 'connected', `${health.status}, ${Math.round((Date.now() - started) / 1000)}s`);

  const missing = await fetch(base + '/nope');
  check('unknown page shows the 404 page with status 404', missing.status === 404);

  check('records without signing in are refused (401)', (await call('/api/records')).status === 401);
  check('a write sent as text/plain is refused (403)', (await call('/api/receipts', {method: 'POST', body: '{}', headers: {'content-type': 'text/plain'}})).status === 403);
  check('a write from another site is refused (403)', (await call('/api/receipts', {method: 'POST', body: '{}', headers: {origin: 'https://evil.example'}})).status === 403);

  if (process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY) {
    const key = process.env.SUPABASE_PUBLISHABLE_KEY;
    const open = await fetch(process.env.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/projects?select=id&limit=1', {headers: {apikey: key, authorization: 'Bearer ' + key}});
    const rows = open.ok ? await open.json() : [];
    check('Supabase Data API returns no records with the publishable key', !open.ok || rows.length === 0, String(open.status));
  }

  const password = process.env.SEED_PASSWORD;
  if (!password) {
    check(`SEED_PASSWORD is set in ${envFile}`, false);
  } else {
    for (const role of ROLES) {
      const login = await call('/api/auth/login', {method: 'POST', body: JSON.stringify({email: `${role}@example.com`, password})});
      if (!login.ok) {
        check(`${role}: signs in`, false, String(login.status));
        continue;
      }
      const cookies = login.headers.getSetCookie();
      const access = cookies.find(cookie => cookie.startsWith('cf_access=')) || '';
      const secure = base.startsWith('https://');
      check(`${role}: signs in, session cookie is httpOnly${secure ? ' and Secure' : ''}`, /HttpOnly/i.test(access) && (!secure || /;\s*Secure/i.test(access)));
      const records = await call('/api/records', {headers: {cookie: cookies.map(cookie => cookie.split(';')[0]).join('; ')}});
      const body = records.ok ? await records.json() : {};
      check(`${role}: loads records`, records.ok && Array.isArray(body.records?.projects), `${body.records?.projects?.length ?? '?'} projects`);
    }
  }

  console.log(failed ? `\n${failed} check(s) failed.` : '\nAll checks passed.');
  process.exit(failed ? 1 : 0);
}

main().catch(error => {
  console.error('Smoke test stopped: ' + error.message);
  process.exit(1);
});
