'use strict';
// A tiny WebSocket client (RFC 6455) so the helper needs no extra packages: text messages, ping/pong, close. Client frames are masked.
// Usage: const ws = new WebSocketLite('wss://host/path?x=1'); ws.on('open'|'message'|'close'|'error', fn); ws.send(text); ws.close().
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { EventEmitter } = require('events');
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

class WebSocketLite extends EventEmitter {
  constructor(url, opts) {
    super(); this.readyState = 0; this.buf = Buffer.alloc(0); this.frag = null; this.sock = null;
    const u = new URL(url), tls = u.protocol === 'wss:' || u.protocol === 'https:', key = crypto.randomBytes(16).toString('base64');
    const req = (tls ? https : http).request({ host: u.hostname, port: u.port || (tls ? 443 : 80), path: u.pathname + u.search, method: 'GET', headers: Object.assign({ Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': key, 'User-Agent': 'HotelDeskCardHelper' }, (opts && opts.headers) || {}) });
    req.on('upgrade', (res, sock, head) => {
      const want = crypto.createHash('sha1').update(key + GUID).digest('base64');
      if (res.headers['sec-websocket-accept'] !== want) { sock.destroy(); this.fail(new Error('The server did not accept the connection')); return; }
      this.sock = sock; this.readyState = 1; sock.setNoDelay(true);
      sock.on('data', d => this.onData(d)); sock.on('close', () => this.closed(1006)); sock.on('error', e => this.fail(e));
      this.emit('open'); if (head && head.length) this.onData(head);
    });
    req.on('response', res => { let b = ''; res.on('data', d => { if (b.length < 500) b += d; }); res.on('end', () => { let m = ''; try { m = JSON.parse(b).error || ''; } catch (e) { /* not json */ } const e = new Error(m || 'The server answered ' + res.statusCode); e.status = res.statusCode; this.fail(e); }); });
    req.on('error', e => this.fail(e));
    req.end(); this.req = req;
  }
  fail(e) { if (this.dead) return; this.emit('error', e); this.closed(1006); }
  closed(code) { if (this.dead) return; this.dead = true; this.readyState = 3; try { this.sock && this.sock.destroy(); } catch (e) { /* gone */ } this.emit('close', code); }
  frame(op, payload) {
    const len = payload.length, mask = crypto.randomBytes(4); let head;
    if (len < 126) head = Buffer.from([0x80 | op, 0x80 | len]); else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 0x80 | 126; head.writeUInt16BE(len, 2); } else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 0x80 | 127; head.writeBigUInt64BE(BigInt(len), 2); }
    const body = Buffer.from(payload); for (let i = 0; i < len; i++) body[i] ^= mask[i & 3];
    return Buffer.concat([head, mask, body]);
  }
  send(text) { if (this.readyState !== 1) throw new Error('not open'); this.sock.write(this.frame(0x1, Buffer.from(String(text), 'utf8'))); }
  close(code) { if (this.readyState === 1) { this.readyState = 2; try { const p = Buffer.alloc(2); p.writeUInt16BE(code || 1000); this.sock.write(this.frame(0x8, p)); } catch (e) { /* gone */ } setTimeout(() => this.closed(code || 1000), 300).unref(); } else if (this.readyState === 0) { try { this.req.destroy(); } catch (e) { /* gone */ } this.closed(1000); } }
  onData(d) {
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      const b = this.buf; if (b.length < 2) return;
      const fin = !!(b[0] & 0x80), op = b[0] & 0x0f, masked = !!(b[1] & 0x80); let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; } else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
      if (len > 8e6) { this.close(1009); return; }
      const mk = masked ? 4 : 0; if (b.length < off + mk + len) return;
      let p = Buffer.from(b.subarray(off + mk, off + mk + len)); if (masked) for (let i = 0; i < p.length; i++) p[i] ^= b[off + (i & 3)];
      this.buf = b.subarray(off + mk + len);
      if (op === 0x8) { const code = p.length >= 2 ? p.readUInt16BE(0) : 1005; try { this.sock.write(this.frame(0x8, p.subarray(0, 2))); } catch (e) { /* gone */ } this.closed(code); return; }
      if (op === 0x9) { try { this.sock.write(this.frame(0xA, p)); } catch (e) { /* gone */ } continue; }
      if (op === 0xA) continue;
      if (op === 0x1 || op === 0x2) { if (fin) this.emit('message', p.toString('utf8')); else this.frag = [p]; } else if (op === 0x0 && this.frag) { this.frag.push(p); if (fin) { const t = Buffer.concat(this.frag).toString('utf8'); this.frag = null; this.emit('message', t); } }
    }
  }
}
module.exports = { WebSocketLite };
