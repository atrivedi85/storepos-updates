// Hotel Desk: the notification bell and the Activity log book (Dec 2026). Server side: cloud/src/hotel-notify.js.
// The bell sits in the top bar (and in the phone header). The count comes with every /state (the screen already asks every 20 seconds).
// Clicking it opens a small panel with tabs; "See all" opens a full list in a page window. Clicking outside or pressing Escape closes it
// (the panel lives in #modal on an .mback, so the same click-outside and Escape code as every other window closes it).
// Buttons here use data-nf="..." so the main click handler never sees them; a card that opens a reservation also carries data-act="openRes".
'use strict';
const NF = { tab: '', tabs: [], cache: {}, page: null };
const NF_NAMES = { bookings: 'Bookings', changes: 'Changes', alerts: 'Alerts', activity: 'Activity' };
const NF_EMPTY = { bookings: 'No bookings to show yet.', changes: 'No changes to show yet.', alerts: 'No alerts. All is well.', activity: 'Nothing in the log book yet.' };
const nfCounts = () => (S && S.notify) || null;
const nfTotal = () => { const c = nfCounts(); return c ? Object.values(c).reduce((a, b) => a + (Number(b) || 0), 0) : 0; };
const nfBadge = n => n > 9 ? '9+' : String(n);
const nfWhen = at => at ? new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
// The bell button for the top bar. Nothing at all for logins that have no bell (housekeeping).
function nfBell() {
  const c = nfCounts(); if (!c) return ''; const n = nfTotal();
  return `<button type="button" class="nfbell" data-nf="bell" aria-label="Notifications${n ? ', ' + n + ' new' : ''}" title="Notifications"><span class="nfic">🔔</span>${typeof wnUnseen === 'function' && wnUnseen() ? '<span class="wndot" title="Something new to read"></span>' : ''}${n ? `<span class="nfbadge" id="nfBadge">${nfBadge(n)}</span>` : ''}</button>`;
}
function nfTabsOf() { const c = nfCounts() || {}; return ['bookings', 'changes', 'alerts'].filter(t => t in c).concat(boss() ? ['activity'] : []); }
// Where a click on a line goes (owner, Dec 4): res:<id> opens the reservation, folio:<id> opens the guest folio (payments and charges)
const nfTarget = x => { const ref = String(x.ref || ''), m = /^(res|folio):(\d+)$/.exec(ref); return m ? (m[1] === 'res' ? `data-act="openRes" data-id="${m[2]}"` : `data-nf="folio" data-id="${m[2]}"`) : ref ? `data-nf="go" data-ref="${esc(ref)}"` : ''; };
const nfCard = (x, tab) => {
  const act = nfTarget(x);
  const label = tab === 'activity' ? (x.label || 'System') : x.label;
  return `<div class="nfcard${x.unread ? ' new' : ''}" role="button" tabindex="0" ${act}><div class="nftx"><b>${esc(label)}</b> ${esc(x.text)}</div><div class="nfdt">${esc(nfWhen(x.at))}${tab === 'activity' && x.hotel ? ' · ' + esc(x.hotel) : ''}</div></div>`;
};
function nfPanelHtml() {
  const tabs = NF.tabs, c = nfCounts() || {}, d = NF.cache[NF.tab];
  const head = tabs.map(t => `<button type="button" class="nftab${t === NF.tab ? ' on' : ''}" data-nf="tab" data-tab="${t}">${NF_NAMES[t]}${c[t] ? `<span class="nfbadge sm">${nfBadge(c[t])}</span>` : ''}</button>`).join('');
  const body = !d ? '<div class="nfempty">Loading…</div>' : d.items.length ? d.items.map(x => nfCard(x, NF.tab)).join('') : `<div class="nfempty">${NF_EMPTY[NF.tab]}</div>`;
  return `<div class="mback nfback" id="nfwin"><div class="nfpanel" role="dialog" aria-label="Notifications"><div class="nftabs">${head}</div><div class="nflist">${body}</div><div class="nffoot"><button type="button" class="btn sm" data-nf="all" data-tab="${NF.tab}">See all</button>${typeof wnUnseen === 'function' ? `<button type="button" class="btn sm" data-wn="open">What's new${wnUnseen() ? ' •' : ''}</button>` : ''}</div></div></div>`;
}
async function nfOpen(tab) {
  NF.tabs = nfTabsOf(); if (!NF.tabs.length) return;
  NF.tab = NF.tabs.includes(tab) ? tab : NF.tabs.find(t => ((nfCounts() || {})[t] || 0) > 0) || NF.tabs[0];
  NF.cache = {}; $('#modal').innerHTML = nfPanelHtml(); await nfLoad(NF.tab);
}
async function nfLoad(tab) {
  let d; try { d = await api('/op', { op: 'notifyList', a: { tab, limit: 20 } }); } catch (e) { if ($('#nfwin')) { $('#nfwin').remove(); } throw e; }
  NF.cache[tab] = d; if (S && d.counts) S.notify = d.counts;
  if ($('#nfwin') && NF.tab === tab) { $('#nfwin').outerHTML = nfPanelHtml(); }
  nfSeen(tab, d);
}
// Tell the server this person has looked at this tab (the list keeps its blue marks until it is closed).
async function nfSeen(tab, d) {
  if (tab === 'activity' || !d || !d.items.some(x => x.unread)) return;
  const upTo = Math.max(...d.items.map(x => x.at)); try { const r = await api('/op', { op: 'notifySeen', a: { tab, upTo } }); if (S && r.counts) S.notify = r.counts; nfPaintBadges(); } catch (e) { /* the next refresh sets the count */ }
}
function nfPaintBadges() {
  const b = document.querySelector('.nfbell'); if (b) b.outerHTML = nfBell();
  const w = $('#nfwin'); if (w && NF.cache[NF.tab]) { const l = w.querySelector('.nftabs'); if (l) { const c = nfCounts() || {}; l.innerHTML = NF.tabs.map(t => `<button type="button" class="nftab${t === NF.tab ? ' on' : ''}" data-nf="tab" data-tab="${t}">${NF_NAMES[t]}${c[t] ? `<span class="nfbadge sm">${nfBadge(c[t])}</span>` : ''}</button>`).join(''); } }
}
/* ---------- the full list page ("See all") ---------- */
const nfDays = () => { const p = S ? B() : ''; return p; };
function nfPageHtml() {
  const P = NF.page, act = P.tab === 'activity', f = P.f;
  const filters = act ? `<div class="nffil"><label>From<input type="date" id="nf_from" value="${esc(f.from || '')}"></label><label>To<input type="date" id="nf_to" value="${esc(f.to || '')}"></label>
    <label>User<input id="nf_user" maxlength="60" placeholder="Any" value="${esc(f.user || '')}"></label>
    <label>Type<select id="nf_type"><option value="">All</option>${(P.types || []).map(([k, v]) => `<option value="${k}"${f.type === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
    <label class="nfq">Search<input id="nf_q" maxlength="60" placeholder="Words, room, reservation #" value="${esc(f.q || '')}"></label>
    <button type="button" class="btn blue sm" data-nf="filter">Show</button> <button type="button" class="btn sm" data-nf="csv">Download CSV</button></div>` : '';
  const rows = act ? `<div class="wrap"><table class="lst nftbl"><tr><th>Date</th><th>Time</th><th>User</th><th>Hotel</th><th>What they did</th></tr>${P.items.map(x => `<tr${x.ref ? ` class="click nfrow" ${nfTarget(x)} title="Open"` : ''}><td>${esc(new Date(x.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td>${esc(new Date(x.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' }))}</td><td>${esc(x.user || 'System')}</td><td>${esc(x.hotel || '')}</td><td>${esc(x.text)}</td></tr>`).join('')}</table></div>`
    : `<div class="nflist full">${P.items.map(x => nfCard(x, P.tab)).join('')}</div>`;
  return `<div class="mback"><div class="mbox wide nfpage"><div class="mtitle">${act ? 'Activity log book' : esc(NF_NAMES[P.tab])}</div>${filters}${P.loading ? '<p class="hint">Loading…</p>' : P.items.length ? rows : `<p class="hint">${esc(NF_EMPTY[P.tab])}</p>`}${P.more ? '<p><button type="button" class="btn" data-nf="more">Show older</button></p>' : ''}<div class="btns"><button type="button" class="btn" data-act="closeModal">Close</button></div></div></div>`;
}
const nfFilters = () => ({ from: ($('#nf_from') || {}).value || '', to: ($('#nf_to') || {}).value || '', user: (($('#nf_user') || {}).value || '').trim(), type: ($('#nf_type') || {}).value || '', q: (($('#nf_q') || {}).value || '').trim() });
async function nfAll(tab, more) {
  const act = tab === 'activity'; if (!NF.page || NF.page.tab !== tab) NF.page = { tab, items: [], f: {}, more: false, next: null };
  const P = NF.page; if (!more) { if ($('#nf_from') || $('#nf_q')) P.f = nfFilters(); P.items = []; P.next = null; }
  P.loading = !more; $('#modal').innerHTML = nfPageHtml();
  const a = act ? { ...P.f, limit: 50, before: more ? P.next : '' } : { tab, limit: 50, before: more ? P.next : '' };
  const d = await api('/op', { op: act ? 'activityList' : 'notifyList', a }); P.loading = false;
  P.items = P.items.concat(d.items); P.more = !!d.more; P.next = d.next; if (d.types) P.types = d.types; if (d.counts && S) S.notify = d.counts;
  $('#modal').innerHTML = nfPageHtml(); if (!act) nfSeen(tab, { items: d.items.map(x => ({ ...x, unread: x.unread })) }).then(() => { const b = document.querySelector('.nfbell'); if (b) b.outerHTML = nfBell(); });
}
async function nfCsv() {
  const d = await api('/op', { op: 'activityCsv', a: nfFilters() }), url = URL.createObjectURL(new Blob([d.csv], { type: 'text/csv' })), a = document.createElement('a');
  a.href = url; a.download = d.name || 'activity.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 3000); toast('Saved ' + d.rows + ' lines.');
}
// A card that is not a reservation: go to the screen it is about.
function nfGo(ref) {
  if (/^gm:\d+$/.test(ref) && typeof GM !== 'undefined') { GM.open = +ref.slice(3); GM.cur = null; $('#modal').innerHTML = ''; view.name = 'gmsg'; return render(); }
  const to = { setlog: ['setup', 'history'], rates: ['setup', 'rates'], channels: ['channels', ''], wo: ['wo', ''], blocks: ['home', ''] }[ref]; $('#modal').innerHTML = ''; if (!to) return;
  view.name = to[0]; if (to[1]) view.setup = to[1]; if (typeof SD !== 'undefined') SD = null; render();
}
document.addEventListener('click', e => {
  const c = e.target.closest('.nfcard[data-act=openRes], .nfrow[data-act=openRes]'); if (c) { if ($('#nfwin')) $('#nfwin').remove(); else if (c.classList.contains('nfrow')) { const w = c.closest('.mback'); if (w) w.remove(); } }   // the reservation window then opens in its place
  const el = e.target.closest('[data-nf]'); if (!el) return; e.preventDefault(); const a = el.dataset.nf;
  if (a === 'bell') { if ($('#nfwin')) { $('#modal').innerHTML = ''; return; } if (!$('#modal').innerHTML.trim()) return run(() => nfOpen('')); return; }
  if (a === 'tab') { NF.tab = el.dataset.tab; $('#nfwin').outerHTML = nfPanelHtml(); return run(() => nfLoad(NF.tab)); }
  if (a === 'all') return run(() => nfAll(el.dataset.tab));
  if (a === 'filter') return run(() => nfAll('activity'));
  if (a === 'more') return run(() => nfAll(NF.page.tab, true));
  if (a === 'csv') return run(nfCsv);
  if (a === 'go') return nfGo(el.dataset.ref);
  if (a === 'folio') { $('#modal').innerHTML = ''; return openFolio(+el.dataset.id); }
});
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('nfcard')) { e.preventDefault(); e.target.click(); } });
