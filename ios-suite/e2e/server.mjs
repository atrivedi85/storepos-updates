// A copy of the website on this computer, for the app's screen tests: the real trivedipos.com Worker (cloud/test/harness.mjs)
// and the real PdfStudio Worker, with made-up people, served as https://localhost. Nothing here reaches the live site.
//   node --import ./cloud/test/hooks.mjs --import ./ios-suite/e2e/hooks.mjs ios-suite/e2e/server.mjs <cert.pem> <key.pem> [port]
// Needs: bash cloud/build-public.sh, and in pdfstudio/: npm ci --ignore-scripts && node build.mjs
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { start } from '../../cloud/test/harness.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [certFile, keyFile, portArg] = process.argv.slice(2);
const PORT = Number(portArg || 443);
export const PASSWORD = 'correct horse battery';   // made-up logins that exist only in this test copy

const h = await start();
await fetch(h.url + '/api/setup-needed');
const L = h.inst('ledger|main');

const w = {};
vm.runInNewContext(fs.readFileSync(path.join(repo, 'ledger/app/vault.js'), 'utf8'), { window: w, crypto: globalThis.crypto, TextEncoder, TextDecoder, btoa, atob, sessionStorage: { getItem() {}, setItem() {} }, Response, CompressionStream, DecompressionStream, Blob });
const V = w.LDVault;
async function makeUser(username, name, apps) {
  const nv = await V.newVault(PASSWORD), u = { username, email: username, name, apps, emailVerified: true, created: new Date().toISOString(), vault: nv.vault };
  L.setPw(u, await V.authFor(username, PASSWORD)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u);
}
const ALL = { books: true, pdf: true, ai: true };
async function people() {
  await makeUser('sam@example.com', 'Sam Sample', ALL);
  await makeUser('delete@example.com', 'Dee Throwaway', ALL);
  await makeUser('one@example.com', 'Ona One', { books: false, pos: false, pdf: false, ai: true, math: false });
}
await people();

// ---------- PdfStudio: the real Worker, its database and file store kept in memory ----------
const db = new DatabaseSync(':memory:');
db.exec(fs.readFileSync(path.join(repo, 'pdfstudio/worker/schema.sql'), 'utf8'));
class Stmt {
  constructor(sql, args = []) { this.sql = sql; this.args = args; }
  bind(...args) { return new Stmt(this.sql, args.map(a => a === undefined ? null : typeof a === 'boolean' ? +a : a)); }
  async first(col) { const r = db.prepare(this.sql).get(...this.args) ?? null; return r && col ? r[col] : r; }
  async all() { return { results: db.prepare(this.sql).all(...this.args), success: true, meta: {} }; }
  async run() { const st = db.prepare(this.sql); if (st.columns().length) return this.all(); const r = st.run(...this.args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) }, results: [] }; }
}
const DB = { prepare: s => new Stmt(s), batch: async list => { const out = []; for (const s of list) out.push(await s.run()); return out; }, exec: async s => db.exec(s) };
function bucket() {
  const m = new Map();
  const obj = (key, v) => ({ key, size: v.data.length, uploaded: v.at, httpMetadata: v.http, customMetadata: v.custom, body: new Blob([v.data]).stream(), arrayBuffer: async () => v.data.slice().buffer, text: async () => new TextDecoder().decode(v.data), json: async () => JSON.parse(new TextDecoder().decode(v.data)), writeHttpMetadata() {} });
  return {
    put: async (k, d, o = {}) => { m.set(k, { data: new Uint8Array(await new Response(d).arrayBuffer()), at: new Date(), http: o.httpMetadata || {}, custom: o.customMetadata || {} }); return obj(k, m.get(k)); },
    get: async k => m.has(k) ? obj(k, m.get(k)) : null,
    head: async k => m.has(k) ? obj(k, m.get(k)) : null,
    delete: async k => { for (const x of [].concat(k)) m.delete(x); },
    list: async (o = {}) => ({ objects: [...m].filter(([k]) => k.startsWith(o.prefix || '')).map(([k, v]) => obj(k, v)), truncated: false }),
  };
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.gz': 'application/gzip', '.png': 'image/png', '.svg': 'image/svg+xml' };
const webDir = path.join(repo, 'pdfstudio/dist-web/app');
const assets = {
  fetch: async req => {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(webDir, p);
    if (!f.startsWith(webDir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return new Response('Not found', { status: 404 });
    return new Response(fs.readFileSync(f), { headers: { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' } });
  },
};
const pdfWorker = (await import('../../pdfstudio/worker/index.js')).default;
// the two Workers talk to each other directly, as their service bindings do
const site = { fetch: async req => { const u = new URL(req.url); return fetch('http://127.0.0.1:' + h.port + u.pathname + u.search, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : await req.arrayBuffer(), redirect: 'manual' }); } };
const pdfEnv = { DB, BUCKET: bucket(), FILES: bucket(), ASSETS: assets, LEDGER_SVC: site, SESSION_SECRET: 'made-up-test-secret', MAIL_FROM: 'test <test@example.com>' };
h.env.PDFSTUDIO = { fetch: req => pdfWorker.fetch(req, pdfEnv, { waitUntil: p => Promise.resolve(p).catch(() => {}) }) };

// ---------- a test page for downloads, uploads and Back (opened inside TrivediAI's web view by a test build only) ----------
const onePagePdf = () => {
  const parts = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    '<</Length 44>>stream\nBT /F1 24 Tf 40 340 Td (Made-up test page) Tj ET\nendstream', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let s = '%PDF-1.4\n'; const at = [];
  parts.forEach((p, i) => { at.push(s.length); s += `${i + 1} 0 obj\n${p}\nendobj\n`; });
  const x = s.length;
  s += `xref\n0 ${parts.length + 1}\n0000000000 65535 f \n` + at.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size ${parts.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(s, 'latin1');
};
const PAGE = fs.readFileSync(path.join(repo, 'ios-suite/e2e/page.html'));

// ---------- the front door: https://localhost ----------
let offline = false;
let seen = [];   // what the test page said happened in it
function control(u) {
  const q = u.searchParams, what = q.get('do');
  if (what === 'offline') offline = true;
  else if (what === 'online') offline = false;
  else if (what === 'expire') { L.sql.exec('DELETE FROM sessions'); db.exec('DELETE FROM sessions'); }
  else if (what === 'note') seen.push(String(q.get('w')).slice(0, 200));
  else if (what === 'forget') seen = [];
  else if (what === 'seen') return { seen };
  else if (what === 'has') return { has: !!L.findUser(q.get('u')) };
  return { ok: true, offline };
}
const server = https.createServer({ cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile) }, async (req, res) => {
  const u = new URL(req.url, 'https://localhost');
  const send = (status, type, body, more) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...more }); res.end(body); };
  if (u.pathname === '/e2e/control') return send(200, 'application/json', JSON.stringify(control(u)));
  if (offline) return req.socket.destroy();
  if (process.env.E2E_LOG) console.log(req.method, req.url);
  if (u.pathname === '/ai/e2e-files') return send(200, 'text/html; charset=utf-8', PAGE);
  if (u.pathname === '/ai/e2e-report.pdf') return send(200, 'application/pdf', onePagePdf(), { 'content-disposition': 'attachment; filename="Made up report.pdf"' });
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  if (u.pathname.startsWith('/pdfstudio')) {
    try {
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (!['connection', 'host'].includes(k)) headers.set(k, [].concat(v).join(', '));
      const r = await pdfWorker.fetch(new Request('https://localhost' + req.url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }), pdfEnv, { waitUntil: p => Promise.resolve(p).catch(() => {}) });
      const out = {}; for (const [k, v] of r.headers) if (k !== 'set-cookie') out[k] = v;
      const cookies = r.headers.getSetCookie(); if (cookies.length) out['set-cookie'] = cookies;
      res.writeHead(r.status, out); return res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) { console.error('pdfstudio error', e); return send(500, 'text/plain', String(e)); }
  }
  // everything else: the website's harness (it speaks plain http on this computer, so it is told that is who it is)
  const headers = { ...req.headers, host: 'localhost:' + h.port };
  if (headers.origin === 'https://localhost') headers.origin = 'http://localhost:' + h.port;
  const p = http.request({ host: '127.0.0.1', port: h.port, path: req.url, method: req.method, headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  p.on('error', e => send(502, 'text/plain', String(e)));
  p.end(body);
});
server.listen(PORT, () => console.log('test website ready on https://localhost' + (PORT === 443 ? '' : ':' + PORT)));
