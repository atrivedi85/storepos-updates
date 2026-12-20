// Hotel Desk: tests for the housekeeping screen (four words, damage photos, no money for housekeeping) and the offline queue rules.
// cloud/src/hotel-hk.js, hotel/app/offcore.js. Every name here is made up.  Runs by itself:  node --no-warnings hotel/test/hk.test.mjs "$PWD"
import assert from 'node:assert/strict'; import path from 'node:path'; import { createRequire } from 'node:module'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const require = createRequire(import.meta.url);
const OFF = require(path.join(repo, 'hotel/app/offcore.js'));
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const r = await site.handle({ method, path: p, query: opt.query || {}, body, cookie: opt.cookie ?? cookie, owner: !!opt.owner }); if (opt.keep) r.token = tokOf(r); return r; };
const op = (name, a, c) => call('POST', '/op', { op: name, a }, c ? { cookie: c } : {});
const okOp = async (name, a, c) => { const r = await op(name, a, c); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 300)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const st = async c => (await call('GET', '/state', null, { cookie: c })).json;
const jpg = (bytes, fill = 7) => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(bytes, fill)]).toString('base64');
let master, owner, desk, hk, hks, hotel, core, r1;

await t('setup: a hotel with an owner, a front desk, a housekeeper and a supervisor; one guest in room 102', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Maid Inn', ownerName: 'Olga Owner', ownerEmail: 'olga@maid.com', template: 'ky55' }, { cookie: master }); hotel = r.json.id;
  owner = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'olgaowner123' }, { keep: true })).token; cookie = owner;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }, { cookie: owner }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  desk = await mk('desk@maid.com', 'Dee Desk', 'desk'); hk = await mk('maid@maid.com', 'Mia Maid', 'hk'); hks = await mk('sup@maid.com', 'Sue Super', 'hks');
  for (const c of [owner, desk, hk, hks]) await st(c); core = site.coreOf(hotel);
  const d = core.cfg().bdate; r1 = await okOp('resSave', { last: 'Smokey', first: 'Sam', phone: '555-010-0102', email: 'sam@example.com', arrive: d, depart: site.addDays(d, 2), type: 'NK', room: '102', rate: 8000 }, desk);
  await okOp('roomCond', { rooms: ['102'], cond: 'C' }, desk); await okOp('checkIn', { id: r1.id, dirtyOk: true }, desk);
});

await t('housekeeping logins get the same /state as before the new screen (owner\'s choice: housekeepers need to know the guest details); the desk is unchanged too', async () => {
  const s = await st(hk), p = await st(hks), d = await st(desk), txt = JSON.stringify(s);
  const g = s.res.find(r => r.room === '102'); assert.ok(g, 'the room shows as occupied'); assert.equal(g.status, 'inhouse');
  assert.equal(g.last, 'Smokey'); assert.equal(g.first, 'Sam'); assert.equal(g.phone, '555-010-0102'); assert.equal(g.email, 'sam@example.com'); assert.ok(g.rate > 0, 'the rate is still there');
  assert.ok(txt.includes('Smokey'), 'guest names are in what housekeeping receives');
  assert.equal(p.res.find(r => r.room === '102').last, 'Smokey', 'the supervisor too');
  // what main already withheld from housekeeping stays withheld (this is the old rule in state0, not new)
  assert.deepEqual(s.companies, []); assert.deepEqual(s.members, []); assert.equal(s.hkDmg, undefined, 'the damage count button is for the desk side only'); assert.deepEqual(s.reportCat, []);
  // the settings are the full ones, as before
  for (const k of ['rates', 'taxes', 'codes', 'types', 'rooms']) assert.equal(JSON.stringify(s.config[k]), JSON.stringify(d.config[k]), 'config.' + k + ' is the same as the desk gets');
  assert.ok(s.config.rooms.length > 5); assert.ok(Array.isArray(s.config.housekeepers));
  assert.ok(d.res.some(r => r.last === 'Smokey') && d.config.codes, 'the desk still sees everything');
  const dk = Object.keys(d).filter(k => !['hkDmg', 'companies', 'members', 'reportCat', 'repTop', 'arBal', 'bal', 'shift', 'lostfound', 'stats', 'rewards', 'groups', 'notify', 'chat', 'gm', 'lastAudit'].includes(k));
  const missing = dk.filter(k => !(k in s)); console.log('   (withheld from housekeeping, as on main: ' + missing.join(', ') + ')'); assert.ok(dk.length - missing.length > 10, 'housekeeping still receives most of the state');
});

await t('the server refuses housekeeping on every money and guest action (both roles)', async () => {
  const gets = ['/report?kind=x', '/find?q=smokey', '/folio?id=' + r1.id, '/quote?type=NK&arrive=2030-01-01&depart=2030-01-02', '/members?q=a', '/tapehist', '/hkstats', '/auditcheck', '/backup/info', '/rules', '/budget'];
  for (const c of [hk, hks]) {
    for (const g of gets) { const [p, qs] = g.split('?'); const r = await call('GET', p, null, { cookie: c, query: Object.fromEntries(new URLSearchParams(qs || '')) }); assert.ok([401, 403, 404].includes(r.status) && r.status !== 404 || r.status === 403, g + ' -> ' + r.status); assert.notEqual(r.status, 200, g); }
    for (const o of ['resSave', 'checkIn', 'checkOut', 'addCharge', 'postPayment', 'folioAdd', 'voidLine', 'lfSave', 'dnrAdd', 'configSave', 'memberSave']) assert.equal((await op(o, { id: r1.id, last: 'X' }, c)).status, 403, o);
  }
  assert.equal((await op('hkDamageList', {}, hk)).status, 403); assert.equal((await op('hkDamageGet', { id: 1 }, hks)).status, 403);
});

await t('four words: Dirty / Cleaning / Clean / Inspected set the condition and a stage; Inspected only for supervisor and desk', async () => {
  let r = await okOp('hkMark', { room: '104', status: 'dirty' }, hk); assert.equal(r.applied, true); assert.equal(core.roomState()['104'].cond, 'D');
  r = await okOp('hkMark', { room: '104', status: 'cleaning' }, hk); assert.equal(core.roomState()['104'].cond, 'D'); assert.equal(core.roomState()['104'].stage, 'cleaning');
  assert.equal((await st(desk)).roomstate['104'].stage, 'cleaning');
  await okOp('hkMark', { room: '104', status: 'clean' }, hk); assert.deepEqual([core.roomState()['104'].cond, core.roomState()['104'].stage], ['C', '']);
  const x = await op('hkMark', { room: '104', status: 'inspected' }, hk); assert.equal(x.status, 403); assert.match(x.json.error, /supervisor/);
  await okOp('hkMark', { room: '104', status: 'inspected' }, hks); assert.equal(core.roomState()['104'].stage, 'inspected'); assert.equal(core.roomState()['104'].cond, 'C');
  await okOp('hkMark', { room: '105', status: 'inspected' }, desk);
  assert.equal((await op('hkMark', { room: '999', status: 'clean' }, hk)).status, 400); assert.equal((await op('hkMark', { room: '104', status: 'ready' }, hk)).status, 400);
  await okOp('roomCond', { rooms: ['104'], cond: 'D' }, desk); assert.equal(core.roomState()['104'].stage, '', 'a change by the desk clears the stage');
  assert.ok(core.rows('SELECT * FROM hklog WHERE room=?', '104').length >= 2, 'the condition history is still written');
});

await t('a change queued while offline: the server wins when the room changed after the phone last looked', async () => {
  const room = '106'; await okOp('hkMark', { room, status: 'dirty' }, hk); const seen = core.roomState()[room].markAt;
  core.clock = () => Date.now() + 5000; await okOp('hkMark', { room, status: 'clean' }, desk);   // the desk was faster
  const r = await okOp('hkMark', { room, status: 'cleaning', seen, queued: true }, hk);
  assert.equal(r.applied, false); assert.equal(r.status, 'clean'); assert.equal(r.by, 'Dee Desk'); assert.equal(core.roomState()[room].cond, 'C');
  const same = await okOp('hkMark', { room, status: 'clean', seen, queued: true }, hk); assert.equal(same.applied, true, 'already what was asked: nothing to tell');
  const fresh = await okOp('hkMark', { room, status: 'dirty', seen: r.markAt, queued: true }, hk); assert.equal(fresh.applied, true); assert.equal(core.roomState()[room].cond, 'D');
  core.clock = () => Date.now();
});

await t('damage report: photo + note stored on the room; housekeeping can send, only the desk side can look; limits', async () => {
  const a = await okOp('hkDamageAdd', { room: '102', note: 'Hole in the wall by the bed. Card 4111 1111 1111 1111', photo: jpg(5000, 3), thumb: jpg(800, 4) }, hk); assert.ok(a.id);
  const l = (await okOp('hkDamageList', { room: '102' }, desk)).list; assert.equal(l.length, 1); assert.equal(l[0].by, 'Mia Maid'); assert.ok(l[0].thumb.startsWith('data:image/jpeg')); assert.ok(!/4111 1111 1111 1111/.test(l[0].note), 'card numbers are masked');
  assert.ok((await okOp('hkDamageGet', { id: a.id }, desk)).item.dataUrl.length > 5000); assert.equal((await st(desk)).hkDmg, 1);
  assert.ok(core.rows("SELECT * FROM notes WHERE kind='Damage'").length === 1, 'the desk bell hears about it');
  assert.equal((await op('hkDamageAdd', { room: '102' }, hk)).status, 400); assert.equal((await op('hkDamageAdd', { room: '999', note: 'x' }, hk)).status, 400);
  assert.equal((await op('hkDamageAdd', { room: '102', photo: 'data:text/html;base64,AAAA' }, hk)).status, 400);
  assert.equal((await op('hkDamageAdd', { room: '102', photo: jpg(1500 * 1024) }, hk)).status, 413);
  assert.equal((await op('hkDamageDelete', { id: a.id }, desk)).status, 403); await okOp('hkDamageDelete', { id: a.id }, owner); assert.equal((await okOp('hkDamageList', {}, desk)).list.length, 0);
  await okOp('hkDamageAdd', { room: '103', note: 'note only' }, hks); assert.equal((await okOp('hkDamageList', {}, owner)).list[0].hasPhoto, false);
});

await t('backup: damage photos are in the download (full), the nightly copy keeps only the small previews, and a restore brings them back', async () => {
  const BK = await import(path.join(repo, 'cloud/src/hotel-backup.js')); assert.ok(BK.TABLES.includes('hkdamage'));
  await okOp('hkDamageAdd', { room: '103', note: 'Backup test: cracked mirror', photo: jpg(3000, 9), thumb: jpg(500, 8) }, hk);
  const full = BK.readAll(core, {}); const mine = full.tables.hkdamage.filter(x => /Backup test/.test(x.note)); assert.equal(mine.length, 1, 'the report is in the download'); assert.ok(mine[0].data.length > 3000 && mine[0].thumb.length > 100, 'full picture and small preview');
  const night = BK.readAll(core, { media: false, ids: false }); const nm = night.tables.hkdamage.filter(x => /Backup test/.test(x.note)); assert.equal(nm.length, 1); assert.equal(nm[0].data, ''); assert.ok(nm[0].thumb.length > 100, 'the nightly copy keeps the small preview only');
  const text = JSON.stringify(full), chk = BK.restoreCheck(core, text); assert.equal(chk.counts.hkdamage, full.tables.hkdamage.length);
  const bad = JSON.parse(text); bad.tables.hkdamage[0].nothere = 1; assert.throws(() => BK.restoreCheck(core, JSON.stringify(bad)), /unknown column/);
  const old = JSON.parse(text); delete old.tables.hkdamage; assert.equal(BK.restoreCheck(core, JSON.stringify(old)).counts.hkdamage, 0, 'a backup made before this version still restores');
});

await t('offline queue rules: the newest change for a room wins, the first "seen" is kept, a change back to the start disappears', () => {
  let q = [];
  q = OFF.mergeQueue(q, { kind: 'mark', room: '101', status: 'cleaning', base: 'dirty', seen: 100, at: 1 });
  q = OFF.mergeQueue(q, { kind: 'mark', room: '102', status: 'clean', base: 'dirty', seen: 90, at: 2 });
  q = OFF.mergeQueue(q, { kind: 'mark', room: '101', status: 'clean', base: 'cleaning', seen: 555, at: 3 });
  assert.equal(q.length, 2); const a = q.find(x => x.room === '101'); assert.deepEqual([a.status, a.seen, a.base, a.at], ['clean', 100, 'dirty', 3]);
  q = OFF.mergeQueue(q, { kind: 'mark', room: '101', status: 'dirty', base: 'clean', seen: 7, at: 4 }); assert.deepEqual(q.map(x => x.room), ['102'], 'back where it started: nothing to send');
  q = OFF.mergeQueue(q, { kind: 'damage', room: '102', note: 'a', at: 5 }); q = OFF.mergeQueue(q, { kind: 'damage', room: '102', note: 'b', at: 6 }); assert.equal(q.filter(x => x.kind === 'damage').length, 2, 'damage reports are never merged');
  assert.equal(OFF.pending(q), 3); assert.equal(OFF.pendingText(3), '3 changes waiting to send'); assert.equal(OFF.pendingText(1), '1 change waiting to send'); assert.equal(OFF.pendingText(0), '');
  const rs = OFF.applyToRoomstate({ '102': { cond: 'D' } }, q); assert.deepEqual([rs['102'].cond, rs['102'].stage], ['C', '']); assert.equal(rs['102'].queued, true);
  assert.equal(OFF.statusOf({ cond: 'D', stage: 'cleaning' }), 'cleaning'); assert.equal(OFF.statusOf(undefined), 'clean');
  assert.equal(OFF.conflictText({ room: '104', status: 'clean', by: 'Dee Desk', at: new Date(2026, 11, 20, 10, 42).getTime() }, 'cleaning'), 'Room 104: Dee Desk already changed it to Clean at 10:42 AM, so that was kept. Your change to Cleaning was not saved.');
});

await t('what is kept on the device: guest names yes, card / ID numbers / phone / money never; the saved copy has a time and an age limit', () => {
  const state = { config: { name: 'Maid Inn', bdate: '2026-12-20', rooms: [{ no: '102', type: 'NK', floor: '1', cardNo: '4111' }], types: [{ code: 'NK', rate: 9900 }], codes: [1] }, me: { name: 'Dee', email: 'd@x.com', role: 'desk' }, roomstate: { '102': { cond: 'C', note: 'n' } }, blocks: [{ room: '103', start: '2026-12-20', end: '2026-12-22', reason: 'Leak' }],
    res: [{ id: 1, last: 'Smokey', first: 'Sam', room: '102', status: 'inhouse', arrive: '2026-12-19', depart: '2026-12-21', phone: '555', email: 'a@b.c', guestId: 'D1234567', dob: '1990-01-01', cardLast4: '1111', rate: 8000, adults: 2, conf: '123', history: [1] }], bal: { 1: 5000 }, workorders: [] };
  const snap = OFF.slim(state, 1000), txt = JSON.stringify(snap);
  for (const bad of ['555', 'a@b.c', 'D1234567', '1990-01-01', '1111', '8000', '5000', '9900', '4111', 'history']) assert.ok(!txt.includes(bad), bad);
  assert.ok(txt.includes('Smokey') && txt.includes('Maid Inn')); assert.equal(snap.savedAt, 1000); assert.equal(snap.res[0].adults, 2);
  assert.equal(OFF.savedText(new Date(2026, 11, 20, 10, 42).getTime()), '10:42 AM'); assert.match(OFF.bannerText(new Date(2026, 11, 20, 10, 42).getTime(), 0), /^Offline — showing the last saved copy from 10:42 AM$/);
  assert.equal(OFF.bannerText(new Date(2026, 11, 20, 10, 42).getTime(), 3), 'Offline — showing the last saved copy from 10:42 AM · 3 changes waiting to send');
  assert.equal(OFF.fresh(snap, 1000 + 71 * 36e5), true); assert.equal(OFF.fresh(snap, 1000 + 73 * 36e5), false);
  const hkSnap = OFF.slim({ ...state, me: { name: 'M', role: 'hk' } }, 5); assert.equal(hkSnap.full.me.role, 'hk'); const hkTxt = JSON.stringify(hkSnap); assert.ok(hkTxt.includes('Smokey'), 'housekeepers keep guest names offline (owner, Dec 20 2026)'); for (const bad of ['555', 'a@b.c', 'D1234567', '8000', '5000', '9900', '4111']) assert.ok(!hkTxt.includes(bad), 'the copy kept on the housekeeping phone has no ' + bad); assert.ok(hkSnap.full.config.rooms.length >= 1 && hkSnap.full.res.length >= 1, 'but the rooms and who is in them are kept');
});
console.log('hk tests: ' + n + ' groups ALL PASSED'); export const count = n;
