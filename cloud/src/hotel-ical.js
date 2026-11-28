// Hotel Desk: calendar feeds (iCalendar, .ics). Pure functions, no Cloudflare code, so they are tested on a plain computer.
//   parseIcal(text, {tz}) -> [{uid, start, end, summary, cancelled}]   start = first night, end = departure day (exclusive), both YYYY-MM-DD
//   buildIcal(name, events, {now}) -> text   events: [{uid, start, end, summary}]
//   feedUrlProblem(url) -> '' or a plain-English reason the web address cannot be used
// What is supported: DTSTART/DTEND as a date (VALUE=DATE), a floating date-time, a UTC date-time (Z) or a date-time with TZID;
// DTEND missing (one night) or DURATION (P#D, P#W, PT#H); line folding; escaped text; STATUS:CANCELLED. Repeating events (RRULE) are not expanded.
const dayAdd = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

function unfold(text) {
  const out = [];
  for (const raw of String(text || '').replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)) {
    if ((raw[0] === ' ' || raw[0] === '\t') && out.length) out[out.length - 1] += raw.slice(1); else out.push(raw);
  }
  return out;
}
const unesc = s => String(s || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
function splitLine(l) {   // NAME;PARAM=x:value  (a colon inside a quoted parameter is rare; handle quotes anyway)
  let q = false, i = 0; for (; i < l.length; i++) { const ch = l[i]; if (ch === '"') q = !q; else if (ch === ':' && !q) break; }
  if (i >= l.length) return null;
  const head = l.slice(0, i), value = l.slice(i + 1), parts = head.split(';'), name = parts.shift().toUpperCase(), params = {};
  for (const p of parts) { const k = p.indexOf('='); if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1).replace(/^"|"$/g, ''); }
  return { name, params, value };
}
// The date in a time zone for a moment in time (the hotel's own zone, so a late-evening UTC time lands on the right day).
function localDay(ms, tz) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
  catch (e) { return new Date(ms).toISOString().slice(0, 10); }
}
// -> { day:'YYYY-MM-DD', time:'HH:MM'|'' , dateOnly }
function parseWhen(v, params, tz) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i.exec(String(v || '').trim()); if (!m) return null;
  const day = m[1] + '-' + m[2] + '-' + m[3]; if (isNaN(Date.parse(day + 'T00:00:00Z'))) return null;
  if (m[4] == null) return { day, time: '', dateOnly: true };
  if (m[7]) { const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)); const d = localDay(ms, tz); const loc = new Date(ms).toLocaleTimeString('en-GB', { timeZone: tz || 'UTC', hour: '2-digit', minute: '2-digit', hour12: false }); return { day: d, time: loc.slice(0, 5), dateOnly: false }; }
  return { day, time: m[4] + ':' + m[5], dateOnly: false };   // floating or TZID: the clock reading in that place is the date we want
}
function parseDuration(v) {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/i.exec(String(v || '').trim()); if (!m) return null;
  return { days: (+m[1] || 0) * 7 + (+m[2] || 0), hours: (+m[3] || 0), mins: (+m[4] || 0) };
}
export function parseIcal(text, opt) {
  const tz = opt && opt.tz, lines = unfold(text), events = []; let cur = null;
  for (const l of lines) {
    const u = l.trim().toUpperCase();
    if (u === 'BEGIN:VEVENT') { cur = { props: {} }; continue; }
    if (u === 'END:VEVENT') {
      if (cur) {
        const p = cur.props, s = p.DTSTART && parseWhen(p.DTSTART.value, p.DTSTART.params, tz);
        if (s) {
          let e = p.DTEND && parseWhen(p.DTEND.value, p.DTEND.params, tz), end = '';
          if (e) { end = e.day; if (!e.dateOnly && e.time === '00:00' && !s.dateOnly && e.day > s.day) end = e.day; }
          else if (p.DURATION) { const d = parseDuration(p.DURATION.value); end = d ? dayAdd(s.day, d.days) : ''; }
          if (!end || end <= s.day) end = dayAdd(s.day, 1);   // a same-day or open-ended event still blocks one night
          const uid = (p.UID && unesc(p.UID.value)) || ('noid-' + s.day + '-' + end);
          events.push({ uid, start: s.day, end, summary: p.SUMMARY ? unesc(p.SUMMARY.value).slice(0, 120) : '', cancelled: !!(p.STATUS && /^CANCELLED$/i.test(p.STATUS.value.trim())) });
        }
      }
      cur = null; continue;
    }
    if (!cur) continue; const x = splitLine(l); if (x && !(x.name in cur.props)) cur.props[x.name] = x;
  }
  return events;
}
const esc = s => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const dt = d => d.replace(/-/g, '');
function fold(l) { const out = []; let s = l; while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); } out.push(s); return out.join('\r\n'); }
export function buildIcal(name, events, opt) {
  const stamp = new Date((opt && opt.now) || Date.now()).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Hotel Desk//Availability//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:' + esc(name)];
  for (const e of events) L.push('BEGIN:VEVENT', 'UID:' + e.uid, 'DTSTAMP:' + stamp, 'DTSTART;VALUE=DATE:' + dt(e.start), 'DTEND;VALUE=DATE:' + dt(e.end), 'SUMMARY:' + esc(e.summary || 'Not available'), 'TRANSP:OPAQUE', 'END:VEVENT');
  L.push('END:VCALENDAR'); return L.map(fold).join('\r\n') + '\r\n';
}
// Which web addresses we will fetch for a calendar feed: https only, a real host name (no numbers, localhost or internal names).
export function feedUrlProblem(url) {
  let u; try { u = new URL(String(url || '').trim()); } catch (e) { return 'That is not a web address. Paste the full link, starting with https://'; }
  if (u.protocol !== 'https:') return 'The link must start with https://';
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') || /^\d+(\.\d+){3}$/.test(h) || h.includes(':') || h === 'localhost' || /\.(local|internal|localhost|lan|home|corp)$/.test(h)) return 'That link points to a private address. Use the calendar link from the booking site.';
  if (u.username || u.password) return 'Remove the user name and password from the link.';
  return '';
}
