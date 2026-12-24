// Hotel Desk: an order that names the GUEST instead of the room ("move smith to 106", "smith paid 60 cash"). Our own rules, no AI, read only.
// The guest is looked for in house first, then among the reservations. One fit: the sentence is handed on with the room number (so the usual
// card and every rule apply, and money cards show the full name and room). Two fit: ask which. None: say so. A small typing mistake counts
// only when exactly one guest fits. Cancel and no show find names on their own (hotel-act.js).
import { addDays } from './hotel-rules.js';
import { low, dates, amountOf, roomsIn, nameRun, numOf, NUMW } from './hotel-actwords.js';
import { liveTypes } from './hotel-types.js';

// names that are also ordinary words: taken as a name only where a name stands
const ALSO_WORDS = new Set('king kings queen price rooms room best bill may will rose cash double suite check card post hall young white brown green long back more long night nights paid pay rate note fee late early'.split(' '));
// never a name (nor a mistyped one)
const NOT_GUEST = new Set(('the a an him her them it his their this that guest guests room rooms king kings queen queens double doubles suite suites single twin stay reservation booking everyone everybody all me us my our ' +
  'cash card visa master mastercard amex discover check money payment deposit refund fee charge pet smoking damage late early night nights day days week weeks more another extra one two three four five dollars bucks ' +
  'move switch transfer shift put charge add post give take took collect collected received got paid pays gave refund return extend note back till until tonight today tomorrow monday tuesday wednesday thursday friday saturday sunday ' +
  'wants want needs need staying stays stay is are will please for to in on of from by and with clean dirty rate price folio bill phone email name date dates type key towels order work ' +
  'minimum maximum min max shortest longest company staff team front desk manager owner housekeeping member points group wedding block online ota walk walkin everyone nobody someone hotel setup setting time age').split(' '));
const INTENTS = [
  ['refund', /\brefund G\b|\bgive G\b.*\bback\b|\bgive back\b.* G\b|\breturn G\b.*\bdeposit\b|\brefund\b.*\b(to|for) G\b/],
  ['pay', /\bG (has )?(paid|pays|gave)\b|\b(take|took|collect|collected|received|got)\b.* from G\b|\b(payment|paid) (by|from) G\b/],
  ['note', /\bnote (for|to|on) G\b|\bG .*\bnote\b\s*:/],
  ['move', /\b(move|switch|transfer|shift) G\b|\bput G (in|into) |\bchange G (s )?room\b|\b(change (the )?room|room change) (for|of) G\b/],
  ['charge', /\bcharge G\b|\b(add|post|put)\b.*\b(fee|charge|\d+)\b.*\b(to|on|for) G\b|\bcharge\b.*\b(to|on) G\b/],
  ['extend', /\bextend (the stay (of|for) )?G\b|\bG( is| will)? (wants?|needs?|staying|stays)\b.*\b(more|another|extra|longer|till|until|thru|through)\b|\b(more|another|extra) (night|nights|day|days)\b.*\b(for|to) G\b|\b(add|give)\b.*\bnights?\b.*\b(to|for) G\b/],
];
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// one typing mistake (a wrong, missing, extra or swapped letter)
function near(a, b) {
  if (a === b || a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}
const title = s => String(s || '').replace(/\b[a-z]/g, m => m.toUpperCase());
const full = r => [r.first, r.last].filter(Boolean).join(' ');

// The words of the sentence, a name's place marked G -> the intent, or ''
const intentOf = s => (INTENTS.find(x => x[1].test(s)) || [''])[0];

// where the guest's words stand in the sentence: -> { score, from, to, typo } | null
function spot(w, r, fuzzy) {
  const last = String(r.last || '').toLowerCase().split(/\s+/).filter(Boolean), first = String(r.first || '').toLowerCase().split(/\s+/).filter(Boolean);
  const at = (name, i) => w[i] === name || (fuzzy && !NOT_GUEST.has(w[i]) && near(w[i], name));
  const hits = []; for (let i = 0; i < w.length; i++) { const l = last.some(n => at(n, i)), f = first.some(n => at(n, i)); if (l || f) hits.push({ i, l, f }); }
  if (!hits.length) return null;
  for (let k = 0; k + 1 < hits.length; k++) { const a = hits[k], b = hits[k + 1]; if (b.i === a.i + 1 && ((a.f && b.l) || (a.l && b.f))) return { score: 3, from: a.i, to: b.i, typo: fuzzy }; }
  // one word of the name: an ordinary word counts only where a name stands
  for (const h of hits.sort((a, b) => b.l - a.l)) {
    const x = w[h.i], p = w[h.i - 1] || '', n = w[h.i + 1] || '';
    if (ALSO_WORDS.has(x) && (/^(a|an|the|per|\d+)$/.test(p) || /^(room|rooms|suite|bed|rate|price)$/.test(n) || !(/^(charge|move|give|extend|refund|switch|transfer|shift|put|from|for|to|on|mr|mrs|ms)$/.test(p) || /^(paid|pays|wants|want|needs|is|gave|s|staying|stays)$/.test(n)))) continue;
    return { score: h.l ? 2 : 1, from: h.i, to: h.i, typo: fuzzy };
  }
  return null;
}

// -> null (not such an order) | { say, choices } | { text } | { order }
export function named(core, c, text) {
  const raw = String(text || '').trim(); if (!raw || /^\s*(who|what|which|how|why|when|where|is|are|was|were|does|did|do|has|have|had|should|if|can i|may i)\b/i.test(raw) || /\?\s*$/.test(raw)) return null;
  const colon = raw.indexOf(':'), head = colon > 0 ? raw.slice(0, colon) : raw, tail = colon > 0 ? raw.slice(colon) : '';
  const t = low(head).trim().replace(/['’]s\b/g, ' s').replace(/[,;.!]+(?=\s|$)/g, '').replace(/\b(mr|mrs|ms) /g, ''), w = t.split(/\s+/);
  if (w.length > 16) return null;
  if (/\b(a|an|another) (room|suite|reservation|booking)\b|^(book|reserve|walk|new)\b/.test(t)) return null;   // a new booking, not a guest who is here
  const mark = (from, to) => (w.slice(0, from).join(' ') + ' G ' + w.slice(to + 1).join(' ')).replace(/\bG s\b/, 'G').replace(/\s+/g, ' ').trim() + (tail ? ' :' : '');
  // a room number for the guest is already there: nothing to look up (the room a guest moves TO and amounts do not count)
  if (roomsIn(' ' + t.replace(/\b(to|into|in) (room )?#?[a-z]?\d+[a-z]?\b/g, ' ').replace(/\b(charge|add|post|paid|pays|refund|give|take|collect|gave|his|her|the)\s+\$?\d+(\.\d+)?/g, '$1') + ' ', c).length) return null;
  if (core.companies().some(k => k.name && (' ' + t + ' ').includes(' ' + k.name.toLowerCase() + ' '))) return null;   // a company's own account
  const stays = core.activeRes().filter(r => r.status === 'inhouse' || r.status === 'reserved');
  const find = fuzzy => stays.map(r => { const s = spot(w, r, fuzzy); if (!s) return null; const m = mark(s.from, s.to), intent = intentOf(m); return intent ? { r, ...s, intent, m } : null; }).filter(Boolean);
  let hit = find(false); if (!hit.length) { hit = find(true); if (new Set(hit.map(h => h.r.id)).size > 1) hit = []; }
  if (!hit.length) {
    // the order is one of these but no guest has the name said
    for (let i = 0; i < w.length; i++) {
      if (NOT_GUEST.has(w[i]) || !/^[a-z][a-z'-]+$/.test(w[i]) || liveTypes(c).some(y => low(y.name).includes(' ' + w[i] + ' ') || y.code.toLowerCase() === w[i])) continue;
      const two = w[i + 1] && !NOT_GUEST.has(w[i + 1]) && /^[a-z][a-z'-]+$/.test(w[i + 1]) ? 1 : 0, n = nameRun(w.slice(i, i + 1 + two).join(' '));
      if (!n || !intentOf(mark(i, i + two))) continue;
      return { say: 'There is no guest named ' + title(n) + ' in house or arriving. Nothing was done. Say the room number.' };
    }
    return null;
  }
  const best = Math.max(...hit.map(h => h.score)); hit = hit.filter(h => h.score === best);
  if (hit.some(h => h.r.status === 'inhouse')) hit = hit.filter(h => h.r.status === 'inhouse');
  const h = hit[0], words = (r, room) => (w.slice(0, h.from).join(' ') + ' ' + (room ? 'room ' + r.room : full(r)) + ' ' + w.slice(h.to + 1).join(' ')).replace(/\s+/g, ' ').trim() + tail;
  if (hit.length > 1) return { say: 'Which guest do you mean?', choices: hit.slice(0, 6).map(x => ({ label: full(x.r) + (x.r.room ? ' · room ' + x.r.room : ' · arrives ' + x.r.arrive), q: words(x.r, !!x.r.room && x.r.status === 'inhouse') })) };
  const r = h.r, amount = amountOf(t) || Math.round(parseFloat((/\b(?:charge|add|post|paid|pays|refund|give|take|took|collect|collected|received|got|gave|his|her)\b(?: [a-z]+)? \$?(\d+(?:\.\d\d)?)\b/.exec(h.m.replace(/\bG\b/, 'guest')) || /\b(\d+(?:\.\d\d)?) (?:back|cash)\b/.exec(t) || [0, 0])[1]) * 100);
  const to = (/\b(?:to|into|in) (?:room )?#?([a-z]?\d+[a-z]?|(?:a |an )?[a-z][a-z ]*)$/.exec(t) || [])[1] || '';
  const note = h.typo ? 'You typed “' + w.slice(h.from, h.to + 1).join(' ') + '”: I took it as ' + full(r) + '.' : '';
  if (r.status === 'inhouse' && r.room) {
    const N = 'room ' + r.room, pay = (/\b(cash|visa|master ?card|amex|discover|check)\b/.exec(t) || [])[1] || '';
    if (h.intent === 'refund') return { note, text: 'refund ' + (amount ? '$' + amount / 100 + ' ' : '') + 'on ' + N + (pay ? ' to ' + pay : '') };
    if (h.intent === 'pay') return { note, text: N + ' paid ' + (amount ? '$' + amount / 100 + ' ' : '') + pay };
    if (h.intent === 'move' && to) return { note, text: 'move ' + N + ' to ' + to };
    return { note, text: words(r, true) };
  }
  // not checked in yet: only what changes the reservation itself
  if (h.intent === 'extend') {
    const d = dates(' ' + t + ' ', c.bdate), n = new RegExp('\\b' + NUMW + ' (?:more |extra )?(night|day|week)').exec(t), k = n ? numOf(n[1]) * (n[2] === 'week' ? 7 : 1) : /\banother (night|day)\b/.test(t) ? 1 : 0;
    const on = d.to || d.from || (k ? addDays(r.depart, k) : '');
    return { note, order: { a: 'res_dates', id: r.id, side: 'depart', from: on } };
  }
  if (h.intent === 'move' && to) { const room = roomsIn(' ' + to + ' ', c)[0]; if (room) return { note, order: { a: 'assign_room', id: r.id, to: room } }; }
  if (h.intent === 'note') return { note, order: { a: 'res_field', field: 'notes', id: r.id, text: tail.slice(1).trim() } };
  return { say: full(r) + ' is not checked in yet (arrives ' + r.arrive + '). Nothing was done.' };
}
