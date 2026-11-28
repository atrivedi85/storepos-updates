// "Send for signature" email: SMTP over Cloudflare TCP sockets (Gmail + app password, port 465), the same way Hotel Desk / Ledger Desk send.
// The owner's Gmail address + app password are typed in PdfStudio (Sign > E-signature settings), never in a file.
// The password is kept in the D1 table esign_settings, encrypted with AES-GCM. The key comes from the Worker secret ESIGN_SECRET
// if it exists, otherwise from SESSION_SECRET (already set for sign-in), so no new secret is needed.
import { escHtml, realEmail } from './esign-core.js';

const te = new TextEncoder();
const td = new TextDecoder();

// ---------- tiny helpers (no Node Buffer, so no compatibility flag is needed) ----------
export const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64s = (str) => b64(te.encode(str));
const wrap76 = (s) => s.replace(/.{1,76}/g, '$&\r\n');
const clean = (x) => String(x || '').replace(/[\r\n]+/g, ' ').trim();

// ---------- encryption at rest ----------
async function aesKey(env) {
  const secret = env.ESIGN_SECRET || env.SESSION_SECRET;
  if (!secret) throw new Error('The server has no secret to lock the email password with (SESSION_SECRET).');
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', te.encode('pdfstudio-esign|' + secret)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encryptSecret(env, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), te.encode(plain)));
  return b64(iv) + '.' + b64(ct);
}
export async function decryptSecret(env, sealed) {
  try {
    const [iv, ct] = String(sealed).split('.');
    return td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(env), unb64(ct)));
  } catch { return null; }
}

// ---------- building the message ----------
const encWord = (x) => {
  x = clean(x);
  if (/^[\x20-\x7e]*$/.test(x)) return x;
  const parts = []; let cur = '';
  for (const ch of x) { if (te.encode(cur + ch).length > 36) { parts.push(cur); cur = ''; } cur += ch; }
  if (cur) parts.push(cur);
  return parts.map((p) => '=?UTF-8?B?' + b64s(p) + '?=').join('\r\n ');
};
const addrName = (n) => { n = clean(n); return !n ? '' : /^[\x20-\x7e]*$/.test(n) ? '"' + n.replace(/["\\]/g, '') + '" ' : encWord(n) + ' '; };
const part = (type, body) => `Content-Type: ${type}\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64s(body.replace(/\r?\n/g, '\r\n')))}`;

// msg: { from, fromName, to, replyTo, subject, text, html, attachments: [{ name, type, bytes }], date, id }
export function buildMime(msg) {
  const bnd = (t) => `=_pdfstudio_${t}_${Math.random().toString(36).slice(2, 12)}`;
  const head = [
    `From: ${addrName(msg.fromName)}<${clean(msg.from)}>`,
    `To: <${clean(msg.to)}>`,
    msg.replyTo ? `Reply-To: <${clean(msg.replyTo)}>` : '',
    `Subject: ${encWord(msg.subject)}`,
    `Date: ${(msg.date || new Date()).toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${msg.id || Math.random().toString(16).slice(2) + Date.now().toString(16)}@trivedipos.com>`,
    'MIME-Version: 1.0',
  ].filter(Boolean);
  const alt = bnd('alt');
  const altBody = `--${alt}\r\n${part('text/plain; charset=utf-8', msg.text || '')}--${alt}\r\n${part('text/html; charset=utf-8', msg.html || escHtml(msg.text || ''))}--${alt}--\r\n`;
  const atts = msg.attachments || [];
  if (!atts.length) return head.concat([`Content-Type: multipart/alternative; boundary="${alt}"`]).join('\r\n') + '\r\n\r\n' + altBody;
  const mix = bnd('mix');
  let out = head.concat([`Content-Type: multipart/mixed; boundary="${mix}"`]).join('\r\n') + '\r\n\r\n';
  out += `--${mix}\r\nContent-Type: multipart/alternative; boundary="${alt}"\r\n\r\n${altBody}`;
  for (const a of atts) {
    const nm = clean(a.name).replace(/["\\]/g, '_');
    out += `--${mix}\r\nContent-Type: ${a.type || 'application/octet-stream'}; name="${nm}"\r\nContent-Disposition: attachment; filename="${nm}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(a.bytes))}`;
  }
  return out + `--${mix}--\r\n`;
}

// ---------- SMTP ----------
let socketConnect = null;
export function setSocketConnect(fn) { socketConnect = fn; }   // index.js hands over cloudflare:sockets' connect()

// cfg: { host, port, user, pass, from }. Sends one or more messages in ONE connection (so a "completed" mail to many people is quick).
// Returns [{ ok, error? }] - one per message. Throws Error (plain words) only when the connection or login fails.
export async function smtpSend(env, cfg, msgs) {
  const list = Array.isArray(msgs) ? msgs : [msgs];
  const connect = env.SMTP_CONNECT || socketConnect;
  if (!connect) throw new Error('This server cannot open an email connection.');
  const host = cfg.host, port = Number(cfg.port) || 465;
  const sock = connect({ hostname: host, port }, { secureTransport: port === 465 ? 'on' : 'starttls', allowHalfOpen: false });
  let s = sock;
  let w = s.writable.getWriter(), rd = s.readable.getReader();
  let buf = '';
  const read = async () => {
    const t0 = Date.now();
    for (;;) {
      const lines = buf.split('\r\n'); const last = lines[lines.length - 2] || '';
      if (lines[lines.length - 1] === '' && /^\d{3} /.test(last)) { const r = buf; buf = ''; return r; }
      const left = 30000 - (Date.now() - t0);
      if (left <= 0) throw new Link('The email server did not answer in time.');
      let timer;
      const got = await Promise.race([rd.read(), new Promise((_, no) => { timer = setTimeout(() => no(new Link('The email server did not answer in time.')), left); })]).finally(() => clearTimeout(timer));
      if (got.done) throw new Link('The email server closed the connection.');
      buf += td.decode(got.value);
    }
  };
  const cmd = async (line, ok, hide) => {
    await w.write(te.encode(line + '\r\n')); const r = await read(), code = +r.slice(0, 3);
    if (!ok.includes(code)) throw new Error(code === 535 || code === 534 ? 'The email account or app password was not accepted. For Gmail, use an app password (myaccount.google.com/apppasswords), not your normal password.' : 'The email server refused ' + (hide ? '(login)' : line.split(' ')[0]) + ': ' + r.trim().split('\r\n').pop());
    return r;
  };
  const results = [];
  try {
    let r = await read(); if (!/^220/.test(r)) throw new Error('Unexpected greeting from the email server.');
    r = await cmd('EHLO trivedipos.com', [250]);
    if (port !== 465 && /STARTTLS/i.test(r)) { await cmd('STARTTLS', [220]); w.releaseLock(); rd.releaseLock(); s = sock.startTls(); w = s.writable.getWriter(); rd = s.readable.getReader(); r = await cmd('EHLO trivedipos.com', [250]); }
    if (cfg.user) {
      if (/AUTH[ =][^\r\n]*PLAIN/i.test(r)) await cmd('AUTH PLAIN ' + b64s('\0' + cfg.user + '\0' + cfg.pass), [235], true);
      else { await cmd('AUTH LOGIN', [334]); await cmd(b64s(cfg.user), [334], true); await cmd(b64s(cfg.pass), [235], true); }
    }
    const from = clean(cfg.from || cfg.user);
    for (const msg of list) {
      try {
        await cmd('MAIL FROM:<' + from + '>', [250]);
        await cmd('RCPT TO:<' + clean(msg.to) + '>', [250, 251]);
        await cmd('DATA', [354]);
        const mime = buildMime({ ...msg, from }).replace(/\r\n\./g, '\r\n..');
        const bytes = te.encode(mime.startsWith('.') ? '.' + mime : mime);
        for (let i = 0; i < bytes.length; i += 65536) await w.write(bytes.subarray(i, i + 65536));
        await cmd('.', [250]);
        results.push({ ok: true });
      } catch (e) {
        if (e instanceof Link) throw e;   // the connection itself is gone
        results.push({ ok: false, error: String(e.message || e).slice(0, 300) });
        try { await cmd('RSET', [250]); } catch { /* next */ }
      }
    }
    try { await w.write(te.encode('QUIT\r\n')); } catch { /* closing anyway */ }
  } catch (e) {
    if (e instanceof Link && results.length) { while (results.length < list.length) results.push({ ok: false, error: e.message }); return results; }
    throw e;
  } finally { try { await s.close(); } catch { /* closed */ } }
  return results;
}
class Link extends Error {}   // connection-level problem (closed / timed out)

// ---------- the owner's saved email settings (table esign_settings: key / value) ----------
export async function getSetting(env, key) {
  const r = await env.DB.prepare('SELECT value FROM esign_settings WHERE key = ?').bind(key).first();
  if (!r) return null;
  try { return JSON.parse(r.value); } catch { return null; }
}
export async function putSetting(env, key, obj) {
  await env.DB.prepare('INSERT INTO esign_settings (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(key, JSON.stringify(obj), Date.now()).run();
}
export async function delSetting(env, key) { await env.DB.prepare('DELETE FROM esign_settings WHERE key = ?').bind(key).run(); }

// -> { host, port, user, pass, from } or null when email is not set up (or the password cannot be opened)
export async function loadMailConfig(env) {
  const c = await getSetting(env, 'smtp');
  if (!c || !c.user || !c.passEnc) return null;
  const pass = await decryptSecret(env, c.passEnc);
  if (!pass) return null;
  return { host: c.host, port: c.port, user: c.user, pass, from: c.from || c.user };
}
export async function emailReady(env) { return !!(await getSetting(env, 'smtp'))?.passEnc; }

// Sends emails with the saved settings, all in one connection. Never throws: [{ ok, error? }], one per message.
// msg: { to, subject, html, text, replyTo, attachments, fromName, brand }
export async function sendMails(env, msgs) {
  const bad = (error) => msgs.map(() => ({ ok: false, error }));
  const idx = []; const good = [];
  const out = msgs.map((m, i) => { if (!realEmail(String(m.to || ''))) return { ok: false, error: 'No real email address to send to.' }; idx.push(i); good.push(m); return null; });
  if (!good.length) return out;
  let cfg;
  try { cfg = await loadMailConfig(env); } catch (e) { return bad(e.message); }
  if (!cfg) return bad('Email sending is not set up yet.');
  try {
    const res = await smtpSend(env, cfg, good.map((m) => ({ ...m, fromName: m.fromName || m.brand?.orgName || 'PdfStudio Signing', replyTo: m.replyTo && realEmail(m.replyTo) ? m.replyTo : '' })));
    idx.forEach((i, k) => { out[i] = res[k]; });
  } catch (e) { const er = String(e.message || e).slice(0, 300); idx.forEach((i) => { out[i] = { ok: false, error: er }; }); }
  return out;
}
export async function sendMail(env, msg) { return (await sendMails(env, [msg]))[0]; }

// ---------- branded email pages ----------
export const DEFAULT_BRAND = { orgName: '', color: '#5b3df0', logoUrl: '' };
export const cleanColor = (c) => (/^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? String(c).toLowerCase() : DEFAULT_BRAND.color);
export async function loadBrand(env, origin) {
  const b = (await getSetting(env, 'brand')) || {};
  return { orgName: String(b.orgName || '').slice(0, 80), color: cleanColor(b.color), logoUrl: b.logo ? `${origin}/pdfstudio/api/esign/brand/logo?v=${b.logoV || 1}` : '' };
}
export function mailBox(brand, title, lead, button, link, foot) {
  const c = cleanColor(brand?.color);
  const head = brand?.logoUrl || brand?.orgName
    ? `<div style="margin:0 0 16px;padding-bottom:12px;border-bottom:3px solid ${c}">${brand.logoUrl ? `<img src="${escHtml(brand.logoUrl)}" alt="${escHtml(brand.orgName || '')}" style="max-height:44px;max-width:220px;vertical-align:middle">` : ''}${brand.orgName ? `<span style="font-size:16px;font-weight:600;vertical-align:middle;margin-left:${brand.logoUrl ? 10 : 0}px">${escHtml(brand.orgName)}</span>` : ''}</div>` : '';
  return `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1f2430">${head}
<h2 style="margin:0 0 12px;font-size:20px">${title}</h2>${lead}
${button ? `<p style="margin:24px 0"><a href="${escHtml(link)}" style="background:${c};color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:600;display:inline-block">${button}</a></p>` : ''}
<p style="font-size:12px;color:#889;line-height:1.5">${foot}</p></div>`;
}
const P = (s) => `<p style="line-height:1.5">${s}</p>`;
const fmtDate = (t) => new Date(t).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

// Each builder returns { subject, html, text }.
export function inviteEmail({ brand, from, rq, link, reminder, expiresAt }) {
  const by = escHtml(from || brand?.orgName || 'Someone');
  const due = expiresAt ? `Please sign by ${fmtDate(expiresAt)}.` : '';
  const lead = P(reminder ? `A friendly reminder: ${by} is still waiting for you to sign <b>${escHtml(rq.title)}</b>.` : `${by} sent you <b>${escHtml(rq.title)}</b> to sign.`) +
    (rq.message ? `<p style="line-height:1.5;background:#f4f5fa;border-radius:8px;padding:10px 12px;white-space:pre-wrap">${escHtml(rq.message)}</p>` : '') +
    P('No account or download is needed. Open the document, fill in the highlighted boxes, and press Finish.' + (due ? ' ' + due : ''));
  const foot = `Only use this link if you expected it. Do not forward it: anyone with the link can sign as you.<br>If the button does not work, paste this into your browser: ${escHtml(link)}`;
  return {
    subject: `${reminder ? 'Reminder: please sign' : 'Please sign'}: ${rq.title}`,
    html: mailBox(brand, reminder ? 'Reminder: your signature is needed' : 'Document waiting for your signature', lead, 'Review and sign', link, foot),
    text: `${reminder ? 'Reminder: ' : ''}${from || 'Someone'} ${reminder ? 'is waiting for you to sign' : 'sent you'} "${rq.title}"${reminder ? '' : ' to sign'}.\n\n${rq.message ? rq.message + '\n\n' : ''}${due ? due + '\n' : ''}Open it here (no account needed): ${link}\n\nDo not forward this link: anyone with it can sign as you.`,
  };
}
export function otpEmail({ brand, rq, code }) {
  return {
    subject: `Your signing code: ${code}`,
    html: mailBox(brand, 'Your one-time code', P(`Type this code on the signing page to open <b>${escHtml(rq.title)}</b>:`) + `<p style="font-size:30px;letter-spacing:6px;font-weight:700;margin:12px 0">${escHtml(code)}</p>`, '', '', 'The code works for 10 minutes. If you did not ask for it, you can ignore this email.'),
    text: `Your one-time code for "${rq.title}" is ${code}. It works for 10 minutes. If you did not ask for it, ignore this email.`,
  };
}
export function declinedEmail({ brand, rq, s, reason, appUrl }) {
  return {
    subject: `Declined: ${rq.title}`,
    html: mailBox(brand, 'A signer declined', P(`<b>${escHtml(s.name)}</b> (${escHtml(s.email)}) declined to sign <b>${escHtml(rq.title)}</b>.`) + (reason ? P(`Reason: ${escHtml(reason)}`) : ''), 'Open PdfStudio', appUrl, 'Open PdfStudio, Sign, Signing requests to see the details.'),
    text: `${s.name} (${s.email}) declined to sign "${rq.title}".${reason ? ' Reason: ' + reason : ''}`,
  };
}
export function voidedEmail({ brand, rq, from, reason }) {
  return {
    subject: `Canceled: ${rq.title}`,
    html: mailBox(brand, 'This request was canceled', P(`${escHtml(from || 'The sender')} canceled the signing request for <b>${escHtml(rq.title)}</b>. You do not need to do anything, and the signing link no longer works.`) + (reason ? P(`Reason: ${escHtml(reason)}`) : ''), '', '', 'You get this because you were asked to sign this document.'),
    text: `${from || 'The sender'} canceled the signing request for "${rq.title}". You do not need to do anything.${reason ? ' Reason: ' + reason : ''}`,
  };
}
export function expiredEmail({ brand, rq, appUrl }) {
  return {
    subject: `Expired: ${rq.title}`,
    html: mailBox(brand, 'The signing deadline passed', P(`Not everyone signed <b>${escHtml(rq.title)}</b> before the deadline, so the signing links stopped working.`) + P('To give people more time, open PdfStudio, Sign, Signing requests, open this request and set a new deadline.'), 'Open PdfStudio', appUrl, 'You get this because you sent the document for signature.'),
    text: `Not everyone signed "${rq.title}" before the deadline, so the links stopped working. To give people more time, open PdfStudio, Sign, Signing requests, and set a new deadline: ${appUrl}`,
  };
}
export function completedEmail({ brand, rq, link, attached, fileName, who }) {
  const lead = P(`<b>${escHtml(rq.title)}</b> has been signed by everyone.`) +
    P(attached ? 'The signed PDF is attached to this email. It carries a digital seal: PDF readers such as Adobe Reader show if anyone changes it.' : 'The signed PDF is too large to attach. Use the button to download it.') +
    P('The last page is the certificate of completion, with the full history.');
  return {
    subject: `Completed: ${rq.title}`,
    html: mailBox(brand, 'Everyone has signed', lead, attached ? '' : 'Download the signed PDF', link, `File: ${escHtml(fileName)}.${who === 'copy' ? '<br>You received this copy because you were added to the document.' : ''}${attached ? `<br>You can also download it again: ${escHtml(link)}` : ''}`),
    text: `"${rq.title}" has been signed by everyone.\n\n${attached ? 'The signed PDF is attached.\n' : ''}Download link: ${link}\n`,
  };
}
export function testEmail({ brand }) {
  return {
    subject: 'PdfStudio can send email now',
    html: mailBox(brand, 'It works', P('This is a test from PdfStudio. Documents you send for signature will go out from this address.'), '', '', 'You can ignore this message.'),
    text: 'This is a test from PdfStudio. Documents you send for signature will go out from this address.\n',
  };
}
