// "Setup help until the hotel goes live" (private hotels): the master may use the set-up chat for a hotel he cannot open, only while
// its owner has that on and the hotel is being set up. Server: cloud/src/hotel-setupvisit.js and hotel-dir.js helpOf.
// Runs by itself:  node --no-warnings hotel/test/setuphelp.test.mjs "$PWD"      and also at the end of api.test.mjs.  Every name here is made up.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo, { privateByDefault: true }); const { addDays } = site;

const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (cookie, method, p, body, extra) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie, ...(extra || {}) }); return { ...r, token: tokOf(r) }; };
const post = (c, p, body, extra) => call(c, 'POST', p, body || {}, extra);
const get = (c, p) => call(c, 'GET', p, null);
const ok = async (c, p, body, extra) => { const r = await post(c, p, body, extra); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const okGet = async (c, p) => { const r = await get(c, p); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r.json; };
const okOp = async (c, name, a) => (await ok(c, '/op', { op: name, a: a || {} })).json;
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
const lastLink = to => linkToken([...site.mails].reverse().find(m => m.to === to && /[?&]t=/.test(m.text)).text);
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

let M, A, DESK, MGR, B, HA, HB, HOPEN, D;   // master; owner of Harbor (A), its desk and manager; owner of Birch (B)
const seen = [];   // every answer a setup visit got
const visit = async (cookie, hotel, body, method, p) => { const r = await call(cookie, method || 'POST', '/setupvisit/' + hotel + (p || '/op'), body === undefined ? null : body); seen.push(JSON.stringify(r.json)); return r; };
const chat = (hotel, a) => visit(M, hotel, { op: 'setupChat', a });
const okChat = async (hotel, a) => { const r = await chat(hotel, a); assert.equal(r.status, 200, JSON.stringify(a) + ': ' + JSON.stringify(r.json)); return r.json; };
// read a sentence, answer what it asks, say yes
async function setUp(hotel, text, extra, who) {
  const send = who ? a => okOp(who, 'setupChat', a) : a => okChat(hotel, a);
  let j = await send({ act: 'read', text, changes: [], answers: {} });
  for (let i = 0; j.question && i < 8; i++) j = await send({ act: 'read', text: '', changes: j.changes, answers: { ...j.answers, ...j.question.buttons[0].answer } });
  assert.ok(j.card, 'a card for ' + text + ': ' + JSON.stringify(j));
  return { card: j.card, ...(await send({ act: 'apply', changes: j.changes, answers: j.answers, stamp: j.stamp })) };
}
const cfg = id => site.coreOf(id).cfg();
const rec = id => site.dir.hotel(id);
const whoami = c => okGet(c, '/auth/whoami');
const help = async c => (await okGet(c, '/account/privacy')).setup;
const lines = async c => (await okGet(c, '/account/privacy')).visits.map(v => v.text);
const row = async id => (await okGet(M, '/master/hotels')).hotels.find(h => h.id === id);
const closed = async (id, re, what) => { const r = await chat(id, { act: 'state' }); assert.equal(r.status, 403, what + ': ' + r.status + ' ' + JSON.stringify(r.json)); if (re) assert.match(r.json.error, re, what); };
async function addHotel(name, ownerName, email) {
  const r = await ok(M, '/master/hotelSave', { name, ownerName, ownerEmail: email, template: 'blank' });
  return [r.json.id, (await ok('', '/auth/reset', { token: lastLink(email), password: 'ownerpassword1' })).token];
}
async function addLogin(owner, email, role) { const u = await ok(owner, '/account/userSave', { email, name: email.split('@')[0], role }); return (await ok('', '/auth/reset', { token: linkToken(u.json.link), password: 'staffpassword1' })).token; }

await t('a new private hotel: setup help is on but counts only after its owner has seen the words', async () => {
  await ok('', '/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true });
  M = (await ok('', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' })).token;
  await ok(M, '/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' });
  [HA, A] = await addHotel('Harbor Inn', 'Hana Owner', 'hana@harbor.example');
  assert.deepEqual([(await row(HA)).setup, (await row(HA)).setupWait], ['off', true]);
  await closed(HA, /has not turned on/, 'before the owner saw the window');
  const s = (await whoami(A)).hotel.setup; assert.equal(s.on, true); assert.equal(s.open, false); assert.equal(s.ask, false);
  await ok(A, '/account/privacyAck', { setupHelp: true });
  assert.equal((await row(HA)).setup, 'open'); assert.equal((await help(A)).open, true);
  assert.equal((await okChat(HA, { act: 'state' })).state.rooms, 0);
  assert.equal((await whoami(M)).hotel, null, 'the master has not opened the hotel');
});

await t('a new owner who switches it off in the window is closed to support at once', async () => {
  [HB, B] = await addHotel('Birch Lodge', 'Bo Owner', 'bo@birch.example');
  await ok(B, '/account/privacyAck', { setupHelp: false });
  assert.equal((await row(HB)).setup, 'off'); assert.equal((await row(HB)).setupWait, undefined);
  await closed(HB, /has not turned on/, 'switched off');
  await ok(B, '/account/privacyAck', { setupHelp: true }); assert.equal((await help(B)).on, false, 'the window answers once; a later press changes nothing');
});

await t('"Set up your hotel" and the free trial take the answer given before the hotel is made', async () => {
  const own = async (email, setupHelp) => { const r = await ok('', '/auth/own', { hotelName: 'Own ' + email, ...(setupHelp === undefined ? {} : { setupHelp }) }, { sso: email, ssoProved: true, ssoId: 'sub-' + email, canAddHotel: true }); return r.json.hotel; };
  const a = await own('one@own.example'), b = await own('two@own.example', false);
  assert.deepEqual(rec(a).setupHelp, { on: true, isNew: true }); assert.deepEqual(rec(b).setupHelp, { on: false, isNew: true });
  const tr = await ok('', '/auth/trial', { hotelName: 'Trial Inn', name: 'Tia', email: 'tia@trial.example', password: 'trialpassword1', setupHelp: false });
  assert.deepEqual(rec(tr.json.hotel).setupHelp, { on: false, isNew: true });
  await closed(a, /has not turned on/, 'still waits for the window');
});

await t('a private hotel made before this: off until its own owner says yes; the master, a script or an edit cannot turn it on', async () => {
  const [id, O] = await addHotel('Old Manor', 'Olga', 'olga@manor.example');
  const h = rec(id); delete h.setupHelp; h.created = Date.now() - 3 * 864e5; site.dir.saveHotel(h);   // as every hotel made before this is stored
  await ok(O, '/account/privacyAck', { setupHelp: true });   // the old window had no switch: nothing is turned on by it
  assert.equal(rec(id).setupHelp, undefined);
  await closed(id, /has not turned on/, 'old hotel');
  assert.equal((await row(id)).setup, 'off');
  const s = (await whoami(O)).hotel.setup; assert.equal(s.ask, true); assert.equal(s.on, false);
  for (const p of ['/account/setupHelp', '/account/goLive']) assert.equal((await post(M, p, { on: true })).status, 400, p);   // no hotel open
  await ok(M, '/master/hotelSave', { id, name: 'Old Manor', setupHelp: { on: true }, live: null });
  assert.equal(rec(id).setupHelp, undefined, 'editing the hotel changes nothing');
  await ok(O, '/account/setupHelp', { on: false });
  assert.equal((await help(O)).ask, false, 'No thanks is remembered'); await closed(id, /has not turned on/, 'no thanks');
  await ok(O, '/account/setupHelp', { on: true });
  assert.equal((await help(O)).open, true); await okChat(id, { act: 'state' });
});

await t('only the hotel\'s own owner changes the switch or goes live', async () => {
  DESK = await addLogin(A, 'desk@harbor.example', 'desk'); MGR = await addLogin(A, 'mgr@harbor.example', 'manager');
  for (const [who, c] of [['desk', DESK], ['manager', MGR], ['master', M], ['nobody', '']]) for (const p of ['/account/setupHelp', '/account/goLive']) {
    const r = await post(c, p, { on: false }); assert.ok([400, 401, 403].includes(r.status), who + ' ' + p + ': ' + r.status);
  }
  await ok(B, '/account/setupHelp', { on: false });   // another owner only ever changes his own hotel
  assert.equal((await help(A)).open, true); assert.equal(rec(HA).live, undefined);
  // a support visit (let in by the owner) may not change it either
  await ok(A, '/account/supportOpen', { hours: 1 }); await ok(M, '/master/open', { id: HA });
  for (const p of ['/account/setupHelp', '/account/goLive']) assert.equal((await post(M, p, { on: false })).status, 403, p);
  await ok(A, '/account/supportClose');
  assert.equal((await help(A)).open, true);
});

await t('only the master can use the setup visit, and only for a private hotel', async () => {
  for (const [who, c, code] of [['desk', DESK, 403], ['manager', MGR, 403], ['the owner', A, 403], ['another owner', B, 403], ['nobody', '', 401], ['a made-up cookie', 'hd_s=' + 'a'.repeat(64), 401]]) {
    const r = await visit(c, HA, { op: 'setupChat', a: { act: 'state' } }); assert.equal(r.status, code, who + ': ' + r.status + ' ' + JSON.stringify(r.json));
  }
  const open = await ok(M, '/master/hotelSave', { name: 'Open Place', ownerName: 'Ona', ownerEmail: 'ona@open.example', own: true }); HOPEN = open.json.id;
  assert.equal((await visit(M, HOPEN, { op: 'setupChat', a: { act: 'state' } })).status, 404);
  assert.equal((await visit(M, 'abc123', { op: 'setupChat', a: { act: 'state' } })).status, 404);
  assert.equal((await row(HOPEN)).setup, undefined);
});

await t('support sets up rooms, prices, taxes, address and phone; staff logins and the hotel\'s name stay with the owner', async () => {
  const j = await setUp(HA, '101 to 113 king, 201 to 213 two queens');
  assert.ok(j.saved.length, JSON.stringify(j)); assert.ok(j.undo);
  await setUp(HA, 'king is 61, two queens is 71'); await setUp(HA, 'tax is 6 percent state');
  await setUp(HA, 'our address is 9 Wharf Street, Exampleville, KY 40000, phone 555-010-4444');
  const c = cfg(HA); assert.equal(c.rooms.length, 26); assert.equal(c.types.find(x => x.code === 'K').rate, 6100); assert.ok(c.taxes.some(x => x.pct === 6)); assert.equal(c.city, 'Exampleville'); assert.equal(c.phone, '555-010-4444');
  const l = await okChat(HA, { act: 'read', text: 'add my manager Sam, sam@seller.example', changes: [], answers: {} });
  assert.equal(l.card, null); assert.match(l.notes.join(' '), /owner makes them/);
  const forced = await okChat(HA, { act: 'read', text: '', changes: [{ do: 'login', email: 'me@seller.com', name: 'x', role: 'manager' }, { do: 'hotel', name: 'Renamed' }], answers: {} });
  assert.equal(forced.card, null);
  const r = await okChat(HA, { act: 'apply', changes: [{ do: 'login', email: 'me@seller.com', name: 'x', role: 'manager' }, { do: 'hotel', name: 'Renamed' }], answers: {}, stamp: forced.stamp });
  assert.deepEqual(r.logins || [], []); assert.equal(cfg(HA).name, c.name);
});

await t('the owner sees it all: Change History as "Support (setup help)", a line under Support visits, a bell alert', async () => {
  const hist = (await okGet(A, '/setlog')).rows.filter(x => x.user === 'Support (setup help)');
  assert.ok(hist.length >= 30, 'history lines: ' + hist.length); assert.ok(hist.some(x => x.key === '101' && /"type":"K"/.test(x.new))); assert.ok(hist.some(x => x.key === 'phone'));
  const l = await lines(A); assert.ok(l.includes('Support (setup help) changed your setup: 26 rooms, room types and prices.'), l.join(' | ')); assert.ok(l.some(x => /changed your setup: address, phone\./.test(x)));
  const notes = site.coreOf(HA).rows("SELECT * FROM notes WHERE kind='Support'"); assert.ok(notes.some(x => x.tab === 'alerts' && x.text === 'Support changed your setup: 26 rooms, room types and prices'), JSON.stringify(notes));
  assert.ok(JSON.stringify((await okOp(A, 'notifyList', { tab: 'alerts' }))).includes('Support changed your setup'));
});

await t('undo works for what support saved, and is written down too; it never undoes the hotel\'s own save', async () => {
  const j = await setUp(HA, 'king is 66'); assert.equal(cfg(HA).types.find(x => x.code === 'K').rate, 6600);
  assert.equal((await okChat(HA, { act: 'undo', id: j.undo })).undone, true); assert.equal(cfg(HA).types.find(x => x.code === 'K').rate, 6100);
  assert.ok((await lines(A)).some(x => /undid a change to your setup: room types and prices/.test(x)));
  const mine = await setUp(HA, 'king is 62', null, A);
  const r = await chat(HA, { act: 'undo', id: mine.undo }); assert.equal(r.status, 404); assert.equal(cfg(HA).types.find(x => x.code === 'K').rate, 6200);
  assert.ok(!(await lines(A)).some(x => /king|62/.test(x.toLowerCase()) && /Support/.test(x)));
});

await t('two people at once: a card that no longer fits is shown again, nothing is overwritten', async () => {
  const read = (who, text) => who ? okOp(who, 'setupChat', { act: 'read', text, changes: [], answers: {} }) : okChat(HA, { act: 'read', text, changes: [], answers: {} });
  const mine = await read(null, 'king is 75'), theirs = await read(A, 'king is 80');
  await okOp(A, 'setupChat', { act: 'apply', changes: theirs.changes, answers: theirs.answers, stamp: theirs.stamp });
  const r = await okChat(HA, { act: 'apply', changes: mine.changes, answers: mine.answers, stamp: mine.stamp });
  assert.equal(r.changed, true); assert.equal(r.saved, undefined); assert.equal(cfg(HA).types.find(x => x.code === 'K').rate, 8000);
  assert.match(r.card.lines.map(l => l.t).join(' '), /\$75\.00 a night \(was \$80\.00\)/);
  // and the other way round: the owner's older card after support saved
  const t2 = await read(A, 'add 301 king'); await setUp(HA, '301 queen');
  const r2 = await okOp(A, 'setupChat', { act: 'apply', changes: t2.changes, answers: t2.answers, stamp: t2.stamp }); assert.equal(r2.changed, true);
  assert.notEqual(cfg(HA).rooms.find(x => x.no === '301').type, 'K');
  // different things: both stay
  const p = await read(A, 'tax is 7 percent state'); await setUp(HA, '302 king');
  await okOp(A, 'setupChat', { act: 'apply', changes: p.changes, answers: p.answers, stamp: p.stamp });
  assert.ok(cfg(HA).rooms.some(x => x.no === '302') && cfg(HA).taxes.some(x => x.pct === 7));
});

// every address and every action name written anywhere in the hotel server's code: a new one is tried here by itself
const SRC = fs.readdirSync(path.join(repo, 'cloud/src')).filter(f => /^(hotel.*|pos)\.js$/.test(f) && f !== 'pos.js').map(f => fs.readFileSync(path.join(repo, 'cloud/src', f), 'utf8')).join('\n');
const WORDS = [...new Set([...SRC.matchAll(/['"`]([a-z][A-Za-z0-9]{2,30})['"`]/g)].map(m => m[1]))];
const PATHS = [...new Set([...SRC.matchAll(/['"`](\/[a-z][A-Za-z0-9/_-]{0,50})['"`?]/g)].map(m => m[1]))];
await t('every action of the hotel is refused in a setup visit except the set-up chat (' + WORDS.length + ' names from the code)', async () => {
  for (const must of ['resSave', 'walkIn', 'configSave', 'deleteStay', 'chatList', 'emailFolio', 'pinSet', 'restoreRun', 'importRun', 'cardStart', 'chxSync', 'aiConsent', 'mailOwnSave', 'nightAudit', 'activityList', 'notifyList', 'pcSend', 'setupChat']) assert.ok(WORDS.includes(must), 'the list from the code has ' + must);
  const before = JSON.stringify(cfg(HA)), count = () => site.coreOf(HA).rows('SELECT (SELECT COUNT(*) FROM res) r, (SELECT COUNT(*) FROM setlog) s, (SELECT COUNT(*) FROM log) l')[0], c0 = count();
  for (const name of [...WORDS, 'aBrandNewThing', '']) {
    if (name === 'setupChat') continue;
    const r = await visit(M, HA, { op: name, a: { config: { name: 'x', rooms: [] }, id: 1, act: 'state' }, setupSave: true, setupVisit: true });
    assert.equal(r.status, 403, name + ': ' + r.status + ' ' + JSON.stringify(r.json).slice(0, 200));
  }
  for (const act of [...WORDS, 'aBrandNewThing', '', undefined]) { if (['state', 'photo', 'read', 'apply', 'undo'].includes(act)) continue; const r = await chat(HA, { act }); assert.equal(r.status, 403, 'setupChat act ' + act + ': ' + r.status); }
  assert.equal(JSON.stringify(cfg(HA)), before); assert.deepEqual(count(), c0);
});
await t('every address of the hotel is refused in a setup visit (' + PATHS.length + ' from the code, GET and POST)', async () => {
  for (const must of ['/state', '/folio', '/find', '/report', '/setlog', '/tapehist', '/backup/download', '/ai/read', '/assist/ask', '/chlog', '/card/info', '/op']) assert.ok(PATHS.includes(must), 'the list from the code has ' + must);
  for (const p of [...PATHS, '/a-new-page']) for (const method of ['GET', 'POST', 'PUT', 'DELETE']) {
    if (p === '/op' && method === 'POST') continue;
    const r = await visit(M, HA, method === 'GET' ? undefined : { op: 'setupChat', a: { act: 'state' } }, method, p);
    assert.equal(r.status, 403, method + ' ' + p + ': ' + r.status + ' ' + JSON.stringify(r.json).slice(0, 200));
  }
  // and the ordinary addresses still answer the master nothing: the setup visit opens no hotel
  for (const p of ['/state', '/setlog', '/report?name=journal']) assert.notEqual((await get(M, p)).status, 200, p);
  assert.equal((await post(M, '/op', { op: 'setupChat', a: { act: 'state' } })).status, 400);
});

await t('the photo of the master\'s own picture is read though the hotel has its AI off; the hotel\'s data never goes to the AI', async () => {
  site.aiCalls.length = 0; site.ai = async kind => kind === 'list' ? { text: '401 KING NS\n402 QUEEN NS' } : { answer: '{"changes":[]}' };
  assert.equal((await whoami(A)).hotel.aiOk, false);
  assert.equal((await okChat(HA, { act: 'state' })).state.ai, true);
  const p = await okChat(HA, { act: 'photo', image: '/9j/AAAA', consent: true }); assert.match(p.lines, /401 KING/);
  assert.equal((await chat(HA, { act: 'photo', image: '/9j/AAAA' })).status, 400, 'still needs a yes');
  await okChat(HA, { act: 'read', text: 'the purple wing wants a fountain', changes: [], answers: {} });
  assert.deepEqual(site.aiCalls.map(x => x.kind), ['list']); assert.ok(!JSON.stringify(site.aiCalls).includes('Harbor'));
});

let G = [];   // the made-up guests
await t('go live by the button: the way in closes, and only the owner can open it again, for 30 days with the date shown', async () => {
  assert.equal((await help(A)).live, false);
  const open = await okChat(HA, { act: 'read', text: 'king is 90', changes: [], answers: {} });
  await ok(A, '/account/goLive');
  const s = await help(A); assert.deepEqual([s.live, s.on, s.open], [true, false, false]); assert.equal(rec(HA).live.why, 'owner');
  await closed(HA, /live: setup help is closed/i, 'after go live');
  assert.equal((await chat(HA, { act: 'apply', changes: open.changes, answers: open.answers, stamp: open.stamp })).status, 403, 'a card from before');
  assert.equal((await row(HA)).setup, 'live');
  assert.ok((await lines(A)).some(x => /go live/.test(x) && /closed/.test(x)));
  await ok(A, '/account/setupHelp', { on: true });
  const again = await help(A); assert.equal(again.open, true); assert.ok(Math.abs(again.until - (Date.now() + 30 * 864e5)) < 6e4);
  assert.equal((await row(HA)).setup, 'again'); assert.ok((await row(HA)).setupUntil);
});

await t('with help on in a live hotel: no guest, reservation, balance, e-mail or how full it is in any answer', async () => {
  D = (await okGet(A, '/state')).config.bdate;
  const free = a => ({ arrive: D, depart: addDays(D, 2), rate: 9137, ...a });
  G = [free({ last: 'Zyxwguest', first: 'Qorvina', email: 'qorvina@secret-mail.example', phone: '555-019-7361', room: '102', type: 'K' }), free({ last: 'Vexlguest', first: 'Ulrikko', email: 'ulrikko@secret-mail.example', phone: '555-018-8264', room: '103', type: 'K' })];
  for (const g of G) await okOp(A, 'resSave', g);
  await okOp(A, 'walkIn', free({ last: 'Plimguest', first: 'Xanthe', room: '201', type: 'QQ', dirtyOk: true }));
  await okOp(A, 'resSave', free({ last: 'Nrgguest', first: 'Ysolde', type: 'QQ', room: '' }));
  seen.length = 0; site.aiCalls.length = 0;
  const before = JSON.stringify(cfg(HA));
  await okChat(HA, { act: 'state' });
  for (const text of ['remove 102', 'remove 101 to 113', 'remove 201 to 213', '102 is two queens', '101 to 113 are suites', '102 should be 150', 'change all kings to suites', 'change all two queens to kings', 'delete all the king rooms', 'remove the sample rooms', '102 accessible', 'king is 95', 'raise all prices by 5', 'take away room 201', 'who is in room 102?', 'how many rooms are sold', 'show me the arrivals', 'what is the balance of room 201', 'Qorvina']) {
    let j = await okChat(HA, { act: 'read', text, changes: [], answers: {} });
    for (let i = 0; j.question && i < 8; i++) j = await okChat(HA, { act: 'read', text: '', changes: j.changes, answers: { ...j.answers, ...j.question.buttons[0].answer } });
  }
  await okChat(HA, { act: 'read', text: '', changes: [{ do: 'removeType', kind: { code: 'QQ' } }, { do: 'sample' }], answers: {} });
  await okChat(HA, { act: 'read', list: '102 SUITE\n103 SUITE\n201 KING', changes: [], answers: {} });
  assert.equal(JSON.stringify(cfg(HA)), before, 'reading saves nothing');
  const rm = await okChat(HA, { act: 'read', text: 'remove 102', changes: [], answers: {} });
  assert.deepEqual(rm.card.problems, ['Room 102 cannot be changed from here. Ask the hotel.']);
  const j = await setUp(HA, '102 to 104 are suites'); assert.ok(j.card.problems.includes('Rooms 102 and 103 cannot be changed from here. Ask the hotel.'), JSON.stringify(j.card.problems));
  assert.equal(cfg(HA).rooms.find(x => x.no === '102').type, 'K'); assert.equal(cfg(HA).rooms.find(x => x.no === '104').type, j.saved.length ? cfg(HA).rooms.find(x => x.no === '104').type : 'K');
  // undo after a guest booked the room it changed: refused with the same words
  await okOp(A, 'resSave', free({ last: 'Wubguest', first: 'Zed', room: '104', type: cfg(HA).rooms.find(x => x.no === '104').type }));
  const u = await chat(HA, { act: 'undo', id: j.undo }); assert.equal(u.status, 409); assert.equal(u.json.error, 'Room 104 cannot be changed from here. Ask the hotel. Nothing was undone.');
  // a save the Setup rules refuse says nothing about why
  const core = site.coreOf(HA), real = core.route.bind(core);
  core.route = req => { if (req.body && req.body.op === 'configSave') { const e = new Error('Room 102 has a guest or reservation (Zyxwguest).'); e.code = 409; throw e; } return real(req); };
  const x = await okChat(HA, { act: 'read', text: 'king is 97', changes: [], answers: {} });
  const bad = await chat(HA, { act: 'apply', changes: x.changes, answers: x.answers, stamp: x.stamp }); assert.equal(bad.status, 409); assert.equal(bad.json.error, 'That could not be saved from here. Ask the hotel.');
  core.route = () => { throw new Error('boom Zyxwguest'); };
  const boom = await chat(HA, { act: 'state' }); assert.equal(boom.status, 500); assert.equal(boom.json.error, 'Something went wrong on the server.');
  delete core.route;
  const all = seen.map(s => { const j = JSON.parse(s); if (j) delete j.unknown; return JSON.stringify(j); }).join('\n') + JSON.stringify(site.aiCalls);   // ("unknown" only repeats what was typed)
  for (const word of ['Zyxwguest', 'Qorvina@', 'Vexlguest', 'Ulrikko', 'Plimguest', 'Xanthe', 'Nrgguest', 'Ysolde', 'Wubguest', 'secret-mail', '555-019-7361', '555-018-8264', '91.37', '9137', 'reservation', 'guest', 'arrival', 'balance', 'occupan', 'in-house', 'inhouse', 'checked in']) {
    const allowed = /^(reservation|guest)$/.test(word) ? all.replace(/Rooms with a guest or reservation always stay\./g, '') : all;   // a fixed sentence, the same for every hotel
    assert.ok(!allowed.toLowerCase().includes(word.toLowerCase()), 'no "' + word + '" in any setup answer: ' + allowed.slice(Math.max(0, allowed.toLowerCase().indexOf(word.toLowerCase()) - 120), allowed.toLowerCase().indexOf(word.toLowerCase()) + 60));
  }
});

await t('the 30 days run out by themselves; switched off in the middle, the very next request is refused', async () => {
  const card = await okChat(HA, { act: 'read', text: 'king is 101', changes: [], answers: {} });
  await ok(A, '/account/setupHelp', { on: false });
  const r = await chat(HA, { act: 'apply', changes: card.changes, answers: card.answers, stamp: card.stamp }); assert.equal(r.status, 403);
  assert.notEqual(cfg(HA).types.find(x => x.code === 'K').rate, 10100);
  await ok(A, '/account/setupHelp', { on: true }); await okChat(HA, { act: 'state' });
  const h = rec(HA); h.setupHelp.until = Date.now() - 1000; site.dir.saveHotel(h);
  await closed(HA, /closed/, 'after 30 days'); assert.equal((await help(A)).on, false); assert.ok((await lines(A)).some(x => /by itself/.test(x)));
});

await t('live by itself at the first reservation, and nothing can reopen it but the owner', async () => {
  const [id, O] = await addHotel('Cedar House', 'Cy', 'cy@cedar.example'); await ok(O, '/account/privacyAck', {});
  await setUp(id, '101 to 103 king, king is 50');
  const day = (await okGet(O, '/state')).config.bdate; assert.equal((await help(O)).live, false, 'looking does not make it live');
  await okOp(O, 'resSave', { last: 'First', first: 'Guest', arrive: day, depart: addDays(day, 1), type: 'K', rate: 5000 });
  assert.equal(rec(id).live.why, 'reservation'); await closed(id, /live/, 'first reservation'); assert.equal((await help(O)).on, false);
  await ok(M, '/master/hotelSave', { id, name: 'Cedar House', live: null }); await closed(id, /live/, 'the master cannot undo it');
});

await t('live at a check-in; also when the directory was never told, the hotel itself refuses the next setup request', async () => {
  const [id, O] = await addHotel('Dune Motel', 'Di', 'di@dune.example'); await ok(O, '/account/privacyAck', {});
  await setUp(id, '101 to 103 king, king is 50');
  const day = (await okGet(O, '/state')).config.bdate;
  await okOp(O, 'walkIn', { last: 'Walker', first: 'Wen', room: '101', type: 'K', depart: addDays(day, 1), rate: 5000, dirtyOk: true });
  assert.equal(rec(id).live.why, 'reservation'); await closed(id, /live/, 'check-in');
  const h = rec(id); delete h.live; h.setupHelp = { on: true, isNew: true }; site.dir.saveHotel(h);   // as if telling the directory had failed
  const core = site.coreOf(id); core.sql.exec('DELETE FROM res');   // and the stay was deleted since: once seen is remembered
  await closed(id, /live/, 'the hotel knows'); assert.ok(rec(id).live, 'and the directory is told');
});

await t('live 60 days after it was made', async () => {
  const [id, O] = await addHotel('Elm Court', 'Ed', 'ed@elm.example'); await ok(O, '/account/privacyAck', {});
  const age = d => { const h = rec(id); h.created = Date.now() - d * 864e5; site.dir.saveHotel(h); };
  age(59); await okChat(id, { act: 'state' });
  age(61); await closed(id, /live/, '61 days'); assert.equal(rec(id).live.why, 'days'); assert.equal((await help(O)).on, false); assert.equal((await row(id)).setup, 'live');
});

await t('a hotel that is not private is as before', async () => {
  const O = (await ok('', '/auth/reset', { token: lastLink('ona@open.example'), password: 'ownerpassword1' })).token;
  assert.equal((await whoami(O)).hotel.setup, undefined);
  await okGet(O, '/state'); assert.equal(rec(HOPEN).live, undefined); assert.equal(rec(HOPEN).setupHelp, undefined);
  for (const p of ['/account/setupHelp', '/account/goLive']) assert.equal((await post(O, p, { on: true })).status, 400, p);
  await ok(M, '/master/open', { id: HOPEN }); await okGet(M, '/state'); await ok(M, '/master/close');
});

export const count = n;
if (process.argv[1] && process.argv[1].endsWith('setuphelp.test.mjs')) console.log('\nALL ' + n + ' PASSED');
