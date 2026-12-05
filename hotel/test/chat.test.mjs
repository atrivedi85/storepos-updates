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
  const a = await okOp('chatList', {}, owner); core.clock = () => Date.now() + 5; const none = await okOp('chatList', { since: a.now }, owner); assert.deepEqual(none.msgs, []);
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
