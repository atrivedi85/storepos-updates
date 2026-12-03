// Makes the Google Play phone screenshots of Hotel Desk (1080x1920) from the local test server. Made-up names only.
//   PORT=8800 OWNER=1 node --no-warnings hotel/test/server.mjs "$PWD" 8800 &     (wait for "ready")
//   PORT=8800 node hotel/test/play-shots.mjs [outDir]       (default outDir: android-hotel/play/screenshots)
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const base = 'http://localhost:' + (process.env.PORT || 8800) + '/hotel/', out = process.argv[2] || 'android-hotel/play/screenshots'; fs.mkdirSync(out, { recursive: true });
const errs = [];
const b = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] }).catch(() => chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }));
const ctx = await b.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const p = await ctx.newPage(); p.on('pageerror', e => errs.push('PAGE ' + e.message)); p.on('dialog', d => d.accept(''));
await p.addInitScript(() => { window.HotelAndroid = { getVersion: () => '1.0.0', biometricStatus: () => 'ok', setAppLock() {}, getAppLock: () => false, saveSession() {}, clearSession() {}, scanId() {} }; });
const shot = async n => { await p.waitForTimeout(400); await p.screenshot({ path: path.join(out, n) }); console.log('shot ' + n); };
// master account, one hotel "Demo Inn", owner link (same steps as ui.test.mjs)
const mctx = await b.newContext({ viewport: { width: 1400, height: 900 } }), m = await mctx.newPage(); m.on('dialog', d => d.accept(''));
await m.goto(base); await m.fill('#ln', 'Arpit'); await m.fill('#lu', 'seller@example.com'); await m.fill('#lp', 'masterpassword1'); await m.click('button[type=submit]'); await m.waitForSelector('[data-act=mHotelNew]');
await m.click('[data-act=mMail]'); await m.fill('#mm_user', 'sender@example.com'); await m.fill('#mm_pass', 'app pass word'); await m.click('[data-act=mMailSave]'); await m.waitForSelector('#toast:has-text("Saved")');
await m.click('[data-act=mHotelNew]'); await m.fill('#mh_name', 'Demo Inn'); await m.fill('#mh_ownerName', 'Olive Owner'); await m.fill('#mh_ownerEmail', 'olive@demo.com'); await m.selectOption('#mh_template', 'ky55'); await m.click('[data-act=mHotelSave]'); await m.waitForSelector('#linkTxt');
const link = await m.inputValue('#linkTxt'); await mctx.close();
await p.goto(link); await p.waitForSelector('#lp2'); await p.fill('#lp', 'ownerpassword1'); await p.fill('#lp2', 'ownerpassword1'); await p.click('button[type=submit]'); await p.waitForSelector('#rcCode');
await p.check('#rcOk'); await p.click('#rcGo'); await p.waitForSelector('.phgrid');
// made-up guests. Two one-night stays are checked in, the night audit moves the day on, so they are leaving today (Check out list);
// then new arrivals for the new day.
const mk = await p.evaluate(async () => {
  const mk1 = async (last, first, type, nights, phone) => (await op('resSave', { last, first, type, arrive: B(), depart: addDays(B(), nights), adults: 2, phone, email: first.toLowerCase() + '@example.com', source: 'Phone', guarantee: 'Credit card', payType: 'CC', cardType: 'VISA', cardLast4: '4242' })).id;
  const room = (t, r) => S.config.rooms.find(x => x.type === t && roomFree(x.no, r.arrive, r.depart) && !inRoom(x.no)).no;
  const stay = [await mk1('Lindqvist', 'Rowan', 'NQQ', 1, '(555) 010-0104'), await mk1('Okonkwo', 'Sam', 'NK', 1, '(555) 010-0103')];
  await refresh();
  for (const id of stay) { const r = S.res.find(x => x.id === id); await op('checkIn', { id, room: room(r.type, r) }); }
  await op('nightAudit', { date: B() }); await refresh();
  const ids = [];
  for (const [l, f, t, n, ph] of [['Marlowe', 'Dana', 'NK', 3, '(555) 010-0101'], ['Whitfield', 'Priya', 'NQQ', 2, '(555) 010-0102'], ['Castellano', 'Joe', 'NK', 1, '(555) 010-0105'], ['Abernathy', 'Kim', 'NQQ', 4, '(555) 010-0106']]) ids.push(await mk1(l, f, t, n, ph));
  await refresh(); return ids;
});
await p.reload(); await p.waitForSelector('.phgrid');
// 1 phone home
await shot('01-phone-home.png');
// 2 AI Check-in with a clearly-sample ID picture
await p.click('.phtile:has(b:text-is("AI Check-in"))'); await p.waitForSelector('#aiFile', { state: 'attached' });
const jpg = Buffer.from(await p.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 760; const x = c.getContext('2d');
  x.fillStyle = '#e8eef6'; x.fillRect(0, 0, 1200, 760); x.fillStyle = '#1d4f91'; x.fillRect(0, 0, 1200, 110); x.fillStyle = '#fff'; x.font = 'bold 56px sans-serif'; x.fillText('SAMPLE STATE  DRIVER LICENSE', 40, 76);
  x.fillStyle = '#b8c7da'; x.fillRect(50, 160, 290, 360); x.fillStyle = '#8fa3bb'; x.beginPath(); x.arc(195, 300, 70, 0, 7); x.fill(); x.fillRect(105, 390, 180, 130);
  x.fillStyle = '#10243d'; x.font = 'bold 44px sans-serif'; x.fillText('SAMPLEFIELD', 390, 220); x.fillText('ALEXA', 390, 280); x.font = '34px sans-serif'; x.fillText('100 TEST STREET, EXAMPLEVILLE, KY', 390, 350); x.fillText('DOB 01/02/1990    EXP 12/31/2029', 390, 410); x.fillText('DLN T123-456-789', 390, 470);
  x.save(); x.translate(600, 420); x.rotate(-0.35); x.fillStyle = 'rgba(200,30,30,.35)'; x.font = 'bold 150px sans-serif'; x.textAlign = 'center'; x.fillText('SAMPLE', 0, 0); x.restore();
  x.fillStyle = '#10243d'; for (let i = 0; i < 70; i++) x.fillRect(60 + i * 16, 600, 4 + (i * 7) % 9, 110);
  x.fillStyle = '#10243d'; x.font = '26px sans-serif'; x.fillText('NOT A REAL ID', 900, 740);
  return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }), 'base64');
await p.setInputFiles('#aiFile', { name: 'id.jpg', mimeType: 'image/jpeg', buffer: jpg }); await p.waitForSelector('#aiPrev img');
await p.fill('#aiText', 'King for a week'); await shot('02-ai-checkin-photo.png');
await p.click('#aiGo'); await p.waitForSelector('.aiban:has-text("Read by AI")'); await p.waitForTimeout(500); await p.evaluate(() => { document.querySelector('.aiban').scrollIntoView({ block: 'start' }); const i = document.querySelector('#ai_last'); if (i) i.scrollIntoView({ block: 'center' }); });
await shot('03-ai-checkin-card.png');
await p.click('[data-aa=close]'); await p.waitForSelector('.phgrid');
// 4 Check out list, 5 Arrivals
await p.click('.phtile:has(b:text-is("Check out"))'); await p.waitForSelector('.phcard'); await shot('04-check-out.png'); await p.click('[data-ph=home]');
await p.click('.phtile:has(b:text-is("Arrivals"))'); await p.waitForSelector('.phcard'); await shot('05-arrivals.png');
// 6 a reservation
await p.click('.phcard a.phinfo'); await p.waitForSelector('.mtitle'); await shot('06-reservation.png'); await p.evaluate(() => window.hotelAndroidBack()); await p.waitForTimeout(300);
if (await p.locator('#modal .mback').count()) await p.keyboard.press('Escape');
// 7 Ask Hotel Desk
await p.evaluate(() => { PH.screen = 'home'; render(); }); await p.waitForSelector('.phgrid'); await p.click('.phtile:has(b:text-is("Ask"))'); await p.waitForSelector('#asQ');
await p.fill('#asQ', 'Who arrives today?'); await p.click('#asGo'); await p.waitForSelector('.asstay'); await p.evaluate(() => { const l = document.querySelector('#asLog'); if (l) l.scrollTop = 0; document.querySelectorAll('.xbody,.mbox').forEach(e => e.scrollTop = 0); });
await shot('07-ask-hotel-desk.png');
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no page errors'); await b.close();
