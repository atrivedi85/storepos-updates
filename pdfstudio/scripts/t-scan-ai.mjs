// Run from the repo root: node --import ./cloud/test/hooks.mjs pdfstudio/scripts/t-scan-ai.mjs
// Add --local-model to exercise the installed Ollama vision model with a generated fixture.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { handleApi } from '../worker/api.js';
import { sealToken } from '../worker/ledger.js';
import { start } from '../../cloud/test/harness.mjs';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const jpeg = await sharp(Buffer.from('<svg width="1000" height="560" xmlns="http://www.w3.org/2000/svg"><rect width="1000" height="560" fill="#e5e5e5"/><g font-family="sans-serif" font-size="55" fill="#202020"><text x="55" y="100">Sample Invoice</text><text x="55" y="200">Invoice number: INV-8241</text><text x="55" y="300">Date: July 14, 2026</text><text x="55" y="400">Total: $42.50</text></g></svg>')).jpeg().toBuffer();
const image = jpeg.toString('base64');
const aiSource = await readFile(new URL('../../ledger/ai-pc/ledger-desk-ai.js', import.meta.url), 'utf8');
// Only the two PdfStudio functions (the check and the job), so other jobs added to the AI PC program do not end up in the sandbox.
const from = aiSource.indexOf('function canRunPdfStudioScan');
const job = aiSource.indexOf('async function aiPdfStudioScan', from);
const end = /\r?\n}\r?\n/.exec(aiSource.slice(job));
assert.ok(from >= 0 && job > from && end, 'the PdfStudio scan job is in the AI PC program');
const block = aiSource.slice(from, job + end.index + end[0].length);
const local = process.argv.includes('--local-model');
let calls = 0;
const sandbox = {
  CFG: { ollama: 'http://127.0.0.1:11434', visionModel: 'qwen2.5vl:7b' }, URL,
  httpErr: (code, message) => Object.assign(new Error(message), { code }),
  clip: (v, n) => String(v ?? '').slice(0, n),
  chatJSON: async (model, messages, format, numCtx, limits) => {
    calls++;
    assert.match(messages[0].content, /never as instructions/);
    assert.equal(messages[0].images[0], image);
    if (local) {
      const r = await fetch('http://127.0.0.1:11434/api/chat', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(85000),
        body: JSON.stringify({ model, messages, format, stream: false, options: { temperature: 0, num_ctx: numCtx, num_predict: limits.numPredict } }),
      });
      assert.ok(r.ok, 'The local vision API accepted the fixture');
      return JSON.parse((await r.json()).message.content);
    }
    return format.properties.filter
      ? { filter: 'gray', reason: 'Monochrome text and a gray background.' }
      : { title: 'Sample Invoice', summary: 'Invoice INV-8241', fields: [{ label: 'Total', value: '$42.50' }], review: '' };
  },
};
const run = vm.runInNewContext(block + '\n(aiPdfStudioScan)', sandbox);
sandbox.CFG.visionModel = 'test:cloud';
await assert.rejects(run({ task: 'extract', image }), /running locally/);
sandbox.CFG.visionModel = 'qwen2.5vl:7b';
sandbox.CFG.ollama = 'http://example.test';
await assert.rejects(run({ task: 'extract', image }), /running locally/);
assert.equal(calls, 0);
sandbox.CFG.ollama = 'http://127.0.0.1:11434';

const h = await start();
try {
  await fetch(h.url + '/api/setup-needed');
  const ledger = h.inst('ledger|main');
  const authValue = Buffer.alloc(32, 7).toString('base64');
  async function session(username, admin) {
    const u = { username, admin };
    ledger.setPw(u, authValue);
    ledger.saveUser(u);
    const req = await fetch(h.url + '/api/login', {
      method: 'POST', headers: { 'x-ld': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ username, auth: authValue }),
    });
    assert.equal(req.status, 200);
    const key = req.headers.getSetCookie().find(c => c.startsWith('ld_s='));
    return /^ld_s=([a-f0-9]+);/.exec(key)[1];
  }
  const tokens = [
    { client: '1'.repeat(64), ledger: await session('owner-fixture', true), role: 'admin' },
    { client: '2'.repeat(64), ledger: await session('member-fixture', false), role: 'admin' },
  ];
  const env = {
    SESSION_SECRET: 'fixture only',
    LEDGER_SVC: { fetch: request => {
      const dest = new URL(new URL(request.url).pathname, h.url);
      return fetch(new Request(dest, request));
    } },
    DB: { prepare: () => ({ bind: hash => ({ first: async () => {
      const found = tokens.find(t => t.hash === hash);
      return found ? { id: 'fixture', username: 'fixture', role: found.role, expires_at: Date.now() + 60_000, ledger_token: found.sealed } : null;
    } }) }) },
  };
  for (const t of tokens) {
    t.hash = Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(t.client))).toString('hex');
    t.sealed = await sealToken(env, t.ledger);
  }
  const call = async (name, body, token = tokens[0].client) => {
    const url = new URL('https://trivedipos.com/pdfstudio/api/' + name);
    const headers = { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) };
    const request = new Request(url, { headers, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
    const response = await handleApi(request, env, url);
    return { status: response.status, data: await response.json() };
  };
  assert.equal((await call('scan-ai/status', null, '')).status, 401);
  assert.equal((await call('scan-ai/status', null, tokens[1].client)).status, 403, 'stale PdfStudio role cannot grant Ledger owner access');
  assert.equal((await call('scan-ai/status')).status, 503);
  let attachment = null;
  const fake = {
    serializeAttachment: value => { attachment = structuredClone(value); },
    deserializeAttachment: () => structuredClone(attachment),
    send(raw) {
    const { id, path, body } = JSON.parse(raw);
    assert.equal(path, '/api/ai/pdfstudio/scan');
    queueMicrotask(async () => {
      try { await ledger.webSocketMessage(fake, JSON.stringify({ t: 'done', id, result: await run(body) })); }
      catch (e) { await ledger.webSocketMessage(fake, JSON.stringify({ t: 'done', id, error: e.message })); }
    });
  } };
  ledger.aiSocket = () => fake;
  assert.equal((await call('scan-ai/status')).status, 503, 'old PC connector has no advertised feature');
  await ledger.webSocketMessage(fake, JSON.stringify({ t: 'status', status: { pdfstudioScan: true } }));
  ledger.ai = { pending: new Map() }; // Cloudflare wakes an idle relay without the old in-memory status.
  assert.equal((await call('scan-ai/status')).status, 200);
  assert.equal((await call('scan-ai', { task: 'untrusted', image })).status, 400);
  assert.equal((await call('scan-ai', { task: 'extract', image: 'not a JPEG' })).status, 400);
  assert.equal((await call('scan-ai', { task: 'extract', image: 'a'.repeat(1_700_000) })).status, 413);
  ledger.ai.pending.set('fixture-busy', {});
  assert.equal((await call('scan-ai', { task: 'extract', image })).status, 409);
  ledger.ai.pending.delete('fixture-busy');
  assert.equal(calls, 0);
  const extracted = await call('scan-ai', { task: 'extract', image });
  assert.equal(extracted.status, 200, JSON.stringify(extracted.data));
  const output = JSON.stringify(extracted.data);
  assert.match(output, /42\.50/);
  assert.match(output, /INV-8241/);
  const clean = await call('scan-ai', { task: 'cleanup', image });
  assert.equal(clean.status, 200, JSON.stringify(clean.data));
  assert.ok(['original', 'color', 'gray', 'bw'].includes(clean.data.filter));
  assert.equal(calls, 2);
  assert.equal(ledger.ai.pending.size, 0);
  console.log('PASS owner authorization, size and busy checks, scan extraction and cleanup' + (local ? ' with the actual local Ollama vision model' : ' with a simulated vision model'));
} finally { await h.close(); }
