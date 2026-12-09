// Hotel Desk: tests for Guest photos from Staff Chat (Dec 9 2026). cloud/src/hotel-gphoto.js. Every name here is made up.
// Runs by itself:  node --no-warnings hotel/test/gphoto.test.mjs "$PWD"
import assert from 'node:assert/strict'; import path from 'node:path'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo);
const CHAT = await import(path.join(repo, 'cloud/src/hotel-chat.js')), BK = await import(path.join(repo, 'cloud/src/hotel-backup.js'));
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const r = await site.handle({ method, path: p, query: {}, body, cookie: opt.cookie ?? cookie, owner: !!opt.owner }); if (opt.keep) r.token = tokOf(r); return r; };
const op = (name, a, c) => call('POST', '/op', { op: name, a }, c ? { cookie: c } : {});
const okOp = async (name, a, c) => { const r = await op(name, a, c); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 300)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const st = async c => (await call('GET', '/state', null, { cookie: c })).json;
const jpg = (bytes, fill = 7) => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(bytes, fill)]).toString('base64');
let master, owner, gm, desk, hk, hotel, core, other;

await t('setup: a hotel with an owner, a manager, a front desk and a housekeeping login; a second hotel', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Chat Inn', ownerName: 'Olga Owner', ownerEmail: 'olga@chat.com', template: 'ky55' }, { cookie: master }); hotel = r.json.id;
  owner = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'olgaowner123' }, { keep: true })).token; cookie = owner;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }, { cookie: owner }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gm = await mk('gm@chat.com', 'Gina GM', 'manager'); desk = await mk('desk@chat.com', 'Dee Desk', 'desk'); hk = await mk('maid@chat.com', 'Mia Maid', 'hk');
  const r2 = await ok('/master/hotelSave', { name: 'Other Inn', ownerName: 'Otto Other', ownerEmail: 'otto@other.com', template: 'ky55' }, { cookie: master });
  other = (await ok('/auth/reset', { token: linkToken(r2.json.link), password: 'ottoother123' }, { keep: true })).token;
  for (const c of [owner, gm, desk, hk, other]) await st(c); core = site.coreOf(hotel);
});

let r1, r2, r3, pm, pm2;
const D = () => core.cfg().bdate;
await t('setup done: in-house guests (made-up names) and one photo in the chat', async () => {
  core._chatRl = {}; const d = D();
  r1 = await okOp('resSave', { last: 'Smokey', first: 'Sam', phone: '555-010-0102', arrive: d, depart: site.addDays(d, 2), type: 'NK', room: '102', rate: 8000 }, desk); await okOp('roomCond', { rooms: ['102'], cond: 'R' }, desk); await okOp('checkIn', { id: r1.id, dirtyOk: true }, desk);
  r2 = await okOp('resSave', { last: 'Pawson', first: 'Pat', arrive: d, depart: site.addDays(d, 3), type: 'NK', room: '103', rate: 8000 }, desk); await okOp('roomCond', { rooms: ['103'], cond: 'R' }, desk); await okOp('checkIn', { id: r2.id, dirtyOk: true }, desk);
  await okOp('chatPost', { text: '102 is smoking in the room' }, hk);
  pm = (await okOp('chatPost', { text: '', photo: jpg(3000, 5), thumb: jpg(500, 6), w: 400, h: 300 }, hk)).msg; assert.ok(pm.pic); assert.equal(pm.pic.att, undefined);
});

await t('the picker guesses the room from the words around the photo, the kind from the words, and lists in-house guests first', async () => {
  const p = await okOp('guestFilePick', { msgId: pm.id }, desk); assert.equal(p.pre, r1.id); assert.equal(p.kind, 'Smoking'); assert.match(p.note, /102 is smoking/);
  assert.deepEqual(p.choices.slice(0, 2).map(x => x.room), ['102', '103']); assert.equal(p.choices[0].last, 'Smokey');
  const q = await okOp('guestFilePick', { msgId: pm.id, q: 'paw' }, desk); assert.deepEqual(q.choices.map(x => x.last), ['Pawson']);
  assert.equal((await okOp('guestFilePick', { msgId: pm.id, q: '103' }, desk)).choices.length, 1);
  const h = await okOp('guestFilePick', { msgId: pm.id }, hk); assert.equal(h.choices[0].last, '', 'housekeeping sees room numbers, not names'); assert.equal((await okOp('guestFilePick', { msgId: pm.id, q: 'paw' }, hk)).choices.length, 0);
  const other1 = await okOp('chatPost', { text: 'cat in 103 I think', photo: jpg(2000, 8), thumb: jpg(400, 9), w: 4, h: 3 }, desk); assert.equal((await okOp('guestFilePick', { msgId: other1.msg.id }, desk)).kind, 'Pet'); assert.equal((await okOp('guestFilePick', { msgId: other1.msg.id }, desk)).pre, r2.id);
});

await t('housekeeping can attach; the chat photo shows the tag; housekeeping only sees "Attached"; twice needs a second go', async () => {
  const a = await okOp('guestFileAdd', { msgId: pm.id, res: r1.id, kind: 'Smoking', note: '102 is smoking in the room' }, hk); assert.ok(a.id); assert.deepEqual(a.tags.map(x => Object.keys(x)), [['id']]);
  const seen = (await okOp('chatList', {}, desk)).msgs.find(x => x.id === pm.id); assert.equal(seen.pic.att[0].room, '102'); assert.equal(seen.pic.att[0].last, 'Smokey');
  assert.deepEqual(Object.keys((await okOp('chatList', {}, hk)).msgs.find(x => x.id === pm.id).pic.att[0]), ['id']);
  const again = await op('guestFileAdd', { msgId: pm.id, res: r1.id, kind: 'Smoking' }, desk); assert.equal(again.status, 409);
  const second = await op('guestFileAdd', { msgId: pm.id, res: r2.id, kind: 'Other' }, desk); assert.equal(second.status, 409, 'a second guest only after a confirm');
  assert.equal((await op('guestFileAdd', { msgId: pm.id, res: r2.id, kind: 'Other', again: true }, desk)).status, 200);
  const hist = core.getRes(r1.id).history.map(x => x.what); assert.ok(hist.some(w => /Photo \(Smoking\) attached from Staff Chat by Mia Maid/.test(w)));
  assert.equal((await op('guestFileAdd', { msgId: 99999, res: r1.id, kind: 'Other' }, hk)).status, 404);
});

await t('only the desk side sees and opens the photos; housekeeping cannot; another hotel cannot', async () => {
  const l = await okOp('guestFileList', { res: r1.id }, desk); assert.equal(l.files.length, 1); assert.equal(l.files[0].kind, 'Smoking'); assert.equal(l.files[0].by, 'Mia Maid'); assert.ok(l.files[0].thumb.startsWith('data:image/jpeg'));
  assert.equal((await op('guestFileList', { res: r1.id }, hk)).status, 403); assert.equal((await op('guestFileGet', { id: l.files[0].id }, hk)).status, 403);
  const g = await okOp('guestFileGet', { id: l.files[0].id }, desk); assert.ok(g.file.dataUrl.length > 3000);
  assert.equal((await op('guestFileList', { res: r1.id }, other)).status === 200 && (await okOp('guestFileList', { res: r1.id }, other)).files.length, false, 'the other hotel has no such stay');
});

await t('the photo is a copy: it survives the 60-day chat clean-up', async () => {
  core.clock = () => Date.now() + 61 * 864e5; await okOp('chatList', {}, owner); assert.equal(core.one('SELECT COUNT(*) n FROM chatfile').n, 0); assert.equal(core.one('SELECT COUNT(*) n FROM chat').n, 0);
  const l = await okOp('guestFileList', { res: r1.id }, desk); assert.equal(l.files.length, 1); assert.ok((await okOp('guestFileGet', { id: l.files[0].id }, desk)).file.dataUrl.length > 3000); core.clock = () => Date.now();
});

await t('a returning guest (same name, new stay) gets the yellow notice, with the earlier stay; a different guest does not', async () => {
  const d = D(); await okOp('checkOut', { id: r1.id }, desk).catch(() => {});
  const n = await okOp('guestFileList', { last: 'Smokey', first: 'Sam' }, desk); assert.equal(n.notice.n, 1); assert.equal(n.notice.kinds[0].kind, 'Smoking'); assert.equal(n.earlier[0].conf, core.getRes(r1.id).conf);
  assert.equal((await okOp('guestFileList', { last: 'Smokey', first: 'Sam', except: r1.id }, desk)).notice, null, 'the stay itself is not "earlier"');
  const r4 = await okOp('resSave', { last: 'smokey', first: 'SAM', arrive: site.addDays(d, 30), depart: site.addDays(d, 32), type: 'NK', rate: 8000 }, desk);
  const l = await okOp('guestFileList', { res: r4.id }, desk); assert.equal(l.files.length, 0); assert.equal(l.notice.n, 1); assert.equal(l.earlier[0].room, '102');
  const r5 = await okOp('resSave', { last: 'Smokey', first: 'Sara', phone: '(555) 010-0102', arrive: site.addDays(d, 30), depart: site.addDays(d, 31), type: 'NK', rate: 8000 }, desk); assert.equal((await okOp('guestFileList', { res: r5.id }, desk)).notice.n, 1, 'same phone');
  const r6 = await okOp('resSave', { last: 'Nobody', first: 'Nina', arrive: site.addDays(d, 30), depart: site.addDays(d, 31), type: 'NK', rate: 8000 }, desk); assert.equal((await okOp('guestFileList', { res: r6.id }, desk)).notice, null);
});

await t('delete: only owner or manager; written in the history', async () => {
  const f = (await okOp('guestFileList', { res: r2.id }, desk)).files[0];
  for (const c of [desk, hk]) assert.equal((await op('guestFileDelete', { id: f.id }, c)).status, 403);
  await okOp('guestFileDelete', { id: f.id }, gm); assert.equal((await okOp('guestFileList', { res: r2.id }, desk)).files.length, 0); assert.ok(core.getRes(r2.id).history.some(x => /Photo \(Other\) deleted by Gina GM/.test(x.what)));
  assert.equal((await op('guestFileDelete', { id: f.id }, owner)).status, 404);
});

await t('add a photo straight on a stay (desk side only), bad pictures refused, limit per stay', async () => {
  const ok1 = await okOp('guestFileAdd', { res: r2.id, kind: 'Damage', note: 'Burn on the sheet', photo: jpg(2500, 4), thumb: jpg(400, 3) }, desk); assert.ok(ok1.id);
  assert.equal((await op('guestFileAdd', { res: r2.id, kind: 'Damage', photo: jpg(2500, 4), thumb: jpg(400, 3) }, hk)).status, 403);
  assert.equal((await op('guestFileAdd', { res: r2.id, kind: 'Damage', photo: 'data:text/html;base64,AAAA', thumb: jpg(400, 3) }, desk)).status, 400);
  assert.equal((await op('guestFileAdd', { res: r2.id, kind: 'Damage', photo: jpg(1500 * 1024), thumb: jpg(400, 3) }, desk)).status, 413);
  const f = (await okOp('guestFileList', { res: r2.id }, desk)).files[0]; assert.equal(f.kind, 'Damage'); assert.equal(f.note, 'Burn on the sheet');
  assert.equal((await okOp('guestFileAdd', { res: r2.id, kind: 'Nonsense', photo: jpg(100), thumb: jpg(100) }, desk)).ok, true); assert.equal((await okOp('guestFileList', { res: r2.id }, desk)).files[0].kind, 'Other');
});

await t('AI suggestion: the photo sent with "102 is smoking" is attached only when the desk presses YES on the charge', async () => {
  core._chatRl = {}; const d = D(); const r7 = await okOp('resSave', { last: 'Fumes', first: 'Fay', arrive: d, depart: site.addDays(d, 2), type: 'NK', room: '104', rate: 8000 }, desk); await okOp('roomCond', { rooms: ['104'], cond: 'R' }, desk); await okOp('checkIn', { id: r7.id, dirtyOk: true }, desk);
  const m = (await okOp('chatPost', { text: '104 is smoking', photo: jpg(2000, 2), thumb: jpg(300, 2), w: 4, h: 3 }, gm)).msg; const t2 = (await okOp('chatPost', { text: 'charge him $50 please' }, gm)).msg;
  const hint = (await okOp('chatList', {}, desk)).msgs.find(x => x.id === t2.id).hint; assert.equal(hint.res, r7.id);
  assert.equal((await okOp('guestFileList', { res: r7.id }, desk)).files.length, 0, 'a suggestion attaches nothing');
  await okOp('chatHintDone', { ids: [t2.id], what: 'no', attach: true }, desk); assert.equal((await okOp('guestFileList', { res: r7.id }, desk)).files.length, 0, 'No attaches nothing');
  core.sql.exec('DELETE FROM chathint'); const done = await okOp('chatHintDone', { ids: [t2.id], attach: true }, desk); assert.equal(done.attached, 1);
  const f = (await okOp('guestFileList', { res: r7.id }, desk)).files; assert.equal(f.length, 1); assert.equal(f[0].kind, 'Smoking'); assert.ok(core.getRes(r7.id).history.some(x => /attached from Staff Chat with the charge/.test(x.what)));
  assert.equal((await okOp('chatHintDone', { ids: [t2.id], attach: true }, desk)).attached, 0, 'never twice'); assert.equal((await okOp('guestFileList', { res: r7.id }, desk)).files.length, 1);
  const noPic = (await okOp('chatPost', { text: '103 has a dog' }, gm)).msg; core.clock = () => Date.now() + 10 * 60000; assert.equal((await okOp('chatHintDone', { ids: [noPic.id], attach: true }, desk)).attached, 0, 'no photo near it: nothing to attach'); core.clock = () => Date.now();
});

await t('backup: the table is in the list, the pictures are in the download, the nightly copy keeps only the small previews, and a restore brings them back', async () => {
  assert.ok(BK.TABLES.includes('guestfiles'));
  const full = BK.readAll(core, {}); assert.ok(full.tables.guestfiles.length >= 2); assert.ok(full.tables.guestfiles.every(x => x.data.length > 100));
  const night = BK.readAll(core, { media: false, ids: false }); assert.ok(night.tables.guestfiles.every(x => x.data === '' && x.thumb.length > 100));
  const text = JSON.stringify(full); const chk = BK.restoreCheck(core, text); assert.equal(chk.counts.guestfiles, full.tables.guestfiles.length);
  const bad = JSON.parse(text); bad.tables.guestfiles[0].res = 999999; assert.throws(() => BK.restoreCheck(core, JSON.stringify(bad)), /guest photo belongs to reservation/);
});

await t('erased with the guest: old stays whose details are erased lose their pictures', async () => {
  const RR = await import(path.join(repo, 'cloud/src/hotel-rulesrun.js')); const c = core.cfg(), before = core.one('SELECT COUNT(*) n FROM guestfiles').n; assert.ok(before > 0);
  core.sql.exec("UPDATE res SET status='out', depart=?, arrive=? WHERE id=?", '2020-01-05', '2020-01-03', r2.id); const x = core.getRes(r2.id); x.status = 'out'; x.depart = '2020-01-05'; x.arrive = '2020-01-03'; core.putRes(x);
  RR.eraseOld(core, c, 12); assert.equal(core.rows('SELECT id FROM guestfiles WHERE res=?', r2.id).length, 0); assert.ok(core.one('SELECT COUNT(*) n FROM guestfiles').n < before);
});

export const count = n; console.log('\ngphoto: ' + n + ' passed');
