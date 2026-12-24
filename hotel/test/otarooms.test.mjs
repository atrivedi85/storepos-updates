// Hotel Desk: the OTA page and who may rent a room (owner, Dec 24 2026). "OTA" / online = the booking sites AND the hotel's own booking website.
// Runs by itself: node --no-warnings hotel/test/otarooms.test.mjs "$PWD"   and at the end of api.test.mjs. Made-up data only.
import assert from 'node:assert/strict'; import path from 'node:path'; import { makeSite } from './site.mjs'; import { makeMock } from './channex-mock.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo), { addDays } = site;
const SRC = f => import(path.join(repo, 'cloud/src', f));
const { HotelCore } = await SRC('hotel-core.js'), ARI = await SRC('hotel-ari.js'), CXO = await SRC('hotel-ota-channex.js');
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

/* ---------- the counting itself, on made-up nights (no database) ---------- */
let seed = 12345; const rnd = k => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * k); }, pick = l => l[rnd(l.length)];
const day = i => addDays('2031-03-01', i), core0 = Object.create(HotelCore.prototype);
function madeUp(sells) {
  const size = 1 + rnd(7), rooms = Array.from({ length: size }, (_, i) => ({ no: String(100 + i), type: 'K', ...(sells ? sells() : {}) }));
  const c = { bdate: day(0), types: [{ code: 'K' }], rooms, typeInfo: rnd(4) ? {} : { K: { overbook: rnd(3) } }, rules: { stay: { overbookPct: rnd(5) ? 0 : 20 } }, selling: {} };
  const act = [], some = () => { const a = rnd(3); return { arrive: day(a), depart: day(a + 1 + rnd(3)) }; };
  for (let i = 0, k = rnd(size + 3); i < k; i++) act.push({ id: i + 1, type: 'K', ...some(), status: pick(['reserved', 'inhouse']), room: rnd(2) ? pick(rooms).no : '', ...(rnd(2) ? { channel: 'web' } : {}), ...(rnd(12) ? {} : { dayUse: true }) });
  const blks = [], holds = [], grps = [];
  if (!rnd(3)) blks.push({ id: 1, room: pick(rooms).no, start: day(rnd(3)), end: day(2 + rnd(3)) });
  if (!rnd(3)) { const s = some(); holds.push({ id: 1, type: 'K', room: rnd(2) ? pick(rooms).no : '', start: s.arrive, end: s.depart }); }
  if (!rnd(4)) grps.push({ id: 1, status: 'open', ...some(), blocks: { K: 1 + rnd(3) }, cutoff: '' });
  return { c, cx: { act, blks, holds, grps, ari: new Map(), allot: new Map() } };
}
const todays = (c, cx, d) => core0.nightAvail(c, 'K', d, cx.act, cx.blks, cx.grps, cx.holds, 0, 0);

await t('6,000 made-up hotels with every room Both: the online number is exactly the number from before', async () => {
  let checked = 0;
  for (let h = 0; h < 6000; h++) {
    const { c, cx } = madeUp(() => (rnd(2) ? { sell: 'both' } : {}));
    for (let i = 0; i < 5; i++) { const d = day(i), old = todays(c, cx, d); assert.equal(ARI.onlineAvail(core0, c, cx, 'K', d), old, 'hotel ' + h + ' night ' + i); checked++; }
  }
  assert.equal(checked, 30000);
});

await t('6,000 made-up nights with mixed rooms: the same answer as trying every way of putting the guests in rooms', async () => {
  let mixed = 0, bit = 0;
  for (let h = 0; h < 6000; h++) {
    const { c, cx } = madeUp(() => ({ sell: pick(['ota', 'walkin', 'both']) })); if (!ARI.mixedType(c, 'K')) continue; mixed++;
    const d = day(rnd(4)), x = ARI.roomsOn(core0, c, cx, 'K', d, 0), allow = (((c.typeInfo.K) || {}).overbook || 0) + Math.ceil(x.rooms.length * (c.rules.stay.overbookPct || 0) / 100);
    // every way of seating the waiting guests (desk and online) in the empty rooms: most seated first, then fewest in the other side's rooms, then most left for online
    let best = null;
    const go = (i, desk, online, wrong, spill, open) => {
      if (i === x.empty.length) { const key = [x.desk - desk + x.online - online, -wrong, open - spill]; if (!best || key[0] > best[0] || (key[0] === best[0] && (key[1] > best[1] || (key[1] === best[1] && key[2] > best[2])))) best = key; return; }
      const s = ARI.sellOf(x.empty[i]);
      go(i + 1, desk, online, wrong, spill, open + (s === 'walkin' ? 0 : 1));
      if (desk) go(i + 1, desk - 1, online, wrong + (s === 'ota' ? 1 : 0), spill, open);
      if (online) go(i + 1, desk, online - 1, wrong + (s === 'walkin' ? 1 : 0), spill + (s === 'walkin' ? 1 : 0), open);   // an online guest in a walk-in room is one more than the online side had room for
    };
    go(0, x.desk, x.online, 0, 0, 0);
    const old = todays(c, cx, d), got = ARI.onlineAvail(core0, c, cx, 'K', d), sellable = x.rooms.some(r => ARI.sellOf(r) !== 'walkin');
    if (best[0] === x.desk + x.online) assert.equal(got, sellable ? Math.max(0, Math.min(old, best[2] + allow)) : 0, 'hotel ' + h);
    else assert.ok(got >= 0 && got <= Math.max(0, allow), 'more guests than rooms: only an overbooking allowance can be left, hotel ' + h);
    assert.ok(got >= 0 && got <= Math.max(0, old), 'never negative, never more than before'); if (got < old) bit++;
  }
  assert.ok(mixed > 3000 && bit > 500, mixed + ' / ' + bit);
});

/* ---------- a whole hotel: 105 is OTA only, 106 is Walk-in only ---------- */
const call = async (method, p, body, c) => { const [pp, qs] = p.split('?'); return site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: c || '', owner: p === '/master/setup' }); };
const ck = r => { const m = /hd_s=([a-f0-9]+)/.exec(r.cookie || ''); return m ? m[0] : ''; };
const tok = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
const op = (c, name, a) => call('POST', '/op', { op: name, a }, c);
const okOp = async (c, name, a) => { const r = await op(c, name, a); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 400)); return r.json; };
const get = async (c, p) => { const r = await call('GET', p, null, c); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json).slice(0, 300)); return r.json; };
await call('POST', '/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }); const m = ck(await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }));
await call('POST', '/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, m);
const h = await call('POST', '/master/hotelSave', { name: 'Sample Inn', ownerName: 'Sam Owner', ownerEmail: 'sam@example.com' }, m), o = ck(await call('POST', '/auth/reset', { token: tok(h.json.link), password: 'sampassword1' })), HID = h.json.id;
const login = async (email, name, role) => { const x = await call('POST', '/account/userSave', { email, name, role }, o); return ck(await call('POST', '/auth/reset', { token: tok(x.json.link), password: 'password-' + role + '1' })); };
const desk = await login('desk@example.com', 'Dee', 'desk'), maid = await login('maid@example.com', 'Mia', 'hk'), gm = await login('gm@example.com', 'Gina', 'manager');
await okOp(o, 'configSave', { config: { types: [{ code: 'K', name: 'King', rate: 6000 }, { code: 'Q', name: 'Two Queens', rate: 7000 }], rooms: [['105', 'K'], ['106', 'K'], ['107', 'Q'], ['108', 'Q'], ['109', 'Q']].map(([no, type]) => ({ no, type, floor: '1' })) } });
await okOp(o, 'sellSave', { online: { enabled: true, mode: 'instant' } });
const core = site.coreOf(HID), D = (await get(o, '/state')).config.bdate, slug = (await get(o, '/auth/whoami')).hotel.slug;
const res = id => core.getRes(id);
const web = async (type, a, b) => { const r = await site.pub('/hotel/book/' + slug + '/api/search?arrive=' + a + '&depart=' + b + '&rooms=1&adults=1', { ip: '7.0.' + (n % 200) + '.' + rnd(200) }); assert.equal(r.status, 200, JSON.stringify(r.json)); const x = r.json.results.find(y => y.type === type); return x ? x.available : false; };
const grid = async (type, d, list) => (await get(o, '/ari?from=' + d + '&days=1&list=' + (list || 'web'))).types.find(x => x.code === type).rows[0];
const online = async (type, i) => (await grid(type, addDays(D, i))).online, atDesk = async (type, i) => (await grid(type, addDays(D, i))).avail;
const book = async (c, over) => okOp(c, 'resSave', { last: 'Guest' + rnd(1e6), arrive: D, depart: addDays(D, 1), type: 'K', ...over });
const cancel = id => okOp(o, 'cancel', { id });
await okOp(o, 'roomSell', { nos: ['105'], sell: 'ota' }); await okOp(o, 'roomSell', { nos: ['106'], sell: 'walkin' });

await t('the owner\'s example: 105 is online only and taken, 106 is empty but walk-in only: online shows sold out, the desk still has one', async () => {
  assert.deepEqual([await online('K', 0), await atDesk('K', 0)], [1, 2], 'before: one online, two at the desk');
  const r = await book(o, { room: '105', source: 'Booking.com', last: 'Online' });
  assert.equal(await online('K', 0), 0); assert.equal(await atDesk('K', 0), 1); assert.equal(await web('K', D, addDays(D, 1)), false, 'the booking website shows sold out');
  const p = await get(o, '/ota'), k = p.types.find(x => x.code === 'K'); assert.deepEqual([k.online, k.desk], [0, 1]);
  assert.deepEqual(p.rooms.filter(x => x.type === 'K').map(x => [x.no, x.sell, x.tonight, x.shown]), [['105', 'ota', 'Taken', 'No, taken'], ['106', 'walkin', 'Empty', 'No, walk-in only']]);
  await cancel(r.id); assert.equal(await online('K', 0), 1);
});

await t('unassigned bookings: a walk-in booking takes the walk-in room first, an online one the OTA room first', async () => {
  const a = await book(o, { source: 'Phone' }); assert.deepEqual([await online('K', 0), await atDesk('K', 0)], [1, 1]);
  const b = await book(o, { source: 'Expedia' }); assert.deepEqual([await online('K', 0), await atDesk('K', 0)], [0, 0]);
  await cancel(a.id); assert.equal(await online('K', 0), 0); await cancel(b.id); assert.equal(await online('K', 0), 1);
  const c = await book(o, { source: 'Phone' }), e = await book(o, { source: 'Phone' }); assert.equal(await online('K', 0), 0, 'the second walk-in booking needs the OTA room'); await cancel(c.id); await cancel(e.id);
});

await t('every night of a stay must fit; moves, longer stays, check-outs, out of order and calendar holds change the number', async () => {
  const a = await book(o, { room: '105', arrive: addDays(D, 2), depart: addDays(D, 3), source: 'Expedia' });
  assert.equal(await web('K', addDays(D, 1), addDays(D, 4)), false, 'one full night in the middle is enough'); assert.ok(await web('K', addDays(D, 3), addDays(D, 4)));
  await okOp(o, 'resSave', { id: a.id, room: '106', otaOk: true }); assert.equal(await online('K', 2), 1, 'moved to the walk-in room: the OTA room is free again');
  await okOp(o, 'resSave', { id: a.id, room: '105' }); assert.equal(await online('K', 2), 0); await okOp(o, 'resSave', { id: a.id, depart: addDays(D, 5) }); assert.equal(await online('K', 4), 0);
  await cancel(a.id);
  const b = await okOp(o, 'blockAdd', { room: '105', start: addDays(D, 6), end: addDays(D, 6), reason: 'paint' }); assert.equal(await online('K', 6), 0); assert.equal(await atDesk('K', 6), 1); await okOp(o, 'blockRemove', { id: core.blocks().find(x => x.room === '105').id }); assert.equal(await online('K', 6), 1, JSON.stringify(b));
  core.sql.exec('INSERT INTO holds(feed,uid,type,room,start,end,summary) VALUES(1,?,?,?,?,?,?)', 'u1', 'K', '', addDays(D, 7), addDays(D, 8), 'x'); assert.equal(await online('K', 7), 0, 'a calendar hold for the type takes the OTA room'); core.sql.exec('DELETE FROM holds');
  const w = await okOp(o, 'walkIn', { last: 'Stay', type: 'K', room: '105', arrive: D, depart: addDays(D, 2), otaOk: true }); assert.equal(await online('K', 0), 0); await okOp(o, 'checkOut', { id: w.id, force: true }); assert.equal(await online('K', 0), 1);
});

await t('day use takes no night; a type without online rooms is never sold online, also with an overbooking allowance', async () => {
  const a = await book(o, { room: '105', arrive: D, depart: D, dayUse: true, otaOk: true }); assert.equal(await online('K', 0), 1); await cancel(a.id);
  await okOp(o, 'roomSell', { nos: ['105'], sell: 'walkin' }); const c = core.cfg(); c.typeInfo = { ...(c.typeInfo || {}), K: { overbook: 2 } }; core.setKv('config', c);
  assert.equal(await online('K', 0), 0); assert.equal(await web('K', D, addDays(D, 1)), false); assert.equal(await atDesk('K', 0), 4);
  await okOp(o, 'roomSell', { nos: ['105'], sell: 'ota' }); assert.equal(await online('K', 0), 3, 'one OTA room and the allowance of two');
  c.typeInfo.K.overbook = 0; const c2 = core.cfg(); c2.typeInfo = c.typeInfo; core.setKv('config', c2);
});

await t('group rooms count like front desk guests', async () => {
  const g = await okOp(o, 'groupSave', { name: 'Team', arrive: addDays(D, 10), depart: addDays(D, 11), blocks: { K: 1 } }); assert.deepEqual([await online('K', 10), await atDesk('K', 10)], [1, 1]);
  await okOp(o, 'groupSave', { id: g.id, name: 'Team', arrive: addDays(D, 10), depart: addDays(D, 11), blocks: { K: 2 } }); assert.equal(await online('K', 10), 0);
});

await t('the front desk is asked before a walk-in goes into an OTA-only room, with the other room offered; "anyway" always works', async () => {
  const a = { last: 'Walker', type: 'K', room: '105', arrive: D, depart: addDays(D, 1), dirtyOk: true };
  for (const [name, body] of [['walkIn', a], ['resSave', a]]) {
    const r = await op(desk, name, body); assert.equal(r.status, 422, name + ' ' + JSON.stringify(r.json)); const w = r.json.otaRoom; assert.deepEqual([w.room, w.other, w.title], ['105', '106', 'Room 105 is for the OTAs only']); assert.match(w.why, /OTAs will show one less King tonight/);
  }
  assert.equal(core.activeRes().filter(x => x.last === 'Walker').length, 0, 'nothing was made');
  const r = await okOp(desk, 'walkIn', { ...a, otaOk: true }); assert.equal(res(r.id).status, 'inhouse'); await okOp(desk, 'resSave', { id: r.id, adults: 2 }); await okOp(o, 'checkOut', { id: r.id, force: true });
  // a booking with no room yet: asked when the room is given at check-in
  const b = await book(desk, { last: 'Later' }); const q = await op(desk, 'checkIn', { id: b.id, room: '105', dirtyOk: true }); assert.equal(q.status, 422); assert.equal(res(b.id).room || '', '');
  const x = await okOp(desk, 'checkIn', { id: b.id, room: '106', dirtyOk: true }); assert.equal(x.room, '106'); await okOp(o, 'checkOut', { id: b.id, force: true });
  // no warning for an online guest, in either kind of room
  for (const room of ['105', '106']) { const e = await okOp(desk, 'resSave', { last: 'Web', type: 'K', room, arrive: addDays(D, 20), depart: addDays(D, 21), source: 'Expedia' }); await cancel(e.id); }
  // a later change of the dates asks again
  const f = await okOp(desk, 'resSave', { last: 'Long', type: 'K', room: '105', arrive: addDays(D, 20), depart: addDays(D, 21), otaOk: true }); assert.equal((await op(desk, 'resSave', { id: f.id, depart: addDays(D, 23) })).status, 422); await cancel(f.id);
});

await t('automatic picks use allowed rooms first', async () => {
  const a = await book(o, { arrive: D, depart: addDays(D, 1), source: 'Phone', last: 'DeskPick' }), b = await book(o, { arrive: D, depart: addDays(D, 1), source: 'Expedia', last: 'WebPick' });
  const plan = (await okOp(o, 'optimize', {})).plan, roomOf = id => (plan.find(x => x.id === id) || {}).room; assert.deepEqual([roomOf(a.id), roomOf(b.id)], ['106', '105'], JSON.stringify(plan)); await cancel(a.id); await cancel(b.id);
});

await t('OTA price: percent or dollars, for all or one, or typed for a night; the front desk price never changes', async () => {
  const d = addDays(D, 30), deskPrice = async () => JSON.stringify((await get(desk, '/quote?type=K&arrive=' + d + '&depart=' + addDays(d, 1))));
  const before = await deskPrice(), walk = (await grid('K', d)).walk; assert.equal(walk, 6000);
  await okOp(o, 'otaPrice', { list: 'all', kind: 'pct', value: 15 }); assert.equal((await grid('K', d)).otaRate, 6900);
  await okOp(o, 'otaPrice', { list: 'web', kind: 'amt', value: 500 }); assert.equal((await grid('K', d)).otaRate, 6500); assert.equal((await grid('K', d, 'booking')).otaRate, 6900, 'the others keep the percent');
  await okOp(o, 'ariBulk', { from: d, to: d, types: ['K'], plan: '@ota', set: { rate: { mode: 'set', value: 7900 } } });
  assert.deepEqual([(await grid('K', d)).otaRate, (await grid('K', d)).otaTyped, (await grid('K', d)).walk, (await grid('K', d)).rate], [7900, true, 6000, 6000]);
  const q = await site.pub('/hotel/book/' + slug + '/api/search?arrive=' + d + '&depart=' + addDays(d, 1) + '&rooms=1&adults=1', { ip: '7.9.9.9' }); assert.ok(JSON.stringify(q.json.results.find(y => y.type === 'K')).includes('7900'), 'the website sells at the OTA price');
  assert.equal(await deskPrice(), before, 'the desk is quoted the same as before');
  await okOp(o, 'ariBulk', { from: d, to: d, types: ['K'], plan: '@ota', set: { rate: { mode: 'clear' } } }); assert.equal((await grid('K', d)).otaRate, 6500);
  assert.equal((await op(o, 'otaPrice', { list: 'all', kind: 'pct', value: 500 })).status, 400); await okOp(o, 'otaPrice', { list: 'all', kind: 'pct', value: 0 });
  assert.equal((await grid('K', d)).otaRate, 6000);
});

await t('who may: the desk and housekeeping cannot open the OTA page or change it; a manager can; the history says it in words', async () => {
  for (const c of [desk, maid]) {
    assert.equal((await call('GET', '/ota', null, c)).status, 403);
    for (const [name, a] of [['roomSell', { nos: ['107'], sell: 'ota' }], ['otaStop', { on: true }], ['otaPrice', { list: 'all', kind: 'pct', value: 5 }]]) assert.equal((await op(c, name, a)).status, 403, name);
  }
  await okOp(gm, 'roomSell', { nos: ['107'], sell: 'walkin' }); await okOp(gm, 'roomSell', { nos: ['107'], sell: 'both' });
  const log = JSON.stringify(core.rows('SELECT * FROM setlog')); assert.match(log, /Room 107: who can rent it/); assert.match(log, /Walk-in only/);
});

/* ---------- Channex and calendar links ---------- */
const KEY = 'chx_test_key_123', mock = makeMock(KEY); mock.minDate = D; site.chx.env = { CHANNEX_API_KEY: KEY, CHANNEX_WEBHOOK_SECRET: 's', CHANNEX_BASE: '' }; CXO.configure(site.chx.env); site.chx.fetch = mock.fetch;
await call('POST', '/master/open', { id: HID }, m); await okOp(m, 'chxSwitch', { on: true });
const RT = {}; for (const row of (await okOp(m, 'chxStatus', {})).channex.rows) RT[row.type] = row.roomTypeId;
const sent = async (type, i) => { core.setKv('chxrl', { t: [] }); mock.times.clear(); await site.cron(); return mock.avail.get(RT[type] + '|' + addDays(D, i)); };

await t('Channex gets the online number, and hears about a room move, a room setting and a block', async () => {
  assert.equal(await sent('K', 0), 1); assert.equal(await sent('Q', 0), 3);
  const a = await book(o, { room: '105', source: 'Expedia' }); assert.equal(await sent('K', 0), 0);
  await okOp(o, 'resSave', { id: a.id, room: '106', otaOk: true }); assert.equal(await sent('K', 0), 1, 'only the room changed, and Channex heard it');
  await okOp(o, 'roomSell', { nos: ['105'], sell: 'walkin' }); assert.equal(await sent('K', 0), 0);
  await okOp(o, 'roomSell', { nos: ['105'], sell: 'ota' }); assert.equal(await sent('K', 0), 1); await cancel(a.id);
  await okOp(o, 'blockAdd', { room: '105', start: addDays(D, 40), end: addDays(D, 40), reason: 'x' }); assert.equal(await sent('K', 40), 0);
});

await t('"Stop all OTA sales today" stops tonight only, for Channex and the booking website, keeps the typed rules, and ends by itself', async () => {
  await okOp(o, 'ariBulk', { from: addDays(D, 1), to: addDays(D, 1), types: ['Q'], set: { minstay: 2 } });
  await okOp(o, 'otaStop', { on: true });
  assert.deepEqual([await online('Q', 0), await atDesk('Q', 0), await online('Q', 1)], [0, 3, 3]); assert.equal(await web('Q', D, addDays(D, 1)), false); assert.equal(await sent('Q', 0), 0); assert.equal(await sent('Q', 1), 3);
  assert.equal((await grid('Q', D)).stop, false, 'no rule was written over'); assert.equal((await grid('Q', addDays(D, 1))).minstay, 2);
  assert.ok((await get(o, '/ota')).stop);
  await okOp(o, 'otaStop', { on: false }); assert.equal(await online('Q', 0), 3); assert.equal(await sent('Q', 0), 3);
  await okOp(o, 'otaStop', { on: true }); const c = core.cfg(), was = c.bdate; c.bdate = addDays(was, 1); core.setKv('config', c);
  assert.equal((await get(o, '/ota')).stop, null, 'the next business date: selling again'); assert.equal(await online('Q', 1), 3);
  const c2 = core.cfg(); c2.bdate = was; delete c2.otaStop; core.setKv('config', c2);
});

await t('calendar links: a walk-in only room is never free on the other site, and a type with no OTA room left is closed', async () => {
  const links = (await get(o, '/feeds?rooms=1')).links, url = (kind, key) => '/hotel/ical/' + HID + '/' + links.find(l => l.kind === kind && l.key === key).token + '.ics';
  const d8 = i => addDays(D, i).replace(/-/g, '');
  const walk = (await site.pub(url('room', '106'))).raw.body; assert.match(walk, new RegExp('DTSTART;VALUE=DATE:' + d8(0)));
  const a = await book(o, { room: '105', arrive: addDays(D, 50), depart: addDays(D, 51), source: 'Expedia' });
  assert.match((await site.pub(url('type', 'K'))).raw.body, new RegExp('DTSTART;VALUE=DATE:' + d8(50))); await cancel(a.id);
});

export const count = n; console.log(n + ' OTA room checks passed');
