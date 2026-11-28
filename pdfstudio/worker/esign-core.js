// "Send for signature" - the pure rules (no database, no network), so they can be tested on their own.
// Signing order, field checks, deadlines, reminders, and the tamper-evident (hash-chained) history.

const enc = new TextEncoder();
export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const rand = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
export const sha256Hex = async (data) => hex(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? enc.encode(data) : data));
export const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
// the account's placeholder address (name@ledger.invalid) is not a real mailbox: never use it
export const realEmail = (e) => EMAIL_RE.test(e) && !/\.invalid$/i.test(e) && !/@[^@]*\.(invalid|test|example|localhost)$/i.test(e);
export const DAY = 86400000;

export const KINDS = new Set(['signature', 'initials', 'date', 'text', 'number', 'checkbox', 'dropdown', 'radio']);
export const CHOICE_KINDS = new Set(['dropdown', 'radio']);
export const MAX_SIGNERS = 10;
export const MAX_COPIES = 10;
export const MAX_FIELDS = 200;
export const MAX_OPTIONS = 20;
export const MAX_IMG = 1536 * 1024; // one signature picture (data URL length)
export const DEADLINE_MIN = 3, DEADLINE_MAX = 90, DEADLINE_DEFAULT = 30;
export const REMINDER_CHOICES = [0, 1, 2, 3, 7];   // days between automatic reminders, 0 = off
export const REMINDER_DEFAULT = 3;
export const MANUAL_REMIND_GAP = 5 * 60 * 1000;    // "Remind now" can be pressed again after 5 minutes
export const PNG_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

// ---------- statuses ----------
// Request: draft | sent | completed | declined | voided | expired      (old rows say 'canceled' = voided)
// Signer:  waiting (not their turn yet) | sent | viewed | signed | declined
export function effectiveStatus(rq, now = Date.now()) {
  const s = rq.status === 'canceled' ? 'voided' : rq.status;
  if (s === 'sent' && rq.expires_at && rq.expires_at <= now) return 'expired';
  return s;
}
export const isOpen = (rq, now = Date.now()) => effectiveStatus(rq, now) === 'sent';

// ---------- people ----------
export function cleanPeople(list, max, label) {
  if (!Array.isArray(list)) return { error: `Add at least one ${label}.` };
  if (list.length > max) return { error: `You can add up to ${max} ${label}s.` };
  const out = [];
  const seen = new Set();
  for (const x of list) {
    const name = String(x?.name || '').trim().slice(0, 100);
    const email = String(x?.email || '').trim().toLowerCase().slice(0, 200);
    if (!name || !realEmail(email)) return { error: `Check the name and email for every ${label}${email ? ` (${email})` : ''}.` };
    if (label === 'signer' && seen.has(email)) return { error: `${email} is listed twice. Each signer needs their own email address.` };
    seen.add(email);
    out.push({ name, email, accessCode: String(x?.accessCode || '').trim().slice(0, 40), emailCode: x?.emailCode === true });
  }
  return { people: out };
}

// ---------- fields ----------
const n2 = (v) => Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : NaN;
// Returns { fields } or { error }. `nSigners` = how many signers the boxes may belong to.
export function cleanFields(list, nSigners) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_FIELDS) return { error: 'Place at least one box on the document for the signers.' };
  const out = [];
  const ids = new Set();
  for (const f of list) {
    const o = {
      id: String(f.id || rand(6)).slice(0, 32), page: Math.trunc(Number(f.page)), signer: Math.trunc(Number(f.signer)), kind: String(f.kind),
      x: n2(f.x), y: n2(f.y), w: n2(f.w), h: n2(f.h), label: String(f.label || '').slice(0, 60),
      required: f.required === false ? false : true,
    };
    if (!KINDS.has(o.kind) || !(o.page >= 0) || !(o.signer >= 0 && o.signer < nSigners) || [o.x, o.y, o.w, o.h].some((v) => !Number.isFinite(v)) || o.w <= 2 || o.h <= 2) return { error: 'One of the boxes is not valid. Remove it and place it again.' };
    if (ids.has(o.id)) o.id = rand(6);
    ids.add(o.id);
    if (CHOICE_KINDS.has(o.kind)) {
      const opts = Array.isArray(f.options) ? f.options.map((x) => String(x).trim().slice(0, 60)).filter(Boolean) : [];
      const uniq = [...new Set(opts)];
      if (uniq.length < 2 || uniq.length > MAX_OPTIONS) return { error: `A ${o.kind === 'radio' ? 'radio group' : 'dropdown'} needs between 2 and ${MAX_OPTIONS} choices.` };
      o.options = uniq;
    }
    if (o.kind === 'date') o.required = true;
    out.push(o);
  }
  return { fields: out };
}

const fname = (f) => f.label || ({ signature: 'signature', initials: 'initials', date: 'date', text: 'text', number: 'number', checkbox: 'checkbox', dropdown: 'dropdown', radio: 'choice' }[f.kind] || 'box');

// Checks what a signer sent for THEIR boxes. Returns { clean } or { error } (error text is shown to the signer).
export function validateSubmission(mine, vals, now = Date.now()) {
  const clean = {};
  vals = vals && typeof vals === 'object' ? vals : {};
  for (const f of mine) {
    const v = vals[f.id];
    const required = f.required !== false;
    switch (f.kind) {
      case 'signature': case 'initials': {
        if (typeof v === 'string' && v) {
          if (!PNG_URL.test(v) || v.length > MAX_IMG) return { error: `The ${f.kind === 'initials' ? 'initials' : 'signature'} picture is not valid. Please draw it again.` };
          clean[f.id] = v;
        } else if (required) return { error: `Please fill in every ${f.kind === 'initials' ? 'initials' : 'signature'} box.` };
        break;
      }
      case 'date': clean[f.id] = new Date(now).toISOString(); break;   // the server's date, not the signer's computer
      case 'text': {
        const t = typeof v === 'string' ? v.trim().slice(0, 300) : '';
        if (t) clean[f.id] = t; else if (required) return { error: `Please fill in "${fname(f)}".` };
        break;
      }
      case 'number': {
        const t = (typeof v === 'number' ? String(v) : typeof v === 'string' ? v : '').trim().replace(/[,\s]/g, '');
        if (!t) { if (required) return { error: `Please fill in "${fname(f)}".` }; break; }
        if (!/^-?\d{1,15}(\.\d{1,6})?$/.test(t)) return { error: `"${fname(f)}" must be a number, for example 1250.50.` };
        clean[f.id] = t;
        break;
      }
      case 'checkbox': {
        const on = v === true || v === 'true';
        if (on) clean[f.id] = 'true'; else if (required) return { error: `Please tick "${fname(f)}" to continue.` }; else clean[f.id] = 'false';
        break;
      }
      case 'dropdown': case 'radio': {
        const s = typeof v === 'string' ? v : '';
        if (s) { if (!(f.options || []).includes(s)) return { error: `Please choose one of the listed choices for "${fname(f)}".` }; clean[f.id] = s; }
        else if (required) return { error: `Please choose an option for "${fname(f)}".` };
        break;
      }
      default: return { error: 'Unknown box type.' };
    }
  }
  return { clean };
}

// ---------- signing order ----------
// signers: [{ idx, status }]. In order mode a signer may sign only when every earlier signer has signed.
export function isTurn(signers, s, ordered) {
  if (!ordered) return true;
  return signers.every((x) => x.idx >= s.idx || x.status === 'signed');
}
// Who is waiting for an invitation that may now be sent (their turn has come)
export function nextToInvite(signers, ordered) {
  return signers.filter((s) => s.status === 'waiting' && isTurn(signers, s, ordered));
}
// People the request is waiting on right now (invited, not signed, not declined)
export function waitingOn(signers) {
  return signers.filter((s) => s.status === 'sent' || s.status === 'viewed');
}
export function initialSignerStatus(idx, ordered) { return ordered && idx > 0 ? 'waiting' : 'sent'; }

// ---------- deadline + reminders ----------
export function parseDeadlineDays(v) {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && n >= DEADLINE_MIN && n <= DEADLINE_MAX ? n : null;
}
export function parseReminderDays(v) {
  const n = Math.trunc(Number(v));
  return REMINDER_CHOICES.includes(n) ? n : null;
}
// Is an automatic reminder due for this invited signer? (the daily job allows a 2 hour slack)
export function reminderDue(rq, s, now = Date.now()) {
  const every = Number(rq.reminder_days || 0);
  if (!every || !isOpen(rq, now)) return false;
  if (s.status !== 'sent' && s.status !== 'viewed') return false;
  const last = Math.max(Number(s.emailed_at || 0), Number(s.reminded_at || 0), Number(s.invited_at || 0));
  if (!last) return false;
  return now - last >= every * DAY - 2 * 3600000;
}
export function manualRemindOk(s, now = Date.now()) {
  return now - Math.max(Number(s.emailed_at || 0), Number(s.reminded_at || 0)) >= MANUAL_REMIND_GAP;
}

// ---------- identity checks ----------
export function idMethod(s) {
  const code = !!s.access_code_hash, otp = !!s.email_code;
  if (code && otp) return 'Access code + emailed one-time code';
  if (code) return 'Access code from the sender';
  if (otp) return 'Emailed one-time code';
  return 'Email link only';
}
export async function hashAccessCode(code, salt) { return sha256Hex(`pdfstudio-access|${salt}|${String(code).trim()}`); }
export async function hashOtp(code, salt) { return sha256Hex(`pdfstudio-otp|${salt}|${String(code).trim()}`); }
export function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export function makeOtp() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, '0');
}

// ---------- hash-chained history ----------
// Every history entry stores the hash of the one before it, so changing, removing or re-ordering an entry shows.
export const GENESIS = '0'.repeat(64);
export async function eventHash(prev, e) {
  return sha256Hex(JSON.stringify([prev, e.seq, e.at, e.who || '', e.what || '', e.ip || '', e.detail || '']));
}
// events: rows of { seq, at, who, what, ip, detail, prev_hash, hash }, any order. Rows without a hash are old (pre-chain) entries and are skipped.
// head = what the request says the last hash is (if given, a removed last entry is noticed too).
export async function verifyChain(events, head) {
  const list = events.filter((e) => e.hash).sort((a, b) => a.seq - b.seq);
  let prev = GENESIS, expect = 1;
  for (const e of list) {
    if (e.seq !== expect) return { ok: false, count: list.length, brokenAt: e.seq, why: 'An entry is missing.' };
    if (e.prev_hash !== prev) return { ok: false, count: list.length, brokenAt: e.seq, why: 'An entry was changed or moved.' };
    if ((await eventHash(prev, e)) !== e.hash) return { ok: false, count: list.length, brokenAt: e.seq, why: 'An entry was changed.' };
    prev = e.hash; expect = e.seq + 1;
  }
  if (head && head !== prev) return { ok: false, count: list.length, brokenAt: list.length ? list[list.length - 1].seq + 1 : 1, why: 'The newest entry is missing.' };
  return { ok: true, count: list.length, head: prev };
}
