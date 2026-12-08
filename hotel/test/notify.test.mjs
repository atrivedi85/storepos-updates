// Hotel Desk: tests for the notification bell (Bookings, Changes, Alerts) and the Activity log book (Dec 2026).
//   cloud/src/hotel-notify.js. Every name and number here is made up.
// Runs by itself:  node --no-warnings hotel/test/notify.test.mjs "$PWD"      and also at the end of api.test.mjs.
import assert from 'node:assert/strict'; import path from 'node:path'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
const CH = await import(path.join(repo, 'cloud/src/hotel-channels.js')), NF = await import(path.join(repo, 'cloud/src/hotel-notify.js'));
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner, ip: opt.ip }); if (opt.keep) r.token = tokOf(r); return r; };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt);
const okOp = async (name, a, opt) => { const r = await op(name, a, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 400)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let master, owner, gm, desk, night, hk, hks, hotel, core, D;
const st = async c => (await call('GET', '/state', null, c ? { cookie: c } : {})).json;
const list = (tab, opt, a) => op('notifyList', { tab, ...(a || {}) }, opt);
const items = async (tab, opt, a) => (await okOp('notifyList', { tab, ...(a || {}) }, opt)).items;

await t('setup: a hotel with an owner, manager, front desk, night auditor and housekeeping logins', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Notify Inn', ownerName: 'Nora Owner', ownerEmail: 'nora@notify.com', template: 'ky55' }, { cookie: master }); hotel = r.json.id;
  owner = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'noraowner123' }, { keep: true })).token; cookie = owner;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }, { cookie: owner }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gm = await mk('gm@notify.com', 'Gina GM', 'manager'); desk = await mk('desk@notify.com', 'Dee Desk', 'desk'); night = await mk('night@notify.com', 'Nina Night', 'night'); hks = await mk('sup@notify.com', 'Sue Super', 'hks'); hk = await mk('maid@notify.com', 'May Maid', 'hk');
  core = site.coreOf(hotel); D = (await st()).config.bdate;
  for (const c of [owner, gm, desk, night, hk]) await st(c);   // everybody's first look: from now on, new things are unread
});

await t('roles: housekeeping sees no bell; front desk gets Bookings and Alerts; managers get all of them plus Activity', async () => {
  assert.equal((await st(hk)).notify, null); assert.equal((await list('bookings', { cookie: hk })).status, 403); assert.equal((await list('bookings', { cookie: hks })).status, 403);
  assert.deepEqual(Object.keys((await st(desk)).notify), ['bookings', 'alerts']); assert.deepEqual(Object.keys((await st(night)).notify), ['bookings', 'alerts']);
  assert.deepEqual(Object.keys((await st(gm)).notify), ['bookings', 'changes', 'alerts']); assert.deepEqual(Object.keys((await st()).notify), ['bookings', 'changes', 'alerts']);
  assert.equal((await list('changes', { cookie: desk })).status, 403); assert.equal((await list('activity', { cookie: desk })).status, 403); assert.equal((await list('nope')).status, 403);
  assert.equal((await op('activityList', {}, { cookie: desk })).status, 403); assert.equal((await op('activityCsv', {}, { cookie: night })).status, 403);
});

await t('a settings change shows up on Changes for managers (who, area, old to new), with an unread count; reading clears it', async () => {
  assert.equal((await st(gm)).notify.changes, 0);
  await okOp('rulesSave', { page: 'stay', values: { minStay: 2 } }); await okOp('blockAdd', { room: '210', start: addDays(D, 3), end: addDays(D, 4), reason: 'Paint' });
  assert.equal((await st(gm)).notify.changes, 2); assert.equal((await st(gm)).notify.alerts, 0);
  const l = await items('changes', { cookie: gm }); assert.equal(l.length, 2); const s = l.find(x => x.ref === 'setlog'); assert.match(s.text, /Shortest stay.*1 → 2.*Nora Owner/); assert.equal(s.label, 'Stay Rules'); assert.ok(l.every(x => x.unread && x.at > 0));
  assert.match(l.find(x => x.label === 'Room block').text, /Room 210 blocked/);
  assert.ok(l[0].at >= l[1].at, 'newest first');
  const r = await okOp('notifySeen', { tab: 'changes', upTo: l[0].at }, { cookie: gm }); assert.equal(r.counts.changes, 0);
  assert.equal((await st(gm)).notify.changes, 0); assert.equal((await st()).notify.changes, 2, 'unread is kept for each person');
  assert.ok((await items('changes', { cookie: gm })).every(x => !x.unread));
  await okOp('rulesSave', { page: 'stay', values: { minStay: 1 } }); assert.equal((await st(gm)).notify.changes, 1);
});

await t('one Save that changes several settings is one card, not a flood', async () => {
  const before = (await items('changes', { cookie: gm })).length; await okOp('rulesSave', { page: 'audit', values: { auto: false, autoTime: '02:30' } }); const l = await items('changes', { cookie: gm });
  assert.equal(l.length, before + 1); assert.match(l[0].text, /and 1 more change/);
});

await t('a booking from a channel shows up on Bookings: new, changed, cancelled; one that cannot be matched says so', async () => {
  const X = addDays(D, 30); CH.registerAdapter(CH.TEST_ADAPTER); await okOp('chSave', { id: 'test', ids: { hotelId: 'T1' }, map: { rooms: [{ type: 'NQQ', room: 'TQ' }], plans: [{ plan: 'BAR', rate: 'TR' }] }, enabled: true });
  const pull = async rs => { const tr = { sent: [], async send(m) { this.sent.push(m); return { status: 200, text: JSON.stringify({ reservations: rs }) }; } }; return CH.pullReservations(core, core.cfg(), 'test', tr, { username: 'Test channel' }); };
  const g = { first: 'Tess', last: 'Tester', email: 't@example.com' };
  const b0 = (await st(desk)).notify.bookings;
  let r = await pull([{ otaId: 'N-1', status: 'new', arrive: X, depart: addDays(X, 2), chRoom: 'TQ', adults: 2, guest: g, total: 17000 }]); assert.equal(r.imported, 1);
  r = await pull([{ otaId: 'N-1', status: 'modify', arrive: X, depart: addDays(X, 3), chRoom: 'TQ', adults: 2, guest: g, total: 25000 }]); assert.equal(r.imported, 1);
  r = await pull([{ otaId: 'N-1', status: 'cancel', chRoom: 'TQ' }]); assert.equal(r.imported, 1);
  r = await pull([{ otaId: 'N-2', status: 'new', arrive: X, depart: addDays(X, 2), chRoom: 'NOPE', adults: 2, guest: g, total: 17000 }]); assert.equal(r.problems.length, 1);
  assert.equal((await st(desk)).notify.bookings, b0 + 4);
  const l = await items('bookings', { cookie: desk }); assert.deepEqual(l.slice(0, 4).map(x => x.text.split(':')[0]), ['Reservation N-2 from Test channel has a room type or rate we could not match. Check it.'.split(':')[0], 'Cancelled', 'Changed', 'New'].map((x, i) => i ? x : l[0].text.split(':')[0]));
  assert.equal(l[0].text, 'Reservation N-2 from Test channel has a room type or rate we could not match. Check it.'); assert.equal(l[0].label, 'Test channel');
  assert.match(l[3].text, /^New: reservation \d+, Tester, Tess/); assert.match(l[3].ref, /^res:\d+$/); assert.ok(core.getRes(Number(l[3].ref.slice(4))).otaRes === 'N-1');
  assert.equal((await st(gm)).notify.bookings >= 4, true);
  await okOp('chSave', { id: 'test', enabled: false });
});

await t('the hotel\'s own booking page, a booking request, a guest cancel and a calendar link all land on Bookings', async () => {
  const slug = (await call('GET', '/auth/whoami')).json.hotel.slug, A = addDays(D, 50), b0 = (await items('bookings', { cookie: desk })).length;
  const c = core.cfg(); c.selling.enabled = true; c.selling.mode = 'instant'; core.setKv('config', c);
  const q = { type: 'NK', arrive: A, depart: addDays(A, 1), adults: 2, plan: 'BAR' }, guest = { first: 'Web', last: 'Booker', email: 'web@example.com', phone: '5025550100' };
  const bk = await site.pub('/hotel/book/' + slug + '/api/book', { method: 'POST', body: { ...q, guest, agree: true, t0: 1 } });
  assert.equal(bk.status, 200, JSON.stringify(bk.json)); assert.ok(bk.json.confs[0] !== '0'); { const l = await items('bookings', { cookie: desk }); assert.equal(l.length, b0 + 1); assert.match(l[0].text, /New online booking \d+: Booker, Web/); assert.equal(l[0].label, 'Website'); }
  NF.note(core, 'bookings', 'Request', 'breq:1', 'Booking request from Asker, Ann: x. Answer it.');
  assert.equal((await items('bookings', { cookie: desk }))[0].label, 'Request');
});

await t('alerts: a channel error, a work order and a Do Not Rent match show up for the front desk; the same error repeated shows once', async () => {
  const a0 = (await st(desk)).notify.alerts;
  CH.logAdd(core, 'expedia', 'push', false, 'The channel answered 500.'); CH.logAdd(core, 'expedia', 'push', false, 'The channel answered 500.'); CH.logAdd(core, 'booking', 'pull', true, 'fine');
  await okOp('woAdd', { room: '101', reason: 'Plumbing', notes: 'Leak' }, { cookie: desk });
  const l = await items('alerts', { cookie: desk }); assert.ok(l.some(x => x.label === 'Expedia' && /500/.test(x.text)), JSON.stringify(l)); assert.equal(l.filter(x => x.label === 'Expedia').length, 1);
  assert.ok(l.some(x => x.label === 'Work order' && /room 101/.test(x.text))); assert.equal((await st(desk)).notify.alerts, a0 + 2);
  await okOp('dnrAdd', { last: 'Banned', first: 'Ben', reason: 'Damage', category: 'Damage' }); const e = await op('resSave', { last: 'Banned', first: 'Ben', arrive: addDays(D, 5), depart: addDays(D, 6), type: 'NK' }); assert.equal(e.status, 428);
  assert.ok((await items('alerts', { cookie: desk })).some(x => x.label === 'Do Not Rent' && /Banned, Ben/.test(x.text) && !/Damage/.test(x.text)), 'the reason is not copied into the bell');
});

await t('alerts: card terminal errors, night audit problems and dirty rooms late in the day', async () => {
  core.note('alerts', 'Card terminal', '', 'Card sale declined on folio 5.'); assert.ok((await items('alerts', { cookie: night })).some(x => x.label === 'Card terminal'));
  core.setKv('roomstate', { 101: { cond: 'D' }, 102: { cond: 'R' } });
  const hotelRow = { id: hotel, tz: 'UTC' }; const late = Date.parse(D + 'T23:00:00Z'); core.hotelTz = 'UTC'; const c = core.cfg(); c.checkinTime = '15:00'; core.setKv('config', c);
  const r = core.cronTick(hotelRow, late); assert.ok(r.done.some(x => x.startsWith('dirty')), JSON.stringify(r.done));
  const h = (await items('alerts', { cookie: desk })).find(x => x.label === 'Housekeeping'); assert.ok(h, 'a dirty-rooms alert'); assert.match(h.text, /101/);
});

await t('paging: "See all" gets older items with before; limit and newest-first hold', async () => {
  for (let i = 0; i < 7; i++) core.note('bookings', 'Test channel', '', 'Page item ' + i, Date.now() + i + 10);
  const p1 = await okOp('notifyList', { tab: 'bookings', limit: 5 }, { cookie: desk }); assert.equal(p1.items.length, 5); assert.equal(p1.more, true); assert.match(p1.items[0].text, /Page item 6/);
  const p2 = await okOp('notifyList', { tab: 'bookings', limit: 5, before: p1.next }, { cookie: desk }); assert.ok(p2.items.length >= 1); assert.ok(p2.items[0].at < p1.items[4].at + 1); assert.equal(p2.items.some(x => p1.items.some(y => y.key === x.key)), false);
  const seen = await okOp('notifySeen', { tab: 'bookings', upTo: 0 }, { cookie: desk }); assert.equal(seen.counts.bookings >= 0, true);
});

await t('nothing secret goes in: notes are short plain text, never an ID picture or card number', async () => {
  const all = core.rows('SELECT text FROM notes').map(x => x.text).join('\n'); assert.equal(/data:image|\b\d{13,19}\b|password/i.test(all), false);
  assert.ok(core.rows('SELECT text FROM notes').every(x => x.text.length <= 220));
  for (let i = 0; i < 20; i++) NF.note(core, 'alerts', 'x', '', 'filler ' + i); assert.ok(core.one('SELECT COUNT(*) n FROM notes').n <= 5000);
});

/* ================= Activity ================= */
const act = (a, opt) => okOp('activityList', a || {}, opt);
await t('activity: sign in, money, rates, reservations and settings are all in the log book in plain words, with the hotel name', async () => {
  const r = await okOp('resSave', { last: 'Activity', first: 'Al', arrive: D, depart: addDays(D, 2), type: 'NK', room: '103', rate: 8000 }, { cookie: desk }); const conf = r.conf;
  await okOp('resSave', { id: r.id, rate: 9000 }, { cookie: owner });   /* a rate change on a reservation: owner or manager only (Dec 8) */ await okOp('resSave', { id: r.id, room: '104' }, { cookie: desk });
  await okOp('checkIn', { id: r.id }, { cookie: desk }); await okOp('post', { res: r.id, kind: 'charge', code: 'RM', amount: 9000 }, { cookie: desk }); await okOp('post', { res: r.id, kind: 'payment', code: 'CA', amount: 500 }, { cookie: desk });
  const A = await act({ limit: 200 }); assert.equal(A.hotel, 'Notify Inn'); assert.ok(A.items.every(x => x.hotel === 'Notify Inn' && x.user && x.at && x.text));
  const has = (type, re) => assert.ok(A.items.some(x => x.type === type && re.test(x.text)), type + ' ' + re + '\n' + A.items.map(x => x.type + ': ' + x.text).join('\n'));
  // room and last name in place of the reservation number (owner, Dec 4); money lines open the folio, the others the reservation
  has('reservations', /Made Room 104 · Activity/); has('rates', /Changed the rate on Room 104 · Activity: \$80\.00 to \$90\.00/); has('reservations', /Moved the guest on Room 104 · Activity from 103 to 104/); has('reservations', /Checked in Room 104 · Activity/);
  has('money', /Posted a charge RM of \$90\.00 on Room 104 · Activity/); has('money', /Posted a payment CA of \$5\.00/);
  assert.ok(!A.items.some(x => x.text.includes(conf)), 'no reservation number left'); assert.equal(A.items.find(x => /Posted a payment CA of \$5\.00/.test(x.text)).ref, 'folio:' + r.id); assert.equal(A.items.find(x => /^Made Room/.test(x.text)).ref, 'res:' + r.id);
  assert.ok((await act({ q: 'activity', limit: 200 })).items.some(x => /Posted a charge/.test(x.text)), 'search by last name'); has('settings', /Changed setting Stay Rules/); has('signins', /Signed in/);
  assert.equal(A.items.find(x => /^Made Room/.test(x.text)).user, 'Dee Desk');
  await okOp('checkOut', { id: r.id, force: true }, { cookie: gm }).catch(() => 0);
});
await t('activity: sign out is recorded; refunds, voids and cancels too', async () => {
  const r = await okOp('resSave', { last: 'Money', first: 'Mo', arrive: D, depart: addDays(D, 1), type: 'NK', room: '105', rate: 7000 }, { cookie: desk }); await okOp('checkIn', { id: r.id }, { cookie: desk });
  await okOp('post', { res: r.id, kind: 'charge', code: 'RM', amount: 7000 }, { cookie: desk }); await okOp('post', { res: r.id, kind: 'payment', code: 'CA', amount: 7000 }, { cookie: desk });
  const refund = await op('post', { res: r.id, kind: 'refund', code: 'CA', amount: 1000, comment: 'Test refund' }, { cookie: gm }); const line = core.rows('SELECT id FROM lines WHERE res=? AND code=? ORDER BY id LIMIT 1', r.id, 'RM')[0].id;
  await op('voidLine', { line, comment: 'oops', reason: 'Mistake' }, { cookie: gm });
  const r2 = await okOp('resSave', { last: 'Gone', arrive: addDays(D, 9), depart: addDays(D, 10), type: 'NK' }, { cookie: desk }); await okOp('cancel', { id: r2.id, reason: 'x' }, { cookie: desk });
  await okOp('signedOut', {}, { cookie: desk }); await okOp('signedOut', {}, { cookie: hk });
  const A = await act({ limit: 200 }), tx = A.items.map(x => x.type + ': ' + x.text);
  assert.ok(A.items.some(x => x.user === 'Dee Desk' && x.type === 'signins' && x.text === 'Signed out'), tx.join('\n')); assert.ok(A.items.some(x => x.user === 'May Maid' && x.text === 'Signed out'));
  if (refund.status === 200) assert.ok(A.items.some(x => x.type === 'money' && /refund/.test(x.text)));
  assert.ok(A.items.some(x => /Cancelled Res #\d+ · Gone/.test(x.text)));
});
await t('activity: filters (type, user, dates, search), newest first, paging, and the CSV download', async () => {
  const all = await act({ limit: 200 }); assert.ok(all.items.every((x, i) => !i || all.items[i - 1].at >= x.at));
  const money = await act({ type: 'money', limit: 200 }); assert.ok(money.items.length >= 2 && money.items.every(x => x.type === 'money'));
  const dee = await act({ user: 'dee', limit: 200 }); assert.ok(dee.items.length >= 3 && dee.items.every(x => /dee/i.test(x.user)));
  const q = await act({ q: 'moved the guest', limit: 200 }); assert.ok(q.items.length >= 1 && q.items.every(x => /moved the guest/i.test(x.text)));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: core.hotelTz }).format(new Date()); assert.ok((await act({ from: today, to: today, limit: 200 })).items.length >= 5); assert.equal((await act({ from: '2001-01-01', to: '2001-01-02' })).items.length, 0);
  const p1 = await act({ limit: 4 }); assert.equal(p1.items.length, 4); assert.equal(p1.more, true); const p2 = await act({ limit: 4, before: p1.next }); assert.ok(p2.items.every(x => !p1.items.some(y => y.key === x.key))); assert.ok(p2.items[0].at <= p1.items[3].at);
  const bell = await okOp('notifyList', { tab: 'activity', limit: 3 }, { cookie: gm }); assert.equal(bell.items.length, 3); assert.equal(bell.items.every(x => !x.unread), true);
  const csv = await okOp('activityCsv', { type: 'money' }, { cookie: gm }); assert.match(csv.csv, /^Date,Time,User,Hotel,Type,What they did\r\n/); assert.ok(csv.csv.includes('Notify Inn')); assert.equal(csv.csv.trim().split('\r\n').length, money.items.length + 1); assert.match(csv.name, /^activity-\d{4}-\d{2}-\d{2}\.csv$/);
  assert.equal(NF.human('post charge RM 9000 on 10001').text, 'Posted a charge RM of $90.00 on reservation 10001');
  core.log('=cmd', '=HYPERLINK("x")'); assert.ok((await okOp('activityCsv', { q: 'hyperlink' })).csv.includes("'=cmd"), 'spreadsheet formulas are defused');
});

console.log('\nnotify: ' + n + ' passed');
export const count = n;
