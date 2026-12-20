// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-apps.test.mjs
// TrivediAI app connections (Dec 20 2026, cloud/src/ai-apps.js + home/agent/trivedi_home.py): the AI looks things up, read only, in the person's OWN
// Hotel Desk / Store POS / Back Office. This starts the REAL Mac program against the test server with a stand-in for Ollama. Made-up people, hotels and numbers only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { start } from './harness.mjs';
import { _studioTest } from '../src/studio.js';
import { runLookup, TOOL_APP } from '../src/ai-apps.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let h, L, D, owner, dana, bob, hk, tmp, fake, fakeUrl, agent, seen = [];
class Br {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  async call(method, p, body) {
    const r = await fetch(h.url + p, { method, redirect: 'manual', headers: { 'x-ld': '1', 'cf-connecting-ip': this.ip, cookie: Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; '), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async login(u) { const r = await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); }
}
async function makeUser(name, extra) { const nv = await V.newVault(PW), u = { username: name, name: name.split('@')[0], email: name.includes('@') ? name : '', created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what, ms = 15000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) assert.fail('timed out waiting for ' + what); await sleep(120); } }
async function answer(who, id) { let text = '', from = 0, src = []; for (let i = 0; i < 400; i++) { const r = await who.call('GET', '/api/tai/part?id=' + id + '&from=' + from); assert.equal(r.status, 200, JSON.stringify(r.data)); text += r.data.text; from = r.data.next; if (r.data.src) src.push(r.data.src); if (r.data.done) return { text, src, error: r.data.error }; await sleep(80); } assert.fail('answer never finished'); }
const ask = async (who, text, extra) => { const a = await who.call('POST', '/api/tai/ask', { auto: true, messages: [{ role: 'user', content: text }], ...extra }); assert.equal(a.status, 200, JSON.stringify(a.data)); return answer(who, a.data.id); };
const toolNames = q => (q.tools || []).map(t => t.function.name).filter(n => ['hotel_numbers', 'hotel_stays', 'store_sales', 'office_payouts'].includes(n));
const H = { json: (s, b) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } }), now: () => Date.now() };

// Stand-in for Ollama: the question's first word says which lookup the AI asks for; after the tool answers it repeats what the tool said.
const CALLS = { ROOMS: ['hotel_numbers', { hotel: 'north', from: '2026-12-19', to: '2026-12-19' }], BALANCE: ['hotel_stays', { hotel: 'Sample Inn North', kind: 'room', room: '214' }], EAST: ['hotel_numbers', { hotel: 'Sample Inn East', from: '2026-12-19', to: '2026-12-19' }],
  STORE: ['store_sales', { store: 'corner', from: '2026-12-18', to: '2026-12-19' }], PAYOUT: ['office_payouts', { place: 'north', from: '2026-12-14', to: '2026-12-20' }] };
function fakeOllama() {
  return http.createServer((req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'sample-coder:latest', size: 5 * 1024 ** 3 }] }));
    if (req.url === '/api/ps') return res.end(JSON.stringify({ models: [] }));
    if (req.url === '/api/chat' && req.method === 'POST') {
      let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
        const q = JSON.parse(b); seen.push(q);
        const last = [...q.messages].reverse().find(m => m.role === 'user'), tool = [...q.messages].reverse().find(m => m.role === 'tool'), word = last.content.split(' ')[0], c = CALLS[word];
        if (c && !tool) return res.end(JSON.stringify({ model: q.model, message: { role: 'assistant', content: '', tool_calls: [{ function: { name: c[0], arguments: c[1] } }] }, done: true }));
        if (tool) return res.end(JSON.stringify({ model: q.model, message: { role: 'assistant', content: 'FROM TOOL: ' + tool.content }, done: true }));
        res.end(JSON.stringify({ model: q.model, message: { role: 'assistant', content: 'Hello there.' }, done: true }));
      }); return;
    }
    res.end('{}');
  });
}
const hotel = (id, name, status = 'active') => D.sql.exec('INSERT INTO d_hotels(id,data) VALUES(?,?)', id, JSON.stringify({ id, name, status, tz: 'America/Chicago' }));
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await fetch(h.url + '/hotel/api/auth/setup-needed'); D = h.inst('hotel|directory').dir;
  hotel('h1', 'Sample Inn North'); hotel('h2', 'Sample Inn South'); hotel('h3', 'Sample Inn East');
  D.saveUser({ email: 'dana@example.com', name: 'Dana Desk', role: 'desk', hotel: 'h1', access: ['h2'], roles: { h2: 'manager' }, created: Date.now() });
  D.saveUser({ email: 'hk@example.com', name: 'Hal Housekeeper', role: 'hk', hotel: 'h1', created: Date.now() });
  D.saveUser({ email: 'bob@example.com', name: 'Bob Both', role: 'desk', hotel: 'h1', created: Date.now() });
  await makeUser('owner1', { admin: true, apps: { ai: true } });
  await makeUser('dana@example.com', { apps: { ai: true, hotel: true, pos: true, books: false } });
  await makeUser('bob@example.com', { apps: { ai: true, hotel: false, pos: false, books: false } });   // has a Hotel Desk login and store membership, but the switches are off
  await makeUser('hk@example.com', { apps: { ai: true, hotel: true, pos: false, books: false } });
  owner = new Br('10.0.0.1'); await owner.login('owner1'); dana = new Br('10.0.0.2'); await dana.login('dana@example.com'); bob = new Br('10.0.0.3'); await bob.login('bob@example.com'); hk = new Br('10.0.0.4'); await hk.login('hk@example.com');
  // Hotel Desk, hotel h1: one audited day, one guest in room 214 who owes $30.00, a company name with a card-like number typed into it (must never get out)
  await h.env.HOTEL.get('hotel|h:h1').fetch(new Request('https://trivedipos.com/hotel/api/aiq', { method: 'POST', headers: { 'x-hd-kind': 'aiq', 'x-hd-internal': '1', 'content-type': 'application/json' }, body: '{}' }));
  const core = h.inst('hotel|h:h1').core; core.setKv('config', { ...core.cfg(), name: 'Sample Inn North', bdate: '2026-12-20' });
  core.sql.exec("INSERT INTO audits(bdate,data) VALUES('2026-12-19', ?)", JSON.stringify({ total: 55, ooo: 0, sold: 40, adults: 60, children: 5 }));
  core.sql.exec('INSERT INTO res(id,status,arrive,depart,room,name,data) VALUES(1,?,?,?,?,?,?)', 'inhouse', '2026-12-18', '2026-12-21', '214', 'Sampleton', JSON.stringify({ id: 1, conf: 10001, first: 'Alex', last: 'Sampleton', room: '214', arrive: '2026-12-18', depart: '2026-12-21', status: 'inhouse', type: 'K', company: 'Acme 4111111111111111', phone: '555-0100', email: 'alex@example.com' }));
  core.sql.exec("INSERT INTO lines(res,bdate,at,code,descr,amount,user) VALUES(1,'2026-12-19',1,'RM','Room',32000,'x'),(1,'2026-12-19',2,'CA','Cash',-29000,'x')");
  // Store POS: dana manages the corner store, only cashes at another, and is not in a third
  for (const [id, name, role] of [['store-sample-corner-01', 'Sample Corner Store', 'manager'], ['store-sample-cash-0002', 'Sample Cashier Store', 'cashier'], ['store-sample-other-003', 'Sample Other Store', null]]) { L.sql.exec('INSERT INTO stores(id,name,owner,created) VALUES(?,?,?,?)', id, name, 'owner1', Date.now()); if (role) L.sql.exec('INSERT INTO store_members(store_id,user,role,wrapped,created) VALUES(?,?,?,?,?)', id, 'dana@example.com', role, 'w'.repeat(400), Date.now()); }
  L.sql.exec('INSERT INTO store_members(store_id,user,role,wrapped,created) VALUES(?,?,?,?,?)', 'store-sample-corner-01', 'bob@example.com', 'manager', 'w'.repeat(400), Date.now());
  for (const [id, day, amt] of [['store-sample-corner-01', '2026-12-19', 1234.5], ['store-sample-other-003', '2026-12-19', 999999]]) L.sql.exec('INSERT INTO pos_daily(store_id,day,data,at) VALUES(?,?,?,?)', id, day, JSON.stringify({ day, sales: 31, amount: amt, refunds: 1, refundAmt: 12, tax: 80, discount: 5, pay: { Cash: 400, Card: amt - 400 }, hours: [], cats: {}, top: [{ name: 'Sample Widget', qty: 9, net: 90 }] }), Date.now());
  // Back Office: dana may open the north place; a payout of $40.00 to a made-up person
  L.sql.exec("INSERT INTO bo_place(id,name,hotel,data) VALUES(1,'Sample Inn North','h1',?)", JSON.stringify({ openDay: '2026-12-01', openCash: 10000 }));
  L.sql.exec('INSERT INTO bo_member(place,user,at) VALUES(1,?,?)', 'dana@example.com', Date.now());
  L.sql.exec("INSERT INTO bo_entry(place,day,kind,payee,cat,amount,note,by,at) VALUES(1,'2026-12-18','people','Pat Payee','',4000,'secret note','dana@example.com',1)");
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'taiapps-'));
  fake = fakeOllama(); await new Promise(r => fake.listen(0, '127.0.0.1', r)); fakeUrl = 'http://127.0.0.1:' + fake.address().port;
  const key = (await owner.call('POST', '/api/studio/key', {})).data.key;
  fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ server: h.url, key, dataDir: path.join(tmp, 'data'), engine: { type: 'copy' }, ollama: fakeUrl, aiMax: 3, web: { enabled: false } }));
  agent = spawn('python3', [path.join(root, 'home/agent/trivedi_home.py')], { env: { ...process.env, TRIVEDI_HOME_CONFIG: path.join(tmp, 'config.json') }, stdio: 'ignore' });
  await until(async () => { const r = (await dana.call('GET', '/api/tai/status')).data; return r.online && r.models.length ? r : null; }, 'the Mac to connect');
});
after(async () => {
  if (agent) agent.kill('SIGKILL'); fake.closeAllConnections(); fake.close();
  const S = _studioTest.st(L); for (const w of S.waiters.splice(0)) { clearTimeout(w.to); w.resolve(null); } for (const w of S.pending.values()) clearTimeout(w.to);
  await sleep(100); h.close(); fs.rmSync(tmp, { recursive: true, force: true });
});

test('Your apps: each login sees only the apps and places it can already open (names only, no ids)', async () => {
  const d = (await dana.call('GET', '/api/tai/apps')).data.apps;
  assert.deepEqual(d.map(a => a.id), ['hotel', 'pos', 'office']);
  assert.deepEqual(d[0].places, ['Sample Inn North', 'Sample Inn South'], 'both hotels dana can open, not the East one');
  assert.deepEqual(d[1].places, ['Sample Corner Store'], 'the store where she only cashes, and the one she is not in, are left out');
  assert.deepEqual(d[2].places, ['Sample Inn North']);
  assert.ok(!JSON.stringify(d).match(/h1|store-sample/), 'no ids go to the page');
  assert.deepEqual((await bob.call('GET', '/api/tai/apps')).data.apps, [], 'switches off: no Hotel Desk, no Store POS, and no Back Office place');
  assert.deepEqual((await hk.call('GET', '/api/tai/apps')).data.apps, [], 'a housekeeping login gets nothing from Hotel Desk');
  assert.equal((await new Br('10.0.0.9').call('GET', '/api/tai/apps')).status, 401);
});

test('tools are offered only for apps the login has AND left switched on; the page list is only ever narrowed', async () => {
  await ask(dana, 'hello', { apps: ['hotel', 'pos', 'office'] });
  assert.deepEqual(toolNames(seen.at(-1)), ['hotel_numbers', 'hotel_stays', 'store_sales', 'office_payouts']); assert.match(seen.at(-1).messages[0].content, /OWN apps/); assert.match(seen.at(-1).messages[0].content, /Sample Corner Store/); assert.ok(!seen.at(-1).messages[0].content.includes('Sample Cashier Store'));
  await ask(dana, 'hello', { apps: ['pos'] }); assert.deepEqual(toolNames(seen.at(-1)), ['store_sales'], 'hotel switched off in the page');
  await ask(dana, 'hello', { apps: [] }); assert.deepEqual(toolNames(seen.at(-1)), []); assert.ok(!/OWN apps/.test(seen.at(-1).messages[0].content));
  await ask(dana, 'hello'); assert.deepEqual(toolNames(seen.at(-1)), [], 'an old page that sends nothing gets nothing');
  await ask(bob, 'hello', { apps: ['hotel', 'pos', 'office', 'books'] }); assert.deepEqual(toolNames(seen.at(-1)), [], 'asking for apps the login does not have gives nothing');
  await ask(hk, 'hello', { apps: ['hotel'] }); assert.deepEqual(toolNames(seen.at(-1)), []);
  await ask(dana, 'hello', { apps: ['hotel', 'books'] }); assert.deepEqual(toolNames(seen.at(-1)), ['hotel_numbers', 'hotel_stays'], 'Ledger Desk is never connected (its books are locked in the browser)');
});

test('hotel numbers: the AI asks, the website looks it up as dana, the answer and a source chip come back', async () => {
  const r = await ask(dana, 'ROOMS how many did we sell last night?', { apps: ['hotel'] });
  assert.match(r.text, /Hotel Desk . Sample Inn North/); assert.match(r.text, /Rooms sold: 40/); assert.match(r.text, /Occupancy: 72\.73%/); assert.match(r.text, /Room revenue/);
  assert.deepEqual(r.src.map(x => [x.app, x.name, x.place]), [['hotel', 'Hotel Desk', 'Sample Inn North']]);
});

test('a guest\'s room balance; nothing like a card number, phone, e-mail or id gets out', async () => {
  const r = await ask(dana, 'BALANCE what does room 214 owe?', { apps: ['hotel'] });
  assert.match(r.text, /Room 214, Sampleton, Alex|Room 214, Sampleton/); assert.match(r.text, /balance \$30\.00/);
  assert.ok(!r.text.includes('4111'), 'a card-like number typed into a company name is blanked'); assert.match(r.text, /\[removed\]/);
  assert.ok(!/555-0100|alex@example|10001/.test(r.text), 'no phone, e-mail or confirmation number'); assert.equal(r.src[0].place, 'Sample Inn North');
});

test('a hotel the login cannot open is refused, with no data and no chip', async () => {
  const r = await ask(dana, 'EAST how many rooms?', { apps: ['hotel'] });
  assert.match(r.text, /cannot open a hotel called "Sample Inn East"/); assert.ok(!/Rooms sold/.test(r.text)); assert.deepEqual(r.src, []);
});

test('the server refuses by itself: switched off in the page, not turned on for the login, wrong role, unknown tool', async () => {
  const me = n => L.findUser(n), bobU = me('bob@example.com'), hkU = me('hk@example.com'), danaU = me('dana@example.com');
  assert.match((await runLookup(L, danaU, H, ['pos'], 'hotel_numbers', { hotel: 'north', from: '2026-12-19' })).text, /switched off/);
  assert.match((await runLookup(L, bobU, H, ['hotel'], 'hotel_numbers', { hotel: 'north', from: '2026-12-19' })).text, /not turned on for this login/);
  assert.match((await runLookup(L, bobU, H, ['pos'], 'store_sales', { store: 'corner', from: '2026-12-19', to: '2026-12-19' })).text, /not turned on/);
  assert.match((await runLookup(L, hkU, H, ['hotel'], 'hotel_numbers', { hotel: 'north', from: '2026-12-19' })).text, /no hotel/);
  assert.match((await runLookup(L, danaU, H, ['hotel'], 'do_action', {})).text, /does not exist/);
  assert.match((await runLookup(L, danaU, H, ['hotel'], 'hotel_stays', { hotel: 'north', kind: 'refund' })).text, /kind must be/);
  assert.match((await runLookup(L, danaU, H, ['hotel'], 'hotel_numbers', { hotel: '', from: '2026-12-19' })).text, /Which hotel\?/, 'two hotels and no name: it asks which');
  assert.deepEqual(Object.keys(TOOL_APP).sort(), ['hotel_numbers', 'hotel_stays', 'office_payouts', 'store_sales']);
  // the hotel's own door refuses a housekeeping role and anything that is not one of the fixed lookups
  const aiq = (tool, role) => h.env.HOTEL.get('hotel|h:h1').fetch(new Request('https://trivedipos.com/hotel/api/aiq', { method: 'POST', headers: { 'x-hd-kind': 'aiq', 'x-hd-internal': '1', 'content-type': 'application/json' }, body: JSON.stringify({ tool, params: {}, user: { username: 'x@example.com', role } }) }));
  assert.equal((await aiq('hotel_numbers', 'hk')).status, 403); assert.equal((await aiq('do_action', 'manager')).status, 400); assert.equal((await aiq('run_report', 'manager')).status, 400);
  const outside = await fetch(h.url + '/hotel/api/aiq', { method: 'POST', headers: { 'content-type': 'application/json', 'x-hd-kind': 'aiq', 'x-hd-internal': '1' }, body: JSON.stringify({ tool: 'hotel_numbers', user: { role: 'owner' } }) });
  assert.notEqual(outside.status, 200, 'the internet cannot use the hotel\'s lookup door');
});

test('read only: asking changes nothing in the hotel', async () => {
  const core = h.inst('hotel|h:h1').core, snap = () => JSON.stringify(['res', 'lines', 'audits', 'log', 'hklog'].map(t => core.sql.exec('SELECT COUNT(*) n FROM ' + t).one().n));
  const before = snap(); await ask(dana, 'ROOMS again', { apps: ['hotel'] }); await ask(dana, 'BALANCE again', { apps: ['hotel'] }); assert.equal(snap(), before);
});

test('store sales: only the stores this person owns / manages; the totals come from the daily numbers', async () => {
  const r = await ask(dana, 'STORE what were sales?', { apps: ['pos'] });
  assert.match(r.text, /Store POS . Sample Corner Store/); assert.match(r.text, /31 sales, \$1,234\.50 taken/); assert.match(r.text, /Cash \$400\.00/); assert.match(r.text, /Sample Widget/); assert.match(r.text, /No totals received for: 2026-12-18/);
  assert.ok(!r.text.includes('999,999'), 'the store dana is not in never shows'); assert.deepEqual(r.src.map(x => x.place), ['Sample Corner Store']);
  const danaU = L.findUser('dana@example.com');
  assert.match((await runLookup(L, danaU, H, ['pos'], 'store_sales', { store: 'Sample Other Store', from: '2026-12-19', to: '2026-12-19' })).text, /cannot open a store/);
  assert.match((await runLookup(L, danaU, H, ['pos'], 'store_sales', { store: 'Sample Cashier Store', from: '2026-12-19', to: '2026-12-19' })).text, /cannot open a store/, 'a cashier cannot see sales');
  assert.match((await runLookup(L, danaU, H, ['pos'], 'store_sales', { store: 'corner' })).text, /Give the dates/);
});

test('Back Office: cash paid out, for the places this person may open; notes and who typed it stay out', async () => {
  const r = await ask(dana, 'PAYOUT how much cash did managers pay out this week?', { apps: ['office'] });
  assert.match(r.text, /Back Office . Sample Inn North/); assert.match(r.text, /Cash paid to people: \$40\.00/); assert.match(r.text, /2026-12-18 Pat Payee \$40\.00/); assert.ok(!/secret note/.test(r.text));
  assert.deepEqual(r.src.map(x => x.app), ['office']);
  assert.match((await runLookup(L, L.findUser('bob@example.com'), H, ['office'], 'office_payouts', { place: 'north', from: '2026-12-14', to: '2026-12-20' })).text, /no Back Office hotel/, 'not added to the place: nothing');
});
