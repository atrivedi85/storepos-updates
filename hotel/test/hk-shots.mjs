// Pictures + a real-browser check of the offline board and the housekeeping screen (made-up data). Needs Playwright + Chrome.
//   OWNER=1 node --no-warnings hotel/test/server.mjs "$PWD" 8795 &     then:   PORT=8795 node hotel/test/hk-shots.mjs [outDir]
import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module'; const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const base = 'http://localhost:' + (process.env.PORT || 8795), out = process.argv[2] || '/mnt/user-data/outputs'; fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] }).catch(() => chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }));
const errs = [];
const post = async (ctx, p, body) => { const r = await ctx.request.post(base + '/hotel/api' + p, { data: body }); const j = await r.json().catch(() => ({})); if (!r.ok()) throw new Error(p + ' ' + r.status() + ' ' + JSON.stringify(j)); return j; };
const tok = l => /[?&]t=([a-f0-9]{64})/.exec(l)[1];
const mk = async (viewport, extra = {}) => { const ctx = await b.newContext({ viewport, ...extra }); return ctx; };
// master + hotel + people
const M = await mk({ width: 800, height: 600 }); await post(M, '/master/setup', { email: 'seller@example.com', name: 'Seller', password: 'masterpassword1' }); await post(M, '/auth/login', { email: 'seller@example.com', password: 'masterpassword1' });
await post(M, '/master/mail', { user: 'sender@example.com', pass: 'abcd efgh ijkl mnop' });
const h = await post(M, '/master/hotelSave', { name: 'Demo Inn', ownerName: 'Olive Owner', ownerEmail: 'olive@demo.com', template: 'ky55' });
const O = await mk({ width: 1280, height: 800 }); await post(O, '/auth/reset', { token: tok(h.link), password: 'ownerpassword1' }); await post(O, '/auth/login', { email: 'olive@demo.com', password: 'ownerpassword1' });
const people = {}; for (const [k, email, name, role] of [['hk', 'maid@demo.com', 'Mia Maid', 'hk'], ['hks', 'sup@demo.com', 'Sue Super', 'hks']]) { const u = await post(O, '/account/userSave', { email, name, role }); const C = await mk({ width: 390, height: 844 }, { deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: [] }); await post(C, '/auth/reset', { token: tok(u.link), password: 'password-' + role + '1' }); await post(C, '/auth/login', { email, password: 'password-' + role + '1' }); people[k] = C; }
const op = (c, name, a) => post(c, '/op', { op: name, a });
const st = await (await O.request.get(base + '/hotel/api/state')).json(); const bd = st.config.bdate, add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const rooms = st.config.rooms.map(r => r.no);
for (const [i, [l, f]] of [['Marlowe', 'Dana'], ['Whitfield', 'Priya'], ['Okonkwo', 'Sam'], ['Lindqvist', 'Rowan']].entries()) { const r = await op(O, 'resSave', { last: l, first: f, type: st.config.types[0].code, arrive: bd, depart: add(bd, i < 2 ? 2 : 0 + 1), adults: 2, room: rooms[i * 2], rate: 8900 }); await op(O, 'roomCond', { rooms: [rooms[i * 2]], cond: 'C' }); await op(O, 'checkIn', { id: r.id, dirtyOk: true }); }
const seq = [['dirty', 1], ['cleaning', 3], ['clean', 5], ['inspected', 7], ['dirty', 9], ['dirty', 11], ['clean', 13], ['cleaning', 12]]; for (const [s, i] of seq) await op(O, 'hkMark', { room: rooms[i], status: s });
await op(people.hk, 'hkDamageAdd', { room: rooms[1], note: 'Remote control missing' });

// 1. offline banner on the room board (desk side, 1280x800): load while online, then reload with the network cut
const op1 = await O.newPage(); op1.on('pageerror', e => { errs.push(e.message); console.log('PE', e.message); }); await op1.goto(base + '/hotel/');  await op1.waitForSelector('main'); await op1.waitForTimeout(2500);
await op1.evaluate(async () => { await navigator.serviceWorker.ready; await new Promise(r => setTimeout(r, 1500)); }); await op1.reload(); await op1.waitForSelector('main'); await op1.waitForTimeout(1500);
assert.ok(await op1.evaluate(() => !!navigator.serviceWorker.controller), 'the service worker controls the page');
await O.setOffline(true); await op1.reload(); await op1.waitForSelector('.offtabs'); await op1.waitForTimeout(500);
assert.match(await op1.textContent('#offbar'), /Offline — showing the last saved copy from \d+:\d\d (AM|PM)/);
await op1.click('.offroom:has(b:text-is("' + rooms[1] + '"))'); await op1.click('.offbtn.clean'); await op1.waitForTimeout(300);
assert.match(await op1.textContent('#offbar'), /1 change waiting to send/); await op1.waitForTimeout(300);
await op1.screenshot({ path: path.join(out, 'hd-offline.png') }); console.log('shot hd-offline.png');
await O.setOffline(false); await op1.evaluate(() => offProbe()); await op1.waitForTimeout(3000);
const now = await (await O.request.get(base + '/hotel/api/state')).json(); assert.equal(now.roomstate[rooms[1]].cond, 'C', 'the queued change was sent when the connection came back'); console.log('queue sent ok');

// 2. housekeeping screen on a phone (supervisor sees Inspected; plain housekeeping does not)
const hp = await people.hk.newPage(); hp.on('pageerror', e => errs.push(e.message)); await hp.goto(base + '/hotel/'); await hp.waitForSelector('.hksc'); await hp.waitForTimeout(500);
assert.equal(await hp.locator('.hksb.inspected').count(), 0); assert.ok(!/8900|89\.00|Marlowe|Whitfield/.test(await hp.content()), 'no money or guest names on the housekeeping screen');
await hp.screenshot({ path: path.join(out, 'hd-housekeeping.png') }); console.log('shot hd-housekeeping.png');
// 3. a tap changes the room; damage report with a (made-up) photo
await hp.click('.hksc:first-of-type .hksb.clean, .hksc .hksb.dirty >> nth=0'); await hp.waitForTimeout(800);
const jpg = Buffer.from(await hp.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 1200; const x = c.getContext('2d'); x.fillStyle = '#cfc7b8'; x.fillRect(0, 0, 900, 1200); x.fillStyle = '#9a8f7d'; x.fillRect(0, 700, 900, 500); x.fillStyle = '#3b2f24'; x.beginPath(); x.ellipse(430, 520, 150, 110, 0.3, 0, 7); x.fill(); x.strokeStyle = '#2a2018'; x.lineWidth = 8; for (let i = 0; i < 9; i++) { x.beginPath(); x.moveTo(430, 520); x.lineTo(430 + Math.cos(i * 0.7) * 260, 520 + Math.sin(i * 0.7) * 220); x.stroke(); } x.fillStyle = '#fff'; x.font = 'bold 54px sans-serif'; x.fillText('SAMPLE PHOTO', 230, 1100); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }), 'base64');
const room = await hp.locator('.hksdmg').first().getAttribute('data-room'); await hp.locator('.hksdmg').first().click(); await hp.setInputFiles('#hksCam', { name: 'p.jpg', mimeType: 'image/jpeg', buffer: jpg }); await hp.waitForSelector('.hkdmgimg');
await hp.fill('#hkdNote', 'Hole in the wall next to the bed, about the size of a fist.'); await hp.waitForTimeout(300); await hp.screenshot({ path: path.join(out, 'hd-damage.png') }); console.log('shot hd-damage.png');
await hp.click('[data-hks=dmgSend]'); await hp.waitForTimeout(1200);
const dl = await op(O, 'hkDamageList', { room }); assert.equal(dl.list.length, 1); assert.ok(dl.list[0].hasPhoto); console.log('damage stored for room ' + room);
// 4. housekeeping offline: change waits, comes back
await people.hk.setOffline(true); await hp.evaluate(() => autoRefresh()); await hp.waitForTimeout(800); assert.match(await hp.textContent('#offbar'), /^Offline/);
await hp.locator('.hksb.clean').first().click(); await hp.waitForTimeout(500); assert.match(await hp.textContent('#offbar'), /1 change waiting to send/);
await people.hk.setOffline(false); await hp.evaluate(() => offProbe()); await hp.waitForTimeout(3000); assert.ok(!(await hp.locator('#offbar').count()), 'bar gone after sending'); console.log('housekeeping offline queue ok');
console.log(errs.length ? 'PAGE ERRORS: ' + errs.join(' | ') : 'no page errors'); await b.close(); process.exit(errs.length ? 1 : 0);
