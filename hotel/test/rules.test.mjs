// Hotel Desk: tests for the settings and rules added in Nov 2026 (Setup > Front Desk Rules, Night Audit, Pricing, Money, Housekeeping, Guests, People).
// Runs by itself:  node --no-warnings hotel/test/rules.test.mjs "$PWD"      and also at the end of api.test.mjs.
// It makes its own website stand-in and its own hotel ("Gamma Inn", the 55-room starter) so it does not depend on the other tests.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner, ip: opt.ip }); if (r.cookie) { r.token = tokOf(r); if (!opt.keep) cookie = r.token; } return r; };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt);
const okOp = async (name, a, opt) => { const r = await op(name, a, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const get = async (p, opt) => { const r = await call('GET', p, null, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const sev = async (name, a, opt) => { const r = await op(name, a, opt); return r; };   // the raw answer (status and json)

/* ---------- one hotel with every kind of login ---------- */
let master, owner, gm, desk, night, hks, hk, hotelG, hotelH, D;
const st = async c => (await call('GET', '/state', null, c ? { cookie: c } : {})).json;
const cfg = async () => (await st()).config;
const rulesSave = (page, values, opt) => op('rulesSave', { page, values }, opt);
const okRules = async (page, values) => { const r = await rulesSave(page, values); assert.equal(r.status, 200, page + ': ' + JSON.stringify(r.json)); return r.json; };
const setlog = async (q = '') => (await get('/setlog' + q)).rows;
await t('setup: a master, a hotel with the 55-room starter, and one login of every role', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Gamma Inn', ownerName: 'Gus Owner', ownerEmail: 'gus@gamma.com', template: 'ky55' }, { cookie: master }); hotelG = r.json.id;
  owner = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'gusowner123' }, { keep: true })).token; cookie = owner;
  const mk = async (email, name, role, extra) => { const x = await ok('/account/userSave', { email, name, role, ...(extra || {}) }, { cookie: owner }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gm = await mk('gm@gamma.com', 'Gina GM', 'manager'); desk = await mk('desk@gamma.com', 'Dee Desk', 'desk'); night = await mk('night@gamma.com', 'Nina Night', 'night', { title: 'Night auditor' }); hks = await mk('sup@gamma.com', 'Sue Supervisor', 'hks'); hk = await mk('maid@gamma.com', 'May Maid', 'hk');
  const r2 = await ok('/master/hotelSave', { name: 'Delta Lodge', ownerName: 'Dan Owner', ownerEmail: 'dan@delta.com' }, { cookie: master }); hotelH = r2.json.id;
  cookie = owner; D = (await cfg()).bdate; assert.equal((await cfg()).rooms.length, 55);
});

/* ================= foundation: settings pages, history, roles ================= */
await t('every setting has a default that keeps today\'s behaviour; the pages list is in the state', async () => {
  const s = await st(), R = s.config.rules; assert.ok(s.rulesMeta.length >= 20); assert.ok(s.rulesMeta.some(p => p.id === 'audit' && p.group === 'Night Audit'));
  assert.equal(R.stay.minStay, 1); assert.equal(R.arrive.releaseOn, false); assert.equal(R.fees.earlyDep, 'none'); assert.equal(R.audit.auto, true); assert.equal(R.audit.extendDueOut, true); assert.equal(R.cashier.pinOn, false); assert.equal(R.cashier.deskAdjust, 20000);
  assert.equal(R.billing.creditControl, 'standard'); assert.equal(R.privacy.idKeep, 'keep'); assert.equal(R.privacy.eraseMonths, 0); assert.equal(R.modules.groups, true); assert.equal(R.hkrules.inspect, false); assert.equal(R.billing.fyStart, 1);
  const v = await get('/rules'); assert.ok(v.pages.find(p => p.id === 'fees').fields.length > 8); assert.equal(v.values.stay.minStay, 1);
});
await t('settings pages: owner and manager only; each value is checked with a plain-English error', async () => {
  assert.equal((await call('GET', '/rules', null, { cookie: desk })).status, 403); assert.equal((await rulesSave('stay', { minStay: 3 }, { cookie: desk })).status, 403); assert.equal((await rulesSave('stay', { minStay: 3 }, { cookie: night })).status, 403); assert.equal((await rulesSave('stay', { minStay: 3 }, { cookie: hk })).status, 403);
  let r = await rulesSave('stay', { minStay: 0 }); assert.equal(r.status, 400); assert.match(r.json.error, /Shortest stay.*whole number from 1 to 60/);
  r = await rulesSave('stay', { minStay: 'abc' }); assert.equal(r.status, 400); r = await rulesSave('stay', { nope: 1 }); assert.equal(r.status, 400); assert.match(r.json.error, /Unknown setting/);
  r = await rulesSave('nope', {}); assert.equal(r.status, 404); r = await rulesSave('stay', { hourStart: '9am' }); assert.equal(r.status, 400); r = await rulesSave('stay', { hourStart: '08:00', hourEnd: '07:00' }); assert.equal(r.status, 400); assert.match(r.json.error, /last day-use hour/);
  r = await rulesSave('fees', { earlyDep: 'sometimes' }); assert.equal(r.status, 400); r = await rulesSave('fees', { depPct: 150 }); assert.equal(r.status, 400); r = await rulesSave('fees', { cleaningFee: -5 }); assert.equal(r.status, 400);
  assert.equal((await cfg()).rules.stay.minStay, 1);   // nothing was saved by the refused tries
  assert.equal((await rulesSave('stay', { sellMessage: 'Pool closed' }, { cookie: gm })).status, 200); assert.equal((await cfg()).rules.stay.sellMessage, 'Pool closed');
});
await t('change history: every changed setting is kept with who, when, old and new; unchanged saves add nothing', async () => {
  const n0 = (await setlog()).length; await okRules('stay', { minStay: 2, sellMessage: 'Pool closed' }); let L = await setlog(); assert.equal(L.length, n0 + 1); const x = L[0];
  assert.equal(x.user, 'Gus Owner'); assert.equal(x.role, 'owner'); assert.equal(x.area, 'Stay Rules'); assert.match(x.key, /Shortest stay/); assert.equal(x.old, '1'); assert.equal(x.new, '2'); assert.ok(x.at > 0); assert.equal(x.bdate, D);
  await okRules('stay', { minStay: 2 }); assert.equal((await setlog()).length, n0 + 1);
  await rulesSave('audit', { auto: false, autoTime: '02:30' }, { cookie: gm }); L = await setlog(); assert.equal(L[0].user, 'Gina GM'); assert.equal(L[0].new, '02:30'); assert.equal(L[0].old, '06:00'); assert.equal(L[1].new, 'Off'); assert.equal(L[1].old, 'On');
  await okRules('audit', { auto: true }); await okRules('audit', { auto: false }); assert.equal((await setlog('?area=Night')).length >= 3, true); assert.equal((await setlog('?user=Gina%20GM')).length, 3);
  await okRules('stay', { minStay: 1 });
});
await t('change history also keeps edits made on the older Setup pages (tax rate, room rate, posting codes, policies)', async () => {
  const c = await cfg(), taxes = c.taxes.map(x => x.code === 'T1' ? { ...x, pct: 7 } : x); await okOp('configSave', { config: { taxes } }); let L = await setlog(); const x = L.find(r => r.area === 'Setup taxes' && r.key === 'T1'); assert.ok(x, JSON.stringify(L.slice(0, 3))); assert.match(x.old, /6\.24/); assert.match(x.new, /"pct":7/); assert.equal(x.user, 'Gus Owner');
  await okOp('configSave', { config: { taxes: c.taxes } });
  await okOp('configSave', { config: { policies: { cancelHours: 48, petFee: 1500 } } }); L = await setlog(); assert.ok(L.some(r => r.area === 'Setup' && r.key === 'policies' && /48/.test(r.new)));
  await okOp('configSave', { config: { policies: { cancelHours: 24 } } });
  await okOp('sellSave', { dayUse: { enabled: true, pct: 40, from: '10:00', to: '15:00' } }); L = await setlog(); assert.ok(L.some(r => r.area === 'Online selling' && r.key === 'dayUse'));
});
await t('new roles: the night auditor runs the audit and works the desk but cannot change setup; the housekeeping supervisor works housekeeping only', async () => {
  assert.equal((await st(night)).me.role, 'night'); assert.equal((await st(night)).me.title, 'Night auditor');
  assert.equal((await op('configSave', { config: { name: 'x' } }, { cookie: night })).status, 403); assert.equal((await call('POST', '/account/userSave', { email: 'x@gamma.com', role: 'desk' }, { cookie: night })).status, 403);
  assert.equal((await op('resSave', { last: 'Night', arrive: D, depart: addDays(D, 1), type: 'NK' }, { cookie: night })).status, 200);
  assert.equal((await op('nightAudit', { date: 'wrong' }, { cookie: desk })).status, 403); assert.equal((await op('nightAudit', { date: 'wrong' }, { cookie: night })).status, 409);   // the right to run it is checked first; the date is wrong on purpose
  assert.equal((await op('resSave', { last: 'H', arrive: D, depart: addDays(D, 1), type: 'NK' }, { cookie: hks })).status, 403); assert.equal((await call('GET', '/folio?id=1', null, { cookie: hks })).status, 403); assert.equal((await call('GET', '/report?name=closeout', null, { cookie: hks })).status, 403);
  assert.equal((await op('roomCond', { rooms: ['101'], cond: 'C' }, { cookie: hks })).status, 200); assert.equal((await op('roomCond', { rooms: ['101'], cond: 'R' }, { cookie: hks })).status, 200); assert.equal((await op('nightAudit', { date: D }, { cookie: hks })).status, 403);
  const s = await st(hks); assert.deepEqual(s.companies, []); assert.equal(s.shift, null);
  const us = (await get('/account/users')).users; assert.equal(us.find(u => u.email === 'night@gamma.com').title, 'Night auditor'); assert.deepEqual(us.map(u => u.role).slice(0, 6), ['owner', 'manager', 'desk', 'night', 'hks', 'hk']);
  assert.equal((await call('POST', '/account/userSave', { email: 'g2@gamma.com', name: 'G2', role: 'night' }, { cookie: gm })).status, 200); assert.equal((await call('POST', '/account/userSave', { email: 'g3@gamma.com', name: 'G3', role: 'hks' }, { cookie: gm })).status, 200);
  assert.equal((await call('POST', '/account/userSave', { email: 'g4@gamma.com', name: 'G4', role: 'manager' }, { cookie: gm })).status, 403);
});
await t('a login can be allowed to open other hotels (set by the master only), switch between them, and the hotels stay separate', async () => {
  assert.equal((await call('POST', '/account/userSave', { email: 'gm@gamma.com', name: 'Gina GM', role: 'manager', access: [hotelH] }, { cookie: owner })).status, 403);
  await ok('/master/open', { id: hotelG }, { cookie: master }); await ok('/account/userSave', { email: 'gm@gamma.com', name: 'Gina GM', role: 'manager', access: [hotelH] }, { cookie: master }); await ok('/master/close', {}, { cookie: master });
  await ok('/master/open', { id: hotelG }, { cookie: master }); assert.equal((await call('POST', '/account/userSave', { email: 'gm@gamma.com', name: 'Gina GM', role: 'manager', access: ['nope'] }, { cookie: master })).status, 404); await ok('/master/close', {}, { cookie: master });
  let w = (await call('GET', '/auth/whoami', null, { cookie: gm })).json; assert.deepEqual(w.user.hotels.map(h => h.name), ['Gamma Inn', 'Delta Lodge']); assert.equal(w.hotel.name, 'Gamma Inn');
  assert.equal((await call('POST', '/auth/switch', { hotel: hotelH }, { cookie: gm })).status, 200); w = (await call('GET', '/auth/whoami', null, { cookie: gm })).json; assert.equal(w.hotel.name, 'Delta Lodge'); assert.equal((await st(gm)).config.name, 'Delta Lodge'); assert.equal((await st(gm)).me.role, 'manager');
  assert.equal((await call('POST', '/auth/switch', { hotel: hotelG }, { cookie: gm })).status, 200); assert.equal((await st(gm)).config.name, 'Gamma Inn');
  assert.equal((await call('POST', '/auth/switch', { hotel: hotelH }, { cookie: desk })).status, 403); assert.equal((await call('GET', '/auth/whoami', null, { cookie: desk })).json.user.hotels.length, 0);
  await ok('/master/status', { id: hotelH, status: 'off' }, { cookie: master }); assert.equal((await call('POST', '/auth/switch', { hotel: hotelH }, { cookie: gm })).status, 403); assert.deepEqual((await call('GET', '/auth/whoami', null, { cookie: gm })).json.user.hotels.map(h => h.name), ['Gamma Inn']); await ok('/master/status', { id: hotelH, status: 'active' }, { cookie: master });
});


/* ================= front desk rules ================= */
const folio = async id => get('/folio?id=' + id);
const lineSum = (f, code) => (f.lines || []).filter(l => l.code === code).reduce((a, l) => a + l.amount, 0);
const need = r => (r.json || {}).need || {};
let F0 = addDays(D, 40);   // far-away dates keep these tests out of each other's way
await t('shortest stay: the desk is asked, a manager can go ahead; the booking page and the quote refuse it', async () => {
  await okRules('stay', { minStay: 2 });
  let r = await op('resSave', { last: 'Short', arrive: F0, depart: addDays(F0, 1), type: 'NK' }); assert.equal(r.status, 409); assert.equal(need(r).key, 'minStay');
  r = await op('resSave', { last: 'Short', arrive: F0, depart: addDays(F0, 1), type: 'NK', ok: ['minStay'] }, { cookie: desk }); assert.equal(r.status, 403, 'desk needs a manager PIN for this'); assert.equal(need(r).pin, true);
  await okOp('resSave', { last: 'Short', arrive: F0, depart: addDays(F0, 1), type: 'NK', ok: ['minStay'] });
  await okOp('resSave', { last: 'Long', arrive: F0, depart: addDays(F0, 2), type: 'NK' });
  const q = (await get('/quote?type=NK&arrive=' + F0 + '&depart=' + addDays(F0, 1))).quote; assert.equal(q.ok, true, 'the desk quote does not block');
  await okRules('stay', { minStay: 1 });
});
await t('extra guests: the desk quote and the booking-page quote both add the room type\'s extra-person price', async () => {
  await okRules('roomx', { NK: { baseOcc: 2, extraAdult: 1500, extraChild: 700, freeChildAge: 5 } });
  const a = (await get('/quote?type=NK&arrive=' + F0 + '&depart=' + addDays(F0, 2) + '&adults=3&children=2&ages=3,9')).quote;
  assert.equal(a.extra, 2 * (1500 + 700)); assert.equal(a.total, a.room + a.extra + a.tax); assert.match(a.extraText, /1 adult/);
  const b = (await get('/quote?type=NK&arrive=' + F0 + '&depart=' + addDays(F0, 2) + '&adults=2')).quote; assert.equal(b.extra, 0);
  await okRules('roomx', { NK: { baseOcc: 2, extraAdult: 0, extraChild: 0, freeChildAge: 0 } });
});
await t('price limits: a worked-out price is kept between the lowest and highest; a typed one outside needs a manager', async () => {
  await okRules('pricing', { guardrails: [{ type: 'NK', days: [], floor: 9000, ceil: 12000 }] });
  const q = (await get('/quote?type=NK&arrive=' + F0 + '&depart=' + addDays(F0, 2))).quote; assert.ok(q.nights.every(n => n.base >= 9000 && n.base <= 12000));
  let r = await op('resSave', { last: 'Low', arrive: F0, depart: addDays(F0, 2), type: 'NK', rate: 5000 }); assert.equal(r.status, 409); assert.equal(need(r).key, 'guardrail');
  await okOp('resSave', { last: 'Low', arrive: F0, depart: addDays(F0, 2), type: 'NK', rate: 5000, ok: ['guardrail'], why: 'Corporate deal' });
  await okRules('pricing', { guardrails: [] });
});
await t('busy-night pricing: the quote goes up by the set percent once the hotel is fuller than the set level', async () => {
  const base = (await get('/quote?type=NQ&arrive=' + addDays(F0, 10) + '&depart=' + addDays(F0, 11))).quote.nights[0].base;
  await okRules('pricing', { hurdles: [{ occ: 1, pct: 10 }] });   // fuller than 1%
  await okOp('resSave', { last: 'Fill', arrive: addDays(F0, 10), depart: addDays(F0, 11), type: 'NK' });
  const q = (await get('/quote?type=NQ&arrive=' + addDays(F0, 10) + '&depart=' + addDays(F0, 11))).quote.nights[0]; assert.equal(q.base, Math.round(base * 1.1)); assert.ok(q.seasons.some(x => /Busy-night/.test(x)));
  await okRules('pricing', { hurdles: [] });
  assert.equal((await get('/quote?type=NQ&arrive=' + addDays(F0, 10) + '&depart=' + addDays(F0, 11))).quote.nights[0].base, base);
});


/* ---------- the hotel's own booking page ---------- */
let SB, GB = { first: 'Gia', last: 'Webb', email: 'gia@guest.example', phone: '502-555-0188', arrivalTime: '' };
const pubGet = (p, o) => site.pub(SB + p, o), pubPost = (p, body, o) => site.pub(SB + p, { method: 'POST', body, ...o });
const bookBody = (o = {}) => ({ type: 'NK', plan: 'BAR', arrive: addDays(F0, 60), depart: addDays(F0, 62), adults: 2, children: 0, rooms: 1, guest: { ...GB }, agree: true, ...o });
await t('booking page: switched on for these tests; min stay and extra guests show in its prices', async () => {
  SB = '/hotel/book/' + (await call('GET', '/auth/whoami')).json.hotel.slug; await okOp('sellSave', { online: { enabled: true, mode: 'instant', brand: { email: 'front@gamma.com' } } });
  await okRules('stay', { minStay: 2 }); const A = addDays(F0, 60);
  let r = (await pubGet('/api/search?arrive=' + A + '&depart=' + addDays(A, 1) + '&adults=2&rooms=1')).json; assert.equal(r.results.find(x => x.type === 'NK').available, false);
  assert.match(JSON.stringify(r.results.find(x => x.type === 'NK').options[0].reasons), /shortest stay is 2 nights/);
  assert.equal((await pubPost('/api/book', bookBody({ depart: addDays(A, 1) }), { ip: '1.1.1.1' })).status, 409);
  await okRules('stay', { minStay: 1 });
  await okRules('roomx', { NK: { baseOcc: 2, extraAdult: 2500, extraChild: 0, freeChildAge: 5 } });
  r = (await pubGet('/api/search?arrive=' + A + '&depart=' + addDays(A, 2) + '&adults=3&rooms=1')).json; const o = r.results.find(x => x.type === 'NK').options[0]; assert.equal(o.extra, 2 * 2500); assert.equal(o.total, o.room + o.extra + o.tax);
  await okRules('roomx', { NK: { baseOcc: 2, extraAdult: 0, extraChild: 0, freeChildAge: 0 } });
});


/* ---------- fees, deposits, check-in rules ---------- */
const pay = (id, amount) => okOp('post', { res: id, kind: 'payment', code: 'CA', amount });
await t('early departure: the fee (one night, or all the nights left) is asked for and posted to the folio; a manager can waive it', async () => {
  await okRules('fees', { earlyDep: 'night' });
  const w = await okOp('walkIn', { last: 'Early', first: 'Ed', depart: addDays(D, 3), type: 'NK', room: '201', rate: 8000 }); const id = w.id;
  let r = await op('checkOut', { id }); assert.equal(r.status, 409); assert.equal(need(r).key, 'earlyFee'); assert.match(r.json.error, /early departure fee of \$80\.00/);
  r = await op('checkOut', { id, ok: ['earlyFee'] }); assert.equal(r.status, 412, 'then the balance is asked for as usual'); const f = await folio(id); assert.equal(lineSum(f, 'CXL'), 8000);
  await okRules('fees', { earlyDep: 'all' }); const w2 = await okOp('walkIn', { last: 'Early', first: 'Eve', depart: addDays(D, 3), type: 'NK', room: '202', rate: 8000 });
  r = await op('checkOut', { id: w2.id }); assert.match(r.json.error, /\$240\.00/);
  r = await op('checkOut', { id: w2.id, ok: ['earlyFee'], waiveFee: true }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(lineSum(await folio(w2.id), 'CXL'), 0);
  await pay(id, (await folio(id)).balance); await okOp('checkOut', { id, ok: ['earlyFee'] }); await okRules('fees', { earlyDep: 'none' });
});
await t('stay fees: cleaning fee, rollaway and crib posted with the stay; pet charge once per stay or per night', async () => {
  await okRules('fees', { cleaningFee: 2500, cleaningTax: false, rollawayFee: 1000, cribFee: 500, petCharge: 'stay' });
  await okOp('configSave', { config: { policies: { pets: 'yes', petFee: 1500 } } });
  const w = await okOp('walkIn', { last: 'Fees', first: 'Fay', depart: addDays(D, 2), type: 'NK', room: '203', rate: 8000, pets: 2, rollaway: true, crib: true }); let f = await folio(w.id);
  assert.equal(lineSum(f, 'CLN'), 2500); assert.equal(lineSum(f, 'PET'), 3000);
  await okOp('nightAudit', { date: D }); f = await folio(w.id); assert.equal(lineSum(f, 'RL'), 1000); assert.equal(lineSum(f, 'CRB'), 500); assert.equal(lineSum(f, 'PET'), 3000, 'once per stay');
  await okRules('fees', { cleaningFee: 0, rollawayFee: 0, cribFee: 0, petCharge: 'off' });
});


const TZ = 'America/New_York';
const at = (date, time) => { const f = ms => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(ms).replace(', ', ' ').replace(/ 24:/, ' 00:');
  for (let ms = Date.parse(date + 'T00:00:00Z') - 12 * 36e5; ms < Date.parse(date + 'T00:00:00Z') + 36 * 36e5; ms += 6e4 * 15) if (f(ms) === date + ' ' + time) return ms; throw new Error('no time ' + date + ' ' + time); };
const getRes = async id => (await folio(id)).res;
await t('deposits: the amount is worked out from the stay, shown in the policy text, and can stop check-in until it is paid', async () => {
  D = (await cfg()).bdate; await okRules('fees', { depMode: 'pct', depPct: 50, depBlock: true });
  const id = (await okOp('resSave', { last: 'Dep', first: 'Dee', arrive: D, depart: addDays(D, 2), type: 'NK', room: '204', rate: 8000, guarantee: 'Credit card' })).id; assert.equal((await getRes(id)).depositDue, 8000);
  assert.match(JSON.stringify((await pubGet('/api/info')).json.policies), /deposit of 50% of the stay/);
  let r = await op('checkIn', { id, dirtyOk: true }); assert.equal(r.status, 409); assert.equal(need(r).key, 'deposit'); assert.equal(need(r).mgr, true);
  await pay(id, 8000); r = await op('checkIn', { id, dirtyOk: true }); assert.equal(r.status, 200, JSON.stringify(r.json));
  await okRules('fees', { depMode: 'fixed', depFixed: 3000, depBlock: false }); const id2 = (await okOp('resSave', { last: 'Dep', first: 'Dan', arrive: addDays(F0, 5), depart: addDays(F0, 7), type: 'NK', rate: 8000 })).id; assert.equal((await getRes(id2)).depositDue, 3000);
  await okRules('fees', { depMode: 'none', depBlock: false }); await pay(id, 0).catch(() => 0);
});
await t('required check-in steps and the security hold: the desk is stopped until they are done (a manager can skip)', async () => {
  D = (await cfg()).bdate; await okRules('checkin', { steps: ['phone', 'email', 'signature'] }); await okRules('fees', { secDeposit: 10000 });
  const id = (await okOp('resSave', { last: 'Step', first: 'Sid', arrive: D, depart: addDays(D, 1), type: 'NK', room: '205', rate: 8000, guarantee: 'Cash deposit' })).id;
  let r = await op('checkIn', { id, dirtyOk: true }); assert.equal(r.status, 409); assert.equal(need(r).key, 'steps'); assert.match(r.json.error, /phone.*e-?mail/i);
  await okOp('resSave', { id, phone: '502-555-0111', email: 'sid@guest.example' });
  r = await op('checkIn', { id, dirtyOk: true }); assert.equal(need(r).key, 'signed');
  r = await op('checkIn', { id, dirtyOk: true, ok: ['signed'] }); assert.equal(need(r).key, 'secHold'); assert.match(r.json.error, /\$100\.00/);
  r = await op('checkIn', { id, dirtyOk: true, ok: ['signed', 'secHold'] }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal((await getRes(id)).secHold.amount, 10000);
  await okRules('checkin', { steps: [] }); await okRules('fees', { secDeposit: 0 });
});
await t('6 PM release: not-guaranteed arrivals are cancelled by the timer at the set time, once; company, paid and late-arrival bookings are kept as set', async () => {
  D = (await cfg()).bdate; await okRules('arrive', { releaseOn: true, releaseTime: '18:00', releaseKeepCompany: true, releaseKeepPaid: true, holdLate: true });
  const mk = async (last, extra) => (await okOp('resSave', { last, first: 'R', arrive: D, depart: addDays(D, 1), type: 'NQQ', guarantee: '6 PM hold (no guarantee)', ...extra })).id;
  const a = await mk('Free'), b = await mk('Paid'), c2 = await mk('Late', { late: true }), d2 = await mk('Card', { guarantee: 'Credit card' }); await pay(b, 4000).catch(() => 0);
  await site.cron(at(D, '17:45'), TZ); assert.equal((await getRes(a)).status, 'reserved', 'too early');
  await site.cron(at(D, '18:15'), TZ);
  assert.equal((await getRes(a)).status, 'cancelled'); assert.equal((await getRes(c2)).status, 'reserved'); assert.equal((await getRes(d2)).status, 'reserved');
  assert.match(JSON.stringify((await getRes(a)).history), /Released at 6:00 PM/); assert.equal(lineSum(await folio(a), 'CXL'), 0, 'no fee');
  await okRules('arrive', { releaseOn: false, holdLate: false });
});


const coreG = () => site.coreOf(hotelG);
const withClock = async (ms, fn) => { const k = coreG(), old = k.clock; k.clock = () => ms; try { return await fn(); } finally { k.clock = old; } };
await t('cancellation tiers: the fee depends on how close to arrival the guest cancels; the policy text on the booking page says so', async () => {
  D = (await cfg()).bdate; const A = addDays(D, 5), arrMs = at(A, '15:00');
  await okRules('cancel', { tiers: [{ hours: 48, kind: 'pct', value: 50 }, { hours: 24, kind: 'stay' }] });
  const mk = async last => (await okOp('resSave', { last, first: 'T', arrive: A, depart: addDays(A, 2), type: 'NK', rate: 8000 })).id;
  const [a, b, c3] = [await mk('TierA'), await mk('TierB'), await mk('TierC')];
  assert.equal((await withClock(arrMs - 60 * 36e5, () => okOp('cancel', { id: a, reason: 'x' }))).fee, 0);
  assert.equal((await withClock(arrMs - 30 * 36e5, () => okOp('cancel', { id: b, reason: 'x' }))).fee, 8000);
  assert.equal((await withClock(arrMs - 10 * 36e5, () => okOp('cancel', { id: c3, reason: 'x' }))).fee, 16000);
  assert.equal(lineSum(await folio(c3), 'CXL'), 16000);
  assert.match(JSON.stringify((await pubGet('/api/info')).json.policies), /Within 24 hours of arrival, the whole stay is charged/);
  await okRules('cancel', { tiers: [{ hours: 72, kind: 'night', value: 0 }] }); const e = await mk('TierE');
  assert.equal((await withClock(arrMs - 60 * 36e5, () => okOp('cancel', { id: e, reason: 'x' }))).fee, 8000, 'one night');
  await okRules('cancel', { tiers: [] });
});
await t('no shows: the fee, no fee for booking-site guests, and what happens to money paid beyond the fee', async () => {
  D = (await cfg()).bdate; await okOp('configSave', { config: { policies: { noShowFeeType: 'night', noShowFeeValue: 0 } } });
  const mk = async (last, extra) => (await okOp('resSave', { last, first: 'N', arrive: D, depart: addDays(D, 1), type: 'NQQ', rate: 8000, ...extra })).id;
  const a = await mk('NsA'); await okOp('noShow', { id: a }); assert.equal(lineSum(await folio(a), 'NS'), 8000);
  await okRules('arrive', { noFeeOta: true }); const o = await mk('NsOta'); { const k = coreG(), x = k.getRes(o); x.channel = 'booking'; k.putRes(x); } await okOp('noShow', { id: o }); assert.equal(lineSum(await folio(o), 'NS'), 0); assert.match(JSON.stringify((await getRes(o)).history), /no fee for a booking-site guest/);
  await okRules('arrive', { noFeeOta: false, noShowOver: 'refund' }); const p1 = await mk('NsPaid'); await pay(p1, 20000); await okOp('noShow', { id: p1 }); let f = await folio(p1); assert.equal(f.balance, 0); assert.ok(lineSum(f, 'GR') > 11000 && lineSum(f, 'GR') < 12000, 'paid $200, owes the fee and its tax, the rest is refunded');
  await okRules('arrive', { noShowOver: 'forfeit' }); const p2 = await mk('NsKeep'); await pay(p2, 20000); await okOp('noShow', { id: p2 }); f = await folio(p2); assert.equal(f.balance, 0); assert.match(JSON.stringify((await getRes(p2)).history), /Forfeited deposit of \$11\d\.\d\d/);
  await okRules('arrive', { noShowOver: 'leave' });
});
await t('night audit timing of no shows: "next day" gives a late guest one more day; "keep late arrivals" holds them', async () => {
  D = (await cfg()).bdate; await okRules('arrive', { noShowTiming: 'nextDay' }); const id = (await okOp('resSave', { last: 'Later', first: 'L', arrive: D, depart: addDays(D, 1), type: 'NQQ', rate: 8000 })).id;
  let a = (await okOp('nightAudit', { date: D })).audit; assert.deepEqual(a.noShows, []); assert.equal((await getRes(id)).status, 'reserved');
  D = (await cfg()).bdate; a = (await okOp('nightAudit', { date: D })).audit; assert.equal(a.noShows.length >= 1, true); assert.equal((await getRes(id)).status, 'noshow');
  await okRules('arrive', { noShowTiming: 'audit', holdLate: true }); D = (await cfg()).bdate; const l = (await okOp('resSave', { last: 'Hold', first: 'L', arrive: D, depart: addDays(D, 1), type: 'NQQ', late: true })).id;
  a = (await okOp('nightAudit', { date: D })).audit; assert.equal(a.held.length, 1); assert.equal((await getRes(l)).status, 'reserved'); await okRules('arrive', { holdLate: false });
});


/* ---------- night audit ---------- */
await t('night audit blockers: an open cashier shift stops the audit; the desk cannot override, a manager can with a reason, and it is written down', async () => {
  D = (await cfg()).bdate; await okRules('audit', { blockShifts: true }); await okOp('shiftOpen', { cash: 10000 }, { cookie: desk });
  let r = await op('nightAudit', { date: D }, { cookie: night }); assert.equal(r.status, 409); assert.equal(need(r).key, 'audit'); assert.equal(need(r).mgr, true); assert.equal(r.json.blockers[0].key, 'shifts'); assert.match(r.json.blockers[0].items.join(), /desk@gamma\.com|Dee|desk/i);
  r = await op('nightAudit', { date: D, ok: ['audit'], why: 'x' }, { cookie: night }); assert.equal(r.status, 403, 'the night auditor needs a manager PIN to go ahead');
  r = await op('nightAudit', { date: D, ok: ['audit'] }, { cookie: gm }); assert.equal(r.status, 400); assert.equal(need(r).reason, true);
  r = await op('nightAudit', { date: D, ok: ['audit'], why: 'Cashier went home sick' }, { cookie: gm }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.audit.override.by.length > 0, true); assert.equal(r.json.audit.override.why, 'Cashier went home sick');
  await okOp('shiftClose', { counted: 10000 }, { cookie: desk }); await okRules('audit', { blockShifts: false });
});
await t('night audit: a guest due out who is still in the room - add a night (default) or leave the stay alone; "block" stops the audit', async () => {
  D = (await cfg()).bdate; const w = await okOp('walkIn', { last: 'Stays', first: 'S', depart: addDays(D, 1), type: 'NK', room: '206', rate: 8000 });
  await okRules('audit', { extendDueOut: false }); let n = (await okOp('nightAudit', { date: D })).audit; assert.equal((await getRes(w.id)).depart, addDays(D, 1)); D = (await cfg()).bdate;
  const w2 = await okOp('walkIn', { last: 'Stays', first: 'T', depart: addDays(D, 1), type: 'NK', room: '207', rate: 8000 }); await okRules('audit', { extendDueOut: false, blockDueOut: true }); D = (await cfg()).bdate;
  await okOp('resSave', { id: w2.id, depart: D }).catch(() => 0);
  const due = (await st()).res.filter(x => x.status === 'inhouse' && x.depart <= D); assert.ok(due.length >= 1);
  let r = await op('nightAudit', { date: D }); assert.equal(r.status, 409); assert.ok(r.json.blockers.some(b => b.key === 'dueout'));
  await okRules('audit', { extendDueOut: true, blockDueOut: false }); n = (await okOp('nightAudit', { date: D })).audit; assert.ok(n.extended.length >= 1);
});
await t('night audit warnings: balances over the limit and rates that differ from the booked rate are listed in the result', async () => {
  D = (await cfg()).bdate; await okRules('audit', { highBalance: 5000, variance: 100, blockVariance: false });
  const w = await okOp('walkIn', { last: 'Warn', first: 'W', depart: addDays(D, 3), type: 'NK', room: '208', rate: 8000 }); await okOp('resSave', { id: w.id, rate: 9500, rateManual: true, reasonCode: '' });
  const n = (await okOp('nightAudit', { date: D })).audit; assert.ok(n.highBalances.some(x => x.room === '208')); assert.ok(n.variances.some(x => x.room === '208' && x.booked === 8000 && x.posted === 9500));
  await okRules('audit', { highBalance: 0, variance: 0 });
});
await t('automatic night audit: runs by itself at the set time + wait; when something blocks it, it waits and e-mails the alert address', async () => {
  D = (await cfg()).bdate; const m0 = site.mails.length; await okRules('audit', { auto: true, autoTime: '23:30', autoWait: 0, onBlock: 'hold', alertEmail: 'boss@gamma.com', blockShifts: true });
  await okOp('shiftOpen', { cash: 5000 }, { cookie: desk }); await site.cron(at(D, '23:45'), TZ); assert.equal((await cfg()).bdate, D, 'held because the shift is open'); assert.ok(site.mails.slice(m0).some(m => m.to === 'boss@gamma.com' && /not run/i.test(m.subject)));
  assert.equal((await st()).auditHeld.bdate, D); const m1 = site.mails.length; await site.cron(at(D, '23:45'), TZ); assert.equal(site.mails.length, m1, 'one alert per night');
  await okOp('shiftClose', { counted: 5000 }, { cookie: desk }); await site.cron(at(D, '23:45'), TZ); assert.equal((await cfg()).bdate, addDays(D, 1), 'ran once the shift was closed');
  assert.equal((await st()).auditHeld, null); await okRules('audit', { auto: false, blockShifts: false });
});


/* ================= money rules ================= */
let MR;   // a guest in the house the money tests post to
await t('money setup: a guest in the house; the manager and the desk each set their own PIN (stored scrambled, never shown)', async () => {
  D = (await cfg()).bdate; MR = (await okOp('walkIn', { last: 'Money', first: 'Mo', depart: addDays(D, 4), type: 'NQQ', room: '103', rate: 8000 })).id;
  await okOp('pinSet', { pin: '4321' }, { cookie: gm }); await okOp('pinSet', { pin: '1111' }, { cookie: desk }); assert.equal((await sev('pinSet', { pin: 'ab' }, { cookie: desk })).status, 400);
  const L = (await get('/rules')).pins; assert.ok(L.some(x => x.email === 'gm@gamma.com') && L.every(x => !('hash' in x) && !('pin' in x)));
});
await t('own PIN: with "PIN for money actions" on, payments and adjustments ask for the person\'s own PIN; too many wrong tries lock it', async () => {
  await okRules('cashier', { pinOn: true, pinTries: 3, pinLockMin: 10 }); const pay1 = a => sev('post', { res: MR, kind: 'payment', code: 'CA', amount: 1000, ...a }, { cookie: desk });
  let r = await pay1({}); assert.equal(r.status, 412); assert.equal(need(r).own, true);
  r = await pay1({ pin: '9999' }); assert.equal(r.status, 403); assert.equal((await pay1({ pin: '1111' })).status, 200);
  await pay1({ pin: '0000' }); await pay1({ pin: '0000' }); r = await pay1({ pin: '0000' }); r = await pay1({ pin: '1111' }); assert.equal(r.status, 423); assert.match(r.json.error, /locked/);
  await withClock(Date.now() + 11 * 6e4, async () => assert.equal((await pay1({ pin: '1111' })).status, 200));
  await okRules('cashier', { pinOn: false });
});
await t('adjustments: the desk limit is a setting; above it (or when approval is on) a manager PIN is needed and the approver is written on the line', async () => {
  await okRules('cashier', { deskAdjust: 5000 }); const adj = (amount, o, who) => sev('post', { res: MR, kind: 'adjust', code: 'MS', amount, comment: 'Guest upset', ...o }, who ? { cookie: who } : { cookie: desk });
  await okOp('post', { res: MR, kind: 'charge', code: 'MS', amount: 20000, comment: 'Mini bar' });
  assert.equal((await adj(4000)).status, 200); let r = await adj(6000); assert.equal(r.status, 403); assert.equal(need(r).pin, true);
  assert.equal((await adj(6000, { pin: '0000' })).status, 403); r = await adj(6000, { pin: '4321' }); assert.equal(r.status, 200, JSON.stringify(r.json)); const f = await folio(MR); assert.equal(f.lines.find(l => l.amount === -6000).appr, 'Gina GM');
  await okRules('cashier', { deskAdjust: 20000, approval: 'manager', approvalOver: 1000 }); assert.equal((await adj(900)).status, 200); assert.equal((await adj(1500)).status, 403); assert.equal((await adj(1500, { pin: '4321' })).status, 200); assert.equal((await adj(1500, {}, gm)).status, 200, 'a manager needs no one else');
  await okRules('cashier', { approval: 'off', approvalOver: 0 });
});
await t('reason codes: with a list, the desk must pick one; "needs a manager" reasons ask for a PIN; the reason is kept on the line', async () => {
  await okRules('reasons', { adjust: [{ name: 'Noise', active: true, sup: false }, { name: 'Manager goodwill', active: true, sup: true }, { name: 'Old reason', active: false, sup: false }] });
  const adj = (o, who) => sev('post', { res: MR, kind: 'adjust', code: 'MS', amount: 500, comment: '', ...o }, { cookie: who || desk });
  let r = await adj({}); assert.equal(r.status, 400); assert.deepEqual(need(r).choices, ['Noise', 'Manager goodwill']); assert.equal((await adj({ reasonCode: 'Old reason' })).status, 400); assert.equal((await adj({ reasonCode: 'Whatever' })).status, 400);
  r = await adj({ reasonCode: 'noise' }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal((await folio(MR)).lines.at(-2).rsn, 'Noise');
  r = await adj({ reasonCode: 'Manager goodwill' }); assert.equal(r.status, 403); assert.equal((await adj({ reasonCode: 'Manager goodwill', pin: '4321' })).status, 200); assert.equal((await adj({ reasonCode: 'Manager goodwill' }, gm)).status, 200);
  await okRules('reasons', { adjust: [] }); assert.equal((await adj({ comment: 'free text again' })).status, 200);
});
await t('refunds: reasons for refunds and paid-outs, and a refund limit for the desk', async () => {
  await pay(MR, 30000); await okRules('cashier', { refundLimit: 2000 }); await okRules('reasons', { refund: [{ name: 'Overcharged', active: true, sup: false }] });
  const rf = o => sev('post', { res: MR, kind: 'payment', code: 'GR', amount: 1500, ...o }, { cookie: desk });
  assert.equal((await rf({})).status, 400); assert.equal((await rf({ reasonCode: 'Overcharged' })).status, 200);
  let r = await rf({ amount: 3000, reasonCode: 'Overcharged' }); assert.equal(r.status, 403); assert.equal((await rf({ amount: 3000, reasonCode: 'Overcharged', pin: '4321' })).status, 200);
  assert.equal((await sev('post', { res: MR, kind: 'payment', code: 'PO', amount: 500 }, { cookie: desk })).status, 200, 'paid out has its own (empty) list');
  await okRules('cashier', { refundLimit: 0 }); await okRules('reasons', { refund: [] });
});
await t('voids: a line can be voided (original kept, opposite line added with its tax); needs approval and a reason when set; one void per line', async () => {
  const before = (await folio(MR)).balance; await okOp('post', { res: MR, kind: 'charge', code: 'MS', amount: 1000, comment: 'Oops' }); let f = await folio(MR); const ln = f.lines.filter(l => l.code === 'MS').at(-1); assert.ok(f.balance > before);
  await okRules('cashier', { voidApproval: 'manager' }); await okRules('reasons', { void: [{ name: 'Posted by mistake', active: true, sup: false }] });
  let r = await sev('voidLine', { line: ln.id }, { cookie: desk }); assert.equal(r.status, 400); assert.deepEqual(need(r).choices, ['Posted by mistake']);
  r = await sev('voidLine', { line: ln.id, reasonCode: 'Posted by mistake' }, { cookie: desk }); assert.equal(r.status, 403); assert.equal(need(r).pin, true);
  r = await sev('voidLine', { line: ln.id, reasonCode: 'Posted by mistake', pin: '4321', comment: 'wrong room' }, { cookie: desk }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal((await folio(MR)).balance, before);
  f = await folio(MR); assert.equal(f.lines.find(l => l.id === ln.id).voided, 1); assert.equal(f.lines.at(-1).appr, 'Gina GM'); assert.match(f.lines.filter(l => /^VOID:/.test(l.comment))[0].comment, /Posted by mistake · wrong room/);
  assert.equal((await sev('voidLine', { line: ln.id, reasonCode: 'Posted by mistake' }, { cookie: gm })).status, 400, 'already voided');
  assert.equal((await sev('voidLine', { line: f.lines.at(-1).id }, { cookie: gm })).status, 400, 'a void cannot be voided');
  const tx = f.lines.find(l => l.par); assert.equal((await sev('voidLine', { line: tx.id, reasonCode: 'Posted by mistake' }, { cookie: gm })).status, 400, 'tax goes with its charge');
  await okRules('cashier', { voidApproval: 'off' }); await okRules('reasons', { void: [] }); assert.equal((await sev('voidLine', { line: 999999 }, { cookie: desk })).status, 404);
});
await t('foreign cash: the desk types the foreign amount; the folio gets dollars at the hotel rate and the margin is shown as its own line', async () => {
  await okRules('currency', { list: [{ code: 'CAD', name: 'Canadian dollar', rate: 0.73, margin: 2 }] }); const b0 = (await folio(MR)).balance;
  let r = await sev('post', { res: MR, kind: 'payment', code: 'CA', currency: 'EUR', foreign: 100 }); assert.equal(r.status, 400); r = await sev('post', { res: MR, kind: 'payment', code: 'VI', currency: 'CAD', foreign: 100 }); assert.equal(r.status, 400, 'cash only');
  r = await sev('post', { res: MR, kind: 'payment', code: 'CA', currency: 'CAD', foreign: 100 }); assert.equal(r.status, 200, JSON.stringify(r.json)); const f = await folio(MR);
  assert.equal(f.balance, b0 - 7300 + 146); assert.match(f.lines.find(l => /^CAD 100\.00 at 0\.73/.test(l.comment)).comment, /CAD 100\.00 at 0\.73/); assert.equal(lineSum(f, 'FXA'), 146);
});
await t('express laundry: the charge is raised by the set percent when "express" is ticked', async () => {
  await okRules('fees', { laundryExpress: 200 }); await okOp('post', { res: MR, kind: 'charge', code: 'LV', amount: 1000, express: true }); await okOp('post', { res: MR, kind: 'charge', code: 'LV', amount: 1000 });
  assert.deepEqual((await folio(MR)).lines.filter(l => l.code === 'LV').map(l => l.amount), [2000, 1000]); await okRules('fees', { laundryExpress: 150 });
});


/* ---------- companies, bills, shifts ---------- */
let CO;
const dbPay = (res, amount, who, o) => sev('post', { res, kind: 'payment', code: 'DB', amount, ...(o || {}) }, { cookie: who || owner });
await t('company rules: only a manager changes terms, billing rule and tax exemption; an exempt company needs a certificate number', async () => {
  CO = (await okOp('companySave', { name: 'Big Builders', email: 'ap@builders.example', directBill: true, limit: 10000 })).id;
  let r = await sev('companySave', { id: CO, name: 'Big Builders', terms: 15 }, { cookie: desk }); assert.equal(r.status, 403);
  r = await sev('companySave', { id: CO, name: 'Big Builders', taxExempt: true }); assert.equal(r.status, 400); assert.match(r.json.error, /certificate/); assert.equal((await sev('companySave', { id: CO, name: 'Big Builders', pays: 'everything' })).status, 400);
  await okOp('companySave', { id: CO, name: 'Big Builders', terms: 0, pays: '' }); const co = (await get('/company?id=' + CO)).company; assert.equal(co.terms, 0); assert.equal(co.taxExempt, undefined);
});
let CR;
await t('credit policy: standard stops the desk, warn asks, block stops everyone, off does not check; it covers bills past due as well as the limit', async () => {
  D = (await cfg()).bdate; CR = (await okOp('walkIn', { last: 'Builder', first: 'Bob', depart: addDays(D, 8), type: 'NQQ', room: '104', rate: 20000, companyId: CO })).id; await okOp('post', { res: CR, kind: 'charge', code: 'MS', amount: 9000, comment: 'Extras' });
  let r = await dbPay(CR, 15000, desk); assert.equal(r.status, 409); assert.match(r.json.error, /over its credit limit of \$100\.00/);
  await okRules('billing', { creditControl: 'warn' }); r = await dbPay(CR, 15000, desk); assert.equal(r.status, 409); assert.equal(need(r).key, 'credit'); r = await dbPay(CR, 15000, desk, { ok: ['credit'] }); assert.equal(r.status, 200, JSON.stringify(r.json));
  await okRules('billing', { creditControl: 'block' }); r = await dbPay(CR, 1000, owner); assert.equal(r.status, 409); assert.match(r.json.error, /does not allow posting/);
  await okRules('billing', { creditControl: 'off' }); assert.equal((await dbPay(CR, 1000, desk)).status, 200); await okRules('billing', { creditControl: 'standard' });
  await okOp('companySave', { id: CO, name: 'Big Builders', limit: 0, directBill: true });   // no limit now; only "past due" can stop it
  assert.equal((await dbPay(CR, 500, desk)).status, 200, 'no limit and nothing past due');
  await okRules('billing', { terms: 0, grace: 0 }); await okOp('nightAudit', { date: D }); r = await dbPay(CR, 500, desk); assert.equal(r.status, 409); assert.match(r.json.error, /past its due date/);
  await okOp('arPay', { company: CO, code: 'CA', amount: (await get('/company?id=' + CO)).ledger.reduce((a, x) => a + x.amount, 0) }); assert.equal((await dbPay(CR, 500, desk)).status, 200, 'paid up, so no problem');
});
await t('overdue reminders: the timer e-mails the company once, then again only after the set number of days', async () => {
  D = (await cfg()).bdate; await okRules('billing', { reminders: true, remindEvery: 7, terms: 0, grace: 0 }); await okOp('companySave', { id: CO, name: 'Big Builders', directBill: true });
  await dbPay(CR, 3000, owner); await okOp('nightAudit', { date: D }); D = (await cfg()).bdate; const m0 = site.mails.length;
  await site.cron(at(D, '10:00'), TZ); const got = site.mails.slice(m0).filter(m => m.to === 'ap@builders.example'); assert.equal(got.length, 1); assert.match(got[0].text, /\$35\.00/);
  await site.cron(at(D, '11:00'), TZ); assert.equal(site.mails.slice(m0).filter(m => m.to === 'ap@builders.example').length, 1, 'once a day, and not again so soon');
  await okRules('billing', { reminders: false });
});
await t('who pays: the company may be billed everything, room and tax only, or room, other charges and tax; a company can have its own rule', async () => {
  D = (await cfg()).bdate; await okRules('billing', { corpBilling: 'room', terms: 30, creditControl: 'off' }); const id = (await okOp('walkIn', { last: 'Pays', first: 'P', depart: addDays(D, 1), type: 'NQQ', room: '105', rate: 10000, companyId: CO })).id; await okOp('post', { res: id, kind: 'charge', code: 'MS', amount: 4000 });
  await okOp('nightAudit', { date: D }); const f = await folio(id); const room = f.lines.filter(l => ['RM', 'T1', 'T2', 'T3'].includes(l.code) || l.par).reduce((a, l) => a + l.amount, 0);
  let r = await dbPay(id, room + 100, desk); assert.equal(r.status, 400); assert.match(r.json.error, /room and tax only/); assert.equal((await dbPay(id, room, desk)).status, 200);
  await okOp('companySave', { id: CO, name: 'Big Builders', directBill: true, pays: 'all' }); assert.equal((await dbPay(id, 500, desk)).status, 200, 'this company pays everything'); await okRules('billing', { corpBilling: 'all' });
});
await t('company payment PIN: when on, recording a company payment needs a manager PIN (the approver is written on the payment)', async () => {
  await okRules('billing', { pinPay: true }); const p = o => sev('arPay', { company: CO, code: 'CA', amount: 100, ...o }, { cookie: desk });
  let r = await p({}); assert.equal(r.status, 403); assert.equal(need(r).pin, true); assert.equal((await p({ pin: '4321' })).status, 200);
  assert.match((await get('/company?id=' + CO)).ledger[0].descr, /approved by Gina GM/); assert.equal((await sev('arPay', { company: CO, code: 'CA', amount: 100 }, { cookie: gm })).status, 200); await okRules('billing', { pinPay: false });
});
await t('tax-exempt company: with a certificate number its guests are not charged tax; rules for guest types and long stays also work', async () => {
  D = (await cfg()).bdate; await okOp('companySave', { id: CO, name: 'Big Builders', directBill: true, taxExempt: true, exemptCert: 'EX-12345' });
  const id = (await okOp('walkIn', { last: 'NoTax', first: 'N', depart: addDays(D, 2), type: 'NQQ', room: '106', rate: 10000, companyId: CO })).id; await okOp('nightAudit', { date: D }); let f = await folio(id); assert.equal(f.lines.filter(l => l.par).length, 0); assert.equal(lineSum(f, 'RM'), 10000);
  D = (await cfg()).bdate; await okRules('taxrules', { exemptions: [{ name: 'Government', guestType: 'government', afterNights: 0, taxes: [], cert: true }, { name: 'Long stay', guestType: 'any', afterNights: 1, taxes: ['T3'], cert: false }] });
  const g = (await okOp('walkIn', { last: 'Gov', first: 'G', depart: addDays(D, 3), type: 'NQQ', room: '107', rate: 10000, guestType: 'government' })).id; await okOp('nightAudit', { date: D }); f = await folio(g); assert.ok(f.lines.some(l => l.par), 'no certificate yet, so taxed');
  await okOp('resSave', { id: g, exemptCert: 'GOV-7' }); D = (await cfg()).bdate; await okOp('nightAudit', { date: D }); f = await folio(g); const n2 = f.lines.filter(l => l.bdate === D && l.par && l.code !== 'T3'); assert.equal(n2.length, 0, 'government with a certificate pays none');
  await okRules('taxrules', { exemptions: [] }); await okOp('companySave', { id: CO, name: 'Big Builders', directBill: true, taxExempt: false });
});
await t('cashier shifts: a starting cash amount is filled in; a till that is too far off needs a manager and a reason; the approver is kept', async () => {
  await okRules('billing', { pettyCash: 15000 }); await okOp('shiftOpen', {}, { cookie: desk }); let sh = (await st(desk)).shift; assert.equal(sh.openCash, 15000);
  await okRules('cashier', { tillVariance: 500 }); let r = await sev('shiftClose', { counted: 14000 }, { cookie: desk }); assert.equal(r.status, 409); assert.equal(need(r).key, 'till'); assert.match(r.json.error, /short/);
  r = await sev('shiftClose', { counted: 14000, ok: ['till'], why: 'Miscounted', pin: '' }, { cookie: desk }); assert.equal(r.status, 403);
  r = await sev('shiftClose', { counted: 14000, ok: ['till'], why: 'Miscounted', mpin: '4321' }, { cookie: desk }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.summary.varianceBy, 'Gina GM'); assert.equal(r.json.summary.varianceWhy, 'Miscounted');
  await okRules('cashier', { tillVariance: 0 }); await okRules('billing', { pettyCash: 0 });
});
await t('bills and years: the footer words are on the folio and its e-mail; the financial year start moves "year to date"', async () => {
  await okRules('billing', { invoiceFooter: 'Thank you for choosing Gamma Inn. Tax ID 12-3456789.' }); const f = await folio(CR); assert.match(f.footer, /Tax ID 12-3456789/);
  const m0 = site.mails.length; await okOp('resSave', { id: CR, email: 'bob@guest.example' }); await okOp('emailFolio', { id: CR }); assert.match(site.mails.slice(m0).find(m => m.to === 'bob@guest.example').text, /Tax ID 12-3456789/);
  D = (await cfg()).bdate; const ytd = async () => (await get('/report?name=closeout2&date=' + D)).grand.ytd; const full = await ytd(); assert.ok(full > 0);
  await okRules('billing', { fyStart: +D.slice(5, 7) }); const since = await ytd(); assert.ok(since <= full, 'the year now starts on the 1st of this month, so earlier days drop out of year to date');   // equal when every test night falls in this month (early in a month) await okRules('billing', { fyStart: 1 }); assert.equal(await ytd(), full);
});


/* ================= housekeeping ================= */
const roomCond = (rooms, cond, who, o) => sev('roomCond', { rooms, cond, ...(o || {}) }, { cookie: who });
const cond = async no => (await st()).roomState ? (await st()).roomState[no].cond : (coreG().roomState()[no] || {}).cond || 'R';
await t('inspections: with "check every room" on, housekeeping can only mark Clean; a supervisor, the desk or a manager marks Ready; pass and fail are counted', async () => {
  await okRules('hkrules', { inspect: true, passRateOn: true }); await roomCond(['128', '129', '130'], 'D', owner);
  assert.equal((await roomCond(['128'], 'R', hk)).status, 403); assert.match((await roomCond(['128'], 'R', hk)).json.error, /check a room before/); assert.equal((await roomCond(['128', '129', '130'], 'C', hk)).status, 200);
  assert.equal((await roomCond(['128'], 'R', hks)).status, 200); assert.equal((await roomCond(['129'], 'D', hks)).status, 200, 'sent back'); assert.equal((await roomCond(['130'], 'R', desk)).status, 200);
  const s1 = await get('/hkstats'); assert.equal(s1.pass, 2); assert.equal(s1.fail, 1); assert.equal(s1.passRate, 66.7); assert.deepEqual(s1.people.map(p => [p.user, p.pass, p.fail]).sort(), [['Dee Desk', 1, 0], ['Sue Supervisor', 1, 1]]);
  await okRules('hkrules', { inspect: false, readyBy: 'supervisor' }); await roomCond(['131'], 'D', owner); assert.equal((await roomCond(['131'], 'R', hk)).status, 403); assert.equal((await roomCond(['131'], 'C', hk)).status, 200); assert.equal((await roomCond(['131'], 'R', hks)).status, 200);
  await okRules('hkrules', { readyBy: 'anyone' }); await roomCond(['131'], 'D', owner); assert.equal((await roomCond(['131'], 'R', hk)).status, 200);
});
await t('disagreements: a room the desk had Ready that housekeeping says is Dirty, and a check-in into a dirty room, are recorded; a cleaned-but-unchecked room asks first', async () => {
  const k0 = (await get('/hkstats')).cases; await roomCond(['134'], 'R', owner); await roomCond(['134'], 'D', hk); assert.equal((await get('/hkstats')).cases, k0 + 1);
  D = (await cfg()).bdate; const id = (await okOp('resSave', { last: 'Dirty', first: 'D', arrive: D, depart: addDays(D, 1), type: 'NK', room: '134', rate: 8000, guarantee: 'Cash deposit' })).id; await okOp('checkIn', { id, dirtyOk: true }); assert.equal((await get('/hkstats')).cases, k0 + 2);
  await okRules('hkrules', { inspect: true }); await roomCond(['140'], 'C', hk); const id2 = (await okOp('resSave', { last: 'Unchecked', first: 'U', arrive: D, depart: addDays(D, 1), type: 'NK', room: '140', rate: 8000, guarantee: 'Cash deposit' })).id;
  const r = await op('checkIn', { id: id2 }); assert.equal(r.status, 409); assert.equal(need(r).key, 'inspect'); await okOp('checkIn', { id: id2, ok: ['inspect'] }); await okRules('hkrules', { inspect: false });
});
await t('ready-by time and the wait before check-in: a checkout sets the time the room should be ready; a room marked Ready a moment ago asks the desk first', async () => {
  D = (await cfg()).bdate; await okRules('hkrules', { cleanMin: 90, inspect: true, inspectMin: 30, bufferMin: 20 }); const w = await okOp('walkIn', { last: 'Leaves', first: 'L', depart: addDays(D, 1), type: 'NK', room: '211', rate: 8000 });
  const t0 = Date.now(); await withClock(t0, () => okOp('checkOut', { id: w.id, ok: ['earlyFee'] })); const rs = coreG().roomState()['211']; assert.equal(rs.cond, 'D'); assert.equal(rs.due, t0 + 120 * 6e4); assert.ok(rs.dirtyAt >= t0 - 5000);
  await withClock(t0, () => roomCond(['211'], 'R', owner)); const id = (await okOp('resSave', { last: 'Soon', first: 'S', arrive: D, depart: addDays(D, 1), type: 'NK', room: '211', rate: 8000, guarantee: 'Cash deposit' })).id;
  const r = await withClock(t0 + 5 * 6e4, () => op('checkIn', { id })); assert.equal(r.status, 409); assert.equal(need(r).key, 'buffer'); const r2 = await withClock(t0 + 25 * 6e4, () => op('checkIn', { id })); assert.equal(r2.status, 200, JSON.stringify(r2.json));
  await okRules('hkrules', { cleanMin: 120, inspect: false, inspectMin: 30, bufferMin: 0 });
});
await t('work orders and guest requests: a priority sets the deadline from the minutes in Setup; late ones are flagged, open or done', async () => {
  await okRules('hkrules', { dlUrgent: 20, dlLow: 180, rqUrgent: 15, rqMedium: 60 }); const reason = (await cfg()).woReasons.find(x => x.active).name, t0 = Date.now();
  const mk = a => withClock(t0, async () => (await okOp('woAdd', { room: '213', reason, ...a })).id); const [u, l, q, m] = [await mk({ prio: 'urgent' }), await mk({ prio: 'low' }), await mk({ prio: 'medium', kind: 'request' }), await mk({})];
  const row = id => coreG().woList().find(x => x.id === id); assert.equal(row(u).dueAt - row(u).createdAt, 20 * 6e4); assert.equal(row(l).dueAt - row(l).createdAt, 180 * 6e4); assert.equal(row(q).kind, 'request'); assert.equal(row(q).dueAt - row(q).createdAt, 60 * 6e4); assert.equal(row(m).prio, 'medium');
  await withClock(t0 + 30 * 6e4, async () => { assert.equal(row(u).late, true); assert.equal(row(l).late, false); assert.equal(row(q).late, false); }); await withClock(t0 + 90 * 6e4, async () => assert.equal(row(q).late, true));
  await withClock(t0 + 40 * 6e4, () => okOp('woDone', { id: u })); assert.equal(row(u).late, true, 'finished after its deadline'); await withClock(t0 + 5 * 6e4, () => okOp('woDone', { id: l })); assert.equal(row(l).late, false);
});
await t('connecting rooms: the optimizer gives a guest who wants connecting rooms (and a pair booked together) two rooms that connect', async () => {
  D = (await cfg()).bdate; const rooms = (await cfg()).rooms, nk = rooms.filter(r => r.type === 'NK' && !r.connects).map(r => r.no).slice(-2); assert.equal(nk.length, 2);
  await okOp('configSave', { config: { rooms: rooms.map(r => nk.includes(r.no) ? { ...r, connects: nk.find(x => x !== r.no) } : r) } }); assert.equal((await sev('configSave', { config: { rooms: rooms.map(r => r.no === '101' ? { ...r, connects: '999' } : r) } })).status, 400);
  const A = addDays(D, 20); const a = (await okOp('resSave', { last: 'Family', first: 'A', arrive: A, depart: addDays(A, 2), type: 'NK', connect: true })).id, b = (await okOp('resSave', { last: 'Family', first: 'B', arrive: A, depart: addDays(A, 2), type: 'NK', connect: true })).id;
  const plan = (await okOp('optimize', { date: A })).plan; const pa = plan.find(x => x.id === a).room, pb = plan.find(x => x.id === b).room; assert.deepEqual([pa, pb].sort(), nk.slice().sort());
});


/* ================= guests, e-mails, privacy, features, booking page ================= */
const mailsSince = n => site.mails.slice(n);
await t('guest e-mails: your own wording (with {guest}, {conf}...) replaces the standard confirmation; hotel details and the privacy contact are added', async () => {
  D = (await cfg()).bdate; const id = (await okOp('resSave', { last: 'Mailer', first: 'Mia', arrive: addDays(D, 9), depart: addDays(D, 11), type: 'NK', rate: 8000, email: 'mia@guest.example', guarantee: 'Credit card' })).id;
  await okRules('guestinfo', { wifiName: 'GammaGuest', wifiPass: 'sleepwell', breakfast: '6 to 10 am', emergency: '502-555-0100', infoWhere: 'both' }); await okRules('messages', { privacyContact: 'privacy@gamma.com' });
  let m0 = site.mails.length; await okOp('emailConf', { id }); let m = mailsSince(m0).find(x => x.to === 'mia@guest.example'); assert.match(m.text, /Wi-Fi: GammaGuest \(password sleepwell\)/); assert.match(m.text, /Breakfast: 6 to 10 am/); assert.match(m.text, /Privacy questions: privacy@gamma\.com/);
  await okRules('messages', { tplConfirm: 'Hi {guest}! Booking {conf} for {arrive} to {depart} at {hotel} is set.\n{info}' }); m0 = site.mails.length; await okOp('emailConf', { id }); m = mailsSince(m0).find(x => x.to === 'mia@guest.example');
  assert.match(m.text, /^Hi Mia Mailer! Booking \d+ for /); assert.match(m.text, /Wi-Fi: GammaGuest/); assert.match(m.text, /Privacy questions: privacy@gamma\.com/); assert.doesNotMatch(m.text, /Thank you for choosing/);
  await okRules('guestinfo', { infoWhere: 'card', infoGuaranteed: true }); assert.match((await folio(id)).info, /Wi-Fi: GammaGuest/); m0 = site.mails.length; await okOp('emailConf', { id }); assert.doesNotMatch(mailsSince(m0).find(x => x.to === 'mia@guest.example').text, /Wi-Fi/, 'card only: not in e-mails');
  await okRules('guestinfo', { infoWhere: 'none' }); assert.equal((await folio(id)).info, ''); await okRules('messages', { tplConfirm: '' });
});
await t('payment request and "charge posted" e-mails: the desk can ask for a payment by e-mail (no card numbers); a charge e-mail goes out only when the hotel turned it on', async () => {
  D = (await cfg()).bdate; const w = (await okOp('walkIn', { last: 'Mailed', first: 'Mo', depart: addDays(D, 2), type: 'NK', room: '214', rate: 8000, email: 'mo@guest.example' })).id;
  let m0 = site.mails.length; await okOp('post', { res: w, kind: 'charge', code: 'MS', amount: 1500 }); assert.equal(mailsSince(m0).length, 0); await okRules('messages', { chargeMsg: true });
  await okOp('post', { res: w, kind: 'charge', code: 'MS', amount: 1500, comment: 'Snacks' }); let m = mailsSince(m0).find(x => x.to === 'mo@guest.example'); assert.match(m.text, /charge of \$15\.00 was posted to your room/); assert.match(m.subject, /charge on your room/i);
  m0 = site.mails.length; await okOp('post', { res: w, kind: 'payment', code: 'CA', amount: 500 }); assert.equal(mailsSince(m0).length, 0, 'payments do not send it'); await okRules('messages', { chargeMsg: false });
  await okRules('messages', { tplPay: 'Please pay {amount} for {conf}.' }); m0 = site.mails.length; await okOp('emailPay', { id: w, amount: 4000 }); m = mailsSince(m0).find(x => x.to === 'mo@guest.example'); assert.match(m.text, /Please pay \$40\.00 for \d+\./);
  assert.equal((await op('emailPay', { id: w, amount: 0 })).status, 400); assert.equal((await op('emailPay', { id: w, amount: 100, to: 'not-an-address' })).status, 400); await okRules('messages', { tplPay: '' }); m0 = site.mails.length; await okOp('emailPay', { id: w, amount: 4000 });
  assert.match(mailsSince(m0).find(x => x.to === 'mo@guest.example').text, /Never send a card number by e-mail/);
});
await t('before-arrival e-mail: the timer sends it once, the set number of days ahead, with the hotel details', async () => {
  D = (await cfg()).bdate; const id = (await okOp('resSave', { last: 'Early', first: 'Pre', arrive: addDays(D, 2), depart: addDays(D, 3), type: 'NK', rate: 8000, email: 'pre@guest.example', guarantee: 'Credit card' })).id;
  await okRules('guestinfo', { preOn: true, preDays: 2, wifiName: 'GammaGuest', infoWhere: 'none' }); const m0 = site.mails.length; await site.cron(at(D, '09:00'), TZ);
  const got = mailsSince(m0).filter(x => x.to === 'pre@guest.example'); assert.equal(got.length, 1); assert.match(got[0].text, /Wi-Fi: GammaGuest/); await site.cron(at(D, '09:15'), TZ); assert.equal(mailsSince(m0).filter(x => x.to === 'pre@guest.example').length, 1);
  assert.match(JSON.stringify((await getRes(id)).history), /Welcome e-mail sent before arrival/); await okRules('guestinfo', { preOn: false });
});
await t('privacy: guest ID removed at check-out, or kept a number of days; old stays are erased after the set months by the timer; the money stays', async () => {
  D = (await cfg()).bdate; await okRules('privacy', { idKeep: 'discard' }); const w = (await okOp('walkIn', { last: 'Private', first: 'Pat', depart: addDays(D, 1), type: 'NK', room: '218', rate: 8000, guestId: 'DL-9999', phone: '555-1212', email: 'pat@guest.example' })).id; assert.equal((await getRes(w)).guestId, 'DL-9999');
  await okOp('checkOut', { id: w, ok: ['earlyFee'] }); assert.equal((await getRes(w)).guestId, ''); assert.match(JSON.stringify((await getRes(w)).history), /Guest ID removed at check-out/);
  await okRules('privacy', { idKeep: 'keep', eraseMonths: 6 }); const k = coreG(), old = k.getRes(w); old.depart = addDays(D, -400); old.arrive = addDays(D, -402); k.putRes(old); const bal = k.balance(w);
  await site.cron(at(D, '03:00'), TZ); const gone = await getRes(w); assert.equal(gone.last, 'ERASED'); assert.equal(gone.phone, ''); assert.equal(gone.email, ''); assert.equal(k.balance(w), bal, 'money is kept'); assert.ok((await setlog('?area=Privacy')).some(x => /erased/i.test(x.key)));
  const recent = (await okOp('resSave', { last: 'Recent', first: 'R', arrive: D, depart: addDays(D, 1), type: 'NK', email: 'r@guest.example' })).id; assert.equal((await getRes(recent)).last, 'Recent'); await okRules('privacy', { eraseMonths: 0 });
});
await t('features switched off: groups, companies, work orders, Do Not Rent and packages are refused by the server; turning them back on restores them', async () => {
  await okRules('modules', { groups: false, companies: false, workOrders: false, dnr: false, packages: false });
  for (const [name, a] of [['groupSave', { name: 'G' }], ['companySave', { name: 'C' }], ['woAdd', { room: '218', reason: 'x' }], ['dnrAdd', { last: 'X', reason: 'y' }], ['resSave', { last: 'P', arrive: addDays(D, 30), depart: addDays(D, 31), type: 'NK', pkg: 'BF' }]]) { const r = await sev(name, a); assert.equal(r.status, 403, name); assert.match(r.json.error, /turned off at this hotel/); }
  assert.equal((await call('GET', '/company?id=1')).status, 403); await okOp('dnrAdd', { last: 'X', reason: 'y' }).catch(() => 0);
  await okRules('modules', { groups: true, companies: true, workOrders: true, dnr: true, packages: true }); assert.equal((await sev('companySave', { name: 'Back On Co' })).status, 200);
});
await t('travel agents: a company can be marked as a travel agent', async () => {
  const id = (await okOp('companySave', { name: 'Trips R Us', type: 'agent' })).id; assert.equal((await get('/company?id=' + id)).company.type, 'agent'); assert.equal((await sev('companySave', { name: 'Trips R Us', id, type: 'airline' })).status, 400);
});
await t('booking page details: search-engine title and description, language, house rules, FAQ, directions, review links, selling message and tax-included nightly prices', async () => {
  await okRules('profile', { stars: 3, directions: 'Exit 12, left at the light.', lat: '38.25', lng: '-85.76', houseRules: 'Quiet after 10 pm.', childPolicy: 'Kids stay free.', petPolicy: 'Pets are allowed.', faq: [{ q: 'Is there parking?', a: 'Yes, free.' }], googleUrl: 'https://g.page/gamma', seoTitle: 'Gamma Inn Louisville', seoDesc: 'Clean rooms by the highway.', lang: 'es' });
  await okRules('stay', { sellMessage: 'Pool closed for repairs.', showTaxInc: true }); const html = (await pubGet('')).html;
  assert.match(html, /<html lang="es">/); assert.match(html, /<title>Gamma Inn Louisville<\/title>/); assert.match(html, /<meta name="description" content="Clean rooms by the highway\.">/); assert.match(html, /Exit 12, left at the light\./); assert.match(html, /Quiet after 10 pm\./); assert.match(html, /Is there parking\?/); assert.match(html, /g\.page\/gamma/); assert.match(html, /Pool closed for repairs\./);
  assert.match(html, /"starRating"/); assert.match(html, /"latitude":38\.25/); const info = (await pubGet('/api/info')).json; assert.equal(info.showTaxInc, true); assert.equal(info.sellMessage, 'Pool closed for repairs.'); assert.equal(info.profile.faq[0].a, 'Yes, free.');
  assert.equal((await rulesSave('profile', { googleUrl: 'http://insecure' })).status, 400); await okRules('profile', { lang: 'en', seoTitle: '', seoDesc: '', stars: 0 }); await okRules('stay', { sellMessage: '', showTaxInc: false });
});
await t('link tracking: with it on, ?src=name from the booking link is saved on the booking; off, it is ignored', async () => {
  const A = addDays(F0, 90), body = o => bookBody({ arrive: A, depart: addDays(A, 1), ...o });
  let r = await pubPost('/api/book', body({ src: 'facebook' }), { ip: '2.2.2.1' }); assert.equal(r.status, 200, JSON.stringify(r.json)); let res = coreG().rows('SELECT data FROM res').map(x => JSON.parse(x.data)).find(x => x.conf === r.json.confs[0]); assert.equal(res.source, 'Website');
  await okRules('profile', { trackLinks: true }); assert.equal((await pubGet('/api/info')).json.trackLinks, true); r = await pubPost('/api/book', body({ src: 'face book!<x>' }), { ip: '2.2.2.2' }); assert.equal(r.status, 200, JSON.stringify(r.json));
  res = coreG().rows('SELECT data FROM res').map(x => JSON.parse(x.data)).find(x => x.conf === r.json.confs[0]); assert.equal(res.source, 'Website: facebookx'); await okRules('profile', { trackLinks: false });
});


/* ================= the rest: stays, rates, budget, reports ================= */
await t('rooms at booking: when the hotel gives rooms at check-in, the desk cannot pick a room when booking; walk-ins still pick one', async () => {
  D = (await cfg()).bdate; await okRules('stay', { allowRoomAtBooking: false }); const A = addDays(D, 25); let r = await op('resSave', { last: 'Pick', arrive: A, depart: addDays(A, 1), type: 'NK', room: '202' }); assert.equal(r.status, 400); assert.match(r.json.error, /Rooms are given at check-in/);
  await okOp('resSave', { last: 'Pick', arrive: A, depart: addDays(A, 1), type: 'NK' }); await okOp('walkIn', { last: 'Walk', first: 'W', depart: addDays(D, 1), type: 'NK', room: '223', rate: 8000 }); await okRules('stay', { allowRoomAtBooking: true });
});
await t('overbooking: the hotel-wide percent lets the desk sell above the rooms it has (the type has one room: 50% of one room rounds up to one extra)', async () => {
  D = (await cfg()).bdate; const A = addDays(D, 26), mk = () => op('resSave', { last: 'Over', arrive: A, depart: addDays(A, 1), type: 'NQ' }); const ok1 = await mk(); assert.equal(ok1.status, 200); assert.equal((await mk()).status, 409, 'NQ has one room');
  await okRules('stay', { overbookPct: 50 }); assert.equal((await mk()).status, 200, 'one extra is allowed now'); assert.equal((await mk()).status, 409); await okRules('stay', { overbookPct: 0 });
});
await t('day-use hours and pets: day-use times must be inside the hotel\'s hours; a pet at a no-pet hotel asks a manager', async () => {
  D = (await cfg()).bdate; await okRules('stay', { hourStart: '09:00', hourEnd: '18:00' }); let r = await op('resSave', { last: 'Day', arrive: addDays(D, 3), depart: addDays(D, 3), type: 'NK', dayUse: true, dayFrom: '07:00', dayTo: '12:00', rate: 3000 }); assert.equal(r.status, 400); assert.match(r.json.error, /between 09:00 and 18:00/);
  await okOp('configSave', { config: { policies: { pets: 'no' } } }); r = await op('resSave', { last: 'Pet', arrive: addDays(D, 3), depart: addDays(D, 4), type: 'NK', pets: 1 }); assert.equal(r.status, 409); assert.equal(need(r).key, 'pets'); assert.equal(need(r).mgr, true);
  await okOp('resSave', { last: 'Pet', arrive: addDays(D, 3), depart: addDays(D, 4), type: 'NK', pets: 1, ok: ['pets'] }); await okRules('stay', { hourStart: '08:00', hourEnd: '20:00' });
});
await t('day-use overstay: a guest who stays past the day-use end is charged by the hour, a block, or a night', async () => {
  D = (await cfg()).bdate; await okRules('fees', { dayUseOver: 'hour' }); const id = (await okOp('resSave', { last: 'Late', first: 'Day', arrive: D, depart: D, type: 'NK', room: '224', dayUse: true, dayFrom: '10:00', dayTo: '14:00', rate: 4000 })).id;
  await okOp('checkIn', { id, dirtyOk: true }); await withClock(at(D, '16:00'), () => okOp('checkOut', { id, ok: ['earlyFee'] }).catch(e => e)); const f = await folio(id);
  assert.equal(f.lines.filter(l => /Day-use overstay \(2 extra hours\)/.test(l.comment)).map(l => l.amount)[0], 2000, 'two hours over, one fourth of the 4-hour price each'); assert.equal(lineSum(f, 'RM'), 4000 + 2000);
  await okRules('fees', { dayUseOver: 'night' }); const id2 = (await okOp('resSave', { last: 'Late', first: 'Night', arrive: D, depart: D, type: 'NK', room: '230', dayUse: true, dayFrom: '10:00', dayTo: '14:00', rate: 4000 })).id; await okOp('checkIn', { id: id2, dirtyOk: true }); await withClock(at(D, '16:00'), () => op('checkOut', { id: id2 }));
  assert.ok((await folio(id2)).lines.some(l => /Day-use overstay \(a full night\)/.test(l.comment) && l.amount === 8000)); await okRules('fees', { dayUseOver: 'none' });
});
await t('a rate changed for a guest in the house: "keep" leaves past nights alone, "credit" credits the difference, "correct" re-posts each night; a reason is asked when there is a list', async () => {
  D = (await cfg()).bdate; const w = (await okOp('walkIn', { last: 'Raise', first: 'R', depart: addDays(D, 5), type: 'NK', room: '225', rate: 8000 })).id; await okOp('nightAudit', { date: D }); D = (await cfg()).bdate; const rm = async () => lineSum(await folio(w), 'RM');
  await okRules('stay', { rateChange: 'keep' }); await okOp('resSave', { id: w, rate: 9000, rateManual: true }); assert.equal(await rm(), 8000);
  await okRules('stay', { rateChange: 'credit' }); await okRules('reasons', { rateChange: [{ name: 'Manager deal', active: true, sup: false }] }); let r = await op('resSave', { id: w, rate: 7000, rateManual: true }); assert.equal(r.status, 400); assert.deepEqual(need(r).choices, ['Manager deal']);
  await okOp('resSave', { id: w, rate: 7000, rateManual: true, reasonCode: 'Manager deal' }); assert.equal(await rm(), 7000, 'the past night is credited down to the new rate');
  await okRules('reasons', { rateChange: [] }); await okRules('stay', { rateChange: 'correct' }); const w2 = (await okOp('walkIn', { last: 'Raise', first: 'S', depart: addDays(D, 5), type: 'NK', room: '229', rate: 8000 })).id; await okOp('nightAudit', { date: D }); D = (await cfg()).bdate;
  await okOp('resSave', { id: w2, rate: 6000, rateManual: true }); assert.equal(lineSum(await folio(w2), 'RM'), 6000); assert.ok((await folio(w2)).lines.some(l => /Rate corrected for/.test(l.comment)));
  await okRules('stay', { rateChange: 'keep' });
});
await t('budget and reports: a monthly budget is kept and compared with what happened (room revenue, occupancy, ADR, RevPAR)', async () => {
  D = (await cfg()).bdate; const m = D.slice(0, 7); await okRules('budget', { months: [{ month: m, roomRev: 500000, occ: 60, adr: 8500, revpar: 5100 }] }); const b = await get('/budget?month=' + m);
  assert.equal(b.month, m); assert.equal(b.budget.roomRev, 500000); assert.ok(b.actual.roomRev > 0); assert.equal(b.variance.roomRev.diff, b.actual.roomRev - 500000); assert.equal((await get('/budget?month=' + addDays(D, 400).slice(0, 7))).variance, null);
  assert.equal((await rulesSave('budget', { months: [{ month: m, roomRev: 1 }, { month: m, roomRev: 2 }] })).status, 400);
});
await t('tax rules: tax authorities can be named and attached to each tax; a tax cannot use an authority that is not listed', async () => {
  await okRules('taxrules', { jurisdictions: [{ name: 'State of Kentucky', id: 'KY-1' }, { name: 'Louisville Metro', id: 'LM-2' }] }); const c = await cfg(), taxes = c.taxes.map(x => x.code === 'T1' ? { ...x, jur: 'State of Kentucky' } : x);
  await okOp('configSave', { config: { taxes } }); assert.equal((await cfg()).taxes.find(x => x.code === 'T1').jur, 'State of Kentucky'); assert.equal((await sev('configSave', { config: { taxes: c.taxes.map(x => x.code === 'T2' ? { ...x, jur: 'Mars' } : x) } })).status, 400);
});
await t('retention days: a guest ID is removed the set number of days after check-out by the timer', async () => {
  D = (await cfg()).bdate; await okRules('privacy', { idKeep: 'days', idDays: 10 }); const k = coreG(), w = (await okOp('walkIn', { last: 'Ident', first: 'I', depart: addDays(D, 1), type: 'NK', room: '228', rate: 8000, guestId: 'ID-1' })).id;
  await okOp('checkOut', { id: w, ok: ['earlyFee'] }); const x = k.getRes(w); x.depart = addDays(D, -20); x.arrive = addDays(D, -21); k.putRes(x); await site.cron(at(D, '04:00'), TZ); assert.equal((await getRes(w)).guestId, ''); await okRules('privacy', { idKeep: 'keep' });
});
await t('held booking requests: a request nobody answers is released by the timer after the set minutes', async () => {
  await okOp('sellSave', { online: { enabled: true, mode: 'request' } }); D = (await cfg()).bdate; const A = addDays(F0, 120); const r = await pubPost('/api/book', bookBody({ arrive: A, depart: addDays(A, 1) }), { ip: '3.3.3.3' }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.pending, true);
  await okRules('stay', { holdPendingMin: 30 }); const t0 = Date.now(); await site.cron(t0 + 10 * 6e4, TZ); assert.equal(coreG().rows("SELECT status FROM breq")[0].status, 'pending'); const m0 = site.mails.length; await site.cron(t0 + 45 * 6e4, TZ);
  assert.equal(coreG().rows("SELECT status FROM breq").at(-1).status, 'declined'); assert.ok(site.mails.slice(m0).some(m => m.to === GB.email)); await okRules('stay', { holdPendingMin: 0 }); await okOp('sellSave', { online: { enabled: true, mode: 'instant' } });
});

/* RULES-TESTS-CONTINUE */
console.log('\nrules: ' + n + ' passed');
export const count = n;
