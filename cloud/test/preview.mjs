// Picture of how pages look, for TrivediAI Code (Dec 16 2026): the Mac AI runs this in its copy of the code after a change
// (and in the unchanged copy for "before"), so the owner sees the change before he presses Make it live.
// Runs the real website on this computer with a sample owner login and empty sample data; nothing touches trivedipos.com.
// Run:  node --import ./cloud/test/hooks.mjs cloud/test/preview.mjs <out-folder> /office/ /hotel/ ...
//   CHROME=<path to Chrome>  uses that browser (the Mac's own Google Chrome); otherwise Playwright's Chromium.
//   Writes <out>/1.png, 2.png ... (one per page, same order) and prints {"pages":[{"url","file","ok","error"}]}.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { start } from './harness.mjs';
const req = createRequire('/opt/npm-tools/node_modules/');
const pw = (() => { for (const m of ['playwright-core', 'playwright']) { try { return req(m); } catch (e) { /* next */ } } return null; })();
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'preview only ' + Date.now();
const out = process.argv[2], urls = process.argv.slice(3).filter(u => /^\/[\w\-./]*$/.test(u)).slice(0, 6);
if (!out || !urls.length) { console.log(JSON.stringify({ error: 'Say where to save and which pages.' })); process.exit(2); }
if (!pw) { console.log(JSON.stringify({ error: 'The browser helper (playwright-core) is not installed.' })); process.exit(3); }
fs.mkdirSync(out, { recursive: true });
const h = await start(); await fetch(h.url + '/api/setup-needed');
const L = h.inst('ledger|main');
const nv = await V.newVault(PW), u = { username: 'owner', name: 'Arpit Trivedi', admin: true, created: new Date().toISOString(), vault: nv.vault };
L.setPw(u, await V.authFor('owner', PW)); L.setRec(u, await V.recAuthFor('owner', nv.recovery)); L.saveUser(u);
const lr = await fetch(h.url + '/api/login', { method: 'POST', headers: { 'x-ld': '1', 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', auth: await V.authFor('owner', PW) }) });
const cookies = lr.headers.getSetCookie().map(c => c.split(';')[0]).map(c => { const i = c.indexOf('='); return { name: c.slice(0, i), value: c.slice(i + 1), url: h.url }; });
// Sample data so pages are not empty (best effort: a failure here still gives pictures). Made-up names and amounts only.
const api = (m, p, body) => fetch(h.url + p, { method: m, headers: { 'x-ld': '1', cookie: cookies.map(c => c.name + '=' + c.value).join('; '), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(r => r.json()).catch(() => ({}));
try {
  const day = n => new Date(Date.now() - n * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  await fetch(h.url + '/hotel/api/auth/setup-needed'); const D = h.inst('hotel|directory').dir;
  D.sql.exec('INSERT INTO d_hotels(id,data) VALUES(?,?)', 'h1', JSON.stringify({ id: 'h1', name: 'Sample Inn', status: 'active', tz: 'America/Chicago' }));
  await api('POST', '/api/bo/place', { name: 'Sample Inn', hotel: 'h1', openDay: day(6), openCash: '200.00' });
  const place = ((await api('GET', '/api/bo/me')).places || [])[0];
  if (place) await api('GET', '/api/bo/book?place=' + place.id + '&from=' + day(1) + '&to=' + day(0));   // wakes the sample hotel up
  const core = h.inst('hotel|h:h1').core; core.setKv('config', { ...core.cfg(), name: 'Sample Inn', bdate: day(0) });
  const line = (d, code, amt, who) => core.sql.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user) VALUES(1,?,?,?,?,?,?,?)', d, 1, code, code, '', amt, who || 'Front desk');
  for (let i = 5; i >= 0; i--) { line(day(i), 'CA', -(8000 + i * 1300)); line(day(i), 'VI', -(5000 + i * 900)); line(day(i), 'RM', 9000 + i * 500); if (i % 2) line(day(i), 'CK', -3000, 'Night audit'); }
  if (place) for (const [d, kind, x] of [[3, 'people', { payee: 'Ravi', amount: '60.00', note: 'yard work' }], [2, 'expense', { cat: 'Supplies', amount: '25.50' }], [1, 'bank', { amount: '100' }]]) await api('POST', '/api/bo/entry', { place: place.id, day: day(d), kind, ...x });
} catch (e) { /* pictures without sample data */ }
const b = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const pages = [];
try {
  const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } }); await ctx.addCookies(cookies);
  for (let i = 0; i < urls.length; i++) {
    const pg = await ctx.newPage(), file = path.join(out, (i + 1) + '.png'), errors = [];
    pg.on('pageerror', e => errors.push(e.message));
    try {
      await pg.goto(h.url + urls[i], { waitUntil: 'load', timeout: 20000 }); await pg.waitForTimeout(1800);
      await pg.screenshot({ path: file });
      pages.push({ url: urls[i], file: (i + 1) + '.png', ok: true, error: errors.slice(0, 3).join(' | ').slice(0, 300) });
    } catch (e) { pages.push({ url: urls[i], ok: false, error: String(e.message || e).slice(0, 300) }); }
    await pg.close();
  }
} finally { await b.close(); h.close(); }
console.log(JSON.stringify({ pages }));
process.exit(0);
