/* Back Office screens (trivedipos.com/office). Server: cloud/src/office.js (/api/bo/*). Money comes from the server in whole cents. */
(() => {
'use strict';
const $ = s => document.querySelector(s), main = $('#main');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = c => (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const dt = s => new Date(s + 'T12:00:00'), add = (s, n) => { const d = dt(s); d.setDate(d.getDate() + n); return iso(d); };
const nice = s => dt(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const today = () => iso(new Date()), weekStart = s => add(s, -((dt(s).getDay() + 6) % 7));   // weeks run Monday to Sunday
let ME = null, place = Number(localStorage.getItem('bo.place') || 0), range = localStorage.getItem('bo.range') || 'week', by = localStorage.getItem('bo.by') || 'day', from = '', to = '', BK = null, sub = localStorage.getItem('bo.sub') || 'book', depWhich = localStorage.getItem('bo.depwhich') || 'hotel';
// Three SEPARATE views for each hotel, never merged (owner, Dec 15 2026): the hotel cash book, the grocery drawer, and bank deposits (hotel safe + grocery safe, each on its own).
const SUBS = { book: vBook, grocery: vGrocery, deposit: vDeposits };
// A place that reads a Store POS store (owner, Dec 26 2026) has the cash book only: no grocery drawer, no grocery safe.
const isStore = () => ((ME.places.find(p => p.id === place) || {}).kind === 'store'), view = () => (isStore() ? vBook : SUBS[sub] || vBook);
const subBar = cur => '<div class="seg" id="sub" style="margin-bottom:12px"><button data-s="book" class="' + (cur === 'book' ? 'on' : '') + '">🏨 Hotel Cash Book</button><button data-s="grocery" class="' + (cur === 'grocery' ? 'on' : '') + '">🛒 Grocery Drawer</button><button data-s="deposit" class="' + (cur === 'deposit' ? 'on' : '') + '">🏦 Bank Deposits</button></div>';
function wireSub() { const s = $('#sub'); if (!s) return; s.querySelectorAll('button').forEach(b => { b.onclick = () => { sub = b.dataset.s; localStorage.setItem('bo.sub', sub); (SUBS[sub] || vBook)(); }; }); }

function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = 'on' + (bad ? ' bad' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = ''; }, bad ? 5000 : 2200); }
async function api(method, path, body) {
  const r = await fetch('/api/bo/' + path, { method, credentials: 'same-origin', headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { location.href = '/signin?next=' + encodeURIComponent('/office/'); throw new Error('Please sign in.'); }
  let d = {}; try { d = await r.json(); } catch (e) { /* none */ } if (!r.ok) throw new Error(d.error || 'Error ' + r.status); return d;
}
async function run(btn, fn) { if (btn) btn.disabled = true; try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (btn) btn.disabled = false; } }
function setRange(r) {
  range = r; localStorage.setItem('bo.range', r); const t = today();
  if (r === 'week') { from = weekStart(t); to = add(from, 6); } else if (r === 'last') { from = add(weekStart(t), -7); to = add(from, 6); }
  else if (r === 'month') { from = t.slice(0, 8) + '01'; const d = dt(from); d.setMonth(d.getMonth() + 1); d.setDate(0); to = iso(d); }
  else if (!from) { from = weekStart(t); to = add(from, 6); }
}

async function boot() {
  ME = await api('GET', 'me'); $('#who').textContent = ME.me.name;
  const act = ME.places.filter(p => p.active); if (!act.some(p => p.id === place)) place = (act[0] || {}).id || 0;
  setRange(range); route();
  if (act.length) AskKit.mount({ api, title: 'Ask Back Office', examples: ['Cash in this month, by hotel', 'What is left?', 'Compare payouts this month and last month', 'Add a cash payout: 120 dollars to the plumber, today'],
    extra: () => ({ today: today() }), saved: () => route() });
}
function tabs() {
  const setup = location.hash === '#/setup';
  $('#tabs').innerHTML = ME.places.filter(p => p.active).map(p => '<a href="#/" data-p="' + p.id + '" class="' + (!setup && p.id === place ? 'on' : '') + '">' + esc(p.name) + '</a>').join('') + (ME.me.admin ? '<a href="#/setup" class="' + (setup ? 'on' : '') + '">Setup</a>' : '');
  $('#tabs').querySelectorAll('a[data-p]').forEach(a => { a.onclick = () => { place = Number(a.dataset.p); localStorage.setItem('bo.place', place); if (location.hash !== '#/setup') route(); }; });
}
function route() { tabs(); (location.hash === '#/setup' && ME.me.admin ? vSetup() : view()()).catch(e => { main.innerHTML = '<div class="card err">' + esc(e.message) + '</div>'; }); }
window.addEventListener('hashchange', route);

/* ---------- the cash book ---------- */
const KIND = () => Object.fromEntries(ME.kinds);
function groups() {   // rows to show: one per day, or one per week (Monday to Sunday)
  if (by === 'day') return BK.days.map(d => ({ label: nice(d.day), ...d }));
  const out = [];
  for (const d of BK.days) { const w = weekStart(d.day); let g = out[out.length - 1]; if (!g || g.w !== w) { g = { w, first: d.day, cash: 0, check: 0, card: 0, other: 0, people: 0, expense: 0, bank: 0, empcheck: 0, empdep: 0, sales: 0, count: 0, regout: 0 }; out.push(g); } for (const k of ['cash', 'check', 'card', 'other', 'people', 'expense', 'bank', 'empcheck', 'empdep', 'sales', 'count', 'regout']) g[k] += d[k] || 0; g.left = d.left; g.last = d.day; }
  return out.map(g => ({ ...g, label: nice(g.first) + ' to ' + nice(g.last) }));
}
// Day drop-down (owner, Dec 16 2026): click a day to see who took in how much (from Hotel Desk) and the money out typed for that day.
const OPEN = new Set();
function bookDetail(r) {
  const K = KIND(), w = r.who || [], outs = BK.entries.filter(e => e.day === r.day && !e.void), m = v => v ? usd(v) : '–';
  return '<tr class="drop"><td colspan="' + (BK.place.kind === 'store' ? 11 : 9) + '"><div class="dropin">' +
    (w.length ? '<table class="sub"><thead><tr><th>Taken in by</th><th class="n">Cash</th><th class="n">Checks</th><th class="n">Cards</th><th class="n">Total</th></tr></thead><tbody>' + w.map(x => '<tr><td>' + esc(x.name) + '</td><td class="n in">' + m(x.cash) + '</td><td class="n">' + m(x.check) + '</td><td class="n">' + m(x.card) + '</td><td class="n"><b>' + usd(x.cash + x.check + x.card) + '</b></td></tr>').join('') + '</tbody></table>' : BK.place.kind === 'store' ? '' : '<div class="mut">No money taken in at Hotel Desk this day.</div>') +
    (outs.length ? '<table class="sub"><thead><tr><th>Money out</th><th>Who / for</th><th>Typed by</th><th class="n">Amount</th></tr></thead><tbody>' + outs.map(e => '<tr><td>' + esc(K[e.kind]) + '</td><td>' + esc(e.payee || e.cat || '') + (e.note ? ' <span class="mut">· ' + esc(e.note) + '</span>' : '') + '</td><td class="mut">' + esc(e.by || '') + '</td><td class="n out">' + usd(e.amount) + '</td></tr>').join('') + '</tbody></table>' : '') +
    '</div></td></tr>';
}
function wireDrops(redraw) { main.querySelectorAll('[data-open]').forEach(t => { t.onclick = () => { const k = t.dataset.open; if (OPEN.has(k)) { OPEN.delete(k); t.classList.remove('open'); } else { OPEN.add(k); t.classList.add('open'); } redraw(); }; }); }
function bookTable(print) {
  const T = BK.totals, rows = groups(), c = (v, cls) => '<td class="n ' + (v ? cls : 'mut') + '">' + (v ? usd(v) : '–') + '</td>';
  if (BK.place.kind === 'store') {   // a Store POS store: sales first, and the cash paid out at the register comes off by itself
    return '<table class="st"><thead><tr class="grp"><th></th><th class="n" colspan="4">From Store POS</th><th class="n">At the register</th><th class="n emp">Typed here</th><th class="n" colspan="3">Money out (typed here)</th><th class="n"></th></tr><tr><th>' + (by === 'day' ? 'Day' : 'Week') + '</th><th class="n">Sales</th><th class="n">Cash</th><th class="n">Cards</th><th class="n">Other</th><th class="n">Paid out</th><th class="n emp">Employee checks</th><th class="n">Paid to people</th><th class="n">Expenses</th><th class="n">To the bank</th><th class="n">Cash on hand</th></tr></thead><tbody>' +
      '<tr><td colspan="10"><b>Cash at the start</b></td><td class="n left">' + usd(BK.opening) + '</td></tr>' +
      rows.map(r => { const can = by === 'day' && !print && BK.entries.some(e => e.day === r.day && !e.void), open = can && OPEN.has('b' + r.day);
        return '<tr' + (can ? ' class="dayrow" data-open="b' + r.day + '"' : '') + '><td>' + (can ? '<span class="tri">' + (open ? '▾' : '▸') + '</span> ' : '') + esc(r.label) + '</td>' + c(r.sales, '') + '<td class="n ' + (r.cash ? 'in' : 'mut') + '">' + (r.cash ? usd(r.cash) + (r.rough ? '*' : '') : '–') + '</td>' + c(r.card, '') + c(r.check + r.other, '') + c(r.regout, 'out') + c(r.empcheck, 'emp') + c(r.people, 'out') + c(r.expense, 'out') + c(r.bank, 'out') + '<td class="n left">' + usd(r.left) + '</td></tr>' + (open ? bookDetail(r) : ''); }).join('') +
      '</tbody><tfoot><tr><td>Total</td><td class="n">' + usd(T.sales) + '</td><td class="n">' + usd(T.cash) + '</td><td class="n">' + usd(T.card) + '</td><td class="n">' + usd(T.check + T.other) + '</td><td class="n">' + usd(T.regout) + '</td><td class="n emp">' + usd(T.empcheck) + '</td><td class="n">' + usd(T.people) + '</td><td class="n">' + usd(T.expense) + '</td><td class="n">' + usd(T.bank) + '</td><td class="n">' + usd(BK.closing) + '</td></tr></tfoot></table>';
  }
  return '<table><thead><tr class="grp"><th></th><th class="n" colspan="3">Money in (from Hotel Desk)</th><th class="n emp">Typed here</th><th class="n" colspan="3">Money out (typed here)</th><th class="n"></th></tr><tr><th>' + (by === 'day' ? 'Day' : 'Week') + '</th><th class="n">Cash</th><th class="n">Checks</th><th class="n">Cards</th><th class="n emp">Employee checks</th><th class="n">Paid to people</th><th class="n">Expenses</th><th class="n">To the bank</th><th class="n">Cash on hand</th></tr></thead><tbody>' +
    '<tr><td colspan="8"><b>Cash at the start</b></td><td class="n left">' + usd(BK.opening) + '</td></tr>' +
    rows.map(r => { const can = by === 'day' && !print && ((r.who || []).length || BK.entries.some(e => e.day === r.day && !e.void)), open = can && OPEN.has('b' + r.day);
      return '<tr' + (can ? ' class="dayrow" data-open="b' + r.day + '"' : '') + '><td>' + (can ? '<span class="tri">' + (open ? '▾' : '▸') + '</span> ' : '') + esc(r.label) + '</td>' + c(r.cash, 'in') + c(r.check, '') + c(r.card, '') + c(r.empcheck, 'emp') + c(r.people, 'out') + c(r.expense, 'out') + c(r.bank, 'out') + '<td class="n left">' + usd(r.left) + '</td></tr>' + (open ? bookDetail(r) : ''); }).join('') +
    '</tbody><tfoot><tr><td>Total</td><td class="n">' + usd(T.cash) + '</td><td class="n">' + usd(T.check) + '</td><td class="n">' + usd(T.card) + '</td><td class="n emp">' + usd(T.empcheck) + '</td><td class="n">' + usd(T.people) + '</td><td class="n">' + usd(T.expense) + '</td><td class="n">' + usd(T.bank) + '</td><td class="n">' + usd(BK.closing) + '</td></tr></tfoot></table>';
}
async function vBook() {
  if (!place) { main.innerHTML = '<div class="card"><h1>Back Office</h1><p>' + (ME.me.admin ? 'Nothing is set up yet. Open <a href="#/setup">Setup</a> to add a hotel or a store.' : 'Nothing is set up for you yet.') + '</p></div>'; return; }
  BK = await api('GET', 'book?place=' + place + '&from=' + from + '&to=' + to); const T = BK.totals, K = KIND(), out = T.people + T.expense + T.bank, ST = BK.place.kind === 'store', SRC = ST ? 'Store POS' : 'Hotel Desk';
  const seen = !ST ? '' : !BK.place.linked ? ' · not linked to a store' : BK.storeSeen ? ' · the store PC last sent numbers ' + new Date(BK.storeSeen).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ' · the store PC has not sent numbers yet';
  const tile = (cls, c, n, s) => '<div class="tile ' + cls + '"><div class="c">' + c + '</div><div class="n">' + n + '</div><div class="s">' + s + '</div></div>';
  const cards = Object.entries(BK.codes).filter(([k, v]) => v && !/cash|check/i.test(k)).map(([k, v]) => esc(k) + ' ' + usd(v)).join(' · ');
  main.innerHTML = (ST ? '' : subBar('book')) + '<div class="row" style="justify-content:space-between;margin-bottom:12px"><div><h1>' + esc(BK.place.name) + '</h1><div class="mut">' + nice(BK.from) + ' to ' + nice(BK.to) + (ST ? seen : BK.place.linked ? ' · Hotel Desk is on business day ' + esc(BK.hotelDay || '?') : ' · not linked to Hotel Desk') + '</div></div>' +
    '<div class="row"><div class="seg" id="rg">' + [['week', 'This week'], ['last', 'Last week'], ['month', 'This month'], ['pick', 'Pick dates']].map(([k, n]) => '<button data-r="' + k + '" class="' + (k === range ? 'on' : '') + '">' + n + '</button>').join('') + '</div>' +
    '<div class="seg" id="by"><button data-b="day" class="' + (by === 'day' ? 'on' : '') + '">By day</button><button data-b="week" class="' + (by === 'week' ? 'on' : '') + '">By week</button></div></div></div>' +
    (range === 'pick' ? '<div class="card"><div class="row"><label class="f s">From<input type="date" id="dF" value="' + from + '"></label><label class="f s">To<input type="date" id="dT" value="' + to + '"></label><button id="dGo" class="ghost">Show</button></div></div>' : '') +
    (BK.hotelError ? '<div class="card err">' + (ST ? esc(BK.hotelError) : 'Hotel Desk numbers could not be read just now (' + esc(BK.hotelError) + '). The money-in columns may be missing.') + '</div>' : '') +
    '<div class="tiles six">' + (ST ? tile('', 'Sales', usd(T.sales), T.count + (T.count === 1 ? ' sale' : ' sales') + ' · tax in, refunds off') : '') + tile('in', 'Cash in', usd(T.cash), ST ? 'kept in the drawer · change and cash refunds off' : 'from Hotel Desk') + tile('', 'Cards in', usd(T.card), cards || 'from ' + SRC) + (ST ? '' : tile('', 'Checks in', usd(T.check), 'not counted as cash')) + tile('emp', 'Employee checks', usd(T.empcheck), 'cashed · cash went down by this' + (T.empdep ? '<br>to the bank (as checks) ' + usd(T.empdep) : '') + '<br><b>still holding ' + usd(BK.empHeld || 0) + '</b>') +
    tile('out', 'Money out', usd(out + (T.regout || 0)), (ST ? 'paid out at the register ' + usd(T.regout) + ' · ' : '') + 'people ' + usd(T.people) + ' · expenses ' + usd(T.expense) + ' · bank ' + usd(T.bank)) + tile('left', 'Cash that should be on hand', usd(BK.closing), 'started with ' + usd(BK.opening)) + '</div>' +
    '<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">Cash book</h2><div><button class="ghost sm" id="pr">Print</button> <button class="ghost sm" id="csv">Excel (CSV)</button></div></div><div class="tbl" id="bt">' + bookTable() + '</div><div class="mut" style="margin-top:6px;font-size:13px">' + (ST ? 'Paid out at the register is the Cash Payout typed on the register; do not type it here again.' + (BK.days.some(d => d.rough) ? ' * Cash before change was taken off: the store PC had an older Store POS that day.' : '') : 'Click a day to see who took in how much.') + '</div></div>' +
    '<div class="two"><div class="card"><h2>Add money out</h2><div class="row"><label class="f w">What<select id="eK">' + ME.kinds.map(([k, n]) => '<option value="' + k + '">' + n + '</option>').join('') + '</select></label><label class="f s">Date<input type="date" id="eD" value="' + (today() >= BK.from && today() <= BK.to ? today() : BK.to) + '"></label></div>' +
    '<div class="row" style="margin-top:8px"><label class="f" id="ePB">Paid to<input id="eP" list="pl" autocomplete="off"><datalist id="pl">' + BK.payees.map(p => '<option value="' + esc(p) + '">').join('') + '</datalist></label><label class="f" id="eCB" hidden>For<select id="eC">' + ME.cats.map(c => '<option>' + c + '</option>').join('') + '</select></label><label class="f s">Amount $<input id="eA" inputmode="decimal" placeholder="0.00"></label></div>' +
    '<div class="row" style="margin-top:8px"><label class="f w">Note (optional)<input id="eN"></label><button class="gold" id="eGo">Add</button></div></div>' +
    '<div class="card"><h2>Money out in these dates</h2><div class="tbl"><table><thead><tr><th>Day</th><th>What</th><th>Who / for</th><th class="n">Amount</th><th>By</th><th></th></tr></thead><tbody>' +
    (BK.entries.map(e => '<tr class="' + (e.void ? 'void' : '') + '"><td>' + nice(e.day) + '</td><td><span class="kind ' + e.kind + '">' + esc(K[e.kind].replace('Cash ', '').replace('Other cash ', '')) + '</span></td><td>' + esc(e.payee || e.cat || '') + (e.note ? ' <span class="mut">· ' + esc(e.note) + '</span>' : '') + (e.void ? ' <span class="mut">(removed by ' + esc(e.voidBy) + ': ' + esc(e.voidWhy) + ')</span>' : '') + '</td><td class="n">' + usd(e.amount) + '</td><td class="mut">' + esc(e.by) + '</td><td>' + (!e.void && (ME.me.admin || e.mine) ? '<button class="bad sm" data-v="' + e.id + '">Remove</button>' : '') + '</td></tr>').join('') || '<tr><td colspan="6" class="mut">Nothing typed in for these dates.</td></tr>') + '</tbody></table></div></div></div>';
  $('#rg').querySelectorAll('button').forEach(b => { b.onclick = () => { setRange(b.dataset.r); vBook(); }; });
  $('#by').querySelectorAll('button').forEach(b => { b.onclick = () => { by = b.dataset.b; localStorage.setItem('bo.by', by); vBook(); }; });
  if ($('#dGo')) $('#dGo').onclick = () => { if ($('#dF').value && $('#dT').value) { from = $('#dF').value; to = $('#dT').value; vBook(); } };
  const kindUi = () => { const k = $('#eK').value; $('#ePB').hidden = k === 'bank' || k === 'empdep'; $('#eCB').hidden = k !== 'expense'; $('#ePB').firstChild.textContent = k === 'people' ? 'Paid to' : k === 'empcheck' ? 'Employee' : 'Paid to (optional)'; }; $('#eK').onchange = kindUi; kindUi();
  $('#eGo').onclick = e => run(e.target, async () => { await api('POST', 'entry', { place, day: $('#eD').value, kind: $('#eK').value, payee: ['bank', 'empdep'].includes($('#eK').value) ? '' : $('#eP').value, cat: $('#eC').value, amount: $('#eA').value, note: $('#eN').value }); toast('Added'); await vBook(); });
  main.querySelectorAll('[data-v]').forEach(b => { b.onclick = () => { const why = prompt('Why is this removed?'); if (why) run(b, async () => { await api('POST', 'entry/void', { id: Number(b.dataset.v), reason: why }); toast('Removed'); await vBook(); }); }; });
  const title = BK.place.name + ' cash book ' + BK.from + ' to ' + BK.to;
  $('#pr').onclick = () => { $('#print').innerHTML = '<h2>' + esc(BK.place.name) + ' · Cash book</h2><p>' + nice(BK.from) + ' to ' + nice(BK.to) + ' · Cash that should be on hand: <b>' + usd(BK.closing) + '</b></p>' + bookTable(true) + '<h3>Money out</h3><table><tr><th>Day</th><th>What</th><th>Who / for</th><th>Note</th><th>Amount</th></tr>' + BK.entries.filter(e => !e.void).map(e => '<tr><td>' + nice(e.day) + '</td><td>' + esc(K[e.kind]) + '</td><td>' + esc(e.payee || e.cat || '') + '</td><td>' + esc(e.note || '') + '</td><td style="text-align:right">' + usd(e.amount) + '</td></tr>').join('') + '</table>'; setTimeout(() => window.print(), 80); };
  $('#csv').onclick = () => { const q = v => '"' + String(v).replace(/"/g, '""') + '"', m = c => (c / 100).toFixed(2), rows = ST ? [[by === 'day' ? 'Day' : 'Week', 'Sales', 'Number of sales', 'Cash in', 'Cards in', 'Other in', 'Paid out at the register', 'Employee checks cashed', 'Employee checks to the bank', 'Paid to people', 'Expenses', 'To the bank', 'Cash on hand']].concat(groups().map(r => [by === 'day' ? r.day : r.first + ' to ' + r.last, m(r.sales), r.count, m(r.cash), m(r.card), m(r.check + r.other), m(r.regout), m(r.empcheck), m(r.empdep), m(r.people), m(r.expense), m(r.bank), m(r.left)]))
      : [[by === 'day' ? 'Day' : 'Week', 'Cash in', 'Checks in', 'Cards in', 'Employee checks cashed', 'Employee checks to the bank', 'Paid to people', 'Expenses', 'To the bank', 'Cash on hand']].concat(groups().map(r => [by === 'day' ? r.day : r.first + ' to ' + r.last, m(r.cash), m(r.check), m(r.card), m(r.empcheck), m(r.empdep), m(r.people), m(r.expense), m(r.bank), m(r.left)]));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = title.replace(/[^A-Za-z0-9 -]/g, '') + '.csv'; a.click(); };
  const redrawBook = () => { $('#bt').innerHTML = bookTable(); wireDrops(redrawBook); }; wireDrops(redrawBook);
  wireSub();
}

/* ---------- 🛒 grocery cash drawer: its OWN view, separate from the hotel cash book above (owner, Dec 15 2026) ---------- */
function grocRows(days, entries) {
  if (!days.length) return '<tr><td colspan="4" class="mut">No grocery cash logged in these dates.</td></tr>';
  const tm = ms => { try { return new Date(ms).toLocaleString('en-US', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
  return days.map(d => { const list = entries.filter(e => e.day === d.day), open = OPEN.has('g' + d.day);
    return '<tr class="dayrow" data-open="g' + d.day + '"><td><span class="tri">' + (open ? '▾' : '▸') + '</span> ' + nice(d.day) + '</td><td class="mut">' + esc((d.who || []).join(', ')) + '</td><td class="n">' + d.count + '</td><td class="n gro">' + usd(d.cents) + '</td></tr>' +
      (open ? '<tr class="drop"><td colspan="4"><div class="dropin"><table class="sub"><thead><tr><th>Dropped by</th><th>When</th><th>Note</th><th class="n">Cash</th></tr></thead><tbody>' + list.map(e => '<tr><td>' + esc(e.who || e.by || '') + '</td><td class="mut">' + esc(tm(e.at)) + (e.typed ? ' <span style="color:#b45309">· entered later (' + esc(tm(e.typed)) + ')</span>' : '') + '</td><td class="mut">' + esc(e.note || '') + '</td><td class="n gro"><b>' + usd(e.cents) + '</b></td></tr>').join('') + '</tbody></table></div></td></tr>' : ''); }).join('');
}
async function vGrocery() {
  if (!place) { main.innerHTML = subBar('grocery') + '<div class="card"><h1>Grocery Cash Drawer</h1><p>' + (ME.me.admin ? 'Nothing is set up yet. Open <a href="#/setup">Setup</a> to add a hotel or a store.' : 'Nothing is set up for you yet.') + '</p></div>'; wireSub(); return; }
  const G = await api('GET', 'grocery?place=' + place + '&from=' + from + '&to=' + to);
  const days = (G.days || []).slice().sort((a, b) => a.day < b.day ? 1 : -1), total = G.total || 0, count = G.count || 0, nd = (G.days || []).length;
  const tile = (cls, c, n, s) => '<div class="tile ' + cls + '"><div class="c">' + c + '</div><div class="n">' + n + '</div><div class="s">' + s + '</div></div>';
  main.innerHTML = subBar('grocery') + '<div class="row" style="justify-content:space-between;margin-bottom:12px"><div><h1>🛒 ' + esc(G.place.name) + ' — Grocery Drawer</h1><div class="mut">' + nice(G.from) + ' to ' + nice(G.to) + ' · its own drawer, separate from the hotel cash</div></div>' +
    '<div class="seg" id="rg">' + [['week', 'This week'], ['last', 'Last week'], ['month', 'This month'], ['pick', 'Pick dates']].map(([k, n]) => '<button data-r="' + k + '" class="' + (k === range ? 'on' : '') + '">' + n + '</button>').join('') + '</div></div>' +
    (range === 'pick' ? '<div class="card"><div class="row"><label class="f s">From<input type="date" id="dF" value="' + from + '"></label><label class="f s">To<input type="date" id="dT" value="' + to + '"></label><button id="dGo" class="ghost">Show</button></div></div>' : '') +
    (G.hotelError ? '<div class="card err">Hotel Desk grocery numbers could not be read just now (' + esc(G.hotelError) + ').</div>' : '') +
    '<div class="note gro">The grocery drawer is tracked on its own. It is <b>never added into the hotel\'s cash on hand</b> — that stays on the 🏨 Hotel Cash Book tab. The two are kept separate.</div>' +
    '<div class="tiles"><div class="tile grobig"><div class="c">🛒 Grocery cash collected</div><div class="n">' + usd(total) + '</div><div class="s">' + nice(G.from) + ' to ' + nice(G.to) + '</div></div>' + tile('', 'Days logged', String(nd), 'days with cash') + tile('', 'Shifts logged', String(count), 'entries') + tile('', 'Average / day', nd ? usd(Math.round(total / nd)) : '–', 'per logged day') + '</div>' +
    '<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">Grocery cash by day</h2><button class="ghost sm" id="csv">Excel (CSV)</button></div><div class="tbl"><table><thead><tr><th>Day</th><th>Who logged it</th><th class="n">Shifts</th><th class="n">Grocery cash collected</th></tr></thead>' +
    '<tbody id="gt">' + grocRows(days, G.entries || []) + '</tbody></table></div><div class="mut" style="margin-top:6px;font-size:13px">Click a day to see who dropped how much.</div></div>';
  const redrawG = () => { $('#gt').innerHTML = grocRows(days, G.entries || []); wireDrops(redrawG); }; wireDrops(redrawG);
  $('#rg').querySelectorAll('button').forEach(b => { b.onclick = () => { setRange(b.dataset.r); vGrocery(); }; });
  if ($('#dGo')) $('#dGo').onclick = () => { if ($('#dF').value && $('#dT').value) { from = $('#dF').value; to = $('#dT').value; vGrocery(); } };
  $('#csv').onclick = () => { const q = v => '"' + String(v).replace(/"/g, '""') + '"', m = c => (c / 100).toFixed(2), out = [['Day', 'Who logged it', 'Shifts', 'Grocery cash collected']].concat(days.map(d => [d.day, (d.who || []).join(' / '), d.count, m(d.cents)]));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + out.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = (G.place.name + ' grocery ' + G.from + ' to ' + G.to).replace(/[^A-Za-z0-9 -]/g, '') + '.csv'; a.click(); };
  wireSub();
}

/* ---------- 🏦 bank deposits: the hotel safe and the grocery safe, each on its own (owner, Dec 15 2026) ---------- */
function depWeeks(days, opening) {   // group days into Monday-Sunday weeks, carrying the safe forward
  const out = [];
  for (const d of days) { const w = weekStart(d.day); let g = out[out.length - 1]; if (!g || g.w !== w) { g = { w, first: d.day, start: out.length ? out[out.length - 1].left : opening, in: 0, out: 0, deposited: 0 }; out.push(g); } g.in += d.in; g.out += d.out; g.deposited += d.deposited; g.left = d.left; g.last = d.day; }
  return out;
}
async function vDeposits() {
  if (!place) { main.innerHTML = subBar('deposit') + '<div class="card"><h1>Bank Deposits</h1><p>' + (ME.me.admin ? 'Nothing is set up yet. Open <a href="#/setup">Setup</a> to add a hotel or a store.' : 'Nothing is set up for you yet.') + '</p></div>'; wireSub(); return; }
  const grocery = depWhich === 'grocery';
  let D;
  if (grocery) { D = await api('GET', 'gsafe?place=' + place + '&from=' + from + '&to=' + to); }
  else { const bk = await api('GET', 'book?place=' + place + '&from=' + from + '&to=' + to); D = { place: bk.place, from: bk.from, to: bk.to, opening: bk.opening, safeNow: bk.closing, hotelError: bk.hotelError, days: bk.days.map(d => ({ day: d.day, in: d.cash, out: d.people + d.expense + (d.empcheck || 0), deposited: d.bank, left: d.left })), deposits: (bk.entries || []).filter(e => e.kind === 'bank' || e.kind === 'empdep').map(e => ({ id: e.id, day: e.day, amount: e.amount, ref: (e.kind === 'empdep' ? '🧾 Employee checks (deposited as checks, not cash)' + (e.note ? ' · ' : '') : '') + (e.note || ''), by: e.by, void: e.void, mine: e.mine })) }; }
  const tin = D.days.reduce((s, x) => s + x.in, 0), tout = D.days.reduce((s, x) => s + x.out, 0), tdep = D.days.reduce((s, x) => s + x.deposited, 0);
  const tile = (cls, c, n, s) => '<div class="tile ' + cls + '"><div class="c">' + c + '</div><div class="n">' + n + '</div><div class="s">' + s + '</div></div>';
  const weeks = depWeeks(D.days, D.opening), nd = D.deposits.filter(e => !e.void).length;
  main.innerHTML = subBar('deposit') + '<div class="row" style="justify-content:space-between;margin-bottom:6px"><div><h1>🏦 ' + esc(D.place.name) + ' — Bank Deposits ' + (grocery ? '(Grocery safe)' : '(Hotel safe)') + '</h1><div class="mut">' + nice(D.from) + ' to ' + nice(D.to) + ' · the safe carries over week to week</div></div>' +
    '<div class="seg" id="rg">' + [['week', 'This week'], ['last', 'Last week'], ['month', 'This month'], ['pick', 'Pick dates']].map(([k, n]) => '<button data-r="' + k + '" class="' + (k === range ? 'on' : '') + '">' + n + '</button>').join('') + '</div></div>' +
    '<div class="seg" id="dw" style="margin-bottom:12px"><button data-w="hotel" class="' + (grocery ? '' : 'on') + '">🏨 Hotel safe</button><button data-w="grocery" class="' + (grocery ? 'on' : '') + '">🛒 Grocery safe</button></div>' +
    (range === 'pick' ? '<div class="card"><div class="row"><label class="f s">From<input type="date" id="dF" value="' + from + '"></label><label class="f s">To<input type="date" id="dT" value="' + to + '"></label><button id="dGo" class="ghost">Show</button></div></div>' : '') +
    (D.hotelError ? '<div class="card err">Hotel Desk numbers could not be read just now (' + esc(D.hotelError) + ').</div>' : '') +
    '<div class="note bank">Whatever you do <b>not</b> take to the bank stays in the ' + (grocery ? 'grocery ' : '') + 'safe and <b>carries over</b> to next week — so the safe number is always the cash you actually have on hand.' + (grocery ? ' This grocery safe is kept separate from the hotel safe.' : '') + '</div>' +
    '<div class="tiles">' + tile('safe', '💰 Cash in the ' + (grocery ? 'grocery ' : '') + 'safe now', usd(D.safeNow), 'left after the last deposit') + tile('in', 'Cash in (this period)', usd(tin), grocery ? 'collected at the counter' : 'from Hotel Desk') + (grocery ? '' : tile('out', 'Paid out', usd(tout), 'people · expenses')) + tile('bank', 'Taken to the bank', usd(tdep), nd + (nd === 1 ? ' deposit' : ' deposits')) + '</div>' +
    '<div class="card"><h2>Record a bank deposit</h2><div class="row"><label class="f s">Amount taken to bank<input id="xA" inputmode="decimal" placeholder="0.00"></label><label class="f s">Date<input type="date" id="xD" value="' + (today() >= D.from && today() <= D.to ? today() : D.to) + '"></label><label class="f">Deposit slip / reference (optional)<input id="xR" maxlength="60"></label><button class="gold" id="xGo">Record deposit</button></div><p class="mut" style="margin:8px 0 0">Enter what you actually took to the bank. If it is less than what is in the safe, the rest stays in the safe for next week.</p></div>' +
    '<div class="card"><h2>By week — in, deposited, and what stayed in the safe</h2><div class="tbl"><table><thead><tr><th>Week</th><th class="n">Safe at start</th><th class="n">+ Cash in</th>' + (grocery ? '' : '<th class="n">− Paid out</th>') + '<th class="n">− Deposited</th><th class="n">= Left in safe</th></tr></thead><tbody>' +
    (weeks.length ? weeks.map(w => '<tr><td>' + nice(w.first) + ' to ' + nice(w.last) + '</td><td class="n">' + usd(w.start) + '</td><td class="n in">' + usd(w.in) + '</td>' + (grocery ? '' : '<td class="n ' + (w.out ? 'out' : '') + '">' + usd(w.out) + '</td>') + '<td class="n bank">' + usd(w.deposited) + '</td><td class="n safe">' + usd(w.left) + '</td></tr>').join('') : '<tr><td colspan="' + (grocery ? 5 : 6) + '" class="mut">Nothing in these dates.</td></tr>') +
    '</tbody></table></div></div>' +
    '<div class="card"><h2>Deposit history</h2><div class="tbl"><table><thead><tr><th>Day</th><th>Slip / reference</th><th class="n">Amount</th><th>By</th><th></th></tr></thead><tbody>' +
    (D.deposits.length ? D.deposits.map(e => '<tr class="' + (e.void ? 'void' : '') + '"><td>' + nice(e.day) + '</td><td class="mut">' + esc(e.ref || '') + '</td><td class="n bank">' + usd(e.amount) + '</td><td class="mut">' + esc(e.by) + '</td><td>' + (!e.void && (ME.me.admin || e.mine) ? '<button class="bad sm" data-xv="' + e.id + '">Remove</button>' : '') + '</td></tr>').join('') : '<tr><td colspan="5" class="mut">No deposits yet.</td></tr>') +
    '</tbody></table></div></div>';
  $('#dw').querySelectorAll('button').forEach(b => { b.onclick = () => { depWhich = b.dataset.w; localStorage.setItem('bo.depwhich', depWhich); vDeposits(); }; });
  $('#rg').querySelectorAll('button').forEach(b => { b.onclick = () => { setRange(b.dataset.r); vDeposits(); }; });
  if ($('#dGo')) $('#dGo').onclick = () => { if ($('#dF').value && $('#dT').value) { from = $('#dF').value; to = $('#dT').value; vDeposits(); } };
  $('#xGo').onclick = e => run(e.target, async () => {
    if (grocery) await api('POST', 'gdeposit', { place, day: $('#xD').value, amount: $('#xA').value, ref: $('#xR').value });
    else await api('POST', 'entry', { place, day: $('#xD').value, kind: 'bank', amount: $('#xA').value, note: $('#xR').value });
    toast('Deposit recorded'); await vDeposits();
  });
  main.querySelectorAll('[data-xv]').forEach(b => { b.onclick = () => { const why = prompt('Why is this removed?'); if (why) run(b, async () => { await api('POST', grocery ? 'gdeposit/void' : 'entry/void', { id: Number(b.dataset.xv), reason: why }); toast('Removed'); await vDeposits(); }); }; });
  wireSub();
}

/* ---------- setup (owner) ---------- */
async function vSetup() {
  const [H, M, SP] = await Promise.all([api('GET', 'hotels'), api('GET', 'members'), api('GET', 'stores')]); let edit = 0;
  const reads = p => p.kind === 'store' ? 'Store POS: ' + ((SP.stores.find(x => x.id === p.store) || {}).name || 'a store you are no longer a member of') : (H.hotels.find(h => h.id === p.hotel) || {}).name || (p.hotel ? 'a hotel that is no longer active' : 'not linked');
  main.innerHTML = '<h1>Setup</h1><p class="mut">Only you see this page. Each place reads its cash and card totals from one hotel in Hotel Desk, or from one store in Store POS. Nothing here changes Hotel Desk or Store POS.</p>' +
    '<div class="card"><h2>Places</h2><div class="tbl"><table><thead><tr><th>Name</th><th>Reads from</th><th>Cash count starts</th><th class="n">Starting cash</th><th>Managers</th><th>On</th><th></th></tr></thead><tbody>' +
    (ME.places.map(p => '<tr><td><b>' + esc(p.name) + '</b></td><td>' + esc(reads(p)) + '</td><td>' + esc(p.openDay) + '</td><td class="n">' + usd(p.openCash || 0) + '</td><td>' + (M.members.filter(m => m.place === p.id).map(m => esc(m.email || m.user) + ' <button class="bad sm" data-rm="' + esc(m.user) + '" data-p="' + p.id + '">x</button>').join('<br>') || '<span class="mut">none</span>') + '</td><td>' + (p.active ? 'Yes' : 'No') + '</td><td><button class="ghost sm" data-ed="' + p.id + '">Change</button></td></tr>').join('') || '<tr><td colspan="7" class="mut">No places yet. Add your first hotel or store below.</td></tr>') + '</tbody></table></div></div>' +
    '<div class="two"><div class="card"><h2 id="fT">Add a place</h2><div class="row"><label class="f w">Reads from<select id="fH"><option value="">— not linked —</option><optgroup label="Hotel Desk">' + H.hotels.map(h => '<option value="h:' + esc(h.id) + '">' + esc(h.name) + '</option>').join('') + '</optgroup><optgroup label="Store POS">' + SP.stores.map(x => '<option value="s:' + esc(x.id) + '">' + esc(x.name) + '</option>').join('') + '</optgroup></select></label><label class="f w">Name shown here<input id="fN"></label></div>' +
    '<div class="row" style="margin-top:8px"><label class="f s">Cash count starts<input type="date" id="fD" value="' + today() + '"></label><label class="f s">Cash on hand that day $<input id="fC" inputmode="decimal" placeholder="0.00"></label><label class="f s">On<select id="fOn"><option value="1">Yes</option><option value="0">No</option></select></label><button class="gold" id="fGo">Save</button></div>' +
    '<p class="mut" style="margin-bottom:0">Count the cash in the drawer and safe on the start day and type it here. From then on the Back Office adds the cash from Hotel Desk or Store POS and takes off what you type as paid out. A store shows here only if you are an owner or manager of it, and its PC is linked to a Trivedi account.</p></div>' +
    '<div class="card"><h2>Add a manager</h2><p class="mut">They sign in with their own Trivedi account and see only this place. They can add money out, and remove only what they typed.</p><div class="row"><label class="f">Place<select id="mP">' + ME.places.map(p => '<option value="' + p.id + '">' + esc(p.name) + '</option>').join('') + '</select></label><label class="f w">Their account email<input id="mU" type="email"></label><button class="gold" id="mGo">Add</button></div></div></div>';
  const again = async () => { ME = await api('GET', 'me'); tabs(); await vSetup(); };
  $('#fH').onchange = () => { if (!$('#fN').value) $('#fN').value = $('#fH').selectedOptions[0].value ? $('#fH').selectedOptions[0].textContent : ''; };
  main.querySelectorAll('[data-ed]').forEach(b => { b.onclick = () => { const p = ME.places.find(x => x.id === Number(b.dataset.ed)); edit = p.id; $('#fT').textContent = 'Change ' + p.name; $('#fH').value = p.kind === 'store' ? 's:' + p.store : p.hotel ? 'h:' + p.hotel : ''; $('#fN').value = p.name; $('#fD').value = p.openDay; $('#fC').value = ((p.openCash || 0) / 100).toFixed(2); $('#fOn').value = p.active ? '1' : '0'; $('#fN').focus(); }; });
  $('#fGo').onclick = e => run(e.target, async () => { await api('POST', 'place', { id: edit || undefined, name: $('#fN').value, hotel: $('#fH').value.startsWith('h:') ? $('#fH').value.slice(2) : '', store: $('#fH').value.startsWith('s:') ? $('#fH').value.slice(2) : '', openDay: $('#fD').value, openCash: $('#fC').value, active: $('#fOn').value === '1' }); toast('Saved'); await again(); });
  $('#mGo').onclick = e => run(e.target, async () => { await api('POST', 'member', { place: Number($('#mP').value), user: $('#mU').value }); toast('Added'); await again(); });
  main.querySelectorAll('[data-rm]').forEach(b => { b.onclick = () => { if (confirm('Take ' + b.dataset.rm + ' off this place?')) run(b, async () => { await api('POST', 'member', { place: Number(b.dataset.p), user: b.dataset.rm, remove: true }); await again(); }); }; });
}
boot().catch(e => { main.innerHTML = '<div class="card err">' + esc(e.message) + '</div>'; });
})();
