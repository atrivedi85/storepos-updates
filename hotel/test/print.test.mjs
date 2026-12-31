// Print test (Dec 8, 2026, owner: "Print does nothing on the Departure list"). Every Print button must put something into #print and call print;
// the browser's own Print (Ctrl+P) must not give an empty page; inside the phone/tablet app the page must ask the app to print.
//   PORT=<p> OWNER=1 node --no-warnings hotel/test/server.mjs "$PWD" <p>   (wait for "ready"), then   PORT=<p> node hotel/test/print.test.mjs
import { createRequire } from 'node:module'; const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const base = 'http://localhost:' + (process.env.PORT || 8791) + '/hotel/'; const errs = []; let fails = 0;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
// window.print is replaced BEFORE the app loads, so the app's own window.print (which calls the browser's) ends up here: it notes what #print holds.
await ctx.addInitScript(() => { window.__prints = []; window.print = () => { const el = document.getElementById('print'); window.__prints.push({ len: el ? el.innerText.trim().length : -1, text: el ? el.innerText.trim().slice(0, 120) : '' }); }; });
const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', e => errs.push('PAGE ' + e.message)); p.on('dialog', d => d.accept(''));
const m = await b.newPage({ viewport: { width: 1400, height: 900 } }); m.on('dialog', d => d.accept(''));   // the master: its own browser (own sign-in)
const go = (pg, sel) => pg.evaluate(q => document.querySelector(q).click(), sel);
const step = async (n, f) => { try { await f(); console.log('ok   ' + n); } catch (e) { fails++; console.log('FAIL ' + n + ': ' + e.message.split('\n')[0]); } };
const lastPrint = async (before) => { await p.waitForFunction(n => window.__prints.length > n, before, { timeout: 6000 }); return p.evaluate(() => window.__prints[window.__prints.length - 1]); };
const printed = async (click, want) => { const n = await p.evaluate(() => window.__prints.length); await click(); const r = await lastPrint(n); if (r.len < 20) throw new Error('printed page is empty (' + r.len + ' characters)'); if (want && !new RegExp(want, 'i').test(r.text)) throw new Error('printed "' + r.text.slice(0, 60) + '", expected ' + want); return r; };

let ownerLink = '';
await m.goto(base);
await step('setup: master, hotel, owner', async () => {
  await m.fill('#ln', 'Arpit'); await m.fill('#lu', 'seller@example.com'); await m.fill('#lp', 'masterpassword1'); await m.click('button[type=submit]'); await m.waitForSelector('[data-act=mHotelNew]');
  await m.click('[data-act=mHotelNew]'); await m.fill('#mh_name', 'Demo Inn'); await m.fill('#mh_ownerName', 'Olive Owner'); await m.fill('#mh_ownerEmail', 'olive@demo.com'); await m.selectOption('#mh_template', 'ky55'); await m.click('[data-act=mHotelSave]'); await m.waitForSelector('#linkTxt'); ownerLink = (await m.inputValue('#linkTxt')).replace(/^https?:\/\/[^/]+\/hotel\//, base);
  await p.goto(ownerLink); await p.waitForSelector('#lp2'); await p.fill('#lp', 'ownerpassword1'); await p.fill('#lp2', 'ownerpassword1'); await p.click('button[type=submit]'); await p.waitForSelector('#rcCode');
  await p.check('#rcOk'); await p.click('#rcGo'); await p.waitForSelector('.tiles');
});
// The reservation wizard (same as ui.test.mjs): room type, room, guest, then the final button.
const wiz = async (pg, o = {}) => {
  await pg.waitForSelector('#r_nights'); await pg.click('[data-act=wizNext]'); await pg.waitForSelector('[data-act=wizType]');
  await pg.click(`tr[data-type="${o.type}"] td:nth-child(2)`); await pg.waitForSelector(`tr.hi[data-type="${o.type}"]`); if (o.room) await pg.selectOption('#r_room', o.room); await pg.click(`[data-act=wizType][data-type="${o.type}"]`);
  await pg.waitForSelector('#r_last'); for (const [k, v] of Object.entries(o.guest || {})) await pg.fill('#r_' + k, v);
  await pg.click('[data-act=wizNext]'); await pg.waitForSelector('[data-act=saveRes]'); await pg.click('[data-act=saveRes]');
};
await step('setup: a walk-in guest (checked in)', async () => {
  await go(p, '[data-act=walkIn]');
  // a new private hotel that is not live yet is asked first ("This makes your hotel live", setupguide.js, Dec 31 2026): its owner says yes
  if (await p.evaluate(() => typeof lvSoon === 'function' && lvSoon() && !ED)) { await p.waitForSelector('#lvBox'); await p.click('#lvYes'); }
  await p.waitForSelector('#r_arrive:disabled'); await wiz(p, { type: 'NK', room: '102', guest: { last: 'Printer', first: 'Paula', dob: '1990-01-01' } });
  await p.waitForTimeout(1500); await p.evaluate(() => { document.querySelector('#modal').innerHTML = ''; ED = null; FO = null; }); await p.evaluate(() => refresh());
  const n = await p.evaluate(() => S.res.filter(r => r.status === 'inhouse').length); if (!n) throw new Error('nobody in house');
});
for (const [nav, want] of [['departures', 'Departures'], ['arrivals', 'Arrivals'], ['inhouse', 'In House']])
  await step(`${want} list: PRINT button prints the list`, async () => { await go(p, `[data-nav=${nav}]`); await p.waitForSelector('[data-act=printList]'); await printed(() => p.click('[data-act=printList]'), want); });
await step('In House list printout has the guest and no buttons', async () => { await go(p, '[data-nav=inhouse]'); const r = await printed(() => p.click('[data-act=printList]')); const html = await p.evaluate(() => document.getElementById('print').innerHTML); if (!/Printer/.test(html)) throw new Error('guest missing'); if (/<button/i.test(html)) throw new Error('buttons on paper'); });
const reps = await p.evaluate(() => REPORTS.map(r => r[0]));
for (const r of reps) await step('report ' + r + ': PRINT', async () => {
  await go(p, '[data-nav=reports]'); await p.evaluate(k => { view.name = 'reports'; view.rep = k; view.repLabel = ''; view.repStage = 'options'; view.opt = {}; repDefaults(); render(); }, r);
  await p.waitForSelector('[data-act=repRun]'); await p.click('[data-act=repRun]'); await p.waitForSelector('[data-act=printRep]', { timeout: 8000 }); await printed(() => p.click('[data-act=printRep]'));
});
await step('housekeeping check-off list: PRINT', async () => { await go(p, '[data-nav=hk]'); await p.waitForSelector('[data-act=printHk]'); await printed(() => go(p, '[data-act=printHk]')); });
await step('reservation: registration card, confirmation, folio', async () => {
  await go(p, '[data-nav=inhouse]'); await p.click('tr.click:has-text("Printer")'); await p.waitForSelector('[data-act=printReg]', { state: 'attached' });
  await printed(() => go(p, '[data-act=printReg]')); await printed(() => go(p, '[data-act=printConf]'));
  await go(p, '[data-act=folio]'); await p.waitForSelector('[data-act=printFolio]', { state: 'attached' }); await printed(() => go(p, '[data-act=printFolio]'), 'Printer');
  await p.evaluate(() => { document.querySelector('#modal').innerHTML = ''; });
});
await step("browser's own Print (Ctrl+P) on a screen without a Print button is not empty", async () => {
  await go(p, '[data-nav=home]'); await p.waitForTimeout(300);
  await p.evaluate(() => { document.getElementById('print').innerHTML = '<p>old printout from an hour ago</p>'; });
  await p.waitForTimeout(5200);   // older than the 5 seconds a Print button's printout counts as fresh
  const t = await p.evaluate(() => { window.dispatchEvent(new Event('beforeprint')); return document.getElementById('print').innerText.trim(); });
  if (t.length < 20 || /old printout/.test(t)) throw new Error('page for Ctrl+P: ' + t.slice(0, 60));
});
await step('a Print button printout is not replaced by the Ctrl+P fill', async () => {
  await go(p, '[data-nav=departures]'); await p.waitForSelector('[data-act=printList]'); await p.click('[data-act=printList]');
  const before = await p.evaluate(() => document.getElementById('print').innerHTML); const after = await p.evaluate(() => { window.dispatchEvent(new Event('beforeprint')); return document.getElementById('print').innerHTML; });
  if (before !== after) throw new Error('replaced');
});
await step('inside the app: Print asks the app (HotelAndroid.print), with the report already in #print', async () => {
  await p.evaluate(() => { localStorage.setItem('hd_screen', 'full'); window.__app = []; window.HotelAndroid = { print() { window.__app.push(document.getElementById('print').innerText.trim().length); }, biometricStatus: () => 'unavailable', getAppLock: () => false, saveSession() {}, clearSession() {}, getVersion: () => '1.0.9' }; render(); });
  await go(p, '[data-nav=departures]'); await p.waitForSelector('[data-act=printList]'); await p.click('[data-act=printList]');
  const a = await p.evaluate(() => window.__app); if (!a.length || a[0] < 20) throw new Error('app print not called with a filled page: ' + JSON.stringify(a));
});
await step('inside an older app without print: a message instead of nothing', async () => {
  await p.evaluate(() => { delete window.HotelAndroid.print; document.getElementById('toast').textContent = ''; });
  await p.click('[data-act=printList]'); await p.waitForSelector('#toast:has-text("newest Hotel Desk app")', { timeout: 3000 });
  await p.evaluate(() => { delete window.HotelAndroid; localStorage.removeItem('hd_screen'); });
});
await b.close();
const bad = errs.filter(e => !/favicon|Failed to load resource/.test(e));
if (bad.length) { console.log('page errors:\n' + bad.slice(0, 10).join('\n')); fails++; }
console.log(fails ? fails + ' FAILED' : 'all print steps passed'); process.exit(fails ? 1 : 0);
