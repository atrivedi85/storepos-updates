// Reading a calendar file (iCalendar / .ics) for TrivediAI's "Calendar" connection (Dec 2026). Read only.
// Google's "secret address in iCal format", Outlook's published ICS link and Apple's public calendar link all give this format.
// What it understands: single, timed and all-day events; repeating events (daily, weekly, monthly, yearly with INTERVAL, COUNT, UNTIL, BYDAY,
// BYMONTHDAY, BYMONTH, BYSETPOS); skipped dates (EXDATE), extra dates (RDATE), one moved or cancelled time of a series (RECURRENCE-ID);
// time zones by name (also Outlook's Windows names) with daylight saving. Hourly / minute repeats are not expanded (only the first time shows).
import { localToUtc, validTz } from './ai-sched.js';

const DAY = 864e5, DOW = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const WINDOWS = { 'eastern standard time': 'America/New_York', 'central standard time': 'America/Chicago', 'mountain standard time': 'America/Denver', 'us mountain standard time': 'America/Phoenix', 'pacific standard time': 'America/Los_Angeles',
  'alaskan standard time': 'America/Anchorage', 'hawaiian standard time': 'Pacific/Honolulu', 'atlantic standard time': 'America/Halifax', 'india standard time': 'Asia/Kolkata', 'gmt standard time': 'Europe/London', 'w. europe standard time': 'Europe/Berlin',
  'romance standard time': 'Europe/Paris', 'central europe standard time': 'Europe/Budapest', 'arabian standard time': 'Asia/Dubai', 'china standard time': 'Asia/Shanghai', 'tokyo standard time': 'Asia/Tokyo', 'aus eastern standard time': 'Australia/Sydney', 'utc': 'UTC' };
export function zoneOf(tzid, fallback) {
  const s = String(tzid || '').trim().replace(/^"|"$/g, '');
  if (s) {
    if (validTz(s)) return s;
    if (WINDOWS[s.toLowerCase()]) return WINDOWS[s.toLowerCase()];
    const m = /([A-Za-z]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)$/.exec(s); if (m && validTz(m[1])) return m[1];
  }
  return fallback;
}

const unesc = s => String(s || '').replace(/\\([\\;,nN])/g, (m, c) => (c === 'n' || c === 'N' ? '\n' : c));
function parseLine(line) {   // NAME;P=V;P="a:b":value
  let q = false, i = 0; const cuts = [];
  for (; i < line.length; i++) { const c = line[i]; if (c === '"') q = !q; else if (!q && c === ';') cuts.push(i); else if (!q && c === ':') break; }
  if (i >= line.length) return null;
  const at = [...cuts, i], name = line.slice(0, at[0]).toUpperCase(), params = {};
  for (let k = 0; k < cuts.length; k++) { const p = line.slice(at[k] + 1, at[k + 1]), eq = p.indexOf('='); if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, ''); }
  return { name, params, value: line.slice(i + 1) };
}
function timeOf(value, params, zones) {   // -> { date: true, y, mo, d } or { y, mo, d, h, mi, tz }
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(value || '').trim()); if (!m) return null;
  const o = { y: +m[1], mo: +m[2], d: +m[3] };
  if (m[4] === undefined) return { ...o, date: true };
  return { ...o, h: +m[4], mi: +m[5], tz: m[7] ? 'UTC' : zoneOf(params && params.TZID, zones) };
}
const dayNum = t => Math.round(Date.UTC(t.y, t.mo - 1, t.d) / DAY);
const fromNum = n => { const d = new Date(n * DAY); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
export const dayStr = n => new Date(n * DAY).toISOString().slice(0, 10);
const instant = t => localToUtc(t.y, t.mo, t.d, t.h, t.mi, t.tz);
const keyOf = t => (t.date ? 'd' + dayNum(t) : 't' + instant(t));
function duration(s) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(s || '').trim()); if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * ((+m[2] || 0) * 7 * DAY + (+m[3] || 0) * DAY + (+m[4] || 0) * 36e5 + (+m[5] || 0) * 6e4 + (+m[6] || 0) * 1000);
}

/** The events of a calendar file. `userTz` is used for times without a zone. */
export function parseIcs(text, userTz = 'UTC') {
  const lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  if (!lines.some(l => /^BEGIN:VCALENDAR/i.test(l))) throw new Error('not a calendar');
  let calTz = userTz, name = '';
  for (const l of lines) { if (/^X-WR-TIMEZONE:/i.test(l)) calTz = zoneOf(l.slice(l.indexOf(':') + 1), userTz); else if (/^X-WR-CALNAME:/i.test(l)) name = unesc(l.slice(l.indexOf(':') + 1)).slice(0, 80); }
  const events = [], stack = []; let ev = null;
  for (const line of lines) {
    if (/^BEGIN:/i.test(line)) { const c = line.slice(6).trim().toUpperCase(); stack.push(c); if (c === 'VEVENT') ev = { exdate: [], rdate: [] }; continue; }
    if (/^END:/i.test(line)) { if (stack.pop() === 'VEVENT' && ev) { if (ev.start && events.length < 20000) events.push(ev); ev = null; } continue; }
    if (!ev || stack[stack.length - 1] !== 'VEVENT') continue;   // alarms inside an event are not read
    const p = parseLine(line); if (!p) continue;
    if (p.name === 'DTSTART') ev.start = timeOf(p.value, p.params, calTz);
    else if (p.name === 'DTEND') ev.end = timeOf(p.value, p.params, calTz);
    else if (p.name === 'DURATION') ev.duration = duration(p.value);
    else if (p.name === 'SUMMARY') ev.title = unesc(p.value);
    else if (p.name === 'LOCATION') ev.location = unesc(p.value);
    else if (p.name === 'DESCRIPTION') ev.desc = unesc(p.value).slice(0, 600);
    else if (p.name === 'STATUS') ev.status = p.value.trim().toUpperCase();
    else if (p.name === 'UID') ev.uid = p.value.trim();
    else if (p.name === 'RRULE') ev.rrule = p.value.trim();
    else if (p.name === 'RECURRENCE-ID') ev.recur = timeOf(p.value, p.params, calTz);
    else if (p.name === 'EXDATE' || p.name === 'RDATE') for (const v of p.value.split(',')) { const t = timeOf(v.split('/')[0], p.params, calTz); if (t) ev[p.name.toLowerCase()].push(t); }
  }
  return { events, name, tz: calTz };
}

function parseRule(s, start) {
  const r = {}; for (const part of String(s).split(';')) { const [k, v] = part.split('='); if (k && v) r[k.toUpperCase()] = v.toUpperCase(); }
  const nums = v => (v ? v.split(',').map(Number).filter(n => Number.isInteger(n) && n) : []);
  const out = { freq: r.FREQ, interval: Math.max(1, Math.min(1000, parseInt(r.INTERVAL, 10) || 1)), count: parseInt(r.COUNT, 10) || 0, bymonth: nums(r.BYMONTH), bymonthday: nums(r.BYMONTHDAY), bysetpos: nums(r.BYSETPOS),
    byday: (r.BYDAY || '').split(',').map(x => { const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x); return m ? { n: m[1] ? +m[1] : 0, dow: DOW.indexOf(m[2]) } : null; }).filter(Boolean),
    wkst: Math.max(0, DOW.indexOf(r.WKST || 'MO')), untilMs: 0, untilDay: 0 };
  if (r.UNTIL) { const u = timeOf(r.UNTIL, null, start.tz || 'UTC'); if (u) { out.untilDay = dayNum(u); if (!u.date && !start.date) out.untilMs = instant(u); } }
  return out;
}
const dowOf = n => new Date(n * DAY).getUTCDay();
const monthDays = (y, mo) => new Date(Date.UTC(y, mo, 0)).getUTCDate();
function inMonth(rule, y, mo, fallbackDay) {   // the days of one month the rule picks
  const len = monthDays(y, mo), first = dayNum({ y, mo, d: 1 });
  let days = null;
  if (rule.bymonthday.length) days = rule.bymonthday.map(d => (d < 0 ? len + d + 1 : d)).filter(d => d >= 1 && d <= len);
  if (rule.byday.length) {
    const set = new Set();
    for (const b of rule.byday) {
      const all = []; for (let d = 1; d <= len; d++) if (dowOf(first + d - 1) === b.dow) all.push(d);
      if (!b.n) all.forEach(d => set.add(d)); else { const d = b.n > 0 ? all[b.n - 1] : all[all.length + b.n]; if (d) set.add(d); }
    }
    days = days ? days.filter(d => set.has(d)) : [...set];
  }
  if (!days) days = fallbackDay <= len ? [fallbackDay] : [];
  return [...new Set(days)].map(d => first + d - 1);
}
// The day numbers a repeating event happens on, from its first day up to `lastDay`.
function seriesDays(rule, start, firstWanted, lastDay) {
  const d0 = dayNum(start), out = [d0];
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(rule.freq)) return out;
  const per = rule.freq === 'DAILY' ? 1 : rule.freq === 'WEEKLY' ? 7 : rule.freq === 'MONTHLY' ? 31 : 366;
  const skip = rule.count ? 0 : Math.max(0, Math.floor((firstWanted - d0) / (per * rule.interval)) - 2);   // an old daily meeting: jump close to the days asked for
  let seen = 1;
  for (let k = skip; k < skip + 20000; k++) {
    let set = [], base;
    if (rule.freq === 'DAILY') {
      base = d0 + k * rule.interval;
      const t = fromNum(base), len = monthDays(t.y, t.mo);
      if ((!rule.byday.length || rule.byday.some(b => b.dow === dowOf(base))) && (!rule.bymonthday.length || rule.bymonthday.some(x => (x < 0 ? len + x + 1 : x) === t.d)) && (!rule.bymonth.length || rule.bymonth.includes(t.mo))) set = [base];
    } else if (rule.freq === 'WEEKLY') {
      base = d0 - ((dowOf(d0) - rule.wkst + 7) % 7) + k * rule.interval * 7;
      const dows = rule.byday.length ? rule.byday.map(b => b.dow) : [dowOf(d0)];
      set = dows.map(w => base + ((w - rule.wkst + 7) % 7)).filter(n => !rule.bymonth.length || rule.bymonth.includes(fromNum(n).mo));
    } else if (rule.freq === 'MONTHLY') {
      const m = start.mo - 1 + k * rule.interval, y = start.y + Math.floor(m / 12), mo = (m % 12) + 1;
      base = dayNum({ y, mo, d: 1 });
      if (!rule.bymonth.length || rule.bymonth.includes(mo)) set = inMonth(rule, y, mo, start.d);
    } else {
      const y = start.y + k * rule.interval;
      base = dayNum({ y, mo: 1, d: 1 });
      for (const mo of (rule.bymonth.length ? rule.bymonth : [start.mo])) if (mo >= 1 && mo <= 12) set.push(...inMonth(rule, y, mo, start.d));
    }
    set = [...new Set(set)].sort((a, b) => a - b);
    if (rule.bysetpos.length) set = [...new Set(rule.bysetpos.map(p => (p > 0 ? set[p - 1] : set[set.length + p])).filter(n => n !== undefined))].sort((a, b) => a - b);
    for (const n of set) {
      if (n <= d0) continue;
      if (rule.untilDay && n > rule.untilDay + 1) return out;
      if (rule.count && seen >= rule.count) return out;
      if (n > lastDay) return out;
      seen++; out.push(n);
    }
    if (base > lastDay || (rule.untilDay && base > rule.untilDay + 1) || (rule.count && seen >= rule.count)) break;
  }
  return out;
}

/**
 * Every time an event happens on the days `from`..`to` (YYYY-MM-DD, both included) on the person's own calendar.
 * -> [{ title, location, desc, allDay, start, end (ms), day, endDay (YYYY-MM-DD) }] in time order.
 */
export function occurrences(cal, from, to, tz) {
  const d1 = Math.round(Date.parse(from + 'T00:00:00Z') / DAY), d2 = Math.round(Date.parse(to + 'T00:00:00Z') / DAY);
  const a = fromNum(d1), b = fromNum(d2 + 1), lo = localToUtc(a.y, a.mo, a.d, 0, 0, tz), hi = localToUtc(b.y, b.mo, b.d, 0, 0, tz);
  const dayIn = ms => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); return p; };
  const moved = new Map();   // uid -> times of a series that have their own entry (moved or cancelled)
  for (const e of cal.events) if (e.recur && e.uid) { if (!moved.has(e.uid)) moved.set(e.uid, new Set()); moved.get(e.uid).add(keyOf(e.recur)); }
  const out = [];
  const add = (e, t) => {   // t = the start of this time of the event
    if (out.length >= 2000) return;
    const base = { title: e.title || '(no title)', location: e.location || '', desc: e.desc || '' };
    if (t.date) {
      const span = e.end && e.end.date ? Math.max(1, dayNum(e.end) - dayNum(e.start)) : Math.max(1, Math.ceil((e.duration || DAY) / DAY));
      const s = dayNum(t), last = s + span - 1;
      if (last < d1 || s > d2) return;
      out.push({ ...base, allDay: true, day: dayStr(s), endDay: dayStr(last), start: localToUtc(t.y, t.mo, t.d, 0, 0, tz), end: localToUtc(t.y, t.mo, t.d, 0, 0, tz) + span * DAY });
    } else {
      const len = Math.max(0, e.end && !e.end.date ? instant(e.end) - instant(e.start) : e.duration || 0), s = instant(t), end = s + len;
      if (s >= hi || (len ? end <= lo : s < lo)) return;
      out.push({ ...base, allDay: false, day: dayIn(s), endDay: dayIn(len ? end - 1 : s), start: s, end });
    }
  };
  for (const e of cal.events) {
    if (e.status === 'CANCELLED') continue;
    if (e.recur) { add(e, e.start); continue; }
    const skip = new Set(e.exdate.map(keyOf)), gone = (e.uid && moved.get(e.uid)) || new Set(), done = new Set();
    const one = t => { const k = keyOf(t); if (done.has(k) || skip.has(k) || gone.has(k) || (t.date && (skip.has('d' + dayNum(t))))) return; done.add(k); add(e, t); };
    if (e.rrule) {
      const rule = parseRule(e.rrule, e.start), span = Math.ceil(Math.max(0, e.end ? (e.end.date ? (dayNum(e.end) - dayNum(e.start)) * DAY : instant(e.end) - instant({ ...e.start })) : e.duration || 0) / DAY) || 1;
      for (const n of seriesDays(rule, e.start, d1 - span - 2, d2 + 2)) {
        const t = { ...e.start, ...fromNum(n) };
        if (rule.untilMs && !t.date && instant(t) > rule.untilMs) continue;
        if (rule.untilDay && !rule.untilMs && n > rule.untilDay) continue;
        one(t);
      }
    } else one(e.start);
    for (const t of e.rdate) one(t);
  }
  return out.sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : (y.allDay - x.allDay) || x.start - y.start));
}
