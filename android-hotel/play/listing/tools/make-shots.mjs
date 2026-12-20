// Takes the raw app pictures for the Google Play listing from the LOCAL test server with the made-up Demo Inn (see demo-seed.mjs).
//   OWNER=1 node --no-warnings hotel/test/server.mjs "$PWD" 8800 &     (wait for "ready"; start a fresh server each time)
//   node --no-warnings android-hotel/play/listing/tools/make-shots.mjs /tmp/hd-raw
// then:  python3 android-hotel/play/listing/tools/compose.py /tmp/hd-raw android-hotel/play/listing
import fs from 'node:fs'; import { chromium, createDemoHotel, ownerSignup, seedBusyHotel } from './demo-seed.mjs';
const out = process.argv[2] || '/tmp/hd-raw', base = 'http://localhost:' + (process.env.PORT || 8800) + '/hotel/'; fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] }).catch(() => chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }));
const link = await createDemoHotel(b, base);
const dctx = await b.newContext({ viewport: { width: 1400, height: 900 } }), d = await dctx.newPage(); d.on('dialog', x => x.accept('')); await ownerSignup(d, link); console.log(await seedBusyHotel(d));
await dctx.storageState({ path: out + '/state.json' });
const stub = () => { window.HotelAndroid = { getVersion: () => '1.0.0', biometricStatus: () => 'ok', setAppLock() {}, getAppLock: () => false, saveSession() {}, clearSession() {}, scanId() {} }; };
const sample = () => { const c = document.createElement('canvas'); c.width = 1200; c.height = 760; const x = c.getContext('2d');
  x.fillStyle = '#e8eef6'; x.fillRect(0, 0, 1200, 760); x.fillStyle = '#1d4f91'; x.fillRect(0, 0, 1200, 110); x.fillStyle = '#fff'; x.font = 'bold 56px sans-serif'; x.fillText('SAMPLE STATE  DRIVER LICENSE', 40, 76);
  x.fillStyle = '#b8c7da'; x.fillRect(50, 160, 290, 360); x.fillStyle = '#8fa3bb'; x.beginPath(); x.arc(195, 300, 70, 0, 7); x.fill(); x.fillRect(105, 390, 180, 130);
  x.fillStyle = '#10243d'; x.font = 'bold 44px sans-serif'; x.fillText('SAMPLEFIELD', 390, 220); x.fillText('ALEXA', 390, 280); x.font = '34px sans-serif'; x.fillText('100 TEST STREET, EXAMPLEVILLE, KY', 390, 350); x.fillText('DOB 01/02/1990    EXP 12/31/2029', 390, 410); x.fillText('DLN T123-456-789', 390, 470);
  x.save(); x.translate(600, 420); x.rotate(-0.35); x.fillStyle = 'rgba(200,30,30,.35)'; x.font = 'bold 150px sans-serif'; x.textAlign = 'center'; x.fillText('SAMPLE', 0, 0); x.restore();
  x.fillStyle = '#10243d'; for (let i = 0; i < 70; i++) x.fillRect(60 + i * 16, 600, 4 + (i * 7) % 9, 110); x.font = '26px sans-serif'; x.fillText('NOT A REAL ID', 900, 740); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; };
async function device(name, w, h, dpr, fn) {
  const ctx = await b.newContext({ storageState: out + '/state.json', viewport: { width: w, height: h }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true }), p = await ctx.newPage(); p.on('dialog', x => x.accept('')); p.on('pageerror', e => console.log('PAGE', e.message));
  await p.addInitScript(stub); await p.goto(base); await p.waitForSelector('.phgrid'); await p.waitForTimeout(800);
  const sh = async n => { await p.waitForTimeout(900); await p.screenshot({ path: `${out}/${name}-${n}.png` }); console.log('raw', name, n); };
  const act = (a, attrs = {}) => p.evaluate(([a, attrs]) => { const e = document.createElement('a'); e.href = '#'; e.dataset.act = a; for (const k in attrs) e.dataset[k] = attrs[k]; document.body.appendChild(e); e.click(); e.remove(); }, [a, attrs]);
  const full = async () => { await p.click('[data-ph=full]'); await p.waitForTimeout(700); };
  await fn(p, sh, act, full); await ctx.close();
}
const resId = p => p.evaluate(() => S.res.find(r => r.status === 'inhouse' && r.last === 'Dunmore').id);
const tape = async (p, sh) => { await p.evaluate(() => { view.tapeStart = B(); view.name = 'tape'; render(); window.scrollTo(0, 0); }); await sh('tape'); };
const folio = async (p, sh) => { await p.evaluate(async () => { const id = S.res.find(r => r.status === 'inhouse' && r.last === 'Dunmore').id; await openFolio(id); }); await p.waitForTimeout(800); await p.evaluate(() => document.querySelectorAll('.mwin,.mbox,#modal').forEach(e => e.scrollTop = 0)); await sh('folio'); };
const hk = async (p, sh) => { await p.evaluate(() => { view.name = 'hk'; render(); window.scrollTo(0, 0); }); await sh('hk'); };
const flash = async (p, sh, act) => { await act('repGo', { rep: 'flash' }); await p.waitForSelector('.sh-head'); await p.evaluate(() => window.scrollTo(0, 0)); await sh('flash'); };
const audit = async (p, sh) => { await p.evaluate(() => { const e = document.createElement('a'); e.dataset.ah = 'open'; document.body.appendChild(e); e.click(); e.remove(); }); await p.waitForSelector('#ahwin'); await sh('audit'); };
// PHONE (480 x 720 css px at 2.25 = 1080 x 1620)
await device('phone', 480, 720, 2.25, async (p, sh, act, full) => {
  await sh('home');
  await p.click('.phtile:has(b:text-is("AI Check-in"))'); await p.waitForSelector('#aiFile', { state: 'attached' });
  await p.setInputFiles('#aiFile', { name: 'id.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await p.evaluate(sample), 'base64') }); await p.waitForSelector('#aiPrev img'); await p.fill('#aiText', 'King for a week'); await p.click('#aiGo');
  await p.waitForSelector('.aiban:has-text("Read by AI")'); await p.waitForTimeout(500); const hideStyle = await p.addStyleTag({ content: '#app{visibility:hidden}.mback{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;background:#0b1424!important}' }); await p.evaluate(() => { document.querySelector('.aiban').scrollIntoView({ block: 'start' }); window.scrollBy(0, -110); }); await sh('checkin'); await hideStyle.evaluate(e => e.remove());
  await p.click('[data-aa=close]'); await p.waitForSelector('.phgrid');
  await p.click('.phtile:has(b:text-is("Arrivals"))'); await p.waitForSelector('.phcard'); await sh('arrivals'); await p.click('[data-ph=home]');
  await p.click('.phtile:has(b:text-is("Check out"))'); await p.waitForSelector('.phcard'); await sh('checkout'); await p.click('[data-ph=home]');
});
// PHONE, full screens (600 x 900 css px at 1.8 = 1080 x 1620)
await device('phf', 600, 900, 1.8, async (p, sh, act, full) => {
  await full(); await tape(p, sh); await folio(p, sh, act); await p.evaluate(() => document.querySelector('#modal').innerHTML = ''); await hk(p, sh); await flash(p, sh, act);
});
await device('phr', 900, 1350, 1.2, async (p, sh, act, full) => { await full(); await act('setupGo', { tab: 'rates' }); await p.waitForTimeout(900); await p.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('#app table input[type=text], #app table input:not([type])').forEach(i => { i.style.minWidth = '170px'; }); }); await sh('rates'); });
// 7-inch tablet (600 x 840 at 2 = 1200 x 1680) and 10-inch tablet (800 x 1120 at 2 = 1600 x 2240)
await device('t7', 600, 840, 2, async (p, sh, act, full) => { await full(); await tape(p, sh); await hk(p, sh); });
await device('t10', 800, 1120, 2, async (p, sh, act, full) => { await full(); await folio(p, sh, act); await p.evaluate(() => document.querySelector('#modal').innerHTML = ''); await flash(p, sh, act); await p.evaluate(() => { view.name = 'home'; render(); }); await audit(p, sh); });
// sign-in screen (a fresh visitor)
const sctx = await b.newContext({ viewport: { width: 480, height: 720 }, deviceScaleFactor: 2.25, isMobile: true, hasTouch: true }), sp = await sctx.newPage(); await sp.addInitScript(stub); await sp.goto(base); await sp.waitForSelector('#lu'); await sp.waitForTimeout(800); await sp.evaluate(() => document.querySelectorAll('.trialask').forEach(e => e.remove())); await sp.waitForTimeout(300); await sp.screenshot({ path: out + '/phone-signin.png' }); console.log('raw signin');
await b.close();
