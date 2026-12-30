// Pictures of the Back Office for a Store POS store, with a made-up store. Run:
//   node --import ./cloud/test/hooks.mjs cloud/test/office-store-shots.mjs <folder for the pictures>
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', out = process.argv[2] || '/tmp/bo', { chromium } = createRequire(import.meta.url)('playwright');
const h = await start(); await fetch(h.url + '/api/setup-needed'); const L = h.inst('ledger|main');
const nv = await V.newVault(PW), u = { username: 'owner@example.com', name: 'Sample Owner', email: 'owner@example.com', created: new Date().toISOString(), vault: nv.vault, admin: true };
L.setPw(u, await V.authFor(u.username, PW)); L.setRec(u, await V.recAuthFor(u.username, nv.recovery)); L.saveUser(u);
let jar = {}; const call = async (method, path, body, headers) => { const r = await fetch(h.url + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), cookie: Object.entries(jar).map(([k, v]) => k + '=' + v).join('; '), ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined }); for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) jar[m[1]] = m[2]; } const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(path + ' ' + r.status + ' ' + JSON.stringify(d)); return d; };
await call('POST', '/api/login', { username: u.username, auth: await V.authFor(u.username, PW) }); await call('GET', '/api/pos/stores');
const DEV = 'cd'.repeat(32), now = Date.now(), iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
L.sql.exec('INSERT INTO stores(id,name,owner,created,dev_hash,seen) VALUES(?,?,?,?,?,?)', 'st-sample', 'Sample Smoke Shop', u.username, now, crypto.createHash('sha256').update(DEV).digest('hex'), now);
L.sql.exec("INSERT INTO store_members(store_id,user,role,wrapped,created) VALUES('st-sample',?,'owner','w',?)", u.username, now);
const t = new Date(), mon = new Date(t); mon.setDate(t.getDate() - ((t.getDay() + 6) % 7)); const days = [];
const N = [[61, 2140.35, 742.5, 1010.2, 300.4, 60, 0], [48, 1688.1, 512, 890.75, 240.1, 0, 20.5], [55, 1902.6, 633.25, 941.3, 290.05, 45, 0], [70, 2511.9, 905, 1202.4, 350.25, 0, 0], [83, 3050.45, 1180.75, 1390.1, 410.6, 120, 35], [44, 1499.2, 505.5, 700.3, 260.4, 0, 0], [0, 0, 0, 0, 0, 0, 0]];
for (let i = 0; i < 7; i++) { const d = new Date(mon); d.setDate(mon.getDate() + i); if (d > t) break; const [n, amt, cash, cr, db, po, ref] = N[i]; days.push({ day: iso(d), sales: n, amount: amt, refunds: ref ? 1 : 0, refundAmt: ref, tax: Math.round(amt * 6) / 100, discount: 0, pay: { Cash: cash + 60, Credit: cr, Debit: db, 'Cash App': Math.round((amt - cash - cr - db) * 100) / 100 }, cashIn: cash, payout: po, hours: [], cats: {}, top: [] }); }
await call('POST', '/api/pos/device/totals', { tz: 'America/Chicago', days }, { 'x-pos-device': DEV });
await call('POST', '/api/bo/place', { name: 'Sample Smoke Shop', store: 'st-sample', openDay: iso(mon), openCash: '500.00' });
const pl = (await call('GET', '/api/bo/me')).places[0].id, d1 = days[1].day, d3 = days[Math.min(3, days.length - 1)].day;
await call('POST', '/api/bo/entry', { place: pl, day: d1, kind: 'bank', amount: '1000.00', note: 'Deposit' });
await call('POST', '/api/bo/entry', { place: pl, day: d3, kind: 'people', payee: 'Sample Cleaner', amount: '80.00' });
await call('POST', '/api/bo/entry', { place: pl, day: d3, kind: 'expense', cat: 'Supplies', amount: '42.18', note: 'Bags' });
const b = await chromium.launch({ args: ['--no-sandbox'] }), cx = await b.newContext({ viewport: { width: 1366, height: 900 } });
await cx.addCookies(Object.entries(jar).map(([name, value]) => ({ name, value, url: h.url })));
const p = await cx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto(h.url + '/office/'); await p.waitForSelector('#bt table'); await p.waitForTimeout(400); await p.screenshot({ path: out + '/1-store-cash-book.png', fullPage: true });
await p.locator('#bt tr.dayrow').first().click(); await p.waitForTimeout(200); await p.screenshot({ path: out + '/2-day-open.png' });
await p.locator('#by button[data-b=week]').click(); await p.waitForTimeout(300);
await p.goto(h.url + '/office/#/setup'); await p.waitForSelector('#fH'); await p.waitForTimeout(300); await p.screenshot({ path: out + '/3-setup.png', fullPage: true });
await p.goto(h.url + '/account'); await p.waitForTimeout(1500); const row = p.locator('text=Cash book for your hotels and stores'); if (await row.count()) { await row.first().scrollIntoViewIfNeeded(); } await p.screenshot({ path: out + '/4-my-account.png' });
console.log('page errors:', errs.length ? errs : 'none', '· stores row on My account:', await row.count());
await b.close(); h.close(); process.exit(0);
