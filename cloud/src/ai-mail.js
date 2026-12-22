// Reading a mailbox over IMAP for TrivediAI's "Gmail" / "Other e-mail" connections (Dec 2026). It reads, and it can put a DRAFT in the Drafts folder. On purpose:
// the inbox is opened with EXAMINE (the server itself then refuses changes there), messages are fetched with BODY.PEEK (never marked as read),
// the only thing ever written is one new message APPENDed to Drafts with the \Draft flag, and there is no code here that can send, delete, move or
// change anything: the person presses Send in their own mail program. Runs inside the website's own Worker over Cloudflare TCP sockets.
// Nothing here logs; server replies are never passed on to the person (they could repeat what was sent), only our own plain sentences.
import { connect } from 'cloudflare:sockets';

const te = new TextEncoder();
const DEADLINE = 25000, MAX_READ = 4 * 1024 * 1024;
export class MailError extends Error {}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const imapDate = day => { const [y, m, d] = day.split('-').map(Number); return d + '-' + MONTHS[m - 1] + '-' + y; };

/* ---------- the connection ---------- */
async function open(cfg, dial, readInbox = true) {
  const port = Number(cfg.port) || 993;
  let sock = (dial || connect)({ hostname: cfg.host, port }, { secureTransport: port === 993 ? 'on' : 'starttls', allowHalfOpen: false });
  let w = sock.writable.getWriter(), rd = sock.readable.getReader(), buf = new Uint8Array(0), total = 0, tag = 0, timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new MailError('The e-mail server did not answer in time.')), DEADLINE); });
  late.catch(() => {});
  const more = async () => {
    const r = await Promise.race([rd.read(), late]);
    if (r.done) throw new MailError('The e-mail server closed the connection.');
    total += r.value.length; if (total > MAX_READ) throw new MailError('The e-mail server sent too much at once.');
    const n = new Uint8Array(buf.length + r.value.length); n.set(buf); n.set(r.value, buf.length); buf = n;
  };
  const line = async () => {
    for (let from = 0; ;) {
      for (let i = from; i < buf.length - 1; i++) if (buf[i] === 13 && buf[i + 1] === 10) { const s = latin1(buf.subarray(0, i)); buf = buf.slice(i + 2); return s; }
      from = Math.max(0, buf.length - 1); await more();
    }
  };
  const take = async n => { if (n > MAX_READ) throw new MailError('The e-mail server sent too much at once.'); while (buf.length < n) await more(); const x = buf.slice(0, n); buf = buf.slice(n); return x; };
  const response = async () => {   // one whole reply line; {n} pieces are kept aside and marked \u0000i\u0000
    let text = ''; const lits = [];
    for (;;) {
      const l = await line(), m = /\{(\d+)\}$/.exec(l);
      if (!m) return { text: text + l, lits };
      text += l.slice(0, m.index) + '\u0000' + lits.length + '\u0000'; lits.push(await take(Number(m[1])));
    }
  };
  const send = b => Promise.race([w.write(b), late]);
  // parts: strings are sent as they are; {s} is the person's own text, sent as a counted literal so it can never become a command
  const cmd = async (...parts) => {
    const t = 'a' + (++tag); let out = t + ' '; const got = [];
    for (const p of parts) {
      if (typeof p === 'string') { out += p; continue; }
      const b = te.encode(p.s); await send(te.encode(out + '{' + b.length + '}\r\n')); out = '';
      for (;;) { const r = await response(); if (r.text.startsWith('+')) break; if (r.text.startsWith(t + ' ')) return { ok: false, got, status: r.text }; got.push(r); }
      await send(b);
    }
    await send(te.encode(out + '\r\n'));
    for (;;) { const r = await response(); if (r.text.startsWith(t + ' ')) return { ok: /^\S+ OK/i.test(r.text), got, status: r.text }; got.push(r); }
  };
  const close = async () => { clearTimeout(timer); try { w.releaseLock(); rd.releaseLock(); } catch (e) { /* gone */ } try { await sock.close(); } catch (e) { /* closed */ } };
  try {
    const hello = await response(); if (!/^\* (OK|PREAUTH)/i.test(hello.text)) throw new MailError('That server did not answer like an e-mail (IMAP) server.');
    if (port !== 993) {
      const s = await cmd('STARTTLS'); if (!s.ok) throw new MailError('That e-mail server does not offer a secure connection, so your password was not sent.');
      w.releaseLock(); rd.releaseLock(); sock = sock.startTls(); w = sock.writable.getWriter(); rd = sock.readable.getReader(); buf = new Uint8Array(0);
    }
    const login = await cmd('LOGIN ', { s: cfg.user }, ' ', { s: cfg.pass });
    if (!login.ok) throw new MailError('The e-mail address or password was not accepted. For Gmail you need an app password (16 letters), not your normal password.');
    if (readInbox) { const box = await cmd('EXAMINE INBOX'); if (!box.ok) throw new MailError('The inbox could not be opened.'); }
    return { cmd, close: async () => { try { await send(te.encode('a999 LOGOUT\r\n')); } catch (e) { /* closing anyway */ } await close(); } };
  } catch (e) { await close(); throw e; }
}
/** Run `fn` on one signed-in, read-only connection to the inbox. */
export async function withMail(cfg, dial, fn, readInbox = true) {
  let c;
  try { c = await open(cfg, dial, readInbox); return await fn(c); }
  catch (e) { throw e instanceof MailError ? e : new MailError('The e-mail server could not be reached.'); }
  finally { if (c) await c.close(); }
}

/** Numbers (UIDs) of the messages that fit, oldest first. All values are the person's own text. */
export async function search(c, { since, until, unread, from, query }) {
  const parts = ['UID SEARCH'], texts = [from, query].filter(Boolean);
  if (texts.some(t => /[^\x20-\x7e]/.test(t))) parts.push(' CHARSET UTF-8');
  if (unread) parts.push(' UNSEEN');
  if (since) parts.push(' SINCE ' + imapDate(since));
  if (until) parts.push(' BEFORE ' + imapDate(new Date(Date.parse(until + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10)));
  if (from) parts.push(' FROM ', { s: from });
  if (query) parts.push(' TEXT ', { s: query });
  if (parts.length === 1) parts.push(' ALL');
  const r = await c.cmd(...parts); if (!r.ok) throw new MailError('The e-mail search did not work.');
  return r.got.filter(x => /^\* SEARCH/i.test(x.text)).flatMap(x => x.text.slice(8).trim().split(/\s+/).map(Number).filter(n => Number.isInteger(n) && n > 0)).sort((a, b) => a - b);
}
function piece(r, re) {   // one value of a FETCH reply (a counted piece or a quoted string)
  const m = re.exec(r.text); if (!m) return null;
  if (m[1] !== undefined) return r.lits[Number(m[1])];
  return te.encode(m[2].replace(/\\(.)/g, '$1'));
}
const VALUE = '\\s*(?:\\u0000(\\d+)\\u0000|"((?:[^"\\\\]|\\\\.)*)")';
/** Short list entries, newest first: who, subject, when, read or not, and the first words. Never marks anything as read. */
export async function summaries(c, uids) {
  if (!uids.length) return [];
  const r = await c.cmd('UID FETCH ' + uids.join(',') + ' (UID FLAGS INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE CONTENT-TYPE CONTENT-TRANSFER-ENCODING)] BODY.PEEK[TEXT]<0.3000>)');
  if (!r.ok) throw new MailError('The messages could not be read.');
  const out = [];
  for (const x of r.got) {
    const uid = /\bUID (\d+)/.exec(x.text); if (!uid || !/FETCH/i.test(x.text)) continue;
    const head = piece(x, new RegExp('BODY\\[HEADER\\.FIELDS [^\\]]*\\]' + VALUE, 'i')), body = piece(x, new RegExp('BODY\\[TEXT\\](?:<0>)?' + VALUE, 'i'));
    const raw = latin1(head || new Uint8Array(0)).replace(/(\r\n)*$/, '\r\n\r\n') + latin1(body || new Uint8Array(0));
    const m = parseMail(raw), flags = (/FLAGS \(([^)]*)\)/i.exec(x.text) || [])[1] || '', at = Date.parse(((/INTERNALDATE "([^"]+)"/i.exec(x.text) || [])[1] || '').replace(/^\s*(\d{1,2})-(\w{3})-(\d{4})/, '$1 $2 $3'));
    out.push({ uid: Number(uid[1]), from: m.from, subject: m.subject, at: at || Date.parse(m.date) || 0, unread: !/\\Seen/i.test(flags), answered: /\\Answered/i.test(flags), snippet: m.text.replace(/\s+/g, ' ').trim().slice(0, 160) });
  }
  return out.sort((a, b) => b.at - a.at || b.uid - a.uid);
}
/** One whole message (at most the first 300,000 bytes): text body and the NAMES of attachments. */
export async function readOne(c, uid) {
  const r = await c.cmd('UID FETCH ' + Number(uid) + ' (UID BODY.PEEK[]<0.300000>)');
  if (!r.ok) throw new MailError('The message could not be read.');
  for (const x of r.got) { const raw = piece(x, new RegExp('BODY\\[\\](?:<0>)?' + VALUE, 'i')); if (raw) return { ...parseMail(latin1(raw)), cut: raw.length >= 300000 }; }
  return null;
}

/* ---------- drafts: the one thing that is written ---------- */
/** What a reply needs from the message being answered (from the inbox, not marked as read). */
export async function replyHeaders(c, uid) {
  const r = await c.cmd('UID FETCH ' + Number(uid) + ' (UID BODY.PEEK[HEADER.FIELDS (MESSAGE-ID REFERENCES SUBJECT FROM REPLY-TO TO CC)])');
  if (!r.ok) throw new MailError('The message could not be read.');
  for (const x of r.got) { const head = piece(x, new RegExp('BODY\\[HEADER\\.FIELDS [^\\]]*\\]' + VALUE, 'i')); if (head) return headersOf(latin1(head) + '\r\n\r\n').h; }
  return null;
}
/** The Drafts folder: the one the server itself marks \Drafts (Gmail names it differently in every language); a folder called "Drafts" for servers without marks. */
export async function draftsFolder(c) {
  const r = await c.cmd('LIST "" "*"'); if (!r.ok) return '';
  let byName = '';
  for (const x of r.got) {
    const m = /^\* LIST \(([^)]*)\) (?:"(?:[^"\\]|\\.)*"|NIL) (?:\u0000(\d+)\u0000|"((?:[^"\\]|\\.)*)"|(\S+))\s*$/i.exec(x.text); if (!m) continue;
    const name = m[2] !== undefined ? latin1(x.lits[Number(m[2])]) : m[3] !== undefined ? m[3].replace(/\\(.)/g, '$1') : m[4];
    if (/(^|\s)\\Drafts(\s|$)/i.test(m[1])) return name;
    if (/^(INBOX[./])?Drafts$/i.test(name) && !/\\Noselect/i.test(m[1])) byName = name;
  }
  return byName;
}
const headerText = v => {   // one header value: no line breaks can get in; non-English letters as encoded words
  const s = String(v || '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const out = []; let cur = '';
  for (const ch of s) { if (te.encode(cur + ch).length > 42) { out.push(cur); cur = ''; } cur += ch; }
  if (cur) out.push(cur);
  return out.map(p => '=?UTF-8?B?' + btoa(latin1(te.encode(p))) + '?=').join('\r\n ');
};
export function draftMime({ from, to, cc, subject, body, inReplyTo, references }) {
  const ids = s => (String(s || '').match(/<[^<>\s]{1,250}>/g) || []);
  const refs = [...ids(references), ...ids(inReplyTo)].slice(-20), head = [];
  if (from) head.push('From: ' + headerText(from));
  if (to.length) head.push('To: ' + to.map(headerText).join(',\r\n '));
  if (cc.length) head.push('Cc: ' + cc.map(headerText).join(',\r\n '));
  head.push('Subject: ' + headerText(subject), 'Date: ' + new Date().toUTCString().replace('GMT', '+0000'), 'Message-ID: <' + crypto.randomUUID() + '@trivedipos.com>');
  if (ids(inReplyTo).length) head.push('In-Reply-To: ' + ids(inReplyTo)[0]);
  if (refs.length) head.push('References: ' + refs.join('\r\n '));
  head.push('MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64');
  return head.join('\r\n') + '\r\n\r\n' + btoa(latin1(te.encode(String(body || '').replace(/\r?\n/g, '\r\n')))).replace(/.{1,76}/g, '$&\r\n');
}
/** Put the message in Drafts. -> true when the mailbox took it. */
export async function appendDraft(c, message) {
  const folder = await draftsFolder(c); if (!folder) return false;
  return (await c.cmd('APPEND ', { s: folder }, ' (\\Draft) ', { s: message })).ok;
}

/* ---------- reading the message itself (MIME) ---------- */
export function latin1(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return s; }
const bytesOf = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
function decodeText(bytes, charset) {
  const cs = String(charset || 'utf-8').trim().toLowerCase().replace(/^us-ascii$/, 'utf-8');
  try { return new TextDecoder(cs).decode(bytes); } catch (e) { return latin1(bytes); }
}
const unb64 = s => { let t = s.replace(/[^A-Za-z0-9+/]/g, ''); t = t.slice(0, t.length - (t.length % 4 === 1 ? 1 : 0)); try { return atob(t); } catch (e) { return ''; } };
const unqp = s => s.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
export function decodeWords(s) {   // =?utf-8?B?...?= in subjects and names
  return String(s || '').replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, '$1').replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (m, cs, enc, data) => decodeText(bytesOf(enc.toLowerCase() === 'b' ? unb64(data) : unqp(data.replace(/_/g, ' '))), cs));
}
const rawText = s => (/[\x80-\xff]/.test(s) ? decodeText(bytesOf(s), 'utf-8') : s);
function headersOf(raw) {
  const cut = raw.search(/\r?\n\r?\n/), head = cut < 0 ? raw : raw.slice(0, cut), body = cut < 0 ? '' : raw.slice(cut).replace(/^\r?\n\r?\n/, ''), h = {};
  for (const l of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) { const i = l.indexOf(':'); if (i > 0) { const k = l.slice(0, i).trim().toLowerCase(); if (!(k in h)) h[k] = rawText(l.slice(i + 1).trim()); } }
  return { h, body };
}
const param = (v, name) => {
  const m = new RegExp('[;\\s]' + name + '\\*?\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))', 'i').exec(v || ''); if (!m) return '';
  let s = m[1] !== undefined ? m[1] : m[2];
  const x = /^([\w-]+)'[^']*'(.*)$/.exec(s); if (x) { try { s = decodeURIComponent(x[2]); } catch (e) { s = x[2]; } }
  return decodeWords(s);
};
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', zwnj: '', zwj: '' };
export function htmlText(h) {
  return String(h).replace(/<!--[\s\S]*?(-->|$)/g, ' ').replace(/<(script|style|head|title)\b[\s\S]*?(<\/\1\s*>|$)/gi, ' ').replace(/<\/?(p|div|br|tr|li|h[1-6]|table|blockquote)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' ').replace(/<[^>]*$/, ' ')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => { if (e[0] !== '#') return e.toLowerCase() in entities ? entities[e.toLowerCase()] : m; const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' '; })
    .replace(/[ \t\u00a0\u034f\u200b-\u200f]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim();
}
export function parseMail(raw) {
  const { h, body } = headersOf(raw), attachments = [], plain = [], html = [];
  let parts = 0;
  const walk = (hd, b, depth) => {
    if (++parts > 200) return;
    const type = String(hd['content-type'] || 'text/plain'), kind = type.split(';')[0].trim().toLowerCase(), disp = String(hd['content-disposition'] || '');
    const name = param(disp, 'filename') || param(type, 'name');
    if (kind.startsWith('multipart/')) {
      const bnd = param(type, 'boundary'); if (!bnd || depth > 8) return;
      const bits = ('\n' + b).split('\n--' + bnd);
      for (let i = 1; i < bits.length; i++) { if (bits[i].startsWith('--')) break; const p = headersOf(bits[i].replace(/^[^\n]*\n/, '')); walk(p.h, p.body, depth + 1); }
      return;
    }
    if (/^\s*attachment/i.test(disp) || (name && !kind.startsWith('text/')) || kind === 'message/rfc822') { if (attachments.length < 20) attachments.push((name || kind).replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 100)); return; }
    if (kind !== 'text/plain' && kind !== 'text/html') return;
    const enc = String(hd['content-transfer-encoding'] || '').trim().toLowerCase(), data = enc === 'base64' ? unb64(b) : enc === 'quoted-printable' ? unqp(b) : b;
    (kind === 'text/plain' ? plain : html).push(decodeText(bytesOf(data), param(type, 'charset')));
  };
  walk(h, body, 0);
  let text = plain.join('\n').replace(/\r/g, '').trim();
  if (!text) text = htmlText(html.join('\n'));
  return { from: decodeWords(h.from), to: decodeWords(h.to), subject: decodeWords(h.subject), date: h.date || '', text, attachments };
}
