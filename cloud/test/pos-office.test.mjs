// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/pos-office.test.mjs
// Store POS Back Office phone app: the widget numbers (GET /api/pos/widget) and the notifications (phone tokens, choices, Firebase send).
// Everything is made up (Sample Smoke Shop). A pretend Firebase answers; no real key is used.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault;
const PW = 'correct horse battery', STORE = 'store-sample-smoke-0001', OTHER = 'store-sample-other-00002', DEV = 'a'.repeat(64);
let h, L;
class B {
  constructor(base) { this.base = base; this.jar = {}; }
  async call(method, path, body, extra) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(this.base + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(extra || {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) { if (m[2]) this.jar[m[1]] = m[2]; else delete this.jar[m[1]]; } }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ } return { status: r.status, data };
  }
  async login(u) { const r = await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); assert.equal(r.status, 200); return this; }
}
async function makeUser(name) { const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, apps: { pos: true } }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
const W = 'w'.repeat(400), iso = ms => new Date(ms).toISOString().slice(0, 10);
const fcm = { calls: [], tokenCalls: 0 };
let pem;
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  for (const n of ['olivia', 'maya', 'carl', 'rita', 'stranger']) await makeUser(n);
  L.sql.exec('INSERT INTO stores(id,name,owner,created,dev_hash,seen,tz) VALUES(?,?,?,?,?,?,?)', STORE, 'Sample Smoke Shop', 'olivia', Date.now(), crypto.createHash('sha256').update(DEV).digest('hex'), Date.now(), 'America/Chicago');
  L.sql.exec('INSERT INTO stores(id,name,owner,created,seen) VALUES(?,?,?,?,?)', OTHER, 'Sample Other Store', 'stranger', Date.now(), Date.now());
  for (const [u, r] of [['olivia', 'owner'], ['maya', 'manager'], ['carl', 'cashier'], ['rita', 'reports']]) L.sql.exec('INSERT INTO store_members(store_id,user,role,wrapped,created) VALUES(?,?,?,?,?)', STORE, u, r, W, Date.now());
  L.sql.exec('INSERT INTO store_members(store_id,user,role,wrapped,created) VALUES(?,?,?,?,?)', OTHER, 'stranger', 'owner', W, Date.now());
  // pretend Firebase: a real RSA key so the sign-in code runs, answers recorded
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }); pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  h.env.HOTEL_FCM_KEY = JSON.stringify({ project_id: 'sample-proj', client_email: 'sa@sample-proj.iam.gserviceaccount.com', private_key: pem });
  L.pushFetch = async (url, init) => {
    if (String(url).includes('oauth2.googleapis.com')) { fcm.tokenCalls++; return { status: 200, json: async () => ({ access_token: 'tok', expires_in: 3000 }) }; }
    const m = JSON.parse(init.body).message; fcm.calls.push(m); return { status: m.token.startsWith('dead') ? 404 : 200, text: async () => '', json: async () => ({}) };
  };
});
after(() => h.close());

const todayParts = () => { const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }), o = {}; for (const p of f.formatToParts(new Date())) o[p.type] = p.value; return { day: o.year + '-' + o.month + '-' + o.day, hour: Number(o.hour) }; };
const addD = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const mk = (day, o = {}) => ({ day, sales: 40, amount: 1000, refunds: 1, refundAmt: 20, tax: 60, discount: 5, pay: { Cash: 300, Credit: 500, Debit: 180 }, hours: Array(24).fill(1), cats: {}, top: [], ...o });
const send = (days, tz = 'America/Chicago', dev = DEV) => fetch(h.url + '/api/pos/device/totals', { method: 'POST', headers: { 'x-ld': '1', 'content-type': 'application/json', 'x-pos-device': dev }, body: JSON.stringify({ tz, days }) }).then(async r => ({ status: r.status, data: await r.json() }));

test('widget: signed out gets nothing; owner and manager see the money numbers; reports too', async () => {
  assert.equal((await new B(h.url).call('GET', '/api/pos/widget')).status, 401);
  const t = todayParts().day, wk = new Date(t + 'T12:00:00Z').getUTCDay(), start = addD(t, -wk);
  const days = [mk(addD(t, -1), { amount: 800, sales: 30, refundAmt: 0, refunds: 0, pay: { Cash: 200, Credit: 600 } }), mk(t)];
  if (wk >= 2) days.push(mk(addD(t, -2), { amount: 100, refundAmt: 0, sales: 5 })); else days.push(mk(addD(start, wk === 0 ? -2 : -1), { amount: 9999, sales: 99 }));   // last week: must not count in "this week". On a Sunday the day before the week starts IS yesterday (already sent above with $800), so the extra last-week day is one day earlier; sending yesterday twice made this test fail every Sunday (found Dec 27 2026)
  assert.equal((await send(days)).status, 200);
  for (const u of ['olivia', 'maya', 'rita']) {
    const r = await new B(h.url).login(u).then(b => b.call('GET', '/api/pos/widget')); assert.equal(r.status, 200); assert.equal(r.data.stores.length, 1, u);
    const s = r.data.stores[0]; assert.equal(s.name, 'Sample Smoke Shop'); assert.equal(s.money, true); assert.equal(s.day, t);
    assert.equal(s.today.sales, 40); assert.equal(s.today.amount, 980); assert.equal(s.today.avg, 24.5); assert.equal(s.today.card, 680); assert.equal(s.today.cash, 300); assert.equal(s.today.refunds, 1); assert.equal(s.today.refundAmt, 20);
    assert.equal(s.yesterday.amount, 800); assert.equal(s.yesterday.sales, 30);
    assert.equal(s.week.amount, 980 + (wk >= 1 ? 800 : 0) + (wk >= 2 ? 100 : 0), 'this week so far starts on Sunday');
  }
});
test('widget: a cashier gets the counts and a null for every money number', async () => {
  const r = await new B(h.url).login('carl').then(b => b.call('GET', '/api/pos/widget')); const s = r.data.stores[0];
  assert.equal(s.money, false); assert.equal(s.today.sales, 40); assert.equal(s.today.refunds, 1);
  for (const k of ['amount', 'avg', 'cash', 'card', 'refundAmt']) { assert.equal(s.today[k], null, k); assert.equal(s.yesterday[k], null, k); }
  assert.equal(s.week.amount, null); const nums = []; (function w(o) { for (const [k, v] of Object.entries(o)) { if (['now', 'updatedAt', 'pcSeen'].includes(k)) continue; typeof v === 'object' && v ? w(v) : typeof v === 'number' && nums.push(v); } })(r.data);
  assert.ok(!nums.some(n => [980, 680, 1000, 800, 300].includes(n)), 'no money anywhere in the answer');
});
test('widget: a stranger sees only their own store; numbers only, no names, items or card digits', async () => {
  const r = await new B(h.url).login('stranger').then(b => b.call('GET', '/api/pos/widget')); assert.deepEqual(r.data.stores.map(s => s.name), ['Sample Other Store']); assert.equal(r.data.stores[0].today.has, false);
  const all = await new B(h.url).login('olivia').then(b => b.call('GET', '/api/pos/widget')); const txt = JSON.stringify(all.data);
  assert.ok(!/Other Store|stranger|dev_hash|wrapped|token|pay"|cats|top/i.test(txt), txt);
  const leaf = (o, f) => { for (const v of Object.values(o)) typeof v === 'object' && v ? leaf(v, f) : f(v); }; const kinds = new Set(); leaf(all.data.stores[0], v => kinds.add(typeof v));
  assert.ok([...kinds].every(k => ['number', 'string', 'boolean'].includes(k)));
  assert.equal(all.data.stores[0].id, STORE);
});
test('widget: the app turned off for a login means nothing is returned', async () => {
  const u = L.findUser('rita'); u.apps = { pos: false }; L.saveUser(u);
  assert.equal((await new B(h.url).login('rita').then(b => b.call('GET', '/api/pos/widget'))).status, 403); u.apps = { pos: true }; L.saveUser(u);
});
test('totals: extra numbers are kept as numbers; junk is cut', async () => {
  const t = todayParts().day; assert.equal((await send([mk(t, { lowStock: '7', noSale: 2, maxRefund: 15, customer: 'Jane' })])).status, 200);
  const row = JSON.parse(L.one('SELECT data FROM pos_daily WHERE store_id=? AND day=?', STORE, t).data); assert.equal(row.lowStock, 7); assert.equal(row.noSale, 2); assert.equal(row.maxRefund, 15); assert.equal(row.customer, undefined);
});
test('totals: low-stock item names are kept (at most 20, cut short, no long digit runs); the widget never shows them', async () => {
  const t = todayParts().day, lowItems = ['Blue Lighter', 'Card 4111111111111111', 'x'.repeat(200), { name: 'Jane', cost: 3 }, ...Array.from({ length: 40 }, (_, i) => 'Item ' + i)];
  assert.equal((await send([mk(t, { lowStock: 44, lowItems, noSale: 0, maxRefund: 12.34, costs: [1], customers: ['Jane'] })])).status, 200);
  const row = JSON.parse(L.one('SELECT data FROM pos_daily WHERE store_id=? AND day=?', STORE, t).data);
  assert.equal(row.lowItems.length, 20); assert.equal(row.lowItems[0], 'Blue Lighter'); assert.equal(row.lowItems[1], 'Card #'); assert.equal(row.lowItems[2].length, 60);
  assert.ok(row.lowItems.every(x => typeof x === 'string')); assert.equal(row.maxRefund, 12.34); assert.equal(row.costs, undefined); assert.equal(row.customers, undefined);
  const w = await new B(h.url).login('olivia').then(b => b.call('GET', '/api/pos/widget')); assert.ok(!/Blue Lighter|lowItems/.test(JSON.stringify(w.data)));
});
test('notifications: phone token, choices (end of day on, the rest off), test message', async () => {
  const o = await new B(h.url).login('olivia'), c = await new B(h.url).login('carl');
  assert.equal((await o.call('POST', '/api/pos/push/sub', { token: 'bad' })).status, 400);
  assert.equal((await o.call('POST', '/api/pos/push/sub', { token: 'tok_olivia_' + 'x'.repeat(30) })).status, 200);
  const g = await o.call('GET', '/api/pos/push/prefs?storeId=' + STORE); assert.equal(g.data.ready, true); assert.equal(g.data.phones, 1);
  assert.deepEqual(g.data.prefs, { eod: true, eodHour: 21, low: false, refund: false, refundOver: 50, nosale: false });
  assert.equal((await c.call('GET', '/api/pos/push/prefs?storeId=' + STORE)).status, 403, 'a cashier has no notifications');
  assert.equal((await new B(h.url).login('stranger').then(b => b.call('GET', '/api/pos/push/prefs?storeId=' + STORE))).status, 403);
  const t = await o.call('POST', '/api/pos/push/test', { storeId: STORE }); assert.equal(t.data.sent, 1); assert.equal(fcm.calls.at(-1).data.kind, 'test'); assert.equal(fcm.calls.at(-1).token, 'tok_olivia_' + 'x'.repeat(30));
});
test('notifications: no Firebase key = silent and nothing breaks', async () => {
  const key = h.env.HOTEL_FCM_KEY; h.env.HOTEL_FCM_KEY = ''; const n = fcm.calls.length;
  const o = await new B(h.url).login('olivia'); const t = await o.call('POST', '/api/pos/push/test', { storeId: STORE }); assert.equal(t.status, 200); assert.equal(t.data.ready, false); assert.equal(t.data.sent, 0);
  assert.equal((await send([mk(todayParts().day)])).status, 200); assert.equal(fcm.calls.length, n); h.env.HOTEL_FCM_KEY = key;
});
test('notifications: low stock, large refund, no-sale and end of day; each only for people who chose it, each once', async () => {
  const o = await new B(h.url).login('olivia'), m = await new B(h.url).login('maya'), { day, hour } = todayParts();
  await m.call('POST', '/api/pos/push/sub', { token: 'tok_maya_' + 'y'.repeat(30) });
  await o.call('POST', '/api/pos/push/prefs', { storeId: STORE, prefs: { eod: true, eodHour: 0, low: true, refund: true, refundOver: 30, nosale: true } });
  await m.call('POST', '/api/pos/push/prefs', { storeId: STORE, prefs: { eod: false } });
  L.sql.exec('DELETE FROM pos_push_sent'); const base = mk(day, { refunds: 1, refundAmt: 20, noSale: 0, lowStock: 0 });
  await send([base]); L.sql.exec('DELETE FROM pos_push_sent'); fcm.calls.length = 0;
  // a 45 dollar refund arrives, 1 no sale, 4 items low
  await send([{ ...base, refunds: 2, refundAmt: 65, noSale: 1, lowStock: 4 }]);
  const to = k => fcm.calls.filter(c => c.data.kind === k).map(c => c.token);
  assert.deepEqual(to('refund'), ['tok_olivia_' + 'x'.repeat(30)]); assert.match(fcm.calls.find(c => c.data.kind === 'refund').data.title, /\$45\.00/);
  assert.equal(to('low').length, 1); assert.equal(to('nosale').length, 1); assert.equal(to('eod').length, 1, 'eodHour 0: the summary goes out; Maya turned it off');
  assert.match(fcm.calls.find(c => c.data.kind === 'eod').data.body, /40 sales.*Cash \$255.*card \$680/);
  // again: nothing new, so nothing sent; a 10 dollar refund is under the amount Olivia chose
  fcm.calls.length = 0; await send([{ ...base, refunds: 2, refundAmt: 65, noSale: 1, lowStock: 4 }]); assert.equal(fcm.calls.length, 0, 'the same numbers again tell nobody twice');
  await send([{ ...base, refunds: 3, refundAmt: 75, noSale: 1, lowStock: 4 }]); assert.equal(to('refund').length, 0, '$10 is under $30');
  // the summary waits for the hour she chose
  await o.call('POST', '/api/pos/push/prefs', { storeId: STORE, prefs: { eod: true, eodHour: Math.min(23, hour + 1) } }); L.sql.exec("DELETE FROM pos_push_sent WHERE kind='eod'"); fcm.calls.length = 0;
  await send([{ ...base, refunds: 3, refundAmt: 75, noSale: 1, lowStock: 4 }]); if (hour < 23) assert.equal(to('eod').length, 0, 'not yet'); 
});
test('notifications: a removed app is forgotten; a phone that signed out gets nothing', async () => {
  const o = await new B(h.url).login('olivia'); await o.call('POST', '/api/pos/push/sub', { token: 'dead_phone_' + 'z'.repeat(30) });
  await o.call('POST', '/api/pos/push/test', { storeId: STORE }); assert.equal(L.one('SELECT COUNT(*) n FROM pos_push_sub WHERE token LIKE ?', 'dead_phone_%').n, 0, 'Firebase said 404, so it was dropped');
  await o.call('POST', '/api/pos/push/off', { token: 'tok_olivia_' + 'x'.repeat(30) }); fcm.calls.length = 0; await o.call('POST', '/api/pos/push/test', { storeId: STORE }); assert.equal(fcm.calls.length, 0);
});
