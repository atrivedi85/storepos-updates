// Hotel Desk: how the AI features improve with use, WITHOUT training any model on guest data (see /hotel/privacy, "Improving the AI features").
// Two loops, both only COUNTS and NAMES of things:
//   1. Ask Hotel Desk: each question is kept per hotel as "masked text + which lookup the AI chose + was it answered + helpful / not helpful".
//      The ANSWER is never kept. In the text, every run of 4 or more digits is replaced by [#] (phone numbers, confirmation numbers, card numbers, ID numbers, years),
//      every e-mail address by [email], and every word that is a first or last name of a guest, member or profile of THIS hotel by [name].
//      Guest and company words the AI put in a lookup are never kept at all (the stored lookup says only that one was given).
//   2. AI Check-in: when staff change a box the AI filled, ONLY the box name ("zip") and the issuing state ("KY") are counted. Never the value, never the picture.
//      The owner's screen shows % correct per box and per state; a box that was wrong in 30% or more of the last 10 reads of a state is marked yellow ("check this") on the AI card.
// Tables asklog and aireads (hotel-core.js). Both are cleared after 180 days. Nothing here sends anything anywhere.
import { now, err, clip, isDate } from './hotel-rules.js';
import { FIELDS, STATES, GENERAL, FIELD_NAMES } from './hotel-ai-hints.js';

export const KEEP_DAYS = 180;
export const FLAG_PCT = 30, FLAG_LAST = 10, FLAG_MIN_FILLED = 3, FLAG_MIN_WRONG = 2;
const DAY = 864e5;
const PRIVATE_KEYS = new Set(['guest', 'company', 'name', 'phone', 'email', 'q', 'query']);   // words a person typed: only "given" is kept
const STOP = new Set('a an the of is was were are in on at to for me my us our please show tell give get list find who what which how many much did do does we i you it this that with and or from by about any all'.split(' '));
const SHORT = new Set('am an as at be by do go he hi if in is it me my no of ok on or so to up us we id ac tv'.split(' '));   // everyday two-letter words are never treated as a guest's name
const KEEP_WORDS = new Set('room rooms guest guests stay stays arrive arrives arrival arrivals depart departs departure departures report night audit balance balances today yesterday tomorrow week month year revenue dirty clean ready'.split(' '));

/* ---------- masking ---------- */
function nameWords(core) {
  const t = now(); if (core._nameSet && t - core._nameSet.at < 60e3) return core._nameSet.set;
  const set = new Set(), add = s => { for (const w of String(s || '').toLowerCase().split(/[^a-z]+/)) if (w.length >= 2 && !KEEP_WORDS.has(w) && !STOP.has(w) && !(w.length === 2 && SHORT.has(w))) set.add(w); };
  try {
    for (const x of core.rows('SELECT DISTINCT name FROM res LIMIT 20000')) add(x.name);
    try { for (const x of core.rows('SELECT DISTINCT name FROM chat LIMIT 2000')) add(x.name); for (const x of core.rows('SELECT DISTINCT guest FROM gthreads LIMIT 20000')) add(x.guest); } catch (e) { /* chat tables not made yet */ }   // staff names (Staff Chat) and guests who only messaged
    for (const t2 of ['profiles', 'members']) for (const x of core.rows('SELECT data FROM ' + t2 + ' LIMIT 20000')) { try { const d = JSON.parse(x.data); add(d.last); add(d.first); } catch (e) { /* skip */ } }
  } catch (e) { /* the tables are always there; be safe anyway */ }
  core._nameSet = { at: t, set }; return set;
}
// The text that may be stored. `max` characters, digits runs of 4+ gone, e-mails gone, guest names gone.
// A name with an apostrophe or dash ("O'Brien", "Smith-Jones") is matched whole and part by part; two-letter names ("Wu", "Li") are matched too.
export function maskText(core, text, max = 300) {
  let s = String(text == null ? '' : text).slice(0, max);
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, '[email]');
  s = s.replace(/\(?\d[\d \t().-]{5,}\d/g, m => (m.replace(/\D/g, '').length >= 6 ? '[#]' : m));   // phone-like groups ("502-555-0101", "4111 1111 ...")
  s = s.replace(/\d{4,}/g, '[#]');
  const names = nameWords(core); if (names.size) s = s.replace(/[A-Za-z][A-Za-z'’-]+/g, w => { const lw = w.toLowerCase(); return names.has(lw) || names.has(lw.replace(/['’-]/g, '')) || lw.split(/['’-]+/).some(x => x.length >= 2 && names.has(x)) ? '[name]' : w; });
  return s;
}
// A simple "same question" key: lower case, numbers and names as #, filler words dropped, words sorted. "Who was in room 155?" and "room 155 who was in" meet.
export function normText(masked) {
  const w = String(masked || '').toLowerCase().replace(/\[(?:#|name|email)\]/g, ' # ').replace(/\d+/g, ' # ').replace(/[^a-z#]+/g, ' ').split(/\s+/).filter(x => x && !STOP.has(x));
  const out = []; for (const x of w) if (!(x === '#' && out[out.length - 1] === '#')) out.push(x);
  return [...new Set(out)].sort().join(' ').slice(0, 120);
}
// What is kept about the lookup: its name and its checked parameters, never the words a person typed.
export function keepParams(params) {
  const o = {}; if (!params || typeof params !== 'object' || Array.isArray(params)) return '{}';
  for (const k of Object.keys(params).slice(0, 8)) {
    if (!/^[a-z_]{1,20}$/.test(k)) continue; const v = params[k]; if (v == null || v === '') continue;
    if (PRIVATE_KEYS.has(k)) o[k] = '[given]'; else if (typeof v === 'string' && isDate(v)) o[k] = v; else o[k] = String(v).replace(/[^A-Za-z0-9_ -]/g, '').slice(0, 24).replace(/\d{4,}/g, '[#]');
  }
  return JSON.stringify(o);
}

/* ---------- loop 1: what staff asked ---------- */
const purge = (core, table) => { const t = now(); if (core._purged && core._purged[table] > t - 6 * 3600e3) return; core._purged = { ...(core._purged || {}), [table]: t }; core.sql.exec('DELETE FROM ' + table + ' WHERE at<?', t - KEEP_DAYS * DAY); };
export const OUTCOMES = ['answered', 'empty', 'none', 'problem', 'ai_off', 'error'];
// Called by hotel-assist.js once the question is dealt with. Returns the id the screen needs for the thumbs. Never throws.
export function recordAsk(core, c, me, o) {
  try {
    purge(core, 'asklog');
    const masked = maskText(core, o.q, 200), tool = /^[a-z_]{1,30}$/.test(o.tool || '') ? o.tool : '', outcome = OUTCOMES.includes(o.outcome) ? o.outcome : 'error';
    core.sql.exec('INSERT INTO asklog(at,bdate,role,q,norm,tool,params,outcome,total,vote,want) VALUES(?,?,?,?,?,?,?,?,?,0,?)', now(), c.bdate || '', clip(me && me.role, 12), masked, normText(masked), tool, keepParams(o.params), outcome, Math.max(0, Math.min(1e6, Math.round(Number(o.total) || 0))), '');
    return core.one('SELECT MAX(id) n FROM asklog').n;
  } catch (e) { return 0; }
}
// POST /assist/vote  { id, vote: 1 | -1, want }  (any login that may use Ask Hotel Desk)
export function vote(core, c, me, b, limited, allowed) {
  if (!allowed(me)) throw err(403, 'Ask Hotel Desk is for the front desk, the night auditor, a manager or the owner.');
  if (limited(core, 'ai:vote:' + me.username, 60, 60e3)) throw err(429, 'Too many clicks. Wait a moment.');
  const id = Math.round(Number(b.id)), v = Number(b.vote); if (!Number.isFinite(id) || id < 1 || (v !== 1 && v !== -1)) throw err(400, 'Choose thumbs up or thumbs down.');
  const row = core.one('SELECT id, at FROM asklog WHERE id=?', id); if (!row || row.at < now() - 3 * DAY) throw err(404, 'That answer is too old to rate.');
  const want = v === -1 ? maskText(core, clip(b.want, 140), 140).trim() : '';
  core.sql.exec('UPDATE asklog SET vote=?, want=? WHERE id=?', v, want, id); return { status: 200, json: { ok: true } };
}
function asksReport(core, days) {
  const from = now() - days * DAY, rows = core.rows('SELECT * FROM asklog WHERE at>=? ORDER BY id DESC LIMIT 5000', from);
  const tot = { asked: rows.length, answered: 0, empty: 0, none: 0, problem: 0, ai_off: 0, error: 0, up: 0, down: 0 }, tools = {}, groups = new Map();
  for (const r of rows) {
    tot[r.outcome] = (tot[r.outcome] || 0) + 1; if (r.vote === 1) tot.up++; if (r.vote === -1) tot.down++;
    const tl = tools[r.tool || '(none)'] = tools[r.tool || '(none)'] || { tool: r.tool || '(none)', count: 0, up: 0, down: 0, empty: 0 }; tl.count++; if (r.vote === 1) tl.up++; if (r.vote === -1) tl.down++; if (r.outcome === 'empty') tl.empty++;
    if ((r.outcome === 'answered' && r.vote !== -1) || r.outcome === 'ai_off') continue;   // only what was not answered, was empty, or got a thumbs down; "the AI PC was off" is not a missing lookup
    const key = r.norm || r.q, g = groups.get(key) || { text: r.q, count: 0, last: r.bdate, lastAt: r.at, outcomes: {}, tools: new Set(), down: 0, up: 0, wants: [] };
    g.count++; g.outcomes[r.outcome] = (g.outcomes[r.outcome] || 0) + 1; if (r.tool) g.tools.add(r.tool); if (r.vote === -1) g.down++; if (r.vote === 1) g.up++; if (r.want && !g.wants.includes(r.want) && g.wants.length < 3) g.wants.push(r.want);
    groups.set(key, g);
  }
  const list = [...groups.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt).slice(0, 30).map(g => ({ text: g.text, count: g.count, last: g.last, outcomes: g.outcomes, tools: [...g.tools], down: g.down, up: g.up, wants: g.wants }));
  return { days, totals: tot, tools: Object.values(tools).sort((a, b) => b.count - a.count), groups: list };
}

/* ---------- loop 2: what the AI misread ---------- */
const STATE_RE = /^[A-Z]{2}$/, TYPES = ['Driver license', 'ID card', 'Passport'];
// Called by AI.commit when a person saved an AI-read card. c = { issuer, idType, filled: [box names], wrong: [box names] }. Only names are accepted.
export function recordRead(core, c, a) {
  try {
    const q = a && a.corr; if (!q || typeof q !== 'object' || !a.read) return;
    const filled = [...new Set((Array.isArray(q.filled) ? q.filled : []).filter(x => FIELDS.includes(x)))], wrong = [...new Set((Array.isArray(q.wrong) ? q.wrong : []).filter(x => filled.includes(x)))];
    if (!filled.length) return; purge(core, 'aireads');
    const st = STATE_RE.test(String(q.issuer || '')) ? q.issuer : '??', ty = TYPES.includes(q.idType) ? q.idType : '';
    core.sql.exec('INSERT INTO aireads(at,bdate,state,idtype,filled,wrong) VALUES(?,?,?,?,?,?)', now(), c.bdate || '', st, ty, filled.join(','), wrong.join(','));
  } catch (e) { /* counting must never stop a check-in */ }
}
// States that currently have at least one yellow box (their hints are sent with every picture, because the state is only known after the AI has read it).
export function weakStates(core) { try { return core.rows('SELECT DISTINCT state FROM aireads').map(x => x.state).filter(x => weakFields(core, x).length).slice(0, 6); } catch (e) { return []; } }
const csv = s => String(s || '').split(',').filter(Boolean);
// The boxes to mark yellow for one issuing state: wrong in 30% or more of the last 10 reads (needs at least 3 reads that had the box filled and 2 wrong ones, so one slip is not a trend).
export function weakFields(core, state) {
  if (!STATE_RE.test(String(state || ''))) return [];
  const rows = core.rows('SELECT filled, wrong FROM aireads WHERE state=? ORDER BY id DESC LIMIT ' + FLAG_LAST, state), out = [];
  for (const f of FIELDS) { let filled = 0, wrong = 0; for (const r of rows) if (csv(r.filled).includes(f)) { filled++; if (csv(r.wrong).includes(f)) wrong++; } if (filled >= FLAG_MIN_FILLED && wrong >= FLAG_MIN_WRONG && wrong * 100 >= FLAG_PCT * filled) out.push(f); }
  return out;
}
function readsReport(core, days) {
  const rows = core.rows('SELECT * FROM aireads WHERE at>=? ORDER BY id DESC LIMIT 20000', now() - days * DAY), fields = {}, by = new Map();
  for (const f of FIELDS) fields[f] = { filled: 0, wrong: 0 };
  for (const r of rows) {
    const key = r.state + '|' + r.idtype, g = by.get(key) || { state: r.state, idType: r.idtype, reads: 0, fields: Object.fromEntries(FIELDS.map(f => [f, { filled: 0, wrong: 0 }])) }; g.reads++;
    for (const f of csv(r.filled)) { fields[f].filled++; g.fields[f].filled++; } for (const f of csv(r.wrong)) { fields[f].wrong++; g.fields[f].wrong++; } by.set(key, g);
  }
  return { days, reads: rows.length, fields, states: [...by.values()].sort((a, b) => b.reads - a.reads).slice(0, 60) };
}

/* ---------- loop 3: where people get stuck (owner, Dec 9) ---------- */
// The screens send small counts: a red message or error that was shown ("err", the screen and the masked message), a window closed half way
// ("cancel", e.g. "Walk-In step 3"), BACK used in a wizard ("back"), and which screens are opened ("screen", no message). Kept as one row per
// business day + kind + place + message with a count, so it stays small. Never who did it, never a guest, never what was typed in a box.
export const UX_KINDS = ['err', 'cancel', 'back', 'screen'];
const isoDay = t => new Date(t).toISOString().slice(0, 10), uxCut = days => isoDay(now() - days * DAY);
export function recordUx(core, c, me, b, limited) {
  if (limited(core, 'ux:' + (me && me.username), 20, 60e3)) return { status: 200, json: { ok: true, skipped: true } };
  try {
    const t = now(); if (!core._uxPurged || core._uxPurged < t - 6 * 3600e3) { core._uxPurged = t; core.sql.exec('DELETE FROM uxlog WHERE day<?', uxCut(KEEP_DAYS)); }
    const day = isDate(c.bdate) ? c.bdate : isoDay(t); let n = 0;
    for (const e of (Array.isArray(b && b.ev) ? b.ev : []).slice(0, 60)) {
      if (!Array.isArray(e) || !UX_KINDS.includes(e[0])) continue;
      const place = String(e[1] || '').replace(/[^A-Za-z0-9 &/.:()-]/g, '').trim().slice(0, 40); if (!place) continue;
      const msg = e[0] === 'err' ? maskText(core, clip(String(e[2] || ''), 160), 160).replace(/\s+/g, ' ').trim() : '';
      core.sql.exec('INSERT INTO uxlog(day,kind,place,msg,n) VALUES(?,?,?,?,?) ON CONFLICT(day,kind,place,msg) DO UPDATE SET n=n+excluded.n', day, e[0], place, msg, Math.max(1, Math.min(50, Math.round(Number(e[3]) || 1)))); n++;
    }
    return { status: 200, json: { ok: true, n } };
  } catch (e) { return { status: 200, json: { ok: false } }; }   // counting must never bother the desk
}
function uxReport(core, days) {
  const cut = uxCut(days), top = (kind, lim) => core.rows('SELECT place, msg, SUM(n) n, MAX(day) last FROM uxlog WHERE kind=? AND day>=? GROUP BY place, msg ORDER BY n DESC LIMIT ' + lim, kind, cut);
  return { days, errors: top('err', 30), cancels: top('cancel', 20), backs: top('back', 20), screens: top('screen', 40) };
}
// What guests and staff write about: messages masked the same way, grouped by the "same question" key. Read from the tables Hotel Desk already has; nothing is copied.
function talkReport(core, days) {
  const from = now() - days * DAY, group = rows => {
    const m = new Map(); for (const r of rows) { const t = maskText(core, r.text, 200).replace(/\s+/g, ' ').trim(), k = normText(t); if (!k || k.split(' ').length < 2) continue; const g = m.get(k) || { text: t, count: 0, lastAt: 0 }; g.count++; if (r.at > g.lastAt) { g.lastAt = r.at; g.text = t; } m.set(k, g); }
    return [...m.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt).slice(0, 25).map(g => ({ text: g.text, count: g.count, last: isoDay(g.lastAt) }));
  };
  let guests = [], staff = [], gN = 0, sN = 0;
  try { const r = core.rows("SELECT text, at FROM gmsgs WHERE dir='in' AND at>=? AND text<>'' ORDER BY id DESC LIMIT 4000", from); gN = r.length; guests = group(r); } catch (e) { /* no guest messages yet */ }
  try { const r = core.rows("SELECT text, at FROM chat WHERE at>=? AND del=0 AND text<>'' ORDER BY id DESC LIMIT 4000", from); sN = r.length; staff = group(r); } catch (e) { /* no staff chat yet */ }
  return { days, guestMsgs: gN, guests, staffMsgs: sN, staff };
}

// GET /ailearn (owner and managers only; the caller checks)
export function report(core, c) {
  const states = [...new Set(core.rows('SELECT DISTINCT state FROM aireads').map(x => x.state))].filter(x => STATE_RE.test(x));
  return {
    asks: { d30: asksReport(core, 30), d90: asksReport(core, 90) }, ids: { d30: readsReport(core, 30), d90: readsReport(core, 90) },
    ux: { d30: uxReport(core, 30), d90: uxReport(core, 90) }, talk: { d30: talkReport(core, 30), d90: talkReport(core, 90) },
    weak: states.map(s => ({ state: s, fields: weakFields(core, s) })).filter(x => x.fields.length),
    hints: { general: GENERAL, states: STATES }, fieldNames: FIELD_NAMES, rule: { pct: FLAG_PCT, last: FLAG_LAST, minFilled: FLAG_MIN_FILLED, minWrong: FLAG_MIN_WRONG }, keepDays: KEEP_DAYS,
  };
}
