// Hotel Desk: tests for the weekly price (Dec 2026): a room type's price per night for a long stay (cloud/src/hotel-core.js rateFor, hotel-ari.js).
// Runs by itself:  node --no-warnings hotel/test/weekly.test.mjs "$PWD"      and also at the end of api.test.mjs.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
let cookie = '';
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); return site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner, ip: opt.ip }); };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt);
const okOp = async (name, a, opt) => { const r = await op(name, a, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const get = async p => { const r = await call('GET', p); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let hotel, D, slug; const cfg = async () => (await call('GET', '/state')).json.config; const core = () => site.coreOf(hotel);
const quote = async (type, arrive, nights) => (await get('/quote?type=' + type + '&arrive=' + arrive + '&depart=' + addDays(arrive, nights))).quote;
const types = async (patch) => { const c = await cfg(); await okOp('configSave', { config: { types: c.types.map(x => ({ ...x, ...(patch[x.code] || {}) })) } }); };
const save = async a => core().getRes((await okOp('resSave', a)).id);
const rmLines = id => core().rows("SELECT bdate, amount FROM lines WHERE res=? AND code='RM' AND voided IS NOT 1 AND comment NOT LIKE 'Weekly rate not reached%' ORDER BY bdate", id);
const adjLines = id => core().rows("SELECT bdate, amount, comment FROM lines WHERE res=? AND code='RM' AND comment LIKE 'Weekly rate not reached%' ORDER BY id", id);
const taxOf = amt => [6.24, 3, 1].reduce((s, p) => s + Math.round(amt * p / 100), 0);
const IN = ['buffer', 'signed', 'inspect'];
const pubSearch = async (arrive, nights) => (await site.pub('/hotel/book/' + slug + '/api/search?arrive=' + arrive + '&depart=' + addDays(arrive, nights) + '&adults=2&rooms=1')).json;

await t('setup: a hotel; room types get a weekly price (35.71 King, 48.57 Queen) and the weekly stay length starts at 7', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); const master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' })).json && (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }));
  const mt = /hd_s=([a-f0-9]*)/.exec(master.cookie || ''); await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: 'hd_s=' + mt[1] });
  const r = await ok('/master/hotelSave', { name: 'Weekly Inn', ownerName: 'Wes Owner', ownerEmail: 'wes@weekly.com', template: 'ky55' }, { cookie: 'hd_s=' + mt[1] }); hotel = r.json.id;
  const rs = await ok('/auth/reset', { token: linkToken(r.json.link), password: 'wesowner12345' }, { keep: true }); cookie = /hd_s=([a-f0-9]*)/.exec(rs.cookie || '') ? 'hd_s=' + /hd_s=([a-f0-9]*)/.exec(rs.cookie)[1] : rs.token;
  D = (await cfg()).bdate; slug = (await call('GET', '/auth/whoami')).json.hotel.slug;
  await types({ NK: { rate: 6000, weekly: 3571 }, NQ: { rate: 6000, weekly: 4857 }, NQQ: { rate: 6000 } });
  assert.equal((await cfg()).weeklyAutoOn, false, 'auto-extend is OFF for a new hotel (owner, Dec 16)');
  await okOp('configSave', { config: { weeklyAuto: true } }); assert.equal((await cfg()).weeklyAutoOn, false, 'the old key does not switch it on');
  await okOp('configSave', { config: { weeklyAutoOn: true } });   // the tests below are about the automatic week; the off case is tested further down
  const c = await cfg(); assert.equal(c.weeklyNights, 7); assert.deepEqual(c.types.filter(x => ['NK', 'NQ', 'NQQ'].includes(x.code)).map(x => [x.code, x.rate, x.weekly || 0]), [['NK', 6000, 3571], ['NQ', 6000, 4857], ['NQQ', 6000, 0]]);
});
await t('a configSave that leaves "weekly" out keeps it; an empty weekly clears it; bad stay lengths are refused', async () => {
  let c = await cfg(); await okOp('configSave', { config: { types: c.types.map(x => ({ code: x.code, name: x.name, rate: x.rate })) } }); assert.equal((await cfg()).types.find(x => x.code === 'NK').weekly, 3571);
  await types({ SNK: { weekly: 5000 } }); await types({ SNK: { weekly: '' } }); assert.equal((await cfg()).types.find(x => x.code === 'SNK').weekly, 0);
  for (const bad of [1, 0, 'x', 400]) assert.equal((await op('configSave', { config: { weeklyNights: bad } })).status, 400, 'weeklyNights ' + bad);
});
await t('quote: a 7-night stay uses the weekly price on every night; 6 nights use the normal price', async () => {
  const a = addDays(D, 20), q7 = await quote('NK', a, 7); assert.equal(q7.ok, true); assert.equal(q7.weekly, true); assert.deepEqual(q7.nights.map(x => x.rate), Array(7).fill(3571)); assert.equal(q7.room, 7 * 3571); assert.ok(q7.nights.every(x => x.weekly));
  const q6 = await quote('NK', a, 6); assert.equal(q6.weekly, false); assert.deepEqual(q6.nights.map(x => x.rate), Array(6).fill(6000)); assert.equal(q6.room, 36000);
  const q28 = await quote('NQ', a, 28); assert.equal(q28.weekly, true); assert.equal(q28.avgNight, 4857);
  const q10 = await quote('NK', a, 10); assert.deepEqual(q10.nights.map(x => x.rate), [...Array(7).fill(3571), ...Array(3).fill(6000)], 'only the completed week is weekly: 10 nights = 7 weekly + 3 daily'); assert.equal(q10.weekly, true); const q14 = await quote('NK', a, 14); assert.deepEqual(q14.nights.map(x => x.rate), Array(14).fill(3571)); assert.deepEqual((await quote('NK', a, 3)).nights.map(x => x.rate), Array(3).fill(6000)); assert.equal((await quote('NQQ', a, 7)).weekly, false, 'a type with no weekly price keeps the normal price');
});
await t('Rates by Date: a weekly price replaces the normal price of every night, even a night with its own rate line', async () => {
  const a = addDays(D, 40); await okOp('configSave', { config: { rateRules: [{ name: 'Event', from: addDays(a, 2), to: addDays(a, 3), days: [], type: 'NK', rate: 9000 }] } });
  assert.deepEqual((await quote('NK', a, 5)).nights.map(x => x.rate), [6000, 6000, 9000, 9000, 6000]); assert.deepEqual((await quote('NK', a, 7)).nights.map(x => x.rate), Array(7).fill(3571));
  await okOp('configSave', { config: { rateRules: [] } });
});
await t('reservation: 7 nights save with the weekly price on each night, 6 nights with the normal price; a new stay length re-prices', async () => {
  const a = addDays(D, 60), r7 = await save( { last: 'Week', first: 'Will', arrive: a, depart: addDays(a, 7), type: 'NK' }); assert.deepEqual(Object.values(r7.rates), Array(7).fill(3571)); assert.equal(r7.rate, 3571); assert.equal(r7.rateManual, false);
  const r6 = await save( { last: 'Six', first: 'Sam', arrive: a, depart: addDays(a, 6), type: 'NK' }); assert.deepEqual(Object.values(r6.rates), Array(6).fill(6000));
  { const s6 = await save( { last: 'Same', first: 'Day', arrive: a, depart: addDays(a, 1), type: 'NK' }); const ext = await save( { id: s6.id, depart: addDays(a, 7) });
    assert.deepEqual(Object.values(ext.rates), Array(7).fill(3571), 'made longer on the SAME day it was made (owner, Dec 20): priced for the new length, the weekly price'); assert.equal(ext.wk, true); }
  { const o = core().getRes(r6.id); o.madeOn = addDays(D, -3); core().putRes(o); }   // a stay made on an earlier day
  const keep = await save( { id: r6.id, depart: addDays(a, 7) }); assert.deepEqual(Object.values(keep.rates), Array(7).fill(6000), 'one more night: the stay KEEPS its rate (owner, Dec 8: a manager decides on the weekly price)'); assert.equal(keep.wk, false);
  const up = await save( { id: r6.id, reprice: true }); assert.deepEqual(Object.values(up.rates), Array(7).fill(3571), 'the manager asks for the standard price: every night gets the weekly price');
  const down = await save( { id: r6.id, depart: addDays(a, 3) }); assert.deepEqual(Object.values(down.rates), Array(3).fill(6000), 'shorter again: normal price');
  const tp = await save( { id: r7.id, type: 'NQ' }); assert.deepEqual(Object.values(tp.rates), Array(7).fill(4857), 'changing the room type takes that type\'s weekly price');
});
await t('a rate typed on the reservation wins over the weekly price (the typed rate is for every night)', async () => {
  const a = addDays(D, 80), r = await save({ last: 'Typed', first: 'Tia', arrive: a, depart: addDays(a, 10), type: 'NK', rate: 4000 }); assert.equal(r.rateManual, true); assert.equal(r.rate, 4000); assert.equal(r.rates, null);
  const sheet = core().nightRate(r, addDays(a, 3)); assert.equal(sheet, 4000);
});
await t('night audit: a 7-night stay posts the weekly price for all 7 nights (folio total = 7 x 35.71 = 249.97); a stay with a typed rate posts the typed rate', async () => {
  const w = await okOp('resSave', { last: 'Folio', first: 'Fiona', arrive: D, depart: addDays(D, 7), type: 'NK', room: '102' }), ty = await okOp('resSave', { last: 'Custom', first: 'Cy', arrive: D, depart: addDays(D, 7), type: 'NK', room: '107', rate: 5500 });
  await okOp('checkIn', { id: w.id, dirtyOk: true, ok: ['buffer', 'signed', 'inspect'] }); await okOp('checkIn', { id: ty.id, dirtyOk: true, ok: ['buffer', 'signed', 'inspect'] });
  for (let i = 0; i < 7; i++) { const day = addDays(D, i); const au = await op('nightAudit', { date: day }); assert.equal(au.status, 200, JSON.stringify(au.json).slice(0, 300)); }
  assert.deepEqual(rmLines(w.id).map(x => x.amount), Array(7).fill(3571)); assert.equal(rmLines(w.id).reduce((s, x) => s + x.amount, 0), 24997);
  assert.deepEqual(rmLines(ty.id).map(x => x.amount), Array(7).fill(5500));
});
await t('check out after 4 of 7 weekly nights: the guest is asked first, then each charged night gets one extra line (normal minus weekly, with tax); the original lines stay', async () => {
  const a = (await cfg()).bdate, nk = (await cfg()).rooms.filter(x => x.type === 'NK' && !core().activeRes().some(y => y.room === x.no && y.status === 'inhouse')).map(x => x.no), r = await okOp('resSave', { last: 'Leaver', first: 'Lee', arrive: a, depart: addDays(a, 7), type: 'NK', room: '128' }); assert.equal(core().getRes(r.id).wk, true);
  await okOp('checkIn', { id: r.id, dirtyOk: true, ok: IN }); for (let i = 0; i < 4; i++) await okOp('nightAudit', { date: addDays(a, i) });
  const before = core().rows("SELECT id, amount, comment FROM lines WHERE res=? ORDER BY id", r.id); assert.deepEqual(rmLines(r.id).map(x => x.amount), Array(4).fill(3571));
  const ask = await op('checkOut', { id: r.id, force: true }); assert.equal(ask.status, 409); assert.equal(ask.json.need.key, 'weeklyEnd'); const diff = 6000 - 3571, total = 4 * (diff + taxOf(diff));
  assert.ok(ask.json.error.includes('4 nights are in an unfinished week: they are charged at the daily rate. $' + (total / 100).toFixed(2) + ' will be added.'), ask.json.error); assert.equal(adjLines(r.id).length, 0, 'asking changes nothing');
  const bal0 = core().balance(r.id); await okOp('checkOut', { id: r.id, force: true, ok: ['weeklyEnd'] });
  const adj = adjLines(r.id); assert.equal(adj.length, 4); assert.deepEqual(adj.map(x => x.amount), Array(4).fill(diff)); assert.equal(adj[0].comment, 'Weekly rate not reached: night of ' + a + ' at normal rate');
  assert.deepEqual(core().rows("SELECT id, amount, comment FROM lines WHERE res=? ORDER BY id", r.id).slice(0, before.length), before, 'the lines posted before are untouched'); assert.equal(core().balance(r.id), bal0 + total);
  assert.equal(core().balance(r.id), 4 * (3571 + taxOf(3571)) + total, 'balance = 4 weekly nights + tax + the extra lines + tax'); assert.equal(core().getRes(r.id).status, 'out');
});
await t('shorten an in-house weekly stay from 7 to 5 nights: asks first, posted nights go to the normal price, nights still to come are normal; asking twice does not double up', async () => {
  const bd = (await cfg()).bdate, a = bd; const r = await okOp('resSave', { last: 'Early', first: 'Eve', arrive: a, depart: addDays(a, 7), type: 'NQ', room: '210' });
  await okOp('checkIn', { id: r.id, dirtyOk: true, ok: IN }); await okOp('nightAudit', { date: a }); await okOp('nightAudit', { date: addDays(a, 1) });
  assert.deepEqual(rmLines(r.id).map(x => x.amount), [4857, 4857]);
  const ask = await op('resSave', { id: r.id, depart: addDays(a, 5), ok: ['rateChange'] }); assert.equal(ask.status, 409, JSON.stringify(ask.json).slice(0, 200)); assert.equal(ask.json.need.key, 'weeklyEnd'); const diff = 6000 - 4857; assert.ok(ask.json.error.includes('2 nights are in an unfinished week') && ask.json.error.includes('$' + ((2 * (diff + taxOf(diff))) / 100).toFixed(2) + ' will be added.'), ask.json.error);
  assert.equal(core().getRes(r.id).depart, addDays(a, 7), 'nothing saved while it asks'); assert.equal(adjLines(r.id).length, 0);
  const sh = await op('resSave', { id: r.id, depart: addDays(a, 5), ok: ['rateChange', 'earlyFee', 'weeklyEnd'] }); assert.equal(sh.status, 200, JSON.stringify(sh.json).slice(0, 300));
  const after = core().getRes(r.id), ds = Object.keys(after.rates).sort(); assert.equal(ds.length, 5); assert.deepEqual(ds.slice(2).map(d => after.rates[d]), [6000, 6000, 6000], 'nights still to come use the normal price');
  assert.deepEqual(rmLines(r.id).map(x => x.amount), [4857, 4857], 'the original lines stay'); assert.deepEqual(adjLines(r.id).map(x => x.amount), [diff, diff]);
  await okOp('checkOut', { id: r.id, force: true, ok: ['weeklyEnd'] }); assert.equal(adjLines(r.id).length, 2, 'check-out after the fix adds nothing more');
});
await t('no extra charge when the guest has a typed rate, or when the stay reaches the weekly length', async () => {
  const a = (await cfg()).bdate, r = await okOp('resSave', { last: 'Typed', first: 'Tom', arrive: a, depart: addDays(a, 7), type: 'NK', room: '131', rate: 5500 });
  await okOp('checkIn', { id: r.id, dirtyOk: true, ok: IN }); await okOp('nightAudit', { date: a }); await okOp('nightAudit', { date: addDays(a, 1) }); await okOp('checkOut', { id: r.id, force: true }); assert.equal(adjLines(r.id).length, 0); assert.deepEqual(rmLines(r.id).map(x => x.amount), [5500, 5500]);
  const b = (await cfg()).bdate, w = await okOp('resSave', { last: 'Whole', first: 'Wes', arrive: b, depart: addDays(b, 7), type: 'NK', room: '134' }); await okOp('checkIn', { id: w.id, dirtyOk: true, ok: IN }); for (let i = 0; i < 7; i++) await okOp('nightAudit', { date: addDays(b, i) });
  await okOp('checkOut', { id: w.id, force: true }); assert.equal(adjLines(w.id).length, 0); assert.equal(rmLines(w.id).reduce((x, l) => x + l.amount, 0), 24997);
  const g = (await cfg()).bdate, k = await okOp('resSave', { last: 'Ext', first: 'Ed', arrive: g, depart: addDays(g, 5), type: 'NK', room: '140' }); await okOp('checkIn', { id: k.id, dirtyOk: true, ok: IN }); await okOp('nightAudit', { date: g });
  await okOp('resSave', { id: k.id, depart: addDays(g, 8) }); assert.equal(adjLines(k.id).length, 0, 'making a stay longer never adds a charge'); assert.equal(core().getRes(k.id).wk, false, 'and keeps its rate until a manager changes it (owner, Dec 8)');
});
await t('the weekly stay length is a setting: with 5, a 5-night stay gets the weekly price and 4 nights do not', async () => {
  await okOp('configSave', { config: { weeklyNights: 5 } }); const a = addDays(D, 20); assert.equal((await quote('NK', a, 5)).weekly, true); assert.equal((await quote('NK', a, 4)).weekly, false); assert.equal((await quote('NK', a, 4)).nights[0].rate, 6000);
  const r = await save({ last: 'Five', first: 'Fay', arrive: addDays(D, 90), depart: addDays(D, 95), type: 'NK' }); assert.deepEqual(Object.values(r.rates), Array(5).fill(3571));
  await okOp('configSave', { config: { weeklyNights: 7 } }); assert.equal((await quote('NK', a, 5)).weekly, false); assert.deepEqual(Object.values(core().getRes(r.id).rates), Array(5).fill(3571), 'a reservation already saved keeps the price it was given (rate lock)');
});
await t('the longer-stay % is not taken off a weekly price, but still applies to a type with no weekly price', async () => {
  await okOp('sellSave', { los: [{ minNights: 7, pct: 10 }] }); const a = addDays(D, 20);
  const w = await quote('NK', a, 7); assert.deepEqual(w.nights.map(x => x.rate), Array(7).fill(3571)); assert.equal(w.los, 0); assert.equal(w.discount, 0);
  const p = await quote('NQQ', a, 7); assert.deepEqual(p.nights.map(x => x.rate), Array(7).fill(5400)); assert.equal(p.los, 10); const s6 = await quote('NQQ', a, 6); assert.equal(s6.los, 0);
  await okOp('sellSave', { los: [] });
});
await t('promo codes and rate-plan percent still work on top of the weekly price; a plan\'s lowest price still holds', async () => {
  await okOp('sellSave', { promos: [{ code: 'TENOFF', kind: 'pct', value: 10 }], plans: [{ id: 'BAR', name: 'Best Available Rate', adj: 0, minPrice: 0, maxPrice: 0 }, { id: 'NRF', name: 'Non-refundable', adj: -10, minPrice: 3300, maxPrice: 0, refundable: false, active: true }] });
  const a = addDays(D, 20), q = (await get('/quote?type=NK&arrive=' + a + '&depart=' + addDays(a, 7) + '&plan=NRF')).quote; assert.deepEqual(q.nights.map(x => x.rate), Array(7).fill(3571 * 0.9 > 3300 ? Math.round(3571 * 0.9) : 3300));
  assert.equal(q.weekly, true); await okOp('sellSave', { plans: [{ id: 'BAR', name: 'Best Available Rate', adj: 0, minPrice: 0, maxPrice: 0 }] });
});
await t('the booking page shows and charges the weekly price (7 nights) and the normal price (6 nights)', async () => {
  await okOp('sellSave', { online: { enabled: true } }); const a = addDays(D, 100);
  const s7 = await pubSearch(a, 7), o7 = s7.results.find(x => x.type === 'NK').options[0]; assert.equal(o7.weekly, true); assert.deepEqual(o7.nights.map(x => x.rate), Array(7).fill(3571)); assert.equal(o7.room, 7 * 3571);
  const s6 = await pubSearch(a, 6), o6 = s6.results.find(x => x.type === 'NK').options[0]; assert.equal(!!o6.weekly, false); assert.deepEqual(o6.nights.map(x => x.rate), Array(6).fill(6000));
});
// ---- Dec 2026: weekly billing in complete blocks, and the automatic extension at the night audit ----
for (const r of core().activeRes().filter(x => x.status === 'inhouse')) await okOp('checkOut', { id: r.id, force: true, ok: ['weeklyEnd'] });   // earlier tests left guests in house
const audits = async (from, n) => { let last; for (let i = 0; i < n; i++) last = (await okOp('nightAudit', { date: addDays(from, i) })).audit; return last; };
const stayIn = async (o) => { const a = (await cfg()).bdate, r = await okOp('resSave', { last: o.last, first: 'Wk', arrive: a, depart: addDays(a, o.nights), type: o.type || 'NK', room: o.room, ...(o.rate ? { rate: o.rate } : {}) }); await okOp('checkIn', { id: r.id, dirtyOk: true, ok: IN }); return { id: r.id, a }; };
await t('10 nights: the 7-night week stays weekly, the 3 nights after it go to the daily price; the stay was auto-extended at night 7 at the same price even though the room type\'s weekly price changed', async () => {
  const { id, a } = await stayIn({ last: 'Ten', nights: 7, room: '203' });
  await audits(a, 6); await types({ NK: { weekly: 4000 } }); const au = await okOp('nightAudit', { date: addDays(a, 6) });   // the 7th night: the block is up
  const r = core().getRes(id); assert.equal(r.depart, addDays(a, 14), 'one more block'); assert.deepEqual(au.audit.weeklyExtended, ['203 Ten']); assert.ok(r.history.some(h => h.what === 'Weekly stay extended to ' + addDays(a, 14) + ' (auto)'));
  assert.deepEqual(Object.keys(r.rates).sort().slice(7).map(d => r.rates[d]), Array(7).fill(3571), 'same rate per night, not the new 40.00'); await types({ NK: { weekly: 3571 } });
  await audits(addDays(a, 7), 3); assert.deepEqual(rmLines(id).map(x => x.amount), Array(10).fill(3571));
  const ask = await op('checkOut', { id, force: true }); const diff = 6000 - 3571, total = 3 * (diff + taxOf(diff)); assert.equal(ask.status, 409); assert.ok(ask.json.error.includes('3 nights are in an unfinished week: they are charged at the daily rate. $' + (total / 100).toFixed(2) + ' will be added.'), ask.json.error);
  const before = core().rows('SELECT id, amount FROM lines WHERE res=? ORDER BY id', id); await okOp('checkOut', { id, force: true, ok: ['weeklyEnd'] });
  assert.deepEqual(adjLines(id).map(x => [x.amount, x.comment]), [0, 1, 2].map(i => [diff, 'Weekly rate not reached: night of ' + addDays(a, 7 + i) + ' at normal rate'])); assert.deepEqual(core().rows('SELECT id, amount FROM lines WHERE res=? ORDER BY id', id).slice(0, before.length), before);
  assert.equal(core().balance(id), 10 * (3571 + taxOf(3571)) + total);
});
await t('exactly 14 nights: all weekly, no extra charge; a 10-night booking is already 7 weekly + 3 daily and leaves with no extra charge', async () => {
  const { id, a } = await stayIn({ last: 'Fourteen', nights: 7, room: '205' }); await audits(a, 14); assert.equal(core().getRes(id).depart, addDays(a, 21)); assert.deepEqual(rmLines(id).map(x => x.amount), Array(14).fill(3571));
  await okOp('checkOut', { id, force: true }); assert.equal(adjLines(id).length, 0); assert.equal(core().getRes(id).depart, addDays(a, 14));
  const b = (await cfg()).bdate, w = await stayIn({ last: 'TenBook', nights: 10, room: '211' }); assert.deepEqual(Object.values(core().getRes(w.id).rates), [...Array(7).fill(3571), ...Array(3).fill(6000)]); await audits(b, 9);
  await okOp('checkOut', { id: w.id, force: true }); assert.equal(adjLines(w.id).length, 0, 'the 3 nights were priced daily from the start');
});
await t('3 nights: every night is the daily price and there is nothing to adjust', async () => {
  const { id, a } = await stayIn({ last: 'Three', nights: 3, room: '213' }); assert.equal(core().getRes(id).wk, false); await audits(a, 2); assert.deepEqual(rmLines(id).map(x => x.amount), [6000, 6000]); await okOp('checkOut', { id, force: true }); assert.equal(adjLines(id).length, 0);
});
await t('the room is booked next: the weekly guest is NOT extended or moved; the audit flags it and the reservation says so', async () => {
  const { id, a } = await stayIn({ last: 'Blocked', nights: 7, room: '214' }); await okOp('resSave', { last: 'Next', first: 'Nina', arrive: addDays(a, 7), depart: addDays(a, 9), type: 'NK', room: '214' });
  const au = await audits(a, 7); assert.deepEqual(au.weeklyBlocked, ['214 Blocked']); assert.deepEqual(au.weeklyExtended || [], []); const r = core().getRes(id); assert.equal(r.depart, addDays(a, 7)); assert.equal(r.wkDue, true); assert.ok(r.history.some(h => /room is booked next/.test(h.what)));
  assert.equal((await call('GET', '/state')).json.res.find(x => x.id === id).wkDue, true, 'the desk screens get the flag (Home shows "Weekly guest due out")');
  await okOp('checkOut', { id, force: true }); assert.equal(adjLines(id).length, 0);
});
await t('setting off (the default since Dec 16): no automatic extension, the guest stays due out; setting on again: it extends', async () => {
  await okOp('configSave', { config: { weeklyAutoOn: false } }); assert.equal((await cfg()).weeklyAutoOn, false);
  const { id, a } = await stayIn({ last: 'NoAuto', nights: 7, room: '218' }); const au = await audits(a, 7); assert.equal(core().getRes(id).depart, addDays(a, 7)); assert.deepEqual(au.weeklyExtended || [], []); assert.deepEqual(au.weeklyBlocked || [], []); await okOp('checkOut', { id, force: true });
  await okOp('configSave', { config: { weeklyAutoOn: true } }); const y = await stayIn({ last: 'AutoOn', nights: 7, room: '223' }); await audits(y.a, 7); assert.equal(core().getRes(y.id).depart, addDays(y.a, 14)); await okOp('checkOut', { id: y.id, force: true });
});
await t('a typed rate is always kept: not re-priced at check-out, not auto-extended, and a desk extension keeps the typed rate; a weekly stay that later gets a typed rate becomes a typed-rate stay', async () => {
  const c1 = await stayIn({ last: 'Custom', nights: 7, room: '228', rate: 5500 }); assert.equal(core().getRes(c1.id).wk, false); await audits(c1.a, 7); assert.equal(core().getRes(c1.id).depart, addDays(c1.a, 7), 'typed-rate stays are not auto-extended');
  await okOp('resSave', { id: c1.id, depart: addDays(c1.a, 10) }); await audits(addDays(c1.a, 7), 2); assert.deepEqual(rmLines(c1.id).map(x => x.amount), Array(9).fill(5500)); await okOp('checkOut', { id: c1.id, force: true }); assert.equal(adjLines(c1.id).length, 0);
  const w = await stayIn({ last: 'Became', nights: 14, room: '230' }); assert.equal(core().getRes(w.id).wk, true); await audits(w.a, 2); await okOp('resSave', { id: w.id, rate: 5000 }); assert.equal(core().getRes(w.id).wk, false);
  await okOp('checkOut', { id: w.id, force: true }); assert.equal(adjLines(w.id).length, 0, 'a typed rate is never re-priced'); assert.deepEqual(rmLines(w.id).map(x => x.amount), [3571, 3571], 'nights charged before stay as charged');
});
await t('the channel price feed and the Rates grid show the normal price (they have no stay length)', async () => {
  const g = await get('/ari?from=' + addDays(D, 20) + '&days=3'); assert.equal(g.types.find(x => x.code === 'NK').rows[0].rate, 6000);
});
await t('extra guests on a weekly stay: $10 per extra person, once a week (covers 1 guest: 3 guests = $20 a week); a short stay uses the per-night amount', async () => {
  await okOp('rulesSave', { page: 'roomx', values: { NK: { baseOcc: 1, extraWeek: 1000, extraAdult: 500 } } });
  const a = (await cfg()).bdate, busy = new Set(core().activeRes().filter(y => y.status === 'inhouse' || y.arrive <= '9999').map(y => y.room)), nk = (await cfg()).rooms.filter(x => x.type === 'NK' && !busy.has(x.no)).map(x => x.no), r = await okOp('resSave', { last: 'Party', first: 'Pat', arrive: a, depart: addDays(a, 14), type: 'NK', room: nk[0], adults: 3 }), s = await okOp('resSave', { last: 'Short', first: 'Sol', arrive: a, depart: addDays(a, 2), type: 'NK', room: nk[1], adults: 2 });
  await okOp('checkIn', { id: r.id, dirtyOk: true, ok: IN }); await okOp('checkIn', { id: s.id, dirtyOk: true, ok: IN });
  for (let i = 0; i < 9; i++) await okOp('nightAudit', { date: addDays(a, i) });
  const xp = id => core().rows("SELECT bdate, amount, comment FROM lines WHERE res=? AND code='XP' AND voided IS NOT 1 ORDER BY bdate", id);
  assert.deepEqual(xp(r.id).map(x => [x.bdate, x.amount]), [[a, 2000], [addDays(a, 7), 2000]]); assert.match(xp(r.id)[0].comment, /week 1: 2 adults/);
  assert.deepEqual(xp(s.id).slice(0, 2).map(x => x.amount), [500, 500], 'not weekly: $5 a night for the 1 extra adult');
  assert.equal((await quote('NK', addDays(a, 30), 14)).extra, 0, 'the quote is for 1 guest'); assert.equal((await get('/quote?type=NK&adults=3&arrive=' + addDays(a, 30) + '&depart=' + addDays(a, 44))).quote.extra, 4000);
  await okOp('rulesSave', { page: 'roomx', values: { NK: { baseOcc: 2, extraWeek: 0, extraAdult: 0 } } });
});
export const count = n; console.log('\nweekly: ' + n + ' passed');
