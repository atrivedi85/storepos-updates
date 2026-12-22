// Makes a made-up demo store ("Sample Corner Shop") for Google Play's reviewer of the Store POS Back Office phone app.
// Run it with "Make demo store.cmd" (it uses the installed Store POS.exe as Node, so nothing else has to be installed).
//
// SAFETY: the demo lives in its own folder, %APPDATA%\Store POS Demo, and is opened with --user-data-dir. The normal store folder
// (%APPDATA%\Store POS) is only looked at (through a temporary copy); if it holds a store, nothing is made.
// Nothing is copied from the app: the database is written with the app's own code (main.js schema and putOrder) and the items and totals
// with its own defaultSettings / blankItem / calc (index.html). Test: node --no-warnings source/test/demo-store.test.mjs
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
process.removeAllListeners('warning');   // hide the "SQLite is experimental" notice in the owner's window
const { DatabaseSync } = require('node:sqlite');

const NORMAL = 'Store POS', DEMO = 'Store POS Demo', CASHIER = 'Casey Demo', TAX = 7;
class Stop extends Error {}

/* ---------- the app's own code ---------- */
function cut(src, from, to) {
  const a = src.indexOf(from), b = src.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Stop('This version of Store POS is different from what the demo maker knows. Nothing was made.');
  return src.slice(a, b);
}
function appCode(appDir) {
  const main = fs.readFileSync(path.join(appDir, 'main.js'), 'utf8'), html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
  const line = start => cut(html, '\n' + start, '\n');
  const writer = new Function('db', cut(main, 'db.exec(`PRAGMA journal_mode', 'function keyOf(') + '\nreturn { putOne, tx, parseRows, Q };');
  const screen = new Function('S', 'findSku', [line('const r2='), line('const uid='), line('const sum='), line('const defaultTaxes='), line('const KV_KEYS='),
    cut(html, 'function defaultSettings()', 'function seedProducts()'), cut(html, 'function promoActive(', '/* ---------- modal plumbing'),
    'return { r2, uid, KV_KEYS, defaultSettings, blankItem, ensureItem, calc };'].join('\n'));
  return { writer, screen };
}

/* ---------- is there already a real store on this computer? ---------- */
function look(dir) {   // counts in a store folder; reads a temporary copy so the folder itself is never written to
  const file = path.join(dir, 'data', 'pos.db');
  if (!fs.existsSync(file)) return { items: 0, sales: 0, setUp: false };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'storepos-look-'));
  try {
    for (const x of ['', '-wal']) if (fs.existsSync(file + x)) fs.copyFileSync(file + x, path.join(tmp, 'pos.db' + x));
    const db = new DatabaseSync(path.join(tmp, 'pos.db'));
    try {
      const has = t => db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name=?").get(t).n;
      const n = t => has(t) ? db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n : 0;
      return { items: n('products'), sales: n('orders'), setUp: !!(has('kv') && db.prepare("SELECT 1 x FROM kv WHERE key='settings'").get()) };
    } finally { db.close(); }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
function checkSafe(appData, appDir) {
  const stop = why => { throw new Stop(why + '\nNothing was made and nothing was changed. Use a spare computer, or a separate Windows user, for the demo store.'); };
  if (['first-run-data.json', 'first-run-history.jsonl.gz'].some(f => fs.existsSync(path.join(appDir, f)))) stop('This Store POS was installed with a real store\'s data.');
  const normal = path.join(appData, NORMAL);
  let seen; try { seen = look(normal); } catch (e) { stop('There is store data on this computer that could not be read, so it is treated as a real store.'); }
  if (seen.items || seen.sales || seen.setUp) stop(`This computer already has a store (${seen.items} items, ${seen.sales} sales).`);
  let cfg = {}; const cfgFile = path.join(normal, 'config.json');
  if (fs.existsSync(cfgFile)) { try { cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); } catch (e) { stop('The Store POS settings on this computer could not be read.'); } }
  if ((cfg.link && cfg.link.token) || (cfg.cloud && cfg.cloud.acct)) stop('Store POS on this computer is already connected to a store.');
  let demo; try { demo = look(path.join(appData, DEMO)); } catch (e) { demo = { setUp: true }; }
  if (demo.items || demo.sales || demo.setUp) return 'already';
  return 'ok';
}

/* ---------- the made-up data ---------- */
const CATS = [['Drinks', '#0f7c8c'], ['Snacks', '#d9481c'], ['Grocery', '#2f855a'], ['Household', '#4a5a75']];
// name, category, price, cost, stock now, low-stock level
const ITEMS = [
  ['Bottled Water 16 oz', 'Drinks', 1.29, 0.35, 48, 12], ['Cola Can 12 oz', 'Drinks', 1.25, 0.55, 36, 12], ['Lemon Lime Soda 20 oz', 'Drinks', 2.19, 1.05, 4, 6],
  ['Orange Juice 12 oz', 'Drinks', 2.49, 1.30, 14, 6], ['Iced Tea Bottle', 'Drinks', 1.99, 0.90, 22, 8], ['Energy Drink 16 oz', 'Drinks', 2.99, 1.65, 18, 8],
  ['Potato Chips', 'Snacks', 1.89, 0.95, 25, 8], ['Chocolate Bar', 'Snacks', 1.49, 0.75, 40, 10], ['Salted Peanuts', 'Snacks', 1.59, 0.70, 3, 5],
  ['Granola Bar', 'Snacks', 0.99, 0.45, 30, 10], ['Gummy Bears', 'Snacks', 1.79, 0.85, 16, 6], ['Chewing Gum', 'Snacks', 1.19, 0.55, 33, 10],
  ['Sandwich Bread', 'Grocery', 3.29, 1.90, 7, 4], ['Milk Half Gallon', 'Grocery', 3.49, 2.35, 9, 4], ['Instant Noodles', 'Grocery', 0.89, 0.40, 45, 12],
  ['Paper Towels', 'Household', 2.79, 1.60, 2, 4], ['Dish Soap', 'Household', 3.19, 1.75, 11, 4], ['AA Batteries 4 Pack', 'Household', 5.99, 3.10, 8, 3],
  ['Trash Bags', 'Household', 4.49, 2.40, 1, 3], ['Lighter', 'Household', 1.99, 0.80, 27, 10]
];
// days ago, time of day (0 = start of the day or midnight today, 1 = end of the day or right now), [item number, quantity]...
const SALES = [
  [3, .30, [0, 2], [6, 1]], [3, .55, [13, 1], [12, 1]], [3, .80, [1, 2], [7, 2], [9, 1]],
  [2, .25, [5, 1], [8, 1]], [2, .50, [16, 1], [15, 1], [18, 1]], [2, .78, [2, 2], [10, 1]],
  [1, .35, [14, 4], [0, 1]], [1, .60, [17, 1], [19, 1]], [1, .85, [3, 1], [12, 1], [13, 1]],
  [0, .25, [4, 2], [11, 1]], [0, .50, [6, 2], [1, 2]], [0, .75, [7, 1], [19, 1]]
];
const REFUND_OF = 7;   // the batteries sale from yesterday is brought back today

function build(app, now) {
  const S = { settings: null, mixmatch: [], users: [] };
  let items = [];
  const F = app.screen(S, sku => items.find(p => p.sku === sku));
  const { r2, uid } = F;
  const st = F.defaultSettings();
  st.storeName = 'Sample Corner Shop'; st.address = '100 Example Street (made-up demo store)'; st.ebtSetup = 1; st.ebtItemOnly = 1;
  st.taxGroups[0].rate = TAX; st.categories = CATS.map(([name, color]) => ({ name, color }));
  S.settings = st;
  items = ITEMS.map(([name, cat, price, cost, stock, low], i) => F.ensureItem({ ...F.blankItem('DEMO' + String(i + 1).padStart(2, '0')), name, label: name, cat, price, cost, stock, low }));
  const pins = []; while (pins.length < 2) { const p = String(crypto.randomInt(1000, 10000)); if (!pins.includes(p)) pins.push(p); }
  const users = [{ id: uid(), name: 'Demo Owner', pin: pins[0], role: 'admin' }, { id: uid(), name: CASHIER, pin: pins[1], role: 'cashier' }];

  const midnight = ago => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ago); return d.getTime(); };
  // today's sales fall between midnight and now; earlier days between 8 in the morning and 8 at night
  const when = (ago, f) => Math.floor(ago ? midnight(ago) + (8 + 12 * f) * 3600e3 : midnight(0) + (now - midnight(0)) * f);
  const orders = SALES.map(([ago, f, ...lines]) => {
    const cart = { lines: lines.map(([i, qty]) => { const p = items[i]; return { sku: p.sku, name: p.name, qty, price: p.price, cost: p.cost, cat: p.cat, taxes: p.taxes, inv: true }; }), discounts: [], payments: [] };
    const c = F.calc(cart), time = when(ago, f);
    const tendered = Math.ceil(c.total / 5) * 5, change = r2(tendered - c.total);   // paid with a five, ten, ... and given change
    return { id: uid(), time, user: CASHIER, label: '',
      lines: cart.lines.map((l, i) => ({ ebt: false, sku: l.sku, name: l.name, qty: l.qty, price: l.price, origPrice: l.price, cost: l.cost, cat: l.cat, taxes: l.taxes, misc: false, fee: false, inv: true, disc: r2(c.lineDisc[i]), net: r2(c.lineNet[i]), tax: r2(c.lineTax[i]), note: '' })),
      subtotal: c.subtotal, discount: c.discount, taxes: c.taxByGroup, tax: c.tax, total: c.total,
      payments: [{ type: 'Cash', amount: tendered, time }], change, status: 'paid', ageOk: false, approvals: [], ebtExempt: 0 };
  });
  const o = orders[REFUND_OF], time = when(0, .9);
  const refund = { id: uid(), time, user: CASHIER, label: '', lines: o.lines.map(l => ({ ...l, qty: -l.qty, disc: -l.disc, net: -l.net, tax: -l.tax })), subtotal: -o.subtotal, discount: -o.discount,
    taxes: o.taxes.map(x => ({ ...x, amount: -x.amount })), tax: -o.tax, total: -o.total, payments: [{ type: 'Cash', amount: -o.total, time }], change: 0, status: 'refund' };
  const all = [...orders, refund].sort((a, b) => a.time - b.time);
  all.forEach((x, i) => { x.num = st.nextOrder + i; });
  st.nextOrder += all.length;
  refund.refundOf = o.num; o.refQty = Object.fromEntries(o.lines.map((l, i) => [i, l.qty])); o.refundNums = [refund.num]; o.refundNum = refund.num; o.status = 'refunded';
  const kv = Object.fromEntries(F.KV_KEYS.map(k => [k, []]));
  kv.settings = st; kv.users = users;
  kv.historyImported = { time: now, count: 0, version: 2 };   // never pull a bundled sales history into the demo
  return { items, orders: all, kv, users };
}

/* ---------- write it ---------- */
function makeDemo({ appData, appDir, now = Date.now() }) {
  const dir = path.join(appData, DEMO);
  if (checkSafe(appData, appDir) === 'already') return { dir, made: false };
  const app = appCode(appDir), data = build(app, now);
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'data', 'pos.db'));
  try {
    const W = app.writer(db);
    W.tx(() => {
      for (const p of data.items) W.putOne('products', p);
      for (const o of data.orders) W.putOne('orders', o);
      for (const [k, v] of Object.entries(data.kv)) W.putOne('kv', v, k);
    });
  } finally { db.close(); }
  // no start-with-Windows (that would open the normal, empty store), and not locked to full screen
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ autoStart: false, kiosk: false }, null, 2));
  fs.writeFileSync(path.join(dir, 'DEMO-STORE.txt'), ['This is a MADE-UP demo store. Delete this whole folder to remove it.', '',
    ...data.users.map(u => `${u.name} PIN: ${u.pin}`), ''].join('\r\n'));
  return { dir, made: true, data };
}

/* ---------- double-click run ---------- */
function openAndShortcut(exe, dir) {
  const { spawn, spawnSync } = require('child_process');
  const env = { ...process.env, DEMO_EXE: exe, DEMO_ARG: `--user-data-dir="${dir}"` };
  delete env.ELECTRON_RUN_AS_NODE;
  const ps = "$w=New-Object -ComObject WScript.Shell; $s=$w.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Store POS DEMO.lnk')); $s.TargetPath=$env:DEMO_EXE; $s.Arguments=$env:DEMO_ARG; $s.Save()";
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { env, windowsHide: true });
  console.log(r.status === 0 ? 'A "Store POS DEMO" icon is on the desktop. Always open the demo with that icon.'
    : `The desktop icon could not be made. To open the demo again, double-click "Make demo store.cmd" again.`);
  spawn(exe, [`--user-data-dir=${dir}`], { env, detached: true, stdio: 'ignore' }).unref();
}
function main() {
  try {
    if (!process.env.APPDATA) throw new Stop('This works on a Windows computer only.');
    const appDir = path.join(path.dirname(process.execPath), 'resources', 'app');
    if (!fs.existsSync(path.join(appDir, 'main.js'))) throw new Stop('Run this with "Make demo store.cmd".');
    const r = makeDemo({ appData: process.env.APPDATA, appDir });
    if (r.made) {
      console.log(`Done. Made the demo store "Sample Corner Shop": ${r.data.items.length} items and ${r.data.orders.length} cash transactions (one is a refund).`);
      for (const u of r.data.users) console.log(`  ${u.name} - PIN ${u.pin}`);
      console.log(`(The PINs are also in DEMO-STORE.txt in ${r.dir})`);
    } else console.log('The demo store is already on this computer. It was not changed. Opening it.');
    openAndShortcut(process.execPath, r.dir);
  } catch (e) {
    console.log(e instanceof Stop ? e.message : 'Something went wrong: ' + e.message);
    process.exitCode = 1;
  }
}
module.exports = { makeDemo, checkSafe, look, appCode, DEMO, NORMAL };
if (require.main === module) main();
