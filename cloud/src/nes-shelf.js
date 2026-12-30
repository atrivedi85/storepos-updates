// Retro Duo's private family shelf (trivedipos.com/nes), added Dec 30 2026.
// The site owner (me.admin) keeps ONE game file of his own here for his family's phones and computers. It is never public:
//   - only the owner can put it here, take it away, make or end the family link, and see or remove devices;
//   - the link (trivedipos.com/nes#family=...) registers a device once; the device then carries a cookie. At most MAX_DEV devices;
//   - to everyone else the shelf says "nothing here", the same whether there is a file or not.
// The file lives only in this Durable Object, never in the repo and never as a static file.
//   GET  /nes/shelf            { owner, name, size }   + for the owner { link, devices }
//   GET  /nes/shelf/file       the file, for the owner and registered devices
//   POST /nes/shelf/join       { key }     a device opens the family link
//   PUT  /nes/shelf/file?name= owner; POST /nes/shelf/remove, /link { on }, /drop { id }   owner
import { DurableObject } from 'cloudflare:workers';
import { Buffer } from 'node:buffer';
import { isOwner } from './house.js';
const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', ...h } });
const NO = () => J({ error: 'Not found' }, 404);
export const MAX_DEV = 30, MAX_SIZE = 8 * 1048576;
const PART = 900000, YEAR = 365 * 86400;
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
export async function shelfRoute(req, env, path) {
  if (path !== '/nes/shelf' && !path.startsWith('/nes/shelf/')) return null;
  if (req.method !== 'GET') {   // changes only from our own page
    const o = req.headers.get('Origin'); let ok = req.headers.get('x-duo') === '1'; try { if (o && new URL(o).host !== new URL(req.url).host) ok = false; } catch (e) { ok = false; }
    if (!ok) return J({ error: 'Not allowed' }, 403);
    if (Number(req.headers.get('content-length') || 0) > MAX_SIZE) return J({ error: 'That file is too big (8 MB at most).' }, 413);
  }
  const owner = await isOwner(req, env), h = new Headers({ 'x-owner': owner ? '1' : '0', 'x-ip': req.headers.get('cf-connecting-ip') || '', 'x-ua': req.headers.get('user-agent') || '' });
  const m = /(?:^|;\s*)duo_f=([a-f0-9]{48})(?:;|$)/.exec(req.headers.get('cookie') || ''); if (m) h.set('x-dev', m[1]);
  const body = req.method === 'GET' ? undefined : await req.arrayBuffer();
  return env.NESSHELF.get(env.NESSHELF.idFromName('main')).fetch(new Request(req.url, { method: req.method, headers: h, body }));
}
const device = ua => (/iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet or TV') : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : /CrOS/.test(ua) ? 'Chromebook' : 'Device') + (/Edg\//.test(ua) ? ', Edge' : /Firefox\//.test(ua) ? ', Firefox' : /SamsungBrowser/.test(ua) ? ', Samsung browser' : /Chrome\/|CriOS/.test(ua) ? ', Chrome' : /Safari\//.test(ua) ? ', Safari' : '');
export class NesShelf extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql; this.tries = new Map();
    this.sql.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)'); this.sql.exec('CREATE TABLE IF NOT EXISTS part (n INTEGER PRIMARY KEY, d TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS dev (id TEXT PRIMARY KEY, name TEXT, added INTEGER, seen INTEGER)');
  }
  rows(q, ...p) { return [...this.sql.exec(q, ...p)]; }
  get(k) { const r = this.rows('SELECT v FROM kv WHERE k=?', k)[0]; return r ? JSON.parse(r.v) : null; }
  set(k, v) { if (v == null) this.sql.exec('DELETE FROM kv WHERE k=?', k); else this.sql.exec('INSERT OR REPLACE INTO kv (k,v) VALUES (?,?)', k, JSON.stringify(v)); }
  tell(req) {
    const f = this.get('file') || {}, o = { owner: true, name: f.name || '', size: f.size || 0, key: this.get('key') || '', max: MAX_DEV };
    o.devices = this.rows('SELECT id,name,added,seen FROM dev ORDER BY added').map(d => ({ id: d.id.slice(0, 16), name: d.name, added: Number(d.added), seen: Number(d.seen) })); return J(o);
  }
  async fetch(req) {
    const p = new URL(req.url).pathname.slice(10), owner = req.headers.get('x-owner') === '1', tok = req.headers.get('x-dev') || '', ip = req.headers.get('x-ip'), now = Date.now();
    const id = tok ? await sha(tok) : '', dev = id ? this.rows('SELECT id,seen FROM dev WHERE id=?', id)[0] : null, f = this.get('file');
    if (dev && now - Number(dev.seen) > 3600e3) this.sql.exec('UPDATE dev SET seen=? WHERE id=?', now, id);
    if (req.method === 'GET' && p === '') return owner ? this.tell() : J({ owner: false, name: dev && f ? f.name : '', size: dev && f ? f.size : 0 });
    if (req.method === 'GET' && p === '/file') {
      if (!f || !(owner || dev)) return NO();
      return new Response(Buffer.concat(this.rows('SELECT d FROM part ORDER BY n').map(r => Buffer.from(r.d, 'base64'))), { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
    }
    if (req.method === 'POST' && p === '/join') {
      const t = this.tries.get(ip) || { n: 0, at: now }; if (now - t.at > 600e3) { t.n = 0; t.at = now; } if (t.n >= 20) return J({ error: 'Too many tries. Wait 10 minutes.' }, 429);
      const want = this.get('key'), got = String((await req.json().catch(() => ({}))).key || '');
      if (!want || !same(got, want)) { t.n++; this.tries.set(ip, t); if (this.tries.size > 5000) this.tries.clear(); return J({ error: 'This family link does not work any more. Ask for a new one.' }, 404); }
      if (owner || dev) return J({ ok: true, name: f ? f.name : '' });
      if (Number(this.rows('SELECT COUNT(*) AS n FROM dev')[0].n) >= MAX_DEV) return J({ error: 'The family link is already used on ' + MAX_DEV + ' devices. The owner can remove one.' }, 409);
      const nt = hex(24); this.sql.exec('INSERT INTO dev (id,name,added,seen) VALUES (?,?,?,?)', await sha(nt), device(req.headers.get('x-ua') || ''), now, now);
      return J({ ok: true, name: f ? f.name : '' }, 200, { 'Set-Cookie': 'duo_f=' + nt + '; Path=/nes; HttpOnly; Secure; SameSite=Strict; Max-Age=' + YEAR });
    }
    if (!owner) return NO();
    if (req.method === 'PUT' && p === '/file') {
      const b = Buffer.from(await req.arrayBuffer()), name = (new URL(req.url).searchParams.get('name') || 'game.nes').replace(/[^\w .()\-\[\]]/g, '').slice(0, 80) || 'game.nes';
      if (b.length > MAX_SIZE) return J({ error: 'That file is too big (8 MB at most).' }, 413);
      if (b.length < 1000 || !['NES\x1a', 'UNIF', 'FDS\x1a'].includes(b.subarray(0, 4).toString('latin1'))) return J({ error: 'That is not an NES game file.' }, 400);
      this.sql.exec('DELETE FROM part'); for (let i = 0, n = 0; i < b.length; i += PART) this.sql.exec('INSERT INTO part (n,d) VALUES (?,?)', n++, b.subarray(i, i + PART).toString('base64'));
      this.set('file', { name, size: b.length, at: now }); if (!this.get('key')) this.set('key', hex(24)); return this.tell();
    }
    if (req.method !== 'POST') return NO();
    const a = await req.json().catch(() => ({}));
    if (p === '/remove') { this.sql.exec('DELETE FROM part'); this.set('file', null); return this.tell(); }
    if (p === '/link') { this.set('key', a.on ? hex(24) : null); return this.tell(); }   // a new link ends the old one; devices already in stay in
    if (p === '/drop' && /^[a-f0-9]{16}$/.test(a.id || '')) { this.sql.exec('DELETE FROM dev WHERE id LIKE ?', a.id + '%'); return this.tell(); }
    return NO();
  }
}
