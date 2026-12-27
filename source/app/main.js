'use strict';
// Store POS — Windows desktop shell.
// Data: SQLite file (pos.db) in %APPDATA%\Store POS\data
// Backups: daily compressed copies of the database in %APPDATA%\Store POS\backups (+ optional extra folder)
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const crypto = require('crypto');
const os = require('os');
const readline = require('readline');
const { pipeline } = require('stream/promises');
const { spawn } = require('child_process');

/* ---------- small-file updates: run a newer copy of the app from %APPDATA%\Store POS\app-update\current ---------- */
const UPDATE_DIR = path.join(app.getPath('userData'), 'app-update');
const ATTEMPTS = path.join(UPDATE_DIR, 'attempts.json');
const verNum = v => String(v || '0').split('.').map(n => parseInt(n, 10) || 0);
const verGt = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
if (!global.__storeposBoot) {
  global.__storeposBoot = { bundledDir: __dirname, bundledVersion: require('./package.json').version, updateDir: null, rolledBack: '' };
  let att = {}; try { att = JSON.parse(fs.readFileSync(ATTEMPTS, 'utf8')); } catch (e) { /* none */ }
  if (!att || typeof att !== 'object' || att.version) att = {}; // old single-version format
  for (const dir of ['current', 'previous']) {
    const cand = path.join(UPDATE_DIR, dir);
    let v; try { v = JSON.parse(fs.readFileSync(path.join(cand, 'package.json'), 'utf8')).version; } catch (e) { continue; }
    if (!verGt(v, global.__storeposBoot.bundledVersion)) continue;
    if ((att[v] || 0) >= 2) { global.__storeposBoot.rolledBack = global.__storeposBoot.rolledBack || v; continue; } // failed to start twice
    att[v] = (att[v] || 0) + 1; try { fs.writeFileSync(ATTEMPTS, JSON.stringify(att)); } catch (e) { /* ignore */ }
    global.__storeposBoot.updateDir = cand;
    try { require(path.join(cand, 'main.js')); }
    catch (err) { // broken update: remember it and restart (falls back to the previous working version)
      att[v] = 99; try { fs.writeFileSync(ATTEMPTS, JSON.stringify(att)); } catch (e) { /* ignore */ }
      app.relaunch(); app.exit(0);
    }
    return; // the updated copy runs the app
  }
}
const BOOT = global.__storeposBoot;
const ASSET = name => { const a = path.join(__dirname, name); return fs.existsSync(a) ? a : path.join(BOOT.bundledDir, name); };

process.removeAllListeners('warning'); // hide the "SQLite is experimental" notice
const { DatabaseSync } = require('node:sqlite');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const USER = app.getPath('userData');
const DATA_DIR = path.join(USER, 'data');
const DB_FILE = path.join(DATA_DIR, 'pos.db');
const BACKUP_DIR = path.join(USER, 'backups');
const CFG_FILE = path.join(USER, 'config.json');
const FIRST_RUN = ASSET('first-run-data.json');
const HISTORY_FILE = ASSET('first-run-history.jsonl.gz');
const KEEP_BACKUPS = 14;
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

/* ---------- machine config ---------- */
const CFG_DEFAULT = { updateUrl: 'https://raw.githubusercontent.com/atrivedi85/storepos-updates/main/latest.json', labelPrinter: '', rcptConn: 'driver', cmdSet: 'escpos', cols: 48, cut: true, feed: 4, drawerPin: 2, netHost: '', netPort: 9100, comPort: '', comBaud: 9600, comFlow: 'none', scanCom: '', scanBaud: 9600, reportPrinter: '', printer: '', paper: 80, drawerOnCash: true, drawerMode: 'raw', kiosk: true, autoStart: true, backupDir: '', lastBackup: 0, lastBackupFile: '', lastBackupError: '' };
let cfg = { ...CFG_DEFAULT };
try { cfg = { ...CFG_DEFAULT, ...JSON.parse(fs.readFileSync(CFG_FILE, 'utf8')) }; } catch (e) { /* first run */ }
function saveCfg() {
  const tmp = CFG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2));
  fs.renameSync(tmp, CFG_FILE);
}

/* ---------- database ---------- */
const db = new DatabaseSync(DB_FILE);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
  CREATE TABLE IF NOT EXISTS products(sku TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, time INTEGER, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS order_lines(order_id TEXT NOT NULL, time INTEGER, sku TEXT, qty REAL, net REAL, cost REAL, cat TEXT);
  CREATE INDEX IF NOT EXISTS orders_time ON orders(time);
  CREATE INDEX IF NOT EXISTS lines_order ON order_lines(order_id);
  CREATE INDEX IF NOT EXISTS lines_sku_time ON order_lines(sku, time);`);
// v1.1 columns (added to databases created by v1.0)
const ocols = db.prepare('PRAGMA table_info(orders)').all().map(c => c.name);
if (!ocols.includes('num')) db.exec('ALTER TABLE orders ADD COLUMN num INTEGER');
if (!ocols.includes('status')) db.exec('ALTER TABLE orders ADD COLUMN status TEXT');
if (!ocols.includes('total')) db.exec('ALTER TABLE orders ADD COLUMN total REAL');
db.exec('CREATE INDEX IF NOT EXISTS orders_num ON orders(num)');

const Q = {
  products: {
    all: db.prepare('SELECT data FROM products'),
    put: db.prepare('INSERT OR REPLACE INTO products(sku,data) VALUES(?,?)'),
    del: db.prepare('DELETE FROM products WHERE sku=?'),
    clear: db.prepare('DELETE FROM products')
  },
  orders: {
    all: db.prepare('SELECT data FROM orders ORDER BY time'),
    put: db.prepare('INSERT OR REPLACE INTO orders(id,time,num,status,total,data) VALUES(?,?,?,?,?,?)'),
    del: db.prepare('DELETE FROM orders WHERE id=?'),
    clear: db.prepare('DELETE FROM orders')
  },
  kv: {
    all: db.prepare('SELECT data FROM kv'),
    get: db.prepare('SELECT data FROM kv WHERE key=?'),
    put: db.prepare('INSERT OR REPLACE INTO kv(key,data) VALUES(?,?)'),
    del: db.prepare('DELETE FROM kv WHERE key=?'),
    clear: db.prepare('DELETE FROM kv')
  }
};
const L = {
  del: db.prepare('DELETE FROM order_lines WHERE order_id=?'),
  ins: db.prepare('INSERT INTO order_lines(order_id,time,sku,qty,net,cost,cat) VALUES(?,?,?,?,?,?,?)'),
  clear: db.prepare('DELETE FROM order_lines')
};
function putOrder(o) {
  const id = String(o.id), time = Number(o.time) || 0;
  Q.orders.put.run(id, time, Number(o.num) || null, String(o.status || ''), Number(o.total) || 0, JSON.stringify(o));
  L.del.run(id);
  if (o.status !== 'void') for (const l of o.lines || []) {
    if (l.fee) continue;
    L.ins.run(id, time, String(l.sku ?? ''), Number(l.qty) || 0, Number(l.net) || 0, (Number(l.cost) || 0) * (Number(l.qty) || 0), String(l.cat || ''));
  }
}
function putOne(store, val, key) {
  if (store === 'kv') return Q.kv.put.run(String(key), JSON.stringify(val === undefined ? null : val));
  if (store === 'orders') return putOrder(val);
  return Q.products.put.run(String(val.sku), JSON.stringify(val));
}
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
const parseRows = rows => rows.map(r => JSON.parse(r.data));
/* ---------- change log for linked tablets (one row per changed record, newest seq wins) ---------- */
db.exec(`CREATE TABLE IF NOT EXISTS changes(seq INTEGER PRIMARY KEY AUTOINCREMENT, store TEXT NOT NULL, key TEXT NOT NULL, origin TEXT);
  CREATE INDEX IF NOT EXISTS changes_sk ON changes(store, key);`);
const LOCAL_KV = ['cart', 'held', 'license', 'trialStart'];   // never shared between registers
const CH = { del: db.prepare('DELETE FROM changes WHERE store=? AND key=?'), ins: db.prepare('INSERT INTO changes(store,key,origin) VALUES(?,?,?)') };
function recordChange(store, key, origin) {
  if (store === 'kv' && LOCAL_KV.includes(String(key))) return;
  CH.del.run(store, String(key)); CH.ins.run(store, String(key), origin || 'pc');
  cloudBump();
}
function keyOf(store, val, key) { return store === 'kv' ? key : store === 'orders' ? val.id : val.sku; }
ipcMain.handle('db', (e, op, store, a, b) => {
  if (!Q[store]) throw new Error('Unknown store ' + store);
  switch (op) {
    case 'all': return parseRows(Q[store].all.all());
    case 'get': { const r = Q.kv.get.get(String(a)); return r ? JSON.parse(r.data) : undefined; }
    case 'put': tx(() => { queueOut(store, a, b); putOne(store, a, b); recordChange(store, keyOf(store, a, b)); }); linkKick(); return true;
    case 'putMany': tx(() => (a || []).forEach(v => { queueOut(store, v); putOne(store, v); recordChange(store, keyOf(store, v)); })); linkKick(); return true;
    case 'del': tx(() => { queueOutDel(store, a); Q[store].del.run(String(a)); if (store === 'orders') L.del.run(String(a)); recordChange(store, a); }); linkKick(); return true;
    case 'clear': Q[store].clear.run(); if (store === 'orders') L.clear.run(); bumpEpoch(); return true;
    default: throw new Error('Unknown op ' + op);
  }
});
// one-time: fill order_lines for orders saved by v1.0
if (db.prepare('SELECT COUNT(*) n FROM order_lines').get().n === 0 && db.prepare('SELECT COUNT(*) n FROM orders').get().n > 0) {
  tx(() => { for (const r of Q.orders.all.all()) putOrder(JSON.parse(r.data)); });
}
ipcMain.handle('firstRunData', () => {
  try { return JSON.parse(fs.readFileSync(FIRST_RUN, 'utf8')); } catch (e) { return null; }
});

/* ---------- order history queries (all done here so 190k+ orders never load into the screen) ---------- */
function rowsIn(sql, params) { const st = db.prepare(sql); return typeof st.iterate === 'function' ? st.iterate(...params) : st.all(...params); }
const H = {};
const handle = (name, fn) => { H[name] = fn; ipcMain.handle(name, (e, ...a) => viaHost(name, a, () => fn(e, ...a))); };
handle('ordersQuery', (e, { a, b, q, sku, status, limit = 400 }) => {
  q = String(q || '').trim();
  let where = 'time BETWEEN ? AND ?', params = [a, b], item = null;
  if (sku) {
    // every transaction that sold this item, all time, newest first
    const skus = [...new Set([String(sku), String(q)].filter(Boolean))];
    const ph = skus.map(() => '?').join(',');
    where = `id IN (SELECT order_id FROM order_lines WHERE sku IN (${ph}))`; params = skus;
    const st = db.prepare(`SELECT MAX(time) last, MIN(time) first, COALESCE(SUM(qty),0) qty, COUNT(DISTINCT order_id) n FROM order_lines WHERE sku IN (${ph}) AND qty > 0`).get(...skus);
    const d30 = db.prepare(`SELECT COALESCE(SUM(qty),0) q FROM order_lines WHERE sku IN (${ph}) AND time >= ?`).get(...skus, Date.now() - 30 * 86400000);
    item = { sku, last: st.last, first: st.first, qty: st.qty, orders: st.n, qty30: d30.q };
  } else if (/^\d{4}$/.test(q)) { where = '(num = ? OR data LIKE ?)'; params = [Number(q), `%"last4":"${q}"%`]; }   // order # or card last 4
  else if (/^\d{1,7}$/.test(q)) { where = 'num = ?'; params = [Number(q)]; }
  else if (q) { where += ' AND data LIKE ?'; params.push('%' + q.replace(/[%_"]/g, '') + '%'); }
  if (Array.isArray(status) && status.length) { where = `(${where}) AND status IN (${status.map(() => '?').join(',')})`; params.push(...status.map(String)); }
  const agg = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(total),0) s FROM orders WHERE ${where}`).get(...params);
  const rows = db.prepare(`SELECT data FROM orders WHERE ${where} ORDER BY time DESC LIMIT ?`).all(...params, limit);
  return { count: agg.n, total: agg.s, rows: parseRows(rows), item };
});
/* ---------- owner: find and permanently delete transactions (store PC only; stock is NOT changed) ---------- */
function findWhere(f) {
  let where = 'time BETWEEN ? AND ?'; const params = [Number(f.a) || 0, Number(f.b) || 9e15];
  const st = { sales: ['paid', 'refunded'], refunds: ['refund'], voids: ['void'] }[f.kind];
  if (st) { where += ` AND status IN (${st.map(() => '?').join(',')})`; params.push(...st); }
  const pay = String(f.pay || '');
  if (pay) { where += ' AND data LIKE ?'; params.push('%"type":"' + pay.replace(/[%_"]/g, '') + (pay === 'EBT' ? '%' : '"%')); }
  const x = Number(f.amt), y = Number(f.amt2);
  if (f.amtOp === 'gt' && !isNaN(x)) { where += ' AND total > ?'; params.push(x); }
  else if (f.amtOp === 'lt' && !isNaN(x)) { where += ' AND total < ?'; params.push(x); }
  else if (f.amtOp === 'eq' && !isNaN(x)) { where += ' AND ABS(total - ?) < 0.005'; params.push(x); }
  else if (f.amtOp === 'between' && !isNaN(x) && !isNaN(y)) { where += ' AND total BETWEEN ? AND ?'; params.push(Math.min(x, y), Math.max(x, y)); }
  const q = String(f.q || '').trim();
  if (/^\d{1,7}$/.test(q)) { where += ' AND (num = ? OR data LIKE ?)'; params.push(Number(q), `%"last4":"${q}"%`); }
  else if (q) { where += ' AND data LIKE ?'; params.push('%' + q.replace(/[%_"]/g, '') + '%'); }
  return { where, params };
}
const FIND_SORT = { new: 'time DESC', old: 'time ASC', high: 'total DESC, time DESC', low: 'total ASC, time DESC' };
ipcMain.handle('ordersFind', (e, f) => {
  if (linkCfg()) return { error: 'linked' };
  f = f || {}; const { where, params } = findWhere(f);
  const agg = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(total),0) s FROM orders WHERE ${where}`).get(...params);
  const ids = db.prepare(`SELECT id FROM orders WHERE ${where}`).all(...params).map(r => r.id);
  const rows = db.prepare(`SELECT id, total, data FROM orders WHERE ${where} ORDER BY ${FIND_SORT[f.sort] || FIND_SORT.new} LIMIT ?`).all(...params, Math.min(2000, Number(f.limit) || 1000))
    .map(r => { const o = JSON.parse(r.data); return { id: o.id, num: o.num, time: o.time, total: o.total, status: o.status, user: o.user, label: o.label || '', pay: [...new Set((o.payments || []).map(p => p.type + (p.last4 ? ' ••' + p.last4 : '')))].join(', '), items: (o.lines || []).filter(l => !l.fee).length }; });
  return { count: agg.n, total: agg.s, ids, rows };
});
ipcMain.handle('ordersDelete', (e, ids) => {
  if (linkCfg()) throw new Error('Delete transactions on the store PC (this computer is linked to it).');
  ids = (Array.isArray(ids) ? ids : []).map(String);
  let n = 0;
  tx(() => { for (const id of ids) { const r = Q.orders.del.run(id); L.del.run(id); if (r.changes) { n++; recordChange('orders', id); } } });
  linkKick();
  return { deleted: n };
});
handle('orderGet', (e, id) => { const r = db.prepare('SELECT data FROM orders WHERE id=?').get(String(id)); return r ? JSON.parse(r.data) : null; });
handle('report', (e, a, b) => {
  const R = { n: 0, refN: 0, refunds: 0, gross: 0, disc: 0, tax: 0, total: 0, tend: {}, cats: {}, items: {}, taxes: {}, cost: 0 };
  for (const row of rowsIn('SELECT data FROM orders WHERE time BETWEEN ? AND ?', [a, b])) {
    const o = JSON.parse(row.data);
    if (o.status === 'void') continue;
    if (o.status === 'refund') { R.refN++; R.refunds += o.total; } else R.n++;
    R.gross += o.subtotal || 0; R.disc += o.discount || 0; R.tax += o.tax || 0; R.total += o.total || 0;
    for (const p of o.payments || []) R.tend[p.type] = (R.tend[p.type] || 0) + p.amount;
    if (o.change) R.tend.Cash = (R.tend.Cash || 0) - o.change;
    for (const t of o.taxes || []) R.taxes[t.name] = (R.taxes[t.name] || 0) + t.amount;
    for (const l of o.lines || []) {
      const c = l.fee ? 'Fees' : (l.cat || 'Other'), cost = (l.cost || 0) * l.qty;
      const k = R.cats[c] = R.cats[c] || { qty: 0, sales: 0, cost: 0 };
      k.qty += l.qty; k.sales += l.net; k.cost += cost; R.cost += cost;
      if (!l.fee) {
        const key = l.sku + '|' + l.name;
        const it = R.items[key] = R.items[key] || { sku: l.sku, name: l.name, cat: l.cat, qty: 0, sales: 0, cost: 0 };
        it.qty += l.qty; it.sales += l.net; it.cost += cost;
      }
    }
  }
  R.net = R.gross - R.disc;
  return R;
});
// per-day totals for Accounting (one pass over the range)
const CARD_TENDERS = ['Credit', 'Debit'];
handle('reportDaily', (e, a, b) => {
  const days = {};
  const key = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  for (const row of rowsIn('SELECT data FROM orders WHERE time BETWEEN ? AND ?', [a, b])) {
    const o = JSON.parse(row.data);
    if (o.status === 'void') continue;
    const D = days[key(o.time)] = days[key(o.time)] || { n: 0, refN: 0, refunds: 0, gross: 0, disc: 0, tax: 0, total: 0, cost: 0, card: 0 };
    if (o.status === 'refund') { D.refN++; D.refunds += o.total || 0; } else D.n++;
    D.gross += o.subtotal || 0; D.disc += o.discount || 0; D.tax += o.tax || 0; D.total += o.total || 0;
    for (const p of o.payments || []) if (CARD_TENDERS.includes(p.type)) D.card += p.amount || 0;
    for (const l of o.lines || []) D.cost += (l.cost || 0) * (l.qty || 0);
  }
  return days;
});
handle('itemMonthly', (e, sku) => {
  const y = new Date().getFullYear();
  const start = new Date(y - 1, 0, 1).getTime();
  const rows = db.prepare(`SELECT CAST(strftime('%Y', time/1000, 'unixepoch', 'localtime') AS INTEGER) y, CAST(strftime('%m', time/1000, 'unixepoch', 'localtime') AS INTEGER) m, SUM(qty) q
    FROM order_lines WHERE sku=? AND time>=? GROUP BY y, m`).all(String(sku), start);
  const cur = Array(12).fill(0), prev = Array(12).fill(0);
  for (const r of rows) (r.y === y ? cur : prev)[r.m - 1] = Math.round(r.q * 100) / 100;
  return { cur, prev };
});
handle('stats', () => {
  const o = db.prepare('SELECT COUNT(*) n, MIN(time) first FROM orders').get();
  return { orders: o.n, firstOrder: o.first, products: db.prepare('SELECT COUNT(*) n FROM products').get().n, history: historyState };
});

/* ---------- one-time import of the old POS sales history (bundled file) ---------- */
let historyState = { running: false, done: 0, total: 0, finished: false, error: '' };
function send(ch, msg) { if (win && !win.isDestroyed()) win.webContents.send(ch, msg); }
const HISTORY_VERSION = 2;
function mergeLast4(o) {
  const r = db.prepare('SELECT data FROM orders WHERE id=?').get(String(o.id));
  if (!r) { putOrder(o); return; }
  const cur = JSON.parse(r.data); let changed = false;
  (o.payments || []).forEach((p, i) => { const c = (cur.payments || [])[i]; if (p.last4 && c && c.type === p.type && !c.last4) { c.last4 = p.last4; changed = true; } });
  if (changed) putOrder(cur);
}
async function importHistory(file, upgrade = false) {
  if (historyState.running) return historyState;
  historyState = { running: true, done: 0, total: 0, finished: false, error: '' };
  try {
    const meta = file + '.count';
    try { historyState.total = Number(fs.readFileSync(meta, 'utf8')) || 0; } catch (e) { /* unknown */ }
    const rl = readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity });
    let batch = [];
    const flush = () => { const b = batch; batch = []; tx(() => b.forEach(upgrade ? mergeLast4 : putOrder)); historyState.done += b.length; send('history', historyState); };
    for await (const line of rl) {
      if (!line.trim()) continue;
      batch.push(JSON.parse(line));
      if (batch.length >= 2000) { flush(); await new Promise(r => setImmediate(r)); }
    }
    if (batch.length) flush();
    Q.kv.put.run('historyImported', JSON.stringify({ time: Date.now(), count: historyState.done, file: path.basename(file), version: HISTORY_VERSION }));
    historyState.finished = true;
  } catch (e) {
    historyState.error = e.message;
  }
  historyState.running = false;
  send('history', historyState);
  return historyState;
}
function maybeImportHistory() {
  if (!fs.existsSync(HISTORY_FILE)) return;
  const done = Q.kv.get.get('historyImported');
  if (done) { const v = (JSON.parse(done.data) || {}).version || 1; if (v < HISTORY_VERSION) importHistory(HISTORY_FILE, true); return; }
  if (!db.prepare('SELECT COUNT(*) n FROM products').get().n) { setTimeout(maybeImportHistory, 5000); return; } // wait for first-run items
  importHistory(HISTORY_FILE);
}
ipcMain.handle('historyState', () => historyState);

/* ---------- backups (compressed copy of the whole database) ---------- */
function prune(dir) {
  try {
    const files = fs.readdirSync(dir).filter(f => /^pos-backup-.*\.(json|db\.gz)$/.test(f)).sort();
    files.slice(0, Math.max(0, files.length - KEEP_BACKUPS)).forEach(f => fs.unlinkSync(path.join(dir, f)));
  } catch (e) { /* ignore */ }
}
let backupRunning = false;
async function backupNow() {
  if (backupRunning) return { ok: false, errors: ['A backup is already running'] };
  if (historyState.running) return { ok: false, errors: ['Wait until the sales history import finishes'] };
  backupRunning = true;
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const name = `pos-backup-${stamp}.db.gz`;
  const snap = path.join(DATA_DIR, 'snapshot.tmp.db');
  const errors = [];
  try {
    try { fs.unlinkSync(snap); } catch (e) { /* none */ }
    db.exec(`VACUUM INTO '${snap.replace(/'/g, "''")}'`);
    const dirs = [BACKUP_DIR];
    if (cfg.backupDir) dirs.push(cfg.backupDir);
    for (const d of dirs) {
      try {
        fs.mkdirSync(d, { recursive: true });
        const tmp = path.join(d, name + '.tmp');
        await pipeline(fs.createReadStream(snap), zlib.createGzip({ level: 6 }), fs.createWriteStream(tmp));
        fs.renameSync(tmp, path.join(d, name));
        prune(d);
      } catch (e) { errors.push(`${d}: ${e.message}`); }
    }
  } catch (e) { errors.push(e.message); }
  try { fs.unlinkSync(snap); } catch (e) { /* none */ }
  backupRunning = false;
  cfg.lastBackup = Date.now(); cfg.lastBackupFile = name; cfg.lastBackupError = errors.join('; ');
  saveCfg();
  return { ok: !errors.length, file: name, errors, time: cfg.lastBackup };
}
function maybeBackup() {
  if (!Q.kv.get.get('settings')) return; // store not set up yet — nothing to back up
  if (Date.now() - (cfg.lastBackup || 0) > 20 * 3600 * 1000) backupNow().catch(() => {});
}
ipcMain.handle('backupNow', () => backupNow());
ipcMain.handle('chooseBackupDir', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose an extra backup folder (USB stick, OneDrive, etc.)', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return cfg.backupDir;
  cfg.backupDir = r.filePaths[0]; saveCfg();
  return cfg.backupDir;
});
ipcMain.handle('addPrinter', () => { if (process.platform !== 'win32') return false; win.setKiosk(false); win.minimize(); shell.openExternal('ms-settings:printers'); return true; });
const INVOICE_DIR = path.join(DATA_DIR, 'invoices');
ipcMain.handle('saveInvoiceFile', (e, { name, bytes }) => {
  fs.mkdirSync(INVOICE_DIR, { recursive: true });
  const safe = String(name || 'invoice').replace(/[^\w.\- ]+/g, '_').slice(-80);
  const f = path.join(INVOICE_DIR, Date.now() + '-' + safe);
  fs.writeFileSync(f, Buffer.from(bytes)); return { path: f };
});
ipcMain.handle('openPath', (e, f) => { f = path.resolve(String(f || '')); if (!f.startsWith(INVOICE_DIR + path.sep)) return 'not allowed'; win.setKiosk(false); return shell.openPath(f); });
ipcMain.handle('showFile', (e, f) => { win.setKiosk(false); win.minimize(); shell.showItemInFolder(f); });
ipcMain.handle('openFolder', (e, which) => shell.openPath(which === 'backups' ? BACKUP_DIR : which === 'extra' && cfg.backupDir ? cfg.backupDir : DATA_DIR));
ipcMain.handle('restoreDb', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Pick a Store POS backup', defaultPath: BACKUP_DIR, filters: [{ name: 'Store POS backup', extensions: ['gz'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  const tmp = path.join(DATA_DIR, 'restore.tmp.db');
  try {
    await pipeline(fs.createReadStream(r.filePaths[0]), zlib.createGunzip(), fs.createWriteStream(tmp));
    const t = new DatabaseSync(tmp);
    const n = t.prepare('SELECT COUNT(*) n FROM products').get().n; t.close();
    if (!n) throw new Error('That backup has no items in it');
  } catch (e) { try { fs.unlinkSync(tmp); } catch (x) { /* none */ } return { ok: false, error: e.message }; }
  const ok = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Restore and restart'], defaultId: 0, cancelId: 0, message: 'Replace ALL current data with this backup?', detail: path.basename(r.filePaths[0]) });
  if (ok.response !== 1) { fs.unlinkSync(tmp); return { ok: false, canceled: true }; }
  db.close();
  const keep = DB_FILE + '.before-restore';
  try { fs.copyFileSync(DB_FILE, keep); } catch (e) { /* none */ }
  for (const f of [DB_FILE + '-wal', DB_FILE + '-shm']) { try { fs.unlinkSync(f); } catch (e) { /* none */ } }
  fs.renameSync(tmp, DB_FILE);
  bumpEpoch();
  quitting = true; app.relaunch(); app.exit(0);
  return { ok: true };
});

/* ---------- license keys (Ed25519-signed; only the License Maker's private key can create them) ---------- */
const LIC_PUB = crypto.createPublicKey({ key: Buffer.from('MCowBQYDK2VwAyEAChLk2xj5iczD4MkE2RBkAppOTPz5qaThemEoawP+iro=', 'base64'), format: 'der', type: 'spki' });
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function b32decode(str) {
  const clean = String(str || '').toUpperCase().replace(/^SPOS/, '').replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  let bits = 0, val = 0; const out = [];
  for (const ch of clean) { const i = B32.indexOf(ch); if (i < 0) throw new Error('bad character'); val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
// Second trusted key (1.24): licenses made on trivedipos.com/account are signed by the website's own key (cloud/src/poscode.js). Only its public half is here.
const LIC_PUB2 = crypto.createPublicKey({ key: Buffer.from('MCowBQYDK2VwAyEA5rwcwgAItrMJB/YrXiJ28i0HPJ5qV/NUPQVirlMBI/s=', 'base64'), format: 'der', type: 'spki' });
function verifyKey(key) {
  try {
    const raw = b32decode(key);
    if (raw.length < 70) return { ok: false, error: 'That license key is too short — check it was copied completely' };
    const n = raw.readUInt16BE(0), payload = raw.subarray(2, 2 + n), sig = raw.subarray(2 + n, 2 + n + 64);
    if (sig.length !== 64 || !(crypto.verify(null, payload, LIC_PUB, sig) || crypto.verify(null, payload, LIC_PUB2, sig))) return { ok: false, error: 'That license key is not valid' };
    return { ok: true, data: JSON.parse(payload.toString('utf8')) };
  } catch (e) { return { ok: false, error: 'That license key is not valid' }; }
}
let MACHINE_ID = '';
function machineId() {
  if (MACHINE_ID) return MACHINE_ID;
  let base = os.hostname();
  if (process.platform === 'win32') {
    try { const r = require('child_process').execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { windowsHide: true, encoding: 'utf8' }); const m = r.match(/MachineGuid\s+REG_SZ\s+(\S+)/i); if (m) base = m[1]; } catch (e) { /* fall back to computer name */ }
  }
  const h = crypto.createHash('sha256').update('storepos:' + base).digest();
  let s2 = ''; for (let i = 0; i < 10; i++) s2 += B32[h[i] & 31];
  return (MACHINE_ID = s2.slice(0, 5) + '-' + s2.slice(5));
}
const TRIAL_DAYS = 14, GRACE_DAYS = 7, DAY = 86400000;
function licenseState() {
  const now = Date.now();
  const kvGet = k => { const r = Q.kv.get.get(k); return r ? JSON.parse(r.data) : null; };
  if (!kvGet('settings')) return { status: 'setup', locked: false, machine: machineId() };
  let trial = Math.min(Number(kvGet('trialStart')) || now, Number(cfg.trialStart) || now);
  if (!kvGet('trialStart')) Q.kv.put.run('trialStart', JSON.stringify(trial));
  if (!cfg.trialStart) { cfg.trialStart = trial; saveCfg(); }
  const key = kvGet('license');
  const base = { machine: machineId() };
  if (key) {
    const v = verifyKey(key);
    if (v.ok) {
      const d = v.data;
      if (d.m && d.m.toUpperCase() !== base.machine) return { ...base, status: 'wrongpc', locked: true, customer: d.c, id: d.id, error: `This license is for computer ${d.m}. This computer is ${base.machine}.` };
      if (d.e) {
        const end = new Date(d.e + 'T23:59:59').getTime();
        if (now > end + GRACE_DAYS * DAY) return { ...base, status: 'expired', locked: true, customer: d.c, id: d.id, expires: d.e };
        if (now > end) return { ...base, status: 'grace', locked: false, customer: d.c, id: d.id, expires: d.e, daysLeft: Math.ceil((end + GRACE_DAYS * DAY - now) / DAY) };
        return { ...base, status: 'licensed', locked: false, customer: d.c, id: d.id, expires: d.e, daysLeft: Math.ceil((end - now) / DAY) };
      }
      return { ...base, status: 'licensed', locked: false, customer: d.c, id: d.id, expires: '' };
    }
  }
  const left = Math.ceil((trial + TRIAL_DAYS * DAY - now) / DAY);
  return left > 0 ? { ...base, status: 'trial', locked: false, daysLeft: left } : { ...base, status: 'trialover', locked: true, daysLeft: 0 };
}
ipcMain.handle('licenseState', () => licenseState());
// A short code (TRV-XXXX-XXXX, 1.23): trivedipos.com swaps it for the long key, which is then checked and kept exactly like a typed one. Needs the internet once.
const isShortCode = k => { const t = String(k || '').toUpperCase().replace(/[^0-9A-Z]/g, ''); return t.length > 0 && t.length <= 16 && !t.startsWith('SPOS'); };
async function redeemShortCode(code) {
  const { net } = require('electron'); let r;
  try { r = await net.fetch(CLOUD_URL + '/api/poscode/redeem', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-ld': '1' }, body: JSON.stringify({ code: String(code).trim() }), cache: 'no-store' }); }
  catch (er) { return { ok: false, error: 'A short code needs the internet once. Connect this computer to the internet and try again, or use the long key or the license file.' }; }
  let d = {}; try { d = await r.json(); } catch (er) { /* not JSON */ }
  if (!r.ok || !d.key) return { ok: false, error: d.error || (r.status === 404 ? 'That code is not right. Check it and try again.' : 'The license server could not be reached just now. Try again in a minute, or use the long key or the license file.') };
  return { ok: true, key: String(d.key) };
}
ipcMain.handle('setLicense', async (e, key) => {
  if (isShortCode(key)) { const r = await redeemShortCode(key); if (!r.ok) return r; key = r.key; }
  const v = verifyKey(key);
  if (!v.ok) return { ok: false, error: v.error };
  if (v.data.m && v.data.m.toUpperCase() !== machineId()) return { ok: false, error: `This license is locked to computer ${v.data.m}, but this computer is ${machineId()}.` };
  Q.kv.put.run('license', JSON.stringify(String(key).trim()));
  return { ok: true, state: licenseState() };
});
ipcMain.handle('loadLicenseFile', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Pick the license file', defaultPath: app.getPath('downloads'), filters: [{ name: 'Store POS license', extensions: ['poslicense', 'txt'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  const text = fs.readFileSync(r.filePaths[0], 'utf8'); const m = text.match(/SPOS[-0-9A-Z\s]+/i);
  return m ? { ok: true, key: m[0].replace(/\s+/g, '') } : { ok: false, error: 'No license key found in that file' };
});

/* ---------- config / app ---------- */
ipcMain.handle('getConfig', () => ({ ...cfg, appVersion: require('./package.json').version, bundledVersion: BOOT.bundledVersion, runningUpdate: !!BOOT.updateDir, rolledBack: BOOT.rolledBack, hasPrevious: fs.existsSync(path.join(UPDATE_DIR, 'previous')) || !!BOOT.updateDir, dataDir: DATA_DIR, backupRoot: BACKUP_DIR, version: app.getVersion(), platform: process.platform, custScreens: cdScreens().map(d => ({ id: d.id, name: d.name, register: d.register })) }));
ipcMain.handle('setConfig', (e, patch) => {
  const allowed = ['printer', 'paper', 'drawerOnCash', 'drawerMode', 'kiosk', 'autoStart', 'reportPrinter', 'rcptConn', 'cmdSet', 'cols', 'cut', 'feed', 'drawerPin', 'netHost', 'netPort', 'comPort', 'comBaud', 'comFlow', 'scanCom', 'scanBaud', 'labelPrinter', 'updateUrl', 'custDisplay', 'custDisplayId', 'termEnabled', 'termDriver', 'termIp', 'termPort', 'termCancelPort', 'termFraming', 'termTimeoutSec', 'termDemoSurchargePct', 'termProtocol', 'termPaxVersion', 'termPaxReceipt'];
  for (const k of Object.keys(patch || {})) if (allowed.includes(k)) cfg[k] = patch[k];
  saveCfg();
  if ('kiosk' in patch && win) { win.setKiosk(!!cfg.kiosk); if (!cfg.kiosk) win.setFullScreen(true); }
  if ('autoStart' in patch) applyAutoStart();
  if ('custDisplay' in patch || 'custDisplayId' in patch) cdSync();
  if ('scanCom' in patch || 'scanBaud' in patch) startScanner();
  return cfg;
});
/* ---------- card terminal (PAX A35 etc.): see terminal.js and README "Card terminal". Settings are per PC (cfg), never synced ---------- */
let termMgr = null;
try { termMgr = require('./terminal').createManager(() => cfg); } catch (e) { console.error('terminal.js not loaded:', e.message); }
const termCall = name => async (e, o) => {
  if (!termMgr) return { ok: false, message: 'Card terminal support is not installed in this version.' };
  try { return await termMgr[name](o); } catch (err) { return { ok: false, message: String(err && err.message || err) }; }
};
for (const n of ['test', 'sale', 'refund', 'void', 'settle', 'ebtBalance', 'cancel', 'status']) ipcMain.handle('term' + n[0].toUpperCase() + n.slice(1), termCall(n));
/* ---------- install / undo a small update file (.posupdate) ---------- */
const vm = require('vm');
ipcMain.handle('installUpdate', async () => {
  const guess = [cfg.lastUpdateDir, 'Y:\\Vape & Smoke Studio POS\\Updates', app.getPath('downloads')].find(d => { try { return d && fs.statSync(d).isDirectory(); } catch (e) { return false; } }) || app.getPath('downloads');
  const r = await dialog.showOpenDialog(win, { title: 'Pick a Store POS update file', defaultPath: guess, filters: [{ name: 'Store POS update', extensions: ['posupdate'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  try { cfg.lastUpdateDir = path.dirname(r.filePaths[0]); saveCfg(); } catch (e) { /* ignore */ }
  return installUpdateFile(fs.readFileSync(r.filePaths[0]));
});
async function installUpdateFile(raw) {
  let u;
  try { u = JSON.parse(zlib.gunzipSync(raw).toString('utf8')); } catch (e) { return { ok: false, error: 'That is not a Store POS update file' }; }
  if (u.format !== 'storepos-update' || !u.version || !u.files) return { ok: false, error: 'That is not a Store POS update file' };
  const running = require('./package.json').version;
  if (!verGt(u.version, running) && !u.allowSame) return { ok: false, error: `This POS already runs version ${running} (the file is ${u.version})` };
  for (const need of ['main.js', 'preload.js', 'index.html', 'package.json']) if (!u.files[need]) return { ok: false, error: 'The update file is incomplete (' + need + ')' };
  const bufs = {};
  for (const [name, f] of Object.entries(u.files)) {
    if (name.includes('..') || path.isAbsolute(name)) return { ok: false, error: 'Bad file name in update' };
    const b = Buffer.from(f.b64, 'base64');
    if (crypto.createHash('sha256').update(b).digest('hex') !== f.sha256) return { ok: false, error: 'The update file is damaged (' + name + '). Download it again.' };
    bufs[name] = b;
  }
  try { new vm.Script('(function(){' + bufs['main.js'].toString('utf8') + '\n})', { filename: 'main.js' }); new vm.Script(bufs['preload.js'].toString('utf8'), { filename: 'preload.js' }); }
  catch (e) { return { ok: false, error: 'The update has an error and was not installed: ' + e.message }; }
  const next = path.join(UPDATE_DIR, 'next'), cur = path.join(UPDATE_DIR, 'current'), prev = path.join(UPDATE_DIR, 'previous');
  fs.rmSync(next, { recursive: true, force: true });
  for (const [name, b] of Object.entries(bufs)) { const t = path.join(next, name); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, b); }
  const ok = await dialog.showMessageBox(win, { type: 'question', buttons: ['Later', 'Restart now'], defaultId: 1, cancelId: 0, message: `Update to version ${u.version}?`, detail: (u.notes ? u.notes + '\n\n' : '') + 'Your items, sales and settings are kept. Store POS will restart.' });
  if (ok.response !== 1) { fs.rmSync(next, { recursive: true, force: true }); return { ok: false, canceled: true }; }
  try { await backupNow(); } catch (e) { /* best effort */ }
  fs.rmSync(prev, { recursive: true, force: true });
  if (fs.existsSync(cur)) fs.renameSync(cur, prev);
  fs.renameSync(next, cur);
  try { fs.unlinkSync(ATTEMPTS); } catch (e) { /* none */ }
  quitting = true; app.relaunch({ args: process.argv.slice(1).filter(a => !/\.posupdate$/i.test(a)) }); app.exit(0);
  return { ok: true };
}
// double-clicked .posupdate file (Windows passes it on the command line)
const updArg = argv => (argv || []).find(a => /\.posupdate$/i.test(a) && fs.existsSync(a));
async function openUpdateArg(argv) {
  const f = updArg(argv); if (!f || !win) return;
  const r = await installUpdateFile(fs.readFileSync(f));
  if (r && r.error) dialog.showMessageBox(win, { type: 'error', message: 'Update not installed', detail: r.error });
}
/* optional online updates: Settings → Software update → update address (a latest.json manifest) */
let onlineUpdate = null;
const BUILTIN_UPDATE_URL = 'https://raw.githubusercontent.com/atrivedi85/storepos-updates/main/latest.json';
async function checkOnline(manual) {
  // the built-in address is always tried; a custom address (if someone set one) is tried too
  const urls = [...new Set([BUILTIN_UPDATE_URL, String(cfg.updateUrl || '').trim()].filter(u => /^https:\/\//i.test(u)))];
  const { net } = require('electron');
  let best = null, lastErr = '';
  for (const u of urls) {
    try {
      const res = await net.fetch(u + (u.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const m = await res.json();
      if (!m.version || !m.url) throw new Error('not a Store POS update list');
      m.base = u;
      if (!best || verGt(m.version, best.version)) best = m;
    } catch (e) { lastErr = e.message; }
  }
  if (!best) return { ok: false, error: 'Could not reach the update server (' + lastErr + '). Check the internet connection.' };
  if (/^https:\/\/([a-z0-9-]+\.)*(trivedipos\.com|workers\.dev)$/i.test(String(best.cloudUrl || '')) && cfg.cloudUrlAuto !== best.cloudUrl) { cfg.cloudUrlAuto = best.cloudUrl; saveCfg(); if (cfg.cloud && cfg.cloud.on) cloudStart(); send('lan', lanState()); }
  onlineUpdate = verGt(best.version, require('./package.json').version) ? best : null;
  if (onlineUpdate) send('updateAvailable', onlineUpdate);
  return { ok: true, available: onlineUpdate };
}
ipcMain.handle('checkUpdate', () => checkOnline(true));
ipcMain.handle('downloadUpdate', async () => {
  if (!onlineUpdate) return { ok: false, error: 'No update available' };
  try {
    const { net } = require('electron');
    const res = await net.fetch(new URL(onlineUpdate.url, onlineUpdate.base || BUILTIN_UPDATE_URL).toString() + '?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const raw = Buffer.from(await res.arrayBuffer());
    if (onlineUpdate.sha256 && crypto.createHash('sha256').update(raw).digest('hex') !== onlineUpdate.sha256) throw new Error('Download was damaged — try again');
    return installUpdateFile(raw);
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('undoUpdate', async () => {
  const cur = path.join(UPDATE_DIR, 'current'), prev = path.join(UPDATE_DIR, 'previous');
  const ok = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Go back and restart'], defaultId: 0, cancelId: 0, message: 'Go back to the previous version?', detail: 'Your items, sales and settings are kept.' });
  if (ok.response !== 1) return { ok: false, canceled: true };
  const old = path.join(UPDATE_DIR, 'removed');
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(cur)) fs.renameSync(cur, old);
  if (fs.existsSync(prev)) fs.renameSync(prev, cur);
  try { fs.unlinkSync(ATTEMPTS); } catch (e) { /* none */ }
  quitting = true; app.relaunch(); app.exit(0);
  return { ok: true };
});
ipcMain.handle('exitApp', () => { quitting = true; app.quit(); });
ipcMain.handle('printers', async () => {
  try { return (await win.webContents.getPrintersAsync()).map(p => ({ name: p.name, isDefault: !!p.isDefault })); } catch (e) { return []; }
});
function applyAutoStart() {
  if (process.platform !== 'win32') return;
  try { app.setLoginItemSettings({ openAtLogin: !!cfg.autoStart, path: process.execPath }); } catch (e) { /* ignore */ }
}

/* ---------- printing ---------- */
async function defaultPrinter() {
  if (cfg.printer) return cfg.printer;
  try { const p = (await win.webContents.getPrintersAsync()).find(x => x.isDefault); return p ? p.name : ''; } catch (e) { return ''; }
}
ipcMain.handle('print', async (e, { html, css }) => {
  const printer = await defaultPrinter();
  if (process.platform === 'win32' && !printer) return { ok: false, error: 'No printer is set up in Windows' };
  const widthMm = Number(cfg.paper) === 58 ? 58 : 80;
  const doc = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#fff}${css}</style></head><body>${html}</body></html>`;
  const pw = new BrowserWindow({ show: false, width: Math.round(widthMm * 3.78), height: 600, webPreferences: { sandbox: true, javascript: true } });
  try {
    await pw.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(doc));
    const hPx = await pw.webContents.executeJavaScript('document.body.scrollHeight');
    const heightMicrons = Math.max(50000, Math.ceil((hPx / 96) * 25400) + 8000);
    const result = await new Promise(res => pw.webContents.print({
      silent: true, printBackground: false, deviceName: printer,
      margins: { marginType: 'none' },
      pageSize: { width: widthMm * 1000, height: heightMicrons }
    }, (ok, err) => res({ ok, error: ok ? '' : String(err || 'Print failed') })));
    return { ...result, printer };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    setTimeout(() => { if (!pw.isDestroyed()) pw.destroy(); }, 1500);
  }
});

/* ---------- full-page documents (reports) on any printer, or saved as PDF ---------- */
async function loadDoc(html, css) {
  const file = path.join(os.tmpdir(), `storepos-doc-${Date.now()}.html`);
  fs.writeFileSync(file, `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${html}</body></html>`);
  const w = new BrowserWindow({ show: false, width: 900, height: 1100, webPreferences: { sandbox: true } });
  await w.loadFile(file);
  return { w, done: () => { setTimeout(() => { if (!w.isDestroyed()) w.destroy(); try { fs.unlinkSync(file); } catch (e) { /* gone */ } }, 1500); } };
}
ipcMain.handle('printDoc', async (e, { html, css, printer, landscape, copies, pageSize }) => {
  let d;
  try {
    d = await loadDoc(html, css);
    const opts = { silent: true, printBackground: true, landscape: !!landscape, copies: Math.max(1, Math.min(500, Number(copies) || 1)), pageSize: pageSize || 'Letter', margins: { marginType: pageSize ? 'none' : 'default' } };
    if (printer) opts.deviceName = printer;
    return await new Promise(res => d.w.webContents.print(opts, (ok, err) => res({ ok, error: ok ? '' : String(err || 'Print failed'), printer })));
  } catch (err) { return { ok: false, error: err.message }; }
  finally { if (d) d.done(); }
});
ipcMain.handle('savePdf', async (e, { html, css, name, landscape }) => {
  let d;
  try {
    d = await loadDoc(html, css);
    const pdf = await d.w.webContents.printToPDF({ pageSize: 'Letter', printBackground: true, landscape: !!landscape, margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 } });
    const r = await dialog.showSaveDialog(win, { title: 'Save report as PDF', defaultPath: path.join(app.getPath('downloads'), (name || 'report') + '.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(r.filePath, pdf);
    if (!cfg.kiosk) shell.openPath(r.filePath); // in lock mode the viewer would open hidden behind the POS
    return { ok: true, path: r.filePath };
  } catch (err) { return { ok: false, error: err.message }; }
  finally { if (d) d.done(); }
});

/* ---------- raw receipt printing: ESC/POS (Epson & compatible) or Star, over Windows spooler, network or COM port ---------- */
const net = require('net');
const RAW_PS = `
$ErrorActionPreference='Stop'
$bytes = [IO.File]::ReadAllBytes($env:POS_FILE)
if ($env:POS_MODE -eq 'com') {
  $p = New-Object System.IO.Ports.SerialPort($env:POS_COM, [int]$env:POS_BAUD, [System.IO.Ports.Parity]::None, 8, [System.IO.Ports.StopBits]::One)
  if ($env:POS_FLOW -eq 'rtscts') { $p.Handshake = [System.IO.Ports.Handshake]::RequestToSend }
  elseif ($env:POS_FLOW -eq 'xonxoff') { $p.Handshake = [System.IO.Ports.Handshake]::XOnXOff }
  else { $p.Handshake = [System.IO.Ports.Handshake]::None }
  $p.DtrEnable = $true; $p.WriteTimeout = 8000
  $p.Open(); $p.Write($bytes, 0, $bytes.Length); Start-Sleep -Milliseconds 300; $p.Close(); exit 0
}
$src = @"
using System; using System.Runtime.InteropServices;
public class PosRaw {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public class DOCINFO { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)] public static extern int StartDocPrinter(IntPtr h, int level, [In] DOCINFO di);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool WritePrinter(IntPtr h, byte[] b, int c, out int w);
  public static bool Send(string p, byte[] b) {
    IntPtr h; if (!OpenPrinter(p, out h, IntPtr.Zero)) return false;
    var di = new DOCINFO(); di.pDocName = "Store POS"; di.pDataType = "RAW"; bool ok = false;
    if (StartDocPrinter(h, 1, di) != 0) { if (StartPagePrinter(h)) { int w; ok = WritePrinter(h, b, b.Length, out w); EndPagePrinter(h); } EndDocPrinter(h); }
    ClosePrinter(h); return ok;
  }
}
"@
Add-Type -TypeDefinition $src
if ([PosRaw]::Send($env:POS_PRINTER, $bytes)) { exit 0 } else { exit 1 }
`;
const RAW_PS_B64 = Buffer.from(RAW_PS, 'utf16le').toString('base64');
function runPs(env, timeoutMs = 20000) {
  return new Promise(res => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', RAW_PS_B64], { windowsHide: true, env: { ...process.env, ...env } });
    let err = '', done = false;
    const t = setTimeout(() => { if (!done) { done = true; try { ps.kill(); } catch (e) { /* gone */ } res({ ok: false, error: 'Printer did not respond (timed out)' }); } }, timeoutMs);
    ps.stderr.on('data', d => { err += d; });
    ps.on('error', e => { if (!done) { done = true; clearTimeout(t); res({ ok: false, error: e.message }); } });
    ps.on('close', code => { if (done) return; done = true; clearTimeout(t); res(code === 0 ? { ok: true } : { ok: false, error: (err.trim().split('\n').filter(Boolean).pop() || 'Printer refused the data').replace(/^.*?:\s*/, '') }); });
  });
}
/* reading invoice photos with the OCR built into Windows 10/11 (no internet needed) */
const OCR_PS = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics,ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, $type) { $t = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op)); $null = $t.Wait(-1); $t.Result }
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:POS_OCR_FILE)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($eng -eq $null) { $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('en-US')) }
if ($eng -eq $null) { throw 'Windows text recognition (OCR) is not installed for your language' }
$res = Await ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
$out = New-Object System.Collections.ArrayList
foreach ($ln in $res.Lines) { foreach ($w in $ln.Words) { $r = $w.BoundingRect; $null = $out.Add([pscustomobject]@{ t = $w.Text; x = [math]::Round($r.X); y = [math]::Round($r.Y); w = [math]::Round($r.Width); h = [math]::Round($r.Height) }) } }
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
ConvertTo-Json -InputObject @($out) -Compress
`;
ipcMain.handle('ocrImage', async (e, bytes) => {
  if (process.platform !== 'win32') return { ok: false, error: 'Reading photos needs Windows 10 or 11' };
  const f = path.join(app.getPath('temp'), 'storepos-ocr-' + Date.now() + '.png');
  fs.writeFileSync(f, Buffer.from(bytes));
  try {
    return await new Promise(res => {
      const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(OCR_PS, 'utf16le').toString('base64')], { windowsHide: true, env: { ...process.env, POS_OCR_FILE: f } });
      let out = '', err = '', done = false;
      const t = setTimeout(() => { if (!done) { done = true; try { ps.kill(); } catch (x) { /* gone */ } res({ ok: false, error: 'Reading the photo took too long' }); } }, 90000);
      ps.stdout.on('data', d => { out += d; }); ps.stderr.on('data', d => { err += d; });
      ps.on('error', x => { if (!done) { done = true; clearTimeout(t); res({ ok: false, error: x.message }); } });
      ps.on('close', code => { if (done) return; done = true; clearTimeout(t);
        try { const words = JSON.parse(out.trim() || '[]'); res({ ok: true, words: Array.isArray(words) ? words : [words] }); }
        catch (x) { res({ ok: false, error: (err.trim().split('\n').filter(Boolean).pop() || 'Could not read the photo').replace(/^.*?:\s*/, '') }); } });
    });
  } finally { try { fs.unlinkSync(f); } catch (x) { /* ignore */ } }
});
function sendTcp(host, port, buf) {
  return new Promise(res => {
    let done = false; const fin = r => { if (!done) { done = true; res(r); } };
    const sock = net.createConnection({ host, port: Number(port) || 9100 }, () => sock.end(buf));
    sock.setTimeout(8000, () => { sock.destroy(); fin({ ok: false, error: `No answer from ${host}:${port || 9100}` }); });
    sock.on('error', e => fin({ ok: false, error: `${host}:${port || 9100} — ${e.code || e.message}` }));
    sock.on('close', hadErr => { if (!hadErr) fin({ ok: true }); });
  });
}
async function sendRaw(bytes) {
  const buf = Buffer.from(bytes);
  const conn = cfg.rcptConn || 'driver';
  if (conn === 'network') {
    if (!cfg.netHost) return { ok: false, error: 'Enter the printer IP address in Settings' };
    const r = await sendTcp(cfg.netHost, cfg.netPort || 9100, buf);
    return { ...r, printer: `${cfg.netHost}:${cfg.netPort || 9100}` };
  }
  if (process.platform !== 'win32') return { ok: false, error: 'This printer connection only works on Windows' };
  const file = path.join(os.tmpdir(), `storepos-raw-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`);
  fs.writeFileSync(file, buf);
  try {
    if (conn === 'serial') {
      if (!cfg.comPort) return { ok: false, error: 'Pick the printer COM port in Settings' };
      const r = await runPs({ POS_MODE: 'com', POS_FILE: file, POS_COM: cfg.comPort, POS_BAUD: String(cfg.comBaud || 9600), POS_FLOW: cfg.comFlow || 'none' });
      return { ...r, printer: cfg.comPort };
    }
    const printer = await defaultPrinter();
    if (!printer) return { ok: false, error: 'No receipt printer set' };
    const r = await runPs({ POS_MODE: 'win', POS_FILE: file, POS_PRINTER: printer });
    return { ...r, printer };
  } finally { setTimeout(() => { try { fs.unlinkSync(file); } catch (e) { /* gone */ } }, 2000); }
}
ipcMain.handle('rawPrint', (e, bytes) => sendRaw(bytes));
function drawerBytes() {
  if (cfg.cmdSet === 'star') return [7];                       // Star line mode: BEL opens drawer 1
  return [27, 112, Number(cfg.drawerPin) === 5 ? 1 : 0, 25, 250]; // ESC p m t1 t2 (Epson & compatibles)
}
ipcMain.handle('openDrawer', () => sendRaw(drawerBytes()));
ipcMain.handle('comPorts', () => new Promise(res => {
  if (process.platform !== 'win32') return res([]);
  const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[System.IO.Ports.SerialPort]::GetPortNames() | Sort-Object -Unique'], { windowsHide: true });
  let out = ''; ps.stdout.on('data', d => { out += d; });
  ps.on('error', () => res([])); ps.on('close', () => res(out.split(/\r?\n/).map(x => x.trim()).filter(Boolean)));
}));

/* ---------- COM / serial barcode scanners (USB scanners set to "USB COM" / "virtual serial" mode) ---------- */
const SCAN_PS = `
$p = New-Object System.IO.Ports.SerialPort($env:SC_COM, [int]$env:SC_BAUD, [System.IO.Ports.Parity]::None, 8, [System.IO.Ports.StopBits]::One)
$p.DtrEnable = $true; $p.RtsEnable = $true; $p.ReadTimeout = 500
$p.Open()
[Console]::Out.WriteLine('#READY')
while ($true) { $s = $p.ReadExisting(); if ($s) { [Console]::Out.Write($s); [Console]::Out.Flush() }; Start-Sleep -Milliseconds 15 }
`;
let scanProc = null, scanState = { port: '', status: 'off', error: '' }, scanRestart = null;
function stopScanner() { clearTimeout(scanRestart); if (scanProc) { const p = scanProc; scanProc = null; try { p.kill(); } catch (e) { /* gone */ } } }
function startScanner() {
  stopScanner();
  scanState = { port: cfg.scanCom || '', status: 'off', error: '' };
  if (!cfg.scanCom || process.platform !== 'win32') { send('scannerState', scanState); return; }
  scanState.status = 'connecting'; send('scannerState', scanState);
  const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCAN_PS, 'utf16le').toString('base64')],
    { windowsHide: true, env: { ...process.env, SC_COM: cfg.scanCom, SC_BAUD: String(cfg.scanBaud || 9600) } });
  scanProc = ps;
  let buf = '', idle = null, err = '';
  const flush = () => { const code = buf.replace(/[\x00-\x1f\x7f]/g, '').trim(); buf = ''; if (code) send('scan', code); };
  ps.stdout.setEncoding('latin1');
  ps.stdout.on('data', d => {
    if (d.includes('#READY')) { scanState.status = 'connected'; send('scannerState', scanState); d = d.replace(/#READY\r?\n?/, ''); }
    buf += d;
    let m; while ((m = buf.match(/[\r\n\t]/))) { const part = buf.slice(0, m.index); buf = buf.slice(m.index + 1); const code = part.replace(/[\x00-\x1f\x7f]/g, '').trim(); if (code) send('scan', code); }
    clearTimeout(idle); if (buf) idle = setTimeout(flush, 150); // scanners with no end character
  });
  ps.stderr.on('data', d => { err += d; });
  ps.on('close', () => {
    if (scanProc !== ps) return;
    scanProc = null;
    scanState = { port: cfg.scanCom, status: 'error', error: (err.trim().split('\n').filter(Boolean).pop() || 'Scanner disconnected').replace(/^.*?:\s*/, '') };
    send('scannerState', scanState);
    scanRestart = setTimeout(startScanner, 5000); // keep trying (scanner unplugged / replugged)
  });
}
ipcMain.handle('scannerState', () => scanState);
ipcMain.handle('restartScanner', () => { startScanner(); return scanState; });

/* ---------- window ---------- */
let win = null, quitting = false;
/* ---------- tablets on the store network (Android Store POS linked to this PC) ---------- */
const http = require('http');
function bumpEpoch() { cfg.syncEpoch = (Number(cfg.syncEpoch) || 0) + 1; saveCfg(); }
const UNION_KV = { nosales: r => r.id, banks: r => r.id, payouts: r => r.id, timeclock: r => r.id, invoices: r => r.id, porders: r => r.id, invlog: r => `${r.time}|${r.sku}|${r.change}` };
function mergeKv(key, local, incoming) {
  if (key === 'settings') return { ...(incoming || {}), nextOrder: local && local.nextOrder ? local.nextOrder : (incoming || {}).nextOrder };
  const kf = UNION_KV[key];
  if (kf && Array.isArray(local) && Array.isArray(incoming)) {
    const pos = new Map(); const out = local.slice();
    out.forEach((r, i) => { try { pos.set(kf(r), i); } catch (e) { /* skip */ } });
    for (const r of incoming) { const k = kf(r); if (pos.has(k)) out[pos.get(k)] = r; else { pos.set(k, out.length); out.push(r); } }
    return out;
  }
  return incoming;
}
const getProduct = db.prepare('SELECT data FROM products WHERE sku=?');
const getOrderRow = db.prepare('SELECT data FROM orders WHERE id=?');
const r2 = x => Math.round((Number(x) || 0) * 100) / 100;
function applyTabletOps(ops, device) {
  const out = { products: [], kv: {}, orders: false };
  tx(() => {
    for (const op of ops || []) {
      if (op.store === 'products') {
        const sku = String(op.key);
        if (op.op === 'del') { Q.products.del.run(sku); recordChange('products', sku, device); out.products.push({ sku, deleted: true }); continue; }
        const cur = getProduct.get(sku); const old = cur ? JSON.parse(cur.data) : null;
        const rec = { ...op.data };
        if (old) rec.stock = r2((Number(old.stock) || 0) + (Number(op.delta) || 0));   // stock moves by how much the tablet changed it
        putOne('products', rec); recordChange('products', sku, device); out.products.push(rec);
      } else if (op.store === 'orders') {
        if (op.op === 'del') { Q.orders.del.run(String(op.key)); L.del.run(String(op.key)); recordChange('orders', op.key, device); out.orders = true; continue; }
        putOrder(op.data); recordChange('orders', op.data.id, device); out.orders = true;
      } else if (op.store === 'kv') {
        const k = String(op.key); if (LOCAL_KV.includes(k)) continue;
        const cur = Q.kv.get.get(k); const val = mergeKv(k, cur ? JSON.parse(cur.data) : null, op.data);
        Q.kv.put.run(k, JSON.stringify(val)); recordChange('kv', k, device); out.kv[k] = val;
      }
    }
  });
  if (out.products.length || out.orders || Object.keys(out.kv).length) send('sync', out);
}
function readKvPlain(k) { const r = Q.kv.get.get(String(k)); return r ? JSON.parse(r.data) : null; }
function readRecord(store, key) {
  if (store === 'products') { const r = getProduct.get(String(key)); return r ? JSON.parse(r.data) : null; }
  if (store === 'orders') { const r = getOrderRow.get(String(key)); return r ? JSON.parse(r.data) : null; }
  const r = Q.kv.get.get(String(key)); return r ? JSON.parse(r.data) : null;
}
const LAN = { server: null, code: '', codeUntil: 0, error: '', port: 0 };
const maxSeq = () => (db.prepare('SELECT MAX(seq) m FROM changes').get().m || 0);
function lanIps() { const out = []; for (const [n, list] of Object.entries(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push({ name: n, ip: a.address }); return out; }
function storeName() { try { return (JSON.parse(Q.kv.get.get('settings').data) || {}).storeName || 'Store POS'; } catch (e) { return 'Store POS'; } }
function tabletFor(req) {
  const tok = String(req.headers['x-token'] || ''); const t = tok && (cfg.tablets || []).find(x => x.token === tok);
  if (!t) return null;
  if (!ACCT.deviceAllowed(t, req.acct)) return null;   // made by a Trivedi account: only works while the relay vouches for that same person
  if (t.acct && req.acct) t.acct.role = req.acct.r;
  return t;
}
function lanHandle(req, body) {
  const url = req.url.split('?')[0];
  if (url === '/hello') return { app: 'storepos', store: storeName(), version: require('./package.json').version };
  if (url === '/pair' && req.acct && cfg.cloud && cfg.cloud.acct && ACCT.ROLES.includes(req.acct.r)) {   // a web browser signed in with a Trivedi account that belongs to this store: no code needed
    cfg.tablets = cfg.tablets || [];
    const id = 'a:' + req.acct.u + ':' + String(body.deviceId || crypto.randomUUID()).slice(0, 40);   // never reuses another device's entry
    let t = cfg.tablets.find(x => x.id === id);
    if (!t) { const reg = Math.max(1, ...cfg.tablets.map(x => x.reg || 1)) + 1; t = { id, reg, paired: Date.now() }; cfg.tablets.push(t); }
    t.name = String(body.name || 'Web browser').slice(0, 40); t.token = crypto.randomBytes(24).toString('hex'); t.lastSeen = Date.now(); t.acct = { user: req.acct.u, role: req.acct.r };
    saveCfg(); send('lan', lanState());
    return { token: t.token, reg: t.reg, store: storeName(), epoch: Number(cfg.syncEpoch) || 0, role: req.acct.r };
  }
  if (url === '/pair') {
    if (!LAN.code || Date.now() > LAN.codeUntil || String(body.code || '') !== LAN.code) return { status: 403, error: 'That pairing code is wrong or expired. On the PC: Settings → Tablets → Pair a tablet.' };
    cfg.tablets = cfg.tablets || [];
    let t = cfg.tablets.find(x => x.id === body.deviceId);
    if (!t) { const reg = Math.max(1, ...cfg.tablets.map(x => x.reg || 1)) + 1; t = { id: String(body.deviceId || crypto.randomUUID()), reg, paired: Date.now() }; cfg.tablets.push(t); }
    t.name = String(body.name || 'Tablet').slice(0, 40); t.token = crypto.randomBytes(24).toString('hex'); t.lastSeen = Date.now();
    LAN.code = ''; saveCfg(); send('lan', lanState());
    return { token: t.token, reg: t.reg, store: storeName(), epoch: Number(cfg.syncEpoch) || 0 };
  }
  const t = tabletFor(req);
  if (!t) return { status: 401, error: 'This device is not allowed in any more. Link it again (or sign in again with your Trivedi account).' };
  t.lastSeen = Date.now(); t.ip = req.socket.remoteAddress;
  const role = req.acct ? req.acct.r : null;   // from the relay's stamp; null = paired with a code (full copy, as before). Anything but 'owner' gets no PINs or other credentials (acct.js filterFor)
  if (url === '/ai') {   // Ask Store POS from a linked tablet or PC: passed on with this store PC's own account link (askAI below). Never for a cashier or reports login.
    if (req.acct && !['owner', 'manager'].includes(req.acct.r)) return { status: 403, error: 'Only an owner or a manager can use Ask Store POS.' };
    return askAI(String(body.kind || ''), body.body).then(ai => ({ ai }));
  }
  if (url === '/api') {
    const ok = ['ordersQuery', 'orderGet', 'report', 'reportDaily', 'itemMonthly', 'stats'];
    if (!ok.includes(body.method)) return { status: 400, error: 'Unknown request' };
    return Promise.resolve(H[body.method](null, ...(body.args || []))).then(result => ACCT.filterFor(role, { result }));
  }
  if (url === '/sync') {
    const epoch = Number(cfg.syncEpoch) || 0;
    if (body.epoch !== undefined && body.epoch !== null && Number(body.epoch) !== epoch && !body.snap) return { resync: true, epoch };
    if (Array.isArray(body.ops) && body.ops.length) { if (req.acct && !ACCT.canWrite(req.acct.r)) return { status: 403, error: 'Your account can look at reports but not change anything.' }; const g = ACCT.guardOps(role, body.ops, readKvPlain); applyTabletOps(g.ops, t.id); }
    if (body.snap) {   // first copy of the store's data, sent in pages
      const s = body.snap, res = { epoch, startSeq: s.startSeq || maxSeq(), items: [], next: null };
      if (s.stage === 'products') {
        const rows = db.prepare('SELECT sku, data FROM products WHERE sku > ? ORDER BY sku LIMIT 1500').all(String(s.after || ''));
        res.items = rows.map(r => ({ store: 'products', key: r.sku, data: JSON.parse(r.data) }));
        res.next = rows.length === 1500 ? { stage: 'products', after: rows[rows.length - 1].sku } : { stage: 'kv' };
      } else if (s.stage === 'kv') {
        res.items = db.prepare('SELECT key, data FROM kv').all().filter(r => !LOCAL_KV.includes(r.key)).map(r => ({ store: 'kv', key: r.key, data: JSON.parse(r.data) }));
        res.next = { stage: 'orders', after: '' };
      } else {
        const since = Date.now() - 31 * 86400000;
        const rows = db.prepare('SELECT id, data FROM orders WHERE time >= ? AND id > ? ORDER BY id LIMIT 700').all(since, String(s.after || ''));
        res.items = rows.map(r => ({ store: 'orders', key: r.id, data: JSON.parse(r.data) }));
        res.next = rows.length === 700 ? { stage: 'orders', after: rows[rows.length - 1].id } : null;
      }
      return ACCT.filterFor(role, res);
    }
    const since = Number(body.since) || 0;
    const rows = db.prepare('SELECT seq, store, key, origin FROM changes WHERE seq > ? ORDER BY seq LIMIT 800').all(since);
    const items = rows.map(r => { const d = readRecord(r.store, r.key); return { store: r.store, key: r.key, data: d, deleted: d === null }; });
    return ACCT.filterFor(role, { epoch, seq: rows.length ? rows[rows.length - 1].seq : since, more: rows.length === 800, items, now: Date.now() });
  }
  return { status: 404, error: 'Not found' };
}
function startLan() {
  stopLan();
  if (!cfg.lanServer || (cfg.link && cfg.link.token)) return;
  const port = Number(cfg.lanPort) || 8765;
  const srv = http.createServer((req, res) => {
    const done = (o) => { const st = o && o.status ? o.status : 200; const b = JSON.stringify(o && o.status ? { ok: false, error: o.error } : o); res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(b); };
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 40e6) { req.destroy(); return; } chunks.push(c); });
    req.on('end', () => {
      let body = {};
      try { if (chunks.length) body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return done({ status: 400, error: 'Bad request' }); }
      Promise.resolve().then(() => lanHandle(req, body)).then(done, e => done({ status: 500, error: e.message }));
    });
  });
  srv.on('error', e => { LAN.error = e.code === 'EADDRINUSE' ? `Port ${port} is already used by another program` : e.message; send('lan', lanState()); });
  srv.listen(port, '0.0.0.0', () => { LAN.error = ''; LAN.port = port; send('lan', lanState()); });
  LAN.server = srv;
}
function stopLan() { if (LAN.server) { try { LAN.server.close(); } catch (e) { /* ignore */ } LAN.server = null; } }
function lanState() { return { on: !!cfg.lanServer, running: !!(LAN.server && LAN.server.listening), port: Number(cfg.lanPort) || 8765, ips: lanIps(), error: LAN.error, code: Date.now() < LAN.codeUntil ? LAN.code : '', codeUntil: LAN.codeUntil, tablets: (cfg.tablets || []).map(t => ({ id: t.id, name: t.name, reg: t.reg, lastSeen: t.lastSeen, ip: t.ip, who: t.acct ? t.acct.user : '', role: t.acct ? t.acct.role : '' })), linked: !!(cfg.link && cfg.link.token), cloud: { on: !!(cfg.cloud && cfg.cloud.on), acct: { linked: !!(cfg.cloud && cfg.cloud.acct), user: cfg.cloud && cfg.cloud.acct ? cfg.cloud.acct.user : '', name: cfg.cloud && cfg.cloud.acct ? cfg.cloud.acct.name : '', share: !(cfg.cloud && cfg.cloud.shareTotals === false), shareAt: (cfg.cloud && cfg.cloud.totalsAt) || 0, need2fa: !!AC.pending, error: AC.error }, state: CL.state, error: CL.error, lastOk: CL.lastOk, code: Date.now() < CL.codeUntil ? CL.code : '', configured: !cloudUrl().includes('REPLACE_ME') } }; }
ipcMain.handle('lanState', () => lanState());
function allowFirewall() {   // one-time Windows Firewall rule so tablets can reach this PC (asks for admin once)
  if (process.platform !== 'win32' || cfg.firewallRule === (Number(cfg.lanPort) || 8765)) return;
  const port = Number(cfg.lanPort) || 8765;
  const args = `advfirewall firewall add rule name="Store POS tablets" dir=in action=allow protocol=TCP localport=${port} profile=private,domain`;
  const ps = spawn('powershell.exe', ['-NoProfile', '-Command', `Start-Process netsh -ArgumentList '${args.replace(/'/g, "''")}' -Verb RunAs -WindowStyle Hidden -Wait`], { windowsHide: true });
  ps.on('close', code => { if (code === 0) { cfg.firewallRule = port; saveCfg(); } });
}
ipcMain.handle('lanSet', (e, on) => { if (on && cfg.link && cfg.link.token) return lanState(); cfg.lanServer = !!on; saveCfg(); startLan(); if (on) allowFirewall(); return lanState(); });
ipcMain.handle('lanPairCode', async () => { LAN.code = String(crypto.randomInt(100000, 1000000)); LAN.codeUntil = Date.now() + 10 * 60000; CL.code = ''; if (cloudOn()) { try { await cloudPairCode(); } catch (e) { CL.error = 'Could not make a Cloud code: ' + e.message; } } return lanState(); });
ipcMain.handle('lanRemove', (e, id) => { cfg.tablets = (cfg.tablets || []).filter(t => t.id !== id); saveCfg(); return lanState(); });

/* ---------- Cloud Sync: registers share data over the internet through the Store POS relay ----------
   Everything is sealed (AES-256-GCM) with the store's own key before it leaves this PC; the relay only
   passes sealed messages along and holds changes for the store PC while it is off. */
const ACCT = require('./acct.js');
const CLOUD_URL = 'https://trivedipos.com';
const cloudUrl = () => String(cfg.cloudUrl || cfg.cloudUrlAuto || CLOUD_URL).replace(/\/+$/, '');
const wsUrl = u => u.replace(/^http/, 'ws');
const B64U = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const PAIR_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PART = 600000;
function sealBuf(keyB64, obj, gz) {
  const key = Buffer.from(keyB64, 'base64'), iv = crypto.randomBytes(12);
  let plain = Buffer.from(JSON.stringify(obj), 'utf8'); if (gz) plain = zlib.gzipSync(plain);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv); const ct = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
  return (gz ? 'z.' : 'p.') + Buffer.concat([iv, ct]).toString('base64');
}
function openBuf(keyB64, s) {
  const gz = s.startsWith('z.'); const raw = Buffer.from(s.slice(2), 'base64'); const key = Buffer.from(keyB64, 'base64');
  const iv = raw.subarray(0, 12), tag = raw.subarray(raw.length - 16), ct = raw.subarray(12, raw.length - 16);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag);
  let plain = Buffer.concat([d.update(ct), d.final()]); if (gz) plain = zlib.gunzipSync(plain);
  return JSON.parse(plain.toString('utf8'));
}
const relayAuth = keyB64 => crypto.createHmac('sha256', Buffer.from(keyB64, 'base64')).update('storepos-relay-auth').digest('hex');
const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const pairId = code => B64U(crypto.createHash('sha256').update('storepos-pair:' + normCode(code)).digest()).slice(0, 32);
const pairKey = code => crypto.pbkdf2Sync(normCode(code), 'storepos-pair-v1', 150000, 32, 'sha256').toString('base64');
function sendParts(ws, head, enc) {   // big messages go in pieces (the relay takes up to 1 MB per message)
  const n = Math.max(1, Math.ceil(enc.length / PART));
  for (let i = 0; i < n; i++) ws.send(JSON.stringify({ ...head, ...(n > 1 ? { part: i, parts: n } : {}), enc: enc.slice(i * PART, (i + 1) * PART) }));
}
function collect(map, m) {   // put pieces back together; returns the full sealed text when all arrived
  if (!m.parts) return m.enc;
  const k = (m.from || '') + '|' + m.id; let e = map.get(k); if (!e) { e = { parts: [], got: 0, at: Date.now(), qids: [] }; map.set(k, e); }
  if (e.parts[m.part] === undefined) { e.parts[m.part] = m.enc; e.got++; } if (m.qid) e.qids.push(m.qid);
  for (const [kk, v] of map) if (Date.now() - v.at > 300000) map.delete(kk);
  if (e.got < m.parts) return null; map.delete(k); m.qids = e.qids; return e.parts.join('');
}

/* --- store PC side (host) --- */
const CL = { ws: null, state: 'off', error: '', lastOk: 0, code: '', codeUntil: 0, timer: null, ping: null, parts: new Map(), bumpT: null, waiting: 0 };
function cloudOn() { return !!(cfg.cloud && cfg.cloud.on && cfg.cloud.storeId && cfg.cloud.key) && !linkCfg(); }
function cloudBump() { if (!CL.ws || CL.state !== 'online') return; clearTimeout(CL.bumpT); CL.bumpT = setTimeout(() => { try { CL.ws.send('{"t":"bump"}'); } catch (e) { /* reconnects */ } }, 300); }
function cloudStop() { clearTimeout(CL.timer); clearInterval(CL.ping); if (CL.ws) { try { CL.ws.onclose = null; CL.ws.close(); } catch (e) { /* closed */ } } CL.ws = null; CL.state = 'off'; }
function cloudStart() {
  cloudStop(); if (!cloudOn()) return;
  const c = cfg.cloud; CL.state = 'connecting'; CL.error = '';
  let ws; try { ws = new WebSocket(`${wsUrl(cloudUrl())}/v1/store/${c.storeId}/ws?role=host&auth=${relayAuth(c.key)}`); } catch (e) { CL.state = 'error'; CL.error = e.message; CL.timer = setTimeout(cloudStart, 15000); return; }
  CL.ws = ws;
  ws.onopen = () => { CL.state = 'online'; CL.error = ''; CL.lastOk = Date.now(); ws.send('{"t":"hello"}'); send('lan', lanState()); CL.ping = setInterval(() => { try { ws.send('{"t":"ping"}'); } catch (e) { /* closed */ } }, 45000); };
  ws.onmessage = ev => { CL.lastOk = Date.now(); let m; try { m = JSON.parse(String(ev.data)); } catch (e) { return; } if (m.t === 'welcome') { CL.waiting = m.waiting || 0; return; } if (m.t === 'req') cloudRequest(m); };
  ws.onerror = () => { CL.error = 'Can’t reach the Cloud Sync server (check the internet)'; };
  ws.onclose = ev => { clearInterval(CL.ping); if (CL.ws !== ws) return; CL.ws = null; CL.state = 'error'; if (ev.reason) CL.error = ev.reason; send('lan', lanState()); CL.timer = setTimeout(cloudStart, ev.code === 4000 ? 60000 : 10000); };
}
async function cloudRequest(m) {
  const enc = collect(CL.parts, m); if (enc === null) return;
  const qids = m.qids || (m.qid ? [m.qid] : []);
  let out;
  try {
    const r = openBuf(cfg.cloud.key, enc);
    const fake = { url: String(r.path || ''), headers: { 'x-token': String(r.token || '') }, socket: { remoteAddress: 'internet' }, acct: m.acct && typeof m.acct.u === 'string' ? { u: m.acct.u, r: m.acct.r } : undefined };   // m.acct is added by the relay after it checked the account; the browser can't set it
    out = await Promise.resolve(lanHandle(fake, r.body || {}));
  } catch (e) { out = { status: 500, error: e.message }; }
  if (!CL.ws) return;
  if (qids.length) { for (const q of qids) CL.ws.send(JSON.stringify({ t: 'ack', qid: q })); return; }   // held while this PC was off — no one waits for an answer
  const body = out && out.status ? { status: out.status, error: out.error } : out;
  sendParts(CL.ws, { t: 'res', id: m.id, to: m.from }, sealBuf(cfg.cloud.key, body, !!m.z));
}
async function cloudPairCode() {
  if (!cloudOn()) return;
  if (!LAN.code || Date.now() > LAN.codeUntil) { LAN.code = String(crypto.randomInt(100000, 1000000)); LAN.codeUntil = Date.now() + 10 * 60000; }
  let code = ''; for (let i = 0; i < 8; i++) code += PAIR_ABC[crypto.randomInt(PAIR_ABC.length)];
  const blob = sealBuf(pairKey(code), { storeId: cfg.cloud.storeId, key: cfg.cloud.key, lanCode: LAN.code, store: storeName(), url: cloudUrl() }, false);
  const r = await fetch(`${cloudUrl()}/v1/pair/${pairId(code)}`, { method: 'PUT', body: blob });
  if (!r.ok) throw new Error('Cloud Sync server said ' + r.status);
  CL.code = code.slice(0, 4) + '-' + code.slice(4); CL.codeUntil = LAN.codeUntil;
}
/* --- Trivedi account link: sign in once, keep only a device token (never the password) --- */
const AC = { pending: null, error: '', timer: null };
function acctKeys() {
  cfg.cloud = cfg.cloud || {};
  if (!cfg.cloud.storeId) { cfg.cloud.storeId = B64U(crypto.randomBytes(16)); cfg.cloud.key = crypto.randomBytes(32).toString('base64'); }
  cfg.cloud.on = true; saveCfg();
}
async function acctFinish(session, password) {
  const out = await ACCT.linkStore(cloudUrl(), session, password, { storeId: cfg.cloud.storeId, key: cfg.cloud.key, name: storeName() });
  cfg.cloud.acct = { user: out.user, name: out.name, device: out.deviceToken, at: Date.now() }; saveCfg();
  AC.pending = null; AC.error = ''; setTimeout(acctTick, 500); send('lan', lanState());
  return { ok: true, user: out.user, name: out.name };
}
ipcMain.handle('acctSignIn', async (e, o) => {
  try {
    if (linkCfg()) return { ok: false, error: 'This PC is linked to another store PC. Unlink it first.' };
    const username = String((o && o.username) || '').trim(), password = String((o && o.password) || '');
    if (!username || !password) return { ok: false, error: 'Type your user name and password.' };
    acctKeys(); if (CL.state !== 'online') cloudStart();
    for (let i = 0; i < 40 && CL.state !== 'online'; i++) await new Promise(r => setTimeout(r, 300));
    if (CL.state !== 'online') return { ok: false, error: 'Cloud Sync is not connected yet. Check the internet and try again in a minute.' };
    const r = await ACCT.signIn(cloudUrl(), username, password);
    if (r.need2fa) { AC.pending = { username, password, ticket: r.ticket, at: Date.now() }; return { ok: false, need2fa: r.need2fa, to: r.to, canEmail: r.canEmail }; }
    return await acctFinish(r.session, password);
  } catch (err) { AC.pending = null; return { ok: false, error: err.message }; }
});
ipcMain.handle('acctSignIn2fa', async (e, code) => {
  try {
    const p = AC.pending; if (!p || Date.now() - p.at > 10 * 60000) { AC.pending = null; return { ok: false, error: 'That took too long. Sign in again.' }; }
    const r = await ACCT.signIn2fa(cloudUrl(), p.username, p.ticket, code);
    return await acctFinish(r.session, p.password);
  } catch (err) { if (/Sign in again|Too many/.test(err.message)) AC.pending = null; return { ok: false, error: err.message, need2fa: AC.pending ? 'app' : undefined }; }
});
ipcMain.handle('acctUnlink', async () => {
  const a = cfg.cloud && cfg.cloud.acct; if (!a) return lanState();
  try { await ACCT.deviceUnlink(cloudUrl(), a.device); } catch (e) { /* the server forgets it anyway when someone unlinks there */ }
  delete cfg.cloud.acct; cfg.tablets = (cfg.tablets || []).filter(t => !t.acct); AC.pending = null; saveCfg(); send('lan', lanState()); return lanState();
});
/* --- Ask Store POS on the register (Dec 22 2026): the sentence, or one invoice picture, goes to the owner's AI computer through trivedipos.com
   with the device token from the account link above (never a password or key on the screen). A PC linked to another store PC asks that PC.
   Nothing here runs at start-up and nothing waits for it: selling never depends on it. kind: 'status' | 'ask' | 'invoice' | 'voice'. */
async function askAI(kind, body) {
  if (!['status', 'ask', 'invoice', 'voice', 'load'].includes(kind)) return { offline: 'Unknown request' };   // load = how busy the AI computer is (four numbers)
  const a = cfg.cloud && cfg.cloud.acct;
  if (linkCfg()) {
    if (kind === 'status') return { linked: true };
    try {
      const r = await linkReq('/ai', { kind, body }, kind === 'invoice' ? 420000 : kind === 'voice' ? 170000 : kind === 'load' ? 10000 : 280000);
      return r.ai || { offline: 'The store PC is off or not online right now.' };
    } catch (e) { return e.status === 404 ? { oldPc: true } : { offline: e.message }; }
  }
  if (!a) return { notLinked: true, why: 'pc' };
  if (kind === 'status') return { linked: true };
  return ACCT.deviceAI(cloudUrl(), a.device, kind, body);
}
ipcMain.handle('askAI', (e, kind, body) => askAI(String(kind || ''), body));
// every few minutes while online: give waiting members their locked copy of the key, report devices, forget removed people's devices
async function acctTick() {
  const a = cfg.cloud && cfg.cloud.acct; if (!a || !cloudOn()) return;
  try {
    await ACCT.approvePending(cloudUrl(), a.device, cfg.cloud.key);
    const hb = await ACCT.deviceHeartbeat(cloudUrl(), a.device, { name: storeName(), devices: (cfg.tablets || []).map(t => ({ name: t.name, reg: t.reg, lastSeen: t.lastSeen, who: t.acct ? t.acct.user : '' })) });
    const keep = new Set(hb.members || []); const before = (cfg.tablets || []).length;
    cfg.tablets = (cfg.tablets || []).filter(t => !t.acct || keep.has(t.acct.user)); if (cfg.tablets.length !== before) { saveCfg(); send('lan', lanState()); }
    AC.error = '';
    await sendTotals(a);
  } catch (e) {
    if (e.status === 401) { delete cfg.cloud.acct; saveCfg(); AC.error = 'This store was unlinked from the account on the website.'; send('lan', lanState()); }
  }
}
setInterval(acctTick, 3 * 60000); setTimeout(acctTick, 25000);
/* --- daily sales totals for the owner's Trivedi account (owner, Dec 9): shown in Hotel Desk > Setup > Learning Center ---
   Only numbers per day: sales count and amount, refunds, tax, discounts, payment types, sales per hour, per category, the 10 best sellers
   (name and amounts), the biggest single refund, the number of no-sale drawer opens and, for today, how many items are low on stock (at most 20
   names, never costs). Never a customer, a card digit, a cashier or a single sale. Sent every 15 minutes while open, the last 7 days. Switch: cfg.cloud.shareTotals. */
const c2 = n => Math.round((Number(n) || 0) * 100) / 100;
function localDay(t) { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function dayTotals(day) {
  const [y, m, dd] = day.split('-').map(Number), start = new Date(y, m - 1, dd).getTime(), end = new Date(y, m - 1, dd + 1).getTime();
  const t = { day, sales: 0, amount: 0, refunds: 0, refundAmt: 0, tax: 0, discount: 0, maxRefund: 0, noSale: 0, cashIn: 0, payout: 0, pay: {}, hours: Array(24).fill(0), cats: {}, top: [] };
  for (const r of db.prepare("SELECT status, total, data FROM orders WHERE time>=? AND time<? AND status IN ('paid','refunded','refund')").all(start, end)) {
    let o = {}; try { o = JSON.parse(r.data); } catch (e) { continue; }
    if (r.status === 'refund') { const back = Math.abs(Number(r.total) || 0); t.refunds++; t.refundAmt += back; t.maxRefund = Math.max(t.maxRefund, back); } else { t.sales++; t.amount += Number(r.total) || 0; t.hours[new Date(Number(o.time) || start).getHours()]++; }
    t.tax += Number(o.tax) || 0; t.discount += Math.abs(Number(o.discount) || 0);
    for (const p of Array.isArray(o.payments) ? o.payments : []) { const k = String(p.type || 'Other').replace(/[^A-Za-z /-]/g, '').slice(0, 20) || 'Other'; t.pay[k] = c2((t.pay[k] || 0) + (Number(p.amount) || 0)); if (k === 'Cash') t.cashIn += Number(p.amount) || 0; }
    t.cashIn -= Number(o.change) || 0;   // cash kept = cash taken (refunds are minus) less the change given back; for the Back Office cash book
  }
  for (const c of db.prepare('SELECT cat, SUM(net) net, SUM(qty) qty FROM order_lines WHERE time>=? AND time<? GROUP BY cat ORDER BY net DESC LIMIT 40').all(start, end)) t.cats[String(c.cat || 'Other').slice(0, 40)] = { net: c2(c.net), qty: c2(c.qty) };
  const nameOf = sku => { try { const r = Q.products && Q.products.get ? Q.products.get.get(sku) : db.prepare('SELECT data FROM products WHERE sku=?').get(sku); return String((JSON.parse(r.data) || {}).name || sku).slice(0, 60); } catch (e) { return String(sku).slice(0, 60); } };
  t.top = db.prepare('SELECT sku, SUM(qty) qty, SUM(net) net FROM order_lines WHERE time>=? AND time<? GROUP BY sku ORDER BY qty DESC LIMIT 10').all(start, end).map(x => ({ name: nameOf(x.sku), qty: c2(x.qty), net: c2(x.net) }));
  t.amount = c2(t.amount); t.refundAmt = c2(t.refundAmt); t.tax = c2(t.tax); t.discount = c2(t.discount); t.maxRefund = c2(t.maxRefund);
  const ns = db.prepare("SELECT data FROM kv WHERE key='nosales'").get();   // the "Open Drawer" quick key, logged by index.html
  try { t.noSale = (JSON.parse(ns.data) || []).filter(x => x && x.time >= start && x.time < end).length; } catch (e) { /* none yet */ }
  t.cashIn = c2(t.cashIn);
  const po = db.prepare("SELECT data FROM kv WHERE key='payouts'").get();   // cash paid out of the drawer (Cash Payout / Pay Out); removed ones do not count
  try { t.payout = c2((JSON.parse(po.data) || []).filter(x => x && !x.void && x.time >= start && x.time < end).reduce((a, x) => a + (Number(x.amount) || 0), 0)); } catch (e) { /* none yet */ }
  return t;
}
// the same rule as the Reports low-stock list in index.html. Names only.
function lowStockNow() {
  const low = [];
  for (const r of db.prepare('SELECT data FROM products').all()) {
    let p; try { p = JSON.parse(r.data); } catch (e) { continue; }
    if (!p || p.nonInventory || p.discontinued) continue;
    const stock = Number(p.stock) || 0;
    if (stock <= (Number(p.low) || 0)) low.push({ stock, name: String(p.name || p.sku || '').slice(0, 60) });
  }
  low.sort((a, b) => a.stock - b.stock);
  return { lowStock: low.length, lowItems: low.slice(0, 20).map(x => x.name) };
}
const TOTALS_EVERY = 900e3;   // 15 minutes; checked on the 3-minute account tick, with a minute of slack so a tick a moment early is not skipped
async function sendTotals(a) {
  if (!a || cfg.cloud.shareTotals === false || Date.now() - (cfg.cloud.totalsAt || 0) < TOTALS_EVERY - 60e3) return;
  const days = []; for (let i = 6; i >= 0; i--) days.push(dayTotals(localDay(Date.now() - i * 864e5)));
  Object.assign(days[days.length - 1], lowStockNow());   // stock levels are "right now", so only on today
  await ACCT.deviceTotals(cloudUrl(), a.device, { tz: Intl.DateTimeFormat().resolvedOptions().timeZone || '', days });
  cfg.cloud.totalsAt = Date.now(); saveCfg();
}
ipcMain.handle('shareTotals', (e, on) => { cfg.cloud = cfg.cloud || {}; cfg.cloud.shareTotals = !!on; if (on) cfg.cloud.totalsAt = 0; saveCfg(); if (on) setTimeout(acctTick, 500); return lanState(); });
ipcMain.handle('cloudSet', (e, on) => {
  if (on && linkCfg()) return lanState();
  cfg.cloud = cfg.cloud || {};
  if (on && !cfg.cloud.storeId) { cfg.cloud.storeId = B64U(crypto.randomBytes(16)); cfg.cloud.key = crypto.randomBytes(32).toString('base64'); }
  cfg.cloud.on = !!on; saveCfg(); if (on) cloudStart(); else cloudStop(); return lanState();
});

/* --- this PC linked to a store PC (at the store over Wi-Fi, or from home over the internet) --- */
db.exec('CREATE TABLE IF NOT EXISTS outbox(id INTEGER PRIMARY KEY AUTOINCREMENT, store TEXT, key TEXT, op TEXT, data TEXT, delta REAL, ts INTEGER)');
const linkCfg = () => (cfg.link && cfg.link.token ? cfg.link : null);
const LK = { online: false, hostOn: true, lastOk: 0, lastErr: '', busy: false, progress: '', ws: null, wsReady: null, pending: new Map(), parts: new Map(), cid: '', kickT: null, ping: null, queued: false };
const OB = { ins: db.prepare('INSERT INTO outbox(store,key,op,data,delta,ts) VALUES(?,?,?,?,?,?)'), delKv: db.prepare("DELETE FROM outbox WHERE store='kv' AND key=?"), has: db.prepare('SELECT 1 x FROM outbox WHERE store=? AND key=? LIMIT 1'), n: () => db.prepare('SELECT COUNT(*) n FROM outbox').get().n };
function queueOut(store, val, key) {
  if (!linkCfg()) return;
  const k = String(keyOf(store, val, key)); if (store === 'kv' && LOCAL_KV.includes(k)) return;
  let delta = null;
  if (store === 'products') { const o = getProduct.get(k); const os = o ? Number(JSON.parse(o.data).stock) || 0 : 0; delta = r2((Number(val.stock) || 0) - os); }
  if (store === 'kv') OB.delKv.run(k);
  OB.ins.run(store, k, 'put', JSON.stringify(val === undefined ? null : val), delta, Date.now());
}
function queueOutDel(store, key) { if (linkCfg() && store !== 'kv') OB.ins.run(store, String(key), 'del', null, null, Date.now()); }
function linkKick() { if (!linkCfg()) return; clearTimeout(LK.kickT); LK.kickT = setTimeout(linkSync, 400); }
function lanPost(host, port, pathname, body, token, timeout) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body || {}));
    const rq = http.request({ host, port: port || 8765, path: pathname, method: 'POST', timeout: timeout || 20000, headers: { 'Content-Type': 'application/json', 'Content-Length': data.length, 'X-Token': token || '' } }, res => {
      const ch = []; res.on('data', c => ch.push(c)); res.on('end', () => { let j; try { j = JSON.parse(Buffer.concat(ch).toString('utf8') || '{}'); } catch (e) { return reject(new Error('The store PC sent a bad answer')); } if (res.statusCode >= 400) { const er = new Error(j.error || 'Store PC error ' + res.statusCode); er.status = res.statusCode; return reject(er); } resolve(j); });
    });
    rq.on('timeout', () => rq.destroy(new Error('no answer')));
    rq.on('error', e => reject(new Error('Can’t reach the store PC (' + (e.code || e.message) + ')')));
    rq.end(data);
  });
}
function linkWs(c) {   // one open connection to the relay, reused for every request
  if (LK.ws && LK.ws.readyState === 1) return Promise.resolve(LK.ws);
  if (LK.wsReady) return LK.wsReady;
  LK.cid = LK.cid || cfg.deviceId || (cfg.deviceId = crypto.randomUUID(), saveCfg(), cfg.deviceId);
  LK.wsReady = new Promise((resolve, reject) => {
    let ws; try { ws = new WebSocket(`${wsUrl(c.url || cloudUrl())}/v1/store/${c.storeId}/ws?role=client&cid=${LK.cid}&auth=${relayAuth(c.key)}`); } catch (e) { LK.wsReady = null; return reject(e); }
    const to = setTimeout(() => { try { ws.close(); } catch (e) { /* */ } }, 15000);
    ws.onopen = () => { clearTimeout(to); LK.ws = ws; LK.wsReady = null; clearInterval(LK.ping); LK.ping = setInterval(() => { try { ws.send('{"t":"ping"}'); } catch (e) { /* */ } }, 45000); ws.send('{"t":"ping"}'); resolve(ws); };
    ws.onmessage = ev => {
      let m; try { m = JSON.parse(String(ev.data)); } catch (e) { return; }
      if (m.t === 'pong') { LK.hostOn = m.host !== false; return; }
      if (m.t === 'bump') { LK.hostOn = true; linkKick(); return; }
      if (m.t !== 'res') return;
      const w = LK.pending.get(m.id); if (!w) return;
      if (m.queued || m.offline) { LK.pending.delete(m.id); clearTimeout(w.to); LK.hostOn = false; return m.queued ? w.resolve({ __queued: true }) : w.reject(new Error('The store PC is off or not online right now')); }
      const enc = collect(LK.parts, m); if (enc === null) return;
      LK.pending.delete(m.id); clearTimeout(w.to); LK.hostOn = true;
      try { const r = openBuf(c.key, enc); if (r && r.status) { const er = new Error(r.error || 'Store PC error'); er.status = r.status; w.reject(er); } else w.resolve(r); } catch (e) { w.reject(new Error('Could not open the answer — the link may be out of date. Link again.')); }
    };
    ws.onerror = () => { };
    ws.onclose = ev => { clearTimeout(to); clearInterval(LK.ping); if (LK.ws === ws) LK.ws = null; if (LK.wsReady) { LK.wsReady = null; reject(new Error(ev.reason || 'Can’t reach the Cloud Sync server (check the internet)')); } for (const [id, w] of LK.pending) { clearTimeout(w.to); w.reject(new Error('Connection to Cloud Sync dropped')); LK.pending.delete(id); } };
  });
  return LK.wsReady;
}
async function cloudReq(c, pathname, body, token, timeout, queueable) {
  const ws = await linkWs(c);
  const id = crypto.randomBytes(8).toString('hex');
  return new Promise((resolve, reject) => {
    const to = setTimeout(() => { LK.pending.delete(id); reject(new Error('The store PC did not answer in time')); }, timeout || 30000);
    LK.pending.set(id, { resolve, reject, to });
    sendParts(ws, { t: 'req', id, z: 1, ...(queueable ? { q: 1 } : {}) }, sealBuf(c.key, { path: pathname, body, token }, true));
  });
}
function linkReq(pathname, body, timeout, queueable) {
  const c = cfg.link;
  return c.mode === 'cloud' ? cloudReq(c, pathname, body, c.token, timeout, queueable) : lanPost(c.host, c.port, pathname, body, c.token, timeout);
}
function localNextOrder() { let s = {}; try { s = JSON.parse(Q.kv.get.get('settings').data) || {}; } catch (e) { /* none */ } return Math.max(Number(s.nextOrder) || 0, ((cfg.link && cfg.link.reg) || 2) * 1000000 + 1); }
function applyItems(items, skipPending) {
  const ch = { products: [], kv: {}, orders: false };
  tx(() => {
    for (const it of items || []) {
      const k = String(it.key);
      if (it.store === 'kv' && LOCAL_KV.includes(k)) continue;
      if (skipPending && it.store !== 'orders' && OB.has.get(it.store, k)) continue;   // our newer change goes up first
      if (it.store === 'products') {
        if (it.deleted || !it.data) { Q.products.del.run(k); ch.products.push({ sku: k, deleted: true }); } else { putOne('products', it.data); ch.products.push(it.data); }
      } else if (it.store === 'orders') {
        if (it.deleted || !it.data) { Q.orders.del.run(k); L.del.run(k); } else putOrder(it.data); ch.orders = true;
      } else if (it.store === 'kv') {
        let v = it.data; if (k === 'settings' && v) v = { ...v, nextOrder: localNextOrder() };
        Q.kv.put.run(k, JSON.stringify(v)); ch.kv[k] = v;
      }
    }
  });
  return ch;
}
async function linkSnapshot() {
  const c = cfg.link; let snap = { stage: 'products', after: '' }, startSeq = null, first = true, n = 0;
  while (snap) {
    LK.progress = `Copying from the store PC… ${n.toLocaleString()} records`; send('link', linkState());
    const res = await linkReq('/sync', { snap: { ...snap, startSeq } }, 120000);
    if (res.__queued) throw new Error('The store PC is off or not online right now');
    if (first) {
      tx(() => { Q.products.clear.run(); Q.orders.clear.run(); L.clear.run(); for (const r of db.prepare('SELECT key FROM kv').all()) if (!LOCAL_KV.includes(r.key) && r.key !== 'settings') Q.kv.del.run(r.key); });
      first = false; startSeq = res.startSeq; c.epoch = res.epoch;
    }
    applyItems(res.items, false); n += (res.items || []).length; snap = res.next;
  }
  c.since = startSeq; c.ready = true; LK.progress = ''; saveCfg();
  send('sync', { full: true });
}
async function linkSync() {
  const c = linkCfg(); if (!c || LK.busy) return;
  LK.busy = true; let again = false;
  try {
    if (!c.ready) await linkSnapshot();
    const rows = db.prepare('SELECT * FROM outbox ORDER BY id LIMIT 250').all();
    const ops = rows.map(r => ({ store: r.store, key: r.key, op: r.op, data: r.data ? JSON.parse(r.data) : null, delta: r.delta }));
    const res = await linkReq('/sync', { since: c.since || 0, epoch: c.epoch, ops }, 60000, ops.length > 0);
    if (res.__queued) {   // store PC is off: the relay keeps our changes and hands them over when it is back
      if (rows.length) db.prepare('DELETE FROM outbox WHERE id<=?').run(rows[rows.length - 1].id);
      LK.queued = true; again = OB.n() > 0;
    } else if (res.resync) { c.ready = false; saveCfg(); again = true; }
    else {
      if (rows.length) db.prepare('DELETE FROM outbox WHERE id<=?').run(rows[rows.length - 1].id);
      const ch = applyItems(res.items, true); c.since = res.seq; saveCfg(); LK.queued = false;
      if (ch.products.length || ch.orders || Object.keys(ch.kv).length) send('sync', ch);
      again = !!res.more || OB.n() > 0;
    }
    LK.online = true; LK.lastOk = Date.now(); LK.lastErr = res.__queued ? 'The store PC is off — your changes are saved in Cloud Sync and reach it when it is back on.' : '';
  } catch (e) { LK.online = false; LK.lastErr = e.message; LK.progress = ''; }
  finally { LK.busy = false; send('link', linkState()); }
  if (again) setTimeout(linkSync, 150);
}
setInterval(() => { const c = linkCfg(); if (c && (c.mode !== 'cloud' || !LK.online || Date.now() - LK.lastOk > 25000)) linkSync(); }, 5000);
const REMOTE_Q = ['ordersQuery', 'orderGet', 'report', 'reportDaily', 'itemMonthly', 'stats'];
async function viaHost(name, args, local) {   // reports and history come from the store PC when it is reachable
  const c = linkCfg();
  if (c && c.ready && LK.online && LK.hostOn && REMOTE_Q.includes(name)) { try { const r = await linkReq('/api', { method: name, args }, 30000); if (!r.__queued) return r.result; } catch (e) { /* use the local copy */ } }
  return local();
}
function linkState() { const c = cfg.link || {}; return { linked: !!linkCfg(), ready: !!c.ready, mode: c.mode, host: c.mode === 'cloud' ? 'over the internet' : c.host, store: c.store, reg: c.reg, online: LK.online, hostOn: LK.hostOn, lastOk: LK.lastOk, lastErr: LK.lastErr, progress: LK.progress, pending: OB.n(), deviceName: c.name, sharing: !!cfg.lanServer || !!(cfg.cloud && cfg.cloud.on) }; }
ipcMain.handle('linkState', () => linkState());
ipcMain.handle('linkSyncNow', async () => { await linkSync(); return linkState(); });
ipcMain.handle('unlink', () => { cfg.link = null; saveCfg(); db.exec('DELETE FROM outbox'); if (LK.ws) { try { LK.ws.close(); } catch (e) { /* */ } } LK.online = false; return { ok: true }; });
ipcMain.handle('linkPair', async (e, o) => {
  if (cfg.lanServer || (cfg.cloud && cfg.cloud.on)) return { ok: false, error: 'This PC is sharing its own data (Settings → Tablets). Turn that off first — a PC can either share or link, not both.' };
  const prev = cfg.link; const name = String(o.name || os.hostname() || 'PC').slice(0, 40);
  cfg.deviceId = cfg.deviceId || crypto.randomUUID();
  try {
    let link, r;
    if (o.mode === 'cloud') {
      const code = normCode(o.cloudCode); if (code.length !== 8) throw new Error('Type the 8-letter Cloud code shown on the store PC');
      const g = await fetch(`${cloudUrl()}/v1/pair/${pairId(code)}`).catch(() => { throw new Error('Can’t reach the Cloud Sync server (check the internet)'); });
      const gj = await g.json(); if (!g.ok) throw new Error(gj.error || 'That code is wrong or expired');
      let offer; try { offer = openBuf(pairKey(code), gj.blob); } catch (er) { throw new Error('That code is wrong or expired'); }
      link = { mode: 'cloud', url: cloudUrl(), storeId: offer.storeId, key: offer.key, token: '' };
      cfg.link = link; LK.ws = null; LK.wsReady = null;
      r = await cloudReq(link, '/pair', { code: offer.lanCode, deviceId: cfg.deviceId, name }, '', 20000);
      if (r.__queued) throw new Error('The store PC is off or not online right now');
    } else {
      let host = String(o.host || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, ''), port = 8765;
      if (host.includes(':')) { port = Number(host.split(':')[1]) || 8765; host = host.split(':')[0]; }
      if (!host) throw new Error('Type the store PC address (shown on the store PC under Settings → Tablets)');
      const hi = await lanPost(host, port, '/hello', {}, '', 8000); if (hi.app !== 'storepos') throw new Error('That address is not a Store POS PC');
      link = { mode: 'lan', host, port, token: '' };
      r = await lanPost(host, port, '/pair', { code: String(o.code || '').trim(), deviceId: cfg.deviceId, name }, '', 10000);
    }
    cfg.link = { ...link, token: r.token, reg: r.reg, store: r.store, epoch: r.epoch, since: 0, ready: false, name };
    saveCfg(); db.exec('DELETE FROM outbox');
    await linkSnapshot(); LK.online = true; LK.lastOk = Date.now(); LK.lastErr = '';
    return { ok: true, store: r.store, reg: r.reg };
  } catch (er) { cfg.link = prev || null; saveCfg(); return { ok: false, error: er.message }; }
});

/* ---------- customer display: a second screen that faces the customer ----------
   Its own window (custdisplay.html) on a screen the register is not on. It only shows what index.html sends through 'custShow':
   no preload, no posAPI, cannot take the keyboard (scanners keep typing into the register). Off until switched on in Settings. */
let cdWin = null, cdLast = null, cdScr = null, cdReady = false;
function cdScreens() {
  try {
    const { screen } = require('electron'); const all = screen.getAllDisplays();
    const mine = win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()).id : screen.getPrimaryDisplay().id;
    return all.map((d, i) => ({ id: d.id, name: 'Screen ' + (i + 1) + ' (' + d.size.width + ' x ' + d.size.height + ')', register: d.id === mine, bounds: d.bounds }));
  } catch (e) { return []; }
}
function cdSend() { if (cdWin && !cdWin.isDestroyed() && cdLast && cdReady) cdWin.webContents.executeJavaScript('window.show(' + JSON.stringify(cdLast) + ')').catch(() => { /* ignore */ }); }
function cdClose() { if (cdWin && !cdWin.isDestroyed()) cdWin.destroy(); cdWin = null; cdScr = null; cdReady = false; }
function cdSync() {
  const others = cdScreens().filter(d => !d.register);
  const t = cfg.custDisplay && !quitting && win && !win.isDestroyed() ? (others.find(d => d.id === cfg.custDisplayId) || others[0]) : null;
  if (!t) { cdClose(); return; }
  if (cdWin && !cdWin.isDestroyed()) { if (cdScr !== t.id) { cdWin.setFullScreen(false); cdWin.setBounds(t.bounds); cdWin.setFullScreen(true); cdScr = t.id; } return; }
  cdWin = new BrowserWindow({
    x: t.bounds.x, y: t.bounds.y, width: t.bounds.width, height: t.bounds.height, backgroundColor: '#0f1b2d', title: 'Store POS - customer display',
    frame: false, fullscreen: true, focusable: false, skipTaskbar: true, show: false, autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false }
  });
  cdScr = t.id; cdReady = false;
  cdWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  cdWin.webContents.on('will-navigate', e => e.preventDefault());
  cdWin.webContents.on('did-start-loading', () => { cdReady = false; });
  cdWin.webContents.on('did-finish-load', () => { cdReady = true; cdSend(); });
  cdWin.webContents.on('render-process-gone', () => { if (!quitting) setTimeout(() => cdWin && !cdWin.isDestroyed() && cdWin.reload(), 1000); });
  cdWin.once('ready-to-show', () => { if (cdWin && !cdWin.isDestroyed()) cdWin.showInactive(); });
  cdWin.on('closed', () => { cdWin = null; cdScr = null; cdReady = false; });
  cdWin.loadFile(path.join(__dirname, 'custdisplay.html'));
}
ipcMain.handle('custShow', (e, d) => { cdLast = d && typeof d === 'object' ? d : null; cdSend(); return !!cdWin; });

function createWindow() {
  win = new BrowserWindow({
    width: 1366, height: 768, backgroundColor: '#0f1b2d', title: 'Store POS', icon: ASSET('icon.png'),
    fullscreen: true, kiosk: !!cfg.kiosk, autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false }
  });
  win.once('ready-to-show', () => { win.show(); setTimeout(cdSync, 1500); });
  win.on('closed', cdClose);
  // Speaking to Ask Store POS: the microphone is for our own screen only, sound only. Full screen stays as it was. Nothing else is given.
  const own = require('url').pathToFileURL(path.join(__dirname, 'index.html')).href;
  const ours = (wc, url) => !!win && !win.isDestroyed() && wc === win.webContents && String(url || '').split(/[?#]/)[0] === own;
  win.webContents.session.setPermissionRequestHandler((wc, permission, done, details) => {
    const d = details || {};
    if (permission === 'media') return done(ours(wc, d.requestingUrl) && Array.isArray(d.mediaTypes) && d.mediaTypes.length === 1 && d.mediaTypes[0] === 'audio');
    done(permission === 'fullscreen' && !!win && wc === win.webContents);
  });
  win.webContents.session.setPermissionCheckHandler((wc, permission, origin, details) => {
    const d = details || {};
    if (permission === 'media') return ours(wc, d.requestingUrl || (wc && wc.getURL())) && d.mediaType !== 'video';
    return permission === 'fullscreen';
  });
  win.on('focus', () => { if (cfg.kiosk && !win.isKiosk()) win.setKiosk(true); }); // back from printer setup / file browser
  win.loadFile(path.join(__dirname, 'index.html'));
  // Keep cashiers inside the POS: block closing (Alt+F4) while in lock mode; Exit is in Settings (admin only).
  win.on('close', e => { if (cfg.kiosk && !quitting) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('before-input-event', (e, input) => {
    const k = (input.key || '').toLowerCase();
    if (input.control && ['+', '-', '=', '0'].includes(k)) e.preventDefault();
    if (input.control && input.shift && k === 'i') e.preventDefault();
  });
  win.webContents.on('render-process-gone', () => { if (!quitting) setTimeout(() => win && !win.isDestroyed() && win.reload(), 1000); });
  win.webContents.once('did-finish-load', () => { setTimeout(maybeImportHistory, 4000); startScanner(); setTimeout(() => openUpdateArg(process.argv), 2500); setTimeout(() => checkOnline(false), cfg.cloudUrlAuto || cfg.cloudUrl ? 60000 : 8000); setInterval(() => checkOnline(false), 6 * 3600 * 1000); if (BOOT.updateDir) { try { let at = {}; try { at = JSON.parse(fs.readFileSync(ATTEMPTS, 'utf8')); } catch (e) { /* none */ } if (at.version) at = {}; at[require('./package.json').version] = 0; fs.writeFileSync(ATTEMPTS, JSON.stringify(at)); } catch (e) { /* ignore */ } } });
}

app.on('second-instance', (e, argv) => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); openUpdateArg(argv); } });
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  applyAutoStart();
  powerSaveBlocker.start('prevent-display-sleep');
  createWindow();
  { const { screen } = require('electron'); for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, () => setTimeout(cdSync, 800)); }   // customer display follows screens being plugged in or out
  startLan();
  cloudStart();
  if (cfg.link && cfg.link.token) setTimeout(linkSync, 3000);
  setTimeout(maybeBackup, 120000);
  setInterval(maybeBackup, 3600 * 1000);
});
app.on('before-quit', () => { quitting = true; cdClose(); stopScanner(); stopLan(); cloudStop(); });
app.on('window-all-closed', () => { try { db.close(); } catch (e) { /* ignore */ } app.quit(); });
