// The AI PC program (ledger/ai-pc/ledger-desk-ai.js): which model does which job, the "teach this PC" job and the export hand-over files.
// A fake Ollama answers over real HTTP; the website socket is a stand-in. Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-pc.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ldai-')), TRAIN = path.join(HOME, 'train');
let srv, calls = [], installed = ['qwen2.5:7b', 'qwen2.5vl:7b', 'trivedi-ledger:v1', 'trivedi-hotel-ask:v1', 'trivedi-idread:v1'], AI;
const JPG = '/9j/' + 'A'.repeat(100);

before(async () => {
  srv = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c); req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/api/tags') return res.end(JSON.stringify({ models: installed.map(name => ({ name })) }));
      const j = JSON.parse(b || '{}'); calls.push(j.model);
      const sch = j.format && j.format.properties || {};
      const out = sch.reply ? { reply: ' Checkout is at 11:00 AM.  ' } : sch.results ? { results: [{ id: 't1', category: 'Utilities', confidence: 'high', reason: 'ok' }] } : sch.answer ? { answer: '{"tool":"none"}' } : sch.filter ? { filter: 'gray', reason: 'x' } : { title: 'T', summary: 'S', review: '', fields: [{ label: 'Last Name', value: 'X' }] };
      res.end(JSON.stringify({ message: { content: JSON.stringify(out) } }));
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ key: 'a'.repeat(64), ollama: 'http://127.0.0.1:' + srv.address().port, trainDir: TRAIN, ledgerModel: 'trivedi-ledger:v1', hotelAskModel: 'trivedi-hotel-ask:v1', idReadModel: 'trivedi-idread:v1' }));
  process.env.LDAI_HOME = HOME;
  AI = require('../../ledger/ai-pc/ledger-desk-ai.js');
  await new Promise(r => setTimeout(r, 50));
});
after(() => { srv.close(); fs.rmSync(HOME, { recursive: true, force: true }); });

const cats = [{ name: 'Utilities', type: 'expense' }, { name: 'Rent', type: 'expense' }];
const HOTEL_CTX = 'TODAY: 2026-12-03\nTOOLS:\n- find_stays: x\nREPORTS:\nnightaudit = Night Audit Report (day)';

test('the plain models are the defaults (today\'s behaviour); the trained names come from config.json', async () => {
  const cfg = AI.CFG(); assert.equal(cfg.textModel, 'qwen2.5:7b'); assert.equal(cfg.visionModel, 'qwen2.5vl:7b');
});

test('each job uses its own trained model when it is installed', async () => {
  calls = [];
  await AI.aiCategorize({ categories: cats, txns: [{ id: 't1', payee: 'DUKE ENERGY', amount: -80 }] });
  await AI.aiAsk({ question: 'who is in?', context: HOTEL_CTX });
  await AI.aiAsk({ question: 'how much did we spend?', context: 'Spending 100' });
  await AI.aiAsk({ question: 'room type?', context: 'TODAY: 2026-12-03\nROOM TYPES (code | name | sleeps):\nNK | King | sleeps 2' });   // AI Check-in's question: not the hotel-ask model
  await AI.aiPdfStudioScan({ task: 'extract', image: JPG, hint: 'On most US licenses ...' });
  await AI.aiPdfStudioScan({ task: 'extract', image: JPG });   // PdfStudio sends no hint: the plain vision model
  await AI.aiPdfStudioScan({ task: 'cleanup', image: JPG, hint: 'x' });
  assert.deepEqual(calls, ['trivedi-ledger:v1', 'trivedi-hotel-ask:v1', 'qwen2.5:7b', 'qwen2.5:7b', 'trivedi-idread:v1', 'qwen2.5vl:7b', 'qwen2.5vl:7b']);
});

test('a trained model that is not installed (deleted, never built) falls back to the plain model: no error', async () => {
  installed = installed.filter(n => n !== 'trivedi-ledger:v1'); AI.setTags(new Set(installed));
  calls = []; const r = await AI.aiCategorize({ categories: cats, txns: [{ id: 't1', payee: 'DUKE ENERGY', amount: -80 }] });
  assert.deepEqual(calls, ['qwen2.5:7b']); assert.equal(r.results[0].category, 'Utilities');
  installed.push('trivedi-ledger:v1'); AI.setTags(new Set(installed));
});

test('"teach this PC": transactions go to a local folder only, de-duplicated, per company, capped', async () => {
  const body = { company: 'Test Co', categories: cats, pairs: [{ date: '2026-11-01', payee: 'DUKE ENERGY', memo: '', amount: -80.123, accountKind: 'bank', category: 'Utilities', extra: 'x' }, { payee: 'LANDLORD', amount: -1500, category: 'Rent' }, { payee: '', category: 'Rent' }] };
  let r = await AI.aiTrainCollect(body); assert.deepEqual(r, { saved: 2, total: 2 });
  r = await AI.aiTrainCollect(body); assert.equal(r.total, 2);   // sending the same again adds nothing
  await AI.aiTrainCollect({ ...body, company: 'Other Co', pairs: [{ payee: 'X', category: 'Rent', amount: -1 }] });
  r = await AI.aiTrainCollect({ ...body, reset: true, pairs: [body.pairs[1]] }); assert.equal(r.total, 2);   // Test Co is replaced (1) + Other Co (1)
  const lines = fs.readFileSync(path.join(TRAIN, 'data', 'private', 'ledger-pairs.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(lines.length, 2); assert.ok(!('extra' in lines[0]));
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(TRAIN, 'data', 'private', 'ledger-categories.json'), 'utf8'))).sort(), ['Other Co', 'Test Co']);
  await assert.rejects(() => AI.aiTrainCollect({ company: 'x', categories: [], pairs: [] }), e => e.code === 400);
  const log = fs.readFileSync(path.join(HOME, 'ledger-desk-ai.log'), 'utf8'); assert.match(log, /train-collect: 2 transactions received/); assert.ok(!/DUKE|LANDLORD/.test(log));
});

test('while training, website requests get a plain sentence instead of a long wait; the teach job still works', async () => {
  const sent = []; AI.setSocket({ ready: true, write: buf => sent.push(decode(buf)) });
  fs.mkdirSync(path.join(TRAIN, 'data'), { recursive: true }); fs.writeFileSync(path.join(TRAIN, 'data', 'training.lock'), JSON.stringify({ at: Date.now() }));
  assert.equal(AI.trainingActive(), true);
  await AI.onMessage(JSON.stringify({ t: 'job', id: 'j1', path: '/api/ai/categorize', body: { categories: cats, txns: [{ id: 't1', payee: 'P' }] } }));
  assert.match(sent.at(-1).error, /teaching itself/);
  await AI.onMessage(JSON.stringify({ t: 'job', id: 'j2', path: '/api/ai/train-collect', body: { company: 'Z', categories: cats, pairs: [{ payee: 'P', category: 'Rent', amount: -1 }] } }));
  assert.equal(sent.at(-1).result.saved, 1);
  fs.writeFileSync(path.join(TRAIN, 'data', 'training.lock'), JSON.stringify({ at: Date.now() - 13 * 3600e3 }));   // an old lock (a crashed run) does not block forever
  assert.equal(AI.trainingActive(), false);
  fs.unlinkSync(path.join(TRAIN, 'data', 'training.lock'));
});

test('the question-list hand-over: a request file makes this program ask the website; the answer is written next to it', async () => {
  const sent = []; AI.setSocket({ ready: true, write: buf => sent.push(decode(buf)) });
  const dir = AI.privDir(); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'export-request.json'), JSON.stringify({ kind: 'hotel' })); AI.pollExportRequest();
  assert.ok(!fs.existsSync(path.join(dir, 'export-request.json'))); const q = sent.at(-1); assert.equal(q.t, 'train-export'); assert.equal(q.kind, 'hotel');
  AI.onTrainData({ t: 'train-data', id: 'wrong-id', ok: true, rows: [{ q: 'x' }] }); assert.ok(!fs.existsSync(path.join(dir, 'export-hotel.json')));   // an answer nobody asked for is ignored
  AI.onTrainData({ t: 'train-data', id: q.id, kind: 'hotel', ok: true, hotels: 2, rows: [{ q: 'ready rooms', tool: 'housekeeping', params: { kind: 'ready' }, today: '2026-12-02', up: 0, n: 1 }] });
  const out = JSON.parse(fs.readFileSync(path.join(dir, 'export-hotel.json'), 'utf8')); assert.equal(out.ok, true); assert.equal(out.rows.length, 1);
});

test('Guest Messages "Suggest reply": the trained guest-reply model when installed, else the plain one; the hand-over also takes the reply pairs', async () => {
  calls = []; let r = await AI.aiReply({ facts: 'Check-out by: 11:00 AM', convo: 'Guest: What time is checkout?' });
  assert.equal(r.reply, ' Checkout is at 11:00 AM.  '); assert.deepEqual(calls, ['qwen2.5:7b'], 'no trained model yet: the plain text model');
  installed.push('trivedi-guest-reply:v1'); AI.setTags(new Set(installed));
  const cfgPath = path.join(HOME, 'config.json'), cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); fs.writeFileSync(cfgPath, JSON.stringify({ ...cfg, guestReplyModel: 'trivedi-guest-reply:v1' })); AI.reloadConfig();
  calls = []; await AI.aiReply({ facts: '', convo: 'Guest: hi' }); assert.deepEqual(calls, ['trivedi-guest-reply:v1']);
  await assert.rejects(AI.aiReply({ facts: 'x', convo: '  ' }), /no guest message/);
  const sent = []; AI.setSocket({ ready: true, write: buf => sent.push(decode(buf)) });
  const dir = AI.privDir(); fs.writeFileSync(path.join(dir, 'export-request.json'), JSON.stringify({ kind: 'replies' })); AI.pollExportRequest();
  const q = sent.at(-1); assert.equal(q.t, 'train-export'); assert.equal(q.kind, 'replies');
  AI.onTrainData({ t: 'train-data', id: q.id, kind: 'replies', ok: true, hotels: 1, rows: [{ facts: '', convo: [{ who: 'guest', text: 'hi' }], reply: 'Hello!' }] });
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'export-replies.json'), 'utf8')).rows.length, 1);
});

// a client frame (masked) -> the JSON that was sent
function decode(buf) {
  let off = 2, len = buf[1] & 0x7f; if (len === 126) { len = buf.readUInt16BE(2); off = 4; } else if (len === 127) { len = Number(buf.readBigUInt64BE(2)); off = 10; }
  const mk = buf.subarray(off, off + 4); off += 4; const p = Buffer.from(buf.subarray(off, off + len)); for (let i = 0; i < p.length; i++) p[i] ^= mk[i & 3]; return JSON.parse(p.toString('utf8'));
}
