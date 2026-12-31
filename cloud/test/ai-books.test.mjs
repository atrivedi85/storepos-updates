// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-books.test.mjs
// Ledger Desk in TrivediAI (Dec 30 2026, cloud/src/ai-books.js + home/agent/trivedi_home.py): the AI's tool books_ask is answered by the PERSON'S PAGE
// (after they press Send), never by the server. This starts the REAL Mac program against the test server with a stand-in for Ollama, and plays the page.
// Made-up people and numbers only.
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
import { runLookup } from '../src/ai-apps.js';
import { BOOKS_NA, booksText, booksAsked, booksPending, BOOKS_PER } from '../src/ai-books.js';
import { usedPrivate } from '../src/ai-private.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let h, L, owner, pam, dana, tmp, fake, agent, seen = [];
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
async function makeUser(name, extra) { const nv = await V.newVault(PW), u = { username: name, name: name.split('@')[0], email: name, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what, ms = 15000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) assert.fail('timed out waiting for ' + what); await sleep(120); } }
const startAsk = async (who, text, extra) => { const a = await who.call('POST', '/api/tai/ask', { auto: true, messages: [{ role: 'user', content: text }], ...extra }); assert.equal(a.status, 200, JSON.stringify(a.data)); return a.data.id; };
// Polls like the page does. onAsk(ask) is called once per waiting books question.
async function answer(who, id, onAsk) {
  let text = '', from = 0; const did = new Set(), asks = [], statuses = [];
  for (let i = 0; i < 600; i++) {
    const r = await who.call('GET', '/api/tai/part?id=' + id + '&from=' + from); assert.equal(r.status, 200, JSON.stringify(r.data));
    text += r.data.text; from = r.data.next; if (r.data.status) statuses.push(r.data.status);
    if (r.data.ask && !did.has(r.data.ask.n)) { did.add(r.data.ask.n); asks.push(r.data.ask); if (onAsk) await onAsk(r.data.ask); }
    if (r.data.done) return { text, asks, statuses, src: r.data.src };
    await sleep(60);
  }
  assert.fail('answer never finished');
}
const toolNames = q => (q.tools || []).map(t => t.function.name);

// Stand-in for Ollama: "BOOKS ..." makes the AI ask the books; after the tool answers it repeats what the tool said.
function fakeOllama() {
  return http.createServer((req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'sample-coder:latest', size: 5 * 1024 ** 3 }] }));
    if (req.url === '/api/ps') return res.end(JSON.stringify({ models: [] }));
    if (req.url === '/api/chat' && req.method === 'POST') {
      let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
        const q = JSON.parse(b); seen.push(q);
        const last = [...q.messages].reverse().find(m => m.role === 'user'), tools = q.messages.filter(m => m.role === 'tool'), word = last.content.split(' ')[0];
        const call = args => res.end(JSON.stringify({ model: q.model, message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'books_ask', arguments: args } }] }, done: true }));
        if (word === 'BOOKS' && !tools.length) return call({ question: 'what is my profit this year', company: 'Sample Corner Shop', extra: 'dropped' });
        if (word === 'MANY' && tools.length < 5) return call({ question: 'what is in the bank' });
        if (tools.length) return res.end(JSON.stringify({ model: q.model, message: { role: 'assistant', content: 'FROM TOOL: ' + tools.at(-1).content }, done: true }));
        res.end(JSON.stringify({ model: q.model, message: { role: 'assistant', content: 'Hello there.' }, done: true }));
      }); return;
    }
    res.end('{}');
  });
}
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('owner1', { admin: true, apps: { ai: true } });
  await makeUser('pam@example.com', { apps: { ai: true, books: true } });
  await makeUser('dana@example.com', { apps: { ai: true, books: false } });
  owner = new Br('10.0.0.1'); await owner.login('owner1'); pam = new Br('10.0.0.2'); await pam.login('pam@example.com'); dana = new Br('10.0.0.3'); await dana.login('dana@example.com');
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'taibooks-'));
  fake = fakeOllama(); await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const key = (await owner.call('POST', '/api/studio/key', {})).data.key;
  fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ server: h.url, key, dataDir: path.join(tmp, 'data'), engine: { type: 'copy' }, ollama: 'http://127.0.0.1:' + fake.address().port, aiMax: 3, web: { enabled: false } }));
  agent = spawn('python3', [path.join(root, 'home/agent/trivedi_home.py')], { env: { ...process.env, TRIVEDI_HOME_CONFIG: path.join(tmp, 'config.json') }, stdio: 'ignore' });
  await until(async () => { const r = (await pam.call('GET', '/api/tai/status')).data; return r.online && r.models.length ? r : null; }, 'the Mac to connect');
});
after(async () => {
  if (agent) agent.kill('SIGKILL'); fake.closeAllConnections(); fake.close();
  const S = _studioTest.st(L); for (const w of S.waiters.splice(0)) { clearTimeout(w.to); w.resolve(null); } for (const w of S.pending.values()) clearTimeout(w.to);
  await sleep(100); h.close(); fs.rmSync(tmp, { recursive: true, force: true });
});

test('the page is told whether this login has Ledger Desk, and who is signed in (for the check between the two tabs)', async () => {
  assert.deepEqual((await pam.call('GET', '/api/tai/apps')).data.books, { on: true, user: 'pam@example.com' });
  assert.deepEqual((await dana.call('GET', '/api/tai/apps')).data.books, { on: false, user: 'dana@example.com' });
});

test('the tool is offered only when the page says Ledger Desk is on AND the login has Ledger Desk; no company name goes to the AI computer', async () => {
  await answer(pam, await startAsk(pam, 'hello', { apps: ['books'] }));
  assert.ok(toolNames(seen.at(-1)).includes('books_ask')); assert.match(seen.at(-1).messages[0].content, /own Ledger Desk books open/); assert.ok(!/Sample Corner Shop/.test(JSON.stringify(seen.at(-1))));
  await answer(pam, await startAsk(pam, 'hello', { apps: [] })); assert.ok(!toolNames(seen.at(-1)).includes('books_ask'), 'switched off in the page'); assert.ok(!/Ledger Desk/.test(seen.at(-1).messages[0].content));
  await answer(pam, await startAsk(pam, 'hello')); assert.ok(!toolNames(seen.at(-1)).includes('books_ask'), 'an old page that sends nothing');
  await answer(pam, await startAsk(pam, 'hello', { apps: ['books'], auto: false })); assert.ok(!toolNames(seen.at(-1)).includes('books_ask'), 'not the website page');
  await answer(dana, await startAsk(dana, 'hello', { apps: ['books'] })); assert.ok(!toolNames(seen.at(-1)).includes('books_ask'), 'Ledger Desk is not turned on for this login');
});

test('Send: only this person, only the waiting books question, once, capped and cleaned; the chat is marked like a mail chat', async () => {
  const id = await startAsk(pam, 'BOOKS what is my profit?', { apps: ['books'], chat: 'chat1abc', sched: true });
  const long = 'Ledger Desk \u00b7 Sample Corner Shop\nYou have a profit of $1,234.00 <b>x</b> card 4111 1111 1111 1111 end\n' + 'z'.repeat(4000);
  const r = await answer(pam, id, async ask => {
    assert.deepEqual(ask, { n: 1, tool: 'books_ask', question: 'what is my profit this year', company: 'Sample Corner Shop' });
    assert.equal(L.rows('SELECT 1 x FROM tai_priv WHERE user=?', 'pam@example.com').length, 0, 'nothing is marked before the person sends');
    assert.equal((await dana.call('POST', '/api/tai/tool', { id, n: 1, ok: true, text: 'from somebody else' })).status, 404, 'another person');
    assert.equal((await new Br('10.0.0.9').call('POST', '/api/tai/tool', { id, n: 1, ok: true, text: 'x' })).status, 401, 'not signed in');
    assert.equal((await pam.call('POST', '/api/tai/tool', { id, n: 2, ok: true, text: 'wrong number' })).status, 404, 'not the waiting question');
    assert.equal((await pam.call('POST', '/api/tai/tool', { id: 'nope', n: 1, ok: true, text: 'x' })).status, 404);
    const ok = await pam.call('POST', '/api/tai/tool', { id, n: 1, ok: true, text: long }); assert.deepEqual(ok.data, { ok: true, sent: true });
    const again = await pam.call('POST', '/api/tai/tool', { id, n: 1, ok: true, text: 'a second answer' }); assert.equal(again.status, 404, 'once'); assert.match(again.data.error, /Nothing was sent/);
  });
  assert.equal(r.asks.length, 1); assert.ok(r.statuses.includes('Waiting for your OK in this chat...'));
  const got = r.text.replace('FROM TOOL: ', '');
  assert.equal(got, booksText(long)); assert.equal(got.length, 3000); assert.ok(!/[<>]/.test(got)); assert.ok(!got.includes('4111')); assert.match(got, /\[removed\]/); assert.match(got, /profit of \$1,234\.00/); assert.ok(!r.text.includes('second answer'));
  assert.deepEqual(L.rows('SELECT chat FROM tai_priv WHERE user=?', 'pam@example.com').map(x => x.chat), ['chat1abc'], 'a reset erases this chat');
  // on the AI computer: only the question and the company went out; after the books were read the answer has no tool that reaches outside
  const first = seen.find(q => q.messages.some(m => m.role === 'user' && /^BOOKS/.test(m.content)) && !q.messages.some(m => m.role === 'tool'));
  const second = seen.findLast(q => q.messages.some(m => m.role === 'tool'));
  assert.ok(toolNames(first).includes('schedule_task') && toolNames(first).includes('books_ask'));
  assert.deepEqual(toolNames(second), ['books_ask'], 'locked down: book text (payee names, memos) is written by other people');
});

test('Don\'t send, and every other "no": the AI gets a fixed sentence, never what the page typed; nothing is marked', async () => {
  for (const [why, re] of [['no', /chose not to send/], ['closed', /open Ledger Desk in this same browser, unlock the books/], ['ask', /press Allow/], ['late', /did not answer in time/], ['something-else', /Ledger Desk did not answer/]]) {
    const id = await startAsk(pam, 'BOOKS what is my profit?', { apps: ['books'], chat: 'chat2' + why.replace(/[^a-z]/g, '') });
    const r = await answer(pam, id, async ask => { const x = await pam.call('POST', '/api/tai/tool', { id, n: ask.n, ok: false, why, text: 'SECRET FIGURE $987,654.32' }); assert.deepEqual(x.data, { ok: true, sent: false }); });
    assert.match(r.text, re, why); assert.ok(!r.text.includes('987,654'), 'the page\'s text is dropped when the answer is no'); assert.match(r.text, /Do not guess or make up any number/);
  }
  const id = await startAsk(pam, 'BOOKS what is my profit?', { apps: ['books'], chat: 'chat3empty' });
  const r = await answer(pam, id, async ask => { await pam.call('POST', '/api/tai/tool', { id, n: ask.n, ok: true, text: '  <>  ' }); });
  assert.match(r.text, /Ledger Desk did not answer/, 'an empty text is not an answer');
  assert.deepEqual(L.rows('SELECT chat FROM tai_priv WHERE user=?', 'pam@example.com').map(x => x.chat), ['chat1abc']);
});

test('the page cannot answer any other tool, and an answer with no books question waiting takes nothing', async () => {
  const id = await startAsk(pam, 'hello', { apps: ['books'] });
  assert.equal((await pam.call('POST', '/api/tai/tool', { id, n: 1, ok: true, text: 'Rooms sold: 999' })).status, 404);
  await answer(pam, id);
  assert.equal((await pam.call('POST', '/api/tai/tool', { id, n: 1, ok: true, text: 'x' })).status, 404);
  // the server's own lookups never answer for the books, with or without the app in the list (this is also what a scheduled task gets: it has no page)
  const me = L.findUser('pam@example.com'), H = { now: () => Date.now() };
  for (const on of [[], ['books'], ['hotel', 'mail']]) { const x = await runLookup(L, me, H, on, 'books_ask', { question: 'what is my profit' }); assert.equal(x.ok, false); assert.equal(x.text, BOOKS_NA.closed); }
  // the rules by themselves
  const M = { ans: new Map() }, ask = { n: 1, tool: 'books_ask', args: { question: 'q'.repeat(300), company: ['x'] } };
  assert.equal(booksAsked(M, me, 'a1', ask, ['hotel'], false).text, BOOKS_NA.off, 'not switched on for this question');
  assert.equal(booksAsked(M, L.findUser('dana@example.com'), 'a1', ask, ['books'], false).text, BOOKS_NA.off, 'no Ledger Desk for this login');
  assert.equal(booksAsked(M, me, 'a1', ask, ['books'], true).text, BOOKS_NA.more);
  assert.equal(booksAsked(M, me, 'a1', ask, ['books'], false), null); assert.deepEqual(booksPending(M, 'a1', me), { n: 1, tool: 'books_ask', question: 'q'.repeat(140) });
  assert.equal(booksPending(M, 'a1', L.findUser('dana@example.com')), null, 'nobody else sees the waiting question');
  for (let i = 1; i < BOOKS_PER; i++) assert.equal(booksAsked(M, me, 'a1', { ...ask, n: i + 1 }, ['books'], false), null);
  assert.equal(booksAsked(M, me, 'a1', { ...ask, n: 9 }, ['books'], false).text, BOOKS_NA.more, 'at most three questions to the books per answer');
});

test('a scheduled task is never given the tool: it tells the AI computer only about connected e-mail / calendar', () => {
  const src = fs.readFileSync(path.join(root, 'cloud/src/ai-sched.js'), 'utf8');
  assert.ok(!/books/i.test(src), 'ai-sched.js knows nothing about books');
  assert.match(src, /const mine = connected\(L, t\.user\), apps = Object\.keys\(mine\)\.length \? mine : undefined;/);
});

test('a saved chat that shows "From Ledger Desk" (the person pressed Send) counts as a private chat; an answer made on the device does not', () => {
  assert.equal(usedPrivate([{ role: 'assistant', content: 'Your profit was $5.', src: [{ app: 'books', name: 'Ledger Desk' }] }]), true);
  assert.equal(usedPrivate([{ role: 'user', content: 'what is my profit' }, { role: 'assistant', content: 'Answered from Ledger Desk on this device. The numbers are not saved in this chat.', books: 1, at: 5 }]), false);
});

test('the yes inside Ledger Desk is its own flag: it never switches the AI computer on or off', async () => {
  const file = 'c-dddddddddddddddd.json';
  L.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', file, 'pam@example.com', JSON.stringify({ owner: 'pam@example.com', members: {} }));
  let r = await pam.call('GET', '/api/me/ai-use?file=' + file); assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.tai, null); assert.equal(r.data.use, null);
  r = await pam.call('POST', '/api/me/ai-use', { file, tai: true }); assert.equal(r.data.tai, true); assert.equal(r.data.use, null, 'the AI computer yes is untouched');
  r = await pam.call('POST', '/api/me/ai-use', { file, on: true }); assert.equal(r.data.use, true); assert.equal(r.data.tai, true);
  r = await pam.call('POST', '/api/me/ai-use', { file, tai: false }); assert.equal(r.data.tai, false); assert.equal(r.data.use, true);
  r = await pam.call('POST', '/api/me/ai-use', { file, lookup: true }); assert.equal(r.data.tai, false); assert.equal(r.data.use, true);
  assert.notEqual((await dana.call('POST', '/api/me/ai-use', { file, tai: true })).status, 200, 'not her company');
});
