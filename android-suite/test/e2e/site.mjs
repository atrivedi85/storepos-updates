// A local copy of trivedipos.com for the app's end-to-end test: the repo's own Worker code and pages (cloud/test/harness.mjs) plus the real
// PdfStudio Worker and web editor, with made-up logins. Nothing here touches the live website.
//   bash cloud/build-public.sh && (cd pdfstudio && npm ci --ignore-scripts && node build.mjs)
//   node android-suite/test/e2e/site.mjs [port] [cert.pem key.pem]     (with a certificate it serves https, which the test phone uses)
import '../../../cloud/test/hooks.mjs';
import { register } from 'node:module';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

// the PdfStudio Worker imports its .html and .txt pages as text (wrangler.toml [[rules]])
register('data:text/javascript,' + encodeURIComponent(`
export async function load(url, ctx, next) {
  if (/\\.(html|txt)$/.test(url)) { const fs = await import('node:fs'); return { format: 'module', shortCircuit: true, source: 'export default ' + JSON.stringify(fs.readFileSync(new URL(url), 'utf8')) }; }
  return next(url, ctx);
}`), import.meta.url);

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, '../../..');
export const PASSWORD = 'correct horse battery';
export const TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';   // made up
export const USERS = {
  sam: 'sam@example.com',        // all three apps
  tina: 'tina@example.com',      // all three, two-step code
  drew: 'drew@example.com',      // thrown away by the delete-account test
};

export async function startSite({ port = 0, cert, key, log = () => {} } = {}) {
  const { start } = await import('../../../cloud/test/harness.mjs');
  const { makeEnv } = await import('../../../pdfstudio/scripts/_esign-env.mjs');
  const worker = (await import('../../../cloud/src/index.js')).default;
  const pdfWorker = (await import('../../../pdfstudio/worker/index.js')).default;
  const h = await start();   // makes the Worker's env (accounts, books, hotel directory) in memory
  const publicDir = path.join(repo, 'cloud/public'), pdfDir = path.join(repo, 'pdfstudio/dist-web/app');
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
  const file = (dir, p) => {
    for (const t of [p, p + '.html', path.join(p, 'index.html')]) {
      const f = path.join(dir, t);
      if (f.startsWith(dir) && fs.existsSync(f) && !fs.statSync(f).isDirectory()) return new Response(fs.readFileSync(f), { headers: { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' } });
    }
    return new Response('Not found', { status: 404 });
  };
  const state = { down: false };
  // PdfStudio's editor uses JavaScript that the test phone's (older) web view does not have, so without this no PDF opens there.
  // Added by this pretend site only; see the report about the website. NO_PDF_POLYFILL=1 shows the site as it is.
  const fill = process.env.NO_PDF_POLYFILL ? '' : fs.readFileSync(path.join(here, 'old-webview-fill.js'), 'utf8');
  const pdfFile = p => {
    const r = file(pdfDir, p);
    if (!fill || !/^\/(app\.js|pdf\.worker\.min\.mjs)$/.test(p) || r.status !== 200) return r;
    return new Response(fill + '\n' + fs.readFileSync(path.join(pdfDir, p), 'utf8'), { headers: { 'Content-Type': 'text/javascript' } });
  };
  const pdf = makeEnv({ ASSETS: { fetch: async req => pdfFile(decodeURIComponent(new URL(req.url).pathname)) }, BUCKET: { get: async () => null }, LEDGER_SVC: { fetch: req => handle(req) } });
  h.env.ASSETS = { fetch: async req => file(publicDir, decodeURIComponent(new URL(req.url).pathname)) };

  async function handle(req) {
    const u = new URL(req.url);
    if (u.pathname.startsWith('/pdfstudio')) return pdfWorker.fetch(req, pdf.env, { waitUntil: p => Promise.resolve(p).catch(() => {}) });
    // like Cloudflare: static files first, then the Worker
    if ((req.method === 'GET' || req.method === 'HEAD') && !u.pathname.startsWith('/api/') && !u.pathname.startsWith('/v1/') && !u.pathname.startsWith('/dl/') && u.pathname !== '/download' && !/^\/(books\/(login|invite)(\/|$)|hotel\/api)/.test(u.pathname)) {
      const r = file(publicDir, decodeURIComponent(u.pathname)); if (r.status !== 404) return r;
    }
    return worker.fetch(req, h.env);
  }

  // ---- made-up logins
  await handle(new Request('https://trivedipos.com/api/setup-needed'));
  const L = h.inst('ledger|main');
  globalThis.window = globalThis;
  await import('../../../ledger/app/vault.js');
  const V = globalThis.LDVault;
  const addUser = async (username, extra = {}) => {
    const nv = await V.newVault(PASSWORD), u = { username, email: username, name: username[0].toUpperCase() + username.split('@')[0].slice(1) + ' Sample', created: new Date().toISOString(), vault: nv.vault, apps: { books: true, pdf: true, ai: true, pos: false, hotel: false }, ...extra };
    L.setPw(u, await V.authFor(username, PASSWORD)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u);
  };
  await addUser(USERS.sam);
  await addUser(USERS.tina, { tfa: { method: 'app', secret: TOTP_SECRET, trusted: [] } });
  await addUser(USERS.drew);

  // ---- switches the test uses (only this pretend site has them)
  function control(u) {
    if (u.pathname === '/__test/expire') { L.sql.exec('DELETE FROM sessions WHERE user=?', u.searchParams.get('user')); return { ok: true }; }
    if (u.pathname === '/__test/down') { state.down = u.searchParams.get('on') === '1'; return { down: state.down }; }
    if (u.pathname === '/__test/user') return { exists: !!L.findUser(u.searchParams.get('user')), sessions: L.rows('SELECT h FROM sessions WHERE user=?', u.searchParams.get('user')).length };
    return { error: 'no such switch' };
  }

  const listen = async (inc, out) => {
    try {
      const chunks = []; for await (const c of inc) chunks.push(c);
      const headers = new Headers(); for (const [k, v] of Object.entries(inc.headers)) if (v != null && !['connection', 'host'].includes(k)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      const url = new URL(inc.url, 'https://trivedipos.com'), body = Buffer.concat(chunks);
      let r;
      if (url.pathname.startsWith('/__test/')) r = new Response(JSON.stringify(control(url)), { headers: { 'Content-Type': 'application/json' } });
      else if (state.down) r = new Response('down', { status: 503 });
      else r = await handle(new Request(url, { method: inc.method, headers, body: inc.method === 'GET' || inc.method === 'HEAD' || !body.length ? undefined : body }));
      const hs = {}; for (const [k, v] of r.headers) if (k !== 'set-cookie') hs[k] = v;
      const sc = r.headers.getSetCookie(); if (sc.length) hs['set-cookie'] = sc;
      const data = Buffer.from(await r.arrayBuffer());
      log(`${new Date().toISOString().slice(11, 19)} ${inc.method} ${inc.url} ${r.status} ${data.length} ${/TrivediApp/.test(inc.headers['user-agent'] || '') ? 'app' : (inc.headers['user-agent'] || '').slice(0, 30)}`);
      out.writeHead(r.status, hs); out.end(data);
    } catch (e) { console.error('site error', inc.url, e); out.writeHead(500); out.end('error'); }
  };
  const server = cert ? https.createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key) }, listen) : http.createServer(listen);
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  return { port: server.address().port, handle, env: h.env, ledger: L, close: () => { server.close(); server.closeAllConnections(); h.close(); } };
}

export function totp(secret = TOTP_SECRET, at = Date.now()) {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = ''; for (const c of secret) bits += abc.indexOf(c).toString(2).padStart(5, '0');
  const keyBytes = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const mac = crypto.createHmac('sha1', keyBytes).update(msg).digest(), o = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [port, cert, key] = process.argv.slice(2);
  const s = await startSite({ port: +port || 8443, cert, key, log: l => console.log(l) });
  console.log('site ready on port ' + s.port);
}
