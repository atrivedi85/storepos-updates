// Hotel Desk: AI Check-in. The desk (often on a phone) takes a photo of the guest's ID and says or types what the guest wants ("king for a week").
// The owner's AI PC reads the picture and the sentence; THIS file checks every answer, picks a free room, prices it and builds a card for a person to confirm.
// The AI never saves anything: only a person pressing "Check in now" or "Save for the desk" does (op aiCheckIn).
//
// How the AI is reached: hotel.js gives run() a function aiFn(kind, body). It asks Ledger Desk's server (the only place the AI PC connects to)
// through an internal path that the internet cannot reach (see viaLedger and /api/pos/internal/hotel-ai in ledger.js). Two kinds:
//   'vision' -> the AI PC's existing "read the fields on this page" job (PdfStudio's extract). {image: base64 JPEG}  ->  { title, summary, fields:[{label,value}], review }
//   'text'   -> the AI PC's existing "ask" job. {question, context}  ->  { answer }
// No program change on the AI PC is needed. Nothing here ever stores or logs the picture except the ID photo kept on purpose (table pcfiles, kind 'aiid').
// The date of birth IS read (so the desk can check the guest's age); sex, height, weight, eyes, hair, donor, veteran, race, organ and plain "age" are dropped before anything else is done with the answer.
import { addDays, clip, now, err, dobOk } from './hotel-rules.js';
import { priceNights } from './hotel-rulesrun.js';
import { typeInfoOf, sellKey, placesOf, sellRank } from './hotel-ari.js';
import { picture, putFile, ID_MAX, ID_VIEW_ROLES } from './hotel-precheck.js';
import { runTask } from './hotel-sell.js';
import * as AS from './hotel-assist.js';
import * as CARD from './hotel-card.js';
import * as LR from './hotel-learn.js';
import * as GD from './hotel-guide.js';
import * as CU from './hotel-catchup.js';
import * as UF from './hotel-unifi.js';
import * as CX from './hotel-channex.js';
import * as PU from './hotel-push.js';
import * as RPLY from './hotel-reply.js';
import * as VOICE from './hotel-voice.js';
import * as SC from './hotel-setupchat.js';
import { visionHint, hintsFor } from './hotel-ai-hints.js';

export const OFF_TEXT = 'The AI PC is off. Check in the usual way.';
export const aiAllowed = me => !!(me && (me.master || ID_VIEW_ROLES.includes(me.role)));
const need = me => { if (!aiAllowed(me)) throw err(403, 'AI Check-in is for the front desk, the night auditor, a manager or the owner.'); };
const nightsBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const isDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z'));
export function limited(core, key, max, ms) { core._rl = core._rl || {}; const t = now(), a = (core._rl[key] = (core._rl[key] || []).filter(x => x > t - ms)); if (a.length >= max) return true; a.push(t); return false; }

/* ---------- reaching the AI PC (called from hotel.js with the Worker's env) ---------- */
export function viaLedger(env, hotelId) {
  return async (kind, body) => {
    let r;
    try { r = await env.LEDGER.get(env.LEDGER.idFromName('main')).fetch(new Request('https://ledger/api/pos/internal/hotel-ai', { method: 'POST', headers: { 'x-ld': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ hotel: hotelId, kind, body }) })); }
    catch (e) { const x = new Error(OFF_TEXT); x.off = true; throw x; }
    let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok) { const x = new Error(j.error || 'The AI could not be reached.'); x.code = r.status; x.off = !!j.off; x.update = !!j.update; throw x; }
    return j.result || {};
  };
}

/* ---------- step 1: the desk sent a photo and/or a sentence. Check them, then hotel.js asks the AI (task 'aiRead'). ---------- */
export function prepare(core, c, me, b) {
  need(me);
  if (limited(core, 'ai:read', 30, 60e3)) throw err(429, 'Too many AI requests this minute. Wait a moment and try again.');
  const text = clip(b.text, 300); let image = null;
  if (b.image) { const p = picture(b.image, ID_MAX, 'ID photo'); if (p.mime !== 'image/jpeg') throw err(400, 'The ID photo must be a JPEG picture.'); image = p.data; }
  if (!image && !text) throw err(400, 'Take a photo of the ID, or type what the guest wants.');
  core.log(me.username, 'AI Check-in: asked the AI PC to read ' + [image && 'an ID photo', text && 'an instruction'].filter(Boolean).join(' and '));   // who, when, what kind: never the picture
  return { status: 200, json: { ok: true }, task: { kind: 'aiRead', image, text, who: me.username } };
}
// hotel.js and the test site call this for every task: the AI one here, the others in hotel-sell.js.
export async function runAny(core, task, fetchFn, aiFn, chxDeps) {
  if (task.kind === 'channex') return CX.run(core, task, chxDeps);   // Channex (hotel-channex.js): sending, bookings, messages
  if (task.kind === 'aiRead') return run(core, task, aiFn);
  if (task.kind === 'cardSend') return CARD.runTask(core, task);
  if (task.kind === 'assistAsk') return AS.run(core, task, aiFn, failure);
  if (task.kind === 'setupChat') return SC.run(core, task, aiFn, fetchFn);   // "Set up my hotel by chat" (hotel-setupchat.js)
  if (task.kind === 'catchupRead') return CU.run(core, task, aiFn, failure);
  if (task.kind === 'helpPhoto') return GD.run(core, task, aiFn);   // Help from a picture (hotel-guide.js)
  if (task.kind === 'replySuggest') return RPLY.run(core, task, aiFn, failure);   // Guest Messages: Suggest reply (hotel-reply.js)
  if (task.kind === 'transcribe' || task.kind === 'voiceStatus') return VOICE.run(core, task, aiFn);   // voice to text on the AI PC (hotel-voice.js)
  if (task.kind === 'unifi') return UF.run(core, task, fetchFn);
  if (task.kind === 'push') return PU.run(core, task, fetchFn);   // Staff Chat notifications (hotel-push.js)
  return runTask(core, core.cfg(), task, fetchFn);
}

/* ---------- reading the ID ---------- */
const lab = s => String(s || '').toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim();
const DOB = /birth|\bdob\b|\bborn\b/;   // the one body-related field that is kept
const NEVER = /\bage\b|\bsex\b|gender|height|weight|\beyes?\b|\bhair\b|donor|veteran|race|organ/;   // dropped at once: body details and plain age are never kept
const tidy = v => { v = String(v || '').trim().replace(/\s+/g, ' '); return v && v === v.toUpperCase() && /[A-Z]/.test(v) ? v.toLowerCase().replace(/(^|[\s'’.-])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : v; };
const isoDate = v => {
  v = String(v || '').trim(); let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v) || null, y, mo, d;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; } else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(v))) { mo = +m[1]; d = +m[2]; y = +m[3]; if (y < 100) y += 2000; } else return '';
  const s = String(y).padStart(4, '0') + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0'); return isDate(s) && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? s : '';
};
const dobOf = v => { const d = isoDate(v); if (!d) return ''; const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2})$/.exec(String(v).trim()); let x = d; if (m && d > new Date().toISOString().slice(0, 10)) x = String(+d.slice(0, 4) - 100) + d.slice(4); return dobOk(x); }; // two-digit years: 2000s unless that is in the future
const US_ADDR = /^(.*?)[,\n]\s*([^,\n]+?)[,\n]?\s+([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)\s*$/;
const STATE_NAMES = { alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY' };
// "Kentucky" / "KY" / "Commonwealth of Kentucky Driver License" -> "KY" ('' when no state can be told)
export function stateCode(x) {
  const t = String(x || '').trim(); if (/^[A-Za-z]{2}$/.test(t) && Object.values(STATE_NAMES).includes(t.toUpperCase())) return t.toUpperCase();
  const l = ' ' + lab(t) + ' '; let best = '', n = 0; for (const [k, v] of Object.entries(STATE_NAMES)) if (l.includes(' ' + k + ' ') && k.length > n) { best = v; n = k.length; } return best;
}
export function mapId(v) {
  v = v || {}; const g = { first: '', last: '', address1: '', city: '', state: '', zip: '', country: '', idNumber: '', idType: '', expires: '', dob: '', issuer: '' }; let full = '', addr = '';
  const seen = []; for (const f of Array.isArray(v.fields) ? v.fields.slice(0, 40) : []) { const l = lab(f && f.label), val = clip(f && f.value, 160); if (l && val && !NEVER.test(l)) seen.push({ l, v: val }); }
  for (const { l, v: val } of seen) {
    if (/issuing (state|authority|jurisdiction)|state of issue|issued by|^issuer$/.test(l)) { g.issuer = g.issuer || stateCode(val); continue; }
    if (DOB.test(l)) { if (!/place|city|state|country|town/.test(l)) g.dob = g.dob || dobOf(val); }
    else if (/^(last|family) ?name|^surname|^lname$|^ln$/.test(l)) g.last = g.last || tidy(val);
    else if (/^(first|given) ?name|^fname$|^fn$/.test(l)) g.first = g.first || tidy(val.split(/[\s,]+/)[0]);
    else if (/^middle/.test(l)) continue;   // a middle name is not kept (and must never land in the last name)
    else if (/^(full |customer |holder |cardholder )?name$/.test(l)) full = full || val;
    else if (/e ?mail|phone|signature|restriction|endorse|class|issued|issue|\biss\b|donor|audit|discriminator|\bdd\b|\brev\b/.test(l)) continue;
    else if (/^(zip|postal)/.test(l)) g.zip = g.zip || val.replace(/\s+/g, '').slice(0, 10);
    else if (/^city/.test(l)) g.city = g.city || tidy(val);
    else if (/^(state|province)$/.test(l)) g.state = g.state || val.toUpperCase().slice(0, 30);
    else if (/^country/.test(l)) g.country = g.country || tidy(val);
    else if (/address|^addr|^street|^residence/.test(l)) addr = addr || val;
    else if (/^exp|expir|valid (until|thru|through)/.test(l)) g.expires = g.expires || isoDate(val);
    else if (/licen[sc]e|\bdl\b|\bdln\b|\bid (no|number|num|#)|identification (no|number)|document (no|number)|passport (no|number)|^(no|number|id)$/.test(l) && /\d/.test(val)) g.idNumber = g.idNumber || val.replace(/[^A-Za-z0-9 -]/g, '').trim().slice(0, 30);
  }
  // One "Name" value. A US license or ID card prints the family name first (box 1), then the first and middle names (box 2):
  // "TRIVEDI ARPIT DILIPKUMAR" or two lines "TRIVEDI / ARPIT DILIPKUMAR" is last = Trivedi, first = Arpit (owner, Dec 6: it was read the other
  // way round). A passport reads the usual way (first ... last). With a comma it is always "last, first".
  if (full && !(g.first && g.last)) {
    const lines = full.split(/\s*[\n\r\/|]+\s*/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean), n = full.replace(/[\n\r\/|]+/g, ' ').replace(/\s+/g, ' ').trim();
    const passport = /passport/.test(lab((v.title || '') + ' ' + (v.summary || '')));
    if (n.includes(',')) { const [l, f] = n.split(','); g.last = g.last || tidy(l); g.first = g.first || tidy((f || '').trim().split(' ')[0]); }
    else if (!passport && lines.length >= 2) { g.last = g.last || tidy(lines[0]); g.first = g.first || tidy(lines[1].split(' ')[0]); }
    else { const p = n.split(' '); if (!passport && p.length >= 2) { g.last = g.last || tidy(p[0]); g.first = g.first || tidy(p[1]); } else { g.last = g.last || tidy(p[p.length - 1]); g.first = g.first || tidy(p[0] === g.last ? '' : p[0]); } }
  }
  if (addr) { const m = US_ADDR.exec(addr.trim()); if (m && !g.city && !g.state) { g.address1 = tidy(m[1]); g.city = tidy(m[2]); g.state = m[3].toUpperCase(); g.zip = g.zip || m[4]; } else g.address1 = tidy(addr.replace(/\n+/g, ', ')); }
  const t = lab((v.title || '') + ' ' + (v.summary || ''));
  g.idType = /passport/.test(t) ? 'Passport' : /driver|licen[sc]e|operator/.test(t) ? 'Driver license' : /identification|state id|\bid card|identity/.test(t) ? 'ID card' : '';
  if (!g.issuer) g.issuer = stateCode(v.title) || stateCode(v.summary) || (/^[A-Z]{2}$/.test(g.state) && g.idType !== 'Passport' ? g.state : '');   // the state that issued the ID (for the "how well the AI reads IDs" counts); the address state is only the last guess
  if (!g.country && /^[A-Z]{2}$/.test(g.state)) g.country = 'United States';
  for (const k of Object.keys(g)) g[k] = clip(g[k], k === 'address1' ? 100 : 60);
  return g;
}

/* ---------- reading the sentence ---------- */
const WORDNUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, couple: 2 };
const numOf = s => { s = String(s || '').toLowerCase(); return /^\d+$/.test(s) ? +s : WORDNUM[s] || 0; };
const norm = s => ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
// What the sentence says, by plain rules (no AI). Used when the AI's answer is missing or does not fit the hotel's room types.
export { liveTypes, typePhrases, typeMatch } from './hotel-types.js';
import { liveTypes, typeMatch } from './hotel-types.js';
export function localIntent(text, c) {
  const t = norm(text), out = { type: typeMatch(text, c), nights: 0, adults: 0, children: 0 };
  const NUM = '(\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten)';
  let m = new RegExp(NUM + ' (?:night|nights|nt|nts)\\b').exec(t); if (m) out.nights = numOf(m[1]);
  else if ((m = new RegExp(NUM + ' (?:week|weeks|wk|wks)\\b').exec(t))) out.nights = numOf(m[1]) * 7;
  else if (/ (?:a |one )?month /.test(t)) out.nights = 30; else if (/ weekend /.test(t)) out.nights = 2; else if (/ (?:a |one )?week /.test(t)) out.nights = 7;
  if ((m = new RegExp(NUM + ' (?:adult|adults)\\b').exec(t))) out.adults = numOf(m[1]);
  if ((m = new RegExp(NUM + ' (?:child|children|kid|kids)\\b').exec(t))) out.children = numOf(m[1]);
  return out;
}
const intOr = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : 0; };
const typeOf = (c, s) => { s = String(s == null ? '' : s).trim().toLowerCase(); if (!s) return ''; const L = liveTypes(c); return (L.find(t => t.code.toLowerCase() === s) || L.find(t => t.name.toLowerCase() === s) || {}).code || typeMatch(s, c); };
// The AI's answer, checked strictly: only a room type this hotel has, whole numbers in sensible limits. Anything else is ignored (and the card asks).
export function checkIntent(raw, c, text) {
  raw = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}; const loc = localIntent(text, c), assumed = [];
  // a room type code the clerk typed or said word for word ("NK") wins over the AI's guess
  const said = clip(raw.roomType, 40), exact = liveTypes(c).find(ty => new RegExp('(^|[^a-z0-9])' + ty.code.toLowerCase().replace(/[^a-z0-9]/g, '') + '($|[^a-z0-9])').test(String(text || '').toLowerCase())); let type = (exact && exact.code) || typeOf(c, said) || loc.type;
  let nights = intOr(raw.nights, 1, 365); if (!nights && isDate(raw.departure) && raw.departure > c.bdate) nights = intOr(nightsBetween(c.bdate, raw.departure), 1, 365);
  if (!nights) nights = intOr(loc.nights, 1, 365); if (!nights) { nights = 1; assumed.push('nights'); }
  let adults = intOr(raw.adults, 1, 20) || intOr(loc.adults, 1, 20); if (!adults) { adults = 1; assumed.push('adults'); }
  const children = intOr(raw.children, 0, 20) || intOr(loc.children, 0, 20);
  return { type, nights, adults, children, assumed, said: type ? '' : said };
}
const parseJson = t => { t = String(t || ''); try { return JSON.parse(t); } catch (e) { const m = /\{[\s\S]*\}/.exec(t); if (m) { try { return JSON.parse(m[0]); } catch (x) { /* none */ } } return null; } };

/* ---------- the room, the price, the total ---------- */
const COND_RANK = { R: 0, C: 1, D: 2 };
// What the card shows for one choice. Free rooms: no stay, no out-of-order block, no calendar hold, nobody still checked in. Best first: Ready, Clean, Dirty; "rent last" rooms at the end.
export function plan(core, c, q) {
  const type = typeOf(c, q.type), nights = intOr(q.nights, 1, 365); if (!type) throw err(400, 'Pick a room type.'); if (!nights) throw err(400, 'Type how many nights (1 to 365).');
  const arrive = c.bdate, depart = addDays(arrive, nights), ty = c.types.find(t => t.code === type), adults = intOr(q.adults, 1, 20) || 1, children = intOr(q.children, 0, 20);
  const inh = new Set(core.activeRes().filter(r => r.status === 'inhouse' && r.room).map(r => r.room)), state = core.roomState();
  const rooms = c.rooms.filter(r => r.type === type && !inh.has(r.no) && !core.roomProblem(c, r.no, arrive, depart, 0)).map(r => ({ no: r.no, cond: (state[r.no] || {}).cond || 'R', accessible: !!r.accessible, rentLast: !!r.rentLast, ...(sellKey(placesOf(r)) ? { sell: sellKey(placesOf(r)) } : {}) }))
    .sort((a, b) => (sellRank(a, false) === 2) - (sellRank(b, false) === 2) || (a.rentLast ? 1 : 0) - (b.rentLast ? 1 : 0) || sellRank(a, false) - sellRank(b, false) || COND_RANK[a.cond] - COND_RANK[b.cond] || String(a.no).localeCompare(String(b.no), 'en', { numeric: true }));
  const room = rooms.some(r => r.no === q.room) ? q.room : (rooms[0] || {}).no || '';
  const typed = q.rate != null && q.rate !== '' && Number.isFinite(Number(q.rate)) && Number(q.rate) >= 0, rates = {};
  for (let d = arrive, i = 0; d < depart; d = addDays(d, 1), i++) rates[d] = typed ? Math.round(Number(q.rate)) : core.rateFor(c, type, d, nights, i);
  if (!typed) priceNights(core, c, { id: 0, type, rates, dayUse: false }, false);
  const weekly = !typed && core.weeklyApplies(c, type, nights), short = !typed && core.shortNight(c, type, nights, nights - 1), rm = c.codes.find(k => k.code === 'RM') || { tax: [] }, taxes = {}; let sub = 0, tax = 0;
  for (const d of Object.keys(rates)) { sub += rates[d]; for (const tc of rm.tax || []) { const t = c.taxes.find(x => x.code === tc); const a = t ? Math.round(rates[d] * t.pct / 100) : 0; if (a) { tax += a; (taxes[t.code] = taxes[t.code] || { code: t.code, name: t.name, pct: t.pct, amount: 0 }).amount += a; } } }
  const warnings = [], max = typeInfoOf(c, type).maxOcc; if (max && adults + children > max) warnings.push('This room type sleeps ' + max + (max === 1 ? ' guest' : ' guests') + '; you typed ' + (adults + children) + '.');
  if (!rooms.length) warnings.push('No ' + ty.name + ' room is free for ' + nights + (nights === 1 ? ' night' : ' nights') + ' from today. Pick another room type or fewer nights.');
  return { type, typeName: ty.name, arrive, depart, nights, adults, children, rooms, room, rate: rates[arrive], rateVaries: new Set(Object.values(rates)).size > 1, weekly, short, shortNights: c.midNights || 0, weeklyNights: c.weeklyNights || 7, custom: typed, subtotal: sub, tax, taxes: Object.values(taxes), total: sub + tax, warnings };
}
export function planGet(core, c, me, qy) { need(me); return { status: 200, json: { ok: true, plan: plan(core, c, { type: qy.type, nights: qy.nights, adults: qy.adults, children: qy.children, room: clip(qy.room, 10), rate: qy.rate === '' ? null : qy.rate }) } }; }

/* ---------- step 2: ask the AI (runs in hotel.js after the checks above) ---------- */
function failure(e) {
  if (e && e.off) return { ok: false, offline: true, error: OFF_TEXT };
  if (e && e.update) return { ok: false, error: 'The AI PC needs its program updated before it can read IDs. Check in the usual way for now.' };
  if (e && e.code === 429) return { ok: false, error: e.message };
  return { ok: false, error: 'The AI could not read this just now (' + clip(e && e.message, 120) + '). Check in the usual way, or try again.' };
}
export async function run(core, task, aiFn) {
  const c = core.cfg(), out = { ok: true, idRead: false, guest: {}, idType: '', expires: '', issuer: '', check: [], hints: [], notes: [] };
  if (typeof aiFn !== 'function') return failure({ off: true });
  if (task.image) {
    try { const v = await aiFn('vision', { image: task.image, hint: visionHint([c.state, ...LR.weakStates(core)]) }), g = mapId(v); out.guest = { first: g.first, last: g.last, addr1: g.address1, city: g.city, state: g.state, zip: g.zip, country: g.country, guestId: g.idNumber, dob: g.dob }; out.idType = g.idType; out.expires = g.expires; out.issuer = g.issuer; out.check = LR.weakFields(core, g.issuer); out.hints = hintsFor(g.issuer); out.idRead = !!(g.last || g.idNumber); if (!out.idRead) out.notes.push('The AI could not read the name on the ID. Type the guest\'s details.'); }
    catch (e) { return failure(e); }
  }
  let raw = null;
  if (task.text) {
    const list = liveTypes(c).map(t => t.code + ' | ' + t.name + ' | sleeps ' + (typeInfoOf(c, t.code).maxOcc || '?')).join('\n');
    try {
      const a = await aiFn('text', { question: 'A hotel front desk clerk typed or said this about a guest who is checking in now: "' + String(task.text).replace(/"/g, "'") + '"\nReply with ONLY one JSON object and no other words, like {"roomType":"NK","nights":7,"adults":2,"children":0}. roomType must be a code from ROOM TYPES: match what the clerk said to a code or a name (for example "king suite" is the type whose name says king suite). nights: a whole number ("a week" is 7, "2 weeks" is 14, "a month" is 30); use null if not said. adults: use 1 if not said. children: use 0 if not said. If you cannot tell the room type, use "". Never invent a room type.', context: 'TODAY: ' + c.bdate + '\nROOM TYPES (code | name | sleeps):\n' + list });
      raw = parseJson(a && a.answer);
    } catch (e) { if (e && (e.off || e.update)) return failure(e); /* any other AI trouble: the plain reading of the sentence below still works */ }
  }
  const it = checkIntent(raw, c, task.text || ''); out.types = liveTypes(c).map(t => ({ code: t.code, name: t.name }));
  out.intent = { type: it.type, nights: it.nights, adults: it.adults, children: it.children, assumed: it.assumed, text: clip(task.text, 300) };
  if (task.text && it.assumed.includes('nights')) out.notes.push('The number of nights was not clear. I used 1 night; change it if needed.');
  if (!it.type) { out.needType = true; out.notes.push(task.text ? 'I could not match ' + (it.said ? '"' + it.said + '"' : 'what you said') + ' to one of this hotel\'s room types. Pick the room type.' : 'Pick the room type.'); out.plan = null; }
  else out.plan = plan(core, c, it);
  out.bdate = c.bdate; return out;
}

/* ---------- step 3: a person pressed a button. Make the reservation with the usual rules. ---------- */
// a: { mode: 'now' | 'save', guest fields, type, room, nights, adults, children, rate (cents, only when typed), idImage (data URL), idType, idExpires, ok/pin/... answers to questions the hotel's rules ask }
export function commit(core, a, me, c) {
  need(me); if (a.mode !== 'now' && a.mode !== 'save') throw err(400, 'Choose Check in now or Save for the desk.');
  const type = typeOf(c, a.type), nights = intOr(a.nights, 1, 365); if (!type) throw err(400, 'Pick a room type.'); if (!nights) throw err(400, 'Type how many nights (1 to 365).'); if (!clip(a.last, 60)) throw err(400, 'Type the guest\'s last name.');
  const room = clip(a.room, 10); if (!room) throw err(400, 'Pick a room.');
  let pic = null; if (a.idImage) { pic = picture(a.idImage, ID_MAX, 'ID photo'); if (pic.mime !== 'image/jpeg') throw err(400, 'The ID photo must be a JPEG picture.'); }
  const typed = a.rate != null && a.rate !== '' && Number.isFinite(Number(a.rate)) && Number(a.rate) >= 0;
  const p = { id: 0, arrive: c.bdate, depart: addDays(c.bdate, nights), type, room, adults: intOr(a.adults, 1, 20) || 1, children: intOr(a.children, 0, 20), source: 'Walk-In', rate: typed ? Math.round(Number(a.rate)) : '',
    ok: a.ok, pin: a.pin, mpin: a.mpin, why: a.why, otaOk: a.otaOk };
  for (const [k, n] of [['last', 60], ['first', 60], ['addr1', 100], ['city', 60], ['state', 30], ['zip', 15], ['country', 40], ['phone', 30], ['email', 100], ['guestId', 40]]) p[k] = clip(a[k], n);
  if (a.dob != null && String(a.dob).trim() !== '') { if (!dobOk(a.dob, c.bdate)) throw err(400, 'Check the date of birth. It must be a real date in the past, not before 1900.'); p.dob = String(a.dob).trim(); }
  const mark = r => { r.ai = { at: now(), by: me.username, mode: a.mode, read: !!a.read, idType: clip(a.idType, 30), idExpires: isDate(a.idExpires) ? a.idExpires : '' }; if (pic) r.aiId = true; r.history.push({ at: now(), by: me.username, what: 'AI Check-in: ' + (a.read ? 'guest details read from an ID photo by the AI and checked by ' + me.username : 'prepared with AI Check-in by ' + me.username) + (a.mode === 'save' ? '. Saved for the desk (not checked in yet)' : '') }); };
  if (a.mode === 'save') {
    const r = core.resSave(p, me, c); mark(r); r.aiReady = true; if (pic) putFile(core, r.id, 'aiid', pic); core.putRes(r); LR.recordRead(core, c, a);   // counts only: which boxes the person changed, and the issuing state (hotel-learn.js)
    core.log(me.username, 'AI Check-in: saved for the desk ' + r.conf + ' room ' + r.room); return { status: 200, json: { ok: true, id: r.id, conf: r.conf, room: r.room, mode: 'save' } };
  }
  // check in now: the same steps as a Walk-In (nothing is left half done if the hotel's rules stop it)
  core.dnrCheck(p, a); /* 428 unless the desk said "rent anyway" (a.dnrOk) */ const cond = (core.roomState()[room] || {}).cond || 'C'; if (cond === 'D' && !a.dirtyOk) throw err(412, 'Room ' + room + ' is dirty. Check in anyway?');
  p._walk = true; const conf0 = c.nextConf, r = core.resSave(p, me, c);
  try { mark(r); if (pic) putFile(core, r.id, 'aiid', pic); core.checkIn(r, me, c, { dirtyOk: true, dnrDone: true, otaOk: a.otaOk, ok: a.ok, pin: a.pin, mpin: a.mpin, why: a.why }); }
  catch (e) { core.sql.exec('DELETE FROM res WHERE id=?', r.id); core.sql.exec('DELETE FROM pcfiles WHERE res=?', r.id); c.nextConf = conf0; core.setKv('config', c); throw e; }
  LR.recordRead(core, c, a); core.log(me.username, 'AI Check-in: checked in ' + r.conf + ' room ' + r.room); return { status: 200, json: { ok: true, id: r.id, conf: r.conf, room: r.room, mode: 'now' } };
}
