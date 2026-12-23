// The AI PC program's answer for the busy gauge (ledger/ai-pc/ledger-desk-ai.js, message {t:'load'}). A stand-in nvidia-smi and Ollama.
//   node --import ./cloud/test/hooks.mjs --test cloud/test/ai-pc-load.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gauge-pc-'));
let server, slow = false, A, sent = [];
const PATH = process.env.PATH;
const smi = body => { fs.writeFileSync(path.join(dir, 'nvidia-smi'), '#!/bin/sh\n' + body + '\n', { mode: 0o755 }); };
const ask = async id => { sent = []; const t = Date.now(); await A.onMessage(JSON.stringify({ t: 'load', id })); return { ms: Date.now() - t, m: sent[0] }; };
// what the program wrote on its socket, unmasked
const sock = { ready: true, write: b => { let n = b[1] & 127, off = 2; if (n === 126) { n = b.readUInt16BE(2); off = 4; } const mask = b.subarray(off, off + 4), data = Buffer.from(b.subarray(off + 4, off + 4 + n)); for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3]; sent.push(JSON.parse(data.toString())); } };

before(async () => {
  server = http.createServer((q, r) => { if (slow) return; r.end(JSON.stringify({ models: [{ name: 'qwen2.5:7b' }] })); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ ollama: 'http://127.0.0.1:' + server.address().port }));
  process.env.LDAI_HOME = dir;
  A = createRequire(import.meta.url)('../../ledger/ai-pc/ledger-desk-ai.js'); A.setSocket(sock);
});
after(() => { process.env.PATH = PATH; server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('graphics, memory, processor and the loaded model', async () => {
  process.env.PATH = dir + ':' + PATH; smi('echo "37, 9626, 16303"');
  const { m } = await ask('a1');
  assert.deepEqual([m.t, m.id, m.data.gpu, m.data.vramUsedGB, m.data.vramTotalGB, m.data.models], ['load', 'a1', 37, 9.4, 15.9, ['qwen2.5:7b']]);
  assert.ok(m.data.cpu >= 0 && m.data.cpu <= 100); assert.ok(m.data.ramTotalGB > 0 && m.data.ramUsedGB <= m.data.ramTotalGB);
});
test('no nvidia-smi, "[N/A]", or a hanging one and a hanging Ollama: those numbers are left out within about 2 s, nothing in the log', async () => {
  const log = () => { try { return fs.readFileSync(path.join(dir, 'ledger-desk-ai.log'), 'utf8'); } catch (e) { return ''; } };
  const was = log();
  fs.unlinkSync(path.join(dir, 'nvidia-smi')); process.env.PATH = dir;
  let r = await ask('a2'); assert.deepEqual([r.m.data.gpu, r.m.data.vramUsedGB, r.m.data.vramTotalGB], [null, null, null]);
  process.env.PATH = dir + ':' + PATH; smi('echo "[N/A], 100, 16303"');
  r = await ask('a3'); assert.deepEqual([r.m.data.gpu, r.m.data.vramTotalGB], [null, 15.9]);
  smi('exec sleep 30'); slow = true;
  r = await ask('a4'); slow = false; assert.ok(r.ms < 3000, r.ms + ' ms'); assert.deepEqual([r.m.data.gpu, r.m.data.models], [null, null]);
  assert.equal(log(), was);
});
