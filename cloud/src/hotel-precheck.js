// Hotel Desk: online pre-check-in. Each reservation has a secret link (res.pcToken). The guest opens it on a phone, confirms their details,
// accepts the hotel policies, may add a photo of an ID and draws a signature for the registration card. The answers land on the reservation
// (res.pc says what was done) and the desk sees a "Pre-checked in" badge. Pictures live in their own table (pcfiles), never inside the reservation,
// and follow the hotel's privacy settings (Setup > Privacy and Data). No card number is ever asked for.
import * as nc from 'node:crypto';
import { typeInfoOf, addDays } from './hotel-ari.js';
import { ARRIVALS } from './hotel-book.js';

const now = () => Date.now();
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const validEmail = s => s.length <= 100 && /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/i.test(s);
const PC = c => (c.rules || {}).precheck || {};
export const ID_MAX = 800 * 1024, SIG_MAX = 150 * 1024;
export const ID_VIEW_ROLES = ['owner', 'manager', 'desk', 'night'];   // who may look at an ID photo kept by AI Check-in (never housekeeping)   // bytes after the picture is decoded

function limited(core, key, max, ms) { core._rl = core._rl || {}; const t = now(), a = (core._rl[key] = (core._rl[key] || []).filter(x => x > t - ms)); if (a.length >= max) return true; a.push(t); if (Object.keys(core._rl).length > 4000) core._rl = {}; return false; }

export const pcUrl = (core, r) => r.pcToken && core.hotelSlug ? (core.origin || 'https://trivedipos.com') + '/hotel/book/' + core.hotelSlug + '?pc=' + r.pcToken : '';
// Gives the reservation its secret link (24 random hex letters) if it has none. renew: make a new one (the old link stops working).
export function ensurePc(core, r, renew) { if (renew || !/^[a-f0-9]{24}$/.test(r.pcToken || '')) { r.pcToken = nc.randomBytes(12).toString('hex'); core.putRes(r); } return r.pcToken; }
const eligible = (c, r) => PC(c).on !== false && r.status === 'reserved' && c.bdate <= r.depart;
// The sentence put in confirmation and before-arrival e-mails ('' when pre-check-in is off or the stay can no longer use it).
export function pcLine(core, c, r) { if (!eligible(c, r) || !core.hotelSlug) return ''; ensurePc(core, r); return '\nSave time at the front desk: check in online before you arrive (about 2 minutes).\n' + pcUrl(core, r) + '\n'; }

const blocked = (core, key, max, ms) => { const t = now(); return ((core._rl || {})[key] || []).filter(x => x > t - ms).length >= max; };   // looks only, does not count
function findByToken(core, token) {
  if (!/^[a-f0-9]{24}$/.test(String(token || ''))) return null;
  for (const x of core.rows('SELECT data FROM res WHERE data LIKE ?', '%"pcToken":"' + token + '"%')) { const r = JSON.parse(x.data); if (r.pcToken === token) return r; } return null;
}
const stripEta = t => { const m = /^Arrival: ([^.]*)\.\s*/.exec(t || ''); return m && ARRIVALS.includes(m[1]) ? { eta: m[1], rest: (t || '').slice(m[0].length) } : { eta: '', rest: t || '' }; };

// Looks the link up and says why it cannot be used (one plain sentence each). Same answer for a wrong link and a link of another hotel.
function open(core, c, req, token) {
  const ip = req.ip || '';
  if (limited(core, 'pcview:' + ip, 60, 10 * 6e4)) throw err(429, 'Too many tries from your connection. Please wait a few minutes, or call the hotel.');
  if (blocked(core, 'pcbad:' + ip, 12, 15 * 6e4)) throw err(429, 'Too many tries from your connection. Please wait a few minutes, or call the hotel.');
  const r = findByToken(core, token);
  if (!r || PC(c).on === false) { if (limited(core, 'pcbad:' + ip, 12, 15 * 6e4)) throw err(429, 'Too many tries from your connection. Please wait a few minutes, or call the hotel.'); throw err(404, 'We could not find that check-in link. Please use the link in your e-mail, or call the hotel.'); }
  if (r.status === 'cancelled' || r.status === 'noshow') throw err(410, 'This reservation was cancelled, so online check-in is closed.');
  if (r.status === 'inhouse') throw err(410, 'You are already checked in. Enjoy your stay!');
  if (r.status === 'out' || c.bdate > r.depart) throw err(410, 'This check-in link has expired because the stay is over.');
  const od = PC(c).opensDays; if (od > 0 && r.arrive > addDays(c.bdate, od)) throw err(425, 'Online check-in opens ' + od + ' days before arrival (from ' + addDays(r.arrive, -od) + '). Please come back then.');
  return r;
}
export function pcView(core, c, req, token) {
  const r = open(core, c, req, token), P = PC(c), e = stripEta(r.requests), ti = typeInfoOf(c, r.type), pc = r.pc || {};
  return { conf: r.conf, arrive: r.arrive, depart: r.depart, nights: Math.max(1, Math.round((Date.parse(r.depart) - Date.parse(r.arrive)) / 864e5)), typeName: (c.types.find(t => t.code === r.type) || {}).name || r.type, first: r.first || '', last: r.last || '', phone: r.phone || '', email: r.email || '',
    addr1: r.addr1 || '', city: r.city || '', state: r.state || '', zip: r.zip || '', country: r.country || '', adults: r.adults || 1, children: r.children || 0, maxOcc: ti.maxOcc || 0, eta: pc.eta || e.eta, vehicle: r.vehicle || '', requests: e.rest,
    askId: P.idPhoto || 'off', askSig: P.askSignature !== false, askVehicle: P.askVehicle !== false, askAddress: P.askAddress !== false, welcome: P.welcome || '', arrivals: ARRIVALS, policies: core.policyText(c), idKeep: (c.rules.privacy || {}).idKeep || 'keep',
    done: pc.at ? { at: pc.at, id: !!pc.idPhoto, sig: !!pc.sig } : null };
}

export function picture(dataUrl, max, what) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || '')); if (!m) throw err(400, 'The ' + what + ' must be a JPEG, PNG or WebP picture.');
  const buf = Buffer.from(m[2], 'base64'); if (buf.length > max) throw err(413, 'The ' + what + ' is too big (the limit is ' + Math.round(max / 1024) + ' KB). Try again with a smaller picture.');
  const ok = (m[1] === 'image/jpeg' && buf[0] === 0xff && buf[1] === 0xd8) || (m[1] === 'image/png' && buf.slice(1, 4).toString() === 'PNG') || (m[1] === 'image/webp' && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP');
  if (!ok) throw err(400, 'That ' + what + ' is not a real picture.'); return { mime: m[1], data: m[2], bytes: buf.length };
}
export const pcFile = (core, id, kind) => core.one('SELECT mime, data, at FROM pcfiles WHERE res=? AND kind=?', id, kind);
export function putFile(core, id, kind, p) { core.sql.exec('INSERT OR REPLACE INTO pcfiles(res,kind,mime,data,at) VALUES(?,?,?,?,?)', id, kind, p.mime, p.data, now()); }

export function pcSave(core, c, req, b) {
  const r = open(core, c, req, b.token), P = PC(c), ip = req.ip || '';
  if (limited(core, 'pcsave:' + ip, 15, 15 * 6e4) || limited(core, 'pcsave:' + r.id, 25, 60 * 6e4)) throw err(429, 'Too many tries. Please wait a few minutes, or call the hotel.');
  if (b.website) return { status: 200, json: { ok: true } };   // a hidden box only robots fill in
  const g = b.guest || {}, d = { first: clip(g.first, 60), last: clip(g.last, 60), phone: clip(g.phone, 30), email: clip(g.email, 100).toLowerCase(), addr1: clip(g.addr1, 100), city: clip(g.city, 60), state: clip(g.state, 30), zip: clip(g.zip, 15), country: clip(g.country, 40) };
  if (!d.first) throw err(400, 'Type your first name.'); if (!d.last) throw err(400, 'Type your last name.');
  if (d.phone.replace(/\D/g, '').length < 7) throw err(400, 'Type a phone number the hotel can reach you on.'); if (!validEmail(d.email)) throw err(400, 'Type a valid e-mail address.');
  const eta = ARRIVALS.includes(b.arrivalTime) ? b.arrivalTime : '', vehicle = clip(b.vehicle, 40), requests = clip(b.requests, 250);
  const adults = Math.round(Number(b.adults)), children = Math.round(Number(b.children) || 0); if (!(adults >= 1 && adults <= 20) || !(children >= 0 && children <= 10)) throw err(400, 'Check the number of guests.');
  const ti = typeInfoOf(c, r.type), rx = (c.rules.roomx || {})[r.type] || {}; if (ti.maxOcc && adults + children > ti.maxOcc) throw err(400, 'This room sleeps ' + ti.maxOcc + (ti.maxOcc === 1 ? ' guest' : ' guests') + '. Please call the hotel if you need more.');
  if (rx.maxAdults && adults > rx.maxAdults) throw err(400, 'This room takes at most ' + rx.maxAdults + ' adults. Please call the hotel.'); if (rx.maxChildren && children > rx.maxChildren) throw err(400, 'This room takes at most ' + rx.maxChildren + ' children. Please call the hotel.');
  if (!b.agree) throw err(400, 'Please tick the box to accept the hotel policies.');
  const had = pcFile(core, r.id, 'id'), hadSig = pcFile(core, r.id, 'sig'); let idp = null, sig = null;
  if (P.idPhoto !== 'off' && b.idPhoto) idp = picture(b.idPhoto, ID_MAX, 'ID photo'); else if (P.idPhoto === 'required' && !had) throw err(400, 'Please add a photo of your ID.');
  if (P.askSignature !== false) { if (b.signature) { sig = picture(b.signature, SIG_MAX, 'signature'); if (sig.mime !== 'image/png' || sig.bytes < 400) throw err(400, 'Please sign in the box.'); } else if (!hadSig) throw err(400, 'Please sign in the box.'); }
  const before = { first: r.first, last: r.last, phone: r.phone, email: r.email };
  Object.assign(r, { first: d.first, last: d.last, phone: d.phone, email: d.email });
  if (P.askAddress !== false) Object.assign(r, { addr1: d.addr1, city: d.city, state: d.state, zip: d.zip, country: d.country });
  if (P.askVehicle !== false) r.vehicle = vehicle; const oldGuests = r.adults + '+' + (r.children || 0); r.adults = adults; r.children = children;
  r.requests = clip((eta ? 'Arrival: ' + eta + '. ' : '') + requests, 300); r.policyAccepted = { at: now() };
  const old = r.pc || {}; r.pc = { at: now(), first: old.first || now(), n: (old.n || 0) + 1, eta, adults, children, policyAt: now(), idPhoto: !!(idp || (had && P.idPhoto !== 'off')), idAt: idp ? now() : (old.idAt || 0), sig: !!(sig || hadSig), sigAt: sig ? now() : (old.sigAt || 0) };
  if (idp) putFile(core, r.id, 'id', idp); if (sig) { putFile(core, r.id, 'sig', sig); r.signed = true; }
  const changed = []; if (before.first !== r.first || before.last !== r.last) changed.push('name'); if (before.phone !== r.phone) changed.push('phone'); if (before.email !== r.email) changed.push('e-mail'); if (oldGuests !== adults + '+' + children) changed.push('guest count');
  r.history.push({ at: now(), by: 'Guest (online)', what: 'Guest completed online pre-check-in' + (idp ? ', ID photo added' : '') + (sig ? ', signed the registration card' : '') + (changed.length ? '. Changed: ' + changed.join(', ') : '') });
  r.history = r.history.slice(-60); core.putRes(r); core.log('Website', 'pre-check-in ' + r.conf);
  const mails = r.email ? [{ to: r.email, subject: 'You are pre-checked in · ' + c.name, fromName: c.name, text: 'Dear ' + r.first + ' ' + r.last + ',\n\nThank you. Your details for ' + c.name + ' (confirmation ' + r.conf + ', arriving ' + r.arrive + ') are with us. When you arrive, the front desk will have your registration ready.\n\nYou can open the same link again to change something until you arrive.\n' + (c.phone ? '\n' + c.name + '\n' + c.phone + '\n' : '') }] : [];
  return { status: 200, json: { ok: true, conf: r.conf, arrive: r.arrive, id: !!r.pc.idPhoto, sig: !!r.pc.sig }, mails };
}

/* ---------- the desk side ---------- */
// op pcSend: { id, to?, copy?, renew? }. copy: only give the link. renew: make a new link (the old one stops working). Otherwise writes the e-mail.
export function pcOp(core, name, a, me, c) {
  const ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } });
  if (name === 'pcSend') {
    const r = core.getRes(a.id); if (PC(c).on === false) throw err(400, 'Online pre-check-in is turned off (Setup > Online Pre-Check-In).');
    if (r.status !== 'reserved') throw err(400, 'Online check-in is only for reservations that have not checked in yet.'); if (c.bdate > r.depart) throw err(400, 'The stay is over, so a pre-check-in link would not work.');
    ensurePc(core, r, !!a.renew); const url = pcUrl(core, r); if (!url) throw err(500, 'The hotel\'s web address is not known yet. Open the hotel from its own sign-in page and try again.');
    if (a.renew) { r.history.push({ at: now(), by: me.username, what: 'Made a new pre-check-in link (the old one no longer works)' }); core.putRes(r); }
    if (a.copy) return ok({ url });
    const to = clip(a.to || r.email, 100).toLowerCase(); if (!validEmail(to)) throw err(400, 'Type the guest\'s e-mail address in the reservation first.');
    r.history.push({ at: now(), by: me.username, what: 'Sent the pre-check-in link to ' + to }); r.history = r.history.slice(-60); core.putRes(r);
    return { status: 200, json: { ok: true, to, url }, mail: { to, subject: 'Check in online · ' + c.name + ' · ' + r.conf, fromName: c.name, text: 'Dear ' + (r.first ? r.first + ' ' : '') + r.last + ',\n\nWe look forward to welcoming you at ' + c.name + ' on ' + r.arrive + '. To make check-in quick, please confirm your details online before you arrive. It takes about 2 minutes on your phone.\n\n' + url + '\n\nThis link is private to your reservation (' + r.conf + ') and stops working after your stay.\n' + (c.phone ? '\n' + c.name + '\n' + c.phone + '\n' : '') } };
  }
  if (name === 'idPhotoSave') {   // the desk adds (or replaces) the ID photo of any reservation: same storage, viewing, log, retention and backup as the AI Check-in photo (kind 'aiid')
    if (!(me.master || ID_VIEW_ROLES.includes(me.role))) throw err(403, 'Only the front desk, night auditor, manager or owner can add an ID photo.');
    const r = core.getRes(a.id), p = picture(a.image, ID_MAX, 'ID photo'); if (p.mime !== 'image/jpeg') throw err(400, 'The ID photo must be a JPEG picture.');
    if (r.erased) throw err(400, 'The guest details of this stay were erased, so no ID photo can be added.'); if (r.status === 'cancelled' || r.status === 'noshow') throw err(400, 'A cancelled stay cannot keep an ID photo.');
    const had = !!pcFile(core, r.id, 'aiid'); putFile(core, r.id, 'aiid', p); r.aiId = true;
    r.history.push({ at: now(), by: me.username, what: 'ID photo ' + (had ? 'replaced' : 'added') + ' by ' + me.username }); r.history = r.history.slice(-60); core.log(me.username, 'ID photo ' + (had ? 'replaced' : 'added') + ' on ' + r.conf); core.putRes(r); return ok({ id: r.id });
  }
  if (name === 'idPrinted') {   // the desk printed the ID photo (owner, Dec 4): written down like a look, never by housekeeping
    if (!(me.master || ID_VIEW_ROLES.includes(me.role))) throw err(403, 'Only the front desk, night auditor, manager or owner can print an ID photo.');
    const r = core.getRes(a.id); if (!pcFile(core, r.id, 'aiid')) throw err(404, 'There is no ID photo on this reservation.');
    r.history.push({ at: now(), by: me.username, what: 'Printed the ID photo' }); r.history = r.history.slice(-60); core.putRes(r); core.log(me.username, 'printed the ID photo of ' + r.conf); return ok();
  }
  if (name === 'pcClear') {   // the desk removes a stored picture (for example after checking the ID)
    const r = core.getRes(a.id), kind = a.kind === 'sig' ? 'sig' : a.kind === 'aiid' ? 'aiid' : 'id'; if (kind === 'aiid' && !(me.master || ['owner', 'manager'].includes(me.role))) throw err(403, 'Only the manager or owner can remove an ID photo.'); if (!pcFile(core, r.id, kind)) throw err(404, 'There is no ' + (kind === 'sig' ? 'signature' : 'ID photo') + ' on this reservation.');
    core.sql.exec('DELETE FROM pcfiles WHERE res=? AND kind=?', r.id, kind); if (kind === 'aiid') r.aiId = false; else r.pc = { ...(r.pc || {}), [kind === 'id' ? 'idPhoto' : 'sig']: false }; if (kind === 'sig') r.signed = false;
    r.history.push({ at: now(), by: me.username, what: (kind === 'sig' ? 'Online signature' : 'ID photo') + ' removed' }); core.log(me.username, 'removed ' + (kind === 'sig' ? 'signature' : 'ID photo') + ' of ' + r.conf); core.putRes(r); return ok();
  }
  return null;
}
// GET /pcfile?id=&kind=id|sig  (signed-in desk): the picture as a data URL. Looking at an ID photo is written on the reservation.
export function pcFileGet(core, q, me, c) {
  const r = core.getRes(q.id), kind = q.kind === 'sig' ? 'sig' : q.kind === 'aiid' ? 'aiid' : 'id', hk = ['hk', 'hks'].includes(me.role);
  if (hk) {   // housekeeping may LOOK at the ID photo of a guest who is in the house now, only when the hotel turned it on (Setup > Privacy and Data)
    if (kind !== 'aiid' || !(((c || {}).rules || {}).privacy || {}).hkSeeId) throw err(403, 'Housekeeping cannot look at ID photos.');
    if (r.status !== 'inhouse') throw err(403, 'Housekeeping can only look at the ID photo of a guest who is in the house now.');
  } else if (kind !== 'sig' && !(me.master || ID_VIEW_ROLES.includes(me.role))) throw err(403, 'Only the front desk, night auditor, manager or owner can look at an ID photo.');
  const f = pcFile(core, r.id, kind); if (!f) throw err(404, 'There is no picture to show.');
  if (kind !== 'sig') { r.history.push({ at: now(), by: me.username, what: 'Looked at the ID photo' + (hk ? ' (housekeeping)' : kind === 'aiid' ? ' (AI Check-in)' : '') }); r.history = r.history.slice(-60); core.putRes(r); core.log(me.username, 'looked at the ID photo of ' + r.conf); }   // every look is written down: who, when
  return { status: 200, json: { dataUrl: 'data:' + f.mime + ';base64,' + f.data, at: f.at } };
}

/* ---------- privacy: pictures follow the hotel's ID rule ---------- */
// Called by the daily timer, and by check-out. id photos: removed for cancelled and no-show stays; after check-out when the hotel removes IDs at check-out,
// or after the number of days it chose; everything is removed for stays whose guest details were erased.
export function pcCleanup(core, c) {
  const P = (c.rules || {}).privacy || {}; let n = 0;
  for (const f of core.rows('SELECT res, kind FROM pcfiles')) {
    const x = core.one('SELECT data FROM res WHERE id=?', f.res), r = x ? JSON.parse(x.data) : null; let why = '';
    if (!r || r.erased) why = 'the guest details were erased'; else if (f.kind === 'aiid') {   // the ID photo kept by AI Check-in: its own rule (Setup > Privacy and Data), 0 days = keep
      if (r.status === 'cancelled' || r.status === 'noshow') why = 'the stay was cancelled'; else if (r.status === 'out' && P.aiIdDays > 0 && r.depart <= addDays(c.bdate, -P.aiIdDays)) why = 'the ID photo was kept ' + P.aiIdDays + ' days after check-out';
    } else if (f.kind === 'id') {
      if (r.status === 'cancelled' || r.status === 'noshow') why = 'the stay was cancelled'; else if (r.status === 'out' && P.idKeep === 'discard') why = 'the hotel removes IDs at check-out'; else if (r.status === 'out' && P.idKeep === 'days' && r.depart <= addDays(c.bdate, -(P.idDays || 30))) why = 'the ID was kept ' + P.idDays + ' days';
    }
    if (!why) continue;
    core.sql.exec('DELETE FROM pcfiles WHERE res=? AND kind=?', f.res, f.kind); n++;
    if (r) { if (f.kind === 'aiid') { r.aiId = false; r.aiReady = false; } else r.pc = { ...(r.pc || {}), [f.kind === 'id' ? 'idPhoto' : 'sig']: false }; r.history.push({ at: now(), by: 'timer', what: (f.kind === 'sig' ? 'Online signature' : 'ID photo') + ' removed (' + why + ')' }); r.history = r.history.slice(-60); core.putRes(r); }
  }
  return n;
}
