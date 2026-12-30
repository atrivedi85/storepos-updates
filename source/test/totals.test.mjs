// The daily numbers the store PC sends for the phone back office (source/app/main.js). The functions are cut out of main.js (which needs Electron)
// and run against a small made-up database.   node --no-warnings source/test/totals.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { DatabaseSync } from 'node:sqlite';

const src = fs.readFileSync(new URL('../app/main.js', import.meta.url), 'utf8');
const a = src.indexOf('const c2 = n =>'), b = src.indexOf("ipcMain.handle('shareTotals'");
assert.ok(a > 0 && b > a);

function make({ cfg = { cloud: {} } } = {}) {
  const db = new DatabaseSync(':memory:'), sent = [];
  db.exec(`CREATE TABLE kv(key TEXT PRIMARY KEY, data TEXT); CREATE TABLE products(sku TEXT PRIMARY KEY, data TEXT);
    CREATE TABLE orders(id TEXT, time INTEGER, status TEXT, total REAL, data TEXT); CREATE TABLE order_lines(order_id TEXT, time INTEGER, sku TEXT, qty REAL, net REAL, cost REAL, cat TEXT)`);
  const ACCT = { deviceTotals: async (url, dev, body) => { sent.push(body); } };
  const f = new Function('db', 'Q', 'cfg', 'ACCT', 'cloudUrl', 'saveCfg', src.slice(a, b) + '\nreturn { dayTotals, lowStockNow, sendTotals, localDay, TOTALS_EVERY };')(db, {}, cfg, ACCT, () => 'x', () => {});
  const product = (sku, o) => db.prepare('INSERT INTO products VALUES(?,?)').run(sku, JSON.stringify({ sku, name: 'Item ' + sku, cost: 7.77, stock: 10, low: 2, ...o }));
  const order = (id, status, total, time = Date.now()) => db.prepare('INSERT INTO orders VALUES(?,?,?,?,?)').run(id, time, status, total, JSON.stringify({ time, user: 'Sam Cashier', customer: 'Jane Doe', payments: [{ type: 'Credit', amount: total, last4: '4242' }] }));
  return { ...f, db, sent, cfg, product, order };
}

test('biggest refund and no-sale count are for that day only', () => {
  const m = make(), now = Date.now(), old = now - 3 * 864e5;
  m.order('1', 'paid', 50); m.order('2', 'refund', -12.5); m.order('3', 'refund', -40.01); m.order('4', 'refund', -99, old);
  m.db.prepare('INSERT INTO kv VALUES(?,?)').run('nosales', JSON.stringify([{ id: 'a', time: now, by: 'Sam Cashier' }, { id: 'b', time: now, by: 'Sam Cashier' }, { id: 'c', time: old, by: 'Sam Cashier' }]));
  const t = m.dayTotals(m.localDay(now));
  assert.equal(t.maxRefund, 40.01); assert.equal(t.noSale, 2); assert.equal(t.refunds, 2);
  const empty = make().dayTotals(m.localDay(now)); assert.equal(empty.noSale, 0); assert.equal(empty.maxRefund, 0);
});

test('cash kept and cash paid out, for the Back Office cash book', () => {
  const m = make(), now = Date.now(), old = now - 3 * 864e5, put = (id, status, total, o) => m.db.prepare('INSERT INTO orders VALUES(?,?,?,?,?)').run(id, now, status, total, JSON.stringify({ time: now, ...o }));
  put('1', 'paid', 18, { payments: [{ type: 'Cash', amount: 20 }], change: 2 });                                  // $20 bill, $2 back
  put('2', 'paid', 30, { payments: [{ type: 'Cash', amount: 10 }, { type: 'Credit', amount: 20 }] });           // split
  put('3', 'refund', -5, { payments: [{ type: 'Cash', amount: -5 }] });                                          // cash refund
  m.db.prepare('INSERT INTO kv VALUES(?,?)').run('payouts', JSON.stringify([{ id: 'a', time: now, amount: 15 }, { id: 'b', time: now, amount: 9, void: true }, { id: 'c', time: old, amount: 40 }]));
  const t = m.dayTotals(m.localDay(now));
  assert.equal(t.cashIn, 23); assert.equal(t.payout, 15); assert.equal(t.pay.Cash, 25);   // pay.Cash stays as it was (before change), so the phone back office does not move
  const e = make().dayTotals(m.localDay(now)); assert.equal(e.cashIn, 0); assert.equal(e.payout, 0);
});

test('low stock: same rule as the Reports list, at most 20 names, no costs', () => {
  const m = make();
  for (let i = 0; i < 30; i++) m.product('L' + String(i).padStart(2, '0'), { stock: 2 - i * 0.01 });
  m.product('OK', { stock: 3 }); m.product('NI', { stock: 0, nonInventory: true }); m.product('GONE', { stock: 0, discontinued: true }); m.product('NOLOW', { stock: 0, low: undefined });
  const r = m.lowStockNow();
  assert.equal(r.lowStock, 31); assert.equal(r.lowItems.length, 20); assert.equal(r.lowItems[0], 'Item NOLOW');
  assert.ok(r.lowItems.every(x => typeof x === 'string')); assert.ok(!/7\.77|Item OK|Item NI|Item GONE/.test(JSON.stringify(r)));
});

test('what is sent: 7 days, low stock only on today, no costs, customers, cashiers or card digits; at most every 15 minutes', async () => {
  const m = make(); m.order('1', 'paid', 20); m.product('A', { stock: 0 });
  assert.equal(m.TOTALS_EVERY, 900e3);
  await m.sendTotals({ device: 'd' }); assert.equal(m.sent.length, 1);
  const days = m.sent[0].days; assert.equal(days.length, 7); assert.equal(days[6].lowStock, 1); assert.deepEqual(days[6].lowItems, ['Item A']); assert.equal(days[0].lowStock, undefined);
  assert.ok(!/cost|Jane|Sam Cashier|4242|customer/.test(JSON.stringify(m.sent[0])));
  m.cfg.cloud.totalsAt = Date.now() - 10 * 60e3; await m.sendTotals({ device: 'd' }); assert.equal(m.sent.length, 1, '10 minutes is too soon');
  m.cfg.cloud.totalsAt = Date.now() - 15 * 60e3 + 1000; await m.sendTotals({ device: 'd' }); assert.equal(m.sent.length, 2, 'the 15-minute tick sends');
  m.cfg.cloud.shareTotals = false; m.cfg.cloud.totalsAt = 0; await m.sendTotals({ device: 'd' }); assert.equal(m.sent.length, 2, 'switched off');
});

test('each "Open Drawer" press is logged with who and when; nothing is logged when there is no drawer', () => {
  const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes("needMgr('nosale',by=>{logNoSale(by);openDrawer()})"));
  const line = html.split('\n').find(l => l.startsWith('function logNoSale('));
  const S = { cfg: {}, user: { name: 'Sam' }, nosales: [] }, saved = [];
  const log = new Function('S', 'DESK', 'uid', 'saveKV', line + '\nreturn logNoSale;')(S, true, () => 'i' + S.nosales.length, k => saved.push(k));
  log('Sam'); log('Mia');
  assert.equal(S.nosales.length, 2); assert.equal(S.nosales[0].by, 'Sam'); assert.equal(S.nosales[0].approvedBy, undefined); assert.equal(S.nosales[1].approvedBy, 'Mia'); assert.ok(S.nosales[0].time > 0); assert.deepEqual(saved, ['nosales', 'nosales']);
  S.cfg.drawerMode = 'none'; log('Sam'); assert.equal(S.nosales.length, 2);
});
