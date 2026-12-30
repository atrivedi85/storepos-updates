// Hotel Desk: the words of an order in Ask Hotel Desk (used by hotel-actmore.js): dates, money, phone, e-mail, names, rooms. Read only, no AI.
import { addDays, isDate } from './hotel-rules.js';

export const low = s => ' ' + String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9$%@_.#'&/:,;+ -]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
export const cap = s => String(s || '').split(' ').map(w => w ? w[0].toUpperCase() + w.slice(1) : w).join(' ').replace(/(^|[-'])([a-z])(?=[a-z]{2})/g, (m, a, b) => a + b.toUpperCase());
export const money = n => (n < 0 ? '-' : '') + '$' + (Math.abs(n) / 100).toFixed(2);
const WN = { one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30 };
export const NUMW = '(\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|fifteen|twenty|thirty|a|an)';
export const numOf = s => /^\d+$/.test(s) ? +s : WN[s] || 0;

/* ---------- dates ---------- */
const DOW = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MN = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const dowOf = d => new Date(d + 'T12:00:00Z').getUTCDay();
const HOL = [['new year\'?s eve', 12, 31], ['new year\'?s(?: day)?', 1, 1], ['christmas eve', 12, 24], ['christmas(?: day)?', 12, 25], ['halloween', 10, 31], ['valentine\'?s(?: day)?', 2, 14], ['(?:the )?(?:fourth|4th) of july', 7, 4]];
// the next day with this month and day, on or after the business date
function md(b, m, d, y) { const p = n => String(n).padStart(2, '0'); let yy = y || +b.slice(0, 4); let s = yy + '-' + p(m) + '-' + p(d); if (!y && s < b) s = (yy + 1) + '-' + p(m) + '-' + p(d); return isDate(s) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s ? s : ''; }
const nextDow = (b, w, strict) => { let d = strict ? addDays(b, 1) : b; for (let i = 0; i < 7 && dowOf(d) !== w; i++) d = addDays(d, 1); return d; };
const ATOM = new RegExp('\\b(?:' + [
  '(?<rel>day after tomorrow|tomorrow|tonight|today|yesterday)',
  '(?<nx>next |this )?(?<dow>sunday|monday|tuesday|wednesday|thursday|friday|saturday)',
  '(?<hol>' + HOL.map(h => h[0]).join('|') + ')',
  '(?<we>(?:this |the |next )?week-?end)',
  '(?<nw>next week)',
  '(?<mn>' + MN + ') (?<md>\\d{1,2})(?:st|nd|rd|th)?(?:,? (?<my>20\\d\\d))?',
  '(?:the )?(?<dm>\\d{1,2})(?:st|nd|rd|th)? (?:of )?(?<dmn>' + MN + ')',
  '(?<iso>20\\d\\d-\\d\\d-\\d\\d)',
  '(?<sm>\\d{1,2})/(?<sd>\\d{1,2})(?:/(?<sy>\\d{2,4}))?',
  '(?:the )?(?<nth>\\d{1,2})(?:st|nd|rd|th)',
].join('|') + ')\\b', 'g');
const monthNo = s => MON.indexOf(String(s).slice(0, 3)) + 1;
function atomDate(g, b) {
  if (g.rel) return { d: g.rel === 'tomorrow' ? addDays(b, 1) : g.rel === 'day after tomorrow' ? addDays(b, 2) : g.rel === 'yesterday' ? addDays(b, -1) : b };
  if (g.dow) return { d: nextDow(b, DOW.indexOf(g.dow), g.nx === 'next '), dow: DOW.indexOf(g.dow) };
  if (g.hol) { const h = HOL.find(x => new RegExp('^(?:' + x[0] + ')$').test(g.hol)); return { d: h ? md(b, h[1], h[2]) : '' }; }
  if (g.we) { let f = nextDow(b, 5); if (dowOf(b) === 6) f = addDays(b, -1); if (/next/.test(g.we)) f = addDays(f, 7); return { d: f < b ? b : f, end: addDays(f, 2) }; }
  if (g.nw) { const m = nextDow(b, 1, true); return { d: m, end: addDays(m, 7) }; }
  if (g.mn) return { d: md(b, monthNo(g.mn), +g.md, g.my ? +g.my : 0) };
  if (g.dm) return { d: md(b, monthNo(g.dmn), +g.dm) };
  if (g.iso) return { d: isDate(g.iso) ? g.iso : '' };
  if (g.sm) return { d: md(b, +g.sm, +g.sd, g.sy ? (g.sy.length === 2 ? 2000 + +g.sy : +g.sy) : 0) };
  if (g.nth) { let m = +b.slice(5, 7), y = +b.slice(0, 4); let d = md(b, m, +g.nth, y); if (!d || d < b) { m++; if (m > 12) { m = 1; y++; } d = md(b, m, +g.nth, y); } return { d }; }
  return { d: '' };
}
// every date in the sentence -> { from, to (the day of leaving, or the last day said), days: [..], rest: the sentence without them, ranged, weekend }
export function dates(t, b) {
  const found = []; let m; ATOM.lastIndex = 0;
  while ((m = ATOM.exec(t))) { const a = atomDate(m.groups, b); if (a.d) found.push({ ...a, i: m.index, j: ATOM.lastIndex, text: m[0], we: !!m.groups.we, bad: false }); }
  let rest = t; for (const f of found.slice().reverse()) rest = rest.slice(0, f.i) + ' ¦ ' + rest.slice(f.j);
  rest = rest.replace(/\b(?:from|on|for|starting|arriving|until|till|through|thru)\s+(?=¦)/g, ' ').replace(/¦\s*(?:to|until|till|through|thru|-|and)\s*¦/g, ' ').replace(/¦/g, ' ').replace(/\s+/g, ' ');
  const out = { from: '', to: '', rest, ranged: false, weekend: false, n: found.length, words: found.map(f => f.text) };
  if (!found.length) return out;
  const a = found[0]; out.from = a.d; out.weekend = a.we; if (a.end) { out.to = a.end; out.ranged = true; }
  if (found.length > 1) { const z = found[1]; let to = z.d; if (z.dow != null) to = nextDow(a.d, z.dow, true); else if (to <= a.d && /(?:st|nd|rd|th)$/.test(z.text)) { to = addDays(a.d, 1); for (let i = 0; i < 40 && +to.slice(8) !== +z.d.slice(8); i++) to = addDays(to, 1); }
    out.to = to; out.ranged = true; }
  else if (/\b(?:until|till|through|thru)\s*$/.test(t.slice(0, a.i))) { out.to = a.d; out.from = ''; }
  return out;
}

/* ---------- money, phone, e-mail ---------- */
export function amountOf(t) { const m = /\$\s*(\d{1,3}(?:,\d{3})+|\d{1,6})(\.\d{1,2})?/.exec(t) || /\b(\d{1,6})(\.\d{1,2})? ?(?:dollars?|bucks?|usd)\b/.exec(t); return m ? Math.round(parseFloat(m[1].replace(/,/g, '') + (m[2] || '')) * 100) : 0; }
export const PHONE = /(?<![\w$.])(?:\+?1[-. ]?)?(?:\(\d{3}\)[-. ]?|\d{3}[-. ])?\d{3}[-. ]\d{4}(?![\w])|(?<![\w$.])\d{10}(?![\w])/;
export const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

/* ---------- names ---------- */
const NOT_NAME = new Set(('a an the for from to on in at of with and or is are was be tonight today tomorrow yesterday next this weekend week monday tuesday wednesday thursday friday saturday sunday king kings queen queens double doubles single twin suite suites room rooms night nights ' +
  'reservation reservations booking guest guests new arriving leaving accessible handicap smoking non nk nq nks adults adult children people person rate price per each until till through by walk walkin book reserve please his her their its it them him my our your one two three four five six seven eight nine ten ' +
  'check out undo cancel move make change add put set phone email mail number name note notes dates date type assign unassign remove take reinstate folio bill receipt confirmation invoice payment request card registration print send resend back no show up down all every still not do does did done as into ' +
  'order chat staff front desk member rewards points company group block called named mr mrs ms miss dnr rent ban list report departure arrival stay leave').split(' '));
// the first run of name-like words: "john smith a king" -> "john smith"
export function nameRun(s, max = 4) {
  const w = String(s || '').trim().split(' '), out = [];
  for (let i = 0; i < w.length && out.length < max; i++) {
    let x = w[i]; const stop = /[,:;]$/.test(x); x = x.replace(/[,.:;]+$/, '').replace(/'s$/, '');
    if (!out.length && /^(mr|mrs|ms|miss|a|an|the|guest|named|called|for)\.?$/.test(x)) continue;
    if (!/^[a-z][a-z'.-]*$/.test(x) || (NOT_NAME.has(x) && !(out.length && /^(king|king's)$/.test(x) && (stop || i === w.length - 1)))) break;
    out.push(x); if (stop || /'s[,.]?$/.test(w[i])) break;
  }
  return out.join(' ');
}
export const isNameWord = w => !NOT_NAME.has(w) && /^[a-z][a-z'-]+$/.test(w);

/* ---------- rooms ---------- */
export function roomsIn(t, c) {
  const rooms = new Map((c.rooms || []).map(r => [String(r.no).toLowerCase(), String(r.no)])), out = [];
  let s = t.replace(new RegExp(PHONE.source, 'g'), ' ').replace(/\$\s*[\d,]+(\.\d+)?/g, ' ').replace(/\b\d+(\.\d+)? ?(dollars?|bucks?|nights?|days?|weeks?|adults?|people|percent|points?|%)(?!\w)/g, ' ').replace(/\b(?:ending(?: in)?|last 4|last four)\s*\d{4}\b/g, ' ');
  // "101-105" and "101 to 105" mean every room in between
  s = s.replace(/\b(\d{2,4}) ?(?:-|through|thru) ?(\d{2,4})\b/g, (m, a, z) => { if (!rooms.has(a) || !rooms.has(z) || +z <= +a) return m; return (c.rooms || []).map(r => String(r.no)).filter(n => +n >= +a && +n <= +z).join(' '); });
  for (const m of s.matchAll(/(?<![\w/])#?([a-z]?\d{1,4}[a-z]?)(?![\w/])/g)) { const no = rooms.get(m[1]); if (no && !out.includes(no)) out.push(no); }
  return out;
}
