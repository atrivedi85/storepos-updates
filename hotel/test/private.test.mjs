// Private hotels (owner approved Dec 22 2026): the seller (master login) cannot open a private hotel or see its guests or numbers,
// unless that hotel's own owner lets support in. Every lock here is proven by trying it as the master and expecting a refusal.
// The list of what is allowed and refused is cloud/src/hotel-private.js and docs/hotel-private-locks.md.
// Runs by itself:  node --no-warnings hotel/test/private.test.mjs "$PWD"      and also at the end of api.test.mjs.  Every name here is made up.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo, { privateByDefault: true }); const { addDays } = site;
const HP = await import(repo + '/cloud/src/hotel-private.js');

const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (cookie, method, p, body, extra) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie, ...(extra || {}) }); return { ...r, token: tokOf(r) }; };
const post = (c, p, body, extra) => call(c, 'POST', p, body || {}, extra);
const get = (c, p) => call(c, 'GET', p, null);
const ok = async (c, p, body, extra) => { const r = await post(c, p, body, extra); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const okGet = async (c, p) => { const r = await get(c, p); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r.json; };
const op = (c, name, a) => post(c, '/op', { op: name, a: a || {} });
const okOp = async (c, name, a) => { const r = await op(c, name, a); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
const lastLink = to => linkToken([...site.mails].reverse().find(m => m.to === to && /[?&]t=/.test(m.text)).text);
const refused = async (promise, code, what) => { const r = await promise; assert.equal(r.status, code, what + ': ' + r.status + ' ' + JSON.stringify(r.json).slice(0, 200)); return r; };
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

let M, O, DESK, H, D, resId, OP, P2;   // master, owner, front desk, the private hotel, its business date
const GUEST = 'Secretguest';
const whoami = async c => (await okGet(c, '/auth/whoami'));
const visits = async () => (await okGet(O, '/account/privacy')).visits;
const rows = async () => (await okGet(M, '/master/hotels')).hotels;
const row = async id => (await rows()).find(h => h.id === id);
const letIn = hours => ok(O, '/account/supportOpen', { hours: hours || 1 });
const stop = () => ok(O, '/account/supportClose');
const openAsSupport = async () => { await letIn(1); await ok(M, '/master/open', { id: H }); };

await t('setup: a new hotel is private; the master gets no link once the owner\'s e-mail went out', async () => {
  await ok('', '/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true });
  M = (await ok('', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' })).token;
  await ok(M, '/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' });
  const r = await ok(M, '/master/hotelSave', { name: 'Quiet Inn', ownerName: 'Olive Owner', ownerEmail: 'olive@quiet.com', template: 'ky55' }); H = r.json.id;
  assert.equal(r.json.sent, true); assert.equal(r.json.link, undefined, 'the master never sees the link');
  assert.equal((await row(H)).private, true); assert.equal((await row(H)).supportUntil, 0);
  O = (await ok('', '/auth/reset', { token: lastLink('olive@quiet.com'), password: 'oliveowner123' })).token;
  const w = await whoami(O); assert.equal(w.hotel.private, true); assert.equal(w.hotel.support, null); assert.equal(w.hotel.privacyAck, false); assert.equal(w.hotel.aiOk, false);
  D = (await okGet(O, '/state')).config.bdate;
  const a = await okOp(O, 'resSave', { last: GUEST, first: 'Gail', email: 'gail@guest.example', arrive: D, depart: addDays(D, 1), type: 'NK', room: '102', rate: 8000 }); resId = a.id;
  const u = await ok(O, '/account/userSave', { email: 'desk@quiet.com', name: 'Dee Desk', role: 'desk' }); assert.ok(u.json.link, 'the hotel\'s own owner does get the staff link');
  DESK = (await ok('', '/auth/reset', { token: linkToken(u.json.link), password: 'deskpassword1' })).token;
});

await t('privacy pop-up: only the owner answers it; staff and the master cannot', async () => {
  await refused(post(DESK, '/account/privacyAck'), 403, 'desk'); await refused(get(DESK, '/account/privacy'), 403, 'desk reads');
  await refused(post(DESK, '/account/supportOpen', { hours: 1 }), 403, 'desk lets support in');
  await ok(O, '/account/privacyAck'); assert.equal((await whoami(O)).hotel.privacyAck, true);
  await refused(post(O, '/account/supportOpen', { hours: 500 }), 400, 'hours');
});

await t('the master cannot open it: not by Open, not in his lists, and the hotel routes answer nothing', async () => {
  const r = await refused(post(M, '/master/open', { id: H }), 403, 'open'); assert.match(r.json.error, /private/);
  assert.equal((await whoami(M)).hotel, null);
  for (const p of ['/state', '/folio?id=' + resId, '/report?name=journal', '/backup/download']) assert.notEqual((await get(M, p)).status, 200, p);
  const ov = await okGet(M, '/auth/overview').catch(() => null);
  const wide = await get(M, '/overview'); assert.ok(!JSON.stringify(wide.json).includes('Quiet Inn'), 'Owner view / widget'); assert.ok(!ov || !JSON.stringify(ov).includes('Quiet Inn'));
  const acc = await site.dir.handle({ method: 'GET', path: '/internal/access', query: { email: 'me@seller.com' }, internal: true, origin: 'http://localhost' });
  assert.ok(!acc.json.hotels.some(h => h.id === H), 'My account / TrivediAI');
});

await t('only the owner opens the door: with the grant the master is in, Stop throws him out on the very next request', async () => {
  await openAsSupport();
  const w = await whoami(M); assert.equal(w.hotel.id, H); assert.equal(w.user.master, true); assert.ok(w.hotel.support.until > Date.now());
  assert.ok((await row(H)).supportUntil > Date.now()); assert.ok(JSON.stringify(await okGet(M, '/state')).includes(GUEST), 'support can help');
  await stop();
  await refused(get(M, '/state'), 400, 'after Stop'); assert.equal((await whoami(M)).hotel, null);
  await refused(post(M, '/master/open', { id: H }), 403, 'open again');
});

await t('the time runs out by itself and is written down', async () => {
  await openAsSupport();
  const h = site.dir.hotel(H); h.support.until = Date.now() - 1000; site.dir.saveHotel(h);
  await refused(get(M, '/state'), 400, 'after the time'); await refused(op(M, 'roomCond', { rooms: ['102'], cond: 'D' }), 400, 'a change after the time');
  const kinds = (await visits()).map(v => v.kind); for (const k of ['grant', 'open', 'revoke', 'expired']) assert.ok(kinds.includes(k), k + ' in ' + kinds);
});

await t('the master\'s switches and "what existing hotels have" stay: the DELETE switch is off and support cannot delete a stay', async () => {
  await openAsSupport();
  assert.equal((await okGet(M, '/state')).masterFlags.payDelete, false);
  await refused(op(M, 'deleteStay', { id: resId }), 403, 'deleteStay');
});

await t('inside a visit: nothing that outlives it or takes data away', async () => {
  const bad = [['permsSave', { email: 'desk@quiet.com', role: 'desk', can: { setup: true } }], ['pinSet', { pin: '1234' }], ['pinReset', { email: 'desk@quiet.com' }], ['rulesSave', { page: 'audit', values: {} }],
    ['emailConf', { id: resId, to: 'me@seller.com' }], ['emailFolio', { id: resId, to: 'me@seller.com' }], ['emailPay', { id: resId, amount: 10, to: 'me@seller.com' }], ['auditMailSend', { to: 'me@seller.com' }],
    ['alertsGet', {}], ['alertsSave', { mail: true }], ['alertsTest', {}], ['chatPushSub', { sub: {} }], ['chatPushKey', {}], ['kioskStart', {}], ['kioskSet', {}], ['cardPairNew', {}], ['cardTermSave', {}], ['cardStart', {}],
    ['icalNew', { kind: 'type', key: 'NK' }], ['feedSave', {}], ['chSave', {}], ['pcSend', { id: resId }], ['activityCsv', {}], ['restorePreview', {}], ['restoreRun', {}], ['importRun', {}],
    ['mailOwnSave', { user: 'me@seller.com', pass: 'x' }], ['mailOwnTest', {}], ['mailOwnClear', {}], ['aiConsent', { on: true }], ['channexConsent', { on: true }], ['gmReply', {}], ['aNewThingNobodyListed', {}]];
  for (const [name, a] of bad) await refused(op(M, name, a), 403, name);
  for (const p of ['/backup/info', '/backup/download', '/backup/nightly?day=' + D, '/feeds', '/card/setup', '/kiosk/info', '/privacy/info', '/ailearn', '/overview/one', '/pcfile?id=1&kind=id', '/pcfile?id=1&kind=aiid']) await refused(get(M, p), 403, p);
  for (const p of ['/ai/read', '/assist/ask', '/ai/catchup', '/voice/transcribe', '/gm/suggest', '/unifi/save', '/unifi/test', '/unifi/code', '/assist/vote']) await refused(post(M, p, {}), 403, p);
  for (const p of ['/account/userSave', '/account/userPassword', '/account/userEmail', '/account/userInvite', '/account/accessRole', '/account/accessRemove', '/account/password', '/account/recovery'])
    await refused(post(M, p, { email: 'desk@quiet.com', password: 'taken-over-123', newEmail: 'me2@seller.com', name: 'x', role: 'desk' }), 403, p);
  for (const p of ['/account/supportOpen', '/account/supportClose', '/account/privacyAck', '/account/setupHide']) await refused(post(M, p, { hours: 24 }), 403, p);
  await refused(get(M, '/account/privacy'), 403, 'visit list');
});

await t('inside a visit: no new e-mail address can be slipped in, and secret links are taken out of what support sees', async () => {
  await refused(op(M, 'resSave', { id: resId, email: 'me@seller.com' }), 403, 'guest e-mail swapped');
  await refused(op(M, 'configSave', { config: { auditMail: { on: true, to: 'me@seller.com' } } }), 403, 'report address');
  await refused(op(M, 'companySave', { name: 'Acme', email: 'me@seller.com' }), 403, 'company e-mail');
  await okOp(M, 'resSave', { id: resId, email: 'gail@guest.example', notes: 'helped by support' });
  const core = site.coreOf(H), r = core.getRes(resId); r.pcToken = 'a'.repeat(24); r.bookingToken = 'b'.repeat(24); core.putRes(r);
  for (const p of ['/state', '/folio?id=' + resId]) { const txt = JSON.stringify((await okGet(M, p))); assert.ok(!txt.includes('a'.repeat(24)) && !txt.includes('b'.repeat(24)), p); }
  assert.ok(JSON.stringify(await okGet(O, '/folio?id=' + resId)).includes('a'.repeat(24)), 'the hotel itself still has its link');
});

await t('inside a visit: an address that came in with a booking cannot be moved to the night report or to another record', async () => {
  const core = site.coreOf(H), seller = await okOp(O, 'resSave', { last: 'Booker', first: 'Me', arrive: D, depart: site.addDays(D, 1), type: core.kv('config', null).types[0].code, rate: 8000, email: 'me@seller.com' });
  const before = JSON.stringify(core.kv('config', null));
  for (const a of [{ id: seller.id, config: { auditMail: 'me@seller.com' } }, { res: seller.id, config: { auditMail: 'me@seller.com' } }, { config: { auditMail: '' } }].slice(0, 2)) await refused(op(M, 'configSave', a), 403, 'report address through a booking');
  assert.equal(JSON.stringify(core.kv('config', null)), before);
  await refused(op(M, 'resSave', { id: resId, res: seller.id, email: 'me@seller.com' }), 403, 'another guest\'s stay');
  await refused(op(M, 'companySave', { res: seller.id, name: 'Acme', email: 'me@seller.com' }), 403, 'company through a booking');
});

await t('inside a visit: the ID photo of a waiting kiosk check-in is closed too, for support only', async () => {
  await refused(get(M, '/kiosk/pic?id=1&kind=id'), 403, 'kiosk ID photo'); await refused(get(M, '/kiosk/pic?id=1'), 403, 'kiosk picture without a kind');
  assert.equal((await get(M, '/kiosk/pic?id=999&kind=sig')).status, 404, 'the signature route still answers'); assert.equal((await get(O, '/kiosk/pic?id=999&kind=id')).status, 404, 'the hotel itself is not refused');
});

await t('a visit does not put the master on the hotel\'s e-mail or notification lists', async () => {
  await okGet(M, '/state'); assert.ok(!JSON.stringify(site.coreOf(H).kv('alUsers', {})).includes('seller.com'));
  await stop();
});

await t('logins: the master cannot set a password, copy a link or give access through another hotel', async () => {
  const r = await ok(M, '/master/hotelSave', { name: 'Seller Test', test: true }); const T = r.json.id;
  assert.equal((await row(T)).private, false); await ok(M, '/master/open', { id: T });
  for (const [p, body] of [['/account/userSave', { email: 'olive@quiet.com', name: 'x', role: 'desk' }], ['/account/userSave', { email: 'desk@quiet.com', name: 'x', role: 'desk' }],
    ['/account/userSave', { email: 'desk@quiet.com', role: 'desk', share: true }]]) await refused(post(M, p, body), 403, p + ' ' + body.email);
  const u = await ok(M, '/account/userSave', { email: 'helper@seller.com', name: 'Helper', role: 'manager' });
  await refused(post(M, '/account/userSave', { email: 'helper@seller.com', name: 'Helper', role: 'manager', access: [H] }), 403, 'give a login access to the private hotel');
  assert.ok(!(await okGet(M, '/account/users')).hotels.some(h => h.id === H), 'not offered');
  await ok(M, '/master/close');
});

await t('a login that was given a private hotel cannot be taken over from the other hotel it belongs to', async () => {
  // Olive's second, ordinary-looking hotel does not exist: a hotel added to her is private too
  const r = await ok(M, '/master/hotelSave', { name: 'Quiet Annex', ownerEmail: 'olive@quiet.com', existingOwner: true, own: true }); P2 = r.json.id;
  assert.equal((await row(P2)).private, true, '"my own hotel" cannot make an open one for an owner of a private hotel'); await refused(post(M, '/master/open', { id: P2 }), 403, 'P2');
  await ok(M, '/master/hotelSave', { id: H, name: 'Quiet Inn', private: false, own: true }); assert.equal((await row(H)).private, true, 'nobody can turn private off');
  // Bob's ordinary hotel; one of his people is given the private one by Olive
  const b = await ok(M, '/master/hotelSave', { name: 'Open Lodge', ownerName: 'Bob', ownerEmail: 'bob@open.com', own: true }); OP = b.json.id;
  await ok(M, '/master/open', { id: OP });
  const x = await ok(M, '/account/userSave', { email: 'pat@open.com', name: 'Pat', role: 'manager' });
  await ok('', '/auth/reset', { token: lastLink('pat@open.com'), password: 'patpassword123' });
  await ok(O, '/account/userSave', { email: 'pat@open.com', role: 'manager', share: true });
  assert.ok((await visits()).some(v => v.kind === 'login' && /pat@open.com/.test(v.text)));
  for (const [p, body] of [['/account/userPassword', { password: 'taken-over-123' }], ['/account/userEmail', { newEmail: 'me2@seller.com' }], ['/account/userInvite', {}], ['/account/userSave', { name: 'Pat', role: 'manager' }]])
    await refused(post(M, p, { email: 'pat@open.com', ...body }), 403, p);
  await ok(M, '/master/close');
  assert.ok(x.json);
});

await t('the owner\'s own link: e-mailed only, also after a bin and restore; the sign-in link is shown once when e-mail is off', async () => {
  let r = await ok(M, '/master/ownerInvite', { id: H }); assert.equal(r.json.link, undefined); assert.equal(r.json.sent, true);
  r = await ok(M, '/master/ownerInvite', { id: OP }); assert.ok(r.json.link, 'an ordinary hotel works as before');
  await ok(M, '/master/mail', { user: '' });
  r = await ok(M, '/master/ownerInvite', { id: H }); assert.equal(r.json.link, undefined, 'she has signed in before'); assert.equal(r.json.sent, false);
  const c = await ok(M, '/master/hotelSave', { name: 'Fresh Inn', ownerName: 'Fred', ownerEmail: 'fred@fresh.com' });
  assert.ok(c.json.link, 'nobody could start otherwise: shown once');
  r = await ok(M, '/master/ownerInvite', { id: c.json.id }); assert.equal(r.json.link, undefined, 'only once');
  await ok(M, '/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' });
});

await t('the Do Not Rent list of a private hotel is not shared with the owner\'s open hotels, and a visit sees this hotel\'s entries only', async () => {
  await okOp(O, 'dnrAdd', { last: 'Banned', first: 'Ben', reason: 'damage' });
  await ok(O, '/auth/switch', { hotel: P2 }); await okOp(O, 'dnrAdd', { last: 'Annexonly', first: 'Al', reason: 'noise' });
  assert.ok(JSON.stringify((await okGet(O, '/state')).dnr).includes('Banned'), 'her private hotels still share');
  await ok(O, '/auth/switch', { hotel: H });
  await openAsSupport(); const txt = JSON.stringify((await okGet(M, '/state')).dnr); assert.ok(txt.includes('Banned') && !txt.includes('Annexonly'), txt); await stop();
  assert.ok(!site.dir.dnrView(OP).list.some(e => /Banned|Annexonly/.test(e.last)));
});

await t('AI: off until the owner turns it on; no training export; the master never', async () => {
  const before = site.aiCalls.length;
  await refused(post(O, '/ai/read', { text: 'king for one night' }), 403, 'ai/read'); await refused(post(O, '/assist/ask', { text: 'how many arrivals' }), 403, 'ask');
  assert.equal((await okGet(O, '/voice/status')).can, false); assert.equal(site.aiCalls.length, before, 'nothing went to the AI PC');
  await refused(op(DESK, 'aiConsent', { on: true }), 403, 'desk cannot');
  await okOp(O, 'aiConsent', { on: true }); assert.equal((await whoami(O)).hotel.aiOk, true); assert.equal((await okGet(O, '/privacy/info')).ai, true);
  assert.notEqual((await post(O, '/assist/ask', { text: 'how many arrivals' })).status, 403);
  await openAsSupport(); await refused(post(M, '/assist/ask', { text: 'how many arrivals' }), 403, 'master with consent'); await stop();
  await okOp(O, 'aiConsent', { on: false }); await refused(post(O, '/assist/ask', { text: 'x' }), 403, 'off again');
  const list = await site.dir.handle({ method: 'GET', path: '/internal/hotels', query: {}, internal: true, origin: 'http://localhost' });
  assert.equal(list.json.hotels.find(h => h.id === H).private, true, 'the list says so; ledger.js leaves it out of training');
});

await t('Channex: the master cannot switch it on until the owner allowed it', async () => {
  await openAsSupport();
  const r = await refused(op(M, 'chxSwitch', { on: true }), 403, 'chxSwitch'); assert.match(r.json.error, /owner/i);
  await okOp(O, 'channexConsent', { on: true }); const after = await op(M, 'chxSwitch', { on: true });
  assert.notEqual(after.status, 403, 'allowed now (it may still fail for lack of a Channex key)');
  await okOp(O, 'channexConsent', { on: false }); assert.equal((await whoami(O)).hotel.chxOk, false); await stop();
});

await t('mail: guests and figures never go through the shared account; with her own account they do go out', async () => {
  const shared = () => site.mails.filter(m => !m.own).length; let before = shared();
  const r = await refused(op(O, 'emailConf', { id: resId }), 400, 'no own account'); assert.match(r.json.error, /own e-mail account/);
  assert.equal((await site.dir.handle({ method: 'POST', path: '/internal/mail', query: {}, body: { hotel: H, to: 'me@seller.com', subject: 's', text: 't' }, internal: true, origin: 'http://localhost' })).status, 403, 'the shared door is shut too');
  await refused(op(O, 'mailOwnSave', { user: 'quiet@gmail.com', pass: 'aaaa bbbb', host: '10.0.0.1' }), 400, 'a server address is not a name');
  await okOp(O, 'mailOwnSave', { user: 'quiet@gmail.com', pass: 'aaaa bbbb cccc dddd', fromName: 'Quiet Inn' });
  const info = await okGet(O, '/privacy/info'); assert.deepEqual(info.mail, { set: true, user: 'quiet@gmail.com', host: 'smtp.gmail.com', port: 465, fromName: 'Quiet Inn' });
  assert.ok(!JSON.stringify(info).includes('aaaabbbb'));
  await okOp(O, 'mailOwnTest', {}); await okOp(O, 'emailConf', { id: resId });
  assert.equal(site.mails.at(-1).own, 'quiet@gmail.com'); assert.equal(site.mails.at(-1).to, 'gail@guest.example'); assert.equal(shared(), before);
  const bk = await okGet(O, '/backup/download'); assert.ok(!JSON.stringify(bk).includes('aaaabbbb'), 'not in the backup');
  assert.ok(!JSON.stringify(await okGet(O, '/state')).includes('aaaabbbb'));
  // sign-in e-mails of this hotel use it too, and the request is written down
  await ok('', '/auth/forgot', { email: 'olive@quiet.com' }); assert.equal(site.mails.at(-1).own, 'quiet@gmail.com'); assert.equal(shared(), before);
  assert.ok((await visits()).some(v => v.kind === 'reset'));
  O = (await ok('', '/auth/reset', { token: lastLink('olive@quiet.com'), password: 'oliveowner456' })).token;
  assert.ok((await visits()).some(v => v.kind === 'password'));
});

await t('the timer and the night audit still run for a private hotel, and its report goes out through its own account', async () => {
  await okOp(O, 'checkIn', { id: resId, dirtyOk: true }); await okOp(O, 'configSave', { config: { auditMail: 'olive@quiet.com' } });
  const list = await site.dir.handle({ method: 'GET', path: '/internal/hotels', query: {}, internal: true, origin: 'http://localhost' }); assert.ok(list.json.hotels.some(h => h.id === H), 'the timer visits it');
  const before = (await okGet(O, '/state')).config.bdate, shared = () => site.mails.filter(m => !m.own), m0 = shared().length, own0 = site.mails.filter(m => m.own).length;
  await site.cron(Date.parse(addDays(before, 1) + 'T18:00:00Z'), 'America/New_York');
  assert.equal((await okGet(O, '/state')).config.bdate, addDays(before, 1), 'the night audit ran');
  assert.ok(site.mails.filter(m => m.own).length > own0, 'the night report went out through the hotel\'s own account');
  assert.equal(shared().length, m0, 'and nothing through the shared one');
});

await t('turn off, bin, restore keep working for a private hotel and show no data', async () => {
  await ok(M, '/master/status', { id: H, status: 'off' }); await refused(get(O, '/state'), 401, 'off'); await ok(M, '/master/status', { id: H, status: 'active' });
  await ok(M, '/master/hotelDelete', { id: H, confirm: 'Quiet Inn' });
  assert.ok(!JSON.stringify((await okGet(M, '/master/bin')).list).includes(GUEST));
  await refused(post(M, '/master/open', { id: H }), 409, 'binned');
  // while it is binned her login lives in the annex: still not the master's to change
  await ok(M, '/master/open', { id: OP });
  await refused(post(M, '/account/userSave', { email: 'olive@quiet.com', name: 'x', role: 'desk', share: true }), 403, 'binned owner');
  await ok(M, '/master/close');
  await ok(M, '/master/binRestore', { id: H }); assert.equal((await row(H)).private, true); await refused(post(M, '/master/open', { id: H }), 403, 'after restore');
});

await t('Trivedi sign-in: an address the account did not prove does not open a private hotel', async () => {
  const sso = (email, more) => post('', '/auth/sso', {}, { sso: email, ...more });
  const r = await refused(sso('olive@quiet.com', { ssoId: 'made-by-the-admin|1' }), 403, 'no proof'); assert.match(r.json.error, /prove/);
  await ok('', '/auth/sso', {}, { sso: 'olive@quiet.com', ssoProved: true, ssoId: 'olive|2026-01-01' });
  await ok('', '/auth/sso', {}, { sso: 'olive@quiet.com', ssoId: 'olive|2026-01-01' });   // the same account as before
  await refused(sso('olive@quiet.com', { ssoId: 'other|2026-02-02' }), 403, 'another account with her address');
});

await t('"Add your own hotel": only after the switch, one hotel, private, not a trial, no DELETE button', async () => {
  const me = { sso: 'nina@new.com', ssoProved: true, ssoId: 'nina|2026-12-22T10:00:00.000Z', canAddHotel: true, ssoName: encodeURIComponent('Nina New') };
  await refused(post('', '/auth/own', { hotelName: 'Sneaky' }, { ...me, canAddHotel: false }), 403, 'no grant');
  await refused(post('', '/auth/own', { hotelName: 'Sneaky' }, { ...me, ssoProved: false }), 403, 'address not proved');
  await refused(post('', '/auth/own', { hotelName: 'Sneaky' }, {}), 401, 'not signed in');
  await refused(post('', '/auth/sso', {}, { ...me, canAddHotel: false }), 403, 'no grant: the old answer');
  const s = await ok('', '/auth/sso', {}, me); assert.deepEqual([s.json.setup, s.json.name, s.json.email], [true, 'Nina New', 'nina@new.com']); assert.equal(s.token, '', 'no session yet');
  await refused(post('', '/auth/own', { hotelName: '  ' }, me), 400, 'empty name');
  const [a, b] = await Promise.all([post('', '/auth/own', { hotelName: 'Nina Inn', rooms: 12, tz: 'America/Chicago' }, me), post('', '/auth/own', { hotelName: 'Nina Inn', rooms: 12 }, me)]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409], 'two quick presses make one hotel');
  const N = (a.status === 200 ? a : b).token, id = (a.status === 200 ? a : b).json.hotel, h = site.dir.hotel(id);
  assert.equal(h.private, true); assert.equal(h.payDelete, false); assert.equal(h.trial, undefined); assert.equal(h.template, 'blank'); assert.equal(h.ownerEmail, 'nina@new.com');
  const w = await whoami(N); assert.equal(w.user.role, 'owner'); assert.equal(w.hotel.setupCard, true); assert.equal((await okGet(N, '/state')).config.rooms.length, 12);
  await ok(N, '/account/setupHide'); assert.equal((await whoami(N)).hotel.setupCard, undefined);
  const mail = site.mails.at(-1); assert.equal(mail.to, 'me@seller.com'); assert.match(mail.text, /Nina Inn[\s\S]*Nina New[\s\S]*nina@new.com/); assert.ok(!/Rooms/.test(mail.text), 'name and e-mail only');
  await refused(post(M, '/master/open', { id }), 403, 'the seller cannot open it');
  await refused(post('', '/auth/own', { hotelName: 'Second' }, me), 409, 'a second one');
  await refused(post('', '/auth/own', { hotelName: 'Second' }, { ...me, sso: 'nina2@new.com' }), 409, 'same account, new address');
  assert.ok(!(await post('', '/auth/sso', {}, { ...me, sso: 'nina2@new.com' })).json.setup);
  await ok(M, '/master/hotelDelete', { id, confirm: 'Nina Inn' }); await ok(M, '/master/key', { new: 'master-key-123' }); await ok(M, '/master/binErase', { id, confirm: 'Nina Inn', mkey: 'master-key-123' });
  await refused(post('', '/auth/own', { hotelName: 'Again' }, me), 409, 'not after a deletion either');
});

await t('a free trial is private too', async () => {
  const r = await ok('', '/auth/trial', { hotelName: 'Trial Inn', name: 'Tia', email: 'tia@trial.com', password: 'trialpassword1' });
  assert.equal((await row(r.json.hotel)).private, true); await refused(post(M, '/master/open', { id: r.json.hotel }), 403, 'trial');
});

await t('every operation in the list really exists (a renamed one would silently be refused, never the other way round)', async () => {
  const fs = await import('node:fs'); const src = fs.readdirSync(repo + '/cloud/src').filter(f => /^hotel-/.test(f) && f !== 'hotel-private.js').map(f => fs.readFileSync(repo + '/cloud/src/' + f, 'utf8')).join('\n');
  for (const name of HP.VISIT_OPS) assert.ok(src.includes("'" + name + "'"), name);
});

export const count = n;
console.log('\nprivate: ' + n + ' passed');
