// Hotel Desk: tests for the two new prices (Dec 2026): the short-stay price ("4-night price") and the card price (+4% when "Pays with" is Card).
//   cloud/src/hotel-core.js (shortNight, cardUp, rateFor, resSave), hotel-rulesrun.js (weeklyPlan / weeklyFix), hotel-ari.js (quotes), hotel-book.js.
//   Every name and number here is made up. Numbers: King daily 56.52, short-stay 46.74, weekly 40.00; Queen daily 65.00, short-stay 52.17; Two Queens daily 67.39; card 4%.
// Runs by itself:  node --no-warnings hotel/test/pricing.test.mjs "$PWD"      and also at the end of api.test.mjs.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
let cookie = '';
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); return site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner, ip: opt.ip }); };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt);
const okOp = async (name, a, opt) => { const r = await op(name, a, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 400)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const get = async p => { const r = await call('GET', p); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let hotel, D, slug; const cfg = async () => (await call('GET', '/state')).json.config; const core = () => site.coreOf(hotel);
const quote = async (type, arrive, nights) => (await get('/quote?type=' + type + '&arrive=' + arrive + '&depart=' + addDays(arrive, nights))).quote;
const rates = async (type, nights) => { const a = addDays(D, 30); return (await quote(type, a, nights)).nights.map(x => x.rate); };
const setCfg = async c => okOp('configSave', { config: c });
const types = async patch => { const c = await cfg(); await setCfg({ types: c.types.map(x => ({ ...x, ...(patch[x.code] || {}) })) }); };
const save = async a => core().getRes((await okOp('resSave', a)).id);
const rmLines = id => core().rows("SELECT bdate, amount FROM lines WHERE res=? AND code='RM' AND voided IS NOT 1 AND comment NOT LIKE 'Weekly rate not reached%' AND comment NOT LIKE 'Stay is shorter%' ORDER BY bdate", id);
const adjLines = id => core().rows("SELECT bdate, amount, comment FROM lines WHERE res=? AND code='RM' AND (comment LIKE 'Weekly rate not reached%' OR comment LIKE 'Stay is shorter%') ORDER BY id", id);
const taxOf = amt => [6.24, 3, 1].reduce((s, p) => s + Math.round(amt * p / 100), 0);
const IN = ['buffer', 'signed', 'inspect'], fill = (v, k) => Array(k).fill(v), bdate = async () => (await cfg()).bdate;
const audits = async k => { let last; for (let i = 0; i < k; i++) last = (await okOp('nightAudit', { date: await bdate() })).audit; return last; };
const freeRoom = async type => { const busy = new Set(core().activeRes().filter(y => y.status === 'inhouse').map(y => y.room)); return (await cfg()).rooms.filter(x => x.type === type && !busy.has(x.no)).map(x => x.no)[0]; };
// a guest checked in today for `nights` nights
const stayIn = async o => { const a = await bdate(), room = await freeRoom(o.type || 'NK'), r = await okOp('resSave', { last: o.last, first: 'Pr', arrive: a, depart: addDays(a, o.nights), type: o.type || 'NK', room, ...(o.payType ? { payType: o.payType } : {}), ...(o.rate ? { rate: o.rate } : {}), ...(o.extra || {}) }); await okOp('checkIn', { id: r.id, dirtyOk: true, ok: IN }); return { id: r.id, a, room }; };
const out = async id => okOp('checkOut', { id, force: true, ok: ['weeklyEnd', 'rateChange', 'earlyFee'] });

await t('setup: a hotel; King 56.52 (weekly 40.00), Queen 65.00, Two Queens 67.39; the two prices are OFF by default and stays are priced exactly as before', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); const master = await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' });
  const mt = /hd_s=([a-f0-9]*)/.exec(master.cookie || ''); await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: 'hd_s=' + mt[1] });
  const r = await ok('/master/hotelSave', { name: 'Tiers Inn', ownerName: 'Tia Owner', ownerEmail: 'tia@tiers.com', template: 'ky55' }, { cookie: 'hd_s=' + mt[1] }); hotel = r.json.id;
  const rs = await ok('/auth/reset', { token: linkToken(r.json.link), password: 'tiaowner12345' }, { keep: true }); cookie = /hd_s=([a-f0-9]*)/.exec(rs.cookie || '') ? 'hd_s=' + /hd_s=([a-f0-9]*)/.exec(rs.cookie)[1] : rs.token;
  D = await bdate(); slug = (await call('GET', '/auth/whoami')).json.hotel.slug;
  await types({ NK: { rate: 5652, weekly: 4000 }, NQ: { rate: 6500 }, NQQ: { rate: 6739 } });
  const c = await cfg(); assert.equal(c.midNights || 0, 0); assert.equal(c.cardPct || 0, 0); assert.ok(c.types.every(x => !x.mid), 'no type has a short-stay price');
  assert.deepEqual(await rates('NK', 3), fill(5652, 3)); assert.deepEqual(await rates('NK', 4), fill(5652, 4)); assert.deepEqual(await rates('NK', 6), fill(5652, 6)); assert.deepEqual(await rates('NK', 7), fill(4000, 7)); assert.deepEqual(await rates('NK', 10), [...fill(4000, 7), ...fill(5652, 3)]);
  const a = addDays(D, 50); for (const k of [3, 4, 6, 7, 10]) { const x = await save({ last: 'Off' + k, first: 'Pr', arrive: a, depart: addDays(a, k), type: 'NK', payType: 'Card' }); assert.deepEqual(Object.values(x.rates), k === 7 ? fill(4000, 7) : k === 10 ? [...fill(4000, 7), ...fill(5652, 3)] : fill(5652, k)); assert.ok(!('sp' in x) && !('cardNights' in x), 'nothing new is stored when both prices are off (even for a Card stay)'); }
});
await t('settings: stay length 2 to 364 (0 = off) and below the weekly length; card percent 0 to 10 with two decimals; a configSave that leaves them out keeps them', async () => {
  for (const bad of [1, 365, -1, 'x', 7, 8]) assert.equal((await op('configSave', { config: { midNights: bad } })).status, 400, 'midNights ' + bad);
  const msg = (await op('configSave', { config: { midNights: 7 } })).json.error; assert.match(msg, /fewer nights than the weekly price \(7 nights\)/);
  for (const bad of [-1, 10.5, 11, 'x']) assert.equal((await op('configSave', { config: { cardPct: bad } })).status, 400, 'cardPct ' + bad);
  await setCfg({ midNights: 4, cardPct: 3.456 }); let c = await cfg(); assert.equal(c.midNights, 4); assert.equal(c.cardPct, 3.46, 'two decimals');
  await setCfg({ rateRules: [] }); c = await cfg(); assert.equal(c.midNights, 4, 'a save that does not mention them keeps them'); assert.equal(c.cardPct, 3.46);
  assert.equal((await op('configSave', { config: { weeklyNights: 3 } })).status, 400, 'the weekly length cannot drop to the short-stay length or below while a weekly price is in use');
  await setCfg({ midNights: 0, cardPct: 0 }); c = await cfg(); assert.equal(c.midNights, 0); assert.equal(c.cardPct, 0);
  assert.equal((await op('configSave', { config: { midNights: 8 } })).status, 400, 'above the weekly length while a weekly price is in use');
  await types({ NK: { mid: 4674 } }); assert.equal((await cfg()).types.find(x => x.code === 'NK').mid, 4674); await types({ NK: { mid: '' } }); assert.ok(!(await cfg()).types.find(x => x.code === 'NK').mid, 'an empty short-stay price clears it');
  await types({ NK: { mid: 4674 }, NQ: { mid: 5217 } }); const keep = await cfg(); await setCfg({ types: keep.types.map(x => ({ code: x.code, name: x.name, rate: x.rate })) }); assert.equal((await cfg()).types.find(x => x.code === 'NK').mid, 4674, 'a types save that leaves "mid" out keeps it');
});
await t('the rule: 3 nights daily, 4 / 5 / 6 nights all at the short-stay price, 7 weekly, 10 = 7 weekly + 3 daily, 11 = 7 weekly + 4 short-stay, 14 weekly', async () => {
  await setCfg({ midNights: 4 });
  const T = { 3: fill(5652, 3), 4: fill(4674, 4), 5: fill(4674, 5), 6: fill(4674, 6), 7: fill(4000, 7), 10: [...fill(4000, 7), ...fill(5652, 3)], 11: [...fill(4000, 7), ...fill(4674, 4)], 14: fill(4000, 14), 17: [...fill(4000, 14), ...fill(5652, 3)] };
  for (const [k, v] of Object.entries(T)) assert.deepEqual(await rates('NK', +k), v, k + ' nights');
  const q4 = await quote('NK', addDays(D, 30), 4); assert.equal(q4.short, true); assert.equal(q4.weekly, false); assert.equal(q4.shortNights, 4); assert.equal(q4.room, 4 * 4674); assert.ok(q4.nights.every(x => x.short));
  const q11 = await quote('NK', addDays(D, 30), 11); assert.equal(q11.weekly, true); assert.equal(q11.short, true); assert.deepEqual(q11.nights.map(x => !!x.weekly), [...fill(true, 7), ...fill(false, 4)]);
  assert.equal((await quote('NK', addDays(D, 30), 3)).short, false); assert.equal((await quote('NQQ', addDays(D, 30), 5)).short, false, 'a type with no short-stay price is not changed');
});
await t('with no weekly price: Queen 3 nights daily; 4 to 6 nights short-stay; 7, 10 and 30 nights all short-stay', async () => {
  const T = { 3: fill(6500, 3), 4: fill(5217, 4), 6: fill(5217, 6), 7: fill(5217, 7), 10: fill(5217, 10), 30: fill(5217, 30) }; for (const [k, v] of Object.entries(T)) assert.deepEqual(await rates('NQ', +k), v, k + ' nights');
  await setCfg({ midNights: 2 }); assert.deepEqual(await rates('NK', 2), fill(4674, 2), 'stay length 2 is allowed'); assert.deepEqual(await rates('NK', 1), [5652]); await setCfg({ midNights: 4 });
});
await t('a "rates by date" line (a weekend or an event) does not raise a short-stay or weekly stay; it still applies to a 3-night stay', async () => {
  const a = addDays(D, 30); await setCfg({ rateRules: [{ name: 'Weekend', from: a, to: addDays(a, 40), days: [], type: 'NK', rate: 9000 }] });
  assert.deepEqual(await rates('NK', 3), fill(9000, 3)); assert.deepEqual(await rates('NK', 4), fill(4674, 4), 'the short-stay price wins over the line'); assert.deepEqual(await rates('NK', 7), fill(4000, 7));
  assert.deepEqual(await rates('NK', 10), [...fill(4000, 7), ...fill(9000, 3)], 'the 3 nights left after the week follow the line'); assert.deepEqual(await rates('NK', 11), [...fill(4000, 7), ...fill(4674, 4)]);
  const x = await save({ last: 'Event', first: 'Pr', arrive: a, depart: addDays(a, 5), type: 'NK' }); assert.deepEqual(Object.values(x.rates), fill(4674, 5)); await setCfg({ rateRules: [] });
});
await t('reservation: the stay length decides the price, r.sp marks a short-stay price, r.wk stays "weekly stay" only; a new length re-prices; a typed, group and company rate are never changed; day use is not changed', async () => {
  const a = addDays(D, 60), r4 = await save({ last: 'Four', first: 'Pr', arrive: a, depart: addDays(a, 4), type: 'NK' }); assert.deepEqual(Object.values(r4.rates), fill(4674, 4)); assert.equal(r4.rate, 4674); assert.equal(r4.wk, false); assert.equal(r4.sp, true);
  const r3 = await save({ id: r4.id, depart: addDays(a, 3) }); assert.deepEqual(Object.values(r3.rates), fill(5652, 3)); assert.ok(!r3.sp); const r5 = await save({ id: r4.id, reprice: true, depart: addDays(a, 5) }); assert.deepEqual(Object.values(r5.rates), fill(4674, 5));
  { const kept = await save({ id: r4.id, depart: addDays(a, 6) }); assert.deepEqual(Object.values(kept.rates), fill(4674, 6), 'made longer without a manager: the stay keeps its rate (owner, Dec 8)'); }
  const r7 = await save({ id: r4.id, reprice: true, depart: addDays(a, 7) }); assert.deepEqual(Object.values(r7.rates), fill(4000, 7)); assert.equal(r7.wk, true); assert.ok(!r7.sp, 'a weekly stay with no short-stay nights is not "sp"');
  const r11 = await save({ id: r4.id, reprice: true, depart: addDays(a, 11) }); assert.deepEqual(Object.values(r11.rates), [...fill(4000, 7), ...fill(4674, 4)]); assert.equal(r11.wk, true); assert.equal(r11.sp, true);
  const ty = await save({ last: 'Typed', first: 'Pr', arrive: a, depart: addDays(a, 5), type: 'NK', rate: 5000 }); assert.equal(ty.rateManual, true); assert.equal(ty.rates, null); assert.ok(!ty.sp);
  const co = (await okOp('companySave', { name: 'Tiers Freight', contact: 'Pat', rate: 7000 })).id, cr = await save({ last: 'Corp', first: 'Pr', arrive: a, depart: addDays(a, 5), type: 'NK', companyId: co }); assert.deepEqual(Object.values(cr.rates), fill(7000, 5)); assert.ok(!cr.sp);
  const G = addDays(D, 90), gid = (await okOp('groupSave', { name: 'Tiers Reunion', arrive: G, depart: addDays(G, 6), cutoff: addDays(D, 80), blocks: { NK: 2 }, rates: { NK: 8000 } })).id;
  const gr = await save({ last: 'Grp', first: 'Pr', arrive: G, depart: addDays(G, 5), type: 'NK', groupId: gid }); assert.deepEqual(Object.values(gr.rates), fill(8000, 5)); assert.ok(!gr.sp);
  const du = await save({ last: 'Day', first: 'Pr', arrive: addDays(D, 70), depart: addDays(D, 70), type: 'NK', dayUse: true, dayFrom: '09:00', dayTo: '14:00', payType: 'Card' }); assert.equal(du.rateManual, true); assert.ok(!du.sp);
  const q = await save({ last: 'Typed2', first: 'Pr', arrive: a, depart: addDays(a, 4), type: 'NK' }); const tt = await save({ id: q.id, rate: 5000 }); assert.equal(tt.rateManual, true); assert.ok(!tt.sp, 'a typed rate on a short-stay reservation turns the short-stay mark off');
});
await t('night audit posts the short-stay price every night; a short-stay stay is not "weekly": no weekly extra-guest fee, no automatic extension, not on the weekly list', async () => {
  await okOp('rulesSave', { page: 'roomx', values: { NK: { baseOcc: 1, extraWeek: 1000, extraAdult: 500 } } });
  const s = await stayIn({ last: 'Folio4', nights: 4, extra: { adults: 3 } }); assert.equal(core().getRes(s.id).sp, true); assert.equal(core().getRes(s.id).wk, false);
  const au = await audits(4); assert.deepEqual(rmLines(s.id).map(x => x.amount), fill(4674, 4)); assert.equal(rmLines(s.id).reduce((x, l) => x + l.amount, 0), 4 * 4674);
  assert.deepEqual(core().rows("SELECT amount FROM lines WHERE res=? AND code='XP' AND voided IS NOT 1 ORDER BY bdate", s.id).map(x => x.amount), fill(1000, 4), 'extra guests pay the per-night amount (2 extra adults x 5.00), not the weekly fee');
  assert.deepEqual(au.weeklyExtended || [], []); const r = core().getRes(s.id); assert.equal(r.depart, addDays(s.a, 4), 'not extended'); assert.ok(!r.wkDue);
  await okOp('rulesSave', { page: 'roomx', values: { NK: { baseOcc: 2, extraWeek: 0, extraAdult: 0 } } });
});
await t('stay ends too short: a 4-night stay that leaves after 2 nights goes to the normal price; asked first, one extra line per night, original lines untouched, adjusted once', async () => {
  const s = await stayIn({ last: 'Short2', nights: 4 }); await audits(2); assert.deepEqual(rmLines(s.id).map(x => x.amount), fill(4674, 2));
  const ask = await op('checkOut', { id: s.id, force: true }); assert.equal(ask.status, 409); assert.equal(ask.json.need.key, 'weeklyEnd'); const diff = 5652 - 4674, total = 2 * (diff + taxOf(diff));
  assert.ok(ask.json.error.includes('2 nights were charged at a price this stay no longer earns, because it is shorter now: they are charged at the daily rate. $' + (total / 100).toFixed(2) + ' will be added. Continue?'), ask.json.error); assert.equal(adjLines(s.id).length, 0, 'asking changes nothing');
  const before = core().rows('SELECT id, amount FROM lines WHERE res=? ORDER BY id', s.id); await out(s.id);
  assert.deepEqual(adjLines(s.id).map(x => [x.amount, x.comment]), [0, 1].map(i => [diff, 'Stay is shorter: night of ' + addDays(s.a, i) + ' at normal rate'])); assert.deepEqual(core().rows('SELECT id, amount FROM lines WHERE res=? ORDER BY id', s.id).slice(0, before.length), before);
  assert.equal(core().balance(s.id), 2 * (4674 + taxOf(4674)) + total); assert.equal(core().getRes(s.id).status, 'out');
});
await t('a weekly stay that leaves after 5 nights goes to the short-stay price (not the daily price); after 2 nights to the daily price; the leftover nights of a longer stay follow the same rule', async () => {
  const s = await stayIn({ last: 'Wk5', nights: 7 }); await audits(5); assert.deepEqual(rmLines(s.id).map(x => x.amount), fill(4000, 5));
  const ask = await op('checkOut', { id: s.id, force: true }); const diff = 4674 - 4000, total = 5 * (diff + taxOf(diff)); assert.equal(ask.status, 409); assert.ok(ask.json.error.includes('5 nights were charged') && ask.json.error.includes('they are charged at the 4-night price. $' + (total / 100).toFixed(2) + ' will be added.'), ask.json.error);
  await out(s.id); assert.deepEqual(adjLines(s.id).map(x => x.amount), fill(diff, 5)); assert.equal(adjLines(s.id)[0].comment, 'Stay is shorter: night of ' + s.a + ' at the 4-night price');
  const w2 = await stayIn({ last: 'Wk2', nights: 7 }); await audits(2); await out(w2.id); const d2 = 5652 - 4000; assert.deepEqual(adjLines(w2.id).map(x => x.amount), fill(d2, 2), 'two nights: normal price');
  const w9 = await stayIn({ last: 'Wk9', nights: 14 }); await audits(9); assert.deepEqual(rmLines(w9.id).map(x => x.amount), fill(4000, 9)); await out(w9.id);   // 9 nights = 7 weekly + 2 left (below 4): the 2 go to daily
  assert.deepEqual(adjLines(w9.id).map(x => [x.comment, x.amount]), [7, 8].map(i => ['Stay is shorter: night of ' + addDays(w9.a, i) + ' at normal rate', 5652 - 4000]));
  const w11 = await stayIn({ last: 'Wk11', nights: 14 }); await audits(11); await out(w11.id); assert.equal(adjLines(w11.id).length, 4, '11 nights = 7 weekly + 4 left (short-stay): the 4 go to the short-stay price'); assert.deepEqual(adjLines(w11.id).map(x => x.amount), fill(4674 - 4000, 4));
  const e = await stayIn({ last: 'EndSame', nights: 4 }); await audits(4); await out(e.id); assert.equal(adjLines(e.id).length, 0, 'a short-stay stay that stays its length gets nothing');
});
await t('shortening an in-house stay by Change Stay: a 4-night stay cut to 2 and a 7-night stay cut to 5 are adjusted the same way and asked first', async () => {
  const s = await stayIn({ last: 'Cut4', nights: 4 }); await audits(2);
  const ask = await op('resSave', { id: s.id, depart: addDays(s.a, 2), ok: ['rateChange', 'earlyFee'] }); assert.equal(ask.status, 409); assert.equal(ask.json.need.key, 'weeklyEnd'); assert.equal(core().getRes(s.id).depart, addDays(s.a, 4), 'nothing saved while it asks');
  await okOp('resSave', { id: s.id, depart: addDays(s.a, 2), ok: ['rateChange', 'earlyFee', 'weeklyEnd'] }); assert.deepEqual(adjLines(s.id).map(x => x.amount), fill(5652 - 4674, 2)); await out(s.id); assert.equal(adjLines(s.id).length, 2, 'check-out adds nothing more');
  const w = await stayIn({ last: 'Cut7', nights: 7 }); await audits(2); await okOp('resSave', { id: w.id, depart: addDays(w.a, 5), ok: ['rateChange', 'earlyFee', 'weeklyEnd'] });
  const r = core().getRes(w.id); assert.deepEqual(Object.keys(r.rates).sort().slice(2).map(d => r.rates[d]), fill(4674, 3), 'nights still to come: the short-stay price'); assert.deepEqual(adjLines(w.id).map(x => x.amount), fill(4674 - 4000, 2)); await out(w.id); assert.equal(adjLines(w.id).length, 2);
});
await t('nothing is added when the difference is zero or negative (a short-stay price that is higher than the daily price)', async () => {
  await types({ NQQ: { mid: 8000 } }); const s = await stayIn({ last: 'Odd', nights: 4, type: 'NQQ' }); await audits(2); assert.deepEqual(rmLines(s.id).map(x => x.amount), fill(8000, 2));
  const r = await op('checkOut', { id: s.id, force: true }); assert.equal(r.status, 200, JSON.stringify(r.json).slice(0, 200)); assert.equal(adjLines(s.id).length, 0, 'never a refund'); await types({ NQQ: { mid: '' } });
});
await t('a stay that gets LONGER: 3 nights extended to 5 re-prices only the nights not yet charged (charged nights stay as charged, no adjustment line)', async () => {
  const s = await stayIn({ last: 'Longer', nights: 3 }); await audits(1); assert.deepEqual(rmLines(s.id).map(x => x.amount), [5652]);
  await okOp('resSave', { id: s.id, depart: addDays(s.a, 5) }); assert.deepEqual(Object.values(core().getRes(s.id).rates), fill(5652, 5), 'made longer: keeps its rate until a manager re-prices (owner, Dec 8)');
  await okOp('resSave', { id: s.id, reprice: true }); const r = core().getRes(s.id); const ds = Object.keys(r.rates).sort(); assert.deepEqual(ds.map(d => r.rates[d]), [5652, ...fill(4674, 4)], 'night 1 keeps what it was charged; the nights still to come follow the new length'); assert.equal(r.sp, true);
  await audits(2); assert.deepEqual(rmLines(s.id).map(x => x.amount), [5652, 4674, 4674]); assert.equal(adjLines(s.id).length, 0); await out(s.id);   // leaves after 3 nights: night 1 was daily and stays daily, nights 2 and 3 are short-stay and go to daily
  assert.deepEqual(adjLines(s.id).map(x => /night of (\d{4}-\d\d-\d\d)/.exec(x.comment)[1]), [addDays(s.a, 1), addDays(s.a, 2)]);
});
await t('card price: Card adds 4% to every worked-out night, rounded to the cent (46.74 -> 48.61, 52.17 -> 54.26, 67.39 -> 70.09, 40.00 -> 41.60); Cash, other and empty do not', async () => {
  await setCfg({ cardPct: 4 }); const a = addDays(D, 100);
  const k4 = await save({ last: 'CardK4', first: 'Pr', arrive: a, depart: addDays(a, 4), type: 'NK', payType: 'Card' }); assert.deepEqual(Object.values(k4.rates), fill(4861, 4)); assert.equal(k4.rate, 4861); assert.equal(k4.sp, true); assert.equal(k4.wk, false); assert.equal(k4.cardNights.length, 4);
  const q4 = await save({ last: 'CardQ4', first: 'Pr', arrive: a, depart: addDays(a, 4), type: 'NQ', payType: 'Card' }); assert.deepEqual(Object.values(q4.rates), fill(5426, 4));
  const d2 = await save({ last: 'CardD2', first: 'Pr', arrive: a, depart: addDays(a, 2), type: 'NQQ', payType: 'Card' }); assert.deepEqual(Object.values(d2.rates), fill(7009, 2));
  const w7 = await save({ last: 'CardW7', first: 'Pr', arrive: a, depart: addDays(a, 7), type: 'NK', payType: 'Card' }); assert.deepEqual(Object.values(w7.rates), fill(4160, 7)); assert.equal(w7.wk, true);
  const k3 = await save({ last: 'CardK3', first: 'Pr', arrive: a, depart: addDays(a, 3), type: 'NK', payType: 'Card' }); assert.deepEqual(Object.values(k3.rates), fill(5878, 3), '56.52 + 4% = 58.78');
  for (const pt of ['Cash', 'Check', 'Direct bill', '', 'card']) { const x = await save({ last: 'Pay' + pt.replace(/\W/g, ''), first: 'Pr', arrive: a, depart: addDays(a, 4), type: 'NK', payType: pt }); assert.deepEqual(Object.values(x.rates), fill(4674, 4), 'pays with "' + pt + '"'); assert.ok(!('cardNights' in x)); }
  assert.equal(((await cfg()).cardPct), 4);
});
await t('card price is never put on a typed rate, a group rate, a company rate or day use; a rate by date line gets it; the quote (public booking page, booking sites) stays cash', async () => {
  const a = addDays(D, 100); const ty = await save({ last: 'CardTyped', first: 'Pr', arrive: a, depart: addDays(a, 4), type: 'NK', payType: 'Card', rate: 5000 }); assert.equal(ty.rate, 5000); assert.equal(ty.rates, null); assert.ok(!('cardNights' in ty));
  const co = (await core().companies().find(x => x.name === 'Tiers Freight')).id, cr = await save({ last: 'CardCorp', first: 'Pr', arrive: a, depart: addDays(a, 4), type: 'NK', payType: 'Card', companyId: co }); assert.deepEqual(Object.values(cr.rates), fill(7000, 4)); assert.ok(!('cardNights' in cr));
  const g = core().groups().find(x => x.name === 'Tiers Reunion'), G = g.arrive, gr = await save({ last: 'CardGrp', first: 'Pr', arrive: G, depart: addDays(G, 4), type: 'NK', payType: 'Card', groupId: g.id }); assert.deepEqual(Object.values(gr.rates), fill(8000, 4)); assert.ok(!('cardNights' in gr));
  const du = await save({ last: 'CardDay', first: 'Pr', arrive: addDays(D, 71), depart: addDays(D, 71), type: 'NK', dayUse: true, dayFrom: '09:00', dayTo: '14:00', payType: 'Card' }); assert.equal(du.rate, Math.round(5652 / 2)); assert.ok(!('cardNights' in du));
  await setCfg({ rateRules: [{ name: 'Event', from: a, to: addDays(a, 20), days: [], type: 'NK', rate: 9000 }] }); const ev = await save({ last: 'CardEvent', first: 'Pr', arrive: a, depart: addDays(a, 3), type: 'NK', payType: 'Card' }); assert.deepEqual(Object.values(ev.rates), fill(9360, 3), 'rates by date, then +4%'); await setCfg({ rateRules: [] });
  assert.deepEqual(await rates('NK', 4), fill(4674, 4), 'quote = cash'); assert.deepEqual(await rates('NK', 3), fill(5652, 3));
});
await t('card + short-stay + weekly together: 11 nights = 7 x 41.60 + 4 x 48.61; the weekly flag and extra-guest rule work on the cash rule', async () => {
  const a = addDays(D, 120), r = await save({ last: 'CardAll', first: 'Pr', arrive: a, depart: addDays(a, 11), type: 'NK', payType: 'Card' }); assert.deepEqual(Object.values(r.rates), [...fill(4160, 7), ...fill(4861, 4)]); assert.equal(r.wk, true); assert.equal(r.sp, true); assert.equal(r.cardNights.length, 11);
  const r10 = await save({ last: 'CardTen', first: 'Pr', arrive: a, depart: addDays(a, 10), type: 'NK', payType: 'Card' }); assert.deepEqual(Object.values(r10.rates), [...fill(4160, 7), ...fill(5878, 3)]);
});
await t('changing "Pays with" re-prices the nights not yet charged: reserved stays and an in-house stay (charged nights stay, no adjustment line); only when the card price is on', async () => {
  const a = addDays(D, 130), r = await save({ last: 'Flip', first: 'Pr', arrive: a, depart: addDays(a, 4), type: 'NK', payType: 'Cash' }); assert.deepEqual(Object.values(r.rates), fill(4674, 4));
  assert.deepEqual(Object.values((await save({ id: r.id, payType: 'Card' })).rates), fill(4861, 4)); assert.deepEqual(Object.values((await save({ id: r.id, payType: 'Check' })).rates), fill(4674, 4)); assert.ok(!('cardNights' in core().getRes(r.id)));
  const s = await stayIn({ last: 'FlipIn', nights: 5 }); await audits(2); assert.deepEqual(rmLines(s.id).map(x => x.amount), fill(4674, 2)); const lines0 = core().rows('SELECT id, amount FROM lines WHERE res=? ORDER BY id', s.id);
  let x = await save({ id: s.id, payType: 'Card' }); assert.deepEqual(Object.keys(x.rates).sort().map(d => x.rates[d]), [4674, 4674, 4861, 4861, 4861], 'nights not yet charged get the card price'); assert.deepEqual(x.cardNights, Object.keys(x.rates).sort().slice(2)); assert.deepEqual(core().rows('SELECT id, amount FROM lines WHERE res=? ORDER BY id', s.id), lines0, 'no adjustment line');
  await audits(1); assert.deepEqual(rmLines(s.id).map(x => x.amount), [4674, 4674, 4861]);
  x = await save({ id: s.id, payType: 'Cash' }); assert.deepEqual(Object.keys(x.rates).sort().map(d => x.rates[d]), [4674, 4674, 4861, 4674, 4674], 'back to cash: only the nights not yet charged change'); assert.equal(core().rows('SELECT id FROM lines WHERE res=? AND comment LIKE ?', s.id, '%not reached%').length, 0);
  await out(s.id); await setCfg({ cardPct: 0 }); const y = await save({ id: r.id, payType: 'Card' }); assert.deepEqual(Object.values(y.rates), fill(4674, 4), 'card price off: "Pays with" changes nothing'); await setCfg({ cardPct: 4 });
  const typed = await save({ last: 'FlipTyped', first: 'Pr', arrive: a, depart: addDays(a, 4), type: 'NK', rate: 5000 }); const tt = await save({ id: typed.id, payType: 'Card' }); assert.equal(tt.rate, 5000); assert.equal(tt.rates, null);
});
await t('a stay that ends too short with a card price goes to the CARD version of the new price (4 nights at 48.61 leaving after 2 -> 58.78; a weekly card stay leaving after 5 -> 48.61)', async () => {
  const s = await stayIn({ last: 'CardShort', nights: 4, payType: 'Card' }); await audits(2); assert.deepEqual(rmLines(s.id).map(x => x.amount), fill(4861, 2)); const diff = 5878 - 4861;
  const ask = await op('checkOut', { id: s.id, force: true }); assert.equal(ask.status, 409); assert.ok(ask.json.error.includes('$' + ((2 * (diff + taxOf(diff))) / 100).toFixed(2) + ' will be added.'), ask.json.error); await out(s.id); assert.deepEqual(adjLines(s.id).map(x => x.amount), fill(diff, 2));
  const w = await stayIn({ last: 'CardWk5', nights: 7, payType: 'Card' }); await audits(5); assert.deepEqual(rmLines(w.id).map(x => x.amount), fill(4160, 5)); await out(w.id); assert.deepEqual(adjLines(w.id).map(x => x.amount), fill(4861 - 4160, 5));
  const f = await stayIn({ last: 'FlipShort', nights: 4 }); await audits(1); await okOp('resSave', { id: f.id, payType: 'Card' }); await audits(1); await out(f.id);   // night 1 charged as cash (46.74), night 2 as card (48.61); leaves after 2 nights
  assert.deepEqual(adjLines(f.id).map(x => [/night of (\d{4}-\d\d-\d\d)/.exec(x.comment)[1], x.amount]), [[addDays(f.a, 0), 5652 - 4674], [addDays(f.a, 1), 5878 - 4861]], 'each night is compared with its own kind: the cash night with the cash price, the card night with the card price');
});
await t('the booked price follows "Pays with" before check-in, so the rate report does not show the card price as a difference; a real rate change still does', async () => {
  await okOp('rulesSave', { page: 'audit', values: { variance: 100 } }); const a = await bdate(), room = await freeRoom('NK');
  const r = await okOp('resSave', { last: 'Variance', first: 'Pr', arrive: a, depart: addDays(a, 4), type: 'NK', room, payType: 'Cash' }); assert.deepEqual(Object.values(core().getRes(r.id).bookRates), fill(4674, 4));
  await okOp('resSave', { id: r.id, payType: 'Card' }); const x = core().getRes(r.id); assert.deepEqual(Object.values(x.rates), fill(4861, 4)); assert.deepEqual(Object.values(x.bookRates), fill(4861, 4), 'booked follows the card change');
  await okOp('checkIn', { id: r.id, dirtyOk: true, ok: IN }); const au = await audits(1); assert.ok(!(au.variances || []).some(v => v.room === room), JSON.stringify(au.variances));
  await okOp('resSave', { id: r.id, rate: 5200, ok: ['rateChange'] }); const au2 = await audits(1); assert.ok((au2.variances || []).some(v => v.room === room && v.booked === 4861 && v.posted === 5200), 'a typed rate is still a difference'); await out(r.id); await okOp('rulesSave', { page: 'audit', values: { variance: 0 } });
});
await t('the booking page shows and charges the short-stay price (4 nights); the card price is not used there; the reservation it makes is marked short-stay', async () => {
  await okOp('sellSave', { online: { enabled: true } }); const a = addDays(D, 140), s = (await site.pub('/hotel/book/' + slug + '/api/search?arrive=' + a + '&depart=' + addDays(a, 4) + '&adults=2&rooms=1')).json;
  const o = s.results.find(x => x.type === 'NK').options[0]; assert.equal(o.short, true); assert.equal(o.shortNights, 4); assert.deepEqual(o.nights.map(x => x.rate), fill(4674, 4)); assert.equal(o.room, 4 * 4674);
  const s3 = (await site.pub('/hotel/book/' + slug + '/api/search?arrive=' + a + '&depart=' + addDays(a, 3) + '&adults=2&rooms=1')).json; assert.equal(!!s3.results.find(x => x.type === 'NK').options[0].short, false);
});
await t('the change history shows the two settings with readable names', async () => {
  await setCfg({ midNights: 5, cardPct: 3 }); const h = (await get('/setlog')).rows;
  const keys = h.map(x => x.key); assert.ok(keys.includes('Short-stay price starts at a stay of (nights, 0 = not used)'), JSON.stringify(keys)); assert.ok(keys.includes('Card price: percent added when the guest pays by card (0 = not used)'));
  const m = h.find(x => /Short-stay price starts/.test(x.key)); assert.equal(m.new, '5'); assert.equal(m.old, '4'); await setCfg({ midNights: 4, cardPct: 4 });
});
export const count = n; console.log('\npricing: ' + n + ' passed');
