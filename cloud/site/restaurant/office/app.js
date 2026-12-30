/* Restaurant back office (trivedipos.com/restaurant/office): one page for all the restaurants of a Trivedi login.
   Reads GET /api/rest/me and GET /api/rest/totals only. Nothing is changed from here; managing is on /account#restaurant.
   Every number is a daily total sent by the counter PC. Dates are plain 'YYYY-MM-DD' text and are counted in UTC, so a clock change never skips or doubles a day. */
(() => {
'use strict';
const KEEP = 400;            // days the server keeps, and the most it gives in one answer
const STALE = 45 * 60e3;     // three missed updates
const MANAGE = '/account#restaurant';
const SALES = 'with tax and charges, no tips';   // the same figure as the counter PC's dashboard: money taken in, with tax and service charges, less refunds, without tips (restaurant/main/services/trivedi-account/day-totals.ts)
const $ = s => document.querySelector(s), main = $('#main');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- dates ---------- */
const ms = d => Date.parse(d + 'T00:00:00Z'), iso = n => new Date(n).toISOString().slice(0, 10);
const add = (d, n) => iso(ms(d) + n * 864e5), gap = (a, b) => Math.round((ms(b) - ms(a)) / 864e5);
const min = (a, b) => a < b ? a : b, max = (a, b) => a > b ? a : b;
const monday = d => add(d, -((new Date(ms(d)).getUTCDay() + 6) % 7));
const first = d => d.slice(0, 8) + '01', prevMonth = d => first(add(first(d), -1)), monthEnd = d => add(first(add(first(d), 31)), -1);
const zone = tz => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined }); return tz || undefined; } catch (e) { return undefined; } };
function todayIn(tz, now) {
  const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: zone(tz), year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)) p[x.type] = x.value;
  return p.year + '-' + p.month + '-' + p.day;
}
/* The business day: before the hour the restaurant's day starts (dayStart, minutes after midnight) it is still yesterday's.
   Read from the wall clock, not by taking hours off the time, so the two clock-change days are right too. */
const startOf = v => { const n = Number(v); return Number.isFinite(n) && n > 0 && n <= 720 ? Math.floor(n) : 0; };
function bizDay(tz, now, dayStart) {
  const start = startOf(dayStart), d = todayIn(tz, now); if (!start) return d;
  const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: zone(tz), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now)) p[x.type] = Number(x.value);
  return (p.hour % 24) * 60 + p.minute < start ? add(d, -1) : d;
}
const fmtD = (d, o) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...o }).format(ms(d));
const short = d => fmtD(d, { month: 'short', day: 'numeric' }), long = d => fmtD(d, { weekday: 'short', month: 'short', day: 'numeric' });
const span = (a, b) => a === b ? long(a) : short(a) + ' to ' + (a.slice(0, 7) === b.slice(0, 7) ? Number(b.slice(8)) : short(b));

const spanY = (a, b, today) => a.slice(0, 4) !== b.slice(0, 4) ? short(a) + ', ' + a.slice(0, 4) + ' to ' + short(b) + ', ' + b.slice(0, 4) : span(a, b) + (a.slice(0, 4) !== today.slice(0, 4) ? ', ' + a.slice(0, 4) : '');

const PERIODS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['lastweek', 'Last week'], ['month', 'This month'], ['lastmonth', 'Last month'], ['custom', 'Pick dates']];
const BEFORE = { today: 'Yesterday', yesterday: 'Day before', week: 'Last week', lastweek: 'Week before', month: 'Last month', lastmonth: 'Month before', custom: 'Days before' };
/* from..to = days shown (never after today); end = last day of the whole period (for the chart); pf..pe = the period before.
   An unfinished day would always look like a drop, so while today is part of the period only finished days are compared:
   cf..ct with cpf..cpe. mode: 'full' | 'finished' | 'started' (only today so far, no arrows) | 'none' (nothing kept that far back). */
function range(period, today, custom) {
  let from, end, pf, pe;
  if (period === 'yesterday') { from = end = add(today, -1); pf = pe = add(from, -1); }
  else if (period === 'week') { from = monday(today); end = add(from, 6); pf = add(from, -7); pe = add(from, -1); }
  else if (period === 'lastweek') { from = add(monday(today), -7); end = add(from, 6); pf = add(from, -7); pe = add(from, -1); }
  else if (period === 'month') { from = first(today); end = monthEnd(today); pf = prevMonth(today); pe = add(from, -1); }
  else if (period === 'lastmonth') { from = prevMonth(today); end = add(first(today), -1); pf = prevMonth(from); pe = add(from, -1); }
  else if (period === 'custom' && custom && custom.from) { from = min(custom.from, today); end = min(custom.to, today); if (end < from) end = from; pe = add(from, -1); pf = add(from, -gap(from, end) - 1); }
  else { from = end = today; pf = pe = add(today, -1); }
  const to = min(end, today), live = to === today, n = gap(from, to) + 1;
  const r = { from, to, end, pf, pe, n, mode: 'full', cf: from, ct: to, cpf: pf, cpe: pe };
  if (pf < add(today, 1 - KEEP)) r.mode = 'none';
  else if (live && n > 1) { r.mode = 'finished'; r.ct = add(today, -1); r.cpe = min(add(pf, n - 2), pe); }
  else if (live) { r.mode = 'started'; r.cpe = pf; }
  return r;
}

/* ---------- sums (in whole cents) ---------- */
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; }, cents = v => Math.round(num(v) * 100);
const SUMS = ['sales', 'tax', 'tips', 'charges', 'discounts'], COUNTS = ['orders', 'guests', 'voids'], TYPES = [['dineIn', 'Dine in'], ['takeaway', 'Takeaway'], ['delivery', 'Delivery']];
const blank = () => ({ n: 0, orders: 0, guests: 0, voids: 0, sales: 0, tax: 0, tips: 0, charges: 0, discounts: 0, refunds: 0, refN: 0, pay: new Map(), types: { dineIn: { n: 0, sales: 0 }, takeaway: { n: 0, sales: 0 }, delivery: { n: 0, sales: 0 } }, hours: Array(24).fill(0), cats: new Map(), top: new Map() });
function named(map, name, qty, net) {
  const label = String(name == null ? '' : name).trim() || 'No name', k = label.toLowerCase(), x = map.get(k) || { name: label, qty: 0, net: 0 };
  x.qty += num(qty); x.net += cents(net); map.set(k, x);
}
function addDay(t, d) {
  t.n++;
  for (const k of SUMS) t[k] += cents(d[k]);
  for (const k of COUNTS) t[k] += num(d[k]);
  t.refunds += cents(d.refunds && d.refunds.amount); t.refN += num(d.refunds && d.refunds.n);
  for (const [k, v] of Object.entries(d.pay || {})) named(t.pay, k, 0, v);
  for (const [k] of TYPES) { const x = (d.types || {})[k] || {}; t.types[k].n += num(x.n); t.types[k].sales += cents(x.sales); }
  if (Array.isArray(d.hours)) for (let i = 0; i < 24; i++) t.hours[i] += cents(d.hours[i]);
  for (const [k, v] of Object.entries(d.cats || {})) named(t.cats, k, v && v.qty, v && v.net);
  for (const x of Array.isArray(d.top) ? d.top : []) if (x) named(t.top, x.name, x.qty, x.net);
}
const sumDays = (days, a, b, t = blank()) => { for (const d of days || []) if (d && d.day >= a && d.day <= b) addDay(t, d); return t; };
const avg = t => t.orders > 0 ? Math.round(t.sales / t.orders) : 0;
const mostSold = m => [...m.values()].sort((a, b) => b.qty - a.qty || b.net - a.net || (a.name < b.name ? -1 : 1));   // the PC picks each day's 20 items by how many were sold
const ranked = m => [...m.values()].sort((a, b) => b.net - a.net || b.qty - a.qty || (a.name < b.name ? -1 : 1));
/* the comparison: only restaurants with numbers on both sides count, so a new one (or a PC that was off) cannot fake a rise or a drop */
function compare(list) {
  const cur = blank(), prev = blank(), out = [], modes = new Set(list.map(x => x.r.mode));
  const mode = modes.has('full') ? 'full' : modes.has('finished') ? 'finished' : modes.has('started') ? 'started' : 'none';
  if (mode === 'none') return { mode, cur, prev, out };
  for (const x of list) {
    if (x.r.mode !== mode) continue;
    const c = sumDays(x.days, x.r.cf, x.r.ct), p = sumDays(x.days, x.r.cpf, x.r.cpe);
    if (!p.n || (!c.n && mode !== 'started')) { if (c.n || p.n) out.push(x.name); continue; }
    sumDays(x.days, x.r.cf, x.r.ct, cur); sumDays(x.days, x.r.cpf, x.r.cpe, prev);
  }
  return { mode, cur, prev, out };
}

/* ---------- words ---------- */
const usd = c => (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd0 = c => (c < 0 ? '-' : '') + '$' + Math.round(Math.abs(c) / 100).toLocaleString('en-US');
const cnt = n => (Math.round(n * 100) / 100).toLocaleString('en-US');
const many = (n, one, more) => cnt(n) + ' ' + (n === 1 ? one : more || one + 's');
const hour = h => (h % 12 || 12) + (h % 24 < 12 ? ' AM' : ' PM'), hours2 = h => { const a = hour(h), b = hour(h + 1); return (a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a) + ' to ' + b; };
const when = s => { if (s == null || s === '') return 0; const n = typeof s === 'number' ? s : /^\d+$/.test(s) ? Number(s) : Date.parse(s); return Number.isFinite(n) ? n : 0; };
function clock(t, tz, now, zoned) {   // "2:10 PM", "yesterday 2:10 PM", "Dec 19, 2:10 PM", in the restaurant's own time
  const time = new Intl.DateTimeFormat('en-US', { timeZone: zone(tz), hour: 'numeric', minute: '2-digit', ...(zoned ? { timeZoneName: 'shortGeneric' } : {}) }).format(t).replace(/\u202f/g, ' '), d = todayIn(tz, t), today = todayIn(tz, now);
  return d === today ? time : d === add(today, -1) ? 'yesterday ' + time : short(d) + ', ' + time;
}
const ago = m => m < 90e3 ? 'just now' : m < 36e5 ? Math.round(m / 6e4) + ' min ago' : '';
function pct(c, p) { if (p === c) return 0; if (p <= 0) return null; return (c - p) / p * 100; }
/* good: 1 = more is good, -1 = less is good, 0 = neither */
function arrow(c, p, good) {
  const v = pct(c, p);
  if (v === null) return '<span class="chg">was zero</span>';
  if (Math.abs(v) < 0.5) return '<span class="chg">same</span>';
  const up = v > 0, cls = !good ? '' : (up ? 1 : -1) === good ? ' up' : ' down', a = Math.abs(v);
  return '<span class="chg' + cls + '"><span aria-hidden="true">' + (up ? '▲' : '▼') + '</span><span class="sr">' + (up ? 'up' : 'down') + '</span> ' + (a >= 1000 ? 'over 999' : Math.round(a)) + '%</span>';
}

/* ---------- charts: plain SVG, one series of columns with a small mark for the period before ---------- */
function niceStep(v) { const p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }
const axis = (c, step) => { const v = c / 100; return v === 0 ? '$0' : step >= 1e5 ? (v < 0 ? '-' : '') + '$' + (Math.abs(v) / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'K' : usd0(c); };
function columns(slots, w, h, peak) {
  const vals = slots.flatMap(s => [s.v || 0, s.p || 0]), hi = Math.max(0, ...vals), lo = Math.min(0, ...vals);
  const step = Math.max(100, niceStep((hi - lo || 100) / 4)), top = Math.max(step, Math.ceil(hi / step) * step), bot = Math.floor(lo / step) * step || 0;
  const L = 48, R = 6, T = 22, B = 28, W = w - L - R, H = h - T - B, y = v => T + H * (top - v) / (top - bot), sw = W / slots.length;
  const bw = Math.max(2, Math.min(24, sw - Math.max(2, sw * .32)));
  let g = '';
  for (let v = bot; v <= top + 1; v += step) g += '<line class="' + (v === 0 ? 'base' : 'grid') + '" x1="' + L + '" x2="' + (w - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '"/><text class="ax" x="' + (L - 8) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end">' + axis(v, step) + '</text>';
  const need = Math.max(...slots.map(s => s.label.length)) * 7.2 + 10, every = Math.max(1, Math.ceil(need / sw));
  slots.forEach((s, i) => {
    const cx = L + sw * (i + .5), x = cx - bw / 2;
    g += '<g class="slot" data-i="' + i + '"><rect class="hit" x="' + (L + sw * i).toFixed(1) + '" y="' + T + '" width="' + sw.toFixed(1) + '" height="' + H + '"/>';
    if (s.v) {
      const a = y(Math.max(0, s.v)), b = y(Math.min(0, s.v)), r = Math.min(4, bw / 2, b - a);
      g += s.v > 0 ? '<path class="col" d="M' + x.toFixed(1) + ' ' + b.toFixed(1) + 'V' + (a + r).toFixed(1) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (bw - 2 * r).toFixed(1) + 'q' + r + ' 0 ' + r + ' ' + r + 'V' + b.toFixed(1) + 'Z"/>'
        : '<rect class="col" x="' + x.toFixed(1) + '" y="' + a.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (b - a).toFixed(1) + '"/>';
    }
    if (s.p) { const e = Math.min(5, (sw - bw) / 2 - .5); g += '<line class="was" x1="' + (x - e).toFixed(1) + '" x2="' + (x + bw + e).toFixed(1) + '" y1="' + y(s.p).toFixed(1) + '" y2="' + y(s.p).toFixed(1) + '"/>'; }
    g += '</g>';
    if (i % every === 0 && cx + s.label.length * 3.6 <= w) g += '<text class="ax" x="' + cx.toFixed(1) + '" y="' + (h - 9) + '" text-anchor="middle">' + esc(s.label) + '</text>';
  });
  if (peak >= 0 && slots[peak].v > 0) { const s = slots[peak], cx = Math.max(L + 26, Math.min(w - R - 26, L + sw * (peak + .5))); g += '<text class="peak" x="' + cx.toFixed(1) + '" y="' + (y(Math.max(s.v, s.p && Math.abs(y(s.p) - y(s.v)) < 14 ? s.p : 0)) - 7).toFixed(1) + '" text-anchor="middle">' + usd0(s.v) + '</text>'; }
  return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" aria-hidden="true" focusable="false">' + g + '</svg>';
}
const CH = {};   // charts on the page: id -> { slots, height, was, now }
function chart(id, title, slots, height, now, was) {
  CH[id] = { slots, height, now, was };
  const hasWas = slots.some(s => s.p);
  return '<div class="plot" id="' + id + '" tabindex="0" role="group" aria-roledescription="bar chart" aria-label="' + esc(title) + '. ' + slots.length + ' bars. Use the left and right arrow keys to read them."><div class="svg"></div><div class="tip" hidden></div></div>' +
    '<div class="under">' + (hasWas ? '<ul class="key"><li><i class="k-now"></i>' + esc(now) + '</li><li><i class="k-was"></i>' + esc(was) + '</li></ul>' : '<span></span>') +
    '<details class="asTable" id="' + id + 't"' + (open[id + 't'] ? ' open' : '') + '><summary>Show as a table</summary><div class="scroll"><table><caption class="sr">' + esc(title) + '</caption><thead><tr><th scope="col">When</th><th scope="col" class="n">' + esc(now) + '</th>' + (hasWas ? '<th scope="col" class="n">' + esc(was) + '</th>' : '') + '</tr></thead><tbody>' +
    slots.map(s => '<tr><th scope="row">' + esc(s.full) + '</th><td class="n">' + (s.v === null ? '<span class="mut">no numbers</span>' : usd(s.v)) + '</td>' + (hasWas ? '<td class="n">' + (s.p === null ? '<span class="mut">no numbers</span>' : usd(s.p)) + '</td>' : '') + '</tr>').join('') + '</tbody></table></div></details></div>';
}
const peakOf = slots => { let k = -1; slots.forEach((s, i) => { if (s.v > 0 && (k < 0 || s.v > slots[k].v)) k = i; }); return k; };
function draw() {
  for (const id of Object.keys(CH)) {
    const el = document.getElementById(id); if (!el) continue;
    const c = CH[id], w = Math.max(280, Math.floor(el.clientWidth || 640)); if (c.w === w && el.querySelector('svg')) continue;
    c.w = w; el.querySelector('.svg').innerHTML = columns(c.slots, w, c.height, peakOf(c.slots));
  }
}
function wireCharts() {
  for (const id of Object.keys(CH)) {
    const el = document.getElementById(id); if (!el) continue;
    const c = CH[id], tip = el.querySelector('.tip'); let at = -1;
    const show = (i, speak) => {
      at = i; el.querySelectorAll('.slot').forEach((s, k) => s.classList.toggle('on', k === i));
      if (i < 0) { tip.hidden = true; return; }
      const s = c.slots[i], a = s.v === null ? (s.future ? 'Still to come' : 'No numbers') : usd(s.v);
      tip.innerHTML = '<b>' + a + '</b><span>' + esc(s.full) + '</span>' + (s.note ? '<span>' + esc(s.note) + '</span>' : '') + (s.p ? '<span class="tw"><i class="k-was"></i>' + usd(s.p) + ' ' + esc(s.pfull || c.was) + '</span>' : '');
      tip.hidden = false;
      const x = 48 + (c.w - 54) * (i + .5) / c.slots.length, tw = tip.offsetWidth || 150;
      tip.style.left = Math.max(0, Math.min(c.w - tw, x - tw / 2)) + 'px';
      if (speak) $('#say').textContent = s.full + ': ' + a + (s.note ? ', ' + s.note : '') + (s.p ? '. ' + (s.pfull || c.was) + ': ' + usd(s.p) : '');
    };
    const hit = e => { const g = e.target.closest && e.target.closest('.slot'); return g ? Number(g.dataset.i) : -1; };
    el.addEventListener('pointermove', e => { const i = hit(e); if (i >= 0 && i !== at) show(i); });
    el.addEventListener('pointerdown', e => show(hit(e)));
    el.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') show(-1); });
    el.addEventListener('blur', () => show(-1));
    el.addEventListener('keydown', e => {
      const n = c.slots.length, to = { ArrowRight: Math.min(n - 1, at + 1), ArrowLeft: at < 0 ? n - 1 : Math.max(0, at - 1), Home: 0, End: n - 1, Escape: -1 }[e.key];
      if (to === undefined) return; e.preventDefault(); show(to, true);
    });
  }
}

/* ---------- what is on the page ---------- */
const store = { get(k) { try { return localStorage.getItem('rdo.' + k) || ''; } catch (e) { return ''; } }, set(k, v) { try { localStorage.setItem('rdo.' + k, v); } catch (e) { /* private window */ } } };
let ME = null, DATA = null, pick = store.get('place') || 'all', period = store.get('period') || 'today', custom = null, seq = 0, problem = '', loadedAt = 0, shown = null, open = {};
try { custom = JSON.parse(store.get('custom') || 'null'); } catch (e) { custom = null; }
const isDay = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(ms(d)) && iso(ms(d)) === d;
if (!custom || !isDay(custom.from) || !isDay(custom.to) || custom.to < custom.from) custom = null;
if (!PERIODS.some(p => p[0] === period) || (period === 'custom' && !custom)) period = 'today';

class Stop extends Error {}
async function api(path) {
  const r = await fetch('/api/rest/' + path, { credentials: 'same-origin', headers: { 'x-ld': '1' } });
  if (r.status === 401) { goSignIn(); throw new Stop('Please sign in.'); }
  let d = null; try { d = await r.json(); } catch (e) { /* not JSON */ }
  if (!r.ok || !d) throw new Error((d && d.error) || 'The server did not answer properly. Please try again in a minute.');
  return d;
}
const goSignIn = () => (window.__restGo || (u => { location.href = u; }))('/signin?next=/restaurant/office/');
const activeOf = me => (me.places || []).filter(p => p.status === 'active');
const chosen = () => { const a = activeOf(ME); return pick === 'all' ? a : a.filter(p => p.id === pick); };

function boxes(title, text, link, extra) {
  $('#about').hidden = true;
  main.innerHTML = '<section class="empty"><svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true"><path d="M10 46h44M14 46a18 18 0 0 1 36 0M32 28v-6M27 22h10" fill="none" stroke="#6ea8ff" stroke-width="3" stroke-linecap="round"/></svg><h1>' + esc(title) + '</h1>' + text.map(t => '<p>' + esc(t) + '</p>').join('') + (extra || '') + (link ? '<a class="btn pri" href="' + esc(link[1]) + '">' + esc(link[0]) + '</a>' : '') + '</section>';
}
function noPlaces() {
  const l = ME.places || [], wait = l.filter(p => p.status === 'pending'), off = l.filter(p => p.status === 'off' || p.status === 'denied');
  const names = a => a.map(p => p.name).join(', ');
  if (wait.length) return boxes('Waiting for approval', [names(wait) + ' has to be approved first. You will get an e-mail when it is.'], ['See my restaurants', MANAGE]);
  if (off.length) return boxes('No restaurant is switched on', [names(off) + ' is not switched on, so there are no numbers to show. Nothing has been deleted.'], ['See my restaurants', MANAGE]);
  if (!ME.on && ME.asked) return boxes('Your request has been sent', ['Restaurant Desk is not switched on for your login yet. You will get an e-mail when it is.'], ['Open my account', MANAGE]);
  if (!ME.on) return boxes('Restaurant Desk is not on for your login', ['This page shows the sales of your restaurants in one place. Ask for Restaurant Desk from your account and we will switch it on.'], ['Ask for Restaurant Desk', MANAGE]);
  return boxes('Add your first restaurant', ['Give your restaurant a name, then connect the counter PC. Its sales will show here.'], ['Add a restaurant', MANAGE]);
}

async function load(quiet) {
  const my = ++seq; main.classList.add('busy'); main.setAttribute('aria-busy', 'true');
  try {
    const me = await api('me'); if (my !== seq) return; ME = me;
    const act = activeOf(ME);
    if (pick !== 'all' && !act.some(p => p.id === pick)) pick = 'all';
    if (act.length === 1) pick = act[0].id;
    if (!act.length) { noPlaces(); return; }
    const now = Date.now(); let from = '9999', to = '0';
    for (const p of act) { const r = range(period, bizDay(p.tz, now, p.dayStart), custom); from = min(from, r.mode === 'none' ? r.from : r.pf); to = max(to, r.to); }
    from = max(from, add(to, 1 - KEEP));
    const t = await api('totals?from=' + from + '&to=' + to); if (my !== seq) return;
    DATA = new Map((t.places || []).map(p => [p.id, p])); problem = ''; loadedAt = now; shown = { period, custom };
    render();
  } catch (e) {
    if (my !== seq || e instanceof Stop) return;
    problem = /fetch|network|load failed/i.test(e.message) ? 'No connection just now.' : e.message;
    if (shown) { period = shown.period; custom = shown.custom; store.set('period', period); }   // never old numbers under a new date
    if (DATA && quiet !== 'first') render(); else { boxes('The numbers could not be loaded', [problem], null, '<button class="btn pri" id="again" type="button">Try again</button>'); $('#again').onclick = () => load('first'); }
  } finally { if (my === seq) { main.classList.remove('busy'); main.removeAttribute('aria-busy'); } }
}

/* one object with everything the screen, the CSV file and the tests need */
function view(places, data, now) {
  const list = places.map(p => {
    const d = (data && data.get(p.id)) || {}, tz = p.tz || d.tz, start = startOf(p.dayStart === undefined ? d.dayStart : p.dayStart), today = bizDay(tz, now, start), r = range(period, today, custom), rep = p.role === 'reports';
    const at = d.totalsAt !== undefined ? d.totalsAt : p.totalsAt, contact = when(d.seen) || when(p.seen);   // totalsAt = the last numbers; seen = the last sign of life of the PC. An older server has only seen.
    let got = at !== undefined ? when(at) : contact; const linked = rep ? !!got : !!p.linked;
    if (rep && at === undefined && r.to !== today) got = 0;   // 'reports only' is not told about the PC, and here seen covers only the days asked for
    return { id: p.id, name: p.name, tz, start, today, rep, linked, got, online: !rep && now - contact <= STALE, days: d.days || [], r };
  });
  for (const x of list) { x.t = sumDays(x.days, x.r.from, x.r.to); x.c = compare([x]); }
  const total = blank(); for (const x of list) sumDays(x.days, x.r.from, x.r.to, total);
  const r = list[0].r, len = gap(r.from, r.end) + 1, oneDay = len === 1, c = compare(list), was = r.mode !== 'none';
  const dayAt = (off, prev) => { const t = blank(); let any = false; for (const x of list) { const d = add(prev ? x.r.pf : x.r.from, off); if (prev ? d > x.r.pe : d > x.r.to) continue; any = true; sumDays(x.days, d, d, t); } return { t, any }; };
  let day = null;
  if (!oneDay) {
    const size = len > 62 ? 7 : 1, marks = was && (size === 7 || gap(r.pf, r.from) % 7 === 0); day = [];   // a Friday is only set against a Friday
    for (let i = 0; i < len; i += size) {
      const a = blank(), b = blank(); let future = true, pn = false; const z = Math.min(len, i + size);
      for (let k = i; k < z; k++) { const q = dayAt(k), p = marks ? dayAt(k, true) : null; if (q.any) future = false; merge(a, q.t); if (p) { merge(b, p.t); if (p.t.n) pn = true; } }
      const d = add(r.from, i), e = add(r.from, z - 1);
      day.push({ label: len <= 7 ? fmtD(d, { weekday: 'short' }) : len <= 31 && d.slice(0, 7) === r.end.slice(0, 7) && r.from.slice(8) === '01' ? String(Number(d.slice(8))) : short(d), full: size === 1 ? long(d) : span(d, e), v: a.n ? a.sales : null, p: pn ? b.sales : null, note: a.n ? many(a.orders, 'order') : '', future, pfull: 'on ' + (size === 1 ? long(add(r.pf, i)) : span(add(r.pf, i), add(r.pf, z - 1))) });
    }
  }
  const before = blank(); if (oneDay && was) for (const x of list) sumDays(x.days, x.r.pf, x.r.pe, before);
  const h0 = Math.floor(Math.max(...list.map(x => x.start)) / 60), at = k => (k + h0) % 24;   // the hours run from the start of the business day, so 1 AM comes after 11 PM
  let a = 24, z = -1; for (let k = 0; k < 24; k++) if (total.hours[at(k)] || before.hours[at(k)]) { a = Math.min(a, k); z = k; }
  const hrs = []; for (let k = a, i; k <= z; k++) { i = at(k); hrs.push({ i, label: hour(i).replace(' ', '').replace('M', '').toLowerCase(), full: hours2(i), v: total.hours[i], p: before.hours[i] || null, pfull: BEFORE[period].toLowerCase() }); }
  return { list, total, r, oneDay, c, day, hrs, now, zoned: new Set(list.map(x => x.tz)).size > 1, split: new Set(list.map(x => x.r.to)).size > 1 };
}
function merge(a, b) { a.n += b.n; a.sales += b.sales; a.orders += b.orders; }

/* how fresh is each restaurant */
function fresh(x, now, zoned) {
  if (x.rep && !x.got) return { s: 'none', text: x.linked ? 'See Today' : 'No numbers yet' };
  if (!x.linked && !x.got) return { s: 'none', text: 'No counter PC connected yet' };
  if (!x.linked) return { s: 'late', text: 'PC no longer connected. Last numbers ' + clock(x.got, x.tz, now, zoned) };
  if (!x.got) return { s: 'none', text: 'Connected, waiting for the first numbers' };
  const m = now - x.got; return m > STALE ? { s: 'late', text: 'Nothing since ' + clock(x.got, x.tz, now, zoned) } : { s: 'ok', text: ago(Math.max(0, m)) || clock(x.got, x.tz, now, zoned) };
}
function notes(V) {
  const now = V.now, zoned = V.zoned, out = [], late = V.list.filter(x => x.linked && x.got && now - x.got > STALE), gone = V.list.filter(x => !x.linked && x.got), none = V.list.filter(x => !x.linked && !x.got && !x.rep);
  if (problem) out.push('<p class="warn"><b>' + esc(problem) + '</b> You are looking at the numbers from ' + esc(clock(loadedAt, undefined, now)) + '. <button class="link" type="button" id="again">Try again</button></p>');
  for (const x of late) out.push('<p class="warn"><b>' + esc(x.name) + '</b> hasn\'t sent numbers since ' + esc(clock(x.got, x.tz, now, zoned)) + '. ' + (x.online ? 'Its counter PC is on, so they should come soon. If not, restart Restaurant Desk on that PC.' : 'That is normal when its counter PC is switched off for the night.') + '</p>');
  for (const x of gone) out.push('<p class="warn"><b>' + esc(x.name) + '</b> no longer has a counter PC connected. Its last numbers came ' + esc(clock(x.got, x.tz, now, zoned)) + '. <a href="' + MANAGE + '">Connect it again</a></p>');
  if (V.list.length > 1) for (const x of none) out.push('<p><b>' + esc(x.name) + '</b> has no counter PC connected yet. <a href="' + MANAGE + '">See how to connect it</a></p>');
  for (const p of ME.places || []) if (p.status === 'pending' && pick === 'all') out.push('<p><b>' + esc(p.name) + '</b> is waiting for approval.</p>');
  return out.length ? '<div class="notes">' + out.join('') + '</div>' : '';
}
function compareLine(V) {
  const c = V.c, r = V.r, b = BEFORE[period].toLowerCase();
  let s = c.mode === 'none' ? 'Nothing is compared: numbers are kept for ' + KEEP + ' days and the days before these are older than that.'
    : !c.prev.n ? 'No numbers from ' + span(r.cpf, r.cpe) + ' to compare with.'
    : c.mode === 'started' ? 'The day is still going, so there are no arrows yet. For reference you see all of ' + long(r.cpf) + '.'
    : c.mode === 'finished' ? 'Arrows compare finished days only: ' + span(r.cf, r.ct) + ' with ' + span(r.cpf, r.cpe) + '. Today is in the totals but not in the arrows.'
    : 'Arrows compare with the ' + (b === 'last week' || b === 'last month' ? '' : b + ', ') + span(r.cpf, r.cpe) + '.';
  if (c.out.length) s += ' Left out of the arrows, because one side has no numbers: ' + c.out.join(', ') + '.';
  if (V.split) s += ' Each restaurant follows its own local day.';
  return s;
}
function delta(V, get, good, money) {
  const c = V.c; if (c.mode === 'none' || !c.prev.n) return '<span class="d mut">&nbsp;</span>';
  const f = money ? usd : cnt;
  if (c.mode === 'started') return '<span class="d mut">' + esc(period === 'today' ? 'Yesterday' : long(V.r.cpf)) + ' ' + f(get(c.prev)) + '</span>';
  return '<span class="d">' + arrow(get(c.cur), get(c.prev), good) + ' <span class="mut">' + (c.mode === 'finished' ? 'on finished days' : 'was ' + f(get(c.prev))) + '</span></span>';
}
const METRICS = [
  ['Orders', t => t.orders, 1, false, t => t.guests ? many(t.guests, 'dine-in guest') : ''], ['Average check', avg, 1, true, (t, V) => V.c.mode === 'started' ? 'Reads low while tables are still open' : 'Sales divided by orders'],
  ['Tips', t => t.tips, 1, true, t => t.sales > 0 && t.tips ? (t.tips / t.sales * 100).toFixed(1) + '% of sales' : ''], ['Tax', t => t.tax, 0, true, () => ''],
  ['Discounts', t => t.discounts, -1, true, t => t.sales > 0 && t.discounts ? (t.discounts / t.sales * 100).toFixed(1) + '% of sales' : ''], ['Refunds', t => t.refunds, -1, true, t => t.refN ? many(t.refN, 'refund') : '']];

const bars = (rows, id, limit, none) => {
  if (!rows.length) return '<p class="mut none">' + none + '</p>';
  const size = r => r.size === undefined ? r.net : r.size, top = Math.max(1, ...rows.map(size)), all = open[id], show = all ? rows : rows.slice(0, limit);
  return '<ol class="bars">' + show.map(r => '<li><span class="nm">' + esc(r.name) + '</span>' + (r.sub ? '<span class="sb">' + esc(r.sub) + '</span>' : '') + '<span class="am">' + (r.main || usd(r.net)) + '</span><span class="tr" aria-hidden="true"><i style="width:' + Math.max(0, size(r) / top * 100).toFixed(1) + '%"></i></span></li>').join('') + '</ol>' +
    (rows.length > limit ? '<button type="button" class="more" data-more="' + id + '" aria-expanded="' + !!all + '">' + (all ? 'Show fewer' : 'Show all ' + rows.length) + '</button>' : '');
};
function typesBlock(t) {   // the bar is the share of orders, which do add up; the money need not add up to Sales, so no percentages
  const rows = TYPES.map(([k, name]) => ({ k, name, ...t.types[k] }));
  if (!rows.some(r => r.n || r.sales)) return '<p class="mut none">No orders in these days.</p>';
  return '<div class="split" aria-hidden="true">' + rows.filter(r => r.n > 0).map(r => '<i class="t-' + r.k + '" style="flex-grow:' + r.n + '"></i>').join('') + '</div><table class="types"><thead><tr><th scope="col">Kind</th><th scope="col" class="n">Orders</th><th scope="col" class="n">Order value</th></tr></thead><tbody>' +
    rows.map(r => '<tr><th scope="row"><i class="dot t-' + r.k + '" aria-hidden="true"></i>' + r.name + '</th><td class="n">' + cnt(r.n) + '</td><td class="n">' + usd(r.sales) + '</td></tr>').join('') + '</tbody></table>';
}
function table(V) {
  const T = V.total, best = [...V.list].sort((a, b) => b.t.sales - a.t.sales || (a.name < b.name ? -1 : 1));
  const cells = t => '<td class="n">' + cnt(t.orders) + '</td><td class="n">' + usd(avg(t)) + '</td><td class="n">' + usd(t.tips) + '</td><td class="n">' + usd(t.tax) + '</td><td class="n">' + usd(t.discounts) + '</td><td class="n">' + usd(t.refunds) + '</td>';
  const chg = c => c.mode === 'none' || !c.prev.n ? '<span class="mut">none before</span>' : c.mode === 'started' ? '<span class="mut">' + usd(c.prev.sales) + '</span>' : arrow(c.cur.sales, c.prev.sales, 1);
  return '<section class="card wide" aria-labelledby="hCmp"><div class="ch"><h2 id="hCmp">Restaurants side by side</h2><p class="mut">Choose a name to see only that restaurant.</p></div><div class="scroll" tabindex="0" role="region" aria-label="Restaurants side by side, scrolls sideways on small screens"><table class="cmp"><thead><tr><th scope="col">Restaurant</th><th scope="col" class="n">Sales</th><th scope="col" class="n">' + (V.c.mode === 'started' ? (period === 'today' ? 'Yesterday' : 'Before') : 'Change') + '</th><th scope="col">Share</th><th scope="col" class="n">Orders</th><th scope="col" class="n">Avg check</th><th scope="col" class="n">Tips</th><th scope="col" class="n">Tax</th><th scope="col" class="n">Discounts</th><th scope="col" class="n">Refunds</th><th scope="col">Last numbers</th></tr></thead><tbody>' +
    best.map(x => { const f = fresh(x, V.now, V.zoned), s = T.sales > 0 ? Math.max(0, x.t.sales) / T.sales * 100 : 0;
      return '<tr><th scope="row"><button type="button" class="link" data-place="' + esc(x.id) + '">' + esc(x.name) + '</button></th>' + (x.t.n ? '<td class="n s">' + usd(x.t.sales) + '</td><td class="n">' + chg(x.c) + '</td><td class="sh"><span class="tr" aria-hidden="true"><i style="width:' + s.toFixed(1) + '%"></i></span>' + Math.round(s) + '%</td>' + cells(x.t) : '<td colspan="9" class="mut">No numbers for these days</td>') + '<td class="fr ' + f.s + '"><i aria-hidden="true"></i>' + esc(f.text) + '</td></tr>'; }).join('') +
    '</tbody><tfoot><tr><th scope="row">All ' + V.list.length + '</th><td class="n s">' + usd(T.sales) + '</td><td class="n">' + chg(V.c) + '</td><td></td>' + cells(T) + '<td></td></tr></tfoot></table></div></section>';
}

function render() {
  const now = Date.now(), act = activeOf(ME), one = pick !== 'all', V = view(chosen(), DATA, now), T = V.total, r = V.r, x0 = V.list[0];
  open.V = V; for (const k of Object.keys(CH)) delete CH[k];
  const focus = document.activeElement && document.activeElement.id, label = PERIODS.find(p => p[0] === period)[1];
  const dates = period === 'custom' ? '' : spanY(r.from, r.to, x0.today), okList = V.list.map(x => fresh(x, now)), newest = Math.max(0, ...V.list.map(x => x.days.length ? x.got : 0));
  document.title = (one ? x0.name : 'All restaurants') + ' · Restaurant back office';
  let h = '<div class="head"><div class="who">' + (act.length > 1 ? '<div class="pick"><h1>' + esc(one ? x0.name : 'All restaurants') + '</h1><select id="place" aria-label="Restaurant"><option value="all">All restaurants</option>' + act.map(p => '<option value="' + esc(p.id) + '"' + (p.id === pick ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select></div>' : '<h1>' + esc(x0.name) + '</h1>') +
    '<p class="when"><b>' + (period === 'custom' ? spanY(r.from, r.to, x0.today) : label) + '</b>' + (dates ? ' <span>' + dates + '</span>' : '') + (newest ? '<span class="live ' + (okList.some(f => f.s === 'ok') ? 'ok' : '') + '">' + (one ? 'Last numbers ' : 'Newest numbers ') + esc(ago(now - newest) || clock(newest, x0.tz, now)) + '</span>' : '') + '</p></div>' +
    '<div class="acts"><button type="button" class="btn" id="refresh">Refresh</button><button type="button" class="btn" id="print"' + (T.n ? '' : ' disabled') + '>Print</button><button type="button" class="btn" id="csv"' + (T.n ? '' : ' disabled') + '>Save as CSV</button></div></div>' +
    '<div class="periods"><div class="seg" role="group" aria-label="Period">' + PERIODS.map(p => '<button type="button" data-p="' + p[0] + '" aria-pressed="' + (p[0] === period) + '">' + p[1] + '</button>').join('') + '</div><label class="segm"><span class="sr">Period</span><select id="period">' + PERIODS.map(p => '<option value="' + p[0] + '"' + (p[0] === period ? ' selected' : '') + '>' + p[1] + '</option>').join('') + '</select></label>' + dateForm(x0.today) + '</div>' + notes(V);
  if (one && !x0.rep && !x0.linked && !x0.got && !T.n) h += '<section class="empty in"><h2>No counter PC is connected yet</h2><p>Sales show here once the Restaurant Desk program on the counter PC is connected to ' + esc(x0.name) + '.</p><ol><li>Open Restaurant Desk on the counter PC.</li><li>Choose Connect your Trivedi account.</li><li>Sign in on the page it opens and pick ' + esc(x0.name) + '.</li></ol><a class="btn pri" href="' + MANAGE + '">Open my restaurants</a></section>';
  else if (!T.n) h += '<section class="empty in"><h2>No numbers for ' + esc(period === 'today' ? 'today yet' : span(r.from, r.to)) + '</h2><p>' + (V.list.some(x => x.linked || x.rep) ? 'The counter PC sends its totals about every 15 minutes while it is on. If it was connected just now, look again in a few minutes.' : 'None of these restaurants has a counter PC connected yet.') + '</p>' + '</section>' + (one ? '' : table(V));
  else {
    const hero = V.oneDay ? V.hrs : V.day, pk = peakOf(V.hrs);
    const heroTitle = V.oneDay ? 'Sales by hour' : V.day.length && gap(r.from, r.end) + 1 > 62 ? 'Sales by week' : 'Sales by day';
    h += '<p class="cmpline">' + esc(compareLine(V)) + '</p><div class="lead"><section class="card hero" aria-labelledby="hS"><div class="ht"><div><h2 id="hS">Sales <span class="mut">' + SALES + '</span></h2><p class="big">' + usd(T.sales) + '</p>' + delta(V, t => t.sales, 1, true) + '</div><p class="mut">' + heroTitle.slice(6).replace(/^b/, 'B') + '</p></div>' + (hero.length ? chart('c1', heroTitle, hero, 250, period === 'custom' ? 'These days' : label, BEFORE[period]) : '<p class="mut none">No sales by hour.</p>') + '</section>' +
      '<div class="tiles">' + METRICS.map(m => '<section class="card tile"><h2>' + m[0] + '</h2><p class="v">' + (m[3] ? usd : cnt)(m[1](T)) + '</p>' + delta(V, m[1], m[2], m[3]) + '<span class="x">' + (m[4](T, V) || '&nbsp;') + '</span></section>').join('') + '</div></div>';
    if (!one) h += table(V);
    const tp = '<section class="card"><div class="ch"><h2>Dine in, takeaway, delivery</h2><p class="mut">The bar shows orders. The money includes orders not paid yet, so it can differ from Sales.</p></div>' + typesBlock(T) + '</section>', pay = '<section class="card"><div class="ch"><h2>How guests paid</h2><p class="mut">Payments less refunds. It can differ from Sales.</p></div>' + bars(ranked(T.pay), 'pay', 6, 'No payments in these days.') + '</section>';
    const items = '<section class="card"><div class="ch"><h2>Most sold items</h2><p class="mut">' + (V.oneDay && one ? 'By how many were sold.' : 'By how many were sold, added up from each day\'s 20 most sold.') + '</p></div>' + bars(mostSold(T.top).map(x => ({ ...x, size: x.qty, main: cnt(x.qty) + ' sold', sub: usd(x.net) })), 'top', 8, 'No items sold in these days.') + '</section>', cats = '<section class="card"><div class="ch"><h2>Categories</h2><p class="mut">Sales by menu category.</p></div>' + bars(ranked(T.cats).map(x => ({ ...x, sub: cnt(x.qty) + ' sold' })), 'cats', 8, 'No categories in these days.') + '</section>';
    if (V.oneDay) h += '<div class="g3">' + items + cats + '<div class="stack">' + tp + pay + '</div></div>';
    else h += '<div class="g3"><div class="left"><section class="card two" aria-labelledby="hH"><div class="ch"><h2 id="hH">Busiest hours</h2><p class="mut">' + (pk >= 0 ? 'Most sales from ' + V.hrs[pk].full + ', all days added together.' : 'No sales by hour.') + '</p></div>' + (V.hrs.length ? chart('c2', 'Sales by hour of the day', V.hrs, 210, 'Sales', '') : '') + '</section>' + items + cats + '</div><div class="stack">' + tp + pay + '</div></div>';
  }
  main.innerHTML = h; $('#about').hidden = false;
  wire(); draw(); wireCharts();
  if (focus && focus !== 'main') { const f = document.getElementById(focus); if (f) f.focus({ preventScroll: true }); }
}
function dateForm(today) {
  if (period !== 'custom' && !open.form) return '';
  const lo = add(today, 1 - KEEP), c = custom || { from: add(today, -6), to: today };
  return '<form class="dates" id="dates" novalidate><label>From<input type="date" id="dF" min="' + lo + '" max="' + today + '" value="' + c.from + '"></label><label>To<input type="date" id="dT" min="' + lo + '" max="' + today + '" value="' + c.to + '"></label><button class="btn pri" type="submit">Show</button><p class="bad" id="dE" role="alert"></p></form>';
}
function setPeriod(p) {
  if (p === 'custom') { open.form = true; if (!custom) { render(); const f = $('#dF'); if (f) f.focus(); return; } } else open.form = false;
  period = p; store.set('period', p); say(); load();
}
function setPlace(id) { pick = id; store.set('place', id); open = { form: open.form }; if (DATA) render(); else load(); say(); }
const say = () => { $('#say').textContent = 'Showing ' + (pick === 'all' ? 'all restaurants' : (activeOf(ME).find(p => p.id === pick) || {}).name) + ', ' + PERIODS.find(p => p[0] === period)[1]; };
function wire() {
  const on = (s, e, f) => { const x = $(s); if (x) x['on' + e] = f; };
  on('#place', 'change', e => setPlace(e.target.value)); on('#period', 'change', e => setPeriod(e.target.value));
  main.querySelectorAll('[data-p]').forEach(b => { b.onclick = () => { const p = b.dataset.p; setPeriod(p); const n = main.querySelector('[data-p="' + p + '"]'); if (n && p !== 'custom') n.focus(); }; });
  main.querySelectorAll('[data-place]').forEach(b => { b.onclick = () => { setPlace(b.dataset.place); window.scrollTo && window.scrollTo(0, 0); const s = $('#place'); if (s) s.focus({ preventScroll: true }); }; });
  main.querySelectorAll('details.asTable').forEach(d => { d.ontoggle = () => { open[d.id] = d.open; }; });
  main.querySelectorAll('[data-more]').forEach(b => { b.onclick = () => { const k = b.dataset.more; open[k] = !open[k]; render(); const n = main.querySelector('[data-more="' + k + '"]'); if (n) n.focus({ preventScroll: true }); }; });
  on('#refresh', 'click', () => load()); on('#again', 'click', () => load()); on('#print', 'click', () => window.print()); on('#csv', 'click', saveCsv);
  on('#dates', 'submit', e => {
    e.preventDefault(); const from = $('#dF').value, to = $('#dT').value, lo = $('#dF').min, hi = $('#dF').max;
    const bad = !isDay(from) || !isDay(to) ? 'Fill in both dates.' : to < from ? 'The first date has to come before the last one.' : from > hi ? 'That day has not started yet.' : from < lo ? 'Numbers are kept for ' + KEEP + ' days. The first day you can pick is ' + fmtD(lo, { month: 'short', day: 'numeric', year: 'numeric' }) + '.' : '';
    $('#dE').textContent = bad; if (bad) return;
    custom = { from, to: min(to, hi) }; store.set('custom', JSON.stringify(custom)); period = 'custom'; store.set('period', period); load();
  });
}

/* ---------- CSV: the same numbers as on the screen ---------- */
function csv(V, title) {
  const m = c => (c / 100).toFixed(2), rows = [], T = V.total;
  const q = v => typeof v === 'number' ? String(v) : (v => '"' + (/^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? "'" : '') + v.replace(/"/g, '""') + '"')(String(v));
  const line = t => [m(t.sales), t.orders, t.guests, m(avg(t)), m(t.tips), m(t.tax), m(t.charges), m(t.discounts), m(t.refunds), t.refN, t.voids], heads = ['Sales', 'Orders', 'Guests', 'Average check', 'Tips', 'Tax', 'Service charges', 'Discounts', 'Refunds', 'Number of refunds', 'Voids'];
  rows.push([title], ['Days', V.r.from, V.r.to], ['Daily totals from the counter PC, in US dollars. Sales are ' + SALES + '.'], []);
  rows.push(['Restaurant', ...heads, 'Sales in the days compared', 'Sales in the days before']);
  const cmp = c => c.mode === 'none' || !c.prev.n ? ['', ''] : c.mode === 'started' ? ['', m(c.prev.sales)] : [m(c.cur.sales), m(c.prev.sales)];
  for (const x of V.list) rows.push([x.name, ...line(x.t), ...cmp(x.c)]);
  if (V.list.length > 1) rows.push(['All restaurants', ...line(T), ...cmp(V.c)]);
  rows.push([], ['Day', 'Restaurant', ...heads]);
  for (const x of V.list) for (const d of [...x.days].filter(d => d.day >= x.r.from && d.day <= x.r.to).sort((a, b) => a.day < b.day ? -1 : 1)) rows.push([d.day, x.name, ...line(sumDays([d], d.day, d.day))]);
  rows.push([], ['Hour', 'Sales']); for (const s of V.hrs) rows.push([s.full, m(s.v)]);
  rows.push([], ['Kind of order', 'Orders', 'Order value']); for (const [k, n] of TYPES) rows.push([n, T.types[k].n, m(T.types[k].sales)]);
  rows.push([], ['Paid with', 'Amount']); for (const x of ranked(T.pay)) rows.push([x.name, m(x.net)]);
  rows.push([], ['Most sold items', 'Sold', 'Sales']); for (const x of mostSold(T.top)) rows.push([x.name, x.qty, m(x.net)]);
  rows.push([], ['Category', 'Sold', 'Sales']); for (const x of ranked(T.cats)) rows.push([x.name, x.qty, m(x.net)]);
  return '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
}
function saveCsv() {
  const V = open.V, who = pick === 'all' ? 'All restaurants' : V.list[0].name, a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv(V, who)], { type: 'text/csv' }));
  a.download = (who.replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'Restaurant') + ' ' + V.r.from + (V.r.to === V.r.from ? '' : ' to ' + V.r.to) + '.csv';
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

window.RestOffice = { range, todayIn, bizDay, sumDays, compare, avg, csv, clock, columns, load };   // for the tests
let rz = 0; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(draw, 120); });
const later = () => { if (!document.hidden && DATA && Date.now() - loadedAt > 5 * 60e3 && !(document.activeElement && /^d[FT]$/.test(document.activeElement.id))) load(); };
setInterval(later, 60e3); document.addEventListener('visibilitychange', later);
load('first');
})();
