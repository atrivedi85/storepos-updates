// Makes the kiosk pictures (tablet 1280x800) from the local test server. Made-up guests only; a pretend app (scanner, card terminal) is put into the page.
//   PORT=8802 OWNER=1 node --no-warnings hotel/test/server.mjs "$PWD" 8802 &     (wait for "ready")
//   PORT=8802 node hotel/test/kiosk-shots.mjs [outDir]       (default /mnt/user-data/outputs)
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const base = 'http://localhost:' + (process.env.PORT || 8802) + '/hotel/', out = process.argv[2] || '/mnt/user-data/outputs'; fs.mkdirSync(out, { recursive: true });
const errs = [];
const b = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] }).catch(() => chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }));
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true });
const p = await ctx.newPage(); p.on('pageerror', e => errs.push('PAGE ' + e.message)); p.on('dialog', d => d.accept(''));
await p.addInitScript(() => { try { localStorage.setItem('hd_screen', 'full'); } catch (e) { /* none */ } });   // the staff side on a tablet may use the full screens
await p.addInitScript(() => {   // a pretend Hotel Desk app: the ID scanner answers with a made-up license, the card terminal approves
  const lic = 'ANSI 636000090002DL00410288ZK03080216DLDAQD1234567\nDCSAlder\nDACKay\nDBB02031990\nDBA02032031\nDAG1 Sample Street\nDAIExampleville\nDAJKY\nDAK400000000\n';
  window.HotelAndroid = { getVersion: () => '1.0.6', biometricStatus: () => 'ok', setAppLock() {}, getAppLock: () => false, saveSession() {}, clearSession() {}, kioskMode() {},
    scanId() { setTimeout(() => window.hotelAndroidScan(lic, ''), 600); },
    cardSale(j) { const s = JSON.parse(j); setTimeout(() => window.hotelCardResult(JSON.stringify({ ecr: s.ecr, op: 'sale', result: { status: 'approved', approvedCents: s.cents, brand: 'VISA', last4: '1111', authCode: 'A1B2C3', tranNo: '7' } })), 2500); }, cardCancel() {} };
});
const shot = async n => { await p.waitForTimeout(500); await p.screenshot({ path: path.join(out, n) }); console.log('shot ' + n); };
const mctx = await b.newContext({ viewport: { width: 1400, height: 900 } }), m = await mctx.newPage(); m.on('dialog', d => d.accept(''));
await m.goto(base); await m.fill('#ln', 'Arpit'); await m.fill('#lu', 'seller@example.com'); await m.fill('#lp', 'masterpassword1'); await m.click('button[type=submit]'); await m.waitForSelector('[data-act=mHotelNew]');
await m.click('[data-act=mMail]'); await m.fill('#mm_user', 'sender@example.com'); await m.fill('#mm_pass', 'app pass word'); await m.click('[data-act=mMailSave]'); await m.waitForSelector('#toast:has-text("Saved")');
await m.click('[data-act=mHotelNew]'); await m.fill('#mh_name', 'Demo Inn'); await m.fill('#mh_ownerName', 'Olive Owner'); await m.fill('#mh_ownerEmail', 'olive@demo.com'); await m.selectOption('#mh_template', 'ky55'); await m.click('[data-act=mHotelSave]'); await m.waitForSelector('#linkTxt');
const link = await m.inputValue('#linkTxt'); await mctx.close();
await p.goto(link); await p.waitForSelector('#lp2'); await p.fill('#lp', 'ownerpassword1'); await p.fill('#lp2', 'ownerpassword1'); await p.click('button[type=submit]'); await p.waitForSelector('#rcCode');
await p.check('#rcOk'); await p.click('#rcGo'); await p.waitForSelector('main');
const conf = await p.evaluate(async () => {   // made-up guests, a 50.00 deposit rule, a terminal, a manager PIN, the kiosk turned on
  const mk = async (last, first, type) => (await op('resSave', { last, first, type, arrive: B(), depart: addDays(B(), 2), adults: 2, phone: '(555) 010-0101', email: first.toLowerCase() + '@example.com', source: 'Phone', guarantee: 'Credit card' })).conf;
  const c1 = await mk('Alder', 'Kay', 'NK'); await mk('Marlowe', 'Dana', 'NQQ'); await mk('Whitfield', 'Priya', 'NK');
  await op('rulesSave', { page: 'fees', values: { depMode: 'fixed', depFixed: 5000 } }); await op('cardTermSave', { terminals: [{ name: 'Front desk', ip: '192.168.1.50', port: 10009 }] }); await op('pinSet', { pin: '4321' });
  await op('kioskSet', { settings: { on: true, scan: 'required', photo: 'off', pay: 'ask' } }); return c1;
});
await p.reload(); await p.waitForSelector('main'); await p.waitForTimeout(500);
await p.click('.menu:has(button:text-is("Manage")) button'); await p.click('[data-ki="open"]'); await p.waitForSelector('#kiw'); await p.waitForTimeout(400);
await p.click('[data-ki="start"]'); await p.waitForSelector('#kiroot');
await p.fill('#ki_last', 'Alder'); await p.fill('#ki_key', String(conf)); await shot('hd-kiosk-1-find.png');
await p.click('[data-ki="find"]'); await p.waitForSelector('[data-ki="yes"]'); await p.click('[data-ki="yes"]'); await p.waitForSelector('[data-ki="scan"]'); await shot('hd-kiosk-2-scan0.png');
await p.click('[data-ki="scan"]'); await p.waitForSelector('.kiok'); await shot('hd-kiosk-2-scan.png');
await p.click('[data-ki="next"]'); await p.waitForSelector('#ki_sig'); await p.check('#ki_agree');
const box = await p.locator('#ki_sig').boundingBox(); await p.mouse.move(box.x + 120, box.y + 140); await p.mouse.down(); for (let i = 0; i <= 24; i++) await p.mouse.move(box.x + 120 + i * 18, box.y + 110 + Math.sin(i / 2.2) * 50, { steps: 2 }); await p.mouse.up();
await p.mouse.move(box.x + 160, box.y + 190); await p.mouse.down(); await p.mouse.move(box.x + 520, box.y + 180, { steps: 8 }); await p.mouse.up(); await shot('hd-kiosk-3-sign.png');
await p.click('[data-ki="sign"]'); await p.waitForSelector('[data-ki="pay"]'); await shot('hd-kiosk-4-pay0.png');
await p.click('[data-ki="pay"]'); await p.waitForSelector('[data-ki="paycancel"]'); await shot('hd-kiosk-4-pay.png');
await p.waitForSelector('[data-ki="next"]', { timeout: 15000 }); await shot('hd-kiosk-4-paid.png'); await p.click('[data-ki="next"]'); await p.waitForSelector('[data-ki="again"]'); await shot('hd-kiosk-5-thanks.png');
// staff: leave the kiosk with the PIN, open the waiting list
await p.click('[data-ki="staff"]'); await p.fill('#ki_pin', '4321'); await p.click('[data-ki="pinok"]'); await p.waitForSelector('main'); await p.waitForTimeout(800);
await p.click('.menu:has(button:text-is("Manage")) button'); await p.click('[data-ki="open"]'); await p.waitForSelector('.kiwc'); await p.waitForSelector('[data-kiroom]');
await p.selectOption('[data-kiroom]', { index: 1 }); await p.click('[data-ki="pic"][data-kind="sig"]'); await p.waitForSelector('.kipic'); await shot('hd-kiosk-staff.png');
console.log(errs.length ? 'ERRORS ' + errs.join('\n') : 'no page errors'); await b.close();
