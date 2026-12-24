// For the "✨ Ask" tests and pictures: the real Worker in Node, the real Mac program, and a PRETEND AI (a stand-in for Ollama that answers
// each made-up sentence with the JSON written next to it in the test). No real AI, no network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { start } from './harness.mjs';
import { _studioTest } from '../src/studio.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
export const V = globalThis.LDVault, PW = 'correct horse battery';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function until(fn, what, ms = 15000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) assert.fail('timed out waiting for ' + what); await sleep(60); } }

export async function startWorld(answers) {
  const h = await start(); await fetch(h.url + '/api/setup-needed'); const L = h.inst('ledger|main');
  let n = 0, agent = null, fake = null, tmp = null; const seen = [];
  class Br {
    constructor() { this.jar = {}; this.co = 0; this.ip = '10.9.0.' + (++n); }
    async call(method, p, body) {
      const r = await fetch(h.url + p, { method, redirect: 'manual', headers: { 'x-ld': '1', 'cf-connecting-ip': this.ip, ...(this.co ? { 'x-ff-co': String(this.co) } : {}), cookie: Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; '), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
      let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
      return { status: r.status, data };
    }
    async ok(method, p, body) { const r = await this.call(method, p, body); assert.equal(r.status, 200, p + ' ' + JSON.stringify(r.data)); return r.data; }
  }
  async function person(username, name, extra) {
    const nv = await V.newVault(PW), u = { username, name, email: username.includes('@') ? username : '', created: new Date().toISOString(), vault: nv.vault, ...extra };
    L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u);
    const b = new Br(); await b.ok('POST', '/api/login', { username, auth: await V.authFor(username, PW) }); return b;
  }
  // the pretend AI: answers[sentence] is an object (the JSON it "writes"), a string (written as is) or a function
  async function startAI(owner) {
    fake = http.createServer((req, res) => {
      if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'sample-coder:latest', size: 5 * 1024 ** 3 }] }));
      if (req.url === '/api/chat' && req.method === 'POST') {
        let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
          const q = JSON.parse(b); seen.push(q);
          const user = (q.messages.find(m => m.role === 'user' && /The person says: /.test(m.content)) || { content: '' }).content;
          const said = (/The person says: (.*)\n/.exec(user) || [])[1];
          let a = answers[said]; if (typeof a === 'function') a = a(user);
          res.end(JSON.stringify({ model: q.model, message: { role: 'assistant', content: a === undefined ? 'sorry, I cannot' : typeof a === 'string' ? a : JSON.stringify(a) }, done: true }));
        }); return;
      }
      res.end('{}');
    });
    await new Promise(r => fake.listen(0, '127.0.0.1', r));
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-'));
    const key = (await owner.ok('POST', '/api/studio/key', {})).key;
    fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ server: h.url, key, dataDir: path.join(tmp, 'data'), engine: { type: 'copy' }, ollama: 'http://127.0.0.1:' + fake.address().port, aiMax: 3, web: { enabled: false } }));
    agent = spawn('python3', [path.join(root, 'home/agent/trivedi_home.py')], { env: { ...process.env, TRIVEDI_HOME_CONFIG: path.join(tmp, 'config.json') }, stdio: 'ignore' });
    await until(async () => { const r = (await owner.call('GET', '/api/tai/status')).data; return r.online && r.models.length; }, 'the pretend AI to connect');
  }
  async function stop() {
    if (agent) agent.kill('SIGKILL'); if (fake) { fake.closeAllConnections(); fake.close(); }
    const S = _studioTest.st(L); for (const w of S.waiters.splice(0)) { clearTimeout(w.to); w.resolve(null); } for (const w of S.pending.values()) clearTimeout(w.to);
    await sleep(100); h.close(); if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }
  const stopAI = () => { if (agent) agent.kill('SIGKILL'); };
  return { h, L, person, startAI, stopAI, stop, seen };
}
