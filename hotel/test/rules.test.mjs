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
  assert.equal(R.stay.minStay, 1); assert.equal(R.arrive.releaseOn, false); assert.equal(R.fees.earlyDep, 'none'); assert.equal(R.audit.auto, false); assert.equal(R.audit.extendDueOut, true); assert.equal(R.cashier.pinOn, false); assert.equal(R.cashier.deskAdjust, 20000);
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
  await rulesSave('audit', { auto: true, autoTime: '02:30' }, { cookie: gm }); L = await setlog(); assert.equal(L[0].user, 'Gina GM'); assert.equal(L[0].new, '02:30'); assert.equal(L[0].old, '03:00'); assert.equal(L[1].new, 'On'); assert.equal(L[1].old, 'Off');
  await okRules('audit', { auto: false }); assert.equal((await setlog('?area=Night')).length >= 3, true); assert.equal((await setlog('?user=Gina%20GM')).length, 3);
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

/* RULES-TESTS-CONTINUE */
console.log('\nrules: ' + n + ' passed');
export const count = n;
