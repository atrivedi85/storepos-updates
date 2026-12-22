// The made-up demo store for Google Play's reviewer (source/demo/make-demo-store.js): it loads with the app's own reader, the totals add up,
// there are low-stock items and a refund, and it refuses on a computer that already has a store.   node --no-warnings source/test/demo-store.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { DatabaseSync } from 'node:sqlite'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';

const D = createRequire(import.meta.url)('../demo/make-demo-store.js');
const appDir = fileURLToPath(new URL('../app', import.meta.url));
const main = fs.readFileSync(path.join(appDir, 'main.js'), 'utf8');
const piece = (from, to) => { const a = main.indexOf(from), b = main.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return main.slice(a, b); };
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'demo-test-'));
const cents = n => Math.round(n * 100);
// the app's own readers: the database set-up, the Reports totals and the phone back office's daily totals
function reader(dir) {
  const db = new DatabaseSync(path.join(dir, 'data', 'pos.db'));
  const f = new Function('db', 'handle', 'rowsIn', [piece('db.exec(`PRAGMA journal_mode', 'function keyOf('), piece("handle('report',", '// per-day totals for Accounting'),
    piece('const c2 = n =>', 'const TOTALS_EVERY'), 'return { Q, parseRows, dayTotals, lowStockNow, localDay };'].join('\n'));
  const H = {};
  const R = f(db, (n, fn) => { H[n] = fn; }, (sql, p) => db.prepare(sql).all(...p));
  return { db, ...R, report: (a, b) => H.report(null, a, b) };
}
const snapshot = dir => fs.readdirSync(dir, { recursive: true }).sort().map(f => { const p = path.join(dir, f); return fs.statSync(p).isFile() ? f + ':' + fs.readFileSync(p).toString('base64') : f; }).join('|');

for (const [label, clock] of [['afternoon', [15, 30]], ['just after midnight', [0, 4]]]) test(`demo store made ${label}: loads, adds up, low stock, refund`, () => {
  const appData = temp(), d = new Date(); d.setHours(...clock, 0, 0); const now = d.getTime();
  const r = D.makeDemo({ appData, appDir, now });
  assert.equal(r.made, true); assert.equal(r.dir, path.join(appData, 'Store POS Demo'));
  assert.ok(!fs.existsSync(path.join(appData, 'Store POS')), 'the normal store folder is not created');
  const A = reader(r.dir);
  const items = A.parseRows(A.Q.products.all.all()), orders = A.parseRows(A.Q.orders.all.all()), kv = k => JSON.parse(A.Q.kv.get.get(k).data);
  assert.equal(kv('settings').storeName, 'Sample Corner Shop');
  assert.equal(items.length, 20);
  assert.ok(items.every(p => kv('settings').categories.some(c => c.name === p.cat) && p.price > p.cost && p.cost > 0));
  assert.equal(orders.length, 13);
  assert.equal(orders.filter(o => o.status === 'refund').length, 1);
  assert.equal(orders.filter(o => o.status !== 'refund').length, 12);
  assert.equal(new Set(orders.map(o => o.num)).size, 13);
  assert.equal(kv('settings').nextOrder, Math.max(...orders.map(o => o.num)) + 1);
  for (const o of orders) {
    assert.ok(o.time <= now); assert.equal(o.user, 'Casey Demo');
    assert.ok(o.payments.every(p => p.type === 'Cash' && !p.last4));
    assert.equal(cents(o.subtotal - o.discount + o.tax), cents(o.total));
    assert.equal(cents(o.payments.reduce((s, p) => s + p.amount, 0) - o.change), cents(o.total));
    assert.equal(cents(o.lines.reduce((s, l) => s + l.net, 0)), cents(o.subtotal));
    assert.ok(Math.abs(cents(o.lines.reduce((s, l) => s + l.tax, 0)) - cents(o.tax)) <= 1);
  }
  const days = new Set(orders.map(o => A.localDay(o.time))); assert.equal(days.size, 4, 'three earlier days and today'); assert.ok(days.has(A.localDay(now)));
  const back = orders.find(o => o.status === 'refund'), sold = orders.find(o => o.num === back.refundOf);
  assert.equal(sold.status, 'refunded'); assert.equal(sold.refundNum, back.num); assert.equal(back.total, -sold.total); assert.ok(back.time > sold.time);

  const R = A.report(0, now);
  assert.equal(R.n, 12); assert.equal(R.refN, 1);
  assert.equal(cents(R.total), cents(orders.reduce((s, o) => s + o.total, 0)));
  assert.equal(cents(R.tend.Cash), cents(R.total));
  assert.deepEqual(Object.keys(R.tend), ['Cash']);
  const t = [...days].map(A.dayTotals);
  assert.equal(t.reduce((s, x) => s + x.sales, 0), 12); assert.equal(t.reduce((s, x) => s + x.refunds, 0), 1);
  assert.equal(cents(t.reduce((s, x) => s + x.amount - x.refundAmt, 0)), cents(R.total));
  assert.equal(A.db.prepare('SELECT COUNT(DISTINCT order_id) n FROM order_lines').get().n, 13);
  const low = A.lowStockNow(); assert.equal(low.lowStock, 4); assert.equal(low.lowItems.length, 4);

  const users = kv('users'); assert.deepEqual(users.map(u => u.role), ['admin', 'cashier']); assert.ok(users.every(u => /^\d{4}$/.test(u.pin))); assert.notEqual(users[0].pin, users[1].pin);
  assert.equal(JSON.parse(fs.readFileSync(path.join(r.dir, 'config.json'), 'utf8')).autoStart, false);
  A.db.close();

  const before = snapshot(r.dir);
  assert.equal(D.makeDemo({ appData, appDir }).made, false, 'a second run changes nothing');
  assert.equal(snapshot(r.dir), before);
});

function realStore(appData, sql) {
  const dir = path.join(appData, 'Store POS', 'data'); fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'pos.db'));
  db.exec('CREATE TABLE products(sku TEXT PRIMARY KEY, data TEXT); CREATE TABLE orders(id TEXT PRIMARY KEY, time INTEGER, data TEXT); CREATE TABLE kv(key TEXT PRIMARY KEY, data TEXT);' + sql);
  return db;
}
const refuses = (appData, app = appDir) => {
  const before = snapshot(appData);
  assert.throws(() => D.makeDemo({ appData, appDir: app }), /Nothing was made and nothing was changed/);
  assert.equal(snapshot(appData), before, 'not one byte of the real store changed, and no demo folder');
};

test('refuses when this computer has items, sales, a set-up store or a connection; an unused install is fine', () => {
  for (const sql of ["INSERT INTO products VALUES('1','{}')", "INSERT INTO orders VALUES('1',1,'{}')", "INSERT INTO kv VALUES('settings','{}')"]) {
    const appData = temp(); realStore(appData, sql).close(); refuses(appData);
  }
  const live = temp(), db = realStore(live, "PRAGMA journal_mode=WAL; INSERT INTO products VALUES('1','{}')");   // register open: the rows are still in the -wal file
  refuses(live); db.close();
  const bad = temp(); fs.mkdirSync(path.join(bad, 'Store POS', 'data'), { recursive: true }); fs.writeFileSync(path.join(bad, 'Store POS', 'data', 'pos.db'), 'not a database '.repeat(100)); refuses(bad);
  for (const cfg of [{ link: { token: 'x' } }, { cloud: { acct: { user: 'x' } } }]) { const appData = temp(); realStore(appData, '').close(); fs.writeFileSync(path.join(appData, 'Store POS', 'config.json'), JSON.stringify(cfg)); refuses(appData); }
  const edition = temp(); fs.writeFileSync(path.join(edition, 'first-run-data.json'), '{}'); refuses(temp(), edition);
  const unused = temp(); realStore(unused, '').close(); assert.equal(D.makeDemo({ appData: unused, appDir }).made, true);
});
