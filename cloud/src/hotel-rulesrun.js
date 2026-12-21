// Hotel Desk: where the rules from Setup are applied. Plain functions that take the hotel's HotelCore (`core`) and its config (`c`).
// hotel-core.js calls these at the moment a rule matters (booking, check-in, posting, night audit, ...); the timer calls cronTick.
// Every function here does nothing different from before until the matching setting is changed (see the defaults in hotel-rules.js).
import * as RU from './hotel-rules.js';
import { addDays, isDate, usd, clip, now, err, localParts, addMin } from './hotel-rules.js';
import { declineRequest } from './hotel-book.js';
import { chargeFee } from './hotel-sell.js';
import { pcLine, pcCleanup } from './hotel-precheck.js';
import { nightlyJob } from './hotel-backup.js';
import * as NM from './hotel-nightmail.js';
import * as AL from './hotel-alerts.js';

const nightsBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const R = c => c.rules;
const EMAIL = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/;

/* ---------- the settings screens ---------- */
export function rulesView(core, c) {
  return { pages: RU.PAGES.map(p => ({ id: p.id, group: p.group, name: p.name, intro: p.intro, bytype: !!p.bytype, fields: p.fields })), meta: RU.META(), values: c.rules, types: c.types.map(t => ({ code: t.code, name: t.name })), taxes: c.taxes.map(t => ({ code: t.code, name: t.name })), guestTypes: RU.GUEST_TYPES, pins: RU.pinList(core), cats: RU.CATS, steps: RU.STEPS };
}

/* ---------- the monthly budget against what really happened ---------- */
export function budgetVsActual(core, c, month) {
  const m = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : c.bdate.slice(0, 7), from = m + '-01', last = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10), to = last < c.bdate ? last : c.bdate;
  const bud = (R(c).budget.months || []).find(x => x.month === m) || null;
  const col = to >= from ? core.stats2({ from, to }, c).cols.day : { roomRev: 0, occAvail: 0, adr: 0, revpar: 0 };
  const act = { roomRev: col.roomRev, occ: col.occAvail, adr: col.adr, revpar: col.revpar };
  const v = (a, b) => b ? { diff: a - b, pct: Math.round((a - b) / b * 1000) / 10 } : null;
  return { month: m, from, to, budget: bud, actual: act, variance: bud ? { roomRev: v(act.roomRev, bud.roomRev), occ: v(act.occ, bud.occ), adr: v(act.adr, bud.adr), revpar: v(act.revpar, bud.revpar) } : null };
}

/* ---------- asking before a rule is bent: "are you sure", a manager PIN, a reason ---------- */
const mp = a => a && (a.mpin != null && a.mpin !== '' ? a.mpin : a.pin);   // the manager's PIN (a.mpin), or a.pin when no PIN of the person's own is being asked for
const isBoss = me => ['owner', 'manager'].includes(me.role);
// The person (or the screen) answers a question by sending the same request again with a.ok = [key], and a.pin / a.why when asked.
// o.mgr: a manager (or a manager's PIN) must agree. o.reason: a typed reason is needed. Returns { by, why } (who approved it, and why).
export function guard(core, c, me, a, key, msg, o) {
  o = o || {}; const need = { key, mgr: !!o.mgr, reason: !!o.reason, pin: !!(o.mgr && !isBoss(me)) }, X = o.extra || {};
  if (!(a && Array.isArray(a.ok) && a.ok.includes(key))) {
    if (o.mgr && !isBoss(me) && !Object.values(core.kv('pins', {})).some(x => ['owner', 'manager'].includes(x.role))) throw err(o.code || 409, msg + ' Only a manager can allow this. Ask a manager to do it, or have a manager set a PIN in Setup > Cashier Security.', { ...X, need: { ...need, stop: true } });
    throw err(o.code || 409, msg, { ...X, need });
  }
  let by = me.username;
  if (o.mgr && !isBoss(me)) { const m = RU.managerPin(core, c, me, mp(a)); if (!m) throw err(403, 'A manager must allow this. Type a manager PIN.', { need: { ...need, pin: true } }); by = m.name; }
  const why = clip(a.why, 150); if (o.reason && !why) throw err(400, 'Type the reason.', { need: { ...need, reason: true } });
  return { by, why };
}
// A reason picked from the hotel's list for this kind of action (Setup > Reason Codes). With no list, nothing is asked (the typed comment is used as before).
export function reason(core, c, me, a, cat) {
  const L = (R(c).reasons[cat] || []).filter(x => x.active); if (!L.length) return { name: '', by: me.username, sup: false };
  const need = { key: 'reason:' + cat, choices: L.map(x => x.name) }, typed = clip(a.reasonCode, 60);
  if (!typed) throw err(400, 'Pick a reason.', { need }); const x = L.find(y => y.name.toLowerCase() === typed.toLowerCase()); if (!x) throw err(400, '"' + typed + '" is not on the list of reasons.', { need });
  let by = me.username; if (x.sup && !isBoss(me)) { const m = RU.managerPin(core, c, me, mp(a)); if (!m) throw err(403, 'The reason "' + x.name + '" needs a manager. Type a manager PIN.', { need: { ...need, pin: true } }); by = m.name; }
  return { name: x.name, by, sup: x.sup };
}
// Manager approval for a money action (adjustments, voids). `over` is the amount in cents. Returns the approver's name or ''.
export function approval(core, c, me, a, kind, over) {
  const Cs = R(c).cashier, mode = kind === 'void' ? Cs.voidApproval : Cs.approval; if (mode !== 'manager') return '';
  if (kind !== 'void' && Cs.approvalOver && over <= Cs.approvalOver) return ''; if (isBoss(me)) return me.username;
  const m = RU.managerPin(core, c, me, mp(a)); if (!m) throw err(403, 'A manager must approve this ' + (kind === 'void' ? 'void' : 'adjustment') + '. Type a manager PIN.', { need: { pin: true, key: 'approve' } }); return m.name;
}

/* ---------- stay rules ---------- */
export function checkStay(core, c, me, a, r, isNew, chg) {   // minimum stay, rooms at booking, day-use hours, pets
  const S = R(c).stay, nts = r.dayUse ? 1 : nightsBetween(r.arrive, r.depart);
  if (!me.internal && !r.dayUse && (isNew || chg.dates) && nts < S.minStay) guard(core, c, me, a, 'minStay', 'This hotel\'s shortest stay is ' + S.minStay + ' nights. This stay is ' + nts + (nts === 1 ? ' night' : ' nights') + '. Book it anyway?', { mgr: true });
  if (!me.internal && !S.allowRoomAtBooking && isNew && (r.room || a.room) && !a._walk) throw err(400, 'Rooms are given at check-in at this hotel. Leave the room empty.');
  if (r.dayUse) for (const k of ['dayFrom', 'dayTo']) if (/^\d{2}:\d{2}$/.test(r[k] || '') && (r[k] < S.hourStart || r[k] > S.hourEnd)) throw err(400, 'Day-use times must be between ' + S.hourStart + ' and ' + S.hourEnd + '.');
  if (r.pets > 0 && !me.internal && (c.policies || {}).pets !== 'yes' && (chg.pets || isNew)) guard(core, c, me, a, 'pets', 'This hotel does not allow pets. Allow them for this guest?', { mgr: true });
}
// Extra rooms the hotel may sell above what it has, for one room type (the type's own allowance + the hotel-wide percent of its rooms).
export const overAllow = (c, type, nRooms) => (((c.typeInfo || {})[type] || {}).overbook || 0) + Math.ceil(nRooms * (R(c).stay.overbookPct || 0) / 100);

/* ---------- money on the folio: codes the rules post with ---------- */
const NEW_CODES = { CLN: ['Cleaning Fee', 'MISC'], XP: ['Extra Person Charge', 'ROOM'], CRB: ['Crib Charge', 'MISC'], FXA: ['Foreign Currency Adjustment', 'ADMIN'] };
// Makes sure the posting codes the rules need exist (called after Setup is saved and before a rule posts).
export function ensureCodes(c) {
  let changed = false; for (const [code, [name, type]] of Object.entries(NEW_CODES)) if (!c.codes.some(k => k.code === code)) { c.codes.push({ code, name, type, tax: code === 'XP' ? c.taxes.map(t => t.code) : [] }); changed = true; }
  const cl = c.codes.find(k => k.code === 'CLN'), want = R(c).fees.cleaningTax ? c.taxes.map(t => t.code) : []; if (cl && JSON.stringify(cl.tax || []) !== JSON.stringify(want)) { cl.tax = want; changed = true; }
  return changed;
}
export function afterRules(core, c, page) { if (['fees', 'roomx', 'currency'].includes(page) && ensureCodes(c)) core.setKv('config', c); }
// Posts a charge to the folio with the code, creating the rule's own codes on first use.
function post(core, c, r, code, amount, comment, user, extra) { if (!(amount > 0 || amount < 0)) return 0; if (ensureCodes(c)) core.setKv('config', c); core.postCharge(r, c, code, amount, comment, user, extra); return amount; }
export const roomTotalOf = (core, r) => { let t = 0; for (let d = r.arrive; d < r.depart; d = addDays(d, 1)) t += core.nightRate(r, d); return r.dayUse ? r.rate : t; };
const taxOnRoom = (c, amt) => { const rm = c.codes.find(k => k.code === 'RM') || { tax: [] }; let t = 0; for (const tc of rm.tax || []) { const x = c.taxes.find(y => y.code === tc); if (x) t += Math.round(amt * x.pct / 100); } return t; };

/* ---------- deposits ---------- */
export function depositDue(core, c, r) {
  const F = R(c).fees; if (F.depMode === 'none' || r.dayUse) return 0; const room = roomTotalOf(core, r);
  return F.depMode === 'pct' ? Math.round(room * F.depPct / 100) : F.depMode === 'fixed' ? F.depFixed : room + (r.taxExempt ? 0 : taxOnRoom(c, room));
}
export const depositLine = c => { const F = R(c).fees; return F.depMode === 'pct' ? 'A deposit of ' + F.depPct + '% of the stay is due when you book.' : F.depMode === 'fixed' && F.depFixed > 0 ? 'A deposit of ' + usd(F.depFixed) + ' is due when you book.' : F.depMode === 'full' ? 'The full amount of the stay is due when you book.' : ''; };
export const paidSoFar = (core, r) => -core.rows("SELECT COALESCE(SUM(l.amount),0) n FROM lines l WHERE l.res=? AND l.code IN ('CA','CK','VI','MC','AX','DS','GC','DB')", r.id)[0].n;

/* ---------- check-in rules ---------- */
export function checkInRules(core, c, me, a, r) {
  const F = R(c).fees, K = R(c).checkin;
  const have = { id: !!r.guestId || !!(r.pc && r.pc.idPhoto), signature: !!r.signed || (a.ok || []).includes('signed'), payment: !!(r.cardLast4 || ['Cash', 'Check', 'Direct bill'].includes(r.payType) || r.guarantee === 'Direct bill' || r.guarantee === 'Cash deposit' || core.balance(r.id) < 0), phone: !!r.phone, email: !!r.email, vehicle: !!r.vehicle };
  const age = r.dob ? RU.ageOn(r.dob, c.bdate) : '';
  if (K.minAge > 0 && age !== '' && age < K.minAge) guard(core, c, me, a, 'underAge', 'This guest is ' + age + '. The youngest guest who may check in is ' + K.minAge + '. A manager can allow it.', { mgr: true });
  const lack = K.steps.filter(k => !have[k]);
  if (lack.includes('signature') && lack.length === 1) { guard(core, c, me, a, 'signed', 'Has the guest signed the registration card?'); r.signed = true; lack.length = 0; }
  else if (lack.includes('signature') && (a.ok || []).includes('signed')) { r.signed = true; lack.splice(lack.indexOf('signature'), 1); }
  if (lack.length) guard(core, c, me, a, 'steps', 'Before check-in: ' + lack.map(k => (RU.STEPS.find(x => x[0] === k) || [])[1]).join(', ') + ' ' + (lack.length === 1 ? 'is' : 'are') + ' missing. Check in anyway?', { mgr: true });
  if (F.depBlock && F.depMode !== 'none') { const due = r.depositDue != null ? r.depositDue : depositDue(core, c, r); if (due > 0 && paidSoFar(core, r) < due) guard(core, c, me, a, 'deposit', 'A deposit of ' + usd(due) + ' is due and ' + usd(Math.max(0, paidSoFar(core, r))) + ' was paid. Check in anyway?', { mgr: true }); }
  if (F.secDeposit > 0 && !r.secHold) guard(core, c, me, a, 'secHold', 'Take a security hold of ' + usd(F.secDeposit) + ' on the guest\'s card, then continue. (No card number is kept.)');
  const buf = R(c).hkrules.bufferMin, rs = core.roomState()[r.room] || {}, rAt = rs.cleanAt || rs.readyAt; if (buf > 0 && rAt && core.clock() - rAt < buf * 6e4) guard(core, c, me, a, 'buffer', 'Room ' + r.room + ' was cleaned ' + Math.max(0, Math.round((core.clock() - rs.readyAt) / 6e4)) + ' minutes ago. Check in now?');
  if (!R(c).hkrules.sameDay && !r.dayUse && core.rows("SELECT 1 x FROM res WHERE status='out' AND room=? AND depart=? AND id<>?", r.room, c.bdate, r.id).length) guard(core, c, me, a, 'sameDay', 'Room ' + r.room + ' had a guest check out today and this hotel does not sell it again the same day. Check in anyway?', { mgr: true });
}
// After the guest is checked in: the once-per-stay charges and the notes on the reservation.
export function afterCheckIn(core, c, me, a, r) {
  const F = R(c).fees;
  if (F.secDeposit > 0 && !r.secHold) { r.secHold = { amount: F.secDeposit, at: now(), by: me.username }; r.history.push({ at: now(), by: me.username, what: 'Security hold of ' + usd(F.secDeposit) + ' confirmed' }); }
  if (F.cleaningFee > 0 && !r.dayUse && !r.cleaningPosted) { post(core, c, r, 'CLN', F.cleaningFee, 'Cleaning fee', me.username); r.cleaningPosted = true; }
  if (F.petCharge === 'stay' && r.pets > 0 && !r.petPosted && (c.policies || {}).petFee > 0) { post(core, c, r, 'PET', c.policies.petFee * r.pets, 'Pet fee (' + r.pets + ')', me.username); r.petPosted = true; }
}

/* ---------- leaving early, day-use overstay ---------- */
export function earlyDeparture(core, c, me, a, r) {   // called at check-out before the balance is checked; posts the fee once
  const mode = R(c).fees.earlyDep, left = nightsBetween(c.bdate, r.depart); if (mode === 'none' || r.dayUse || left < 1 || r.earlyFee) return;
  let amt = 0; if (mode === 'night') amt = core.nightRate(r, c.bdate); else for (let d = c.bdate; d < r.depart; d = addDays(d, 1)) amt += core.nightRate(r, d);
  if (!(amt > 0)) return; const tax = r.taxExempt ? 0 : taxOnRoom(c, amt);
  if (a.waiveFee && isBoss(me)) { const rs = reason(core, c, me, a, 'noCharge'); r.earlyFee = { waived: true, amount: amt, at: now() }; r.history.push({ at: now(), by: me.username, what: 'Early departure fee of ' + usd(amt) + ' waived' + (rs.name ? ': ' + rs.name : '') }); return; }
  guard(core, c, me, a, 'earlyFee', 'This guest leaves ' + left + (left === 1 ? ' night' : ' nights') + ' early. An early departure fee of ' + usd(amt) + (tax ? ' plus ' + usd(tax) + ' tax' : '') + ' will be charged to the folio. Continue?');
  post(core, c, r, 'CXL', amt, 'Early departure fee (' + (mode === 'night' ? 'one night' : left + ' nights') + ')', me.username); r.earlyFee = { amount: amt, at: now() }; r.history.push({ at: now(), by: me.username, what: 'Early departure fee ' + usd(amt) + ' posted' });
}
export function dayUseOverstay(core, c, me, r) {
  const mode = R(c).fees.dayUseOver; if (mode === 'none' || !r.dayUse || !/^\d{2}:\d{2}$/.test(r.dayTo || '') || r.overstayPosted) return;
  const t = RU.localParts(core.hotelTz || 'America/New_York', core.clock()); if (t.date !== c.bdate || t.time <= r.dayTo) return;
  const mins = (x => +x.slice(0, 2) * 60 + +x.slice(3))(t.time) - (x => +x.slice(0, 2) * 60 + +x.slice(3))(r.dayTo), hours = Math.ceil(mins / 60), span = Math.max(1, ((x, y) => (+y.slice(0, 2) * 60 + +y.slice(3) - +x.slice(0, 2) * 60 - +x.slice(3)) / 60)(r.dayFrom || '00:00', r.dayTo));
  const amt = mode === 'hour' ? Math.round(r.rate / span * hours) : mode === 'block' ? r.rate : core.nightRate({ ...r, rates: null, rate: Math.round(core.rateFor(c, r.type, c.bdate)) }, c.bdate);
  if (post(core, c, r, 'RM', amt, 'Day-use overstay (' + (mode === 'hour' ? hours + ' extra hour' + (hours === 1 ? '' : 's') : mode === 'block' ? 'another block' : 'a full night') + ')', me.username)) { r.overstayPosted = true; r.history.push({ at: now(), by: me.username, what: 'Day-use overstay ' + usd(amt) + ' posted' }); }
}

/* ---------- night audit pieces: extras posted with each room night ---------- */
export function nightExtras(core, c, r, d, user) {
  const F = R(c).fees; let n = 0;
  if (F.petCharge === 'night' && r.pets > 0 && (c.policies || {}).petFee > 0) { post(core, c, r, 'PET', c.policies.petFee * r.pets, 'Pet fee (' + r.pets + ')', user); n++; }
  if (F.rollawayFee > 0 && r.rollaway) { post(core, c, r, 'RL', F.rollawayFee, 'Rollaway bed', user); n++; }
  if (F.cribFee > 0 && r.crib) { post(core, c, r, 'CRB', F.cribFee, 'Crib', user); n++; }
  const xp = extraPerson(c, r);
  if (r.wk && xp.week > 0) { const N = c.weeklyNights || 7, i = Math.round((Date.parse(d) - Date.parse(r.arrive)) / 864e5); if (i >= 0 && i % N === 0) { post(core, c, r, 'XP', xp.week, 'Extra guests, week ' + (i / N + 1) + ': ' + xp.text, user); n++; } }   // weekly stay: once a week, per extra person
  else if (xp.total > 0) { post(core, c, r, 'XP', xp.total, 'Extra guests: ' + xp.text, user); n++; }
  return n;
}
export const extraPerson = RU.extraPerson, extraPerNight = RU.extraPerNight;

/* ---------- taxes: who is exempt ---------- */
// Is this guest exempt from this tax tonight? A tax-exempt reservation (ticked by hand), a tax-exempt company with a certificate, or an exemption rule from Setup > Tax Exemptions.
export function taxExempt(core, c, r, tax) {
  if (r.taxExempt) return true;
  if (r.companyId) { const co = core.company(r.companyId); if (co && co.taxExempt && co.exemptCert) return true; }
  const night = Math.max(1, nightsBetween(r.arrive, c.bdate) + 1);
  for (const e of R(c).taxrules.exemptions) {
    if (e.guestType !== 'any' && e.guestType !== r.guestType) continue; if (night <= e.afterNights) continue; if (e.cert && !r.exemptCert) continue; if (e.taxes.length && !e.taxes.includes(tax.code)) continue; return true;
  }
  return false;
}

/* ---------- no shows ---------- */
// A no-show fee, unless the hotel does not charge for guests who booked through a booking site. Then what to do when the guest had paid more than the fee.
export function noShowFee(core, c, r, user) {
  const A = R(c).arrive; let fee = 0;
  if (A.noFeeOta && r.channel && r.channel !== 'web') r.history.push({ at: now(), by: user, what: 'No show: no fee for a booking-site guest (the site pays the hotel)' }); else fee = chargeFee(core, c, r, 'noshow', user);
  const bal = core.balance(r.id);
  if (bal < 0 && A.noShowOver !== 'leave') {
    if (A.noShowOver === 'refund') { core.addLine(r.id, c, 'GR', -bal, 'No show: refund of the deposit', user, '', { rsn: 'No show' }); r.history.push({ at: now(), by: user, what: 'Refund of ' + usd(-bal) + ' (paid more than the no-show fee)' }); }
    else { core.addLine(r.id, c, c.codes.some(k => k.code === 'NS') ? 'NS' : 'CXL', -bal, 'Forfeited deposit', user, 'Forfeited deposit'); r.history.push({ at: now(), by: user, what: 'Forfeited deposit of ' + usd(-bal) + ' kept' }); }
  }
  return fee;
}

/* ---------- night audit: what to check first, and the numbers to flag ---------- */
export function auditBlockers(core, c) {
  const A = R(c).audit, out = [], act = core.activeRes(), d = c.bdate;
  if (A.blockShifts) { const open = core.rows('SELECT user FROM shifts WHERE close_at IS NULL'); if (open.length) out.push({ key: 'shifts', label: 'A cashier shift is still open', items: open.map(x => x.user) }); }
  if (A.blockDueOut) { const due = act.filter(r => r.status === 'inhouse' && !r.dayUse && r.depart <= d); if (due.length) out.push({ key: 'dueout', label: 'Guests were due out and are still in the room', items: due.map(r => r.room + ' ' + r.last) }); }
  if (A.blockVariance && A.variance > 0) { const v = rateVariances(core, c, act); if (v.length) out.push({ key: 'variance', label: 'Rates differ from the booked rate', items: v.map(x => x.room + ' ' + x.name + ' (booked ' + usd(x.booked) + ', now ' + usd(x.posted) + ')') }); }
  return out;
}
export function rateVariances(core, c, act) {
  const A = R(c).audit, d = c.bdate, out = []; if (!(A.variance > 0)) return out;
  for (const r of act.filter(r => r.status === 'inhouse' && !r.dayUse && !r.noPost && r.depart > d)) { const posted = core.nightRate(r, d), booked = r.bookRates ? r.bookRates[d] : null; if (booked != null && Math.abs(posted - booked) > A.variance) out.push({ room: r.room, name: r.last, booked, posted, diff: posted - booked }); }
  return out;
}
export function captureBooked(core, r) { if (r.dayUse || r.bookRates) return; r.bookRates = {}; for (let d = r.arrive; d < r.depart; d = addDays(d, 1)) r.bookRates[d] = core.nightRate(r, d); }
// Warnings the audit result carries (and the reports will read): high balances, odd activity.
export function auditFlags(core, c, out) {
  const A = R(c).audit, d = c.bdate, flags = {};
  if (A.highBalance > 0) flags.highBalances = core.activeRes().filter(r => r.status === 'inhouse').map(r => ({ room: r.room, name: r.last, balance: core.balance(r.id) })).filter(x => x.balance > A.highBalance);
  if (A.flagUnusual) {
    const u = [], from = addDays(d, -90), today = {}, hist = {};
    for (const x of core.rows("SELECT user, COUNT(*) n FROM lines WHERE bdate=? AND substr(comment,1,4)='ADJ:' GROUP BY user", d)) today[x.user] = x.n;
    for (const x of core.rows("SELECT user, COUNT(*) n FROM lines WHERE bdate>=? AND bdate<? AND substr(comment,1,4)='ADJ:' GROUP BY user", from, d)) hist[x.user] = x.n / 90;
    for (const [user, n] of Object.entries(today)) if (n >= 3 && n > 3 * (hist[user] || 0)) u.push({ kind: 'adjustments', who: user, count: n, usual: Math.round((hist[user] || 0) * 100) / 100 });
    const sh = core.rows('SELECT user, data FROM shifts WHERE close_at IS NOT NULL ORDER BY id DESC LIMIT 300').map(x => ({ user: x.user, ...JSON.parse(x.data) })), mine = sh.filter(x => x.bdate === d), avg = sh.filter(x => x.bdate !== d).reduce((s, x) => s + Math.abs(x.overShort || 0), 0) / Math.max(1, sh.filter(x => x.bdate !== d).length);
    for (const x of mine) if (Math.abs(x.overShort || 0) >= 2000 && Math.abs(x.overShort) > 3 * avg) u.push({ kind: 'till', who: x.user, amount: x.overShort });
    flags.unusual = u;
  }
  return flags;
}

/* ---------- the timer (every 15 minutes) ---------- */
const TIMER = { username: 'timer', name: 'timer', email: 'timer', role: 'owner', internal: true };
const t12 = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); if (!m) return String(t || ''); const h = +m[1]; return ((h % 12) || 12) + ':' + m[2] + ' ' + (h < 12 ? 'AM' : 'PM'); };
const sendTo = (c, to, subject, text) => ({ to, subject, fromName: c.name, text: text + '\n' + c.name + (c.address ? '\n' + c.address : '') + (c.phone ? '\n' + c.phone : '') + (R(c).messages.privacyContact ? '\nPrivacy questions: ' + R(c).messages.privacyContact : '') + '\n' });
function releaseJob(core, c, ms) {
  const A = R(c).arrive; if (!A.releaseOn) return 0; const t = localParts(core.hotelTz, ms);
  if (t.date !== c.bdate || t.time < A.releaseTime || core.kv('lastRelease', '') === c.bdate) return 0; core.setKv('lastRelease', c.bdate); let n = 0;
  for (const r of core.activeRes().filter(r => r.status === 'reserved' && r.arrive === c.bdate && /no guarantee/i.test(r.guarantee || ''))) {
    if (A.releaseKeepCompany && (r.companyId || r.guarantee === 'Direct bill')) continue; if (A.releaseKeepPaid && core.balance(r.id) < 0) continue; if (A.holdLate && r.late) continue;
    r.released = true; core.doCancel(r, TIMER, 'Released at ' + t12(A.releaseTime) + ' (not guaranteed)', { noFee: true }, c); n++;
  }
  if (n) core.log('timer', 'released ' + n + ' reservations that were not guaranteed'); return n;
}
// The automatic night audit (ON unless the hotel turned it off). It does nothing when staff already ran the audit: it only runs when the business date is
// behind the hotel's own date and the set time has come. One audit per timer run, so a hotel 1 or 2 days behind catches up by itself in the next runs.
// More than AUTO_MAX_BEHIND days behind it does NOT run (that would post many nights at once): it tells the bell (and the audit e-mail) once a day instead.
export const AUTO_MAX_BEHIND = 2;
function auditJob(core, c, ms, mails) {
  const A = R(c).audit; if (!A.auto) return 0; const t = localParts(core.hotelTz, ms), when = RU.addMin(A.autoTime, A.autoWait), early = A.autoTime < '12:00';
  const due = early ? t.date > c.bdate && t.time >= when : (t.date === c.bdate && t.time >= when) || t.date > c.bdate; if (!due) return 0;
  const behind = nightsBetween(c.bdate, t.date);
  if (behind > AUTO_MAX_BEHIND) {
    if (core.kv('auditBehind', '') !== t.date) {
      core.setKv('auditBehind', t.date); const text = "The hotel's date is " + behind + ' days behind, so the automatic night audit is waiting. Run the night audit, or ask the owner to fix the date.';
      core.note('alerts', 'Night audit', '', text); AL.onAuditHeld(core, text);
      if (A.alertEmail) mails.push(sendTo(c, A.alertEmail, 'Night audit is waiting \u00b7 ' + c.name, text + '\n\nThe business date is ' + c.bdate + ' and the date at the hotel is ' + t.date + '.\n'));
    }
    return 0;
  }
  const blockers = auditBlockers(core, c);
  if (blockers.length && A.onBlock === 'hold') {
    const held = core.kv('auditHeld', null); if (!held || held.bdate !== c.bdate) { core.setKv('auditHeld', { bdate: c.bdate, at: now(), blockers }); core.note('alerts', 'Night audit', '', 'The automatic night audit for ' + c.bdate + ' did not run: ' + blockers.length + ' problem' + (blockers.length > 1 ? 's' : '') + ' to fix first.'); AL.onAuditHeld(core, 'The automatic night audit for ' + c.bdate + ' did not run: ' + blockers.length + ' problem' + (blockers.length > 1 ? 's' : '') + ' to fix first.'); if (A.alertEmail) mails.push(sendTo(c, A.alertEmail, 'Night audit not run for ' + c.bdate + ' · ' + c.name, 'The automatic night audit did not run because:\n\n' + blockers.map(b => '- ' + b.label + ': ' + b.items.join(', ')).join('\n') + '\n\nSolve these and run the night audit by hand (Run > Night Audit).\n')); }
    return 0;
  }
  const d = c.bdate;
  core.nightAudit({ username: 'automatic audit', role: 'owner', internal: true }, c, { override: blockers.length ? { by: 'automatic audit', why: 'Ran by itself with problems: ' + blockers.map(b => b.label).join('; ') } : null, auto: true }); core.setKv('auditHeld', null);
  try { for (const m of NM.mails(core, core.cfg(), d)) mails.push(m); } catch (e) { /* the report e-mail must never stop the audit */ }
  const saved = !!core.one('SELECT 1 x FROM auditpack WHERE bdate=?', d);
  core.note('alerts', 'Night audit', 'auditpack:' + d, 'Night audit for ' + d + ' ran automatically at ' + t12(t.time) + '. ' + (saved ? 'Paperwork saved.' : 'The paperwork could not be saved. Ask the owner.')); return 1;
}
function holdJob(core, c, ms, mails) {
  const m = R(c).stay.holdPendingMin; if (!m) return 0; let n = 0;
  for (const r of core.rows("SELECT id, created FROM breq WHERE status='pending'")) if (ms - r.created > m * 6e4) { const x = declineRequest(core, c, r.id, 'We did not answer in time, so your request was released. Please try again or call us.', TIMER); for (const mm of x.mails || []) mails.push(mm); n++; }
  return n;
}
function remindJob(core, c, ms, mails) {
  const B = R(c).billing; if (!B.reminders) return 0; const t = localParts(core.hotelTz, ms); if (core.kv('lastRemind', '') === t.date) return 0; core.setKv('lastRemind', t.date); let n = 0;
  for (const co of core.companies()) { if (!co.email || !EMAIL.test(co.email) || co.inactive) continue; const od = overdue(core, c, co); if (!od.amount) continue; const last = co.lastReminder || { at: 0, n: 0 };
    if (last.n && (ms - last.at) < B.remindEvery * 864e5) continue; if (last.n >= 3) continue;
    mails.push(sendTo(c, co.email, 'Payment reminder · ' + c.name, 'Dear ' + (co.contact || co.name) + ',\n\nOur records show ' + usd(od.amount) + ' on the account of ' + co.name + ' is past its due date (' + od.oldest + ', ' + od.terms + ' day terms). Please send payment, or contact us if you have already paid.\n'));
    const { id, ...d } = co; d.lastReminder = { at: ms, n: last.n + 1 }; core.sql.exec('UPDATE companies SET data=? WHERE id=?', JSON.stringify(d), id); n++; }
  return n;
}
// What a company owes past its due date: invoices older than the terms plus grace, after payments pay the oldest first.
export function overdue(core, c, co) {
  const B = R(c).billing, terms = (co.terms != null && co.terms !== '' ? Number(co.terms) : B.terms), rows = core.rows('SELECT bdate, amount FROM ar WHERE company=? ORDER BY id', co.id); let credit = -rows.filter(x => x.amount < 0).reduce((s, x) => s + x.amount, 0), amount = 0, oldest = '';
  for (const x of rows.filter(x => x.amount > 0)) { const pay = Math.min(credit, x.amount); credit -= pay; const open = x.amount - pay; if (open > 0 && nightsBetween(x.bdate, core.cfgDate || c.bdate) > terms + B.grace) { amount += open; if (!oldest || x.bdate < oldest) oldest = x.bdate; } }
  return { amount, oldest, terms };
}
function preJob(core, c, ms, mails) {
  const G = R(c).guestinfo; if (!G.preOn) return 0; let n = 0, target = addDays(c.bdate, G.preDays);
  for (const r of core.activeRes().filter(r => r.status === 'reserved' && r.arrive <= target && r.arrive >= c.bdate && r.email && EMAIL.test(r.email) && !r.preSent)) {
    if (G.infoGuaranteed && !isGuaranteed(r)) continue; { const m = guestMail(core, c, r, 'pre'), pl = pcLine(core, c, r); if (m && pl) m.text += pl; mails.push(m); } r.preSent = ms; r.history.push({ at: now(), by: 'timer', what: 'Welcome e-mail sent before arrival' }); core.putRes(r); n++;
  }
  return n;
}
export const isGuaranteed = r => !/no guarantee/i.test(r.guarantee || '');
function retentionJob(core, c, ms) {
  const P = R(c).privacy, t = localParts(core.hotelTz, ms); if (P.idKeep !== 'days' && !(P.eraseMonths > 0) && !(P.clearMsgDays > 0)) return 0; if (core.kv('lastClean', '') === t.date) return 0; core.setKv('lastClean', t.date); let n = 0;
  if (P.idKeep === 'days') { const cut = addDays(c.bdate, -P.idDays); for (const x of core.rows("SELECT data FROM res WHERE status='out' AND depart<=?", cut)) { const r = JSON.parse(x.data); if (r.guestId || r.dob) { r.guestId = ''; r.dob = ''; r.history.push({ at: now(), by: 'timer', what: 'Guest ID removed (kept ' + P.idDays + ' days)' }); core.putRes(r); n++; } } }
  if (P.eraseMonths > 0) n += eraseOld(core, c, P.eraseMonths);
  if (P.clearMsgDays > 0) { const cut = ms - P.clearMsgDays * 864e5; for (const x of core.rows("SELECT id, data FROM breq WHERE status<>'pending' AND created<?", cut)) { const d = JSON.parse(x.data); if (d.guest && (d.guest.requests || d.guest.email)) { d.guest = { first: d.guest.first, last: d.guest.last, email: '', phone: '', requests: '' }; d.reason = ''; core.sql.exec('UPDATE breq SET data=? WHERE id=?', JSON.stringify(d), x.id); n++; } } core.sql.exec('UPDATE chlog SET msg=? WHERE at<? AND msg<>?', '(cleared)', cut, '(cleared)'); }
  return n;
}
// Removes names, contact details, ID and notes from stays that ended more than N months ago. The money (lines) and the dates stay for the books.
export function eraseOld(core, c, months) {
  const d = new Date(Date.parse(c.bdate + 'T00:00:00Z')); d.setUTCMonth(d.getUTCMonth() - months); const cut = d.toISOString().slice(0, 10); let n = 0;
  for (const x of core.rows("SELECT data FROM res WHERE status IN ('out','cancelled','noshow') AND depart<=?", cut)) {
    const r = JSON.parse(x.data); if (r.erased) continue;
    for (const k of ['first', 'addr1', 'addr2', 'city', 'state', 'zip', 'country', 'phone', 'email', 'guestId', 'dob', 'vehicle', 'notes', 'requests', 'cardLast4', 'exemptCert']) if (r[k]) r[k] = '';
    r.last = 'ERASED'; r.erased = now(); try { core.sql.exec('DELETE FROM guestfiles WHERE res=?', r.id); } catch (e) { /* no photos */ } r.history = [{ at: now(), by: 'timer', what: 'Guest details erased (older than ' + months + ' months)' }]; core.putRes(r); n++;
  }
  if (n) { core.log('timer', 'erased guest details on ' + n + ' old stays'); RU.setLog(core, TIMER, 'Privacy and Data', 'Guest details erased', '', n + ' stays'); }
  return n;
}
const cleanPicsJob = (core, c, ms) => { const t = localParts(core.hotelTz, ms); if (core.kv('lastPicClean', '') === t.date) return 0; core.setKv('lastPicClean', t.date); return pcCleanup(core, c); };
// Once a day, after check-in time: tell the Alerts list if rooms are still dirty.
function dirtyJob(core, c, ms) {
  const t = localParts(core.hotelTz, ms); if (core.kv('nfDirty', '') === c.bdate || t.date !== c.bdate || t.time < (c.checkinTime || '15:00')) return 0;
  const st = core.roomState(), rooms = (c.rooms || []).map(r => r.no).filter(no => ((st[no] || {}).cond || 'C') === 'D'); core.setKv('nfDirty', c.bdate); if (!rooms.length) return 0;
  core.note('alerts', 'Housekeeping', '', rooms.length + ' room' + (rooms.length > 1 ? 's are' : ' is') + ' still dirty after check-in time: ' + rooms.slice(0, 12).join(', ') + (rooms.length > 12 ? ' and more' : '') + '.'); return 1;
}
const JOBS = [['release', releaseJob], ['dirty', dirtyJob], ['audit', auditJob], ['requests', holdJob], ['reminders', remindJob], ['owes', owesJob], ['welcome', preJob], ['privacy', retentionJob], ['pictures', cleanPicsJob], ['nightlyCopy', nightlyJob]];
// Called by the hotel's 15-minute timer after the calendar links are read. ms = now (tests pass a pretend time). Returns { mails, done }.
// Hotels that never chose are switched to the new default (automatic audit ON) once. A hotel that saved its own choice (it is in the change history) keeps it.
export function migrateAutoAudit(core) {
  if (core.kv('autoAuditOn', null)) return; const c = core.kv('config', null); if (!c) return; const A = c.rules && c.rules.audit;
  if (A && A.auto === false && !core.rows('SELECT 1 x FROM setlog WHERE area=? AND key=? LIMIT 1', 'Night Audit Rules', 'Run the night audit automatically').length) {
    A.auto = true; core.setKv('config', c); RU.setLog(core, { username: 'system', role: 'system' }, 'Night Audit Rules', 'Run the night audit automatically', 'Off', 'On');
  }
  core.setKv('autoAuditOn', { at: now() });
}
// Owner, Dec 6 2026: the automatic night audit runs at 6:00 in the morning instead of 3:00, at every hotel. Once per hotel: a hotel still on
// the old 3:00 (or that never saved a time) moves to 6:00; a hotel that picked its own different time keeps it. The change is in the history.
export function migrateAuditTime6(core) {
  if (core.kv('auditTime6', null)) return; const c = core.kv('config', null); if (!c) return;
  const A = c.rules && c.rules.audit; if (A && A.autoTime === '03:00') { A.autoTime = '06:00'; core.setKv('config', c); RU.setLog(core, { username: 'system', role: 'system' }, 'Night Audit Rules', 'Run it at', '03:00', '06:00'); }
  core.setKv('auditTime6', { at: now() });
}
export function cronTick(core, hotel, ms) {
  ms = ms || core.clock(); try { migrateAutoAudit(core); } catch (e) { /* the next run tries again */ } try { migrateAuditTime6(core); } catch (e) { /* the next run tries again */ } core.hotelTz = (hotel && hotel.tz) || core.hotelTz || 'America/New_York'; const mails = [], done = [], pushes = []; if (!core.kv('config', null)) return { mails, done, pushes };
  for (const [name, fn] of JOBS) { try { const n = fn(core, core.cfg(), ms, mails, pushes); if (n) done.push(name + ':' + n); } catch (e) { core.log('timer', name + ' failed: ' + String(e && e.message || e).slice(0, 150)); } }
  return { mails, done, pushes };
}
// Owner, Dec 11 2026: every 3 hours, check which checked-in rooms still owe money and ping staff phones, so a missed payment never slips through. The red bar at the top of every screen (oweBar in app.js) already shows it live and clears itself when paid; this is the recurring nudge for people who are not looking at the screen.
function owesJob(core, c, ms, mails, pushes) {
  const EVERY = 3 * 3600e3; const last = +core.kv('owesLast', 0) || 0; if (ms - last < EVERY) return 0; core.setKv('owesLast', ms);
  const owe = core.rows("SELECT data FROM res WHERE status='inhouse'").map(x => JSON.parse(x.data)).map(r => ({ room: r.room, last: r.last, bal: core.balance(r.id) })).filter(r => r.bal > 0).sort((a, b) => b.bal - a.bal);
  if (!owe.length) return 0;   // the live red bar on screen (oweBar in app.js) is the desktop reminder; this job only pings phones every 3 hours
  const list = owe.slice(0, 8).map(r => (r.room ? 'Room ' + r.room : (r.last || 'A guest')) + ' (' + usd(r.bal) + ')').join(', ') + (owe.length > 8 ? ', and ' + (owe.length - 8) + ' more' : '');
  const text = (owe.length === 1 ? '1 room still owes money: ' : owe.length + ' rooms still owe money: ') + list + '. Collect the payment.';
  if (pushes) pushes.push({ act: 'send', from: 'Payment due', text, todo: true });
  return owe.length;
}

/* ---------- e-mails ---------- */
const fill = (tpl, v) => String(tpl).replace(/\{(guest|hotel|conf|arrive|depart|amount|info)\}/g, (m, k) => v[k] == null ? '' : v[k]);
export function infoBlock(c) { const G = R(c).guestinfo, L = []; if (G.wifiName) L.push('Wi-Fi: ' + G.wifiName + (G.wifiPass ? ' (password ' + G.wifiPass + ')' : '')); if (G.breakfast) L.push('Breakfast: ' + G.breakfast); if (G.emergency) L.push('Front desk / emergency: ' + G.emergency); if (G.otherInfo) L.push(G.otherInfo); return L.join('\n'); }
// kind: 'confirm' | 'pre' | 'pay' | 'charge'. Returns the mail to send (or null when there is no e-mail address).
export function guestMail(core, c, r, kind, extra) {
  const M = R(c).messages, G = R(c).guestinfo, name = (r.first ? r.first + ' ' : '') + r.last, info = (G.infoWhere === 'mail' || G.infoWhere === 'both' || kind === 'pre') && (!G.infoGuaranteed || isGuaranteed(r)) ? infoBlock(c) : '';
  const v = { guest: name, hotel: c.name, conf: r.conf, arrive: r.arrive, depart: r.depart, amount: extra && extra.amount != null ? usd(extra.amount) : '', info };
  const tpl = { confirm: M.tplConfirm, pre: M.tplPre, pay: M.tplPay, charge: M.tplCharge }[kind];
  const std = { pre: 'Dear ' + name + ',\n\nWe look forward to welcoming you at ' + c.name + ' on ' + r.arrive + '. Check-in is from ' + t12(c.checkinTime) + '.\n' + (info ? '\n' + info + '\n' : ''), pay: 'Dear ' + name + ',\n\nA payment of ' + (extra ? usd(extra.amount) : '') + ' is due for your stay at ' + c.name + ' (confirmation ' + r.conf + ', ' + r.arrive + ' to ' + r.depart + '). Please call the hotel to pay by card. Never send a card number by e-mail.\n', charge: 'Dear ' + name + ',\n\nA charge of ' + (extra ? usd(extra.amount) : '') + ' was posted to your room at ' + c.name + (extra && extra.what ? ' (' + extra.what + ')' : '') + '.\n' }[kind];
  const body = tpl ? fill(tpl, v) + (info && !/\{info\}/.test(tpl) ? '\n\n' + info : '') + '\n' : std;
  const subject = { pre: 'Your stay at ' + c.name + ' · ' + r.conf, pay: 'Payment request · ' + c.name + ' · ' + r.conf, charge: 'A charge on your room · ' + c.name, confirm: 'Reservation confirmation ' + r.conf + ' · ' + c.name }[kind];
  return sendTo(c, r.email, subject, body);
}

/* ---------- prices: limits, demand pricing, a rate changed after nights were charged ---------- */
export function rateSnapshot(core, r) { const o = {}; for (let d = r.arrive; d < r.depart; d = addDays(d, 1)) o[d] = core.nightRate(r, d); return o; }
export const occOn = RU.occOn;
// Worked-out nightly rates (not typed, not a group or company rate) are raised when the hotel is busy and kept inside the price limits.
export function priceNights(core, c, r, negotiated) {
  if (r.dayUse || !r.rates || negotiated) return; const P = R(c).pricing, act = P.hurdles.length ? core.activeRes() : [], blks = P.hurdles.length ? core.blocks() : [];
  for (const d of Object.keys(r.rates)) {
    if (d < c.bdate) continue; let v = r.rates[d];
    if (P.hurdles.length) { const h = RU.hurdleAdd(c, occOn(c, act, blks, d, r.id)); if (h.add > 0) v = Math.round(v * (1 + h.add / 100)); if (h.min && v < h.min) v = h.min; }
    const g = RU.guardRange(c, r.type, d); if (g.floor && v < g.floor) v = g.floor; if (g.ceil && v > g.ceil) v = g.ceil; r.rates[d] = v;
  }
}
// A rate typed by hand outside the price limits needs a manager.
export function rateGuard(core, c, me, a, r, isNew) {
  if (me.internal || !r.rateManual || r.dayUse || !(a.rate !== '' && a.rate != null) || !R(c).pricing.guardrails.length) return;
  for (let d = r.arrive; d < r.depart; d = addDays(d, 1)) { const g = RU.guardRange(c, r.type, d), v = r.rate; if ((g.floor && v < g.floor) || (g.ceil && v > g.ceil)) { guard(core, c, me, a, 'guardrail', 'The rate ' + usd(v) + ' is outside this hotel\'s price limits for ' + r.type + ' on ' + d + ' (' + (g.floor ? 'lowest ' + usd(g.floor) : '') + (g.floor && g.ceil ? ', ' : '') + (g.ceil ? 'highest ' + usd(g.ceil) : '') + '). Use it anyway?', { mgr: true }); break; } }
}
// Weekly price not reached: a stay priced with the weekly price (or the short-stay price) that ends shorter than the price needs goes to the price its REAL length earns:
// the weekly price -> the short-stay price (when the type has one and the stay is long enough) or the normal price; the short-stay price -> the normal price.
// Nights already charged get ONE extra room-charge line each (the new price minus the price posted, with the room's taxes); the original lines are never touched.
// A typed rate, a group or company rate, and nights already adjusted are left alone. Nothing is refunded if the guest later stays long enough again.
// A card-priced night is compared with the CARD version of the new price (r.cardNights lists the nights that were priced with the card price).
// `was` = { wk, sp }: the stay was priced weekly / with the short-stay price (a plain true counts as weekly).
export function weeklyPlan(core, c, r, finalDepart, was) {
  const out = { nights: [], amt: 0, tax: 0, min: c.weeklyNights || 7, mid: false };
  const w = was && typeof was === 'object' ? was : { wk: !!was };
  if (!(w.wk || w.sp) || r.rateManual || r.dayUse || !r.rates) return out;
  const t = c.types.find(x => x.code === r.type); out.mid = !!(t && t.mid > 0 && c.midNights >= 2);   // does this hotel use the short-stay price for this room type? (decides the words)
  const total = nightsBetween(r.arrive, finalDepart), keep = Math.floor(total / out.min) * out.min, done = new Set(r.wkAdj || []), card = new Set(r.cardNights || []);   // only nights inside a COMPLETED block keep the weekly price
  for (let d = r.arrive, i = 0; d < finalDepart; d = addDays(d, 1), i++) {
    if (i < keep || done.has(d) || !core.one("SELECT 1 x FROM lines WHERE res=? AND code='RM' AND bdate=? AND par='' AND voided IS NOT 1 AND amount>0", r.id, d)) continue;
    const mid = core.shortNight(c, r.type, total, i), cash = core.rateFor(c, r.type, d, total, i), diff = (card.has(d) ? core.cardUp(c, cash) : cash) - core.nightRate(r, d);
    if (diff > 0) { out.nights.push({ d, diff, to: mid ? 'mid' : 'normal' }); out.amt += diff; out.tax += r.taxExempt ? 0 : taxOnRoom(c, diff); }
  }
  return out;
}
const toWords = (c, kinds) => (kinds.has('mid') ? 'the ' + c.midNights + '-night price' : '') + (kinds.has('mid') && kinds.has('normal') ? ' or ' : '') + (kinds.has('normal') ? 'the daily rate' : '');
export function weeklyFix(core, c, me, a, r, finalDepart, was) {
  const P = weeklyPlan(core, c, r, finalDepart, was); if (!P.nights.length) return false; const k = P.nights.length, kinds = new Set(P.nights.map(n => n.to));
  // A hotel that does not use the short-stay price keeps the old words exactly. With it, the words say what price the nights go to.
  guard(core, c, me, a, 'weeklyEnd', P.mid ? k + (k === 1 ? ' night was' : ' nights were') + ' charged at a price this stay no longer earns, because it is shorter now: ' + (k === 1 ? 'it is' : 'they are') + ' charged at ' + toWords(c, kinds) + '. ' + usd(P.amt + P.tax) + ' will be added. Continue?'
    : k + (k === 1 ? ' night is' : ' nights are') + ' in an unfinished week: ' + (k === 1 ? 'it is' : 'they are') + ' charged at the daily rate. ' + usd(P.amt + P.tax) + ' will be added. Continue?');
  let rs = { name: '', by: me.username }; if (!me.internal) rs = reason(core, c, me, a, 'rateChange');
  for (const n of P.nights) { core.postCharge(r, c, 'RM', n.diff, P.mid ? 'Stay is shorter: night of ' + n.d + ' at ' + (n.to === 'mid' ? 'the ' + c.midNights + '-night price' : 'normal rate') : 'Weekly rate not reached: night of ' + n.d + ' at normal rate', me.username, { rsn: rs.name, appr: rs.by }); (r.wkAdj = r.wkAdj || []).push(n.d); }
  r.history.push({ at: now(), by: me.username, what: (P.mid ? 'Stay is shorter than its price needs: ' + usd(P.amt + P.tax) + ' added for ' + k + ' night' + (k === 1 ? '' : 's') + ' (' + toWords(c, kinds) + ')' : 'Weekly rate not reached: ' + usd(P.amt + P.tax) + ' added for ' + k + ' night' + (k === 1 ? '' : 's') + ' in an unfinished week') + (rs.name ? ' · ' + rs.name : '') });
  return true;
}
// Owner, Dec 16 2026: OFF for every hotel unless Setup ticks it (c.weeklyAutoOn). A guest due out stays a departure until paid / checked out.
// Night audit: a weekly guest whose block is up (leaves tomorrow, not checked out) gets another block at the SAME nightly price, in the same room.
// Returns 'extended', 'blocked' (the room is booked next: nobody is moved, the desk decides) or '' (not a weekly guest / setting off).
export function weeklyExtend(core, c, r, d) {
  if (c.weeklyAutoOn !== true || !r.wk || r.rateManual || r.dayUse || r.status !== 'inhouse' || !r.rates || r.depart !== addDays(d, 1)) return '';
  const n = c.weeklyNights || 7, nd = addDays(r.depart, n), rate = r.rates[r.arrive] != null ? r.rates[r.arrive] : core.nightRate(r, r.arrive);   // the stay's weekly price (first night), not a daily-rate tail night
  if (r.room && core.roomProblem(c, r.room, r.depart, nd, r.id)) { r.wkDue = true; r.history.push({ at: now(), by: 'night audit', what: 'Weekly guest due out: the room is booked next, so the stay was not extended' }); return 'blocked'; }
  for (let x = r.depart; x < nd; x = addDays(x, 1)) r.rates[x] = rate;
  if ((r.cardNights || []).includes(r.arrive)) r.cardNights = r.cardNights.concat(Array.from({ length: n }, (_, k) => addDays(r.depart, k)));   // the same price per night, so the card price carries on too
  r.depart = nd; delete r.wkDue; r.history.push({ at: now(), by: 'night audit', what: 'Weekly stay extended to ' + nd + ' (auto)' }); return 'extended';
}
// An in-house guest's rate changed: ask for a reason code when the hotel keeps a list, and handle nights already charged (keep, credit, or correct each night).
export function rateChangeFix(core, c, me, a, r, old) {
  const nw = rateSnapshot(core, r), diffDates = Object.keys(nw).filter(d => old[d] != null && old[d] !== nw[d]); if (!diffDates.length) return;
  let rs = { name: '', by: me.username }; if (!me.internal) rs = reason(core, c, me, a, 'rateChange');
  r.history.push({ at: now(), by: me.username, what: 'Rate changed ' + usd(old[diffDates[0]]) + ' → ' + usd(nw[diffDates[0]]) + (diffDates.length > 1 ? ' (' + diffDates.length + ' nights)' : '') + (rs.name ? ' · ' + rs.name : '') });
  const mode = R(c).stay.rateChange; if (mode === 'keep') return; const past = diffDates.filter(d => d < c.bdate); let total = 0;
  for (const d of past) { const net = core.one("SELECT COALESCE(SUM(amount),0) n, COUNT(*) k FROM lines WHERE res=? AND code='RM' AND bdate=?", r.id, d); if (!net.k) continue; const diff = nw[d] - net.n; if (!diff) continue; total += diff;
    if (mode === 'correct') core.postCharge(r, { ...c, bdate: d }, 'RM', diff, 'ADJ: Rate corrected for ' + d, me.username, { rsn: rs.name, appr: rs.by }); }
  if (mode === 'credit' && total) core.postCharge(r, c, 'RM', total, 'ADJ: Rate change on nights already charged (' + past[0] + (past.length > 1 ? ' to ' + past[past.length - 1] : '') + ')', me.username, { rsn: rs.name, appr: rs.by });
  if (total) r.history.push({ at: now(), by: me.username, what: (mode === 'credit' ? 'Credited' : 'Corrected') + ' ' + usd(Math.abs(total)) + ' on nights already charged' });
}


/* ---------- money: PINs, limits, approvals, reasons, foreign cash, express laundry ---------- */
// Works out what a payment / refund / adjustment / charge needs before it is posted. Returns what to record on the line.
export function moneyRules(core, c, me, a, k, amt, kind, isPay, refund) {
  const Cs = R(c).cashier, boss = me.can ? !!me.can.money : isBoss(me), out = { amt, comment: clip(a.comment, 150), meta: {}, extra: null };   // me.can.money: Setup > Logins "Refunds and adjustments" (Dec 20 2026)
  if (me.internal) return out;
  const isMoney = kind === 'adjust' || kind === 'payment'; if (isMoney) RU.needOwnPin(core, c, me, a);
  if (kind === 'adjust') {
    const rs = reason(core, c, me, a, 'adjust'); if (rs.name) { out.comment = rs.name + (out.comment ? ' · ' + out.comment : ''); out.meta.rsn = rs.name; } if (rs.by !== me.username) out.meta.appr = rs.by;
    if (!boss && amt > Cs.deskAdjust) { const m = RU.managerPin(core, c, me, mp(a)); if (!m) throw err(403, 'An adjustment above ' + usd(Cs.deskAdjust) + ' needs a manager.', { need: { pin: true, key: 'approve', mgr: true } }); out.meta.appr = m.name; }
    else if (Cs.approval === 'manager' && (!Cs.approvalOver || amt > Cs.approvalOver)) { const who = approval(core, c, me, a, 'adjust', amt); if (who && who !== me.username) out.meta.appr = who; }
    if (!out.comment) throw err(400, 'Type the reason for the adjustment.', { need: { key: 'comment' } });
  } else if (kind === 'payment' && refund) {
    const rs = reason(core, c, me, a, k.code === 'PO' ? 'paidOut' : 'refund'); if (rs.name) { out.comment = rs.name + (out.comment ? ' · ' + out.comment : ''); out.meta.rsn = rs.name; } if (rs.by !== me.username) out.meta.appr = rs.by;
    if (!boss && Cs.refundLimit > 0 && amt > Cs.refundLimit) { const m = RU.managerPin(core, c, me, mp(a)); if (!m) throw err(403, 'A refund above ' + usd(Cs.refundLimit) + ' needs a manager.', { need: { pin: true, key: 'approve', mgr: true } }); out.meta.appr = m.name; }
  } else if (kind === 'payment' && a.currency) {
    const cur = R(c).currency.list.find(x => x.code === String(a.currency).toUpperCase()); if (!cur) throw err(400, 'That currency is not on the hotel\'s list (Setup > Foreign Currency).');
    if (k.type !== 'CASH') throw err(400, 'Foreign money is taken as cash only.'); const fx = Math.round(Number(a.foreign) * 100); if (!(fx > 0)) throw err(400, 'Type the amount in ' + cur.code + '.');
    out.amt = Math.round(fx * cur.rate); out.fxMargin = Math.round(out.amt * cur.margin / 100); out.comment = cur.code + ' ' + (fx / 100).toFixed(2) + ' at ' + cur.rate + (out.comment ? ' · ' + out.comment : '');
    if (!(out.amt > 0)) throw err(400, 'That is too small an amount.');
  } else if (kind === 'charge' && a.express && /laundry|valet/i.test(k.name)) { out.amt = Math.round(amt * R(c).fees.laundryExpress / 100); out.comment = 'Express' + (out.comment ? ' · ' + out.comment : ''); }
  return out;
}
// Undo a charge or payment with an opposite line (the original stays on the folio, marked void).
export function voidLine(core, c, me, a) {
  const L = core.one('SELECT * FROM lines WHERE id=?', Number(a.line)); if (!L) throw err(404, 'That line was not found.');
  if (L.voided) throw err(400, 'That line was already voided.'); if (/^VOID:/.test(L.comment || '')) throw err(400, 'A void cannot be voided.'); if (L.par) throw err(400, 'Void the charge itself; its tax is voided with it.');
  const r = core.getRes(L.res), boss = isBoss(me); if (r.status === 'out' && !boss) throw err(403, 'The guest has checked out. A manager must void this.'); if (L.bdate !== c.bdate && !boss) throw err(403, 'Only a manager can void a line from an earlier day.');
  const k = c.codes.find(x => x.code === L.code), pay = !!k && (['CASH', 'CRED', 'AREC', 'GFTCRD'].includes(k.type) || k.type === 'ADMIN' && ['GR', 'PO'].includes(k.code));
  RU.needOwnPin(core, c, me, a); const rs = reason(core, c, me, a, pay ? 'reversal' : 'void'), who = approval(core, c, me, a, 'void', Math.abs(L.amount));
  if (L.code === 'RW') throw err(400, 'A rewards redemption cannot be voided here.');
  const kids = []; for (const x of core.rows('SELECT * FROM lines WHERE res=? AND id>? ORDER BY id LIMIT 8', L.res, L.id)) { if (x.par === L.code && x.id === (kids.length ? kids[kids.length - 1].id : L.id) + 1 && !x.voided) kids.push(x); else break; }   // the tax lines posted right after it
  const note = 'VOID: ' + (rs.name ? rs.name + ' · ' : '') + clip(a.comment, 100); let n = 0;
  for (const x of [L, ...kids]) { core.sql.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user,par,rsn,appr) VALUES(?,?,?,?,?,?,?,?,?,?,?)', x.res, c.bdate, now(), x.code, x.descr, clip(x.par ? '' : note, 200), -x.amount, me.username, x.par || '', clip(rs.name, 60), clip(who && who !== me.username ? who : '', 60)); core.sql.exec('UPDATE lines SET voided=1 WHERE id=?', x.id); n++; }
  r.history.push({ at: now(), by: me.username, what: 'Voided ' + (L.descr || L.code) + ' ' + usd(Math.abs(L.amount)) + (rs.name ? ': ' + rs.name : '') }); core.putRes(r); core.log(me.username, 'void ' + L.code + ' ' + L.amount + ' on ' + r.conf); return { balance: core.balance(r.id), lines: n };
}


// Void the whole folio (owner, Dec 11 2026): one action takes off everything that still stands on a guest's folio: room and other charges,
// their taxes, and every payment (cash, card, deposit refund), so the balance is 0 and revenue, tax and payments all go down by what was on it.
// Each standing line gets its own "VOID:" line dated today (the old line stays, struck out), like voiding the lines one at a time.
// Owner / manager only. A direct-bill line or a rewards redemption on the folio stops it (those are undone in their own screens).
export function voidFolio(core, c, me, a) {
  if (!isBoss(me)) throw err(403, 'Only the owner or a manager can void a whole folio.');
  const r = core.getRes(Number(a.res)), why = clip(String(a.comment || '').trim(), 100); if (!why) throw err(400, 'Type why the folio is voided.');
  RU.needOwnPin(core, c, me, a);
  const all = core.rows('SELECT * FROM lines WHERE res=? ORDER BY id', r.id), kinds = {}; for (const k of c.codes) kinds[k.code] = k.type;
  // a void's own lines are not "standing": the "VOID:" line, and the tax lines posted right after it (they carry no comment)
  const isVoid = new Set(); let vc = ''; for (const x of all) { if (/^VOID:/.test(x.comment || '')) { isVoid.add(x.id); vc = x.code; } else if (vc && x.par === vc && !x.comment && !x.voided) isVoid.add(x.id); else vc = ''; }
  let live = all.filter(x => !x.voided && !isVoid.has(x.id));
  // a line and the "EDIT #n:" line that already took it off cancel each other: mark both done, nothing to post
  const settled = new Set(); for (const e of live) { const m = /^EDIT #(\d+):/.exec(e.comment || ''); if (!m) continue; const o = live.find(x => x.id === Number(m[1]) && !settled.has(x.id)); if (o && o.amount === -e.amount && o.code === e.code) { settled.add(o.id); settled.add(e.id); } }
  live = live.filter(x => !settled.has(x.id)); if (!live.length) throw err(400, 'There is nothing left on this folio to void.');
  if (live.some(x => kinds[x.code] === 'AREC')) throw err(409, 'This folio has a direct-bill line (billed to a company). Take that off in the company account first; nothing was voided.');
  if (live.some(x => x.code === 'RW')) throw err(409, 'This folio has a rewards redemption, which cannot be voided here. Nothing was voided.');
  const note = 'VOID: Whole folio voided · ' + why; let charges = 0, taxes = 0, pays = 0;
  for (const x of live) {
    core.sql.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user,par,rsn,appr) VALUES(?,?,?,?,?,?,?,?,?,?,?)', x.res, c.bdate, now(), x.code, x.descr, clip(x.par ? '' : note, 200), -x.amount, me.username, x.par || '', clip(why, 60), '');
    if (x.par) taxes += x.amount; else if (['CASH', 'CRED', 'GFTCRD', 'ADMIN'].includes(kinds[x.code])) pays += x.amount; else charges += x.amount;
  }
  for (const x of [...live, ...all.filter(y => settled.has(y.id))]) core.sql.exec('UPDATE lines SET voided=1 WHERE id=?', x.id);
  r.history.push({ at: now(), by: me.username, what: 'Whole folio voided (' + live.length + ' lines: charges ' + usd(charges) + ', tax ' + usd(taxes) + ', payments ' + usd(-pays) + '): ' + why }); core.putRes(r);
  core.log(me.username, 'void whole folio ' + r.conf + ' (' + live.length + ' lines)');
  return { balance: core.balance(r.id), lines: live.length, charges, taxes, payments: -pays };
}


// PROTECTED CODE (owner's rule, Dec 20 2026): the DELETE button on Payments by Type and the master's on/off switch for it (masterGate below)
// must not be changed, removed or bypassed without the owner's OK in so many words — see HANDOFF.md "Protected code".
// Delete a stay for good (owner, Dec 13 2026): the owner asked for a DELETE button beside VOID on the Payments screen
// (Reports > Payments by Type), so a stay put in by mistake, or money typed in that was never taken, can be taken out completely.
// The reservation, its folio lines (charges, taxes and every payment), its card-terminal records and the guest's files and messages are
// removed: the guest is in no list and no report, and room revenue, tax and payments go down by what was on the folio. Nothing is kept and
// nothing can be put back (Setup > Backup keeps the hotel's nightly copy). Owner / manager only; the confirmation number, why, and the
// person's own PIN are asked for. Refused, to be undone in their own screens first: a guest still checked in, a folio billed to a company,
// a rewards redemption, and a card charge the terminal approved (the money really moved; void or refund it on the terminal first).
export function deleteStay(core, c, me, a) {
  if (me.role !== 'owner') throw err(403, 'Only the owner can delete a stay.');   // owner only (owner asked Claude, Dec 13 2026: managers must not delete stays)
  const r = core.getRes(Number(a.res));
  if (r.status === 'inhouse') throw err(400, 'This guest is checked in. Check the guest out first, then delete the stay.');
  const typed = String(a.confirm == null ? '' : a.confirm).trim().toUpperCase();
  if (!(typed && (typed === String(r.conf || '').toUpperCase() || (a.multi && typed === 'DELETE')))) throw err(400, 'Type the confirmation number to confirm.');
  const why = clip(String(a.reason || '').trim(), 100); if (!why) throw err(400, 'Type why the stay is deleted.');
  RU.needOwnPin(core, c, me, a);
  if (core.one('SELECT 1 x FROM ar WHERE res=? LIMIT 1', r.id)) throw err(409, 'This stay is billed to a company. Take that off in the company account first; nothing was deleted.');
  const kinds = {}; for (const k of c.codes) kinds[k.code] = k.type;
  const L = core.rows('SELECT code, par, amount FROM lines WHERE res=?', r.id);
  if (L.some(x => x.code === 'RW')) throw err(409, 'This stay has a rewards redemption. Take that off in the Rewards screen first; nothing was deleted.');
  if (core.one("SELECT 1 x FROM cardtx WHERE res=? AND status IN ('approved','partial','waiting') LIMIT 1", r.id)) throw err(409, 'This stay has a card charge the card terminal approved. Void or refund it on the terminal first; nothing was deleted.');
  let charges = 0, taxes = 0, pays = 0;
  for (const x of L) { if (x.par) taxes += x.amount; else if (['CASH', 'CRED', 'AREC', 'GFTCRD', 'ADMIN'].includes(kinds[x.code])) pays += x.amount; else charges += x.amount; }
  for (const q of ['DELETE FROM lines WHERE res=?', 'DELETE FROM cardtx WHERE res=?', 'DELETE FROM gthreads WHERE res=?']) core.sql.exec(q, r.id);
  core.dropRes(r);   // the reservation, its pre-check-in files and the guest's photos; and the rooms go back on sale for the booking sites
  core.log(me.username, 'deleted stay ' + (r.conf || r.id) + ': ' + why);
  return { conf: r.conf || '', lines: L.length, charges, taxes, payments: -pays };
}

/* ---------- company accounts: credit policy, who pays what, payments ---------- */
export function creditCheck(core, c, me, a, co, amt) {
  const mode = R(c).billing.creditControl; if (mode === 'off' || me.internal) return;
  const over = co.limit > 0 && core.arBalance(co.id) + amt > co.limit, od = overdue(core, c, co); if (!over && !(od.amount > 0)) return;
  const why = ((over ? co.name + ' would go over its credit limit of ' + usd(co.limit) + '.' : '') + (od.amount > 0 ? ' ' + co.name + ' has ' + usd(od.amount) + ' past its due date (since ' + od.oldest + ').' : '')).trim();
  if (mode === 'block') throw err(409, why + ' This hotel does not allow posting to this account.');
  if (mode === 'warn') { guard(core, c, me, a, 'credit', why + ' Post it anyway?'); return; }
  if (!isBoss(me)) throw err(409, why + ' A manager can post it.');
}
// How much of this guest's folio the company may be billed (its rule: everything, room and tax only, or room, other charges and tax).
export function corpLimit(core, c, r, co) {
  const mode = co.pays || R(c).billing.corpBilling; if (mode === 'all') return Infinity;
  const kinds = {}; for (const k of c.codes) kinds[k.code] = k.type; let ok = 0;
  for (const l of core.rows('SELECT code, amount FROM lines WHERE res=?', r.id)) { const k = kinds[l.code], isTax = c.taxes.some(t => t.code === l.code); if (isTax || k === 'ROOM' || (mode === 'roomMisc' && (k === 'MISC' || k === 'ADMIN') && l.amount > 0)) ok += l.amount; }
  const billed = core.one("SELECT COALESCE(SUM(amount),0) n FROM ar WHERE res=? AND kind='invoice'", r.id).n; return Math.max(0, ok - billed);
}
export function companyPayRule(core, c, me, a) { if (R(c).billing.pinPay && !isBoss(me) && !me.internal) { const m = RU.managerPin(core, c, me, mp(a)); if (!m) throw err(403, 'A manager PIN is needed to record a company payment.', { need: { pin: true, mgr: true, key: 'approve' } }); return m.name; } return ''; }

/* ---------- cashier shifts and bills ---------- */
export function shiftOpenCash(c, a) { return a && a.cash != null && a.cash !== '' ? null : R(c).billing.pettyCash; }
export function tillCheck(core, c, me, a, overShort) {
  const lim = R(c).cashier.tillVariance; if (!(lim > 0) || Math.abs(overShort) <= lim || isBoss(me)) return null;
  return guard(core, c, me, a, 'till', 'The till is ' + usd(Math.abs(overShort)) + (overShort < 0 ? ' short' : ' over') + ', more than the ' + usd(lim) + ' allowed. A manager must close this shift.', { mgr: true, reason: true });
}
export const billFooter = c => R(c).billing.invoiceFooter || '';
// First day of the financial year that contains a date (Setup > Accounts and Invoices > Financial year).
export function fyStartOf(c, d) { const m = R(c).billing.fyStart || 1, y = +d.slice(0, 4), mo = +d.slice(5, 7), yy = mo >= m ? y : y - 1; return yy + '-' + String(m).padStart(2, '0') + '-01'; }


/* ---------- housekeeping: condition changes and deadlines ---------- */
const PRIO = ['urgent', 'high', 'medium', 'low'];
// A room's condition is being changed (C Clean, D Dirty). Keeps the history the "disagreement" numbers read.
export function condChange(core, c, me, rooms, cond) {
  const st = core.roomState();
  for (const no of rooms) {
    const f0 = (st[no] || {}).cond || 'C', from = f0 === 'R' ? 'C' : f0; if (from === cond) continue;   // two states now: Clean / Dirty
    core.sql.exec('INSERT INTO hklog(at,bdate,room,from_c,to_c,user,kind) VALUES(?,?,?,?,?,?,?)', now(), c.bdate, no, from, cond, me.username, 'change');
  }
}
export function caseNote(core, c, me, room) { if (R(c).hkrules.caseOn) core.sql.exec('INSERT INTO hklog(at,bdate,room,from_c,to_c,user,kind) VALUES(?,?,?,?,?,?,?)', now(), c.bdate, room, 'D', 'in', me.username, 'case'); }   // checked in to a room housekeeping had not finished
// When a room should be ready: minutes to clean (+ minutes to check it when inspections are on) after the moment it is freed.
export const readyDue = (c, ms) => ms + (R(c).hkrules.cleanMin + (R(c).hkrules.inspect ? R(c).hkrules.inspectMin : 0)) * 6e4;
export function hkStats(core, c, q) {
  const from = isDate(q.from) ? q.from : addDays(c.bdate, -30), to = isDate(q.to) ? q.to : c.bdate, rows = core.rows('SELECT * FROM hklog WHERE bdate>=? AND bdate<=? ORDER BY id', from, to), by = {};
  let pass = 0, fail = 0, cases = 0; for (const x of rows) { if (x.kind === 'pass' || x.kind === 'fail') { const u = by[x.user] = by[x.user] || { user: x.user, pass: 0, fail: 0 }; if (x.kind === 'pass') { pass++; u.pass++; } else { fail++; u.fail++; } } else if (x.kind === 'case') cases++; }
  return { from, to, on: { passRate: R(c).hkrules.passRateOn && R(c).hkrules.inspect, cases: R(c).hkrules.caseOn }, pass, fail, passRate: pass + fail ? Math.round(pass / (pass + fail) * 1000) / 10 : null, cases, people: Object.values(by), caseRows: rows.filter(x => x.kind === 'case').map(x => ({ room: x.room, bdate: x.bdate, user: x.user, from: x.from_c, to: x.to_c })) };
}
// Work orders and guest requests get a priority and a deadline from the minutes set above.
export function woMeta(c, a, createdAt) {
  const H = R(c).hkrules, kind = a.kind === 'request' ? 'request' : 'task', prio = PRIO.includes(String(a.prio)) ? a.prio : 'medium', mins = H[(kind === 'request' ? 'rq' : 'dl') + prio[0].toUpperCase() + prio.slice(1)];
  return { kind, prio, due: createdAt + mins * 6e4 };
}


/* ---------- guest e-mail extras, features switched off, privacy at check-out ---------- */
export const mailInfo = (c, r) => { const G = R(c).guestinfo; return (G.infoWhere === 'mail' || G.infoWhere === 'both') && (!G.infoGuaranteed || isGuaranteed(r)) ? infoBlock(c) : ''; };
export const cardInfo = c => { const G = R(c).guestinfo; return G.infoWhere === 'card' || G.infoWhere === 'both' ? infoBlock(c) : ''; };
const MOD = { groupSave: ['groups', 'Groups and room blocks'], groupImport: ['groups', 'Groups and room blocks'], companySave: ['companies', 'Companies and direct bill'], arPay: ['companies', 'Companies and direct bill'], woAdd: ['workOrders', 'Work orders'], woDone: ['workOrders', 'Work orders'], dnrAdd: ['dnr', 'The Do Not Rent list'], dnrRemove: ['dnr', 'The Do Not Rent list'] };
export function moduleGate(c, op, a) {
  const m = MOD[op]; if (m && R(c).modules[m[0]] === false) throw err(403, m[1] + ' ' + (/^The /.test(m[1]) ? 'is' : 'are') + ' turned off at this hotel (Setup > Features).');
  if (R(c).modules.packages === false && op === 'resSave' && a && a.pkg) throw err(403, 'Packages are turned off at this hotel (Setup > Features).');
}
// PROTECTED CODE (owner's rule, Dec 20 2026): do not change this gate or its message without the owner's OK in so many words; see HANDOFF.md "Protected code".
// Features the master switches per hotel (owner, Dec 20 2026). The switch is stored on the hotel's record in the directory
// (hotel-dir.js hotelSave, the master's Edit hotel window), NOT in the hotel's own Setup, so an owner, a manager or the staff cannot see
// or change it. hotel-core.js reads it from the hotel record on every request into core.masterFlags; OFF means the screen hides it and
// the server refuses it, and nothing already saved is deleted.
const MF = { payDelete: 'Delete button in report and then payments by type (cash, Visa, MC, Amex...)' };
const MFOP = { deleteStay: 'payDelete' };
export function masterGate(core, op) {
  const k = MFOP[op]; if (k && core.masterFlags && core.masterFlags[k] === false) throw err(403, MF[k] + ' is not turned on for this hotel. Ask Hotel Desk support.');
}
export function afterCheckOut(c, r, me) {
  if (R(c).privacy.idKeep === 'discard' && (r.guestId || r.dob)) { r.guestId = ''; r.dob = ''; r.history.push({ at: now(), by: me.username, what: 'Guest ID removed at check-out' }); }
}
