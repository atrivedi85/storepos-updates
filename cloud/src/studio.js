// Studio (trivedipos.com/studio): the site owner's private page for jobs that run on his own Mac at home (Dec 13 2026).
// First job kind: face swap on his own photos / videos. Only the site owner (me.admin) can open it.
//
// How it works: the Mac runs a small program (home/agent/trivedi_home.py). It connects OUT to this server and keeps asking
// "anything for me?" (POST /api/studio-agent/poll, waits up to 25 s). The owner's phone or PC talks to /api/studio/*; each
// request is handed to the Mac and the Mac's answer is handed back. Photos, videos and the job list live ON THE MAC only:
// this server passes the bytes along and keeps nothing (no table, no file). No port is opened at the owner's house.
// Runs inside the Ledger Durable Object (like the Back Office), so the owner signs in with his Trivedi account.
//
// Agent key: made by the owner on the page (shown once); the server keeps only its SHA-256 in cfg.studioKeyHash.

import { aiNameOf } from './account-names.js';
import { payeeSweep } from './payee-lookup.js';

const POLL_MS = 25000;        // how long one "anything for me?" call waits
const RPC_MS = 30000;         // how long the phone waits for the Mac to answer one request
const ONLINE_MS = 45000;      // the Mac counts as online if it asked within this time
const CHUNK = 1024 * 1024;    // bytes per piece when a file is read from the Mac
const MAX_UP = 4 * 1024 * 1024;   // biggest upload piece the page may send
const MAX_FILE = 8 * 1024 * 1024 * 1024;   // 8 GB per file
const OPS = new Set(['info', 'jobs', 'new', 'write', 'start', 'cancel', 'delete', 'read', 'log', 'delete_user', 'ai_models', 'ai_start', 'ai_read', 'ai_stop', 'media_new', 'media_job', 'doc_new', 'ad_new', 'ad_go', 'ad_job', 'brand_info', 'brand_write', 'brand_read', 'brand_delete', 'code_new', 'code_job', 'code_act', 'code_list', 'payee_start', 'payee_read', 'payee_stop']);   // ai_*, media_*: TrivediAI (ai.js)

const b64u = { enc: s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), dec: s => decodeURIComponent(escape(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')))) };
const cleanId = s => (/^[a-z0-9]{6,32}$/.test(String(s || '')) ? String(s) : '');
const cleanKind = s => (['face', 'target', 'result', 'source'].includes(s) ? s : '');
const cleanName = s => String(s || '').replace(/[\u0000-\u001f\\/:*?"<>|]/g, ' ').trim().slice(0, 120);

// Dec 18 2026: a second computer can help the Mac: the owner's Windows PC (RTX 5080) for pictures and a smaller chat model.
// Each computer has its own key (cfg.studioKeyHash = the Mac, cfg.pcKeyHash = the PC) and its own line here; ai.js picks one.
const WHO_KEY = { mac: 'studioKeyHash', pc: 'pcKeyHash' }, WHO_NAME = { mac: 'Mac', pc: 'PC' };
function st(L, w = 'mac') {   // in memory only; gone when the object sleeps (the computer's next poll rebuilds it)
  const k = w === 'pc' ? 'studioPc' : 'studio';
  if (!L[k]) L[k] = { queue: [], waiters: [], pending: new Map(), seen: 0, info: null, n: 0 };
  return L[k];
}
const online = S => Date.now() - S.seen < ONLINE_MS;

// The computers know a person by the sign-in name they were first told (account-names.js): a renamed login keeps its pictures and brand kit.
function asKnown(L, args) {
  const a = args || {};
  if (typeof a.who === 'string') return { ...a, who: aiNameOf(L, a.who) };
  if (Array.isArray(a.who)) return { ...a, who: [...new Set(a.who.flatMap(n => [n, aiNameOf(L, n)]))] };
  return a;
}
// Hand one request to a computer (the Mac unless w = 'pc') and wait for its answer. body = bytes to send along, or null.
function rpc(L, op, args, body, w = 'mac') {
  const S = st(L, w);
  if (!online(S)) return Promise.reject(Object.assign(new Error('Your ' + WHO_NAME[w] + ' is not connected right now. Check that it is on and awake.'), { code: 503 }));
  return new Promise((resolve, reject) => {
    const id = 'r' + (++S.n) + Math.random().toString(36).slice(2, 8);
    const to = setTimeout(() => { S.pending.delete(id); const i = S.queue.findIndex(q => q.id === id); if (i >= 0) S.queue.splice(i, 1); reject(Object.assign(new Error('Your ' + WHO_NAME[w] + ' did not answer in time. Try again.'), { code: 504 })); }, RPC_MS);
    S.pending.set(id, { resolve, reject, to });
    const item = { id, op, args: asKnown(L, args), body: body || null };
    const w = S.waiters.shift();
    if (w) { clearTimeout(w.to); w.resolve(item); } else S.queue.push(item);
  });
}

// ----- the Mac's side (not signed in: the agent key) -----
export async function studioAgent(L, req, url, H) {
  const p = url.pathname;
  if (!p.startsWith('/api/studio-agent/')) return null;
  const C = L.cfg(), k = req.headers.get('x-studio-key') || '', kh = /^[a-f0-9]{64}$/.test(k) ? H.sha(k) : '';
  const w = kh && kh === C.studioKeyHash ? 'mac' : kh && kh === C.pcKeyHash ? 'pc' : '';   // which computer is calling
  if (!w) return H.json(403, { error: 'Wrong key. Make a new one on trivedipos.com/studio.' });
  const S = st(L, w);
  if (req.method !== 'POST') return H.json(405, { error: 'POST only' });
  if (p === '/api/studio-agent/poll') {
    let info = null; try { info = JSON.parse(await req.text() || '{}'); } catch (e) { info = null; }
    S.seen = Date.now();
    if (info && typeof info === 'object' && info.version) {   // only one of the Mac's waiting calls carries its status
      const done = Array.isArray(info.finished) ? info.finished.slice(0, 5) : [];
      delete info.finished; S.info = info;
      for (const f of done) await mailDone(L, C, f, H);
    }
    if (L.payee) payeeSweep(L);   // "Look up payees": old jobs are dropped
    if (L.onComputerPoll) L.onComputerPoll(w, S.info);   // deleted accounts: ask this computer to remove their files (account-delete.js)
    const item = S.queue.shift() || await new Promise(resolve => { const w = { resolve, to: setTimeout(() => { const i = S.waiters.indexOf(w); if (i >= 0) S.waiters.splice(i, 1); resolve(null); }, POLL_MS) }; S.waiters.push(w); });
    if (L.cfg()[WHO_KEY[w]] !== kh) return H.json(403, { error: 'Wrong key. Make a new one on trivedipos.com/studio.' });   // the owner made a new key while this call waited
    S.seen = Date.now();
    if (!item) return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
    return new Response(item.body || null, { status: 200, headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-studio-req': b64u.enc(JSON.stringify({ id: item.id, op: item.op, args: item.args })) } });
  }
  if (p === '/api/studio-agent/done') {
    S.seen = Date.now();
    let m = null; try { m = JSON.parse(b64u.dec(req.headers.get('x-studio-res') || '')); } catch (e) { m = null; }
    const w = m && S.pending.get(String(m.id || ''));
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (!w) return H.json(200, { ok: true, late: true });
    S.pending.delete(m.id); clearTimeout(w.to);
    if (m.error) return w.reject(Object.assign(new Error(String(m.error).slice(0, 300)), { code: 400 })), H.json(200, { ok: true });
    // An answer with file bytes carries its few facts in the header; any other answer (a job list can be long) is JSON in the body.
    let data = m.data || {}, out = bytes;
    if (m.json) { try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch (e) { data = {}; } out = new Uint8Array(0); }
    w.resolve({ data, bytes: out });
    return H.json(200, { ok: true });
  }
  return H.json(404, { error: 'Not found' });
}

async function mailDone(L, C, f, H) {   // "your video is ready" to the site owner(s); quiet if e-mail is not set up
  try {
    if (!C.mail || !C.mail.user || !f || typeof f !== 'object') return;
    const to = L.rows('SELECT data FROM users').map(r => { try { return JSON.parse(r.data); } catch (e) { return null; } }).filter(u => u && u.admin && H.validEmail(u.email || '')).map(u => u.email);
    const name = cleanName(f.name) || 'Your job', ok = f.state === 'done';
    for (const t of to.slice(0, 2)) await H.sendMail(C.mail, { to: t, fromName: 'Trivedi Studio', subject: ok ? name + ' is ready' : name + ' did not finish', text: (ok ? name + ' is ready. Open https://trivedipos.com/studio to watch or download it.' : name + ' stopped with a problem: ' + cleanName(f.error || 'unknown') + '\nOpen https://trivedipos.com/studio to see it.') + '\n' });
  } catch (e) { /* mail is a nice-to-have */ }
}

// ----- the owner's side (signed in; site owner only) -----
export async function studioUser(L, req, p, me, H) {
  if (!p.startsWith('/api/studio/')) return null;
  if (!me.admin) return H.json(403, { error: 'This page is only for the site owner.' });
  const url = new URL(req.url), q = k => url.searchParams.get(k) || '', S = st(L), C = L.cfg();
  const fail = e => H.json(typeof e.code === 'number' ? e.code : 502, { error: e.message || 'Something went wrong.' });
  const P = st(L, 'pc');
  if (p === '/api/studio/status' && req.method === 'GET') return H.json(200, { online: online(S), seen: S.seen || 0, hasKey: !!C.studioKeyHash, info: online(S) ? S.info : null,
    pc: { online: online(P), seen: P.seen || 0, hasKey: !!C.pcKeyHash, info: online(P) ? P.info : null } });
  if (p === '/api/studio/key' && req.method === 'POST') {   // a new key for the Mac (shown once); the old one stops working
    const key = H.rnd(32).toString('hex'); C.studioKeyHash = H.sha(key); L.setCfg(C); S.seen = 0; S.info = null;
    for (const w of S.waiters.splice(0)) { clearTimeout(w.to); w.resolve(null); }
    L.log(me.username, 'made a new Studio key for the Mac'); return H.json(200, { key });
  }
  // The Mac made its own key during set-up and sent the owner's browser here with only the key's fingerprint (its SHA-256).
  // The owner presses Connect; the key itself never leaves the Mac and is never shown, typed or pasted (Dec 15 2026).
  if (p === '/api/studio/pair' && req.method === 'POST') {   // which: 'pc' for the Windows PC helper (Dec 18 2026), else the Mac
    const b = await H.jbody(), hash = String(b.hash || '').toLowerCase(), w = b.which === 'pc' ? 'pc' : 'mac', T = st(L, w);
    if (!/^[a-f0-9]{64}$/.test(hash)) return H.json(400, { error: 'That does not look like a ' + WHO_NAME[w] + ' asking to connect. Run the set-up file on the ' + WHO_NAME[w] + ' again.' });
    if (hash === C[WHO_KEY[w === 'pc' ? 'mac' : 'pc']]) return H.json(400, { error: 'That key is already used by the other computer.' });
    C[WHO_KEY[w]] = hash; L.setCfg(C); T.seen = 0; T.info = null;
    for (const x of T.waiters.splice(0)) { clearTimeout(x.to); x.resolve(null); }
    L.log(me.username, 'connected a ' + WHO_NAME[w] + ' to Studio / TrivediAI (pairing)'); return H.json(200, { ok: true });
  }
  if (p === '/api/studio/unpair' && req.method === 'POST') {   // stop using the PC (the Mac is replaced by pairing again, never just removed)
    const T = st(L, 'pc'); delete C.pcKeyHash; L.setCfg(C); T.seen = 0; T.info = null;
    for (const x of T.waiters.splice(0)) { clearTimeout(x.to); x.resolve(null); }
    L.log(me.username, 'disconnected the PC from TrivediAI'); return H.json(200, { ok: true });
  }
  try {
    if (p === '/api/studio/jobs' && req.method === 'GET') return H.json(200, (await rpc(L, 'jobs', {})).data);
    if (p === '/api/studio/job' && req.method === 'POST') { const b = await H.jbody(); return H.json(200, (await rpc(L, 'new', { name: cleanName(b.name), kind: 'faceswap' })).data); }
    if (p === '/api/studio/upload' && req.method === 'POST') {
      const job = cleanId(q('job')), kind = cleanKind(q('kind')), offset = Number(q('offset')), total = Number(q('total'));
      if (!job || !kind || kind === 'result' || !Number.isInteger(offset) || offset < 0 || !Number.isInteger(total) || total < 1 || total > MAX_FILE) return H.json(400, { error: 'Bad upload' });
      const bytes = new Uint8Array(await req.arrayBuffer());
      if (!bytes.length || bytes.length > MAX_UP || offset + bytes.length > total) return H.json(400, { error: 'Bad upload piece' });
      return H.json(200, (await rpc(L, 'write', { job, kind, name: cleanName(q('name')), offset, total }, bytes)).data);
    }
    if (p === '/api/studio/start' && req.method === 'POST') { const b = await H.jbody(); return H.json(200, (await rpc(L, 'start', { job: cleanId(b.job), quality: ['fast', 'best'].includes(b.quality) ? b.quality : 'fast' })).data); }
    if (p === '/api/studio/cancel' && req.method === 'POST') { const b = await H.jbody(); return H.json(200, (await rpc(L, 'cancel', { job: cleanId(b.job) })).data); }
    if (p === '/api/studio/delete' && req.method === 'POST') { const b = await H.jbody(); return H.json(200, (await rpc(L, 'delete', { job: cleanId(b.job) })).data); }
    if (p === '/api/studio/log' && req.method === 'GET') return H.json(200, (await rpc(L, 'log', { job: cleanId(q('job')) })).data);
    if (p === '/api/studio/file' && req.method === 'GET') return await sendFile(L, req, cleanId(q('job')), cleanKind(q('kind')), q('dl') === '1');
  } catch (e) { return fail(e); }
  return H.json(404, { error: 'Not found' });
}

// A photo or video from the Mac. Players ask for a part ("Range"); we answer with at most one piece and they ask again.
// A download (dl=1, no Range) is streamed piece by piece.
export async function sendFile(L, req, job, kind, dl, op = 'read', extra = {}, w = 'mac') {   // w: which computer has the file   // op 'brand_read': TrivediAI's brand kit (no job); extra: who is asking (TrivediAI)
  if ((!job && op === 'read') || !kind) return new Response('Not found', { status: 404 });
  const first = await rpc(L, op, { ...extra, job, kind, offset: 0, len: 0 }, null, w);   // len 0 = only tell me about the file
  const size = Number(first.data.size) || 0, type = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(first.data.type || '') ? first.data.type : 'application/octet-stream';
  const name = cleanName(first.data.name) || kind;
  const base = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
    'content-disposition': (dl ? 'attachment' : 'inline') + '; filename="' + name.replace(/[^\x20-\x7e]/g, '_') + '"' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (m && (m[1] || m[2])) {
    let a = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), b = m[1] && m[2] ? Number(m[2]) : size - 1;
    if (!(a < size)) return new Response(null, { status: 416, headers: { 'content-range': 'bytes */' + size } });
    b = Math.min(b, size - 1, a + CHUNK - 1);
    const r = await rpc(L, op, { ...extra, job, kind, offset: a, len: b - a + 1 }, null, w);
    return new Response(r.bytes, { status: 206, headers: { ...base, 'content-range': 'bytes ' + a + '-' + (a + r.bytes.length - 1) + '/' + size, 'content-length': String(r.bytes.length) } });
  }
  let off = 0;
  const body = new ReadableStream({
    async pull(c) {
      if (off >= size) return c.close();
      try { const r = await rpc(L, op, { ...extra, job, kind, offset: off, len: Math.min(CHUNK, size - off) }, null, w); if (!r.bytes.length) return c.close(); off += r.bytes.length; c.enqueue(r.bytes); }
      catch (e) { c.error(e); }
    },
  });
  return new Response(body, { status: 200, headers: { ...base, 'content-length': String(size) } });
}

export const _studioTest = { st, OPS };
export const studioRpc = rpc, studioOnline = (L, w = 'mac') => online(st(L, w)), studioInfo = (L, w = 'mac') => (online(st(L, w)) ? st(L, w).info : null);   // TrivediAI (ai.js) talks to the same Mac (and the PC) through the same lines
