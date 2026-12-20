// Hotel Desk tablet check-in kiosk (cloud/src/hotel-kiosk.js): find rules, rate limit, staff approval before check-in, signature / ID stored,
// payment amount from the server, the kiosk token cannot reach anything else. Made-up guests only.
// Run:  node --no-warnings hotel/test/kiosk.test.mjs "$PWD"      (api.test.mjs runs it too)
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(), site = await makeSite(repo);
let cookie = '';
const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner }); if (opt.keep) return { ...r, token: tokOf(r) }; return r; };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt);
const okOp = async (name, a, opt) => { const r = await op(name, a, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 400)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const get = async (p, opt) => { const r = await call('GET', p, null, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json).slice(0, 300)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let owner, gm, desk, hk, hotel, slug, D, T, kt, term;
const core = () => site.coreOf(hotel);
const K = (body, ip) => site.pub('/hotel/book/' + slug + '/api/kiosk', { method: 'POST', body, ip: ip || '9.9.9.9' });
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG'), Buffer.alloc(900, 7)]).toString('base64');
const JPG = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(900, 3)]).toString('base64');
const mkRes = (last, arrive, extra) => okOp('resSave', { last, first: 'Kay', arrive, depart: site.addDays(arrive, 2), type: 'NK', email: last.toLowerCase() + '@guest.example', phone: '502-555-0111', ...(extra || {}) });

await t('setup: hotel, manager (with a PIN), desk, housekeeping, a card terminal, a 50.00 deposit rule', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); const master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Birch Inn', ownerName: 'Bea Owner', ownerEmail: 'bea@birch.example', template: 'ky55' }, { cookie: master }); hotel = r.json.id;
  owner = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'beaowner12345' }, { keep: true })).token; cookie = owner;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }, { cookie: owner }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gm = await mk('gm@birch.example', 'Gus GM', 'manager'); desk = await mk('desk@birch.example', 'Dot Desk', 'desk'); hk = await mk('maid@birch.example', 'Mo Maid', 'hk');
  D = (await call('GET', '/state')).json.config.bdate; slug = (await call('GET', '/auth/whoami')).json.hotel.slug;
  await okOp('pinSet', { pin: '4321' }, { cookie: gm });
  term = (await okOp('cardTermSave', { terminals: [{ name: 'Front desk', ip: '127.0.0.1', port: 10009 }] }, { cookie: gm })).terminals[0];
  await okOp('rulesSave', { page: 'fees', values: { depMode: 'fixed', depFixed: 5000 } });
  await okOp('configSave', { config: { regText: 'I agree to pay all charges for this stay.' } });
});

await t('starting the kiosk: off by default; only staff (not housekeeping); needs a manager PIN; the token is secret and not in backups', async () => {
  assert.equal((await op('kioskStart', {}, { cookie: desk })).status, 400, 'off by default');
  assert.equal((await op('kioskSet', { settings: { on: true } }, { cookie: desk })).status, 403, 'only a manager turns it on');
  assert.equal((await op('kioskSet', { settings: { scan: 'maybe' } }, { cookie: gm })).status, 400);
  await okOp('kioskSet', { settings: { on: true, scan: 'required', photo: 'ask', pay: 'required' } }, { cookie: gm });
  assert.equal((await op('kioskStart', {}, { cookie: hk })).status, 403); assert.equal((await call('GET', '/kiosk/info', null, { cookie: hk })).status, 403);
  core().sql.exec("DELETE FROM kv WHERE k='pins'"); assert.match((await op('kioskStart', {}, { cookie: desk })).json.error, /manager PIN/); await okOp('pinSet', { pin: '4321' }, { cookie: gm });
  const s = await okOp('kioskStart', {}, { cookie: desk }); kt = s.token; assert.match(kt, /^k[a-f0-9]{48}$/); assert.equal(s.slug, slug); assert.equal(s.idleSec, 120);
  assert.ok(!JSON.stringify(core().kv('kiosksess')).includes(kt), 'only a hash is kept');
  const BK = await import(repo + '/cloud/src/hotel-backup.js'); assert.ok(BK.SECRET_KV.includes('kiosksess')); assert.ok(!BK.TABLES.includes('kioskci'));
});

await t('the kiosk token only works with the kiosk door: wrong, missing, ended tokens are refused; it opens nothing else', async () => {
  assert.equal((await K({ token: 'k' + 'a'.repeat(48), act: 'hello' })).status, 401); assert.equal((await K({ act: 'hello' })).status, 401);
  const h = await K({ token: kt, act: 'hello' }); assert.equal(h.status, 200); assert.equal(h.json.name, 'Birch Inn'); assert.equal(h.json.idleSec, 120);
  // the token is not a login: the signed-in side and the other public doors do not take it
  assert.equal((await call('GET', '/state', null, { cookie: kt })).status, 401); assert.equal((await call('GET', '/kiosk/list', null, { cookie: 'hd_s=' + kt.slice(1, 65) })).status, 401);
  assert.equal((await op('kioskApprove', { id: 'x' }, { cookie: kt })).status, 401);
  for (const u of ['/pub/manage?token=' + kt, '/pub/pcview?token=' + kt]) assert.equal((await site.pub('/hotel/book/' + slug + '/api' + u)).status, 404);
  assert.equal((await K({ token: kt, act: 'payresult', ecr: 'x', result: { status: 'approved' } })).status, 404, 'a payment answer can never come through the kiosk token');
  assert.equal((await K({ token: kt, act: 'list' })).status, 404); assert.equal((await site.pub('/hotel/book/' + slug + '/api/kiosk', { method: 'GET' })).status, 404);
});

let rid, ridB, ridFar;
await t('find: last name + confirmation number OR arrival date, today/tomorrow only, exactly one match, never a list, nothing about other guests', async () => {
  const a = await mkRes('Alder', D); rid = a.id; const conf = String(a.conf);
  ridB = (await mkRes('Alder', D)).id;   // a second Alder arriving today
  ridFar = (await mkRes('Farway', site.addDays(D, 5))).id; const far = core().getRes(ridFar);
  await mkRes('Birch', site.addDays(D, 1)); await mkRes('Maple', D);
  const f = async (last, key) => { core()._rl = {}; return K({ token: kt, act: 'find', last, key }); };
  for (const bad of [['Alder', 'nope'], ['Zed', conf], ['', conf], ['Alder', ''], ['Alder', '*'], ['A', conf]]) { const r = await f(...bad); assert.equal(r.status, 404, JSON.stringify(bad)); assert.equal(r.json.error, 'We could not find that reservation. Please check the spelling, or see the front desk.'); }
  assert.equal((await f('Alder', conf)).status, 200, 'last name + confirmation number');
  assert.equal((await f('alder', D)).status, 404, 'two Alders arrive that day: more than one match is the same plain answer as none');
  const m = await f('MAPLE ', D.slice(5, 7) + '/' + D.slice(8, 10)); assert.equal(m.status, 200, JSON.stringify(m.json)); assert.equal(m.json.last, 'Maple');
  assert.equal((await f('Birch', site.addDays(D, 1))).status, 200, 'tomorrow is fine');
  assert.equal((await f('Farway', String(far.conf))).status, 404, 'arrival in 5 days: not for the kiosk'); assert.equal((await f('Farway', far.arrive)).status, 404);
  const j = JSON.stringify(m.json); for (const w of ['Alder', 'Birch', '@guest', '502-555', 'room', 'rate']) assert.ok(!new RegExp(w, 'i').test(j.replace(/"typeName":"[^"]*"/, '')) || w === 'room' && !/"room"/.test(j), 'nothing private: ' + w);
  assert.ok(m.json.sid && m.json.steps && m.json.policies.length && m.json.regText); assert.ok(!('room' in m.json) && !('email' in m.json) && !('phone' in m.json));
  const cancelled = await mkRes('Gone', D); await okOp('cancelRes', { id: cancelled.id }).catch(() => 0); core().sql.exec("UPDATE res SET status='cancelled' WHERE id=?", cancelled.id); const cr = core().getRes(cancelled.id); cr.status = 'cancelled'; core().putRes(cr);
  assert.equal((await f('Gone', String(cancelled.conf))).status, 404, 'a cancelled stay is not found');
  const inh = await mkRes('Inn', D, { room: '103' }); await okOp('checkIn', { id: inh.id, dirtyOk: true, ok: ['signed', 'buffer', 'steps', 'deposit', 'secHold', 'sameDay'] }, { cookie: owner }).catch(() => 0);
});

await t('wrong guesses are rate limited per kiosk, then even the right answer waits; a right answer does not count against you', async () => {
  const core1 = core(); core1._rl = {};
  const conf = String(core1.getRes(rid).conf);
  for (let i = 0; i < 5; i++) assert.equal((await K({ token: kt, act: 'find', last: 'Alder', key: conf }, '7.7.7.' + i)).status, 200, 'right answers are never counted');
  for (let i = 0; i < 8; i++) assert.equal((await K({ token: kt, act: 'find', last: 'Alder', key: '99999' + i }, '8.8.8.' + i)).status, 404);
  const r = await K({ token: kt, act: 'find', last: 'Alder', key: conf }, '5.5.5.5'); assert.equal(r.status, 429); assert.equal(r.json.error, 'Please see the front desk.');
  core1._rl = {};   // (a restart, or ten minutes, clears it)
  for (let i = 0; i < 20; i++) await K({ token: kt, act: 'find', last: 'Alder', key: 'zz' + i }, '6.6.6.6');
  assert.equal((await K({ token: kt, act: 'find', last: 'Alder', key: conf }, '6.6.6.6')).status, 429, 'per connection too'); core1._rl = {};
});

let sid, due, waiting;
await t('the guest steps: scan (mismatch is only a desk warning), ID photo, signature, then finish only when the hotel\'s required steps are done', async () => {
  const conf = String(core().getRes(rid).conf), f = await K({ token: kt, act: 'find', last: 'alder', key: conf }); assert.equal(f.status, 200); sid = f.json.sid; due = f.json.due;
  assert.equal(due, 5000, 'the deposit comes from the hotel\'s rule'); assert.deepEqual(f.json.steps, { scan: 'required', photo: 'ask', pay: 'required' });
  const g = (x, b) => K({ token: kt, sid, act: x, ...b });
  assert.equal((await g('finish')).status, 400); assert.match((await g('finish')).json.error, /sign.*scan.*pay/);
  assert.equal((await g('scan', { scan: {} })).status, 400);
  assert.equal((await g('scan', { scan: { last: 'Elm', first: 'Zoe', dob: '1990-02-03', guestId: 'D1234567', addr1: '1 Test St', city: 'Testville', state: 'KY', zip: '40000', expires: '2020-01-01' } })).status, 200);
  assert.equal((await g('photo', { image: 'data:image/jpeg;base64,AAAA' })).status, 400, 'not a real picture'); assert.equal((await g('photo', { image: JPG })).status, 200);
  assert.equal((await g('sign', { signature: PNG })).status, 400, 'must tick the policy box'); assert.equal((await g('sign', { agree: true, signature: 'data:image/png;base64,iVBORw0KGgo=' })).status, 400, 'an empty signature');
  assert.equal((await g('sign', { agree: true, signature: PNG })).status, 200);
  assert.match((await g('finish')).json.error, /pay on the card terminal/, 'payment is required at this hotel');
  assert.equal((await g('paystatus')).json.pay, 'none');
  assert.equal((await K({ token: kt, sid: 'f'.repeat(24), act: 'scan', scan: { last: 'X' } })).status, 404, 'another or an old session id is refused');
});

await t('payment: the amount is the server\'s; the guest cannot change it; the answer only counts through the signed-in desk session; same try = same payment', async () => {
  const g = (x, b) => K({ token: kt, sid, act: x, ...b });
  const p = await g('paystart', { amount: 1, cents: 1 }); assert.equal(p.status, 200, JSON.stringify(p.json)); assert.equal(p.json.send.cents, 5000, 'a typed amount is ignored'); assert.equal(p.json.send.op, 'sale'); assert.equal(p.json.pay, 'waiting');
  const again = await g('paystart', {}); assert.equal(again.json.again, true); assert.equal(again.json.send, undefined, 'a double tap does not send a second payment'); assert.equal(core().rows("SELECT * FROM cardtx WHERE kind='sale'").length, 1);
  assert.match((await g('finish')).json.error, /finish the payment on the card terminal/);
  const pre = core().rows('SELECT * FROM lines WHERE res=? AND amount<0', rid).length;
  // the terminal declines first: the guest may try again with a new try
  await okOp('cardResult', { ecr: p.json.send.ecr, result: { status: 'declined', message: 'Declined' } }, { cookie: desk });
  const st = await g('paystatus'); assert.equal(st.json.pay, 'declined'); assert.match(st.json.message, /declined/); assert.equal(core().rows('SELECT * FROM lines WHERE res=? AND amount<0', rid).length, pre);
  const p2 = await g('paystart', {}); assert.notEqual(p2.json.send.ecr, p.json.send.ecr); assert.equal(p2.json.send.cents, 5000);
  const c = await g('paycancel'); assert.equal(c.json.send.op, 'cancel'); await okOp('cardResult', { ecr: p2.json.send.ecr, result: { status: 'cancelled' } }, { cookie: desk });
  const p3 = await g('paystart', {}); await okOp('cardResult', { ecr: p3.json.send.ecr, result: { status: 'approved', approvedCents: 5000, brand: 'VISA', last4: '1111', authCode: 'ABC123', tranNo: '5' } }, { cookie: desk });
  assert.equal((await g('paystatus')).json.pay, 'approved'); assert.equal(core().rows('SELECT * FROM lines WHERE res=? AND amount<0', rid).length, pre + 1); assert.equal(core().rows('SELECT SUM(amount) s FROM lines WHERE res=? AND amount<0', rid)[0].s, -5000);
  const pp = await g('paystart', {}); assert.equal(pp.json.again, true, 'already paid: nothing is started'); assert.equal(core().rows("SELECT * FROM cardtx WHERE kind='sale'").length, 3);
});

await t('finish puts it on the waiting list; NOTHING is checked in or stored on the stay until staff approve', async () => {
  const g = (x, b) => K({ token: kt, sid, act: x, ...b });
  const fin = await g('finish'); assert.equal(fin.status, 200); assert.match(fin.json.message, /front desk will hand you your key/);
  assert.equal((await g('scan', { scan: { last: 'Alder' } })).status, 409, 'finished: the guest cannot change it any more');
  const r = core().getRes(rid); assert.equal(r.status, 'reserved'); assert.ok(!r.signed); assert.equal(core().one("SELECT COUNT(*) n FROM pcfiles WHERE res=?", rid).n, 0);
  assert.deepEqual((await g('status')).json.state, 'waiting'); assert.equal((await g('status')).json.room, undefined);
  const info = await get('/kiosk/info', { cookie: desk }); assert.equal(info.waiting, 1);
  const L = (await get('/kiosk/list', { cookie: desk })).list; assert.equal(L.length, 1); const w = L[0];
  assert.equal(w.res.last, 'Alder'); assert.equal(w.sig, true); assert.equal(w.photo, true); assert.equal(w.pay.status, 'approved'); assert.equal(w.pay.approved, 5000); assert.equal(w.scan.name, 'Zoe Elm');
  assert.equal(w.warn.length, 3, JSON.stringify(w.warn)); assert.ok(w.warn.some(x => /Last name/.test(x)) && w.warn.some(x => /First name/.test(x)) && w.warn.some(x => /expired/.test(x)));
  assert.ok(w.rooms.length > 0, 'staff are offered ready rooms of the type');
  assert.ok(core().rows("SELECT * FROM notes WHERE kind='Kiosk'").length === 1, 'the bell tells the desk');
  assert.equal((await K({ token: kt, act: 'find', last: 'Alder', key: String(r.conf) })).json.waiting, true, 'asking again shows it is waiting and does not start a second entry');
  const pic = await get('/kiosk/pic?id=' + w.id + '&kind=sig', { cookie: desk }); assert.ok(pic.dataUrl.startsWith('data:image/png')); assert.equal((await call('GET', '/kiosk/pic?id=' + w.id + '&kind=id', null, { cookie: hk })).status, 403);
  assert.equal((await get('/kiosk/pic?id=' + w.id + '&kind=id', { cookie: desk })).dataUrl.startsWith('data:image/jpeg'), true); assert.ok(core().getRes(rid).history.some(h => /Looked at the ID photo/.test(h.what)), 'looking at an ID is written down');
  waiting = w;
});

await t('Approve = the real check-in: needs a room, the normal rules may ask first; signature and ID are stored like the online ones', async () => {
  const w = waiting, free = w.rooms[0];
  assert.equal((await op('kioskApprove', { id: w.id }, { cookie: hk })).status, 403);
  const no = await op('kioskApprove', { id: w.id }, { cookie: desk }); assert.equal(no.status, 400); assert.match(no.json.error, /Pick a room/);
  assert.equal(core().getRes(rid).status, 'reserved', 'a refused approval checks nobody in');
  const dirty = await op('kioskApprove', { id: w.id, room: free }, { cookie: desk }); const needOk = dirty.status === 200 ? [] : dirty.json.need ? [dirty.json.need.key] : ['dirtyOk'];
  let r = dirty; for (let i = 0; i < 6 && r.status !== 200; i++) { const a = { id: w.id, room: free, dirtyOk: true, ok: ['buffer', 'signed', 'steps', 'deposit', 'secHold', 'sameDay', 'inspect'] }; r = await op('kioskApprove', a, { cookie: desk }); }
  assert.equal(r.status, 200, JSON.stringify(r.json)); const res = core().getRes(rid);
  assert.equal(res.status, 'inhouse'); assert.equal(res.room, free); assert.equal(res.signed, true); assert.ok(res.pc.sig && res.pc.idPhoto); assert.equal(res.guestId, 'D1234567'); assert.equal(res.dob, '1990-02-03'); assert.equal(res.last, 'Alder', 'names are never overwritten by the ID');
  assert.ok(core().one("SELECT 1 x FROM pcfiles WHERE res=? AND kind='sig'", rid) && core().one("SELECT 1 x FROM pcfiles WHERE res=? AND kind='id'", rid), 'stored with the other signatures and ID photos');
  assert.equal((await get('/pcfile?id=' + rid + '&kind=sig', { cookie: desk })).dataUrl.startsWith('data:image/png'), true);
  assert.ok(res.history.some(h => /Guest used the kiosk: .*signed.*ID photo.*ID scanned.*paid/.test(h.what) && /Check:/.test(h.what)), 'the warnings go on the stay');
  const row = core().one('SELECT status, sig, idp FROM kioskci WHERE res=?', rid); assert.equal(row.status, 'approved'); assert.equal(row.sig, null); assert.equal(row.idp, null, 'the waiting copies are erased');
  assert.equal((await op('kioskApprove', { id: w.id, room: free }, { cookie: desk })).status, 404, 'cannot approve twice');
  assert.equal((await K({ token: kt, sid, act: 'status' })).json.state, 'approved'); assert.equal((await K({ token: kt, sid, act: 'status' })).json.room, '', 'room only if the hotel allows it');
  await okOp('kioskSet', { settings: { showRoom: true } }, { cookie: gm }); assert.equal((await K({ token: kt, sid, act: 'status' })).json.room, free);
});

await t('Decline: the guest is only told to see the front desk; scan, signature and photo are erased; the reason stays with the desk', async () => {
  const g = await mkRes('Cedar', D); core()._rl = {}; await okOp('kioskSet', { settings: { pay: 'off', scan: 'off' } }, { cookie: gm });
  const f = await K({ token: kt, act: 'find', last: 'Cedar', key: String(g.conf) }); assert.equal(f.status, 200); assert.equal(f.json.steps.pay, 'off');
  const s2 = f.json.sid, h = (x, b) => K({ token: kt, sid: s2, act: x, ...b }); await h('photo', { image: JPG }); await h('sign', { agree: true, signature: PNG }); assert.equal((await h('finish')).status, 200);
  const w = (await get('/kiosk/list', { cookie: desk })).list[0]; assert.equal(w.pay, null);
  assert.equal((await op('kioskDecline', { id: w.id, why: 'ID is not his' }, { cookie: hk })).status, 403);
  await okOp('kioskDecline', { id: w.id, why: 'ID is not his' }, { cookie: desk });
  const st = await h('status'); assert.equal(st.json.state, 'declined'); assert.equal(st.json.message, 'Please see the front desk.'); assert.ok(!JSON.stringify(st.json).includes('ID is not'));
  const row = core().one('SELECT * FROM kioskci WHERE id=?', w.id); assert.equal(row.sig, null); assert.equal(row.idp, null); assert.equal(core().getRes(g.id).status, 'reserved'); assert.equal(core().one('SELECT COUNT(*) n FROM pcfiles WHERE res=?', g.id).n, 0);
  assert.ok(core().getRes(g.id).history.some(x => /Kiosk check-in declined: ID is not his/.test(x.what)));
  assert.equal((await get('/kiosk/list', { cookie: desk })).list.length, 0);
});

await t('clean-up: a guest who walks away loses the half-done entry after 30 minutes; a finished one nobody answers goes after two days; backing out erases at once', async () => {
  const g = await mkRes('Dunn', D); core()._rl = {}; const f = await K({ token: kt, act: 'find', last: 'Dunn', key: String(g.conf) }); const s3 = f.json.sid;
  await K({ token: kt, sid: s3, act: 'sign', agree: true, signature: PNG }); core().sql.exec('UPDATE kioskci SET upd=? WHERE id=?', Date.now() - 31 * 60e3, s3);
  assert.equal((await K({ token: kt, sid: s3, act: 'status' })).status, 404, 'timed out'); assert.equal(core().one('SELECT COUNT(*) n FROM kioskci WHERE id=?', s3).n, 0);
  const f2 = await K({ token: kt, act: 'find', last: 'Dunn', key: String(g.conf) }); assert.equal((await K({ token: kt, sid: f2.json.sid, act: 'cancel' })).status, 200); assert.equal(core().one('SELECT COUNT(*) n FROM kioskci WHERE res=?', g.id).n, 0);
  const f3 = await K({ token: kt, act: 'find', last: 'Dunn', key: String(g.conf) }); await K({ token: kt, sid: f3.json.sid, act: 'sign', agree: true, signature: PNG }); await K({ token: kt, sid: f3.json.sid, act: 'finish' });
  core().sql.exec('UPDATE kioskci SET upd=? WHERE id=?', Date.now() - 49 * 3600e3, f3.json.sid); await get('/kiosk/info', { cookie: desk });
  const row = core().one('SELECT * FROM kioskci WHERE id=?', f3.json.sid); assert.equal(row.status, 'expired'); assert.equal(row.sig, null);
  core().sql.exec("DELETE FROM kioskci"); core().sql.exec('DELETE FROM res WHERE id=?', g.id);
});

await t('leaving the kiosk needs a manager PIN (wrong PINs count); after that the token is dead; turning the kiosk off or "stop all" kills every token', async () => {
  const bad = await op('kioskEnd', { token: kt, pin: '0000' }, { cookie: desk }); assert.equal(bad.status, 403); assert.equal((await K({ token: kt, act: 'hello' })).status, 200, 'still running');
  assert.equal((await op('kioskEnd', { token: kt }, { cookie: desk })).status, 403);
  await okOp('kioskEnd', { token: kt, pin: '4321' }, { cookie: desk }); assert.equal((await K({ token: kt, act: 'hello' })).status, 401);
  const a = (await okOp('kioskStart', {}, { cookie: desk })).token, b = (await okOp('kioskStart', {}, { cookie: gm })).token;
  assert.equal((await op('kioskStopAll', {}, { cookie: desk })).status, 403); await okOp('kioskStopAll', {}, { cookie: gm }); for (const x of [a, b]) assert.equal((await K({ token: x, act: 'hello' })).status, 401);
  const c = (await okOp('kioskStart', {}, { cookie: desk })).token; await okOp('kioskSet', { settings: { on: false } }, { cookie: gm }); assert.equal((await K({ token: c, act: 'hello' })).status, 401, 'turned off: every tablet stops');
  await okOp('kioskSet', { settings: { on: true } }, { cookie: gm }); assert.equal((await K({ token: c, act: 'hello' })).status, 401, 'and an old token does not come back');
  const e = core(); const s = (await okOp('kioskStart', {}, { cookie: desk })).token; const L = e.kv('kiosksess'); L[0].exp = Date.now() - 1; e.setKv('kiosksess', L); assert.equal((await K({ token: s, act: 'hello' })).status, 401, '12 hours is the longest a token lives');
});

export const count = n; console.log('\nkiosk: ' + n + ' passed');
