// A pretend Mac for "Look up payees": the REAL Mac program (home/agent/trivedi_home.py) against the test server, with a pretend search site
// and a pretend model on this machine (no internet, no AI). For cloud/test/payee-lookup.test.mjs and for browser checks of the Ledger Desk screens.
//
//   const mac = await startPayeeMac(h, studioKey, { answers: { ALLBRIDGE: { category: 'Software', what: 'Hotel software.', confidence: 'high' } } });
//     h = await start() from harness.mjs; studioKey = what POST /api/studio/key gave the signed-in site owner.
//   answers[searched name] = null        the search finds nothing                       -> "none"
//   answers[searched name] = 'refuse'    the search site refuses (HTTP 429)             -> "none", skip 'refused', for all that are left
//   { category, what, confidence, why, page: 'text of an opened result', snippet }      -> what the pretend model says
//   A name not listed gets opts.fallback (default: found, the first category, medium).
//   opts.delay = ms each search takes (to watch the progress and the pointer); opts.hold() / opts.letGo() make the model wait.
//   mac.searched = the queries the search site got; mac.asked = what the model got; await mac.ready(); await mac.stop(); mac.start() (a restart); mac.close()
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { _studioTest } from '../src/studio.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const host = n => (n.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'x') + '.example';

export async function startPayeeMac(h, studioKey, opts = {}) {
  const M = { answers: opts.answers || {}, delay: opts.delay || 0, searched: [], asked: [], held: [] };
  M.hold = () => { M.holding = true; };
  M.letGo = () => { M.holding = false; M.held.splice(0).forEach(r => r()); };
  const nameOf = q => q.replace(/ company$/, '');
  const spec = n => (n in M.answers ? M.answers[n] : opts.fallback !== undefined ? opts.fallback : {});

  const search = http.createServer((req, res) => {
    let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
      const q = new URLSearchParams(b).get('q') || '', n = nameOf(q), s = spec(n);
      M.searched.push(q);
      if (M.delay) await sleep(M.delay);
      if (s === 'refuse') { res.statusCode = 429; return res.end('slow down'); }
      res.setHeader('content-type', 'text/html');
      if (s === null) return res.end('<div class="no-results">No results.</div>');
      const long = ' A made-up business used only by the tests, with enough words here that no page has to be opened to know what it does for its customers.';
      const rows = [[n + ' - official site', 'https://' + host(n) + '/', s.snippet || n + ' sells things to small businesses.' + long], [n + ' reviews', 'https://reviews.example/' + host(n), 'What people say about ' + n + '.' + long]];
      res.end(rows.map(([t, u, sn]) => `<a class="result__a" href="${esc(u)}">${esc(t)}</a><a class="result__snippet" href="#">${esc(sn)}</a>`).join(''));
    });
  });
  const ollama = http.createServer((req, res) => {
    let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
      if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'sample-model:8b', digest: 'a', size: 5e9 }] }));
      if (req.url !== '/api/chat') return res.end(JSON.stringify(req.url === '/api/ps' ? { models: [] } : {}));
      const q = JSON.parse(b); M.asked.push(q);
      if (M.holding) await new Promise(r => M.held.push(r));
      const cats = [...q.messages[0].content.matchAll(/^- (.+)$/gm)].map(m => m[1]);
      const answers = JSON.parse(q.messages[1].content).payees.map(p => {
        const s = spec(p.payee) || {};
        return { n: p.n, what: s.what !== undefined ? s.what : p.payee + ' sells things to small businesses.', category: s.category !== undefined ? s.category : cats[0], confidence: s.confidence || 'medium', why: s.why || 'from the search', result: s.result || 1 };
      });
      res.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify({ answers }) }, done: true }) + '\n');
    });
  });
  await new Promise(r => search.listen(0, '127.0.0.1', r));
  await new Promise(r => ollama.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'payee-mac-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ server: h.url, key: studioKey, dataDir: path.join(dir, 'data'), engine: { type: 'copy' }, ollama: 'http://127.0.0.1:' + ollama.address().port,
    web: { enabled: true, searchUrl: 'http://127.0.0.1:' + search.address().port + '/', ...opts.web }, deepseek: { off: true }, payee: { gap: 0, backoff: [0.05, 0.05], batch: 1, ...opts.payee } }));
  let agent = null;
  const L = h.inst('ledger|main'), S = () => _studioTest.st(L);
  M.log = () => fs.readFileSync(path.join(dir, 'mac.log'), 'utf8');
  M.start = () => { const out = fs.openSync(path.join(dir, 'mac.log'), 'a'); agent = spawn('python3', [path.join(root, 'home/agent/trivedi_home.py')], { env: { ...process.env, TRIVEDI_HOME_CONFIG: path.join(dir, 'config.json') }, stdio: ['ignore', out, out] }); };
  const drop = () => { for (const w of S().waiters.splice(0)) { clearTimeout(w.to); w.resolve(null); } };
  M.stop = async () => { if (agent) agent.kill('SIGKILL'); agent = null; await sleep(300); drop(); S().info = null; };   // its waiting "anything for me?" calls go too
  M.ready = async () => { const t0 = Date.now(); while (!(S().info && S().info.payeeLookup && S().waiters.length)) { if (Date.now() - t0 > 20000) throw new Error('the pretend Mac did not connect:\n' + M.log()); await sleep(50); } };
  M.close = () => { M.letGo(); if (agent) agent.kill('SIGKILL'); drop(); for (const s of [search, ollama]) { s.closeAllConnections(); s.close(); } for (const w of S().pending.values()) clearTimeout(w.to); fs.rmSync(dir, { recursive: true, force: true }); };
  S().info = null;
  M.start();
  await M.ready();
  return M;
}
