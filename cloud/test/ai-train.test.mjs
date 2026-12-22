// The owner's AI PC learning from its own data (see ai-train/README.md): the website side.
//   1. {t:'train-export', kind:'hotel'} over the AI PC's WebSocket -> the masked "what staff asked" list of every hotel, merged.
//   2. POST /api/ai/train-books (owner only, from the browser) -> passed to the AI PC job /api/ai/train-collect, never kept here.
// Everything below is made up. Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-train.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { start } from './harness.mjs';
const { WebSocket: WS } = createRequire('/opt/npm-tools/node_modules/')('ws');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault;
const LR = await import('../src/hotel-learn.js');
const TR = await import('../src/hotel-train.js');

const PW = 'correct horse battery', AIKEY = crypto.randomBytes(32).toString('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const HA = 'a'.repeat(18), HB = 'b'.repeat(18);
let h, L, ai = null, jobs = [], inbox = [];

class Browser {
  constructor(base) { this.base = base; this.jar = {}; }
  async call(method, path, body) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(this.base + path, { method, headers: { 'x-ld': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) { if (m[2] === '') delete this.jar[m[1]]; else this.jar[m[1]] = m[2]; } }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async signIn(username) { const r = await this.call('POST', '/api/login', { username, auth: await V.authFor(username, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); return r; }
}
async function makeUser(username, admin) {
  const nv = await V.newVault(PW), u = { username, name: username, admin: !!admin, created: new Date().toISOString(), vault: nv.vault };
  L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u);
}
function connectAi(status) {
  return new Promise(res => {
    const ws = ai = new WS(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
    ws.on('open', () => { ws.send(JSON.stringify({ t: 'status', status })); setTimeout(res, 100); });
    ws.on('message', raw => {
      const m = JSON.parse(raw.toString());
      if (m.t === 'job') { jobs.push({ path: m.path, body: m.body }); ws.send(JSON.stringify(m.path === '/api/ai/train-collect' ? { t: 'done', id: m.id, result: { saved: m.body.pairs.length, total: m.body.pairs.length + 5 } } : { t: 'done', id: m.id, error: 'unexpected' })); }
      else inbox.push(m);
    });
  });
}
const askExport = async (kind, id = 'e' + Math.random().toString(36).slice(2, 8)) => { const n = inbox.length; ai.send(JSON.stringify({ t: 'train-export', id, kind })); for (let i = 0; i < 100; i++) { await sleep(30); const m = inbox.slice(n).find(x => x.t === 'train-data' && x.id === id); if (m) return m; } throw new Error('no answer'); };
const post = (core, q, tool, params, outcome = 'answered', vote = 0) => { const id = LR.recordAsk(core, { bdate: '2026-12-02' }, { role: 'desk' }, { q, tool, params, outcome, total: 3 }); if (vote) core.sql.exec('UPDATE asklog SET vote=? WHERE id=?', vote, id); return id; };
const addRes = (core, id, last, first, phone) => core.sql.exec('INSERT INTO res(id,status,arrive,depart,room,name,data) VALUES(?,?,?,?,?,?,?)', id, 'out', '2026-11-01', '2026-11-03', '101', last + ', ' + first, JSON.stringify({ id, conf: String(10000 + id), last, first, phone, status: 'out', arrive: '2026-11-01', depart: '2026-11-03', room: '101', history: [] }));

before(async () => {
  globalThis.__realFetch = globalThis.fetch;
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  const C = L.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); L.setCfg(C);
  await makeUser('raj', true); await makeUser('sam', false);
  // two hotels in the directory, each with its own database
  const dirStub = h.env.HOTEL.get(h.env.HOTEL.idFromName('directory'));
  await dirStub.fetch(new Request('https://trivedipos.com/hotel/api/internal/hotels', { headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1' } }));
  const dir = h.inst('hotel|directory').dir;
  dir.saveHotel({ id: HA, name: 'Birch Inn Secretname', status: 'active', tz: 'America/New_York', slug: 'birch' }); dir.saveHotel({ id: HB, name: 'Cedar Lodge Hiddenname', status: 'active', tz: 'America/New_York', slug: 'cedar' });
  dir.saveHotel({ id: 'c'.repeat(18), name: 'Off Hotel', status: 'off', tz: 'America/New_York', slug: 'off' });
  for (const id of [HA, HB]) await h.env.HOTEL.get(h.env.HOTEL.idFromName('h:' + id)).fetch(new Request('https://trivedipos.com/hotel/api/train', { headers: { 'x-hd-kind': 'train' } }));
  const a = h.inst('hotel|h:' + HA).core, b = h.inst('hotel|h:' + HB).core;
  addRes(a, 1, 'Thornberry', 'Gwendolyn', '502-555-0142'); addRes(a, 2, "O'Malley", 'Sean', '5025550177'); addRes(a, 3, 'Wu', 'Li', ''); addRes(b, 1, 'Quillfeather', 'Zebediah', '');
  const rows = [
    [a, 'Who was in room 155 in December?', 'find_stays', { room: '155', from: '2026-12-01', to: '2026-12-31' }],
    [a, 'who arrives today', 'day_list', { kind: 'arrivals', date: '2026-12-02' }],
    [a, 'Show me dirty rooms', 'housekeeping', { kind: 'dirty' }],
    [a, 'Is Thornberry on the do not rent list', 'dnr_search', { name: 'Thornberry' }],            // a typed name: the row must be dropped
    [a, 'stays for Gwendolyn Thornberry', 'find_stays', { guest: 'Gwendolyn Thornberry' }],         // a typed name: dropped
    [a, 'call 502-555-0142 about room 101 for O\'Malley', 'find_stays', { room: '101' }],           // phone and name in the text
    [a, 'who is Zorblatt Quimby', 'find_guests', { from: '2026-12-01' }],                           // a name the hotel does not know: not an everyday word -> dropped
    [a, 'email wu@example.com about the balance', 'balances', { scope: 'in_house' }],
    [a, 'balances for conf 10234', 'balances', { scope: 'all' }],
    [a, 'what is the weather', 'housekeeping', { kind: 'dirty' }, 'answered', -1],                  // thumbs down: dropped
    [a, 'revenue by room type last month', 'revenue_by_type', { from: '2026-11-01', to: '2026-11-30' }, 'answered', 1],
    [b, 'revenue by room type last month', 'revenue_by_type', { from: '2026-11-01', to: '2026-11-30' }],   // same question from the other hotel: listed once
    [b, 'ready rooms', 'housekeeping', { kind: 'ready' }],
    [b, 'tell Zebediah Quillfeather the rate', 'hotel_numbers', { from: '2026-12-01' }],
    [b, 'nothing matched this', '', {}, 'none'],                                                    // no lookup chosen: not used
  ];
  for (const [core, q, tool, params, outcome, vote] of rows) post(core, q, tool, params, outcome, vote);
  await connectAi({ ok: true, hasText: true, hasVision: true, pdfstudioScan: true });
});
after(() => { try { ai && ai.close(); } catch (e) { /* closed */ } h.close(); });

test('the AI PC gets the masked question list: useful rows in, names/phones/e-mails/conf numbers/hotel names out', async () => {
  const m = await askExport('hotel'); assert.equal(m.ok, true, JSON.stringify(m)); assert.equal(m.hotels, 2);
  const text = JSON.stringify(m), qs = m.rows.map(r => r.q);
  for (const secret of ['Thornberry', 'Gwendolyn', "O'Malley", 'Malley', 'Sean', 'Quillfeather', 'Zebediah', 'Zorblatt', 'Quimby', '502-555-0142', '5025550177', '0142', 'wu@example.com', '@', '10234', 'Secretname', 'Hiddenname', 'Birch', 'Cedar', HA, HB, 'Wu']) assert.ok(!text.includes(secret), 'leaked: ' + secret);
  assert.ok(qs.includes('Who was in room 155 in December?'));
  assert.ok(qs.some(q => /dirty rooms/i.test(q)) && qs.some(q => /ready rooms/i.test(q)) && qs.some(q => /arrives today/.test(q)));
  assert.ok(!qs.some(q => /weather/.test(q)), 'a thumbs-down row must not be used');
  assert.ok(!qs.some(q => /nothing matched/.test(q)), 'a question with no lookup must not be used');
  const rev = m.rows.filter(r => r.tool === 'revenue_by_type'); assert.equal(rev.length, 1); assert.equal(rev[0].n, 2); assert.equal(rev[0].up, 1);
  const r155 = m.rows.find(r => r.tool === 'find_stays' && r.params.room === '155'); assert.deepEqual(r155.params, { room: '155', from: '2026-12-01', to: '2026-12-31' }); assert.equal(r155.today, '2026-12-02');
  for (const r of m.rows) { assert.deepEqual(Object.keys(r).sort(), ['n', 'params', 'q', 'today', 'tool', 'up']); assert.ok(Object.keys(r.params).every(k => TR.SAFE_KEYS.includes(k))); }
  // the row where the AI had put a typed name in the lookup is never listed
  assert.ok(!m.rows.some(r => 'guest' in r.params || 'name' in r.params || 'company' in r.params));
  assert.ok(m.rows.length <= 6000);
});

test('the AI PC gets the masked guest message -> desk reply pairs right after the question list; names, links and hotel names stay out', async () => {
  const a = h.inst('hotel|h:' + HA).core, b = h.inst('hotel|h:' + HB).core, t0 = Date.now() - 7200e3;
  const thread = (core, cx, guest) => { core.sql.exec("INSERT INTO gthreads(cx, provider, guest, last_at, last_text, unread) VALUES(?, 'test', ?, ?, '', 0)", cx, guest, t0); return core.one('SELECT id FROM gthreads WHERE cx=?', cx).id; };
  const say = (core, th, dir, text, k) => core.sql.exec("INSERT INTO gmsgs(thread, cx, dir, text, sender, at, state, err, att) VALUES(?, '', ?, ?, 'x', ?, ?, '', '')", th, dir, text, t0 + k * 1000, dir === 'out' ? 'sent' : 'ok');
  const ta = thread(a, 'r-a', 'Gwendolyn Thornberry'), tb = thread(b, 'r-b', 'Zebediah Quillfeather');
  say(a, ta, 'in', 'What time is checkout?', 1); say(a, ta, 'out', 'Checkout is at 11:00 AM. Thank you!', 2);
  say(a, ta, 'in', 'This is Gwendolyn, can I bring my dog?', 3); say(a, ta, 'out', 'Yes Gwendolyn, dogs are welcome.', 4);   // the reply names her: out
  say(a, ta, 'in', 'Thanks for the stay at Birch Inn Secretname', 5); say(a, ta, 'out', 'Thank you, come again.', 6);           // the hotel's name: out
  say(b, tb, 'in', 'What time is checkout?', 1); say(b, tb, 'out', 'Checkout is at 11:00 AM. Thank you!', 2);                    // same pair at the other hotel: listed once
  say(b, tb, 'in', 'call me at 502-555-0199 or zeb@mail.example', 3); say(b, tb, 'out', 'We will call you shortly.', 4);         // an e-mail: out
  const m = await askExport('replies'); assert.equal(m.ok, true, JSON.stringify(m)); assert.equal(m.hotels, 2);
  assert.equal(m.rows.length, 1, JSON.stringify(m.rows)); assert.deepEqual(m.rows[0].convo, [{ who: 'guest', text: 'What time is checkout?' }]); assert.equal(m.rows[0].reply, 'Checkout is at 11:00 AM. Thank you!');
  const text = JSON.stringify(m); for (const secret of ['Thornberry', 'Gwendolyn', 'Quillfeather', 'Zebediah', 'Secretname', 'Birch', 'Cedar', 'zeb@', '0199', HA, HB]) assert.ok(!text.includes(secret), 'leaked: ' + secret);
  assert.equal((await askExport('replies')).ok, false, 'at most once a minute for this list too');
});

test('asking again straight away is refused (at most once a minute); an unknown kind is refused', async () => {
  const m = await askExport('hotel'); assert.equal(m.ok, false); assert.match(m.error, /too often/);
  const u = await askExport('nonsense'); assert.equal(u.ok, false);
});

test('the books cannot be listed from the website (they are locked there); the answer says what to do', async () => {
  const m = await askExport('ledger'); assert.equal(m.ok, false); assert.match(m.error, /locked/); assert.match(m.error, /Teach my AI PC/); assert.ok(!m.rows);
});

test('a browser cannot reach the hotel list, even with the internal header', async () => {
  for (const hdr of [{ 'x-hd-kind': 'train' }, { 'x-hd-kind': 'train', 'x-hd-internal': '1' }]) {
    const r = await fetch(h.url + '/hotel/api/train', { headers: hdr }); assert.ok([401, 404].includes(r.status), String(r.status)); assert.ok(!/rows/.test(await r.text()));
  }
});

test('"Teach my AI PC from these books": the owner only; passed to the AI PC; capped; nothing kept or logged here', async () => {
  const sam = new Browser(h.url), raj = new Browser(h.url); await sam.signIn('sam'); await raj.signIn('raj');
  const pairs = [{ payee: 'SAMS CLUB #1234', memo: 'supplies', amount: -123.456, account: 'Checking', accountKind: 'bank', bankDeposit: false, category: 'Hotel Supplies', junk: 'x' }, { payee: 'ZZ-UNIQUE-PAYEE-MARK', memo: '', amount: 50, accountKind: 'bank', category: 'Income' }, { payee: '', category: 'x' }];
  const CO = 'c-0123456789abcdef.json';   // raj's own company, with the AI turned on for it (ai-consent.js)
  L.sql.exec('INSERT OR IGNORE INTO companies(file, owner, keys) VALUES(?,?,?)', CO, 'raj', JSON.stringify({ owner: 'raj', members: {} }));
  assert.equal((await raj.call('POST', '/api/me/ai-use', { file: CO, on: true })).status, 200);
  const body = { company: 'Test Co', file: CO, categories: [{ name: 'Hotel Supplies', type: 'expense' }, { name: 'Income', type: 'income' }], pairs };
  assert.equal((await sam.call('POST', '/api/ai/train-books', body)).status, 403);
  assert.equal((await new Browser(h.url).call('POST', '/api/ai/train-books', body)).status, 401);
  jobs = []; const r = await raj.call('POST', '/api/ai/train-books', body); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.saved, 2);
  assert.equal(jobs.length, 1); assert.equal(jobs[0].path, '/api/ai/train-collect'); assert.equal(jobs[0].body.pairs.length, 2); assert.equal(jobs[0].body.pairs[0].amount, -123.46); assert.ok(!('junk' in jobs[0].body.pairs[0])); assert.equal(jobs[0].body.company, 'Test Co');
  assert.equal((await raj.call('POST', '/api/ai/train-books', { ...body, pairs: [] })).status, 400);
  const big = await raj.call('POST', '/api/ai/train-books', { ...body, pairs: Array.from({ length: 5000 }, (_, i) => ({ payee: 'P' + i, category: 'Income', amount: 1 })) }); assert.equal(big.status, 200); assert.equal(jobs.at(-1).body.pairs.length, 3000);
  const log = L.rows('SELECT line FROM log').map(x => x.line).join('\n'); assert.match(log, /sent 2 categorized transactions to the AI PC/); assert.ok(!/SAMS CLUB|ZZ-UNIQUE|Hotel Supplies/.test(log));
  const dump = JSON.stringify(L.rows("SELECT * FROM cfg")) + JSON.stringify(L.rows('SELECT * FROM log')); assert.ok(!/SAMS CLUB|ZZ-UNIQUE/.test(dump));
});

test('with the AI PC off, sending books is a plain 503', async () => {
  ai.close(); await sleep(200);
  const raj = new Browser(h.url); await raj.signIn('raj');
  const r = await raj.call('POST', '/api/ai/train-books', { company: 'x', file: 'c-0123456789abcdef.json', categories: [{ name: 'A', type: 'expense' }], pairs: [{ payee: 'P', category: 'A', amount: 1 }] });
  assert.equal(r.status, 503); assert.match(r.data.error, /AI PC/);
});
