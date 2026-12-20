// Hotel Desk: Owner view across all your hotels (Dec 20 2026). One screen that puts the hotels side by side: today, yesterday, month to date
// (against the same days last month) and a 30-day occupancy line. Tap a hotel's name to open it.
// Data: GET /overview (cloud/src/hotel-overview.js). It only lists the hotels this login may open, and its numbers come from the same functions
// the Hotel Desk reports use. Housekeeping logins get nothing. Nothing on this screen changes anything.
const OW = { data: null, busy: false, err: '', at: 0 };
const ownCan = () => !!(S && S.me && !isHkRole() && (S.me.master || (S.me.hotels || []).length > 1));
const ownMoney = c => '$' + money(c);
const ownDelta = (v, pts) => v == null ? '' : `<small class="own-d ${v > 0 ? 'up' : v < 0 ? 'dn' : ''}">${v > 0 ? '▲' : v < 0 ? '▼' : '•'} ${Math.abs(v)}${pts ? ' pts' : '%'}</small>`;
const ownTime = ms => ms ? new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
function ownSpark(o) {
  const v = (o && o.occ) || []; if (v.length < 2) return '<span class="hint">no history yet</span>';
  const w = 150, h = 34, mx = Math.max(100, ...v), x = i => Math.round(i * (w - 4) / (v.length - 1) + 2), y = p => Math.round(h - 3 - (p / mx) * (h - 6)), pts = v.map((p, i) => x(i) + ',' + y(p)).join(' ');
  return `<svg class="own-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Occupancy, last 30 days, now ${v[v.length - 1]} percent"><polyline points="${pts}" fill="none" stroke="#5fb3ff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(v.length - 1)}" cy="${y(v[v.length - 1])}" r="3" fill="#5fb3ff"/></svg><span class="own-sp">${v[v.length - 1]}% now</span>`;
}
// rows: { head: 'Today', sub: fn(hotel) } is a heading; { l: 'Rooms sold', f: fn(hotel) } is a line
function ownRows() {
  const nm = k => h => h.money ? ownMoney(h.yesterday[k]) : '—', mt = (k, d) => h => h.money ? ownMoney(h.mtd[k]) + ownDelta(h.vs[d], false) : '—';
  const H = (head, sub) => ({ head, sub: sub || (() => '') }), L = (l, f) => ({ l, f });
  return [
    H('Today', h => 'Business date ' + dshort(h.bdate)),
    L('Occupancy now', h => `<b>${h.today.occ}%</b> <small>${h.today.sold} of ${h.today.total - h.today.ooo} rooms</small>`),
    L('Arrivals left', h => h.today.arrivalsLeft), L('Departures left', h => h.today.departuresLeft), L('Rooms left to sell', h => h.today.roomsLeft),
    L('Out of order', h => h.today.ooo), L('Dirty rooms (empty)', h => h.today.dirty),
    H('Yesterday', h => h.money ? dshort(h.yesterday.from) : ''),
    L('Rooms sold', h => h.money ? h.yesterday.sold : '—'), L('Occupancy', h => h.money ? h.yesterday.occ + '%' : '—'), L('ADR', nm('adr')), L('RevPAR', nm('revpar')), L('Room revenue', nm('roomRev')), L('Cash taken', nm('cash')),
    H('Month to date', h => h.money ? dshort(h.mtd.from) + ' – ' + dshort(h.mtd.to) + ' · vs same days last month' : ''),
    L('Rooms sold', h => h.money ? h.mtd.sold : '—'), L('Occupancy', h => h.money ? h.mtd.occ + '%' + ownDelta(h.vs.occ, true) : '—'), L('ADR', mt('adr', 'adr')), L('RevPAR', mt('revpar', 'revpar')), L('Room revenue', mt('roomRev', 'roomRev')), L('Cash taken', mt('cash', 'cash')),
    H('Last 30 days'), L('Occupancy', h => h.money ? ownSpark(h.spark) : '—')
  ];
}
const ownHead = h => `<button type="button" class="own-open" data-ow="open" data-id="${esc(h.id)}" title="Open ${esc(h.name)}">${esc(h.name)} <span aria-hidden="true">›</span></button>`;
function ownTable(list) {
  const rows = ownRows();
  return `<div class="own-tab"><table><thead><tr><th></th>${list.map(h => `<th>${ownHead(h)}</th>`).join('')}</tr></thead><tbody>` + rows.map(r => r.head
    ? `<tr class="own-sec"><th>${esc(r.head)}</th>${list.map(h => `<td>${h.error ? '' : '<small>' + r.sub(h) + '</small>'}</td>`).join('')}</tr>`
    : `<tr><th>${esc(r.l)}</th>${list.map(h => `<td>${h.error ? (r.l === 'Occupancy now' ? '<span class="hint">' + esc(h.error) + '</span>' : '') : r.f(h)}</td>`).join('')}</tr>`).join('') + '</tbody></table></div>';
}
function ownCards(list) {
  const rows = ownRows();
  return `<div class="own-cards">${list.map(h => h.error ? `<section class="own-card"><h2>${ownHead(h)}</h2><p class="hint">${esc(h.error)}</p></section>` : `<section class="own-card"><h2>${ownHead(h)}</h2>${rows.map(r => r.head ? `<h3>${esc(r.head)}<small>${r.sub(h)}</small></h3>` : `<div class="own-r"><span>${esc(r.l)}</span><b>${r.f(h)}</b></div>`).join('')}</section>`).join('')}</div>`;
}
function ownBody() {
  if (OW.err && !OW.data) return `<div class="err">${esc(OW.err)}</div><p><button type="button" class="btn" data-ow="reload">Try again</button></p>`;
  if (!OW.data) return '<div class="hint">Loading your hotels…</div>';
  const list = OW.data.hotels;
  return (OW.err ? `<div class="err">${esc(OW.err)}</div>` : '') + (list.length ? ownTable(list) + ownCards(list) : '<div class="hint">No hotels to show.</div>') +
    `<p class="hint own-foot">${OW.data.money ? '' : 'Money numbers are for owners and managers. '}Numbers come from the same figures as your Hotel Desk reports. Cash taken is cash and checks only, by business day. “Rooms left to sell” is empty rooms minus guests still to arrive.</p>`;
}
function ownPaint() { const b = $('#ownOut'); if (b) b.innerHTML = ownBody(); const u = $('#ownAt'); if (u) u.textContent = OW.busy ? 'Updating…' : OW.at ? 'Updated ' + ownTime(OW.at) : ''; }
async function ownLoad(force) {
  if (OW.busy || (!force && OW.data && Date.now() - OW.at < 60000)) return;
  OW.busy = true; ownPaint();
  try { OW.data = await api('/overview'); OW.at = Date.now(); OW.err = ''; } catch (e) { OW.err = e.message || 'Could not load.'; }
  OW.busy = false; ownPaint();
}
// The screen (full Hotel Desk and the simple Phone screens both call this)
function ownScreen() {
  if (!ownCan()) return '<h1 class="pgt-c">Owner view</h1><div class="hint">This is for logins that can open more than one hotel.</div>';
  setTimeout(() => ownLoad(false), 0);
  return `<div class="own"><div class="own-top"><h1 class="pgt-c">All my hotels</h1><span class="hint" id="ownAt"></span><button type="button" class="btn sm" data-ow="reload">Refresh</button></div><div id="ownOut">${ownBody()}</div></div>`;
}
const vOwner = ownScreen;
async function ownOpen(id) {
  try {
    await api(S.me.master ? '/master/open' : '/auth/switch', S.me.master ? { id } : { hotel: id });
    if (typeof hbFresh === 'function') hbFresh(); S = null; MH = null;
    view = { name: 'home', tapeStart: '', q: '', floor: '', rep: '', from: '', to: '', setup: '' }; if (typeof PH !== 'undefined') PH.screen = 'home'; $('#modal').innerHTML = ''; await refresh();
  } catch (e) { toast(e.message, true); }
}
document.addEventListener('click', e => {
  const el = e.target.closest('[data-ow]'); if (!el) return; e.preventDefault();
  if (el.dataset.ow === 'reload') return ownLoad(true);
  if (el.dataset.ow === 'open') return ownOpen(el.dataset.id);
  if (el.dataset.ow === 'go') { if (typeof phOn === 'function' && phOn()) { PH.screen = 'owner'; view.name = 'home'; } else view.name = 'owner'; return render(); }
});
