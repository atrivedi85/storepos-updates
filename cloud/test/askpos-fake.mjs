// Shared helper for the Ask Store POS test and pictures: builds a pretend web back office (the REAL source/app/index.html + askpos.js)
// with a fake store, no network. Used by cloud/test/askpos.test.mjs.
// opts.register = { askAI(kind, body), user: {name, role} | null, orders: [] } makes it a Windows REGISTER instead (not web; askPosRegister tests).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { JSDOM, VirtualConsole } = createRequire('/opt/npm-tools/node_modules/')('jsdom');
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const indexHtml = fs.readFileSync(path.join(root, 'source/app/index.html'), 'utf8');
export const askJs = fs.readFileSync(path.join(root, 'source/app/askpos.js'), 'utf8');
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(20); } return false; };

export const ITEMS = [
  ['MRC', 'Marlboro Red Carton', 85.99, 12, 'Cigarettes'], ['MGC', 'Marlboro Gold Carton', 85.99, 8, 'Cigarettes'],
  ['JP1', 'Juul Pods Mint', 17.99, 30, 'Juul Pods'], ['JP2', 'Juul Pods Menthol', 17.99, 4, 'Juul Pods'], ['JP3', 'Juul Pods Virginia', 17.99, 22, 'Juul Pods'],
  ['JP4', 'Juul Pods Mango', 17.99, 9, 'Juul Pods'], ['JP5', 'Juul Pods Classic', 17.99, 15, 'Juul Pods'], ['JP6', 'Juul Pods Berry', 17.99, 2, 'Juul Pods'],
  ['RB1', 'Red Bull 8.4oz', 3.49, 12, 'Drinks'], ['RB2', 'Red Bull Sugar Free', 3.49, 6, 'Drinks'], ['CK1', 'Coke Can', 1.5, 48, 'Drinks'], ['PH1', 'Phone Charger', 9.99, 5, 'Accessories'],
].map(([sku, name, price, stock, cat]) => ({ sku, name, price, stock, cat, cost: 1, low: 5, taxes: [], show: true }));

// opts: user ({acctRole,name}), items, intent(body) -> {status, json} or throws, report(a,b)
export async function openPos(opts = {}) {
  const errors = [], calls = [], saved = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail && e.detail.message || e.message)));
  const store = { products: new Map((opts.items || ITEMS).map(p => [p.sku, JSON.parse(JSON.stringify(p))])), kv: new Map() };
  store.kv.set('settings', { storeName: opts.storeName || 'Sample Smoke Shop', categories: ['Cigarettes', 'Juul Pods', 'Drinks', 'Accessories'].map(name => ({ name })), taxGroups: [], ebtSetup: 1, ebtItemOnly: 1, nextOrder: 1001 });
  const user = opts.user || { acctRole: 'owner', name: 'Pat Owner' };
  const reg = opts.register || null, asked = [], scripts = [];
  const dom = new JSDOM(indexHtml.replace(/<script src="[^"]*"><\/script>/g, ''), {
    url: 'https://trivedipos.com/pos/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.fetch = async (url, o = {}) => {
        const body = o.body ? JSON.parse(o.body) : null; calls.push({ url: String(url), body, headers: o.headers });
        if (String(url) === '/api/tai/pos-intent') {
          try { const r = await opts.intent(body); return { ok: r.status < 400, status: r.status, json: async () => r.json }; } catch (e) { throw e; }
        }
        return { ok: false, status: 404, json: async () => ({}) };
      };
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { } }));
      const base = {
        isDesktop: true, isWeb: true, isAndroid: false,
        db: async (op, st, a, b) => {
          if (st === 'products') {
            if (op === 'all') return [...store.products.values()].map(p => JSON.parse(JSON.stringify(p)));
            if (op === 'put') { store.products.set(a.sku, JSON.parse(JSON.stringify(a))); saved.push({ store: 'products', sku: a.sku, price: a.price, stock: a.stock }); return; }
            if (op === 'del') { store.products.delete(a); return; }
            if (op === 'clear') { store.products.clear(); return; }
            if (op === 'putMany') { a.forEach(p => store.products.set(p.sku, p)); return; }
          }
          if (st === 'orders') return [];
          if (op === 'get') return store.kv.get(a);
          if (op === 'put') { store.kv.set(b, JSON.parse(JSON.stringify(a))); saved.push({ store: 'kv', key: b }); return; }
          if (op === 'all') return [];
          return undefined;
        },
        acctInfo: async () => ({ user: 'owner@example.com', name: user.name, role: user.acctRole, storeId: 's1', store: 'Sample Smoke Shop' }),
        report: async (a, b) => (opts.report ? opts.report(a, b) : { n: 0, items: {}, tend: {}, net: 0, tax: 0, total: 0, refN: 0, refunds: 0 }),
        getConfig: async () => ({}), printers: async () => [], comPorts: async () => [], scannerState: async () => ({}), licenseState: async () => null, stats: async () => null,
        lanState: async () => ({}), firstRunData: async () => null, historyState: async () => ({}),
      };
      if (reg) {
        const orders = () => reg.orders || [];
        Object.assign(base, {
          isWeb: false, acctInfo: undefined, openDrawer: async () => ({ ok: true }), print: async () => ({ ok: true }),
          askAI: async (kind, body) => { asked.push({ kind, body: body ? JSON.parse(JSON.stringify(body)) : undefined }); return reg.askAI ? reg.askAI(kind, body) : { linked: true }; },
          report: async (a, b) => { w.eval('S').orders = orders(); const R = w.report(a, b); w.eval('S').orders = []; return JSON.parse(JSON.stringify(R)); },
          ordersQuery: async ({ a, b, sku, status, limit = 400 }) => {
            const rows = orders().filter(o => (sku ? o.lines.some(l => l.sku === sku) : o.time >= a && o.time <= b) && (!status || status.includes(o.status))).sort((x, y) => y.time - x.time);
            return { count: rows.length, total: 0, rows: JSON.parse(JSON.stringify(rows.slice(0, limit))), item: null };
          },
        });
      }
      w.posAPI = new Proxy(base, { get: (t, k) => k in t ? t[k] : (typeof k === 'string' && /^on[A-Z]/.test(k) ? () => { } : async () => undefined) });
    },
  });
  const w = dom.window;
  w.addEventListener('error', e => errors.push('window error: ' + e.message));
  await until(() => w.document.querySelector('footer'), 4000);
  if (!reg) w.eval(askJs);   // what the page does itself by adding the script tag (jsdom does not fetch it)
  else {
    // a register must load nothing about the AI until the button is tapped; then stand in for the script file being read
    const add = w.document.body.appendChild.bind(w.document.body);
    w.document.body.appendChild = el => { add(el); if (el.tagName === 'SCRIPT' && /askpos\.js$/.test(el.src)) { scripts.push(el); setTimeout(() => { if (reg.noScript) el.onerror(); else { w.eval(askJs); el.onload(); } }, 0); } return el; };
    w.eval('S').user = reg.user === null ? null : { id: 'u1', perms: null, ...(reg.user || { name: 'Pat Owner', role: 'admin' }) };
    w.eval('S').screen = 'register'; w.render();
  }
  await sleep(50);
  return { w, dom, errors, calls, saved, store, asked, scripts, close: () => dom.window.close() };
}
