// The AI PC program, version 4 (ledger/ai-pc/ledger-desk-ai.js): the job that copies a printed list off a photo (/api/ai/copy-list), with a
// stand-in Ollama that writes its answer bit by bit, and the order waiting jobs are taken in (a front desk goes ahead of waiting work).
// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-pc-list.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let AI, ollama, home, asked = null, script = null, hungUp = false;
const JPG = '/9j/' + 'A'.repeat(40), ROOMS = Array.from({ length: 60 }, (_, i) => (101 + i) + ' KING NS');
before(async () => {
  ollama = http.createServer((req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'qwen2.5vl:7b' }, { name: 'qwen2.5:7b' }] }));
    let b = ''; req.on('data', c => b += c); req.on('end', () => { asked = JSON.parse(b); hungUp = false; res.on('close', () => { if (!res.writableFinished) hungUp = true; }); script(res); });
  });
  await new Promise(r => ollama.listen(0, '127.0.0.1', r));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ldai-list-'));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ ollama: 'http://127.0.0.1:' + ollama.address().port }));
  process.env.LDAI_HOME = home; AI = require('../../ledger/ai-pc/ledger-desk-ai.js');
});
after(() => { ollama.closeAllConnections(); ollama.close(); delete process.env.LDAI_HOME; });
const piece = t => JSON.stringify({ message: { content: t } }) + '\n';
const writes = (text, size, end) => res => { for (let i = 0; i < text.length; i += size) res.write(piece(text.slice(i, i + size))); res.end(JSON.stringify({ done: true, done_reason: end || 'stop', message: { content: '' } }) + '\n'); };
const forever = next => res => { let i = 0; const t = setInterval(() => { if (res.destroyed) return clearInterval(t); res.write(piece(next(i++))); }, 2); };
const job = a => AI.JOBS['/api/ai/copy-list'](a);

test('version 4 says it can copy a list', async () => {
  assert.equal(AI.PROGRAM_VERSION, 4); const st = await AI.aiStatus(); assert.equal(st.copyList, true); assert.equal(st.version, 4);
});
test('60 rows come back line by line as plain text, on the local picture model, with room for all of them', async () => {
  script = writes(ROOMS.join('\n') + '\n', 7);
  const r = await job({ image: JPG, prompt: 'Copy the list.' });
  assert.deepEqual(r, { text: ROOMS.join('\n'), cut: false });
  assert.equal(asked.model, 'qwen2.5vl:7b'); assert.equal(asked.format, undefined, 'plain text, no form to fill in'); assert.equal(asked.stream, true);
  assert.equal(asked.options.num_predict, 3000); assert.equal(asked.options.num_ctx, 8192); assert.equal(asked.messages[0].content, 'Copy the list.'); assert.deepEqual(asked.messages[0].images, [JPG]);
});
test('a repeating answer is stopped at once; what was read before is kept, once', async () => {
  for (const [name, next] of [['the same line', i => (i < 3 ? ROOMS[i] : '103 KING NS') + '\n'], ['the same three lines', i => ROOMS[i % 3] + '\n'], ['one endless line', () => 'KING ']]) {
    script = forever(next); const r = await job({ image: JPG, prompt: 'Copy' });
    assert.equal(r.cut, true, name); assert.ok(r.text.split('\n').length <= 3, name + ': ' + r.text.slice(0, 200));
    for (let i = 0; i < 100 && !hungUp; i++) await new Promise(z => setTimeout(z, 10)); assert.ok(hungUp, name + ': the model is told to stop');
  }
  script = forever(i => (1000 + i) + ' KING\n'); const r = await job({ image: JPG, prompt: 'Copy' }); assert.equal(r.cut, true); assert.ok(r.text.split('\n').length <= 90);
});
test('a half answer says it is not complete', async () => {
  script = writes('101 KING NS\n102 QUE', 4, 'length'); assert.deepEqual(await job({ image: JPG, prompt: 'Copy' }), { text: '101 KING NS', cut: true });
  script = res => res.end(piece('101 KING NS\n102 KING NS\n10'));   // Ollama stopped without saying "done"
  assert.deepEqual(await job({ image: JPG, prompt: 'Copy' }), { text: '101 KING NS\n102 KING NS', cut: true });
});
test('only one JPEG and a question, only a local model, and errors never quote the picture', async () => {
  for (const bad of [{ image: 'data:image/jpeg;base64,AAAA', prompt: 'x' }, { image: '/9j/' + 'A'.repeat(1_600_000), prompt: 'x' }, { image: JPG, prompt: '' }, { prompt: 'x' }]) await assert.rejects(() => job(bad), e => e.code === 400);
  script = res => { res.statusCode = 500; res.end(JSON.stringify({ error: 'SECRET' })); };
  await assert.rejects(() => job({ image: JPG, prompt: 'Copy' }), e => e.code === 502 && !/SECRET/.test(e.message));
  script = res => res.end('nonsense\n'); await assert.rejects(() => job({ image: JPG, prompt: 'Copy' }), e => e.code === 502);
  const cfg = AI.CFG(), was = cfg.ollama; cfg.ollama = 'http://ollama.example.com:11434';
  try { await assert.rejects(() => job({ image: JPG, prompt: 'Copy' }), e => e.code === 503); } finally { cfg.ollama = was; }
});
test('a front desk job goes ahead of waiting work, never stops the running one, and other work still gets its turn', async () => {
  const order = []; let release; const gate = new Promise(r => { release = r; });
  const add = (name, urgent, wait) => AI.oneAtATime(async () => { if (wait) await wait; order.push(name); return name; }, urgent);
  const all = [add('statement', false, gate), add('sort1', false), add('sort2', false), ...[1, 2, 3, 4, 5].map(i => add('desk' + i, true))];
  release(); assert.equal((await Promise.all(all))[0], 'statement');
  assert.deepEqual(order, ['statement', 'desk1', 'desk2', 'desk3', 'sort1', 'desk4', 'desk5', 'sort2']);
  await assert.rejects(AI.oneAtATime(async () => { throw new Error('x'); }, true)); assert.equal(await add('after', false), 'after', 'a failed job does not stop the line');
});
test('through the real message handling: the job says when it starts, urgent is taken first, nothing from it is logged', async () => {
  const sent = []; AI.setSocket({ ready: true, write: f => { const n = f[1] & 127, off = n === 126 ? 4 : n === 127 ? 10 : 2, mask = f.subarray(off, off + 4), d = Buffer.from(f.subarray(off + 4)); for (let i = 0; i < d.length; i++) d[i] ^= mask[i & 3]; sent.push(JSON.parse(d.toString())); } });
  let release; const gate = new Promise(r => { release = r; });
  script = res => gate.then(() => writes('101 SECRETWORD\n', 5)(res));
  const msg = (id, extra) => AI.onMessage(JSON.stringify({ t: 'job', id, path: '/api/ai/copy-list', body: { image: JPG, prompt: 'Copy' }, ...extra }));
  const jobs = [msg('a'), msg('b'), msg('c', { urgent: true })];
  setTimeout(release, 50); await Promise.all(jobs);
  assert.deepEqual(sent.filter(m => m.t === 'start').map(m => m.id), ['a', 'c', 'b']); assert.deepEqual(sent.filter(m => m.t === 'done').map(m => m.id), ['a', 'c', 'b']);
  assert.equal(sent.find(m => m.t === 'done').result.text, '101 SECRETWORD');
  const log = fs.readFileSync(path.join(home, 'ledger-desk-ai.log'), 'utf8'); assert.match(log, /done \/api\/ai\/copy-list/); assert.ok(!/SECRETWORD|\/9j\//.test(log));
});
