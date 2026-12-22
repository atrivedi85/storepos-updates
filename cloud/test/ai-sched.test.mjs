// TrivediAI scheduled tasks (cloud/src/ai-sched.js): make / list / pause / delete, the due-time calculation (time zones, daylight saving),
// a run putting its answer in the chat, and the offline retry that ends as "missed". Fake time, a fake Mac (no network), made-up people.
// Run:  NODE_PATH=$(npm root -g) node --import ./cloud/test/hooks.mjs --test cloud/test/ai-sched.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
import { _studioTest } from '../src/studio.js';
import { nextRun, describe, localToUtc, schedTick } from '../src/ai-sched.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
let h, L, owner, member, staff, S, macUp = true, answers = [], started = [], jobs = [], readCalls = 0, mails = [];
class Br {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  hdr(extra) { return { 'x-ld': '1', 'cf-connecting-ip': this.ip, cookie: Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; '), ...extra }; }
  async call(method, p, body) {
    const r = await fetch(h.url + p, { method, redirect: 'manual', headers: this.hdr(body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async login(u) { const r = await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); }
}
async function makeUser(name, extra) { const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
const D = { sendMail: async (cfg, m) => { mails.push(m); }, validEmail: s => /@/.test(s) };
const T0 = Date.UTC(2026, 11, 19, 12, 0, 0);   // Sat Dec 19 2026 12:00 UTC = 6:00 AM in Chicago
let NOW = T0;
const tick = async (ms = 0) => { NOW += ms; await schedTick(L, NOW, D); };
let drain;
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('owner1', { admin: true, email: 'owner@example.com' }); await makeUser('member1', { apps: { ai: true, aimedia: true }, email: 'm@example.com' }); await makeUser('staff1', { apps: { hotel: true } });
  owner = new Br('10.0.0.1'); await owner.login('owner1'); member = new Br('10.0.0.2'); await member.login('member1'); staff = new Br('10.0.0.3'); await staff.login('staff1');
  L.schedNow = () => NOW; L.setCfg({ ...L.cfg(), mail: { user: 'site@example.com' } });
  S = _studioTest.st(L); S.info = { version: '1.26.0', media: { ready: true, image: true, video: false } };
  // the fake Mac: answers what the website asks it, straight away
  drain = setInterval(() => {
    if (macUp) S.seen = Date.now();
    while (macUp && S.queue.length) {
      const it = S.queue.shift(), w = S.pending.get(it.id); if (!w) continue; S.pending.delete(it.id); clearTimeout(w.to);
      let data = {};
      if (it.op === 'ai_models') data = { ready: true, models: [{ name: 'sample-coder:latest' }], busy: 0, max: 3 };
      else if (it.op === 'ai_start') { const q = JSON.parse(new TextDecoder().decode(it.body)); started.push(q); data = { id: 'ans' + started.length + 'abcdef', model: 'sample-coder:latest' }; }
      else if (it.op === 'ai_read') { readCalls++; const a = answers[Number(/^ans(\d+)/.exec(it.args.id)[1]) - 1] || { text: 'Fine.' }; data = a.gone ? null : { text: it.args.from ? '' : a.text, next: a.text.length, done: a.slow && readCalls % 2 ? false : true, make: a.make, model: 'sample-coder:latest', error: a.error || '' }; if (!data) { w.reject(Object.assign(new Error('That answer is no longer on the Mac.'), { code: 400 })); continue; } }
      else if (it.op === 'media_new') { jobs.push(it.args); data = { job: { id: 'job' + jobs.length + 'abcdef', state: 'waiting' } }; }
      w.resolve({ data, bytes: new Uint8Array(0) });
    }
  }, 2);
});
after(() => { clearInterval(drain); h.close(); });
const mk = (extra) => ({ prompt: 'Give me the weather for Evansville and today\'s news headlines.', repeat: 'weekdays', time: '07:00', tz: 'America/Chicago', ...extra });
const chatOf = (u, id) => { const r = L.sql.exec('SELECT data, unread FROM tai_chat WHERE user=? AND id=?', u, id).toArray()[0]; return r ? { msgs: JSON.parse(r.data), unread: r.unread } : null; };

test('due times: time zones, weekdays, weekly, monthly, once', () => {
  const t = (o) => ({ hhmm: '07:00', tz: 'America/Chicago', day: '', date: '', ...o });
  // Sat Dec 19 2026 6:00 AM Chicago -> weekday 7:00 AM is Monday Dec 21 (Sat and Sun skipped)
  assert.equal(new Date(nextRun(t({ rep: 'weekdays' }), T0)).toISOString(), '2026-12-21T13:00:00.000Z');
  assert.equal(new Date(nextRun(t({ rep: 'daily' }), T0)).toISOString(), '2026-12-19T13:00:00.000Z');   // today 7:00 AM is still ahead
  assert.equal(new Date(nextRun(t({ rep: 'daily' }), Date.UTC(2026, 11, 19, 13, 0, 0))).toISOString(), '2026-12-20T13:00:00.000Z');   // exactly at 7:00 the next one is tomorrow
  assert.equal(new Date(nextRun(t({ rep: 'weekly', day: '1', hhmm: '09:00' }), T0)).toISOString(), '2026-12-21T15:00:00.000Z');   // Monday 9 AM
  assert.equal(new Date(nextRun(t({ rep: 'daily' }), T0 + 1)).toISOString(), '2026-12-19T13:00:00.000Z');
  // the same wall-clock time in two zones is two different moments
  assert.equal(new Date(nextRun({ ...t({ rep: 'daily' }), tz: 'Asia/Kolkata' }, T0)).toISOString(), '2026-12-20T01:30:00.000Z');
  // monthly on the 31st runs on the last day of a short month
  assert.equal(new Date(nextRun(t({ rep: 'monthly', day: '31' }), Date.UTC(2027, 1, 1))).toISOString(), '2027-02-28T13:00:00.000Z');
  assert.equal(new Date(nextRun(t({ rep: 'monthly', day: '1', hhmm: '08:00' }), T0)).toISOString(), '2027-01-01T14:00:00.000Z');
  // once: in the future yes, in the past nothing
  assert.equal(new Date(nextRun(t({ rep: 'once', date: '2026-12-25', hhmm: '08:00' }), T0)).toISOString(), '2026-12-25T14:00:00.000Z');
  assert.equal(nextRun(t({ rep: 'once', date: '2026-12-01' }), T0), 0);
});
test('due times: daylight saving (clocks go forward in March, back in November)', () => {
  const t = (o) => ({ hhmm: '07:00', tz: 'America/Chicago', day: '', date: '', ...o });
  // 7:00 AM is 13:00 UTC in winter and 12:00 UTC in summer: it stays 7:00 AM on the clock
  assert.equal(new Date(nextRun(t({ rep: 'daily' }), Date.UTC(2027, 2, 13, 14, 0, 0))).toISOString(), '2027-03-14T12:00:00.000Z');   // Sun Mar 14 2027: the day the clocks go forward
  assert.equal(new Date(nextRun(t({ rep: 'daily' }), Date.UTC(2026, 10, 1, 14, 0, 0))).toISOString(), '2026-11-02T13:00:00.000Z');   // Nov 1 2026: clocks went back; Nov 2 is winter time
  // 2:30 AM does not exist on Mar 14 2027: it runs at 3:30 AM (08:30 UTC)
  assert.equal(new Date(localToUtc(2027, 3, 14, 2, 30, 'America/Chicago')).toISOString(), '2027-03-14T08:30:00.000Z');
  // 1:30 AM happens twice on Nov 1 2026: the first one (06:30 UTC)
  assert.equal(new Date(localToUtc(2026, 11, 1, 1, 30, 'America/Chicago')).toISOString(), '2026-11-01T06:30:00.000Z');
  // a zone that does not change
  assert.equal(new Date(localToUtc(2027, 7, 1, 7, 0, 'Asia/Kolkata')).toISOString(), '2027-07-01T01:30:00.000Z');
});
test('plain-words description', () => {
  assert.equal(describe({ rep: 'weekdays', hhmm: '07:00' }), 'every weekday at 7:00 AM');
  assert.equal(describe({ rep: 'weekly', day: '1', hhmm: '21:05' }), 'every Monday at 9:05 PM');
  assert.equal(describe({ rep: 'monthly', day: '22', hhmm: '00:00' }), 'on the 22nd of every month at 12:00 AM');
  assert.equal(describe({ rep: 'once', date: '2026-12-25', hhmm: '12:00' }), 'once on Dec 25, 2026 at 12:00 PM');
});

test('make, list, edit, pause, delete; only people who may chat; ten at most; only your own', async () => {
  assert.equal((await staff.call('POST', '/api/tai/sched', mk())).status, 403);
  assert.equal((await staff.call('GET', '/api/tai/sched')).status, 403);
  assert.equal((await member.call('POST', '/api/tai/sched', mk({ prompt: '' }))).status, 400);
  assert.equal((await member.call('POST', '/api/tai/sched', mk({ tz: 'Mars/Base' }))).status, 400);
  assert.equal((await member.call('POST', '/api/tai/sched', mk({ repeat: 'hourly' }))).status, 400);
  assert.equal((await member.call('POST', '/api/tai/sched', mk({ repeat: 'once', date: '2026-12-01' }))).status, 400);   // already passed
  assert.equal((await member.call('POST', '/api/tai/sched', mk({ repeat: 'weekly' }))).status, 400);   // no day
  const c = await member.call('POST', '/api/tai/sched', mk()); assert.equal(c.status, 200, JSON.stringify(c.data));
  const t = c.data.task; assert.equal(t.when, 'every weekday at 7:00 AM'); assert.equal(t.next, Date.UTC(2026, 11, 21, 13, 0, 0)); assert.equal(t.paused, false);
  let l = (await member.call('GET', '/api/tai/sched')).data; assert.equal(l.tasks.length, 1); assert.equal(l.max, 10);
  assert.equal((await owner.call('GET', '/api/tai/sched')).data.tasks.length, 0);   // nobody else's
  assert.equal((await owner.call('POST', '/api/tai/sched/delete', { id: t.id })).status, 404);
  let u = await member.call('POST', '/api/tai/sched/update', { id: t.id, repeat: 'weekly', day: 'Friday', time: '9:30', prompt: 'Make a picture for our weekly special.' });
  assert.equal(u.status, 200, JSON.stringify(u.data)); assert.equal(u.data.task.when, 'every Friday at 9:30 AM'); assert.equal(u.data.task.next, Date.UTC(2026, 11, 25, 15, 30, 0));
  u = await member.call('POST', '/api/tai/sched/pause', { id: t.id }); assert.equal(u.data.task.paused, true); assert.equal(u.data.task.next, 0);
  u = await member.call('POST', '/api/tai/sched/pause', { id: t.id, paused: false }); assert.equal(u.data.task.paused, false); assert.equal(u.data.task.next, Date.UTC(2026, 11, 25, 15, 30, 0));
  assert.equal((await member.call('POST', '/api/tai/sched/delete', { id: t.id })).status, 200);
  assert.equal((await member.call('GET', '/api/tai/sched')).data.tasks.length, 0);
  for (let i = 0; i < 10; i++) assert.equal((await member.call('POST', '/api/tai/sched', mk({ time: '0' + i + ':00' }))).status, 200);
  const x = await member.call('POST', '/api/tai/sched', mk()); assert.equal(x.status, 400); assert.match(x.data.error, /10 scheduled/);
  for (const k of (await member.call('GET', '/api/tai/sched')).data.tasks) await member.call('POST', '/api/tai/sched/delete', { id: k.id });
});

test('a run: at the time the question goes to the Mac and the answer lands in the chat with a Scheduled label and an unread dot', async () => {
  answers = []; started = []; NOW = T0;
  const c = (await member.call('POST', '/api/tai/sched', mk({ chat: 'chat1', email: true }))).data.task;
  await tick(); assert.equal(started.length, 0);   // not yet
  NOW = c.next - 1000; await tick(); assert.equal(started.length, 0);
  answers[0] = { text: 'Sunny, 41 F in Evansville.\n\nHeadlines: 1) ...' };
  await tick(1000); assert.equal(started.length, 1);   // due: asked the Mac
  const q = started[0]; assert.equal(q.messages[1].content, c.prompt); assert.match(q.messages[0].content, /scheduled task/); assert.equal(q.schedule, false);
  assert.equal(q.media.image, true);   // member1 has the pictures switch (Dec 21 2026); without it: ai-media-switch.test.mjs (a login without TrivediAI cannot schedule at all: see the 'switched off' test)
  await tick(5000);   // the answer is read
  const ch = chatOf('member1', 'chat1'); assert.ok(ch, 'the chat was made'); assert.equal(ch.unread, 1);
  const a = ch.msgs.find(m => m.role === 'assistant'); assert.match(a.content, /Sunny/); assert.equal(a.sched.when, 'every weekday at 7:00 AM'); assert.ok(a.srv);
  assert.equal(ch.msgs[0].role, 'user'); assert.equal(ch.msgs[0].content, c.prompt);
  assert.equal(mails.length, 1); assert.equal(mails[0].to, 'm@example.com'); assert.match(mails[0].text, /Sunny/);
  const l = (await member.call('GET', '/api/tai/chats')).data; assert.equal(l.chats.find(x => x.id === 'chat1').unread, 1);
  assert.deepEqual((await member.call('GET', '/api/tai/sched')).data.unread, ['chat1']);
  let t = (await member.call('GET', '/api/tai/sched')).data.tasks[0]; assert.equal(t.running, false); assert.equal(t.next, Date.UTC(2026, 11, 22, 13, 0, 0)); assert.ok(t.last);   // the next one is Tuesday
  // opening the chat clears the dot
  assert.equal((await member.call('GET', '/api/tai/chats/one?id=chat1')).status, 200);
  assert.deepEqual((await member.call('GET', '/api/tai/sched')).data.unread, []);
  // the page saves its (older) copy of the chat: what the task wrote is kept
  const mine = ch.msgs.filter(m => !m.srv); const sv = await member.call('POST', '/api/tai/chats/save', { id: 'chat1', title: 'x', msgs: [{ role: 'user', content: 'hello' }, { role: 'assistant', content: 'hi' }] });
  assert.equal(sv.data.added, 2); assert.equal(chatOf('member1', 'chat1').msgs.length, 4);
  const sv2 = await member.call('POST', '/api/tai/chats/save', { id: 'chat1', title: 'x', msgs: chatOf('member1', 'chat1').msgs }); assert.equal(sv2.data.added, 0); assert.equal(chatOf('member1', 'chat1').msgs.length, 4);   // no copies
  void mine;
  await member.call('POST', '/api/tai/sched/delete', { id: c.id });
});

test('a run for the owner may make a picture: the job starts and its card is in the chat', async () => {
  answers = []; started = []; jobs = []; NOW = T0;
  const c = (await owner.call('POST', '/api/tai/sched', mk({ prompt: 'Make a picture for our Instagram post about the weekly special.', repeat: 'weekly', day: 'monday', time: '09:00', proj: '' }))).data.task;
  answers[0] = { text: 'Here you go.', make: { mode: 'image', prompt: 'A weekly special poster, warm light', shape: 'square' } };
  NOW = c.next; await tick(); assert.equal(started[0].media.image, true); await tick(5000);
  assert.equal(jobs.length, 1); assert.equal(jobs[0].mode, 'image'); assert.equal(jobs[0].who, 'owner1');
  const ch = chatOf('owner1', c.chat || L.sql.exec('SELECT chat FROM tai_sched WHERE id=?', c.id).one().chat);
  const md = ch.msgs.find(m => m.media); assert.equal(md.media.state, 'waiting'); assert.equal(md.media.job, 'job1abcdef'); assert.equal(md.media.mode, 'image'); assert.ok(md.sched);
  assert.match(L.sql.exec('SELECT title FROM tai_chat WHERE user=?', 'owner1').toArray()[0].title, /^Scheduled: /);   // no chat named: a new one was made and is used from now on
  await owner.call('POST', '/api/tai/sched/delete', { id: c.id });
});

test('the Mac is off: tried again every 2 minutes, then marked missed after 2 hours; if it comes back in time the run happens', async () => {
  answers = []; started = []; NOW = T0; macUp = false; S.seen = 0;
  const c = (await member.call('POST', '/api/tai/sched', mk({ chat: 'chat2', repeat: 'daily', time: '07:00' }))).data.task;
  NOW = c.next; await tick(); let t = (await member.call('GET', '/api/tai/sched')).data.tasks[0];
  assert.equal(t.running, true); assert.match(t.note, /not connected/); assert.equal(started.length, 0);
  for (let i = 0; i < 20; i++) await tick(2 * 60 * 1000);   // 40 minutes
  assert.equal(started.length, 0); assert.equal(chatOf('member1', 'chat2'), null);   // still waiting quietly
  // it comes back inside the two hours
  macUp = true; S.seen = Date.now(); answers[0] = { text: 'Late but here.' }; await tick(2 * 60 * 1000); await tick(5000); await tick(5000);
  assert.equal(started.length, 1); assert.match(chatOf('member1', 'chat2').msgs.find(m => m.role === 'assistant').content, /Late but here/);
  // next day: the Mac stays off for more than 2 hours -> missed, with a note, and a message in the chat
  macUp = false; S.seen = 0; started = [];
  t = (await member.call('GET', '/api/tai/sched')).data.tasks[0]; NOW = t.next; await tick();
  for (let i = 0; i < 62; i++) await tick(2 * 60 * 1000);   // 2 hours 4 minutes
  t = (await member.call('GET', '/api/tai/sched')).data.tasks[0];
  assert.equal(t.running, false); assert.match(t.note, /^Missed/); assert.equal(started.length, 0);
  const miss = chatOf('member1', 'chat2').msgs.filter(m => m.error); assert.equal(miss.length, 1); assert.match(miss[0].error, /Missed/);
  assert.ok(t.next > NOW);   // the next day's run is still planned
  macUp = true; await member.call('POST', '/api/tai/sched/delete', { id: c.id });
});

test('if the Mac forgets the answer (it restarted) the question is asked again; once-only tasks finish; paused ones do not run', async () => {
  answers = []; started = []; macUp = true; NOW = T0 + 30 * 86400000;
  const date = new Date(NOW + 86400000).toISOString().slice(0, 10);
  const c = (await member.call('POST', '/api/tai/sched', mk({ chat: 'chat3', repeat: 'once', date, time: '08:00' }))).data.task;
  const p = (await member.call('POST', '/api/tai/sched', mk({ chat: 'chat4', repeat: 'daily' }))).data.task; await member.call('POST', '/api/tai/sched/pause', { id: p.id });
  answers[0] = { text: 'x', gone: true }; answers[1] = { text: 'Second try worked.' };
  NOW = c.next; await tick(); await tick(5000); await tick(125000); await tick(5000); await tick(5000);
  assert.equal(started.length, 2); assert.match(chatOf('member1', 'chat3').msgs.find(m => m.role === 'assistant').content, /Second try/);
  const t = (await member.call('GET', '/api/tai/sched')).data.tasks.find(x => x.id === c.id); assert.equal(t.finished, true); assert.equal(t.next, 0);
  assert.equal(chatOf('member1', 'chat4'), null);
  for (const k of (await member.call('GET', '/api/tai/sched')).data.tasks) await member.call('POST', '/api/tai/sched/delete', { id: k.id });
});

test('"Run now" and a login that is switched off', async () => {
  answers = []; started = []; NOW = T0; answers[0] = { text: 'Now!' };
  const c = (await member.call('POST', '/api/tai/sched', mk({ chat: 'chat5' }))).data.task;
  await member.call('POST', '/api/tai/sched/run', { id: c.id }); await tick(1000); await tick(5000);
  assert.equal(started.length, 1); assert.match(chatOf('member1', 'chat5').msgs.find(m => m.role === 'assistant').content, /Now!/);
  const u = L.one('SELECT data FROM users WHERE username=?', 'member1'), d = JSON.parse(u.data); d.apps = { ai: false }; L.sql.exec('UPDATE users SET data=? WHERE username=?', JSON.stringify(d), 'member1');
  await member.call('POST', '/api/tai/sched/run', { id: c.id }).catch(() => {});   // (the login may no longer reach the page; set the time by hand)
  L.sql.exec('UPDATE tai_sched SET next=? WHERE id=?', NOW, c.id); await tick(1000);
  const t = L.one('SELECT paused, note FROM tai_sched WHERE id=?', c.id); assert.equal(t.paused, 1); assert.match(t.note, /turned off/); assert.equal(started.length, 1);
});
