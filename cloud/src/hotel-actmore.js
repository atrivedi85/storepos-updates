// Hotel Desk: Ask Hotel Desk does more of the desk's work (owner, Dec 24 2026: "we should be able to do everything into the chat ... I don't have to
// do anything manually if I don't want to").
//   OUR OWN RULES read the sentence here; hotel-actcards.js builds the CARD; the person's Confirm runs the ordinary operation. Nothing is changed here.
//   This file also keeps a talk going ("no, 115 not 114", "same for 116", "undo"), splits several jobs into several cards, says plainly what the chat
//   never does (passwords, card numbers, the owner's locks, giving rights, deleting), and only when the rules do not understand asks the owner's AI PC
//   to pick from a short fixed list and copy words out of the sentence (every word is checked against the sentence).
// Returns null when the sentence is not one of these: the older orders (hotel-act.js) and the questions (hotel-assist.js) then work as before.
import { addDays, clip, isDate } from './hotel-rules.js';
import * as ACT from './hotel-act.js';
import { typeMatch, liveTypes, typePhrases } from './hotel-types.js';
import { build, say, ACTS, otaWarn } from './hotel-actcards.js';
import { seenOf, setsOf, changed } from './hotel-actseen.js';
import { plain } from './hotel-actspeech.js';
import { named } from './hotel-actname.js';
import { low, cap, dates, amountOf, PHONE, EMAIL, nameRun, roomsIn, NUMW, numOf } from './hotel-actwords.js';

const CARDNO = /(?:\d[ -]?){13,19}/;
const POLITE = /^\s*(?:(?:hey|hi|ok|okay)[, ]+)?(?:please\s+|pls\s+|plz\s+)?(?:(?:can|could|will|would) (?:you|u) (?:please )?|go ahead and |i (?:need|want|would like) (?:you )?to |i'd like (?:you )?to |we need to |let's |lets )?(?:please\s+)?/i;
const QUESTION = /^(?!do not (?:disturb|rent))(who|what|whats|which|how|why|when|where|whos|is|are|was|were|does|did|do|has|have|had|any|if|should)\b/i;
// a card number typed with an order (or by itself). A question that happens to contain one is answered as before, with the number masked.
const cardTyped = s => { const t = String(s || ''); return (CARDNO.test(t) || t.includes('[removed]')) && /^\s*(\d|(please |pls )?(charge|take|run|swipe|post|refund|pay|use|put|add|book|save|check|process|card|visa|master ?card|amex|the card|his card|her card|their card|credit card|debit card|my card)\b)/i.test(t); };
const strip = s => String(s || '').trim().replace(POLITE, '').replace(/[\s.!?]+$/, '').trim();

/* ---------- what is in the sentence ---------- */
// The text after a colon, "that says", "saying": free words for a note or a message. They are only copied, never read as orders.
const after = raw => { const m = /(?::|\bthat says\b|\bsaying\b)\s*(.{1,400})$/i.exec(raw); return m ? m[1].replace(/^["']|["']$/g, '').trim() : ''; };
// a guest we know, named in the sentence (only used to FIND them: a name in the hotel's data is never read as anything else)
function knownName(t, core) {
  const words = new Set(t.replace(/'s\b/g, '').split(/[ ,.;:]+/)); let best = '';
  for (const r of core.activeRes()) { const l = String(r.last || '').toLowerCase(), f = String(r.first || '').toLowerCase(); if (l.length > 1 && l.split(' ').every(w => words.has(w)) && nameRun(l)) { const n = f && words.has(f) ? f + ' ' + l : l; if (n.length > best.length) best = n; } }
  return best;
}
// who the sentence is about: room number, confirmation number, guest name
function about(t, core, c) {
  const out = {}; const num = /\b(?:number|conf(?:irmation)?(?: number)?|#)\s*#?(\d{4,8})\b/.exec(t);
  if (num) { const r = core.rows("SELECT data FROM res ORDER BY id DESC LIMIT 1500").map(x => JSON.parse(x.data)).find(x => String(x.conf) === num[1]); if (r) out.id = r.id; }
  const rooms = roomsIn(num ? t.replace(num[0], ' ') : t, c); if (rooms[0]) out.room = rooms[0];
  let n = knownName(t, core);
  if (!n) { const m = /\b([a-z][a-z'-]+)'s\b/.exec(t); if (m && nameRun(m[1])) n = m[1]; }
  if (!n) { const m = /\b(?:for|to|of|off|from|with) ((?:mr|mrs|ms)?\.? ?[a-z][a-z'-]+(?: [a-z][a-z'-]+)?)/g; let z; while (!n && (z = m.exec(t))) n = nameRun(z[1]); }
  if (n) out.name = n;
  return out;
}
const chargeCode = (t, c) => { const x = ACT.parseLocal('post $1 ' + t.replace(/\d+/g, ' ') + ' fee on ' + ((c.rooms[0] || {}).no || ''), c); if (x && x.code) return x.code; for (const k of c.codes || []) if (['MISC', 'ROOM'].includes(k.type) && t.includes(' ' + k.name.toLowerCase() + ' ')) return k.code; return /\broom (charge|rate)\b/.test(t) ? 'RM' : ''; };
const payCode = (t, c) => { const W = { visa: /\bvisa\b/, 'master': /\bmaster ?card\b|\bmc\b/, american: /\bamex\b|\bamerican express\b/, discover: /\bdiscover\b/, cash: /\bcash\b/, check: /\bcheck\b(?! ?(in|out))/ }; for (const [w, re] of Object.entries(W)) if (re.test(t)) { const k = (c.codes || []).find(z => ['CASH', 'CRED'].includes(z.type) && z.name.toLowerCase().includes(w)); if (k) return k.code; } return ''; };
const timeOf = t => { const m = /\b(\d{1,2})(?::(\d\d))? ?(a\.?m\.?|p\.?m\.?)?(?![\w:])/.exec(t); if (/\bnoon\b/.test(t)) return '12:00'; if (/\bmidnight\b/.test(t)) return '00:00'; if (!m) return ''; let h = +m[1]; const mi = +(m[2] || 0), ap = (m[3] || '')[0]; if (h > 23 || mi > 59) return ''; if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0; return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0'); };
const nightsOf = t => { const n = new RegExp('\\b' + NUMW + ' (?:more )?nights?\\b').exec(t); if (n) return numOf(n[1]); const w = new RegExp('\\b' + NUMW + ' weeks?\\b').exec(t); return w ? numOf(w[1]) * 7 : 0; };
const allTypes = (t, c) => { const out = []; const s = ' ' + t.replace(/[^a-z0-9]+/g, ' ').replace(/\b(\w+?)s\b/g, '$1') + ' '; for (const ty of liveTypes(c)) for (const k of typePhrases(ty)) if (s.includes(' ' + k.replace(/s$/, '') + ' ')) out.push({ code: ty.code, k }); return [...new Set(out.filter(a => !out.some(b => b.code !== a.code && b.k.length > a.k.length && (' ' + b.k + ' ').includes(' ' + a.k + ' '))).map(a => a.code))]; };
const typeOf = (t, c) => typeMatch(t, c) || typeMatch(t.replace(/\b(\w{3,}?)s\b/g, '$1'), c);
const splitName = n => { const w = String(n || '').split(' ').filter(Boolean); return w.length > 1 ? { last: w.pop(), first: w.join(' ') } : { last: w[0] || '' }; };

/* ---------- the reports ---------- */
const REPORT_WORDS = [[/\barrivals?\b/, 'arrivals', 'Arrival List'], [/\bdepartures?\b/, 'departures', 'Departure List'], [/\bin[ -]?house\b/, 'inhouse', 'In House List'], [/\bvacant\b/, 'vacant', 'Vacant Room List'], [/\bhousekeeping (check|list)/, 'hkcheck', 'Housekeeping Check-off List'],
  [/\boccupancy tax\b/, 'occtax', 'Occupancy Tax Return'], [/\btax\b/, 'ustax', 'US Tax Report'], [/\bforecast\b/, 'forecast', 'Occupancy Forecast'], [/\boccupancy\b/, 'monthgrid', 'Occupancy and Revenue by Day'], [/\brevenue by department\b/, 'deptrev', 'Revenue by Department'], [/\brevenue\b/, 'monthgrid', 'Occupancy and Revenue by Day'],
  [/\bjournal\b/, 'journal', 'Hotel Journal Detail'], [/\bpayments? by type\b|\bpayments? report\b|\bcash and (card|credit) report\b/, 'paytype', 'Payments by Type'], [/\bcloseout\b/, 'closeout', 'Final Transaction Closeout'], [/\bshift report\b|\bshift reconciliation\b/, 'shift', 'Shift Reconciliation'], [/\bcancell?ations?\b/, 'cancel', 'Cancellation List'], [/\bno[ -]?shows?\b/, 'noshow', 'No Show Report'],
  [/\bguest ledger\b|\bbalances?\b/, 'ledger', 'Guest Ledger'], [/\bmanager(?:'s)? flash\b/, 'flash', 'Manager Flash'], [/\broom status\b/, 'roomstatus', 'Room Status Now'], [/\blost (and|&) found\b/, 'lostfound', 'Lost and Found Log'], [/\bactivity log\b/, 'actlog', 'Activity Log'], [/\bvoids?\b/, 'voids', 'Voids, Allowances and Adjustments'], [/\bmaintenance\b/, 'maintenance', 'Maintenance Report'], [/\bhotel statistics\b|\bstatistics\b/, 'stats', 'Hotel Statistics']];
function reportOrder(t, c) {
  const verb = /^ (show me|show|open|print|pull up|bring up|give me|get me|i need|run|display|take me to)\b/.exec(t); if (!verb || /\bnight audit report\b/.test(t)) return null;
  const hit = REPORT_WORDS.find(r => r[0].test(t)); if (!hit) return null;
  let d = dates(t, c.bdate); let from = d.from || d.to, to = d.to || d.from;
  const past = /\blast week\b/.test(t) ? [-7, -1] : /\b(last|past) (\d+) days\b/.test(t) ? [-(+/\b(last|past) (\d+) days\b/.exec(t)[2]), -1] : null;
  if (past) { from = addDays(c.bdate, past[0]); to = addDays(c.bdate, past[1]); }
  else if (/\bthis week\b/.test(t)) { from = addDays(c.bdate, -6); to = c.bdate; }
  else if (/\bthis month\b/.test(t)) { from = c.bdate.slice(0, 8) + '01'; to = c.bdate; }
  else if (/\blast month\b/.test(t)) { to = addDays(c.bdate.slice(0, 8) + '01', -1); from = to.slice(0, 8) + '01'; }
  const listy = /\b(report|list|log)\b/.test(t) || /^ (open|print|pull up|bring up)\b/.test(t) || (/^ (show me|show|give me|get me)\b/.test(t) && /\b(occupancy|revenue|manager flash|forecast)\b/.test(t) && (from || past));
  return listy ? { a: 'report', rep: hit[1], title: hit[2], from: from || '', to: to || '', print: /^ print\b/.test(t) } : null;
}

/* ---------- settings in plain words ---------- */
function setting(t, c) {
  const money = () => { const m = amountOf(t) || (/\b(?:is|to|of|fee|deposit|at)\s+\$?(\d{1,4}(?:\.\d\d)?)\b(?! ?(%|percent))/.exec(t) ? Math.round(parseFloat(/\b(?:is|to|of|fee|deposit|at)\s+\$?(\d{1,4}(?:\.\d\d)?)\b/.exec(t)[1]) * 100) : 0); return m || (/\b(no|none|remove|zero|0)\b/.test(t) ? 0 : null); };
  const S = (set, value) => ({ a: 'setting', set, value });
  const off = /\b(no longer|don'?t|do not|stop|turn off|off|without)\b/.test(t);
  const changing = /\b(set|change|make|update|setting)\b|\b(is|should be)\b/.test(t);
  if (/\b(early check[ -]?in|late check[ -]?out) (fee|charge|price)\b/.test(t) && !roomsIn(t.replace(/\b(fee|charge|price)\s*(is|of|to|at)?\s*\$?\d+/, ' '), c).length && !/\b(post|add|charge (him|her|them)|on|to room)\b/.test(t)) return { say: 'There is no automatic early check-in or late check-out fee in Setup. To charge one guest, say for example ‘$20 early check in fee on 108’.' };
  let m = /\bcheck[ -]?(in|out) time\b|\bcheck[ -]?(in|out) (?:is|starts|should be)\b/.exec(t);
  if (!m && /^ (set|change|make) check[ -]?(in|out) (to|at)\b/.test(t)) m = /check[ -]?(in|out)/.exec(t);
  if (m) { const rest = t.slice(m.index + m[0].length), v = timeOf(rest), which = /out/.test(m[0]) ? 'checkoutTime' : 'checkinTime'; return v || changing ? S(which, v) : null; }
  if (/\bdeposit\b/.test(t) && /\b(require|ask for|need|take)\b.*\bdeposit\b/.test(t) && /\b(require|a deposit at|at check[ -]?in|always|guests?|from now)\b/.test(t) && !/\b\d{2,}\b.*\b(cash|visa|card)\b|\b(cash|visa|card)\b/.test(t) && !roomsIn(t, c).length) return S('depBlock', !off);
  if (/\bsecurity deposit\b/.test(t) && changing) return S('secDeposit', money());
  if ((m = /\bdeposit (?:is |of |to |percent )*(\d{1,3}) ?(%|percent)/.exec(t) || /\b(\d{1,3}) ?(%|percent) deposit\b/.exec(t))) return S('depPct', +m[1]);
  if (/\bdeposit (is|amount|should be|to)\b/.test(t) && changing && !roomsIn(t.replace(/\$\s*\d+/, ' '), c).length && amountOf(t)) return S('depFixed', amountOf(t));
  if (/\bpet (fee|charge)\b/.test(t) && /\b(set|change|update|make)\b|\bpet (fee|charge) (is|should be)\b/.test(t)) return S('petFee', money());
  if (/\bpets? (are|is|costs?) (now )?\$?\d+(\.\d\d)? ?(dollars?|bucks)?( now| each| a night)? $/.test(t) && !roomsIn(t, c).length) return S('petFee', money() || Math.round(parseFloat(/\d+(\.\d\d)?/.exec(t)[0]) * 100));
  if (/\bsmoking (fee|charge)\b/.test(t) && /\b(set|change|update|make)\b|\bsmoking (fee|charge) (is|should be)\b/.test(t)) return S('smokingFee', money());
  if (/\bcleaning fee\b/.test(t) && /\b(set|change|update|make)\b|\bcleaning fee (is|should be)\b/.test(t)) return S('cleaningFee', money());
  if (/\brollaway (bed )?(fee|charge|price)\b/.test(t) && changing) return S('rollawayFee', money());
  if (/\bcrib (fee|charge|price)\b/.test(t) && changing) return S('cribFee', money());
  if ((m = /\bfree cancell?ations?\b.*?\b(\d{1,3}) ?(hours?|days?)\b/.exec(t))) return S('cancelHours', /day/.test(m[2]) ? +m[1] * 24 : +m[1]);
  if (/\b(we )?(allow|accept|take|no) pets\b|\bpets (are )?(not )?allowed\b/.test(t) && !roomsIn(t, c).length) return S('pets', /\bno pets\b|\bnot allowed\b|\b(don'?t|do not) (allow|accept|take)\b/.test(t) ? 'no' : 'yes');
  if ((m = new RegExp('\\b(?:minimum stay|shortest stay|min stay)\\D*?\\b' + NUMW + '\\b').exec(t))) return S('minStay', numOf(m[1]));
  if ((m = /\b(?:minimum|youngest) (?:check[ -]?in )?age\D*?\b(\d{1,2})\b/.exec(t))) return S('minAge', +m[1]);
  if (/\b(automatic|auto) night audit\b/.test(t) || /\bnight audit (run )?(automatically|by itself)\b/.test(t)) { const v = timeOf(t.replace(/.*audit/, ' ')); return /\b(turn|switch) (it )?(on|off)\b|\b(on|off)\b|\b(don'?t|stop|start)\b/.test(t) ? S('auditAuto', !off) : v ? S('auditTime', v) : null; }
  return null;
}

/* ---------- the order of one sentence ---------- */
// null = not one of ours. { say } = an answer without a card. Otherwise the order for hotel-actcards.js.
export function parse(text, c, core) {
  const raw0 = String(text || '').trim(); if (!raw0) return null;
  const raw = strip(raw0), t = low(raw), polite = raw.length < raw0.replace(/[\s.!?]+$/, '').length;
  if (cardTyped(raw0)) return { say: 'Do not type card numbers in the chat. Take the card on the card terminal, or type it only in the payment window. Nothing was done.' };
  if (!/^ do not (disturb|rent)\b/.test(t) && /^ (don'?t|do not|never ?mind|forget (it|that|about)|leave it|cancel that(?! [a-z' ]+ (booking|reservation))|scratch that|no thanks|nah)\b|^ stop $|^ no $/.test(t)) return { say: 'OK. Nothing was changed. If a card is still open, just do not press its button.', drop: true };
  if (QUESTION.test(raw) || (!polite && /\?\s*$/.test(raw0))) return null;
  const free = after(raw), head = low(free ? raw.slice(0, raw.toLowerCase().lastIndexOf(free.toLowerCase())) : raw);
  let m, x;
  // ---- messages, notes and lists: the words after the colon are only copied
  if ((m = /^ (?:tell|message|let) (?:the )?(staff|team|everyone|everybody|front desk|housekeeping|night auditor)\b(?: know)?(?: that)?/.exec(t)) || (m = /^ (?:post|send|write|put) (?:this |a message )?(?:in|to|on) (?:the )?(staff chat|staff|team)\b(?: that)?/.exec(t)) || (m = /^ (?:staff|team) (?:message|chat)\b/.exec(t)))
    return { a: 'chat_post', text: free || clip(raw.slice(m[0].trim().length).replace(/^[\s,:-]+/, ''), 500) };
  if (/\bwake[ -]?up( call)?\b/.test(head)) { const w = about(t, core, c); return { say: 'Hotel Desk has no wake-up calls. I can put a reminder on the reservation, which shows on the day.', choices: w.room ? [{ label: 'Add a reminder for room ' + w.room, q: 'remind me on ' + w.room + ' today: wake-up call' }] : [] }; }
  if (/^ (remind|set a reminder|add a reminder|new reminder|reminder)\b/.test(head)) {
    const d = dates(head, c.bdate), tm = /\bto ([^:]{3,200})$/i.exec(raw), w = about(d.rest.replace(/\bto .*$/, m0 => m0), core, c);
    return { a: 'reminder', ...w, from: d.from || d.to, text: free || (tm ? cap1(tm[1].replace(/\b(today|tomorrow|tonight|on (monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/ig, '').trim()) : '') };
  }
  if (/\b(housekeeping|cleaning) note\b|\bnote (for|to) (the )?(housekeeping|housekeeper|maid)\b/.test(head)) return { a: 'hk_note', rooms: roomsIn(head, c), text: free };
  if (/\bwork ?orders?\b|\bmaintenance (ticket|request|order)\b/.test(head)) {
    const rooms = roomsIn(head, c);
    if (/\b(done|finished|fixed|completed?|close[d]?|mark .* done)\b/.test(head) && !free) return { a: 'wo_done', rooms };
    const tail = free || clip((/\b(?:work ?order|ticket|request)\b(?:.*?\b(?:room )?#?[a-z]?\d{1,4}[a-z]?\b)?[ ,:-]*(?:for )?(.*)$/i.exec(raw) || [])[1] || '', 300);
    return { a: 'wo_add', rooms, text: tail.replace(/^(for )?(room )?#?\d+[ ,:-]*/i, '') };
  }
  if (/\blost (and|&) found\b|^ (i |we )?found (a |an |some )?|\b(left|forgot) (a|an|his|her|their) [a-z ]+ (in|at) (room )?\d/.test(head) && !/\breport\b|^ (show|open|print)\b/.test(head)) {
    const rooms = roomsIn(head, c), g = /\b(returned|shipped|claimed|picked up|mailed|discarded|threw)\b/.exec(head);
    let item = free || (/\bfound (?:a |an |some )?(.+?)(?: in (?:room )?#?[a-z]?\d+.*)?$/i.exec(raw) || /\b(?:left|forgot) (?:a|an|his|her|their) (.+?) (?:in|at) (?:room )?\d/i.exec(raw) || /\blost (?:and|&) found\b[ :,-]*(.*?)(?: (?:in|from) (?:room )?#?\d+.*)?$/i.exec(raw) || [])[1] || '';
    if (g) return { a: 'lf_done', rooms, status: g[1] === 'shipped' || g[1] === 'mailed' ? 'shipped' : g[1] === 'claimed' ? 'claimed' : /discard|threw/.test(g[1]) ? 'discarded' : 'returned', text: item.replace(/\b(returned|shipped|claimed|picked up|was|is)\b.*$/i, '').trim() };
    return { a: 'lf_add', rooms, text: clip(item, 100) };
  }
  if (/\b(returned|shipped|mailed|claimed|picked up)\b/.test(head) && /\b(charger|phone|wallet|keys?|bag|jacket|coat|glasses|laptop|watch|ring|item|clothes|shoes|tablet|purse|toy)\b/.test(head)) {
    const g = /\b(returned|shipped|mailed|claimed|picked up)\b/.exec(head)[1], it = /\b(charger|phone|wallet|keys?|bag|jacket|coat|glasses|laptop|watch|ring|clothes|shoes|tablet|purse|toy)\b/.exec(head); const n = /\bto ([a-z]+(?: [a-z]+)?)$/.exec(head.trim());
    return { a: 'lf_done', rooms: roomsIn(head, c), status: g === 'shipped' || g === 'mailed' ? 'shipped' : g === 'claimed' ? 'claimed' : 'returned', text: it ? it[1] : '', name: n ? nameRun(n[1]) : '' };
  }
  if (/\b(do not rent|dnr)\b|^ (ban|blacklist|black list)\b/.test(head) && !/^ (show|open|print|list)\b/.test(head)) {
    const off = /\b(remove|take .* off|delete|unban|clear|lift)\b|\boff (the )?(do not rent|dnr)/.test(head);
    let s = head.replace(/\b(do not rent|dnr)\b( list)?/g, ' ¦ ').replace(/\b(the )?list\b/g, ' ');
    const why = free || (/\b(?:because|for|reason|,) (?:(?:he|she|they) )?(.+)$/i.exec(raw.replace(/\b(do not rent|dnr)( list)?\b/ig, ' ')) || [])[1] || '';
    s = s.replace(/^ (put|add|ban|blacklist|black list|remove|take|delete|unban|clear|lift) /, ' ').split(/ (?:¦|on|to|off|from|because|for|reason)\b|,/)[0];
    const room = roomsIn(head, c)[0], n = room ? '' : nameRun(s.trim());
    return { a: off ? 'dnr_remove' : 'dnr_add', ...(room ? { room } : {}), ...(n ? splitName(n) : {}), ...(off && n ? { name: n } : {}), reason: clip(why, 300) };
  }
  if (/\bnote\b/.test(head) && /^ (add|put|write|make|leave|new)?\b.*\bnote\b/.test(head)) { const w = about(head, core, c), tail = free || (/\bnote\b.*?(?:\d{1,4}|'s)\b[ ,:-]+(?:that )?(.+)$/i.exec(raw) || [])[1] || ''; return { a: 'res_field', field: /\bspecial request/.test(head) ? 'requests' : 'notes', ...w, text: clip(tail, 500) }; }
  // ---- things the chat never does
  if (/\b(password|passcode|master key|api key|door code|gate code|pin( code| number)?)\b/.test(t) && /\b(set|change|reset|make|turn|give|tell|show|new|my|update)\b/.test(t) && !/\bwi-?fi\b.*\breport\b/.test(t))
    return { say: 'Passwords, PINs, keys and codes never go through the chat. Do not type them here. Your own password: click your name at the top. Staff logins and PINs: Setup › Logins and Setup › Cashier Security. Wi-Fi for guests: Setup › Guest Information.' };
  if (/\bdelete button\b/.test(t)) return { say: 'I cannot change that from the chat.' };
  if (/\b(turn|switch|allow|let|give|disable|enable|unlock|lock)\b/.test(t) && /\b(ai consent|the ai\b|private hotel|privacy lock|seller|support)\b/.test(t) && /\b(consent|ai|private|lock|seller|support|in|open|see)\b/.test(t)) return { say: 'Only the owner can change who may see the hotel and whether the AI is allowed, in Setup › Who can see my hotel. The chat never changes it.' };
  if (/^ (make|promote) [a-z' ]+ (a |an |the )?(manager|owner|admin)\b|\bgive [a-z' ]+ (rights|permission|access)\b|^ (allow|let) [a-z']+ (to )?(change|void|refund|edit|run)\b/.test(t) && !/@/.test(t)) return { say: 'I do not give anyone more rights from the chat. The owner does that in Setup › Logins.' };
  // ---- open a window: shifts, night audit, card terminal, guest messages
  if (/^ (open|start|begin) (my |the |a )?(cashier |cash )?shift\b|^ (close|end|balance|count out) (out )?(my |the )?(cashier |cash )?(shift|drawer)\b|^ count (my|the) drawer\b/.test(t)) return { a: 'window', w: 'shift' };
  if (/^ (run|do|start|close|perform) (the )?(night audit|audit|night)\b(?! report| history)(?!.*\b(report|history|check)\b)/.test(t)) return { a: 'window', w: 'nightAudit' };
  if (/\b(charge|run|swipe|take) (the |their |his |her |a )?(credit |debit )?card\b/.test(t) && !/\b(fee|refund)\b/.test(t)) return { a: 'window', w: 'payWindow', ...about(t, core, c) };
  if (/\bvoid (the )?(whole|entire|full) folio\b/.test(t)) return { a: 'window', w: 'folio', ...about(t, core, c) };
  if (/^ (message|text|write to|send a message to|reply to) (the )?guest\b/.test(t) && !free) return { a: 'window', w: 'messages' };
  if (/^ open (the )?rates setup\b/.test(t)) return { a: 'window', w: 'setup', page: 'rates' };
  if (/\b(approve|decline) (the )?(kiosk|tablet)\b/.test(t)) return { a: 'window', w: 'kiosk' };
  // ---- reports
  if ((x = reportOrder(t, c))) return x;
  // ---- print and e-mail
  const paper = /\b(folio|bill|receipt|invoice)\b/.test(t) ? 'folio' : /\b(registration|reg ?card)\b/.test(t) ? 'reg' : /\bconfirmation\b/.test(t) ? 'conf' : '';
  const mail = EMAIL.exec(raw), tm = mail ? t.replace(mail[0].toLowerCase(), ' ') : t;
  if (paper && /^ (print|reprint)\b/.test(t)) return { a: 'print', what: paper, ...about(t.replace(/\b(folio|bill|receipt|invoice|registration card|reg card|confirmation( letter)?)\b/g, ' '), core, c) };
  if (/^ (e-?mail|send|resend|mail)\b/.test(t) && (paper === 'folio' || paper === 'conf' || /\b(payment request|request (for )?(a )?payment|pay link)\b/.test(t))) {
    const what = /\b(payment request|request (for )?(a )?payment|pay link)\b/.test(t) ? 'pay' : paper;
    return { a: 'email', what, ...about(tm.replace(/\b(folio|bill|receipt|invoice|confirmation( letter)?|payment request|pay link)\b/g, ' '), core, c), email: mail ? mail[0].toLowerCase() : '', amount: what === 'pay' ? amountOf(t) : 0 };
  }
  if (/\b(e-?mail|send) (the )?night audit\b/.test(t)) return { a: 'audit_mail', from: dates(t, c.bdate).from, email: mail ? mail[0].toLowerCase() : '' };
  // ---- delete: the chat never deletes a stay or money
  if (/^ (delete|erase|wipe|remove) (the |this |that |his |her |their )?(payment|stay|reservation|folio|booking|guest)\b/.test(t)) { const w = about(t, core, c); if (!w.room && !w.name) return null; const q = w.room || w.name; return { say: 'I never delete stays or payments from the chat. A booking can be cancelled, and a wrong line can be voided (it stays on the folio, struck out).', choices: /payment|folio/.test(t) ? [{ label: 'Void a payment', q: 'void the last payment on ' + q }] : [{ label: 'Cancel the reservation', q: 'cancel the reservation for ' + q }] }; }
  // ---- recurring charges, voids, corrections
  if (/^ (stop|remove|cancel|delete|end|take off)\b/.test(t) && /\b(recurring|nightly|daily|every (night|day)|each night|per night)\b/.test(t)) return { a: 'recur_remove', ...about(t.replace(/\brecurring\b|\bnightly\b|\bfee\b|\bcharge\b/g, ' '), core, c), code: chargeCode(t, c) };
  if (/^ (void|reverse|take off) /.test(t) && !/\b(out of order|block|do not)\b/.test(t)) {
    const line = (/\bline (\d+)\b/.exec(t) || [])[1], w = about(t.replace(/\bline \d+\b|\$\s*[\d.]+/g, ' ').replace(/\b(fee|charge|payment|line|last)\b/g, ' '), core, c), code = chargeCode(t, c) || payCode(t, c);
    if (w.room || w.name || line) return { a: 'void_line', ...w, code, amount: amountOf(t), pay: /\b(payment|cash|visa|master ?card|amex|discover)\b/.test(t) && !chargeCode(t, c), last: /\blast\b/.test(t), line: line ? +line : 0 };
  }
  if (/^ (change|correct|fix|edit|adjust|lower|raise|make) /.test(t) && /\b(fee|charge)\b/.test(t) && /\bto \$?\d/.test(t) && roomsIn(t.replace(/\bto \$?[\d.]+/, ' '), c).length) return { a: 'line_edit', ...about(t.replace(/\bto \$?[\d.]+.*$/, ' ').replace(/\b(fee|charge)\b/g, ' '), core, c), code: chargeCode(t.replace(/\bto \$?[\d.]+.*$/, ' '), c), amount: Math.round(parseFloat(/\bto \$?(\d+(?:\.\d\d)?)/.exec(t)[1]) * 100), reason: (/\b(?:because|reason)\s+(.+)$/i.exec(raw) || [])[1] || '' };
  // ---- undo, reinstate, assign
  if (/^ (undo|reverse) (the )?check[ -]?in\b/.test(t)) return { a: 'undo_checkin', ...about(t.replace(/\bcheck[ -]?in\b/, ' '), core, c) };
  if (/^ (undo|reverse) (the )?check[ -]?out\b|^ (un-?check ?out)\b/.test(t)) return { a: 'undo_checkout', ...about(t.replace(/\bcheck[ -]?out\b/, ' '), core, c) };
  if (/^ (reinstate|un-?cancel|bring back|restore)\b|^ undo (the )?(cancel\w*|no[ -]?show)\b/.test(t)) return { a: 'reinstate', ...about(t.replace(/\b(reinstate|uncancel|bring back|restore|undo|the|cancellation|cancel|no[ -]?show|reservation|booking)\b/g, ' ').replace(/^ /, ' for '), core, c) };
  if (/^ (un-?assign|take (the )?room (number )?off|remove (the )?room( number)? from|take room \w+ off)\b/.test(t)) return { a: 'unassign_room', ...about(t.replace(/^ (unassign|un-assign) /, ' from '), core, c) };
  if ((m = /^ (?:assign|give|put) (?:room )?#?([a-z]?\d{1,4}[a-z]?) (?:to|for) (.+) $/.exec(t)) || (m = /^ (?:assign|give) (.+?) (?:to )?room #?([a-z]?\d{1,4}[a-z]?) $/.exec(t))) {
    const first = /^ (?:assign|give|put) (?:room )?#?[a-z]?\d/.test(t), no = first ? m[1] : m[2], who = (first ? m[2] : m[1]).trim(); const room = roomsIn(' ' + no + ' ', c)[0];
    const hk = (c.housekeepers || []).map(h => h.toLowerCase());
    if (room && nameRun(who)) { const known = knownName(' ' + who + ' ', core); if (hk.some(h => h === who || h.split(' ')[0] === who) && !known) return { a: 'hk_assign', rooms: [room], name: who }; if (known || /'s\b|\b(reservation|booking)\b/.test(who) || first) return known || /reservation|booking|'s/.test(who) ? { a: 'assign_room', to: room, name: known || nameRun(who) } : { a: 'hk_assign', rooms: [room], name: nameRun(who) }; return { a: 'assign_room', to: room, name: nameRun(who) }; }
  }
  if (/^ assign (a )?room (to|for) /.test(t)) return { a: 'assign_room', ...about(t.replace(/^ assign (a )?room (to|for) /, ' for '), core, c) };
  if (/^ (auto[ -]?)?assign (the )?(all )?(rooms?|arrivals?)\b.*\b(arrivals?|today|tomorrow)\b|^ (auto[ -]?assign|assign) (all |the )?(arrivals|rooms) *$|^ auto[ -]?assign\b/.test(t)) return { a: 'optimize', from: dates(t, c.bdate).from };
  // ---- out of order with dates, back in order
  const rm = roomsIn(t, c);
  // "105 needs towels": a note on the room for housekeeping
  if (rm.length === 1 && (m = /\b(?:needs?|wants?|asking for|asked for) (?:more |some |extra |new |fresh )?((?:bath )?towels?|sheets?|linens?|pillows?|blankets?|soap|shampoo|toilet paper|tissues?)\b/.exec(t)) && !amountOf(t)) { const was = (core.roomState()[rm[0]] || {}).note || '', want = 'Needs ' + m[1]; return { a: 'hk_note', rooms: rm, text: clip(was && !was.includes(want) ? was + '; ' + want : want, 200) }; }
  // "the toilet in 107 is leaking" opens a work order; "107 toilet fixed" closes it
  if (rm.length === 1 && !/\b(out of order|ooo|block(ed)?|unblock|charge|fee|pay|paid|refund|post|damages?|show|print|report)\b/.test(t)) {
    const thing = /\b(toilet|sink|shower|tub|faucet|drain|water|ac|a\/c|air|heat|heater|heating|cooling|tv|television|remote|lock|door|window|glass|mirror|phone|curtains?|drapes?|blinds?|paint|light|lamp|fridge|microwave|bed|fan|outlet)\b/.exec(t);
    if (thing && /\b(fixed|repaired|working (again|now))\b/.test(t)) { if (core.woList().some(w => w.status === 'open' && w.room === rm[0])) return { a: 'wo_done', rooms: rm }; if (!/\b(is|are) (fixed|repaired)\b/.test(t)) return { say: 'I found no open work order for room ' + rm[0] + '. Nothing was changed.' }; }
    if (!amountOf(t) && !/\b(today|tonight|tomorrow|until|till|days?|nights?|week)\b/.test(t) && (/\b(leak(s|ing|y)?|not working|doesn'?t work|isn'?t working|won'?t (work|flush|turn on|lock)|not cooling|not heating|no hot water|clogged|stopped up|overflow\w*)\b/.test(t) || (thing && /\b(broken|broke)\b/.test(t)))) {
      return { a: 'wo_add', rooms: rm, text: clip(raw, 300) };
    }
  }
  if (rm.length && (/\bback (in|into) (order|service)\b|^ unblock\b|\bremove (the )?(block|out of order)\b|\bend (the )?block\b|\b(is|are) (fixed|repaired)\b/.test(t) || /\btake .* off out of order\b/.test(t))) return { a: 'unblock', rooms: rm };
  if (rm.length && /\b(out of order|ooo)\b|^ (block|close) /.test(t) && !/^ (block|hold|reserve) \d+ (kings?|queens?|rooms?|doubles?|suites?|two|accessible)\b/.test(t) && !amountOf(t)) {
    const d = dates(t, c.bdate); if (d.from || d.to) { const why = (/\b(?:for|because|reason)\s+([a-z][a-z ,'-]{2,60})$/.exec(d.rest.trim()) || [])[1] || ''; return { a: 'block_dates', rooms: roomsIn(d.rest, c), from: d.from, to: d.to, nights: nightsOf(t), reason: why }; }
    if (/^ (block|close) /.test(t)) return { a: 'block_dates', rooms: rm, nights: nightsOf(t) || 1, reason: (/\bfor ([a-z][a-z ,'-]{2,60})$/.exec(t.trim()) || [])[1] || '' };
  }
  // ---- housekeeping
  if (rm.length && /\b(do not disturb|dnd)\b/.test(t)) return { a: 'hk_dnd', rooms: rm, on: !/\b(off|remove|no longer|take)\b/.test(t) };
  if (rm.length && /\b(being cleaned|is cleaning|cleaning now|in progress|started cleaning)\b/.test(t)) return { a: 'hk_mark', rooms: rm };
  if (rm.length && (m = /^ (?:assign|give) (?:rooms? )?[\d ,#a-z-]*?\d[a-z]? to ([a-z]+(?: [a-z]+)?) $/.exec(t))) { const n = nameRun(m[1]); if (n && !knownName(' ' + m[1] + ' ', core)) return { a: 'hk_assign', rooms: rm, name: n }; }
  if (rm.length && (m = /^ assign ([a-z]+) (?:to )?(?:rooms?|clean) /.exec(t)) && nameRun(m[1])) return { a: 'hk_assign', rooms: rm, name: m[1] };
  // a late check-out fee at a hotel with no such charge must never be read as a payment by check
  if (/\blate check[ -]?out (fee|charge)\b/.test(t) && rm.length && !(c.codes || []).some(k => k.type === 'MISC' && /late/i.test(k.name))) return { say: 'This hotel has no late check-out charge. Say which charge to use, for example ‘$20 miscellaneous on ' + rm[0] + '’. Nothing was posted.' };
  // ---- settings (only without a guest or a room in it)
  const st = !/\b(and|also|plus)\b|[,;]/.test(t.replace(/\b(lost and found|and check[ -]?out)\b/g, ' ')) && setting(t, c); if (st) return st;   // several settings in one sentence: Set it up by chat does those
  // ---- companies, members, grocery
  if (/^ (add|new|create|set up) (a |the )?(company|travel agent)\b/.test(t)) { const ph = PHONE.exec(raw), n = clip((/\b(?:company|travel agent)\b(?: called| named)?[ :]+(.+?)(?:,| phone| e-?mail|$)/i.exec(raw.replace(ph ? ph[0] : '¦', '').replace(mail ? mail[0] : '¦', '').replace(/[\s,]+(phone|e-?mail)?[\s,:]*$/i, '')) || [])[1] || '', 80).trim(); return { a: 'company_add', name: n.toLowerCase(), phone: ph ? ph[0] : '', email: mail ? mail[0].toLowerCase() : '' }; }
  if (/\b(paid|pays|payment from|received .* from)\b/.test(t)) { const co = core.companies().find(k => k.name && t.includes(' ' + k.name.toLowerCase().replace(/[^a-z0-9$%@_.#'&/:,;+ -]+/g, ' ') + ' ')); if (co) return { a: 'company_pay', id: co.id, amount: amountOf(t) || Math.round(parseFloat((/\b(?:paid|pays) (\d+(?:\.\d\d)?)\b/.exec(t) || [0, 0])[1]) * 100), method: payCode(t, c) }; }
  if ((m = /^ (?:give|add|award) (?:member )?(.*?)\b(\d{2,7}) (?:reward )?points?\b(.*)$/.exec(t)) || (m = /^ (?:take|remove|deduct) (\d{1,7}) (?:reward )?points? (?:off|from) (.*)$/.exec(t))) {
    const off = /^ (take|remove|deduct)/.test(t), rest = off ? m[2] : m[1] + ' ' + m[3], pts = off ? -m[1] : +m[2], no = (/\bmember (?:number )?#?([a-z]*-?\d{2,})\b/.exec(t) || [])[1] || '';
    return { a: 'member_points', points: pts, member: no, name: no ? '' : nameRun(rest.replace(/^\s*(to|for) /, '').trim()), reason: (/\b(?:because|reason|for)\s+(?!member)([^,]{3,80})$/i.exec(raw.replace(/\bpoints?\b.*?\b(to|for) [A-Za-z' ]+?(?=\b(because|reason|for)\b|$)/i, 'points ')) || [])[1] || '' };
  }
  if (/\b(member|rewards?)\b/.test(t) && /^ (link|add|attach|put|remove|unlink|take|sign)\b/.test(t) && rm.length + (knownName(t, core) ? 1 : 0)) { const no = (/\bmember (?:number )?#?([a-z]*-?\d{2,})\b/.exec(t) || [])[1] || ''; return { a: 'member_link', ...about(t.replace(/\bmember (number )?#?[a-z]*-?\d{2,}\b/, ' ').replace(/\b(rewards?|member)\b/g, ' '), core, c), member: no, off: /^ (remove|unlink|take)\b/.test(t) }; }
  if (/\bgrocery\b/.test(t) && (amountOf(t) || /\b\d+(\.\d\d)?\b/.test(t)) && !/\b(report|how much|total)\b/.test(t)) return { a: 'grocery', amount: amountOf(t) || Math.round(parseFloat(/\b(\d+(?:\.\d\d)?)\b/.exec(t)[1]) * 100) };
  // ---- group blocks
  if (/^ (release|end|cancel|drop|remove) (the )?(.*\b(group|block|wedding)\b)/.test(t) && !rm.length) { const n = nameRun(t.replace(/^ (release|end|cancel|drop|remove) (the )?/, '').replace(/\b(group|block|wedding|for|rooms?)\b.*$/, '').trim()) || nameRun((/\bfor (?:the )?([a-z' ]+?)(?: group| wedding|$)/.exec(t.trim()) || [])[1] || ''); return { a: 'group_end', name: n }; }
  if (/^ group \d+ /.test(t)) return { a: 'group_end', id: +/\d+/.exec(t)[0] };
  if ((m = new RegExp('^ (?:block|hold|reserve|book|set aside)(?: off)? ' + NUMW + ' (?!nights?\\b)(.*)$').exec(t)) && (/\b(rooms|kings|queens|doubles|suites)\b/.test(t) || /\b(group|wedding)\b/.test(t)) && numOf(m[1]) > 1 && (!/^ (book|reserve)\b/.test(t) || /\b(rooms|group|wedding|reunion|team)\b/.test(t))) {
    const d = dates(t, c.bdate), g = /\bfor (?:the )?([a-z][a-z' &-]*?)(?=(?: group| wedding| party| team| reunion| family)?(?:$|,| from| on| at| ¦| friday| saturday| sunday| monday| tuesday| wednesday| thursday| this| next| tonight| tomorrow))/.exec(' ' + d.rest.trim() + ' '), kind = (/\b(wedding|group|party|team|reunion|family)\b/.exec(t) || [])[1];
    const at = /\bat \$?(\d{2,4}(?:\.\d\d)?)\b/.exec(t), gn = g ? g[1].trim() : '';
    return { a: 'group_new', count: numOf(m[1]), type: typeOf(d.rest, c), name: gn ? gn + (kind ? ' ' + kind : '') : '', from: d.from, to: d.to, nights: nightsOf(t), amount: amountOf(t) || (at ? Math.round(parseFloat(at[1]) * 100) : 0) };
  }
  // ---- walk-in and a new reservation
  const walk = /\bwalk[- ]?in\b/.test(t) && !/\b(report|list|source|only|rent)\b/.test(t) && /^ (walk[- ]?in\b|(new |add |check ?in )?(a |the )?walk[- ]?in\b|check in (a )?walk)/.test(t);
  const book = /^ (book|reserve|make (a |an )?(new )?(reservation|booking)|new (reservation|booking)|create (a |an )?(new )?(reservation|booking)|add (a |an )?(new )?(reservation|booking))\b/.test(t) && !/booking\.com/.test(t);
  if (walk || book) return stay(walk ? 'walk_in' : 'book', raw, t, c, core);
  if ((m = /^ (.+?) (?:is |are )?(?:not coming|won'?t (?:be coming|come|make it)|will not come) $/.exec(t)) && nameRun(m[1])) { const n = nameRun(m[1]); return { say: 'Should ' + cap1(n) + ' be marked as a no show, or is the reservation cancelled?', choices: [{ label: 'No show', q: 'no show ' + n }, { label: 'Cancel the reservation', q: 'cancel the reservation for ' + n }] }; }
  // ---- prices for days
  if (/\bnew year\b/.test(t) && (x = price(t.replace(/\bnew year\b/, 'new years eve'), c)) && !x.say) return { say: 'New Year: do you mean New Year\'s Eve (Dec 31) or New Year\'s Day (Jan 1)?', choices: [{ label: 'New Year\'s Eve', q: t.trim().replace('new year', 'new years eve') }, { label: 'New Year\'s Day', q: t.trim().replace('new year', 'new years day') }] };
  if ((x = price(deskPrice(t, c) ? t.replace(DESK_ONLY, ' ') : t, c))) return x;
  // ---- change a reservation
  return change(raw, t, c, core);
}
const cap1 = s => s ? s[0].toUpperCase() + s.slice(1) : '';
// "book a king for John Smith friday to sunday, 555-0100, $69" · "walk in Mary Jones, double, 2 nights"
function stay(a, raw, t, c, core) {
  const ph = PHONE.exec(raw), mail = EMAIL.exec(raw); let s = t; if (ph) s = s.replace(ph[0].toLowerCase(), ' '); if (mail) s = s.replace(mail[0].toLowerCase(), ' ');
  const amount = amountOf(s) || (/\b(?:at|rate|price) \$?(\d{2,4}(?:\.\d\d)?)\b/.exec(s) ? Math.round(parseFloat(/\b(?:at|rate|price) \$?(\d{2,4}(?:\.\d\d)?)\b/.exec(s)[1]) * 100) : 0);
  const adults = new RegExp('\\b' + NUMW + ' (?:adults?|people|persons|guests)\\b').exec(s);
  const d = dates(s, c.bdate), room = (/\broom #?([a-z]?\d{1,4}[a-z]?)\b/.exec(s) || [])[1], rm = room ? roomsIn(' ' + room + ' ', c)[0] : '';
  let n = nameRun((/\bfor (?!\d)(?:the )?((?:(?!\b(?:tonight|tomorrow|one|two|three|a)\b).)*)/.exec(d.rest) || [])[1] || '');
  if (!n) n = nameRun(d.rest.replace(/^ (book|reserve|make (a |an )?(new )?(reservation|booking)( for)?|new (reservation|booking)( for)?|create (a |an )?(new )?(reservation|booking)( for)?|add (a |an )?(new )?(reservation|booking)( for)?|new |add )?/, ' ').replace(/^ *(check ?in )?(a |the )?walk[- ]?in( for)?/, ' ').trim());
  if (!n) { const m = /,\s*(?:name(?: is)?\s+)?([a-z][a-z' -]+?)\s*(?:,|$)/g; let z; while (!n && (z = m.exec(d.rest.trim()))) { const w = nameRun(z[1]); if (w && !typeOf(w, c)) n = w; } }
  const nights = nightsOf(s); let from = d.from, to = d.to; if (a === 'walk_in') { if (d.from && !to && d.from > c.bdate) to = d.from; from = ''; }
  return { a, ...(n ? splitName(n) : {}), type: typeOf(d.rest, c), room: rm || '', from, to, nights, amount, phone: ph ? ph[0] : '', email: mail ? mail[0].toLowerCase() : '', adults: adults ? numOf(adults[1]) : 0,
    ...(/\b(our|my|the hotel'?s?) (own )?(web ?site|booking page)\b|\b(website|direct) (booking|reservation)\b|\bbook(ed|ing)? direct\b/.test(t) ? { web: true } : {}) };
}
// "two queens at 89 ... for the desk only": a room TYPE's name, then at / for / to and a number that is not a room = a price
const DESK_ONLY = /\b(only )?(for |at )?(the )?(front[ -]?desk|desk|walk[ -]?ins?)( (only|guests?|customers?))?\b/g;
export function deskPrice(text, c) {
  const t = low(text).replace(/\b(\w+?)s\b/g, '$1');
  const rooms = new Set((c.rooms || []).map(r => String(r.no).toLowerCase()));
  return liveTypes(c).some(y => typePhrases(y).some(k => { const m = new RegExp('(^| )' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/s\b/g, '') + ' (?:room )?(?:at|for|to) \\$?(\\d{1,4}(?:\\.\\d\\d)?)(?![\\w.])(?! ?(?:night|day|people|person|adult|guest|week|room))').exec(t); return !!m && !rooms.has(m[2]); }));
}
// "king 79 this weekend" · "all rooms up 10 dollars on new years eve"
function price(t, c) {
  if (/\b(booking\.com|expedia|agoda|airbnb|ota|otas|online|channex|channel)\b/.test(t)) return null;
  if (/\b(check|refund|charge|fee|post|paid|pay|payment|deposit|balance|guests?|reservation|book|stay|walk|refunds?|sold|nights?)\b/.test(t) && !/\b(for|the) nights?\b/.test(t)) return null;
  if (roomsIn(t.replace(/\b(to|at|by|up|down) \$?\d+(\.\d+)?/g, ' ').replace(/(rate|price|kings?|queens?|doubles?|suites?|rooms) \$?\d+(\.\d+)?/g, ' '), c).length) return null;
  const d = dates(t, c.bdate), all = /\b(all( the| of the)? (rooms|room types|prices|rates)|every ?(room|thing)|all rooms)\b/.test(d.rest) || /^ all \$?\d/.test(d.rest), types = all ? liveTypes(c).map(z => z.code) : allTypes(d.rest, c);
  const word = /\b(rates?|price[sd]?)\b/.test(t);
  if (!types.length && !(word && (d.from || /\b(up|down|raise|lower)\b/.test(t)))) return null;
  const s = d.rest; let m, mode = 'set', amount = 0, pct = 0;
  if ((m = /\b(\d{1,2}(?:\.\d)?) ?(%|percent)/.exec(s))) { pct = +m[1]; mode = /\b(down|lower|drop|off|discount|cut|reduce)\b/.test(s) ? 'pctdown' : 'pctup'; }
  else {
    const up = /\b(up|raise|increase|add)\b|\bmore\b/.test(s), down = /\b(down|lower|drop|reduce|cut)\b|\bless\b|\boff\b/.test(s), to = /\b(?:to|at|=|is) \$?(\d{2,4}(?:\.\d\d)?)\b/.exec(s), by = /\bby \$?(\d{1,3}(?:\.\d\d)?)\b/.exec(s);
    const bare = (/(?<![\w$.])\$?(\d{1,4}(?:\.\d\d)?)(?![\w.%])/.exec(s) || [])[1];
    amount = amountOf(s) || (bare ? Math.round(parseFloat(bare) * 100) : 0);
    if (to && !by) { mode = 'set'; amount = Math.round(parseFloat(to[1]) * 100); } else if (by) { amount = Math.round(parseFloat(by[1]) * 100); mode = down ? 'down' : 'up'; } else if (up && amount && amount <= 5000) mode = 'up'; else if (down && amount && amount <= 5000) mode = 'down';
    if (types.length && /\$ ?0+(\.0+)?(?![\d.])|(^| )0+ (dollars?|bucks)\b|\b(price|rate)s? (is |to |at )?0+(\.0+)?(?![\d.])/.test(s)) return { say: 'A price of $0 is not allowed. Nothing was changed.' };
    if (mode === 'set' && amount && amount < 1500 && !word && !amountOf(s)) return null;
  }
  if (!amount && !pct && !/\b(change|set|raise|lower|increase|drop)\b/.test(t)) return null;
  if (!d.from && !d.to) { if (!word && !/\b(raise|lower|increase|up|down)\b/.test(t) && !(amountOf(s) && /\b(make|set|change)\b/.test(t))) return null; const far = mode === 'set' && amount && types.some(y => { const p = (liveTypes(c).find(z => z.code === y) || {}).rate; return p && (amount < p / 2 || amount > p * 3); }); if (mode === 'set') return { say: 'Is that the price for some nights, or the everyday price?', choices: [{ label: 'Tonight only', q: s.trim() + ' tonight' }, { label: 'This weekend', q: s.trim() + ' this weekend' }, ...(types.length === 1 && amount && !far ? [{ label: 'Everyday price', q: (liveTypes(c).find(z => z.code === types[0]) || {}).name + ' is ' + amount / 100 }] : [])] }; }
  let from = d.from || d.to, to = d.to || d.from; if (d.weekend) to = addDays(to, -1);
  return { a: 'price', types, mode, amount, pct, from: from || '', to: to || '' };
}
// dates, room type, rate, name, phone and e-mail of a reservation that is there
function change(raw, t, c, core) {
  let m;
  const mail = EMAIL.exec(raw), ph = PHONE.exec(raw);
  if ((m = /^ (?:change|update|correct|fix|set|add)\b.*?\b(phone|number|e-?mail|vehicle|car|plate|license plate)\b/.exec(t)) || (m = /\b(phone|e-?mail)\b.* (?:is|should be) /.exec(t))) {
    const field = /mail/.test(m[1]) ? 'email' : /vehicle|car|plate/.test(m[1]) ? 'vehicle' : 'phone';
    const val = field === 'email' ? (mail ? mail[0].toLowerCase() : '') : field === 'phone' ? (ph ? ph[0] : '') : (/\b(?:to|is)\s+(.+)$/i.exec(raw) || [])[1] || '';
    let s = t; if (mail) s = s.replace(mail[0].toLowerCase(), ' '); if (ph) s = s.replace(ph[0].toLowerCase(), ' '); const w = about(s.replace(/\b(to|is|should be)\b[^']*$/, ' ').replace(/\b(phone|number|e-?mail|vehicle|car|license plate|plate)\b( (on|for|of))?/g, ' for '), core, c);
    if (w.room || w.name || w.id) return { a: 'res_field', field, ...w, text: clip(val, 100) };
  }
  if ((m = /^ (?:change|correct|fix|update) (?:the )?name (?:on|of|for) (.+?) to (.+) $/.exec(t)) || (m = /^ rename (.+?) to (.+) $/.exec(t))) { const w = about(' ' + m[1] + ' ', core, c), v = (/\bto\s+(.+)$/i.exec(raw) || [])[1] || m[2]; if ((w.room || w.name) && nameRun(m[2])) return { a: 'res_field', field: 'name', ...w, text: clip(v, 80) }; return null; }
  if (/^ (change|set|make|update|move|shorten|push|switch)\b/.test(t) || /\b(rate|price)\b.*\b(is|should be)\b/.test(t) || /^ (rate|price) /.test(t)) {
    if ((m = new RegExp('\\b' + NUMW + ' (adults?)\\b').exec(t))) { const w = about(t.replace(m[0], ' '), core, c); if (w.room || w.name) return { a: 'res_field', field: 'adults', ...w, text: String(numOf(m[1])) }; }
    const d = dates(t, c.bdate);
    if (/\b(rate|price)\b/.test(t) || (/\$\s*\d/.test(t) && /\bto\b/.test(t))) {
      const v = (/\b(?:to|is|at|be) \$?(\d{1,4}(?:\.\d\d)?)\b/.exec(d.rest) || /(\$\s*\d+(?:\.\d\d)?)/.exec(d.rest) || /\b(?:rate|price) (?:for |on |of )?(?:room )?#?[a-z]?\d+[a-z]? (?:[a-z]+ )?\$?(\d{2,4}(?:\.\d\d)?)\b/.exec(d.rest) || [])[1];
      const w = about(d.rest.replace(/\b(to|is|at|be) \$?[\d.]+/, ' ').replace(/\$\s*[\d.]+/, ' '), core, c);
      if (w.room || w.name || w.id) { const amount = v ? Math.round(parseFloat(String(v).replace(/[$\s]/g, '')) * 100) : 0; return d.from ? { a: 'night_rate', ...w, from: d.from, amount } : { a: 'res_rate', ...w, amount }; }
      return null;
    }
    const side = /\b(arrival|arrive|arrives|arriving)\b/.test(t) ? 'arrive' : /\b(departure|depart|departs|leave|leaves|leaving|check[ -]?out)\b/.test(t) ? 'depart' : '';
    const nights = nightsOf(t);
    if (d.from || d.to || (nights && /\b(stay|reservation|booking|shorten|make)\b/.test(t))) {
      if (/\bto (a |an )?[a-z]+ (room|suite)\b/.test(d.rest)) return null;
      const w = about(d.rest.replace(new RegExp('\\b' + NUMW + ' nights?\\b'), ' ').replace(/\b(dates?|arrival|departure|arrive|depart|leave|leaving|stay|reservation|booking)\b/g, ' '), core, c);
      if (w.room || w.name || w.id) return { a: 'res_dates', ...w, side, from: d.from, to: d.to, nights };
      if (/\b(dates?|arrival|departure|reservation|stay)\b/.test(t)) return { a: 'res_dates', side, from: d.from, to: d.to, nights };
      return null;
    }
    const type = typeOf(t.replace(/\b(room )?#?[a-z]?\d+[a-z]?\b/g, ' '), c);
    if (type && !/^ (move|switch)\b.*\b\d/.test(t)) { const w = about(t.replace(/\b(to|into)\b.*$/, ' ').replace(/\b(room type|type|reservation|booking)\b/g, ' ').replace(/^ (make|set|change|switch) /, ' for '), core, c); if (!w.name) { const n = knownName(t, core); if (n) w.name = n; } if (w.name && !/^ move\b/.test(t)) return { a: 'res_type', ...w, type }; if (w.name && /^ move\b/.test(t)) return { a: 'res_type', ...w, type }; }
    if (/\b(dates?)\b/.test(t)) { const w = about(t.replace(/\bdates?\b/g, ' '), core, c); if (w.room || w.name) return { a: 'res_dates', ...w }; }
  }
  if (/^ shorten\b/.test(t)) return { a: 'res_dates', ...about(t.replace(/^ shorten (the )?(stay (of|for) )?/, ' for '), core, c) };
  return null;
}

/* ---------- several rooms or guests in one order ---------- */
function many(text, c, core) {
  const raw = strip(text), t = low(raw); if (QUESTION.test(raw) || /\$|\b(refund|charge|fee|paid|pay|deposit|extend|move|re-?check|check back|back in)\b/.test(t)) return null;
  const inh = core.activeRes().filter(r => r.status === 'inhouse' && r.room), arr = core.activeRes().filter(r => r.status === 'reserved' && r.arrive <= c.bdate), due = inh.filter(r => r.depart <= c.bdate);
  const CO = /\bcheck(ed|ing|s)?[ -]?out\b|\bcheckouts?\b/.test(t), CI = /\bcheck(ed|ing|s)?[ -]?in\b/.test(t), rooms = roomsIn(t, c), all = /\b(all|every|everyone|everybody)\b/.test(t), dueWords = /\b(due ?outs?|due out|departures|departing|leaving)\b/.test(t), m = /\b(clean|dirty|ready|inspected)\b/.exec(t);
  const byRes = (action, list, label) => list.length ? { list: list.slice(0, 40).map(r => ({ action, id: r.id, room: r.room || '', name: r.last + ' ' + (r.first || '') })), label } : { say: 'There is nobody ' + label + '.' };
  if (all && dueWords && m) { const l = due.map(r => r.room); return l.length ? { one: { action: 'room_status', rooms: l, cond: m[1] === 'dirty' ? 'D' : m[1] === 'clean' ? 'C' : 'R' } } : { say: 'No room is due out today.' }; }
  if (rooms.length > 1 && m && /^ (mark|set|make) [\d ,#a-z-]*(clean|dirty|inspected|ready) $/.test(t) && !CO && !CI) return { one: { action: 'room_status', rooms, cond: m[1] === 'dirty' ? 'D' : m[1] === 'clean' ? 'C' : 'R' } };
  if (all && m && !rooms.length && /\brooms?\b/.test(t) && !CO && !CI) {
    const occ = new Set(inh.map(r => r.room)), st = core.roomState();
    let l = c.rooms.map(r => r.no); if (/\bvacant|empty\b/.test(t)) l = l.filter(n => !occ.has(n)); if (/\boccupied\b/.test(t)) l = l.filter(n => occ.has(n)); if (/\bdirty rooms\b/.test(t) && m[1] !== 'dirty') l = l.filter(n => (st[n] || {}).cond === 'D');
    return l.length ? { one: { action: 'room_status', rooms: l, cond: m[1] === 'dirty' ? 'D' : m[1] === 'clean' ? 'C' : 'R' } } : { say: 'No room fits that.' };
  }
  if (all && CO && (dueWords || /\b(today|today's)\b/.test(t))) return byRes('check_out', due, 'due out today');
  if (all && CI && /\b(arrivals?|arriving|today|today's)\b/.test(t)) return byRes('check_in', arr, 'arriving today');
  if (all && /\bno[ -]?shows?\b/.test(t) && /\b(arrivals?|arriving|today|today's)\b/.test(t)) return byRes('no_show', arr, 'arriving today');
  const verb = CO ? 'check_out' : CI ? 'check_in' : /\bno[ -]?show\b/.test(t) ? 'no_show' : /^ cancel\b/.test(t) ? 'cancel_res' : '';
  if (verb && rooms.length > 1 && !(CO && CI)) return { list: rooms.slice(0, 40).map(room => ({ action: verb, room })) };
  if (verb && !rooms.length) { const mm = /^ (?:check(?:ed)?[ -]?(?:in|out)|no[ -]?show|cancel)(?: the reservations? (?:of|for))? (.+) $/.exec(t); if (mm && /,| and /.test(mm[1])) { const names = mm[1].split(/,| and /).map(s => nameRun(s.trim())).filter(Boolean); if (names.length > 1) return { list: names.map(name => ({ action: verb, name })) }; } }
  return null;
}

/* ---------- the talk: keeping it going ---------- */
const clean = (o, c) => {   // the order that comes back from the screen: only known fields, plain types
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null; const out = {};
  if (o.kind === 'more' || (typeof o.a === 'string' && ACTS.includes(o.a))) {
    if (!ACTS.includes(o.a)) return null; out.a = o.a;
    for (const k of ['room', 'name', 'last', 'first', 'type', 'phone', 'email', 'field', 'what', 'mode', 'w', 'page', 'rep', 'title', 'code', 'method', 'set', 'status', 'side', 'member', 'want']) if (typeof o[k] === 'string') out[k] = clip(o[k], 100);
    for (const k of ['text', 'reason']) if (typeof o[k] === 'string') out[k] = clip(o[k], 500);
    for (const k of ['to', 'from']) if (typeof o[k] === 'string' && (isDate(o[k]) || (k === 'to' && o.a === 'assign_room'))) out[k] = clip(o[k], 10);
    for (const k of ['id', 'nights', 'amount', 'pct', 'adults', 'count', 'line', 'points', 'index']) if (Number.isFinite(o[k])) out[k] = Math.round(o[k]);
    for (const k of ['pay', 'last', 'off', 'on', 'print']) if (typeof o[k] === 'boolean') out[k] = o[k];
    if (typeof o.last === 'string') out.last = clip(o.last, 60);
    if (Array.isArray(o.rooms)) out.rooms = o.rooms.map(String).filter(n => c.rooms.some(r => r.no === n)).slice(0, 80);
    if (Array.isArray(o.types)) out.types = o.types.map(String).filter(n => c.types.some(r => r.code === n));
    if (Array.isArray(o.add)) out.add = o.add.slice(0, 300).filter(e => e && typeof e === 'object').map(e => ({ name: clip(e.name, 60), from: String(e.from), to: String(e.to), type: String(e.type), rate: Math.round(Number(e.rate)) || 0 })).filter(e => isDate(e.from) && isDate(e.to));
    if ('value' in o && ['string', 'number', 'boolean'].includes(typeof o.value)) out.value = o.value;
    return out;
  }
  return null;
};
// the answer to the question just asked ("How many nights?" -> "2")
function fill(text, need, c, core) {
  const raw = strip(text), t = low(raw), x = { ...need }, want = x.want || ''; delete x.kind; delete x.want; if (!want) return null;
  if (t.trim().split(' ').length > 12 && !['text', 'reason', 'gname'].includes(want)) return null;
  const d = dates(t, c.bdate), n = /^\s*\$?\s*(\d{1,7}(?:\.\d\d)?)\s*(dollars|bucks|points?|rooms?|nights?|%)?\s*$/i.exec(raw);
  const num = /^\s*(?:number|#)\s*#?(\d{4,8})\s*$/i.exec(raw), line = /^\s*(?:line|work order|item|entry|group)\s+(\d+)\s*$/i.exec(raw), mem = /^\s*member\s+#?([\w-]+)\s*$/i.exec(raw), rec = /^\s*recurring (\d+)\s*$/i.exec(raw);
  if (num) { const w = about(' number ' + num[1] + ' ', core, c); if (w.id) { x.id = w.id; x.room = ''; x.name = ''; return x; } }
  if (line) { x.line = +line[1]; if (x.a === 'group_end') x.id = +line[1]; return x; }
  if (mem) { x.member = mem[1]; return x; }
  if (rec) { x.index = +rec[1] - 1; return x; }
  const type = typeOf(t, c), rooms = roomsIn(t, c);
  switch (want) {
    case 'who': { if (rooms[0]) { x.room = rooms[0]; x.id = 0; x.name = ''; return x; } const nn = knownName(t, core) || nameRun(t.trim()); if (nn) { x.name = nn; x.id = 0; x.room = ''; return x; } return null; }
    case 'name': { const nn = nameRun(t.replace(/^ (it'?s|the name is|name is) /, ' ').trim()); if (!nn) return null; Object.assign(x, splitName(nn)); if (x.a === 'dnr_remove') x.name = nn; const extra = x.a === 'book' || x.a === 'walk_in' ? stayBits(t.replace(nn, ' '), c) : {}; return { ...extra, ...x }; }
    case 'gname': { if (/^\s*\d+\s*$/.test(raw)) return null; x.name = clip(raw.replace(/^(it'?s |called |the )/i, '').replace(/[.]+$/, ''), 80).toLowerCase(); return x.name ? x : null; }
    case 'from': if (!d.from && !d.to) return null; x.from = d.from || d.to; if (d.to && d.ranged) x.to = d.weekend && x.a === 'price' ? addDays(d.to, -1) : d.to; if (nightsOf(t)) x.nights = nightsOf(t); return x;
    case 'nights': { const v = nightsOf(t) || (n ? +n[1] : numOf(t.trim())); if (v > 0 && v < 400) { x.nights = v; return x; } if (d.from) { x.to = d.to || d.from; return x; } return null; }
    case 'type': if (!type) return null; x.type = type; x.room = ''; return x;
    case 'types': { if (/\ball\b|every/.test(t)) { x.types = liveTypes(c).map(z => z.code); return x; } const l = allTypes(t, c); if (!l.length) return null; x.types = l; return x; }
    case 'amount': { const v = amountOf(raw) || (n ? Math.round(parseFloat(n[1]) * 100) : 0); if (!v) return null; x.amount = v; return x; }
    case 'count': { const v = n ? +n[1] : numOf(t.trim()); if (!v || v > 500) return null; x.count = v; return x; }
    case 'points': if (!n) return null; x.points = +n[1]; return x;
    case 'to': if (!rooms[0]) return null; x.to = rooms[0]; return x;
    case 'rooms': if (!rooms.length) return null; x.rooms = rooms; return x;
    case 'email': { const m = EMAIL.exec(raw); if (!m) return null; x.email = m[0].toLowerCase(); return x; }
    case 'hkname': { const nn = nameRun(t.trim()); if (!nn) return null; x.name = nn; return x; }
    case 'method': { const k = payCode(t, c); if (!k) return null; x.method = k; return x; }
    case 'text': { const v = raw.trim(); if (!v || v.length > 500) return null; if (x.a === 'res_field' && x.field === 'phone' && !PHONE.test(v)) return null; if (x.a === 'res_field' && x.field === 'email' && !EMAIL.test(v)) return null; x.text = v; return x; }
    case 'reason': { const v = clip(String(text).trim(), 200); if (!v) return null; x.reason = v; return x; }
    case 'value': { let v = null; if (x.set === 'checkoutTime' || x.set === 'checkinTime' || x.set === 'auditTime') v = timeOf(t) || null; else if (n) v = /Fee|Deposit|Fixed/i.test(x.set) && x.set !== 'depPct' ? Math.round(parseFloat(n[1]) * 100) : +n[1]; if (v == null) return null; x.value = v; return x; }
    case 'member': { const nn = nameRun(t.trim()); if (/^\s*#?[\w-]*\d+\s*$/.test(raw)) x.member = raw.trim().replace('#', ''); else if (nn) x.name = nn; else return null; return x; }
  }
  return null;
}
const stayBits = (t, c) => { const d = dates(t, c.bdate), o = {}; const ty = typeOf(d.rest, c); if (ty) o.type = ty; if (d.from) o.from = d.from; if (d.to) o.to = d.to; if (nightsOf(t)) o.nights = nightsOf(t); return o; };
// does this look like a new order of its own (so it is not the answer to the question)?
const newOrder = (text, c, core) => { const t = low(strip(text)); return /^ (check|book|reserve|walk|refund|cancel|void|print|e-?mail|send|mark|block|unblock|move|extend|post|take|assign|undo|reinstate|open|run|remind|tell|add|put|change|set|make|remove|stop|show|work order)\b/.test(t) && t.trim().split(' ').length > 1; };

/* ---------- one card, with what "undo" and "same for" need ---------- */
const actAgain = (core, c, x, card) => {   // for the older orders (hotel-act.js)
  const o = { ...x, amount: x.amount ? x.amount / 100 : 0 }, a = card.args || {}; let undo = null, sayIt = '';
  const res = id => { try { return core.getRes(id); } catch (e) { return null; } };
  if (card.op === 'checkIn') undo = { a: 'undo_checkin', id: a.id };
  else if (card.op === 'checkOut') undo = { a: 'undo_checkout', id: a.id };
  else if (card.op === 'cancel' || card.op === 'noShow') undo = { a: 'reinstate', id: a.id };
  else if (card.op === 'roomCond') sayIt = 'Say which rooms and Clean or Dirty.';
  else if (card.op === 'blockAddMany') undo = { a: 'unblock', rooms: a.rooms };
  else if (card.op === 'resSave') { const r = res(a.id); if (r && a.depart) undo = { a: 'res_dates', id: r.id, side: 'depart', from: r.depart }; else if (r && a.room) undo = { a: 'assign_room', id: r.id, to: r.room }; }
  else if (card.op === 'recurAdd') undo = { a: 'recur_remove', id: a.id, code: a.code };
  else if (card.op === 'post') undo = { a: 'void_line', id: a.res, code: a.refund ? a.code : a.code, amount: a.amount, pay: a.kind === 'payment', last: true };
  else sayIt = 'That one cannot be undone from the chat. Open the reservation and fix it there.';
  // a posted line is voided again only when exactly one new line fits it: remember where the folio ended
  if (card.op === 'post') undo = { ...undo, since: core.one('SELECT COALESCE(MAX(id),0) n FROM lines').n };
  return { o, act: true, undo, say: sayIt, after: card.op === 'post' || !card.op ? [] : setsOf(core, core.cfg(), card.op, a) };
};
export function actCard(core, c, me, x) {
  const out = ACT.card(core, c, me, x);
  if (out.card) { otaWarn(core, c, out); const k = out.card; k.again = actAgain(core, c, x, k); if (k.op) k.seen = [seenOf(core, core.cfg(), k.op, k.args)]; }
  else if (out.pick && !out.choices) out.choices = out.pick.filter(p => p.room).map(p => ({ label: p.name + ' · room ' + p.room, q: p.room }));
  return out;
}
export function moreCard(core, c, me, x) {
  const out = build(core, c, me, x);
  if (out.card) {
    otaWarn(core, c, out);
    const k = out.card, o = { ...x, kind: 'more' }; delete o.want;
    const undo = k.undoArgs ? { op: k.op, args: k.undoArgs, title: 'Undo: ' + k.title, lines: ['Puts it back the way it was.'] } : k.undo || (k.op === 'resSave' && x.a === 'book' ? { a: 'cancel', last: k.args.last, first: k.args.first, arrive: k.args.arrive } : x.a === 'walk_in' ? { a: 'walkin', room: k.args.room } : x.a === 'undo_checkin' ? { act: { action: 'check_in', room: (core.getRes(k.args.id) || {}).room || '' } } : x.a === 'undo_checkout' ? { act: { action: 'check_out', room: core.getRes(k.args.id).room || '' } } : x.a === 'reinstate' ? { act: { action: 'cancel_res', name: core.getRes(k.args.id).last } } : x.a === 'block_dates' ? { a: 'unblock', rooms: k.args.rooms } : null);
    const list = k.ops || (k.op ? [[k.op, k.args]] : []), after = k.sets || list.flatMap(([op, a]) => setsOf(core, c, op, a));
    if (list.length) k.seen = list.map(([op, a]) => seenOf(core, c, op, a));
    delete k.undoArgs; delete k.undo; delete k.sets;
    k.again = { o, undo, after, say: undo ? '' : UNDO_SAY[x.a] || 'I cannot undo that one from the chat.' };
    if (k.open) k.again = { o, undo: null, say: 'Opening a window changes nothing, so there is nothing to undo.' };
  }
  return out;
}
const UNDO_SAY = { wo_add: 'A work order cannot be taken back; say ‘work order done’ for that room.', wo_done: 'Open a new work order if it is not fixed.', lf_add: 'Open Manage › Lost and Found to remove the item (manager).', chat_post: 'Delete the message in Staff Chat.', email: 'An e-mail that was sent cannot be taken back.', audit_mail: 'An e-mail that was sent cannot be taken back.', company_add: 'Open Companies to change it or turn it off.', company_pay: 'Open the company account to correct the payment.', reminder: 'Open the reservation and delete the reminder.', void_line: 'A void cannot be undone. Post the charge or payment again.', line_edit: 'Say the amount again to correct the new line.', reinstate: 'Say ‘cancel the reservation for …’.', optimize: 'Say ‘take the room off …’ for a room you do not want.', grocery: 'Open the grocery drawer and press × on the entry.', hk_assign: 'Say who should have the rooms.', group_new: 'Say ‘end the … group block’.' };

/* ---------- follow-ups on the last card ---------- */
function follow(core, c, me, text, prev) {
  const raw = strip(text), t = low(raw); if (!prev || !prev.again || !prev.again.o) return null;
  const again = prev.again, done = !!prev.done, o = again.o;
  if (/^ (undo|undo (that|it|the last one)|put (it|that) back|take (it|that) back|reverse (that|it)) $/.test(t)) {
    if (!done) return say('Nothing was done yet, so there is nothing to undo. Just do not press the button.', []);
    const u = again.undo; if (!u) return say(String(again.say || 'I cannot undo that one from the chat.').slice(0, 300));
    const diff = changed(core, c, again.after); if (diff) return say('I will not undo it, because it changed after that card. ' + diff + ' Nothing was changed.');
    if (u.x) { const x = clean(u.x, c); if (!x) return say('I cannot undo that one from the chat.'); const out = moreCard(core, c, me, x); if (out.card) { if (x.a === 'setting') out.card.title = out.summary = 'Put it back: ' + out.card.title.replace(/^Change the setting: /, ''); out.card.label = 'Put it back'; } return out; }
    if (u.op) return undoOp(core, c, me, u);
    if (u.a === 'void_line') {   // exactly the line that card posted, or nothing
      const l = core.rows('SELECT id FROM lines WHERE res=? AND id>? AND code=? AND ABS(amount)=? AND COALESCE(voided,0)=0', Number(u.id) || 0, Number(u.since) || 0, String(u.code), Number(u.amount) || 0);
      return l.length === 1 ? moreCard(core, c, me, { a: 'void_line', id: Number(u.id), line: l[0].id }) : say(l.length ? 'More than one line like that was posted since, so I will not guess which. Open the folio and void the right one.' : 'I cannot find that line any more; it may already be voided. Nothing was changed.');
    }
    if (u.act) return actCard(core, c, me, ACT.fromAi(u.act, c) || {});
    if (u.a === 'cancel') { const r = pool(core, ['reserved']).find(z => z.last === u.last && (z.first || '') === (u.first || '') && z.arrive === u.arrive); return r ? actCard(core, c, me, { action: 'cancel_res', name: (r.last + ' ' + (r.first || '')).trim(), room: r.room || '', reason: 'Booked by mistake' }) : say('I could not find that new booking any more.'); }
    if (u.a === 'walkin') return moreCard(core, c, me, { a: 'undo_checkin', room: String(u.room || '') });   // (who is in the room was checked above)
    const x = clean(u, c); return x ? moreCard(core, c, me, x) : say('I cannot undo that one from the chat.');
  }
  // "same for 116" / "116 too"
  let m = /^ (?:and )?(?:do )?(?:the )?same (?:thing )?(?:for|on|with|to) (.+) $/.exec(t) || /^ (?:and |also |now )?(?:do )?(?:room )?#?([a-z]?\d{1,4}[a-z]?(?:(?:,| and)? #?[a-z]?\d{1,4}[a-z]?)*) (?:too|as well|also) $/.exec(t) || /^ (?:and |now |also )?(?:for |on )(?:room )?#?([a-z]?\d{1,4}[a-z]?) $/.exec(t);
  if (m) { const rooms = roomsIn(' ' + m[1] + ' ', c), name = rooms.length ? '' : nameRun(m[1]); if (!rooms.length && !name) return null; return several(rooms.length ? rooms.map(r => swap(core, c, me, again, { room: r })) : [swap(core, c, me, again, { name })]); }
  // "no, 115 not 114" / "make it 3 nights" / "actually friday"
  m = /^ (?:no|nope|sorry|actually|i meant|i mean|make (?:that|it)|change (?:that|it) to|not that|wait)\b[ ,]*(.*) $/.exec(t);
  if (!m || /^ no[ -]?show/.test(t)) return null;
  let rest = m[1].replace(/^(i meant|make (it|that)|it'?s|to) /, ''); if (!rest) return null;
  const not = /\bnot (?:room )?#?([a-z]?\d{1,4}[a-z]?)\b/.exec(rest); if (not) rest = rest.replace(not[0], ' ');
  const ch = {}, rooms = roomsIn(' ' + rest + ' ', c), amount = amountOf(rest), d = dates(' ' + rest + ' ', c.bdate), nights = nightsOf(' ' + rest + ' '), type = typeOf(' ' + rest + ' ', c), pay = payCode(' ' + rest + ' ', c);
  if (amount) ch.amount = amount; if (nights) ch.nights = nights; if (d.from) ch.from = d.from; if (d.to && d.ranged) ch.to = d.to; if (type) ch.type = type; if (pay) ch.method = pay;
  if (rooms[0] && !amount && !nights) ch.room = rooms[0];
  if (!Object.keys(ch).length) { const bare = /^\s*(\d{1,5}(?:\.\d\d)?)\s*$/.exec(rest); if (bare && (o.amount || o.value != null)) ch.amount = Math.round(parseFloat(bare[1]) * 100); else return null; }
  const out = swap(core, c, me, again, ch); if (out.card) { out.card.replaces = !done; if (done) out.card.warnings.push('The first one was already done. To take it back, say ‘undo’ on it.'); }
  return out;
}
// the same order with some words changed
function swap(core, c, me, again, ch) {
  const o = again.o;
  if (again.act) {
    const x = ACT.fromAi(o, c); if (!x) return say('Say the whole order again, please.');
    if (ch.room) { if (x.action === 'move' && x.to) x.to = ch.room; else { x.room = ch.room; x.name = ''; x.rooms = x.rooms && x.rooms.length ? [ch.room] : x.rooms; } }
    if (ch.name) { x.name = ch.name; x.room = ''; }
    if (ch.amount) x.amount = ch.amount; if (ch.nights) { x.nights = ch.nights; x.days = ch.nights; x.until = ''; } if (ch.method) x.method = ch.method;
    return actCard(core, c, me, x);
  }
  const x = clean(o, c); if (!x) return say('Say the whole order again, please.');
  if (ch.room) { if (x.a === 'assign_room') x.to = ch.room; else if (x.rooms) x.rooms = [ch.room]; else { x.room = ch.room; x.id = 0; x.name = ''; } }
  if (ch.name) { x.name = ch.name; x.id = 0; x.room = ''; }
  for (const k of ['amount', 'nights', 'from', 'type', 'method']) if (ch[k]) x[k] = ch[k];
  if (ch.from) { x.to = ch.to || (x.a === 'price' ? ch.from : x.a === 'assign_room' ? x.to : ''); }
  if (ch.nights && x.a !== 'res_dates') x.to = '';
  if (ch.amount && x.a === 'setting') x.value = /Fee|Deposit|Fixed/i.test(x.set || '') ? ch.amount : Math.round(ch.amount / 100);
  return moreCard(core, c, me, x);
}
function undoOp(core, c, me, u) {
  const OPS = ['configSave', 'rulesSave', 'resSave', 'nightRateSet', 'hkSet', 'lfSave', 'dnrAdd', 'memberLink', 'memberUnlink', 'memberAdjust', 'groupSave', 'blockAdd', 'recurAdd'];
  if (!OPS.includes(u.op) || !u.args || typeof u.args !== 'object') return say('I cannot undo that one from the chat.');
  const args = JSON.parse(JSON.stringify(u.args).slice(0, 60000));
  return { ok: true, understood: true, tool: 'action', summary: clip(u.title, 200) || 'Undo', card: { action: 'undo', title: clip(u.title, 200) || 'Undo', lines: (Array.isArray(u.lines) ? u.lines : []).slice(0, 8).map(l => clip(l, 200)), warnings: [], op: u.op, args, label: 'Put it back', seen: [seenOf(core, c, u.op, args)] } };
}
// A card was refused because something changed: the same order, worked out again from what is there now.
export function redo(core, c, me, again) {
  const o = again && again.o; if (!o) return say('Say it again, please.');
  try {
    if (again.act) { const x = ACT.fromAi(o, c); return x ? actCard(core, c, me, x) : say('Say it again, please.'); }
    const x = clean(o, c); return x ? moreCard(core, c, me, x) : say('Say it again, please.');
  } catch (e) { if (e && e.code) return say(e.message); throw e; }
}
const pool = (core, statuses) => core.rows('SELECT data FROM res WHERE status IN (' + statuses.map(() => '?').join(',') + ') ORDER BY id DESC LIMIT 500', ...statuses).map(x => JSON.parse(x.data));

// several answers -> one message with the cards in order
function several(outs) {
  outs = outs.filter(Boolean); if (outs.length === 1) return outs[0];
  const cards = outs.filter(o => o.card).map(o => o.card), rest = outs.filter(o => !o.card), q = rest.find(o => o.need);
  if (!cards.length) return q || rest[0];
  const lines = rest.map(o => o.summary);
  return { ok: true, understood: true, tool: 'action', summary: cards.length + (cards.length === 1 ? ' card' : ' cards') + '. Press the button on each one, in order.' + (lines.length ? ' Not ready: ' + lines.join(' ') : ''), cards, ...(q && rest.length === 1 ? { need: q.need, ...(q.choices ? { choices: q.choices } : {}) } : {}) };
}
// "check out 101 and e-mail the folio to him", "walk in Mary …; take cash"
const SPLIT = /\s*(?:;|\band then\b|\bthen\b|\.\s+(?=[a-z])|,?\s+and\s+(?=(?:also )?(?:check|post|take|mark|put|book|walk|move|extend|refund|cancel|print|e-?mail|send|add|block|unblock|assign|void|open|close|remind|make|set|undo)\b)|,\s*(?=(?:also )?(?:check|post|take|mark|book|walk|move|extend|refund|cancel|print|e-?mail|block|unblock|assign|void)\b))\s*/i;
function one(core, c, me, text) {
  const x = parse(text, c, core);
  if (x) return x.say ? say(x.say, x.choices) : moreCard(core, c, me, x);
  const m = many(text, c, core); if (m) return m.say ? say(m.say) : m.one ? actCard(core, c, me, m.one) : several(m.list.map(o => listCard(core, c, me, o)));
  const raw = strip(text); if (QUESTION.test(raw)) return null;
  const a = ACT.parseLocal(raw, c); return a ? actCard(core, c, me, a) : null;
}
function listCard(core, c, me, o) { const x = { rooms: [], ...o, reason: '', amount: 0 }; return actCard(core, c, me, x); }
const whole = t => /\bre-?check|\bcheck(ed)?[ -]?out\b.*\bcheck(ed)?[ -]?(back )?in\b|\bnew folio\b/i.test(t);
function jobs(core, c, me, text) {
  if (whole(text) || after(strip(text)) || /\b(note|staff chat|tell the|remind|work ?order|do not rent|dnr|lost and found)\b/i.test(text)) return null;
  const parts = String(text).split(SPLIT).map(s => s && s.trim()).filter(Boolean); if (parts.length < 2 || parts.length > 8) return null;
  const outs = []; let last = '';
  for (let p of parts) {
    p = p.replace(/^(also|then|and)\s+/i, '');
    const who = named(core, c, p); if (who && who.text) p = who.text; else if (who) { outs.push(who.order ? moreCard(core, c, me, who.order) : say(who.say, who.choices)); continue; }
    const room = roomsIn(low(p), c)[0];
    if (!room && last && !/\b(for|to) [A-Z]/.test(p) && /^(check|take|post|print|e-?mail|send|mark|refund|charge|make)\b/i.test(p) && !/\ball\b/i.test(p)) p = p.replace(/\b(him|her|them|it|the room)\b/i, 'room ' + last).replace(/$/, /\b(him|her|them|it|the room)\b/i.test(p) ? '' : ' on ' + last);
    else if (room) last = room;
    const o = one(core, c, me, p); if (!o) return null; outs.push(o);
  }
  return several(outs);
}

// a mistyped name is said on the card
const tell = (out, note) => { if (note && out && out.card) out.card.warnings.push(note); return out; };

/* ---------- the one door ---------- */
// ctx: { need, prev } from the screen. Read only.
export function handle(core, c, me, text, ctx) {
  const need = ctx && ctx.need, prev = ctx && ctx.prev, safe = f => { try { return f(); } catch (e) { if (e && e.code) return say(e.message); throw e; } };
  return safe(() => {
    if (cardTyped(text)) return say('Do not type card numbers in the chat. Take the card on the card terminal. Nothing was done.');
    const typed = String(text), said = plain(text, c), reworded = said !== typed.trim().replace(/[\s.!]+$/, '');
    text = said;
    const fl = follow(core, c, me, text, prev); if (fl) return fl;
    // the two words alone open the window for those who run the audit (for others they stay a question about the report)
    if (/^\s*(the |my |our )?night audit( now| please| time)?\s*[.!]*$/i.test(text) && (me.master || ['owner', 'manager', 'night'].includes(me.role))) return moreCard(core, c, me, { a: 'window', w: 'nightAudit' });
    const who = named(core, c, text);   // the guest's name instead of the room (hotel-actname.js)
    if (who && who.say) return { ...say(who.say, who.choices), guest: true };
    if (who && who.order) return tell(moreCard(core, c, me, who.order), who.note);
    if (who && who.text) {   // the same order with the room number: the newer rules, else the older ones
      let out = handle(core, c, me, who.text, ctx);
      if (!out) { const x = ACT.parseLocal(who.text, c); if (x) out = actCard(core, c, me, x); }
      return out ? tell(out, who.note) : null;
    }
    const mine = need && need.kind === 'more' ? clean(need, c) : null;
    if (mine && !newOrder(text, c, core)) { if (/^\s*(no|never ?mind|cancel|stop|forget it)\s*[.!]*$/i.test(text)) return { ...say('OK. Nothing was changed.'), drop: true }; const x = fill(text, mine, c, core); if (x) return moreCard(core, c, me, x); }
    const j = jobs(core, c, me, text); if (j) return j;
    const x = parse(text, c, core); if (x) return x.say ? say(x.say, x.choices) : moreCard(core, c, me, x);
    const m = many(text, c, core); if (m) return m.say ? say(m.say) : m.one ? actCard(core, c, me, m.one) : several(m.list.map(o => listCard(core, c, me, o)));
    // one of the older orders, said another way: the older rules read the plain wording
    if ((reworded || text !== said) && !QUESTION.test(strip(text)) && !/\?\s*$/.test(typed)) { const x2 = ACT.parseLocal(strip(text), c); if (x2) { const out = actCard(core, c, me, x2); return x2.action === 'check_in' && !x2.room && out.problem ? null : out; } }
    return null;
  });
}
// Is this something the chat does itself (so the written guide must not take it first)?
export function claims(core, c, me, text, ctx) { if (ctx && ctx.prev && follow(core, c, me, text, ctx.prev)) return true; const o = handle(core, c, me, text, null); return !!(o && (o.card || o.cards || o.need || o.guest)); }

/* ---------- only when the rules do not understand: the owner's AI PC picks from a short list and copies words ---------- */
const ASK_LIST = {
  stay: { hint: /\b(book|booking|reservation|room for|put (him|her|them|us)?\s*(in|up)|walk|sign (him|her|them) in|needs? a room|wants? a room|staying)\b/i, list: { book: 'a new reservation for a later or named date', walk_in: 'a guest without a booking takes a room now' } },
  res: { hint: /\b(dates?|arriv|leave|leaving|rate|price|phone|e-?mail|note|name|come back|coming back)\b/i, list: { res_dates: 'change the dates of a booking', res_rate: 'change the nightly rate of one booking', note: 'write a note on a booking' } },
  room: { hint: /\b(broken|leak|fix|not working|repair|clogged|smell|out of (order|use|service)|can'?t (be )?(used|sold)|found|left behind)\b/i, list: { wo_add: 'something is broken in a room: open a work order', block_dates: 'do not sell a room on some days', unblock: 'a room can be sold again', lf_add: 'a thing was found in a room' } },
  desk: { hint: /\b(staff|team|everyone|print|paper|copy|report|list|drawer|shift|audit)\b/i, list: { chat_post: 'a message for the staff', print_folio: 'print the folio of a guest', report: 'open a report or list', shift: 'open or close the cashier shift' } },
};
const WORDS = ['name', 'room', 'type', 'when', 'until', 'nights', 'amount', 'phone', 'text'];
export function aiAsk(text) {
  const raw = strip(text); if (!raw || QUESTION.test(raw) || /\?\s*$/.test(String(text)) || CARDNO.test(String(text)) || raw.split(/\s+/).length < 3) return null;
  if (/\b(password|pin|key|private|consent|delete)\b/i.test(raw)) return null;
  const list = {}; for (const g of Object.values(ASK_LIST)) if (g.hint.test(raw)) Object.assign(list, g.list);
  if (!Object.keys(list).length) return null;
  return { list: Object.keys(list), prompt: { question: 'A hotel employee typed: "' + clip(raw.replace(/"/g, "'"), 300) + '"\nWhich ONE request is it? Reply with ONLY JSON like {"request":"book","words":{"name":"john smith","when":"friday","nights":"2 nights"}}. words may use: ' + WORDS.join(', ') + '. Every value is copied exactly from the sentence. Leave out what is not there. If none fits reply {"request":"none"}.',
    context: 'REQUESTS:\n' + Object.entries(list).map(([k, v]) => k + ': ' + v).join('\n') } };
}
// The AI's answer -> a card, or null. A request that was not offered, or a word that is not in the sentence, is dropped.
export function aiCard(core, c, me, text, asked, answer) {
  let j = null; const s = String(answer || ''); try { j = JSON.parse(s); } catch (e) { const m = /\{[\s\S]*\}/.exec(s); if (m) { try { j = JSON.parse(m[0]); } catch (z) { /* not JSON */ } } }
  if (!j || typeof j !== 'object' || !asked.list.includes(j.request)) return null;
  const hay = low(strip(text)).replace(/\s+/g, ' '), w = {};
  for (const k of WORDS) { const v = j.words && j.words[k]; if (typeof v === 'string' || typeof v === 'number') { const n = low(String(v)).trim(); if (n && n.length <= 300 && hay.includes(' ' + n)) w[k] = n; } }
  const d = dates(' ' + [w.when, w.until && 'to ' + w.until].filter(Boolean).join(' ') + ' ', c.bdate), rooms = w.room ? roomsIn(' ' + w.room + ' ', c) : [], nights = w.nights ? nightsOf(' ' + w.nights + ' ') || numOf(w.nights) : 0;
  const amount = w.amount ? amountOf(w.amount) || Math.round((parseFloat(w.amount.replace(/[^0-9.]/g, '')) || 0) * 100) : 0, type = w.type ? typeOf(' ' + w.type + ' ', c) : '', name = w.name ? nameRun(w.name) : '';
  const who = { ...(rooms[0] ? { room: rooms[0] } : {}), ...(name ? { name } : {}) };
  const raw = strip(text), orig = v => { const i = raw.toLowerCase().indexOf(v); return i < 0 ? v : raw.slice(i, i + v.length); };
  const X = { book: () => ({ a: 'book', ...(name ? splitName(name) : {}), type, room: rooms[0] || '', from: d.from, to: d.to, nights, amount, phone: w.phone && PHONE.test(w.phone) ? w.phone : '' }), walk_in: () => ({ a: 'walk_in', ...(name ? splitName(name) : {}), type, room: rooms[0] || '', to: d.to || '', nights, amount }),
    res_dates: () => ({ a: 'res_dates', ...who, from: d.from, to: d.to, nights }), res_rate: () => ({ a: 'res_rate', ...who, amount }), note: () => ({ a: 'res_field', field: 'notes', ...who, text: w.text ? orig(w.text) : '' }),
    wo_add: () => ({ a: 'wo_add', rooms, text: w.text ? orig(w.text) : raw }), block_dates: () => ({ a: 'block_dates', rooms, from: d.from, to: d.to, nights }), unblock: () => ({ a: 'unblock', rooms }), lf_add: () => ({ a: 'lf_add', rooms, text: w.text ? orig(w.text) : '' }),
    chat_post: () => ({ a: 'chat_post', text: w.text ? orig(w.text) : '' }), print_folio: () => ({ a: 'print', what: 'folio', ...who }), report: () => { const r = w.text && REPORT_WORDS.find(z => z[0].test(' ' + w.text + ' ')); return r ? { a: 'report', rep: r[1], title: r[2], from: d.from, to: d.to } : null; }, shift: () => ({ a: 'window', w: 'shift' }) };
  const x = X[j.request] && X[j.request](); if (!x) return null;
  const out = moreCard(core, c, me, x); if (out.card) out.card.warnings.unshift('I worked this out from your words. Check it before you press the button.');
  return out;
}
