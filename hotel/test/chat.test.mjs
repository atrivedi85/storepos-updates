// Hotel Desk: tests for Staff Chat (Dec 2026). cloud/src/hotel-chat.js. Every name here is made up.
// Runs by itself:  node --no-warnings hotel/test/chat.test.mjs "$PWD"
import assert from 'node:assert/strict'; import path from 'node:path'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo);
const CHAT = await import(path.join(repo, 'cloud/src/hotel-chat.js')), BK = await import(path.join(repo, 'cloud/src/hotel-backup.js'));
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const r = await site.handle({ method, path: p, query: {}, body, cookie: opt.cookie ?? cookie, owner: !!opt.owner }); if (opt.keep) r.token = tokOf(r); return r; };
const op = (name, a, c) => call('POST', '/op', { op: name, a }, c ? { cookie: c } : {});
const okOp = async (name, a, c) => { const r = await op(name, a, c); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 300)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const st = async c => (await call('GET', '/state', null, { cookie: c })).json;
const jpg = (bytes, fill = 7) => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(bytes, fill)]).toString('base64');
let master, owner, gm, desk, hk, hotel, core, other;

await t('setup: a hotel with an owner, a manager, a front desk and a housekeeping login; a second hotel', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Chat Inn', ownerName: 'Olga Owner', ownerEmail: 'olga@chat.com', template: 'ky55' }, { cookie: master }); hotel = r.json.id;
  owner = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'olgaowner123' }, { keep: true })).token; cookie = owner;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }, { cookie: owner }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gm = await mk('gm@chat.com', 'Gina GM', 'manager'); desk = await mk('desk@chat.com', 'Dee Desk', 'desk'); hk = await mk('maid@chat.com', 'Mia Maid', 'hk');
  const r2 = await ok('/master/hotelSave', { name: 'Other Inn', ownerName: 'Otto Other', ownerEmail: 'otto@other.com', template: 'ky55' }, { cookie: master });
  other = (await ok('/auth/reset', { token: linkToken(r2.json.link), password: 'ottoother123' }, { keep: true })).token;
  for (const c of [owner, gm, desk, hk, other]) await st(c); core = site.coreOf(hotel);
});

await t('an empty chat: no unread, no to-dos, for every role (housekeeping too)', async () => {
  for (const c of [owner, gm, desk, hk]) { assert.deepEqual((await st(c)).chat, { unread: 0, todo: 0 }); const d = await okOp('chatList', {}, c); assert.deepEqual(d.msgs, []); assert.equal(d.keepDays, 60); }
});

let m1, m2, m3;
await t('a message: the others get an unread count and a preview; the writer does not; the same login sees the same on another device', async () => {
  assert.equal((await op('chatPost', { text: '   ' }, desk)).status, 400);
  m1 = (await okOp('chatPost', { text: 'Room 112 promised to pay $40 tomorrow <b>x</b>' }, desk)).msg; assert.equal(m1.mine, true); assert.equal(m1.name, 'Dee Desk'); assert.equal(m1.role, 'desk');
  assert.equal((await st(desk)).chat.unread, 0);
  for (const c of [owner, gm, hk]) { const k = (await st(c)).chat; assert.equal(k.unread, 1); assert.equal(k.last.name, 'Dee Desk'); assert.match(k.last.text, /promised to pay/); }
  const gm2 = (await call('POST', '/auth/login', { email: 'gm@chat.com', password: 'password-manager1' }, { keep: true })).token;   // the manager's phone
  const d = await okOp('chatList', {}, gm2); assert.equal(d.msgs.length, 1); assert.equal(d.msgs[0].mine, false); assert.equal(d.myLast, 0); assert.equal(d.msgs[0].text, 'Room 112 promised to pay $40 tomorrow <b>x</b>');
  await okOp('chatSeen', { upTo: m1.id }, gm2); assert.equal((await st(gm)).chat.unread, 0, 'read on the phone = read on the computer');
  const mine = await okOp('chatList', {}, desk); assert.deepEqual(mine.reads.map(r => [r.name, r.last]), [['Gina GM', m1.id]], 'the writer sees who has read it');
});

await t('the other hotel sees none of it', async () => {
  assert.deepEqual((await okOp('chatList', {}, other)).msgs, []); assert.equal((await st(other)).chat.unread, 0);
  assert.equal((await op('chatPhoto', { id: m1.id }, other)).status, 404); assert.equal((await op('chatDelete', { id: m1.id }, other)).status, 404);
});

await t('a to-do stays pinned until somebody taps Done; done can be undone; a pin can be taken off', async () => {
  m2 = (await okOp('chatPost', { text: 'Fix the ice machine on 2', todo: true, reply: m1.id }, hk)).msg; assert.equal(m2.todo, true); assert.equal(m2.reply.id, m1.id); assert.equal(m2.reply.name, 'Dee Desk');
  assert.equal((await st(owner)).chat.todo, 1); let d = await okOp('chatList', {}, owner); assert.deepEqual(d.todos.map(x => x.id), [m2.id]);
  const r = await okOp('chatDone', { id: m2.id }, gm); assert.equal(r.msg.done.by, 'Gina GM'); assert.equal(r.counts.todo, 0); assert.equal((await okOp('chatList', {}, owner)).todos.length, 0);
  await okOp('chatDone', { id: m2.id, undo: true }, desk); assert.equal((await st(owner)).chat.todo, 1);
  assert.equal((await op('chatDone', { id: m1.id }, desk)).status, 400, 'not a to-do');
  await okOp('chatTodo', { id: m1.id }, owner); assert.equal((await st(owner)).chat.todo, 2); await okOp('chatTodo', { id: m1.id, on: false }, owner); assert.equal((await st(owner)).chat.todo, 1);
});

await t('a photo: kept as sent (sharp), a small preview in the list, the full one on demand; wrong files and oversize are refused', async () => {
  const full = jpg(900000, 0x33), thumb = jpg(20000, 0x44);
  assert.equal((await op('chatPost', { photo: 'data:text/html;base64,AAAA', thumb }, desk)).status, 400);
  assert.equal((await op('chatPost', { photo: jpg(1500000), thumb }, desk)).status, 413);
  assert.equal((await op('chatPost', { photo: full, thumb: jpg(200000) }, desk)).status, 413);
  m3 = (await okOp('chatPost', { text: 'Broken AC in 204', photo: full, thumb, w: 2400, h: 1800 }, desk)).msg; assert.deepEqual([m3.pic.w, m3.pic.h], [2400, 1800]); assert.equal(m3.pic.thumb, thumb);
  const p = await okOp('chatPhoto', { id: m3.id }, hk); assert.equal(p.dataUrl, full, 'the full photo comes back exactly as it was sent');
  const only = (await okOp('chatPost', { photo: full, thumb, w: 10, h: 10 }, gm)).msg; assert.equal(only.text, ''); assert.equal((await st(owner)).chat.last.text, 'Photo');
});

await t('reactions: one per person, the same one again takes it off', async () => {
  let r = (await okOp('chatReact', { id: m3.id, emoji: '👍' }, gm)).msg; assert.deepEqual(r.react['👍'].map(p => [p.name, p.mine]), [['Gina GM', true]]);
  r = (await okOp('chatReact', { id: m3.id, emoji: '❤️' }, gm)).msg; assert.equal(r.react['👍'], undefined); assert.equal(r.react['❤️'].length, 1);
  r = (await okOp('chatReact', { id: m3.id, emoji: '❤️' }, hk)).msg; assert.equal(r.react['❤️'].length, 2);
  r = (await okOp('chatReact', { id: m3.id, emoji: '❤️' }, gm)).msg; assert.deepEqual(r.react['❤️'].map(p => p.name), ['Mia Maid']);
  r = (await okOp('chatReact', { id: m3.id, emoji: '<script>' }, hk)).msg; assert.equal(r.react, undefined, 'an unknown reaction only takes mine off');
});

await t('keeping up: "since" returns only what is new or changed; older pages load 40 at a time', async () => {
  await new Promise(r => setTimeout(r, 3)); const a = await okOp('chatList', {}, owner); core.clock = () => Date.now() + 5; const none = await okOp('chatList', { since: a.now }, owner); assert.deepEqual(none.msgs, []);
  await okOp('chatReact', { id: m1.id, emoji: '✅' }, desk); const ch = await okOp('chatList', { since: a.now }, owner); assert.deepEqual(ch.msgs.map(x => x.id), [m1.id]); assert.ok(ch.msgs[0].react['✅']);
  core._chatRl = {}; for (let i = 0; i < 39; i++) await okOp('chatPost', { text: 'line ' + i }, owner);
  assert.equal((await op('chatPost', { text: 'one more' }, owner)).status, 200); assert.equal((await op('chatPost', { text: 'too many' }, owner)).status, 429, '40 a minute for one person'); core._chatRl = {};
  const p1 = await okOp('chatList', {}, desk); assert.equal(p1.msgs.length, 40); assert.equal(p1.more, true);
  const p2 = await okOp('chatList', { before: p1.msgs[0].id }, desk); assert.equal(p2.more, false); assert.equal(p2.msgs[0].id, m1.id); assert.ok(p2.msgs.every(x => x.id < p1.msgs[0].id));
  assert.deepEqual(p1.todos.map(x => x.id), [m2.id], 'an open to-do is listed even when its message is on an older page');
});

await t('delete: your own, or any as a manager; the words and the photo are gone at once; front desk cannot delete others', async () => {
  assert.equal((await op('chatDelete', { id: m3.id }, hk)).status, 403);
  await okOp('chatDelete', { id: m3.id }, gm); assert.equal(core.one('SELECT COUNT(*) n FROM chatfile').n, 1, 'only the other photo is left');
  const row = core.one('SELECT text, pic FROM chat WHERE id=?', m3.id); assert.deepEqual([row.text, row.pic], ['', 0]);
  const d = (await okOp('chatList', { before: m3.id + 1 }, desk)).msgs.find(x => x.id === m3.id); assert.deepEqual(Object.keys(d).sort(), ['at', 'del', 'id', 'mine', 'name', 'role', 'upd']);
  assert.equal((await op('chatPhoto', { id: m3.id }, desk)).status, 404); assert.equal((await op('chatReact', { id: m3.id, emoji: '👍' }, desk)).status, 404);
  await okOp('chatDelete', { id: m2.id }, hk); assert.equal((await st(owner)).chat.todo, 0, 'a deleted to-do is no longer pinned');
});

await t('suggestions: "102 is smoking in the room" suggests the smoking fee to the desk (with the hotel\'s amount), a leak suggests a work order; housekeeping sees none; nothing is charged by itself', async () => {
  core._chatRl = {}; const S0 = await st(owner), D = S0.config.bdate, c0 = core.cfg(); c0.policies = { ...(c0.policies || {}), smokingFee: 25000, petFee: 2000 }; core.setKv('config', c0);
  const r = await okOp('resSave', { last: 'Smokey', first: 'Sam', arrive: D, depart: site.addDays(D, 2), type: 'NK', room: '102', rate: 8000 }, desk); await okOp('roomCond', { rooms: ['102'], cond: 'R' }, desk); await okOp('checkIn', { id: r.id, dirtyOk: true }, desk);
  const m = (await okOp('chatPost', { text: '102 is smoking in the room' }, hk)).msg; assert.equal(m.hint, undefined, 'housekeeping gets no suggestion');
  const seen = (await okOp('chatList', {}, desk)).msgs.find(x => x.id === m.id); assert.equal(seen.hint.kind, 'smoke'); assert.equal(seen.hint.ask, 'charge 102 $250 smoking fee'); assert.match(seen.hint.label, /Charge the smoking fee \(\$250\) to room 102 · Smokey/);
  assert.equal(core.balance(r.id), 0, 'a suggestion charges nothing');
  const card = (await call('POST', '/assist/ask', { q: seen.hint.ask }, { cookie: desk })).json.card; assert.ok(card && !card.blocked, 'tapping the suggestion gives the usual card: ' + JSON.stringify(card).slice(0, 200)); assert.equal(card.args.amount, 25000); assert.equal(card.args.comment, 'Smoking fee');
  assert.equal(core.balance(r.id), 0, 'still nothing until the desk confirms'); await okOp(card.op, card.args, desk); assert.ok(core.balance(r.id) >= 25000);
  const hint = async q => ((await okOp('chatPost', { text: q }, gm)).msg.hint || {});
  assert.equal((await hint('guest in 102 has a dog')).ask, 'charge 102 $20 pet fee'); assert.equal((await hint('102 has a service dog')).kind, undefined);
  assert.equal((await hint('107 smells like smoke')).kind, undefined, 'nobody is in 107: no fee to suggest'); assert.equal((await hint('102 is a non-smoking room')).kind, undefined); assert.equal((await hint('somebody is smoking outside')).kind, undefined, 'no room named');
  const w = await hint('toilet in 204 is leaking'); assert.equal(w.kind, 'fix'); assert.equal(w.room, '204'); assert.ok(w.wo);
  // owner, Dec 7: "104 is smoking in rm" then "Can you charge him, please? $50 for smoking fee" = one suggestion for 102 with $50, opening the right guest
  core._chatRl = {}; const m1 = (await okOp('chatPost', { text: '102 is smoking in rm' }, gm)).msg; const m2 = (await okOp('chatPost', { text: 'Can you go ahead and charge him, please? $50 for smoking fee.' }, gm)).msg;
  const l = (await okOp('chatList', {}, desk)).msgs; const h1 = l.find(x => x.id === m1.id).hint, h2 = l.find(x => x.id === m2.id).hint;
  assert.equal(h1.amount, 25000, 'the hotel fee'); assert.equal(h2.amount, 5000, 'the amount written wins'); assert.equal(h2.room, '102'); assert.equal(h2.res, r.id); assert.equal(h2.guest, 'Smokey'); assert.ok(h2.code, 'a charge code is picked'); assert.equal(h2.note, 'Smoking fee');
  const cnt = (await okOp('chatCount', {}, desk)).counts; assert.equal(cnt.hint.id, m2.id, 'the newest open suggestion pops up'); assert.equal(cnt.hint.amount, 5000);
  assert.equal((await okOp('chatCount', {}, hk)).counts.hint, undefined, 'never for housekeeping');
  await okOp('chatHintDone', { ids: [m1.id, m2.id] }, desk); const l2 = (await okOp('chatList', {}, gm)).msgs; assert.equal(l2.find(x => x.id === m2.id).hint.done.by, 'Dee Desk'); { const left = (await okOp('chatCount', {}, gm)).counts.hint; assert.ok(!left || ![m1.id, m2.id].includes(left.id), 'done on one screen = gone on all'); }
  assert.equal((await okOp('chatPost', { text: 'charge 50 please' }, gm)).msg.hint.room, '102', 'right after, "charge him" belongs to the smoking room');
  core.clock = () => Date.now() + 25 * 60000; core._chatRl = {}; { const lm = (await okOp('chatPost', { text: 'charge 50 please' }, gm)).msg; assert.equal(lm.hint, undefined, '20 minutes later it is not linked any more'); core.sql.exec('DELETE FROM chat WHERE id=?', lm.id); } core.clock = () => Date.now();
});

await t('housekeeping status in Staff Chat: "Room 230 is clean and vacant" offers the desk to mark the room; the desk marking it sets the room condition; housekeeping sees no pop-up', async () => {
  const hint = async (q, role) => { core._chatRl = {}; return (await okOp('chatPost', { text: q }, role || gm)).msg.hint || {}; };
  const h = await hint('Room 230 is clean and vacant');
  assert.equal(h.hk, true); assert.equal(h.room, '230'); assert.equal(h.cond, 'C'); assert.match(h.label, /Mark room 230 clean/);
  assert.equal((await hint('214 dirty')).cond, 'D'); assert.equal((await hint('103 is ready to rent')).cond, 'C', 'ready now means clean'); assert.equal((await hint('230 cleaned')).cond, 'C');
  assert.equal((await hint('230 needs cleaning')).cond, 'D', 'needs cleaning = dirty'); assert.equal((await hint('204 is not clean')).cond, 'D', 'not clean = dirty');
  assert.equal((await hint('the room is clean')).hk, undefined, 'no room named: no suggestion'); assert.equal((await hint('having a clean day, thanks 230')).hk, undefined, 'the status word has to follow the room');
  assert.equal((await hint('230 cleaned', hk)).hk, undefined, 'housekeeping itself sees no suggestion');
  // the desk acting on it sets the room condition, then the suggestion closes on every screen
  core._chatRl = {}; const mm = (await okOp('chatPost', { text: 'Room 230 is clean' }, hk)).msg;
  const seen = (await okOp('chatList', {}, desk)).msgs.find(x => x.id === mm.id); assert.equal(seen.hint.cond, 'C'); assert.equal(seen.hint.room, '230');
  await okOp('roomCond', { rooms: [seen.hint.room], cond: seen.hint.cond }, desk); await okOp('chatHintDone', { ids: [mm.id] }, desk);
  assert.equal((core.roomState()['230'] || {}).cond, 'C', 'room 230 is now Clean');
  assert.equal((await okOp('chatList', {}, gm)).msgs.find(x => x.id === mm.id).hint.done.by, 'Dee Desk', 'done on one screen = gone on all');
});

await t('notifications when Hotel Desk is closed (Web Push): only known push services, the message is encrypted for each browser and signed, the writer gets none, a gone browser is forgotten', async () => {
  const PU = await import(path.join(repo, 'cloud/src/hotel-push.js')), b64u = b => Buffer.from(b).toString('base64url'), sent = []; core._chatRl = {};
  const mkBrowser = async () => { const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), auth = crypto.getRandomValues(new Uint8Array(16)); return { kp, auth, pub: new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)) }; };
  const gmB = await mkBrowser(), hkB = await mkBrowser(), subOf = (B, ep) => ({ endpoint: ep, keys: { p256dh: b64u(B.pub), auth: b64u(B.auth) } });
  const key = (await okOp('chatPushKey', {}, gm)).pushKey; assert.equal(Buffer.from(key, 'base64url').length, 65); assert.equal((await okOp('chatPushKey', {}, desk)).pushKey, key, 'made once'); assert.equal((await okOp('chatPushKey', {}, other)).pushKey, key, 'the same key at every hotel: one browser can hear from all of an owner\'s hotels');
  assert.equal((await call('POST', '/internal/pushkey', { candidate: { pub: 'x', jwk: { kty: 'EC', crv: 'P-256', d: 'x' } } }, { cookie: owner })).status, 404, 'nobody outside can ask the directory for the key');
  assert.ok(!BK.TABLES.some(x => /^chat/.test(x)) && !JSON.stringify(core.rows('SELECT k FROM kv')).includes('vapid'), 'the sending key is not in the backups');
  for (const bad of ['https://evil.example.com/push', 'http://fcm.googleapis.com/x', 'https://user@fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://127.0.0.1/x']) assert.equal((await op('chatPushSub', { sub: subOf(gmB, bad) }, gm)).status, 400, bad);
  assert.equal((await op('chatPushSub', { sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'AAAA', auth: 'AAAA' } } }, gm)).status, 400);
  site.fetchFn = async (url, o) => { sent.push({ url, o }); return { status: /gone/.test(url) ? 410 : 201 }; };
  await okOp('chatPost', { text: 'nobody subscribed yet' }, desk); assert.equal(sent.length, 0);
  await okOp('chatPushSub', { sub: subOf(gmB, 'https://fcm.googleapis.com/fcm/send/gm-browser') }, gm); await okOp('chatPushSub', { sub: subOf(hkB, 'https://updates.push.services.mozilla.com/wpush/v2/gone-browser') }, hk);
  await okOp('chatPost', { text: 'Master key is in the safe', todo: true }, gm); assert.deepEqual(sent.map(x => x.url), ['https://updates.push.services.mozilla.com/wpush/v2/gone-browser'], 'the writer gets no notification; the others do');
  assert.equal(core.one('SELECT COUNT(*) n FROM chatsub').n, 1, 'a browser that answered "gone" is forgotten'); sent.length = 0;
  await okOp('chatPost', { text: 'Pool towels are low' }, desk); assert.equal(sent.length, 1); const { url, o } = sent[0]; assert.equal(url, 'https://fcm.googleapis.com/fcm/send/gm-browser');
  assert.equal(o.headers['Content-Encoding'], 'aes128gcm'); const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(o.headers.Authorization); assert.ok(m); assert.equal(m[4], key);
  const claims = JSON.parse(Buffer.from(m[2], 'base64url')); assert.equal(claims.aud, 'https://fcm.googleapis.com'); assert.ok(claims.exp > Date.now() / 1000 && claims.exp < Date.now() / 1000 + 86400 * 62);
  const vk = await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, vk, Buffer.from(m[3], 'base64url'), new TextEncoder().encode(m[1] + '.' + m[2])), 'signed with the hotel key');
  // the browser's side: open the message with its own private key (RFC 8291)
  const body = new Uint8Array(o.body), salt = body.slice(0, 16), idlen = body[20], asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen), te = new TextEncoder(), cat = (...a) => Uint8Array.from(a.flatMap(x => [...x]));
  const hk2 = async (salt, ikm, info, len) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, gmB.kp.privateKey, 256));
  const ikm = await hk2(gmB.auth, secret, cat(te.encode('WebPush: info\0'), gmB.pub, asPub), 32), cek = await hk2(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hk2(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), ct)); assert.equal(plain[plain.length - 1], 2);
  const msg = JSON.parse(new TextDecoder().decode(plain.slice(0, -1))); assert.equal(msg.title, 'Dee Desk · Chat Inn'); assert.equal(msg.body, 'Pool towels are low'); assert.equal(msg.url, '/hotel/#chat');
  assert.ok(!Buffer.from(body).toString('latin1').includes('Pool towels'), 'the words are not readable on the way');
  await okOp('chatPushOff', { endpoint: 'https://fcm.googleapis.com/fcm/send/gm-browser' }, gm); sent.length = 0; await okOp('chatPost', { text: 'after sign out' }, desk); assert.equal(sent.length, 0);
  assert.ok(PU.okEndpoint('https://web.push.apple.com/abc') && PU.okEndpoint('https://wns2-by3p.notify.windows.com/w/?token=x'));
});

await t('notifications in the phone/tablet apps (Firebase): the app token is kept, the server signs in with its key and sends, no key = nothing sent, a removed app is forgotten', async () => {
  core._chatRl = {}; const sent = [];
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const pem = '-----BEGIN PRIVATE KEY-----\n' + Buffer.from(await crypto.subtle.exportKey('pkcs8', kp.privateKey)).toString('base64').replace(/(.{64})/g, '$1\n') + '\n-----END PRIVATE KEY-----\n';
  for (const bad of ['', 'short', 'has spaces in it and is long enough', 'x'.repeat(401), '<script>alert(1)</script>xxxxxxxxxxxx']) assert.equal((await op('chatPushSub', { sub: { fcm: bad } }, gm)).status, 400, bad);
  const tok = 'dGVzdC1waG9uZS10b2tlbg:APA91bH_test-token.123';
  await okOp('chatPushSub', { sub: { fcm: tok } }, gm); assert.ok(core.one("SELECT 1 x FROM chatsub WHERE endpoint=?", 'fcm:' + tok));
  site.fetchFn = async (url, o) => { sent.push({ url, o }); if (/oauth2/.test(url)) return { status: 200, json: async () => ({ access_token: 'ya29.test', expires_in: 3600 }) }; return { status: /gone-later/.test(o.body) ? 404 : 200, text: async () => '' }; };
  site.fcmKey = ''; await okOp('chatPost', { text: 'no key yet' }, desk); assert.equal(sent.length, 0, 'without the Firebase key nothing goes out');
  site.fcmKey = JSON.stringify({ type: 'service_account', project_id: 'hotel-desk-test', client_email: 'fcm@hotel-desk-test.iam.gserviceaccount.com', private_key: pem });
  await okOp('chatPost', { text: 'Room 104 needs towels' }, desk);
  assert.equal(sent[0].url, 'https://oauth2.googleapis.com/token'); const jwt = new URLSearchParams(sent[0].o.body).get('assertion'), [h, b, sg] = jwt.split('.');
  assert.ok(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', kp.publicKey, Buffer.from(sg, 'base64url'), new TextEncoder().encode(h + '.' + b)), 'signed with the service account key');
  const cl = JSON.parse(Buffer.from(b, 'base64url')); assert.equal(cl.iss, 'fcm@hotel-desk-test.iam.gserviceaccount.com'); assert.equal(cl.scope, 'https://www.googleapis.com/auth/firebase.messaging');
  const f = sent.find(x => /fcm\.googleapis\.com\/v1/.test(x.url)); assert.equal(f.url, 'https://fcm.googleapis.com/v1/projects/hotel-desk-test/messages:send'); assert.equal(f.o.headers.Authorization, 'Bearer ya29.test');
  const m = JSON.parse(f.o.body).message; assert.equal(m.token, tok); assert.equal(m.data.body, 'Room 104 needs towels'); assert.equal(m.data.url, '/hotel/#chat'); assert.equal(m.android.priority, 'HIGH');
  sent.length = 0; await okOp('chatPost', { text: 'second one' }, desk); assert.ok(!sent.some(x => /oauth2/.test(x.url)), 'the sign-in is reused for an hour'); assert.equal(sent.length, 1);
  sent.length = 0; await okOp('chatPost', { text: 'from the writer' }, gm); assert.equal(sent.length, 0, 'the writer\'s own phone gets nothing');
  const tok2 = 'gone-later-token-abcdefghijklmnop'; await okOp('chatPushSub', { sub: { fcm: tok2 } }, hk); await okOp('chatPost', { text: 'test' }, desk);
  assert.ok(!core.one("SELECT 1 x FROM chatsub WHERE endpoint=?", 'fcm:' + tok2), 'an app Google says is gone is forgotten');
  await okOp('chatPushOff', { endpoint: 'fcm:' + tok }, gm); sent.length = 0; await okOp('chatPost', { text: 'after sign out' }, desk); assert.equal(sent.length, 0);
  site.fcmKey = '';
});

await t('video calls: only the person picked rings and can answer, only the two in the call can pass signals, one call at a time, nothing is stored', async () => {
  core.clock = () => Date.now(); core._call = null;
  const ppl = (await okOp('callPeople', {}, gm)).people, pid = n => ppl.find(x => x.name === n).id; assert.ok(!ppl.some(x => x.name === 'Gina GM'), 'not yourself'); assert.ok(pid('Dee Desk') && pid('Mia Maid'));
  assert.equal((await op('callStart', { video: true }, gm)).status, 400, 'pick who to call');
  const k = (await okOp('callStart', { to: pid('Dee Desk'), video: true }, gm)).call; assert.equal(k.state, 'ring'); assert.equal(k.mine, true);
  assert.equal((await st(desk)).chat.ring.from, 'Gina GM'); assert.equal((await st(hk)).chat.ring, undefined, 'somebody not called does not ring'); assert.equal((await st(gm)).chat.ring, undefined, 'the caller does not ring');
  assert.equal((await op('callAnswer', { id: k.id }, hk)).status, 403, 'and cannot answer it');
  assert.equal((await op('callStart', { to: pid('Dee Desk') }, desk)).status, 400); assert.equal((await op('callAnswer', { id: k.id }, gm)).status, 400); assert.equal((await op('callSignal', { id: k.id, data: { sdp: 1 } }, gm)).status, 403, 'not answered yet');
  assert.equal((await okOp('callAnswer', { id: k.id }, desk)).call.to, 'Dee Desk'); assert.equal((await st(hk)).chat.ring, undefined);
  await okOp('callSignal', { id: k.id, data: { sdp: { type: 'offer', sdp: 'v=0' } } }, gm); assert.equal((await op('callSignal', { id: k.id, data: { ice: 1 } }, hk)).status, 403, 'a third person cannot join or listen');
  assert.deepEqual((await okOp('callPoll', {}, hk)).sig, []); assert.deepEqual((await okOp('callPoll', {}, desk)).sig, [{ sdp: { type: 'offer', sdp: 'v=0' } }]); assert.deepEqual((await okOp('callPoll', {}, desk)).sig, [], 'read once');
  assert.equal((await op('callSignal', { id: k.id, data: { x: 'y'.repeat(40000) } }, desk)).status, 413);
  await okOp('callEnd', { id: k.id }, hk); assert.equal((await okOp('callPoll', {}, gm)).call.state, 'live', 'somebody else cannot end it'); await okOp('callEnd', { id: k.id }, desk); assert.equal((await okOp('callPoll', {}, gm)).call.state, 'end');
  const k2 = (await okOp('callStart', { to: (await okOp('callPeople', {}, hk)).people[0].id }, hk)).call; core.clock = () => Date.now() + 46000; const p = (await okOp('callPoll', {}, hk)).call; assert.equal(p.state, 'end'); assert.equal(p.why, 'missed'); assert.notEqual(k2.id, k.id);
  assert.ok(!core.rows("SELECT name FROM sqlite_master WHERE name LIKE '%call%'").length, 'no call table: nothing about a call is kept'); core._call = null;
});

await t('everything is deleted after 60 days: messages, photos, read marks; the chat is not in the backups', async () => {
  assert.ok(!BK.TABLES.some(x => /^chat/.test(x)), 'chat tables are never backed up');
  const before = core.one('SELECT COUNT(*) n FROM chat').n; assert.ok(before > 40);
  core.clock = () => Date.now() + 59 * 864e5; core.cronTick({ id: hotel, tz: 'America/Chicago' }, Date.now() + 59 * 864e5); assert.equal(core.one('SELECT COUNT(*) n FROM chat').n, before, 'day 59: still there');
  const late = (await okOp('chatPost', { text: 'written on day 59' }, desk)).msg;
  core.clock = () => Date.now() + 60 * 864e5 + 60000; CHAT.purge(core, core.clock());
  assert.deepEqual(core.rows('SELECT id FROM chat').map(x => x.id), [late.id]); assert.equal(core.one('SELECT COUNT(*) n FROM chatfile').n, 0);
  assert.deepEqual(core.rows('SELECT user FROM chatread').map(x => x.user), ['desk@chat.com'], 'read marks of people who have not opened the chat for 60 days go too');
  core.clock = () => Date.now() + 121 * 864e5; await okOp('chatList', {}, owner); assert.equal(core.one('SELECT COUNT(*) n FROM chat').n, 0, 'opening the chat also cleans up');
});

export const count = n; console.log('\nchat: ' + n + ' passed');
