// Shared helper for the browser tests and pictures of the "AI" button and speaking: the REAL source/app in a real Chromium, with a pretend
// posAPI (a register, or the web back office), a pretend AI and a pretend microphone. Made-up store data only.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
// GitHub's checker has no browser: the tests that need one are skipped there, as in ai.test.mjs
export const hasBrowser = fs.existsSync('/opt/npm-tools/node_modules/playwright');
const { chromium } = hasBrowser ? createRequire('/opt/npm-tools/node_modules/')('playwright') : {};
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const app = path.join(root, 'source/app');
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export const ITEMS = [
  ['049000000443', 'Coca-Cola 12oz Can', 1.50, 48, 'Drinks', .55], ['049000000450', 'Coca-Cola 20oz', 2.50, 30, 'Drinks', 1.20], ['049000000467', 'Coca-Cola 2 Liter', 3.50, 12, 'Drinks', 2.00],
  ['049000000474', 'Diet Coke 20oz', 2.50, 18, 'Drinks', 1.20], ['611269991000', 'Red Bull 8.4oz', 3.49, 24, 'Drinks', 1.90], ['012000001291', 'Pepsi 20oz', 2.29, 22, 'Drinks', 1.05],
  ['028200000000', 'Marlboro Red Carton', 85.99, 12, 'Tobacco', 70], ['100000000017', 'Juul Pods Mint', 17.99, 30, 'Vape', 11], ['028400000000', 'Lays Classic', 2.49, 16, 'Snacks', 1.1], ['040000000000', 'Snickers Bar', 1.79, 40, 'Candy', .8],
].map(([sku, name, price, stock, cat, cost]) => ({ sku, name, price, stock, cat, cost, low: 5, taxes: [], show: true, ageCheck: cat === 'Tobacco' || cat === 'Vape' }));
const CATS = [['Drinks', '#2563eb'], ['Snacks', '#b45309'], ['Candy', '#be185d'], ['Tobacco', '#475569'], ['Vape', '#7c3aed']].map(([name, color]) => ({ name, color }));

// A WAV for the pretend microphone: a voice-like tone for `talk` seconds, then quiet.
export function fakeVoice(talk = 1.5, quiet = 30) {
  const rate = 16000, n = Math.round(rate * (talk + quiet)), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < rate * talk; i++) b.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 300 / rate) * 12000 * (0.6 + 0.4 * Math.sin(i / 700))), 44 + i * 2);
  const f = path.join(os.tmpdir(), 'askpos-voice-' + process.pid + '-' + talk + '.wav'); fs.writeFileSync(f, b); return f;
}

export async function launch(voiceFile = fakeVoice()) {
  const server = http.createServer((req, res) => {
    const f = path.join(app, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(app) || !fs.existsSync(f)) { res.statusCode = 404; return res.end(); }
    res.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html; charset=utf-8' : f.endsWith('.json') ? 'application/json' : 'application/octet-stream');
    res.end(fs.readFileSync(f));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-audio-capture=' + voiceFile + '%noloop', '--autoplay-policy=no-user-gesture-required'] });
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  return { browser, url, close: async () => { await browser.close(); server.close(); } };
}

// opts: size [w,h], user ({name, role}), android, touch, mics (how many microphones: 1 or 0), ai(kind, body) -> what posAPI.askAI answers
export async function openRegister(B, opts = {}) {
  const [width, height] = opts.size || [1366, 768];
  const ctx = await B.browser.newContext({ viewport: { width, height }, hasTouch: !!opts.touch, permissions: ['microphone'] });
  const page = await ctx.newPage(), errors = [], asked = [], box = { ai: opts.ai };
  page.on('pageerror', e => errors.push(e.message));
  await page.exposeFunction('pretendAI', async (kind, body) => { asked.push({ kind, body }); return kind === 'status' ? { linked: true } : box.ai ? await box.ai(kind, body) : { status: 503, json: {} }; });
  await page.addInitScript(({ items, cats, android, mics }) => {
    const store = { products: new Map(items.map(p => [p.sku, p])), kv: new Map() };
    store.kv.set('settings', { storeName: 'Sample Corner Store', categories: cats, taxGroups: [], ebtSetup: 1, ebtItemOnly: 1, nextOrder: 1001 });
    const copy = x => x === undefined ? x : JSON.parse(JSON.stringify(x));
    const base = {
      isDesktop: true, isWeb: false, isAndroid: !!android,
      db: async (op, st, a, b) => {
        if (st === 'products') { if (op === 'all') return copy([...store.products.values()]); if (op === 'put') store.products.set(a.sku, copy(a)); if (op === 'del') store.products.delete(a); return; }
        if (st === 'orders') return [];
        if (op === 'get') return copy(store.kv.get(a)); if (op === 'put') { store.kv.set(b, copy(a)); return; } return op === 'all' ? [] : undefined;
      },
      askAI: (kind, body) => window.pretendAI(kind, body), getConfig: async () => ({}), printers: async () => [], comPorts: async () => [], scannerState: async () => ({}),
      licenseState: async () => null, stats: async () => null, lanState: async () => ({}), firstRunData: async () => null, historyState: async () => ({}), openDrawer: async () => ({ ok: true }), print: async () => ({ ok: true }),
    };
    window.posAPI = new Proxy(base, { get: (t, k) => k in t ? t[k] : (typeof k === 'string' && /^on[A-Z]/.test(k) ? () => { } : async () => undefined) });
    // how many microphones this pretend register has; window.plug(n) is someone plugging one in or out
    window.__mics = mics;
    const md = navigator.mediaDevices, real = md.enumerateDevices.bind(md);
    md.enumerateDevices = async () => (await real()).filter(d => d.kind !== 'audioinput').concat(window.__mics ? [{ kind: 'audioinput', deviceId: 'default', label: '' }] : []);
    window.plug = n => { window.__mics = n; md.dispatchEvent(new Event('devicechange')); };
  }, { items: opts.items || ITEMS, cats: CATS, android: opts.android, mics: opts.mics === undefined ? 1 : opts.mics });
  await page.goto(B.url);
  await page.waitForFunction(() => typeof S !== 'undefined' && S.settings && S.products.length);
  await page.evaluate(u => { closeModal(); S.setupMode = false; S.user = { id: 'u1', perms: null, ...u }; S.screen = 'register'; render(); }, opts.user || { name: 'Pat Owner', role: 'admin' });
  if (opts.mics !== 0) await page.waitForFunction(() => !document.querySelector('.gbar .aibtn') || document.querySelector('.gbar .aimic'));
  return { page, ctx, errors, asked, box, close: () => ctx.close() };
}
