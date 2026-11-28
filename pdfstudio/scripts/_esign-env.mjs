// Shared stand-ins for the e-signature worker tests (not a test itself):
// Node's built-in SQLite as D1, a Map as the R2 bucket, and a fake SMTP server (records every email) for cloudflare:sockets.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';

export function makeEnv(extra = {}) {
  const sql = new DatabaseSync(':memory:');
  sql.exec(fs.readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8').replace(/ALTER TABLE[^;]*;/g, ''));
  const stmt = (q, a = []) => ({
    bind: (...x) => stmt(q, x),
    run: async () => { const r = sql.prepare(q).run(...a); return { meta: { changes: Number(r.changes) } }; },
    all: async () => ({ results: sql.prepare(q).all(...a) }),
    first: async () => sql.prepare(q).get(...a) ?? null,
  });
  const store = new Map();
  const wrap = (v) => ({
    body: new Blob([v]).stream(),
    arrayBuffer: async () => v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength),
    json: async () => JSON.parse(new TextDecoder().decode(v)),
  });
  const toBytes = async (d) => (typeof d === 'string' ? new TextEncoder().encode(d) : d instanceof Uint8Array ? new Uint8Array(d) : new Uint8Array(d));
  const FILES = {
    store,
    get: async (k) => (store.has(k) ? wrap(store.get(k)) : null),
    put: async (k, d) => { store.set(k, await toBytes(d)); },
    delete: async (k) => { for (const x of Array.isArray(k) ? k : [k]) store.delete(x); },
    list: async ({ prefix = '' } = {}) => ({ objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
  };
  const smtp = fakeSmtp();
  const env = {
    DB: { prepare: (q) => stmt(q), batch: async (l) => { for (const s of l) await s.run(); } },
    FILES, SESSION_SECRET: 'test-secret-for-esign', SMTP_CONNECT: smtp.connect, ...extra,
  };
  return { env, sql, smtp };
}

// A pretend Gmail. `reject` = addresses that get a 550; `badLogin` = refuse the password.
export function fakeSmtp() {
  const state = { mails: [], logins: [], connections: 0, badLogin: false, reject: new Set(), down: false };
  state.connect = () => {
    if (state.down) throw new Error('offline');
    state.connections++;
    const te = new TextEncoder(), td = new TextDecoder();
    let ctl; const readable = new ReadableStream({ start(c) { ctl = c; } });
    const say = (s) => ctl.enqueue(te.encode(s));
    let buf = '', data = null, cur = null;
    const line = (l) => {
      if (data !== null) {
        data += l + '\r\n';
        if (l === '.') { cur.data = data.slice(0, -3); state.mails.push(cur); data = null; cur = null; say('250 queued\r\n'); }
        return;
      }
      const u = l.toUpperCase();
      if (u.startsWith('EHLO')) say('250-smtp.test\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n');
      else if (u.startsWith('AUTH PLAIN')) {
        const [, user, pass] = td.decode(Uint8Array.from(atob(l.split(' ')[2]), (c) => c.charCodeAt(0))).split('\0');
        state.logins.push({ user, pass });
        say(state.badLogin ? '535 5.7.8 Username and Password not accepted\r\n' : '235 ok\r\n');
      } else if (u.startsWith('MAIL FROM:')) { cur = { from: l.slice(10).replace(/[<>]/g, '').trim(), to: '' }; say('250 ok\r\n'); }
      else if (u.startsWith('RCPT TO:')) {
        const to = l.slice(8).replace(/[<>]/g, '').trim();
        if (state.reject.has(to)) say('550 no such user\r\n'); else { cur.to = to; say('250 ok\r\n'); }
      } else if (u === 'DATA') { data = ''; say('354 go\r\n'); }
      else if (u === 'RSET') { cur = null; say('250 ok\r\n'); }
      else if (u === 'QUIT') say('221 bye\r\n');
      else say('500 what\r\n');
    };
    const writable = new WritableStream({
      write(chunk) {
        buf += td.decode(chunk, { stream: true });
        let i; while ((i = buf.indexOf('\r\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 2); line(l); }
      },
    });
    say('220 smtp.test ready\r\n');
    return { readable, writable, close: async () => { try { ctl.close(); } catch { /* closed */ } }, startTls() { return this; } };
  };
  return state;
}

// Reads an email the fake server received -> { headers, subject, text, html, attachments: [{ name, bytes }] }
export function parseMail(raw) {
  const split = (s) => { const i = s.indexOf('\r\n\r\n'); return [s.slice(0, i), s.slice(i + 4)]; };
  const hdr = (h) => { const o = {}; for (const l of h.replace(/\r\n[ \t]+/g, ' ').split('\r\n')) { const k = l.indexOf(':'); if (k > 0) o[l.slice(0, k).toLowerCase()] = l.slice(k + 1).trim(); } return o; };
  const unword = (s) => s.replace(/=\?UTF-8\?B\?([^?]*)\?=\s*/g, (m, b) => new TextDecoder().decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0))));
  const out = { text: '', html: '', attachments: [] };
  const walk = (h, body) => {
    const ct = h['content-type'] || '';
    const b = /boundary="?([^";]+)"?/.exec(ct);
    if (/multipart/i.test(ct) && b) {
      for (const p of body.split('--' + b[1]).slice(1)) { if (p.startsWith('--')) break; const [ph, pb] = split(p.replace(/^\r\n/, '')); walk(hdr(ph), pb); }
      return;
    }
    const bytes = h['content-transfer-encoding'] === 'base64' ? Uint8Array.from(atob(body.replace(/\s+/g, '')), (c) => c.charCodeAt(0)) : new TextEncoder().encode(body);
    if (/attachment/i.test(h['content-disposition'] || '')) out.attachments.push({ name: /filename="([^"]+)"/.exec(h['content-disposition'])[1], bytes });
    else if (/text\/html/i.test(ct)) out.html = new TextDecoder().decode(bytes);
    else out.text = new TextDecoder().decode(bytes);
  };
  const [h0, body] = split(raw);
  out.headers = hdr(h0);
  out.subject = unword(out.headers.subject || '');
  walk(out.headers, body);
  return out;
}
