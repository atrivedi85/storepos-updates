// Hotel Desk chat: what a card saw, and what its button sets (hotel-actmore.js). A card carries the values it showed as "now"; pressing it sends
// them along (a.chatSeen) and the operation is refused when one of them is no longer true, so a change somebody else made in between is never
// written over. "Undo" is allowed only while the values the card set are still there. Read only.
import { err, addDays } from './hotel-rules.js';

const RES = ['status', 'arrive', 'depart', 'type', 'room', 'rate', 'first', 'last', 'phone', 'email', 'notes', 'requests', 'adults', 'vehicle', 'memberId'];
const STAY = ['arrive', 'depart', 'type', 'room', 'rate'];
const plain = v => v == null || v === false ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v).trim();
// a short mark for a long value (the whole list of dated prices)
const mark = v => { const s = JSON.stringify(v == null ? null : v); let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return s.length + ':' + (h >>> 0).toString(36); };
const money = v => '$' + (Number(v || 0) / 100).toFixed(2);
const nameIn = (core, room) => { const r = core.activeRes().find(x => x.status === 'inhouse' && String(x.room) === String(room)); return r ? (r.last + ',' + (r.first || '')).toLowerCase() : ''; };

// the value of one key as it is now (undefined = a key we do not know: ignored)
function read(core, c, k) {
  const [kind, a, b] = k;
  try {
    if (kind === 'res') return RES.includes(b) ? plain(core.getRes(a)[b]) : undefined;
    if (kind === 'night') return plain(core.nightRate(core.getRes(a), String(b)));
    if (kind === 'bal') return plain(core.balance(Number(a)));
    if (kind === 'line') { const l = core.one('SELECT amount, voided FROM lines WHERE id=?', Number(a)); return l ? l.amount + (l.voided ? ' voided' : '') : 'gone'; }
    if (kind === 'ar') return plain(core.arBalance(Number(a)));
    if (kind === 'member') return plain((core.member(a) || {}).points);
    if (kind === 'price') return c.types.some(t => t.code === a) ? plain(core.rateFor(c, a, String(b))) : 'gone';
    if (kind === 'cfg') return ['rateRules', 'policies'].includes(a) ? mark(c[a]) : ['checkoutTime', 'checkinTime'].includes(a) ? plain(c[a]) : undefined;
    if (kind === 'policy') return plain((c.policies || {})[a]);
    if (kind === 'rules') return plain(((c.rules || {})[a] || {})[b]);
    if (kind === 'hk') return ['hk', 'dnd', 'note'].includes(b) ? plain((core.roomState()[a] || {})[b]) : undefined;
    if (kind === 'wo') return plain((core.woList().find(w => w.id === a) || {}).status);
    if (kind === 'lf') return plain((core.lfList().find(i => i.id === a) || {}).status);
    if (kind === 'grp') return plain((core.groups().find(g => g.id === a) || {}).status);
    if (kind === 'recur') return (core.getRes(a).recur || []).some(v => v.code === b) ? 'yes' : '';
    if (kind === 'who') return nameIn(core, a);
  } catch (e) { return 'gone'; }
  return undefined;
}
const WORD = { res: k => ({ status: 'The reservation\'s status', arrive: 'The arrival date', depart: 'The departure date', type: 'The room type', room: 'The room', rate: 'The nightly rate', first: 'The first name', last: 'The last name', phone: 'The phone number', email: 'The e-mail address', notes: 'The notes', requests: 'The special requests', adults: 'The number of adults', vehicle: 'The vehicle', memberId: 'The rewards member' })[k[2]],
  night: k => 'The rate of the night ' + k[2], bal: () => 'The folio balance', line: () => 'That folio line', ar: () => 'The company\'s balance', member: () => 'The points balance', price: k => 'The ' + ((k[3] || k[1])) + ' price for ' + k[2], cfg: k => ({ rateRules: 'The list of dated prices', policies: 'The hotel\'s policies', checkoutTime: 'Check-out time', checkinTime: 'Check-in time' })[k[1]],
  policy: k => ({ petFee: 'The pet fee', smokingFee: 'The smoking fee', cancelHours: 'Free cancellation', pets: 'The pets rule' })[k[1]] || 'That policy', rules: () => 'That setting', hk: k => 'Room ' + k[1] + ({ hk: ' housekeeper', dnd: ' Do Not Disturb', note: ' housekeeping note' })[k[2]], wo: () => 'That work order', lf: () => 'That lost and found item', grp: () => 'That group block', recur: () => 'The recurring charges', who: k => 'The guest in room ' + k[1] };
const isMoney = k => ['night', 'bal', 'ar', 'price'].includes(k[0]) || k[0] === 'res' && k[2] === 'rate' || k[0] === 'policy' && /Fee$/.test(k[1]);
const say = (k, v) => v === '' ? 'empty' : isMoney(k) && /^-?\d+$/.test(v) ? money(v) : ['cfg', 'line'].includes(k[0]) ? 'changed' : v.length > 40 ? 'something else' : v;

// seen: [[kind, a, b?, value], ...]. -> '' when all still true, else one plain sentence about what changed
export function changed(core, c, seen) {
  const out = [];
  for (const e of Array.isArray(seen) ? seen.slice(0, 200) : []) {
    if (!Array.isArray(e) || e.length < 2) continue; const was = e[e.length - 1], k = e.slice(0, -1), now = read(core, c, k);
    if (now === undefined || now === plain(was)) continue;
    const word = (WORD[k[0]] || (() => ''))(k) || 'Something on this card', a = say(k, plain(was)), b = say(k, now);
    out.push(a === 'changed' || b === 'changed' || a === b ? word + ' was changed' : word + ' was ' + a + ' and is now ' + b);
  }
  return out.slice(0, 3).join('. ') + (out.length ? '.' : '');
}
// the same, as a refusal (hotel-core.js calls this before the operation runs)
export function check(core, c, seen) {
  const d = changed(core, c, seen); if (d) throw err(409, 'This changed since the card was made. ' + d + ' Nothing was saved.', { stale: true });
}

const nightsOf = (core, c, type, from, to) => { const out = []; for (let d = from, i = 0; d < to && i < 62; d = addDays(d, 1), i++) out.push(['price', type, d]); return out; };
const fill = (core, c, keys) => keys.map(k => [...k, read(core, c, k)]).filter(e => e[e.length - 1] !== undefined);
// what a card that runs this operation has shown as "now"
export function seenOf(core, c, op, a) {
  let k = [];
  if (op === 'resSave' && a.id) { const f = Object.keys(a).filter(x => RES.includes(x)); k = [...new Set(['status', ...f, ...(f.some(x => STAY.includes(x)) ? STAY : [])])].map(x => ['res', a.id, x]); }
  else if ((op === 'resSave' || op === 'walkIn') && !a.rate) k = nightsOf(core, c, a.type, a.arrive || c.bdate, a.depart);
  else if (op === 'checkOut') k = [['res', a.id, 'status'], ['res', a.id, 'room'], ['res', a.id, 'depart'], ['bal', a.id]];
  else if (['checkIn', 'undoCheckIn', 'undoCheckOut', 'cancel', 'noShow', 'reinstate'].includes(op)) k = [['res', a.id, 'status'], ['res', a.id, 'room']];
  else if (op === 'recheck') k = [['res', a.id, 'status'], ['res', a.id, 'room'], ['bal', a.id]];
  else if (op === 'nightRateSet') k = [['res', a.id, 'status'], ['night', a.id, a.on]];
  else if (op === 'post') k = [['res', a.res, 'status'], ...(a.kind === 'payment' ? [['bal', a.res]] : [])];
  else if (op === 'voidLine') { const l = core.one('SELECT res FROM lines WHERE id=?', a.line); k = [['line', a.line], ...(l ? [['bal', l.res]] : [])]; }
  else if (op === 'lineEdit') k = [['line', a.id], ['bal', a.res]];
  else if (op === 'arPay') k = [['ar', a.company]];
  else if (op === 'memberAdjust') k = [['member', a.id]];
  else if (op === 'memberLink' || op === 'memberUnlink') k = [['res', a.res, 'memberId']];
  else if (op === 'recurAdd') k = [['recur', a.id, a.code]];
  else if (op === 'recurRemove') { const v = (core.getRes(a.id).recur || [])[a.index]; if (v) k = [['recur', a.id, v.code]]; }
  else if (op === 'hkSet') k = ['hk', 'dnd', 'note'].filter(x => x in a).map(x => ['hk', a.room, x]);
  else if (op === 'woDone') k = [['wo', a.id]];
  else if (op === 'lfSave' && a.id) k = [['lf', a.id]];
  else if (op === 'groupSave' && a.id) k = [['grp', a.id]];
  else if (op === 'rulesSave') k = Object.keys(a.values || {}).map(x => ['rules', a.page, x]);
  else if (op === 'configSave') k = Object.keys(a.config || {}).map(x => ['cfg', x]);
  return fill(core, c, k);
}
// what will be true after the operation (checked before an "undo")
export function setsOf(core, c, op, a) {
  const S = (...e) => e.map(x => [...x.slice(0, -1), plain(x[x.length - 1])]);
  if (op === 'resSave' && a.id) return S(...Object.keys(a).filter(x => RES.includes(x)).map(x => ['res', a.id, x, a[x]]));
  if (op === 'walkIn') return S(['who', a.room, (a.last + ',' + (a.first || '')).toLowerCase()]);
  const status = { checkIn: 'inhouse', checkOut: 'out', cancel: 'cancelled', noShow: 'noshow', undoCheckIn: 'reserved', undoCheckOut: 'inhouse', reinstate: 'reserved' }[op];
  if (status) return S(['res', a.id, 'status', status]);
  if (op === 'nightRateSet') return S(['night', a.id, a.on, a.rate]);
  if (op === 'rulesSave') return S(...Object.entries(a.values || {}).map(([k, v]) => ['rules', a.page, k, v]));
  if (op === 'memberAdjust') return S(['member', a.id, (core.member(a.id) || {}).points + a.points]);
  if (op === 'memberLink') return S(['res', a.res, 'memberId', a.member]);
  if (op === 'memberUnlink') return S(['res', a.res, 'memberId', '']);
  if (op === 'recurRemove') { const v = (core.getRes(a.id).recur || [])[a.index]; return v ? S(['recur', a.id, v.code, '']) : []; }
  if (op === 'hkSet') return S(...['hk', 'dnd', 'note'].filter(x => x in a).map(x => ['hk', a.room, x, a[x]]));
  if (op === 'lfSave' && a.id) return S(['lf', a.id, a.status]);
  if (op === 'groupSave' && a.id) return S(['grp', a.id, a.status]);
  return [];
}
