// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-consent.test.mjs
// Nothing about a company goes to the AI computer (run by the site owner) without that person's yes for that company; teaching it from
// someone else's shared company needs that company's owner; what was learned can be deleted. Made-up companies only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', AIKEY = crypto.randomBytes(32).toString('hex');
const require = createRequire(import.meta.url), WebSocket = createRequire('/opt/npm-tools/node_modules/')('ws');
const MINE = 'c-aaaaaaaaaaaaaaaa.json', ERIN = 'c-bbbbbbbbbbbbbbbb.json', OTHER = 'c-cccccccccccccccc.json';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let h, L, boss, erin, ai, jobs = [];

class B {
  constructor() { this.jar = ''; }
  async call(method, p, body, extra) {
    const r = await fetch(h.url + p, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(this.jar ? { cookie: this.jar } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.getSetCookie(); if (sc.length) this.jar = sc.map(c => c.split(';')[0]).join('; ');
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async signIn(u) { assert.equal((await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) })).status, 200); return this; }
}
async function makeUser(username, extra) { const nv = await V.newVault(PW), u = { username, name: username, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u); }
const company = (file, owner, members) => L.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', file, owner, JSON.stringify({ owner, members }));
function connect() {
  return new Promise((ok, fail) => {
    ai = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
    ai.on('message', d => { const m = JSON.parse(d); if (m.t === 'job') { jobs.push(m); ai.send(JSON.stringify({ t: 'done', id: m.id, result: m.path === '/api/ai/train-collect' ? { saved: m.body.pairs.length, total: m.body.pairs.length } : { removed: 1, results: [], answer: 'ok' } })); } });
    ai.on('open', () => { ai.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true, transcribe: true } })); setTimeout(ok, 120); });
    ai.on('error', fail);
  });
}
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  const C = L.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); L.setCfg(C);
  await makeUser('boss', { admin: true }); await makeUser('erin', { apps: { books: true } });
  company(MINE, 'boss', {}); company(ERIN, 'erin', { boss: { role: 'edit', key: 'x' } }); company(OTHER, 'erin', {});
  boss = await new B().signIn('boss'); erin = await new B().signIn('erin'); await connect();
});
after(() => { try { ai.close(); } catch (e) { /* closed */ } h.close(); });

const RELAY = [['categorize', { txns: [] }], ['ask', { question: 'q' }], ['check', { image: 'x' }], ['explain', { facts: [] }], ['review', { txns: [] }], ['document', { image: 'x' }], ['statement-page', { image: 'x' }], ['transcribe', { audio: 'x' }]];

test('no AI request is passed on without a yes for that company from that person', async () => {
  let r = await erin.call('GET', '/api/me/ai-use?file=' + ERIN); assert.equal(r.data.use, null, 'not asked yet');
  for (const [p, body] of RELAY) for (const extra of [{}, { 'x-ld-co': ERIN }]) { const x = await erin.call('POST', '/api/ai/' + p, body, extra); assert.equal(x.status, 403, p); assert.equal(x.data.aiOff, true); }
  assert.equal(jobs.length, 0, 'the AI computer got nothing');
  await erin.call('POST', '/api/me/ai-use', { file: ERIN, on: true });
  assert.equal((await erin.call('POST', '/api/ai/ask', { question: 'q' }, { 'x-ld-co': ERIN })).status, 200);
  assert.equal((await erin.call('POST', '/api/ai/ask', { question: 'q' }, { 'x-ld-co': OTHER })).status, 403, 'per company');
  assert.equal((await boss.call('POST', '/api/ai/ask', { question: 'q' }, { 'x-ld-co': ERIN })).status, 403, 'per person');
  await erin.call('POST', '/api/me/ai-use', { file: ERIN, on: false });
  assert.equal((await erin.call('POST', '/api/ai/ask', { question: 'q' }, { 'x-ld-co': ERIN })).status, 403);
  assert.equal((await boss.call('POST', '/api/ai/ask', { question: 'q' }, { 'x-ld-co': OTHER })).status, 403, 'no access, no send');
});

const send = file => boss.call('POST', '/api/ai/train-books', { file, company: 'Made Up Co', categories: [{ name: 'Rent', type: 'expense' }], pairs: [{ payee: 'P', category: 'Rent', amount: 1 }] });

test('teaching from someone else\'s shared company needs its owner; off by default; what was learned can be deleted', async () => {
  jobs = [];
  await boss.call('POST', '/api/me/ai-use', { file: ERIN, on: true }); await boss.call('POST', '/api/me/ai-use', { file: MINE, on: true });
  let r = await send(ERIN); assert.equal(r.status, 403); assert.match(r.data.error, /someone else's company/); assert.equal(jobs.length, 0);
  assert.equal((await send('')).status, 403);
  assert.equal((await boss.call('POST', '/api/companies/ai-training', { file: ERIN, ok: true })).status, 403, 'the invited person cannot allow it');
  r = await erin.call('GET', '/api/me/ai-use?file=' + ERIN); assert.equal(r.data.askTrain, true); assert.equal(r.data.trainOk, false);
  assert.equal((await erin.call('GET', '/api/me/ai-use?file=' + OTHER)).data.askTrain, false, 'not shared with the site owner: nothing to ask');
  assert.equal((await erin.call('POST', '/api/companies/ai-training', { file: ERIN, ok: true })).status, 200);
  assert.equal((await send(ERIN)).status, 200); assert.equal(jobs.at(-1).body.file, ERIN);
  assert.equal((await send(MINE)).status, 200, 'his own company needs no one else');
  // delete while the AI computer is off: kept in the list and done when it comes back
  ai.close(); await sleep(150); jobs = [];
  assert.equal((await boss.call('POST', '/api/companies/ai-forget', { file: ERIN, company: 'Made Up Co' })).status, 403);
  r = await erin.call('POST', '/api/companies/ai-forget', { file: ERIN, company: 'Made Up Co' }); assert.equal(r.status, 200); assert.equal(r.data.waiting, true);
  assert.equal((await send(ERIN)).status, 403, 'teaching is off again');
  await connect(); await sleep(250);
  assert.deepEqual(jobs.map(j => j.path), ['/api/ai/train-forget']); assert.equal(jobs[0].body.file, ERIN);
  assert.equal(L.one('SELECT COUNT(*) n FROM doc_ai_forget').n, 0);
  // deleting a company that taught it asks for the same
  jobs = []; const v = 'v1'; L.sql.exec('UPDATE companies SET version=? WHERE file=?', v, MINE);
  assert.equal((await boss.call('POST', '/api/companies/delete', { file: MINE, version: v })).status, 200);
  await connect(); await sleep(250);
  assert.ok(jobs.some(j => j.path === '/api/ai/train-forget' && j.body.file === MINE));
});

test('the AI computer program: removes one company\'s rows, and never puts document text in its log', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ldai-test-')); process.env.LDAI_HOME = dir; fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ trainDir: dir, ollama: 'http://127.0.0.1:1' }));
  const AI = require('../../ledger/ai-pc/ledger-desk-ai.js'); AI.reloadConfig();
  const cats = [{ name: 'Rent', type: 'expense' }];
  await AI.aiTrainCollect({ company: 'Blue Door', file: ERIN, categories: cats, pairs: [{ payee: 'ONE', category: 'Rent' }] });
  await AI.aiTrainCollect({ company: 'Red Barn', file: MINE, categories: cats, pairs: [{ payee: 'TWO', category: 'Rent' }] });
  assert.equal((await AI.JOBS['/api/ai/train-forget']({ file: ERIN, company: 'Blue Door' })).removed, 1);
  const rows = fs.readFileSync(path.join(AI.privDir(), 'ledger-pairs.jsonl'), 'utf8'); assert.ok(!rows.includes('ONE')); assert.ok(rows.includes('TWO'));
  assert.ok(!('Blue Door' in JSON.parse(fs.readFileSync(path.join(AI.privDir(), 'ledger-categories.json'), 'utf8'))));
  // a job that fails with the document quoted in the error: the log keeps only that it failed
  AI.JOBS['/api/ai/test-fail'] = async () => { JSON.parse('SECRET-PAYEE-ON-THE-PAGE'); };
  const lines = []; const w = process.stdout.write; process.stdout.write = s => { lines.push(String(s)); return true; };
  try { await AI.onMessage(JSON.stringify({ t: 'job', id: '1', path: '/api/ai/test-fail', body: {} })); } finally { process.stdout.write = w; delete AI.JOBS['/api/ai/test-fail']; }
  assert.match(lines.join(''), /error \/api\/ai\/test-fail error SyntaxError/); assert.ok(!lines.join('').includes('SECRET'));
  assert.ok(!fs.readFileSync(path.join(dir, 'ledger-desk-ai.log'), 'utf8').includes('SECRET'));
  fs.rmSync(dir, { recursive: true, force: true });
});
