// Retro Duo rooms (trivedipos.com/nes): two phones, one game. This only introduces the two phones to each other, and passes the
// screen and buttons along when they cannot reach each other directly. Nothing is stored; no game file ever comes here.
//   GET /nes/room?code=ABCDE&role=host|guest&key=<random per phone>   (WebSocket)
// One host and one guest per room. The same phone (same key) may come back after a dropped connection; a different phone may not take its place.
import { DurableObject } from 'cloudflare:workers';
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
export const CODE = /^[A-HJ-NP-Z2-9]{5}$/;
export async function nesRoute(req, env, path) {
  if (path !== '/nes/room') return null;
  if (req.headers.get('Upgrade') !== 'websocket') return J({ error: 'WebSocket expected' }, 426);
  const u = new URL(req.url), o = req.headers.get('Origin');
  if (o && new URL(o).host !== u.host) return J({ error: 'Not allowed' }, 403);
  const code = u.searchParams.get('code') || '';
  if (!CODE.test(code) || !/^(host|guest)$/.test(u.searchParams.get('role') || '') || !/^[a-f0-9]{32}$/.test(u.searchParams.get('key') || '')) return J({ error: 'Bad room' }, 400);
  return env.NESROOM.get(env.NESROOM.idFromName(code)).fetch(req);
}
export class NesRoom extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.rate = new Map(); }
  other(role) { return this.ctx.getWebSockets(role === 'host' ? 'guest' : 'host')[0]; }
  async fetch(req) {
    const q = new URL(req.url).searchParams, role = q.get('role'), key = q.get('key');
    const [client, server] = Object.values(new WebSocketPair());
    const no = why => { this.ctx.acceptWebSocket(server, ['refused']); server.send(JSON.stringify({ t: 'no', why })); server.close(4001, why); return new Response(null, { status: 101, webSocket: client }); };
    const now = this.ctx.getWebSockets(role)[0];
    if (now && (now.deserializeAttachment() || {}).key !== key) return no(role === 'host' ? 'taken' : 'full');
    if (role === 'guest' && !this.other('guest')) return no('empty');
    if (now) { try { now.close(4000, 'Replaced'); } catch (e) { /* gone */ } }
    this.ctx.acceptWebSocket(server, [role]); server.serializeAttachment({ role, key, since: Date.now() });
    const o = this.other(role);
    if (o) { try { o.send('{"t":"peer","on":true}'); server.send('{"t":"peer","on":true}'); } catch (e) { /* gone */ } }
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, raw) {
    const a = ws.deserializeAttachment(); if (!a) return;
    if (raw === 'ping') { ws.send('pong'); return; }
    const size = typeof raw === 'string' ? raw.length : raw.byteLength, s = Math.floor(Date.now() / 1000);
    const r = this.rate.get(a.role) || {}; if (r.s !== s) { r.s = s; r.n = 0; } r.n++; this.rate.set(a.role, r);
    if (size > 131072 || r.n > 400 || Date.now() - a.since > 6 * 3600e3) { ws.close(4002, 'Too much'); return; }
    const o = this.other(a.role); if (o) { try { o.send(raw); } catch (e) { /* gone */ } }
  }
  async webSocketClose(ws, code) {
    const a = ws.deserializeAttachment(); try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye'); } catch (e) { /* closed */ }
    if (!a || this.ctx.getWebSockets(a.role).some(w => w !== ws && (w.deserializeAttachment() || {}).key === a.key && w.readyState !== 3)) return;   // the same phone is already back
    const o = this.other(a.role); if (o) { try { o.send('{"t":"peer","on":false}'); } catch (e) { /* gone */ } }
  }
  async webSocketError(ws) { return this.webSocketClose(ws, 1006); }
}
