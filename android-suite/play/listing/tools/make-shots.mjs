// Store pictures for the "Trivedi" app (Google Play and App Store). Made-up company, receipts, PDFs and chat only.
// The three apps' screens are the REAL website pages of this repo (in-app mode), run on this computer with a pretend AI computer;
// Home and the app's own bar are DRAWN here after android-suite's Home.java / ios-suite's HomeView.swift. Nothing touches trivedipos.com.
// Before the real pictures are sent, compare Home and the bars with the app on a real phone.
// Run from the repo root (needs Playwright + ws in /opt/npm-tools, and the two builds):
//   (cd pdfstudio && npm ci --ignore-scripts && node build.mjs) && bash cloud/build-public.sh
//   PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs android-suite/play/listing/tools/make-shots.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { start } from '../../../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright'); const WebSocket = require('ws');
const root = path.resolve(new URL('../../../..', import.meta.url).pathname);
const { PDFDocument, StandardFonts, rgb } = createRequire(path.join(root, 'pdfstudio/package.json'))('pdf-lib');
globalThis.window = globalThis;
await import('../../../../ledger/app/vault.js'); const V = globalThis.LDVault;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-shots-'));
const TOOLS = path.join(root, 'android-suite/play/listing/tools');
const PLAY = path.join(root, 'android-suite/play/listing'), IOS = path.join(root, 'ios-suite/appstore/screens');
const PW = 'sample pictures only 42';
const wait = ms => new Promise(r => setTimeout(r, ms));
const b64 = f => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');

// ---------- the pretend server ----------
const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
{ const nv = await V.newVault(PW), u = { username: 'sam@example.com', email: 'sam@example.com', name: 'Sam Sample', admin: false, apps: { books: true, pdf: true, ai: true }, created: new Date().toISOString(), vault: nv.vault };
  ledger.setPw(u, await V.authFor('sam@example.com', PW)); ledger.setRec(u, await V.recAuthFor('sam@example.com', nv.recovery)); ledger.saveUser(u); }
const AIKEY = crypto.randomBytes(32).toString('hex');
{ const C = ledger.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); ledger.setCfg(C); }
let receiptAnswer = null;
const socket = await new Promise(res => {
  const ws = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
  ws.on('open', () => { ws.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true } })); setTimeout(() => res(ws), 300); });
  ws.on('message', raw => { const m = JSON.parse(raw.toString()); if (m.t === 'job') ws.send(JSON.stringify({ t: 'done', id: m.id, result: receiptAnswer })); });
});
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const today = new Date().toLocaleDateString('en-CA');

// ---------- made-up PDFs ----------
async function pdf(title, lines, sign) {
  const d = await PDFDocument.create(), p = d.addPage([612, 792]), f = await d.embedFont(StandardFonts.Helvetica), B = await d.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(.1, .12, .18), blue = rgb(.12, .37, .75);
  p.drawRectangle({ x: 0, y: 760, width: 612, height: 32, color: blue });
  p.drawText('SAMPLE CORNER SHOP LLC', { x: 56, y: 712, size: 13, font: B, color: blue });
  p.drawText('100 Example Street, Anytown', { x: 56, y: 694, size: 11, font: f, color: ink });
  p.drawText(title, { x: 56, y: 646, size: 24, font: B, color: ink });
  lines.forEach((t, i) => p.drawText(t, { x: 56, y: 608 - i * 23, size: 12.5, font: f, color: ink }));
  if (sign) for (const [x, who] of [[56, 'Shop owner'], [330, 'Service provider']]) { p.drawLine({ start: { x, y: 200 }, end: { x: x + 220, y: 200 }, color: ink, thickness: 1 }); p.drawText(who + ' signature and date', { x, y: 182, size: 10.5, font: f, color: ink }); }
  return Buffer.from(await d.save());
}
const FILES = [
  ['Holiday opening hours.pdf', await pdf('Holiday opening hours', ['December 24: 9 am to 3 pm', 'December 25: closed', 'December 31: 9 am to 5 pm', 'January 1: 11 am to 5 pm'])],
  ['Supply order form.pdf', await pdf('Supply order form', ['Paper bags, medium ........ 10 packs', 'Register tape rolls ........ 24 rolls', 'Surface cleaner ............ 6 bottles', 'Price labels ............... 4 packs'], true)],
  ['Window cleaning agreement.pdf', await pdf('Window cleaning agreement', ['This sample agreement is between Sample Corner Shop LLC', 'and Example Window Care (both made up).', '', '1. Windows are cleaned inside and out twice a month.', '2. The price is $80.00 for each visit.', '3. Either side may end the agreement with 30 days notice.', '4. Payment is due within 15 days of the invoice.', '', 'Please read, fill in the date and sign below.'], true)],
];
FILES.forEach(([n, d]) => fs.writeFileSync(path.join(TMP, n), d));

// ---------- the pages, at one device's size ----------
const NOCHROME = '[data-account-bar],#lockTrial,.mh-trial,a[href="/ai/android"],a[href="/download"]{display:none!important}::-webkit-scrollbar{display:none}';
async function context(dev, width, height) {
  const ua = (dev.ios ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' : 'Mozilla/5.0 (Linux; Android 15; wv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36') + ' TrivediApp/1.0.0';
  const c = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dev.dpr, hasTouch: true, isMobile: true, colorScheme: 'dark', userAgent: ua, locale: 'en-US' });
  await c.addInitScript(([platform, css]) => {
    window.trivediApp = { platform, version: '1.0.0' }; delete window.showOpenFilePicker; delete Window.prototype.showOpenFilePicker;
    try { window.showOpenFilePicker = undefined; window.showSaveFilePicker = undefined; } catch (e) { /* read only */ }
    addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
  }, [dev.ios ? 'ios' : 'android', NOCHROME]);
  return c;
}
let companyMade = false;
async function ledgerShots(c, dev, out) {
  const p = await c.newPage();
  await p.goto(h.url + '/books/login?next=/books/?inapp=1');
  await p.locator('#user').fill('sam@example.com'); await p.locator('#pw').fill(PW); await p.locator('#go').click();
  await p.waitForFunction(() => window.ledgerDeskApp && window.ledgerDeskApp.views.scan, null, { timeout: 30000 });
  if (!companyMade) {
    await p.evaluate(async () => {
      const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id;
      const d = new Date(), day = n => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - n)).toISOString().slice(0, 10);
      L.S.company = 'Sample Corner Shop LLC';
      const acct = (i, name, type) => { if (!L.S.accounts.some(a => a.name === name)) L.S.accounts.push({ id: i, name, type, detail: 'other', sys: '' }); return id(name); };
      const chk = id('Business Checking'), sales = acct('s1', 'Shop Sales', 'income'), sup = acct('s2', 'Store Supplies', 'expense'), util = acct('s3', 'Utilities', 'expense'), rent = acct('s4', 'Rent', 'expense'), clean = acct('s5', 'Cleaning', 'expense');
      let n = 0; const t = (ago, payee, amount, cat) => L.S.txns.push({ id: 'x' + (++n), date: day(ago), payee, amount, accountId: chk, categoryId: cat, source: 'qbo' });
      t(75, 'Opening balance', 8200, id('Opening Balance Equity'));
      for (const [ago, amt] of [[68, 3910], [54, 4280], [40, 4015], [26, 4470], [19, 4120.5], [12, 4688.25], [5, 5012.75]]) t(ago, 'Card sales deposit', amt, sales);
      for (const ago of [66, 36, 6]) t(ago, 'Example Property Rent', -1850, rent);
      t(58, 'Anytown Power and Water', -268.4, util); t(28, 'Anytown Power and Water', -291.15, util);
      t(33, 'Sample Supply Co', -412.6, sup); t(15, 'Sample Supply Co', -238.9, sup);
      t(11, 'Example Window Care', -80, clean); t(8, 'Sample Internet Service', -74.99, util);
      t(3, 'Corner Paper Goods', -63.2, id('Uncategorized Expense')); t(2, 'City Parking Permit', -35, id('Uncategorized Expense')); t(1, 'Card sales deposit', 1644.3, sales);
      L.save(); await window.ledgerServer.flushed();
    });
    companyMade = true;
    await p.reload(); await p.waitForFunction(() => window.ledgerDeskApp && window.ledgerDeskApp.views.scan);
  }
  const go = async v => { await p.evaluate(v => window.ledgerDeskApp.go(v), v); await wait(900); };
  const snap = async name => { await p.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); const m = document.querySelector('#main'); if (m) m.scrollTop = 0; }); await wait(300); await p.screenshot({ path: path.join(out, name + '.png') }); };
  await go('dashboard'); await snap('books');
  if (dev.full) {
    await p.locator('#mobileNav').getByRole('button', { name: 'Transactions' }).click(); await wait(900); await snap('txns');
    // a made-up receipt, read by the pretend AI computer
    const picture = await p.evaluate(() => {
      const cv = document.createElement('canvas'); cv.width = 900; cv.height = 1200; const g = cv.getContext('2d');
      g.fillStyle = '#fbfaf5'; g.fillRect(0, 0, 900, 1200); g.fillStyle = '#1c1c1c'; g.textAlign = 'center';
      g.font = 'bold 56px monospace'; g.fillText('SAMPLE SUPPLY CO', 450, 110); g.font = '30px monospace'; g.fillText('200 Example Avenue - Anytown', 450, 165); g.fillText('(made-up receipt)', 450, 205);
      g.font = '34px monospace';
      [['Receipt', 'R-10482'], ['Paper bags x10', '42.00'], ['Register tape x24', '31.20'], ['Surface cleaner x6', '23.94'], ['SUBTOTAL', '97.14'], ['TAX', '6.80'], ['TOTAL', '103.94']].forEach((r, i) => { g.textAlign = 'left'; g.fillText(r[0], 90, 320 + i * 80); g.textAlign = 'right'; g.fillText(r[1], 810, 320 + i * 80); });
      g.textAlign = 'center'; g.fillText('THANK YOU', 450, 1000);
      return cv.toDataURL('image/jpeg', 0.9).split(',')[1];
    });
    const receipt = path.join(TMP, 'receipt.jpg'); fs.writeFileSync(receipt, Buffer.from(picture, 'base64'));
    receiptAnswer = { kind: 'receipt', vendor: 'Sample Supply Co', date: today, total: 103.94, tax: 6.8, number: 'R-10482', memo: '', payer: '', items: [{ description: 'Paper bags', amount: 42 }, { description: 'Register tape', amount: 31.2 }, { description: 'Surface cleaner', amount: 23.94 }], category: 'Store Supplies' };
    await go('scan');
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: 'Take a photo' }).click()]);
    await chooser.setFiles(receipt);
    await p.getByRole('button', { name: 'Read it' }).click();
    await p.getByRole('heading', { name: 'Check and save' }).waitFor();
    await wait(700); await snap('scan');
  }
  await p.close();
}
async function pdfShots(c, dev, out) {
  const p = await c.newPage(), dist = path.join(root, 'pdfstudio/dist-web/app');
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };
  await p.route('**/pdfstudio/**', route => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith('/pdfstudio/api/')) return route.fulfill({ json: u.pathname.endsWith('/me') ? { user: { username: 'sam@example.com', role: 'user' } } : { files: [], used: 0, quota: 1e9, contacts: [], signatures: [], items: [] } });
    const f = path.join(dist, u.pathname.replace(/^\/pdfstudio\/app\/?/, '') || 'index.html');
    return fs.existsSync(f) && fs.statSync(f).isFile() ? route.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' }) : route.fulfill({ status: 404, body: '' });
  });
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(h.url + '/pdfstudio/app/?inapp=1'); await wait(2500);
  const open = async name => {
    const [chooser] = await Promise.all([p.waitForEvent('filechooser', { timeout: 15000 }), p.locator('.mh-actions [data-id=open]:visible, [data-action=open]:visible').first().click()]);
    await chooser.setFiles(path.join(TMP, name)); await wait(2500);
  };
  await p.screenshot({ path: path.join(out, 'pdfstart.png') });
  const narrow = await p.locator('.mh-actions').isVisible();
  if (narrow) {
    for (const [n] of FILES.slice(0, 2)) { await open(n); await p.evaluate(() => window.pdfAndroidBack && window.pdfAndroidBack()); await wait(1500); }
    await open(FILES[2][0]); await p.screenshot({ path: path.join(out, 'pdfdoc.png') });
    await p.evaluate(() => window.pdfAndroidBack && window.pdfAndroidBack()); await wait(2000);
    await p.screenshot({ path: path.join(out, 'pdfhome.png') });
  } else { await open(FILES[2][0]); await p.screenshot({ path: path.join(out, 'pdfdoc.png') }); }
  if (errors.length) console.log('pdf page errors', errors);
  await p.close();
}
const ANSWER = '## Happy holidays\n\n| Day | Hours |\n| --- | --- |\n| December 24 | 9 am to 3 pm |\n| December 25 | Closed |\n| January 1 | 11 am to 5 pm |\n\nSee you in the new year!';
async function aiShots(c, dev, out) {
  const p = await c.newPage();
  await p.route('**/api/tai/**', route => {
    const u = new URL(route.request().url()).pathname;
    const json = u.endsWith('/status') ? { can: true, name: 'Sam', online: true, ready: true, models: [{ name: 'qwen:latest' }], media: false, ad: false, doc: false }
      : u.includes('/chats/save') ? { ok: true } : u.includes('/chats') ? { chats: [], projects: [] } : u.endsWith('/ask') ? { id: 'a1', model: 'qwen:latest' }
      : u.endsWith('/part') ? { text: ANSWER, next: ANSWER.length, done: true } : u.endsWith('/load') ? { online: true, state: 'ready', busy: 0, max: 2 } : u.includes('/sched') ? { tasks: [], list: [] } : u.includes('/memory') ? { items: [], on: true } : { ok: true };
    route.fulfill({ json });
  });
  await p.goto(h.url + '/ai/?inapp=1'); await p.locator('#q').waitFor(); await wait(800);
  await p.locator('#q').fill('Make a short holiday hours sign for my shop'); await p.locator('#send').click();
  await p.getByText('See you in the new year').first().waitFor(); await wait(1200);
  await p.evaluate(() => { document.activeElement.blur(); }); await wait(300);
  await p.screenshot({ path: path.join(out, 'ai.png') });
  if (dev.full) {
    const more = p.locator('[data-more]').last();
    if (await more.count()) { await more.click(); await p.locator('[data-report]').last().click(); await wait(700); await p.screenshot({ path: path.join(out, 'report.png') }); }
  }
  await p.close();
}

// ---------- the app's own parts, drawn ----------
const S = { home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>', ledger: '<path d="M6 3h11a1 1 0 011 1v16a1 1 0 01-1 1H6a2 2 0 01-2-2V5a2 2 0 012-2zM8 3v18M11 8h4M11 12h4"/>', pdf: '<path d="M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h7"/>', ai: '<path d="M12 3.5l2.2 6.3 6.3 2.2-6.3 2.2-2.2 6.3-2.2-6.3L3.5 12l6.3-2.2z"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>', grid: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>', up: '<path d="M6 15l6-6 6 6"/>', go: '<path d="M9 5l7 7-7 7"/>', scan: '<path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M7 12h10"/>' };
const svg = (n, size, color, w = 1.8) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${S[n]}</svg>`;
const aiIcon = '<svg width="48" height="48" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#0B1437"/><path fill="#FFC531" d="M32 9l6.8 16.2L55 32l-16.2 6.8L32 55l-6.8-16.2L9 32l16.2-6.8z"/></svg>';
const img = f => `<img width="48" height="48" style="border-radius:12px" src="${b64(path.join(TOOLS, f))}">`;
function homeHtml(wide) {
  const row = (icon, t, line, mac) => `<div class="row">${icon}<div class="w"><b>${t}</b><span>${line}</span>${mac ? '<em><i></i>Mac: Ready</em>' : ''}</div>${svg('go', 20, '#99A1B0')}</div>`;
  const q = (icon, t) => `<div class="q">${svg(icon, 22, '#F2B84B')}<b>${t}</b></div>`;
  const date = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  return `<div class="home ${wide ? 'wide' : ''}"><div class="head"><div><span>${date}</span><h1>Good morning, Sam</h1></div><div class="me">SS</div></div>
  <div class="body"><div class="apps">${row(img('ic_ledger.png'), 'Ledger Desk', 'Bookkeeping and accounts for your business')}${row(img('ic_pdf.png'), 'PdfStudio', 'Edit, scan and sign PDF files')}${row(aiIcon, 'TrivediAI', 'Your own AI assistant: ask, write and make things', true)}</div>
  <div class="quick"><h2>Shortcuts</h2>${q('ai', 'Ask TrivediAI')}${q('scan', 'Scan to PDF')}${q('ledger', 'Scan a receipt')}</div></div></div>`;
}
const CSS = `*{box-sizing:border-box;margin:0;padding:0}body{font-family:Roboto,Inter,sans-serif;background:#101217;color:#ECEEF3;overflow:hidden}
.cap{display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;font-family:Inter,sans-serif}
.cap h1{font-weight:700;letter-spacing:-.015em;line-height:1.15}.cap p{color:#99A1B0;line-height:1.3}.cap u{display:block;background:#F2B84B;border-radius:9px;text-decoration:none}
.frame{margin:0 auto;overflow:hidden;border:2px solid #333845;background:#101217}
.screen{display:flex;flex-direction:column;transform-origin:0 0;background:#101217}.screen img.web{display:block}
.apps-row{height:40px;border-top:1px solid #272B35;display:flex;align-items:center;justify-content:center;background:#101217}
.apps-row span{height:28px;padding:0 16px 0 14px;border-radius:14px;background:#232833;display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700}
.tabs{height:59px;border-top:1px solid #272B35;display:flex;justify-content:center}.tabs div,.rail div{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:12px;color:#99A1B0}.tabs div{width:128px}.tabs .on,.rail .on{color:#F2B84B;font-weight:700}
.wrap{display:flex}.rail{width:92px;border-right:1px solid #272B35;display:flex;flex-direction:column;gap:12px;padding:16px 0}.rail div{height:52px}
.home{padding:20px 20px 32px;flex:1;overflow:hidden}.home.wide{padding:64px 32px}.head{display:flex;align-items:center;gap:12px}.head>div:first-child{flex:1}.head span{font-size:14px;color:#99A1B0}.head h1{font-size:28px;margin-top:4px;letter-spacing:-.01em}
.me{width:40px;height:40px;border-radius:20px;background:#232833;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700}
.apps{margin-top:28px;display:flex;flex-direction:column;gap:12px}.row{min-height:88px;background:#191C23;border-radius:20px;display:flex;align-items:center;padding:16px 12px 16px 16px;gap:16px}.row .w{flex:1;display:flex;flex-direction:column;gap:4px}.row b{font-size:17px}.row span{font-size:14px;color:#99A1B0}
.row em{font-style:normal;font-size:12px;display:flex;align-items:center;gap:8px;margin-top:4px}.row em i{width:8px;height:8px;border-radius:4px;background:#58C08A}
.quick{margin-top:28px;display:flex;flex-direction:column;gap:12px}.quick h2{font-size:14px;color:#99A1B0;padding-left:4px}.q{min-height:56px;background:#191C23;border-radius:20px;display:flex;align-items:center;gap:12px;padding:12px 16px}.q b{font-size:14px}
.wide .body{display:flex;gap:24px;margin-top:32px}.wide .apps{flex:3;margin:0}.wide .quick{flex:2;margin:0}`;
const TOOL = { books: 'ledger', txns: 'ledger', scan: 'ledger', pdfhome: 'pdf', pdfdoc: 'pdf', ai: 'ai', report: 'ai', home: 'home' };
function chrome(dev, key) {
  const on = TOOL[key], names = [['home', 'Home'], ['ledger', 'Ledger Desk'], ['pdf', 'PdfStudio'], ['ai', 'TrivediAI']];
  if (dev.bar === 'rail') return `<div class="rail">${names.map(([k, n]) => `<div class="${k === on ? 'on' : ''}">${svg(k, 24, k === on ? '#F2B84B' : '#99A1B0')}${n}</div>`).join('')}</div>`;
  if (dev.bar === 'tabs') return `<div class="tabs">${[...names, ['more', 'More']].map(([k, n]) => `<div class="${k === on ? 'on' : ''}">${svg(k, 24, k === on ? '#F2B84B' : '#99A1B0')}${n}</div>`).join('')}</div>`;
  if (on === 'home') return `<div class="tabs">${[...names, ['more', 'More']].map(([k, n]) => `<div style="width:20%" class="${k === on ? 'on' : ''}">${svg(k, 24, k === on ? '#F2B84B' : '#99A1B0')}${n}</div>`).join('')}</div>`;   // Home on a phone has the full tab bar
  return `<div class="apps-row"><span>${svg('grid', 16, '#F2B84B', 2)}Apps${dev.ios ? svg('up', 12, '#99A1B0', 3) : ''}</span></div>`;
}
const barH = (dev, key) => dev.bar === 'rail' ? 0 : dev.bar === 'tabs' || key === 'home' ? 59 : 40;
const size = dev => { const sw = Math.floor((dev.W - 2 * dev.m) / dev.dpr), sh = Math.floor((dev.H - dev.band - dev.m) / dev.dpr); return { sw, sh, ww: sw - (dev.bar === 'rail' ? 92 : 0) }; };
async function compose(dev, raw, key, title, sub, file) {
  const { sw, sh, ww } = size(dev), K = dev.W / 1080, fs1 = Math.round(Math.min(dev.band * 0.19, 56 * K)), fs2 = Math.round(fs1 * 0.56);
  const body = key === 'home' ? homeHtml(ww >= 600) : `<img class="web" width="${ww}" height="${sh - barH(dev, key)}" src="${b64(path.join(raw, key + '.png'))}">`;
  const z = key === 'home' && sh < 760 ? 760 / sh : 1;
  const column = `<div style="width:${key === 'home' ? Math.round(sw * z) - (dev.bar === 'rail' ? 92 : 0) : ww}px;height:${Math.round(sh * z)}px;display:flex;flex-direction:column">${body}${dev.bar === 'rail' ? '' : chrome(dev, key)}</div>`;
  const inner = dev.bar === 'rail' ? `<div class="wrap" style="height:${Math.round(sh * z)}px">${chrome(dev, key)}${column}</div>` : column;
  const html = `<!doctype html><meta charset="utf-8"><style>${CSS}</style><div class="cap" style="height:${dev.band}px;padding:0 ${dev.m}px;gap:${Math.round(fs1 * .3)}px"><u style="width:${fs1 * 1.4}px;height:${Math.round(fs1 * .13)}px"></u><h1 style="font-size:${fs1}px">${title}</h1><p style="font-size:${fs2}px">${sub}</p></div>
  <div class="frame" style="width:${sw * dev.dpr + 4}px;height:${sh * dev.dpr + 4}px;border-radius:${Math.round(28 * K)}px"><div class="screen" style="width:${Math.round(sw * z)}px;height:${Math.round(sh * z)}px;transform:scale(${dev.dpr / z})">${inner}</div></div>`;
  const c = await browser.newContext({ viewport: { width: dev.W, height: dev.H }, deviceScaleFactor: 1 }), p = await c.newPage();
  fs.writeFileSync(path.join(TMP, 'frame.html'), html); await p.goto('file://' + path.join(TMP, 'frame.html')); await wait(250);
  const wide = await p.evaluate(() => [...document.querySelectorAll('.cap h1,.cap p')].some(e => e.scrollWidth > e.clientWidth + 1));
  if (wide) throw new Error('caption too wide: ' + title);
  await p.screenshot({ path: file }); await c.close(); console.log(path.relative(root, file));
}

const CAP = {
  home: ['Three business tools, one sign-in', 'Ledger Desk, PdfStudio and TrivediAI'],
  books: ['Your books at a glance', 'Bookkeeping for your business'],
  scan: ['Scan a receipt and check it', 'Nothing goes in your books until you tap Save'],
  txns: ['Sort your transactions', 'Pick a category for each one'],
  pdfhome: ['Scan and open PDF files', 'Your recent documents in one place'],
  pdfdoc: ['Fill in, mark up and sign PDFs', 'Or send one to someone else to sign'],
  ai: ['Ask TrivediAI', 'An assistant that runs on our own computers'],
  report: ['Report an answer', 'Tap More under any answer to report it'],
};
const DEVICES = [
  { id: 'play-phone', W: 1080, H: 1920, dpr: 2.5, band: 288, m: 40, full: true, bar: 'apps', dir: PLAY + '/screenshots/phone', list: ['home', 'books', 'scan', 'txns', 'pdfhome', 'pdfdoc', 'ai', 'report'] },
  { id: 'play-7in', W: 1440, H: 2560, dpr: 2.2, band: 340, m: 56, bar: 'apps', dir: PLAY + '/screenshots/tablet-7in', list: ['home', 'books', 'pdfdoc', 'ai'] },
  { id: 'play-10in', W: 1800, H: 3200, dpr: 2.1, band: 420, m: 64, bar: 'tabs', dir: PLAY + '/screenshots/tablet-10in', list: ['home', 'books', 'pdfdoc', 'ai'] },
  { id: 'ios-iphone', W: 1320, H: 2868, dpr: 3, band: 420, m: 56, ios: true, full: true, bar: 'apps', dir: IOS + '/iphone-6.9', list: ['home', 'books', 'scan', 'pdfhome', 'pdfdoc', 'ai'] },
  { id: 'ios-ipad', W: 2064, H: 2752, dpr: 2, band: 340, m: 64, ios: true, bar: 'rail', dir: IOS + '/ipad-13', list: ['home', 'books', 'pdfdoc', 'ai'] },
];
for (const dev of DEVICES.filter(d => !process.env.ONLY || d.id === process.env.ONLY)) {
  const raw = path.join(process.env.RAW || TMP, dev.id); fs.mkdirSync(raw, { recursive: true }); fs.rmSync(dev.dir, { recursive: true, force: true }); fs.mkdirSync(dev.dir, { recursive: true });
  const { sh, ww } = size(dev), c = await context(dev, ww, sh - barH(dev, 'books'));
  await ledgerShots(c, dev, raw); await pdfShots(c, dev, raw); await aiShots(c, dev, raw); await c.close();
  let n = 0;
  for (const key of dev.list) await compose(dev, raw, key, ...CAP[key], `${dev.dir}/${String(++n).padStart(2, '0')}-${key}.png`);
}
socket.close(); await browser.close(); h.close(); process.exit(0);
