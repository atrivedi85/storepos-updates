// Hotel Desk: Ask Hotel Desk DOES the job (owner, Dec 4: "so people don't have to type so much").
// A person types or says "check out 202", "refund $40 to the Visa on 108", "add a $10 pet fee every night on 214", "move 112 to 115",
// "extend 108 two nights", "214 and 215 clean", "put 301 out of order 3 days, leak", "cancel the reservation for Smith", "check in Jones".
// THIS FILE NEVER CHANGES ANYTHING. It reads the sentence (plain rules first, the AI PC only when the rules do not understand it), finds the guest,
// and builds a CARD: what will happen, any warning, and the ordinary operation (op name + its arguments) that the person's own Confirm button runs.
// The Confirm button calls the same op the screens use, so every rule of the hotel (who may do it, balances, dirty rooms, Do Not Rent ...) still applies.
import { sellRank, isOnlineRes } from './hotel-ari.js';
import { addDays, clip, err } from './hotel-rules.js';
import { typeMatch } from './hotel-types.js';
import { recheck as recheckIn } from './hotel-recheck.js';

export const ACTIONS = ['check_in', 'check_out', 'extend', 'move', 'post_charge', 'take_payment', 'refund', 'room_status', 'out_of_order', 'cancel_res', 'no_show', 'recheck'];   // recheck = Check Out & Re-Check In (hotel-recheck.js), Dec 13 2026
const money = n => (n < 0 ? '-' : '') + '$' + (Math.abs(n) / 100).toFixed(2);
const WN = { one: 1, a: 1, an: 1, another: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, thirty: 30 };
const lc = s => ' ' + String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9$.#' -]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
const amt = t => { const m = /\$\s*(\d{1,5}(?:\.\d{1,2})?)\b/.exec(t) || /\b(\d{1,5}(?:\.\d{1,2})?) ?(?:dollars|bucks|usd)\b/.exec(t); return m ? Math.round(parseFloat(m[1]) * 100) : 0; };
const num = (t, re) => { const m = re.exec(t); if (!m) return 0; return /^\d+$/.test(m[1]) ? +m[1] : WN[m[1]] || 0; };
const N = '(\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|thirty|a|an|another)';

// "check out 202" -> { action: 'check_out', room: '202' } ; null when the rules cannot tell
// An order with no room (and no name where a name is enough) is not taken as an order: "refunds this week" is a question for the reports.
export function parseLocal(text, c) { const x = parse0(text, c); if (!x) return null; const needRoom = ['extend', 'move', 'post_charge', 'take_payment', 'refund'].includes(x.action), byName = ['check_in', 'check_out', 'cancel_res', 'no_show', 'recheck'].includes(x.action);
  if (needRoom && !x.room && !(x.action === 'take_payment' && /\b(collect(?:ed)?|took|paid|payment)\b/.test(lc(text)))) return null; /* "I collected the payment" with no room (or a wrong one): ask for the room, keep the order */ if (byName && !x.room && !x.name) return null; if (['room_status', 'out_of_order'].includes(x.action) && !(x.rooms || []).length) return null; return x; }
function parse0(text, c) {
  const t = lc(text), rooms = new Map((c.rooms || []).map(r => [String(r.no).toLowerCase(), String(r.no)]));
  const roomList = s => { const out = []; for (const m of String(s).replace(/\b(?:ending(?: in)?|last 4|last four|x+|\.\.\.|…)\s*\d{4}\b/g, ' ').matchAll(/#?\b([a-z]?\d{1,4}[a-z]?)\b/g)) { const no = rooms.get(m[1]); if (no && !out.includes(no)) out.push(no); } return out; };
  const after = (re) => { const m = re.exec(t); return m ? roomList(m[1])[0] || '' : ''; };
  const allRooms = roomList(t.replace(/\$\s*\d+(\.\d+)?/g, ' ').replace(/\b\d+(\.\d+)? ?(dollars|bucks|nights?|days?|weeks?)\b/g, ' '));
  const room1 = allRooms[0] || '';
  const pw = payWord(t, c), cw = chargeWord(t, c);
  const last4 = (/\b(?:ending(?: in)?|last 4|last four|x+|\.\.\.|…)\s*(\d{4})\b/.exec(t) || [])[1] || (pw && pw !== '?card' ? ((new RegExp('(?:visa|master ?card|mc|amex|american express|discover|card)\\W+(\\d{4})\\b').exec(t) || [])[1] || '') : '');
  // money without a $ ("202 paid 120 cash"): a number that is not the room, not the card's last 4 and not a count of nights
  const loose = () => { const nums = [...t.matchAll(/(?<![\w.$])(\d{1,5}(?:\.\d{1,2})?)(?![\w.])/g)].map(m => m[1]).filter(n => n !== room1 && n !== last4 && !rooms.has(n.toLowerCase())); const n = nums.find(x => !new RegExp('\\b' + x.replace('.', '\\.') + ' (?:nights?|days?|weeks?|devices?|people|adults?)\\b').test(t)); return n ? Math.round(parseFloat(n) * 100) : 0; };
  const money = () => amt(t) || loose();
  const days = () => num(t, new RegExp(N + ' (?:more |extra )?(?:nights?|days?)')) || (num(t, new RegExp(N + ' (?:more |extra )?weeks?')) * 7);
  // "check out and check back in 105 and move the deposit", "re-check in 105 for 7 nights", "recheck 105, $30 damage, keep the deposit on the old folio"
  { const CO = /\bcheck(?:ed|ing|s)?[ -]?out\b/, CI = /\bcheck(?:ed|ing|s)?[ -]?(?:(?:them|him|her|it) )?(?:back |right back |again )?in\b|\bback in\b/;
    if (/\bre-? ?check(?:ed|ing|s)?(?:[ -]?in)?\b/.test(t) || (CO.test(t) && CI.test(t)) || /\bnew folio\b/.test(t)) {
      const keep = /\b(?:do ?n'?t|do not|no need to|without|not) (?:\w+ ){0,2}(?:mov|transfer|carry)|\b(?:leave|keep) (?:\w+ ){0,3}(?:deposit|credit|balance)(?: \w+){0,3} (?:on|in|with) (?:the )?old\b|\bnew deposit\b/.test(t);
      return { action: 'recheck', room: room1, name: room1 ? '' : nameIn(t.replace(/\b(?:and|then|back|again|new|folio|deposit|move|transfer|the|re-?check(?:ed|ing)?|in|out)\b/g, ' ')), nights: days(), move: !keep, amount: /\bdamag|\bbroke/.test(t) ? amt(t) : 0 }; } }
  // room status: "214 clean", "mark 214 and 215 dirty", "rooms 301-305 ready"
  let m = /\b(clean|dirty|ready|inspected)\b/.exec(t);
  if (m && allRooms.length && !/\b(check|refund|charge|fee|payment|pay|paid)\b/.test(t) && !/\bcleaning fee|deep clean\b/.test(t)) return { action: 'room_status', rooms: allRooms, cond: { clean: 'C', dirty: 'D', ready: 'R', inspected: 'R' }[m[1]] };
  if ((/\bout of order\b|\booo\b|\bblock(?:ed)?\b|\bmaintenance\b|\bbroken\b|\brepair\b/.test(t)) && allRooms.length && !money()) { const d = days() || 1; const why = (/\b(?:because|reason|,|-)\s+([a-z][a-z ,'-]{2,60})$/.exec(t.trim()) || /\bfor ([a-z][a-z ,'-]{2,60})$/.exec(t.trim()) || [])[1] || (/\bmaintenance\b/.test(t) ? 'maintenance' : ''); return { action: 'out_of_order', rooms: allRooms, days: d, reason: why.replace(/\b\d+ (days?|nights?|weeks?)\b/g, '').trim() }; }
  if (/\bno ?show\b|\bdid ?n'?t show\b|\bdid not show\b|\bnever (?:showed|came|arrived)\b/.test(t)) return { action: 'no_show', room: room1, name: room1 ? '' : nameIn(t) };
  if (/\bcancel\b/.test(t) && !/\b(including|incl|with|show|list|all)\b/.test(t)) return { action: 'cancel_res', room: room1, name: room1 ? '' : nameIn(t), reason: (/\b(?:because|reason)\s+(.+)$/.exec(t.trim()) || [])[1] || '' };
  // money first: a charge or a payment can contain words like "late checkout" or "check"
  if (/\brefund|\bgive (?:\w+ ){0,3}(?:back|deposit back)\b|\bmoney back\b|\bpay (?:\w+ )?back\b|\bdeposit back\b|\breturn (?:the |their |his |her )?deposit\b/.test(t)) return { action: 'refund', room: room1, amount: money(), method: pw || '', last4 };
  if (cw && (money() || /\b(fee|charge|post|add)\b/.test(t)) && !/\b(paid|pays|payment)\b/.test(t)) return { action: 'post_charge', room: room1, amount: money(), code: cw, note: /\bsmok/.test(t) && !(c.codes || []).some(k => k.code === cw && /smok/i.test(k.name)) ? 'Smoking fee' : '', recurring: /\b(every (night|day)|nightly|per night|a night|each night|daily|recurring|per day|a day)\b/.test(t) };
  if ((/\b(payment|paid|pays|pay|deposit|collect|collected|take|took|received)\b/.test(t) && (money() || pw)) || (pw && pw !== '?card' && amt(t)) || /\b(?:collect(?:ed)?|took|received|got)\b(?: \w+){0,3} (?:money|payment|the balance)\b|\bpost (?:the |a |his |her |their )?payment\b/.test(t)) return { action: 'take_payment', room: room1, amount: money(), method: pw, last4 };
  if (/\b(fee|charge|post|add)\b/.test(t) && amt(t) && !/\bnights?\b/.test(t)) return { action: 'post_charge', room: room1, amount: amt(t), code: cw, recurring: /\b(every (night|day)|nightly|per night|a night|each night|daily|recurring)\b/.test(t) };
  if (/\bcheck(?:ed|ing|s)?[ -]?out\b|\bcheck (?:room )?#?[a-z]?\d+[a-z]? out\b|\bcheck \w+ out\b|\b(?:is |has )?(?:leaving|left|departing|departed|gone)\b|^ c\/?o\b/.test(t)) return { action: 'check_out', room: room1, name: room1 ? '' : nameIn(t) };
  if (/\bcheck(?:ed|ing|s)?[ -]?in\b|\bcheck (?:them|him|her|\w+) in\b|\b(?:is|are) here\b|\b(?:has )?arrived\b|\bjust got here\b/.test(t)) return { action: 'check_in', room: room1, name: room1 ? '' : nameIn(t) };
  if (/\b(move|moving|switch|transfer|change room|room change|upgrade|downgrade|into)\b/.test(t)) { const to = after(/\b(?:to|into) (?:room )?(#?[a-z]?\d{1,4}[a-z]?)\b/); const from = allRooms.find(r => r !== to) || ''; const toType = to ? '' : typeMatch(t.replace(/#?\b[a-z]?\d{1,4}[a-z]?\b/g, ' '), c); if (from || to) return { action: 'move', room: from, to, toType }; }   // "move 112 to an NKS": any free room of that type
  const wd = /\b(?:till|until|to|through|thru) (monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.exec(t);
  if (/\b(extend|extra nights?|more nights?|another night|one more night|stay(?:ing)? (?:longer|another|\d+ more|one more|two more|till|until|through)|add (?:a |another |more )?(?:\d+ |one |two |three |four |five |six |seven )?(?:more )?nights?|add (?:a |another )?(?:week|day)|wants? (?:\w+ )?(?:more|another|extra) (?:nights?|days?|weeks?))\b/.test(t) || (wd && /\bstay/.test(t))) {
    if (wd) return { action: 'extend', room: room1, until: wd[1] };
    const n = days() || (/\banother night\b|\bone more night\b/.test(t) ? 1 : 0) || 1; return { action: 'extend', room: room1, nights: n }; }
  return null;
}
const STOP = new Set('the a an for of to in out on reservation guest guests room please check them him her mr mrs ms miss is are and with who that this cancel no show noshow named name called leaving going gone now'.split(' '));
function nameIn(t) { const w = t.trim().split(' ').filter(x => /^[a-z][a-z'-]{1,}$/.test(x) && !STOP.has(x)); return w.slice(-2).join(' '); }
// a payment type named in the sentence -> its code ('' when none)
function payWord(t, c) {
  const pays = (c.codes || []).filter(k => ['CASH', 'CRED'].includes(k.type) && !['GR', 'PO'].includes(k.code) && !k.inactive);
  const ALIAS = { visa: /\bvisa\b/, mc: /\bmaster ?card\b|\bmc\b/, amex: /\bamex\b|\bamerican express\b/, disc: /\bdiscover\b/, cash: /\bcash\b/, check: /\bcheck\b(?! (in|out))/ };
  for (const k of pays) { const n = k.name.toLowerCase(); for (const [a, re] of Object.entries(ALIAS)) if (re.test(t) && (n.includes(a === 'mc' ? 'master' : a === 'disc' ? 'discover' : a) || (a === 'amex' && n.includes('american')))) return k.code; if (t.includes(' ' + n + ' ')) return k.code; }
  return /\bcard\b|\bcredit\b/.test(t) ? '?card' : '';
}
function chargeWord(t, c) {
  const ch = (c.codes || []).filter(k => k.type === 'MISC' && !k.inactive), WORDS = { pet: /\bpets?\b|\bdog\b|\bcat\b/, damage: /\bdamage|broke|broken|missing\b/, smok: /\bsmok/, late: /\blate check ?out\b|\blate fee\b/, early: /\bearly check ?in\b/, laundry: /\blaundry\b/, key: /\bkey\b/, park: /\bpark/, roll: /\brollaway|roll away\b/, clean: /\bcleaning fee|deep clean\b/, misc: /\bmisc/, other: /\bother charge\b/ };
  for (const [w, re] of Object.entries(WORDS)) if (re.test(t)) { const k = ch.find(x => x.name.toLowerCase().includes(w)); if (k) return k.code; }
  if (WORDS.smok.test(t)) { const k = ch.find(x => /damage/i.test(x.name)) || ch.find(x => /misc/i.test(x.name)); if (k) return k.code; }   // a hotel with no "Smoking fee" charge posts it as Damages (or Miscellaneous)
  for (const k of ch) if (t.includes(' ' + k.name.toLowerCase() + ' ') || t.includes(' ' + k.code.toLowerCase() + ' ')) return k.code;
  return '';
}

// the AI's answer (tool do_action) -> the same shape; anything odd is dropped
export function fromAi(p, c) {
  p = p && typeof p === 'object' ? p : {}; const a = ACTIONS.includes(p.action) ? p.action : ''; if (!a) return null;
  const rooms = new Set((c.rooms || []).map(r => String(r.no))), rm = v => (rooms.has(String(v || '').replace(/^#/, '').trim().toUpperCase()) ? String(v).replace(/^#/, '').trim().toUpperCase() : rooms.has(String(v || '').trim()) ? String(v).trim() : '');
  const cents = v => { const n = Math.round(Number(String(v == null ? '' : v).replace(/[$,]/g, '')) * 100); return Number.isFinite(n) && n > 0 && n < 10000000 ? n : 0; };
  const codeOk = (v, types) => { const k = (c.codes || []).find(x => (x.code.toLowerCase() === String(v || '').toLowerCase() || x.name.toLowerCase() === String(v || '').toLowerCase()) && types.includes(x.type)); return k ? k.code : ''; };
  return { action: a, room: rm(p.room), to: rm(p.to), toType: '', rooms: (Array.isArray(p.rooms) ? p.rooms : p.room ? [p.room] : []).map(rm).filter(Boolean).slice(0, 40), nights: Math.max(0, Math.min(60, Math.round(Number(p.nights)) || 0)), days: Math.max(0, Math.min(60, Math.round(Number(p.days)) || 0)),
    until: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].includes(String(p.until || '').toLowerCase()) ? String(p.until).toLowerCase() : '', amount: cents(p.amount), method: codeOk(p.method, ['CASH', 'CRED']), code: codeOk(p.code, ['MISC']), last4: /^\d{4}$/.test(String(p.last4 || '')) ? String(p.last4) : '', recurring: !!p.recurring,
    cond: { clean: 'C', dirty: 'D', ready: 'R', C: 'C', D: 'D', R: 'R' }[String(p.cond || '')] || '', reason: clip(p.reason, 80), name: clip(p.name, 40), move: !(p.move === false || p.move === 'false' || p.move === 'no') };
}

// The answer to a question back: "cash", "Visa 1234", "201", "$80". Returns the order with the new piece(s) filled in, or null when the
// text adds nothing (then it is read as a new question). Nothing is changed here either: a new card comes back for the person to Confirm.
export function fill(text, prev, c) {
  if (!prev || !prev.action) return null; const t = lc(text), rooms = new Map((c.rooms || []).map(r => [String(r.no).toLowerCase(), String(r.no)]));
  if (t.trim().split(' ').length > 8) return null;   // a long sentence is a new question, not an answer
  const x = { ...prev }; let got = false;
  const pw = payWord(t, c); if (pw && pw !== '?card' && ['take_payment', 'refund'].includes(x.action) && x.method !== pw) { x.method = pw; got = true; }
  // just a number: "200.00", "$80" or "80" after "How much?" is the amount (not room 200); 4 digits after "last 4" are the card
  const bare = /^\s*\$?\s*(\d{1,5}(?:\.\d{1,2})?)\s*(?:dollars|bucks|usd)?\s*$/i.exec(String(text || '')), isCard = ((c.codes || []).find(k => k.code === x.method) || {}).type === 'CRED';
  if (bare && !(isCard && !x.last4 && /^\d{4}$/.test(bare[1])) && (/[.$]/.test(text) || (x.room && !x.amount) || !rooms.has(bare[1].toLowerCase()))) { const v = Math.round(parseFloat(bare[1]) * 100); if (v > 0 && v !== x.amount) { x.amount = v; return x; } }
  const card = isCard, l4 = card ? (/\b(\d{4})\b/.exec(t.replace(/\$\s*\d+(\.\d+)?/g, ' ')) || [])[1] : '';
  if (l4 && !rooms.has(l4) && !x.last4) { x.last4 = l4; got = true; }
  const rm = [...t.replace(/\$\s*\d+(\.\d+)?/g, ' ').matchAll(/#?\b([a-z]?\d{1,4}[a-z]?)\b/g)].map(m => rooms.get(m[1])).find(Boolean);
  if (rm && rm !== x.room && !(l4 && rm === l4 && x.room)) { x.room = rm; x.name = ''; got = true; }
  const a = amt(t); if (a && a !== x.amount) { x.amount = a; got = true; }
  return got ? x : null;
}

/* ---------- finding the guest ---------- */
const nm = r => (r.last || '') + (r.first ? ', ' + r.first : '');
function findRes(core, c, x, want) {   // want: 'inhouse' | 'arriving' | 'reserved'
  const act = core.activeRes(), d = c.bdate;
  let list = want === 'inhouse' ? act.filter(r => r.status === 'inhouse') : want === 'arriving' ? act.filter(r => r.status === 'reserved' && r.arrive <= d) : act.filter(r => r.status === 'reserved');
  if (x.room) list = list.filter(r => String(r.room || '').toLowerCase() === String(x.room).toLowerCase());
  else if (x.name) { const w = String(x.name).toLowerCase().split(/\s+/).filter(Boolean); list = list.filter(r => w.every(k => (' ' + [r.last, r.first].join(' ').toLowerCase() + ' ').includes(k))); }
  else return { error: 'Tell me the room number' + (want === 'inhouse' ? '' : ' or the guest\'s name') + '.' };
  if (!list.length) return { error: x.room ? (want === 'inhouse' ? 'Nobody is checked in to room ' + x.room + '.' : 'No reservation ' + (want === 'arriving' ? 'arriving today ' : '') + 'for room ' + x.room + '.') : 'I could not find "' + x.name + '"' + (want === 'arriving' ? ' among today\'s arrivals' : want === 'reserved' ? ' among the reservations' : ' in house') + '.' };
  if (list.length > 1) return { error: 'More than one guest fits: ' + list.slice(0, 5).map(r => nm(r) + (r.room ? ' (room ' + r.room + ')' : '')).join('; ') + '. Say the room number.', pick: list.slice(0, 5).map(r => ({ id: r.id, name: nm(r), room: r.room || '' })) };
  return { r: list[0] };
}
const who = r => (r.room ? 'Room ' + r.room + ' · ' : '') + nm(r);

// The card. Nothing is changed here.
export function card(core, c, me, x) {
  const C = (title, lines, op, args, label, extra) => ({ ok: true, understood: true, tool: 'action', summary: title, card: { action: x.action, title, lines: lines.filter(Boolean), warnings: [], op, args, label: label || 'Confirm', ...(extra || {}) } });
  // A question back ("How did the guest pay?") carries the half-done order (need): the screen sends it back with the next answer,
  // so "cash" or "201" finishes the same order (owner, Dec 15: "it needs to do it for us"). Choices are buttons that send that answer.
  const bad = (msg, extra) => ({ ok: true, understood: true, tool: 'action', problem: true, summary: msg, need: { ...x, amount: x.amount ? x.amount / 100 : 0 }, ...(extra || {}) });
  const nameOf = code => ((c.codes || []).find(k => k.code === code) || {}).name || code;
  const boss = me.master || ['owner', 'manager'].includes(me.role);
  switch (x.action) {
    case 'room_status': {
      if (!x.rooms || !x.rooms.length || !x.cond) return bad('Tell me the room(s) and Clean or Dirty.');
      const W = { C: 'Clean', D: 'Dirty', R: 'Clean' }; return C('Mark ' + (x.rooms.length === 1 ? 'room ' + x.rooms[0] : x.rooms.length + ' rooms') + ' ' + W[x.cond], ['Rooms: ' + x.rooms.join(', ')], 'roomCond', { rooms: x.rooms, cond: x.cond }, 'Mark ' + W[x.cond]);
    }
    case 'out_of_order': {
      if (!x.rooms || !x.rooms.length) return bad('Tell me which room to take out of order.');
      const days = x.days || 1, end = addDays(c.bdate, days - 1), clash = x.rooms.map(no => core.activeRes().find(r => r.room === no && r.status === 'inhouse')).filter(Boolean);
      const out = C('Take ' + (x.rooms.length === 1 ? 'room ' + x.rooms[0] : x.rooms.length + ' rooms') + ' out of order', ['Rooms: ' + x.rooms.join(', '), 'From today through ' + end + ' (' + days + (days === 1 ? ' day' : ' days') + ')', 'Reason: ' + (x.reason || '(none given — add one in Room Blocking later)')], 'blockAddMany', { rooms: x.rooms, start: c.bdate, end, reason: x.reason || 'Out of order' }, 'Take out of order');
      if (clash.length) out.card.warnings.push('A guest is checked in to ' + clash.map(r => r.room).join(', ') + '. Move them first.'); return out;
    }
    case 'recheck': {   // Check Out & Re-Check In: the card says exactly what the button on the screen would do; Confirm runs the same op
      const f = findRes(core, c, x, 'inhouse'); if (f.error) return bad(f.error, f.pick ? { pick: f.pick } : {}); const r = f.r; let P;
      try { P = recheckIn(core, c, me, { id: r.id, preview: true }); } catch (e) { return bad(e.message); }
      const nights = x.nights || P.nights, dmg = P.canDamage ? (x.amount || 0) : 0, after = P.balance + dmg, move = x.move !== false, word = b => b < 0 ? money(-b) + ' credit' : b > 0 ? money(b) + ' owed' : '$0.00';
      const out = C('Check out and re-check in ' + who(r), ['Old folio ' + r.conf + ': ' + word(P.balance) + (dmg ? ', damages ' + money(dmg) + ' charged first, then ' + word(after) : ''),
        'New reservation (new confirmation number): ' + nights + (nights === 1 ? ' night' : ' nights') + ' from ' + c.bdate + ' to ' + addDays(c.bdate, nights) + ', room ' + r.room + ', same rate ' + money(P.rate) + ' a night',
        P.hasId || P.signed ? 'ID' + (P.signed ? ' and signature' : '') + ' on file copied to the new reservation' : '',
        after === 0 ? '' : move ? word(after) + ' moves to the new folio' : after < 0 ? money(-after) + ' credit stays on the old folio (take a new deposit on the new one)' : ''],
        'recheck', { id: r.id, nights, damage: dmg ? (dmg / 100).toFixed(2) : '', move }, 'Check out & re-check in', { resId: r.id });
      if (!x.nights) out.card.warnings.push('You did not say how many nights, so I used ' + nights + ' (the same as the stay that ends). Say for example "re-check in ' + r.room + ' for 7 nights" to change it.');
      if (x.amount && !P.canDamage) out.card.warnings.push('This hotel has no "Damages" charge, so the damage amount was left out. Post it on the folio first.');
      if (after > 0 && !move) { out.card.warnings.push('The old folio still owes ' + money(after) + '. Take the payment first, or say to move the balance to the new folio.'); out.card.blocked = true; }
      return out;
    }
    case 'check_out': {
      const f = findRes(core, c, x, 'inhouse'); if (f.error) return bad(f.error, f.pick ? { pick: f.pick } : {}); const r = f.r, bal = core.balance(r.id);
      const out = C('Check out ' + who(r), ['Stay: ' + r.arrive + ' to ' + r.depart, 'Balance: ' + money(bal) + (bal === 0 ? ' ✔' : '')], 'checkOut', { id: r.id }, 'Check out', { resId: r.id });
      if (r.depart > c.bdate) out.card.warnings.push('Leaving early: the stay was booked until ' + r.depart + '.');
      if (bal > 0) { out.card.warnings.push('The guest owes ' + money(bal) + '. Take the payment first (say "take ' + money(bal) + ' cash on ' + r.room + '"), or open the folio.'); if (!boss) out.card.blocked = true; }
      if (bal < 0) { out.card.warnings.push('The hotel owes the guest ' + money(-bal) + '. Give the refund first (say "refund ' + money(-bal) + ' on ' + r.room + '").'); if (!boss) out.card.blocked = true; }
      if (bal !== 0 && boss) { out.card.args.force = true; out.card.warnings.push('As a manager you can check out anyway with the balance left on the folio.'); }
      return out;
    }
    case 'check_in': {
      const f = findRes(core, c, x, 'arriving'); if (f.error) return bad(f.error, f.pick ? { pick: f.pick } : {}); const r = f.r, st = (core.roomState()[r.room] || {}).cond || 'R';
      const out = C('Check in ' + who(r), ['Stay: ' + r.arrive + ' to ' + r.depart + ' (' + Math.round((Date.parse(r.depart) - Date.parse(r.arrive)) / 864e5) + ' nights)', 'Room type: ' + r.type, r.room ? 'Room ' + r.room + ' is ' + ({ R: 'Ready', C: 'Clean', D: 'Dirty' }[st]) : ''], 'checkIn', { id: r.id }, 'Check in', { resId: r.id });
      if (!r.room) { out.card.warnings.push('No room is assigned yet. Open the reservation and pick a room.'); out.card.blocked = true; }
      if (st === 'D') out.card.warnings.push('The room is dirty. You will be asked before it checks in.');
      return out;
    }
    case 'extend': {
      const f = findRes(core, c, x, 'inhouse'); if (f.error) return bad(f.error, f.pick ? { pick: f.pick } : {}); const r = f.r;
      let dep = addDays(r.depart, x.nights || 1);
      if (x.until) { const W = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], want = W.indexOf(x.until); let d = addDays(c.bdate, 1); for (let k = 0; k < 7 && new Date(d + 'T12:00:00Z').getUTCDay() !== want; k++) d = addDays(d, 1); dep = d; if (dep <= r.depart) return bad('The guest already stays until ' + r.depart + '. To shorten the stay, open the reservation and click Change Stay.'); }
      const n = Math.round((Date.parse(dep) - Date.parse(r.depart)) / 864e5), prob = r.room ? core.roomProblem(c, r.room, r.depart, dep, r.id) : '';
      const out = C('Extend ' + who(r) + ' by ' + n + (n === 1 ? ' night' : ' nights'), ['Leaves now: ' + r.depart, 'Will leave: ' + dep], 'resSave', { id: r.id, depart: dep }, 'Extend the stay', { resId: r.id });
      if (prob) { out.card.warnings.push(prob + ' Move the guest or pick fewer nights.'); out.card.blocked = true; } return out;
    }
    case 'move': {
      const f = findRes(core, c, x, 'inhouse'); if (f.error) return bad(f.error, f.pick ? { pick: f.pick } : {}); const r = f.r;
      if (!x.to && x.toType) {   // a free room of the asked type: ready rooms first, then clean, then dirty
        const st = core.roomState(), fr = r.arrive > c.bdate ? r.arrive : c.bdate, rank = no => ({ R: 0, C: 0, D: 1 }[(st[no] || {}).cond || 'C']);
        const cand = c.rooms.filter(z => z.type === x.toType && String(z.no) !== String(r.room) && !core.roomProblem(c, z.no, fr, r.depart, r.id)).sort((a, b) => (sellRank(a, isOnlineRes(r)) === 2) - (sellRank(b, isOnlineRes(r)) === 2) || sellRank(a, isOnlineRes(r)) - sellRank(b, isOnlineRes(r)) || rank(a.no) - rank(b.no) || String(a.no).localeCompare(String(b.no), undefined, { numeric: true }));
        if (!cand.length) return bad('No ' + x.toType + ' room is free from ' + fr + ' to ' + r.depart + '.'); x.to = cand[0].no;
      }
      if (!x.to) return bad('Tell me the new room, for example "move 112 to 115" or "move 112 to an NKS".');
      const to = c.rooms.find(z => String(z.no) === String(x.to));
      const from = r.arrive > c.bdate ? r.arrive : c.bdate, prob = core.roomProblem(c, to.no, from, r.depart, r.id), st = (core.roomState()[to.no] || {}).cond || 'R';
      const out = C('Move ' + who(r) + ' to room ' + to.no, ['From room ' + r.room + ' (' + r.type + ') to room ' + to.no + ' (' + to.type + ')', 'Room ' + to.no + ' is ' + ({ R: 'Ready', C: 'Clean', D: 'Dirty' }[st])], 'resSave', { id: r.id, room: to.no, ...(to.type !== r.type ? { type: to.type } : {}) }, 'Move the guest', { resId: r.id });
      if (prob) { out.card.warnings.push(prob); out.card.blocked = true; } if (to.type !== r.type) out.card.warnings.push('Room ' + to.no + ' is a different room type (' + to.type + '). Check the rate after the move.'); if (st === 'D') out.card.warnings.push('Room ' + to.no + ' is dirty.');
      return out;
    }
    case 'post_charge': {
      const f = findRes(core, c, x, 'inhouse'); if (f.error) return bad(f.error, f.pick ? { pick: f.pick } : {}); const r = f.r;
      if (!x.code) return bad('Which charge? For example: pet fee, damages, late check out.'); if (!x.amount) return bad('How much? For example: "$10 pet fee on ' + (r.room || 'the room') + '".');
      return x.recurring ? C('Add a recurring ' + nameOf(x.code) + ' of ' + money(x.amount) + ' every night on ' + who(r), ['Starts tonight and posts with each night\'s room charge until the guest leaves', 'Tax is added the usual way'], 'recurAdd', { id: r.id, code: x.code, amount: x.amount, comment: '', from: c.bdate, to: '' }, 'Add the recurring charge', { resId: r.id })
        : C('Post ' + nameOf(x.code) + ' ' + money(x.amount) + ' on ' + who(r), ['One time charge', 'Tax is added the usual way'], 'post', { res: r.id, kind: 'charge', code: x.code, amount: x.amount, comment: x.note || '' }, 'Post the charge', { resId: r.id });
    }
    case 'take_payment': {
      const f = findRes(core, c, x, 'inhouse'); if (f.error) return bad(f.error, f.pick ? { pick: f.pick } : {}); const r = f.r, bal = core.balance(r.id), a = x.amount || (bal > 0 ? bal : 0);
      if (!x.method || x.method === '?card') return bad('How did the guest pay?' + (a ? ' (' + money(a) + ' for ' + who(r) + ')' : ''), { choices: (c.codes || []).filter(k => ['CASH', 'CRED'].includes(k.type) && !['GR', 'PO'].includes(k.code) && !k.inactive && (x.method !== '?card' || k.type === 'CRED')).map(k => ({ label: k.name, q: k.name })) });
      if (!a) return bad('How much? The balance is ' + money(bal) + '.');
      const k = (c.codes || []).find(z => z.code === x.method) || {};
      if (k.type === 'CRED' && !x.last4) return bad('Say the card\'s last 4 digits too, for example "' + money(a) + ' Visa ending 1234 on ' + (r.room || '') + '".');
      return C('Take ' + money(a) + ' ' + nameOf(x.method) + ' from ' + who(r), ['Balance now: ' + money(bal), 'Balance after: ' + money(bal - a), k.type === 'CRED' ? 'Card ending ' + x.last4 + ' (run it on the card terminal too)' : ''], 'post', { res: r.id, kind: 'payment', code: x.method, amount: a, comment: '', last4: x.last4 || '' }, 'Post the payment', { resId: r.id });
    }
    case 'refund': {
      const f = findRes(core, c, x, x.room || x.name ? 'inhouse' : 'inhouse'); if (f.error) return bad(f.error, f.pick ? { pick: f.pick } : {}); const r = f.r, bal = core.balance(r.id), owed = bal < 0 ? -bal : 0, a = x.amount || owed;
      if (!a) return bad('The hotel does not owe this guest anything (balance ' + money(bal) + '). How much should go back?');
      const lines = core.rows('SELECT code, comment, amount FROM lines WHERE res=? AND amount<0 ORDER BY id DESC', r.id), lastPay = lines.find(l => (c.codes || []).some(k => k.code === l.code && ['CASH', 'CRED'].includes(k.type) && !['GR', 'PO'].includes(k.code)));
      let to = x.method && x.method !== '?card' ? x.method : lastPay ? lastPay.code : 'CA'; const k = (c.codes || []).find(z => z.code === to) || {}; let l4 = x.last4 || (lastPay && lastPay.code === to ? ((String(lastPay.comment || '').match(/(?:…|\.\.\.)(\d{4})/) || [])[1] || '') : '');
      if (k.type === 'CRED' && !l4) return bad('Which card does the money go back to? Say its last 4 digits.');
      const out = C('Refund ' + money(a) + ' to ' + (k.name || to) + (l4 ? ' ending ' + l4 : '') + ' · ' + who(r), ['Balance now: ' + money(bal), 'Balance after: ' + money(bal + a), k.type === 'CRED' ? 'Do the refund on the card terminal too' : 'Give the guest the cash'],
        'post', to === 'CA' ? { res: r.id, kind: 'payment', code: 'GR', amount: a, comment: 'Refund' } : { res: r.id, kind: 'payment', code: to, refund: true, amount: a, comment: 'Refund', last4: l4 }, 'Give the refund', { resId: r.id });
      const paid = -core.rows('SELECT code, amount FROM lines WHERE res=? AND COALESCE(voided,0)=0', r.id).filter(l => (c.codes || []).some(z => z.code === l.code && ['CASH', 'CRED'].includes(z.type))).reduce((s, l) => s + l.amount, 0);
      if (a > Math.max(paid, owed)) { /* a deposit moved here from another folio counts: the hotel owes it */ out.card.warnings.push(owed > paid ? 'The hotel owes ' + money(owed) + ', so no more than that can be refunded.' : paid > 0 ? 'Only ' + money(paid) + ' was paid on this folio, so no more than that can be refunded.' : 'Nothing has been paid on this folio, so there is nothing to refund.'); out.card.blocked = true; }
      if (a > owed) out.card.warnings.push(owed ? 'That is more than the ' + money(owed) + ' the hotel owes.' : 'The hotel does not owe this guest money; the folio will show a balance after this.');
      return out;
    }
    case 'cancel_res': case 'no_show': {
      const f = findRes(core, c, x, x.action === 'no_show' ? 'arriving' : 'reserved'); if (f.error) return bad(f.error, f.pick ? { pick: f.pick } : {}); const r = f.r;
      return x.action === 'no_show' ? C('Mark ' + who(r) + ' as a no show', ['Arrival: ' + r.arrive], 'noShow', { id: r.id }, 'Mark no show', { resId: r.id })
        : C('Cancel the reservation of ' + who(r), ['Stay: ' + r.arrive + ' to ' + r.depart, 'Reason: ' + (x.reason || 'Guest cancelled')], 'cancel', { id: r.id, reason: x.reason || 'Guest cancelled' }, 'Cancel the reservation', { resId: r.id });
    }
  }
  return bad('I did not understand what to do.');
}
