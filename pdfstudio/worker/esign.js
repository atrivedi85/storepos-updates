// "Send for signature" (an e-signature service) for PdfStudio.
// The owner uploads a PDF plus boxes for each signer (up to 10, in order, plus people who only get a copy). Each signer gets an
// email link (no account), fills in only their own boxes and submits. When everyone has signed, THIS server builds the signed PDF
// (with a certificate of completion page), seals it with a digital signature, and emails it to everyone.
//
// Files in this folder:  esign-core.js (rules)  esign-db.js (tables, history chain)  esign-mail.js (SMTP + email text)
//                        esign-seal.js (digital seal)  esign-pdf.js (signed PDF)  esign-admin.js (owner settings)
// Storage: D1 tables esign_* (created / extended on first use) + the FILES R2 bucket under esign/<requestId>/ and esign/tpl/.
import {
  hex, rand, sha256Hex, escHtml, realEmail, DAY, MAX_SIGNERS, MAX_COPIES, DEADLINE_DEFAULT, REMINDER_DEFAULT,
  cleanPeople, cleanFields, validateSubmission, effectiveStatus, isOpen, isTurn, nextToInvite, waitingOn, initialSignerStatus,
  parseDeadlineDays, parseReminderDays, reminderDue, manualRemindOk, idMethod, hashAccessCode, hashOtp, safeEqual, makeOtp, verifyChain,
} from './esign-core.js';
import { ensureTables, logEvent, getEvents, loadRequest, browserOf } from './esign-db.js';
import { sendMail, sendMails, emailReady, loadBrand, inviteEmail, otpEmail, declinedEmail, voidedEmail, expiredEmail, completedEmail } from './esign-mail.js';
import { handleSettings, logoResponse } from './esign-admin.js';
import { buildSignedDocument } from './esign-pdf.js';
import { getSealIdentity, sealDocument, sealBytes } from './esign-seal.js';

const enc = new TextEncoder();
const sha256Bytes = (b) => sha256Hex(b);
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status, error) => json({ error }, status);
const MAX_PDF = 25 * 1024 * 1024;
const MAX_ATTACH = 8 * 1024 * 1024;   // bigger signed PDFs are sent as a download link instead of an attachment
const MAX_THUMB = 200 * 1024;
const TOKEN_RE = /^[a-f0-9]{48}$/;

const ipOf = (request) => request.headers.get('cf-connecting-ip') || '';
const uaOf = (request) => String(request.headers.get('user-agent') || '').slice(0, 300);
const linkOf = (origin, s) => `${origin}/pdfstudio/s/${s.token}`;
const whoOf = (s) => `${s.name} <${s.email}>`;
const pdfKey = (id) => `esign/${id}/original.pdf`;
const baseName = (rq) => (rq.file_name || 'document.pdf').replace(/\.pdf$/i, '');
const fromLabel = (rq, brand) => (rq.owner_name ? (brand?.orgName && brand.orgName !== rq.owner_name ? `${rq.owner_name} (${brand.orgName})` : rq.owner_name) : brand?.orgName || 'PdfStudio Signing');
const cap = (s) => (s.length > 300 ? s.slice(0, 300) : s);

async function readBody(request, max) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > max) return null;
  const buf = await request.arrayBuffer();
  return buf.byteLength > max ? null : new Uint8Array(buf);
}
const jpegUrlBytes = (u) => {
  if (typeof u !== 'string' || u.length > MAX_THUMB * 1.4 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(u)) return null;
  const bin = atob(u.slice(u.indexOf(',') + 1)); const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b.length <= MAX_THUMB && b[0] === 0xff && b[1] === 0xd8 ? b : null;
};
const isPdf = (b) => !!b && b.length > 8 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d;

// ---------- "I checked who you are" proof (access code / emailed code) ----------
async function hmac(env, text) {
  const secret = env.ESIGN_SECRET || env.SESSION_SECRET;
  if (!secret) throw new Error('The server has no secret for signing checks.');
  const key = await crypto.subtle.importKey('raw', enc.encode('pdfstudio-esign-proof|' + secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
const makeProof = async (env, s) => { const exp = Date.now() + 2 * 3600000; return `${exp}.${await hmac(env, `${s.id}|${s.access_code_hash || ''}|${s.email_code}|${exp}`)}`; };
async function proofOk(env, s, proof) {
  const m = /^(\d{10,16})\.([a-f0-9]{64})$/.exec(String(proof || ''));
  if (!m || Number(m[1]) < Date.now()) return false;
  return safeEqual(m[2], await hmac(env, `${s.id}|${s.access_code_hash || ''}|${s.email_code}|${m[1]}`));
}
const needsId = (s) => !!(s.access_code_hash || s.email_code);
const maskEmail = (e) => String(e).replace(/^(.)(.*)(.@.*)$/, (m, a, b, c) => a + '*'.repeat(Math.min(6, b.length)) + c);

// ---------- invitations ----------
// Sends the invitation (or a reminder) emails for the given signers in one email session. Marks them invited.
async function inviteSigners(env, origin, rq, list, { reminder = false, brand, now = Date.now() } = {}) {
  if (!list.length) return [];
  brand = brand || await loadBrand(env, origin);
  const msgs = list.map((s) => ({ to: s.email, replyTo: rq.notify_email, brand, fromName: fromLabel(rq, brand), ...inviteEmail({ brand, from: rq.owner_name, rq, link: linkOf(origin, s), reminder, expiresAt: rq.expires_at }) }));
  const res = await sendMails(env, msgs);
  for (let i = 0; i < list.length; i++) {
    const s = list[i], r = res[i];
    await env.DB.prepare('UPDATE esign_signers SET status = CASE WHEN status IN (?, ?) THEN ? ELSE status END, invited_at = COALESCE(invited_at, ?), emailed_at = CASE WHEN ? THEN ? ELSE emailed_at END, reminded_at = CASE WHEN ? THEN ? ELSE reminded_at END, email_error = ? WHERE id = ?')
      .bind('waiting', 'draft', 'sent', now, r.ok ? 1 : 0, now, reminder ? 1 : 0, now, r.ok ? null : r.error, s.id).run();
  }
  return res;
}

// ---------- what the owner sees ----------
function ownerView(origin, rq, signers, o = {}) {
  const now = o.now || Date.now();
  const status = effectiveStatus(rq, now);
  return {
    id: rq.id, title: rq.title, message: rq.message || '', fileName: rq.file_name, status,
    createdAt: rq.created_at, completedAt: rq.completed_at, finalizedAt: rq.finalized_at, notifyEmail: rq.notify_email || '',
    docHash: rq.doc_hash, finalHash: rq.final_hash, fields: JSON.parse(rq.fields || '[]'),
    ordered: !!rq.ordered, expiresAt: rq.expires_at || null, reminderDays: rq.reminder_days || 0, hasThumb: !!rq.has_thumb,
    voidedAt: rq.voided_at || rq.canceled_at || null, voidReason: rq.void_reason || '', sealed: !!rq.sealed, finalizeError: rq.finalize_error || '',
    waitingOn: status === 'sent' ? waitingOn(signers).map((s) => s.name) : [],
    signers: signers.map((s) => ({
      id: s.id, idx: s.idx, name: s.name, email: s.email, status: s.status, link: linkOf(origin, s),
      emailedAt: s.emailed_at, emailError: s.email_error, viewedAt: s.viewed_at, signedAt: s.signed_at,
      declinedAt: s.declined_at, declineReason: s.decline_reason, ip: s.ip, ua: s.ua, browser: browserOf(s.ua),
      idMethod: idMethod(s), hasAccessCode: !!s.access_code_hash, emailCode: !!s.email_code, idVerifiedAt: s.id_verified_at || null,
      invitedAt: s.invited_at || null, remindedAt: s.reminded_at || null,
    })),
    copies: (o.copies || []).filter((c) => c.kind !== 'sender').map((c) => ({ id: c.id, name: c.name, email: c.email, emailedAt: c.emailed_at, emailError: c.email_error })),
    events: o.events ? o.events.map((e) => ({ seq: e.seq, at: e.at, who: e.who, what: e.what, ip: e.ip, detail: e.detail, hash: e.hash })) : undefined,
  };
}

// ---------- when everyone has signed: build, seal, store, email ----------
async function storeFinal(env, origin, full, bytes, { sealed }) {
  const { rq, signers } = full;
  const fh = await sha256Hex(bytes);
  await env.FILES.put(`esign/${rq.id}/final.pdf`, bytes, { httpMetadata: { contentType: 'application/pdf' } });
  const now = Date.now();
  const res = await env.DB.prepare('UPDATE esign_requests SET finalized_at = ?, final_hash = ?, sealed = ?, finalize_error = NULL WHERE id = ? AND finalized_at IS NULL').bind(now, fh, sealed ? 1 : 0, rq.id).run();
  if (res?.meta?.changes === 0) return { already: true };
  await logEvent(env, rq.id, 'PdfStudio', sealed ? 'Signed copy sealed and sent to everyone' : 'Signed copy completed and sent to everyone', '', `SHA-256 ${fh}`);
  const brand = await loadBrand(env, origin);
  const name = baseName(rq) + ' (signed)';
  const attach = bytes.length <= MAX_ATTACH;
  const to = [];
  for (const s of signers) to.push({ s, kind: 'signer', link: `${origin}/pdfstudio/api/esign/t/${s.token}/final`, email: s.email });
  const { results: copies } = await env.DB.prepare('SELECT * FROM esign_copies WHERE request_id = ?').bind(rq.id).all();
  for (const c of copies || []) to.push({ c, kind: c.kind, link: `${origin}/pdfstudio/api/esign/c/${c.token}/final`, email: c.email });
  const seen = new Set();
  const msgs = [];
  const who = [];
  for (const t of to) {
    if (seen.has(t.email.toLowerCase())) continue; seen.add(t.email.toLowerCase());
    msgs.push({ to: t.email, brand, fromName: fromLabel(rq, brand), replyTo: rq.notify_email, ...completedEmail({ brand, rq, link: t.link, attached: attach, fileName: name, who: t.kind }),
      attachments: attach ? [{ name: name + '.pdf', type: 'application/pdf', bytes }] : [] });
    who.push(t);
  }
  const res2 = await sendMails(env, msgs);
  for (let i = 0; i < who.length; i++) {
    const t = who[i], r = res2[i], tbl = t.s ? 'esign_signers' : 'esign_copies', id = (t.s || t.c).id;
    await env.DB.prepare(`UPDATE ${tbl} SET emailed_at = CASE WHEN ? THEN ? ELSE emailed_at END, email_error = ? WHERE id = ?`).bind(r.ok ? 1 : 0, now, r.ok ? null : r.error, id).run();
  }
  return { ok: true, hash: fh, emailed: res2.filter((r) => r.ok).length, failed: res2.filter((r) => !r.ok).length };
}

// Builds the signed + sealed PDF for a completed request. Safe to call again: it does nothing once finished.
export async function finalizeRequest(env, origin, id) {
  await ensureTables(env);
  const full = await loadRequest(env, id);
  if (!full || full.rq.status !== 'completed' || full.rq.finalized_at) return { skipped: true };
  const { rq, signers, copies } = full;
  try {
    const orig = await env.FILES.get(pdfKey(rq.id));
    if (!orig) throw new Error('The original document is missing.');
    const original = new Uint8Array(await orig.arrayBuffer());
    const values = {};
    for (const s of signers) { const o = await env.FILES.get(`esign/${rq.id}/${s.id}.json`); if (o) values[s.id] = await o.json(); }
    const events = await getEvents(env, rq.id);
    const chain = await verifyChain(events, rq.audit_head);
    const brand = await loadBrand(env, origin);
    const doc = await buildSignedDocument({ original, rq, fields: JSON.parse(rq.fields || '[]'), signers, copies, values, events, brand, chain });
    const identity = await getSealIdentity(env, brand.orgName);
    const bytes = await sealDocument(doc, identity, { contact: rq.notify_email || '' });
    return await storeFinal(env, origin, full, bytes, { sealed: true });
  } catch (e) {
    await env.DB.prepare('UPDATE esign_requests SET finalize_error = ? WHERE id = ?').bind(String(e?.message || e).slice(0, 300), rq.id).run();
    throw e;
  }
}

// ---------- the daily job (Cloudflare cron): expire, remind, finish anything left unfinished ----------
export async function runDaily(env, origin = 'https://trivedipos.com', now = Date.now()) {
  await ensureTables(env);
  const out = { expired: 0, reminded: 0, finalized: 0, errors: 0 };
  const brand = await loadBrand(env, origin);
  // 1. deadlines
  const { results: due } = await env.DB.prepare("SELECT * FROM esign_requests WHERE status = 'sent' AND expires_at IS NOT NULL AND expires_at <= ?").bind(now).all();
  for (const rq of due || []) {
    await env.DB.prepare("UPDATE esign_requests SET status = 'expired' WHERE id = ? AND status = 'sent'").bind(rq.id).run();
    await logEvent(env, rq.id, 'PdfStudio', 'The signing deadline passed. Nobody can sign until a new deadline is set.', '');
    out.expired++;
    if (rq.notify_email && !rq.expired_notified) {
      const m = expiredEmail({ brand, rq, appUrl: `${origin}/pdfstudio/app/` });
      await sendMail(env, { to: rq.notify_email, brand, ...m });
      await env.DB.prepare('UPDATE esign_requests SET expired_notified = 1 WHERE id = ?').bind(rq.id).run();
    }
  }
  // 2. automatic reminders
  const { results: open } = await env.DB.prepare("SELECT * FROM esign_requests WHERE status = 'sent' AND reminder_days > 0").all();
  for (const rq of open || []) {
    if (!isOpen(rq, now)) continue;
    const { results: sg } = await env.DB.prepare('SELECT * FROM esign_signers WHERE request_id = ? ORDER BY idx').bind(rq.id).all();
    const todo = (sg || []).filter((s) => reminderDue(rq, s, now));
    if (!todo.length) continue;
    const res = await inviteSigners(env, origin, rq, todo, { reminder: true, brand, now });
    for (let i = 0; i < todo.length; i++) { await logEvent(env, rq.id, 'PdfStudio', `Sent an automatic reminder to ${whoOf(todo[i])}${res[i].ok ? '' : ' (email failed)'}`, ''); out.reminded++; }
  }
  // 3. completed but not finished (the live attempt failed): try again, at most a few per run
  const { results: stuck } = await env.DB.prepare("SELECT id FROM esign_requests WHERE status = 'completed' AND finalized_at IS NULL AND completed_at < ? ORDER BY completed_at LIMIT 5").bind(now - 15 * 60000).all();
  for (const r of stuck || []) {
    try { await finalizeRequest(env, origin, r.id); out.finalized++; } catch { out.errors++; }
  }
  return out;
}

// ---------- sender profile + saved contacts + saved signatures (per signed-in user) ----------
// ---------- sender profile: the name signers see and the address for "everyone signed" emails ----------
// GET /esign/profile -> { fromName, notifyEmail };  PUT /esign/profile { fromName, notifyEmail } -> same
export async function handleProfile(request, env, me) {
  const read = async () => {
    const r = await env.DB.prepare('SELECT from_name, notify_email FROM esign_profile WHERE owner_id = ?').bind(me.id).first();
    return json({ fromName: r?.from_name || '', notifyEmail: realEmail(r?.notify_email || '') ? r.notify_email : '' });
  };
  if (request.method === 'GET') return read();
  if (request.method !== 'PUT' && request.method !== 'POST') return fail(405, 'Not allowed.');
  let b = {};
  try { b = await request.json(); } catch { return fail(400, 'Bad request.'); }
  const fromName = String(b.fromName || '').trim().slice(0, 100);
  const notifyEmail = String(b.notifyEmail || '').trim().toLowerCase().slice(0, 200);
  if (notifyEmail && !realEmail(notifyEmail)) return fail(400, 'That email address does not look right.');
  await env.DB.prepare('INSERT INTO esign_profile (owner_id, from_name, notify_email) VALUES (?,?,?) ON CONFLICT(owner_id) DO UPDATE SET from_name = excluded.from_name, notify_email = excluded.notify_email')
    .bind(me.id, fromName, notifyEmail).run();
  return read();
}

// ---------- saved contacts (names + emails only), one list per signed-in user ----------
const MAX_CONTACTS = 2000;
const MAX_CONTACT_BATCH = 500;
const contactOut = (r) => ({ name: r.name, email: r.email, lastUsed: r.last_used, count: r.uses });
// GET /esign/contacts  -> { contacts }
// POST /esign/contacts { contacts: [{ name, email, lastUsed?, uses? }] }  -> adds new people; for known emails updates the name,
//   keeps the newest lastUsed and adds `uses` to the count -> { contacts }
// DELETE /esign/contacts { email }  -> { contacts }
export async function handleContacts(request, env, me) {
  const method = request.method;
  const list = async () => {
    const { results } = await env.DB.prepare('SELECT name, email, last_used, uses FROM esign_contacts WHERE owner_id = ? ORDER BY uses DESC, last_used DESC LIMIT ?').bind(me.id, MAX_CONTACTS).all();
    return json({ contacts: (results || []).map(contactOut) });
  };
  if (method === 'GET') return list();
  let b = {};
  try { b = await request.json(); } catch { return fail(400, 'Bad request.'); }
  if (method === 'DELETE') {
    const email = String(b.email || '').trim().toLowerCase();
    if (!email) return fail(400, 'Which contact?');
    await env.DB.prepare('DELETE FROM esign_contacts WHERE owner_id = ? AND email = ?').bind(me.id, email).run();
    return list();
  }
  if (method !== 'POST') return fail(405, 'Not allowed.');
  const items = Array.isArray(b.contacts) ? b.contacts.slice(0, MAX_CONTACT_BATCH) : [];
  const now = Date.now();
  const clean = new Map();
  for (const x of items) {
    const email = String(x?.email || '').trim().toLowerCase().slice(0, 200);
    const name = String(x?.name || '').trim().slice(0, 100);
    if (!name || !realEmail(email)) continue;
    const lastUsed = Math.min(now, Math.max(0, Math.floor(Number(x.lastUsed) || now)));
    const uses = Math.min(1000, Math.max(0, Math.floor(Number(x.uses ?? 1)) || 0));
    const o = clean.get(email);
    clean.set(email, o ? { name, email, lastUsed: Math.max(o.lastUsed, lastUsed), uses: o.uses + uses } : { name, email, lastUsed, uses });
  }
  if (clean.size) {
    const have = await env.DB.prepare('SELECT COUNT(*) AS n FROM esign_contacts WHERE owner_id = ?').bind(me.id).first();
    if ((have?.n || 0) + clean.size > MAX_CONTACTS + MAX_CONTACT_BATCH) return fail(400, 'Too many saved contacts. Remove some first.');
    await env.DB.batch([...clean.values()].map((c) => env.DB.prepare(
      `INSERT INTO esign_contacts (owner_id, email, name, last_used, uses) VALUES (?,?,?,?,?)
       ON CONFLICT(owner_id, email) DO UPDATE SET name = excluded.name, last_used = MAX(last_used, excluded.last_used), uses = uses + excluded.uses`,
    ).bind(me.id, c.email, c.name, c.lastUsed, c.uses)));
  }
  return list();
}

// ---------- saved signatures / initials, one set per signed-in user (only the owner can read or change them) ----------
const MAX_SIG_URL = 300 * 1024;   // one saved picture (data URL length)
const MAX_SIGS = 30;              // per owner, per kind; the oldest are dropped beyond this
const MAX_SIG_BATCH = 40;
const SIG_PREFIX = 'data:image/png;base64,';
const SIG_KINDS = new Set(['signature', 'initials']);
// GET /esign/signatures -> { signatures: [{ id, kind, png, createdAt }] } newest first
// POST /esign/signatures { kind, signatures: [dataUrl, ...] } (first = newest) -> same list; { skipped } counts refused pictures
// DELETE /esign/signatures { id } or { png } -> same list
export async function handleSignatures(request, env, me) {
  const method = request.method;
  const list = async (extra = {}) => {
    const { results } = await env.DB.prepare('SELECT id, kind, png, created_at FROM esign_signatures WHERE owner_id = ? ORDER BY created_at DESC').bind(me.id).all();
    return json({ signatures: (results || []).map((r) => ({ id: r.id, kind: r.kind, png: r.png, createdAt: r.created_at })), ...extra });
  };
  if (method === 'GET') return list();
  let b = {};
  try { b = await request.json(); } catch { return fail(400, 'Bad request.'); }
  if (method === 'DELETE') {
    const id = typeof b.png === 'string' ? await sha256Bytes(enc.encode(b.png)) : String(b.id || '');
    if (!/^[a-f0-9]{64}$/.test(id)) return fail(400, 'Which signature?');
    await env.DB.prepare('DELETE FROM esign_signatures WHERE owner_id = ? AND id = ?').bind(me.id, id).run();
    return list();
  }
  if (method !== 'POST') return fail(405, 'Not allowed.');
  const kind = String(b.kind || '');
  if (!SIG_KINDS.has(kind)) return fail(400, 'Signature or initials?');
  const items = Array.isArray(b.signatures) ? b.signatures.slice(0, MAX_SIG_BATCH) : [];
  const now = Date.now();
  const clean = new Map();
  let skipped = 0;
  for (let i = 0; i < items.length; i++) {
    const png = items[i];
    if (typeof png !== 'string' || !png.startsWith(SIG_PREFIX) || png.length > MAX_SIG_URL || !/^[A-Za-z0-9+/]+={0,2}$/.test(png.slice(SIG_PREFIX.length))) { skipped++; continue; }
    const id = await sha256Bytes(enc.encode(png));
    if (!clean.has(id)) clean.set(id, { id, png, at: now - i });   // keeps the order the client sent
  }
  if (clean.size) {
    await env.DB.batch([...clean.values()].map((c) => env.DB.prepare(
      'INSERT INTO esign_signatures (owner_id, id, kind, png, created_at) VALUES (?,?,?,?,?) ON CONFLICT(owner_id, id) DO NOTHING',
    ).bind(me.id, c.id, kind, c.png, c.at)));
    // keep only the newest MAX_SIGS of this kind
    await env.DB.prepare(
      `DELETE FROM esign_signatures WHERE owner_id = ? AND kind = ? AND id NOT IN
       (SELECT id FROM esign_signatures WHERE owner_id = ? AND kind = ? ORDER BY created_at DESC LIMIT ?)`,
    ).bind(me.id, kind, me.id, kind, MAX_SIGS).run();
  }
  return list({ skipped });
}

// ---------- people who open a signing link (no account) ----------
const NOT_VALID = 'This signing link is not valid.';
async function signerFields(env, rq, signers, s) {
  const all = JSON.parse(rq.fields || '[]');
  const mine = all.filter((f) => f.signer === s.idx).map(({ signer, ...f }) => f);
  // earlier signers' boxes: visible and locked (with what they filled in)
  const locked = [];
  for (const o of signers) {
    if (o.id === s.id || o.status !== 'signed' || (rq.ordered && o.idx > s.idx)) continue;
    const obj = await env.FILES.get(`esign/${rq.id}/${o.id}.json`);
    const sv = obj ? await obj.json() : null;
    if (!sv) continue;
    for (const f of all.filter((x) => x.signer === o.idx)) {
      const v = sv.values?.[f.id];
      if (v === undefined || v === '') continue;
      locked.push({ id: f.id, page: f.page, kind: f.kind, x: f.x, y: f.y, w: f.w, h: f.h, label: f.label, value: v, tz: sv.tz || '', by: o.name });
    }
  }
  return { fields: mine, locked };
}

async function handleSigner(request, env, ctx, origin, token, sub) {
  const method = request.method;
  if (!TOKEN_RE.test(token)) return fail(404, NOT_VALID);
  const s = await env.DB.prepare('SELECT * FROM esign_signers WHERE token = ?').bind(token).first();
  if (!s) return fail(404, NOT_VALID);
  const rq = await env.DB.prepare('SELECT * FROM esign_requests WHERE id = ?').bind(s.request_id).first();
  if (!rq) return fail(404, NOT_VALID);
  const ip = ipOf(request), ua = uaOf(request);
  const now = Date.now();
  const status = effectiveStatus(rq, now);
  const proof = request.headers.get('x-esign-proof') || '';
  const verified = !needsId(s) || await proofOk(env, s, proof);
  const brandView = async () => { const b = await loadBrand(env, origin); return { orgName: b.orgName, color: b.color, logoUrl: b.logoUrl }; };
  const base = async () => ({ title: rq.title, from: rq.owner_name || '', name: s.name, brand: await brandView(), expiresAt: rq.expires_at || null, ordered: !!rq.ordered });

  if (sub === '' && method === 'GET') {
    const info = { ...(await base()), message: '', email: s.email, requestStatus: status, hasFinal: !!rq.finalized_at, fields: [], locked: [] };
    if (status === 'voided' || status === 'expired' || status === 'draft') return json({ ...info, status });
    if (s.status === 'signed' || s.status === 'declined') return json({ ...info, status: s.status });
    if (status !== 'sent') return json({ ...info, status });
    if (s.status === 'waiting') {
      const { results: sg } = await env.DB.prepare('SELECT * FROM esign_signers WHERE request_id = ? ORDER BY idx').bind(rq.id).all();
      return json({ ...info, status: 'waiting', waitingFor: waitingOn(sg || []).map((x) => x.name) });
    }
    if (!verified) return json({ ...info, status: s.status, needsId: { code: !!s.access_code_hash, otp: !!s.email_code } });
    const { results: sg } = await env.DB.prepare('SELECT * FROM esign_signers WHERE request_id = ? ORDER BY idx').bind(rq.id).all();
    if (!s.viewed_at) {
      await env.DB.prepare('UPDATE esign_signers SET viewed_at = ?, status = CASE WHEN status = ? THEN ? ELSE status END WHERE id = ?').bind(now, 'sent', 'viewed', s.id).run();
      await logEvent(env, rq.id, whoOf(s), 'Opened the document', ip, browserOf(ua));
    }
    const f = await signerFields(env, rq, sg || [], s);
    return json({ ...info, message: rq.message || '', status: s.status === 'sent' ? 'viewed' : s.status, ...f, needsId: needsId(s) ? { code: !!s.access_code_hash, otp: !!s.email_code } : null });
  }

  if (sub === 'otp' && method === 'POST') {
    if (status !== 'sent' || !s.email_code || s.status === 'signed' || s.status === 'declined' || s.status === 'waiting') return fail(409, 'A code is not needed for this document right now.');
    const old = await env.DB.prepare('SELECT sent_at FROM esign_otps WHERE signer_id = ?').bind(s.id).first();
    if (old && now - old.sent_at < 45000) return fail(429, 'A code was just sent. Wait a minute, then try again.');
    const code = makeOtp(), salt = rand(8);
    const brand = await loadBrand(env, origin);
    const m = otpEmail({ brand, rq, code });
    const r = await sendMail(env, { to: s.email, brand, fromName: fromLabel(rq, brand), ...m });
    if (!r.ok) return fail(502, 'We could not email the code. Ask the sender to check the email settings.');
    await env.DB.prepare('INSERT INTO esign_otps (signer_id, code_hash, salt, expires_at, tries, sent_at) VALUES (?,?,?,?,0,?) ON CONFLICT(signer_id) DO UPDATE SET code_hash = excluded.code_hash, salt = excluded.salt, expires_at = excluded.expires_at, tries = 0, sent_at = excluded.sent_at')
      .bind(s.id, await hashOtp(code, salt), salt, now + 10 * 60000, now).run();
    await logEvent(env, rq.id, whoOf(s), 'Was emailed a one-time code', ip, browserOf(ua));
    return json({ ok: true, to: maskEmail(s.email) });
  }

  if (sub === 'verify' && method === 'POST') {
    if (!needsId(s)) return json({ ok: true, proof: '' });
    if (status !== 'sent' || s.status === 'signed' || s.status === 'declined' || s.status === 'waiting') return fail(409, 'This document cannot be opened right now.');
    const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM esign_tries WHERE signer_id = ? AND at > ?').bind(s.id, now - 15 * 60000).first();
    if ((recent?.n || 0) >= 6) return fail(429, 'Too many wrong tries. Wait 15 minutes, then try again.');
    let b = {}; try { b = await request.json(); } catch { /* none */ }
    let ok = true, why = '';
    if (s.access_code_hash) {
      if (!b.code || !safeEqual(await hashAccessCode(b.code, s.access_salt || ''), s.access_code_hash)) { ok = false; why = 'That access code is not right.'; }
    }
    if (ok && s.email_code) {
      const o = await env.DB.prepare('SELECT * FROM esign_otps WHERE signer_id = ?').bind(s.id).first();
      if (!b.otp || !o || o.expires_at < now || o.tries >= 5) { ok = false; why = !o || o.expires_at < now ? 'The emailed code has expired. Ask for a new one.' : 'That emailed code is not right.'; }
      else if (!safeEqual(await hashOtp(b.otp, o.salt), o.code_hash)) { ok = false; why = 'That emailed code is not right.'; await env.DB.prepare('UPDATE esign_otps SET tries = tries + 1 WHERE signer_id = ?').bind(s.id).run(); }
    }
    if (!ok) { await env.DB.prepare('INSERT INTO esign_tries (signer_id, at) VALUES (?,?)').bind(s.id, now).run(); return fail(403, why); }
    if (s.email_code) await env.DB.prepare('DELETE FROM esign_otps WHERE signer_id = ?').bind(s.id).run();
    await env.DB.prepare('UPDATE esign_signers SET id_verified_at = ?, id_ip = ? WHERE id = ?').bind(now, ip, s.id).run();
    await logEvent(env, rq.id, whoOf(s), `Passed the identity check (${idMethod(s)})`, ip, browserOf(ua));
    return json({ ok: true, proof: await makeProof(env, s) });
  }

  if (sub === 'pdf' && method === 'GET') {
    if (status === 'voided') return fail(410, 'This request was canceled by the sender.');
    if (status !== 'sent' || s.status === 'waiting') return fail(409, 'This document is not available to you right now.');
    if (!verified) return fail(403, 'Please confirm who you are first.');
    const obj = await env.FILES.get(pdfKey(rq.id));
    if (!obj) return fail(404, 'The document is missing.');
    const h = { 'content-type': 'application/pdf', 'cache-control': 'no-store' };
    if (new URL(request.url).searchParams.get('download')) h['content-disposition'] = `attachment; filename="${baseName(rq).replace(/[^\w .()-]/g, '_')}.pdf"`;
    return new Response(obj.body, { headers: h });
  }

  if (sub === 'final' && method === 'GET') {
    const obj = rq.finalized_at ? await env.FILES.get(`esign/${rq.id}/final.pdf`) : null;
    if (!obj) return fail(404, 'The signed copy is not ready yet.');
    return finalResponse(rq, obj);
  }

  if (sub === 'decline' && method === 'POST') {
    if (status !== 'sent' || s.status === 'signed' || s.status === 'declined' || s.status === 'waiting') return fail(409, 'This document can no longer be declined.');
    if (!verified) return fail(403, 'Please confirm who you are first.');
    let b = {}; try { b = await request.json(); } catch { /* empty */ }
    const reason = String(b.reason || '').slice(0, 500);
    await env.DB.prepare('UPDATE esign_signers SET status = ?, declined_at = ?, decline_reason = ?, ip = ?, ua = ? WHERE id = ?').bind('declined', now, reason, ip, ua, s.id).run();
    await env.DB.prepare('UPDATE esign_requests SET status = ? WHERE id = ?').bind('declined', rq.id).run();
    await logEvent(env, rq.id, whoOf(s), `Declined to sign${reason ? ': ' + reason : ''}`, ip, browserOf(ua));
    if (rq.notify_email) {
      const brand = await loadBrand(env, origin);
      await sendMail(env, { to: rq.notify_email, brand, ...declinedEmail({ brand, rq, s, reason, appUrl: `${origin}/pdfstudio/app/` }) });
    }
    return json({ ok: true });
  }

  if (sub === 'submit' && method === 'POST') {
    if (status === 'voided') return fail(410, 'This request was canceled by the sender.');
    if (status === 'expired') return fail(410, 'The signing deadline has passed. Ask the sender for a new deadline.');
    if (s.status === 'signed') return fail(409, 'You already signed this document.');
    if (s.status === 'declined' || status !== 'sent') return fail(409, 'This document can no longer be signed.');
    const { results: sg } = await env.DB.prepare('SELECT * FROM esign_signers WHERE request_id = ? ORDER BY idx').bind(rq.id).all();
    if (s.status === 'waiting' || !isTurn(sg || [], s, !!rq.ordered)) return fail(409, 'It is not your turn yet. You will get an email when it is.');
    if (!verified) return fail(403, 'Please confirm who you are first.');
    let b; try { b = await request.json(); } catch { return fail(400, 'Bad request.'); }
    if (b.consent !== true) return fail(400, 'Please tick the box to agree to sign electronically.');
    const mine = JSON.parse(rq.fields).filter((f) => f.signer === s.idx);
    const v = validateSubmission(mine, b.values, now);
    if (v.error) return fail(400, v.error);
    const tz = String(b.tz || '').slice(0, 60);
    await env.FILES.put(`esign/${rq.id}/${s.id}.json`, JSON.stringify({ values: v.clean, tz, signedAt: now }), { httpMetadata: { contentType: 'application/json' } });
    const mark = await env.DB.prepare("UPDATE esign_signers SET status = 'signed', signed_at = ?, ip = ?, ua = ?, id_method = ? WHERE id = ? AND status IN ('sent','viewed')").bind(now, ip, ua, idMethod(s), s.id).run();
    if (mark?.meta?.changes === 0) return fail(409, 'You already signed this document.');
    await logEvent(env, rq.id, whoOf(s), 'Signed', ip, `${idMethod(s)}; ${browserOf(ua) || 'unknown browser'}`);
    const done = (sg || []).map((x) => (x.id === s.id ? { ...x, status: 'signed' } : x));
    if (done.every((x) => x.status === 'signed')) {
      const c = await env.DB.prepare("UPDATE esign_requests SET status = 'completed', completed_at = ? WHERE id = ? AND status = 'sent'").bind(now, rq.id).run();
      if (c?.meta?.changes !== 0) {
        await logEvent(env, rq.id, 'PdfStudio', 'Everyone has signed', '');
        const job = finalizeRequest(env, origin, rq.id).catch(() => { /* the daily job tries again */ });
        if (ctx?.waitUntil) ctx.waitUntil(job); else await job;
      }
      return json({ ok: true, allDone: true });
    }
    // the next person in line gets their invitation now
    const next = rq.ordered ? nextToInvite(done, true) : [];
    if (next.length) {
      const fresh = await Promise.all(next.map((x) => env.DB.prepare('SELECT * FROM esign_signers WHERE id = ?').bind(x.id).first()));
      const rr = await inviteSigners(env, origin, rq, fresh);
      for (let i = 0; i < fresh.length; i++) await logEvent(env, rq.id, 'PdfStudio', `It is ${fresh[i].name}'s turn: invitation ${rr[i].ok ? 'emailed' : 'could not be emailed (copy the link instead)'}`, '');
    }
    return json({ ok: true, allDone: false });
  }
  return fail(405, 'Method not allowed.');
}

function finalResponse(rq, obj) {
  const name = baseName(rq) + ' (signed).pdf';
  return new Response(obj.body, { headers: { 'content-type': 'application/pdf', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="${name.replace(/[^\w .()-]/g, '_')}"` } });
}

// ---------- public: "is this PDF one of ours?" (the browser sends only the SHA-256 of the file) ----------
async function handleVerify(request, env) {
  if (request.method !== 'POST') return fail(405, 'Not allowed.');
  let b = {}; try { b = await request.json(); } catch { return fail(400, 'Bad request.'); }
  const h = String(b.hash || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(h)) return fail(400, 'That is not a valid fingerprint.');
  const ip = ipOf(request) || 'local';
  const key = `verify:${ip}`, now = Date.now();
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE key = ? AND at > ?').bind(key, now - 15 * 60000).first().catch(() => null);
  if ((n?.n || 0) >= 60) return fail(429, 'Too many checks. Try again in a few minutes.');
  await env.DB.prepare('INSERT INTO attempts (key, at) VALUES (?,?)').bind(key, now).run().catch(() => null);
  const row = async (col) => env.DB.prepare(`SELECT * FROM esign_requests WHERE ${col} = ? LIMIT 1`).bind(h).first();
  let rq = await row('final_hash'), kind = 'signed';
  if (!rq) { rq = await row('doc_hash'); kind = 'original'; }
  if (!rq) return json({ found: false });
  const { results: sg } = await env.DB.prepare('SELECT name, signed_at, id_method FROM esign_signers WHERE request_id = ? ORDER BY idx').bind(rq.id).all();
  const brand = await getBrandName(env);
  return json({
    found: true, kind, title: rq.title, org: brand, completedAt: rq.completed_at || null, sealed: !!rq.sealed, id: rq.id.slice(0, 8),
    status: effectiveStatus(rq, now), auditHead: kind === 'signed' ? rq.audit_head || '' : '',
    signers: (sg || []).map((x) => ({ name: x.name, signedAt: x.signed_at || null })),
  });
}
async function getBrandName(env) { const r = await env.DB.prepare("SELECT value FROM esign_settings WHERE key = 'brand'").first(); try { return r ? JSON.parse(r.value).orgName || '' : ''; } catch { return ''; } }

// ---------- the router ----------
export async function handleEsign(request, env, url, route, getAuth, ctx) {
  await ensureTables(env);
  const method = request.method;
  const origin = url.origin;

  // ===== public =====
  if (route === 'esign/brand/logo' && method === 'GET') return logoResponse(env);
  if (route === 'esign/verify') return handleVerify(request, env);
  let m = route.match(/^esign\/t\/([a-f0-9]+)(?:\/(pdf|submit|decline|final|verify|otp))?$/);
  if (m) return handleSigner(request, env, ctx, origin, m[1], m[2] || '');
  m = route.match(/^esign\/c\/([a-f0-9]{48})\/final$/);
  if (m && method === 'GET') {
    const c = await env.DB.prepare('SELECT * FROM esign_copies WHERE token = ?').bind(m[1]).first();
    const rq = c && await env.DB.prepare('SELECT * FROM esign_requests WHERE id = ?').bind(c.request_id).first();
    const obj = rq?.finalized_at ? await env.FILES.get(`esign/${rq.id}/final.pdf`) : null;
    return obj ? finalResponse(rq, obj) : fail(404, 'The signed copy is not ready yet.');
  }

  // ===== owner (signed in to PdfStudio) =====
  const auth = await getAuth();
  if (!auth) return fail(401, 'Not signed in.');
  const me = auth.user;

  if (route === 'esign/contacts') return handleContacts(request, env, me);
  if (route === 'esign/signatures') return handleSignatures(request, env, me);
  if (route === 'esign/profile') return handleProfile(request, env, me);
  if (route === 'esign/settings' || route.startsWith('esign/settings/')) return handleSettings(request, env, me, route, origin);
  if (route === 'esign/templates' || route.startsWith('esign/templates/')) return handleTemplates(request, env, me, origin, route);

  if (route === 'esign/requests' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM esign_requests WHERE owner_id = ? ORDER BY created_at DESC LIMIT 200').bind(me.id).all();
    const { results: sg } = await env.DB.prepare('SELECT * FROM esign_signers WHERE request_id IN (SELECT id FROM esign_requests WHERE owner_id = ? ORDER BY created_at DESC LIMIT 200) ORDER BY idx').bind(me.id).all();
    const by = new Map();
    for (const s of sg || []) { if (!by.has(s.request_id)) by.set(s.request_id, []); by.get(s.request_id).push(s); }
    return json({ requests: (results || []).map((rq) => ownerView(origin, rq, by.get(rq.id) || [])), emailReady: await emailReady(env) });
  }

  if (route === 'esign/requests' && method === 'POST') return createRequest(request, env, me, origin);

  m = route.match(/^esign\/requests\/([a-f0-9]{20})(?:\/(remind|cancel|void|original|values|final|thumb|settings|save-template|audit))?$/);
  if (m) {
    const full = await loadRequest(env, m[1]);
    if (!full || full.rq.owner_id !== me.id) return fail(404, 'Not found.');
    const { rq, signers } = full, sub = m[2] || '';
    const status = effectiveStatus(rq);
    if (sub === '' && method === 'GET') return json(ownerView(origin, rq, signers, { events: await getEvents(env, rq.id), copies: full.copies }));
    if (sub === '' && method === 'DELETE') {
      if (rq.status !== 'draft') return fail(409, 'Only drafts can be deleted. Void a request that was sent.');
      await deleteRequestFiles(env, rq.id);
      await env.DB.batch([env.DB.prepare('DELETE FROM esign_events WHERE request_id = ?').bind(rq.id), env.DB.prepare('DELETE FROM esign_signers WHERE request_id = ?').bind(rq.id), env.DB.prepare('DELETE FROM esign_copies WHERE request_id = ?').bind(rq.id), env.DB.prepare('DELETE FROM esign_requests WHERE id = ?').bind(rq.id)]);
      return json({ ok: true });
    }
    if (sub === 'original' && method === 'GET') {
      const obj = await env.FILES.get(pdfKey(rq.id));
      return obj ? new Response(obj.body, { headers: { 'content-type': 'application/pdf', 'cache-control': 'no-store' } }) : fail(404, 'Missing.');
    }
    if (sub === 'thumb' && method === 'GET') {
      const obj = rq.has_thumb ? await env.FILES.get(`esign/${rq.id}/thumb.jpg`) : null;
      return obj ? new Response(obj.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' } }) : fail(404, 'No picture yet.');
    }
    if (sub === 'thumb' && (method === 'PUT' || method === 'POST')) {
      let tb = {}; try { tb = await request.json(); } catch { /* none */ }
      const bytes = jpegUrlBytes(tb.thumb);
      if (!bytes) return fail(400, 'That is not a small JPEG picture.');
      await env.FILES.put(`esign/${rq.id}/thumb.jpg`, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
      await env.DB.prepare('UPDATE esign_requests SET has_thumb = 1 WHERE id = ?').bind(rq.id).run();
      return json({ ok: true });
    }
    if (sub === 'values' && method === 'GET') {
      const out = {};
      for (const s of signers) if (s.status === 'signed') { const o = await env.FILES.get(`esign/${rq.id}/${s.id}.json`); if (o) out[s.id] = await o.json(); }
      return json({ values: out });
    }
    if (sub === 'audit' && method === 'GET') {
      const events = await getEvents(env, rq.id);
      return json({ chain: await verifyChain(events, rq.audit_head), head: rq.audit_head || '', count: rq.audit_n || 0 });
    }
    if (sub === 'final' && method === 'GET') {
      const obj = rq.finalized_at ? await env.FILES.get(`esign/${rq.id}/final.pdf`) : null;
      return obj ? new Response(obj.body, { headers: { 'content-type': 'application/pdf', 'cache-control': 'no-store' } }) : fail(404, 'Not ready.');
    }
    if (sub === 'final' && method === 'POST') {   // "Finish now": try again to build + seal + email the signed copy
      if (rq.status !== 'completed') return fail(409, 'Not everyone has signed yet.');
      if (rq.finalized_at) return json({ ok: true, already: true });
      try { await finalizeRequest(env, origin, rq.id); return json({ ok: true }); } catch (e) { return fail(500, `Could not finish the signed copy: ${String(e?.message || e).slice(0, 200)}`); }
    }
    if (sub === 'final' && method === 'PUT') {
      // older PdfStudio apps build the signed PDF themselves and upload it. Accepted only if the server has not finished it; it still gets sealed.
      if (rq.status !== 'completed') return fail(409, 'Not everyone has signed yet.');
      if (rq.finalized_at) return json({ ok: true, already: true });
      const pdf = await readBody(request, MAX_PDF * 2);
      if (!isPdf(pdf)) return fail(400, 'That is not a PDF.');
      let out = pdf, sealed = false;
      try { out = await sealBytes(pdf, await getSealIdentity(env, (await loadBrand(env, origin)).orgName)); sealed = true; } catch { /* stored unsealed */ }
      await storeFinal(env, origin, full, out, { sealed });
      return json({ ok: true });
    }
    if (sub === 'remind' && method === 'POST') {
      if (status !== 'sent') return fail(409, status === 'expired' ? 'The deadline passed. Set a new deadline first.' : 'This request is not waiting for signatures.');
      let b = {}; try { b = await request.json(); } catch { /* all */ }
      const list = signers.filter((s) => (s.status === 'sent' || s.status === 'viewed') && (!b.signerId || b.signerId === s.id));
      const send = list.filter((s) => manualRemindOk(s));
      const res = send.length ? await inviteSigners(env, origin, rq, send, { reminder: true }) : [];
      const results = list.map((s) => { const i = send.indexOf(s); return i < 0 ? { id: s.id, ok: false, error: 'A reminder went out a moment ago. Try again in a few minutes.' } : { id: s.id, ok: res[i].ok, error: res[i].error }; });
      if (send.length) await logEvent(env, rq.id, me.username, `Sent a reminder to ${send.map((s) => s.name).join(', ')}`, ipOf(request));
      return json({ results });
    }
    if (sub === 'settings' && (method === 'POST' || method === 'PUT')) {
      if (status !== 'sent' && status !== 'expired') return fail(409, 'The deadline can only be changed while the request is out for signature.');
      let b = {}; try { b = await request.json(); } catch { return fail(400, 'Bad request.'); }
      const sets = [], args = [];
      let reopened = false;
      if (b.deadlineDays !== undefined) {
        const d = parseDeadlineDays(b.deadlineDays);
        if (!d) return fail(400, 'The deadline must be between 3 and 90 days from today.');
        sets.push('expires_at = ?', 'expired_notified = 0'); args.push(Date.now() + d * DAY);
        if (rq.status === 'expired') { sets.push("status = 'sent'"); reopened = true; }
      }
      if (b.reminderDays !== undefined) {
        const r = parseReminderDays(b.reminderDays);
        if (r === null) return fail(400, 'Reminders can be off, or every 1, 2, 3 or 7 days.');
        sets.push('reminder_days = ?'); args.push(r);
      }
      if (!sets.length) return fail(400, 'Nothing to change.');
      await env.DB.prepare(`UPDATE esign_requests SET ${sets.join(', ')} WHERE id = ?`).bind(...args, rq.id).run();
      await logEvent(env, rq.id, me.username, `Changed the deadline / reminders${b.deadlineDays !== undefined ? ` (deadline in ${b.deadlineDays} days)` : ''}${b.reminderDays !== undefined ? ` (reminders: ${b.reminderDays ? 'every ' + b.reminderDays + ' day(s)' : 'off'})` : ''}`, ipOf(request));
      const fresh = await loadRequest(env, rq.id);
      if (reopened) {   // people who still need to sign are told they have more time
        const active = fresh.signers.filter((s) => s.status === 'sent' || s.status === 'viewed');
        await inviteSigners(env, origin, fresh.rq, active, { reminder: true });
      }
      return json(ownerView(origin, fresh.rq, (await loadRequest(env, rq.id)).signers, { events: await getEvents(env, rq.id), copies: fresh.copies }));
    }
    if ((sub === 'cancel' || sub === 'void') && method === 'POST') {
      if (rq.status === 'completed' || rq.status === 'voided' || rq.status === 'canceled' || rq.status === 'draft') return fail(409, rq.status === 'draft' ? 'This is only a draft. Delete it instead.' : 'This request can no longer be voided.');
      let b = {}; try { b = await request.json(); } catch { /* none */ }
      const reason = String(b.reason || '').trim().slice(0, 300);
      await env.DB.prepare("UPDATE esign_requests SET status = 'voided', voided_at = ?, canceled_at = ?, void_reason = ? WHERE id = ?").bind(Date.now(), Date.now(), reason, rq.id).run();
      await logEvent(env, rq.id, me.username, `Voided the request${reason ? ': ' + reason : ''}`, ipOf(request));
      const invited = signers.filter((s) => s.status === 'sent' || s.status === 'viewed');
      if (invited.length) {
        const brand = await loadBrand(env, origin);
        await sendMails(env, invited.map((s) => ({ to: s.email, brand, fromName: fromLabel(rq, brand), replyTo: rq.notify_email, ...voidedEmail({ brand, rq, from: rq.owner_name, reason }) })));
      }
      return json({ ok: true });
    }
    if (sub === 'save-template' && method === 'POST') return saveTemplate(request, env, me, rq, signers);
  }
  return fail(404, 'Not found.');
}

async function deleteRequestFiles(env, id) {
  let cursor;
  do {
    const page = await env.FILES.list({ prefix: `esign/${id}/`, cursor });
    const keys = page.objects.map((o) => o.key);
    if (keys.length) await env.FILES.delete(keys);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}

// ---------- create a request (send, or save as draft when made from a template) ----------
async function storeRequest(env, o) {
  const now = o.now || Date.now();
  await env.DB.prepare(`INSERT INTO esign_requests (id, owner_id, owner_name, notify_email, title, message, file_name, fields, status, doc_hash, created_at,
      expires_at, reminder_days, ordered, template_id, has_thumb) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(o.id, o.ownerId, o.ownerName, o.notify || null, o.title, o.message, o.fileName, JSON.stringify(o.fields), o.status, o.docHash, now,
      o.expiresAt || null, o.reminderDays || 0, o.ordered ? 1 : 0, o.templateId || null, o.hasThumb ? 1 : 0).run();
  const rows = [];
  for (let i = 0; i < o.signers.length; i++) {
    const x = o.signers[i], salt = rand(8);
    rows.push({ id: rand(8), idx: i, token: rand(24), ...x, status: o.status === 'draft' ? 'draft' : initialSignerStatus(i, o.ordered),
      codeHash: x.accessCode ? await hashAccessCode(x.accessCode, salt) : null, salt });
  }
  await env.DB.batch(rows.map((s) => env.DB.prepare('INSERT INTO esign_signers (id, request_id, idx, name, email, token, status, access_code_hash, access_salt, email_code) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(s.id, o.id, s.idx, s.name, s.email, s.token, s.status, s.codeHash, s.salt, s.emailCode ? 1 : 0)));
  const copies = [...(o.copies || []).map((c) => ({ ...c, kind: 'copy' }))];
  if (o.notify) copies.push({ name: o.ownerName || 'Sender', email: o.notify, kind: 'sender' });
  if (copies.length) await env.DB.batch(copies.map((c) => env.DB.prepare('INSERT INTO esign_copies (id, request_id, name, email, token, kind) VALUES (?,?,?,?,?,?)').bind(rand(8), o.id, c.name, c.email, rand(24), c.kind)));
  return rows;
}

function cleanSettings(meta) {
  const dd = meta.deadlineDays === undefined ? DEADLINE_DEFAULT : parseDeadlineDays(meta.deadlineDays);
  if (!dd) return { error: 'The deadline must be between 3 and 90 days.' };
  const rd = meta.reminderDays === undefined ? REMINDER_DEFAULT : parseReminderDays(meta.reminderDays);
  if (rd === null) return { error: 'Reminders can be off, or every 1, 2, 3 or 7 days.' };
  return { deadlineDays: dd, reminderDays: rd, ordered: meta.ordered !== false };
}
function cleanSignerChecks(people) {
  for (const p of people) {
    if (p.accessCode && (p.accessCode.length < 4)) return `The access code for ${p.name} must be at least 4 characters.`;
  }
  return null;
}

async function createRequest(request, env, me, origin) {
  // body: 4-byte meta length + meta JSON + PDF bytes (a JSON header would be too small)
  const body = await readBody(request, MAX_PDF + 1024 * 1024);
  if (!body || body.length < 8) return fail(413, 'The PDF is too large (25 MB at most).');
  const metaLen = new DataView(body.buffer, body.byteOffset, 4).getUint32(0);
  if (metaLen <= 0 || metaLen > 1024 * 1024 || metaLen + 4 >= body.length) return fail(400, 'Bad request.');
  let meta; try { meta = JSON.parse(new TextDecoder().decode(body.subarray(4, 4 + metaLen))); } catch { return fail(400, 'Bad request.'); }
  const pdf = body.subarray(4 + metaLen);
  if (pdf.length > MAX_PDF) return fail(413, 'The PDF is too large (25 MB at most).');
  if (!isPdf(pdf)) return fail(400, 'That is not a PDF.');
  const title = String(meta.title || '').trim().slice(0, 150) || 'Document';
  const message = String(meta.message || '').trim().slice(0, 2000);
  const notify = String(meta.notifyEmail || '').trim().toLowerCase();   // never fall back to the account's placeholder address
  const sp = cleanPeople(meta.signers, MAX_SIGNERS, 'signer');
  if (sp.error) return fail(400, sp.error);
  const cp = cleanPeople(meta.copies || [], MAX_COPIES, 'copy recipient');
  if (cp.error) return fail(400, cp.error);
  const bad = cleanSignerChecks(sp.people);
  if (bad) return fail(400, bad);
  if (!sp.people.length) return fail(400, `Add between 1 and ${MAX_SIGNERS} signers.`);
  if (sp.people.some((p) => p.emailCode) && !(await emailReady(env))) return fail(400, 'Emailed one-time codes need email to be set up first (Sign, E-signature settings).');
  const st = cleanSettings(meta);
  if (st.error) return fail(400, st.error);
  const cf = cleanFields(meta.fields, sp.people.length);
  if (cf.error) return fail(400, cf.error);
  for (let i = 0; i < sp.people.length; i++) if (!cf.fields.some((f) => f.signer === i)) return fail(400, `${sp.people[i].name} has no boxes to fill in. Add at least one, or remove them.`);
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM esign_requests WHERE owner_id = ? AND created_at > ? AND status != 'draft'").bind(me.id, Date.now() - 3600000).first();
  if ((recent?.n || 0) >= 30) return fail(429, 'Too many requests in the last hour. Try again later.');

  const id = rand(10), now = Date.now();
  const docHash = await sha256Hex(pdf);
  await env.FILES.put(pdfKey(id), pdf, { httpMetadata: { contentType: 'application/pdf' } });
  const thumb = jpegUrlBytes(meta.thumb);
  if (thumb) await env.FILES.put(`esign/${id}/thumb.jpg`, thumb, { httpMetadata: { contentType: 'image/jpeg' } });
  const ownerName = String(meta.fromName || me.username || '').trim().slice(0, 100);
  await storeRequest(env, {
    id, ownerId: me.id, ownerName, notify: realEmail(notify) ? notify : '', title, message, fileName: String(meta.fileName || 'document.pdf').slice(0, 150),
    fields: cf.fields, status: 'sent', docHash, now, expiresAt: now + st.deadlineDays * DAY, reminderDays: st.reminderDays, ordered: st.ordered,
    hasThumb: !!thumb, signers: sp.people, copies: cp.people,
  });
  await logEvent(env, id, `${ownerName} (${me.username})`, `Sent "${title}" for signature to ${sp.people.map((x) => `${x.name} <${x.email}>`).join(', ')}`, ipOf(request),
    `${st.ordered ? 'In order' : 'All at once'}; deadline ${st.deadlineDays} days; reminders ${st.reminderDays ? 'every ' + st.reminderDays + ' days' : 'off'}`);
  // a draft that this request was made from is no longer needed
  if (/^[a-f0-9]{20}$/.test(String(meta.draftId || ''))) {
    const d = await env.DB.prepare("SELECT id FROM esign_requests WHERE id = ? AND owner_id = ? AND status = 'draft'").bind(meta.draftId, me.id).first();
    if (d) { await deleteRequestFiles(env, d.id); await env.DB.batch(['esign_events', 'esign_signers', 'esign_copies'].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE request_id = ?`).bind(d.id)).concat(env.DB.prepare('DELETE FROM esign_requests WHERE id = ?').bind(d.id))); }
  }
  const full = await loadRequest(env, id);
  await inviteSigners(env, origin, full.rq, full.signers.filter((s) => s.status === 'sent'));
  const out = await loadRequest(env, id);
  return json(ownerView(origin, out.rq, out.signers, { copies: out.copies }));
}

// ---------- templates ----------
const tplView = (t) => ({ id: t.id, name: t.name, title: t.title || '', message: t.message || '', fileName: t.file_name, roles: JSON.parse(t.roles), fields: JSON.parse(t.fields), ordered: !!t.ordered,
  deadlineDays: t.deadline_days || DEADLINE_DEFAULT, reminderDays: t.reminder_days || 0, hasThumb: !!t.has_thumb, createdAt: t.created_at });

async function saveTemplate(request, env, me, rq, signers) {
  let b = {}; try { b = await request.json(); } catch { /* defaults */ }
  const name = String(b.name || rq.title || 'Template').trim().slice(0, 100);
  const roles = signers.map((s, i) => ({ name: String((Array.isArray(b.roles) ? b.roles[i] : '') || `Signer ${i + 1}`).trim().slice(0, 60) || `Signer ${i + 1}` }));
  const have = await env.DB.prepare('SELECT COUNT(*) AS n FROM esign_templates WHERE owner_id = ?').bind(me.id).first();
  if ((have?.n || 0) >= 100) return fail(400, 'You have 100 templates already. Delete some first.');
  const obj = await env.FILES.get(pdfKey(rq.id));
  if (!obj) return fail(404, 'The document is missing.');
  const id = rand(10);
  await env.FILES.put(`esign/tpl/${id}.pdf`, await obj.arrayBuffer(), { httpMetadata: { contentType: 'application/pdf' } });
  let hasThumb = 0;
  if (rq.has_thumb) { const t = await env.FILES.get(`esign/${rq.id}/thumb.jpg`); if (t) { await env.FILES.put(`esign/tpl/${id}.jpg`, await t.arrayBuffer(), { httpMetadata: { contentType: 'image/jpeg' } }); hasThumb = 1; } }
  const days = rq.expires_at ? Math.min(90, Math.max(3, Math.round((rq.expires_at - rq.created_at) / DAY))) : DEADLINE_DEFAULT;
  await env.DB.prepare('INSERT INTO esign_templates (id, owner_id, name, title, message, file_name, roles, fields, ordered, deadline_days, reminder_days, has_thumb, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, me.id, name, rq.title, rq.message || '', rq.file_name, JSON.stringify(roles), rq.fields, rq.ordered ? 1 : 0, days, rq.reminder_days || 0, hasThumb, Date.now()).run();
  return json(tplView(await env.DB.prepare('SELECT * FROM esign_templates WHERE id = ?').bind(id).first()));
}

export async function handleTemplates(request, env, me, origin, route) {
  const method = request.method;
  if (route === 'esign/templates' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM esign_templates WHERE owner_id = ? ORDER BY created_at DESC').bind(me.id).all();
    return json({ templates: (results || []).map(tplView) });
  }
  const m = route.match(/^esign\/templates\/([a-f0-9]{20})(?:\/(use|thumb|pdf))?$/);
  if (!m) return fail(404, 'Not found.');
  const t = await env.DB.prepare('SELECT * FROM esign_templates WHERE id = ? AND owner_id = ?').bind(m[1], me.id).first();
  if (!t) return fail(404, 'Not found.');
  const sub = m[2] || '';
  if (sub === '' && method === 'DELETE') {
    await env.FILES.delete([`esign/tpl/${t.id}.pdf`, `esign/tpl/${t.id}.jpg`]).catch(() => null);
    await env.DB.prepare('DELETE FROM esign_templates WHERE id = ?').bind(t.id).run();
    return json({ ok: true });
  }
  if (sub === '' && method === 'GET') return json(tplView(t));
  if (sub === 'pdf' && method === 'GET') { const o = await env.FILES.get(`esign/tpl/${t.id}.pdf`); return o ? new Response(o.body, { headers: { 'content-type': 'application/pdf', 'cache-control': 'no-store' } }) : fail(404, 'Missing.'); }
  if (sub === 'thumb' && method === 'GET') { const o = t.has_thumb ? await env.FILES.get(`esign/tpl/${t.id}.jpg`) : null; return o ? new Response(o.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' } }) : fail(404, 'No picture yet.'); }
  if (sub === 'thumb' && (method === 'PUT' || method === 'POST')) {
    let tb = {}; try { tb = await request.json(); } catch { /* none */ }
    const bytes = jpegUrlBytes(tb.thumb);
    if (!bytes) return fail(400, 'That is not a small JPEG picture.');
    await env.FILES.put(`esign/tpl/${t.id}.jpg`, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
    await env.DB.prepare('UPDATE esign_templates SET has_thumb = 1 WHERE id = ?').bind(t.id).run();
    return json({ ok: true });
  }
  if (sub === 'use' && method === 'POST') {
    // "Use template": the sender gives the people for each role; a draft is made, ready to open and send
    let b = {}; try { b = await request.json(); } catch { return fail(400, 'Bad request.'); }
    const roles = JSON.parse(t.roles);
    const people = Array.isArray(b.people) ? b.people.slice(0, roles.length) : [];
    if (people.length !== roles.length) return fail(400, `Give a name and email for each of the ${roles.length} role(s).`);
    const sp = cleanPeople(people, MAX_SIGNERS, 'signer');
    if (sp.error) return fail(400, sp.error);
    const cp = cleanPeople(b.copies || [], MAX_COPIES, 'copy recipient');
    if (cp.error) return fail(400, cp.error);
    const obj = await env.FILES.get(`esign/tpl/${t.id}.pdf`);
    if (!obj) return fail(404, 'The template document is missing.');
    const pdf = new Uint8Array(await obj.arrayBuffer());
    const id = rand(10);
    await env.FILES.put(pdfKey(id), pdf, { httpMetadata: { contentType: 'application/pdf' } });
    let hasThumb = false;
    if (t.has_thumb) { const th = await env.FILES.get(`esign/tpl/${t.id}.jpg`); if (th) { await env.FILES.put(`esign/${id}/thumb.jpg`, await th.arrayBuffer(), { httpMetadata: { contentType: 'image/jpeg' } }); hasThumb = true; } }
    const prof = await env.DB.prepare('SELECT from_name, notify_email FROM esign_profile WHERE owner_id = ?').bind(me.id).first();
    await storeRequest(env, {
      id, ownerId: me.id, ownerName: prof?.from_name || me.username, notify: realEmail(prof?.notify_email || '') ? prof.notify_email : '',
      title: String(b.title || t.title || t.name).trim().slice(0, 150), message: String(b.message ?? t.message ?? '').slice(0, 2000), fileName: t.file_name,
      fields: JSON.parse(t.fields), status: 'draft', docHash: await sha256Hex(pdf), ordered: !!t.ordered, reminderDays: t.reminder_days || 0,
      expiresAt: null, templateId: t.id, hasThumb, signers: sp.people, copies: cp.people,
    });
    await env.DB.prepare('UPDATE esign_requests SET expires_at = NULL WHERE id = ?').bind(id).run();
    await logEvent(env, id, me.username, `Started a draft from the template "${t.name}"`, ipOf(request));
    const full = await loadRequest(env, id);
    return json({ ...ownerView(origin, full.rq, full.signers, { copies: full.copies }), deadlineDays: t.deadline_days || DEADLINE_DEFAULT });
  }
  return fail(405, 'Not allowed.');
}
