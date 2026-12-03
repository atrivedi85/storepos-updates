// Hotel Desk: the list of questions that the owner's AI PC may learn from (see ai-train/README.md).
// Only the owner's AI PC key reaches this (ledger.js 'train-export'); nothing here is ever shown to a hotel's staff and nothing is sent anywhere else.
// What leaves a hotel: the question text AFTER hotel-learn.js masking (digit runs, phone numbers, e-mails and this hotel's guest/member names are gone),
// which lookup the AI chose, its checked parameters (dates, a room number, a report id: never a typed name), the business date of that day,
// and how many people said "helpful". NEVER the answer, a hotel's name or id, a guest, a login, a picture.
// Three more safety nets on top of the masking, because a name that is not in the hotel's own lists (a guest who never stayed) is not masked:
//   1. a row whose lookup had a typed name or company ("[given]") is dropped;
//   2. a row is dropped unless EVERY word of the question is an everyday word from VOCAB (hotel words, months, weekdays, small words). A name, a street, a company: not in VOCAB, so the row is dropped;
//   3. the same question from several hotels is listed once.
import { isDate, now } from './hotel-rules.js';
import { maskText, normText } from './hotel-learn.js';
import { TOOLS } from './hotel-assist.js';
import { CATALOG } from './hotel-reports.js';

export const MAX_PER_HOTEL = 2000, MAX_TOTAL = 6000, SAFE_KEYS = ['room', 'from', 'to', 'date', 'kind', 'scope', 'status', 'days', 'report'];
const BASE = ('a an the of is was were are be been in on at to for me my us our we i you it its this that these those there here with without and or but not no yes from by about any all some each every please thanks thank hi hello ' +
  'show tell give get list find who whom whose what which where when why how many much more most less least did do does done can could would should will has have had having ' +
  'let see look check open run pull print need want like know ask search display view bring make send ' +
  'room rooms suite suites king queen double single twin double-queen nk nq dq ada accessible smoking nonsmoking guest guests customer customers stay stays stayed staying booking bookings reservation reservations reserved ' +
  'arrive arrives arrived arriving arrival arrivals depart departs departed departing departure departures checkout checkouts checkin checkins check out in house inhouse inhouse due ' +
  'night nights nightly audit audits report reports balance balances owe owes owed owing folio folios charge charges payment payments paid unpaid ' +
  'today tonight tomorrow yesterday now current currently soon later earlier next last previous past coming upcoming recent recently ' +
  'day days week weeks weekly weekend month months monthly year years daily morning evening ' +
  'monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun ' +
  'january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec ' +
  'first second third fourth fifth through thru between during before after until till since over under ' +
  'revenue sales sold occupancy occupied vacant empty free available availability adr revpar rate rates income total totals number numbers stats statistics numbers summary ' +
  'dirty clean cleaned cleaning ready out order broken blocked maintenance housekeeping housekeeper housekeepers housekeepers who cleaned ' +
  'do not rent dnr banned blacklist blacklisted list lists ' +
  'long term longterm extend extending extension extensions leave leaving ' +
  'type types by per ' +
  'company companies corporate ' +
  'cancelled canceled cancellation cancellations noshow noshows no-show no-shows no show shows ' +
  'manager flash close closeout cash cashier cashiers shift tax taxes ' +
  'average best worst top biggest highest lowest ' +
  'one two three four five six seven eight nine ten eleven twelve fifteen twenty thirty ' +
  'm d y pm am st nd rd th s ' +
  'also only just still yet again ever never ' +
  'name names named phone email address').split(/\s+/).filter(Boolean);
// words of the tool descriptions and the report names are everyday hotel words as well
const fromText = t => String(t || '').toLowerCase().split(/[^a-z]+/).filter(w => w.length >= 2);
export const VOCAB = [...new Set([...BASE, ...Object.values(TOOLS).flatMap(t => fromText(t.about)), ...CATALOG.flatMap(x => fromText(x.name))])]
  .filter(w => !['john', 'smith', 'acme'].includes(w)).sort();   // the examples in the tool descriptions use made-up names: those words are not "everyday words"
const VSET = new Set(VOCAB);
const WORD = /[A-Za-z][A-Za-z'’-]*/g;
// Is every word of this (already masked) question an everyday word? Placeholders and small numbers are fine.
export function allEveryday(masked) {
  const t = String(masked || '').replace(/\[(?:#|name|email)\]/g, ' ').replace(/\d+/g, ' ');
  for (const w of t.match(WORD) || []) { const lw = w.toLowerCase(); if (!VSET.has(lw) && !lw.split(/['’-]+/).every(x => !x || VSET.has(x))) return false; }
  return true;
}
// One hotel's rows: [{ q, tool, params, today, up, n }]
export function exportAsks(core, max = MAX_PER_HOTEL) {
  const rows = core.rows("SELECT q, tool, params, bdate, vote FROM asklog WHERE tool<>'' AND outcome IN ('answered','empty') AND vote>=0 ORDER BY id DESC LIMIT 20000");
  const by = new Map();
  for (const r of rows) {
    if (!Object.prototype.hasOwnProperty.call(TOOLS, r.tool)) continue;
    let p; try { p = JSON.parse(r.params || '{}'); } catch (e) { continue; }
    if (!p || typeof p !== 'object' || Array.isArray(p)) continue;
    const keys = Object.keys(p); if (keys.some(k => !SAFE_KEYS.includes(k) || String(p[k]).includes('[given]') || String(p[k]).includes('[#]'))) continue;   // a typed name or company, or anything unexpected: not used
    const q = maskText(core, r.q, 200).trim(); if (q.length < 3 || !allEveryday(q)) continue;
    const key = normText(q) + '|' + r.tool + '|' + JSON.stringify(p), g = by.get(key);
    if (g) { g.n++; g.up += r.vote === 1 ? 1 : 0; continue; }
    by.set(key, { q, tool: r.tool, params: p, today: isDate(r.bdate) ? r.bdate : '', up: r.vote === 1 ? 1 : 0, n: 1 });
  }
  return [...by.values()].slice(0, max);
}
// Many hotels together (the same question from several hotels is listed once; the hotel is not named). Returns { rows, hotels }.
export function mergeAsks(lists, max = MAX_TOTAL) {
  const by = new Map();
  for (const list of lists) for (const r of Array.isArray(list) ? list : []) {
    if (!r || !Object.prototype.hasOwnProperty.call(TOOLS, r.tool) || typeof r.q !== 'string' || !allEveryday(r.q)) continue;
    const key = normText(r.q) + '|' + r.tool + '|' + JSON.stringify(r.params || {}), g = by.get(key);
    if (g) { g.n += r.n || 1; g.up += r.up || 0; } else by.set(key, { q: r.q, tool: r.tool, params: r.params || {}, today: r.today || '', up: r.up || 0, n: r.n || 1 });
  }
  return { rows: [...by.values()].sort((a, b) => b.n - a.n).slice(0, max), hotels: lists.length };
}
// Who may ask again, and how often: the AI PC's own key is the only way in; this only stops a loop. Used by ledger.js.
export function tooSoon(state, ms = 60e3) { const t = now(); if (state.at && t - state.at < ms) return true; state.at = t; return false; }
