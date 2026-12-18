// Hotel Desk: tests for the Channex connection (Dec 2026): cloud/src/hotel-channex.js, hotel-channex-hub.js, hotel-guestmsg.js, hotel-ota-channex.js, the directory routes.
// No real network anywhere: Channex is replaced by hotel/test/channex-mock.mjs. Every name here is made up.   Runs by itself:  node --no-warnings hotel/test/channex.test.mjs "$PWD"
import assert from 'node:assert/strict'; import path from 'node:path'; import { makeSite } from './site.mjs'; import { makeMock } from './channex-mock.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo), { addDays } = site;
const CX = await import(path.join(repo, 'cloud/src/hotel-channex.js')), CXO = await import(path.join(repo, 'cloud/src/hotel-ota-channex.js')), GM = await import(path.join(repo, 'cloud/src/hotel-guestmsg.js')), BK = await import(path.join(repo, 'cloud/src/hotel-backup.js'));
const KEY = 'chx_test_key_123', SECRET = 'whsec_test_secret_456', mock = makeMock(KEY);
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner }); if (opt.keep) r.token = tokOf(r); return r; };
const op = (name, a, c) => call('POST', '/op', { op: name, a }, c ? { cookie: c } : {});
const okOp = async (name, a, c) => { const r = await op(name, a, c); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 400)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
const freshMinute = () => { core.setKv('chxrl', { t: [] }); mock.times.clear(); };
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const st = async c => (await call('GET', '/state', null, { cookie: c })).json;
let master, A, B, ownerA, gmA, deskA, hkA, ownerB, core, coreB, D, PA, PB, RT;
const asM = async id => { await ok('/master/open', { id }, { cookie: master }); };
const mop = async (id, name, a) => { await asM(id); return op(name, a, master); };
const mokOp = async (id, name, a) => { const r = await mop(id, name, a); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 400)); return r.json; };
const hook = (payload, hdr) => site.chxWebhook(JSON.stringify(payload), hdr || { 'x-channex-webhook-secret': SECRET });
const dump = db => { const out = []; for (const x of db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()) out.push(JSON.stringify(db.prepare('SELECT * FROM ' + x.name).all())); return out.join('\n'); };
const allText = () => dump(site.hotels.get(A).db) + dump(site.hotels.get(B).db) + dump(site.dirDb);
const notes = (c, tab) => c.rows('SELECT text FROM notes WHERE tab=?', tab).map(x => x.text);
const resOf = (c, bid) => c.rows('SELECT data FROM res').map(x => JSON.parse(x.data)).filter(r => r.otaRes === bid);
const find = async (cookieX, q) => (await call('GET', '/find?q=' + encodeURIComponent(q), null, { cookie: cookieX })).json.list;

await t('setup: the master, two hotels (A will use Channex, B never), logins for A', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  let r = await ok('/master/hotelSave', { name: 'Lifetime Studio & Suites', ownerName: 'Olga Owner', ownerEmail: 'olga@life.com', template: 'ky55' }, { cookie: master }); A = r.json.id; ownerA = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'olgaowner123' }, { keep: true })).token;
  r = await ok('/master/hotelSave', { name: 'Riverside Inn & Suites', ownerName: 'Ben Owner', ownerEmail: 'ben@river.com', template: 'ky55' }, { cookie: master }); B = r.json.id; ownerB = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'benowner1234' }, { keep: true })).token;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }, { cookie: ownerA }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gmA = await mk('gm@life.com', 'Gina GM', 'manager'); deskA = await mk('desk@life.com', 'Dee Desk', 'desk'); hkA = await mk('maid@life.com', 'Mia Maid', 'hk');
  for (const c of [ownerA, gmA, deskA, hkA, ownerB]) await st(c); core = site.coreOf(A); coreB = site.coreOf(B); D = core.cfg().bdate; mock.minDate = D;
  site.chx.fetch = mock.fetch;
});

await t('no key: Channex stays idle everywhere and the screen says it is not set up', async () => {
  assert.equal(CXO.configure({}), false); assert.equal(CXO.adapter.approved, false);
  const s = (await mokOp(A, 'chxStatus', {})).channex; assert.deepEqual([s.configured, s.on, s.msgOn, s.canSwitch], [false, false, false, true]);
  const r = await mop(A, 'chxSwitch', { on: true }); assert.equal(r.status, 400); assert.match(r.json.error, /not set up yet/);
  await site.cron(); assert.deepEqual(await site.chxPoll(), { acked: 0, skipped: 0, failed: 0, held: 0, pages: 0, idle: true }); assert.equal(mock.calls.length, 0, 'nothing was sent anywhere');
  assert.equal((await site.chxWebhook('{}', {})).status, 401, 'no secret set: nothing is accepted');
  assert.equal(core.kv('channex', null), null, 'nothing was saved either');
});

await t('a key is set (a Worker secret): the adapter is approved; the panel shows the test server', async () => {
  site.chx.env = { CHANNEX_API_KEY: KEY, CHANNEX_WEBHOOK_SECRET: SECRET, CHANNEX_BASE: '' };
  assert.equal(CXO.configure(site.chx.env), true); assert.equal(CXO.adapter.approved, true); assert.equal(CXO.envOf(site.chx.env).base, 'https://staging.channex.io/api/v1');
  const s = (await mokOp(A, 'chxStatus', {})).channex; assert.deepEqual([s.configured, s.staging, s.hook, s.on], [true, true, true, false]); assert.ok(s.rows.length >= 5);
  site.chx.env.CHANNEX_BASE = 'https://app.channex.io/api/v1/'; assert.equal((await mokOp(A, 'chxStatus', {})).channex.staging, false); assert.equal(CXO.envOf(site.chx.env).base, 'https://app.channex.io/api/v1'); site.chx.env.CHANNEX_BASE = '';
});

await t('only the master login can switch Channex or press the buttons; owner and manager see the panel; the desk does not', async () => {
  for (const [c, who] of [[ownerA, 'owner'], [gmA, 'manager'], [deskA, 'desk']]) for (const [name, a] of [['chxSwitch', { on: true }], ['chxSwitch', { msgOn: true }], ['chxSwitch', { markup: 5 }], ['chxSync', {}], ['chxFull', {}], ['chxRecover', { since: '2026-12-01' }]]) assert.equal((await op(name, a, c)).status, 403, who + ' ' + name);
  for (const c of [ownerA, gmA]) { const r = await okOp('chxStatus', {}, c); assert.equal(r.channex.canSwitch, false); assert.equal(r.channex.on, false); }
  assert.equal((await op('chxStatus', {}, deskA)).status, 403); assert.equal((await op('chxStatus', {}, hkA)).status, 403);
  assert.equal(core.kv('channex', null), null); assert.equal(mock.calls.length, 0);
});

await t('every hotel is OFF by default: bookings and rate changes in hotel B send nothing and queue nothing', async () => {
  assert.equal((await okOp('chxStatus', {}, ownerB)).channex.on, false);
  await okOp('resSave', { last: 'Offline', arrive: addDays(D, 2), depart: addDays(D, 3), type: 'NK' }, ownerB); await site.cron();
  assert.equal(coreB.one("SELECT COUNT(*) n FROM chq WHERE channel='channex'").n, 0); assert.equal(mock.calls.length, 0);
});

await t('the master switches A on: content sync (property, one room type and one rate plan per type with rooms), rooms not permanently out of order, mapping saved, directory route, one global webhook, then the full 500 days', async () => {
  await mokOp(A, 'blockAdd', { room: '102', start: D, end: addDays(D, 500), reason: 'closed for good' });
  const rooms = core.cfg().rooms, types = core.cfg().types.filter(x => rooms.some(r => r.type === x.code));
  const r = await mokOp(A, 'chxSwitch', { on: true }); assert.equal(r.chxError, undefined); const s = r.channex; assert.equal(s.on, true); assert.equal(s.unmapped, 0); assert.equal(s.rows.length, types.length);
  assert.equal(mock.props.size, 1); assert.equal([...mock.props.values()][0].attributes.property_type, 'hotel', 'Channex certification: the property type is set'); assert.equal(mock.rts.size, types.length); assert.equal(mock.rps.size, types.length); assert.equal(mock.reqs('/properties').length, 1);
  const nk = [...mock.rts.values()].find(x => x.attributes.title === 'King'); assert.equal(nk.attributes.count_of_rooms, rooms.filter(x => x.type === 'NK').length - 1, 'room 102 is out of order for good');
  assert.equal([...mock.rps.values()].filter(x => x.attributes.room_type_id === nk.id).length, 1, 'one rate plan per room type'); assert.equal(mock.reqs('/rate_plans')[0].body.rate_plan.options[0].is_primary, true);
  PA = CX.cxGet(core).propertyId; RT = CX.cxGet(core).map.roomTypes; assert.ok(PA && RT.NK);
  assert.deepEqual(await site.chxIo().route(PA), { hotel: A, on: true }); assert.deepEqual(await site.chxIo().route('nope'), { hotel: '', on: false });
  assert.equal(mock.hooks.length, 1); assert.equal(mock.hooks[0].is_global, true); assert.equal(mock.hooks[0].property_id, null); assert.match(mock.hooks[0].event_mask, /booking_new.*booking_cancellation.*message/); assert.equal(mock.hooks[0].callback_url, 'http://localhost:' + (process.env.PORT || 8791) + '/hotel/channex/webhook'); assert.equal(mock.hooks[0].send_data, true);
  assert.equal(mock.reqs('/availability').length, 1); assert.equal(mock.reqs('/restrictions').length, 1);
  const av = mock.reqs('/availability')[0].body.values.filter(v => v.room_type_id === RT.NK); assert.deepEqual(av.map(v => [v.date_from, v.date_to]), [[D, addDays(D, 499)]], 'equal days are one range of 500 days');
  assert.equal(av[0].availability, rooms.filter(x => x.type === 'NK').length - 1); assert.equal(mock.avail.get(RT.NK + '|' + D), av[0].availability);
  const rs = mock.reqs('/restrictions')[0].body.values.filter(v => v.rate_plan_id === CX.cxGet(core).map.ratePlans.NK); assert.equal(rs.length, 1); assert.deepEqual([rs[0].rate, rs[0].min_stay_arrival, rs[0].max_stay, rs[0].closed_to_arrival, rs[0].closed_to_departure, rs[0].stop_sell], [8000, 1, 0, false, false, false]);
  assert.ok(mock.calls.every(c => !/chx_test/.test(JSON.stringify(c.body))), 'the key goes in a header only');
});

await t('content sync is idempotent: a second run makes no POST and no PUT; a changed name is a PUT; nothing is created twice', async () => {
  mock.reset(); await mokOp(A, 'chxSync', {}); assert.equal(mock.calls.filter(c => c.method === 'POST' && !/availability|restrictions/.test(c.path)).length, 0); assert.equal(mock.calls.filter(c => c.method === 'PUT').length, 0);
  const c = core.cfg(); c.name = 'Lifetime Studio & Suites Louisville'; core.setKv('config', c); mock.reset(); await mokOp(A, 'chxSync', {});
  assert.equal(mock.calls.filter(c => c.method === 'POST' && !/availability|restrictions/.test(c.path)).length, 0); assert.deepEqual(mock.calls.filter(c => c.method === 'PUT').map(c => c.path), ['/properties/' + PA]); assert.equal(mock.props.size, 1); assert.equal(mock.hooks.length, 1, 'the webhook is never registered twice');
});

await t('a room type removed from Hotel Desk is NOT deleted at Channex: the panel lists it as "no longer in Hotel Desk"', async () => {
  const c = core.cfg(); c.types.push({ code: 'ZZ', name: 'Zed Room', rate: 7000 }); c.rooms.push({ no: '999', type: 'ZZ', floor: '9' }); core.setKv('config', c); await mokOp(A, 'chxSync', {}); const zz = CX.cxGet(core).map.roomTypes.ZZ; assert.ok(zz);
  const c2 = core.cfg(); c2.types = c2.types.filter(x => x.code !== 'ZZ'); c2.rooms = c2.rooms.filter(x => x.type !== 'ZZ'); core.setKv('config', c2); mock.reset(); const r = await mokOp(A, 'chxSync', {});
  assert.equal(mock.calls.filter(c => c.method === 'DELETE').length, 0); assert.ok(mock.rts.has(zz)); assert.deepEqual(r.channex.gone.map(x => [x.type, x.note]), [['ZZ', 'no longer in Hotel Desk']]); assert.ok(!r.channex.rows.some(x => x.type === 'ZZ'));
});

await t('rooms and prices out: only the changed nights, equal nights in one range, only the fields that changed, availability and restrictions as separate requests', async () => {
  mock.reset(); const nkRooms = core.cfg().rooms.filter(x => x.type === 'NK').length - 1;
  await okOp('resSave', { last: 'Delta', arrive: addDays(D, 3), depart: addDays(D, 5), type: 'NK' }, ownerA); await site.cron();
  assert.equal(mock.reqs('/availability').length, 1); assert.equal(mock.reqs('/restrictions').length, 0, 'a booking changes no price or rule');
  assert.deepEqual(mock.reqs('/availability')[0].body.values.map(v => [v.room_type_id === RT.NK, v.date_from, v.date_to, v.availability]), [[true, addDays(D, 3), addDays(D, 4), nkRooms - 1]]);
  assert.equal(core.one("SELECT COUNT(*) n FROM chq WHERE channel='channex'").n, 0, 'the queue is empty after a send'); mock.reset(); await site.cron(); assert.equal(mock.calls.length, 0, 'nothing changed, nothing sent');
  await okOp('ariBulk', { from: addDays(D, 10), to: addDays(D, 12), plan: 'BAR', types: ['NK'], set: { rate: { mode: 'set', value: 12345 } } }, ownerA); await site.cron();
  assert.equal(mock.reqs('/availability').length, 0); assert.deepEqual(mock.reqs('/restrictions')[0].body.values.map(v => ({ ...v })), [{ property_id: PA, rate_plan_id: CX.cxGet(core).map.ratePlans.NK, date_from: addDays(D, 10), date_to: addDays(D, 12), rate: 12345, min_stay_arrival: 1, max_stay: 0, closed_to_arrival: false, closed_to_departure: false, stop_sell: false }], 'a price change sends the rate with all of that night\'s rules (Channex certification wants every restriction in each update)');
  mock.reset(); await okOp('ariBulk', { from: addDays(D, 10), to: addDays(D, 12), plan: 'BAR', types: ['NK'], set: { minstay: 3, cta: true } }, ownerA); await site.cron();
  assert.deepEqual(mock.reqs('/restrictions')[0].body.values.map(v => ({ ...v })), [{ property_id: PA, rate_plan_id: CX.cxGet(core).map.ratePlans.NK, date_from: addDays(D, 10), date_to: addDays(D, 12), rate: 12345, min_stay_arrival: 3, max_stay: 0, closed_to_arrival: true, closed_to_departure: false, stop_sell: false }], 'a rule change sends the whole set of that night (min_stay_arrival always included)');
  assert.deepEqual(mock.restr.get(CX.cxGet(core).map.ratePlans.NK + '|' + addDays(D, 11)), { rate: 12345, min_stay_arrival: 3, max_stay: 0, closed_to_arrival: true, closed_to_departure: false, stop_sell: false });
  mock.reset(); await okOp('ariBulk', { from: addDays(D, 10), to: addDays(D, 11), plan: 'BAR', types: ['NK'], set: { stop: true } }, ownerA); await site.cron();
  assert.deepEqual(mock.reqs('/restrictions')[0].body.values.map(v => [v.date_from, v.date_to, v.stop_sell]), [[addDays(D, 10), addDays(D, 11), true]]);
});

await t('never a past date: an old range in the queue is cut at today, and the test Channex refuses nothing', async () => {
  core.sql.exec('DELETE FROM chxsnap WHERE type=?', 'NK'); core.sql.exec("INSERT INTO chq(channel,type,start,end,at) VALUES('channex','NK',?,?,?)", addDays(D, -4), addDays(D, 1), Date.now()); mock.reset(); await site.cron();
  const vals = [...mock.reqs('/availability'), ...mock.reqs('/restrictions')].flatMap(r => r.body.values); assert.ok(vals.length >= 2); assert.ok(vals.every(v => (v.date || v.date_from) >= D), 'no date before ' + D); assert.equal(CX.cxGet(core).lastError, '');
});

await t('the price sent is the desk\'s 1-night price (with the channel markup); never the card, short-stay or weekly price', async () => {
  const c = core.cfg(), nk = c.types.find(x => x.code === 'NK'); nk.weekly = 5000; nk.mid = 6000; c.midNights = 4; c.cardPct = 5; core.setKv('config', c);
  const q = async d => (await call('GET', '/quote?type=NK&arrive=' + d + '&depart=' + addDays(d, 1), null, { cookie: ownerA })).json.quote.nights[0].rate;
  const d = addDays(D, 20), desk = await q(d); assert.equal(desk, 8000, 'the desk shows the normal price for one night');
  freshMinute(); mock.reset(); await mokOp(A, 'chxFull', {}); const rp = CX.cxGet(core).map.ratePlans.NK; assert.equal(mock.restr.get(rp + '|' + d).rate, desk);
  const mkr = await mokOp(A, 'chxSwitch', { markup: 10 }); freshMinute(); mock.reset(); await site.cron(); assert.equal(mock.restr.get(rp + '|' + d).rate, Math.round(desk * 1.1), 'plus the markup in the channel settings');
  assert.equal(mock.restr.get(rp + '|' + addDays(D, 11)).rate, Math.round(12345 * 1.1), 'a typed price (Rates and Availability) is the same one the desk shows');
  assert.ok(![...mock.restr.values()].some(x => [8400, 5000, 6000].includes(x.rate)), 'no card price, no weekly price, no short-stay price');
  const c2 = core.cfg(); c2.channels.find(x => x.id === 'channex').markup = 0; core.setKv('config', c2); await mokOp(A, 'chxSwitch', { markup: 0 });
  const cs = core.cfg(); delete cs.types.find(x => x.code === 'NK').weekly; delete cs.types.find(x => x.code === 'NK').mid; cs.cardPct = 0; cs.midNights = 0; core.setKv('config', cs); await mokOp(A, 'chxFull', {});
  assert.equal((await mop(A, 'chxSwitch', { markup: 300 })).status, 400);
});

await t('at most 10 requests a minute per property: the sender waits (and the fake Channex would answer 429 if it did not); too long a wait leaves the queue for the next try', async () => {
  let T = Date.now() + 36e5; core.clock = () => T; mock.clock = () => T; const deps = { ...site.chxDeps('http://x'), sleep: async ms => { T += ms; }, maxWait: 120000 };
  core.sql.exec('DELETE FROM chq'); mock.reset(); core.setKv('chxrl', { t: [] });
  for (let i = 0; i < 13; i++) { await okOp('resSave', { last: 'Limit' + i, arrive: addDays(D, 40 + i), depart: addDays(D, 41 + i), type: 'NK' }, ownerA); const r = await CX.sendAri(core, core.cfg(), deps, {}); assert.equal(r.sent, true, 'send ' + i + ' ' + JSON.stringify(r)); }
  const calls = mock.reqs('/availability'); assert.equal(calls.length, 13); for (const c of calls) assert.ok(calls.filter(x => x.at <= c.at && c.at - x.at < 60000).length <= 10, 'never more than 10 in a minute');
  assert.ok(calls[12].at - calls[0].at >= 60000, 'the 11th request waited'); assert.equal(CX.cxGet(core).lastError, '');
  core.setKv('chxrl', { t: Array(10).fill(T) }); await okOp('resSave', { last: 'Later', arrive: addDays(D, 70), depart: addDays(D, 71), type: 'NK' }, ownerA); mock.reset();
  const r = await CX.sendAri(core, core.cfg(), { ...deps, maxWait: 5000 }, {}); assert.deepEqual([r.sent, r.deferred], [false, true]); assert.equal(mock.calls.length, 0); assert.equal(core.one("SELECT COUNT(*) n FROM chq WHERE channel='channex'").n, 1, 'the change is still waiting'); assert.equal(CX.cxGet(core).lastError, '', 'waiting is not an error');
  assert.equal(CX.wantSend(core), true); core.clock = () => Date.now(); mock.clock = () => Date.now(); core.setKv('chxrl', { t: [] }); mock.times.clear(); await site.cron(); assert.equal(CX.wantSend(core), false);
});

await t('webhook check: no secret, a wrong secret, a stale or wrong signature are refused (401, no detail); the secret header and Channex\'s HMAC signature are accepted', async () => {
  const body = { event: 'booking_new', payload: { booking_id: 'x', property_id: 'unknown-prop', revision_id: 'nope' } }, raw = JSON.stringify(body);
  for (const h of [{}, { 'x-channex-webhook-secret': 'wrong' }, { 'x-hmac-timestamp': String(Math.floor(Date.now() / 1000)), 'x-hmac-signature-256': 'abc' }, { 'x-hmac-timestamp': '1000', 'x-hmac-signature-256': CXO.signFor(SECRET, 1000, raw) }]) { const r = await site.chxWebhook(raw, h); assert.deepEqual([r.status, r.json], [401, {}]); }
  const ts = Math.floor(Date.now() / 1000), good = CXO.signFor(SECRET, ts, raw); assert.notEqual((await site.chxWebhook(raw, { 'x-hmac-timestamp': String(ts), 'x-hmac-signature-256': good })).status, 401);
  assert.notEqual((await site.chxWebhook(raw, { 'x-hmac-timestamp': String(ts), 'x-hmac-signature-256': 'deadbeef, ' + good })).status, 401, 'two signatures while a key is rotated');
  assert.equal((await site.chxWebhook(raw + ' ', { 'x-hmac-timestamp': String(ts), 'x-hmac-signature-256': good })).status, 401, 'the raw body is what is signed');
  assert.notEqual((await site.chxWebhook(raw, { 'x-channex-webhook-secret': SECRET })).status, 401); assert.equal((await site.chxWebhook('not json', { 'x-channex-webhook-secret': SECRET })).status, 400);
});

await t('a booking by webhook: the revision is fetched by id, applied (guest details saved first), then acknowledged; the same call again changes nothing', async () => {
  const rev = mock.addRevision({ bookingId: 'bk-life', propertyId: PA, roomTypeId: RT.NK, arrive: addDays(D, 30), depart: addDays(D, 33), each: 9500, code: '5551234', first: 'Tess', last: 'Testington', notes: 'Late arrival, card 4111 1111 1111 1111' }); mock.reset();
  const ev = { event: 'booking_new', payload: { booking_id: 'bk-life', property_id: PA, booking_revision_id: rev.id, booking_unique_id: 'BDC-1', live_feed_event_id: 'lf-1' }, user_id: null, timestamp: new Date().toISOString() };
  let r = await hook(ev); assert.deepEqual([r.status, r.json.result], [200, 'acked']); assert.equal(rev.acked, true); assert.deepEqual(mock.calls.map(c => c.method + ' ' + c.path), ['GET /booking_revisions/' + rev.id, 'POST /booking_revisions/' + rev.id + '/ack']);
  const [res] = resOf(core, 'bk-life'); assert.equal(res.source, 'Booking.com'); assert.equal(res.otaCode, '5551234'); assert.equal(res.channel, 'channex'); assert.equal(res.email, 'tess.t@example.com'); assert.equal(res.phone, '+15025550123'); assert.equal(res.last, 'Testington'); assert.equal(res.type, 'NK'); assert.equal(res.adults, 2);
  assert.equal(res.rate, 9500); assert.equal(res.rates[addDays(D, 31)], 9500); assert.deepEqual(res.commission, { pct: 0, amount: 1000, who: 'Booking.com' }); assert.deepEqual(res.vcc, { type: 'Visa', last4: '1111' }); assert.equal(res.payModel, 'ota'); assert.equal(res.cardLast4, '1111'); assert.ok(!/4111 ?1111/.test(res.notes), 'a card number in the notes is hidden');
  // owner, Dec 18 2026 (Indiana): prepaid through the booking site = tax exempt automatically; pay at the hotel keeps the tax
  assert.equal(res.taxExempt, true, 'prepaid OTA booking is tax exempt'); assert.ok(res.history.some(h => /Tax exempt: prepaid by Booking.com/.test(h.what)));
  { const rv = mock.addRevision({ bookingId: 'bk-payhotel', propertyId: PA, roomTypeId: RT.NK, arrive: addDays(D, 40), depart: addDays(D, 41), payment: 'property', card: false, code: '5559999', first: 'Pat', last: 'Payhotel' });
    await hook({ event: 'booking_new', payload: { booking_id: 'bk-payhotel', property_id: PA, booking_revision_id: rv.id, booking_unique_id: 'BDC-9', live_feed_event_id: 'lf-9' }, user_id: null, timestamp: new Date().toISOString() });
    const [ph] = resOf(core, 'bk-payhotel'); assert.equal(ph.payModel, 'hotel'); assert.ok(!ph.taxExempt, 'pay at the hotel keeps its tax'); }
  assert.ok(notes(core, 'bookings').some(x => /^New: reservation \d+, Testington, Tess/.test(x)), 'the bell shows it'); assert.equal((await find(ownerA, 'Testington')).length, 1);
  assert.equal(mock.revs.find(x => x.id === rev.id).attributes.customer.mail, 'tess.t@example.com'); const masked = (await mock.fetch(mock.base + '/booking_revisions/' + rev.id, { headers: { 'user-api-key': KEY } }).then(x => x.json())).data.attributes.customer.mail; assert.equal(masked, '***', 'after the ack Channex hides the details');
  r = await hook(ev); assert.equal(r.status, 200); assert.equal(resOf(core, 'bk-life').length, 1, 'no second reservation');
  await site.cron(); assert.equal(mock.avail.get(RT.NK + '|' + addDays(D, 31)), core.cfg().rooms.filter(x => x.type === 'NK').length - 2, 'the new booking lowers the rooms sent (the earlier delta booking is on day 3)');
});

await t('the booking is by the site: a changed booking (new dates, guest count, price) is applied and the room is kept when still free; a cancel cancels without a fee', async () => {
  const [r0] = resOf(core, 'bk-life'); await okOp('resSave', { id: r0.id, room: '107' }, ownerA);
  const mod = mock.addRevision({ bookingId: 'bk-life', status: 'modified', propertyId: PA, roomTypeId: RT.NK, arrive: addDays(D, 30), depart: addDays(D, 33), adults: 3, each: 10500, code: '5551234', last: 'Testington' });
  await hook({ event: 'booking_modification', payload: { booking_id: 'bk-life', property_id: PA, revision_id: mod.id } }); let [r] = resOf(core, 'bk-life'); assert.deepEqual([r.adults, r.rate, r.room, r.arrive], [3, 10500, '107', addDays(D, 30)], 'guest count and price changed, same room');
  const mod2 = mock.addRevision({ bookingId: 'bk-life', status: 'modified', propertyId: PA, roomTypeId: RT.NK, arrive: addDays(D, 31), depart: addDays(D, 35), adults: 3, each: 10500, code: '5551234', last: 'Testington' });
  await hook({ event: 'booking_modification', payload: { booking_id: 'bk-life', property_id: PA, revision_id: mod2.id } }); [r] = resOf(core, 'bk-life'); assert.deepEqual([r.arrive, r.depart, r.room], [addDays(D, 31), addDays(D, 35), '107']); assert.ok(r.history.some(h => /Booking.com changed the booking \(was /.test(h.what)));
  assert.ok(notes(core, 'bookings').some(x => /^Changed: reservation \d+, Testington/.test(x)));
  const can = mock.addRevision({ bookingId: 'bk-life', status: 'cancelled', propertyId: PA, roomTypeId: RT.NK, arrive: addDays(D, 31), depart: addDays(D, 35), code: '5551234' });
  await hook({ event: 'booking_cancellation', payload: { booking_id: 'bk-life', property_id: PA, booking_revision_id: can.id } }); [r] = resOf(core, 'bk-life'); assert.equal(r.status, 'cancelled'); assert.equal(core.balance(r.id), 0, 'no cancellation fee for a booking-site guest'); assert.ok(notes(core, 'bookings').some(x => /^Cancelled: reservation \d+, Testington/.test(x)));
  assert.equal(can.acked, true);
  const never = mock.addRevision({ bookingId: 'bk-never', status: 'cancelled', propertyId: PA, roomTypeId: RT.NK, arrive: addDays(D, 31), depart: addDays(D, 35) }); await hook({ event: 'booking_cancellation', payload: { booking_id: 'bk-never', property_id: PA, revision_id: never.id } }); assert.equal(never.acked, true, 'a cancel for a booking we never had is acknowledged');
});

await t('a change to a guest who is already in the hotel is NOT applied: the old stay is kept, a history line and a bell alert say "check it"', async () => {
  const rev = mock.addRevision({ bookingId: 'bk-inhouse', propertyId: PA, roomTypeId: RT.NK, arrive: D, depart: addDays(D, 2), code: '777' }); await hook({ event: 'booking_new', payload: { booking_id: 'bk-inhouse', property_id: PA, revision_id: rev.id } });
  const [r0] = resOf(core, 'bk-inhouse'); await okOp('checkIn', { id: r0.id, room: '128', dirtyOk: true }, ownerA);
  const mod = mock.addRevision({ bookingId: 'bk-inhouse', status: 'modified', propertyId: PA, roomTypeId: RT.NK, arrive: D, depart: addDays(D, 5), code: '777' }); const res = await hook({ event: 'booking_modification', payload: { booking_id: 'bk-inhouse', property_id: PA, revision_id: mod.id } });
  assert.equal(res.status, 200); const [r] = resOf(core, 'bk-inhouse'); assert.deepEqual([r.arrive, r.depart, r.status], [D, addDays(D, 2), 'inhouse']); assert.ok(r.history.some(h => /kept the old stay/.test(h.what) && h.what.includes(addDays(D, 5))));
  assert.ok(notes(core, 'alerts').some(x => /Booking\.com changed this booking - check it \(reservation \d+/.test(x)));
});

await t('the feed is read once for the whole account and drained over several pages; each is acknowledged only after it was applied', async () => {
  mock.revs.length = 0; mock.reset(); const bad = mock.addRevision({ bookingId: 'bk-bad', propertyId: PA, roomTypeId: RT.NK, arrive: addDays(D, 61), depart: addDays(D, 60), code: 'bad' });
  const good = []; for (let i = 0; i < 24; i++) good.push(mock.addRevision({ bookingId: 'bk-f' + i, propertyId: PA, roomTypeId: i % 2 ? RT.NQQ : RT.NK, arrive: addDays(D, 80 + i), depart: addDays(D, 81 + i), last: 'Feed' + i, mail: 'f' + i + '@example.com' }));
  const other = mock.addRevision({ bookingId: 'bk-other', propertyId: 'a-property-we-do-not-know', roomTypeId: 'x', arrive: addDays(D, 80), depart: addDays(D, 81) });
  const r = await site.chxPoll(); assert.deepEqual([r.acked, r.skipped, r.failed, r.held], [24, 0, 1, 1]); assert.ok(r.pages >= 4, 'several pages of 10'); assert.equal(mock.reqs('/booking_revisions/feed', 'GET').every(c => /pagination\[limit\]=10/.test(c.path)), true);
  assert.ok(good.every(x => x.acked) && !other.acked && !bad.acked, 'the one that failed stays in the feed, and the one for a property we do not know is held, not acknowledged'); for (const i of [0, 7, 23]) { const [x] = resOf(core, 'bk-f' + i); assert.equal(x.email, 'f' + i + '@example.com', 'saved before the ack hid it'); }
  assert.equal(resOf(core, 'bk-bad').length, 0); assert.ok(notes(core, 'alerts').some(x => /booking could not be put on the books/.test(x)), 'a bell alert for the failure'); assert.equal(CX.cxGet(core).lastError.length > 0, true);
  const ack = mock.reqs('/booking_revisions/' + good[0].id + '/ack'); assert.equal(ack.length, 1); const i1 = mock.calls.findIndex(c => c.path.endsWith('/' + good[0].id + '/ack')); assert.ok(i1 > 0);
  const again = await site.chxPoll(); assert.deepEqual([again.acked, again.skipped, again.failed, again.held], [0, 0, 1, 1], 'the failing one is tried again, nothing is lost or doubled'); assert.equal(core.one("SELECT COUNT(*) n FROM notes WHERE tab='alerts' AND text LIKE '%could not be put on the books%'").n, 1, 'the same alert is not repeated');
  bad.attributes.arrival_date = addDays(D, 60); bad.attributes.departure_date = addDays(D, 61); bad.attributes.rooms[0].checkin_date = addDays(D, 60); bad.attributes.rooms[0].checkout_date = addDays(D, 61); bad.attributes.rooms[0].days = { [addDays(D, 60)]: '90.00' }; bad.attributes.amount = bad.attributes.rooms[0].amount = '90.00'; const fix = await site.chxPoll(); assert.deepEqual([fix.acked, fix.failed], [1, 0]); assert.equal(resOf(core, 'bk-bad').length, 1);
});

await t('a hotel that is off: its revisions are held (NOT acknowledged, so the guest details stay), nothing is booked; once it is switched on the booking comes in', async () => {
  await mokOp(B, 'chxSwitch', { on: true }); const PB0 = CX.cxGet(coreB).propertyId; assert.ok(PB0); assert.equal(mock.props.size, 2); PB = PB0; await mokOp(B, 'chxSwitch', { on: false });
  assert.deepEqual(await site.chxIo().route(PB), { hotel: B, on: false }); const rbefore = coreB.one('SELECT COUNT(*) n FROM res').n;
  const off = mock.addRevision({ bookingId: 'bk-b', propertyId: PB, roomTypeId: CX.cxGet(coreB).map.roomTypes.NK, arrive: addDays(D, 9), depart: addDays(D, 10) }); mock.revs.splice(0, mock.revs.length, off); const r = await site.chxPoll(); assert.deepEqual([r.held, r.acked, r.failed], [1, 0, 0]); assert.equal(off.acked, false, 'not acknowledged while off'); assert.equal(coreB.one('SELECT COUNT(*) n FROM res').n, rbefore);
  await site.cron(); freshMinute(); mock.reset(); await okOp('resSave', { last: 'Quiet', arrive: addDays(D, 5), depart: addDays(D, 6), type: 'NK' }, ownerB); await site.cron(); assert.equal(mock.calls.length, 0, 'B sends nothing while it is off'); assert.equal(coreB.one("SELECT COUNT(*) n FROM chq WHERE channel='channex'").n, 0);
  const rb2 = coreB.one('SELECT COUNT(*) n FROM res').n; await mokOp(B, 'chxSwitch', { on: true }); const r2 = await site.chxPoll(); assert.deepEqual([r2.acked, r2.held], [1, 0], 'switched on: the held booking comes in'); assert.equal(off.acked, true); assert.equal(coreB.one('SELECT COUNT(*) n FROM res').n, rb2 + 1);
  await mokOp(B, 'chxSwitch', { on: false });
});

await t('no room free: the booking is still created (no room, overbooked) and a bell alert says so; the rooms sent never go below 0', async () => {
  const nq = core.cfg().rooms.filter(x => x.type === 'NQ').length; assert.equal(nq, 1); await okOp('resSave', { last: 'First', arrive: addDays(D, 120), depart: addDays(D, 122), type: 'NQ' }, ownerA);
  const rev = mock.addRevision({ bookingId: 'bk-over', propertyId: PA, roomTypeId: RT.NQ, arrive: addDays(D, 121), depart: addDays(D, 123), last: 'Overbooked' }); await hook({ event: 'booking_new', payload: { booking_id: 'bk-over', property_id: PA, revision_id: rev.id } });
  const [r] = resOf(core, 'bk-over'); assert.deepEqual([r.status, r.room, r.type], ['reserved', '', 'NQ']); assert.equal(rev.acked, true); assert.ok(notes(core, 'alerts').some(x => /^Overbooked: Booking\.com booked NQ \(reservation \d+\)/.test(x)));
  mock.reset(); await site.cron(); assert.equal(mock.avail.get(RT.NQ + '|' + addDays(D, 121)), 0, 'never negative');
});

await t('an unmatched room type is still booked (as the first type) with an alert; a revision with a missing guest name is booked as "Guest"', async () => {
  const rev = mock.addRevision({ bookingId: 'bk-lost', propertyId: PA, roomTypeId: 'a-room-type-nobody-mapped', arrive: addDays(D, 140), depart: addDays(D, 141), first: '', last: '' }); rev.attributes.customer = { name: '***', surname: '', mail: '***', phone: '' };
  await hook({ event: 'booking_new', payload: { booking_id: 'bk-lost', property_id: PA, revision_id: rev.id } }); const [r] = resOf(core, 'bk-lost'); assert.equal(r.last, 'Guest'); assert.ok(r.type); assert.equal(r.email, ''); assert.ok(notes(core, 'alerts').some(x => /could not match/.test(x)));
});

await t('a full card number and the CVC are never stored anywhere (the fake Channex sent both)', async () => {
  const all = allText(); for (const bad of ['4111111111111111', '4111 1111 1111 1111', '"cvv"', '737', 'cardholder']) if (bad === '737') { assert.ok(!/"cvv|cvc/i.test(all)); } else assert.ok(!all.includes(bad), 'found ' + bad);
  assert.ok(!all.includes('TESS TESTINGTON'), 'the card holder name is not kept either');
});

await t('recovery after an outage: only the missing bookings are created, the rest are left alone; asking again creates nothing', async () => {
  const lost = [0, 1].map(i => { const r = mock.addRevision({ bookingId: 'bk-lostfeed' + i, propertyId: PA, roomTypeId: RT.NK, arrive: addDays(D, 150 + i), depart: addDays(D, 152 + i), last: 'Recovered' + i, mail: 'rec' + i + '@example.com' }); r.dropped = true; return r; });
  assert.equal((await mop(A, 'chxRecover', { since: 'last tuesday' })).status, 400); const before = core.one('SELECT COUNT(*) n FROM res').n;
  const r = await mokOp(A, 'chxRecover', { since: addDays(D, -1) }); assert.equal(r.recovered.created, 2); assert.equal(r.recovered.have, r.recovered.checked - 2); assert.ok(r.recovered.checked >= 2); assert.equal(core.one('SELECT COUNT(*) n FROM res').n, before + 2); assert.equal(resOf(core, 'bk-lostfeed1')[0].email, 'rec1@example.com', 'the lost ones were never acknowledged, so their details are still there');
  const r2 = await mokOp(A, 'chxRecover', { since: addDays(D, -1) }); assert.equal(r2.recovered.created, 0); assert.equal(core.one('SELECT COUNT(*) n FROM res').n, before + 2); assert.equal(lost.every(x => !x.acked), true, 'recovery acknowledges nothing');
});

await t('guest messages are off until the master turns them on (second switch, needs Channex on)', async () => {
  const th = mock.addThread({ id: 'th-1', booking: 'bk-f3', provider: 'BookingCom' }); assert.ok(th);
  const m = { event: 'message', payload: { id: 'msg-1', message: 'Is parking free? My card is 4111 1111 1111 1111 expiry 12/30', sender: 'guest', property_id: PA, booking_id: 'bk-f3', message_thread_id: 'th-1', attachments: [], have_attachment: false, ota_message_id: 'o1' } };
  assert.equal((await hook(m)).status, 200); assert.equal(core.one('SELECT COUNT(*) n FROM gthreads').n, 0, 'off: nothing is kept');
  assert.equal((await mop(B, 'chxSwitch', { msgOn: true })).status, 400); assert.equal((await op('chxSwitch', { msgOn: true }, ownerA)).status, 403);
  await mokOp(A, 'chxSwitch', { msgOn: true }); assert.equal((await mokOp(A, 'chxStatus', {})).channex.msgOn, true); const l = await okOp('gmList', {}, deskA); assert.equal(l.on, true);
});

await t('a guest message: own inbox, linked to the reservation, unread counts, bell, a card number is never kept (•••• 1111), the same message twice is kept once', async () => {
  const m = { event: 'message', payload: { id: 'msg-1', message: 'Is parking free? My card is 4111 1111 1111 1111 expiry 12/30', sender: 'guest', property_id: PA, booking_id: 'bk-f3', message_thread_id: 'th-1', attachments: ['/attachments/p.jpg'], ota_message_id: 'o1' } };
  assert.equal((await hook(m)).status, 200); await hook(m); const l = await okOp('gmList', {}, deskA); assert.equal(l.threads.length, 1); const th = l.threads[0]; assert.deepEqual([th.guest, th.provider, th.unread, th.arrive], ['Feed3, Tess', 'Booking.com', 1, addDays(D, 83)]); assert.ok(th.res > 0);
  assert.equal(core.one('SELECT COUNT(*) n FROM gmsgs').n, 1); const msg = core.one('SELECT text, att FROM gmsgs'); assert.match(msg.text, /My card is •••• 1111 expiry 12\/30/); assert.ok(!msg.text.includes('4111')); assert.deepEqual(JSON.parse(msg.att), ['https://staging.channex.io/attachments/p.jpg']);
  for (const c of [ownerA, gmA, deskA]) assert.equal((await st(c)).gm.unread, 1); assert.equal((await st(hkA)).gm, null, 'housekeeping sees no messages at all'); assert.equal((await op('gmList', {}, hkA)).status, 403); assert.equal((await op('gmOpen', { id: th.id }, hkA)).status, 403);
  assert.equal((await st(deskA)).gm.byRes[th.res].thread, th.id); assert.ok(notes(core, 'bookings').some(x => /^Feed3, Tess \(Booking\.com\): Is parking free/.test(x)), 'it rings the bell'); assert.ok(!notes(core, 'bookings').join().includes('4111'));
  const o = await okOp('gmOpen', { id: th.id }, deskA); assert.equal(o.thread.unread, 0); assert.equal(o.msgs.length, 1); assert.equal(o.msgs[0].dir, 'in'); assert.equal((await st(ownerA)).gm.unread, 0); assert.ok(o.thread.conf);
  assert.equal(GM.maskCardText('order 1234 5678 9012 3456 and 4242-4242-4242-4242 ok 12345'), 'order 1234 5678 9012 3456 and •••• 4242 ok 12345', 'only numbers that pass the card check');
});

await t('a reply: shows sending, then sent; a failure shows the error and can be sent again; a card number in a reply is refused; nothing leaves for hotel B', async () => {
  const th = (await okOp('gmList', {}, deskA)).threads[0]; mock.reset();
  const r = await okOp('gmReply', { id: th.id, text: 'Yes, parking is free. See you soon!' }, deskA); assert.equal(r.gm.state, 'sent'); assert.deepEqual(mock.sent, [{ thread: 'th-1', text: 'Yes, parking is free. See you soon!' }]);
  mock.sendFail = true; const f = await okOp('gmReply', { id: th.id, text: 'Second try' }, deskA); assert.equal(f.gm.state, 'error'); assert.match(f.gm.error, /Not supported by this site/); let o = await okOp('gmOpen', { id: th.id }, deskA); assert.deepEqual(o.msgs.map(m => [m.dir, m.state]), [['in', 'ok'], ['out', 'sent'], ['out', 'error']]);
  mock.sendFail = false; const again = await okOp('gmReply', { id: th.id, msgId: f.gm.id }, deskA); assert.equal(again.gm.state, 'sent'); assert.equal(mock.sent.length, 2); assert.equal((await okOp('gmOpen', { id: th.id }, deskA)).msgs.length, 3, 'the retry reuses the same line');
  assert.equal((await op('gmReply', { id: th.id, text: 'My card 4111 1111 1111 1111' }, deskA)).status, 400); assert.equal((await op('gmReply', { id: th.id, text: '  ' }, deskA)).status, 400); assert.equal((await op('gmReply', { id: th.id, text: 'x' }, hkA)).status, 403); assert.equal((await op('gmReply', { id: th.id, text: 'x' }, ownerB)).status, 400);
});

await t('a catch-up read adds messages the webhook missed (and a message written by the hotel in Channex is not "unread")', async () => {
  const th = mock.addThread({ id: 'th-2', booking: null, provider: 'AirBNB', title: 'Pat Inquirer' }); mock.msgs.set('th-2', [{ id: 'mx-1', type: 'message', attributes: { message: 'Hello, is the room free in May?', sender: 'guest', inserted_at: new Date().toISOString(), attachments: [] } }, { id: 'mx-2', type: 'message', attributes: { message: 'Yes it is', sender: 'property', inserted_at: new Date().toISOString(), attachments: [] } }]); assert.ok(th);
  await site.cron(); const l = await okOp('gmList', {}, ownerA); const t2 = l.threads.find(x => x.guest === 'Pat Inquirer'); assert.ok(t2); assert.equal(t2.provider, 'Airbnb'); assert.equal(t2.unread, 1); assert.equal((await okOp('gmOpen', { id: t2.id }, ownerA)).msgs.length, 2);
  await site.cron(); assert.equal(core.one('SELECT COUNT(*) n FROM gmsgs WHERE thread=?', t2.id).n, 2, 'read again, nothing doubled');
});

await t('messages are in the backup, kept (not purged at 60 days), removed after 2 years or with their reservation; the hotel restored from a backup starts with Channex OFF', async () => {
  const data = BK.readAll(core); assert.ok(data.tables.gthreads.length >= 2 && data.tables.gmsgs.length >= 4); assert.ok(BK.TABLES.includes('gthreads') && BK.TABLES.includes('gmsgs')); assert.ok(!JSON.stringify(data).includes('4111 1111'));
  core.clock = () => Date.now() + 120 * 864e5; await okOp('gmList', {}, ownerA); GM.purge(core); assert.ok(core.one('SELECT COUNT(*) n FROM gthreads').n >= 2, 'not removed after 60 days'); core.clock = () => Date.now();
  const old = core.one('SELECT id FROM gthreads WHERE guest=?', 'Pat Inquirer').id; core.sql.exec('UPDATE gthreads SET last_at=? WHERE id=?', Date.now() - 800 * 864e5, old); GM.purge(core); assert.equal(core.one('SELECT COUNT(*) n FROM gthreads WHERE id=?', old).n, 0); assert.equal(core.one('SELECT COUNT(*) n FROM gmsgs WHERE thread=?', old).n, 0);
  assert.ok(data.tables.kv.some(k => k.k === 'channex') && !JSON.stringify(data.tables.kv).includes(KEY));
});

await t('master turns messages and Channex off again: nothing more is sent, new messages are not kept, the directory says off', async () => {
  await mokOp(A, 'chxSwitch', { msgOn: false }); const before = core.one('SELECT COUNT(*) n FROM gmsgs').n; await hook({ event: 'message', payload: { id: 'msg-9', message: 'hello', sender: 'guest', property_id: PA, booking_id: 'bk-f3', message_thread_id: 'th-1' } }); assert.equal(core.one('SELECT COUNT(*) n FROM gmsgs').n, before); assert.equal((await okOp('gmList', {}, deskA)).on, false);
  await mokOp(A, 'chxSwitch', { on: false }); assert.deepEqual(await site.chxIo().route(PA), { hotel: A, on: false }); assert.equal(CX.cxGet(core).msgOn, false); mock.reset(); await okOp('resSave', { last: 'Off', arrive: addDays(D, 7), depart: addDays(D, 8), type: 'NK' }, ownerA); await site.cron(); assert.equal(mock.calls.length, 0);
  await mokOp(A, 'chxSwitch', { on: true }); assert.equal(CX.cxGet(core).propertyId, PA, 'switching on again finds the same property'); assert.equal(mock.props.size, 2); assert.equal(mock.hooks.length, 1);
});

await t('the key and the webhook secret are never in /state, the logs, the bell, any hotel table, the directory or an error text', async () => {
  mock.failNext = { test: x => /POST \/availability/.test(x), status: 400, title: 'Bad key ' + KEY + ' given', details: ['key ' + KEY] }; await okOp('resSave', { last: 'Err', arrive: addDays(D, 9), depart: addDays(D, 10), type: 'NK' }, ownerA); await site.cron();
  const k = CX.cxGet(core); assert.ok(k.lastError && !k.lastError.includes(KEY) && /\*\*\*/.test(k.lastError), k.lastError); assert.ok(core.rows("SELECT msg FROM chlog WHERE ok=0 AND channel='channex'").length >= 1);
  const everything = allText() + JSON.stringify(await Promise.all([ownerA, gmA, deskA, hkA, ownerB, master].map(async c => (await call('GET', '/state', null, { cookie: c })).json))) + JSON.stringify((await mokOp(A, 'chxStatus', {})).channex);
  for (const [name, v] of [['API key', KEY], ['webhook secret', SECRET]]) assert.ok(!everything.includes(v), name + ' leaked');
  assert.equal(mock.calls.filter(c => c.body && JSON.stringify(c.body).includes(KEY)).length, 0); await site.cron(); assert.equal(CX.cxGet(core).lastError, '', 'the next send worked');
});

await t('after the night audit the whole 500 days are sent again once; the master\'s Full sync does it on demand', async () => {
  freshMinute(); mock.reset(); await mokOp(A, 'chxFull', {}); assert.equal(mock.reqs('/availability').length, 1); const days = mock.reqs('/availability')[0].body.values.filter(v => v.room_type_id === RT.NK); assert.ok(days.length >= 1); assert.equal(days[days.length - 1].date_to, addDays(CX.cxGet(core).lastFull ? core.cfg().bdate : D, 499));
  const k = CX.cxGet(core); k.lastFull = 'yesterday'; CX.cxPut(core, k); mock.reset(); await site.cron(); assert.equal(mock.reqs('/availability').length, 1, 'the business date changed: one full send'); assert.equal(CX.cxGet(core).lastFull, core.cfg().bdate); mock.reset(); await site.cron(); assert.equal(mock.calls.length, 0, 'and only once');
});

await t('moving to the real Channex server (CHANNEX_BASE changed): the old ids are dropped, the hotel is set up again there and sent in full, once', async () => {
  freshMinute(); const old = CX.cxGet(core).propertyId; assert.ok(old); mock.reset();
  site.chx.env.CHANNEX_BASE = 'https://app.channex.io/api/v1'; await site.cron();
  const k = CX.cxGet(core); assert.notEqual(k.propertyId, old, 'a new property on the real server'); assert.equal(k.base, 'https://app.channex.io/api/v1');
  assert.equal(mock.calls.filter(x => x.method === 'POST' && x.path === '/properties').length, 1); assert.ok(mock.calls.some(x => x.method === 'POST' && x.path === '/room_types')); assert.ok(mock.calls.some(x => x.method === 'POST' && x.path === '/rate_plans'));
  const av = mock.reqs('/availability'); assert.equal(av.length, 1, 'one full send'); assert.ok(av[0].body.values.every(v => v.property_id === k.propertyId && v.date_from && v.date_to));
  assert.equal((await mokOp(A, 'chxStatus', {})).channex.staging, false);
  mock.reset(); await site.cron(); assert.equal(mock.calls.filter(x => x.path === '/properties' || x.path.startsWith('/availability')).length, 0, 'nothing again on the next timer');
  // the same move noticed by the master's Sync now button (not the timer) also sends everything once
  site.chx.env.CHANNEX_BASE = ''; mock.reset(); freshMinute(); await mokOp(A, 'chxSync', {});
  assert.equal(mock.calls.filter(x => x.method === 'POST' && x.path === '/properties').length, 1); assert.equal(mock.reqs('/availability').length, 1, 'Sync now after a move: one full send');
});

export const count = n; console.log('\nchannex: ' + n + ' passed');
