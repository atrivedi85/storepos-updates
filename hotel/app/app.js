// Hotel Desk: the screens. Talks to the server at /hotel/api (cloud/src/hotel-core.js).
'use strict';
// The app around this page (Android: window.HotelAndroid, iPhone/iPad: window.HotelIOS; same calls). null in a normal browser.
// One of the page's own files did not arrive (a dropped connection, a bad kept copy). It used to stay silent, and a page that needed that file then stuck:
// Walk-In would not leave its first page at a hotel (Dec 28 2026). Now the file is asked for again, past any kept copy; if that fails too, a bar says so.
const FILES_BAD = new Set();
document.addEventListener('error', e => {   // errors of <script> do not bubble, so this listens on the way down
  const el = e.target; if (!el || el.tagName !== 'SCRIPT' || !el.src) return; let u; try { u = new URL(el.src); } catch (x) { return; }
  if (u.origin !== location.origin) return; const name = u.pathname.split('/').pop(), n = +(u.searchParams.get('again') || 0);
  if (n < 2) { u.searchParams.set('again', n + 1); setTimeout(() => { const s = document.createElement('script'); s.src = u.href; s.onload = () => { if (S && !ED && !(typeof FO !== 'undefined' && FO)) render(); }; document.head.appendChild(s); }, n ? 2500 : 300); return; }
  FILES_BAD.add(name); uxNote('err', 'page files', 'A page file did not load: ' + name);
  if (!$('#fileBad')) { const d = document.createElement('div'); d.id = 'fileBad'; d.className = 'filebad'; d.setAttribute('role', 'alert'); d.innerHTML = '<b>Part of Hotel Desk did not load.</b> Some buttons may not work. <button type="button" class="btn sm blue" data-act="pgReload">Reload the page</button>'; document.body.appendChild(d); }
}, true);
const otaTagC = no => typeof otaTagWord === 'function' ? otaTagWord(no) : '';   // from ota.js: only extra words, so the pickers work without it
const appBridge = () => { try { return window.HotelAndroid || window.HotelIOS || null; } catch (e) { return null; } };
let S = null;                       // everything the server sent: config, rooms, reservations, balances
let view = { name: 'home', tapeStart: '', q: '', floor: '', rep: '', from: '', to: '', opt: {}, setup: '', listDate: '', listSort: null };
const $ = (s, el) => (el || document).querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = c => ((c || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const toCents = v => Math.round(parseFloat(String(v).replace(/[^0-9.\-]/g, '')) * 100);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const nights = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const dshort = d => d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'numeric', day: 'numeric', year: '2-digit' }) : '';
const dlong = d => d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : '';
const stamp = t => t ? new Date(t).toLocaleString('en-US', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const gname = r => (r.last || '') + (r.first ? ', ' + r.first : '');
const localToday = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };

async function api(path, body) {
  if (body && typeof pvOwnBody === 'function') body = pvOwnBody(path, body);   // privacy.js: "This is my own hotel" in Add a hotel
  if (body && typeof lvApi === 'function') await lvApi(path, body);   // setupguide.js: a private hotel that is not live is warned before its first reservation is saved
  let r; try { r = await fetch('/hotel/api' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' }); }
  catch (x) { const e = new Error('No internet connection.'); e.offline = true; if (typeof offDown === 'function') offDown(); throw e; }   // offline.js: the page keeps working from its saved copy
  if (typeof offUp === 'function') offUp();
  let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
  if (!r.ok && typeof pvApiError === 'function') pvApiError(path);   // privacy.js: the seller's visit to a private hotel may be over
  if (!r.ok) { if (j.trialEnded && HTRIAL && !HTRIAL.ended) { HTRIAL.ended = true; HTRIAL.daysLeft = 0; } const e = new Error(j.error || 'The server did not answer (' + r.status + ').'); e.status = r.status; e.data = j; throw e; }
  if (j.mailOff && typeof pvMailOff === 'function') pvMailOff(j.mailOff);   // privacy.js: a private hotel without its own e-mail account
  if (body && typeof lvSaved === 'function') lvSaved(path, body, j);   // setupguide.js: the first reservation was saved, so the hotel is live now
  return j;
}
// A rule can ask first (a "yes", a manager PIN, a reason): the pop-up in rules.js collects the answer and the same request is sent again.
const op = async (name, a) => {
  a = { ...(a || {}) };
  if (typeof offIsDown === 'function' && offIsDown() && !['chatList', 'signedOut'].includes(name)) { if (offQueueable(name)) return offQueue(name, a); throw offNeedsNet(name); }   // offline.js
  for (let i = 0; i < 6; i++) {
    try { return await api('/op', { op: name, a }); }
    catch (e) {
      if (e.offline && typeof offQueueable === 'function' && offQueueable(name)) return offQueue(name, a);
      if (e.data && e.data.otaRoom && typeof otaAskBox === 'function') {   // ota.js: a walk-in into an "OTA only" room
        const v = await otaAskBox(e.data.otaRoom); if (!v) { e.cancelled = true; throw e; }
        if (v === 'use') a.otaOk = true; else a.room = e.data.otaRoom.other; continue;
      }
      const n = e.data && e.data.need; if (!n || typeof ruAsk !== 'function') throw e;
      const x = await ruAsk(n, e.message); if (!x) { e.cancelled = true; throw e; }
      const { ok, ...rest } = x; if (ok) a.ok = [...(a.ok || []), ok]; Object.assign(a, rest);
    }
  }
  throw new Error('That needs more than the screen can ask. Ask a manager.');
};
function toast(msg, bad) { if (bad) uxNote('err', uxPlace(), msg); const t = $('#toast'); t.textContent = msg; t.className = bad ? 'bad' : ''; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', bad ? 6000 : 2600); }
async function run(fn) { try { return await fn(); } catch (e) { if (e.cancelled) return; if (e.status === 401 || (e.status === 403 && /turned off/.test(e.message))) { S = null; M = null; return showLogin(e.status === 403 ? e.message : ''); } toast(e.message, true); } }
// A box the desk must fix before going on: the screen jumps to it, marks it red with a short message under it, and puts the
// cursor in it. The mark goes away as soon as the box is changed. Several boxes: all are marked, the screen goes to the first.
function fixBox(list, errSel, errMsg) {
  const items = (Array.isArray(list) ? list : [list]).map(x => Array.isArray(x) ? x : [x, '']).map(([sel, msg]) => [typeof sel === 'string' ? $(sel) : sel, msg]).filter(([el]) => el);
  if (errSel) { const e = $(errSel); if (e) e.textContent = errMsg || ''; }
  uxNote('err', uxPlace(), errMsg || (items[0] && items[0][1]) || '');
  fixBox.at = Date.now();   // keeps the "go to the error text" helper below from scrolling away again
  for (const [el, msg] of items) {
    const lab = el.closest('label'), host = lab && lab.contains(el) ? lab : el; host.classList.add('fixme'); el.classList.add('fixme');
    let m = host.nextElementSibling && host.nextElementSibling.classList.contains('fixmsg') ? host.nextElementSibling : (lab === host ? host.querySelector('.fixmsg') : null);
    if (msg) { if (!m) { m = document.createElement('div'); m.className = 'fixmsg'; m.setAttribute('role', 'alert'); if (lab === host) host.appendChild(m); else host.insertAdjacentElement('afterend', m); } m.textContent = msg; }
    const clear = () => { host.classList.remove('fixme'); el.classList.remove('fixme'); if (m) m.remove(); el.removeEventListener('input', clear); el.removeEventListener('change', clear); el.removeEventListener('click', clickClear); };
    const clickClear = () => { if (el.tagName === 'TABLE' || el.tagName === 'DIV') clear(); };
    el.addEventListener('input', clear); el.addEventListener('change', clear); el.addEventListener('click', clickClear);
  }
  const first = items[0] && items[0][0];
  if (first) { first.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (/^(INPUT|SELECT|TEXTAREA)$/.test(first.tagName) && !first.disabled) try { first.focus({ preventScroll: true }); } catch (e) {} }
  else if (errSel && $(errSel)) $(errSel).scrollIntoView({ block: 'center', behavior: 'smooth' });
  return false;
}
// HOME on every page window (owner, Dec 4): back to the Home screen from anywhere. A reservation or walk-in being typed asks first:
// save it, throw it away, or stay. Other windows (folio, reports, payment page) just close; a payment page with an amount asks.
function homeAsk(saveLabel) {
  return new Promise(res => { askRes = v => res(v === true ? 'save' : v === 'discard' ? 'discard' : 'stay');
    $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="ask"><div class="mbox sm"><div class="mtitle thin">Go to the Home screen?</div><p>Do you want to keep what you typed here?</p><div class="mfoot"><button class="btn" data-act="askNo">Stay here</button><button class="btn" data-act="homeDiscard">Discard</button>${saveLabel ? `<button class="btn blue" data-act="askYes">${esc(saveLabel)}</button>` : ''}</div></div></div>`); });
}
async function goHome() {
  const toHome = () => { uxWizQuit(); clearTimeout(scanState.t); $('#modal').innerHTML = ''; ED = null; FO = null; CO = null; GR = null; view.name = 'home'; view.q = ''; render(); window.scrollTo(0, 0); };
  if (ED && ED.mode === 'edit') { try { readForm(); } catch (e) { /* not on a tab with fields */ } const o = S.res.find(x => x.id === ED.r.id), nv = v => v === undefined || v === null || v === false || v === 0 ? '' : String(v);
    const same = o && ['last', 'first', 'phone', 'email', 'addr1', 'addr2', 'country', 'city', 'state', 'zip', 'guestId', 'dob', 'vehicle', 'guarantee', 'payType', 'cardType', 'cardLast4', 'source', 'requests', 'notes', 'arrive', 'depart', 'type', 'room', 'adults', 'children', 'companyId', 'rate', 'taxExempt', 'vip', 'pets', 'guestType', 'exemptCert'].every(k => nv(ED.r[k]) === nv(o[k])); if (same) return toHome(); }   // nothing changed: no question
  if (ED) { const ans = await homeAsk(ED.mode === 'walkin' ? 'Check in and go Home' : ED.mode === 'edit' ? 'Save and go Home' : 'Book and go Home');
    if (ans === 'stay') return; if (ans === 'discard') return toHome();
    if (ED.mode !== 'edit' && ED.step < 4) { ED.step = 4; drawRes(); }   // the booking is made on the last step; anything missing is marked there
    await saveRes(); if (!$('#modal').innerHTML.trim()) toHome(); return; }
  if ($('#txPage') && ($('#p_got') && $('#p_got').value.trim())) { if (!confirm('Leave this payment without saving it?')) return; }
  toHome();
}
// Any error text that appears in a window is brought into view, so a message at the bottom of a long page is never missed.
// Guest details are never Chrome's to keep (owner, Dec 4: "Save address?" popped up on every guest). Chrome offers to save or fill
// an address only for fields it recognises; an unknown autocomplete word on every guest/payment field makes it leave them alone.
const NO_SAVE = /^(r|ai|gs|g|co|p|le|cb|dnr|rw|sh|u)_/;
function noBrowserSave(root) { for (const el of (root || document).querySelectorAll('input:not([type=password]):not([data-ac]), select:not([data-ac]), textarea:not([data-ac])')) { if (!NO_SAVE.test(el.id || '') && !el.closest('#modal')) continue; el.setAttribute('autocomplete', 'hd-' + (el.id || 'field')); el.dataset.ac = '1'; } }
new MutationObserver(recs => {
  noBrowserSave(document.getElementById('modal'));
  for (const pg of document.querySelectorAll('#modal .mbox.page')) if (!pg.querySelector(':scope > .homeBtn')) pg.insertAdjacentHTML('afterbegin', '<button class="homeBtn" data-act="goHome" title="Back to the Home screen">⌂ HOME</button>');
  if (Date.now() - (fixBox.at || 0) < 1500) return;
  for (const r of recs) { const t = r.target.nodeType === 1 ? r.target : r.target.parentElement; const e = t && t.closest && t.closest('.err'); if (e && e.textContent.trim() && e.closest('#modal')) { e.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; } }
}).observe(document.getElementById('modal') || document.body, { childList: true, characterData: true, subtree: true });
let M = null;                       // the master account's list of hotels (only for the seller)
let MH = null, MHbusy = false;       // the same list while the master is INSIDE a hotel, for the "All hotels" drop-down in the top bar (Dec 14 2026)
function mhLoad() { if (MH || MHbusy || !S || !S.me.master) return; MHbusy = true; api('/master/hotels').then(r => { MH = r.hotels.filter(h => h.status === 'active' && !(typeof pvLocked === 'function' && pvLocked(h))); }, () => { MH = []; }).then(() => { MHbusy = false; render(); }); }
const mhLinks = (tag, cls) => (MH || []).map(h => h.name === S.config.name ? `<${tag} ${tag === 'a' ? 'href="#"' : 'type="button" disabled'} class="${cls} on" aria-current="true">✓ ${esc(h.name)}</${tag}>` : `<${tag} ${tag === 'a' ? 'href="#"' : 'type="button"'} class="${cls}" data-act="mOpen" data-id="${esc(h.id)}">${esc(h.name)}</${tag}>`).join('');
// "Open" on trivedipos.com/account links to /hotel/#hotel=<id>. The id is only a request: once signed in, the server decides (Open for the master, Switch for a login that has access to it).
let wantHotel = (/^#hotel=([A-Za-z0-9_-]{1,64})(?:&go=arrivals)?$/.exec(location.hash) || [])[1] || '', wantGo = /&go=arrivals$/.test(location.hash) ? 'arrivals' : '';   // &go=arrivals: the Android home-screen widget opens the hotel on its arrivals
if (wantHotel) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* old browser */ } }
async function refresh() {   // when the server cannot be reached, offline.js puts the last saved copy on the screen
  if (typeof pvCreating === 'function' && pvCreating()) return;   // privacy.js: the "Set up your hotel" screen is up, there is no hotel yet
  try { return await refreshMain(); } catch (e) { if (e.offline && typeof offFallback === 'function' && await offFallback()) return; throw e; }
}
async function refreshMain() {
  if (!S) {
    let w = await api('/auth/whoami');
    if (wantHotel) {
      const id = wantHotel; wantHotel = '';
      if (!w.hotel || w.hotel.id !== id) { try { await api(w.user.master ? '/master/open' : '/auth/switch', w.user.master ? { id } : { hotel: id }); w = await api('/auth/whoami'); } catch (e) { toast(e.message, true); } }
    }
    HTRIAL = w.hotel && w.hotel.trial ? { ...w.hotel.trial, contact: w.hotel.contact || '', master: !!w.user.master } : null;
    if (typeof pvFrom === 'function') pvFrom(w);
    if (w.user.role === 'master' && !w.hotel) { S = null; return masterLoad(w.user); } M = null;
  }
  S = await api('/state'); if (typeof offSave === 'function') offSave(S); if (!view.tapeStart) view.tapeStart = addDays(S.config.bdate, -1);
  if (wantGo) { const g = wantGo; wantGo = ''; if (!isHkRole()) { if (typeof phOn === 'function' && phOn()) { PH.screen = 'arr'; view.name = 'home'; } else view.name = g; } }
  render();
}

/* ---------- helpers on the data ---------- */
const B = () => S.config.bdate;
const boss = () => ['owner', 'manager'].includes(S.me.role);
const isHkRole = () => ['hk', 'hks'].includes(S.me.role);   // housekeeping and the housekeeping supervisor see only the housekeeping screen
// What this login may do (Setup > Logins switches, Dec 20 2026). The server sends S.me.can; without it, the old role rule.
const can = k => S.me && S.me.can ? !!S.me.can[k] : (k === 'audit' ? boss() || (S.me && S.me.role === 'night') : boss());
const canAudit = () => can('audit');
const PERMS = [['rate', 'Change room rates', 'the rate on Stay Info, the weekly-price link, nights in the Future Folio'], ['edit', 'Edit or remove folio lines', ''], ['money', 'Refunds and adjustments', 'without a manager PIN, within the limits in Setup > Policies'], ['audit', 'Run the night audit', ''], ['reports', 'See manager reports', ''], ['setup', 'Change Setup', 'rooms, rates, taxes, policies and the other Setup pages (not Logins)']];
const PERM_DEF = { manager: ['rate', 'edit', 'money', 'audit', 'reports', 'setup'], night: ['audit'] };
function permsBox(email, role) { const box = $('#u_perms'); if (!box) return; if (!role || ['owner', 'hk', 'hks'].includes(role)) { box.innerHTML = role === 'owner' ? '<div class="hint">The owner can do everything.</div>' : ''; return; }
  const d = PERM_DEF[role] || [], o = ((S.perms || {})[String(email || '').toLowerCase()]) || {};
  box.innerHTML = `<div class="permbox"><b>What they can do</b> <span class="hint">(starts the way the role always worked; turn single things on or off. Owner-only things stay owner-only.)</span><div class="permgrid">${PERMS.map(([k, t, h]) => `<label class="chk"><input type="checkbox" data-perm="${k}"${(k in o ? o[k] : d.includes(k)) ? ' checked' : ''}> ${t}${h ? `<span class="hint"> · ${h}</span>` : ''}</label>`).join('')}</div></div>`; }
const active = () => S.res.filter(r => r.status === 'reserved' || r.status === 'inhouse');
const cond = no => { const c = (S.roomstate[no] || {}).cond || 'C'; return c === 'R' ? 'C' : c; };   // two states now: Clean (green) and Dirty (red). Old 'Ready' reads as Clean.
const isOOO = (no, d) => S.blocks.some(b => b.room === no && b.start <= d && d <= b.end);
const inRoom = no => S.res.find(r => r.status === 'inhouse' && r.room === no);
const woOpen = no => (S.workorders || []).some(w => w.status === 'open' && w.room === no);   // does this room have an open work order?
const wrench = no => woOpen(no) ? ' <span class="wo" title="This room has an open work order">🔧</span>' : '';
function roomFree(no, from, to, exceptId) {
  // the guest's own longer stay in the same room pushes the out-of-order block back (server: slideBlocks), so that block does not take the room away
  const own = exceptId ? S.res.find(r => r.id === exceptId && r.room === no && !r.dayUse && ['reserved', 'inhouse', 'out'].includes(r.status)) : null;
  if (S.blocks.some(b => b.room === no && b.start < to && from <= b.end && !(own && b.start >= own.depart && from <= own.depart))) return false;
  return !active().some(r => r.id !== exceptId && r.room === no && r.arrive < to && from < r.depart);
}
const weeklyOn = (type, n) => { const t = S.config.types.find(x => x.code === type); return !!(t && t.weekly > 0 && n >= (S.config.weeklyNights || 7)); };   // the type's weekly price is used when the whole stay is this many nights or more
const weeklyNight = (type, n, i) => n != null && weeklyOn(type, n) && (i || 0) < Math.floor(n / (S.config.weeklyNights || 7)) * (S.config.weeklyNights || 7);   // weekly billing is in complete blocks: only nights inside a finished block get the weekly price
// The short-stay price ("4-night price"): the nights left after the full weekly blocks (all nights when the type has no weekly price) get the type's short-stay price when there are at least midNights of them. Same rule as the server (hotel-core.js shortNight).
const shortNight = (type, n, i) => { const t = S.config.types.find(x => x.code === type), M = S.config.midNights || 0; if (n == null || !(t && t.mid > 0 && M >= 2)) return false; const W = S.config.weeklyNights || 7, full = weeklyOn(type, n) ? Math.floor(n / W) * W : 0, k = i || 0; return n - full >= M && k >= full && k < n; };
// The card price: the cash price plus cardPct percent, rounded to the cent (same rule as the server's cardUp).
const cardPctOn = () => Math.round((S.config.cardPct || 0) * 100) > 0, cardUp = v => { const p = Math.round((S.config.cardPct || 0) * 100); return p > 0 ? Math.round(v * (10000 + p) / 10000) : v; };
const tierNote = q => (q && q.short ? ' ' + (S.config.midNights || '') + '-night price.' : '') + (q && q.card ? ' Card price (+' + (S.config.cardPct || 0) + '%).' : '');
function rateFor(type, d, n, i) { const t = S.config.types.find(x => x.code === type); if (weeklyNight(type, n, i)) return t.weekly; if (shortNight(type, n, i)) return t.mid; let v = t ? t.rate : 0; const dow = new Date(d + 'T00:00:00Z').getUTCDay(); for (const r of S.config.rateRules || []) if (r.from <= d && d <= r.to && (r.type === '*' || r.type === type) && (!r.days || !r.days.length || r.days.includes(dow))) v = r.rate; return v; }
// What the nights of a stay cost at the standard rate (group rate first, then the company's rate, then rates by date).
// Owner, Dec 8 2026 (One life): a stay made longer keeps the rate the guest already has; the weekly or another standard price only when a manager asks ("Use the standard rate"). Same rule as the server (resSave).
// Owner, Dec 20 2026: dates not changed = show the rates that are SAVED (what the Future Folio and the night audit post), not a fresh standard quote.
// A stay made longer on the same business day it was made (no night charged yet, r.madeOn) gets the normal price for its new length, like the server.
function keptRates(r) { const o = r && r.id && !r.reprice && !r.rateManual && !r.dayUse && S.res.find(x => x.id === r.id), ks = o && o.rates ? Object.keys(o.rates).sort() : [];
  if (!ks.length || o.rateManual || o.type !== r.type || (+o.groupId || 0) !== (+r.groupId || 0) || (+o.companyId || 0) !== (+r.companyId || 0)) return null;
  if (r.arrive === o.arrive && r.depart === o.depart) {
    if ((r.payType || '') !== (o.payType || '')) return null;   // "Pays with" changed: the server prices the stay again
    const out = []; for (let d = r.arrive; d < r.depart; d = addDays(d, 1)) { if (o.rates[d] == null) return null; out.push(o.rates[d]); }
    const std = stdQuote(r); if (out.every((v, i) => v === std[i])) return null;
    out.kept = true; out.saved = true; out.std = std; return out; }
  if (!(r.arrive <= o.arrive && r.depart >= o.depart) || o.madeOn === B()) return null;
  const out = []; for (let d = r.arrive; d < r.depart; d = addDays(d, 1)) out.push(o.rates[d] != null ? o.rates[d] : o.rates[d < ks[0] ? ks[0] : ks.filter(k => k < d).pop() || ks[ks.length - 1]]); out.kept = true; return out; }
function quote(r) { const kr = keptRates(r); if (kr) return kr; return stdQuote(r); }
function stdQuote(r) { let i = 0; const g = r.groupId && S.groups.find(x => x.id === +r.groupId), co = r.companyId && S.companies.find(x => x.id === +r.companyId), out = [], n = nights(r.arrive, r.depart), neg = !!((g && g.rates && g.rates[r.type] > 0) || (co && co.rate > 0)); for (let d = r.arrive; d < r.depart; d = addDays(d, 1), i++) out.push(g && g.rates && g.rates[r.type] > 0 ? g.rates[r.type] : co && co.rate > 0 ? co.rate : rateFor(r.type, d, n, i)); out.weekly = !neg && weeklyOn(r.type, n); out.short = !neg && n > 0 && shortNight(r.type, n, n - 1); out.card = !neg && !r.dayUse && cardPctOn() && r.payType === 'Card'; if (out.card) for (let k = 0; k < out.length; k++) out[k] = cardUp(out[k]); return out; }
// Has the group let go of its unsold rooms for night d? Rolling cut-off: each night goes back on sale cutoffDays before it. Otherwise the fixed date.
const grpGone = (g, d) => g.cutoffDays != null ? B() > addDays(d, -g.cutoffDays) : !!g.cutoff && g.cutoff < B();
const cutTxt = g => g.cutoffDays != null ? 'Rolling, ' + g.cutoffDays + (g.cutoffDays === 1 ? ' day' : ' days') : dshort(g.cutoff);
function groupHold(type, d, exceptGroup) { let n = 0; for (const g of S.groups) { if (g.id === exceptGroup || g.status === 'cancelled' || !(g.arrive <= d && d < g.depart) || grpGone(g, d)) continue; const blk = (g.blocks || {})[type] || 0; if (blk) n += Math.max(0, blk - active().filter(r => r.groupId === g.id && r.type === type && r.arrive <= d && d < r.depart).length); } return n; }
function availOfType(type, from, to, exceptId, forGroup) {
  const rooms = S.config.rooms.filter(r => r.type === type).map(r => r.no); let min = rooms.length;
  for (let d = from; d < to; d = addDays(d, 1)) { const sold = active().filter(r => r.id !== exceptId && r.type === type && r.arrive <= d && d < r.depart).length; min = Math.min(min, rooms.length - sold - rooms.filter(no => isOOO(no, d)).length - groupHold(type, d, +forGroup || 0)); }
  return min;
}
const aiBadge = r => r.aiReady && r.status === 'reserved' ? ' <span class="badge g aib" title="AI Check-in saved this for the desk: check the ID, take payment, then Check In">Ready at desk (AI)</span>' : '';
const statusBadge = r => ({ reserved: '<span class="badge b">Reserved</span>', inhouse: r.depart <= B() ? '<span class="badge a">Due out</span>' : '<span class="badge g">In House</span>', out: '<span class="badge s">Checked out</span>', cancelled: '<span class="badge r">Cancelled</span>', noshow: '<span class="badge r">No show</span>' }[r.status] || '') + (r.pc && r.status === 'reserved' ? ' <span class="badge g" title="The guest sent their details online">Pre-checked in</span>' : '') + aiBadge(r);
const condBtns = no => `<span class="cond">${['C', 'D'].map(k => `<button class="${k} ${cond(no) === k ? 'on' : ''}" data-act="cond" data-room="${esc(no)}" data-cond="${k}" title="${{ C: 'Clean', D: 'Dirty' }[k]}">${k}</button>`).join('')}</span>`;

const CONDW = { C: { w: '✓ Clean', tip: 'Clean – ready to rent', menu: 'Clean', more: 'ready to rent' }, D: { w: '🧹 Dirty', tip: 'Dirty – needs cleaning', menu: 'Dirty', more: 'needs cleaning' } };
CONDW.R = CONDW.C;   // old 'Ready' shows as Clean
/* Tape chart: one small word chip per room (not a coloured bar); clicking it opens a menu of three big choices that run the same data-act="cond" action. */
const condChip = no => { const k = cond(no), c = CONDW[k] || CONDW.C; return `<button type="button" class="cchip ${k}" data-act="condMenu" data-room="${esc(no)}" aria-haspopup="menu" aria-expanded="false" title="${esc(c.tip)}" aria-label="Room ${esc(no)} housekeeping: ${esc(c.tip)}. Click to change.">${c.w}</button>`; };
const condChipStatic = k => `<span class="cchip ${k}">${CONDW[k].w}</span>`;
function condMenuClose(focus) { const m = $('#condmenu'); if (!m) return; const room = m.dataset.room; m.remove(); const b = [...document.querySelectorAll('.cchip[aria-expanded=true]')]; b.forEach(x => x.setAttribute('aria-expanded', 'false')); if (focus) { const f = b.find(x => x.dataset.room === room) || b[0]; if (f) f.focus(); } }
function condMenuOpen(btn) {
  condMenuClose(); const no = btn.dataset.room, cur = cond(no); btn.setAttribute('aria-expanded', 'true');
  const m = document.createElement('div'); m.id = 'condmenu'; m.className = 'condmenu'; m.setAttribute('role', 'menu'); m.dataset.room = no; m.setAttribute('aria-label', 'Housekeeping for room ' + no);
  m.innerHTML = `<div class="cmh">Room ${esc(no)} is now:</div>` + ['C', 'D'].map(k => `<button type="button" role="menuitemradio" aria-checked="${cur === k}" class="cmi ${k} ${cur === k ? 'on' : ''}" data-act="cond" data-room="${esc(no)}" data-cond="${k}"><b>${CONDW[k].w}</b><span>${CONDW[k].menu} – ${CONDW[k].more}</span><em>${cur === k ? '✓' : ''}</em></button>`).join('');
  document.body.appendChild(m); const r = btn.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - mw - 8)) + 'px'; m.style.top = (r.bottom + mh + 8 > innerHeight && r.top - mh - 4 > 8 ? r.top - mh - 4 : r.bottom + 4) + 'px';
  (m.querySelector('.cmi.on') || m.querySelector('.cmi')).focus();
}

/* ---------- one Trivedi account (Dec 2026) ----------
   The same e-mail and password work in every Trivedi app. Sign-in tries Hotel Desk's own login first (nothing changes for staff),
   then the Trivedi account. After a Hotel Desk sign-in, a Trivedi account with the same e-mail and password is made in the background
   (the key for it is made here in the browser) so the person can use "Forgot password" by e-mail and the other apps the owner turns on. */
const noAutoSso = () => { try { return sessionStorage.getItem('hd-no-sso') === '1'; } catch (e) { return false; } };
const setNoAutoSso = on => { try { if (on) sessionStorage.setItem('hd-no-sso', '1'); else sessionStorage.removeItem('hd-no-sso'); } catch (e) { /* private window */ } };
async function tryTrivedi() {   // already signed in to the Trivedi account in this browser: open Hotel Desk without asking again
  if (noAutoSso()) return false;
  try { const r = await api('/auth/sso', {}); if (r.setup && typeof pvCreateScreen === 'function') { pvCreateScreen(r); return true; } await refresh(); return true; } catch (e) { return false; }
}
const ldPost = (url, body) => fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-LD': '1' }, body: JSON.stringify(body) }).then(async r => { let d = {}; try { d = await r.json(); } catch (e) { /* none */ } if (!r.ok) { const x = new Error(d.error || 'Could not reach the server'); x.status = r.status; throw x; } return d; });
async function joinTrivedi(email, pw) {   // makes the Trivedi account with this e-mail and password (if there is none yet); never stops the front desk
  const V = window.LDVault; if (!V || !crypto.subtle || V.passwordProblem(pw)) return null;
  try {
    const em = String(email).trim().toLowerCase(), nv = await V.newVault(pw), raw = new Uint8Array(await crypto.subtle.exportKey('raw', nv.dek)); let s = ''; for (const x of raw) s += String.fromCharCode(x);
    return await api('/auth/join', { auth: await V.authFor(em, pw), recAuth: await V.recAuthFor(em, nv.recovery), vault: nv.vault, dek: btoa(s) });
  } catch (e) { return null; }
}
// The 6-digit code of two-step sign-in, asked right here on the Hotel Desk screen
function askCode(msg) {
  return new Promise((res, rej) => {
    $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle">Two-step sign-in</div><p class="hint">${msg}</p><div class="grid"><label class="c12">6-digit code<input id="tf_code" inputmode="numeric" maxlength="7" autocomplete="one-time-code"></label></div><div class="err" id="tf_err"></div><div class="mfoot"><button class="btn" id="tf_no">Cancel</button><button class="btn blue" id="tf_ok">Sign in</button></div></div></div>`;
    $('#tf_ok').onclick = () => { const c = $('#tf_code').value.replace(/\D/g, ''); if (c.length !== 6) { $('#tf_err').textContent = 'Type the 6 digits.'; return; } $('#modal').innerHTML = ''; res(c); };
    $('#tf_no').onclick = () => { $('#modal').innerHTML = ''; const x = new Error('Sign-in cancelled.'); rej(x); };
    $('#tf_code').focus();
  });
}
// Sign in to the Trivedi account with this e-mail and password, then open Hotel Desk with it (that also retires the Hotel Desk password)
async function trivediIn(email, pw) {
  const V = window.LDVault; let username = String(email).trim().toLowerCase();
  try { username = (await ldPost('/api/login/resolve', { id: username })).username || username; } catch (e) { /* use as typed */ }
  let r = await ldPost('/api/login', { username, auth: await V.authFor(username, pw) });
  if (r.need2fa) {
    let ticket = r.ticket, msg;
    if (r.need2fa === 'setup') { const x = await ldPost('/api/login/2fa/email', { ticket, email }); msg = 'We e-mailed a code to <b>' + esc(x.to) + '</b>.'; }
    else msg = r.need2fa === 'email' ? 'We e-mailed a code to <b>' + esc(r.to) + '</b>. It works for 10 minutes.' : 'Open your authenticator app and type the 6-digit code for Trivedi (older set-ups show it as Ledger Desk).';
    for (let i = 0; i < 5; i++) {
      const code = await askCode(msg + (i ? ' <b>That code wasn\'t right.</b> Try again.' : ''));
      try { r = await ldPost('/api/login/2fa', { ticket, code, trust: true }); break; } catch (e) { if (e.status !== 401 || /Sign in again/.test(e.message)) throw e; }
    }
    if (r.need2fa || !r.ok) throw new Error('Too many wrong codes. Sign in again.');
  }
  // The owner reset this login's password (People and logins). A login with no books only has to choose a new password, right here;
  // one with books finishes on the Trivedi sign-in page, where the recovery code (or an e-mail reset) opens the books again (Dec 15 2026).
  if (r.needRecovery) {
    let k = null; try { k = (await ldPost('/api/vault/reopen', {})).dek; } catch (e) { /* older server */ }
    if (!k && !r.noBooks) { try { await ldPost('/api/logout', {}); } catch (e) { /* signed out anyway */ } throw new Error('Your password was reset. Finish at trivedipos.com/signin: sign in there with the temporary password. Then come back here.'); }
    const npw = await newPasswordAfterReset(); if (!npw) { try { await ldPost('/api/logout', {}); } catch (e) { /* */ } throw new Error('Choose a new password to finish signing in.'); }
    if (k) {   // same books key, locked again with the new password (no recovery code since Dec 15 2026)
      const dek = await crypto.subtle.importKey('raw', Uint8Array.from(atob(k), c => c.charCodeAt(0)), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']), vaultPw = await V.passwordWrap(dek, npw);
      await ldPost('/api/password', { old: await V.authFor(username, pw), auth: await V.authFor(username, npw), vaultPw });
      r = { ok: true, vault: { pw: vaultPw }, escrow: true }; pw = npw;
    } else {
      const nv = await V.newVault(npw);
      await ldPost('/api/vault/restart', { old: await V.authFor(username, pw), auth: await V.authFor(username, npw), recAuth: await V.recAuthFor(username, nv.recovery), vault: nv.vault });
      r = { ok: true, vault: nv.vault, escrow: false }; pw = npw;
    }
  }
  // Unlock the books key here too and keep it for this window (same place Ledger Desk keeps it), so opening Ledger Desk from the Apps button does not ask for the password again (Dec 8).
  if (r.vault) { try { const dek = await V.unlockWithPassword(r.vault, pw); await V.keepKey(username, dek); if (!r.escrow) { const raw = new Uint8Array(await crypto.subtle.exportKey('raw', dek)); let s = ''; for (const x of raw) s += String.fromCharCode(x); await ldPost('/api/me/escrow', { dek: btoa(s) }); } } catch (e) { /* next time */ } }
  const so = await api('/auth/sso', {}); setNoAutoSso(false); if (so.setup && typeof pvCreateScreen === 'function') pvCreateScreen(so);   // privacy.js: may add their own hotel and has none yet
}
// After an owner password reset: the temporary password worked, now the employee picks their own (returns it, or null when they close the box)
function newPasswordAfterReset() {
  return new Promise(res => {
    $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle">Choose a new password</div><p class="hint">Your password was reset and the temporary password worked. Now choose your own password, at least 10 characters. You will use it from now on.</p><div class="grid"><label class="c12">New password (10 or more)<input type="password" id="np_new" autocomplete="new-password"></label><label class="c12">New password again<input type="password" id="np_new2" autocomplete="new-password"></label></div><div class="err" id="np_err"></div><div class="mfoot"><button class="btn" id="np_no">Cancel</button><button class="btn blue" id="np_ok">Save</button></div></div></div>`;
    $('#np_no').onclick = () => { $('#modal').innerHTML = ''; res(null); };
    $('#np_ok').onclick = () => {
      const n = $('#np_new').value; if (n !== $('#np_new2').value) { $('#np_err').textContent = 'The two passwords are not the same.'; return; }
      const bad = window.LDVault.passwordProblem(n); if (bad) { $('#np_err').textContent = bad; return; }
      $('#modal').innerHTML = ''; res(n);
    };
    $('#np_new').focus();
  });
}
// A Hotel Desk password shorter than the Trivedi rule (10): choose a new one now; it becomes the one password for everything
function choosePassword(email) {
  return new Promise(res => {
    $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle">Choose a new password</div><p class="hint">Hotel Desk now uses one password for all Trivedi apps. Yours is too short: pick one with at least 10 characters. You'll use it from now on.</p><div class="grid"><label class="c12">New password (10 or more)<input type="password" id="cp_new" autocomplete="new-password"></label><label class="c12">New password again<input type="password" id="cp_new2" autocomplete="new-password"></label></div><div class="err" id="cp_err"></div><div class="mfoot"><button class="btn" id="cp_later">Later</button><button class="btn blue" id="cp_ok">Save</button></div></div></div>`;
    $('#cp_later').onclick = () => { $('#modal').innerHTML = ''; res(false); };
    $('#cp_ok').onclick = async () => {
      const n = $('#cp_new').value; if (n !== $('#cp_new2').value) { $('#cp_err').textContent = 'The two passwords are not the same.'; return; }
      const bad = window.LDVault.passwordProblem(n); if (bad) { $('#cp_err').textContent = bad; return; }
      $('#cp_ok').disabled = true; $('#cp_err').textContent = '';
      const j = await joinTrivedi(email, n);
      if (!j || j.skipped || j.existed) { $('#cp_err').textContent = j && j.existed ? 'You already have a Trivedi account with this e-mail. Sign in with that password next time.' : 'That did not work. Try again later.'; $('#cp_ok').disabled = false; return; }
      try { await trivediIn(email, n); $('#modal').innerHTML = ''; toast('New password saved. Use it for every Trivedi app.'); res(true); } catch (e) { $('#cp_err').textContent = e.message; $('#cp_ok').disabled = false; }
    };
    $('#cp_new').focus();
  });
}
async function signInBoth(email, pw) {
  let first;
  try { await api('/auth/login', { email, password: pw }); setNoAutoSso(false); }
  catch (e) { first = e; if (e.status !== 401 || !window.LDVault) throw e; }
  if (!first) {   // signed in with the (old) Hotel Desk password: move to the one Trivedi password
    let w = null; try { w = await api('/auth/whoami'); } catch (e) { /* keep going */ }
    const boss = w && w.user && (w.user.master || w.user.role === 'owner');
    if (pw.length >= 10) { const j = await joinTrivedi(email, pw); if (j && (j.made || j.existed || j.skipped)) { try { await trivediIn(email, pw); } catch (e) { /* different Trivedi password: stays as it is for now */ } } }
    else if (!boss) await choosePassword(email);
    return;
  }
  // the Hotel Desk password did not match (or there is none any more): the Trivedi account's password
  try { await trivediIn(email, pw); } catch (e) { throw (e.status === 401 ? first : e); }
}

/* ---------- sign in, forgot password, choose a password from an e-mailed link ---------- */
const urlToken = () => { const t = new URLSearchParams(location.search).get('t'); return t && /^[a-f0-9]{64}$/.test(t) ? t : ''; };
async function showLogin(msg, mode) {
  hbFresh();
  $('#modal').innerHTML = ''; const token = urlToken(); let h = '', tk = null, need = { needed: false };
  if (token && !mode) { try { tk = await api('/auth/token-check', { token }); mode = 'token'; } catch (e) { msg = e.message; history.replaceState(null, '', location.pathname); } }
  if (!mode) { try { need = await api('/auth/setup-needed'); } catch (e) { /* show sign in */ } if (need.needed) mode = 'setup'; }
  const pw = (label, auto) => `<label>${label}<input id="lp" type="password" autocomplete="${auto}" required></label>`;
  if (mode === 'setup') h = need.owner ? `<p class="hint">Welcome. Make your <b>master account</b>. You'll use it to add hotels, give each owner their login, and turn a hotel off or on.</p><label>Your name<input id="ln" maxlength="80" required></label><label>Your e-mail address<input id="lu" type="email" autocomplete="username" required></label>${pw('Password (at least 8 characters)', 'new-password')}<button class="btn blue" type="submit">Make the master account</button>`
    : '<p class="hint">Hotel Desk is not set up yet. The website owner sets it up: sign in to <a href="/books/">Ledger Desk</a> as the owner, then come back to this page.</p>';
  else if (mode === 'trial') { const tzs = [['America/New_York','Eastern'],['America/Chicago','Central'],['America/Denver','Mountain'],['America/Phoenix','Arizona'],['America/Los_Angeles','Pacific'],['America/Anchorage','Alaska'],['Pacific/Honolulu','Hawaii']], mine = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return ''; } })();
    h = `<p class="hint">Set up your hotel and use all of Hotel Desk free for <b>7 days</b>. After that it becomes read-only until you contact us to keep it. No card needed.</p><label>Hotel name<input id="th" maxlength="80" required></label><label>Your name<input id="ln" maxlength="80" autocomplete="name" required></label><label>E-mail address (this is your user name)<input id="lu" type="email" autocomplete="email" required></label><label>Phone (optional)<input id="tp" type="tel" maxlength="30" autocomplete="tel"></label><label>How many rooms?<input id="tr" type="number" min="1" max="300" inputmode="numeric" placeholder="for example 40"></label><label>Time zone<select id="tz">${tzs.map(([v, n]) => `<option value="${v}"${v === mine ? ' selected' : ''}>${n}</option>`).join('')}</select></label>${pw('Choose a password (at least 8 characters)', 'new-password')}<label>Type it again<input id="lp2" type="password" autocomplete="new-password" required></label>${typeof pvShConsent === 'function' ? pvShConsent('th_help') : ''}<button class="btn green" type="submit">Start my free trial</button><p class="hint" style="margin-top:14px">Rooms start as 101, 102 … You can rename them and add room types and rates in Setup.</p><p class="hint"><a href="#" data-act="loginBack">I already have a login</a></p>`; }
  else if (mode === 'forgot') h = `<p class="hint">Type your e-mail address. We'll send you a link to choose a new password.</p><label>E-mail address<input id="lu" type="email" autocomplete="username" required></label><button class="btn blue" type="submit">Send the link</button><p class="hint" style="margin-top:14px">Cannot get e-mail? <a href="#" data-act="recoverMode">Use a recovery code</a></p><p class="hint"><a href="#" data-act="loginBack">Back to sign in</a></p>`;
  else if (mode === 'recover') h = `<p class="hint">Type your e-mail address, the recovery code you wrote down when you chose your password, and a new password.</p><label>E-mail address<input id="lu" type="email" autocomplete="username" required></label><label>Recovery code<input id="lc" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="K7Q2-M9XD-4TPA" required></label>${pw('New password (at least 8 characters)', 'new-password')}<label>Repeat new password<input id="lp2" type="password" autocomplete="new-password" required></label><button class="btn blue" type="submit">Choose the new password</button><p class="hint" style="margin-top:14px"><a href="#" data-act="loginBack">Back to sign in</a></p>`;
  else if (mode === 'sent') h = `<p>If <b>${esc(msg)}</b> has a Hotel Desk login, a link is on its way. It works for 60 minutes. Check the spam folder too.</p><p class="hint">No e-mail after a few minutes? Ask your manager (or the hotel's owner) to send you a new link from Setup › Logins.</p><p class="hint" style="margin-top:14px"><a href="#" data-act="loginBack">Back to sign in</a></p>`;
  else if (mode === 'token') h = `<p class="hint">${tk.kind === 'invite' ? 'Welcome, ' + esc(tk.name) + '. Choose a password for your Hotel Desk login.' : 'Choose a new password.'}</p><label>E-mail address<input value="${esc(tk.email)}" autocomplete="username" disabled></label>${pw('New password (at least 10 characters)', 'new-password')}<label>Type it again<input id="lp2" type="password" autocomplete="new-password" required></label><button class="btn blue" type="submit">Save password and sign in</button>`;
  else h = `<p class="hint">Sign in to the front desk. Your Trivedi account e-mail and password work here too.</p><label>E-mail address<input id="lu" type="email" autocomplete="username" required></label>${pw('Password', 'current-password')}<button class="btn blue" type="submit">Sign in</button><p class="hint" style="margin-top:14px"><a href="#" data-act="forgot">Forgot your password?</a></p><div class="trialask"><p><b>New to Hotel Desk?</b> Set up your own hotel and use everything free for 7 days. No card needed.</p><button class="btn green" type="button" data-act="trialMode">Try it free for 7 days</button></div>${appBridge() || /iPhone|iPad|iPod/.test(navigator.userAgent) ? '' : '<p class="hint"><a href="/hotel/app" download>Get the Android app</a></p>'}`;
  $('#app').innerHTML = `<form class="login" id="lf"><h1>Hotel Desk</h1>${h}<div class="err" id="le">${mode === 'sent' ? '' : esc(msg || '')}</div></form>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault(); $('#le').textContent = '';
    try {
      if (mode === 'setup') await api('/master/setup', { email: $('#lu').value, password: $('#lp').value, name: $('#ln').value });
      else if (mode === 'trial') { if ($('#lp').value !== $('#lp2').value) throw new Error('The two passwords are not the same.'); await api('/auth/trial', { hotelName: $('#th').value, name: $('#ln').value, email: $('#lu').value, phone: $('#tp').value, rooms: $('#tr').value, tz: $('#tz').value, password: $('#lp').value, password2: $('#lp2').value, setupHelp: !$('#th_help') || $('#th_help').checked }); S = null; view.name = 'home'; view.setup = $('#tr').value ? '' : 'rooms'; }
      else if (mode === 'forgot') { const em = $('#lu').value.trim(); await api('/auth/forgot', { email: em }); try { await ldPost('/api/forgot', { email: em, next: '/hotel/' }); } catch (e) { /* the Hotel Desk link still goes out */ } return showLogin(em, 'sent'); }
      else if (mode === 'recover') { if ($('#lp').value !== $('#lp2').value) throw new Error('The two passwords are not the same.'); const r = await api('/auth/recover', { email: $('#lu').value, code: $('#lc').value, password: $('#lp').value, password2: $('#lp2').value }); return showRecovery(r.recoveryCode, $('#lu').value.trim().toLowerCase(), true); }
      else if (mode === 'token') { if ($('#lp').value !== $('#lp2').value) throw new Error('The two passwords are not the same.'); if ($('#lp').value.length < 10) throw new Error('Choose a password with at least 10 characters (it will work in every Trivedi app).'); const r = await api('/auth/reset', { token, password: $('#lp').value }); history.replaceState(null, '', location.pathname); const pw0 = $('#lp').value, j = await joinTrivedi(tk.email, pw0); if (j && (j.made || j.existed)) { try { await trivediIn(tk.email, pw0); await refresh(); return; } catch (e) { /* keep the Hotel Desk password for now */ } } if (r.recoveryCode) return showRecovery(r.recoveryCode, tk.email, true); }
      else await signInBoth($('#lu').value, $('#lp').value);
      await refresh(); if (typeof phSaveSession === 'function') phSaveSession();   // the Android app keeps the sign-in so staff stay signed in
    } catch (x) { if (x.status === 403 && /turned off/.test(x.message)) history.replaceState(null, '', location.pathname); $('#le').textContent = x.message; }
  };
}
// The recovery code is shown ONCE. Continue stays off until "I wrote it down" is ticked.
function showRecovery(code, email, signIn) {
  $('#modal').innerHTML = `<div class="mback"><div class="mbox sm" id="rcScreen"><div class="mtitle">Your recovery code</div><p><b>Write it down and keep it somewhere safe.</b> If you forget your password, you can use it to choose a new one. It works once.</p><div class="rccode" id="rcCode">${esc(code)}</div><div class="mfoot" style="justify-content:center"><button class="btn" data-act="rcCopy">Copy</button><button class="btn" data-act="rcPrint">Print</button></div><label class="chk"><input type="checkbox" id="rcOk">I wrote it down</label><p class="hint">We cannot show this code again. A new one can be made any time from My password.</p><div class="mfoot"><button class="btn blue" id="rcGo" data-act="rcDone" disabled>Continue</button></div></div></div>`;
  $('#rcOk').onchange = () => { $('#rcGo').disabled = !$('#rcOk').checked; }; RCODE = { code, email, signIn };
}
let RCODE = null, rcLater = false;
const needCode = () => { const u = S ? S.me : M && M.user; return !!(u && u.recovery === false && !u.trivedi && !rcLater); };
// Free trial (Dec 2026): days left, or read-only after the 7 days (the server refuses changes; see hotel.js). Set in refresh() from /auth/whoami.
let HTRIAL = null;
const trialBanner = () => { const t = HTRIAL; if (!t) return ''; const who = t.contact ? `<a href="mailto:${esc(t.contact)}?subject=${encodeURIComponent('Hotel Desk for ' + ((S && S.config && S.config.name) || 'my hotel'))}">${esc(t.contact)}</a>` : 'us';
  if (t.ended) return `<div class="rcbanner trialend"><span><b>Your free trial has ended.</b> Hotel Desk is read-only now: you can look at everything, but not change it. To keep using it, contact ${who}.</span></div>`;
  return `<div class="rcbanner trialon"><span><b>Free trial: ${t.daysLeft} day${t.daysLeft === 1 ? '' : 's'} left.</b> Everything works. To keep using Hotel Desk after the trial, contact ${who}.</span></div>`; };
const rcBanner = () => needCode() ? '<div class="rcbanner"><span><b>Make a recovery code.</b> It lets you choose a new password if you cannot get e-mail.</span><span><button class="btn sm blue" data-act="rcAsk">Make it now</button> <button class="btn sm" data-act="rcLater">Later</button></span></div>' : '';
function rcBox() { $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle">Make a new recovery code</div><p class="hint">A new code replaces the old one. Type your current password to go on.</p><div class="grid"><label class="c12">Current password<input type="password" id="rc_pw" autocomplete="current-password"></label></div><div class="mfoot"><button class="btn" data-act="closeModal">Cancel</button><button class="btn green" data-act="rcMake">Make a new recovery code</button></div></div></div>`; }
function linkBox(title, r, email) {   // shows the "choose your password" link after a login is made
  if (!r.link && typeof pvNoLink === 'function') return pvNoLink(title, r, email);
  $('#modal').innerHTML = `<div class="mback"><div class="mbox"><div class="mtitle">${esc(title)}</div><p>${r.sent ? 'We e-mailed the link to <b>' + esc(email) + '</b>.' : '<b>The e-mail could not be sent</b> (e-mail is not set up yet, or the address refused it).'} ${r.sent ? 'You can also copy it and send it yourself:' : 'Copy this link and send it to ' + esc(email) + ' yourself:'}</p><textarea id="linkTxt" rows="3" readonly style="font-family:Consolas,monospace;font-size:13px">${esc(r.link)}</textarea><p class="hint">The link lets that person choose their password. It works for 7 days, one time. Send it only to them.</p><div class="mfoot"><button class="btn blue" data-act="copyLink">Copy link</button><button class="btn" data-act="closeModal">Done</button></div></div></div>`;
}
function pwBox() { const me0 = S ? S.me : M && M.user; if (me0 && me0.trivedi) { $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle">My password</div><p>Your password is your <b>Trivedi account</b> password. It's the same in every Trivedi app.</p><p class="hint">Change it on your account page. Forgot it? Use "Forgot password" on the sign-in screen: we e-mail you a link.</p><div class="mfoot"><button class="btn" data-act="closeModal">Close</button><a class="btn blue" href="/account" target="_blank" rel="noopener">Open my account</a></div></div></div>`; return; } $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle">My password</div><div class="grid"><label class="c12">Current password<input type="password" id="pw_old" autocomplete="current-password"></label><label class="c12">New password (8 or more)<input type="password" id="pw_new" autocomplete="new-password"></label></div><div class="mfoot"><button class="btn" data-act="closeModal">Cancel</button><button class="btn green" data-act="pwSave">Change password</button></div><p class="hint" style="margin-top:14px">Recovery code: <b>${(S ? S.me : M.user).recovery ? 'you have one' : 'not made yet'}</b> · <a href="#" data-act="rcAsk">Make a new recovery code</a></p></div></div>`; }

/* ---------- master account: the hotels you sell to ---------- */
async function masterLoad(user) { const r = await api('/master/hotels'); M = { user: user || (M && M.user), hotels: r.hotels, owners: r.owners, mail: r.mail, mkSet: !!r.mkSet }; masterDraw(); }
function masterDraw() {
  hbFresh(); if (typeof saKeep === 'function') saKeep();
  const today = localToday(), on = M.hotels.filter(h => h.status === 'active').length;
  $('#app').innerHTML = `<header><div class="brand"><img src="icon.png" alt="">Hotel Desk · Master account</div><nav></nav><div class="who"><b>${esc(M.user.name)}</b><a href="#" data-act="myPw" style="color:#8fb4ff">My password</a> · <a href="#" data-act="mKey" style="color:#8fb4ff">Master key${M.mkSet ? '' : ' (not set)'}</a> · <a href="#" data-act="logout" style="color:#8fb4ff">Sign out</a></div></header>
  <main>${rcBanner()}<h1>Hotels</h1><div class="bar"><button class="btn green" data-act="mHotelNew">+ Add a hotel</button><button class="btn teal" data-act="mTestHotel">+ Test hotel (55 rooms)</button><button class="btn" data-act="mMail">E-mail settings${M.mail.user && M.mail.hasPass ? '' : ' (not set up)'}</button>${typeof saBtn === 'function' ? saBtn() : ''}<button class="btn" data-act="binOpen">Deleted hotels</button><span class="hint">${M.hotels.length} hotels · ${on} on · ${M.hotels.length - on} off</span></div>
  ${M.mail.user && M.mail.hasPass ? '' : '<div class="card" style="margin-bottom:12px;border-color:var(--amber)"><b>E-mail is not set up yet.</b> Until it is, "Forgot password" and new-login e-mails cannot be sent. You can still copy each new login\'s link and send it yourself. Click E-mail settings to set it up.</div>'}
  ${M.hotels.length ? `<div class="wrap mtab"><table><tr><th>Hotel</th><th>Owner</th><th>Status</th><th>Paid through</th><th class="num">Logins</th><th>Note</th><th></th></tr>${M.hotels.map(h => `<tr><td><b>${esc(h.name)}</b><br><span class="hint">since ${new Date(h.created).toLocaleDateString()}</span></td><td>${h.ownerEmail ? `${esc(h.ownerName)}${h.ownerHotels > 1 ? ` <span class="badge a">${h.ownerHotels} hotels</span>` : ''}<br><span class="hint">${esc(h.ownerEmail)}${h.ownerSignedIn ? '' : ' · has not signed in yet'}</span>` : '<span class="badge a">Test hotel</span><br><span class="hint">no owner login · use Open</span>'}</td>
    <td>${h.status === 'active' ? '<span class="badge g">ON</span>' : '<span class="badge r">OFF</span>'}${h.trial ? (h.trial.ended ? '<br><span class="badge r">Trial ended · read-only</span>' : `<br><span class="badge a">Free trial · ${h.trial.daysLeft} day${h.trial.daysLeft === 1 ? '' : 's'} left</span>`) : ''}${pvBadge(h)}</td><td>${h.paidThrough ? dshort(h.paidThrough) + (h.paidThrough < today ? ' <span class="badge r">past due</span>' : '') : ''}</td><td class="num">${h.users}</td><td>${esc(h.note || '')}</td>
    <td><div class="acts">${h.status === 'active' ? `<button class="btn sm red" data-act="mStatus" data-id="${h.id}" data-to="off">Turn off</button>` : `<button class="btn sm green" data-act="mStatus" data-id="${h.id}" data-to="active">Turn on</button>`}${h.trial ? `<button class="btn sm green" data-act="mTrialPaid" data-id="${h.id}">Make paid</button><button class="btn sm" data-act="mTrialMore" data-id="${h.id}">+7 days</button>` : ''}<button class="btn sm" data-act="mHotelEdit" data-id="${h.id}">Edit</button>${pvOpenBtn(h, 'btn sm')}${pvSetupBtn(h, 'btn sm blue')}${h.ownerEmail ? `<button class="btn sm" data-act="mInvite" data-id="${h.id}">Owner link</button>` : ''}${pvWhy(h)}</div></td></tr>`).join('')}</table></div>
  <div class="mcards">${M.hotels.map(h => `<div class="mcard${h.status === 'active' ? '' : ' off'}"><div class="mtop"><div><div class="mname">${esc(h.name)}</div><div class="hint">since ${new Date(h.created).toLocaleDateString()}</div></div><div class="mbadges">${h.status === 'active' ? '<span class="badge g">ON</span>' : '<span class="badge r">OFF</span>'}${h.trial ? (h.trial.ended ? '<span class="badge r">Trial ended</span>' : `<span class="badge a">Trial · ${h.trial.daysLeft} day${h.trial.daysLeft === 1 ? '' : 's'} left</span>`) : ''}${pvCardBadge(h)}</div></div>
    <div class="mown">${h.ownerEmail ? `<b>${esc(h.ownerName)}</b>${h.ownerHotels > 1 ? ` <span class="badge a">${h.ownerHotels} hotels</span>` : ''}<span>${esc(h.ownerEmail)}${h.ownerSignedIn ? '' : ' · has not signed in yet'}</span>` : '<span class="badge a">Test hotel</span><span>no owner login · use Open</span>'}</div>
    <div class="mfacts"><span>${h.users} login${h.users === 1 ? '' : 's'}</span>${h.paidThrough ? `<span>Paid through ${dshort(h.paidThrough)}${h.paidThrough < today ? ' <span class="badge r">past due</span>' : ''}</span>` : ''}${h.note ? `<span class="mnote">${esc(h.note)}</span>` : ''}</div>
    <div class="mbtns">${pvOpenBtn(h, 'btn blue')}${pvSetupBtn(h, 'btn blue')}<button class="btn" data-act="mHotelEdit" data-id="${h.id}">Edit</button>${h.ownerEmail ? `<button class="btn" data-act="mInvite" data-id="${h.id}">Owner link</button>` : ''}${h.trial ? `<button class="btn green" data-act="mTrialPaid" data-id="${h.id}">Make paid</button><button class="btn" data-act="mTrialMore" data-id="${h.id}">+7 days</button>` : ''}${h.status === 'active' ? `<button class="btn moff" data-act="mStatus" data-id="${h.id}" data-to="off">Turn off</button>` : `<button class="btn green" data-act="mStatus" data-id="${h.id}" data-to="active">Turn on</button>`}${pvWhy(h)}</div></div>`).join('')}</div>` : '<div class="empty">No hotels yet. Click "Add a hotel" to make the first one.</div>'}
  <p class="hint" style="margin-top:14px"><b>Turn off</b> is the kill switch: everyone at that hotel is signed out at once and nobody there can sign in until you turn it on again. Their data is kept. <b>Open</b> lets you go into a hotel as its owner (to help them or set it up). <b>Owner link</b> makes a fresh link for the owner to choose a password. <b>Free trial</b> hotels were started by the owner from the sign-in screen: after 7 days they are read-only until you click <b>Make paid</b> (or give <b>+7 days</b>). <b>Master key</b> is your second secret: you type it to change a hotel's switch (today: the Delete button in Payments by Type).</p><p class="hint"><b>Delete this hotel</b> (in Edit) does not erase anything: the hotel goes to <b>Deleted hotels</b> and stays there for 180 days. Everyone is signed out and nobody can open it or sign in. <b>Restore</b> brings it back exactly as it was. <b>Erase now</b> needs your Master key.</p></main>`;
}
function mHotelBox(h) {
  // PROTECTED CODE (owner's rule, Dec 20 2026): the master-only switch #mh_paydel (payDelete) and mHotelSave's payDelete field below —
  // do not edit, move or remove without the owner's OK in so many words; see HANDOFF.md "Protected code".
  const n = !h; h = h || { name: '', paidThrough: '', note: '' }; const payDel = h.payDelete !== false;   // old hotels have no value: ON
  $('#modal').innerHTML = `<div class="mback"><div class="mbox"><div class="mtitle">${n ? 'Add a hotel' : 'Edit ' + esc(h.name)}</div><div class="grid"><label class="c12">Hotel name<input id="mh_name" maxlength="80" value="${esc(h.name)}"></label>
    ${n ? `${(M.owners || []).length ? `<label class="c12">Owner<select id="mh_owner"><option value="">A new owner (they get a link to choose a password)</option>${M.owners.map(o => `<option value="${esc(o.email)}">${esc(o.name)} (${esc(o.email)}) - has ${o.hotels} hotel${o.hotels === 1 ? '' : 's'}</option>`).join('')}</select></label>` : ''}<label class="c6" id="mh_newo">Owner's name<input id="mh_ownerName" maxlength="80"></label><label class="c6" id="mh_newe">Owner's e-mail address<input id="mh_ownerEmail" type="email" maxlength="120"></label><label class="c6">Start with<select id="mh_template"><option value="blank">A blank hotel (owner adds rooms)</option><option value="ky55">My hotel's 55 rooms, rates and taxes</option></select></label><label class="c6">Time zone<select id="mh_tz">${[['America/New_York', 'Eastern'], ['America/Chicago', 'Central'], ['America/Denver', 'Mountain'], ['America/Phoenix', 'Arizona'], ['America/Los_Angeles', 'Pacific'], ['America/Anchorage', 'Alaska'], ['Pacific/Honolulu', 'Hawaii']].map(z => `<option value="${z[0]}">${z[1]}</option>`).join('')}</select></label>` : ''}
    <label class="c6">Paid through (for your records)<input type="date" id="mh_paid" value="${esc(h.paidThrough || '')}"></label><label class="c12">Note (only you see it)<input id="mh_note" maxlength="500" value="${esc(h.note || '')}"></label>
    ${typeof pvBoxLine === 'function' ? pvBoxLine(h, n) : ''}
    ${n ? '' : `<label class="c12 chk"><input type="checkbox" id="mh_paydel" data-old="${payDel ? 1 : 0}" ${payDel ? 'checked' : ''}>Delete button in report and then payments by type (cash, Visa, MC, Amex...)</label>`}</div>
    ${n ? `<p class="hint" style="margin:10px 0 0">A new owner gets a link to choose their password. Then they sign in and make logins for their general manager and employees. The Delete button in Payments by Type starts OFF; you can turn it on after adding the hotel.</p>`
      : `<p class="hint" style="margin:6px 0 0"><b>Delete button in Payments by Type</b> — On: the red DELETE button on Reports &rsaquo; Payments by Type is shown and works. Off: the button is hidden and the server refuses it. Nothing already saved is deleted, and turning it back on shows everything again. Only you (the master) see this switch; the hotel's own Setup cannot change it. Changing this switch asks for your <b>Master key</b>.</p>`}
    <div class="err" id="mh_err"></div><div class="mfoot">${n ? '' : `<button class="btn red" data-act="mHotelDel" data-id="${esc(h.id)}" style="margin-right:auto">Delete this hotel</button>`}<button class="btn" data-act="closeModal">Cancel</button><button class="btn green" data-act="mHotelSave" data-id="${esc(h.id || '')}">${n ? 'Add hotel' : 'Save'}</button></div></div></div>`;
}
// Master key (owner's rule, Dec 20 2026): a second secret that only the master knows. It is typed when a hotel's master switch
// (today: the Delete button on Payments by Type) is changed; the server checks it (hotel-dir.js /master/key and /master/hotelSave).
// PROTECTED CODE: do not change or remove without the owner's OK in so many words — see HANDOFF.md "Protected code".
let MKEYASK = '';
function mKeyBox() {
  const set = !!(M && M.mkSet);
  $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle">${set ? 'Change the Master key' : 'Make a Master key'}</div>
    <p class="hint">A Master key is a second password that only you know. You type it every time you turn a hotel's switch on or off (today: the Delete button in Payments by Type). It is kept hashed — nobody can read it — and changing it needs the current key.</p>
    <div class="grid">${set ? `<label class="c12">Current Master key<input id="mk_old" type="password" autocomplete="current-password"></label>` : ''}<label class="c12">New Master key (8 or more characters)<input id="mk_new" type="password" autocomplete="new-password"></label><label class="c12">New Master key again<input id="mk_new2" type="password" autocomplete="new-password"></label></div>
    <div class="err" id="mk_err"></div><div class="mfoot"><button class="btn" data-act="closeModal">Cancel</button><button class="btn green" data-act="mKeySave">Save</button></div></div></div>`;
  const f = $('#mk_old') || $('#mk_new'); if (f) f.focus();
}
async function mKeySave() {
  const old = $('#mk_old') ? $('#mk_old').value : '', n1 = $('#mk_new').value, n2 = $('#mk_new2').value, err = $('#mk_err');
  if (n1 !== n2) { err.textContent = 'The two new Master keys are not the same.'; return; }
  if (n1.length < 8) { err.textContent = 'Choose a Master key with at least 8 characters.'; return; }
  try { await api('/master/key', { old, new: n1 }); } catch (x) { err.textContent = x.message; return; }
  $('#modal').innerHTML = ''; await masterLoad(); toast('Master key saved.');
}
// Ask for the Master key before a per-hotel switch changes. Resolves to the typed key ('' if left empty) or null on Cancel.
async function askMasterKey() {
  MKEYASK = '';
  const yes = await askBox('Master key', `<p class="hint">Type your Master key to change this switch. If you have not made one yet, Cancel and use <b>Master key</b> at the top of the Hotels page.</p><div class="grid"><label class="c12">Master key<input id="mk_ask" type="password" autocomplete="current-password"></label></div>`, 'Continue');
  return yes ? MKEYASK : null;
}
// Save the Add/Edit hotel window. If the switch changed, the Master key is asked for and checked by the server.
async function mHotelSave(el) {
  const id = el.dataset.id, pd = $('#mh_paydel'), changing = !!id && !!pd && (pd.checked !== (pd.dataset.old === '1'));
  let mkey = '';
  if (changing) {
    const k = await askMasterKey(); if (k == null) return;   // Cancel: the Edit hotel window stays as it was
    mkey = k;
    if (!mkey) { const e = $('#mh_err'); if (e) e.textContent = 'Type your Master key to change this switch.'; return; }
  }
  const ex = !id && $('#mh_owner') ? $('#mh_owner').value : '', email = id ? '' : (ex || $('#mh_ownerEmail').value.trim());
  try {
    const r = await api('/master/hotelSave', id ? { id, name: $('#mh_name').value, paidThrough: $('#mh_paid').value, note: $('#mh_note').value, ...(pd ? { payDelete: pd.checked, ...(changing ? { mkey } : {}) } : {}) } : { name: $('#mh_name').value, ownerName: $('#mh_ownerName').value, ownerEmail: email, existingOwner: !!ex, template: $('#mh_template').value, tz: $('#mh_tz').value, paidThrough: $('#mh_paid').value, note: $('#mh_note').value });
    $('#modal').innerHTML = ''; await masterLoad(); if (r.link) linkBox('Hotel added. Send the owner their link', r, email); else if (r.existingOwner) toast('Hotel added. ' + r.existingOwner + ' can now open it (no new login was made).'); else toast('Saved.');
    if (!id && !r.link && !r.existingOwner && typeof pvNoLink === 'function') pvNoLink('Hotel added', r, email);   // privacy.js: a private hotel's link is only e-mailed
  } catch (x) { const e = $('#mh_err'); if (e) e.textContent = x.message; else toast(x.message, true); }
}
// Deleted hotels (Dec 2026): Delete this hotel only moves a hotel here for 180 days; Restore brings it back; Erase now (Master key + name) wipes it for good.
let BIN = [];
const binDay = t => new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
async function binShow() {
  const r = await api('/master/bin'); BIN = r.list || []; const old = $('#binlist'); if (old) old.remove();
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="binlist"><div class="mbox"><div class="mtitle">Deleted hotels</div>
    <p class="hint">A deleted hotel waits here for ${r.days} days. Nobody can open it or sign in to it. Restore brings it back exactly as it was. After ${r.days} days it is erased for good.</p>
    ${BIN.length ? BIN.map(b => `<div class="card" style="margin-bottom:10px"><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><div style="flex:1;min-width:200px"><b>${esc(b.name)}</b><br><span class="hint">Deleted on ${esc(binDay(b.deletedAt))} by ${esc(b.deletedBy || 'the master')}</span><br><span class="hint">Erased for good on <b>${esc(binDay(b.eraseOn))}</b></span></div><div class="acts"><button class="btn green" data-act="binRestore" data-id="${esc(b.id)}">Restore</button><button class="btn red" data-act="binErase" data-id="${esc(b.id)}">Erase now</button></div></div></div>`).join('') : '<div class="empty">No deleted hotels.</div>'}
    <div class="mfoot"><button class="btn" data-act="binClose">Close</button></div></div></div>`);
}
// Asks for the hotel's name (kind 'del' = move to Deleted hotels, 'erase' = erase for good, which also asks for the Master key).
let BINNAME = null;
function binNameBox(kind, id, name) {
  BINNAME = { kind, id, name }; const old = $('#binname'); if (old) old.remove();
  const del = kind === 'del';
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="binname"><div class="mbox sm"><div class="mtitle thin">${del ? 'Delete ' + esc(name) + '?' : 'Erase ' + esc(name) + ' for good?'}</div>
    ${del ? `<p><b>Nothing is erased.</b> ${esc(name)} moves to <b>Deleted hotels</b> and waits there for 180 days.</p><p class="hint">Everyone at it is signed out right now, and nobody can open it or sign in to it. Its guests, reservations, folios, logins and booking-site connection are all kept, so you can press <b>Restore</b> and it comes back exactly as it was. After 180 days it is erased for good.</p>`
      : `<p><b>This cannot be undone.</b> All of ${esc(name)}'s reservations, guests, folios, reports, setup and logins are wiped now, without waiting for the 180 days.</p><p class="hint">You will be asked for your Master key next.</p>`}
    <div class="grid"><label class="c12">Type the hotel's name exactly to continue<input id="bn_name" autocomplete="off" placeholder="${esc(name)}"></label></div><div class="err" id="bn_err"></div>
    <div class="mfoot"><button class="btn" data-act="binNameNo">Cancel</button><button class="btn red" data-act="binNameGo">${del ? 'Move to Deleted hotels' : 'Erase for good'}</button></div></div></div>`);
  $('#bn_name').focus();
}
async function binNameGo() {
  const b = BINNAME; if (!b) return; const t = $('#bn_name').value.trim(), err = $('#bn_err');
  if (t !== b.name) { err.textContent = 'The name did not match. Nothing was changed.'; return; }
  if (b.kind === 'del') {
    await api('/master/hotelDelete', { id: b.id, confirm: t }); const x = $('#binname'); if (x) x.remove(); $('#modal').innerHTML = ''; await masterLoad(); toast(b.name + ' moved to Deleted hotels. You can restore it for 180 days.'); return;
  }
  const k = await askMasterKey(); if (k == null) return;   // Cancel: the name window stays
  if (!k) { err.textContent = 'Type your Master key to erase.'; return; }
  try { await api('/master/binErase', { id: b.id, confirm: t, mkey: k }); } catch (x) { err.textContent = x.message; return; }
  const y = $('#binname'); if (y) y.remove(); await masterLoad(); await binShow(); toast(b.name + ' was erased for good.', true);
}
function mMailBox() {
  const m = M.mail;
  $('#modal').innerHTML = `<div class="mback"><div class="mbox"><div class="mtitle">E-mail settings</div><p class="hint">Hotel Desk sends "choose your password" and "forgot password" e-mails from this address. For Gmail: use an <b>app password</b> (myaccount.google.com/apppasswords), not your normal password.</p><div class="grid"><label class="c6">Send from (e-mail address)<input id="mm_user" type="email" value="${esc(m.user)}" maxlength="120"></label><label class="c6">App password ${m.hasPass ? '(saved; blank = keep)' : ''}<input id="mm_pass" type="password" autocomplete="new-password"></label><label class="c6">Sender name<input id="mm_fromName" value="${esc(m.fromName)}" maxlength="60"></label><label class="c3">Mail server<input id="mm_host" value="${esc(m.host)}"></label><label class="c3">Port<input id="mm_port" value="${esc(m.port)}"></label></div><div class="err" id="mm_err"></div><div class="mfoot"><button class="btn" data-act="closeModal">Close</button><button class="btn" data-act="mMailTest">Save and send me a test</button><button class="btn green" data-act="mMailSave">Save</button></div></div></div>`;
}

/* ---------- the frame ---------- */
/* ---------- Switched-off features (hidden unless the hotel has data) ----------
   No hotel uses Groups or Packages today, so the screens do not offer them: not in the menus, the Home tiles, the quick-link editor,
   the Setup home, the Reports list or the two report tables. The code and the server still work. A hotel that already has a group or a
   package sees everything again by itself. To switch a feature back on for everybody, make its check return true (one line each).
   The crib / rollaway fee and "keep a late-arrival booking" settings are handled the same way in rules.js (RU_RETIRED). */
const usesGroups = () => !!(S && (S.groups || []).length);                         // any group, past or cancelled too (its history must stay reachable)
const usesPackages = () => !!(S && ((S.config || {}).packages || []).length);
const NAV = [['home', 'Home'], ['tape', 'Tape Chart'], ['arrivals', 'Arrivals'], ['inhouse', 'In House'], ['departures', 'Departures'], ['groups', 'Groups'], ['companies', 'Companies'], ['hk', 'Housekeeping'], ['reports', 'Reports'], ['setup', 'Setup']];
function render() {
  if (S && view && view.name) uxNote('screen', view.name + (view.name === 'setup' && view.setup ? '/' + view.setup : view.name === 'reports' && view.rep ? '/' + view.rep : ''));
  if (!S || drawing) return;
  const hk = isHkRole(); if (hk && view.name !== 'wo') view.name = 'hk';
  const nav = NAV.filter(n => hk ? n[0] === 'hk' : (n[0] !== 'setup' || can('setup')) && (n[0] !== 'groups' || usesGroups()));
  if (!can('setup') && view.name === 'setup') view.name = 'home';
  if (view.name === 'members' && !rwOn()) view.name = 'home';
  const keep = $('main') ? $('main').scrollTop : 0, keepX = $('main') ? $('main').scrollLeft : 0, focusId = document.activeElement && document.activeElement.id;
  // boxes that scroll by themselves (the Tape Chart and its side list, wide tables): the same screen drawn again keeps their place too
  const SCR = 'main .wrap, main .tside', vkey = [view.name, view.setup || '', view.rep || '', view.repStage || ''].join('|'), inner = render.vkey === vkey ? [...document.querySelectorAll(SCR)].map(el => [el.scrollTop, el.scrollLeft]) : null;
  drawing = true; try { paint(hk, nav); } finally { drawing = false; }
  $('main').scrollTop = keep; $('main').scrollLeft = keepX; render.vkey = vkey;
  if (inner) { const now = document.querySelectorAll(SCR); if (now.length === inner.length) now.forEach((el, i) => { if (inner[i][0]) el.scrollTop = inner[i][0]; if (inner[i][1]) el.scrollLeft = inner[i][1]; }); }
  if (focusId && $('#' + focusId)) { const el = $('#' + focusId); el.focus(); if (el.setSelectionRange && el.type === 'text') el.setSelectionRange(el.value.length, el.value.length); }
  if (view.name === 'reports' && view.rep === 'paytype' && typeof payLoad === 'function') payLoad(true);   // the Payments screen (paylist.js), not a printable sheet
  else if (view.name === 'reports' && view.rep && view.repStage === 'result') drawReport();
  if (view.name === 'reports' && view.repStage !== 'options' && view.repStage !== 'result') repFilter();
  if (view.name === 'reports' && view.rep && view.repStage === 'options') fillShiftUsers();
  hbSync();
}
const IC_PERSON = '<svg class="ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>';
const IC_BUILD = '<svg class="ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3"/></svg>';
// Every screen that goes in <main>. Home has no "ios" class on <main>, so the iOS look in style.css can never reach it.
const VIEWS = () => ({ home: vHome, tape: vTape, arrivals: vArrivals, inhouse: vInHouse, departures: vDepartures, hk: isHkRole() && typeof vHkSimple === 'function' ? vHkSimple : vHk, wo: vWo, reports: vReports, setup: vSetup, find: vFind, dnr: vDnr, lf: vLf, members: vMembers, groups: vGroups, companies: vCompanies, stats: vStats, channels: vChannels, gmsg: typeof vGmsg === 'function' ? vGmsg : vHome, owner: typeof vOwner === 'function' ? vOwner : vHome });
function paint(hk, nav) {
  if (typeof phOn === 'function') { const on = phOn(); document.body.classList.toggle('phone', on); if (on) return phPaint(); }   // the simple Phone screens (phone.js)
  const it = (label, attr) => `<a href="#" ${attr}>${label}</a>`, N = (v, label) => it(label, `data-nav="${v}"`), A = (a, label, x) => it(label, `data-act="${a}" ${x || ''}`);
  const menu = (name, items, cls) => `<div class="menu ${cls || ''}"><button type="button">${name}</button><div class="drop">${items.filter(Boolean).join('')}</div></div>`;
  const help = '<button type="button" data-as="help">Help</button>';
  const menus = hk ? '<button type="button" class="on" data-nav="hk">Housekeeping</button>' + help : `<button type="button" data-nav="home" class="${view.name === 'home' ? 'on' : ''}">Home</button>` +
    menu('Find', [A('findOpen', 'Reservation'), A('findOpen', 'Guest Profile'), N('companies', 'Company Profile'), N('companies', 'Direct Bill Account'), usesGroups() && N('groups', 'Group Master')]) +
    menu('View', [N('inhouse', 'In House'), N('arrivals', 'Arrivals'), N('departures', 'Departures'), N('departures', "Today's Checked Out Guests"), N('stats', 'Quick Statistics'), A('repGo', 'Future Availability', 'data-rep="future"'), N('companies', 'Company Profiles'), A('repGo', 'Night Audit', 'data-rep="stats"'), canAudit() && it('Night Audit History', 'data-ah="open"')]) +
    menu('Create', [A('newRes', 'Reservation'), A('walkIn', 'Walk-In'), aiOn() && it('AI Check-in (photo of ID)', 'data-aa="open"'), boss() && it('Catch up from a report (AI)', 'data-cu="open"'), A('coNew', 'Company Profile'), A('coNew', 'Direct Bill Account'), usesGroups() && A('grpNew', 'Group Master')]) +
    menu('Manage', [A('shift', 'Cashier Shift' + (S.shift ? ' (open)' : '')), A('repGo', 'No Show Reservations', 'data-rep="noshow"'), N('hk', 'Housekeeping Center'), N('wo', 'Work Orders'), N('lf', 'Lost and Found'), A('grocery', 'Grocery Cash Drawer'), A('blockNew', 'Room Blocking'), dnrOn() && N('dnr', 'Do Not Rent List'), rwOn() && N('members', 'Rewards Members'), boss() && usesPackages() && A('setupGo', 'Packages', 'data-tab="packages"'), boss() && N('setup', 'Hotel Configuration'), boss() && A('setupGo', 'Manage Rates', 'data-tab="rates"'), boss() && A('setupGo', 'Logins', 'data-tab="users"'), boss() && it('Channels', 'data-ca="chGo" data-tab="chan"'), boss() && it('Booking Requests', 'data-ca="chGo" data-tab="req"'), boss() && '<a href="/office/" target="_blank" rel="noopener">Back Office (cash book)</a>', typeof gmOn === 'function' && gmOn() && it('Guest Messages' + gmBadge(), 'data-gm="open"'), N('tape', 'Tape Chart')]) +
    (boss() ? `<button type="button" data-ca="chGo" data-tab="rooms" class="${view.name === 'channels' ? 'on' : ''}" title="OTA and hotel website">Online</button>` : '') +
    menu('Run', [typeof asOn === 'function' && asOn() && it('💬 Ask Hotel Desk', 'data-as="open"'), N('reports', 'Reports'), typeof ownCan === 'function' && ownCan() && N('owner', 'All my hotels (owner view)'), A('acOpen', 'Before-audit check'), canAudit() && A('nightAudit', 'Night Audit'), canAudit() && it('Night Audit History', 'data-ah="open"')]) + help;
  $('#app').innerHTML = `<header class="${hk ? 'hkbar' : ''}"><div class="brand"><img src="icon.png" alt="">${esc(S.config.name)}</div><nav class="menus">${menus}</nav>
    <div class="hright">${S.me.master ? (mhLoad(), menu('⇄ All hotels', [mhLinks('a', ''), A('mClose', '◀ Hotel list (master page)', 'class="mhall"')], 'hotelsw')) : (S.me.hotels || []).length > 1 ? menu('⇄ Switch hotel', S.me.hotels.map(h => h.current ? `<a href="#" class="on" aria-current="true">✓ ${esc(h.name)}</a>` : A('switchHotel', esc(h.name), 'data-h="' + esc(h.id) + '"')), 'hotelsw') : ''}${typeof phBackBtn === 'function' ? phBackBtn() : ''}${typeof nfBell === 'function' ? nfBell() : ''}${hk ? '' : '<span class="rj"><input id="roomJump" placeholder="Room #" autocomplete="off" aria-label="Room number"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg></span><input class="find" id="find" placeholder="Find guest or conf. #">'}
    ${menu(IC_PERSON + ' ' + esc(S.me.name), [A('myPw', 'My password'), ...(typeof pnMenuItem === 'function' ? pnMenuItem() : []), ...(typeof phMenuItems === 'function' ? phMenuItems() : []), A('logout', 'Logout')], 'user')}<span class="bdate">${esc(dshort(B()))}</span>${hk ? '<button type="button" class="btn sm hklogout" data-act="logout">Logout</button>' : ''}</div></header>
    <main class="${view.name === 'home' || !VIEWS()[view.name] ? '' : 'ios'}">${typeof pvStrip === 'function' ? pvStrip() : ''}${trialBanner()}${rcBanner()}${remBar()}${oweBar()}${view.name === 'home' && typeof pvSteps === 'function' ? pvHelpAsk() + (typeof sgCard === 'function' ? sgCard() : pvSteps()) : ''}<div class="hline">${IC_BUILD}<span>${esc(S.config.name)}</span>${view.name === 'home' && typeof wxBar === 'function' ? wxBar() : ''}<button type="button" class="hlpline" data-as="help">❓ Help</button></div>${(VIEWS()[view.name] || vHome)()}</main>`;
}

/* ---------- Home ---------- */
// Every tile that can sit on Home: key -> [attributes, icon, label, who]. who 'boss' = owner or manager only (hidden for everyone else).
const TILES = {
  shift: ['data-act="shift"', '$', 'Cashier<br>Shift'], arrivals: ['data-nav="arrivals"', '🛎', 'View<br>Arrivals'], inhouse: ['data-nav="inhouse"', '🧳', 'In House<br>List'], departures: ['data-nav="departures"', '🚗', 'View Departures<br>List'],
  stats: ['data-nav="stats"', '📊', 'Quick<br>Statistics'], tape: ['data-nav="tape"', '▦', 'Tape<br>Chart'], hk: ['data-nav="hk"', '🧹', 'Housekeeping<br>Center'], newres: ['data-act="newRes"', '＋', 'Create<br>Reservation'],
  walkin: ['data-act="walkIn"', '🚶', 'Walk-In'], find: ['data-act="findOpen"', '👤', 'Find<br>Guest'], blocking: ['data-act="blockNew"', '⛔', 'Room<br>Blocking'], groups: ['data-nav="groups"', '👥', 'Group<br>Master'],
  companies: ['data-nav="companies"', '🏢', 'Company<br>Profiles'], reports: ['data-nav="reports"', '📄', 'Reports'],
  nightaudit: ['data-act="nightAudit"', '🌙', 'Night<br>Audit', 'boss'], future: ['data-act="repGo" data-rep="future"', '📅', 'Future<br>Availability'], dnr: ['data-nav="dnr"', '🚫', 'Do Not Rent<br>List'],
  findres: ['data-act="findOpen"', '🔎', 'Find<br>Reservation'], config: ['data-nav="setup"', '⚙', 'Hotel<br>Configuration', 'boss'], rates: ['data-act="setupGo" data-tab="rates"', '💲', 'Manage<br>Rates', 'boss'],
  packages: ['data-act="setupGo" data-tab="packages"', '🎁', 'Packages', 'boss'], logins: ['data-act="setupGo" data-tab="users"', '🔑', 'Logins', 'boss'], cancellations: ['data-act="repGo" data-rep="cancel"', '✖', 'Cancellation<br>List'],
  flash: ['data-act="repGo" data-rep="flash"', '☀', 'Manager<br>Flash'], ownerview: ['data-act="repGo" data-rep="ownerview"', '📱', 'Owner<br>View', 'boss'], lostfound: ['data-nav="lf"', '🎒', 'Lost and<br>Found'],
  arrrep: ['data-act="repGo" data-rep="arrivals"', '📋', 'Arrival List<br>Report'], workorders: ['data-nav="wo"', '🔧', 'Work<br>Orders'],
  grocery: ['data-act="grocery"', '🛒', 'Grocery<br>Cash Drawer']
};
const QL_DEFAULT = ['shift', 'arrivals', 'inhouse', 'departures', 'tape', 'hk', 'newres', 'walkin', 'grocery', 'blocking', 'groups', 'reports'];   // Dec 14 2026 (owner): Quick Statistics, Find Guest and Company Profiles came off the standard set (still in the menus and under EDIT) to make room for the two AI tiles
const qlSaved = () => (S.config.quickLinks && S.config.quickLinks.length ? S.config.quickLinks : QL_DEFAULT).filter(k => TILES[k]);
const tileOff = k => (k === 'groups' && !usesGroups()) || (k === 'packages' && !usesPackages());   // a switched-off feature's tile
const quickKeys = () => qlSaved().filter(k => (TILES[k][3] !== 'boss' || boss()) && (k !== 'dnr' || dnrOn()) && !tileOff(k));   // tiles a role cannot use (or a switched-off feature) are hidden
const tileName = k => TILES[k][2].replace(/<br>/g, ' ');
function vHome() {
  const s = S.stats, d = B(), hr = new Date().getHours(), hello = hr < 12 ? 'Good Morning' : hr < 18 ? 'Good Afternoon' : 'Good Evening';
  const types = S.config.types.map(t => ({ t, n: availOfType(t.code, d, addDays(d, 1)) })).sort((a, b) => b.n - a.n);
  const dirtyVacant = S.config.rooms.filter(r => !inRoom(r.no) && cond(r.no) === 'D').length, arrToday = s.checkedIn + s.arrivalsLeft;
  const outToday = S.res.filter(r => r.status === 'out' && r.depart === d).length;
  const T = k => { const t = TILES[k]; return `<button class="tile" ${t[0]}><span class="ic">${typeof l2Icon === 'function' ? l2Icon(k, t[1]) : t[1]}</span><span>${t[2]}</span></button>`; };
  // Every number on the home screen is a shortcut: one click (or Enter) opens the list behind it (stayovers -> In House, vacant -> Tape Chart ...).
  const GO = { arrivals: 'the arrivals list', inhouse: 'the In House list', departures: 'the departures list', tape: 'the Tape Chart', hk: 'Housekeeping', stats: 'Quick Statistics' };
  const go = k => `data-nav="${k}" role="link" tabindex="0" title="Open ${GO[k]}"`;
  const wkDue =S.res.filter(r => r.status === 'inhouse' && r.wkDue && r.depart <= addDays(d, 1));
  return `${typeof phBanner === 'function' ? phBanner() : ''}${wkDue.length ? `<div class="err" id="wkDue" role="alert" style="margin:8px 0">Weekly guest due out \u2014 room is booked next: ${wkDue.map(r => esc(r.room + ' ' + r.last)).join(', ')}</div>` : ''}${aiHomeBar()}<div class="tiles">${typeof aiHomeTiles === 'function' ? aiHomeTiles() : ''}${quickKeys().map(T).join('')}</div>
  <div class="band">${boss() ? '<button class="btn sm blue qledit" data-act="qlEdit">EDIT</button>' : ''}<div class="greet">${hello},<br>${esc(String(S.me.name).split(' ')[0])}!</div>
    <div class="bigs"><div ${go('stats')}><b>${s.occ}%</b><span>Today's Occupancy</span></div><div ${go('stats')}><b>${money(s.adr)}</b><span>Expected ADR</span></div></div>
    <div class="trio"><div ${go('arrivals')}><b>${arrToday}</b><span>Total Arrivals Today</span></div><div ${go('inhouse')}><b>${s.checkedIn}</b><span>Check Ins Completed</span></div><div ${go('arrivals')}><b>${s.arrivalsLeft}</b><span>Check Ins Remaining</span></div></div>
    <div class="trio"><div ${go('departures')}><b>${s.dueOut + outToday}</b><span>Total Departures Today</span></div><div ${go('hk')}><b>${dirtyVacant}</b><span>Vacant/Dirty Rooms Remaining</span></div><div ${go('tape')}><b>${s.vacant}</b><span>Total Rooms Available</span></div></div>
    <div class="stack">${[[s.arrivalsLeft, '#1c1c1c', 'check ins', 't', 'arrivals'], [s.stayovers, '#6b6b6b', 'stayovers', 'b', 'inhouse'], [s.dueOut, '#d97706', 'departures', 't', 'departures'], [s.vacant, '#4a4a4a', 'vacant', 'b', 'tape'], [s.ooo, 'var(--red)', 'OOO', 't', 'tape']].map(x => `<div class="seg" ${go(x[4])} style="flex:${x[0]} 1 0"><span class="sl">${x[3] === 't' ? x[2] : ''}</span><div class="sb" style="background:${x[1]}">${x[0]}</div><span class="sl">${x[3] === 'b' ? x[2] : ''}</span></div>`).join('')}</div></div>
  <div class="availrow"><div class="availtot" ${go('tape')}><b>${s.vacant}</b><span>Available</span></div>${types.map(x => `<div class="availtype" ${go('tape')}><span>${esc(x.t.code)}<br>${money(rateFor(x.t.code, d))}</span><b>${x.n}</b></div>`).join('')}</div>`;
}
function vStats() {
  const s = S.stats, d = B(), act = active(), inh = act.filter(r => r.status === 'inhouse'), arr = act.filter(r => r.status === 'reserved' && r.arrive <= d);
  const gtd = arr.filter(r => !/6 PM/.test(r.guarantee || '')).length, occOf = k => S.config.rooms.filter(r => cond(r.no) === k && inRoom(r.no)).length, vacOf = k => S.config.rooms.filter(r => cond(r.no) === k && !inRoom(r.no)).length;
  const today0 = new Date(); today0.setHours(0, 0, 0, 0); const madeToday = S.res.filter(r => r.created >= today0.getTime()).length, cxlToday = S.res.filter(r => r.status === 'cancelled' && r.cxlAt >= today0.getTime()).length;
  const row = (a, b, c) => `<tr><td>${a}</td><td class="num">${b}</td>${c === undefined ? '' : `<td class="num">${c}</td>`}</tr>`;
  return `<h1>Hotel Quick Stats: ${esc(dlong(d))}</h1><div class="statgrid">
  <div><h2>Property Availability</h2><div class="wrap"><table><tr><th class="num">Avail</th><th class="num">Rooms Sold</th><th class="num">OOO</th><th class="num">Total Rooms</th></tr><tr><td class="num">${s.vacant}</td><td class="num">${s.sold}</td><td class="num">${s.ooo}</td><td class="num">${s.total}</td></tr></table></div>
    <h2>Room Types / Availability / Rates</h2><div class="wrap"><table><tr><th>Type</th><th class="num">Avail</th><th class="num">Rooms Sold</th><th class="num">OOO</th><th class="num">Total Rooms</th><th class="num">Rate</th></tr>${S.config.types.map(t => { const rooms = S.config.rooms.filter(r => r.type === t.code); return `<tr><td><b>${esc(t.code)}</b></td><td class="num">${availOfType(t.code, d, addDays(d, 1))}</td><td class="num">${inh.filter(r => r.type === t.code).length}</td><td class="num">${rooms.filter(r => isOOO(r.no, d)).length}</td><td class="num">${rooms.length}</td><td class="num">${money(rateFor(t.code, d))}</td></tr>`; }).join('')}</table></div></div>
  <div><h2>Room Status</h2><div class="wrap"><table><tr><th>Rooms</th><th class="num">Count</th></tr>${row('Total Rooms:', s.total)}${row('Due Out Rooms:', s.dueOut)}${row('Out of Order Rooms:', s.ooo)}${row('Stayover Rooms:', s.stayovers)}${row('Vacant Rooms:', s.vacant)}${row('Guaranteed Arrivals:', gtd)}${row('Non-Guaranteed Arrivals:', arr.length - gtd)}${row('Total Arrivals:', arr.length)}${row('Rooms Available to Sell:', S.config.types.reduce((n, t) => n + Math.max(0, availOfType(t.code, d, addDays(d, 1))), 0))}</table></div>
    <h2>Guests</h2><div class="wrap"><table><tr><th>Guests</th><th class="num">Adults</th><th class="num">Children</th></tr>${row('In House:', s.adults, s.children)}${row('Reserved:', arr.reduce((n, r) => n + (r.adults || 0), 0), arr.reduce((n, r) => n + (r.children || 0), 0))}</table></div></div>
  <div><h2>Housekeeping</h2><div class="wrap"><table><tr><th>Housekeeping</th><th class="num">Occupied</th><th class="num">Vacant</th></tr>${row('Dirty:', occOf('D'), vacOf('D'))}${row('Clean:', occOf('C'), vacOf('C'))}</table></div>
    <h2>Today's Activity</h2><div class="wrap"><table><tr><th></th><th class="num">Count</th></tr>${row('New Reservations:', madeToday)}${row('Cancellations:', cxlToday)}${row('Checked In Today:', s.checkedIn)}</table></div>
    <h2>Statistics</h2><div class="wrap"><table><tr><th></th><th class="num">Today</th></tr>${row('Occupancy % with OOO:', s.occAll + '%')}${row('Occupancy % w/o OOO:', s.occ + '%')}${row('ADR:', money(s.adr))}${row('Rev PAR:', money(s.revpar))}</table></div></div></div>
  <div class="acts" style="margin-top:14px"><button class="btn sm" data-act="findOpen">Find Guest</button><button class="btn sm" data-act="newRes">Create Reservation</button><button class="btn sm" data-act="walkIn">Walk-In</button>${usesGroups() ? '<button class="btn sm" data-nav="groups">Find Group Master</button>' : ''}</div>`;
}

/* ---------- Tape chart ---------- */
let UREG = null;   // the last /account/users answer (Setup > Logins)
const TAPEH = {};   // Tape Chart history per start day
// Booking site badge on tape chart bars (Dec 10): B = Booking.com, E = Expedia group, A = Airbnb, WEB = the hotel's own website, OTA = any other booking site.
function otaOf(r) {
  if (!r || !(r.channel || r.market === 'OTA')) return null;
  const n = String(r.otaName || r.source || '').trim(), t = n.toLowerCase();
  if (r.channel === 'web') return { k: 'wb', s: 'WEB', n: 'Hotel website' };
  if (/booking/.test(t)) return { k: 'bk', s: 'B', n: 'Booking.com' };
  if (/expedia|hotels\.com|vrbo|orbitz|travelocity|hotwire/.test(t)) return { k: 'ex', s: 'E', n: n || 'Expedia' };
  if (/airbnb/.test(t)) return { k: 'ab', s: 'A', n: 'Airbnb' };
  return { k: 'ot', s: 'OTA', n: n || 'Booking site' };
}
const otaTag = r => { const o = otaOf(r); return o ? `<i class="ota ${o.k}" title="${esc(o.n)}">${o.s}</i>` : ''; };
function vTape() {
  const days = []; for (let i = 0; i < 14; i++) days.push(addDays(view.tapeStart, i));
  const end = addDays(view.tapeStart, 14);
  const rooms = S.config.rooms.filter(r => !view.floor || r.floor === view.floor);
  const floors = [...new Set(S.config.rooms.map(r => r.floor))].sort();
  // Older weeks: past stays come from /tapehist (cached per start day), so the chart shows who stayed where, up to a year back.
  if (view.tapeStart < addDays(B(), -2) && !TAPEH[view.tapeStart]) { TAPEH[view.tapeStart] = { res: [] }; api('/tapehist?from=' + view.tapeStart + '&to=' + end).then(x => { TAPEH[view.tapeStart] = x; if (view.name === 'tape') render(); }).catch(() => { delete TAPEH[view.tapeStart]; }); }
  const have = new Set(S.res.map(r => r.id)), old = ((TAPEH[view.tapeStart] || {}).res || []).filter(r => !have.has(r.id));
  const shown = S.res.concat(old).filter(r => r.room && r.status !== 'cancelled' && r.status !== 'noshow');
  const rows = rooms.map(rm => {
    let tds = '', i = 0;
    while (i < days.length) {
      const d = days[i]; const r = shown.find(x => x.room === rm.no && x.arrive <= d && d < x.depart && (x.status !== 'out' || d < B())) || (d === B() ? null : null);
      const blk = !r && S.blocks.find(b => b.room === rm.no && b.start <= d && d <= b.end);
      if (r) { let n = 0; while (i + n < days.length && days[i + n] < r.depart) n++; const cls = r.status === 'inhouse' ? (r.depart <= B() ? 'due' : 'inhouse') : r.status; const o = otaOf(r); tds += `<td colspan="${n}"><button class="tbar ${cls}" data-act="openRes" data-id="${r.id}" title="${esc(gname(r))} · ${dshort(r.arrive)} to ${dshort(r.depart)}${o ? ' · ' + esc(o.n) : ''}">${otaTag(r)}${esc(gname(r))}</button></td>`; i += n; }
      else if (blk) { let n = 0; while (i + n < days.length && days[i + n] <= blk.end) n++; tds += `<td colspan="${n}"><span class="tbar ooo" title="${esc(blk.reason)}">Out of order${blk.reason ? ': ' + esc(blk.reason) : ''}</span></td>`; i += n; }
      else { tds += `<td class="${d >= B() ? 'free' : ''}" ${d >= B() ? `data-act="newRes" data-room="${esc(rm.no)}" data-date="${d}"` : ''}></td>`; i++; }
    }
    return `<tr><td class="rm"><a href="#" data-act="newRes" data-room="${esc(rm.no)}" data-date="${B()}">${esc(rm.no)}</a>${wrench(rm.no)}</td><td class="ty">${esc(rm.type)}</td><td class="cd">${condChip(rm.no)}</td>${tds}</tr>`;
  }).join('');
  const un = active().filter(r => !r.room && r.arrive < end).sort((a, b) => a.arrive.localeCompare(b.arrive));
  const byDay = {}; for (const r of un) (byDay[r.arrive] = byDay[r.arrive] || []).push(r);
  return `<h1 class="pgt">Tape Chart</h1><div class="bar"><span class="hint">Start Date:</span><input type="date" id="tapeDate" value="${view.tapeStart}"><button class="btn sm blue" data-act="tapeToday">TODAY</button><button class="btn sm" data-act="tapeMove" data-n="-7">◀ Week</button><button class="btn sm" data-act="tapeMove" data-n="7">Week ▶</button>
    <select id="tapeFloor"><option value="">All floors</option>${floors.map(f => `<option ${view.floor === f ? 'selected' : ''} value="${esc(f)}">Floor ${esc(f)}</option>`).join('')}</select><span class="flex"></span><button class="btn sm red" data-act="blockNew">Room Blocking…</button></div>
  <div class="tapewrap"><div class="wrap" style="max-height:calc(100vh - 200px);flex:1"><table class="tape"><tr><th class="c1">Room #</th><th class="c2">Type</th><th class="c3">Housekeeping</th>${days.map(d => { const dt = new Date(d + 'T00:00:00Z'); const we = [5, 6].includes(dt.getUTCDay()); return `<th class="${we ? 'we' : ''} ${d === B() ? 'td' : ''}">${dt.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short' })}.<br>${dt.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })}</th>`; }).join('')}</tr>${rows}</table></div>
  <aside class="tside"><h3>Overview</h3>
    <div class="lgt">Guest bars (on the dates)</div>
    <div class="lg"><span class="tbar sw inhouse">Smith</span>Guest is staying (in house)</div><div class="lg"><span class="tbar sw reserved">Jones</span>Booked, not arrived yet</div><div class="lg"><span class="tbar sw due">Lee</span>Leaving today</div><div class="lg"><span class="tbar sw out">Patel</span>Already checked out</div><div class="lg"><span class="tbar sw ooo">Out of order</span>Room out of order</div>
    <div class="lgt">Booking sites (badge on the bar)</div>
    <div class="lg"><i class="ota bk">B</i><span>Booking.com</span></div><div class="lg"><i class="ota ex">E</i><span>Expedia, Hotels.com, Vrbo</span></div><div class="lg"><i class="ota ab">A</i><span>Airbnb</span></div><div class="lg"><i class="ota wb">WEB</i><span>Hotel website</span></div><div class="lg"><i class="ota ot">OTA</i><span>Other booking site</span></div>
    <div class="lgt">Room cleaning (next to the room number)</div>
    <div class="lg">${condChipStatic('C')}<span>Clean – ready to rent</span></div><div class="lg">${condChipStatic('D')}<span>Needs cleaning</span></div>
    <p class="hint">Tip: click an empty day to book that room.</p>
    <h3>Auto-assign rooms</h3><div class="optbox"><label for="optDate" class="hint">Start Date:</label><input type="date" id="optDate" value="${esc(view.optDate || B())}"><button class="btn blue" data-act="optRun">RUN</button></div><p class="hint opthint">Gives a room to every reservation that doesn't have one yet, starting from this date.</p>
    <h3>Unassigned Reservations</h3>${un.length ? Object.keys(byDay).sort().map(d => `<div class="uday">Arrival Date: ${new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' })}</div>` + byDay[d].map(r => `<a href="#" class="un" data-act="openRes" data-id="${r.id}"><span>${otaTag(r)}${esc(gname(r))}</span><span>${esc(r.type)}</span><span>${nights(r.arrive, r.depart)}</span></a>`).join('')).join('') : '<p class="hint">None.</p>'}</aside></div>`;
}

/* ---------- Lists: Arrivals, In House and Departures share one builder ---------- */
const byName = (a, b) => gname(a).localeCompare(gname(b));   // also used by the reports
const dmdy = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
const balTxt = c => c < 0 ? '(' + money(-c) + ')' : money(c);   // negative balances in parentheses
const condWord = r => r.room ? ({ C: 'Clean', D: 'Dirty' })[cond(r.room)] || '' : '';
const condBadge = r => r.room ? ({ C: '<span class="badge g">Clean</span>', D: '<span class="badge r">Dirty</span>' })[cond(r.room)] || '' : '';
// Every column the three list screens can show: heading, sort value, kind (text | num | room) and cell HTML.
const LC = {
  guest: { head: 'Guest Name', val: gname, cell: r => `${otaTag(r)}<b>${esc(gname(r))}</b>${r.vip ? ' <span class="badge a">VIP</span>' : ''}${r.pc && r.status === 'reserved' ? ' <span class="badge g" title="The guest sent their details online">Pre-checked in</span>' : ''}${aiBadge(r)}${idBadge(r)}` },
  city: { head: 'City', val: r => r.city || '', cell: r => esc(r.city) },
  zip: { head: 'Postal Code', val: r => r.zip || '', cell: r => esc(r.zip) },
  gtd: { head: 'Guarantee', val: r => gtdTxt(r.guarantee), cell: r => esc(gtdTxt(r.guarantee)) },
  nights: { head: '# Nights', kind: 'num', val: r => nights(r.arrive, r.depart), cell: r => nights(r.arrive, r.depart) },
  room: { head: 'Room #', kind: 'room', val: r => r.room || '', cell: r => r.room ? `<b>${esc(r.room)}</b>` : '<span class="badge r">None</span>' },
  type: { head: 'Type', val: r => r.type || '', cell: r => esc(r.type) },
  cond: { head: 'Condition', val: condWord, cell: condBadge },
  rate: { head: 'Rate Plan', val: r => r.pkg || 'BAR', cell: r => esc(r.pkg || 'BAR') },
  company: { head: 'Company Profile Name', val: r => r.company || '', cell: r => esc(r.company) },
  group: { head: 'Group Name', val: r => r.groupName || '', cell: r => esc(r.groupName) },
  conf: { head: 'Conf. #', val: r => r.conf || '', cell: r => esc(r.conf) },
  arrive: { head: 'Arrival', val: r => r.arrive || '', cell: r => dshort(r.arrive) },
  depart: { head: 'Departure', val: r => r.depart || '', cell: r => dshort(r.depart) },
  pay: { head: 'Payment Type', val: r => r.payType || '', cell: r => esc(r.payType) },
  rewards: { head: 'Rewards', val: r => rwTierOf(r), cell: r => esc(rwTierOf(r)) },
  bal: { head: 'Balance', kind: 'num', val: r => S.bal[r.id] || 0, cell: r => balTxt(S.bal[r.id] || 0) },
};
// o: {title (escaped), empty, rows, cols (keys of LC), sort {col, dir} (the default), dateRow (optional HTML)}.
// view.listSort (set by clicking a heading) wins over the default while its column is on this screen.
function listScreen(o) {
  const all = o.rows, q = view.q.trim().toUpperCase();
  let list = q ? all.filter(r => (gname(r) + ' ' + r.conf + ' ' + (r.room || '') + ' ' + (r.company || '')).toUpperCase().includes(q)) : all;
  const s = view.listSort && o.cols.includes(view.listSort.col) ? view.listSort : o.sort, L = LC[s.col];
  const cmp = (x, y) => L.kind === 'num' ? x - y : String(x).localeCompare(String(y), 'en', L.kind === 'room' ? { numeric: true } : undefined);
  list = list.slice().sort((a, b) => { const c = cmp(L.val(a), L.val(b)); return s.dir === 'desc' ? -c : c; });
  const guests = list.reduce((n, r) => n + (r.adults || 0) + (r.children || 0), 0);
  const th = k => { const c = LC[k], on = s.col === k; return `<th class="sortable${c.kind === 'num' ? ' num' : ''}" data-act="listSort" data-col="${k}">${c.head} <span class="sarr${on ? ' on' : ''}">${on ? (s.dir === 'desc' ? '▼' : '▲') : '⇅'}</span></th>`; };
  const table = `<div class="wrap"><table class="lst"><tr>${o.btn ? '<th></th>' : ''}${o.cols.map(th).join('')}</tr>${list.map(r => `<tr class="click" data-act="openRes" data-id="${r.id}">${o.btn ? `<td class="lst-btn">${o.btn(r)}</td>` : ''}${o.cols.map(k => `<td class="${LC[k].kind === 'num' ? 'num' : ''}">${LC[k].cell(r)}</td>`).join('')}</tr>`).join('')}</table></div>`;
  return `<h1 class="pgt-c">${o.title}</h1>` + (all.length ? '' : `<div class="lst-empty">${esc(o.empty)}</div>`) + (o.dateRow || '') +
    `<div class="lst-bar"><span>Guest Count: <b>${guests}</b></span><span>Room Count: <b>${list.length}</b></span><span class="flex"></span><button type="button" class="btn sm blue" data-act="printList">PRINT</button><label class="lst-q">Quick Search: <input id="q" value="${esc(view.q)}"></label></div>` +
    table;
}
// The date row above Arrivals and Departures: ◀ [date] ▶ UPDATE. Enter in the date box also applies it.
const listDateRow = (label, day) => `<div class="lst-date"><span class="lst-lbl">${label}</span><button class="btn sm" data-act="listDateStep" data-n="-1" title="Previous day">◀</button><input type="date" id="listDate" value="${esc(day)}" style="width:180px"><button class="btn sm" data-act="listDateStep" data-n="1" title="Next day">▶</button><button class="btn sm blue" data-act="listDateGo">UPDATE</button></div>`;
// The business date shows what is due now; any other date shows the bookings for that date.
const withRw = cols => rwOn() ? cols.flatMap(k => k === 'guest' ? ['guest', 'rewards'] : [k]) : cols;
const vArrivals = () => {
  const day = view.listDate || B(), today = day === B();
  const rows = S.res.filter(r => today ? r.status === 'reserved' && r.arrive <= B() : r.arrive === day && ['reserved', 'inhouse', 'out'].includes(r.status));
  return listScreen({ title: 'Arrivals: ' + esc(dmdy(day)), empty: 'No scheduled arrivals found.', rows, cols: withRw(['guest', 'city', 'zip', 'gtd', 'nights', 'room', 'type', 'cond', 'rate', 'company', 'group', 'conf']), sort: { col: 'guest', dir: 'asc' }, dateRow: listDateRow('Arrival Date:', day) });
};
const vInHouse = () => listScreen({ title: 'In House List', empty: 'Nobody is checked in.', rows: S.res.filter(r => r.status === 'inhouse'), cols: withRw(['room', 'guest', 'city', 'zip', 'type', 'cond', 'rate', 'arrive', 'depart', 'company', 'group', 'pay', 'bal']), sort: { col: 'room', dir: 'asc' } });
const vDepartures = () => {
  const day = view.listDate || B(), today = day === B();
  const rows = S.res.filter(r => r.depart === day && ['reserved', 'inhouse', 'out'].includes(r.status));
  const overdue = today ? S.res.filter(r => r.status === 'inhouse' && r.depart < B()).sort((a, b) => (a.depart + (a.room || '')).localeCompare(b.depart + (b.room || ''), 'en', { numeric: true })) : [];
  return listScreen({ title: 'Departures: ' + esc(dmdy(day)), empty: 'No scheduled departures found.', rows, cols: ['guest', 'city', 'zip', 'room', 'type', 'cond', 'rate', 'company', 'group', 'bal'], sort: { col: 'room', dir: 'asc' }, dateRow: listDateRow('Departure Date:', day),
    btn: r => r.status === 'inhouse' ? `<button class="btn sm blue" data-act="quickOut" data-id="${r.id}">CHECK OUT</button>` : '' }) +
    (overdue.length ? `<h2>Overdue \u2014 past their departure date, still checked in</h2><div class="wrap"><table><tr><th>Room</th><th>Guest</th><th>Was due</th><th class="num">Balance</th><th></th></tr>${overdue.map(r => `<tr class="click" data-act="openRes" data-id="${r.id}"><td><b>${esc(r.room)}</b></td><td>${otaTag(r)}${esc(gname(r))}</td><td>${dshort(r.depart)}</td><td class="num">${balTxt(S.bal[r.id] || 0)}</td><td><button class="btn sm blue" data-act="quickOut" data-id="${r.id}">CHECK OUT</button></td></tr>`).join('')}</table></div>` : '') +
    (today ? '<h2>Checked out today</h2>' + (() => { const coDay = r => { try { return new Date(r.coAt).toLocaleDateString('en-CA'); } catch (e) { return ''; } }, l = S.res.filter(r => r.status === 'out' && r.coAt && [B(), addDays(B(), 1)].includes(coDay(r))).sort((a, b) => new Date(b.coAt) - new Date(a.coAt)); /* owner, Dec 16: only stays checked out on this business day (by the clock; after midnight until the night audit still counts), newest first. Was: the last 36 hours, which showed yesterday's too */ return l.length ? `<div class="wrap"><table><tr><th>Room</th><th>Guest</th><th>Checked out</th><th class="num">Balance</th></tr>${l.map(r => `<tr class="click" data-act="openRes" data-id="${r.id}"><td><b>${esc(r.room)}</b></td><td>${otaTag(r)}${esc(gname(r))}</td><td>${stamp(r.coAt)}</td><td class="num">${balTxt(S.bal[r.id] || 0)}</td></tr>`).join('')}</table></div>` : '<div class="hint">Nobody yet.</div>'; })() : '');
};
function vFind() {
  const l = view.found || [];
  return `<h1 class="pgt">Find Reservation / Guest</h1><div class="bar"><input id="find2" placeholder="Last name, phone or confirmation #" value="${esc(view.findQ || '')}" style="width:320px"><button class="btn sm blue" data-act="findGo">SEARCH</button></div>` + (view.findQ ? '' : '<div class="empty">Type a last name, a phone number or a confirmation number.</div>') + (!view.findQ ? '' : (l.length ? `<div class="wrap"><table><tr><th>Guest</th><th>Status</th><th>Arrival</th><th>Departure</th><th>Room</th><th>Type</th><th>Phone</th><th>Conf. #</th></tr>${l.map(r => `<tr class="click" data-act="openRes" data-id="${r.id}"><td>${otaTag(r)}<b>${esc(gname(r))}</b></td><td>${statusBadge(r)}</td><td>${dshort(r.arrive)}</td><td>${dshort(r.depart)}</td><td>${esc(r.room)}</td><td>${esc(r.type)}</td><td>${esc(r.phone)}</td><td>${esc(r.conf)}</td></tr>`).join('')}</table></div>` : '<div class="empty">Nothing found. Search by last name, phone number or confirmation number.</div>')) + xFindProfiles(view.foundProfiles || []);
}

/* ---------- Housekeeping ---------- */
/* Cleaning schedules: each room follows one. Day 1 is the first morning after the guest arrived; the pattern repeats after its last day. */
const SCH_WORD = { F: 'Full', L: 'Light', N: 'None' };
function schedOf(no) { const rm = S.config.rooms.find(r => r.no === no), l = S.config.cleanSchedules || []; return l.find(s => s.id === (rm && rm.sched)) || l[0] || null; }
function service(no) {
  const g = inRoom(no);
  if (g) {
    if (g.depart <= B()) return 'Check Out';
    const s = schedOf(no), n = nights(g.arrive, B()); if (!s || !s.days.length) return 'Stay Over';
    const k = n < 1 ? 'N' : s.days[(n - 1) % s.days.length];   // arrival day: the room was just made up
    return 'Stay Over – ' + (k === 'F' ? 'Full' : k === 'L' ? 'Light' : 'No service');
  }
  return cond(no) === 'D' ? 'Check Out' : 'None';
}
const hkPreText = no => { const g = inRoom(no); return g ? [g.crib && 'Crib', g.rollaway && 'Rollaway'].filter(Boolean).join(' · ') : ''; };
const hkPre = no => hkPreText(no) ? `<span class="hkpre">${hkPreText(no)}</span>` : '';   // read-only prefix in the Notes cell
function vHk() {
  const floors = [...new Set(S.config.rooms.map(r => r.floor))].sort();
  const rooms = S.config.rooms.filter(r => (!view.floor || r.floor === view.floor) && (!view.hkDirty || cond(r.no) === 'D'));
  const cnt = k => S.config.rooms.filter(r => (!view.floor || r.floor === view.floor) && cond(r.no) === k).length;
  const roomBadge = rm => isOOO(rm.no, B()) ? '<span class="badge r">Out of order</span>' : inRoom(rm.no) ? '<span class="badge g">Occupied</span>' : '<span class="badge s">Vacant</span>';
  const card = rm => { const st = S.roomstate[rm.no] || {}, n = esc(rm.no); return `<div class="hkcard" data-room="${n}"><div class="hkh"><span class="hkno">${n}${wrench(rm.no)}</span><span class="hkty">${esc(rm.type)}</span>${roomBadge(rm)}</div>
    <div class="hksv">Service: <b>${service(rm.no)}</b></div>
    <button type="button" class="btn wobtn" data-act="woNew" data-room="${n}">🔧 Work Order</button>${hkIdBtn(rm.no, 'hkidb')}
    <div class="hkbtns">${['C', 'D'].map(k => `<button type="button" class="hkb ${k} ${cond(rm.no) === k ? 'on' : ''}" data-act="cond" data-room="${n}" data-cond="${k}">${{ C: 'Clean', D: 'Dirty' }[k]}</button>`).join('')}</div>
    <label class="swk"><input type="checkbox" data-hk="dnd" data-room="${n}" ${st.dnd ? 'checked' : ''}><i></i><span>Do not disturb</span></label>
    <div class="hknote">${hkPre(rm.no)}<input data-hk="note" data-room="${n}" value="${esc(st.note || '')}" maxlength="200" placeholder="Notes" aria-label="Notes for room ${n}"></div></div>`; };
  return `<h1>Housekeeping</h1>${typeof hkSayBar === 'function' ? hkSayBar() : ''}<div class="bar hkfilter"><select id="hkFloor" aria-label="Floor"><option value="">All floors</option>${floors.map(f => `<option ${view.floor === f ? 'selected' : ''} value="${esc(f)}">Floor ${esc(f)}</option>`).join('')}</select>
    <label class="swk hkdirty"><input type="checkbox" id="hkDirty" ${view.hkDirty ? 'checked' : ''}><i></i><span>Dirty only</span></label>
    <span class="hkcnt"><span class="badge r">${cnt('D')} dirty</span><span class="badge g">${cnt('C')} clean</span></span><span class="flex hkdesk"></span>
    <span class="hkdesk hint">Rooms</span><input class="hkdesk" id="hkFrom" placeholder="from" style="width:80px"><input class="hkdesk" id="hkTo" placeholder="to" style="width:80px"><button class="btn sm red hkdesk" data-act="hkRange" data-cond="D">Dirty</button><button class="btn sm green hkdesk" data-act="hkRange" data-cond="C">Clean</button><button class="btn sm hkdesk" data-act="printHk">Print check-off list</button>${typeof hkDmgBtn === 'function' ? hkDmgBtn() : ''}<button class="btn sm" data-nav="wo">🔧 Work Orders${(S.workorders || []).filter(w => w.status === 'open').length ? ' (' + (S.workorders || []).filter(w => w.status === 'open').length + ')' : ''}</button></div>
  <div class="wrap hkwrap"><table><tr><th>Room</th><th>Type</th><th>Room status</th><th>Condition</th><th>Service</th><th>Assigned to</th><th>Do not disturb</th><th>Notes</th><th></th></tr>
  ${rooms.map(rm => { const st = S.roomstate[rm.no] || {}; return `<tr><td><b>${esc(rm.no)}</b>${wrench(rm.no)}</td><td>${esc(rm.type)}</td><td>${roomBadge(rm)}${hkIdBtn(rm.no)}</td><td>${condBtns(rm.no)}</td><td>${service(rm.no)}</td>
    <td><select data-hk="hk" data-room="${esc(rm.no)}" style="min-height:34px;padding:4px 8px"><option value=""></option>${S.config.housekeepers.map(h => `<option ${st.hk === h ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></td>
    <td><input type="checkbox" data-hk="dnd" data-room="${esc(rm.no)}" ${st.dnd ? 'checked' : ''}></td><td class="hknote">${hkPre(rm.no)}<input data-hk="note" data-room="${esc(rm.no)}" value="${esc(st.note || '')}" maxlength="200" style="min-height:34px;padding:4px 8px"></td><td><button type="button" class="btn sm" data-act="woNew" data-room="${esc(rm.no)}">🔧 Work Order</button></td></tr>`; }).join('')}</table></div>
  <div class="hkcards">${rooms.map(card).join('') || '<div class="empty">No rooms to show.</div>'}</div>
  ${S.config.housekeepers.length ? '' : '<p class="hint hkdesk">To assign rooms, a manager adds the housekeepers\' names in Setup › Housekeepers.</p>'}`;
}

/* ---------- Work orders ---------- */
function vWo() {
  const f = view.woFilter || 'open', hkr = isHkRole(), l = (S.workorders || []).filter(w => f === 'all' || w.status === f);
  const row = w => `<tr><td><b>${esc(w.room)}</b></td><td>${esc(w.reason)}${w.blockId && S.blocks.some(b => b.id === w.blockId) ? ' <span class="badge r">Out of order</span>' : ''}</td><td>${esc(w.notes)}</td><td>${stamp(w.createdAt)}<div class="hint">${esc(w.createdBy)}</div></td>
    <td>${w.status === 'done' ? stamp(w.doneAt) + '<div class="hint">' + esc(w.doneBy) + '</div>' : '<span class="badge a">Open</span>'}</td><td>${w.status === 'open' ? `<button class="btn sm green" data-act="woDone" data-id="${w.id}">Mark done</button>` : ''}</td></tr>`;
  return `<p class="backl"><a href="#" data-nav="hk">‹ Housekeeping</a></p><h1>Work Orders</h1>
  <div class="bar"><span class="segc" role="group" aria-label="Show">${[['open', 'Open'], ['done', 'Done'], ['all', 'All']].map(([k, l]) => `<button type="button" class="${f === k ? 'on' : ''}" data-act="woSeg" data-v="${k}">${l}</button>`).join('')}</span><select id="woFilter" class="vh" aria-label="Show"><option value="open" ${f === 'open' ? 'selected' : ''}>Open</option><option value="done" ${f === 'done' ? 'selected' : ''}>Done</option><option value="all" ${f === 'all' ? 'selected' : ''}>All</option></select><span class="flex"></span><button class="btn blue" data-act="woNew" data-room="">+ New Work Order</button></div>
  <div class="wrap"><table><tr><th>Room</th><th>Reason</th><th>Notes</th><th>Opened</th><th>Closed</th><th></th></tr>${l.map(row).join('') || '<tr><td colspan="6" class="empty">No work orders here.</td></tr>'}</table></div>
  <p class="hint">${hkr ? '' : 'Housekeeping can open and close work orders too. '}Closed work orders are kept for the most recent 300. The Maintenance Report in Reports lists them by date.</p>`;
}
function woNew(room) {
  const reasons = (S.config.woReasons || []).filter(x => x.active), hkr = isHkRole();
  $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle thin">New Work Order</div><div class="grid">
    <label class="c12">Room<select id="wo_room"><option value="">Pick a room</option>${S.config.rooms.map(r => `<option value="${esc(r.no)}" ${r.no === room ? 'selected' : ''}>${esc(r.no)} · ${esc(r.type)}${woOpen(r.no) ? ' 🔧' : ''}</option>`).join('')}</select></label>
    <label class="c12">Reason<select id="wo_reason">${reasons.map(x => `<option>${esc(x.name)}</option>`).join('')}</select></label>
    <label class="c12">Notes<textarea id="wo_notes" rows="3" maxlength="300" placeholder="What needs doing?"></textarea></label>
    ${hkr ? '' : `<label class="chk c12"><input type="checkbox" id="wo_ooo">Also take the room out of order</label><label class="c6">From<input type="date" id="wo_from" value="${B()}"></label><label class="c6">Through<input type="date" id="wo_to" value="${B()}"></label>`}</div>
    ${reasons.length ? '' : '<p class="hint">No reasons are set up yet. A manager adds them in Setup › Work Order Reasons.</p>'}
    <div class="err" id="wo_err"></div><div class="mfoot"><button class="btn" data-act="closeModal">Cancel</button><button class="btn green" data-act="woAddGo">Save Work Order</button></div></div></div>`;
}
async function woAddGo() {
  const er = m => { $('#wo_err').textContent = m; }, room = $('#wo_room').value, ooo = $('#wo_ooo') && $('#wo_ooo').checked;
  if (!room) return er('Pick the room.'); if (!$('#wo_reason').value) return er('Pick a reason.');
  if (ooo && (!$('#wo_from').value || !$('#wo_to').value || $('#wo_to').value < $('#wo_from').value)) return er('Check the out of order dates.');
  await run(async () => { try { await op('woAdd', { room, reason: $('#wo_reason').value, notes: $('#wo_notes').value, ...(ooo ? { ooo: { start: $('#wo_from').value, end: $('#wo_to').value } } : {}) }); $('#modal').innerHTML = ''; await refresh(); toast('Work order saved for room ' + room + '.'); } catch (e) { if (e.status === 401) throw e; er(e.message); } });
}
function woDone(id) {
  const w = (S.workorders || []).find(x => x.id === id); if (!w) return;
  if (!isHkRole() && w.blockId && S.blocks.some(b => b.id === w.blockId))
    $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle thin">Work order done</div><p>Room ${esc(w.room)} was taken out of order for this work order. Put it back in order now?</p><div class="mfoot" style="flex-wrap:wrap"><button class="btn" data-act="closeModal">Cancel</button><button class="btn" data-act="woDoneGo" data-id="${id}" data-back="0">Done, leave out of order</button><button class="btn green" data-act="woDoneGo" data-id="${id}" data-back="1">Done, put back in order</button></div></div></div>`;
  else woDoneGo(id, false);
}
const woDoneGo = (id, back) => run(async () => { await op('woDone', { id, putBack: back }); $('#modal').innerHTML = ''; await refresh(); toast('Work order done.'); });

/* ---------- Reservation window ---------- */
let ED = null;   // the reservation being edited
const dfull = d => d ? +d.slice(5, 7) + '/' + +d.slice(8, 10) + '/' + d.slice(0, 4) : '';
// "Whole stay" lines in the Overview (owner, Dec 17): what the guest still owes to check-out, not just today's folio balance.
function stayOwedHtml(st) {
  if (!st) return '';
  const left = st.nights ? `${st.nights} more night${st.nights === 1 ? '' : 's'} to ${esc(dshort(st.depart))}` : 'no more nights to post';
  return st.owed > 0 ? `<dt>Whole stay:</dt><dd><b class="owe">${money(st.owed)} still owed</b><br><span class="hint">${left}</span></dd>`
    : `<dt>Whole stay:</dt><dd><b class="paidok">Paid to check-out</b>${st.owed < 0 ? ` <span class="hint">(${money(-st.owed)} extra)</span>` : ''}<br><span class="hint">${left}</span></dd>`;
}
const STAYC = {};
function fillStayOwed(id) {
  const put = st => { const e = document.getElementById('ovStay'); if (e && e.dataset.res === String(id)) e.outerHTML = stayOwedHtml(st); };
  const c = STAYC[id]; if (c && Date.now() - c.t < 5e3) return put(c.st);
  api('/op', { op: 'folioFuture', a: { id } }).then(j => { STAYC[id] = { t: Date.now(), st: j.stay }; put(j.stay); }).catch(() => { const e = document.getElementById('ovStay'); if (e) e.remove(); });
}
function resForm(r, mode) {
  const isNew = !r.id, locked = !isNew && !['reserved', 'inhouse'].includes(r.status);
  const n = nights(r.arrive, r.depart), types = S.config.types;
  const from = r.status === 'inhouse' && B() > r.arrive ? B() : r.arrive;
  const freeRooms = rlSort(S.config.rooms.filter(x => (x.no === r.room) || (roomFree(x.no, from, r.depart, r.id))), r);
  const t = types.find(x => x.code === r.type) || types[0];
  const taxPct = r.taxExempt ? 0 : S.config.taxes.filter(x => ((S.config.codes.find(k => k.code === 'RM') || {}).tax || []).includes(x.code)).reduce((s, x) => s + x.pct, 0);
  const q = r.arrive < r.depart ? quote(r) : [t.rate], manual = !!r.rateManual && r.rate != null, nightly = manual ? q.map(() => r.rate) : q;
  const pk = r.pkg && (S.config.packages || []).find(x => x.code === r.pkg), varies = new Set(nightly).size > 1;
  const est = Math.round((nightly.reduce((a, b) => a + b, 0) + (pk ? pk.price * n : 0)) * (1 + taxPct / 100));
  const bal = S.bal[r.id] || 0;
  const A = (act, label) => `<a href="#" data-act="${act}">${label}</a>`;
  const listed = !isNew && dnrMatchC(r), dnrAct = !dnrOn() || isNew || locked && !listed ? '' : listed ? (boss() ? A('dnrRemoveRes', 'Remove from Do Not Rent List') : '') : A('dnrAddRes', 'Add to Do Not Rent List');
  const stName = { reserved: 'Reserved', inhouse: 'In House', out: 'Checked Out', cancelled: 'Cancelled', noshow: 'No Show' }[r.status];
  const ro = locked ? 'disabled' : '';
  const who = ((r.first || '') + ' ' + (r.last || '')).trim();
  const stayEdit = !locked && (ED && ED.stayEdit != null ? !!ED.stayEdit : isNew), payEdit = !locked && !!(ED && ED.payEdit), rateEdit = !locked && !!(ED && ED.rateEdit), more = !!(ED && ED.more);
  // Actions: plain links in a fixed order; the less used ones sit behind "More" (it stays open while this window is open)
  const main = `<a href="#" data-act="closeModal">${isNew ? 'Cancel' : 'Back'}</a>` + (isNew ? '' : `${A('folio', 'Guest Folio')}${typeof gmLink === 'function' ? gmLink(r) : ''}${['reserved', 'inhouse', 'out'].includes(r.status) ? A('postPay', 'Post Payment') : ''}${r.status === 'reserved' ? A('checkIn', 'Check In') + (r.arrive <= B() ? A('noShow', 'No Show') : '') : ''}${r.status === 'inhouse' ? A('checkOut', 'Check Out') + (r.dayUse ? '' : A('recheck', 'Check Out &amp; Re-Check In')) : ''}${r.status === 'out' ? A('undoCheckOut', 'Undo Check Out') : ''}${['cancelled', 'noshow'].includes(r.status) ? A('reinstate', 'Reinstate') : ''}${A('recurring', 'Recurring Charges').replace('<a ', '<a data-src="ed" ')}${locked ? '' : A('changeStay', 'Change Stay')}${['reserved', 'inhouse'].includes(r.status) ? A('remAdd', 'Add Reminder') : ''}${A('cleanSched', 'Cleaning Schedule')}${A('dupRes', 'Duplicate')}${A('viewChanges', 'View Changes')}${A('printReg', 'Print Registration Card')}${A('printConf', 'Print Confirmation Letter')}${A('printFolio1', 'Print Guest Folio')}${r.status === 'reserved' ? A('cancelRes', 'Cancel Reservation') : ''}`);
  const rest = (isNew ? '' : `${r.status === 'inhouse' ? A('undoCheckIn', 'Undo Check In') : ''}${A('emailConf', 'E-mail Confirmation')}${xResActs(r)}${kResActs(r)}${aiResActs(r)}`) + (rwOn() && !isNew && (!locked || r.memberId) ? A('rwMember', 'Rewards Member') + (r.memberId && !locked ? A('rwRemove', 'Remove from Rewards') : '') : '') + dnrAct;
  const acts = main + (rest ? `<a href="#" data-act="moreActs" id="moreLink" ${more ? 'hidden' : ''}>More</a><div class="alinks-more" id="moreActs" ${more ? '' : 'hidden'}>${rest}</div>` : '');
  const side = `<aside class="pside"><h3>Overview</h3><dl><dt>Status:</dt><dd class="big">${isNew ? 'New' : stName + (r.status === 'inhouse' && r.depart <= B() ? ' (due out)' : '')}${r.pc && r.status === 'reserved' ? ' <span class="badge g" title="The guest sent their details online">Pre-checked in</span>' : ''}${aiBadge(r)}</dd><dt>Guest Name:</dt><dd>${esc(who)}</dd>${isNew ? '' : `<dt>Room:</dt><dd><b>${esc(r.room || 'Not assigned')}</b></dd><dt>Check-in:</dt><dd>${esc(mdy(r.arrive))}</dd><dt>Check-out:</dt><dd>${esc(mdy(r.depart))}</dd>`}${r.id && otaOf(r) ? `<dt>Booked on:</dt><dd>${otaTag(r)}${esc(otaOf(r).n)}${r.otaRes ? '<br><small class="hint">#' + esc(r.otaCode || r.otaRes) + '</small>' : ''}</dd>` : ''}${r.groupId ? `<dt>Group Master:</dt><dd>${esc((S.groups.find(g => g.id === +r.groupId) || {}).name || '')}</dd>` : ''}<dt>Account Number:</dt><dd>${esc(r.conf || '')}</dd>${r.oldConf ? `<dt>Old Confirmation #:</dt><dd>${esc(r.oldConf)}</dd>` : ''}<dt>Balance:</dt><dd>${bal < 0 ? '(' + money(-bal) + ')' : money(bal)}</dd>${!isNew && ['reserved', 'inhouse'].includes(r.status) && !r.dayUse ? `<span id="ovStay" data-res="${r.id}"></span>` + (setTimeout(() => fillStayOwed(r.id), 0), '') : ''}</dl><h3>Actions</h3><div class="alinks">${acts}</div></aside>`;
  const P = (k, label, extra) => `<label for="r_${k}">${label}:</label><input id="r_${k}" value="${esc(r[k] == null ? '' : r[k])}" ${ro} ${extra || ''}>`;
  const CKB = (k, label) => `<label for="r_${k}">${label}:</label><input type="checkbox" id="r_${k}" ${r[k] ? 'checked' : ''} ${ro}>`;
  const SL = (k, label, list) => `<label for="r_${k}">${label}:</label><select id="r_${k}" ${ro}>${list.map(x => `<option ${(r[k] || '') === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
  const cancelTxt = policyLines()[0] || '';
  const tab = ED && ED.tab || 'stay', TP = (id, html) => `<div class="rtp" data-tp="${id}" ${tab === id ? '' : 'hidden'}>${html}</div>`;
  // a row of the Stay Info tab: plain text in "view" state, the field in "edit" state (both are in the page, the class on .stayw decides which one shows)
  const SR = (label, forId, view, field, click) => `<label ${forId ? `for="${forId}"` : ''}>${label}:</label><div class="sc"><span class="sv${click && !locked ? ' lnk' : ''}" ${click && !locked ? `data-act="stayEdit" data-focus="${click}"` : ''}>${view}</span><span class="se">${field}</span></div>`;
  const TX = (label, html, id) => `<label>${label}:</label><div class="sc"${id ? ` id="${id}"` : ''}>${html}</div>`;
  const typeTxt = t && r.type === t.code ? esc(t.code) + ' · ' + esc(t.name) : esc(r.type || '');
  const roomTxt = r.room ? esc(r.room) : 'Not assigned';
  const co = r.companyId && S.companies.find(c => c.id === +r.companyId);
  const rateNote = (manual ? `Rate typed by hand: ${money(r.rate)} every night.` + (!r.id || can('rate') ? ` <a href="#" data-act="rateStd">Use the standard rate</a>` : '') : q.kept ? (q.saved ? 'This stay is saved at ' + (new Set(nightly).size > 1 ? 'these rates: ' + nightly.map((v, i) => dshort(addDays(r.arrive, i)).replace(/\/\d+$/, '') + ' ' + money(v)).join(', ') : money(nightly[0]) + ' a night') + ' (the standard price now would be ' + money(q.std[0]) + (new Set(q.std).size > 1 ? ' for the first night' : ' a night') + ').' : 'The longer stay keeps the guest\'s rate (' + money(nightly[nightly.length - 1]) + ' a night).') + (can('rate') ? ` <a href="#" data-act="rateReprice">Use the standard rate${weeklyOn(r.type, n) ? ' (weekly price)' : ''}</a>` : ' A manager can change it to the weekly or another rate.') : varies ? 'The rate changes by night: ' + nightly.map((v, i) => dshort(addDays(r.arrive, i)).replace(/\/\d+$/, '') + ' ' + money(v)).join(', ') + '. Type a rate to charge one rate every night.' : '') + (manual ? '' : `<span id="cardTag">${tierNote(q)}</span>`);
  // things this reservation still carries that have no box on the screen any more: shown so nobody pays or hides something by accident
  const lk = (k, label) => locked ? '' : ` <a href="#" data-act="stayOff" data-k="${k}">${label}</a>`, ages = Array.isArray(r.childAges) ? r.childAges : [];
  const also = [r.noPost ? ['No room charge is posted for this stay (No Post).', lk('noPost', 'Post room charges again')] : null,
    r.suppressRate ? ['The rate is hidden on the printed card and letter.', lk('suppressRate', 'Show the rate')] : null,
    r.pkg ? ['Package: ' + esc(pk ? pk.name : r.pkg) + (pk ? ' · ' + money(pk.price) + ' / night' : ''), lk('pkg', 'Remove the package')] : null,
    +r.groupId ? ['In group: ' + esc((S.groups.find(g => g.id === +r.groupId) || {}).name || 'a group'), lk('groupId', 'Take out of the group')] : null,
    r.crib ? ['Crib', lk('crib', 'Remove')] : null, r.rollaway ? ['Rollaway bed', lk('rollaway', 'Remove')] : null,
    r.late ? ['Arriving late', lk('late', 'Clear')] : null, r.connect ? ['Connecting rooms wanted', lk('connect', 'Clear')] : null,
    ages.length ? ["Children's ages: " + esc(ages.join(', ')), lk('childAges', 'Clear')] : null].filter(Boolean);
  const alsoHtml = also.length ? `<div class="alsobox" id="r_also"><b>Also on this stay</b>${also.map(x => `<div>${x[0]}${x[1]}</div>`).join('')}</div>` : '';
  const stayP = `<div class="stayw${stayEdit ? ' edit' : ''}${rateEdit ? ' rate' : ''}" id="stayW"><div class="r3"><div class="sgrid">
      ${SR('Arrival', 'r_arrive', esc(dfull(r.arrive)), `<input type="date" id="r_arrive" value="${r.arrive}" ${locked || r.status === 'inhouse' ? 'disabled' : ''}>`, 'r_nights')}
      ${SR('Nights', 'r_nights', n, `<input type="number" id="r_nights" min="1" max="365" value="${n}" ${ro}>`, 'r_nights')}
      ${SR('Departure', 'r_depart', esc(dfull(r.depart)), `<input type="date" id="r_depart" value="${r.depart}" ${ro}>`, 'r_nights')}
      ${SR('Room Type', 'r_type', typeTxt, `<select id="r_type" ${ro}>${types.map(x => `<option value="${esc(x.code)}" ${x.code === r.type ? 'selected' : ''}>${esc(x.code)} · ${esc(x.name)} · ${availOfType(x.code, from, r.depart, r.id, r.groupId)} left · ${money(rateFor(x.code, r.arrive, n, 0))}${weeklyOn(x.code, n) ? ' (weekly rate)' : ''}</option>`).join('')}</select>`, 'r_nights')}
      ${SR('Room' + (locked ? ' <span title="This reservation is locked">🔒</span>' : ''), 'r_room', roomTxt, `<select id="r_room" ${ro}><option value="">Not assigned yet</option>${freeRooms.filter(x => x.type === r.type || x.no === r.room).map(x => `<option value="${esc(x.no)}" ${x.no === r.room ? 'selected' : ''}>${esc(x.no)}${x.accessible ? ' ♿' : ''}${woOpen(x.no) ? ' 🔧' : ''} · ${esc(x.type)} · ${{ R: 'Ready', C: 'Clean', D: 'Dirty' }[cond(x.no)]}${inRoom(x.no) && inRoom(x.no).id !== r.id ? ' · occupied' : ''}</option>`).join('')}</select>`, 'r_room')}
      ${SR('Adults', 'r_adults', r.adults || 1, `<input type="number" id="r_adults" min="1" value="${r.adults || 1}" ${ro}>`, 'r_nights')}
      ${SR('Children', 'r_children', r.children || 0, `<input type="number" id="r_children" min="0" value="${r.children || 0}" ${ro}>`, 'r_nights')}</div>
    <div class="sgrid">${SR('Guarantee Policy', 'r_guarantee', esc(gtdTxt(r.guarantee)), `<select id="r_guarantee" ${ro}>${GTD.map(x => `<option value="${esc(x)}" ${(r.guarantee || '') === x ? 'selected' : ''}>${esc(gtdTxt(x))}</option>`).join('')}</select>`, 'r_nights')}${TX('Cancel Policy', esc(cancelTxt), 'r_cancelPol')}</div>
    <div class="sgrid">${TX('Plan', esc(pk ? pk.code : 'BAR'), 'r_planCode')}${TX('Plan name', esc(pk ? pk.name : 'Best Available Rate'))}
      <label for="r_rate">Rate:</label><div class="sc"><a href="#" class="rsv" data-act="rateOpen" title="Standard rate. Type a different rate to override it.">${(nightly[0] / 100).toFixed(2)}</a><span class="rse"><input id="r_rate" inputmode="decimal" value="${(nightly[0] / 100).toFixed(2)}" ${ro || (r.id && !boss() ? 'readonly title="Only a manager can change the rate on a reservation"' : '')}> <a href="#" data-act="rateList" title="See the rate for each night">nightly rates</a></span></div>
      ${TX('Estimated Total Cost', `${money(est)} <span class="hint">with tax</span>`, 'r_est')}</div></div>
    <p class="hint rnote" id="r_rateList" hidden>${nightly.map((v, i) => esc(dshort(addDays(r.arrive, i))) + ' ' + money(v)).join(' · ')}</p>
    ${rateNote.replace(/<span id="cardTag"><\/span>/, '') ? `<p class="hint rnote">${rateNote}</p>` : '<span id="cardTag"></span>'}
    <div class="sgrid wide" style="margin-top:10px"><label for="r_companyId">Company:</label><div class="sc rinl"><span class="sv">${esc(co ? co.name : 'None')}</span><span class="se"><select id="r_companyId" ${ro}><option value="0">None</option>${S.companies.filter(c => !c.inactive || c.id === +r.companyId).sort((a, b) => a.name.localeCompare(b.name)).map(c => `<option value="${c.id}" ${c.id === +r.companyId ? 'selected' : ''}>${esc(c.name)}${c.directBill ? ' · direct bill' : ''}</option>`).join('')}</select></span>${locked ? '' : '<a href="#" class="sm" data-act="findCo">Find Company</a>'}</div>
      <label for="r_requests">Special requests:</label><input id="r_requests" maxlength="300" value="${esc(r.requests || '')}" ${ro}>
      <label for="r_notes">Notes:</label><textarea id="r_notes" rows="3" maxlength="1000" ${ro}>${esc(r.notes || '')}</textarea>
      ${!ro && typeof vnBar === 'function' ? vnBar('r_notes') : ''}
      <label for="r_pets">Pets:</label><input id="r_pets" class="num2" value="${esc(r.pets == null ? '' : r.pets)}" ${ro} inputmode="numeric" maxlength="1">
      ${r.alert ? `<label>Desk alert:</label><div class="sc">${esc(r.alert)}</div>` : ''}</div>${alsoHtml}</div>`;
  const guestP = `${typeof wifiLine === 'function' ? wifiLine(r) : ''}<div class="acts gtop">${locked ? '' : '<button type="button" class="btn blue" data-act="gsToggle">GUEST SEARCH</button> <button type="button" class="btn" data-act="scanId">SCAN ID</button>'}</div>
    <div id="gsPanel" class="gspanel" hidden><div class="wzgs"><div class="r4">${['first', 'last', 'phone', 'email'].map(k => `<label for="gs_${k}">${{ first: 'First Name', last: 'Last Name', phone: 'Phone', email: 'E-mail' }[k]}:</label><input id="gs_${k}" autocomplete="off" ${k === 'phone' ? 'inputmode="tel"' : ''}>`).join('')}</div><button type="button" class="btn blue" data-act="guestFind">FIND GUEST</button><div id="gs_res"></div></div></div>
    <div class="r2"><div class="wzf cmp">${P('last', 'Last Name *', 'maxlength="60"')}${P('first', 'First Name', 'maxlength="60"')}${P('addr1', 'Address 1', 'maxlength="100"')}${P('addr2', 'Address 2', 'maxlength="100"')}${P('country', 'Country', 'maxlength="40"')}${P('zip', 'Postal Code', 'maxlength="15"')}${P('city', 'City', 'maxlength="60"')}${P('state', 'State', 'maxlength="30"')}${P('email', 'E-mail', 'maxlength="100"')}${P('phone', 'Phone', 'maxlength="30" inputmode="tel"')}</div>
    <div class="wzf cmp">${CKB('taxExempt', 'Tax Exempt')}${r.taxExempt || r.guestType || r.exemptCert ? `<label for="r_guestType">Guest type:</label><select id="r_guestType" ${ro}>${[['', 'Regular'], ['government', 'Government'], ['military', 'Military'], ['nonprofit', 'Nonprofit / religious'], ['diplomat', 'Diplomat'], ['tribal', 'Tribal'], ['other', 'Other exempt']].map(o => `<option value="${o[0]}" ${(r.guestType || '') === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>${P('exemptCert', 'Tax-exempt certificate', 'maxlength="40"')}` : ''}${P('guestId', 'Guest ID', 'maxlength="40"')}<label for="r_dob">Date of birth: <span id="r_dobNote">${dobNote(r.dob)}</span></label><input id="r_dob" type="date" min="1900-01-01" max="${esc(addDays(B(), -1))}" value="${esc(r.dob || '')}" ${ro}>${P('vehicle', 'Vehicle ID', 'maxlength="40"')}${CKB('vip', 'VIP')}</div></div>
    ${idpBox(r)}${rwRow()}`;
  const card = r.cardLast4 ? esc((r.cardType || 'Card') + ' ending ' + r.cardLast4) : 'No card on file';
  const PR = (label, forId, view, field) => `<label for="${forId}">${label}:</label><div class="sc"><span class="sv">${view}</span><span class="se">${field}</span></div>`;
  const selF = (k, list) => `<select id="r_${k}" ${ro}>${list.map(x => `<option ${(r[k] || '') === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
  const payP = `<div class="payw${payEdit ? ' edit' : ''}" id="payW">${locked ? '' : '<div class="acts gtop pv"><button type="button" class="btn blue" data-act="payEdit">EDIT PAYMENT INFORMATION</button></div>'}<div class="sgrid wide">${PR('Payment', 'r_payType', esc(r.payType || 'Not set'), selF('payType', ['', 'Card', 'Cash', 'Check', 'Direct bill']))}${PR('Source', 'r_source', esc(r.source || ''), selF('source', ['Phone', 'Walk-In', 'Website', 'Travel agent', 'Company', 'Other']))}
      <label>Card on file:</label><div class="sc" id="r_cardSum">${card}</div>
      <label class="pe" for="r_cardType">Card type:</label><div class="sc pe">${selF('cardType', ['', 'Visa', 'MC', 'Amex', 'Discover'])}</div><label class="pe" for="r_cardLast4">Card last 4:</label><div class="sc pe"><input id="r_cardLast4" value="${esc(r.cardLast4 || '')}" maxlength="4" inputmode="numeric" ${ro}></div></div>
    ${r.id && !isNew ? `<p class="hint small" style="color:#b3261e">"Payment" here only says how the guest will pay. It does not record money. To take money, use <a href="#" data-act="postPay">Post Payment</a>.</p>` : ''}<p class="hint small">Card numbers are never saved here, only the card type and last 4 digits. Run the card on your card terminal.</p></div>`;
  const notesP = `<div id="r_notesBox"><p class="hint">Loading…</p></div>`;
  return `<div class="mback pgback"><div class="mbox page"><div class="pg"><div class="pgmain">${dnrBanner(r)}${histBanner()}${remHtml(r)}<div class="mtitle">${isNew ? (mode === 'walkin' ? 'Walk-In' : 'Create Reservation') : 'Reservation Information: ' + esc(who)}</div>
  <div class="rtabs" role="tablist">${[['stay', 'Stay Info'], ['guest', 'Guest Info'], ['pay', 'Payment Info'], ['notes', 'Notes']].map(([k, l]) => `<button type="button" role="tab" class="${tab === k ? 'on' : ''}" data-act="resTab" data-tab="${k}">${l}</button>`).join('')}${typeof gpTabBtn === 'function' ? gpTabBtn(r) : ''}</div>
  ${TP('stay', stayP)}${TP('guest', guestP)}${TP('pay', payP)}${TP('notes', notesP)}${!isNew && typeof gpTabBtn === 'function' && gpTabBtn(r) ? TP('photos', '<div id="gpBox"><p class="hint">Loading…</p></div>') : ''}
  <div class="err" id="r_err"></div>${locked ? '' : `<div class="savebar"><button class="btn blue" data-act="saveRes">${mode === 'walkin' ? 'CHECK IN NOW' : isNew ? 'BOOK RESERVATION' : 'SAVE CHANGES'}</button><button class="btn" data-act="closeModal">CANCEL</button></div>`}</div>${side}</div></div></div>`;
}
// Date of birth: the age on today's business date, and a red note when the guest is under the hotel's youngest allowed age (Setup > Check-In Rules).
const minAge = () => { const n = Number((((S.config || {}).rules || {}).checkin || {}).minAge); return Number.isFinite(n) ? n : 21; };
const ageOf = dob => { if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || '')) return ''; const d = B(); let a = +d.slice(0, 4) - +dob.slice(0, 4); if (d.slice(5) < dob.slice(5)) a--; return a >= 0 && a < 150 ? a : ''; };
const dobNote = dob => { const a = ageOf(dob); if (a === '') return ''; const m = minAge(); return `(${a})` + (m > 0 && a < m ? ` <b class="dobbad" style="color:#c0392b">Under ${m}</b>` : ''); };
function readForm() {
  const r = ED.r, el = k => $('#r_' + k);   // only the fields on the screen are read; the rest keep their values
  for (const k of ['last', 'first', 'phone', 'email', 'addr1', 'addr2', 'country', 'city', 'state', 'zip', 'guestId', 'dob', 'vehicle', 'guarantee', 'payType', 'cardType', 'cardLast4', 'source', 'requests', 'notes', 'arrive', 'depart', 'type', 'room']) if (el(k)) r[k] = el(k).value;
  if (el('adults')) r.adults = +el('adults').value || 1; if (el('children')) r.children = +el('children').value || 0;
  if (el('companyId')) r.companyId = +el('companyId').value || 0;
  if (el('rate') && r.rateManual) { const c = toCents(el('rate').value); if (isNaN(c)) r.rateManual = false; else r.rate = c; }
  for (const k of ['taxExempt', 'vip']) if (el(k)) r[k] = el(k).checked;
  if (el('pets')) r.pets = Math.max(0, Math.min(5, +el('pets').value || 0)); if (el('guestType')) r.guestType = el('guestType').value; if (el('exemptCert')) r.exemptCert = el('exemptCert').value.trim();
}
let drawing = false;   // replacing the window can fire a field's "change" again; ignore that second call
/* ---------- Reminders on a reservation (owner, Dec 8 2026): "on Dec 9, change the rate to weekly" ---------- */
const REMV = { on: '', text: '' };
document.addEventListener('input', e => { const t = e.target; if (t && t.id === 'rem_on') REMV.on = t.value; else if (t && t.id === 'rem_txt') REMV.text = t.value; });
const remDue = r => (r.reminders || []).filter(x => !x.done && x.on <= B());
function remBar() {   // every page: the reminders due today or earlier, until someone marks them done
  if (S.me.role === 'hk') return ''; const due = []; for (const r of S.res) if (['reserved', 'inhouse'].includes(r.status)) for (const x of remDue(r)) due.push([r, x]);
  return due.length ? `<div class="rembar">⏰ <b>${due.length === 1 ? 'Reminder' : due.length + ' reminders'}:</b> ${due.slice(0, 3).map(([r, x]) => `<a href="#" data-act="openRes" data-id="${r.id}">${esc(r.room ? 'Room ' + r.room : r.conf)} · ${esc(r.last)}: ${esc(x.text)}</a>`).join(' · ')}${due.length > 3 ? ' · and ' + (due.length - 3) + ' more' : ''}</div>` : '';
}
// Set by the computer, not a person (owner, Dec 11 2026): every checked-in room that owes money right now, in RED so it stands apart from the yellow reminders above. It reads the live balance, so it shows the moment a room owes and clears itself the moment the payment is taken. The every-3-hour phone reminder is the server job 'owes' in hotel-rulesrun.js.
function oweBar() {
  if (S.me.role === 'hk') return ''; const owe = S.res.filter(r => r.status === 'inhouse' && (S.bal[r.id] || 0) > 0).sort((a, b) => (S.bal[b.id] || 0) - (S.bal[a.id] || 0));
  if (!owe.length) return ''; const item = r => `<a href="#" data-act="openFolio" data-id="${r.id}">${esc(r.room ? 'Room ' + r.room : r.conf)} · ${esc(r.last || '')} ($${money(S.bal[r.id] || 0)})</a>`;
  return `<div class="owebar">💰 <b>${owe.length === 1 ? '1 room owes money' : owe.length + ' rooms owe money'}:</b> ${owe.slice(0, 6).map(item).join(' · ')}${owe.length > 6 ? ' · and ' + (owe.length - 6) + ' more' : ''} <span class="owehint">— collect the payment</span></div>`;
}
function remHtml(r) {   // on the reservation and the folio
  const L = (r.reminders || []).filter(x => !x.done).sort((a, b) => a.on < b.on ? -1 : 1); if (!L.length || !r.id) return '';
  return L.map(x => x.on <= B() ? `<div class="remdue">⏰ <b>Reminder for ${esc(dshort(x.on))}:</b> ${esc(x.text)} <span class="hint">(${esc(x.by)})</span> <button class="btn sm blue" data-act="remDone" data-rid="${x.id}" data-res="${r.id}">Done</button></div>`
    : `<div class="remlater">⏰ Reminder on <b>${esc(dshort(x.on))}</b>: ${esc(x.text)} <span class="hint">(${esc(x.by)})</span> <a href="#" data-act="remDel" data-rid="${x.id}" data-res="${r.id}" title="Delete this reminder">✕</a></div>`).join('');
}
// Void Whole Folio (owner, Dec 11 2026): one button takes off every charge, its taxes and every payment that still stands, so nobody voids line by line.
let FVW = '';
async function folioVoidAll() {
  if (!FO || !FO.res) return; const id = FO.res.id, live = (FO.lines || []).filter(l => !l.voided && !/^VOID:/.test(l.comment || '') && !(l.par && l.amount < 0)), cards = live.some(l => (S.config.codes.find(k => k.code === l.code) || {}).type === 'CRED');
  if (!live.length) return toast('There is nothing left on this folio to void.');
  FVW = '';
  const yes = await askBox('Void the whole folio?', `<p><b>${esc(gname(FO.res))}</b>${FO.res.room ? ', room ' + esc(FO.res.room) : ''}: all <b>${live.length}</b> lines that still stand are voided: room and other charges, their taxes, and every payment (cash and card). The balance becomes 0.00, and today's room revenue, tax and payments go down by what was on this folio.</p>
    ${cards ? '<p class="hint"><b>Hotel Desk only records the void: money taken on a card must still be given back on your card terminal.</b></p>' : ''}
    <div class="grid"><label class="c12">Why * (shows on the folio)<input id="fv_why" maxlength="100"></label></div>`, 'VOID EVERYTHING');
  if (!yes) return; const why = FVW.trim(); if (!why) return toast('Nothing was voided: type why the folio is voided.');
  return run(async () => { const keep = {}; const out = typeof plOp === 'function' ? await plOp('voidFolio', { res: id, comment: why }, keep) : await api('/op', { op: 'voidFolio', a: { res: id, comment: why } });
    if (FO && FO.res.id === id) { FO = await api('/folio?id=' + id); drawFolio(); } refresh(); toast('Voided ' + out.lines + ' lines. The balance is ' + money(out.balance) + '.'); });
}
document.addEventListener('input', e => { if (e.target && e.target.id === 'fv_why') FVW = e.target.value; });
async function remAdd(rid) {
  const r = (ED && ED.r && ED.r.id === rid ? ED.r : null) || (FO && FO.res && FO.res.id === rid ? FO.res : null) || S.res.find(x => x.id === rid); if (!r) return;
  const sug = ['Change the rate to the weekly rate', 'Collect the next payment', 'Check out today or extend'];
  REMV.on = addDays(B(), 1); REMV.text = sug[0];   // the box is gone when askBox answers: keep what is typed as it is typed
  const yes = await askBox('Add a reminder', `<p class="hint">It shows on this reservation, the folio and the top of every page from that day until someone presses Done.</p>
    <label>Day: <input type="date" id="rem_on" value="${addDays(B(), 1)}" min="${B()}"></label><br><label>Reminder: <input id="rem_txt" maxlength="200" style="width:100%" value="${esc(sug[0])}"></label>
    <p class="hint">${sug.map(t => `<a href="#" data-act="remSug" data-t="${esc(t)}">${esc(t)}</a>`).join(' · ')}</p>`, 'Add reminder');
  if (!yes) return; const on = REMV.on, text = String(REMV.text || '').trim();
  await run(async () => { const j = await api('/op', { op: 'remindAdd', a: { id: rid, on, text } }); remSet(rid, j.reminders); toast('Reminder added for ' + dshort(on) + '.'); });
}
function remSet(rid, list) {   // keep what is typed on an open reservation: only its reminders change
  const s0 = S.res.find(x => x.id === rid); if (s0) s0.reminders = list; if (ED && ED.r && ED.r.id === rid) { ED.r.reminders = list; drawRes(); } if (FO && FO.res && FO.res.id === rid) { FO.res.reminders = list; drawFolio(); }
  const top = $('.rembar'), nb = remBar(); if (top) top.outerHTML = nb || ''; else if (nb && $('main .hline')) $('main .hline').insertAdjacentHTML('beforebegin', nb);
}
// A page of this window could not be drawn: say so instead of leaving the page before it on the screen as if the button did nothing. The reason goes to the owner's Learning screen.
function drawFail(e) {
  console.error(e); uxNote('err', uxPlace(), 'This page could not open: ' + String((e && e.message) || e));
  const wiz = ED.mode !== 'edit', back = wiz && ED.step > 1;
  $('#modal').innerHTML = `<div class="mback pgback"><div class="mbox page"><div class="pg"><div class="pgmain wz"><div class="mtitle">${wiz ? uxWiz() : 'Reservation'}</div>
    <div class="drawbad" role="alert"><b>This page could not open.</b><p>${wiz ? 'Nothing was booked.' : 'What you were typing here was not saved.'} Press "Reload the page", then start again.</p><p class="hint">If it happens again, tell the owner.</p></div>
    <div class="wzbtns">${back ? `<button class="btn wzbtn wzback" data-act="wizGo" data-step="${ED.step - 1}">BACK</button>` : ''}<button class="btn blue wzbtn" data-act="pgReload">RELOAD THE PAGE</button><button class="btn wzbtn" data-act="closeModal">CLOSE</button></div></div></div></div></div>`;
}
function drawRes() {
  if (drawing) return; drawing = true;
  let bad = null; try { $('#modal').innerHTML = ED.mode === 'edit' ? resForm(ED.r, ED.mode) : wizForm(); } catch (e) { bad = e; } finally { drawing = false; }
  if (bad) return drawFail(bad);
  if (ED.mode !== 'edit' && ED.step === 3 && $('#r_last') && !$('#r_last').value) $('#r_last').focus();
  if (ED.mode === 'edit' || ED.step === 3) { histPaint(); histLoad(); }
  if (ED.mode === 'edit' && ED.tab === 'notes') resNotesLoad();
}
async function openRes(id) { let r = S.res.find(x => x.id === +id); if (!r) { const f = await api('/folio?id=' + id); r = f.res; S.bal[r.id] = f.balance; } ED = { mode: 'edit', r: JSON.parse(JSON.stringify(r)) }; drawRes(); }

/* ---------- Do Not Rent: does this guest match a list entry? (guest ID letters and digits, or last AND first name) ---------- */
const dnrOn = () => !(S.config && S.config.rules && S.config.rules.modules && S.config.rules.modules.dnr === false);   // the owner can switch the whole Do Not Rent feature off for a hotel
// The master's per-hotel switch (master's Hotels > Edit; stored with the hotel in the directory, not in the hotel's own Setup):
// OFF hides the red DELETE button on Reports > Payments by Type and the server refuses deleteStay. Nothing saved is deleted.
// PROTECTED CODE (owner's rule, Dec 20 2026): do not change or bypass this switch without the owner's OK in so many words — see HANDOFF.md "Protected code".
const payDeleteOn = () => !(S && S.masterFlags && S.masterFlags.payDelete === false);
function dnrMatchC(r) {
  if (!dnrOn()) return null;   // same rule as the server (cloud/src/hotel-dnr.js): guest ID, or last AND first name; two different birthdays are two different people
  const idn = x => String(x || '').replace(/[^a-z0-9]/gi, '').toLowerCase(), nm = x => String(x || '').trim().toLowerCase();
  return (S.dnr || []).find(e => (idn(e.guestId) && idn(e.guestId) === idn(r.guestId)) || (nm(e.last) && nm(e.first) && nm(e.last) === nm(r.last) && nm(e.first) === nm(r.first) && !(e.dob && r.dob && e.dob !== r.dob))) || null;
}
const dnrBanHtml = r => { const e = dnrMatchC(r); return e ? 'DO NOT RENT: ' + esc(e.reason) + (e.hotelName && S.dnrGroup && S.dnrGroup.shared ? ' <span class="dnrby">(added by ' + esc(e.hotelName) + ')</span>' : '') : ''; };
const dnrBanner = r => `<div class="dnrban" id="dnrBan" ${dnrMatchC(r) ? '' : 'hidden'}>${dnrBanHtml(r)}</div>`;
function dnrBanUpdate() {   // follows what is typed, without redrawing the page
  const b = $('#dnrBan'); if (!b || !ED) return; const v = k => { const el = $('#r_' + k); return el ? el.value : ED.r[k]; };
  const t = { last: v('last'), first: v('first'), guestId: v('guestId'), dob: v('dob') }; b.innerHTML = dnrBanHtml(t); b.hidden = !dnrMatchC(t);
}
const dnrDate = e => { const d = e.bdate || new Date(e.at).toISOString().slice(0, 10); return +d.slice(5, 7) + '/' + +d.slice(8, 10) + '/' + d.slice(0, 4); };

/* ---------- New reservation and Walk-In: a wizard in four steps (ED.step 1 to 4) ---------- */
function stayCalc(r, type) {   // nights, nightly rates and the estimated total for a stay; `type` tries another room type
  const n = Math.max(0, nights(r.arrive, r.depart)), taxPct = r.taxExempt ? 0 : S.config.taxes.filter(x => ((S.config.codes.find(k => k.code === 'RM') || {}).tax || []).includes(x.code)).reduce((s, x) => s + x.pct, 0);
  const r2 = { ...r, type: type || r.type }, std = r.arrive < r.depart ? quote(r2) : [rateFor(r2.type, r.arrive)], manual = !!r.rateManual && r.rate != null, nightly = manual ? std.map(() => r.rate) : std;
  const pk = r.pkg && (S.config.packages || []).find(x => x.code === r.pkg);
  return { n, nightly, manual, weekly: !manual && !!std.weekly, short: !manual && !!std.short, card: !manual && !!std.card, pk, varies: new Set(nightly).size > 1, est: Math.round((nightly.reduce((a, b) => a + b, 0) + (pk ? pk.price * n : 0)) * (1 + taxPct / 100)) };
}
const wkNote = r => { const W = S.config.weeklyNights || 7, tot = Math.ceil(nights(r.arrive, r.depart) / W), cur = r.status === 'inhouse' ? Math.min(tot, Math.floor(nights(r.arrive, B()) / W) + 1) : 1; return ' Weekly stay \u2014 week ' + cur + ' of ' + tot + (S.config.weeklyAutoOn === true && ['inhouse', 'reserved'].includes(r.status) ? ', next auto-extend ' + dshort(addDays(r.depart, -1)) : '') + '.'; };
const rateHint0 = (r, c) => c.manual ? `Rate typed by hand: ${money(r.rate)} every night.` : c.weekly ? 'Weekly rate: ' + money(c.nightly[0]) + ' a night for a stay of ' + (S.config.weeklyNights || 7) + ' nights or more. Type a rate to charge a different one.' : c.short ? (S.config.midNights || '') + '-night price: ' + money(c.nightly[c.nightly.length - 1]) + ' a night for a stay of ' + (S.config.midNights || '') + ' nights or more. Type a rate to charge a different one.' : c.varies ? 'The rate changes by night: ' + c.nightly.map((v, i) => dshort(addDays(r.arrive, i)).replace(/\/\d+$/, '') + ' ' + money(v)).join(', ') + '. Type a rate to charge one rate every night.' : 'Standard rate. Type a different rate to override it.';
const rateHint = (r, c) => rateHint0(r, c) + (!c.manual && r.wk && r.id ? wkNote(r) : '') + (c.card ? ' Card price (+' + (S.config.cardPct || 0) + '%).' : '');
const grpOptHtml = r => `<option value="0">No group</option>` + S.groups.filter(g => g.status !== 'cancelled' && (g.id === +r.groupId || (g.arrive <= r.arrive && r.depart <= g.depart))).map(g => `<option value="${g.id}" ${g.id === +r.groupId ? 'selected' : ''}>${esc(g.name)}</option>`).join('');
function startWiz(mode, r, chosen) {
  if (!r.id && typeof lvNeed === 'function' && lvNeed()) return lvGate(() => startWiz(mode, r, chosen));   // setupguide.js: "This makes your hotel live" before a private hotel's first reservation
  const lvYes = !r.id && typeof lvSoon === 'function' && lvSoon();
  ED = { ...(lvYes ? { lvYes } : {}), mode, step: 1, r, hi: chosen ? r.type : '', gs: [], gs_f: { first: '', last: '', phone: '', email: '' }, gsDone: false }; drawRes(); }
function openNew(mode, room, date) {
  const rm = S.config.rooms.find(x => x.no === room), arrive = mode === 'walkin' ? B() : (date || B());
  startWiz(mode, { id: 0, status: 'reserved', arrive, depart: addDays(arrive, 1), type: rm ? rm.type : S.config.types[0].code, room: room || '', adults: 1, children: 0, rate: null, country: 'United States', guarantee: mode === 'walkin' ? 'Cash deposit' : 'Credit card', source: mode === 'walkin' ? 'Walk-In' : 'Phone' }, !!rm);
}
// "Cash deposit" is stored as before (old stays, server checks), but the desk sees just "Cash".
const GTD = ['Credit card', 'Cash deposit', 'Direct bill', '6 PM hold (no guarantee)'], gtdTxt = v => v === 'Cash deposit' ? 'Cash' : (v || '');
// Cash taken at the desk: what is due, what the guest handed over, and the change to give back.
const isCashPay = r => r.payType === 'Cash' || r.guarantee === 'Cash deposit';
function cashBox(due) {
  return `<div class="cashbox" id="cashBox"><div class="cbrow"><span>Amount due</span><b id="cb_due" data-due="${due}">${money(due)}</b></div>
    <div class="cbrow"><label for="cb_got">Cash received</label><input id="cb_got" inputmode="decimal" placeholder="0.00" autocomplete="off"></div>
    <div class="cbrow cbchg" id="cb_chgRow"><span id="cb_chgLbl">Change to give back</span><b id="cb_chg">${money(0)}</b></div>
    <p class="hint" style="margin:6px 0 0">Type what the guest hands you. Only the amount due is posted to the folio as Cash; the rest is change.</p></div>`;
}
function cashCalc() {
  const box = $('#cashBox'); if (!box) return null; const due = +$('#cb_due').dataset.due || 0, got = toCents($('#cb_got').value) || 0;
  const chg = got - due, lbl = $('#cb_chgLbl'), out = $('#cb_chg'), row = $('#cb_chgRow');
  if (!got) { lbl.textContent = 'Change to give back'; out.textContent = money(0); row.className = 'cbrow cbchg'; }
  else if (chg >= 0) { lbl.textContent = 'Change to give back'; out.textContent = money(chg); row.className = 'cbrow cbchg ok'; }
  else { lbl.textContent = 'Still owed'; out.textContent = money(-chg); row.className = 'cbrow cbchg owe'; }
  return { due, got, keep: Math.min(got, due), change: Math.max(0, chg) };
}
function folioCashCalc() { const o = $('#p_chg'); if (!o || !$('#p_got')) return; const amt = toCents($('#p_amt').value) || 0, got = toCents($('#p_got').value) || 0; o.className = 'cbchg' + (got ? (got >= amt ? ' ok' : ' owe') : ''); o.textContent = got ? (got >= amt ? money(got - amt) : money(amt - got) + ' short') : ''; }
// After the payment is posted: a big box with the change to hand back (the desk presses OK when it is given).
const changeBox = (cash) => { if (!(cash && cash.change > 0)) return Promise.resolve(true); const pr = askBox('Give the guest change', `<div class="chgbig">${money(cash.change)}</div><p style="text-align:center;margin:6px 0 0">Received ${money(cash.got)} · Paid ${money(cash.keep)}</p>`, 'Change given'); const no = document.querySelector('#ask [data-act=askNo]'); if (no) no.remove(); return pr; };
const wzRateHtml = c => money(c.nightly[0] || 0) + (c.varies ? ' <span class="hint">varies</span>' : '') + (c.card ? ' <span class="hint cardTag" id="cardTag">Card price (+' + (S.config.cardPct || 0) + '%)</span>' : '');
function wizSide(step) {
  const r = ED.r, c = stayCalc(r), tp = S.config.types.find(t => t.code === r.type), co = r.companyId && S.companies.find(x => x.id === +r.companyId), g = r.groupId && S.groups.find(x => x.id === +r.groupId);
  const blk = (n, title, st, rows) => `<div class="wzb"><span class="wzn">${n}</span><b>${title}</b><button class="btn sm blue" data-act="wizGo" data-step="${st}">EDIT</button></div><dl>${rows.map(x => `<dt>${x[0]}:</dt><dd${x[2] ? ` id="${x[2]}"` : ''}>${x[1]}</dd>`).join('')}</dl>`;
  const b1 = blk(1, 'Stay Info', 1, [['Arrival', dshort(r.arrive)], ['Nights', c.n], ['Departure', dshort(r.depart)], ['Adults', r.adults || 1], ['Children', r.children || 0], ['Rate Plan', c.pk ? esc(c.pk.name) : 'BAR'], ['Company', esc(co ? co.name : '') || 'None']].concat(g ? [['Group', esc(g.name)]] : []));
  const b2 = blk(2, 'Room &amp; Rate Info', 2, [['Room Type', esc(r.type) + (tp ? ' · ' + esc(tp.name) : '')], ['Rate', wzRateHtml(c), 'wzRate'], ['Estimated Total Cost', money(c.est), 'wzEst'], ['Assigned Room', esc(r.room) || 'Not assigned']]);
  const b3 = blk(3, 'Guest Info', 3, [['Name', esc(gname(r)) || '-'], ['Phone', esc(r.phone) || '-'], ['City / State', esc([r.city, r.state].filter(Boolean).join(', ')) || '-']]);
  return b1 + (step >= 3 ? b2 : '') + (step >= 4 ? b3 : '');
}
function gsHtml() {
  if (!ED.gsDone) return '';
  return ED.gs.length ? ED.gs.map((g, i) => `<a href="#" class="gsrow" data-act="guestPick" data-i="${i}"><b>${esc(gname(g))}</b><span>${esc([g.city, g.state].filter(Boolean).join(', '))}${g.phone ? ' · ' + esc(g.phone) : ''}</span></a>`).join('') : '<div class="hint">No past guests found.</div>';
}
function wizForm() {
  const r = ED.r, step = ED.step, walk = ED.mode === 'walkin', c = stayCalc(r, step === 2 ? (ED.hi || r.type) : null);
  const titles = ['Stay Information', 'Room & Rate', 'Guest Information', 'Payment Information'];
  const track = `<div class="wztrack"><b>${walk ? 'Walk-In' : 'New Reservation'}</b>` + ['Stay', 'Room & Rate', 'Guest', 'Payment'].map((x, i) => i + 1 < step ? `<a href="#" class="done" data-act="wizGo" data-step="${i + 1}" title="Go back to this step">${i + 1} ${esc(x)}</a>` : `<span class="${i + 1 === step ? 'on' : ''}">${i + 1} ${esc(x)}</span>`).join('') + '</div>';
  // Going back (owner, Dec 9): BACK next to the main button, the finished steps in the track and "Back to ..." in Actions all keep what was typed.
  const backBtn = step > 1 ? `<button class="btn wzbtn wzback" data-act="wizGo" data-step="${step - 1}">BACK</button>` : '';
  const backLink = step > 1 ? `<a href="#" data-act="wizGo" data-step="${step - 1}">Back to ${esc(['Stay Info', 'Room & Rate', 'Guest Info'][step - 2])}</a>` : '';
  const F = (k, label, extra) => `<label for="r_${k}">${label}</label><input id="r_${k}" value="${esc(r[k] == null ? '' : r[k])}" ${extra || ''}>`;
  const CK = (k, label) => `<label for="r_${k}">${label}</label><input type="checkbox" id="r_${k}" ${r[k] ? 'checked' : ''}>`;
  const SEL = (k, label, list, txt) => `<label for="r_${k}">${label}</label><select id="r_${k}">${list.map(x => `<option value="${esc(x)}" ${r[k] === x ? 'selected' : ''}>${esc(txt ? txt(x) : x)}</option>`).join('')}</select>`;
  let main = '', side = '';
  if (step === 1) {
    const n = nights(r.arrive, r.depart);
    main = `<p class="hint wzreq">*Required</p><div class="wzf">
      <label for="r_arrive">*Arrival</label><input type="date" id="r_arrive" value="${esc(r.arrive)}" ${walk ? 'disabled' : ''}>
      <label for="r_nights">*Nights</label><input type="number" id="r_nights" min="1" max="365" value="${n > 0 ? n : ''}">
      <label for="r_depart">*Departure</label><input type="date" id="r_depart" value="${esc(r.depart)}">
      <label for="r_adults">*Adults</label><input type="number" id="r_adults" min="1" value="${r.adults || 1}">
      <label for="r_children">Children</label><input type="number" id="r_children" min="0" value="${r.children || 0}">
      <label for="r_companyId">Company Profile Name</label><select id="r_companyId"><option value="0"></option>${S.companies.filter(x => !x.inactive || x.id === +r.companyId).sort((a, b) => a.name.localeCompare(b.name)).map(x => `<option value="${x.id}" ${x.id === +r.companyId ? 'selected' : ''}>${esc(x.name)}${x.directBill ? ' · direct bill' : ''}</option>`).join('')}</select>
      <label>Rate Plan</label><div class="wzrp">BAR · Best Available Rate</div></div>
      <div class="err" id="r_err"></div><button class="btn blue wzbtn" data-act="wizNext">SEARCH AVAILABILITY</button>`;
    const GB = (k, label) => `<label for="gs_${k}">${label}</label><input id="gs_${k}" value="${esc(ED.gs_f[k])}" autocomplete="off" ${k === 'phone' ? 'inputmode="tel"' : k === 'email' ? 'inputmode="email"' : ''}>`;
    side = `<h3>Guest Search</h3><div class="wzgs">${GB('first', 'First Name')}${GB('last', 'Last Name')}${GB('phone', 'Phone')}${GB('email', 'E-mail')}<button class="btn blue" data-act="guestFind">FIND GUEST</button><div id="gs_res">${gsHtml()}</div></div>`;
  } else if (step === 2) {
    const hi = ED.hi, from = r.arrive, rooms = hi ? rlSort(S.config.rooms.filter(x => x.type === hi && (x.no === r.room || roomFree(x.no, from, r.depart, 0))), r) : [];
    main = `<div class="wrap"><table class="wzt"><tr><th>Type</th><th>Description</th><th class="num">Available</th><th class="num">Rate</th><th class="num">Estimated Total</th><th></th></tr>${S.config.types.map(t => { const av = Math.max(0, availOfType(t.code, from, r.depart, 0, r.groupId)), q = stayCalc({ ...r, rateManual: false }, t.code); return `<tr class="click ${t.code === hi ? 'hi' : ''}" data-act="wizHi" data-type="${esc(t.code)}"><td><b>${esc(t.code)}</b></td><td>${esc(t.name)}</td><td class="num">${av}${av && typeof otaOnlyLeft === 'function' && otaOnlyLeft(t.code, from, r.depart, r.id) ? '<div class="hint otaonly">only online-only rooms left</div>' : ''}</td><td class="num">${money(q.nightly[0] || 0)}${q.weekly ? ' <span class="hint wkTag">Weekly rate</span>' : q.short ? ' <span class="hint wkTag">' + (S.config.midNights || '') + '-night price</span>' : ''}${q.card ? ' <span class="hint">card price</span>' : ''}${q.varies ? ' <span class="hint">varies</span>' : ''}</td><td class="num">${money(q.est)}</td><td class="num"><button class="btn sm blue" data-act="wizType" data-type="${esc(t.code)}" ${av < 1 ? 'disabled' : ''}>SELECT</button></td></tr>`; }).join('')}</table></div>
      <p class="hint" style="margin:6px 0 0">Estimated Total is the room nights${c.pk ? ' and the package' : ''} plus tax. ${walk ? 'For a walk-in, click a room type, pick the room below, then SELECT.' : 'Click a row to see its rooms below.'}</p>
      <div class="wzf" style="margin-top:12px"><label for="r_room">Assigned Room:</label><select id="r_room" ${hi ? '' : 'disabled'}><option value="">${hi ? (walk ? 'Pick a room' : 'Not assigned yet') : 'Click a room type above'}</option>${rooms.map(x => `<option value="${esc(x.no)}" ${x.no === r.room ? 'selected' : ''}>${esc(x.no)}${x.accessible ? ' ♿' : ''}${woOpen(x.no) ? ' 🔧' : ''} · ${{ R: 'Ready', C: 'Clean', D: 'Dirty' }[cond(x.no)]}${inRoom(x.no) && inRoom(x.no).id !== r.id ? ' · occupied' : ''}${otaTagC(x.no)}</option>`).join('')}</select>
      <label for="r_rate">Rate / night</label><input id="r_rate" inputmode="decimal" value="${((c.nightly[0] || 0) / 100).toFixed(2)}"></div>
      <p class="hint" style="margin:6px 0 0"><span id="rateHint">${rateHint(r, c)}</span> <a href="#" data-act="rateStd" id="rateLink" ${c.manual ? '' : 'hidden'}>Use the standard rate</a></p><div class="err" id="r_err"></div><div class="wzbtns">${backBtn}${hi ? '<button class="btn blue wzbtn" data-act="wizNext">CONTINUE</button>' : ''}</div>`;
    side = wizSide(2);
  } else if (step === 3) {
    main = `<div class="wz3"><div class="wzcol"><div class="wzf cmp">${F('last', '*Last Name', 'maxlength="60"')}${F('first', 'First Name', 'maxlength="60"')}${F('addr1', 'Address 1', 'maxlength="100"')}${F('addr2', 'Address 2', 'maxlength="100"')}${F('country', 'Country', 'maxlength="40"')}${F('zip', 'Postal Code', 'maxlength="15"')}${F('city', 'City', 'maxlength="60"')}${F('state', 'State', 'maxlength="30"')}${F('phone', 'Phone', 'maxlength="30" inputmode="tel"')}${F('email', 'E-mail', 'maxlength="100"')}${F('guestId', 'Guest ID', 'maxlength="40"')}<label for="r_dob">Date of Birth <span id="r_dobNote">${dobNote(r.dob)}</span></label><input id="r_dob" type="date" min="1900-01-01" max="${esc(addDays(B(), -1))}" value="${esc(r.dob || '')}">${CK('taxExempt', 'Tax Exempt')}${F('vehicle', 'Vehicle ID', 'maxlength="40"')}${CK('vip', 'VIP')}</div>${rwRow()}
      <div class="err" id="r_err"></div><div class="wzbtns">${backBtn}<button class="btn blue wzbtn" data-act="wizNext">CONTINUE</button></div></div>
      <div class="wzcol">${typeof wifiLine === 'function' ? wifiLine(r) : ''}${idpBox(r)}<h3>Notes and Special Requests</h3><div class="wzf cmp">${F('requests', 'Special requests', 'maxlength="300"')}${F('notes', 'Notes', 'maxlength="1000"')}</div><button class="btn wzbtn" data-act="scanId">SCAN ID</button></div></div>`;
    side = wizSide(3);
  } else {
    main = `<div class="wzf">${SEL('guarantee', 'Guarantee', GTD, gtdTxt)}${SEL('payType', 'Pays with', ['', 'Card', 'Cash', 'Check', 'Direct bill'])}${SEL('cardType', 'Card type', ['', 'Visa', 'MC', 'Amex', 'Discover'])}
      <label for="r_cardLast4">Card last 4</label><input id="r_cardLast4" maxlength="4" inputmode="numeric" value="${esc(r.cardLast4 || '')}">${SEL('source', 'Source', ['Phone', 'Walk-In', 'Website', 'Travel agent', 'Company', 'Other'])}</div>
      <div id="cashWrap">${isCashPay(r) ? cashBox(stayCalc(r).est) : ''}</div>
      <p class="hint" style="margin:10px 0 0">Card numbers are never saved here, only the card type and last 4 digits. Run the card on your card terminal.</p><div class="err" id="r_err"></div>
      <div class="savebar wzbar"><button class="btn wzback" data-act="wizGo" data-step="3">BACK</button><button class="btn blue" data-act="saveRes">${walk ? 'CHECK IN NOW' : 'BOOK RESERVATION'}</button><button class="btn" data-act="closeModal">CANCEL</button></div>`;
    side = wizSide(4);
  }
  return `<div class="mback pgback"><div class="mbox page"><div class="pg"><div class="pgmain wz">${step >= 3 ? dnrBanner(r) : ''}${step === 3 ? histBanner() : ''}<div class="mtitle">${titles[step - 1]}</div>${track}${main}</div><aside class="pside wz">${side}<h3>Actions</h3><div class="alinks">${backLink}<a href="#" data-act="closeModal">Cancel</a></div></aside></div></div></div>`;
}
const wizErr = m => { const e = $('#r_err'); if (e) e.textContent = m; return false; };
function wizNext() {
  readForm(); const r = ED.r, okD = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !isNaN(Date.parse(d + 'T00:00:00Z'));
  if (ED.step === 1) {
    if (!okD(r.arrive) || !okD(r.depart) || r.depart <= r.arrive) return fixBox([[!okD(r.arrive) ? '#r_arrive' : '#r_depart', 'Check this date.']], '#r_err', 'Check the dates: the departure must be after the arrival.');
    if (r.arrive < B()) return fixBox([['#r_arrive', 'Before today\'s business date.']], '#r_err', 'The arrival date is before today\'s business date (' + dshort(B()) + ').');
    if (nights(r.arrive, r.depart) > 365) return fixBox([['#r_depart', 'At most 365 nights.']], '#r_err', 'A stay can be at most 365 nights.');
    if (r.room && !roomFree(r.room, r.arrive, r.depart, 0)) r.room = '';
    ED.step = 2;
  } else if (ED.step === 2) {
    const type = ED.hi; if (!type) return fixBox([['.wzt', '']], '#r_err', 'Pick a room type: click SELECT on a row.');
    const rm = r.room && S.config.rooms.find(x => x.no === r.room); if (rm && rm.type !== type) r.room = '';
    if (!r.room && availOfType(type, r.arrive, r.depart, 0, r.groupId) < 1) return fixBox([['.wzt', '']], '#r_err', 'No ' + type + ' rooms are left for those dates. Pick another room type.');
    // A walk-in goes into a room now: stay on this step with that room type picked, the Assigned Room list filled and marked red.
    if (ED.mode === 'walkin' && !r.room) { r.type = type; drawRes(); return fixBox([['#r_room', 'Pick the room for this guest, then click SELECT or CONTINUE.']], '#r_err', 'Pick the room to assign.'); }
    r.type = type; ED.step = 3;
  } else if (ED.step === 3) {
    if (!String(r.last || '').trim()) return fixBox([['#r_last', 'Type the last name.']], '#r_err', 'Type the guest\'s last name.');
    ED.step = 4;
  }
  drawRes();
}
async function guestFind() {
  const f = {}; for (const k of ['first', 'last', 'phone', 'email']) f[k] = $('#gs_' + k).value.trim(); ED.gs_f = f;
  if (!Object.values(f).some(Boolean)) { ED.gs = []; ED.gsDone = false; $('#gs_res').innerHTML = '<div class="hint">Type a name, phone or e-mail.</div>'; return; }
  const got = await api('/find?' + Object.entries(f).filter(([, v]) => v).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&')), seen = new Set(), out = [];
  for (const g of (got.list || []).concat(got.profiles || [])) { const key = [g.last, g.first, g.phone, g.city].join('|').toLowerCase(); if (!seen.has(key)) { seen.add(key); out.push(g); } }
  if (!ED) return; ED.gs = out.slice(0, 8); ED.gsDone = true; $('#gs_res').innerHTML = gsHtml();
}
function guestPick(i) {
  const g = ED.gs[+i]; if (!g) return; readForm();
  for (const k of ['last', 'first', 'addr1', 'addr2', 'country', 'zip', 'city', 'state', 'phone', 'email', 'guestId', 'dob', 'vehicle']) if (g[k]) ED.r[k] = g[k];
  if (g.companyId && S.companies.some(c => c.id === +g.companyId && !c.inactive)) ED.r.companyId = +g.companyId;
  drawRes(); toast('Guest details copied. The dates were not changed.');
}
function wizChanged(id) {   // typing in the wizard never redraws the page, so a click on the next button is never lost
  const r = ED.r, oldN = nights(r.arrive, r.depart); readForm();
  if (id === 'r_nights') r.depart = addDays(r.arrive, Math.max(1, +$('#r_nights').value || 1));
  if (id === 'r_arrive' && r.arrive) r.depart = addDays(r.arrive, Math.max(1, oldN));
  if (id === 'r_rate') { const c = toCents($('#r_rate').value); r.rateManual = !isNaN(c); if (r.rateManual) r.rate = c; const c2 = stayCalc(r, ED.hi || r.type), h = $('#rateHint'); if (h) { h.textContent = rateHint(r, c2); $('#rateLink').hidden = !c2.manual; } }
  if (ED.step === 1 && ['r_nights', 'r_arrive', 'r_depart'].includes(id)) { const n = nights(r.arrive, r.depart); $('#r_nights').value = n > 0 ? n : ''; $('#r_depart').value = r.depart; if (!(r.arrive < r.depart) || !S.groups.some(g => g.id === +r.groupId && g.arrive <= r.arrive && r.depart <= g.depart)) r.groupId = 0; }
  if (id === 'r_payType') { const c3 = stayCalc(r), e1 = $('#wzRate'), e2 = $('#wzEst'); if (e1) e1.innerHTML = wzRateHtml(c3); if (e2) e2.textContent = money(c3.est); }
  if (ED.step === 3 && id === 'r_taxExempt') { const e = $('#wzEst'); if (e) e.textContent = money(stayCalc(r).est); }
}
function resFieldChanged(id) {
  if (!ED || !/^r_/.test(id)) return; if (ED.mode !== 'edit') return wizChanged(id);
  const r = ED.r, old = { type: r.type, a: r.arrive, d: r.depart }; const oldN = nights(r.arrive, r.depart); readForm();
  if (id === 'r_nights') r.depart = addDays(r.arrive, Math.max(1, +$('#r_nights').value || 1));
  if (id === 'r_arrive' && r.arrive) r.depart = addDays(r.arrive, oldN);
  if (id === 'r_rate') { const c = toCents($('#r_rate').value); r.rateManual = !isNaN(c); if (r.rateManual) r.rate = c; }
  if (id === 'r_type') r.room = '';
  if (['r_nights', 'r_arrive', 'r_depart', 'r_type', 'r_taxExempt', 'r_rate', 'r_room', 'r_companyId'].concat(cardPctOn() ? ['r_payType'] : []).includes(id)) { if (r.room && !(r.arrive < r.depart && (roomFree(r.room, r.status === 'inhouse' && B() > r.arrive ? B() : r.arrive, r.depart, r.id)))) r.room = ''; drawRes(); }
}
async function saveRes() {
  readForm(); const r = ED.r, wiz = ED.mode !== 'edit', cash = wiz && isCashPay(r) ? cashCalc() : null;
  if (cash && cash.got && cash.got < cash.due && !confirm('The guest gave ' + money(cash.got) + ' but ' + money(cash.due) + ' is due. ' + money(cash.due - cash.got) + ' will still be owed on the folio. Go on?')) return fixBox([['#cb_got', 'Less than the amount due.']]);
  if (wiz) {
    if (!String(r.last || '').trim()) return wizErr('Type the guest\'s last name (click EDIT beside Guest Info).');
    if (!(r.arrive < r.depart)) return wizErr('Check the dates: the departure must be after the arrival.');
    if (ED.mode === 'walkin' && !r.room) return wizErr('Pick a room for the walk-in: click EDIT beside Room & Rate Info.');
  }
  const a = { ...r, rateManual: !!r.rateManual }; delete a.status; delete a.history; delete a.rates; if (!a.rateManual) delete a.rate;
  const flags = {}, go = () => ED.mode === 'walkin' ? op('walkIn', { ...a, ...flags }) : op('resSave', { ...a, ...flags });
  try {
    let res;
    for (;;) {   // the server may ask first: dirty room (412), Do Not Rent guest (428). OK tries again with the answer; Cancel stays on the form.
      try { res = await go(); break; } catch (e) { if (e.status === 412 && !flags.dirtyOk && confirm(e.message)) flags.dirtyOk = true; else if (e.status === 428 && !flags.dnrOk && await dnrAlert(e.message)) flags.dnrOk = true; else throw e; }
    }
    const pend = ED.idPending; let idMsg = ''; if (pend && res && res.id) idMsg = await idpSendPending(res.id, pend);
    if (cash && cash.keep > 0 && res && res.id) {   // the cash the guest paid at the desk goes on the folio as a Cash payment
      try { await op('post', { res: res.id, kind: 'payment', code: 'CA', amount: cash.keep, comment: 'Cash received ' + money(cash.got) + (cash.change ? ', change ' + money(cash.change) : '') }); }
      catch (e) { await askBox('Cash not posted', `<p>The stay was saved, but the cash payment could not be posted: ${esc(e.message)}</p><p>Post it on the Guest Folio (Payment, Cash ${money(cash.keep)}).</p>`); cash.change = 0; }
      await changeBox(cash);
    }
    $('#modal').innerHTML = ''; ED = null; await refresh(); toast((r.id ? 'Saved.' : (res.conf ? 'Booked. Confirmation # ' + res.conf : 'Saved.')) + idMsg, !!idMsg);
  } catch (e) { const el = $('#r_err'); if (el) el.textContent = e.message; }
}
// CHECK OUT on the Departures list: checks the guest out right there. A balance still owed opens the folio to take the payment
// (an owner or manager may check out anyway and leave the balance, as in the reservation window).
async function quickOut(id) {
  const r = S.res.find(x => x.id === +id); if (!r) return;
  try { await op('checkOut', { id: r.id }); }
  catch (e) {
    if (e.status === 412 && boss() && confirm(e.message + '\n\nCheck out anyway and leave the balance on the folio?')) await op('checkOut', { id: r.id, force: true });
    else if (e.status === 412) { toast(e.message, true); return openFolio(r.id); } else return toast(e.message, true);
  }
  await refresh(); toast('Checked out ' + gname(r) + (r.room ? ', room ' + r.room : '') + '.');
}
async function resAction(act) {
  const r = ED.r, done = async msg => { await refresh(); toast(msg); const fresh = S.res.find(x => x.id === r.id); if (fresh) { ED.r = JSON.parse(JSON.stringify(fresh)); drawRes(); } else { $('#modal').innerHTML = ''; ED = null; } };
  try {
    if (act === 'checkIn') { readForm(); if (!r.room) throw new Error('Pick a room first.'); const rwm = rwOn() && r.memberId ? rwMem(r.memberId) : null; ciAmen = false; if (r.notes || r.requests || rwm || r.pc) { const yes = await askBox('Guest notes', (r.pc ? xCheckInInfo(r) : '') + ((r.notes || r.requests) ? `<div class="gnotes">${r.requests ? `<p><b>Special requests</b><br>${esc(r.requests)}</p>` : ''}${r.notes ? `<p><b>Notes</b><br>${esc(r.notes)}</p>` : ''}</div>` : '') + (rwm ? rwCheckInHtml(rwm) : ''), 'Continue check-in'); if (!yes) return; } await op('resSave', (({ status, history, rates, ...a }) => { a.rateManual = !!a.rateManual; if (!a.rateManual) delete a.rate; return a; })(r)); const fl = {}; let ci; for (;;) { try { ci = await op('checkIn', { id: r.id, ...fl, ...(ciAmen ? { amenityGiven: true } : {}) }); break; } catch (e) { if (e.status === 412 && !fl.dirtyOk && confirm(e.message)) fl.dirtyOk = true; else if (e.status === 428 && !fl.dnrOk && await dnrAlert(e.message)) fl.dnrOk = true; else throw e; } } await done('Checked in to room ' + ((ci && ci.room) || r.room) + '.'); }
    else if (act === 'checkOut') { try { await op('checkOut', { id: r.id }); } catch (e) { if (e.status === 412 && boss() && confirm(e.message + '\n\nCheck out anyway and leave the balance on the folio?')) await op('checkOut', { id: r.id, force: true }); else if (e.status === 412) { toast(e.message, true); return openFolio(r.id); } else throw e; } await done('Checked out.'); }
    else if (act === 'undoCheckIn') { if (confirm('Undo the check-in for ' + gname(r) + '?')) { await op('undoCheckIn', { id: r.id }); await done('Check-in undone.'); } }
    else if (act === 'undoCheckOut') { await op('undoCheckOut', { id: r.id }); await done('Guest is back in house.'); }
    else if (act === 'cancelRes') { const why = prompt('Cancel the reservation for ' + gname(r) + '?\nReason (optional):', ''); if (why !== null) { const x = await op('cancel', { id: r.id, reason: why }); await done('Cancelled. Cancellation # ' + x.cxlNo); } }
    else if (act === 'noShow') { if (confirm('Mark ' + gname(r) + ' as a no show?')) { await op('noShow', { id: r.id }); await done('Marked as a no show.'); } }
    else if (act === 'reinstate') { await op('reinstate', { id: r.id }); await done('Reinstated.'); }
    else if (act === 'folio') openFolio(r.id);
    else if (act === 'postPay') { await openFolio(r.id); if (FO && FO.res.id === r.id) postOpen('payment'); }   // straight to the Transaction Detail page; CANCEL there shows the folio
    else if (act === 'viewChanges') { const x = await op('history', { id: r.id }); $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="hist"><div class="mbox"><div class="mtitle">Changes: ${esc(gname(r))}</div><div class="wrap"><table><tr><th>When</th><th>Who</th><th>What</th></tr>${x.history.map(h => `<tr><td>${stamp(h.at)}</td><td>${esc(h.by)}</td><td>${esc(h.what)}</td></tr>`).join('')}</table></div><div class="mfoot"><button class="btn" data-act="closeHist">Close</button></div></div></div>`); }
    else if (act === 'emailConf') { const to = prompt('Send the confirmation to this e-mail address:', r.email || ''); if (to) { const x = await op('emailConf', { id: r.id, to }); toast('Confirmation e-mailed to ' + x.to + '.'); } }
    else if (act === 'printReg') xPrintReg(r); else if (act === 'printConf') printConf(r);
    else if (act === 'printFolio1') { const F = await api('/folio?id=' + r.id); op('folioPrint', { id: r.id }).catch(() => {}); $('#print').innerHTML = folioPrintHtml(F); await pfWaitImages(); window.print(); }   // owner, Dec 16: print the folio straight from the reservation
  } catch (e) { toast(e.message, true); }
}

async function resNotesLoad() {
  const r = ED && ED.r, box = $('#r_notesBox'); if (!r || !box) return; if (!r.id) { box.innerHTML = '<p class="hint">Nothing yet. Save the reservation first.</p>'; return; }
  let h = []; try { h = (await op('history', { id: r.id })).history || []; } catch (e) { h = []; }
  if (!ED || !$('#r_notesBox')) return; const f = h[0];
  $('#r_notesBox').innerHTML = `<dl class="rdl"><dt>Booked by:</dt><dd>${esc(r.bookedBy || (f ? f.by : '') || '')}</dd><dt>Made on:</dt><dd>${f ? esc(stamp(f.at)) : ''}</dd><dt>Source:</dt><dd>${esc(r.source || '')}</dd>${r.channel ? `<dt>Booking site:</dt><dd>${esc(r.channel)}${r.otaRes ? ' · ' + esc(r.otaRes) : ''}</dd>` : ''}</dl>${r.notes ? `<h3>Notes</h3><p>${esc(r.notes)}</p>` : ''}${r.requests ? `<h3>Special requests</h3><p>${esc(r.requests)}</p>` : ''}<h3>History</h3><div class="wrap"><table><tr><th>When</th><th>Who</th><th>What</th></tr>${h.map(x => `<tr><td>${esc(stamp(x.at))}</td><td>${esc(x.by)}</td><td>${esc(x.what)}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">No history yet.</td></tr>'}</table></div>`;
}
function resCleanSched() {
  const r = ED.r, sc = schedOf(r.room); const old = $('#hist'); if (old) old.remove();
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="hist"><div class="mbox sm"><div class="mtitle thin">Cleaning Schedule</div>${sc ? `<p>${r.room ? 'Room ' + esc(r.room) + ' follows' : 'A room that is not picked yet will follow'} <b>${esc(sc.name)}</b>. Day 1 is the first morning after arrival.</p><table><tr><th>Day</th><th>Service</th></tr>${sc.days.map((d, i) => `<tr><td>Day ${i + 1}</td><td>${SCH_WORD[d] || d}</td></tr>`).join('')}</table>` : '<p>No cleaning schedule is set up. A manager adds one in Setup.</p>'}<div class="mfoot"><button class="btn" data-act="closeHist">Close</button></div></div></div>`);
}
function resDuplicate() {   // a new reservation form with the same guest and stay; dates start today or the old arrival, whichever is later
  readForm(); const o = ED.r, n = Math.max(1, nights(o.arrive, o.depart)), arrive = o.arrive < B() ? B() : o.arrive, r = { id: 0, status: 'reserved', arrive, depart: addDays(arrive, n), type: o.type, room: '', adults: o.adults || 1, children: o.children || 0, rate: null, guarantee: o.guarantee || 'Credit card', source: o.source || 'Phone' };
  for (const k of ['last', 'first', 'addr1', 'addr2', 'country', 'city', 'state', 'zip', 'phone', 'email', 'guestId', 'vehicle', 'companyId', 'payType', 'vip', 'taxExempt', 'guestType', 'exemptCert', 'notes', 'requests']) if (o[k] != null && o[k] !== '') r[k] = o[k];
  startWiz('new', r, true); toast('A new reservation form was opened with the same guest and stay.');
}

/* ---------- Folio ---------- */
let FO = null;
async function openFolio(id) { await run(async () => { FO = await api('/folio?id=' + id); drawFolio(); }); }
const stampDT = t => t ? new Date(t).toLocaleString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
// The folio looks like the desk system the owner uses: every charge, tax, fee and payment on its own line, payments named
// "<type> Payment", posting time as 12/4/26 03:11, striped rows and the balance large at the bottom right.
const PAYTYPES = ['CASH', 'CRED', 'AREC', 'GFTCRD'], fstamp = at => { if (!at) return ''; const d = new Date(at), z = n => String(n).padStart(2, '0'); return `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(2)} ${z(d.getHours())}:${z(d.getMinutes())}`; };
const folDescr = l => { const k = S.config.codes.find(x => x.code === l.code); return k && PAYTYPES.includes(k.type) && l.amount < 0 && l.descr === k.name && !/payment/i.test(k.name) ? k.name + ' Payment' : l.descr; };
// The edit trail (owner, Dec 4): a line edit leaves the old line, its reversal and the corrected line on the folio. Owners and
// managers see all of it; front desk staff, printed folios and e-mailed folios show only how it should look: the old line and its
// reversal (with their tax lines) are left out and the "[edited by ...]" / "[entered by ...]" notes are taken off. The balance is the same.
function cleanFolioLines(lines) {
  const isEd = l => /^EDIT #\d+:/.test(l.comment || ''), byId = new Map(lines.map(l => [l.id, l])), rev = new Map(), hide = new Set(), taxOf = new Map();
  for (const l of lines) { const m = String(l.comment || '').match(/^EDIT #(\d+):/); if (m && byId.has(+m[1])) rev.set(+m[1], l); }
  const taxesAfter = i => { const out = [], l = lines[i]; for (let j = i + 1; j < lines.length && lines[j].par === l.code && !isEd(lines[j]) && !/^Corrected/.test(lines[j].comment || ''); j++) out.push(lines[j]); return out; };
  lines.forEach((l, i) => { if (!(rev.has(l.id) || isEd(l))) return; hide.add(l.id); if (l.par) return; const t = taxesAfter(i); t.forEach(x => hide.add(x.id)); if (rev.has(l.id)) taxOf.set(l.id, t); });
  // the corrected line takes the old line's place (owner, Dec 4: "keep it at the same one"): same item number, same spot, same date unless it was moved to another day
  const repl = new Map(), used = new Set();
  for (const [id, R] of rev) { const o = byId.get(id); let n = lines.find(l => l.repl === id); if (!n) n = lines.find(l => l.id > R.id && !isEd(l) && !used.has(l.id) && !hide.has(l.id) && (l.rsn || '') === (R.rsn || '') && (o.par ? l.code === o.code && l.par === o.par : !l.par)); if (n) { repl.set(n.id, id); used.add(n.id); } }
  const ov = new Map(), key = new Map(), sub = new Map(), shown = new Map(), info = new Map(), money = v => (Math.abs(v) / 100).toFixed(2);
  const rootOf = id => { let k = id, seen = 0; while (repl.has(k) && seen++ < 50) k = repl.get(k); return k; };
  lines.forEach((l, i) => { if (hide.has(l.id) || key.has(l.id)) return; const k = rootOf(l.id); if (k === l.id) { key.set(l.id, l.id); sub.set(l.id, 0); return; }
    const o = byId.get(repl.get(l.id)), R = rev.get(o.id), root = byId.get(k); key.set(l.id, k); sub.set(l.id, l.id); shown.set(l.id, k);
    const d = root && R && l.bdate === R.bdate ? { bdate: root.bdate, at: root.at } : { bdate: l.bdate, at: l.at }; ov.set(l.id, d);
    info.set(l.id, 'Changed from ' + (o.descr || o.code) + ' ' + money(o.amount) + ' by ' + (R.appr || R.user || '') + ': ' + (R.rsn || String(R.comment || '').replace(/^EDIT #\d+:\s*/, '')));
    if (!l.par) { const ot = taxOf.get(o.id) || []; taxesAfter(i).forEach((t, j) => { if (hide.has(t.id)) return; key.set(t.id, k); sub.set(t.id, t.id); if (ot[j]) shown.set(t.id, rootOf(ot[j].id) === ot[j].id ? ot[j].id : shown.get(ot[j].id) || ot[j].id); ov.set(t.id, d); }); } });
  return lines.filter(l => !hide.has(l.id)).sort((a, b) => key.get(a.id) - key.get(b.id) || sub.get(a.id) - sub.get(b.id))
    .map(l => ({ ...l, ...(ov.get(l.id) || {}), shown: shown.get(l.id) || l.id, edInfo: info.get(l.id) || '', comment: String(l.comment || '').replace(/\s*\[(edited|entered) by [^\]]*\]/g, '').replace(/^Corrected \(was line \d+\)$/, '').trim() }));
}
// Things that look wrong on a folio are marked red with a note, but never stop the desk (owner, Dec 4: "highlight it, don't stop the work").
function folioIssues(f) {
  const r = f.res || {}, code = c => S.config.codes.find(x => x.code === c) || {}, bad = new Map(), notes = [];
  const pays = cleanFolioLines(f.lines || []).filter(l => l.amount < 0 && PAYTYPES.includes(code(l.code).type));
  for (const l of pays) if (code(l.code).type === 'CASH' && /^…\d{4}/.test(l.comment || '')) bad.set(l.id, 'Posted as ' + code(l.code).name + ' but it has a card\'s last 4 digits. Check how the guest paid.');
  const cashOnly = pays.length && pays.every(l => code(l.code).type === 'CASH'), cardOnly = pays.length && pays.every(l => code(l.code).type === 'CRED');
  if (r.payType === 'Card' && cashOnly) notes.push('"Pays with" says Card, but every payment is posted as cash or check.');
  if (r.payType === 'Cash' && cardOnly) notes.push('"Pays with" says Cash, but every payment is posted on a card.');
  for (const [, m] of bad) if (!notes.includes(m)) notes.push(m);
  return { bad, notes };
}
const folioWarnHtml = f => { const n = folioIssues(f).notes; return n.length ? `<div class="folwarn" role="note"><b>Please check:</b> ${n.map(esc).join(' ')}</div>` : ''; };
// Since Dec 4 (owner: "keep it at the same one") everyone sees the clean folio: an edited line keeps its number and place. Owners and managers
// see a small "edited" mark on it (hover shows what it was). The full trail stays in the reports and the reservation history.
function folioTable(f) { return folioTableAll({ ...f, lines: cleanFolioLines(f.lines) }); }
// "By" on the folio (owner, Dec 4): the initials of who posted or changed the line (JENIFER REFFETT -> JR, RHONDA -> RH).
// Blank for anything the owner posted or changed (own = 1); "AUD" for the automatic night audit.
const byInit = l => { if (l.own) return ''; const u = String(l.user || '').trim(); if (!u) return ''; if (/^automatic audit$/i.test(u)) return 'AUD'; const w = u.split(/[\s.@_-]+/).filter(Boolean); return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : w[0].slice(0, 2)).toUpperCase(); };
function folioTableAll(f) { const n = v => v < 0 ? '(' + money(-v) + ')' : money(v); const vd = new Set(); let vc = ''; for (const x of f.lines) { if (/^VOID:/.test(x.comment || '')) { vd.add(x.id); vc = x.code; } else if (vc && x.par === vc && !x.comment) vd.add(x.id); else { vc = ''; if (x.voided) vd.add(x.id); } } return `<table class="foltab"><tr><th>Item #</th><th>Date</th><th>Posting Date</th><th>Description</th><th>Comments</th><th>By</th><th class="num">Amount</th></tr>${f.lines.map(l => { const why = folioIssues(f).bad.get(l.id); const k = S.config.codes.find(x => x.code === l.code), isTax = !!l.par && S.config.taxes.some(t => t.code === l.code), edited = f.lines.some(x => String(x.comment || '').startsWith('EDIT #' + l.id + ':'));
    const isPay = !!k && PAYTYPES.includes(k.type) && !l.par && !/^EDIT #/.test(l.comment || '');
    const isAdj = l.amount < 0 && !l.par && /^ADJ:/.test(l.comment || ''), canEd = can('edit') && !edited && (isPay ? l.amount !== 0 : (l.amount > 0 || isAdj) && (isTax || (k && !PAYTYPES.includes(k.type) && k.type !== 'ADMIN' && !l.par)));
    return `<tr class="${why ? 'folbad' : l.code === 'CCF' ? 'folfee' : ''}${vd.has(l.id) ? ' folvoid' : ''}" title="${why ? esc(why) + ' · ' : ''}${l.own ? '' : 'Posted by ' + esc(l.user)}"><td>${l.shown || l.id}${canEd ? ` <a href="#" class="ledit" data-act="lineEdit" data-id="${l.id}" title="Edit this line (manager)">Edit</a>` : ''}</td><td class="fdate">${dshort(l.bdate)}</td><td>${fstamp(l.at)}</td><td>${esc(folDescr(l))}</td><td>${esc(l.comment)}${l.edInfo && boss() ? ` <span class="edmark" title="${esc(l.edInfo)}" aria-label="edited">★</span>` : ''}</td><td class="by" title="${l.own ? '' : esc(l.user || '')}">${esc(byInit(l))}</td><td class="num">${n(l.amount)}</td></tr>`; }).join('') || '<tr><td colspan="7" class="empty">Nothing is posted yet.</td></tr>'}<tr class="folbalrow"><td colspan="6" class="num">Balance:</td><td class="num" id="folBal">${n(f.balance)}</td></tr>${f.stay && f.stay.nights ? `<tr class="folstayrow"><td colspan="6" class="num">${f.stay.owed > 0 ? 'Still owed for the whole stay' : 'Paid for the whole stay'} (${f.stay.nights} more night${f.stay.nights === 1 ? '' : 's'} to ${esc(dshort(f.stay.depart))}):</td><td class="num"><b class="${f.stay.owed > 0 ? 'owe' : 'paidok'}">${f.stay.owed > 0 ? money(f.stay.owed) : money(0)}</b></td></tr>` : ''}</table>`; }
// Future folio (owner, Dec 8 2026): what the night audit will post, night by night, to check-out, and the balance it will leave. Nothing is posted.
function futureHtml(F) {
  const f = F.future; if (!f) return '<p class="hint" style="padding:20px">Loading the future folio…</p>';
  const nm = code => (S.config.codes.find(k => k.code === code) || S.config.taxes.find(t => t.code === code) || {}).name || code, wd = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const G = []; for (const x of f.lines) { if (x.par && G.length) G[G.length - 1].tax += x.amount; else G.push({ ...x, tax: 0 }); }   // one row per charge, its taxes beside it
  let run = F.balance, last = ''; const canRate = can('rate') && ['reserved', 'inhouse'].includes(F.res.status) && !F.res.dayUse;
  const rows = G.map(x => { run += x.amount + x.tax; const day = x.bdate !== last; last = x.bdate; const ed = canRate && x.code === 'RM' && !x.par; return `<tr class="${day ? 'ffday' : ''}"><td>${day ? esc(dshort(x.bdate)) + ' <span class="hint">' + wd(x.bdate) + '</span>' : ''}</td><td>${esc(nm(x.code))}</td><td>${esc(x.comment)}</td><td class="num">${ed ? `<input class="ffrate" data-ffrate="${esc(x.bdate)}" value="${(x.amount / 100).toFixed(2)}" inputmode="decimal" title="Type the rate for this night and press Enter">` : money(x.amount)}</td><td class="num">${money(x.tax)}</td><td class="num">${money(x.amount + x.tax)}</td><td class="num">${money(run)}</td></tr>`; }).join('');
  const nights = new Set(f.lines.filter(x => x.code === 'RM' && !x.par).map(x => x.bdate)).size, end = F.balance + f.total;
  return `<div class="wrap folwrap"><table class="folio fft"><tr><th>Night</th><th>Description</th><th>Comments</th><th class="num">Amount</th><th class="num">Tax</th><th class="num">Total</th><th class="num">Balance</th></tr>${rows || '<tr><td colspan="7" class="hint">Nothing more to post on this stay.</td></tr>'}</table></div>
    <div class="fftot"><div><span>Balance now</span><b>${money(F.balance)}</b></div><div><span>Still to post (${nights} night${nights === 1 ? '' : 's'}, with tax)</span><b>${money(f.total)}</b></div><div class="big"><span>Balance at check-out (${esc(dshort(F.res.depart))})</span><b class="${end > 0 ? 'neg' : ''}">${money(end)}</b></div></div>
    ${canRate ? `<p class="hint ffedhint">To change a night's rate, type it in the Amount box and press Enter. <label><input type="checkbox" id="ffToEnd"${FO.ffToEnd ? ' checked' : ''}> Also use it for every night after</label></p>` : ''}
    <p class="hint">What the night audit will post if nothing changes: room rate, package, recurring charges, extra-guest and pet charges, and taxes. Payments not yet made are not counted.</p>`;
}
function drawFolio() {
  const r = FO.res, b = FO.balance, L = (act, label, x) => `<a href="#" data-act="${act}" ${x || ''}>${label}</a>`, G = h => `<div class="ag">${h}</div>`;
  const nShown = cleanFolioLines(FO.lines).length, view = `Viewing lines 1 through ${nShown} of ${nShown}`;
  $('#modal').innerHTML = `<div class="mback pgback"><div class="mbox page"><div class="pg"><div class="pgmain"><div class="mtitle folt" id="folTitle">Guest Folio${S.shift ? ' - Shift: ' + esc(S.shift.id) : ''}</div>
    ${remHtml(r)}${typeof gpFolBan === 'function' ? gpFolBan() : ''}<div id="postBox"></div>${folioWarnHtml(FO)}<div class="foltabs"><button class="${FO.tab === 'future' || FO.tab === 'photos' ? '' : 'on'}" data-act="folTab" data-t="posted">Posted</button>${['reserved', 'inhouse'].includes(r.status) ? `<button class="${FO.tab === 'future' ? 'on' : ''}" data-act="folTab" data-t="future">Future Folio</button>` : ''}${typeof gpFolTab === 'function' ? gpFolTab() : ''}</div>
    ${FO.tab === 'photos' && typeof gpFolBody === 'function' ? gpFolBody() : FO.tab === 'future' ? futureHtml(FO) : `<div class="folview">${view}</div><div class="wrap folwrap">${folioTable(FO)}</div><div class="folview">${view}</div>`}</div>
    <aside class="pside"><h3>Overview</h3><dl><dt>Guest Status:</dt><dd class="big">${{ reserved: 'Reserved', inhouse: 'In House', out: 'Checked Out', cancelled: 'Cancelled', noshow: 'No Show' }[r.status]}</dd><dt>First Name:</dt><dd>${esc(r.first || '')}</dd><dt>Last Name:</dt><dd>${esc(r.last || '')}</dd><dt>Account #:</dt><dd>${esc(r.conf)}</dd><dt>Room #:</dt><dd>${esc(r.room || '')}</dd><dt>Balance:</dt><dd>${b < 0 ? '(' + money(-b) + ')' : money(b)}</dd>${stayOwedHtml(FO.stay)}</dl>
    <h3>Actions</h3><div class="alinks groups">${G(L('folioBack', 'Back'))}${G(L('postOpen', 'Post Charge', 'data-kind="charge"') + L('postOpen', 'Post Payment', 'data-kind="payment"') + L('postOpen', 'Post Adjustment', 'data-kind="adjust"'))}${G(L('printFolio', 'Print'))}${boss() ? G(L('folioVoidAll', 'Void Whole Folio')) : ''}${r.status === 'inhouse' ? G(L('folioCheckOut', 'Check Out') + (r.dayUse ? '' : L('recheck', 'Check Out &amp; Re-Check In'))) : ''}${G(L('recurring', 'Recurring Charges', 'data-src="fo"') + (['reserved', 'inhouse'].includes(r.status) ? L('remAdd', 'Add Reminder') : ''))}${G(L('emailFolio', 'Email Folio'))}${G('<a href="#" data-ka="open">Card Terminal</a>')}</div></aside></div></div></div>`;
  if (typeof gpFolioHook === 'function') gpFolioHook();
}
// Under Post a charge: says which taxes this charge gets (or that it gets none), and with "already includes tax" ticked shows the split.
function chargeTaxHint() {
  const h = $('#p_taxHint'); if (!h) return; const k = S.config.codes.find(x => x.code === $('#p_code').value) || {}, rec = $('#p_recur') && $('#p_recur').checked;
  const rm = S.config.codes.find(x => x.code === 'RM') || S.config.codes.find(x => x.type === 'ROOM') || {}, tx = [...new Set((k.tax || []).concat(rec ? rm.tax || [] : []))].map(tc => S.config.taxes.find(x => x.code === tc)).filter(Boolean);   // recurring charges get the room taxes too (owner, Dec 7)
  const w = $('#p_inclWrap'), ck = $('#p_incl'); if (w) { w.hidden = !tx.length || rec; w.style.display = w.hidden ? 'none' : 'flex'; } const incl = ck && ck.checked && tx.length && !rec, amt = toCents($('#p_amt').value) || 0;
  if (!tx.length) { h.innerHTML = '<b>No tax</b> is added to this charge. The guest is charged exactly the amount you type.'; return; }
  const names = tx.map(t => esc(t.name) + ' ' + t.pct + '%').join(', '), sum = b => tx.reduce((s, t) => s + Math.round(b * t.pct / 100), 0);
  if (!incl) { h.innerHTML = (rec ? 'Every night the taxes are added (' : 'Taxes are added automatically (') + names + ')' + (amt ? ': ' + money(amt) + ' + ' + money(sum(amt)) + ' tax = <b>' + money(amt + sum(amt)) + '</b>.' : '.'); return; }
  let base = Math.round(amt / (1 + tx.reduce((s, t) => s + t.pct, 0) / 100)), best = 0; for (let b = base + 3; b >= Math.max(1, base - 3); b--) { if (b + sum(b) === amt) { best = b; break; } if (b + sum(b) < amt && !best) best = b; } base = best || base;
  h.innerHTML = amt ? 'Posts <b>' + money(base) + '</b> + ' + money(amt - base) + ' tax = <b>' + money(amt) + '</b> on the folio (' + names + ').' : 'Type the total the guest pays; the pre-tax amount is worked out for you (' + names + ').';
}
function postOpen(kind) {
  const bal = FO.balance, pay = ['CASH', 'CRED', 'AREC', 'GFTCRD'], rwm = kind === 'payment' && rwOn() && FO.res.memberId ? rwMem(FO.res.memberId) : null, rwc = S.rewards, pv = rwc.pointValue;
  const canRw = !!rwm && pv >= 1 && rwm.points >= rwc.minRedeem && Math.floor(bal / pv) >= rwc.minRedeem, rwDef = canRw ? Math.min(rwm.points, Math.floor(bal / pv)) : 0;
  const codes = S.config.codes.filter(k => k.code === 'RW' ? canRw : kind === 'payment' ? pay.includes(k.type) : !pay.includes(k.type) && k.type !== 'ADMIN');
  if (kind === 'payment') return payPage(codes, bal, canRw, rwDef);
  $('#postBox').innerHTML = `<div class="postcard"><b>${{ charge: 'Post a charge', payment: 'Post a payment', adjust: 'Post an adjustment (takes a charge off)' }[kind]}</b><div class="grid" style="margin-top:8px">
    <label>${kind === 'payment' ? 'Payment type' : 'Charge'}<select id="p_code">${codes.map(k => `<option value="${esc(k.code)}">${esc(k.name)}</option>`).join('')}</select></label>
    <label class="c3" id="p_amtWrap">Amount<input id="p_amt" inputmode="decimal" value="${kind === 'payment' && bal > 0 ? (bal / 100).toFixed(2) : ''}"></label>
    ${canRw ? `<label class="c3" id="p_ptsWrap" hidden>Points to redeem<input id="p_pts" inputmode="numeric" value="${rwDef}" data-max="${rwDef}"></label><span class="hint rwval" id="p_ptsVal" hidden></span>` : ''}
    ${kind === 'payment' ? '<label class="c2">Card last 4<input id="p_last4" maxlength="4" inputmode="numeric"></label>' : ''}
    <label class="${kind === 'payment' ? 'c3' : 'c6'}">${kind === 'adjust' ? 'Reason *' : 'Comment'}<input id="p_note" maxlength="150"></label></div>
    ${kind === 'charge' && ['reserved', 'inhouse'].includes(FO.res.status) ? `<div class="c12 postfreq" style="display:flex;gap:18px;margin-top:8px"><label class="chk"><input type="radio" name="p_freq" id="p_once" value="once" checked> One time (post it now)</label><label class="chk"><input type="radio" name="p_freq" id="p_recur" value="recur"> Recurring (every night at the night audit, first one tonight, until check-out)</label></div>` : ''}
    ${kind === 'charge' ? '<label class="chk" id="p_inclWrap" style="margin-top:8px;display:flex;align-items:center;justify-content:flex-start;gap:8px"><input type="checkbox" id="p_incl" style="flex:none;width:20px;height:20px;margin:0"> The amount I typed already includes tax (work out the pre-tax amount for me)</label>' : ''}
    <p class="hint" style="margin:8px 0 0">${kind === 'charge' ? '<span id="p_taxHint">Taxes are added automatically.</span>' : kind === 'adjust' ? 'The taxes on that amount come off too.' : 'Run the card on your terminal first. "Guest Refund" and "Cash Paid Out" give money back.'}</p>
    <div class="mfoot" style="margin-top:8px"><button class="btn sm" data-act="postCancel">Cancel</button><button class="btn sm green" data-act="postSave" data-kind="${kind}">Post</button></div></div>`;
  $('#p_amt').focus(); if (kind === 'charge') chargeTaxHint();
}
// Post Payment is its own page ("Transaction Detail"): payment method, comments, amount, cash tendered and the change due,
// CANCEL and SAVE in the middle, the guest on the right. The ids are the same as the small form, so postSave() works for both.
function payPage(codes, bal, canRw, rwDef) {
  const r = FO.res, R = (lab, inner, id, req) => `<label class="trow"${id ? ` id="${id}"` : ''}><span>${req ? '<i class="req">*</i> ' : ''}${lab}:</span>${inner}</label>`;
  $('#modal').innerHTML = `<div class="mback pgback"><div class="mbox page" id="txPage"><div class="pg"><div class="pgmain txd"><div class="mtitle txt">Transaction Detail</div>
    <div class="txsub">${S.shift ? 'Shift: ' + esc(S.shift.id) + ' - ' : ''}User ID: ${esc((S.me && S.me.name) || '')}</div><div class="txreq"><i class="req">*</i> Required</div>
    <div class="txf">${R('Payment Method', `<select id="p_code">${codes.map(k => `<option value="${esc(k.code)}">${esc(k.name)}</option>`).join('')}</select>`, '', 1)}
      ${R('Comments', '<input id="p_note" maxlength="150">')}
      ${R('Amount', `<input id="p_amt" inputmode="decimal" value="${bal > 0 ? (bal / 100).toFixed(2) : ''}">${FO.stay ? ' <button type="button" class="btn sm estbtn" data-act="payEst" title="Put the whole stay\'s cost in the Amount"><span class="estdot">🔵</span> View Estimated Cost</button>' : ''}`, 'p_amtWrap', 1)}
      ${FO.stay ? '<div class="trow" id="p_estRow" hidden><span></span><div class="hint pest" id="p_est"></div></div>' : ''}
      ${(S.config.payFeePct || 0) > 0 ? `<div class="trow" id="p_feeRow"><span>Card Fee:</span><span class="pfee"><input type="checkbox" id="p_fee" checked><label for="p_fee">Add ${esc(String(S.config.payFeePct))}% card fee</label><b id="p_feeAmt"></b></span></div><div class="trow" id="p_feeTotRow"><span>Charge the Card:</span><b id="p_feeTot" class="pfeetot"></b></div>` : ''}
      ${typeof splitHtml === 'function' ? splitHtml(codes, R) : ''}
      ${canRw ? R('Points to redeem', `<input id="p_pts" inputmode="numeric" value="${rwDef}" data-max="${rwDef}">`, 'p_ptsWrap') + '<span class="hint rwval" id="p_ptsVal" hidden></span>' : ''}
      ${R('Refund to', `<select id="p_rfTo">${S.config.codes.filter(k => k.code === 'CA' || k.type === 'CRED' || k.code === 'CK').map(k => `<option value="${esc(k.code)}">${esc(k.name)}</option>`).join('')}</select>`, 'p_rfRow', 1)}
      ${R('Card last 4', '<input id="p_last4" maxlength="4" inputmode="numeric" class="short">', 'p_l4row')}
      ${R('Cash Tendered', '<input id="p_got" inputmode="decimal" placeholder="0.00" autocomplete="off">', 'p_gotRow', 1)}
      <div class="trow" id="p_chgRow"><span>Change Due:</span><b id="p_chg" class="cbchg"></b></div>
      ${S.me && S.me.role === 'owner' ? (() => { const names = [...new Set([S.me.name].concat(S.res.flatMap(x => (x.history || []).map(h => h.by))).filter(n => n && !/night audit|^system$/i.test(n)))];
        return R('Posting date', `<input type="date" id="p_bdate" value="${B()}" min="${addDays(B(), -14)}" max="${B()}">`, 'p_bdRow') + R('Posted for', `<select id="p_for">${names.map(n => `<option ${n === S.me.name ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`, 'p_forRow')
          + '<p class="hint" style="margin:0;max-width:520px">Owner only: for a payment that was taken but not entered. Pick the day it was taken and the clerk who took it, so it shows on that day\'s and that clerk\'s shift report. The folio line notes that you entered it.</p>'; })() : ''}</div>
    <div class="savebar txbar"><button class="btn blue" data-act="postCancel">CANCEL</button><button class="btn blue" data-act="postSave" data-kind="payment">SAVE</button></div>
    <p class="hint" style="text-align:center">Run the card on your terminal first. "Guest Refund" and "Cash Paid Out" give money back.</p></div>
    <aside class="pside"><h3>Overview</h3><dl><dt>Guest Status:</dt><dd class="big">${{ reserved: 'Reserved', inhouse: 'In House', out: 'Checked Out', cancelled: 'Cancelled', noshow: 'No Show' }[r.status]}</dd><dt>Guest Name:</dt><dd>${esc(gname(r))}</dd>${otaOf(r) ? `<dt>Booked on:</dt><dd>${otaTag(r)}${esc(otaOf(r).n)}${r.otaRes ? ' · #' + esc(r.otaCode || r.otaRes) : ''}</dd>` : ''}<dt>Account #:</dt><dd>${esc(r.conf)}</dd><dt>Room:</dt><dd>${esc(r.room || '')}</dd><dt>Balance:</dt><dd>${bal < 0 ? '(' + money(-bal) + ')' : money(bal)}</dd>${stayOwedHtml(FO.stay)}</dl>
    <dl class="txmeta"><dt>Post Date:</dt><dd>${esc(dmdy(B()))}</dd>${S.shift ? `<dt>Shift:</dt><dd>${esc(S.shift.id)}</dd>` : ''}<dt>User ID:</dt><dd>${esc((S.me && S.me.name) || '')}</dd><dt>Transaction Status:</dt><dd>Post</dd></dl></aside></div></div></div>`;
  payPageRows(); $('#p_amt').focus();
  // "Posted for" (owner): every login of this hotel, so a payment can go on the clerk who took it
  if ($('#p_for')) api('/account/users').then(R => { const sel = $('#p_for'); if (!sel) return; const have = new Set([...sel.options].map(o => o.value)); for (const u of R.users || []) if (u.name && !have.has(u.name)) { sel.insertAdjacentHTML('beforeend', `<option>${esc(u.name)}</option>`); have.add(u.name); } }).catch(() => { /* the owner's own name stays */ });
}
// Which rows show for the chosen payment method: Cash Tendered and Change Due for cash, Card last 4 for cards.
function payPageRows() {
  const pc = $('#p_code'); if (!pc || !$('#txPage')) return; const cash = pc.value === 'CA', rf = pc.value === 'GR';
  // Guest Refund: "Refund to" picks how the money goes back: Cash, a card (with its last 4) or a check. A card or check refund is
  // posted on that card's own code as a refund, so the shift report takes it off the card total, not the cash.
  // Deposit returns: the money goes back the way it came in, so the first time Guest Refund is picked, "Refund to" and the card's
  // last 4 are filled from the guest's latest payment on this folio (the desk can still change them).
  if (rf && !pc.dataset.rfSet) { pc.dataset.rfSet = '1'; const last = (FO.lines || []).slice().reverse().find(l => l.amount < 0 && [...$('#p_rfTo').options].some(o => o.value === l.code));
    if (last) { $('#p_rfTo').value = last.code; const m = String(last.comment || '').match(/…(\d{4})/); if (m) $('#p_last4').value = m[1]; } }
  const k = S.config.codes.find(x => x.code === (rf ? $('#p_rfTo').value : pc.value)) || {};
  $('#p_gotRow').hidden = !cash; $('#p_chgRow').hidden = !cash; $('#p_rfRow').hidden = !rf; $('#p_l4row').hidden = k.type !== 'CRED';
  const amt = $('#p_amt'), owed = -(FO.balance || 0); if (rf && owed > 0 && (!amt.value.trim() || amt.dataset.auto)) { amt.value = (owed / 100).toFixed(2); amt.dataset.auto = '1'; }
  if ($('#p_ptsWrap')) rwPostToggle(); folioCashCalc(); if (typeof splitRows === 'function') splitRows(); payFeeCalc();
}
// Card fee on payments (owner, Dec 9 2026): for a card, the fee row shows the fee and what to run on the terminal (amount + fee). The server posts the fee.
const payFeeOn = () => { const pc = $('#p_code'), k = pc && S.config.codes.find(x => x.code === pc.value); return !!(k && k.type === 'CRED' && (S.config.payFeePct || 0) > 0 && $('#p_fee')); };
const payFeeOf = amt => Math.round(amt * Math.round((S.config.payFeePct || 0) * 100) / 10000);
function payFeeCalc() {
  const row = $('#p_feeRow'); if (!row) return; const on = payFeeOn(); row.hidden = !on; $('#p_feeTotRow').hidden = !on || !$('#p_fee').checked; if (!on) return;
  const amt = toCents($('#p_amt').value) || 0, fee = $('#p_fee').checked ? payFeeOf(amt) : 0;
  $('#p_feeAmt').textContent = amt > 0 ? '+ ' + money(payFeeOf(amt)) : ''; $('#p_feeTot').textContent = money(amt + fee);
}
// Line edit (owner / manager, Erin's request): change a charge's amount and/or take its taxes off. The server reverses the old
// line and posts the corrected one, so the trail stays on the folio.
function lineEditOpen(id) {
  const l = FO.lines.find(x => x.id === +id); if (!l) return; const k = S.config.codes.find(x => x.code === l.code), isPay = !!k && PAYTYPES.includes(k.type) && !l.par, own = S.me && S.me.role === 'owner';
  // Paid by (owner, Dec 4): a payment posted as Cash that was really a card (or the other way) can be changed here
  const payOpts = isPay && k.type !== 'AREC' ? S.config.codes.filter(x => PAYTYPES.includes(x.type) && x.type !== 'AREC' && !x.inactive && !['GR', 'PO'].includes(x.code) || x.code === l.code) : [];
  const l4 = (String(l.comment || '').match(/(?:\.\.\.|…)(\d{4})/) || [])[1] || '';
  const payExtra = isPay ? `<p class="hint c12">Payment posted ${esc(dshort(l.bdate))} by ${esc(l.user)}. Type the right amount, or 0 to take it off.${l.bdate < B() ? ` The change is booked on ${esc(dshort(l.bdate))}, so today's drawer and reports do not change.` : ''}</p>` + (payOpts.length > 1 ? `<label class="c8">Paid by<select id="le_code">${payOpts.map(x => `<option value="${esc(x.code)}"${x.code === l.code ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label><label class="c4" id="le_l4row">Card last 4<input id="le_l4" inputmode="numeric" maxlength="4" value="${esc(l4)}"></label>` : '') + (own ? `<label class="c6">Business date<input type="date" id="le_bdate" value="${esc(l.bdate)}" min="${esc(l.bdate < addDays(B(), -14) ? l.bdate : addDays(B(), -14))}" max="${B()}"></label><label class="c6">Clerk<select id="le_for"><option>${esc(l.user)}</option></select></label>` : '') : '';
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="leBox"><div class="mbox sm"><div class="mtitle thin">Edit line ${l.id}: ${esc(folDescr(l))}</div>
    <div class="grid"><label class="c12">Amount (now ${money(Math.abs(l.amount))})<input id="le_amt" inputmode="decimal" value="${(Math.abs(l.amount) / 100).toFixed(2)}"></label>${payExtra}
    ${isPay ? '' : l.par ? '<p class="hint c12">This is a tax line. Type the right tax amount, or 0 to take this tax off.</p>' : (l.amount < 0 ? '<p class="hint c12">This is an adjustment (money taken off the bill). Type the right amount, or 0 to take the adjustment off.</p>' : '') + '<label class="c12 chk"><input type="checkbox" id="le_notax"> No tax on this line (takes its taxes off)</label>'}
    <label class="c12">Why * <input id="le_why" maxlength="120" placeholder="For example: Booking.com prepaid, tax exempt"></label></div>
    <div class="err" id="le_err"></div><div class="mfoot"><button class="btn" data-act="leCancel">Cancel</button><button class="btn blue" data-act="leSave" data-id="${l.id}">Save</button></div></div></div>`);
  $('#le_amt').focus();
  const leL4 = () => { const sel = $('#le_code'); if (!sel) return; $('#le_l4row').hidden = (S.config.codes.find(x => x.code === sel.value) || {}).type !== 'CRED'; }; if ($('#le_code')) { $('#le_code').addEventListener('change', leL4); leL4(); }
  if ($('#le_for')) api('/account/users').then(R => { const sel = $('#le_for'); if (!sel) return; const have = new Set([...sel.options].map(o => o.value)); for (const u of R.users || []) if (u.name && !have.has(u.name)) { sel.insertAdjacentHTML('beforeend', `<option>${esc(u.name)}</option>`); have.add(u.name); } }).catch(() => {});
}
async function lineEditSave(id) {
  const why = $('#le_why').value.trim(); if (!why) return fixBox([['#le_why', 'Type why the line is changed.']]);
  const lc = $('#le_code'), l4on = lc && !$('#le_l4row').hidden, l4v = l4on ? $('#le_l4').value.trim() : '';
  if (l4on && l4v && !/^\d{4}$/.test(l4v)) return fixBox([['#le_l4', 'Type the last 4 digits of the card.']]);
  const orig = FO.lines.find(x => x.id === +id) || {}, origL4 = (String(orig.comment || '').match(/(?:\.\.\.|…)(\d{4})/) || [])[1] || '';
  try { await op('lineEdit', { res: FO.res.id, id: +id, amount: toCents($('#le_amt').value), ...(lc ? { code: lc.value, last4: l4on && l4v && l4v !== origL4 ? l4v : undefined } : {}), noTax: !!($('#le_notax') && $('#le_notax').checked), reason: why, ...($('#le_bdate') ? { bdate: $('#le_bdate').value !== B() ? $('#le_bdate').value : undefined, asUser: $('#le_for').value } : {}) }); }
  catch (e) { $('#le_err').textContent = e.message; return; }
  $('#leBox').remove(); FO = await api('/folio?id=' + FO.res.id); drawFolio(); refresh(); toast('Line changed.');
}
async function postSave(kind) {
  await run(async () => { if ($('#p_code').value === 'RW') { const points = parseInt($('#p_pts').value, 10); if (!(points > 0)) throw new Error('Type the points to redeem.'); await op('post', { res: FO.res.id, kind, code: 'RW', points, comment: $('#p_note').value }); FO = await api('/folio?id=' + FO.res.id); drawFolio(); await refresh(); return toast('Redeemed ' + points.toLocaleString('en-US') + ' points.'); }
    const amount = toCents($('#p_amt').value); if (!(amount > 0)) throw new Error('Type an amount above zero.');
    if (kind === 'charge' && $('#p_recur') && $('#p_recur').checked) {   // one step for a recurring charge (owner, Dec 4): saved on the stay, the night audit posts it each night
      await op('recurAdd', { id: FO.res.id, code: $('#p_code').value, amount, comment: $('#p_note').value, from: B(), to: '' });
      FO = await api('/folio?id=' + FO.res.id); drawFolio(); refresh(); return toast('Recurring charge saved: it posts every night at the night audit (first one tonight). See Recurring Charges to change or stop it.'); }
    const got = kind === 'payment' && $('#p_code').value === 'CA' && $('#p_got') ? toCents($('#p_got').value) || 0 : 0; if (got && got < amount) throw new Error('The cash received is less than the amount. Type the amount the guest is paying.');
    const cash = got ? { got, keep: amount, change: got - amount } : null, note = $('#p_note').value + (cash ? ($('#p_note').value ? ' · ' : '') + 'Cash received ' + money(got) + (cash.change ? ', change ' + money(cash.change) : '') : '');
    const rfTo = $('#p_code').value === 'GR' && $('#p_rfTo') ? $('#p_rfTo').value : '', rfCard = rfTo && rfTo !== 'CA';
    if (rfCard && (S.config.codes.find(x => x.code === rfTo) || {}).type === 'CRED' && !/^\d{4}$/.test(($('#p_last4').value || '').trim())) return fixBox([['#p_last4', 'Type the last 4 digits of the card the money goes back to.']]);
    const sp = kind === 'payment' && typeof splitRead === 'function' ? splitRead() : null;   // split payment (split.js): a second method and amount, posted right after the first
    const late = kind === 'payment' && $('#p_bdate') ? { bdate: $('#p_bdate').value !== B() ? $('#p_bdate').value : undefined, asUser: $('#p_for').value !== S.me.name ? $('#p_for').value : undefined } : {};
    const feeTxt = kind === 'payment' && payFeeOn() && $('#p_fee').checked ? money(amount + payFeeOf(amount)) + ' on the card (' + money(amount) + ' + ' + money(payFeeOf(amount)) + ' card fee)' : '';
    await op('post', { ...late, res: FO.res.id, kind, inclTax: !!(kind === 'charge' && $('#p_incl') && $('#p_incl').checked && !$('#p_inclWrap').hidden), code: rfCard ? rfTo : $('#p_code').value, refund: rfCard || undefined, cardFee: kind === 'payment' && payFeeOn() && $('#p_fee').checked || undefined, amount, comment: ((sp ? 'Split 1 of 2' + (note ? ' · ' : '') : '') + note).slice(0, 150), last4: $('#p_last4') && !($('#p_l4row') && $('#p_l4row').hidden) ? $('#p_last4').value : '' });
    if (sp) { try { await op('post', { ...late, res: FO.res.id, kind, code: sp.code, amount: sp.amount, cardFee: sp.cardFee || undefined, comment: ('Split 2 of 2' + ($('#p_note').value ? ' · ' + $('#p_note').value : '')).slice(0, 150), last4: sp.last4 }); } catch (e) { await changeBox(cash); FO = await api('/folio?id=' + FO.res.id); drawFolio(); refresh(); throw new Error('The first payment (' + money(amount) + ') was posted, but the second one was not: ' + e.message + ' Post the second payment again from Post Payment.'); } }
    await changeBox(cash); FO = await api('/folio?id=' + FO.res.id); drawFolio(); refresh(); toast(sp ? 'Posted both payments: ' + money(amount) + (feeTxt ? ' (' + feeTxt + ')' : '') + ' and ' + money(sp.amount) + (sp.cardFee ? ' (' + money(sp.amount + payFeeOf(sp.amount)) + ' on the card, with the ' + money(payFeeOf(sp.amount)) + ' card fee)' : '') + '.' : feeTxt ? 'Posted ' + feeTxt + '.' : 'Posted.'); if (kind === 'charge' && typeof chHintPosted === 'function') chHintPosted(); });
}

/* ---------- printing ---------- */
// Every printout carries the hotel's logo (Setup > Sell Online > logo). A logo that is not loaded yet is waited for, so it is never missing on paper.
function printHtml(html) { const el = $('#print'); el.innerHTML = html; printStamp = Date.now(); if ([...el.querySelectorAll('img')].every(i => i.complete)) return window.print(); return pfWaitImages().then(() => window.print()); }
// Dec 8, 2026 (owner: "Print does nothing on the Departure list"):
// 1) Inside the phone / tablet app the web view has no print of its own: the app prints (window.HotelAndroid.print() / window.HotelIOS.print()).
//    An app too old for that says so instead of doing nothing.
// 2) The browser's own Print (Ctrl+P, menu) used to give an empty page, because print shows only #print: when #print was not just filled
//    by a Print button, it is filled with what is on the screen (the open window, or the page) right before printing.
let printStamp = 0;   // when #print was last filled by a Print button
// Owner, Dec 16: EVERY printout says when it was printed and by whom (date, time, user ID), whatever is printed.
// Report sheets get it in their footer line; anything else (folio, registration card, lists, receipts…) gets a line at the end.
function stampPrint() {
  const el = document.getElementById('print'); if (!el || !el.innerHTML.trim() || typeof S === 'undefined' || !S || !S.me) return;
  const id = S.me.email || S.me.username || '', who = (S.me.name || id) + (id && id !== S.me.name ? ' (' + id + ')' : '');
  const txt = 'Printed ' + printedAt() + ' by ' + who + (S.config && S.config.name ? ' · ' + S.config.name : '');
  el.querySelectorAll('.prstamp').forEach(x => x.remove());
  const feet = el.querySelectorAll('.sh-foot');
  if (feet.length) feet.forEach(f => { const sp = f.querySelector('span'); if (sp) sp.textContent = 'Date/Time of Printing: ' + printedAt() + ' · Printed by: ' + who; });
  else { const d = document.createElement('div'); d.className = 'prstamp'; d.textContent = txt; el.appendChild(d); }
}
(function () {
  const nat = window.print ? window.print.bind(window) : null;
  window.print = function () {
    stampPrint();
    const b = appBridge();
    if (b) {
      if (typeof b.print === 'function') { try { b.print(); } catch (e) { toast('Could not open printing: ' + e.message, true); } return; }
      toast('Printing needs the newest Hotel Desk app. Update the app, or print from a computer.', true); return;
    }
    if (nat) nat();
  };
  const fill = () => {
    const el = document.getElementById('print'); if (!el || (el.innerHTML.trim() && Date.now() - printStamp < 5000) || !S) return;
    try { el.innerHTML = screenPrintHtml(); } catch (e) { /* leave it */ }
  };
  window.addEventListener('beforeprint', () => { fill(); stampPrint(); });
  document.addEventListener('DOMContentLoaded', () => { const el = document.getElementById('print'); if (el && window.MutationObserver) new MutationObserver(() => { printStamp = Date.now(); }).observe(el, { childList: true, subtree: true }); });
})();
// What is on the screen right now, as a printed sheet: the open window (folio, reservation, ...) or else the page. Buttons, boxes and menus are left out.
function screenPrintHtml() {
  const box = document.querySelector('#modal .mbox'), src = box || document.querySelector('#app main');
  if (!src) return '';
  const c = src.cloneNode(true);
  c.querySelectorAll('button, .bar, .rbtns, .lst-date, .lst-q, .mfoot, script, .chbtn, .asfab, .menu, .rtabs, .hline, [data-noprint]').forEach(x => x.remove());
  c.querySelectorAll('input, select, textarea').forEach(x => { const v = x.tagName === 'SELECT' ? (x.options[x.selectedIndex] || {}).text || '' : x.type === 'checkbox' || x.type === 'radio' ? (x.checked ? '☑' : '☐') : x.value; const sp = document.createElement('span'); sp.textContent = v || ''; x.replaceWith(sp); });
  c.querySelectorAll('td.lst-btn').forEach(x => x.remove()); c.querySelectorAll('table.lst tr').forEach(tr => { const f = tr.firstElementChild; if (f && f.tagName === 'TH' && !f.textContent.trim()) f.remove(); });
  const h = c.querySelector('h1, .mtitle, .pgt, .pgt-c'), title = h ? h.textContent.trim() : (S.config.name || 'Hotel Desk'); if (h) h.remove();
  return sheet(title, c.innerHTML);
}
// The PRINT button of the lists (Arrivals, Departures, In House): the list as it is shown (same sort and search), without the buttons.
function printList() { printHtml(screenPrintHtml()); }
const letterHead = () => { const c = S.config, a = [c.address, cityLineC(c)].filter(Boolean).join(', '), logo = pfLogo(); return `${logo ? '<div class="lh-logo">' + logo + '</div>' : ''}<h1>${esc(c.name)}</h1><div>${esc(a)}${c.phone ? (a ? ' · ' : '') + esc(c.phone) : ''}${c.fax ? ' · Fax ' + esc(c.fax) : ''}</div><hr>`; };

/* ---------- Reports ---------- */
const REPORTS = [['arrivals', 'Arrival List'], ['departures', 'Departure List'], ['inhouse', 'In House List'], ['vacant', 'Vacant Room List'], ['hkcheck', 'Housekeeping Check-off List'], ['ledger', 'Guest Ledger (balances)'], ['future', 'Future Availability (14 days)'],
  ['activity', 'Reservation Activity Report'], ['stats', 'Hotel Statistics'], ['closeout', 'Final Transaction Closeout'], ['shift', 'Shift Reconciliation'], ['journal', 'Hotel Journal Detail'], ['cancel', 'Cancellation List'], ['noshow', 'No Show Report'], ['araging', 'Accounts Receivable Aging'], ['grouppickup', 'Group Pickup'], ['shifts', 'Cashier Shifts'], ['rwmembers', 'Rewards Program Members'], ['rwstats', 'Rewards Program Statistics'], ['maintenance', 'Maintenance Report']];
const REPORT_CATS = [
  ['TOP 10 LIST', [['Shift Reconciliation', 'shift'], ['Vacant Room List', 'vacant'], ['Housekeeping Check-off List', 'hkcheck'], ['Final Transaction Closeout', 'closeout'], ['Hotel Statistics', 'stats'], ['In House List', 'inhouse'], ['Reservation Activity Report', 'activity']]],
  ['Emergency Reports', [['Account Balance Report', 'ledger'], ['Arrival List', 'arrivals'], ['Departure List', 'departures'], ['In House List', 'inhouse'], ['Vacant Room List', 'vacant']]],
  ['Accounting Reports', [['Final Transaction Closeout', 'closeout'], ['Hotel Statistics', 'stats'], ['Guest Ledger', 'ledger'], ['Hotel Journal Detail', 'journal'], ['Shift Reconciliation', 'shift'], ['Cashier Shifts', 'shifts']]],
  ['Front Desk Reports', [['Cancellation List', 'cancel'], ['No Show Report', 'noshow']]],
  ['Housekeeping Reports', [['Housekeeping Check-off List', 'hkcheck'], ['Maintenance Report', 'maintenance']]],
  ['Reservation Reports', [['Reservation Activity Report', 'activity'], ['10 Day Availability', 'future'], ['No Show Report', 'noshow']]],
  ['Group Reports', [['Group Pickup Summary', 'grouppickup']]],   // hidden by repCats() unless the hotel has a group
  ['Accounts Receivable Reports', [['Accounts Receivable Aging Report', 'araging']]]];
const NEWREP = id => ((S && S.reportCat) || []).find(x => x.id === id);   // the reports added in Nov 2026 come from the server (hotel-reports.js) so the list and the numbers cannot drift apart
const repCats = () => {
  const base = REPORT_CATS.filter(c => c[0] !== 'Group Reports' || usesGroups()).map(c => c[0] === 'Front Desk Reports' && rwOn() ? [c[0], c[1].concat([['Rewards Program Members', 'rwmembers'], ['Rewards Program Statistics', 'rwstats']])] : [c[0], c[1].slice()]);
  const add = (cat, name, id) => { let x = base.find(b => b[0] === cat); if (!x) { x = [cat, []]; base.push(x); } x[1].push([name, id]); };
  for (const e of (S.reportCat || [])) { add(e.cat, e.name, e.id); if (e.top) add('TOP 10 LIST', e.name, e.id); }
  // TOP 10 LIST (owner, Dec 13): the reports this hotel opens most come first (S.repTop, counted by the server for 90 days); the usual ones fill the rest.
  const top = base.find(b => b[0] === 'TOP 10 LIST'), names = new Map(REPORTS.map(([id, n]) => [id, n])); for (const b of base) for (const [n, id] of b[1]) names.set(id, n);
  if (top) { const out = []; for (const id of (S.repTop || []).concat(top[1].map(x => x[1]))) if (names.has(id) && !out.some(x => x[1] === id) && out.length < 10) out.push([names.get(id), id]); top[1] = out; }
  return base;
};
const repDefaults = () => { const e = NEWREP(view.rep); view.from = view.to = B(); if (!e) return; if (e.lastDay && S.lastAudit) view.from = view.to = S.lastAudit; if (e.back) view.from = addDays(B(), -e.back); if (e.monthStart) view.from = B().slice(0, 8) + '01'; if (e.fwd) view.to = addDays(B(), e.fwd); if (e.endBack) view.to = addDays(B(), -e.endBack); };
const REPORT_INFO = {
  rwmembers: 'Every rewards member with tier, points, lifetime points, nights, stays and room revenue, best guests first.', rwstats: 'For each tier: members, points outstanding, lifetime points, nights and revenue, and what all the outstanding points are worth.',
  arrivals: 'Guests with a reservation due to arrive who have not checked in yet.', departures: 'In-house guests due to leave today or earlier, with their balances.',
  inhouse: 'Every guest checked in right now, with room, dates, rate and balance.', vacant: 'Rooms that are empty tonight, with their housekeeping condition.',
  maintenance: 'Work orders for rooms: what is broken or needs doing, who opened it and when. Open ones only, or everything opened in the dates chosen.',
  hkcheck: 'A room-by-room sheet for housekeepers to check off as each room is done.', ledger: 'Every stay that has a balance owing or a credit, with the total.',
  future: 'How many rooms of each type are still available over the next 14 days.', stats: 'Rooms, occupancy, revenue, ADR and RevPAR from January 1 to the end date you pick, with month to date, year to date and last year beside them.',
  closeout: 'Every posting code for the day: opening balance, totals, adjustments, month to date and year to date.', shift: 'Payments taken on a day by posting code, with the lines behind each total, to balance the drawer.',
  journal: 'Every line posted to a folio, in order, with who posted it and when.', cancel: 'Reservations that were cancelled and were due to arrive in the dates chosen.', noshow: 'Reservations that were due to arrive in the dates chosen and never came.',
  activity: 'Reservations made (created) in the dates chosen, whatever their status now.',
  araging: 'What each direct-bill company owes, grouped by how old the charge is.', grouppickup: 'For each group, the rooms blocked, picked up and still left.',
  shifts: 'Each cashier shift with opening cash, cash taken in, counted cash and over or short.' };
// Options page of each report: [key, kind, label, choices or default]. Keys `from` and `to` are the date boxes (ids repFrom / repTo).
const optTypes = () => [['', 'Select All']].concat(S.config.types.map(t => [t.code, t.code + (t.name ? ' - ' + t.name : '')]));
// Transactions choice of the Hotel Journal Detail (owner, Dec 11): everything, all charges, all payments, a payment group, or one code.
const optCodes = () => { const c = S.config.codes || [], pay = k => ['CASH', 'CRED', 'AREC', 'GFTCRD'].includes(k.type), nm = k => k.code + ' - ' + (k.name || k.code);
  return [['', 'All charges and payments'], ['kind:charge', 'All charges (room, tax, fees…)'], ['kind:pay', 'All payments']]
    .concat(Object.entries(PAYK_UI).filter(([t]) => c.filter(k => k.type === t).length > 1).map(([t, n]) => ['type:' + t, n]))
    .concat(c.filter(k => !pay(k)).map(k => [k.code, 'Charge: ' + nm(k)]), (S.config.taxes || []).filter(x => !c.some(k => k.code === x.code)).map(x => [x.code, 'Tax: ' + x.code + ' - ' + (x.name || x.code)]), c.filter(pay).map(k => [k.code, 'Payment: ' + nm(k)])); };
const OPT_RANGE = () => [{ k: 'from', t: 'date', l: '*Start Date:' }, { k: 'to', t: 'date', l: 'End Date:' }];
const REP_OPTS = {
  shift: () => [{ k: 'from', t: 'date', l: 'Date:' }, { k: 'user', t: 'select', l: 'User ID:', o: [['All', 'Select All']], d: 'All' }, { k: 'details', t: 'check', l: 'Transaction Details:', d: true }],
  closeout: () => [{ k: 'from', t: 'date', l: 'Date:' }],
  stats: () => [{ k: 'to', t: 'date', l: '*Business Date:' }],   // owner, Dec 13: like Choice: one business date, with PTD, last year PTD, YTD and last YTD beside it (was Jan 1 to the end date, Dec 11)
  journal: () => OPT_RANGE().concat([{ k: 'code', t: 'checks', l: 'Transactions:', o: optCodes(), d: '' }]), cancel: OPT_RANGE, noshow: OPT_RANGE, shifts: OPT_RANGE,
  inhouse: () => [{ k: 'sort', t: 'select', l: 'Sort:', o: [['name', 'Guest Name'], ['room', 'Room'], ['account', 'Account']], d: 'name' }, { k: 'type', t: 'select', l: 'Room Type:', o: optTypes(), d: '' }],
  vacant: () => [{ k: 'type', t: 'select', l: 'Room Type:', o: optTypes(), d: '' }, { k: 'cond', t: 'select', l: 'Condition:', o: [['', 'Select All'], ['C', 'Clean'], ['D', 'Dirty']], d: '' },
    { k: 'ooo', t: 'check', l: 'Include Out of Order Rooms:', d: true }, { k: 'arr', t: 'check', l: "Include Today's Arrival:", d: true }, { k: 'names', t: 'check', l: 'Include Guest Names:', d: true }],
  activity: () => [{ k: 'sort', t: 'select', l: 'Sort:', o: [['arrive', 'Arrival Date'], ['name', 'Guest Name'], ['created', 'Created']], d: 'arrive' }, { k: 'from', t: 'date', l: '*Start Date:' }, { k: 'to', t: 'date', l: '*End Date:' }, { k: 'type', t: 'select', l: 'Room Type:', o: optTypes(), d: '' }],
  maintenance: () => [{ k: 'show', t: 'select', l: 'Show:', o: [['open', 'Open work orders only'], ['all', 'All work orders opened in these dates']], d: 'open' }, { k: 'from', t: 'date', l: 'Start Date:' }, { k: 'to', t: 'date', l: 'End Date:' }],
  arrivals: () => [{ k: 'sort', t: 'select', l: 'Sort:', o: [['name', 'Guest Name'], ['room', 'Room']], d: 'name' }],
  departures: () => [{ k: 'sort', t: 'select', l: 'Sort:', o: [['name', 'Guest Name'], ['room', 'Room']], d: 'room' }] };
const CSV_FIELD = { k: 'csv', t: 'check', l: 'Generate report as .CSV file:', d: false };
const PAYK_UI = { CASH: 'Cash and checks (all)', CRED: 'All credit cards', GFTCRD: 'Gift cards and rewards (all)' };
const dynOpts = o => o === 'paytypes' ? [['', 'All payment types']].concat(Object.entries(PAYK_UI).filter(([t]) => S.config.codes.filter(k => k.type === t).length > 1).map(([t, n]) => ['type:' + t, n]), S.config.codes.filter(k => ['CASH', 'CRED', 'AREC', 'GFTCRD'].includes(k.type)).map(k => [k.code, k.name])) : o === 'companies' ? [['', 'Pick a company']].concat((S.companies || []).map(x => [String(x.id), x.name])) : o === 'years' ? [0, 1, 2, 3, 4].map(i => String(+B().slice(0, 4) - i)).map(y => [y, y]) : o === 'taxes' ? [['', 'The occupancy / lodging tax (or every tax)']].concat((S.config.taxes || []).map(t => [t.code, t.name + ' (' + t.pct + '%)'])) : o;
const newFields = e => e.opts.map(f => ({ ...f, o: f.o ? dynOpts(f.o) : f.o, d: f.t === 'month' ? B().slice(0, 7) : f.o === 'years' ? B().slice(0, 4) : f.d }));
const repFields = () => (REP_OPTS[view.rep] ? REP_OPTS[view.rep]() : NEWREP(view.rep) ? newFields(NEWREP(view.rep)) : []);
const fieldId = f => f.k === 'from' ? 'repFrom' : f.k === 'to' ? 'repTo' : 'opt_' + f.k;
const optVal = f => f.k === 'from' ? view.from : f.k === 'to' ? view.to : view.opt && view.opt[f.k] !== undefined ? view.opt[f.k] : f.d;
function optField(f) {
  const id = fieldId(f), v = optVal(f); let ctl;
  if (f.t === 'date') ctl = `<input type="date" id="${id}" value="${esc(v)}">`;
  else if (f.t === 'money') ctl = `<input id="${id}" inputmode="decimal" placeholder="0.00" value="${esc(v)}">`;
  else if (f.t === 'month') ctl = `<input type="month" id="${id}" value="${esc(v)}">`;
  else if (f.t === 'text' || f.t === 'num') ctl = `<input type="text" id="${id}" value="${esc(v)}" autocomplete="off">`;
  else if (f.t === 'check') ctl = `<input type="checkbox" id="${id}" ${v ? 'checked' : ''}>`;
  else if (f.t === 'checks') { const on = new Set(String(v || '').split(',').filter(Boolean)), all = !on.size;   // tick boxes (several at once); first box = everything
    ctl = `<div class="ckl" id="${id}">${f.o.map(x => `<label class="${x[0] ? (/^(kind|type):/.test(x[0]) ? 'grp' : '') : 'all'}"><input type="checkbox" value="${esc(x[0])}" ${x[0] ? (on.has(x[0]) ? 'checked' : '') : (all ? 'checked' : '')}> ${esc(x[1])}</label>`).join('')}</div>`; }
  else { const o = f.o.some(x => String(x[0]) === String(v)) ? f.o : f.o.concat([[v, v]]); ctl = `<select id="${id}">${o.map(x => `<option value="${esc(x[0])}" ${String(x[0]) === String(v) ? 'selected' : ''}>${esc(x[1])}</option>`).join('')}</select>`; }
  return `<label class="fl" for="${id}">${esc(f.l)}</label><div class="fc">${ctl}</div>`;
}
function readOpts() {   // copy what is typed on the options page into view
  view.opt = view.opt || {};
  for (const f of repFields().concat([CSV_FIELD])) { const el = $('#' + fieldId(f)); if (!el) continue; if (f.k === 'from') view.from = el.value || view.from; else if (f.k === 'to') view.to = el.value; else view.opt[f.k] = f.t === 'check' ? el.checked : f.t === 'checks' ? [...el.querySelectorAll('input:checked')].map(c => c.value).filter(Boolean).join(',') : el.value; }
}
async function fillShiftUsers() {   // the User ID box lists everyone who posted a payment on that date
  if (view.rep !== 'shift' || !$('#opt_user')) return;
  try {
    const R = await api('/report?name=shift2&date=' + encodeURIComponent(($('#repFrom') && $('#repFrom').value) || view.from)), sel = $('#opt_user'); if (!sel) return;
    const cur = (view.opt && view.opt.user) || 'All'; if (cur !== 'All' && !R.users.includes(cur)) view.opt.user = 'All';
    sel.innerHTML = [['All', 'Select All']].concat(R.users.map(u => [u, u])).map(o => `<option value="${esc(o[0])}" ${o[0] === view.opt.user ? 'selected' : ''}>${esc(o[1])}</option>`).join('');
  } catch (e) { /* leave Select All */ }
}
const repFilter = () => {
  const q = ((view.repQ || '')).trim().toLowerCase();
  document.querySelectorAll('.rcat').forEach(c => { let n = 0; c.querySelectorAll('.rlink').forEach(a => { const ok = !q || a.textContent.toLowerCase().includes(q); a.style.display = ok ? '' : 'none'; if (ok) n++; }); c.style.display = n ? '' : 'none'; });
};
function repTitle() { return view.repLabel || (REPORTS.find(r => r[0] === view.rep) || [])[1] || (NEWREP(view.rep) || {}).name || ''; }
function vReports() {
  if (!view.from) view.from = view.to = B();
  view.opt = view.opt || {};
  if (view.rep === 'paytype' && typeof payScreen === 'function') { view.repStage = 'options'; return payScreen(); }   // Payments by Type is a normal screen with tick boxes (paylist.js)
  const rep = REPORTS.find(r => r[0] === view.rep) || NEWREP(view.rep), fields = repFields();
  if (view.rep && rep && view.repStage === 'options') {
    return `<h1 class="rtitle">${esc(repTitle())}</h1><p class="rdesc">${esc(REPORT_INFO[view.rep] || (NEWREP(view.rep) || {}).desc || '')}</p>
    ${fields.length ? `<div class="rform">${fields.map(optField).join('')}</div>` : ''}
    <hr class="dash"><div class="rfmt">Formatting Options:</div><div class="rform">${optField(CSV_FIELD)}</div>
    <div class="rbtns"><button class="btn blue" data-act="repBack">BACK</button><button class="btn blue" data-act="repRun">SUBMIT</button></div>`;
  }
  if (view.rep && rep && view.repStage === 'result') {
    return `<div class="rbtns left"><button class="btn blue" data-act="repBack">BACK</button><button class="btn blue" data-act="printRep">PRINT</button></div>
    <div id="repOut"><div class="hint">Loading…</div></div>`;
  }
  const col = view.repCol || {}, cats = repCats(), allOff = cats.every(c => col[c[0]]);
  return `<h1 class="rtitle">Reports</h1><div class="rsearch"><label for="repSearch">Search:</label><br><input type="text" id="repSearch" value="${esc(view.repQ || '')}" autocomplete="off"></div><hr class="dash">
  <div class="rtop"><button class="btn blue" data-act="repAll">${allOff ? 'EXPAND ALL' : 'COLLAPSE ALL'}</button></div>
  <div class="rcols">${cats.map(c => `<div class="rcat ${col[c[0]] ? 'off' : ''}"><div class="rch" data-act="repCat" data-cat="${esc(c[0])}"><span class="tri">${col[c[0]] ? '▶' : '▼'}</span>${esc(c[0])}</div>${c[1].map(r => `<a class="rlink" href="#" data-act="rep" data-rep="${r[1]}" data-label="${esc(r[0])}">${esc(r[0])}</a>`).join('')}</div>`).join('')}</div>`;
}

/* The report sheet: every report is drawn on this "paper" (title, header line, body, footer). PRINT prints exactly this. */
const mm = c => c < 0 ? '(' + money(-c) + ')' : money(c);   // money, negative in parentheses
const mdy = d => d ? d.slice(5, 7) + '/' + d.slice(8, 10) + '/' + d.slice(0, 4) : '';
const printedAt = () => new Date().toLocaleString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(',', '');
function sheet(title, bodyHtml, o) {
  o = o || {}; const logo = pfLogo();
  return `<div class="sheet">${logo ? '<div class="sh-logo">' + logo + '</div>' : ''}<div class="sh-title">${esc(title)}</div>
    <div class="sh-head"><span>${o.to && o.date && o.to !== o.date ? 'Dates: ' + esc(mdy(o.date)) + ' to ' + esc(mdy(o.to)) : 'Business Date: ' + esc(mdy(o.date || B()))}</span><span>Property: ${esc(S.config.name)}</span><span>Shift: ${esc(o.shift || 'All')}</span><span>User: ${esc(o.user || S.me.name)}</span></div>
    <div class="sh-body">${bodyHtml}</div>
    <div class="sh-foot"><span>Date/Time of Printing: ${esc(printedAt())}</span><span>Page 1 of 1</span></div></div>`;
}
function downloadCsv(name, rows) {
  const text = rows.map(r => r.map(c => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 3000);
}
/* A report document from the server (see hotel-repkit.js): tables, key/value lists, big number cards and notes. Drawn the same for every new report. */
function dcell(k, v) {
  if (v && typeof v === 'object') { if (v.k === 'res' && v.id) return `<a href="#" class="replink" data-act="repFolio" data-id="${+v.id}" title="Open this guest's folio">${esc(v.v)}</a>`; k = v.k; v = v.v; }   // a guest that opens the folio (Payments by Type)
  if (v === '' || v == null) return '';
  if (typeof v === 'string' && k !== 'd' && k !== 't') return esc(v);
  switch (k) { case '$': return mm(Math.round(v)); case '%': return Number(v).toFixed(2) + '%'; case 'n': return Number(v).toLocaleString('en-US'); case 'd': return esc(mdy(v)); case 'dt': return v ? esc(stamp(v)) : ''; default: return esc(v); }
}
function dcsv(k, v) {
  if (v && typeof v === 'object') { k = v.k; v = v.v; }
  if (v === '' || v == null) return '';
  if (typeof v === 'number') { if (k === '$') return (v / 100).toFixed(2); if (k === '%') return v.toFixed(2); if (k === 'dt') return v ? new Date(v).toISOString().replace('T', ' ').slice(0, 16) : ''; }
  return String(v);
}
const isNumK = k => ['$', '%', 'n', 'x'].includes(k);
function docHtml(R) {
  return R.blocks.map(b => {
    if (b.type === 'note') return b.head ? `<div class="sh-h pack">${esc(b.text)}</div>` : `<div class="sh-note">${esc(b.text)}</div>`;
    if (b.type === 'cards') return `<div class="cards">${b.rows.map(c => `<div class="card"><div class="cl">${esc(c[0])}</div><div class="cv">${dcell(c[2], c[1])}</div></div>`).join('')}</div>`;
    if (b.type === 'kv') return (b.heading ? `<div class="sh-h">${esc(b.heading)}</div>` : '') + `<table class="rt kv">${b.rows.map(r => `<tr><td class="lbl">${esc(r[0])}</td><td class="num">${dcell(r[2], r[1])}</td></tr>`).join('')}</table>`;
    const num = b.cols.map(c => isNumK(c.k));
    return (b.heading ? `<div class="sh-h">${esc(b.heading)}</div>` : '') + `<table class="rt"><tr>${b.cols.map((c, i) => `<th class="${num[i] ? 'num' : ''}">${esc(c.h)}</th>`).join('')}</tr>${b.rows.map(r => `<tr>${r.map((v, i) => `<td class="${num[i] ? 'num' : ''}">${dcell(b.cols[i].k, v)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${b.cols.length}" class="empty">Nothing to show.</td></tr>`}${b.foot ? `<tr class="tot">${b.foot.map((v, i) => `<td class="${num[i] ? 'num' : ''}${i ? ' amt' : ' lbl'}">${typeof v === 'string' ? esc(v) : dcell(b.cols[i].k, v)}</td>`).join('')}</tr>` : ''}</table>` + (b.note ? `<div class="sh-note">${esc(b.note)}</div>` : '');
  }).join('');
}
function docCsv(R) {
  const out = [[R.title], [R.sub], []];
  for (const b of R.blocks) {
    if (b.type === 'table') { out.push([b.heading], b.cols.map(c => c.h)); for (const r of b.rows) out.push(r.map((v, i) => dcsv(b.cols[i].k, v))); if (b.foot) out.push(b.foot.map((v, i) => typeof v === 'string' ? v : dcsv(b.cols[i].k, v))); out.push([]); }
    else if (b.type === 'kv') { out.push([b.heading]); for (const r of b.rows) out.push([r[0], dcsv(r[2], r[1])]); out.push([]); }
    else if (b.type === 'cards') { for (const c of b.rows) out.push([c[0], dcsv(c[2], c[1])]); out.push([]); }
  }
  return out;
}
const DATED = { shift: 1, closeout: 1, stats: 1, activity: 1, journal: 1, cancel: 1, noshow: 1, shifts: 1 };
async function buildReport() {
  if (view.rep && buildReport.counted !== view.rep + '|' + view.from + '|' + view.to) { buildReport.counted = view.rep + '|' + view.from + '|' + view.to; api('/repuse', { id: view.rep }).then(r => { if (r && r.repTop) S.repTop = r.repTop; }, () => {}); }   // counts for the TOP 10 LIST; never in the way of the report
  const title = repTitle(), opt = view.opt || {}, money = mm; let h = '', csv = null;
  const plain = x => { const d = document.createElement('div'); d.innerHTML = String(x == null ? '' : x).replace(/<br\s*\/?>/gi, ' '); return d.textContent.replace(/\s+/g, ' ').trim(); };
  // T: a table. Headings starting with # are numbers (right aligned). A row is a list of cells, or a ready-made <tr> string. The first table is what CSV saves.
  const T = (heads, rows, cls) => {
    if (!csv) csv = [heads.map(x => plain(String(x).replace(/^#/, '')))].concat(rows.filter(Array.isArray).map(r => r.map(plain)));
    const num = heads.map(x => /^#/.test(x));
    return `<table class="rt ${cls || ''}"><tr>${heads.map((x, i) => `<th class="${num[i] ? 'num' : ''}">${x.replace(/^#/, '')}</th>`).join('')}</tr>${rows.map(r => typeof r === 'string' ? r : `<tr>${r.map((c, i) => `<td class="${num[i] ? 'num' : ''}">${c}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${heads.length}" class="empty">Nothing to show.</td></tr>`}</table>`;
  };
  const tot = (label, vals, lead) => `<tr class="tot"><td class="lbl" colspan="${lead || 1}">${label}</td>${vals.map(v => `<td class="num amt">${v}</td>`).join('')}</tr>`;
  const sortRoom = (a, b) => String(a.room || a.no).localeCompare(String(b.room || b.no), 'en', { numeric: true });
  const sorter = k => k === 'room' ? sortRoom : byName;
  const rateOf = r => r.rate != null ? r.rate : (r.rates && r.rates[B()]) != null ? r.rates[B()] : rateFor(r.type, B());
  const shortDate = d => d ? new Date(d).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit' }) : '';
  const kv = (a, b, cls) => `<tr class="${cls || ''}"><td class="lbl">${a}</td><td class="num">${b}</td></tr>`;
  const ne = NEWREP(view.rep);
  if (ne) {
    const qs = new URLSearchParams({ name: view.rep, from: view.from, to: view.to, tz: (Intl.DateTimeFormat().resolvedOptions() || {}).timeZone || '' }); for (const [k, v] of Object.entries(opt)) if (k !== 'csv' && v !== '' && v != null && v !== false) qs.set(k, v);
    const R = await api('/report?' + qs.toString());
    return { title: R.title, html: `<div class="docw ${R.owner ? 'owner' : ''}">` + sheet(R.title, docHtml(R), { date: view.from, to: R.sub && /\bto\b/.test(R.sub) ? view.to : '' }) + '</div>', csv: docCsv(R), date: view.from };
  }
  let date = DATED[view.rep] ? view.from : B(), user = '';
  const api2 = (name, extra) => api(`/report?name=${name}&from=${view.from}&to=${view.to}${extra || ''}`);
  if (view.rep === 'arrivals') h = T(['Guest', 'Room', 'Type', '#Nights', '#Rate', 'Guarantee', 'Phone', 'Conf. #'], S.res.filter(r => r.status === 'reserved' && r.arrive <= B()).sort(sorter(opt.sort || 'name')).map(r => [esc(gname(r)), esc(r.room), esc(r.type), nights(r.arrive, r.depart), money(r.rate), esc(gtdTxt(r.guarantee)), esc(r.phone), esc(r.conf)]));
  else if (view.rep === 'departures') h = T(['Room', 'Guest', 'Arrival', 'Departure', '#Balance'], S.res.filter(r => r.status === 'inhouse' && r.depart <= B()).sort(sorter(opt.sort || 'room')).map(r => [esc(r.room), esc(gname(r)), dshort(r.arrive), dshort(r.depart), money(S.bal[r.id] || 0)]));
  else if (view.rep === 'inhouse') {
    const gtd = g => /credit/i.test(g || '') ? 'CC' : /cash/i.test(g || '') ? 'CA' : /direct/i.test(g || '') ? 'DB' : /6 ?pm/i.test(g || '') ? '6PM' : '';
    const l = S.res.filter(r => r.status === 'inhouse' && (!opt.type || r.type === opt.type)).sort(opt.sort === 'room' ? sortRoom : opt.sort === 'account' ? (a, b) => String(a.conf).localeCompare(String(b.conf), 'en', { numeric: true }) : byName);
    const guest = r => { const g = r.groupId && (S.groups || []).find(x => x.id === +r.groupId); return `${otaTag(r)}<b>${esc(gname(r))}</b>` + [r.company, g && g.name, r.vehicle].filter(Boolean).map(x => `<div class="sub">${esc(x)}</div>`).join(''); };
    const rwc = rwOn(), ins = (a, v) => { if (rwc) a.splice(4, 0, v); return a; };
    h = T(ins(['Room', 'Account', 'VIP', 'Guest Name', 'Notes', 'Arrive', 'Depart', 'Adults/ Children', 'Room Type', ...(usesPackages() ? ['Package'] : []), '#Rate', 'GTD', 'Source', '#Balance'], 'Rewards'), l.map(r => ins([esc(r.room), esc(r.conf), r.vip ? 'VIP' : '', guest(r), `<div class="note">${esc(r.notes)}</div>`, dshort(r.arrive), dshort(r.depart), (r.adults || 0) + '/' + (r.children || 0), esc(r.type), ...(usesPackages() ? [esc(r.pkg)] : []), money(rateOf(r)), gtd(r.guarantee), esc(r.source), money(S.bal[r.id] || 0)], esc(rwTierOf(r)))), 'inh')
      + `<div class="sh-total">Total Guests: ${l.reduce((s, r) => s + (r.adults || 0) + (r.children || 0), 0)} &nbsp; &nbsp;Total Rooms: ${l.length}</div>`;
  }
  else if (view.rep === 'vacant') {
    const rows = S.config.rooms.filter(r => !inRoom(r.no) && (!opt.type || r.type === opt.type) && (!opt.cond || cond(r.no) === opt.cond) && (opt.ooo !== false || !isOOO(r.no, B()))).map(r => ({ r, out: isOOO(r.no, B()), a: S.res.find(x => x.status === 'reserved' && x.room === r.no && x.arrive <= B()) })).filter(x => opt.arr !== false || !x.a);
    const names = opt.names !== false, heads = ['Room', 'Type', 'Condition', 'Status'].concat(names ? ['Arriving Guest'] : []);
    h = T(heads, rows.map(x => [esc(x.r.no), esc(x.r.type), { C: 'Clean', D: 'Dirty' }[cond(x.r.no)], x.out ? 'Out of Order' : 'Vacant'].concat(names ? [x.a ? esc(gname(x.a)) : ''] : []))) + `<div class="sh-total">Total Vacant Rooms: ${rows.filter(x => !x.out).length}</div>`;
  }
  else if (view.rep === 'hkcheck') h = hkCheckHtml();
  else if (view.rep === 'maintenance') {
    const all = opt.show === 'all', R = await api(`/report?name=maintenance&from=${view.from}&to=${view.to}&all=${all ? 1 : 0}`);
    h = T(['Room', 'Reason', 'Notes', 'Opened', 'Opened by', 'Status', 'Closed'], R.rows.map(w => [esc(w.room), esc(w.reason), esc(w.notes), dshort(w.bdate), esc(w.createdBy), w.status === 'done' ? 'Done' : 'Open', w.doneAt ? stamp(w.doneAt) + ' ' + esc(w.doneBy) : '']))
      + `<div class="sh-total">${all ? 'Work orders opened ' + dshort(view.from) + ' to ' + dshort(view.to) : 'Open work orders'}: ${R.rows.length}</div>`;
  }
  else if (view.rep === 'ledger') { const l = S.res.filter(r => (S.bal[r.id] || 0) !== 0).sort(sortRoom); h = T(['Room', 'Guest', 'Status', 'Arrival', 'Departure', '#Balance'], l.map(r => [esc(r.room), esc(gname(r)), r.status, dshort(r.arrive), dshort(r.depart), money(S.bal[r.id])]).concat([tot('Total:', [money(l.reduce((s, r) => s + S.bal[r.id], 0))], 5)])); }
  else if (view.rep === 'future') { const days = []; for (let i = 0; i < 14; i++) days.push(addDays(B(), i)); h = T(['Type'].concat(days.map(d => '#' + dshort(d).replace(/\/\d+$/, ''))), S.config.types.map(t => [`<b>${esc(t.code)}</b>`].concat(days.map(d => availOfType(t.code, d, addDays(d, 1))))).concat([['<b>Hotel</b>'].concat(days.map(d => '<b>' + S.config.types.reduce((s, t) => s + availOfType(t.code, d, addDays(d, 1)), 0) + '</b>'))])); }
  else if (view.rep === 'closeout') {
    const R = await api(`/report?name=closeout2&date=${view.from}`), row = (label, x) => [label, mm(x.opening), mm(x.today), mm(x.adj), mm(x.net), mm(x.ptd), mm(x.ytd)];
    const rows = []; for (const g of R.groups) { rows.push(`<tr class="grp"><td colspan="7">Transaction Type: ${esc(g.label)}</td></tr>`); for (const x of g.rows) rows.push(`<tr><td class="lbl">${esc(x.name)} (${esc(x.code)})</td>${row('', x).slice(1).map(v => `<td class="num">${v}</td>`).join('')}</tr>`); rows.push(tot('Total For ' + esc(g.label) + ':', row('', g.total).slice(1))); }
    if (R.groups.length) rows.push(tot('Totals:', row('', R.grand).slice(1)));
    h = T(['Description (Transaction Code)', "#Today's Opening Balance", "#Today's Totals (Include Corrections)", "#Today's Adjustments", "#Today's Net", '#PTD Totals', '#YTD Totals'], rows, 'co');
    csv = [csv[0]].concat(R.groups.flatMap(g => g.rows.map(x => row(`${x.name} (${x.code})`, x)).concat([row('Total For ' + g.label + ':', g.total)])), R.groups.length ? [row('Totals:', R.grand)] : []);
  }
  else if (view.rep === 'shift') {
    const R = await api(`/report?name=shift2&date=${view.from}&user=${encodeURIComponent(opt.user || 'All')}`);
    // owner, Dec 15: no drawer count any more. Cash collected, minus cash paid out and refunds, = net cash.
    const cashCodes = R.codes.filter(g => ((S.config.codes || []).find(k => k.code === g.code) || {}).type === 'CASH'), outCode = g => ['PO', 'GR'].includes(g.code);
    const collected = -cashCodes.filter(g => !outCode(g)).reduce((a, g) => a + g.total, 0), paidOut = cashCodes.filter(outCode).reduce((a, g) => a + g.total, 0);
    h = `<div class="sh-sub"><span>Shift: All</span><span>User: ${esc(R.user || 'All')}</span></div>`
      + T(['Transaction Code', '#Total'], R.codes.map(g => [esc(g.name) + ' (' + esc(g.code) + ')', money(g.total)]).concat([tot('Grand Total:', [money(R.grand)])]))
      + `<div class="sh-h">Summary:</div><table class="rt kv">${kv('Grand Total:', money(R.grand))}${kv('Cash Collected:', money(collected))}${kv('Cash Paid Out and Refunds:', money(-paidOut))}${kv('Net Cash:', money(collected - paidOut), 'b')}</table>`;
    if (opt.details !== false) for (const g of R.codes) h += `<div class="sh-h">Transaction Code: ${esc(g.name)} (${esc(g.code)})</div>`
      + `<table class="rt det"><colgroup>${[10, 11, 6, 9, 8, 11, 22, 5, 9, 9].map(w => `<col style="width:${w}%">`).join('')}</colgroup><tr>${['Posting Date', 'User ID', 'Shift ID', 'Room/ Invoice', 'Account Type', 'Account', 'Name Comment', 'Type', '#Amount', '#Adjustment'].map(x => `<th class="${/^#/.test(x) ? 'num' : ''}">${x.replace(/^#/, '')}</th>`).join('')}</tr>`
      + (g.rows.length ? '' : `<tr><td colspan="10" class="sub">No ${esc(g.name.toLowerCase())} payments were posted on this day.</td></tr>`)
      + g.rows.map(x => `<tr><td>${mdy(x.bdate)}</td><td>${esc(x.user)}</td><td>${esc(x.shift)}</td><td>${esc(x.room)}</td><td>${esc(x.accType)}</td><td>${esc(x.account)}</td><td><div>${esc(x.name)}</div>${x.comment ? `<div class="sub">${esc(x.comment)}</div>` : ''}</td><td></td><td class="num">${money(x.amount)}</td><td class="num">${money(x.adj)}</td></tr>`).join('')
      + tot('Total For: ' + esc(g.name) + ' (' + esc(g.code) + ')', [money(g.total), money(0)], 8) + '</table>';
    if (!R.codes.length) h += '<div class="empty">No payments were posted on this date.</div>';
  }
  else if (view.rep === 'stats') {   // laid out like the Choice Advantage "Hotel Statistics" report
    view.to = view.to || B(); view.from = view.to; date = view.to;
    const R = await api(`/report?name=stats2&from=${view.from}&to=${view.to}`), C = R.cols, cs = [C.day, C.ptd, C.lyPtd, C.ytd, C.lyYtd];
    const line = (label, f, o) => { o = o || {}; return `<tr class="${o.b ? 'b' : ''}"><td class="ind">${label}</td>${cs.map(c => `<td class="num">${f(c)}</td>`).join('')}</tr>`; };
    const sec = (n, h) => `<tr class="ssec"><td>${n}</td>${h.map(x => `<td class="num">${x}</td>`).join('')}</tr>`, d1 = mdy(R.to);
    const hd = (a, b) => [d1, a + 'PTD', 'Last Year PTD', b, 'Last YTD'], cur = hd('Current ', 'Current YTD');
    const int = k => c => Number(c[k] || 0).toLocaleString('en-US'), pct = k => c => c[k].toFixed(2) + '%', mon = k => c => mm(c[k]), dec = k => c => Number(c[k] || 0).toFixed(2);
    const rows = [sec('Room Statistics', hd('', 'YTD')), line('Total Rooms', int('total')), line('Out Of Order', int('ooo')), line('Rooms Available to Sell', int('avail'), { b: 1 }), line('Day Use Rooms', int('dayUse')), line('Stay Over Rooms', int('stay')), line('Total Revenue Rooms', int('revRooms'), { b: 1 }), line('Comp Rooms', int('comp')), line('Total Non-Revenue Rooms', int('nonRev'), { b: 1 }), line('Total Occupied Rooms', int('occupied'), { b: 1 }),
      sec('Performance Statistics', cur), line('Occ% of Total Available Rooms', pct('occAvail')), line('Occ% of Total Rooms', pct('occTotal')), line('STR (STAR) Occ% of Total Rooms', pct('strOcc')), line('ADR Stay Over Rooms', mon('adrStay')), line('ADR for Total Rev Rooms.', mon('adr')), line('STR (STAR) ADR for Total Rev Rooms.', mon('strAdr')), line('ADR for Total Occupied Rooms', mon('adrOcc')), line('RevPar', mon('revpar')), line('STR (STAR) RevPar', mon('strRevpar')),
      sec('Revenue', cur), line('Room Rev(Non-Exempt From Tax)', mon('roomTaxed')), line('Room Rev(Exempt From All Tax)', mon('roomExempt')), line('Total Room Revenue', mon('roomRev'), { b: 1 }), line('Other Revenue', mon('otherRev')), line('Total Revenue', mon('totalRev'), { b: 1 }),
      sec('Guest Statistics', cur), line('Number of Adults', int('adults')), line('Number of Children', int('children')), line('Total Number of Guests', int('guests'), { b: 1 }), line('Average Adults Per Room', dec('adultsPerRoom')), line('Average Rate Per Adult', mon('ratePerAdult')), line('Average Revenue Per Adult', mon('revPerAdult')),
      sec("Today's Activity", cur), line('Arrived With Reservations', int('arrived')), line('Walk Ins', int('walkIns')), line('No Shows', int('noShows')), line("Cancellations for Today's Arrivals", int('cancels')), line('Checked Out Today', int('checkedOut'))];
    h = `<div class="sh-sub"><span>Property Name: ${esc(S.config.name)}</span></div>` + T(['', '#', '#', '#', '#', '#'], rows, 'st nh');
    csv = [['', d1, 'PTD', 'Last Year PTD', 'YTD', 'Last YTD']].concat(rows.map(r => { const d = document.createElement('table'); d.innerHTML = r; return [...d.querySelectorAll('td')].map(td => td.textContent); }));
    if (R.dataAsOf) h += `<div class="sh-note">Data Complete as of: ${esc(new Date(R.dataAsOf).toLocaleString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(',', ''))}</div>`;
    if (R.includesToday) h += '<div class="sh-note">Includes the open business date (today so far).</div>';
  }
  else if (view.rep === 'rwmembers' || view.rep === 'rwstats') {
    const R = await api('/report?name=rewards'), n = x => Number(x).toLocaleString('en-US'), tt = R.totals;
    if (view.rep === 'rwmembers') h = T(['Member #', 'Name', 'Tier', '#Points', '#Lifetime Points', '#Nights', '#Stays', '#Revenue', 'Joined'], R.rows.map(x => [esc(x.number), esc(x.name), esc(x.tier), n(x.points), n(x.earned), n(x.nights), n(x.stays), money(x.revenue), dshort(x.joined)]).concat([tot('Totals (' + n(tt.members) + (tt.members === 1 ? ' member)' : ' members)'), [n(tt.points), n(tt.earned), n(tt.nights), n(tt.stays), money(tt.revenue), ''], 3)])) + `<div class="sh-total">Total Members: ${n(tt.members)}</div>`;
    else h = T(['Tier', '#Members', '#Points Outstanding', '#Lifetime Points', '#Nights', '#Revenue'], R.tiers.map(x => [esc(x.name) + ' <span class="sub">from ' + n(x.min) + ' points</span>', n(x.members), n(x.points), n(x.earned), n(x.nights), money(x.revenue)]).concat([tot('Total:', [n(tt.members), n(tt.points), n(tt.earned), n(tt.nights), money(tt.revenue)])])) + `<div class="sh-total">Points outstanding: ${n(tt.points)} &nbsp; Value of all outstanding points: ${money(R.outstandingValue)} (each point is worth ${R.pointValue} cent${R.pointValue === 1 ? '' : 's'} when redeemed)</div>`;
  }
  else if (view.rep === 'activity') {
    const R = await api2('activity', `&sort=${encodeURIComponent(opt.sort || 'arrive')}&type=${encodeURIComponent(opt.type || '')}&tz=${encodeURIComponent((Intl.DateTimeFormat().resolvedOptions() || {}).timeZone || '')}`);
    h = T(['Account', 'Guest Name', 'Arrive', 'Depart', '#Nights', 'Status', '#Rate', ...(usesPackages() ? ['Package'] : []), 'Type', 'Room', 'Source', 'Pay', 'Created', 'User'], R.rows.map(x => [esc(x.conf), esc(x.name), dshort(x.arrive), dshort(x.depart), x.nights, x.status, money(x.rate), ...(usesPackages() ? [esc(x.pkg)] : []), esc(x.type), esc(x.room), esc(x.source), x.pay, shortDate(x.created), esc(x.user)]), 'act')
      + `<div class="sh-total">Total Reservations: ${R.count}</div><div class="sh-total">Total Room Nights: ${R.roomNights}</div>`;
  }
  else {
    const R = await api2(view.rep === 'cancel' || view.rep === 'noshow' ? 'history' : view.rep, view.rep === 'journal' && opt.code ? '&code=' + encodeURIComponent(opt.code) : '');
    if (view.rep === 'journal') { const cn = Object.fromEntries((S.config.codes || []).map(k => [k.code, k.name || k.code])), on = optCodes(), pk = String(R.code || '').split(',').filter(Boolean).map(c => (on.find(x => x[0] === c) || [c, c])[1]).join(' + ');
      h = (R.code ? `<div class="sh-total" style="text-align:left;margin:0 0 8px">Showing: ${esc(pk)}</div>` : '') + T(['Item #', 'Date', 'Posted', 'Room', 'Guest', 'Code', 'Description', 'Comments', 'By', '#Amount'], R.rows.map(l => [l.id, dshort(l.bdate), stamp(l.at), esc(l.room), esc(l.name), `<span title="${esc(cn[l.code] || '')}">${esc(l.code)}</span>`, esc(l.descr), esc(l.comment), esc(l.user), money(l.amount)]))
        + `<div class="sh-total">Lines: ${R.rows.length}${R.rows.length >= 5000 ? ' (first 5,000; pick fewer days)' : ''}</div><div class="sh-total">Total: ${money(R.total || 0)}</div>`; }
    else if (view.rep === 'araging') h = T(['Company', '#0–30 days', '#31–60', '#61–90', '#Over 90', '#Unapplied credit', '#Balance'], R.rows.map(x => [esc(x.name), money(x.cur), money(x.d30), money(x.d60), money(x.d90), money(x.credit), '<b>' + money(x.balance) + '</b>']).concat([tot('Total owed:', [money(R.rows.reduce((s, x) => s + x.balance, 0))], 6)]));
    else if (view.rep === 'grouppickup') h = T(['Group', 'Arrival', 'Departure', 'Cut-off', '#Blocked', '#Picked up', '#Left', '#Room revenue', 'Status'], R.rows.map(x => [esc(x.name), dshort(x.arrive), dshort(x.depart), esc(cutTxt(x)), x.blocked, x.picked, x.left, money(x.revenue), x.status]));
    else if (view.rep === 'shifts') h = T(['Cashier', 'Opened', 'Closed', '#Opening cash', '#Cash taken in', '#Expected', '#Counted', '#Over / short'], R.rows.map(x => [esc(x.user), stamp(x.openAt), x.closeAt ? stamp(x.closeAt) : 'Open', money(x.openCash), x.closeAt ? money(x.cashIn) : '', x.closeAt ? money(x.expected) : '', x.closeAt ? money(x.counted) : '', x.closeAt ? money(x.overShort) : '']));
    else if (view.rep === 'cancel' || view.rep === 'noshow') { const l = view.rep === 'cancel' ? R.cancelled : R.noshow; h = T(['Guest', 'Arrival', 'Departure', 'Type', 'Room', '#Rate', '#Balance', 'Conf. #'], l.map(r => [esc(r.name), dshort(r.arrive), dshort(r.depart), esc(r.type), esc(r.room), money(r.rate), money(r.bal), esc(r.conf)])) + `<div class="sh-total">Total: ${l.length}</div>`; }
  }
  return { title, html: sheet(title, h, { date, user }), csv: csv || [[title]], date };
}
async function drawReport() {
  const out = $('#repOut'); if (!out) return;
  try { const r = await buildReport(); out.innerHTML = r.html; out.dataset.title = r.title; }
  catch (e) { out.innerHTML = sheet(repTitle(), `<div class="err">${esc(e.message)}</div>`); }
}
const hkCheckHtml = () => `<table class="rt"><tr><th>Room</th><th>Type</th><th>Status</th><th>Condition</th><th>Service</th><th>Housekeeper</th><th>Notes</th><th>Done</th></tr>${S.config.rooms.map(rm => { const st = S.roomstate[rm.no] || {}; return `<tr><td><b>${esc(rm.no)}</b>${woOpen(rm.no) ? ' 🔧' : ''}</td><td>${esc(rm.type)}</td><td>${inRoom(rm.no) ? 'Occupied' : 'Vacant'}</td><td>${{ R: 'Ready', C: 'Clean', D: 'Dirty' }[cond(rm.no)]}</td><td>${service(rm.no)}${st.dnd ? ' (DND)' : ''}</td><td>${esc(st.hk || '')}</td><td>${esc([hkPreText(rm.no), st.note].filter(Boolean).join(' · '))}</td><td>☐</td></tr>`; }).join('')}</table>`;
// Fix before the night audit (owner, Dec 4): the list from /auditcheck (plain rules), each with a button to the guest; then the audit or not
async function auditCheck(thenAudit) {
  const x = await api('/auditcheck'), items = x.items || [], by = {}; for (const it of items) (by[it.kind] = by[it.kind] || []).push(it);
  $('#modal').innerHTML = `<div class="mback"><div class="mbox"><div class="mtitle">Before the night audit</div><div class="xbody">
    ${items.length ? `<p class="hint">${items.length} thing${items.length === 1 ? '' : 's'} to look at. Click a line to open the guest.</p>` + Object.entries(by).map(([k, l]) => `<div class="sec">${esc((x.kinds || {})[k] || k)} (${l.length})</div><div class="acl">${l.map(it => `<button type="button" class="aclrow" data-act="acGo" data-id="${it.resId}" data-go="${esc(it.go)}">${esc(it.text)}</button>`).join('')}</div>`).join('') : '<p class="asok">✔ Nothing to fix. Everything looks right.</p>'}
    <div class="mfoot"><button type="button" class="btn" data-act="closeModal">Close</button>${thenAudit && canAudit() ? `<button type="button" class="btn ${items.length ? 'amber' : 'green'}" data-act="acRun">${items.length ? 'Run the night audit anyway' : 'Run the night audit'}</button>` : ''}</div></div></div></div>`;
}
async function nightAudit(skipCheck) {
  if (!skipCheck) return run(() => auditCheck(true));
  const s = S.stats;
  if (!confirm(`Run the night audit for ${dlong(B())}?\n\n• Posts tonight's room charge and tax to ${s.sold} in-house rooms\n• Marks ${s.arrivalsLeft} arrivals that did not check in as no shows\n• Extends ${s.dueOut} guests who were due out but are still checked in\n• Moves the business date to ${dlong(addDays(B(), 1))}\n\nThis cannot be undone.`)) return;
  await run(async () => { const x = (await op('nightAudit', { date: B() })).audit; view.tapeStart = addDays(x.newDate, -1); view.from = x.date; view.to = x.newDate; await refresh(); alert(`Night audit finished for ${dshort(x.date)}.\n\nRoom charges posted: ${x.posted} (${money(x.revenue)})\nRecurring charges posted: ${x.recurring || 0}\nNo shows: ${x.noShows.length}${x.noShows.length ? '\n  ' + x.noShows.join('\n  ') : ''}\nStays extended: ${x.extended.length}${x.extended.length ? '\n  ' + x.extended.join('\n  ') : ''}\n\nThe business date is now ${dlong(x.newDate)}.`); });
}

/* ---------- Companies and direct-bill accounts ---------- */
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function vCompanies() {
  const q = view.q.trim().toUpperCase(), l = S.companies.filter(c => !q || c.name.toUpperCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  return `<h1>Companies</h1><div class="bar"><input id="q" placeholder="Quick search" value="${esc(view.q)}" style="width:240px"><button class="btn green" data-act="coNew">+ Company</button><span class="hint">Total owed on direct-bill accounts: <b>${money(Object.values(S.arBal).reduce((a, b) => a + b, 0))}</b></span></div>
  ${l.length ? `<div class="wrap"><table><tr><th>Company</th><th>Contact</th><th>Phone</th><th>Direct bill</th><th class="num">Company rate</th><th class="num">Credit limit</th><th class="num">Owes</th></tr>${l.map(c => `<tr class="click" data-act="coOpen" data-id="${c.id}"><td><b>${esc(c.name)}</b>${c.inactive ? ' <span class="badge s">Inactive</span>' : ''}</td><td>${esc(c.contact)}</td><td>${esc(c.phone)}</td><td>${c.directBill ? '<span class="badge g">Yes</span>' : ''}</td><td class="num">${c.rate ? money(c.rate) : ''}</td><td class="num">${c.limit ? money(c.limit) : ''}</td><td class="num"><b>${money(S.arBal[c.id] || 0)}</b></td></tr>`).join('')}</table></div>` : '<div class="empty">No companies yet. Add one to give it a negotiated rate or a direct-bill account.</div>'}`;
}
let CO = null;
async function coOpen(id) { CO = id ? await api('/company?id=' + id) : { company: { name: '' }, ledger: [], balance: 0 }; coDraw(); }
function coDraw() {
  const c = CO.company, n = !c.id, f = (k, label, cls, extra) => `<label class="${cls || ''}">${label}<input id="co_${k}" value="${esc(c[k] == null ? '' : c[k])}" ${extra || ''}></label>`;
  $('#modal').innerHTML = `<div class="mback"><div class="mbox wide"><div class="mtitle">${n ? 'New company' : esc(c.name)} ${n ? '' : `<span class="hint">Owes ${money(CO.balance)}</span>`}</div>
  <div class="grid">${f('name', 'Company name *', 'c6', 'maxlength="80"')}${f('contact', 'Contact person', 'c6', 'maxlength="80"')}${f('phone', 'Phone', '', 'maxlength="30"')}${f('email', 'E-mail', '', 'maxlength="100"')}${f('corpId', 'Corporate ID', '', 'maxlength="30"')}${f('address', 'Billing address', 'c12', 'maxlength="200"')}
    <label class="c3">Company rate / night (0 = none)<input id="co_rate" inputmode="decimal" value="${((c.rate || 0) / 100).toFixed(2)}"></label><label class="chk c3"><input type="checkbox" id="co_directBill" ${c.directBill ? 'checked' : ''} ${boss() ? '' : 'disabled'}>Direct-bill account</label><label class="c3">Credit limit (0 = none)<input id="co_limit" inputmode="decimal" value="${((c.limit || 0) / 100).toFixed(2)}" ${boss() ? '' : 'disabled'}></label><label class="chk c3"><input type="checkbox" id="co_inactive" ${c.inactive ? 'checked' : ''}>Inactive</label>${f('notes', 'Notes', 'c12', 'maxlength="500"')}</div>
  ${n ? '' : `<div class="sec">Account (direct bill)</div><div class="acts" style="margin-bottom:8px"><button class="btn sm green" data-act="coPayOpen">Receive payment</button><button class="btn sm" data-act="coPrint">Print statement</button></div><div id="coPay"></div><div class="wrap" style="max-height:34vh">${coLedger()}</div><p class="hint">To bill a stay to this company: pick the company in the reservation, then in the Guest Folio use Post Payment › Direct Bill.</p>`}
  <div class="err" id="co_err"></div><div class="mfoot"><button class="btn" data-act="closeModal">Close</button><button class="btn green" data-act="coSave">${n ? 'Add company' : 'Save'}</button></div></div></div>`;
}
const coLedger = () => `<table><tr><th>Date</th><th>Entry</th><th>By</th><th class="num">Amount</th></tr>${CO.ledger.map(l => `<tr><td>${dshort(l.bdate)}</td><td>${l.kind === 'payment' ? 'Payment: ' : 'Stay: '}${esc(l.descr)}</td><td>${esc(l.user)}</td><td class="num">${l.amount < 0 ? '(' + money(-l.amount) + ')' : money(l.amount)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Nothing billed yet.</td></tr>'}<tr><td colspan="3" class="num"><b>Balance owed</b></td><td class="num"><b>${money(CO.balance)}</b></td></tr></table>`;

/* ---------- Groups ---------- */
function vGroups() {
  const l = S.groups.slice().sort((a, b) => a.arrive.localeCompare(b.arrive));
  const picked = g => S.res.filter(r => r.groupId === g.id && ['reserved', 'inhouse', 'out'].includes(r.status)).length, blocked = g => Object.values(g.blocks || {}).reduce((a, b) => a + b, 0);
  return `<h1>Groups</h1><div class="bar"><button class="btn green" data-act="grpNew">+ Group</button><span class="hint">A group holds rooms (a block) until its cut-off date. Reservations added to the group get the group's rate.</span></div>
  ${l.length ? `<div class="wrap"><table><tr><th>Group</th><th>Arrival</th><th>Departure</th><th>Cut-off</th><th class="num">Blocked</th><th class="num">Picked up</th><th class="num">Left</th><th>Status</th></tr>${l.map(g => `<tr class="click" data-act="grpOpen" data-id="${g.id}"><td><b>${esc(g.name)}</b></td><td>${dshort(g.arrive)}</td><td>${dshort(g.depart)}</td><td>${esc(cutTxt(g))}${g.cutoffDays == null && g.cutoff && g.cutoff < B() ? ' <span class="badge s">released</span>' : ''}</td><td class="num">${blocked(g)}</td><td class="num">${picked(g)}</td><td class="num">${Math.max(0, blocked(g) - picked(g))}</td><td>${g.status === 'cancelled' ? '<span class="badge r">Cancelled</span>' : '<span class="badge g">Active</span>'}</td></tr>`).join('')}</table></div>` : '<div class="empty">No groups yet.</div>'}`;
}
let GR = null;
async function grpOpen(id) { GR = id ? await api('/group?id=' + id) : { group: { name: '', arrive: B(), depart: addDays(B(), 2), cutoff: '', blocks: {}, rates: {}, recur: [], status: 'active' }, members: [] }; grpDraw(); }
function grpDraw() {
  const g = GR.group, n = !g.id, f = (k, label, cls, extra) => `<label class="${cls || ''}">${label}<input id="g_${k}" value="${esc(g[k] == null ? '' : g[k])}" ${extra || ''}></label>`;
  $('#modal').innerHTML = `<div class="mback"><div class="mbox wide"><div class="mtitle">${n ? 'New group' : esc(g.name)}</div>
  <div class="grid">${f('name', 'Group name *', 'c6', 'maxlength="80"')}${f('contact', 'Contact person', 'c3', 'maxlength="80"')}${f('phone', 'Phone', 'c3', 'maxlength="30"')}${f('arrive', 'Arrival', 'c3', 'type="date"')}${f('depart', 'Departure', 'c3', 'type="date"')}
    <label class="c6">Company (optional)<select id="g_companyId"><option value="0">No company</option>${S.companies.map(c => `<option value="${c.id}" ${c.id === g.companyId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>${f('email', 'E-mail', 'c6', 'maxlength="100"')}${f('notes', 'Notes', 'c12', 'maxlength="500"')}</div>
  <div class="cutbox"><b>Cut-off</b> <span class="hint">(unsold rooms go back on sale)</span>
    <label class="rad"><input type="radio" name="gcm" id="g_cm_fixed" ${g.cutoffDays == null ? 'checked' : ''}> Fixed date</label><input type="date" id="g_cutoff" value="${esc(g.cutoff || '')}" aria-label="Fixed cut-off date">
    <span class="nw"><label class="rad"><input type="radio" name="gcm" id="g_cm_roll" ${g.cutoffDays != null ? 'checked' : ''}> Rolling: release each night</label><input type="number" id="g_cutoffDays" min="0" max="365" value="${g.cutoffDays != null ? g.cutoffDays : ''}" aria-label="Days before each night"><span>days before it</span></span></div>
  <div class="sec">Rooms held and group rate</div><div class="wrap"><table><tr><th>Room type</th><th class="num">Hotel has</th><th>Rooms to hold</th><th>Group rate / night (blank = normal rate)</th></tr>${S.config.types.map(t => `<tr><td><b>${esc(t.code)}</b> ${esc(t.name)}</td><td class="num">${S.config.rooms.filter(r => r.type === t.code).length}</td><td><input data-gb="${esc(t.code)}" type="number" min="0" value="${(g.blocks || {})[t.code] || ''}" style="width:110px;min-height:34px"></td><td><input data-gr="${esc(t.code)}" inputmode="decimal" value="${(g.rates || {})[t.code] ? ((g.rates[t.code]) / 100).toFixed(2) : ''}" style="width:130px;min-height:34px"></td></tr>`).join('')}</table></div>
  ${n ? '' : `<div class="sec">Reservations in this group (${GR.members.length})</div><div class="acts" style="margin-bottom:8px"><button class="btn sm green" data-act="grpAddRes">+ Reservation in this group</button><button class="btn sm" data-act="grpPrint">Print rooming list</button><button class="btn sm blue" data-act="impOpen">Import Rooming List</button>${g.status === 'cancelled' ? '<button class="btn sm" data-act="grpStatus" data-to="active">Reactivate group</button>' : '<button class="btn sm red" data-act="grpStatus" data-to="cancelled">Cancel group (release the rooms)</button>'}</div><div class="wrap" style="max-height:30vh">${grpMembers()}</div>`}
  <div class="sec">Recurring charges <span class="hint">(posted every night to every guest in the group)</span></div><div id="grRecur">${grRecur()}</div>
  <div class="err" id="g_err"></div><div class="mfoot"><button class="btn" data-act="closeModal">Close</button><button class="btn green" data-act="grpSave">${n ? 'Add group' : 'Save'}</button></div></div></div>`;
}
const grpMembers = () => `<table><tr><th>Guest</th><th>Status</th><th>Arrival</th><th>Departure</th><th>Type</th><th>Room</th><th class="num">Rate</th><th class="num">Balance</th><th>Conf. #</th></tr>${GR.members.sort(byName).map(r => `<tr class="click" data-act="openRes" data-id="${r.id}"><td><b>${esc(gname(r))}</b></td><td>${statusBadge(r)}</td><td>${dshort(r.arrive)}</td><td>${dshort(r.depart)}</td><td>${esc(r.type)}</td><td>${esc(r.room)}</td><td class="num">${money(r.rate)}</td><td class="num">${money(r.bal)}</td><td>${esc(r.conf)}</td></tr>`).join('') || '<tr><td colspan="9" class="empty">No reservations in this group yet.</td></tr>'}</table>`;

/* ---------- Do Not Rent List screen ---------- */
/* ---------- Lost and Found ---------- */
const LF_KIND = { found: 'Found', missing: 'Reported missing', damaged: 'Damaged' }, LF_STAT = { held: 'Held', claimed: 'Claimed', returned: 'Returned', shipped: 'Shipped', discarded: 'Discarded' };
function vLf() {
  const q = view.q.trim().toUpperCase(), all = S.lostfound || [], list = all.filter(e => !q || [e.item, e.room, e.guest, e.foundBy, e.location, e.notes, LF_STAT[e.status]].join(' ').toUpperCase().includes(q));
  return `<h1 class="pgt-c">Lost and Found</h1>${all.length ? '' : '<div class="lst-empty">Nothing is logged yet. Add an item that was found, or one a guest says is missing.</div>'}
  <div class="lst-bar"><span>Items: <b>${list.length}</b></span><button class="btn sm green" data-act="lfEdit" data-id="0">+ Add item</button><button class="btn sm" data-act="repGo" data-rep="lostfound">Report / .CSV</button><span class="flex"></span><label class="lst-q">Quick Search: <input id="q" value="${esc(view.q)}"></label></div>
  <div class="wrap"><table class="lst"><tr><th>#</th><th>Date</th><th>Kind</th><th>Item</th><th>Room</th><th>Status</th><th>Guest</th><th>Kept at</th><th></th></tr>${list.map(e => `<tr><td>${e.id}</td><td>${esc(dshort(e.foundOn))}</td><td>${esc(LF_KIND[e.kind] || e.kind)}</td><td><b>${esc(e.item)}</b></td><td>${esc(e.room)}</td><td>${esc(LF_STAT[e.status] || e.status)}</td><td>${esc(e.guest)}</td><td>${esc(e.location)}</td><td><button class="btn sm" data-act="lfEdit" data-id="${e.id}">Open</button></td></tr>`).join('')}</table></div>`;
}
function lfBox(id) {
  const e = (S.lostfound || []).find(x => x.id === id) || { kind: 'found', foundOn: B(), status: 'held' }, sel = (k, m) => `<select id="lf_${k}">${Object.entries(m).map(([v, l]) => `<option value="${v}" ${e[k] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`, f = k => esc(e[k] || '');
  $('#modal').innerHTML = `<div class="mback"><div class="mbox"><div class="mtitle">${id ? 'Lost and found item #' + id : 'Add a lost and found item'}</div><div class="grid">
    <label class="c6">What happened${sel('kind', LF_KIND)}</label><label class="c6">Date<input type="date" id="lf_foundOn" value="${f('foundOn')}"></label>
    <label class="c12">Item *<input id="lf_item" maxlength="100" value="${f('item')}"></label>
    <label class="c4">Room<input id="lf_room" maxlength="12" value="${f('room')}"></label><label class="c4">Found by<input id="lf_foundBy" maxlength="60" value="${f('foundBy')}"></label><label class="c4">Condition<input id="lf_cond" maxlength="60" value="${f('cond')}"></label>
    <label class="c6">Status${sel('status', LF_STAT)}</label><label class="c6">Where it is kept<input id="lf_location" maxlength="80" value="${f('location')}"></label>
    <label class="c6">Guest<input id="lf_guest" maxlength="80" value="${f('guest')}"></label><label class="c6">Guest phone or e-mail<input id="lf_contact" maxlength="100" value="${f('contact')}"></label>
    <label class="c6">Returned on<input type="date" id="lf_returnedOn" value="${f('returnedOn')}"></label><label class="c12">Notes<input id="lf_notes" maxlength="300" value="${f('notes')}"></label></div>
    <div class="err" id="lf_err"></div><div class="mfoot"><button class="btn" data-act="closeModal">Cancel</button>${id && boss() ? `<button class="btn red" data-act="lfDel" data-id="${id}">Delete</button>` : ''}<button class="btn green" data-act="lfSave" data-id="${id}">Save</button></div></div></div>`;
}
// Why this login may not remove an entry ('' = may). Same rule as the server: owner (and the master account) any entry; a manager only entries their own hotel added.
function dnrWhy(e) {
  if (S.me.master || S.me.role === 'owner') return ''; if (S.me.role !== 'manager') return 'Only the owner or a manager can remove an entry.';
  const mine = S.dnrGroup && S.dnrGroup.hotelId; return !e.hotelId || e.hotelId === mine ? '' : 'Added by ' + (e.hotelName || 'another hotel') + '. Only the owner, or a manager of ' + (e.hotelName || 'that hotel') + ', can remove it.';
}
function dnrFiltered() {
  const q = view.q.trim().toUpperCase(), qn = q.replace(/[^A-Z0-9]/g, ''), hot = view.dnrHotel || '', cat = view.dnrCat || '';
  return (S.dnr || []).filter(e => {
    if (hot && e.hotelId !== hot) return false; if (cat && (e.category || 'Other') !== cat) return false; if (!q) return true;
    const hay = [e.last, e.first, e.first + ' ' + e.last, e.last + ', ' + e.first, e.guestId, e.phone, e.reason, e.note, e.by, e.hotelName].join(' ').toUpperCase(), n = (String(e.guestId || '') + String(e.phone || '')).toUpperCase().replace(/[^A-Z0-9]/g, '');
    return hay.includes(q) || (qn.length >= 3 && n.includes(qn));
  }).sort((a, b) => (b.at || 0) - (a.at || 0) || b.id - a.id);
}
function vDnr() {
  const all = S.dnr || [], list = dnrFiltered(), g = S.dnrGroup || {}, shared = !!g.shared, cats = S.dnrCategories || [], hotels = g.hotels || [];
  const hsel = shared && hotels.length > 1 ? `<label class="lst-q">Hotel: <select id="dnrHotel"><option value="">All hotels</option>${hotels.map(h => `<option value="${esc(h.id)}" ${view.dnrHotel === h.id ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}</select></label>` : '';
  const csel = `<label class="lst-q">Reason: <select id="dnrCat"><option value="">All</option>${cats.map(c => `<option ${view.dnrCat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>`;
  return `<h1 class="pgt-c">Do Not Rent List</h1>${shared && hotels.length > 1 ? `<div class="hint">One list for all your hotels (${hotels.map(h => esc(h.name)).join(', ')}). Anything added here is seen by every one of them.</div>` : ''}${all.length ? '' : '<div class="lst-empty">Nobody is on the Do Not Rent list.</div>'}
  <div class="lst-bar"><span>Entries: <b>${list.length}</b>${list.length !== all.length ? ' of ' + all.length : ''}</span><button class="btn sm green" data-act="dnrNew">+ Add</button><button class="btn sm" data-act="dnrCsv">Export .CSV</button><span class="flex"></span>${hsel}${csel}<label class="lst-q">Search: <input id="q" placeholder="name, license # or phone" value="${esc(view.q)}"></label></div>
  <div class="wrap"><table class="lst"><tr><th>Name</th><th>License #</th><th>Birth date</th><th>Phone</th><th>Reason</th><th>Added</th><th></th></tr>${list.map(e => { const why = dnrWhy(e); return `<tr><td><b>${esc(gname(e).toUpperCase())}</b></td><td>${esc(e.guestId)}</td><td>${esc(e.dob)}</td><td>${esc(e.phone)}</td><td><b>${esc(e.category || 'Other')}</b>: ${esc(e.reason)}${e.note ? `<div class="hint">${esc(e.note)}</div>` : ''}${(e.history || []).length > 1 ? `<details class="dnrhist"><summary>History</summary>${e.history.map(h => `<div>${esc(h.what)} by ${esc(h.by)}${h.hotelName ? ', ' + esc(h.hotelName) : ''}, ${esc(new Date(h.at).toLocaleDateString())}</div>`).join('')}</details>` : ''}</td><td>${e.hotelName ? 'Added by <b>' + esc(e.hotelName) + '</b> on ' : 'Added on '}${esc(dnrDate(e))}<div class="hint">${esc(e.by)}</div></td><td>${boss() ? (why ? `<span class="hint dnrwhy" title="${esc(why)}">${esc(why)}</span>` : `<button class="btn sm red" data-act="dnrDel" data-id="${e.id}">Remove</button>`) : ''}</td></tr>`; }).join('')}</table></div>`;
}
// The "Add to the Do Not Rent list" form: on the list screen, or from a reservation (then the guest's details are filled in).
function dnrForm(p) {
  p = p || {}; const cats = S.dnrCategories || ['Other'], g = S.dnrGroup || {}, f = (k, label, cls, attr) => `<label class="${cls}">${label}<input id="dn_${k}" value="${esc(p[k] || '')}" ${attr || ''}></label>`;
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="dnrf"><div class="mbox sm"><div class="mtitle">Add to the Do Not Rent list</div>${g.shared && (g.hotels || []).length > 1 ? `<div class="hint">Added by ${esc(g.hotelName || '')}. Every hotel of your group will see it.</div>` : ''}<div class="grid">${f('last', 'Last name', 'c6', 'maxlength="60"')}${f('first', 'First name', 'c6', 'maxlength="60"')}${f('guestId', 'License # (ID number)', 'c6', 'maxlength="40"')}${f('dob', 'Birth date', 'c6', 'type="date"')}${f('phone', 'Phone', 'c6', 'maxlength="30"')}<label class="c6">Category<select id="dn_category">${cats.map(c => `<option ${c === 'Other' ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
  <label class="c12">Reason *<input id="dn_reason" maxlength="300"><span class="hint">Write facts only (what happened and when). Your other hotels will see this.</span></label><label class="c12">Note (optional)<textarea id="dn_note" maxlength="500" rows="2"></textarea></label></div><div class="err" id="dn_err"></div><div class="mfoot"><button class="btn" data-act="dnrFormX">Cancel</button><button class="btn red" data-act="dnrSave">Add to the list</button></div></div></div>`); $(p.last || p.guestId ? '#dn_reason' : '#dn_last').focus();
}

/* ---------- Cashier shift ---------- */
// 🛒 Grocery Cash Drawer (owner, Dec 15 2026): a SEPARATE little cash log the front desk keeps for the grocery counter. It never touches the hotel's money — it only shows on the Back Office's own Grocery tab. Data comes on demand from op('grocList'); nothing is kept in the hotel state.
let GROC = null;
const grocDay = d => { try { const [y, m, dd] = String(d).split('-'); return new Date(y, m - 1, dd).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); } catch (e) { return d; } };
const grocTime = ms => { try { return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
async function openGrocery() { GROC = await op('grocList'); drawGrocery(); }
function drawGrocery() {
  const t = GROC.today, rec = GROC.recent || [];
  const rows = t.entries.length ? t.entries.map(e => `<tr><td>${esc(grocTime(e.at))}${e.typed ? ' <span class="mut" title="Typed in later">· entered later</span>' : ''}</td><td>${esc(e.who)}</td><td>${esc(e.note || '')}</td><td class="num">$${money(e.cents)}</td><td class="num">${e.mine ? `<a href="#" data-act="grocVoidGo" data-id="${e.id}" title="Remove this entry">✕</a>` : ''}</td></tr>`).join('') : '<tr><td colspan="5" class="mut">No grocery cash logged today yet.</td></tr>';
  const recHtml = rec.length ? `<h3 class="grsub">Recent days</h3><table class="grtab"><tr><th>Day</th><th class="num">Grocery cash collected</th></tr>${rec.map(r => `<tr><td>${esc(grocDay(r.day))}</td><td class="num">$${money(r.total)}</td></tr>`).join('')}</table>` : '';
  $('#modal').innerHTML = `<div class="mback"><div class="mbox"><div class="mtitle">🛒 Grocery Cash Drawer</div>
    <p class="hint">Log the cash you collected from the grocery counter at the end of your shift. This is kept <b>separate from the hotel's cash</b> — it goes to the Back Office under its own Grocery tab, and does not touch folios, the cashier shift or the night audit.</p>
    <div class="grday" id="gr_dayline">This cash counts for <b>${esc(grocDay(t.day))}</b>. The grocery day runs from 7:00 AM to 7:00 AM: anything saved before 7:00 AM counts for the day before.</div>
    <div class="grid"><label>Cash collected<input id="gr_amt" inputmode="decimal" placeholder="$0.00"></label><label>Your name / shift<input id="gr_who" maxlength="60" placeholder="e.g. Marcus — Day shift"></label><label>Note (optional)<input id="gr_note" maxlength="120"></label></div>
    <div class="grwhen"><b>When was it collected?</b> <label>Date <input type="date" id="gr_date" value="${esc(grNow().d)}" max="${esc(grNow().d)}" min="${esc(grNow(14).d)}"></label> <label>Time <input type="time" id="gr_time" value="${esc(grNow().t)}"></label>
      <div class="hint" id="gr_whenhint">Leave it as it is for cash collected now. Forgot to log it? Pick the date and time it was collected (up to 14 days back).</div></div>
    <div class="err" id="gr_err"></div>
    <div class="mfoot" style="justify-content:flex-start;margin:4px 0 2px"><button class="btn green" data-act="grocAddGo">Save</button></div>
    <h3 class="grsub">${esc(grocDay(t.day))} &nbsp;·&nbsp; collected <b>$${money(t.total)}</b></h3>
    <table class="grtab"><tr><th>Time</th><th>Who</th><th>Note</th><th class="num">Cash</th><th></th></tr>${rows}</table>
    ${recHtml}
    <div class="mfoot"><button class="btn" data-act="closeModal">Close</button></div>
  </div></div>`;
  const a = $('#gr_amt'); if (a) a.focus();
}
// Date and time box (owner, Dec 17): now by default; a picked time more than 10 minutes away is sent as a back-dated entry.
function grNow(back) { const d = new Date(Date.now() - (back || 0) * 864e5), p = n => String(n).padStart(2, '0'); return { d: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, t: `${p(d.getHours())}:${p(d.getMinutes())}` }; }
function grPicked() { const d = ($('#gr_date') || {}).value, t = ($('#gr_time') || {}).value; if (!d || !t) return null; const ms = new Date(d + 'T' + t).getTime(); return Number.isFinite(ms) && Math.abs(Date.now() - ms) > 10 * 60e3 ? ms : null; }
function grDayOf(ms) { const d = new Date(ms - 7 * 36e5), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
document.addEventListener('input', e => { if (e.target.id !== 'gr_date' && e.target.id !== 'gr_time') return; const ms = grPicked(), h = $('#gr_whenhint'); if (!h) return;
  h.innerHTML = ms ? `This cash will count for <b>${esc(grocDay(grDayOf(ms)))}</b> and is marked "entered later".` : 'Leave it as it is for cash collected now. Forgot to log it? Pick the date and time it was collected (up to 14 days back).';
  const dl = $('#gr_dayline'), b = dl && dl.querySelector('b'); if (b) b.textContent = grocDay(ms ? grDayOf(ms) : GROC.today.day); });
async function grocAddGo() {
  try { const at = grPicked(); GROC = await op('grocAdd', { amount: $('#gr_amt').value, who: $('#gr_who').value, note: $('#gr_note').value, ...(at ? { at } : {}) }); drawGrocery(); toast(GROC.saved && GROC.saved.late ? 'Grocery cash saved for ' + grocDay(GROC.saved.day) + '.' : 'Grocery cash saved.'); }
  catch (e) { if (e.cancelled) return; const er = $('#gr_err'); if (er) er.textContent = e.message; else toast(e.message, true); }
}
async function grocVoidGo(id) { GROC = await op('grocVoid', { id }); drawGrocery(); }
async function shiftBox() {
  if (!S.shift) { $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle">Open my cashier shift</div><div class="grid"><label class="c12">Cash in the drawer now<input id="sh_cash" inputmode="decimal" value="0.00"></label></div><div class="mfoot"><button class="btn" data-act="closeModal">Cancel</button><button class="btn green" data-act="shiftOpen">Open shift</button></div></div></div>`; $('#sh_cash').select(); return; }
  const x = await op('shiftPeek', {});
  $('#modal').innerHTML = `<div class="mback"><div class="mbox"><div class="mtitle">My cashier shift <span class="hint">opened ${stamp(x.shift.openAt)}</span></div>${shiftTable(x, x.shift.openCash)}<div class="grid" style="margin-top:12px"><label class="c6">Cash counted in the drawer<input id="sh_counted" inputmode="decimal" placeholder="${(x.expected / 100).toFixed(2)}"></label><label class="c12">Note for the next person (optional)<input id="sh_note" maxlength="300"></label></div><div class="mfoot"><button class="btn" data-act="closeModal">Keep working</button><button class="btn amber" data-act="shiftClose">Close shift</button></div></div></div>`;
  // End-of-shift note (owner, Dec 4): filled in for the next person from what is open right now; the clerk can change it
  shiftNote(x).then(t => { const n = $('#sh_note'); if (n && !n.value && t) n.value = t; }).catch(() => {});
}
async function shiftNote(x) {
  const ck = await api('/auditcheck'), it = ck.items || [], n = k => it.filter(i => i.kind === k).length, d = B();
  const dirty = S.config.rooms.filter(r => !inRoom(r.no) && cond(r.no) === 'D').length, pay = (x.by || []).reduce((s, b) => s + b.total, 0);
  const parts = [n('arrival') ? n('arrival') + ' arrival' + (n('arrival') === 1 ? '' : 's') + ' still to check in' : '', n('departure') ? n('departure') + ' due out still in' : '', dirty ? dirty + ' vacant dirty room' + (dirty === 1 ? '' : 's') : '',
    pay ? 'my payments ' + money(pay) : '', it.length - n('arrival') - n('departure') ? (it.length - n('arrival') - n('departure')) + ' other thing(s) in Run → Before-audit check' : ''].filter(Boolean);
  return parts.length ? ('Shift note ' + dshort(d) + ': ' + parts.join('; ') + '.').slice(0, 300) : 'All quiet: nothing open.';
}
const shiftTable = (x, openCash) => `<div class="wrap"><table><tr><th>Payment type</th><th class="num">Count</th><th class="num">Total</th></tr>${x.by.map(b => `<tr><td>${esc(b.name)}</td><td class="num">${b.cnt}</td><td class="num">${money(b.total)}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">No payments taken yet.</td></tr>'}<tr><td colspan="2" class="num">Opening cash</td><td class="num">${money(openCash)}</td></tr><tr><td colspan="2" class="num">Cash taken in</td><td class="num">${money(x.cashIn)}</td></tr><tr><td colspan="2" class="num"><b>Cash that should be in the drawer</b></td><td class="num"><b>${money(x.expected)}</b></td></tr></table></div>`;

/* ---------- Scan ID: a 2D barcode scanner reads the back of a driver's license and types it here ---------- */
const scanState = { manual: false, t: 0 };
function scanBox() {
  readForm(); if ($('#scan')) return; scanState.manual = false;
  $('#modal').insertAdjacentHTML('beforeend', `<div class="scanov" id="scan"><div class="scanbox"><div class="scantxt">SCANNING PLEASE WAIT…</div><div class="scanbar"><i></i></div><div class="err scanerr" id="scanErr"></div>
    <textarea id="scanTxt" class="scancap" rows="5" autocomplete="off" spellcheck="false" aria-label="Scanned ID text"></textarea>
    <div id="scanManual" hidden><div class="mfoot" style="margin-top:6px"><button class="btn green" data-act="scanUse">Fill in the guest</button></div></div>
    <div class="scanlinks"><a href="#" data-act="scanCancel">Cancel</a><a href="#" data-act="scanType" id="scanTypeLink">Type or paste instead</a></div></div></div>`);
  $('#scanTxt').focus();
}
function scanClose() { clearTimeout(scanState.t); const b = $('#scan'); if (b) b.remove(); }
function scanFill(g) { scanClose(); if (!ED) return; Object.assign(ED.r, Object.fromEntries(Object.entries(g).filter(x => x[1] && x[0] !== 'expires' && x[0] !== 'idType'))); drawRes();
  if (typeof rgCheck === 'function') rgCheck(g, (ph, em, msg) => { if (!ED) return; readForm(); if (!ED.r.phone && ph) ED.r.phone = ph; if (!ED.r.email && em) ED.r.email = em; drawRes(); toast(msg); }); }   // guest fields only: the stay is not touched
function scanRead() {   // 400 ms after the last character from the scanner
  const t = $('#scanTxt'); if (!t || scanState.manual || !t.value.trim()) return;
  const g = parseLicense(t.value); if (g.last) return scanFill(g);
  $('#scanErr').textContent = 'That did not read as an ID barcode. Scan the large barcode on the back of the card.'; t.value = '';
}
// AAMVA text from the barcode on the back of US and Canadian licenses and ID cards.
// Scanner guns differ (owner, Dec 4): many type the data on one line with no line breaks, some send odd separators. So the text is cleaned first and,
// when it has no line breaks, split again before each field code (DCS last name, DAC first name, DAQ license number ...).
const AAMVA_CODES = 'DAA DAB DAC DAD DAE DAF DAG DAH DAI DAJ DAK DAL DAM DAN DAO DAP DAQ DAR DAS DAT DAU DAV DAW DAX DAY DAZ DBA DBB DBC DBD DBE DBF DBG DBH DBK DBL DBM DBN DBO DBP DBQ DBR DBS DCA DCB DCD DCE DCF DCG DCH DCK DCL DCS DCT DCU DDA DDB DDC DDD DDE DDF DDG DDH DDI DDJ DDK DDL ZIA ZIB ZIC ZID ZIE ZIF ZIG'.split(' ');
function aamvaLines(t) {
  t = String(t || '').replace(/\r\n?/g, '\n').replace(/[\x1c\x1d\x1e\x1f]/g, '\n');
  if ((t.match(/\n/g) || []).length < 4) t = t.replace(new RegExp('(' + AAMVA_CODES.join('|') + ')', 'g'), '\n$1');
  return t;
}
function parseLicense(t) {
  t = aamvaLines(t);
  const get = code => { const m = new RegExp('(?:^|\\n|DL|ID)' + code + '([^\\n]*)').exec(t); return m ? m[1].trim() : ''; };
  const tidy = x => x.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  let last = get('DCS'), first = get('DAC') || get('DCT'); if (!last && get('DAA')) { const p = get('DAA').split(','); last = p[0] || ''; first = p[1] || ''; }
  const zip = get('DAK').replace(/\s/g, ''), exp = licDate(get('DBA'), true);
  return { last: tidy(last), first: tidy(first.split(/[ ,]/)[0] || ''), addr1: tidy(get('DAG')), city: tidy(get('DAI')), state: get('DAJ').toUpperCase().slice(0, 2), zip: /^\d{9}$/.test(zip) ? (zip.slice(5) === '0000' ? zip.slice(0, 5) : zip.slice(0, 5) + '-' + zip.slice(5)) : zip.slice(0, 10), guestId: get('DAQ'), dob: licDob(get('DBB')), expires: exp, idType: /ID\d{8}/.test(t.slice(0, 80)) && !/DL\d{8}/.test(t.slice(0, 80)) ? 'ID card' : 'Driver license' };
}
// DBA (expires): MMDDCCYY on US cards, CCYYMMDD on Canadian ones; a future date is fine here
function licDate(v) {
  v = String(v || '').replace(/\D/g, ''); if (v.length !== 8) return ''; const ymd = /^(19|20)\d{2}(0[1-9]|1[0-2])/.test(v) && !/^(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(19|20)\d{2}$/.test(v);
  const d = ymd ? v.slice(0, 4) + '-' + v.slice(4, 6) + '-' + v.slice(6) : v.slice(4) + '-' + v.slice(0, 2) + '-' + v.slice(2, 4); const x = Date.parse(d + 'T00:00:00Z');
  return Number.isFinite(x) && new Date(x).toISOString().slice(0, 10) === d ? d : '';
}
function licDob(v) {   // DBB: MMDDCCYY on US licenses, CCYYMMDD on Canadian ones
  v = String(v || '').replace(/\D/g, ''); if (v.length !== 8) return ''; const ymd = /^(19|20)\d{2}(0[1-9]|1[0-2])/.test(v) && !/^(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(19|20)\d{2}$/.test(v);
  const d = ymd ? v.slice(0, 4) + '-' + v.slice(4, 6) + '-' + v.slice(6) : v.slice(4) + '-' + v.slice(0, 2) + '-' + v.slice(2, 4); const t = Date.parse(d + 'T00:00:00Z');
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d && d >= '1900-01-01' && d < B() ? d : '';
}

/* ---------- Setup (managers) ---------- */
const setupKeys = l => l.filter(k => k !== 'packages' || usesPackages());   // Packages is hidden from the Setup home unless the hotel has one
const SETUP_GROUPS = [['Hotel Settings', ['property', 'policies', 'types', 'rooms', 'rates', 'packages', 'rewards', 'wifi', 'import']], ['Money', ['taxes', 'codes', 'card']], ['Housekeeping', ['hks', 'schedules', 'woreasons', 'ooo']], ['People', ['users', 'notifs', 'backup', 'ailearn']]];
const SETUP_ONLINE = [['Rooms to sell (OTA, website, walk-in)', 'rooms'], ['OTA prices', 'ari'], ['Channels (Expedia, Booking.com, Agoda)', 'chan'], ['Calendar links', 'feeds'], ['Booking requests', 'req'], ['Hotel website', 'web']];
const SETUP_NAMES = { property: 'Property', policies: 'Policies', types: 'Room Types and Rates', rooms: 'Rooms', rates: 'Rates by Date', packages: 'Packages', rewards: 'Rewards', taxes: 'Taxes', codes: 'Posting Codes', card: 'Card Terminal', hks: 'Housekeepers', schedules: 'Cleaning Schedules', woreasons: 'Work Order Reasons', ooo: 'Out of Order Rooms', users: 'Logins', import: 'Import Data', backup: 'Backup and Restore', ailearn: 'Learning Center: where staff get stuck, what guests ask, how the AI does', wifi: 'UniFi Wi-Fi', notifs: 'Notifications (phone messages)' };
const CODE_TYPES = [['ROOM', 'ROOM - room charge'], ['MISC', 'MISC - other charge'], ['CASH', 'CASH - cash payment'], ['CRED', 'CRED - card payment'], ['AREC', 'AREC - direct bill'], ['GFTCRD', 'GFTCRD - gift card'], ['ADMIN', 'ADMIN - write-off']];
const t12 = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); if (!m) return String(t || ''); const h = +m[1]; return ((h % 12) || 12) + ':' + m[2] + ' ' + (h < 12 ? 'AM' : 'PM'); };
const timeOpts = cur => { const l = []; for (let i = 0; i < 48; i++) l.push(String(Math.floor(i / 2)).padStart(2, '0') + ':' + (i % 2 ? '30' : '00')); if (cur && !l.includes(cur)) l.unshift(cur); return l.map(v => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(t12(v))}</option>`).join(''); };
const dollars = c => ((c || 0) / 100).toFixed(2);
const cityLineC = c => [c.city, [c.state, c.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const defaultCancel = h => `Please cancel at least ${h} hours before your arrival to avoid a charge for the first night.`;
function policyLines() {   // the hotel's policies as plain sentences (only the ones that are filled in)
  const c = S.config, p = c.policies; if (!p) return []; const m = v => '$' + (v / 100).toFixed(2);
  const L = [p.cancelText || defaultCancel(p.cancelHours)]; if (p.deposit > 0) L.push(`A deposit of ${m(p.deposit)} is taken when you book.`); if (p.hold > 0) L.push(`A card hold of ${m(p.hold)} per stay is placed for incidentals.`);
  L.push(p.pets === 'yes' ? 'Pets are allowed' + (p.petFee > 0 ? ` for a fee of ${m(p.petFee)} per night.` : '.') : 'Pets are not allowed.'); if (p.smokingFee > 0) L.push(`A smoking fee of ${m(p.smokingFee)} applies to a room that was smoked in.`); if (p.other) L.push(p.other); return L;
}
const policyHtml = () => { const L = policyLines(); return L.length ? '<h3>Hotel Policies</h3>' + L.map(x => `<p>${esc(x)}</p>`).join('') : ''; };
const rlSort = (l, res) => { const rank = x => typeof otaRank === 'function' ? otaRank(x, res) : 1;   // Rent Last rooms, and rooms not meant for this guest (OTA / website / walk-in), go to the end of a list to pick from
  return l.slice().sort((a, b) => (rank(a) === 2) - (rank(b) === 2) || (a.rentLast ? 1 : 0) - (b.rentLast ? 1 : 0) || rank(a) - rank(b)); };
const roomSort = (a, b) => String(a.no).localeCompare(String(b.no), 'en', { numeric: true });
const makeCode = (name, used, max) => {   // "Two Queens" -> "TQ"; made unique by adding a number
  let b = String(name || '').split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => w[0]).join('').toUpperCase().slice(0, max - 2) || 'X', c = b, n = 2; while (used.has(c)) c = b + n++; return c;
};
let SD = null;   // the table being edited: { page, rows } (kept when a row is added or removed, dropped after Save)
function sdRows(page) {
  const c = S.config;
  if (page === 'types') return c.types.map(t => ({ was: t.code, code: t.code, name: t.name, rate: dollars(t.rate), weekly: t.weekly > 0 ? dollars(t.weekly) : '', mid: t.mid > 0 ? dollars(t.mid) : '' }));
  if (page === 'rooms') return c.rooms.map(r => ({ was: r.no, no: r.no, type: r.type, floor: r.floor, nosmoke: !!r.nosmoke, accessible: !!r.accessible, rentLast: !!r.rentLast, sched: r.sched })).sort(roomSort);
  if (page === 'taxes') return c.taxes.map(t => ({ code: t.code, name: t.name, pct: String(t.pct) }));
  if (page === 'codes') return c.codes.map(k => ({ code: k.code, name: k.name, type: k.type, tax: (k.tax || []).slice() }));
  if (page === 'rates') return (c.rateRules || []).map(k => ({ name: k.name, from: k.from, to: k.to, days: (k.days || []).slice(), type: k.type || '*', rate: dollars(k.rate) }));
  if (page === 'packages') return (c.packages || []).map(k => ({ code: k.code, name: k.name, price: dollars(k.price), charge: k.charge || 'MS' }));
  if (page === 'woreasons') return (c.woReasons || []).map(x => ({ active: x.active !== false, name: x.name }));
  if (page === 'hks') return c.housekeepers.map(n => ({ name: n }));
  return null;
}
const sdBlank = page => ({ types: { code: '', name: '', rate: '', weekly: '', mid: '' }, taxes: { code: '', name: '', pct: '' }, codes: { code: '', name: '', type: 'MISC', tax: [] }, rates: { name: '', from: '', to: '', days: [], type: '*', rate: '' }, packages: { code: '', name: '', price: '', charge: 'MS' }, hks: { name: '' }, woreasons: { active: true, name: '' } }[page]);
function sdStart() {
  SD = sdRows(view.setup) ? { page: view.setup, rows: sdRows(view.setup) } : null; if (SD) SD.raw = SD.first = JSON.stringify(SD.rows);
  if (SD && SDK && SDK.page === SD.page && SDK.raw === SD.raw) SD = SDK;
  else if (SD) { const t = SD; queueMicrotask(() => { if (SD === t) { sdRead(); t.first = JSON.stringify(t.rows); } }); }   // compare with what the page itself reads back, so an untouched page never counts as changed
  SDK = null;   // came back to a page left with the Back button: what was typed is still there
}
let SDK = null;
const sdDirty = () => { sdRead(); return !!SD && JSON.stringify(SD.rows) !== SD.first; };
/* Leaving a Setup table with changes that are not saved asks first (Dec 24 2026: a new hotel's rooms were lost without a word). */
async function sdLeave() {
  if (view.name !== 'setup' || !SD || !$('#sdForm') || !sdDirty()) return true;
  SDDROP = false;
  if (!await askBox('Save your changes?', `<p>You changed <b>${esc(SETUP_NAMES[SD.page] || 'this page')}</b> and did not click Save.</p><p class="hint"><label class="chk"><input type="checkbox" id="sdDrop">Leave without saving. My changes are lost.</label></p>`, 'Save')) return false;
  if (SDDROP) { SDDROP = false; return true; }
  return !await setupSave();   // refused = stay here, and the page says why
}
let SDDROP = false;
document.addEventListener('change', e => { if (e.target.id !== 'sdDrop') return; SDDROP = e.target.checked; const b = $('#ask [data-act=askYes]'); if (b) { b.textContent = SDDROP ? 'Leave without saving' : 'Save'; b.className = 'btn ' + (SDDROP ? 'red' : 'blue'); } });
window.addEventListener('beforeunload', e => { if (typeof S !== 'undefined' && S && view.name === 'setup' && SD && $('#sdForm') && sdDirty()) { e.preventDefault(); e.returnValue = ''; } });
function sdRead() {   // copy what is typed in the table into SD.rows
  const f = $('#sdForm'); if (!SD || !f || f.dataset.page !== SD.page) return;
  f.querySelectorAll('tr[data-i]').forEach(tr => { const o = SD.rows[+tr.dataset.i]; if (!o) return; const multi = {};
    tr.querySelectorAll('[data-f]').forEach(el => { const k = el.dataset.f; if (el.dataset.v !== undefined) { (multi[k] = multi[k] || []); if (el.checked) multi[k].push(isNaN(el.dataset.v) ? el.dataset.v : +el.dataset.v); } else o[k] = el.type === 'checkbox' ? el.checked : el.value; });
    Object.assign(o, multi); });
}
const sdIn = (i, f, v, ph, extra) => `<input data-f="${f}" value="${esc(v)}" ${ph ? `placeholder="${esc(ph)}"` : ''} ${extra || ''} aria-label="${esc(f)}">`;
const sdSel = (f, v, opts) => `<select data-f="${f}" aria-label="${esc(f)}">${opts.map(o => `<option value="${esc(o[0])}" ${String(o[0]) === String(v) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
const sdChk = (f, v, label) => `<input type="checkbox" data-f="${f}" ${v ? 'checked' : ''} aria-label="${esc(label || f)}">`;
const sdTable = (head, rows, o) => `<div class="wrap"><table class="sdt"><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map((r, i) => `<tr data-i="${i}">${r}</tr>`).join('') || `<tr><td colspan="${head.length}" class="empty">${o.empty}</td></tr>`}</table></div>`;
const sdDelBtn = (i, off) => `<td style="white-space:nowrap">${SD && sdBlank(SD.page) ? `<button type="button" class="btn sm" data-act="sdCopy" data-i="${i}" title="Make a copy of this line to edit">Copy</button> ` : ''}<button type="button" class="btn sm" data-act="sdDel" data-i="${i}" ${off ? 'disabled' : ''}>Remove</button></td>`;
const sdFoot = add => `<div class="mfoot sdfoot" style="justify-content:flex-start">${add ? `<button type="button" class="btn blue" data-act="sdAdd">${add}</button>` : ''}<button class="btn green" data-act="setupSave">Save</button><span class="err" id="setupErr" role="alert"></span></div>`;
function sdTypesPage(c) {
  const cnt = t => c.rooms.filter(r => r.type === (t.was || t.code)).length, mN = c.midNights || 0, mO = mN >= 2, hasWk = c.types.some(t => t.weekly > 0), W = c.weeklyNights || 7;
  return `<p class="hint">Your kinds of rooms and what each costs per night. Leave Code empty and one is made from the name (Two Queens becomes TQ). You can type over a code: its rooms follow. A type that still has rooms cannot be removed.</p>` +
    sdTable(['Code', 'Name', 'Price per night', 'Weekly price / night'].concat(mO ? [mN + '-night price (per night)'] : [], ['Rooms', '']), SD.rows.map((t, i) => `<td>${sdIn(i, 'code', t.code, 'auto', 'maxlength="8" style="width:90px;text-transform:uppercase"')}</td><td>${sdIn(i, 'name', t.name, 'King', 'maxlength="60"')}</td><td>${sdIn(i, 'rate', t.rate, '0.00', 'inputmode="decimal" style="width:110px"')}</td><td>${sdIn(i, 'weekly', t.weekly, 'none', 'inputmode="decimal" style="width:110px"')}</td>${mO ? `<td>${sdIn(i, 'mid', t.mid, 'none', 'inputmode="decimal" style="width:110px"')}</td>` : ''}<td class="num">${cnt(t)}</td>${sdDelBtn(i)}`), { empty: 'No room types.' }) + `<p class="hint" id="wkHint">Weekly price / night: used when the stay is <b>${esc(String(c.weeklyNights || 7))}</b> nights or more (leave empty for none). A rate typed on a reservation still wins, and the longer-stay % is not taken off a weekly price.</p><label class="chk" style="display:block"><input type="checkbox" id="s_weeklyAuto" ${c.weeklyAutoOn === true ? 'checked' : ''}> Extend weekly guests by another week automatically (at the night audit, same room, same price, if the room is free). Off: a weekly guest stays on Departures until checked out or extended by the desk</label><label class="chk" style="display:block">Weekly price starts at a stay of <input id="s_weeklyNights" type="number" min="2" max="365" value="${esc(String(c.weeklyNights || 7))}" style="width:70px"> nights</label>
    <label class="chk" style="display:block">Short-stay price starts at a stay of <input id="s_midNights" type="number" min="0" max="364" value="${esc(String(mN))}" style="width:70px"> nights (0 = not used)</label>
    <p class="hint" id="midHint">${mO ? 'The "' + mN + '-night price" column is in the table. ' + (hasWk ? 'A stay of ' + mN + ' to ' + (W - 1) + ' nights gets this price for every night. A stay of ' + W + ' nights or more gets the weekly price.' : 'A stay of ' + mN + ' nights or more gets this price for every night.') + ' A rate typed on a reservation, a group rate or a company rate still wins.' : 'Not used. To use it, type the number of nights (for example 4), click Save, and a price column for each room type appears.'}</p>
    <label class="chk" style="display:block">Card price: add <input id="s_cardPct" type="number" min="0" max="10" step="0.01" value="${esc(String(c.cardPct || 0))}" style="width:70px"> % to the room price when the guest pays by card (0 = not used)</label>
    <label class="chk" style="display:block">Card fee on payments: add <input id="s_payFeePct" type="number" min="0" max="10" step="0.01" value="${esc(String(c.payFeePct || 0))}" style="width:70px"> % when a payment is taken by card on Post Payment (0 = not used)</label>
    <p class="hint">${(c.payFeePct || 0) > 0 ? 'Post Payment adds a "Credit Card Fee" charge of ' + esc(String(c.payFeePct)) + '% (no tax) and the card is charged the amount plus the fee. The desk can untick it for a debit card.' : 'Not used.'}</p>
    <p class="hint" id="cardHint">${(c.cardPct || 0) > 0 ? 'When "Pays with" on a reservation is Card, every room night costs ' + esc(String(c.cardPct)) + '% more. A rate typed by hand, a group rate, a company rate and day use are not changed.' : 'Not used.'}</p>` + sdFoot('+ Add Room Type');
}
function sdRoomsPage(c) {
  const opts = c.types.map(t => [t.code, t.code + ' - ' + t.name]), sopts = (c.cleanSchedules || []).map(x => [x.id, x.name]);
  return `<p class="hint">${SD.rows.length} room${SD.rows.length === 1 ? '' : 's'} in the hotel. "Rent Last" rooms are offered after all the others when a room is picked. To change a room number, type over it, then click Save.</p><div class="bar" style="margin-bottom:8px"><button type="button" class="btn blue" data-act="rmAdd">Add Room</button><button type="button" class="btn" data-act="rmMany">Add Many Rooms</button>${SD.rows.length ? '<button type="button" class="btn" data-act="rmChg">Change Many Rooms</button>' : ''}<button type="button" class="btn" data-act="rmImport">Import rooms from a list</button></div>` +
    sdTable(['Room #', 'Type', 'Floor', 'No Smoking', 'Accessible', 'Rent Last', 'Cleaning Schedule', 'Where it is sold', ''], SD.rows.map((r, i) => `<td><b class="vh">${esc(r.no)}</b>${sdIn(i, 'no', r.no, '', 'maxlength="8" autocapitalize="characters" style="width:86px;font-weight:600"')}</td><td>${sdSel('type', r.type, opts.some(o => o[0] === r.type) ? opts : opts.concat([[r.type, r.type]]))}</td><td>${sdIn(i, 'floor', r.floor, '', 'maxlength="4" style="width:60px"')}</td><td class="ctr">${sdChk('nosmoke', r.nosmoke, 'No smoking')}</td><td class="ctr">${sdChk('accessible', r.accessible, 'Accessible')}</td><td class="ctr">${sdChk('rentLast', r.rentLast, 'Rent last')}</td><td>${sdSel('sched', r.sched, sopts.some(o => o[0] === r.sched) ? sopts : sopts.concat([[r.sched, r.sched]]))}</td><td class="nowrap">${typeof sellWords === 'function' ? sellWords(r.was || r.no) : ''} <a href="#" data-ca="chGo" data-tab="rooms">Change</a></td>${sdDelBtn(i)}`), { empty: 'No rooms yet. Click Add Room.' }) + sdFoot('');
}
function sdTaxesPage() {
  return `<p class="hint">Taxes added to charges. Choose which taxes each charge gets in Posting Codes.</p>` + sdTable(['Code', 'Name', 'Percent', ''], SD.rows.map((t, i) => `<td>${sdIn(i, 'code', t.code, 'auto', 'maxlength="6" style="width:80px;text-transform:uppercase"')}</td><td>${sdIn(i, 'name', t.name, 'State Tax', 'maxlength="60"')}</td><td>${sdIn(i, 'pct', t.pct, '0.00', 'inputmode="decimal" style="width:90px"')}</td>${sdDelBtn(i)}`), { empty: 'No taxes.' }) + sdFoot('+ Add Tax');
}
function sdCodesPage(c) {
  const th = ['Code', 'Name', 'Type'].concat(c.taxes.map(t => esc(t.code)), ['']);
  const rows = SD.rows.map((k, i) => ({ k, i }));
  return `<p class="hint">Everything that can be posted to a guest's bill. ROOM and MISC are charges; CASH, CRED, AREC and GFTCRD are payments; ADMIN is for write-offs. Tick the taxes each charge gets. RM (Room Charge) must stay: the night audit posts it. The early check-in fee (ECI, or any charge named early check-in) never gets tax.</p>
    <div class="bar"><input id="codeQ" type="search" placeholder="Quick search" style="max-width:260px" aria-label="Quick search"></div>` +
    sdTable(th, rows.map(({ k, i }) => `<td>${sdIn(i, 'code', k.code, '', 'maxlength="8" style="width:80px;text-transform:uppercase"')}</td><td>${sdIn(i, 'name', k.name, '', 'maxlength="60"')}</td><td>${sdSel('type', k.type, CODE_TYPES)}</td>${c.taxes.map(t => `<td class="ctr"><input type="checkbox" data-f="tax" data-v="${esc(t.code)}" ${(k.tax || []).includes(t.code) ? 'checked' : ''} aria-label="${esc(t.code)}"></td>`).join('')}${sdDelBtn(i, k.code === 'RM')}`), { empty: 'No posting codes.' }) + sdFoot('+ Add Posting Code');
}
function sdRatesPage(c) {
  const types = [['*', 'All types']].concat(c.types.map(t => [t.code, t.code + ' - ' + t.name]));
  return `<p class="hint">Rates that change by date, such as a holiday or a busy season. Leave every day unticked for all days. When two lines cover the same night, the lower line wins. Nights with no line use the room type's normal price.</p>` +
    sdTable(['Name', 'From', 'Through', 'Days', 'Room type', 'Rate', ''], SD.rows.map((k, i) => `<td>${sdIn(i, 'name', k.name, 'Derby weekend', 'maxlength="40"')}</td><td><input type="date" data-f="from" value="${esc(k.from)}" aria-label="From"></td><td><input type="date" data-f="to" value="${esc(k.to)}" aria-label="Through"></td><td class="days">${DOW.map((d, n) => `<label class="dchk"><input type="checkbox" data-f="days" data-v="${n}" ${(k.days || []).includes(n) ? 'checked' : ''}>${d}</label>`).join('')}</td><td>${sdSel('type', k.type, types.some(o => o[0] === k.type) ? types : types.concat([[k.type, k.type]]))}</td><td>${sdIn(i, 'rate', k.rate, '0.00', 'inputmode="decimal" style="width:100px"')}</td>${sdDelBtn(i)}`), { empty: 'No special rates.' }) + sdFoot('+ Add Rate');
}
function sdPackagesPage(c) {
  const codes = c.codes.filter(k => ['ROOM', 'MISC'].includes(k.type)).map(k => [k.code, k.code + ' - ' + k.name]);
  return `<p class="hint">Extras sold with the room and charged every night by the night audit, like breakfast. Taxes follow the posting code.</p>` +
    sdTable(['Code', 'Name', 'Price per night', 'Posting code', ''], SD.rows.map((k, i) => `<td>${sdIn(i, 'code', k.code, 'auto', 'maxlength="8" style="width:90px;text-transform:uppercase"')}</td><td>${sdIn(i, 'name', k.name, 'Breakfast', 'maxlength="60"')}</td><td>${sdIn(i, 'price', k.price, '0.00', 'inputmode="decimal" style="width:100px"')}</td><td>${sdSel('charge', k.charge, codes.some(o => o[0] === k.charge) ? codes : codes.concat([[k.charge, k.charge]]))}</td>${sdDelBtn(i)}`), { empty: 'No packages.' }) + sdFoot('+ Add Package');
}
function sdHksPage() {
  return `<p class="hint">The housekeepers' names, as they appear when you assign rooms.</p>` + sdTable(['Name', ''], SD.rows.map((k, i) => `<td>${sdIn(i, 'name', k.name, 'Name', 'maxlength="40"')}</td>${sdDelBtn(i)}`), { empty: 'No housekeepers yet.' }) + sdFoot('+ Add Housekeeper');
}
function sdWoReasonsPage() {
  return `<p class="hint">The reasons people can pick when they open a work order for a room. Untick Active to hide a reason without losing it. Work orders already opened keep the reason they were given.</p>` +
    sdTable(['Active', 'Reason', ''], SD.rows.map((k, i) => `<td class="ctr">${sdChk('active', k.active, 'Active')}</td><td>${sdIn(i, 'name', k.name, 'Plumbing', 'maxlength="40"')}</td>${sdDelBtn(i)}`), { empty: 'No reasons yet.' }) + sdFoot('+ Add Reason');
}
/* ---------- Cleaning Schedules: list on the left, the chosen schedule on the right ---------- */
let CS = null;   // { rows: [{id, name, days}], sel } while the page is open
const csLine = s => s.days.map((d, i) => 'Day ' + (i + 1) + ': ' + SCH_WORD[d]).join(' ');
function csStart() { CS = { rows: S.config.cleanSchedules.map(x => ({ id: x.id, name: x.name, days: x.days.slice() })), sel: Math.min(view.csSel || 0, S.config.cleanSchedules.length - 1) }; }
function csRead() { if (!CS || !$('#cs_name')) return; const x = CS.rows[CS.sel]; if (!x) return; x.name = $('#cs_name').value; x.days = x.days.map((d, i) => { const r = document.querySelector(`input[name=cs_d${i}]:checked`); return r ? r.value : d; }); }
function csPage() {
  const x = CS.rows[CS.sel], more = x.days.length <= 7;
  return `<p class="hint">Say how each room is cleaned on each day of a stay. Day 1 is the first morning after the guest arrived. After the last day the pattern starts again. Each room picks its schedule in Setup › Rooms. Check Out rooms are always cleaned in full.</p>
  <div class="csg"><div class="cslist">${CS.rows.map((r, i) => `<a href="#" class="${i === CS.sel ? 'on' : ''}" data-act="csSel" data-i="${i}"><b>${esc(r.name || '(no name)')}</b><span class="hint">${esc(csLine(r))}</span></a>`).join('')}</div>
  <div class="card csdet"><label>Name<input id="cs_name" maxlength="40" value="${esc(x.name)}"></label>
    <div class="csdays">${x.days.map((d, i) => `<div class="csday"><b>Day ${i + 1}</b>${['F', 'L', 'N'].map(k => `<label class="dchk"><input type="radio" name="cs_d${i}" value="${k}" ${d === k ? 'checked' : ''}>${SCH_WORD[k]}</label>`).join('')}</div>`).join('')}</div>
    <p style="margin:8px 0"><a href="#" data-act="${more ? 'csMore' : 'csLess'}">${more ? 'Show more days' : 'Show fewer days'}</a> <span class="hint">(up to 14 days)</span></p>
    <div class="mfoot sdfoot" style="justify-content:flex-start"><button type="button" class="btn blue" data-act="csAdd">Add Schedule</button><button type="button" class="btn green" data-act="csSave">Save</button><button type="button" class="btn red" data-act="csDel">Delete</button><span class="err" id="setupErr" role="alert"></span></div></div></div>`;
}
function csRoomsUsing(id) { return S.config.rooms.filter(r => r.sched === id).map(r => r.no); }
async function csSave(rows) {
  await run(async () => { try {
    sdErr(''); const names = new Set();
    for (const r of rows) { const n = String(r.name).trim(); if (!n) throw new Error('Give each cleaning schedule a name.'); if (names.has(n.toLowerCase())) throw new Error('Two schedules are called "' + n + '". Change one name.'); names.add(n.toLowerCase()); }
    await op('configSave', { config: { cleanSchedules: rows.map(r => ({ ...r, name: r.name.trim() })) } }); view.csSel = CS.sel; CS = null; await refresh(); toast('Saved.');
  } catch (e) { if (e.status === 401 || (e.status === 403 && /turned off/.test(e.message))) throw e; sdErr(e.message); } });
}
function csClick(a, el) {
  csRead();
  if (a === 'csSel') { CS.sel = +el.dataset.i; return render(); }
  if (a === 'csMore') { const x = CS.rows[CS.sel]; x.days = Array.from({ length: 14 }, (_, i) => x.days[i % x.days.length]); return render(); }
  if (a === 'csLess') { const x = CS.rows[CS.sel]; x.days = x.days.slice(0, 7); return render(); }
  if (a === 'csAdd') { let n = CS.rows.length + 1; while (CS.rows.some(r => r.name.toLowerCase() === 'schedule ' + n)) n++; CS.rows.push({ id: 'n' + Math.random().toString(36).slice(2, 8), name: 'Schedule ' + n, days: Array(7).fill('F') }); CS.sel = CS.rows.length - 1; return render(); }
  if (a === 'csSave') return csSave(CS.rows);
  if (a === 'csDel') {
    const x = CS.rows[CS.sel]; if (CS.rows.length < 2) return sdErr('You cannot delete the last cleaning schedule. A hotel needs at least one.');
    const used = csRoomsUsing(x.id); if (used.length) return sdErr('"' + x.name + '" cannot be deleted: ' + (used.length === 1 ? 'room ' : used.length + ' rooms use it: ') + (used.length > 12 ? used.slice(0, 12).join(', ') + ' and ' + (used.length - 12) + ' more' : used.join(', ')) + '. Change ' + (used.length === 1 ? 'that room' : 'those rooms') + ' to another schedule in Setup › Rooms first.');
    if (!confirm('Delete the cleaning schedule "' + x.name + '"?')) return;
    CS.rows.splice(CS.sel, 1); CS.sel = Math.max(0, CS.sel - 1); return csSave(CS.rows);
  }
}
function vSetup() {
  const c = S.config; let body = '';
  if (!view.setup) {   // the Setup home: links in columns
    const own = Object.fromEntries(SETUP_GROUPS.map(g => [g[0], g[1]])), names = RU_GROUP_ORDER.filter(g => g !== 'Online selling' && (own[g] || ruMeta().some(m => m.group === g)));
    return `<h1>Hotel Configuration</h1><div class="setcols">${names.map(g => `<div class="card setcol"><h2>${esc(g)}</h2>${setupKeys(own[g] || []).map(k => `<a href="#" data-act="setupTab" data-tab="${k}">${SETUP_NAMES[k]}</a>`).join('')}${ruHomeLinks(g)}${g === 'Hotel Settings' && typeof sgSetupLink === 'function' ? sgSetupLink() : ''}${g === 'People' && typeof pvSetupLink === 'function' ? pvSetupLink() : ''}</div>`).join('')}${boss() ? `<div class="card setcol"><h2>Online selling</h2>${ruHomeLinks('Online selling')}${SETUP_ONLINE.map(o => `<a href="#" data-ca="chGo" data-tab="${o[1]}" data-ico="online">${o[0]}</a>`).join('')}</div>` : ''}</div>`;
  }
  if (view.setup === 'import' || view.setup === 'backup') return xSetup(view.setup);
  if (view.setup === 'card') return kSetupPage();
  if (view.setup === 'ailearn') return alSetup();
  if (view.setup === 'notifs') return pnSetup();
  if (view.setup === 'wifi') return ufSetup();
  if (ruIs(view.setup) || view.setup === 'history') return ruSetup(view.setup);
  if (view.setup !== 'schedules') CS = null; else if (!CS) csStart();
  sdRead(); if (!SD || SD.page !== view.setup) sdStart();
  const save = sdFoot('');
  if (view.setup === 'property') body = `<div class="grid card"><label class="c6">Hotel name<input id="s_name" value="${esc(c.name)}" maxlength="80"></label><label class="c6">General Manager<input id="s_gm" value="${esc(c.gm)}" maxlength="60"></label><label class="c12">Address<input id="s_address" value="${esc(c.address)}" maxlength="200"></label><label class="c6">City<input id="s_city" value="${esc(c.city)}" maxlength="60"></label><label class="c3">State<input id="s_state" value="${esc(c.state)}" maxlength="30"></label><label class="c3">ZIP<input id="s_zip" value="${esc(c.zip)}" maxlength="15"></label><label class="c3">Phone<input id="s_phone" value="${esc(c.phone)}" maxlength="40"></label><label class="c3">Reservation phone<input id="s_resPhone" value="${esc(c.resPhone)}" maxlength="40"></label><label class="c3">Fax<input id="s_fax" value="${esc(c.fax)}" maxlength="40"></label><label class="c3">Tax ID<input id="s_taxId" value="${esc(c.taxId)}" maxlength="30"></label><label class="c3">Check-in time<select id="s_checkinTime">${timeOpts(c.checkinTime)}</select></label><label class="c3">Check-out time<select id="s_checkoutTime">${timeOpts(c.checkoutTime)}</select></label><label class="chk c12"><input type="checkbox" id="s_requireShift" ${c.requireShift ? 'checked' : ''}>Front desk must open a cashier shift before taking payments</label></div>${save}`;
  else if (view.setup === 'policies') { const p = c.policies || {}, h = p.cancelHours == null ? 24 : p.cancelHours; body = `<p class="hint">These are printed on the registration card and the confirmation. Nothing here charges a guest by itself; the desk still posts any charge.</p><div class="grid card">
    <label class="c6">Guests can cancel free up to (hours before arrival)<input id="s_cancelHours" inputmode="numeric" value="${h}"></label><label class="c6"><span>&nbsp;</span><span class="hint" style="font-weight:400">Wording below follows the hours until you change it.</span></label>
    <label class="c12">Cancellation policy wording<textarea id="s_cancelText" rows="2" maxlength="1500" data-def="${esc(defaultCancel(h))}">${esc(p.cancelText || defaultCancel(h))}</textarea></label>
    <label class="c3">Deposit taken when booking ($)<input id="s_deposit" inputmode="decimal" value="${dollars(p.deposit)}"></label><label class="c3">Card hold for incidentals ($ per stay)<input id="s_hold" inputmode="decimal" value="${dollars(p.hold)}"></label>
    <label class="c3">Pets allowed<select id="s_pets"><option value="no" ${p.pets === 'yes' ? '' : 'selected'}>No</option><option value="yes" ${p.pets === 'yes' ? 'selected' : ''}>Yes</option></select></label><label class="c3">Pet fee per night ($)<input id="s_petFee" inputmode="decimal" value="${dollars(p.petFee)}"></label>
    <label class="c3">Smoking fee ($)<input id="s_smokingFee" inputmode="decimal" value="${dollars(p.smokingFee)}"></label>
    <label class="c12">Other house rules<textarea id="s_other" rows="3" maxlength="1500">${esc(p.other)}</textarea></label>
    <label class="c12">Words on the registration card<textarea id="s_regText" rows="8" maxlength="4000">${esc(c.regText)}</textarea></label></div>${save}`; }
  else if (view.setup === 'types') body = sdTypesPage(c);
  else if (view.setup === 'rooms') body = sdRoomsPage(c);
  else if (view.setup === 'taxes') body = sdTaxesPage();
  else if (view.setup === 'codes') body = sdCodesPage(c);
  else if (view.setup === 'rates') body = sdRatesPage(c);
  else if (view.setup === 'packages') body = sdPackagesPage(c);
  else if (view.setup === 'hks') body = sdHksPage();
  else if (view.setup === 'woreasons') body = sdWoReasonsPage();
  else if (view.setup === 'schedules') body = csPage();
  else if (view.setup === 'rewards') { const w = S.rewards; body = `<p class="hint">A guest rewards program the hotel runs for its own guests. Members earn points when they check out, and spend them on the folio (Post Payment, Rewards Redemption). The posting code RW is added for you.</p><div class="grid card">
    <label class="chk c12"><input type="checkbox" id="s_rw_enabled" ${w.enabled ? 'checked' : ''}>Run the rewards program at this hotel</label>
    <label class="c6">Program name<input id="s_rw_name" maxlength="40" value="${esc(w.name)}"></label>
    <label class="c6">Points are earned by<select id="s_rw_earn"><option value="nights" ${w.earn === 'nights' ? 'selected' : ''}>Paid nights</option><option value="revenue" ${w.earn === 'revenue' ? 'selected' : ''}>Room revenue</option></select></label>
    <label class="c3">Points per paid night<input id="s_rw_perNight" inputmode="numeric" value="${w.perNight}"></label><label class="c3">Points per dollar of room revenue<input id="s_rw_perDollar" inputmode="numeric" value="${w.perDollar}"></label>
    <label class="c3">Point value when redeemed (cents)<input id="s_rw_pointValue" inputmode="numeric" value="${w.pointValue}"></label><label class="c3">Least points to redeem<input id="s_rw_minRedeem" inputmode="numeric" value="${w.minRedeem}"></label>
    <label class="c12">Tiers (up to 6). One line each: name, minimum lifetime points, welcome amenity, message for the desk. The first tier starts at 0.<textarea id="s_rw_tiers" rows="7" style="font-family:Consolas,monospace">${esc(w.tiers.map(t => `${t.name}, ${t.min}, ${t.amenity}, ${t.message}`).join('\n'))}</textarea></label></div>
    <p class="hint">Now: 1 point is worth ${w.pointValue} cent${w.pointValue === 1 ? '' : 's'}; ${w.earn === 'nights' ? w.perNight + ' points for each paid night' : w.perDollar + ' points for each whole dollar of room revenue'}. The message is shown to the desk at check-in (200 characters at most); the amenity is up to 80.</p>${save}`; }
  else if (view.setup === 'users') body = `<p class="hint">Everyone signs in with their own e-mail address. A new person gets a link to choose their password, and can reset it later with "Forgot your password?" on the sign-in page.</p><div id="usersBox" class="hint">Loading…</div><div id="shareBox"></div><h2>Add or change a login</h2><div class="grid card"><label>E-mail address<input id="u_email" type="email" autocapitalize="off" maxlength="120"></label><label class="c3">Name<input id="u_name" maxlength="80"></label><label class="c3">Job title<input id="u_title" maxlength="40"></label><label class="c3">Role<select id="u_role"></select></label><div class="c12" id="u_access"></div><div class="c12" id="u_perms"></div><label class="chk c3"><input type="checkbox" id="u_on" checked>Can sign in (turn off to stop this login)</label><label class="c12" style="flex-direction:row;gap:8px"><button class="btn green" data-act="userSave">Save login</button><button class="btn" data-act="userInvite">Send a new password link</button></label></div>`;
  else if (view.setup === 'ooo') body = `<div class="bar"><button class="btn red" data-act="blockNew">Take a room out of order…</button></div><div class="wrap"><table><tr><th>Room</th><th>From</th><th>Through</th><th>Reason</th><th></th></tr>${S.blocks.map(b => `<tr><td><b>${esc(b.room)}</b></td><td>${dshort(b.start)}</td><td>${dshort(b.end)}</td><td>${esc(b.reason)}</td><td><button class="btn sm" data-act="blockRemove" data-id="${b.id}">Put back in order</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No rooms are out of order.</td></tr>'}</table></div>`;
  if (view.setup === 'users') setTimeout(async () => { const box = $('#usersBox'); if (!box) return; try { const R = await api('/account/users'); UREG = R; const names = { owner: 'Owner', manager: 'Manager (GM)', desk: 'Front desk', night: 'Night auditor', hks: 'Housekeeping supervisor', hk: 'Housekeeping only' }; $('#u_role').innerHTML = R.may.map(r => `<option value="${r}">${names[r]}</option>`).join(''); if (R.may.includes('desk')) $('#u_role').value = 'desk'; permsBox('', 'desk'); if (R.canAccess && R.hotels.length > 1 && $('#u_access')) $('#u_access').innerHTML = '<div class="hint">Hotels this person can open (same role in each):</div>' + R.hotels.map(h => `<label class="chk"><input type="checkbox" value="${esc(h.id)}" data-active="${h.active ? 1 : 0}" ${h.current ? 'checked disabled' : h.active ? '' : 'disabled'}>${esc(h.name)}${h.current ? ' (this hotel)' : h.active ? '' : ' (turned off)'}</label>`).join('');
    if (R.canAccess && $('#shareBox')) $('#shareBox').innerHTML = `<h2>Share this hotel</h2><div class="grid card"><p class="hint c12" style="grid-column:1/-1">Type the e-mail address of a person and what they may do in THIS hotel. If they already have a Hotel Desk login (at any hotel), this hotel simply appears in their "Switch hotel" menu. If not, they get a link to choose a password. You can change their role or remove them below at any time.</p><label>E-mail address<input id="sh_email" type="email" autocapitalize="off" maxlength="120"></label><label class="c3">Name (only for a new person)<input id="sh_name" maxlength="80"></label><label class="c3">Role in this hotel<select id="sh_role">${R.may.filter(r => r !== 'owner').map(r => `<option value="${r}"${r === 'desk' ? ' selected' : ''}>${names[r]}</option>`).join('')}</select></label><label class="c12" style="flex-direction:row"><button class="btn green" data-act="shareGo">Share this hotel</button></label></div>`;
    box.innerHTML = `<div class="wrap"><table><tr><th>Name</th><th>E-mail address</th><th>Role</th><th>Status</th><th>Recovery code</th><th>Last sign-in</th></tr>${R.users.map(x => x.homeHotel ? `<tr><td><b>${esc(x.name)}</b><div class="hint">home: ${esc(x.homeHotel.name)}</div></td><td>${esc(x.email)}</td><td>${R.canAccess ? `<select data-share-role="${esc(x.email)}" aria-label="Role here">${R.may.filter(r => r !== 'owner').map(r => `<option value="${r}"${r === x.role ? ' selected' : ''}>${names[r]}</option>`).join('')}</select>` : names[x.role]}<div class="hint">in this hotel only</div></td><td colspan="3">${R.canAccess ? `<button class="btn sm red" data-act="accessRemove" data-email="${esc(x.email)}">Remove from this hotel</button>` : '<span class="hint">Shared from another hotel</span>'}</td></tr>` : `<tr class="click" data-act="userPick" data-u="${esc(JSON.stringify(x))}"><td><b>${esc(x.name)}</b></td><td>${esc(x.email)}</td><td>${names[x.role]}${x.title ? '<div class="hint">' + esc(x.title) + '</div>' : ''}</td><td>${x.disabled ? '<span class="badge r">Off</span>' : x.hasPassword ? '<span class="badge g">On</span>' : '<span class="badge a">Has not chosen a password yet</span>'}${R.may.includes(x.role) ? ` <button class="btn sm${x.disabled ? ' green' : ''}" data-act="userToggle" data-u="${esc(JSON.stringify({ email: x.email, name: x.name, role: x.role, title: x.title || '', disabled: !!x.disabled }))}">${x.disabled ? 'Turn on' : 'Turn off'}</button> <button class="btn sm" data-act="userPw" data-email="${esc(x.email)}" data-name="${esc(x.name)}">Set password</button> <button class="btn sm" data-act="userEmail" data-email="${esc(x.email)}" data-name="${esc(x.name)}">Change e-mail</button>${R.canAccess && R.hotels.length > 1 ? ` <button class="btn sm blue" data-act="userHotels" data-u="${esc(JSON.stringify({ email: x.email, name: x.name, role: x.role, title: x.title || '', disabled: !!x.disabled, access: x.access || [] }))}">Other hotels</button>` : ''}` : ''}</td><td>${x.hasRecovery ? 'Yes' : 'No'}</td><td>${x.lastLogin ? stamp(x.lastLogin) : ''}</td></tr>`).join('')}</table></div>${R.mailOn ? '' : '<p class="hint">E-mail sending is not set up yet, so copy each new login\'s link and send it yourself.</p>'}`; } catch (e) { box.textContent = e.message; } }, 0);
  return `<p class="backl"><a href="#" data-act="setupHome">‹ Setup</a></p><h1>${SETUP_NAMES[view.setup]}</h1>${typeof scSetupBtn === 'function' ? scSetupBtn(view.setup) : ''}<div id="sdForm" data-page="${view.setup}">${body}</div>`;
}
function sdErr(msg) { const el = $('#setupErr'); if (el) el.textContent = msg || ''; }
const needMoney = (v, label, blankOk) => { const s = String(v == null ? '' : v).trim(); if (!s) { if (blankOk) return 0; throw new Error('Type ' + label + '.'); } const n = toCents(s); if (!Number.isFinite(n) || n < 0) throw new Error('Check ' + label + '. It must be an amount like 80.00.'); return n; };
function sdCoded(rows, max, what, build) {   // drop empty rows, make a code from the name when it is empty, refuse the same code twice
  const used = new Set(rows.map(r => String(r.code || '').trim().toUpperCase()).filter(Boolean)), seen = new Set(), out = [];
  for (const r of rows) {
    const name = String(r.name || '').trim(); let code = String(r.code || '').trim().toUpperCase(); if (!code && !name && !Object.entries(r).some(([k, v]) => !['code', 'name', 'type', 'tax', 'charge'].includes(k) && String(v || '').trim())) continue;
    if (!code) { if (!name) throw new Error('Give each ' + what + ' a name or a code.'); code = makeCode(name, used, max); used.add(code); }
    if (seen.has(code)) throw new Error('Two ' + what + 's have the same code (' + code + '). Change one.'); seen.add(code); out.push(build(code, name || code, r));
  }
  return out;
}
async function setupSave(done) {   // gives back '' when saved, or the words that say why not
  let why = ''; const c = {}, v = id => $('#' + id).value;
  await run(async () => { try {
    sdErr(''); sdRead(); const rows = SD && SD.page === view.setup ? SD.rows : [];
    if (view.setup === 'property') { for (const k of ['name', 'gm', 'phone', 'resPhone', 'fax', 'taxId', 'address', 'city', 'state', 'zip', 'checkinTime', 'checkoutTime']) c[k] = v('s_' + k); c.requireShift = $('#s_requireShift').checked; }
    if (view.setup === 'policies') { const h = v('s_cancelHours').trim() === '' ? 24 : Math.round(Number(v('s_cancelHours'))); if (!Number.isFinite(h) || h < 0 || h > 720) throw new Error('Guests can cancel free up to a number of hours from 0 to 720.'); const txt = v('s_cancelText').trim();
      c.regText = v('s_regText'); c.policies = { cancelHours: h, cancelText: txt === defaultCancel(h) ? '' : txt, deposit: needMoney(v('s_deposit'), 'the deposit', true), hold: needMoney(v('s_hold'), 'the card hold', true), pets: v('s_pets'), petFee: needMoney(v('s_petFee'), 'the pet fee', true), smokingFee: needMoney(v('s_smokingFee'), 'the smoking fee', true), other: v('s_other') }; }
    if (view.setup === 'types') { c.typeCodes = {}; c.types = sdCoded(rows, 8, 'room type', (code, name, r) => (r.was && r.was !== code && (c.typeCodes[r.was] = code), { code, name, rate: needMoney(r.rate, 'a price per night for ' + name), weekly: needMoney(r.weekly, 'the weekly price for ' + name, true), mid: needMoney(r.mid, 'the short-stay price for ' + name, true) })); if (!c.types.length) throw new Error('Keep at least one room type.'); const wn = Math.round(Number(v('s_weeklyNights'))); if (!(wn >= 2 && wn <= 365)) throw new Error('The weekly price starts at a stay of 2 to 365 nights.'); c.weeklyNights = wn; c.weeklyAutoOn = $('#s_weeklyAuto').checked; delete c.weeklyAuto;
      const mnTxt = v('s_midNights').trim(), mn = mnTxt === '' ? 0 : Number(mnTxt); if (!Number.isInteger(mn) || !(mn === 0 || (mn >= 2 && mn <= 364))) throw new Error('The short-stay price starts at a stay of 2 to 364 nights. Type 0 to not use it.');
      if (mn > 0 && c.types.some(t => t.weekly > 0) && mn >= wn) throw new Error('The short-stay price must start at fewer nights than the weekly price (' + wn + ' nights). Change one of the two.');
      const cpTxt = v('s_cardPct').trim(), cp = cpTxt === '' ? 0 : Number(cpTxt); if (!Number.isFinite(cp) || cp < 0 || cp > 10 || Math.round(cp * 100) / 100 !== cp) throw new Error('The card price adds 0 to 10 percent, with at most two decimals (for example 4 or 3.5). Type 0 to not use it.');
      const pfTxt = v('s_payFeePct').trim(), pf = pfTxt === '' ? 0 : Number(pfTxt); if (!Number.isFinite(pf) || pf < 0 || pf > 10 || Math.round(pf * 100) / 100 !== pf) throw new Error('The card fee on payments is 0 to 10 percent, with at most two decimals (for example 3). Type 0 to not use it.');
      c.midNights = mn; c.cardPct = cp; c.payFeePct = pf; }
    if (view.setup === 'rooms') { const seen = new Set(); for (const r of rows) if (r.was && !String(r.no).trim()) throw new Error('Room ' + r.was + ' has no number now. Type one, or click Remove on that line.'); c.rooms = rows.filter(r => String(r.no).trim()).map(r => { const no = String(r.no).trim(); if (seen.has(no)) throw new Error('Room ' + no + ' is in the list twice.'); seen.add(no); return { no, ...(r.was && r.was !== no ? { was: r.was } : {}), type: r.type, floor: String(r.floor || '').trim() || rmFloor(no), nosmoke: !!r.nosmoke, accessible: !!r.accessible, rentLast: !!r.rentLast, sched: r.sched }; }); }
    if (view.setup === 'taxes') c.taxes = sdCoded(rows, 6, 'tax', (code, name, r) => { const p = parseFloat(String(r.pct).replace(/[^0-9.]/g, '')); if (String(r.pct).trim() && !Number.isFinite(p)) throw new Error('Check the percent for ' + name + '.'); if (p > 50) throw new Error('The percent for ' + name + ' cannot be more than 50.'); return { code, name, pct: p || 0 }; });
    if (view.setup === 'codes') { c.codes = sdCoded(rows, 8, 'posting code', (code, name, r) => ({ code, name, type: r.type || 'MISC', tax: r.tax || [] })); if (!c.codes.some(k => k.code === 'RM')) throw new Error('Keep the RM (Room Charge) code. The night audit needs it.'); }
    if (view.setup === 'rates') c.rateRules = rows.filter(r => Object.values(r).some(x => Array.isArray(x) ? false : String(x).trim() && x !== '*')).map(r => { const nm = String(r.name).trim() || 'Rate'; if (!r.from || !r.to) throw new Error('Pick the From and Through dates for "' + nm + '".'); if (r.to < r.from) throw new Error('"' + nm + '" ends before it starts. Check the dates.'); return { name: nm, from: r.from, to: r.to, days: r.days || [], type: r.type || '*', rate: needMoney(r.rate, 'a rate for "' + nm + '"') }; });
    if (view.setup === 'packages') c.packages = sdCoded(rows, 8, 'package', (code, name, r) => ({ code, name, price: needMoney(r.price, '', true), charge: r.charge || 'MS' }));
    if (view.setup === 'woreasons') { const seen = new Set(); c.woReasons = rows.map(r => ({ name: String(r.name).trim(), active: !!r.active })).filter(r => r.name).map(r => { if (seen.has(r.name.toLowerCase())) throw new Error('"' + r.name + '" is in the list twice.'); seen.add(r.name.toLowerCase()); return r; }); }
    if (view.setup === 'hks') c.housekeepers = rows.map(r => String(r.name).trim()).filter(Boolean);
    if (view.setup === 'rewards') c.rewards = { enabled: $('#s_rw_enabled').checked, name: $('#s_rw_name').value, earn: $('#s_rw_earn').value, perNight: $('#s_rw_perNight').value, perDollar: $('#s_rw_perDollar').value, pointValue: $('#s_rw_pointValue').value, minRedeem: $('#s_rw_minRedeem').value,
      tiers: $('#s_rw_tiers').value.split('\n').filter(l => l.trim()).map(l => { const p = l.split(','); return { name: (p[0] || '').trim(), min: (p[1] || '').trim(), amenity: (p[2] || '').trim(), message: p.slice(3).join(',').trim() }; }) };
    await op('configSave', { config: c }); SD = null; await refresh(); toast(typeof done === 'string' ? done : 'Saved.');
  } catch (e) { why = e.message || 'Not saved.'; if (e.status === 401 || (e.status === 403 && /turned off/.test(e.message))) throw e; sdErr(e.message); } });
  return why;
}
/* ---------- Setup tables: add / remove a row, and the Add Room windows ---------- */
function sdAdd() { sdRead(); if (!SD || !sdBlank(SD.page)) return; SD.rows.push({ ...sdBlank(SD.page), tax: [], days: [] }); const keep = $('#codeQ'); render(); const f = $('#sdForm'); const last = f && [...f.querySelectorAll('tr[data-i]')].pop(); if (last) { const i = last.querySelector('input:not([type=checkbox])'); if (i) i.focus(); last.scrollIntoView({ block: 'nearest' }); } }
function sdCopy(i) {   // duplicate a line (room type, rate, tax...) right under it, with an empty code so it gets its own
  sdRead(); const r = SD && SD.rows[i]; if (!r) return; const c = JSON.parse(JSON.stringify(r)); if ('code' in c) c.code = ''; if (SD.page === 'rooms') c.no = ''; delete c.id; delete c.was;
  SD.rows.splice(i + 1, 0, c); const f = $('#sdForm'); if (f) f.dataset.page = ''; render();
  const row = $('#sdForm') && $('#sdForm').querySelector('tr[data-i="' + (i + 1) + '"]'), inp = row && row.querySelector('input'); if (inp) inp.focus();
}
function sdDel(i) {
  sdRead(); const r = SD.rows[i]; if (!r) return;
  if (SD.page === 'types') { const n = S.config.rooms.filter(x => x.type === (r.was || String(r.code).trim().toUpperCase())).length; if (n) return sdErr('Room type ' + r.code + ' still has ' + n + (n === 1 ? ' room' : ' rooms') + '. Change those rooms to another type (or remove them) in Rooms first: Change Many Rooms does it in one go.'); }
  if (SD.page === 'codes' && r.code === 'RM') return sdErr('Keep the RM (Room Charge) code. The night audit needs it.');
  SD.rows.splice(i, 1); const f = $('#sdForm'); if (f) f.dataset.page = '';   // the old table must not be read back into the shorter list
  render(); sdErr('');
}
const floorOpts = sel => '<option value="">Same as first digit of the room number</option>' + Array.from({ length: 20 }, (_, i) => `<option value="${i + 1}" ${String(sel) === String(i + 1) ? 'selected' : ''}>${i + 1}</option>`).join('');
const typeOpts = () => S.config.types.map(t => `<option value="${esc(t.code)}">${esc(t.code)} - ${esc(t.name)}</option>`).join('');
const schedOpts = () => (S.config.cleanSchedules || []).map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
const rmFlags = () => `<label class="chk"><input type="checkbox" id="rm_nosmoke">No Smoking</label><label class="chk"><input type="checkbox" id="rm_accessible">Accessible</label><label class="chk"><input type="checkbox" id="rm_rentLast">Rent Last</label>`;
function rmAddOpen() { sdRead(); $('#modal').innerHTML = `<div class="mback" id="rmwin"><div class="mbox sm"><div class="mtitle thin">Add Room</div><div class="grid"><label class="c12">Room number<input id="rm_no" maxlength="8"></label><label class="c12">Room type<select id="rm_type">${typeOpts()}</select></label><label class="c12">Floor<select id="rm_floor">${floorOpts('')}</select></label><label class="c12">Cleaning Schedule<select id="rm_sched">${schedOpts()}</select></label><div class="c12 rmflags">${rmFlags()}</div></div><div class="err" id="rm_err"></div><div class="mfoot"><button class="btn" data-act="closeModal">Cancel</button><button class="btn green" data-act="rmAddGo">Add</button></div></div></div>`; $('#rm_no').focus(); }
function rmManyOpen() { sdRead(); $('#modal').innerHTML = `<div class="mback" id="rmwin"><div class="mbox sm"><div class="mtitle thin">Add Many Rooms</div><div class="grid"><label class="c6">From number<input id="rm_from" autocapitalize="characters" autocomplete="off" maxlength="8" placeholder="101"></label><label class="c6">To number<input id="rm_to" autocapitalize="characters" autocomplete="off" maxlength="8" placeholder="120"></label><label class="c12">Room type<select id="rm_type">${typeOpts()}</select></label><label class="c12">Floor<select id="rm_floor">${floorOpts('')}</select></label><label class="c12">Cleaning Schedule<select id="rm_sched">${schedOpts()}</select></label><div class="c12 rmflags">${rmFlags()}</div></div><p class="hint" id="rm_prev" style="margin:8px 0 0"></p><div class="err" id="rm_err"></div><div class="mfoot"><button class="btn" data-act="closeModal">Cancel</button><button class="btn green" data-act="rmManyGo">Add Rooms</button></div></div></div>`; $('#rm_from').focus(); rmPreview(); }
const rmSplit = s => { const m = /^([A-Za-z]{0,4})-?(\d{1,6})([A-Za-z]{0,2})$/.exec(s); return m && { pre: s.slice(0, s.search(/\d/)).toUpperCase(), d: m[2], n: +m[2], end: m[3].toUpperCase() }; };   // A1 -> A + 1
const rmFloor = no => (/[1-9]/.exec(String(no)) || ['1'])[0];   // the first digit of the number; letters are passed over
function rmManyList() {   // the room numbers from..to that are not in the table yet
  const a = $('#rm_from').value.trim(), b = $('#rm_to').value.trim(); const x = rmSplit(a), y = rmSplit(b); if (!x || !y) return { bad: 'Type the first and last room number, like 101 and 120, or A1 and A20.' };
  if (x.pre !== y.pre || x.end !== y.end) return { bad: 'Both numbers need the same letter, like A1 to A20. Add the other letters as a second group.' };
  const from = x.n, to = y.n, pad = a.includes('0') && /^0/.test(x.d) ? x.d.length : 0, name = n => x.pre + String(n).padStart(pad, '0') + x.end; if (to < from) return { bad: 'The last number must not be below the first.' }; if (to - from >= 300) return { bad: 'At most 300 rooms at once.' };
  const have = new Set(SD.rows.map(r => String(r.no))), add = [], skip = []; for (let n = from; n <= to; n++) (have.has(name(n)) ? skip : add).push(name(n)); return { add, skip };
}
function rmPreview() { const p = $('#rm_prev'); if (!p) return; const L = rmManyList(); p.textContent = L.bad ? '' : L.add.length + (L.add.length === 1 ? ' room' : ' rooms') + ' will be added' + (L.skip.length ? '; ' + L.skip.length + ' already exist and will be skipped.' : '.'); }
const rmNew = (no, floor) => ({ no, type: $('#rm_type').value, floor: floor || rmFloor(no), nosmoke: $('#rm_nosmoke').checked, accessible: $('#rm_accessible').checked, rentLast: $('#rm_rentLast').checked, sched: $('#rm_sched').value });
function rmAddGo() {
  const no = $('#rm_no').value.trim(), er = m => { $('#rm_err').textContent = m; };
  if (!no) return er('Type the room number.'); if (SD.rows.some(r => String(r.no) === no)) return er('Room ' + no + ' is already in the list.');
  return rmKeep(SD.rows.concat([rmNew(no, $('#rm_floor').value)]), 'Room ' + no + ' added and saved.');
}
function rmManyGo() {
  const L = rmManyList(); if (L.bad) return ($('#rm_err').textContent = L.bad); if (!L.add.length) return ($('#rm_err').textContent = 'All of those rooms already exist.');
  return rmKeep(SD.rows.concat(L.add.map(no => rmNew(no, $('#rm_floor').value))), L.add.length + (L.add.length === 1 ? ' room' : ' rooms') + ' added and saved.');
}
/* The room windows save right away, together with anything typed in the table. Refused = the window stays open and says why; the table is as it was. */
async function rmKeep(rows, done) {
  const old = SD.rows; SD.rows = rows.sort(roomSort); const f = $('#sdForm'); if (f) f.dataset.page = '';
  const why = await setupSave(done); if (!why) { $('#modal').innerHTML = ''; return; }
  if (SD) SD.rows = old; if (f) f.dataset.page = 'rooms'; sdErr(''); const er = $('#rm_err'); if (er) er.textContent = why;
}
/* ---------- Change Many Rooms: a new type, no smoking, or remove, for every room from one number to another ---------- */
function rmChgOpen() {
  sdRead(); const L = SD.rows.slice().sort(roomSort), o = sel => L.map((r, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(r.no)}</option>`).join('');
  $('#modal').innerHTML = `<div class="mback" id="rmwin"><div class="mbox sm"><div class="mtitle thin">Change Many Rooms</div><div class="grid"><label class="c6">From room<select id="rc_from">${o(0)}</select></label><label class="c6">To room<select id="rc_to">${o(L.length - 1)}</select></label>
    <label class="c12">What to change<select id="rc_do"><option value="type">Change the room type</option><option value="ns1">Make them No Smoking</option><option value="ns0">Make them smoking rooms</option><option value="del">Remove these rooms</option></select></label><label class="c12" id="rc_typeBox">New room type<select id="rc_type">${typeOpts()}</select></label></div>
    <p class="hint" id="rc_prev" style="margin:8px 0 0"></p><div class="err" id="rm_err" role="alert"></div><div class="mfoot"><button class="btn" data-act="closeModal">Cancel</button><button class="btn green" id="rc_go" data-act="rmChgGo">Change</button></div></div></div>`; rmChgPreview();
}
function rmChgList() { const L = SD.rows.slice().sort(roomSort), a = +$('#rc_from').value, b = +$('#rc_to').value; return L.slice(Math.min(a, b), Math.max(a, b) + 1); }
function rmChgPreview() {
  if (!$('#rc_prev')) return; const L = rmChgList(), what = $('#rc_do').value, n = L.length + (L.length === 1 ? ' room' : ' rooms'), del = what === 'del', g = $('#rc_go');
  $('#rc_typeBox').hidden = what !== 'type'; $('#rm_err').textContent = ''; g.className = 'btn ' + (del ? 'red' : 'green'); g.textContent = del ? 'Remove ' + n : 'Change ' + n;
  $('#rc_prev').textContent = (L.length > 1 ? L[0].no + ' to ' + L[L.length - 1].no : 'Room ' + L[0].no) + (del ? ' will be removed. A room with a guest or a reservation cannot be removed.' : ' will be changed.') + ' This is saved right away.';
}
function rmChgGo() {
  const hit = new Set(rmChgList()), what = $('#rc_do').value, t = $('#rc_type').value, n = hit.size + (hit.size === 1 ? ' room' : ' rooms');
  if (what === 'del') return rmKeep(SD.rows.filter(r => !hit.has(r)), n + ' removed.');
  return rmKeep(SD.rows.map(r => !hit.has(r) ? r : { ...r, ...(what === 'type' ? { type: t } : { nosmoke: what === 'ns1' }) }), n + ' changed and saved.');
}
/* ---------- Import rooms from a list (Setup > Rooms) ---------- */
function rimParse(text) {   // -> { types:[{code,name}], rooms:[{no,type,floor,nosmoke,accessible,rentLast}], problems:[] }
  const out = { types: [], rooms: [], problems: [] }, tl = new Map(), seen = new Set(), known = new Set(S.config.types.map(t => t.code));
  const lines = String(text || '').split(/\r?\n/).map((l, i) => ({ l: l.trim(), n: i + 1 })).filter(x => x.l && x.l[0] !== '#');
  for (const { l, n } of lines) { const m = /^type\s+([A-Za-z0-9]{1,8})\s*[=:]\s*(.*)$/i.exec(l); if (!m) continue; const code = m[1].toUpperCase(), parts = m[2].split('|').map(x => x.trim()), name = parts[0].slice(0, 60), pr = {};
    for (const [k, i, lab] of [['rate', 1, 'normal price'], ['weekly', 2, 'weekly price']]) if (parts[i]) { const c = toCents(parts[i].replace(/^\$/, '')); if (!Number.isFinite(c) || c < 0) out.problems.push('Line ' + n + ': the ' + lab + ' for ' + code + ' ("' + parts[i].slice(0, 12) + '") is not an amount like 60 or 35.71.'); else pr[k] = c; }
    if (parts.length > 3) out.problems.push('Line ' + n + ': type ' + code + ' has too many | parts. Use TYPE ' + code + ' = Name | normal price | weekly price.');
    if (!name) { out.problems.push('Line ' + n + ': type ' + code + ' has no name after the = sign.'); continue; } if (tl.has(code)) out.problems.push('Line ' + n + ': type ' + code + ' is defined twice.'); tl.set(code, { name, ...pr }); known.add(code); }
  out.types = [...tl].map(([code, o]) => ({ code, ...o }));
  for (const { l, n } of lines) {
    if (/^type\s+[A-Za-z0-9]{1,8}\s*[=:]/i.test(l)) continue;
    const t = l.replace(/^(room|rm)\s*#?\s*(?=[A-Za-z]{0,4}\d)|^#\s*(?=\d)/i, '').split(/[\s,\-–—]+/).filter(Boolean), no = t[0];
    if (!/^(\d{1,6}|(?=.*\d)[A-Za-z0-9]{1,8})$/.test(no || '')) { out.problems.push('Line ' + n + ': "' + (no || l).slice(0, 20) + '" is not a room number. It looks like 101, A1 or 12B.'); continue; }
    const room = /^\d+$/.test(no) ? String(+no) : no.toUpperCase(); if (t.length < 2) { out.problems.push('Line ' + n + ': room ' + room + ' has no room type.'); continue; }
    const code = t[1].toUpperCase(); let bad = false, smoking = false, ns = false, acc = false, rl = false;
    if (!known.has(code)) { out.problems.push('Line ' + n + ': room ' + room + ' uses type ' + code + ', which is not a room type here. Add a line like TYPE ' + code + ' = Name.'); bad = true; }
    for (const f of t.slice(2).map(x => x.toLowerCase())) { if (f === 'smoking') smoking = true; else if (f === 'nosmoking' || f === 'ns') ns = true; else if (f === 'accessible' || f === 'ada') acc = true; else if (f === 'rentlast') rl = true; else { out.problems.push('Line ' + n + ': room ' + room + ' has an unknown word "' + f + '".'); bad = true; } }
    if (seen.has(room)) { out.problems.push('Line ' + n + ': room ' + room + ' is in the list twice.'); bad = true; } seen.add(room); if (bad) continue;
    out.rooms.push({ no: room, type: code, floor: /^\d+$/.test(room) ? String(Math.max(1, Math.floor(+room / 100))) : rmFloor(room), nosmoke: smoking ? false : true, accessible: acc, rentLast: rl });
  }
  return out;
}
function rimPlan() {
  const P = rimParse($('#im_text').value), rm = $('#im_rm').checked, have = new Map(SD.rows.map(r => [String(r.no), r])), oldT = new Map(S.config.types.map(t => [t.code, t]));
  let nw = 0, ch = 0, same = 0; const per = new Map();
  for (const r of P.rooms) { const o = have.get(r.no); if (!o) nw++; else if (o.type === r.type && String(o.floor) === r.floor && !!o.nosmoke === r.nosmoke && !!o.accessible === r.accessible && !!o.rentLast === r.rentLast) same++; else ch++; per.set(r.type, (per.get(r.type) || 0) + 1); }
  const typeNew = P.types.filter(t => !oldT.has(t.code)).length, listed = new Set(P.rooms.map(r => r.no)), removed = rm ? SD.rows.filter(r => !listed.has(String(r.no))).length : 0;
  return { P, rm, nw, ch, same, per, typeNew, removed };
}
function rimOpen() {
  sdRead(); $('#modal').innerHTML = `<div class="mback" id="rmwin"><div class="mbox"><div class="mtitle thin">Import rooms from a list</div>
    <p class="hint" style="margin:0 0 8px">Paste your room list, one per line. Describe a room type with <b>TYPE NK = King</b>, or with its prices: <b>TYPE NK = King | 60 | 35.71</b> (name, normal price a night, weekly price a night; the prices are optional, and <b>TYPE NK = King | | 35.71</b> sets only the weekly price). Then list rooms as <b>room number, type code, extras</b>, such as <b>102 NDD</b>, <b>102 - NDD</b>, <b>175 NHK accessible</b> or <b>173 Q smoking</b>. Extras: <b>smoking</b> (rooms are No Smoking unless you say so), <b>accessible</b> (or ada), <b>rentlast</b>. Blank lines and lines starting with # are ignored. New room types start at price 0.00 unless you give a price; you can also set prices in Room Types and Rates. The floor is taken from the room number.</p>
    <textarea id="im_text" rows="9" spellcheck="false" style="width:100%;font-family:ui-monospace,Consolas,monospace" placeholder="TYPE NK = King | 60 | 35.71&#10;TYPE Q = Two Queens&#10;102 NK&#10;173 Q smoking"></textarea>
    <label class="chk" style="margin:8px 0"><input type="checkbox" id="im_rm">Remove rooms that are not in this list</label>
    <div id="im_prev" aria-live="polite"></div><div class="err" id="im_err" role="alert"></div>
    <p class="hint" style="margin:6px 0 0"><b>Import saves right away.</b></p>
    <div class="mfoot"><button class="btn" data-act="closeModal">Cancel</button><button class="btn green" id="im_go" data-act="rmImportGo" disabled>Import</button></div></div></div>`; $('#im_text').focus(); rimPreview();
}
function rimPreview() {
  const box = $('#im_prev'); if (!box) return; const x = rimPlan(), P = x.P, n = (k, w) => k + ' ' + w + (k === 1 ? '' : 's');
  const sum = P.types.length || P.rooms.length ? `${n(P.types.length, 'room type')} (${x.typeNew} new), ${n(P.rooms.length, 'room')} (${x.nw} new, ${x.ch} changed, ${x.same} unchanged)${x.rm ? '; ' + n(x.removed, 'room') + ' will be removed' : ''}` : 'Nothing to import yet.';
  const rows = [...x.per].sort((a, b) => a[0].localeCompare(b[0])).map(([c, k]) => { const t = P.types.find(t => t.code === c) || S.config.types.find(t => t.code === c) || {}; return `<tr><td><b>${esc(c)}</b></td><td>${esc(t.name || '')}</td><td class="num">${k}</td></tr>`; }).join('');
  box.innerHTML = `<p style="margin:8px 0;font-weight:600" id="im_sum">${esc(sum)}</p>${rows ? `<div class="wrap"><table class="sdt" id="im_tbl"><tr><th>Type</th><th>Name</th><th>Rooms</th></tr>${rows}</table></div>` : ''}${P.problems.length ? `<ul id="im_probs" style="color:#d70015;margin:8px 0 0;padding-left:20px">${P.problems.slice(0, 12).map(p => `<li>${esc(p)}</li>`).join('')}${P.problems.length > 12 ? `<li>…and ${P.problems.length - 12} more.</li>` : ''}</ul>` : ''}`;
  $('#im_go').disabled = !!P.problems.length || !(P.types.length || P.rooms.length); $('#im_err').textContent = '';
}
function rimGo() {
  const x = rimPlan(), P = x.P; if (P.problems.length || !(P.types.length || P.rooms.length)) return;
  const types = S.config.types.map(t => ({ code: t.code, name: t.name, rate: t.rate, weekly: t.weekly || 0 })); for (const t of P.types) { const o = types.find(y => y.code === t.code); if (o) { o.name = t.name; if (t.rate != null) o.rate = t.rate; if (t.weekly != null) o.weekly = t.weekly; } else types.push({ code: t.code, name: t.name, rate: t.rate || 0, weekly: t.weekly || 0 }); }
  const sched0 = ((S.config.cleanSchedules || [])[0] || {}).id, byNo = new Map(SD.rows.map(r => [String(r.no), r])), listed = new Set(P.rooms.map(r => r.no));
  let rooms = SD.rows.filter(r => x.rm ? listed.has(String(r.no)) : true).map(r => ({ ...r }));
  for (const r of P.rooms) { const o = byNo.get(r.no), cur = o && rooms.find(y => String(y.no) === r.no); if (cur) Object.assign(cur, { type: r.type, floor: r.floor, nosmoke: r.nosmoke, accessible: r.accessible, rentLast: r.rentLast }); else rooms.push({ ...r, sched: sched0 }); }
  rooms.sort(roomSort);
  return run(async () => { try { await op('configSave', { config: { types, rooms } }); } catch (e) { if (e.status === 401 || (e.status === 403 && /turned off/.test(e.message))) throw e; $('#im_err').textContent = e.message; return; }
    SD = null; $('#modal').innerHTML = ''; await refresh(); toast('Imported ' + P.rooms.length + ' rooms.'); });
}
/* ---------- Room Blocking: several rooms at once, and the list of what is out of order now ---------- */
let BK = null;   // what is typed in the window: from room, to room, floor filter, dates, reason
const roomIdx = no => S.config.rooms.findIndex(r => r.no === no);
function blockRooms() {   // every room from "From room" to "To room" in the hotel's room order (only one floor when a floor is picked)
  const i = roomIdx(BK.from), j = roomIdx(BK.to); if (i < 0 || j < 0) return [];
  return S.config.rooms.slice(Math.min(i, j), Math.max(i, j) + 1).filter(r => !BK.floor || r.floor === BK.floor).map(r => r.no);
}
function blockRead() { if (!$('#b_from') || !BK) return; for (const [k, id] of [['from', 'b_from'], ['to', 'b_to'], ['floor', 'b_floor'], ['start', 'b_start'], ['end', 'b_end'], ['reason', 'b_reason']]) BK[k] = $('#' + id).value; }
const blockNote = () => { const l = blockRooms(); return l.length ? l.length + (l.length === 1 ? ' room' : ' rooms') + ': ' + (l.length > 8 ? l.slice(0, 4).join(', ') + ' … ' + l.slice(-2).join(', ') : l.join(', ')) : 'No rooms picked.'; };
function blockNew() { const f = S.config.rooms[0]; BK = { from: f ? f.no : '', to: f ? f.no : '', floor: '', start: B(), end: B(), reason: '' }; blockDraw(); }
function blockSync() { blockRead(); const n = $('#bkNote'); if (n) n.textContent = blockNote(); }
function blockDraw() {
  const rs = S.config.rooms, floors = [...new Set(rs.map(r => r.floor))].sort(), rsel = (id, v) => `<select id="${id}">${rs.map(r => `<option ${r.no === v ? 'selected' : ''}>${esc(r.no)}</option>`).join('')}</select>`;
  const bl = S.blocks.slice().sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || String(a.reason).localeCompare(String(b.reason)) || String(a.room).localeCompare(String(b.room), 'en', { numeric: true }));
  // the list below is in room-number order (Erin, Dec 10: with many blocks it was hard to find a room); the "Put ALL back" sets stay by date
  const byRoom = bl.slice().sort((a, b) => String(a.room).localeCompare(String(b.room), 'en', { numeric: true }) || a.start.localeCompare(b.start));
  const sets = {}; for (const b of bl) (sets[b.reason + '|' + b.start + '|' + b.end] = sets[b.reason + '|' + b.start + '|' + b.end] || []).push(b);
  const many = Object.values(sets).filter(l => l.length > 1);
  $('#modal').innerHTML = `<div class="mback" id="bkwin"><div class="mbox"><div class="mtitle thin">Room Blocking</div>
  <div class="grid"><label class="c3">From room${rsel('b_from', BK.from)}</label><label class="c3">To room${rsel('b_to', BK.to)}</label>
    <label class="c3">Only floor<select id="b_floor"><option value="">All floors</option>${floors.map(f => `<option value="${esc(f)}" ${BK.floor === f ? 'selected' : ''}>Floor ${esc(f)}</option>`).join('')}</select></label>
    <label class="c3" style="justify-content:flex-end"><button type="button" class="btn sm" data-act="bkFloor">Select all on this floor</button></label>
    <label class="c3">From<input type="date" id="b_start" value="${esc(BK.start)}"></label><label class="c3">Through<input type="date" id="b_end" value="${esc(BK.end)}"></label><label class="c6">Reason<input id="b_reason" maxlength="120" value="${esc(BK.reason)}" placeholder="AC repair, plumbing…"></label></div>
  <p class="hint" id="bkNote" style="margin:8px 0 0">${esc(blockNote())}</p><div class="err" id="b_err"></div>
  <div class="mfoot" style="margin-top:6px"><button class="btn" data-act="closeModal">Close</button><button class="btn red" data-act="blockSave">Take out of order</button></div>
  <div class="sec">Out of order now (${bl.length})</div>
  ${many.length ? `<details class="bkalls"><summary>Put several rooms back at once (${many.length} ${many.length === 1 ? 'set' : 'sets'})</summary><div class="bkall">${many.map(l => `<a href="#" data-act="blockRemoveAll" data-ids="${l.map(b => b.id).join(',')}">Put ALL back in order: ${esc(l[0].reason || 'no reason')}, ${dshort(l[0].start)} to ${dshort(l[0].end)} (${l.length} rooms: ${l.map(b => esc(b.room)).sort((x, y) => x.localeCompare(y, 'en', { numeric: true })).join(', ')})</a>`).join('')}</div></details>` : ''}
  <div class="wrap" style="max-height:34vh"><table><tr><th>Room ▲</th><th>From</th><th>Through</th><th>Reason</th><th></th></tr>${byRoom.map(b => `<tr><td><b>${esc(b.room)}</b></td><td>${dshort(b.start)}</td><td>${dshort(b.end)}</td><td>${esc(b.reason)}</td><td class="num"><button class="btn sm" data-act="blockRemove" data-id="${b.id}">Put back in order</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No rooms are out of order.</td></tr>'}</table></div></div></div>`;
}
async function blockSave() {
  blockRead(); const rooms = blockRooms(); try { if (!rooms.length) throw new Error('Pick the rooms first.'); await op('blockAddMany', { rooms, start: BK.start, end: BK.end, reason: BK.reason }); BK.reason = ''; await refresh(); blockDraw(); toast(rooms.length + (rooms.length === 1 ? ' room is' : ' rooms are') + ' out of order.'); } catch (e) { const el = $('#b_err'); if (el) el.textContent = e.message; else toast(e.message, true); }
}
async function blockBack(ids) { blockRead(); await run(async () => { for (const id of ids) await op('blockRemove', { id: +id }); await refresh(); if ($('#bkwin')) blockDraw(); toast(ids.length > 1 ? ids.length + ' rooms put back in order.' : 'Room put back in order.'); }); }

/* ---------- Recurring charges (a reservation's own list, and the same small list inside the group window) ---------- */
let RC = null;   // { src: 'ed' (reservation page) | 'fo' (folio) }
const rcRes = () => RC.src === 'fo' ? FO.res : ED.r;
const rcName = code => (S.config.codes.find(k => k.code === code) || {}).name || code;
const rcSet = (r, list) => { r.recur = list; const s0 = S.res.find(x => x.id === r.id); if (s0) s0.recur = list; };
const rcAddRow = (pre, act) => `<tr class="addrow"><td><select id="${pre}_code" aria-label="Charge">${S.config.codes.filter(k => ['ROOM', 'MISC'].includes(k.type)).map(k => `<option value="${esc(k.code)}">${esc(k.name)}</option>`).join('')}</select></td><td><input id="${pre}_amt" inputmode="decimal" placeholder="0.00" aria-label="Amount"></td><td><input type="date" id="${pre}_from" aria-label="From"></td><td><input type="date" id="${pre}_to" aria-label="To"></td><td><input id="${pre}_note" maxlength="100" placeholder="Comment" aria-label="Comment"></td><td><button type="button" class="btn sm blue" data-act="${act}">Add</button></td></tr>`;
const rcTable = (list, o) => `<div class="wrap rctab"><table><tr><th>Charge</th><th class="num">Amount</th><th>From</th><th>To</th><th>Comment</th><th>${o.del ? 'Remove' : ''}</th></tr>${list.map((x, i) => `<tr><td>${esc(rcName(x.code))} <span class="hint">${esc(x.code)}</span></td><td class="num">${money(x.amount)}</td><td>${dshort(x.from)}</td><td>${dshort(x.to)}</td><td>${esc(x.comment)}</td><td>${o.del ? `<button type="button" class="btn sm" data-act="${o.del}" data-i="${i}">Remove</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="6" class="empty">${o.empty}</td></tr>`}${o.add || ''}</table></div>`;
function rcDraw() {
  const r = rcRes(), live = ['reserved', 'inhouse'].includes(r.status), g = r.groupId && S.groups.find(x => x.id === +r.groupId), old = $('#rcwin'); if (old) old.remove();
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="rcwin"><div class="mbox wide"><div class="mtitle thin">Recurring Charges</div><p class="hint" style="text-align:center">${esc(gname(r))}. The night audit posts these every night the guest is in house, with the code's taxes. Leave From and To empty for the whole stay.</p>
    ${rcTable(r.recur || [], { del: 'rcDel', empty: 'No recurring charges.', add: live && (r.recur || []).length < 10 ? rcAddRow('rc', 'rcAdd') : '' })}<p class="hint" style="margin:4px 0 0">The night audit posts these each night with sales tax and the room (innkeeper's) taxes added.</p>
    ${g && (g.recur || []).length ? `<h3>From the group ${esc(g.name)}</h3>${rcTable(g.recur, { empty: '' })}` : ''}
    <div class="err" id="rc_err"></div><div class="mfoot"><button class="btn" data-act="rcClose">Close</button></div></div></div>`);
}
async function rcAdd() {
  const r = rcRes(); try { const amount = toCents($('#rc_amt').value); if (!(amount > 0)) throw new Error('Type an amount above zero.'); const x = await op('recurAdd', { id: r.id, code: $('#rc_code').value, amount, comment: $('#rc_note').value, from: $('#rc_from').value, to: $('#rc_to').value }); rcSet(r, x.recur); rcDraw(); toast('Recurring charge added.'); } catch (e) { const el = $('#rc_err'); if (el) el.textContent = e.message; }
}
const grRecur = () => { const l = GR.group.recur || []; return rcTable(l, { del: 'grcDel', empty: 'None.', add: l.length < 10 ? rcAddRow('gc', 'grcAdd') : '' }) + '<p class="hint" style="margin:4px 0 0">Add and Remove here change the list; Save keeps it. Empty From / To means the group\'s dates.</p>'; };
function cutoffFields() {   // the group's cut-off: a fixed date, or a rolling number of days before each night
  if ($('#g_cm_roll').checked) { const d = $('#g_cutoffDays').value.trim(); if (d === '') throw new Error('Type how many days before each night the unsold rooms are released.'); return { cutoff: '', cutoffDays: +d }; }
  return { cutoff: $('#g_cutoff').value, cutoffDays: '' };
}

/* ---------- Room assignment optimizer (Tape Chart side panel) ---------- */
let OPT = null;
function optDraw() {
  const p = OPT.plan, n = p.filter(x => x.room).length;
  $('#modal').innerHTML = `<div class="mback"><div class="mbox"><div class="mtitle thin">Optimize Room Assignments</div><p class="hint" style="text-align:center">Reservations arriving ${esc(dlong(OPT.date))} that have no room yet. Ready rooms first, then Clean, then Dirty; of equals, the room used least. Nothing is saved until you click ASSIGN ROOMS.</p>
  ${p.length ? `<div class="wrap"><table><tr><th>Guest</th><th>Type</th><th>Proposed room</th></tr>${p.map(x => `<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.type)}</td><td>${x.room ? `<b>${esc(x.room)}</b> <span class="hint">${esc(x.reason)}</span>` : `<span class="noroom">${esc(x.reason)}</span>`}</td></tr>`).join('')}</table></div>` : '<div class="empty">Every reservation arriving that day already has a room.</div>'}
  <div class="mfoot"><button class="btn" data-act="closeModal">Cancel</button><button class="btn blue" data-act="optApply" ${n ? '' : 'disabled'}>ASSIGN ROOMS</button></div></div></div>`;
}

/* ---------- Quick links on Home ---------- */
let QL = null;
function qlDraw() {
  const avail = Object.keys(TILES).filter(k => !QL.includes(k) && !tileOff(k)), full = QL.length >= 14, nm = k => esc(tileName(k)) + (TILES[k][3] === 'boss' ? ' <span class="hint">(managers only)</span>' : '');
  $('#modal').innerHTML = `<div class="mback"><div class="mbox"><div class="mtitle thin">Edit Quick Links</div><p class="hint" style="text-align:center">The tiles at the top of Home, in this order. Up to 14. A tile a person's login cannot use is hidden for that person.</p>
  <div class="qlcols"><div><h3>Shown (${QL.length} of 14)</h3><ul class="qllist" id="qlShown">${QL.map((k, i) => `<li><span>${nm(k)}</span><span class="qlb"><button type="button" class="btn sm" data-act="qlUp" data-i="${i}" ${i ? '' : 'disabled'} aria-label="Move up">▲</button><button type="button" class="btn sm" data-act="qlDown" data-i="${i}" ${i < QL.length - 1 ? '' : 'disabled'} aria-label="Move down">▼</button><button type="button" class="btn sm" data-act="qlRemove" data-i="${i}">Remove</button></span></li>`).join('')}</ul></div>
  <div><h3>Available</h3><ul class="qllist" id="qlAvail">${avail.map(k => `<li><span>${nm(k)}</span><span class="qlb"><button type="button" class="btn sm blue" data-act="qlAdd" data-k="${k}" ${full ? 'disabled' : ''}>Add</button></span></li>`).join('') || '<li class="hint">Everything is shown.</li>'}</ul></div></div>
  <div class="err" id="ql_err"></div><div class="mfoot"><button class="btn" data-act="qlReset">Reset to default</button><span class="flex"></span><button class="btn" data-act="closeModal">Cancel</button><button class="btn green" data-act="qlSave">Save</button></div></div></div>`;
}

/* ---------- Guests who stayed before: banner, history window ---------- */
const digitsOf = x => String(x || '').replace(/\D/g, '');
function histQuery() {
  const r = ED.r, v = k => { const el = $('#r_' + k); return el ? el.value : (r[k] || ''); }, last = v('last').trim(), first = v('first').trim(), phone = digitsOf(v('phone')), guestId = v('guestId').trim();
  if (!(last && first) && !guestId && phone.length < 7) return '';
  const q = new URLSearchParams({ last, first, phone: phone.length >= 7 ? phone : '', guestId }); if (r.id) q.set('except', r.id); return q.toString();
}
const histBanner = () => '<div class="infoban" id="histBan" hidden></div>' + (typeof gpBanHtml === 'function' ? gpBanHtml() : '');
function histPaint() {
  if (typeof gpPaint === 'function') gpPaint();
  const b = $('#histBan'); if (!b || !ED) return; const h = ED.hist;
  if (!h || ((!h.count || !h.last) && !h.idRes)) { b.hidden = true; b.innerHTML = ''; return; }
  const pl = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  if (!h.count || !h.last) { b.hidden = false; b.innerHTML = aiHistLink(h); return; }
  b.hidden = false; b.innerHTML = `<b>Returning guest:</b> ${pl(h.count, 'stay')}, ${pl(h.nights, 'night')}. Last stay ${esc(dshort(h.last.arrive))}${h.last.room ? ', room ' + esc(h.last.room) : ''}. <a href="#" data-act="histOpen">View history</a>${aiHistLink(h)}${h.lastNote ? `<div class="histnote">“${esc(h.lastNote)}”</div>` : ''}`;
}
async function histLoad() {
  if (!ED) return; if (typeof gpFetch === 'function') gpFetch(); const key = histQuery(); if (key === ED.histKey) return histPaint();
  ED.histKey = key; if (!key) { ED.hist = null; return histPaint(); }
  try { const h = await api('/guest?' + key); if (ED && ED.histKey === key) { ED.hist = h; histPaint(); } } catch (e) { if (ED && ED.histKey === key) { ED.hist = null; histPaint(); } }
}
function histOpen() {
  const h = ED && ED.hist; if (!h) return; const old = $('#hist'); if (old) old.remove();
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="hist"><div class="mbox wide"><div class="mtitle thin">Guest History</div><div class="wrap"><table><tr><th>Conf. #</th><th>Arrival</th><th>Departure</th><th>Room</th><th>Type</th><th class="num">Rate</th><th>Status</th><th class="num">Balance</th><th>Notes and requests</th></tr>${h.stays.map(x => `<tr><td>${esc(x.conf)}</td><td>${dshort(x.arrive)}</td><td>${dshort(x.depart)}</td><td>${esc(x.room)}</td><td>${esc(x.type)}</td><td class="num">${money(x.rate)}</td><td>${statusBadge(x)}</td><td class="num">${balTxt(x.balance)}</td><td>${esc([x.notes, x.requests].filter(Boolean).join(' / '))}</td></tr>`).join('')}</table></div><p class="hint">${h.stays.length < h.total ? 'The newest 20 of ' + h.total + ' are shown.' : ''}</p><div class="mfoot"><button class="btn" data-act="closeHist">Close</button></div></div></div>`);
}
/* A confirm-style window: resolves true on the blue button, false on Cancel or Escape. */
let askRes = null;
function askBox(title, html, okLabel) { return new Promise(res => { askRes = res; $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="ask"><div class="mbox sm"><div class="mtitle thin">${esc(title)}</div>${html}<div class="mfoot"><button class="btn" data-act="askNo">Cancel</button><button class="btn blue" data-act="askYes">${esc(okLabel)}</button></div></div></div>`); }); }
function askDone(v) { const b = $('#ask'); if (b) b.remove(); const f = askRes; askRes = null; if (f) f(v); }

/* ---------- Import a rooming list into a group ---------- */
let IMP = null;   // { good: [rows that passed the check] }
const parseDay = t => { t = String(t || '').trim(); let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t) || /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t); if (!m) return ''; const [y, mo, d] = t.includes('-') ? [m[1], m[2], m[3]] : [m[3], m[1], m[2]], iso = y + '-' + mo.padStart(2, '0') + '-' + d.padStart(2, '0'); return isNaN(Date.parse(iso + 'T00:00:00Z')) ? '' : iso; };
function impOpen() {
  IMP = { good: [] }; const old = $('#imp'); if (old) old.remove();
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="imp"><div class="mbox wide"><div class="mtitle thin">Import Rooming List</div><p class="hint">One guest per line: <b>Last, First, Room type, Arrival, Departure, Adults, Phone, E-mail</b>. Commas or tabs (paste from a spreadsheet). Only Last is needed. No room type means ${esc(impType())}; no dates means the group's dates. Dates as 2027-05-01 or 5/1/2027.</p>
    <textarea id="imp_txt" rows="7" style="font-family:Consolas,monospace" placeholder="Smith, Ann, NK, 5/1/2027, 5/3/2027, 2, 555-0100, ann@example.com&#10;Jones, Bo"></textarea><div id="imp_out"></div>
    <div class="mfoot"><button class="btn" data-act="impClose">Close</button><button class="btn blue" data-act="impCheck">Check</button></div></div></div>`);
  $('#imp_txt').focus();
}
const impType = () => (S.config.types.find(t => (GR.group.blocks || {})[t.code]) || S.config.types[0]).code;
function impParse() {
  const g = GR.group, rows = [], taken = [];
  $('#imp_txt').value.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return; const c = (raw.includes('\t') ? raw.split('\t') : raw.split(',')).map(x => x.trim());
    if (i === 0 && /^last(\s*name)?$/i.test(c[0])) return;   // a heading line
    const row = { line: i + 1, last: c[0] || '', first: c[1] || '', type: (c[2] || impType()).toUpperCase(), arrive: c[3] ? parseDay(c[3]) : (g.arrive > B() ? g.arrive : B()), depart: c[4] ? parseDay(c[4]) : g.depart, adults: c[5] ? parseInt(c[5], 10) : 1, phone: c[6] || '', email: c[7] || '', error: '' };
    const night = d => { const rooms = S.config.rooms.filter(r => r.type === row.type); return rooms.length - active().filter(r => r.type === row.type && r.arrive <= d && d < r.depart).length - rooms.filter(r => isOOO(r.no, d)).length - groupHold(row.type, d, g.id) - taken.filter(t => t.type === row.type && t.arrive <= d && d < t.depart).length; };
    if (!row.last) row.error = 'The last name is missing.';
    else if (!S.config.types.some(t => t.code === row.type)) row.error = 'Unknown room type ' + row.type + '.';
    else if (!row.arrive || !row.depart) row.error = 'A date was not understood. Use 2027-05-01 or 5/1/2027.';
    else if (!(row.adults >= 1)) row.error = 'Adults must be a number, 1 or more.';
    else if (row.depart <= row.arrive) row.error = 'The departure must be after the arrival.';
    else if (row.arrive < g.arrive || row.depart > g.depart) row.error = 'Outside the group\'s dates (' + dshort(g.arrive) + ' to ' + dshort(g.depart) + ').';
    else if (row.arrive < B()) row.error = 'The arrival is before today\'s business date.';
    else if (dnrMatchC(row)) row.error = 'DO NOT RENT: ' + dnrMatchC(row).reason + (dnrMatchC(row).hotelName ? ' (added by ' + dnrMatchC(row).hotelName + ')' : '');
    else { for (let d = row.arrive; d < row.depart && !row.error; d = addDays(d, 1)) if (night(d) < 1) row.error = 'No ' + row.type + ' rooms left on ' + dshort(d) + '.'; }
    if (!row.error) taken.push(row); rows.push(row);
  });
  return rows;
}
function impShow(rows, created) {
  const good = rows.filter(r => !r.error && !r.done).length;
  $('#imp_out').innerHTML = rows.length ? `<div class="wrap" style="max-height:34vh;margin-top:10px"><table><tr><th>Line</th><th>Guest</th><th>Type</th><th>Arrival</th><th>Departure</th><th class="num">Adults</th><th>Status</th></tr>${rows.map(r => `<tr><td>${r.line}</td><td><b>${esc(r.last)}${r.first ? ', ' + esc(r.first) : ''}</b></td><td>${esc(r.type)}</td><td>${dshort(r.arrive)}</td><td>${dshort(r.depart)}</td><td class="num">${r.adults || ''}</td><td>${r.done ? '<span class="badge g">Created</span>' : r.error ? `<span class="noroom">${esc(r.error)}</span>` : '<span class="badge g">OK</span>'}</td></tr>`).join('')}</table></div>
    <p class="hint">${created != null ? created + ' created. ' : ''}${good} ${good === 1 ? 'line is' : 'lines are'} OK${rows.some(r => r.error) ? '; the others will not be created' : ''}.</p>${good ? `<div class="mfoot" style="margin-top:0"><button class="btn green" data-act="impGo">Create ${good} reservation${good === 1 ? '' : 's'}</button></div>` : ''}` : '<p class="hint">Nothing to check. Type or paste at least one line.</p>';
  IMP.rows = rows;
}
async function impGo() {
  const g = GR.group, rows = IMP.rows.filter(r => !r.error && !r.done);
  await run(async () => {
    const x = await op('groupImport', { id: g.id, rows: rows.map(({ error, done, ...r }) => r) }), bad = new Map(x.problems.map(p => [p.line, p.error]));
    for (const r of rows) { if (bad.has(r.line)) r.error = bad.get(r.line); else r.done = true; }
    await refresh(); GR = await api('/group?id=' + g.id);
    if (!x.problems.length) { $('#imp').remove(); grpDraw(); return toast(x.created + ' reservation' + (x.created === 1 ? '' : 's') + ' created.'); }
    impShow(IMP.rows, x.created); toast(x.created + ' created, ' + x.problems.length + ' did not go in.', true);
  });
}

/* ---------- Guest rewards: the row on the guest pages, the member window, the Rewards Members screen ---------- */
const rwOn = () => !!(S && S.rewards && S.rewards.enabled) && !isHkRole();
const rwMem = id => (S.members || []).find(m => m.id === +id);
const rwTierOf = r => { const m = r.memberId && rwMem(r.memberId); return m ? m.tier : ''; };
const rwTier = name => ((S.rewards || {}).tiers || []).find(t => t.name === name) || {};
const pts = n => Number(n || 0).toLocaleString('en-US');
const rwText = m => `Member ${esc(m.number)} · ${esc(m.tier)} · ${pts(m.points)} points`;
function rwPostVal() { const v = $('#p_ptsVal'), n = parseInt($('#p_pts').value, 10) || 0; if (v) v.textContent = n > 0 ? 'Worth ' + money(n * S.rewards.pointValue) + ' off the balance (' + pts(n) + ' points x ' + S.rewards.pointValue + ' cent' + (S.rewards.pointValue === 1 ? '' : 's') + ')' : ''; }
function rwPostToggle() { const rw = $('#p_code').value === 'RW', w = $('#p_ptsWrap'); if (!w) return; w.hidden = !rw; $('#p_ptsVal').hidden = !rw; $('#p_amtWrap').hidden = rw; if ($('#p_last4')) $('#p_last4').parentElement.hidden = rw; if (rw) rwPostVal(); }
let ciAmen = false;   // "Welcome amenity given" ticked in the check-in window
function rwCheckInHtml(m) { const t = rwTier(m.tier); return `<div class="rwbox"><p><b>${esc(S.rewards.name)}: ${esc(m.number)} · ${esc(m.tier)}</b> · ${pts(m.points)} points</p>${t.message ? `<p class="rwmsg">${esc(t.message)}</p>` : ''}${t.amenity ? `<label class="chk"><input type="checkbox" id="ci_amen">Welcome amenity given: ${esc(t.amenity)}</label>` : ''}</div>`; }
function rwMatch(g) {   // a member with the same guest ID, the same last + first name, or the same phone (7 or more digits)
  const idn = x => String(x || '').replace(/[^a-z0-9]/gi, '').toLowerCase(), nm = x => String(x || '').trim().toLowerCase(), dg = x => String(x || '').replace(/\D/g, ''), id = idn(g.guestId), ph = dg(g.phone);
  return (S.members || []).find(m => (id && idn(m.guestId) === id) || (nm(g.last) && nm(g.first) && nm(m.last) === nm(g.last) && nm(m.first) === nm(g.first)) || (ph.length >= 7 && dg(m.phone).slice(-10) === ph.slice(-10))) || null;
}
function rwGuest(live) { const v = k => { const el = live && $('#r_' + k); return el ? el.value : (ED.r[k] || ''); }; return { last: v('last'), first: v('first'), phone: v('phone'), email: v('email'), guestId: v('guestId') }; }
function rwRowInner(live) {
  const r = ED.r, locked = ED.mode === 'edit' && !['reserved', 'inhouse'].includes(r.status), m = r.memberId ? rwMem(r.memberId) : null;
  if (m) return `<b>${rwText(m)}</b>${locked ? '' : ' <a href="#" data-act="rwRemove">Remove</a>'}`;
  if (locked) return '<span class="hint">Not a member</span>';
  const f = rwMatch(rwGuest(live)); if (f) return `${rwText(f)} <a href="#" data-act="rwUse" data-id="${f.id}">Use this member</a> <a href="#" data-act="rwPick">Other</a>`;
  return '<a href="#" data-act="rwPick">Select Program / Enroll</a>';
}
const rwRow = () => rwOn() ? `<div class="rwrow"><span class="rwlbl">Rewards Program:</span><span id="rwRow">${rwRowInner(false)}</span></div>` : '';
function rwRowUpdate() { const el = $('#rwRow'); if (el && ED && rwOn()) el.innerHTML = rwRowInner(true); }
async function rwLink(id) {
  readForm(); if (ED.mode === 'edit') await op('memberLink', { res: ED.r.id, member: +id }); await refresh(); const m = rwMem(id);
  ED.r.memberId = +id; ED.r.memberNo = m ? m.number : ''; const w = $('#rwwin'); if (w) w.remove(); drawRes(); toast('Linked to ' + (m ? m.number : 'the member') + '.');
}
async function rwUnlink() { readForm(); if (ED.mode === 'edit') { await op('memberUnlink', { res: ED.r.id }); await refresh(); } delete ED.r.memberId; delete ED.r.memberNo; drawRes(); toast('Removed from rewards.'); }
async function rwSearchDraw(q) {
  q = q.trim().toLowerCase(); const dg = q.replace(/\D/g, ''); let l;
  if ((S.members || []).length >= 2000) l = (await api('/members?q=' + encodeURIComponent(q))).list;
  else l = S.members.filter(m => !q || [m.number, m.last + ' ' + m.first, m.first + ' ' + m.last, m.last + ', ' + m.first].some(x => x.toLowerCase().includes(q)) || (dg.length >= 3 && String(m.phone || '').replace(/\D/g, '').includes(dg)));
  const box = $('#rw_res'); if (box) box.innerHTML = l.slice(0, 8).map(m => `<a href="#" class="gsrow" data-act="rwChoose" data-id="${m.id}"><b>${esc(m.number)} ${esc(m.last)}${m.first ? ', ' + esc(m.first) : ''}</b><span>${esc(m.tier)} · ${pts(m.points)} points${m.phone ? ' · ' + esc(m.phone) : ''}</span></a>`).join('') || '<div class="hint">No member found. Enroll this guest below.</div>';
}
function rwPick() {
  readForm(); const g = rwGuest(false), old = $('#rwwin'); if (old) old.remove(); const nm = (g.last.trim() + (g.first.trim() ? ', ' + g.first.trim() : ''));
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="rwwin"><div class="mbox sm"><div class="mtitle thin">${esc(S.rewards.name)}</div><label>Find a member<input id="rw_q" placeholder="Member #, name or phone" autocomplete="off" value="${esc(g.last.trim())}"></label><div id="rw_res" class="rwres"></div>
    <div class="err" id="rw_err"></div><div class="mfoot"><button class="btn" data-act="rwClose">Cancel</button>${g.last.trim() ? `<button class="btn green" data-act="rwEnroll">Enroll ${esc(nm)}</button>` : ''}</div></div></div>`);
  rwSearchDraw(g.last); $('#rw_q').focus();
}
async function rwEnroll() {
  readForm(); const g = rwGuest(false); try { const x = await op('memberSave', { last: g.last, first: g.first, phone: g.phone, email: g.email, guestId: g.guestId }); await rwLink(x.id); } catch (e) { const el = $('#rw_err'); if (el) el.textContent = e.message; else toast(e.message, true); }
}
let MB = null;   // the member window: { member, tierInfo, next }
async function memOpen(id) { MB = id ? await api('/member?id=' + id) : { member: { last: '', first: '', phone: '', email: '', guestId: '', log: [] } }; memDraw(); }
function memDraw() {
  const m = MB.member, n = !m.id, old = $('#memwin'); if (old) old.remove();
  const f = (k, label, cls, x) => `<label class="${cls || ''}">${label}<input id="mem_${k}" value="${esc(m[k] || '')}" ${x || ''}></label>`, sg = v => (v > 0 ? '+' : v < 0 ? '\u2212' : '') + pts(Math.abs(v));
  const sum = n ? '' : `<div class="rwstat"><div><b>${esc(MB.tier)}</b><span>Tier</span></div><div><b>${pts(m.points)}</b><span>Points</span></div><div><b>${pts(m.earned)}</b><span>Lifetime points</span></div><div><b>${pts(m.nights)}</b><span>Nights</span></div><div><b>${pts(m.stays)}</b><span>Stays</span></div><div><b>${money(m.revenue)}</b><span>Room revenue</span></div></div>
    <p class="hint">Joined ${esc(dshort(m.joined))}. ${MB.next ? pts(MB.next.need) + ' more lifetime points to ' + esc(MB.next.name) + '.' : 'Top tier.'}${MB.tierInfo && MB.tierInfo.amenity ? ' Welcome amenity: ' + esc(MB.tierInfo.amenity) + '.' : ''}</p>`;
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="memwin"><div class="mbox wide"><div class="mtitle thin">${esc(S.rewards.name)}: ${n ? 'New member' : esc(m.number)}</div>${sum}
    <div class="grid">${f('last', 'Last name *', 'c6', 'maxlength="60"')}${f('first', 'First name', 'c3', 'maxlength="60"')}${f('phone', 'Phone', 'c3', 'maxlength="30"')}${f('email', 'E-mail', 'c6', 'maxlength="100"')}${f('guestId', 'Guest ID', 'c6', 'maxlength="40"')}</div>
    <div class="err" id="mem_err"></div>
    ${n ? '' : `<div class="sec">Points history</div><div class="wrap" style="max-height:26vh"><table id="memLog"><tr><th>Date</th><th>By</th><th>What</th><th class="num">Points</th></tr>${m.log.slice().reverse().map(l => `<tr><td>${dshort(l.bdate)}</td><td>${esc(l.by)}</td><td>${esc(l.what)}</td><td class="num">${l.points ? sg(l.points) : ''}</td></tr>`).join('')}</table></div>
    ${boss() ? `<div class="grid rwadj"><label class="c3">Adjust points (+ or -)<input id="mem_pts" inputmode="numeric" placeholder="500 or -200"></label><label class="c6">Reason *<input id="mem_why" maxlength="200"></label><label class="c3" style="justify-content:flex-end"><button class="btn blue" data-act="memAdjust">Adjust points</button></label></div>` : ''}`}
    <div class="mfoot"><button class="btn" data-act="memClose">Close</button><button class="btn green" data-act="memSave">${n ? 'Enroll member' : 'Save details'}</button></div></div></div>`);
  const first = $('#mem_last'); if (first && n) first.focus();
}
async function memSave() {
  const m = MB.member, v = k => $('#mem_' + k).value;
  try { const x = await op('memberSave', { id: m.id || 0, last: v('last'), first: v('first'), phone: v('phone'), email: v('email'), guestId: v('guestId') }); await refresh(); await memOpen(x.id); toast(m.id ? 'Saved.' : 'Enrolled as ' + x.number + '.'); } catch (e) { const el = $('#mem_err'); if (el) el.textContent = e.message; }
}
async function memAdjust() {
  const m = MB.member; try { await op('memberAdjust', { id: m.id, points: $('#mem_pts').value.trim() === '' ? 0 : Number($('#mem_pts').value), reason: $('#mem_why').value }); await refresh(); await memOpen(m.id); toast('Points adjusted.'); } catch (e) { const el = $('#mem_err'); if (el) el.textContent = e.message; }
}
function vMembers() {
  const q = view.q.trim().toLowerCase(), dg = q.replace(/\D/g, ''), s = view.memSort || { col: 'number', dir: 'asc' };
  const COLS = [['number', 'Member #'], ['name', 'Name'], ['phone', 'Phone'], ['tier', 'Tier'], ['points', 'Points', 1], ['earned', 'Lifetime Points', 1], ['nights', 'Nights', 1], ['stays', 'Stays', 1], ['joined', 'Joined']];
  const all = S.members || [], nameOf = m => m.last + (m.first ? ', ' + m.first : '');
  let list = all.filter(m => !q || [m.number, nameOf(m), m.first + ' ' + m.last].some(x => x.toLowerCase().includes(q)) || (dg.length >= 3 && String(m.phone || '').replace(/\D/g, '').includes(dg)));
  const val = m => s.col === 'name' ? nameOf(m) : s.col === 'tier' ? m.earned : m[s.col] == null ? '' : m[s.col], num = COLS.find(c => c[0] === s.col)[2] || s.col === 'tier';
  list = list.slice().sort((a, b) => { const c = num ? val(a) - val(b) : String(val(a)).localeCompare(String(val(b)), 'en', { numeric: true }); return s.dir === 'desc' ? -c : c; });
  const th = c => `<th class="sortable${c[2] ? ' num' : ''}" data-act="memSort" data-col="${c[0]}">${c[1]} <span class="sarr${s.col === c[0] ? ' on' : ''}">${s.col === c[0] ? (s.dir === 'desc' ? '▼' : '▲') : '⇅'}</span></th>`;
  return `<h1 class="pgt-c">Rewards Members</h1>${all.length ? '' : '<div class="lst-empty">Nobody is enrolled yet.</div>'}<div class="lst-bar"><span>Members: <b>${list.length}</b></span><button class="btn sm green" data-act="memNew">+ Member</button><span class="flex"></span><label class="lst-q">Quick Search: <input id="q" value="${esc(view.q)}"></label></div>
  <div class="wrap"><table class="lst"><tr>${COLS.map(th).join('')}</tr>${list.map(m => `<tr class="click" data-act="memOpen" data-id="${m.id}"><td><b>${esc(m.number)}</b></td><td>${esc(nameOf(m))}</td><td>${esc(m.phone)}</td><td>${esc(m.tier)}</td><td class="num">${pts(m.points)}</td><td class="num">${pts(m.earned)}</td><td class="num">${pts(m.nights)}</td><td class="num">${pts(m.stays)}</td><td>${dshort(m.joined)}</td></tr>`).join('')}</table></div>`;
}

/* ---------- clicks and typing ---------- */
document.addEventListener('click', async e => {
  if ($('#condmenu') && !e.target.closest('#condmenu') && !e.target.closest('[data-act=condMenu]')) condMenuClose();
  const mb = e.target.closest('.menu>button'); if (mb) { mb.focus(); return; }
  if (e.target.closest('.drop')) setTimeout(() => { const h = $('header'); if (h) h.classList.add('nohover'); }, 0);
  const nav = e.target.closest('[data-nav]'); if (nav) { if (nav.tagName === 'A') e.preventDefault(); if (!await sdLeave()) return; if (view.name !== nav.dataset.nav) { view.listDate = ''; view.listSort = null; } view.name = nav.dataset.nav; view.q = ''; if (view.name === 'setup') { view.setup = ''; SD = null; } if (view.name === 'reports') { view.repStage = 'list'; view.rep = ''; view.repQ = ''; } render(); return; }
  const el = e.target.closest('[data-act]'); if (!el) return; const a = el.dataset.act; if (el.tagName === 'A') e.preventDefault();
  if (a === 'condMenu') { const was = el.getAttribute('aria-expanded') === 'true'; e.stopPropagation(); return was ? condMenuClose() : condMenuOpen(el); }
  if (a === 'cond') return run(async () => { e.stopPropagation(); condMenuClose(); await op('roomCond', { rooms: [el.dataset.room], cond: el.dataset.cond }); await refresh(); });
  if (a === 'switchHotel') return run(async () => { await api('/auth/switch', { hotel: el.dataset.h }); hbFresh(); S = null; view.setup = ''; await refresh(); });
  if (a === 'logout') return run(async () => { setNoAutoSso(true); if (typeof saOff === 'function') await saOff(); if (typeof chPushOff === 'function') { if (typeof clHang === 'function') { clHang(); clRingHide(); } chClose(); await chPushOff(); CH.pushFor = ''; CH.lastCount = -1; CH.greeted = false; } try { await api('/op', { op: 'signedOut', a: {} }); } catch (e) { /* signing out still works */ } await api('/auth/logout', {}); if (typeof offClear === 'function') await offClear(); if (typeof phClearSession === 'function') phClearSession(); S = null; M = null; showLogin(); });
  if (a === 'forgot') return showLogin('', 'forgot');
  if (a === 'trialMode') return showLogin('', 'trial');
  if (a === 'loginBack') return showLogin('', 'signin');
  if (a === 'myPw') return pwBox();
  if (a === 'rcAsk') return rcBox();
  if (a === 'rcLater') { rcLater = true; return S ? render() : masterDraw(); }
  if (a === 'recoverMode') return showLogin('', 'recover');
  if (a === 'rcMake') return run(async () => { const r = await api('/account/recovery', { password: $('#rc_pw').value }); const u = S ? S.me : M.user; u.recovery = true; showRecovery(r.recoveryCode, u.email, false); });
  if (a === 'rcCopy') { try { await navigator.clipboard.writeText(RCODE.code); } catch (x) { const r = document.createRange(); r.selectNodeContents($('#rcCode')); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); document.execCommand('copy'); } return toast('Code copied.'); }
  if (a === 'rcPrint') return printHtml(`<h1>Hotel Desk recovery code</h1><p>For ${esc(RCODE.email)}</p><p style="font:700 28px Consolas,monospace;letter-spacing:2px;margin:18px 0">${esc(RCODE.code)}</p><p>Keep this somewhere safe. If you forget your password, go to the sign-in page, click "Forgot your password?", then "Use a recovery code". It works once.</p>`);
  if (a === 'rcDone') { if (!$('#rcOk').checked) return; const go = RCODE.signIn; RCODE = null; $('#modal').innerHTML = ''; if (go) return run(refresh); return S ? render() : masterDraw(); }
  if (a === 'copyLink') { const t = $('#linkTxt'); t.select(); try { await navigator.clipboard.writeText(t.value); toast('Link copied.'); } catch (x) { document.execCommand('copy'); toast('Link copied.'); } return; }
  if (a === 'mHotelNew') return mHotelBox();
  if (a === 'mTrialPaid') { const h = M.hotels.find(x => x.id === el.dataset.id); if (!confirm('Make ' + (h ? h.name : 'this hotel') + ' a paid hotel? The free trial ends and it is never read-only again.')) return; return run(async () => { await api('/master/trialEnd', { id: el.dataset.id }); await masterLoad(); toast('Done. It is a paid hotel now.'); }); }
  if (a === 'mTrialMore') return run(async () => { await api('/master/trialEnd', { id: el.dataset.id, days: 7 }); await masterLoad(); toast('7 more free days given.'); });
  if (a === 'mTestHotel') return run(async () => { const n = M.hotels.filter(h => h.test).length; const r = await api('/master/hotelSave', { test: true, name: 'Test Hotel' + (n ? ' ' + (n + 1) : ''), note: 'Practice hotel for testing' }); await api('/master/open', { id: r.id }); hbFresh(); M = null; S = null; view = { name: 'home', tapeStart: '', q: '', floor: '', rep: '', from: '', to: '', setup: '' }; await refresh(); toast('Test hotel ready. Click "All hotels" to go back.'); });
  if (a === 'mHotelEdit') return mHotelBox(M.hotels.find(h => h.id === el.dataset.id));
  if (a === 'mHotelSave') { mHotelSave(el); return; }
  if (a === 'mKey') return mKeyBox();
  if (a === 'mKeySave') return mKeySave();
  // Delete a hotel (master only): it only moves to Deleted hotels and stays 180 days. The name must be typed exactly.
  if (a === 'mHotelDel') { const h = M.hotels.find(x => x.id === el.dataset.id); if (h) binNameBox('del', h.id, h.name); return; }
  if (a === 'binOpen') return run(binShow);
  if (a === 'binClose') { const b = $('#binlist'); if (b) b.remove(); return; }
  if (a === 'binRestore') return run(async () => { const b = BIN.find(x => x.id === el.dataset.id); if (!b) return; if (!confirm('Restore ' + b.name + '?\n\nIt comes back exactly as it was: its data, logins, access and booking-site connection. Everyone there can sign in again.')) return; await api('/master/binRestore', { id: b.id }); await masterLoad(); await binShow(); toast(b.name + ' is back.'); });
  if (a === 'binErase') { const b = BIN.find(x => x.id === el.dataset.id); if (b) binNameBox('erase', b.id, b.name); return; }
  if (a === 'binNameNo') { const b = $('#binname'); if (b) b.remove(); return; }
  if (a === 'binNameGo') return run(binNameGo);
  if (a === 'mStatus') return run(async () => { const h = M.hotels.find(x => x.id === el.dataset.id), off = el.dataset.to === 'off'; if (off && !confirm('Turn OFF ' + h.name + '?\n\nEveryone there is signed out right now and nobody at that hotel can sign in until you turn it back on. Their data is kept.')) return; await api('/master/status', { id: h.id, status: el.dataset.to }); await masterLoad(); toast(h.name + (off ? ' is OFF.' : ' is ON.'), off); });
  if (a === 'mInvite') return run(async () => { const h = M.hotels.find(x => x.id === el.dataset.id); if (!confirm('Make a new "choose your password" link for ' + h.ownerEmail + '?')) return; linkBox('Owner link for ' + h.name, await api('/master/ownerInvite', { id: h.id }), h.ownerEmail); });
  if (a === 'mOpen') return run(async () => { await api('/master/open', { id: el.dataset.id }); hbFresh(); M = null; S = null; $('#modal').innerHTML = ''; view = { name: 'home', tapeStart: '', q: '', floor: '', rep: '', from: '', to: '', setup: '' }; await refresh(); });
  if (a === 'mClose') return run(async () => { await api('/master/close', {}); hbFresh(); S = null; MH = null; $('#modal').innerHTML = ''; await refresh(); });
  if (a === 'mMail') return mMailBox();
  if (a === 'mMailSave' || a === 'mMailTest') { try { await api('/master/mail', { user: $('#mm_user').value, pass: $('#mm_pass').value, fromName: $('#mm_fromName').value, host: $('#mm_host').value, port: $('#mm_port').value }); if (a === 'mMailTest') { $('#mm_err').textContent = 'Sending…'; const r = await api('/master/mailTest', {}); $('#mm_err').textContent = ''; toast('Test e-mail sent to ' + r.to + '.'); } else toast('Saved.'); const keep = a === 'mMailTest'; await masterLoad(); if (keep) mMailBox(); else $('#modal').innerHTML = ''; } catch (x) { $('#mm_err').textContent = x.message; } return; }
  if (document.activeElement && document.activeElement.closest && document.activeElement.closest('.menu')) document.activeElement.blur();
  if (a === 'findOpen') { view.name = 'find'; view.findQ = ''; view.found = []; render(); const f = $('#find2'); if (f) f.focus(); return; }
  if (a === 'findGo') return doFind($('#find2').value);
  if (a === 'setupGo') { if (!await sdLeave()) return; view.name = 'setup'; view.setup = el.dataset.tab; SD = null; return render(); }
  if (a === 'repFolio') { view.repFolio = +el.dataset.id; return openFolio(el.dataset.id); }   // a guest in a report: straight into the folio; closing it shows the report again
  if (a === 'repGo') { view.name = 'reports'; view.rep = el.dataset.rep; view.repLabel = ''; view.repStage = 'result'; view.opt = {}; repDefaults(); return render(); }
  if (a === 'newRes') return openNew('new', el.dataset.room, el.dataset.date);
  if (a === 'walkIn') return openNew('walkin');
  if (a === 'openRes') return run(() => openRes(el.dataset.id));
  if (a === 'openFolio') return run(() => openFolio(el.dataset.id));
  if (a === 'closeModal') { uxWizQuit(); clearTimeout(scanState.t); $('#modal').innerHTML = ''; ED = null; FO = null; CO = null; GR = null; return; }
  if (a === 'closeHist') { $('#hist').remove(); return; }
  if (a === 'saveRes') return saveRes();
  if (['checkIn', 'checkOut', 'undoCheckIn', 'undoCheckOut', 'cancelRes', 'noShow', 'reinstate', 'folio', 'postPay', 'viewChanges', 'printReg', 'printConf', 'printFolio1'].includes(a)) return resAction(a);
  if (a === 'resTab') { if (!ED) return; ED.tab = el.dataset.tab; document.querySelectorAll('.rtp').forEach(x => { x.hidden = x.dataset.tp !== ED.tab; }); document.querySelectorAll('.rtabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === ED.tab)); if (ED.tab === 'notes') resNotesLoad(); if (ED.tab === 'photos' && typeof gpPaint === 'function') gpPaint(); return; }
  if (a === 'rateList') { const e = $('#r_rateList'); if (e) e.hidden = !e.hidden; return; }
  if (a === 'payEdit') { if (!ED) return; ED.payEdit = true; const w = $('#payW'); if (w) w.classList.add('edit'); const f = $('#r_payType'); if (f) f.focus(); return; }
  if (a === 'stayEdit') { if (!ED) return; ED.stayEdit = true; const w = $('#stayW'); if (w) w.classList.add('edit'); const f = $('#' + (el.dataset.focus || 'r_nights')); if (f) f.focus(); return; }
  if (a === 'rateOpen') { if (!ED) return; ED.rateEdit = true; const w = $('#stayW'); if (w) w.classList.add('rate'); const f = $('#r_rate'); if (f) { f.focus(); f.select(); } return; }
  if (a === 'moreActs') { if (!ED) return; ED.more = true; const m = $('#moreActs'), l = $('#moreLink'); if (m) m.hidden = false; if (l) l.hidden = true; return; }
  if (a === 'stayOff') { if (!ED) return; readForm(); const k = el.dataset.k; ED.r[k] = { noPost: false, suppressRate: false, crib: false, rollaway: false, late: false, connect: false, pkg: '', groupId: 0, childAges: [] }[k]; return drawRes(); }
  if (a === 'gsToggle') { const e = $('#gsPanel'); if (e) { e.hidden = !e.hidden; if (!e.hidden) { const f = $('#gs_last'); if (f) { f.value = $('#r_last') ? $('#r_last').value : ''; f.focus(); } } } return; }
  if (a === 'findCo') { const q = (prompt('Type part of the company name:', '') || '').trim().toLowerCase(); if (!q) return; const m = S.companies.filter(c => !c.inactive && c.name.toLowerCase().includes(q)); if (!m.length) return toast('No company found with that name.', true); const sel = $('#r_companyId'); sel.value = String(m[0].id); resFieldChanged('r_companyId'); return toast(m.length > 1 ? m.length + ' companies match. Picked ' + m[0].name + '.' : 'Picked ' + m[0].name + '.'); }
  if (a === 'changeStay') { if (!ED) return; ED.tab = 'stay'; ED.stayEdit = true; document.querySelectorAll('.rtp').forEach(x => { x.hidden = x.dataset.tp !== 'stay'; }); document.querySelectorAll('.rtabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === 'stay')); const w = $('#stayW'); if (w) w.classList.add('edit'); const f = $('#r_nights'); if (f) f.focus(); return; }
  if (a === 'cleanSched') return resCleanSched();
  if (a === 'dupRes') return resDuplicate();
  if (a === 'recheck') { const rid = (FO && FO.res && FO.res.id) || (ED && ED.r && ED.r.id); if (rid && typeof recheckOpen === 'function') return recheckOpen(rid); return; }
  if (a === 'rateStd') { readForm(); ED.r.rateManual = false; return drawRes(); }
  if (a === 'payEst') {   // owner, Dec 17: put what the whole stay still costs (to check-out) in the Amount; staff can lower it or split it
    const st = FO.stay, box = $('#p_est'), row = $('#p_estRow'), amt = $('#p_amt'); if (!st || !amt) return;
    const left = st.nights ? `${st.nights} more night${st.nights === 1 ? '' : 's'} to ${dshort(st.depart)}` : 'no more nights to post';
    if (st.owed > 0) { amt.value = (st.owed / 100).toFixed(2); amt.dispatchEvent(new Event('input', { bubbles: true })); }
    if (box) box.innerHTML = st.owed > 0
      ? `<b>Estimated cost for the whole stay: ${money(st.owed)}</b> (${esc(left)}, with tax, after what is already paid). You can lower it or split it.`
      : `<b>Paid to check-out.</b> ${esc(left)}${st.owed < 0 ? '; ' + money(-st.owed) + ' already paid extra' : ''}.`;
    if (row) row.hidden = false; return;
  }
  if (a === 'folTab') { FO.tab = el.dataset.t; drawFolio(); if (FO.tab === 'future') { const id = FO.res.id; run(async () => { const j = await api('/op', { op: 'folioFuture', a: { id } }); if (FO && FO.res.id === id) { FO.future = j; drawFolio(); } }); } return; }
  if (a === 'remAdd') { const id = (ED && ED.r && ED.r.id) && $('#modal .pg') && !$('#folTitle') ? ED.r.id : FO && FO.res ? FO.res.id : 0; return remAdd(id); }
  if (a === 'remSug') { const i = $('#rem_txt'); if (i) i.value = el.dataset.t; REMV.text = el.dataset.t; return; }
  if (a === 'remDone' || a === 'remDel') { if (a === 'remDel' && !confirm('Delete this reminder?')) return; const rid = +el.dataset.res; return run(async () => { const j = await api('/op', { op: a === 'remDone' ? 'remindDone' : 'remindDel', a: { id: rid, rid: +el.dataset.rid } }); remSet(rid, j.reminders); toast(a === 'remDone' ? 'Reminder done.' : 'Reminder deleted.'); }); }
  if (a === 'rateReprice') { readForm(); ED.r.reprice = true; return drawRes(); }   // a manager: the standard price (weekly when it applies) for the whole stay
  if (a === 'scanId') return typeof phScanFill === 'function' && phScanFill() ? undefined : scanBox();
  if (a === 'scanCancel') return scanClose();
  if (a === 'scanType') { scanState.manual = true; clearTimeout(scanState.t); $('#scanTxt').classList.remove('scancap'); $('#scanManual').hidden = false; el.hidden = true; $('#scanTxt').focus(); return; }
  if (a === 'scanUse') { const g = parseLicense($('#scanTxt').value); if (!g.last) { $('#scanErr').textContent = 'That did not read as an ID barcode. Scan the large barcode on the back of the card.'; return; } return scanFill(g); }
  if (a === 'pgReload') { uxSend(true); location.reload(); return; }
  if (a === 'wizNext') return wizNext();
  if (a === 'wizGo') { readForm(); if (+el.dataset.step < ED.step) uxNote('back', uxWiz() + ' step ' + ED.step + ' to ' + el.dataset.step); ED.step = +el.dataset.step; return drawRes(); }
  if (a === 'wizHi') { readForm(); ED.hi = el.dataset.type; const rm = ED.r.room && S.config.rooms.find(x => x.no === ED.r.room); if (rm && rm.type !== ED.hi) ED.r.room = ''; return drawRes(); }
  if (a === 'wizType') { readForm(); ED.hi = el.dataset.type; return wizNext(); }
  if (a === 'guestFind') return run(guestFind);
  if (a === 'guestPick') return guestPick(el.dataset.i);
  if (a === 'dnrAddRes') { readForm(); const r = ED.r; return dnrForm({ last: r.last, first: r.first, guestId: r.guestId, dob: r.dob, phone: r.phone }); }
  if (a === 'dnrRemoveRes') return run(async () => { readForm(); const e0 = dnrMatchC(ED.r); if (!e0 || !confirm('Remove ' + gname(ED.r) + ' from the Do Not Rent list?')) return; await op('dnrRemove', { id: e0.id }); await refresh(); if (ED) drawRes(); toast('Removed from the Do Not Rent list.'); });
  if (a === 'lfEdit') return lfBox(+el.dataset.id || 0);
  if (a === 'lfSave') { try { const v = {}; for (const k of ['kind', 'foundOn', 'item', 'room', 'foundBy', 'cond', 'status', 'location', 'guest', 'contact', 'returnedOn', 'notes']) v[k] = $('#lf_' + k).value; await op('lfSave', { id: +el.dataset.id || 0, ...v }); $('#modal').innerHTML = ''; await refresh(); toast('Saved.'); } catch (x) { $('#lf_err').textContent = x.message; } return; }
  if (a === 'lfDel') return run(async () => { if (!confirm('Delete this item from the log?')) return; await op('lfDelete', { id: +el.dataset.id }); $('#modal').innerHTML = ''; await refresh(); toast('Deleted.'); });
  if (a === 'dnrNew') return dnrForm();
  if (a === 'dnrFormX') { const b = $('#dnrf'); if (b) b.remove(); return; }
  if (a === 'dnrSave') { try { await op('dnrAdd', Object.fromEntries(['last', 'first', 'guestId', 'dob', 'phone', 'category', 'reason', 'note'].map(k => [k, $('#dn_' + k).value]))); const b = $('#dnrf'); if (b) b.remove(); await refresh(); if (ED) drawRes(); toast('Added to the Do Not Rent list.'); } catch (x) { $('#dn_err').textContent = x.message; } return; }
  if (a === 'dnrDel') return run(async () => { const e0 = (S.dnr || []).find(x => x.id === +el.dataset.id); if (!e0 || !confirm('Remove ' + gname(e0) + ' from the Do Not Rent list?')) return; await op('dnrRemove', { id: e0.id }); await refresh(); toast('Removed.'); });
  if (a === 'dnrCsv') return downloadCsv('do-not-rent-list-' + B() + '.csv', [['Last name', 'First name', 'License #', 'Birth date', 'Phone', 'Category', 'Reason', 'Note', 'Hotel', 'Added by', 'Date']].concat(dnrFiltered().map(e => [e.last, e.first, e.guestId, e.dob, e.phone, e.category, e.reason, e.note, e.hotelName, e.by, dnrDate(e)])));
  if (a === 'emailFolio') return run(async () => { const to = prompt('Send the folio to this e-mail address:', FO.res.email || ''); if (to) { const x = await op('emailFolio', { id: FO.res.id, to }); toast('Folio e-mailed to ' + x.to + '.'); } });
  if (a === 'shift') return run(shiftBox);
  if (a === 'grocery') return run(openGrocery);
  if (a === 'grocAddGo') return run(grocAddGo);
  if (a === 'grocVoidGo') return run(() => grocVoidGo(el.dataset.id));
  if (a === 'shiftOpen') return run(async () => { await op('shiftOpen', { cash: toCents($('#sh_cash').value) || 0 }); $('#modal').innerHTML = ''; await refresh(); toast('Shift opened.'); });
  if (a === 'shiftClose') return run(async () => { const v = $('#sh_counted').value.trim(); if (!v) throw new Error('Count the cash in the drawer and type the amount.'); const x = (await op('shiftClose', { counted: toCents(v), note: ($('#sh_note') || {}).value || '' })).summary; await refresh(); const os = x.overShort; $('#modal').innerHTML = `<div class="mback"><div class="mbox"><div class="mtitle">Shift closed</div><div id="shiftSum"><p><b>${esc(x.user)}</b> · ${stamp(x.openAt)} to ${stamp(x.closeAt)}</p>${shiftTable(x, x.openCash)}<p>Cash counted: <b>${money(x.counted)}</b> &nbsp; ${os === 0 ? 'The drawer balances.' : os > 0 ? 'Over by <b>' + money(os) + '</b>' : 'Short by <b>' + money(-os) + '</b>'}</p></div><div class="mfoot"><button class="btn" data-act="shiftPrint">Print</button><button class="btn green" data-act="closeModal">Done</button></div></div></div>`; });
  if (a === 'shiftPrint') return printHtml(letterHead() + '<h2>Cashier shift</h2>' + $('#shiftSum').innerHTML);
  if (a === 'coNew') return run(() => coOpen(0));
  if (a === 'coOpen') return run(() => coOpen(el.dataset.id));
  if (a === 'coSave') { try { const c = CO.company, v = k => $('#co_' + k).value; const r = await op('companySave', { id: c.id || 0, name: v('name'), contact: v('contact'), phone: v('phone'), email: v('email'), corpId: v('corpId'), address: v('address'), notes: v('notes'), rate: toCents(v('rate')) || 0, limit: toCents(v('limit')) || 0, directBill: $('#co_directBill').checked, inactive: $('#co_inactive').checked }); await refresh(); await coOpen(r.id); toast('Saved.'); } catch (x) { $('#co_err').textContent = x.message; } return; }
  if (a === 'coPayOpen') { $('#coPay').innerHTML = `<div class="card" style="margin-bottom:10px"><b>Receive a payment from ${esc(CO.company.name)}</b><div class="grid" style="margin-top:8px"><label>Paid by<select id="cp_code">${S.config.codes.filter(k => ['CASH', 'CRED'].includes(k.type) && !['GR', 'PO'].includes(k.code)).map(k => `<option value="${esc(k.code)}" ${k.code === 'CK' ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select></label><label class="c3">Amount<input id="cp_amt" inputmode="decimal" value="${CO.balance > 0 ? (CO.balance / 100).toFixed(2) : ''}"></label><label class="c3">Check # / note<input id="cp_note" maxlength="120"></label><label class="c2" style="justify-content:flex-end"><button class="btn sm green" data-act="coPaySave">Post</button></label></div></div>`; return; }
  if (a === 'coPaySave') return run(async () => { const amount = toCents($('#cp_amt').value); if (!(amount > 0)) throw new Error('Type an amount above zero.'); await op('arPay', { company: CO.company.id, code: $('#cp_code').value, amount, comment: $('#cp_note').value }); await refresh(); await coOpen(CO.company.id); toast('Payment posted.'); });
  if (a === 'coPrint') return printHtml(letterHead() + `<h2>Statement</h2><p><b>${esc(CO.company.name)}</b><br>${esc(CO.company.address || '')}</p>` + coLedger().replace(/<th>By<\/th>/, '<th></th>') + `<p>Statement date: ${dlong(B())}</p>`);
  if (a === 'grpNew') return run(() => grpOpen(0));
  if (a === 'grpOpen') return run(() => grpOpen(el.dataset.id));
  if (a === 'grpSave' || a === 'grpStatus') { try { const g = GR.group, v = k => $('#g_' + k).value, blocks = {}, rates = {}; document.querySelectorAll('[data-gb]').forEach(i => blocks[i.dataset.gb] = i.value); document.querySelectorAll('[data-gr]').forEach(i => rates[i.dataset.gr] = i.value.trim() ? toCents(i.value) : ''); if (a === 'grpStatus' && el.dataset.to === 'cancelled' && !confirm('Cancel this group? Its unsold rooms go back on sale. Reservations already made stay as they are.')) return; const r = await op('groupSave', { id: g.id || 0, name: v('name'), contact: v('contact'), phone: v('phone'), email: v('email'), notes: v('notes'), arrive: v('arrive'), depart: v('depart'), ...cutoffFields(), recur: g.recur || [], companyId: +v('companyId') || 0, blocks, rates, ...(a === 'grpStatus' ? { status: el.dataset.to } : {}) }); await refresh(); await grpOpen(r.id); toast('Saved.'); } catch (x) { $('#g_err').textContent = x.message; } return; }
  if (a === 'grpAddRes') { const g = GR.group, t = S.config.types.find(t => (g.blocks || {})[t.code]) || S.config.types[0]; const arrive = g.arrive > B() ? g.arrive : B(); startWiz('new', { id: 0, status: 'reserved', arrive, depart: g.depart > arrive ? g.depart : addDays(arrive, 1), type: t.code, room: '', adults: 1, children: 0, rate: null, country: 'United States', guarantee: 'Credit card', source: 'Phone', groupId: g.id, companyId: g.companyId || 0 }, true); return; }
  if (a === 'grpPrint') return printHtml(letterHead() + `<h2>Rooming list: ${esc(GR.group.name)}</h2><p>${dlong(GR.group.arrive)} to ${dlong(GR.group.depart)}</p>` + grpMembers());
  if (a === 'quickOut') return quickOut(el.dataset.id);
  if (a === 'goHome') return goHome();
  if (a === 'lineEdit') return lineEditOpen(el.dataset.id);
  if (a === 'leCancel') { const b = $('#leBox'); if (b) b.remove(); return; }
  if (a === 'leSave') return lineEditSave(el.dataset.id);
  if (a === 'homeDiscard') return askDone('discard');
  if (a === 'postOpen') return postOpen(el.dataset.kind);
  if (a === 'postCancel') { if ($('#txPage')) return drawFolio(); $('#postBox').innerHTML = ''; return; }
  if (a === 'postSave') return postSave(el.dataset.kind);
  if (a === 'printFolio') return printFolio();
  if (a === 'folioBack') { if (view.name === 'reports' && view.repFolio === FO.res.id && ($('#repOut') || $('#plOut'))) { view.repFolio = 0; $('#modal').innerHTML = ''; FO = null; return $('#plOut') ? payLoad(true) : drawReport(); }   // opened from a report (Payments by Type): Back shows the report again, with fresh numbers
    return run(() => openRes(FO.res.id)); }
  if (a === 'folioVoidAll') return folioVoidAll();
  if (a === 'folioCheckOut') { ED = { mode: 'edit', r: FO.res }; await resAction('checkOut'); if (ED && FO) { const st = (S.res.find(x => x.id === FO.res.id) || {}).status; if (st === 'out') { $('#modal').innerHTML = ''; ED = null; FO = null; } } return; }
  if (a === 'tapeMove') { view.tapeStart = addDays(view.tapeStart, +el.dataset.n); return render(); }
  if (a === 'tapeToday') { view.tapeStart = addDays(B(), -1); return render(); }   // one day back, so today's departures show (Erin, Dec 4)
  if (a === 'listSort') { const c = el.dataset.col, s = view.listSort; view.listSort = s && s.col === c && s.dir === 'asc' ? { col: c, dir: 'desc' } : { col: c, dir: 'asc' }; return render(); }
  if (a === 'listDateStep') { view.listDate = addDays(view.listDate || B(), +el.dataset.n); return render(); }
  if (a === 'listDateGo') { const v = $('#listDate').value; if (!v) return toast('Pick a date.', true); view.listDate = v; return render(); }
  if (a === 'hkRange') return run(async () => { const f = $('#hkFrom').value.trim(), t = $('#hkTo').value.trim() || f; if (!f) throw new Error('Type the first room number.'); const nums = S.config.rooms.map(r => r.no).filter(no => no.localeCompare(f, 'en', { numeric: true }) >= 0 && no.localeCompare(t, 'en', { numeric: true }) <= 0); if (!nums.length) throw new Error('No rooms in that range.'); await op('roomCond', { rooms: nums, cond: el.dataset.cond }); await refresh(); toast(nums.length + ' rooms updated.'); });
  if (a === 'printHk') return printHtml(sheet('Housekeeping Check-off List', hkCheckHtml()));
  if (a === 'rep') { view.rep = el.dataset.rep; view.repLabel = el.dataset.label || ''; view.repStage = 'options'; view.opt = {}; repDefaults(); return render(); }
  if (a === 'repRun') return run(async () => {
    readOpts(); if (view.rep === 'stats') { view.to = view.to || view.from || B(); view.from = view.to; /* one business date, like Choice (PTD and YTD columns are added) */ } view.from = view.from || B(); if (!repFields().some(f => f.k === 'to') || !view.to || view.to < view.from) view.to = view.from;
    if (view.opt.csv) { const r = await buildReport(), base = r.title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase(); downloadCsv(`${base}-${r.date}.csv`, r.csv); return toast('Saved ' + base + '.csv'); }
    view.repStage = 'result'; render(); });
  if (a === 'repBack') { if (view.repStage === 'result') view.repStage = 'options'; else { view.repStage = 'list'; view.rep = ''; } return render(); }
  if (a === 'repCat') { view.repCol = view.repCol || {}; view.repCol[el.dataset.cat] = !view.repCol[el.dataset.cat]; return render(); }
  if (a === 'repAll') { const off = !repCats().every(c => (view.repCol || {})[c[0]]); view.repCol = {}; if (off) repCats().forEach(c => view.repCol[c[0]] = true); return render(); }
  if (a === 'printRep') return printHtml($('#repOut').innerHTML);
  if (a === 'printList') return printList();
  if (a === 'nightAudit') return nightAudit();
  if (a === 'setupTab') { if (!await sdLeave()) return; view.setup = el.dataset.tab; SD = null; return render(); }
  if (a === 'woSeg') { view.woFilter = el.dataset.v; return render(); }
  if (a === 'setupHome') { if (!await sdLeave()) return; view.setup = ''; SD = null; return render(); }
  if (a === 'sdAdd') return sdAdd();
  if (a === 'sdCopy') return sdCopy(+el.dataset.i);
  if (a === 'sdDel') return sdDel(+el.dataset.i);
  if (a === 'rmAdd') return rmAddOpen();
  if (a === 'rmMany') return rmManyOpen();
  if (a === 'rmImport') return rimOpen();
  if (a === 'rmImportGo') return rimGo();
  if (a === 'rmAddGo') return rmAddGo();
  if (a === 'rmManyGo') return rmManyGo();
  if (a === 'rmChg') return rmChgOpen();
  if (a === 'rmChgGo') return rmChgGo();
  if (a === 'setupSave') return setupSave();
  if (a === 'pwSave') return run(async () => { await api('/account/password', { old: $('#pw_old').value, new: $('#pw_new').value }); $('#modal').innerHTML = ''; toast('Password changed.'); });
  if (a === 'userPick') { const u = JSON.parse(el.dataset.u); $('#u_email').value = u.email; $('#u_name').value = u.name; $('#u_title').value = u.title || ''; document.querySelectorAll('#u_access input').forEach(x => { x.checked = x.disabled && x.dataset.active === '1' ? true : (u.access || []).includes(x.value); }); if ([...$('#u_role').options].some(o => o.value === u.role)) $('#u_role').value = u.role; $('#u_on').checked = !u.disabled; permsBox(u.email, $('#u_role').value); return; }
  if (a === 'userPw') return run(async () => { const pw = prompt('New password for ' + el.dataset.name + ' (at least 8 characters).\nTell them the new password; they can change it later in "My password".', ''); if (!pw) return; await api('/account/userPassword', { email: el.dataset.email, password: pw }); toast('New password set for ' + el.dataset.name + '. They were signed out and must use it now.'); });
  if (a === 'userEmail') return run(async () => { const to = prompt('New e-mail address for ' + el.dataset.name + ' (this is what they sign in with):', el.dataset.email); if (!to || to.trim().toLowerCase() === el.dataset.email) return; await api('/account/userEmail', { email: el.dataset.email, newEmail: to.trim() }); render(); toast(el.dataset.name + ' now signs in with ' + to.trim() + '.'); });
  // Owner (Dec 4): "Other hotels" on a person's row: tick the other hotels they may open (same role in each) and save.
  if (a === 'userHotels') { const u = JSON.parse(el.dataset.u), H = (UREG && UREG.hotels) || [];
    $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="uhBox"><div class="mbox sm"><div class="mtitle thin">Hotels ${esc(u.name)} can open</div><p class="hint">Same role in each hotel. They choose the hotel with "Switch hotel" after signing in.</p>${H.map(h => `<label class="chk" style="display:block;margin:6px 0"><input type="checkbox" value="${esc(h.id)}" ${h.current || u.access.includes(h.id) ? 'checked' : ''} ${h.current || !h.active ? 'disabled' : ''}> ${esc(h.name)}${h.current ? ' (this hotel)' : h.active ? '' : ' (turned off)'}</label>`).join('')}<div class="err" id="uh_err"></div><div class="mfoot"><button class="btn" data-act="uhCancel">Cancel</button><button class="btn blue" data-act="uhSave" data-u="${esc(el.dataset.u)}">Save</button></div></div></div>`); return; }
  if (a === 'uhCancel') { const b = $('#uhBox'); if (b) b.remove(); return; }
  if (a === 'uhSave') { const u = JSON.parse(el.dataset.u), access = [...document.querySelectorAll('#uhBox input:checked')].map(x => x.value);
    return run(async () => { try { await api('/account/userSave', { email: u.email, name: u.name, role: u.role, title: u.title, access, accessAll: !!(S.me && S.me.master), disabled: u.disabled }); } catch (e) { $('#uh_err').textContent = e.message; return; } $('#uhBox').remove(); render(); toast(u.name + ' can open ' + access.length + (access.length === 1 ? ' hotel.' : ' hotels.')); }); }
  if (a === 'userToggle') return run(async () => { const u = JSON.parse(el.dataset.u); await api('/account/userSave', { email: u.email, name: u.name, role: u.role, title: u.title, disabled: !u.disabled }); render(); toast(u.disabled ? u.name + ' can sign in again.' : u.name + ' is turned off.'); });
  if (a === 'userSave') return run(async () => { const email = $('#u_email').value.trim(); const r = await api('/account/userSave', { email, name: $('#u_name').value, role: $('#u_role').value, title: $('#u_title').value, ...(document.querySelector('#u_access input') ? { access: [...document.querySelectorAll('#u_access input:checked')].map(x => x.value) } : {}), disabled: !$('#u_on').checked }); const pb = document.querySelectorAll('#u_perms [data-perm]'); if (pb.length && (S.me.role === 'owner' || S.me.master)) { const cn = {}; pb.forEach(x => { cn[x.dataset.perm] = x.checked; }); const pr = await op('permsSave', { email, role: $('#u_role').value, can: cn }); S.perms = pr.perms; }
    render(); if (r.link) linkBox('Login made. Send them their link', r, email); else toast(r.message || 'Login saved.'); });
  if (a === 'shareGo') return run(async () => { const email = $('#sh_email').value.trim(); if (!email) throw new Error('Type the person\'s e-mail address.'); const r = await api('/account/userSave', { email, name: $('#sh_name').value, role: $('#sh_role').value, share: true }); render(); if (r.link) linkBox('Login made. Send them their link', r, email); else toast(r.message || 'Shared.'); });
  if (a === 'accessRemove') return run(async () => { if (!confirm('Take ' + el.dataset.email + ' out of this hotel? Their login stays at their own hotel.')) return; await api('/account/accessRemove', { email: el.dataset.email }); render(); toast('Removed from this hotel.'); });
  if (a === 'userInvite') return run(async () => { const email = $('#u_email').value.trim(); if (!email) throw new Error('Click a login in the list first.'); linkBox('New password link', await api('/account/userInvite', { email }), email); });
  if (a === 'blockNew') return blockNew();
  if (/^cs(Sel|More|Less|Add|Save|Del)$/.test(a)) return csClick(a, el);
  if (a === 'woNew') return woNew(el.dataset.room);
  if (a === 'woAddGo') return woAddGo();
  if (a === 'woDone') return woDone(+el.dataset.id);
  if (a === 'woDoneGo') return woDoneGo(+el.dataset.id, el.dataset.back === '1');
  if (a === 'acGo') { const id = +el.dataset.id; if (!id) return; $('#modal').innerHTML = ''; return run(() => el.dataset.go === 'folio' ? openFolio(id) : openRes(id)); }
  if (a === 'acRun') { $('#modal').innerHTML = ''; return nightAudit(true); }
  if (a === 'acOpen') return run(() => auditCheck(false));
  if (a === 'blockSave') return blockSave();
  if (a === 'blockRemove') return blockBack([el.dataset.id]);
  if (a === 'blockRemoveAll') return blockBack(el.dataset.ids.split(','));
  if (a === 'bkFloor') { blockRead(); const f = $('#b_floor').value; if (!f) return toast('Pick a floor first.', true); const l = S.config.rooms.filter(r => r.floor === f); BK.floor = f; BK.from = l[0].no; BK.to = l[l.length - 1].no; return blockDraw(); }
  if (a === 'recurring') { RC = { src: el.dataset.src === 'fo' ? 'fo' : 'ed' }; return rcDraw(); }
  if (a === 'rcAdd') return rcAdd();
  if (a === 'rcDel') return run(async () => { const r = rcRes(), x = await op('recurRemove', { id: r.id, index: +el.dataset.i }); rcSet(r, x.recur); rcDraw(); });
  if (a === 'rcClose') { const w = $('#rcwin'); if (w) w.remove(); return; }
  if (a === 'grcAdd') { const g = GR.group, amount = toCents($('#gc_amt').value); if (!(amount > 0)) { $('#g_err').textContent = 'Type an amount above zero.'; return; } g.recur = (g.recur || []).concat([{ code: $('#gc_code').value, amount, comment: $('#gc_note').value.trim(), from: $('#gc_from').value || $('#g_arrive').value || g.arrive, to: $('#gc_to').value || $('#g_depart').value || g.depart }]); $('#grRecur').innerHTML = grRecur(); $('#g_err').textContent = ''; return; }
  if (a === 'grcDel') { GR.group.recur.splice(+el.dataset.i, 1); $('#grRecur').innerHTML = grRecur(); return; }
  if (a === 'optRun') return run(async () => { const date = $('#optDate').value || B(); view.optDate = date; const x = await op('optimize', { date }); OPT = { date, plan: x.plan }; optDraw(); });
  if (a === 'optApply') return run(async () => { const x = await op('optimize', { date: OPT.date, apply: true }); $('#modal').innerHTML = ''; OPT = null; await refresh(); toast(x.assigned + (x.assigned === 1 ? ' room' : ' rooms') + ' assigned.'); });
  if (a === 'qlEdit') { QL = qlSaved().filter(k => !tileOff(k)); return qlDraw(); }
  if (a === 'qlUp' || a === 'qlDown') { const i = +el.dataset.i, j = a === 'qlUp' ? i - 1 : i + 1; if (j >= 0 && j < QL.length) [QL[i], QL[j]] = [QL[j], QL[i]]; return qlDraw(); }
  if (a === 'qlRemove') { QL.splice(+el.dataset.i, 1); return qlDraw(); }
  if (a === 'qlAdd') { if (QL.length < 14 && TILES[el.dataset.k]) QL.push(el.dataset.k); return qlDraw(); }
  if (a === 'qlSave') { if (!QL.length) { $('#ql_err').textContent = 'Keep at least one link, or use Reset to default.'; return; } return run(async () => { await op('configSave', { config: { quickLinks: QL } }); $('#modal').innerHTML = ''; QL = null; await refresh(); toast('Quick links saved.'); }); }
  if (a === 'qlReset') return run(async () => { await op('configSave', { config: { quickLinks: [] } }); $('#modal').innerHTML = ''; QL = null; await refresh(); toast('Quick links are back to the default.'); });
  if (a === 'histOpen') return histOpen();
  if (a === 'rwMember') return run(async () => { readForm(); if (ED.r.memberId) return memOpen(ED.r.memberId); rwPick(); });
  if (a === 'rwPick') return rwPick();
  if (a === 'rwClose') { const w = $('#rwwin'); if (w) w.remove(); return; }
  if (a === 'rwUse' || a === 'rwChoose') return run(() => rwLink(el.dataset.id));
  if (a === 'rwEnroll') return rwEnroll();
  if (a === 'rwRemove') return run(rwUnlink);
  if (a === 'memNew') return run(() => memOpen(0));
  if (a === 'memOpen') return run(() => memOpen(el.dataset.id));
  if (a === 'memClose') { const w = $('#memwin'); if (w) w.remove(); return; }
  if (a === 'memSave') return memSave();
  if (a === 'memAdjust') return memAdjust();
  if (a === 'memSort') { const c = el.dataset.col, s = view.memSort || { col: 'number', dir: 'asc' }; view.memSort = s.col === c && s.dir === 'asc' ? { col: c, dir: 'desc' } : { col: c, dir: 'asc' }; return render(); }
  if (a === 'askYes') { ciAmen = !!($('#ci_amen') && $('#ci_amen').checked); if ($('#mk_ask')) MKEYASK = $('#mk_ask').value.trim(); return askDone(true); }
  if (a === 'askNo') return askDone(false);
  if (a === 'impOpen') return impOpen();
  if (a === 'impClose') { const w = $('#imp'); if (w) w.remove(); return; }
  if (a === 'impCheck') return impShow(impParse());
  if (a === 'impGo') return impGo();
});
document.addEventListener('change', e => {
  if (e.target.id === 'u_role') permsBox($('#u_email') && $('#u_email').value, e.target.value);   // Setup > Logins: a new role starts with that role's switches
  if (e.target.closest && e.target.closest('.ckl')) { const box = e.target.closest('.ckl'), all = box.querySelector('label.all input');   // "All" and the other boxes exclude each other
    if (e.target === all && all.checked) box.querySelectorAll('input').forEach(c => { if (c !== all) c.checked = false; });
    else if (e.target !== all && e.target.checked) all.checked = false;
    if (![...box.querySelectorAll('input')].some(c => c.checked)) all.checked = true; return; }
  if (ED && ED.mode !== 'edit' && ['r_payType', 'r_guarantee'].includes(e.target.id) && $('#cashWrap')) { readForm(); const w = $('#cashWrap'), on = isCashPay(ED.r); if (on && !$('#cashBox')) w.innerHTML = cashBox(stayCalc(ED.r).est); else if (!on) w.innerHTML = ''; }
  if ((e.target.id === 'p_code' || e.target.id === 'p_rfTo') && $('#txPage')) payPageRows();
  if (e.target.id === 'p_fee') payFeeCalc();
  if (e.target.id === 'im_rm') return rimPreview();
  const t = e.target; if (t.id === 'rm_floor') t.dataset.t = '1';
  if (t.dataset.hk) return run(async () => { await op('hkSet', { room: t.dataset.room, [t.dataset.hk]: t.type === 'checkbox' ? t.checked : t.value }); S.roomstate[t.dataset.room] = { ...(S.roomstate[t.dataset.room] || {}), [t.dataset.hk]: t.type === 'checkbox' ? t.checked : t.value }; });
  if (t.dataset.shareRole) return run(async () => { await api('/account/accessRole', { email: t.dataset.shareRole, role: t.value }); toast('Saved. They will see the new role next time they open this hotel.'); });
  if (t.id === 'dnrHotel') { view.dnrHotel = t.value; return render(); }
  if (t.id === 'dnrCat') { view.dnrCat = t.value; return render(); }
  if (t.id === 'woFilter') { view.woFilter = t.value; return render(); }
  if (t.id === 'tapeDate' && t.value) { view.tapeStart = t.value; return render(); }
  if (t.id === 'tapeFloor' || t.id === 'hkFloor') { view.floor = t.value; return render(); }
  if (t.id === 'hkDirty') { view.hkDirty = t.checked; return render(); }
  if (t.id === 'optDate') { view.optDate = t.value; return; }
  if (t.id === 'ffToEnd' && FO) { FO.ffToEnd = t.checked; return; }
  if (t.dataset && t.dataset.ffrate && FO && FO.future) { const id = FO.res.id, on = t.dataset.ffrate, v = toCents(t.value); if (!Number.isFinite(v) || v < 0) { toast('Type the rate as a number, like 48.44.'); return drawFolio(); }
    return run(async () => { const j = await api('/op', { op: 'nightRateSet', a: { id, on, rate: v, toEnd: !!FO.ffToEnd } }); if (FO && FO.res.id === id) { FO.future = j; try { S = await api('/state'); const rr = S.res.find(x => x.id === id); if (rr && FO && FO.res.id === id) Object.assign(FO.res, { rate: rr.rate, rates: rr.rates, history: rr.history || FO.res.history }); } catch (e) {} drawFolio(); toast('Rate changed. The night audit will post the new rate.'); } }); }
  if (t.id === 'p_code') return rwPostToggle();
  if (/^b_(from|to|floor)$/.test(t.id)) return blockSync();
  if (t.closest && t.closest('.rform')) { readOpts(); if (t.id === 'repFrom') fillShiftUsers(); return; }
  resFieldChanged(t.id);
});
document.addEventListener('input', e => { if (e.target.id === 'p_amt') delete e.target.dataset.auto; if (e.target.id === 'cb_got') cashCalc(); if (e.target.id === 'p_got' || (e.target.id === 'p_amt' && $('#p_got'))) folioCashCalc(); if (e.target.id === 'p_amt') payFeeCalc(); if (e.target.id === 'r_dob') { const n = $('#r_dobNote'); if (n) n.innerHTML = dobNote(e.target.value); } if (e.target.id === 'im_text') return rimPreview(); if (e.target.id === 's_cancelHours') { const ta = $('#s_cancelText'), h = e.target.value.trim(); if (ta && /^\d+$/.test(h) && ta.value.trim() === ta.dataset.def) { ta.value = defaultCancel(h); ta.dataset.def = ta.value; } } if (e.target.id === 'codeQ') { const q = e.target.value.toLowerCase(); document.querySelectorAll('#sdForm tr[data-i]').forEach(tr => { const t = [...tr.querySelectorAll('[data-f=code],[data-f=name]')].map(x => x.value).join(' ').toLowerCase(); tr.hidden = !!q && !t.includes(q); }); } if (['rc_from', 'rc_to', 'rc_do', 'rc_type'].includes(e.target.id)) rmChgPreview(); if (e.target.id === 'rm_no' && $('#rm_floor') && !$('#rm_floor').dataset.t) { const d = (/[1-9]/.exec(e.target.value) || [''])[0]; $('#rm_floor').value = d && +d >= 1 ? d : ''; } if (e.target.id === 'rm_from' || e.target.id === 'rm_to') rmPreview(); if (e.target.id === 'rw_q') rwSearchDraw(e.target.value); if (e.target.id === 'p_pts') rwPostVal(); if (ED && ['r_last', 'r_first', 'r_guestId', 'r_phone'].includes(e.target.id)) rwRowUpdate(); if (e.target.id === 'g_cutoff' && $('#g_cm_fixed')) $('#g_cm_fixed').checked = true; if (e.target.id === 'g_cutoffDays' && $('#g_cm_roll')) $('#g_cm_roll').checked = true; if (e.target.id === 'imp_txt' && $('#imp_out')) $('#imp_out').innerHTML = ''; if (e.target.id === 'scanTxt' && !scanState.manual) { clearTimeout(scanState.t); scanState.t = setTimeout(scanRead, 400); } if (['r_last', 'r_first', 'r_guestId', 'r_dob'].includes(e.target.id)) dnrBanUpdate(); if (e.target.closest && e.target.closest('.rform')) readOpts(); if (e.target.id === 'q') { view.q = e.target.value; render(); } if (e.target.id === 'repSearch') { view.repQ = e.target.value; repFilter(); } });
document.addEventListener('focusout', e => { if (ED && ['r_last', 'r_first', 'r_phone', 'r_guestId'].includes(e.target.id)) histLoad(); if (e.target.id === 'scanTxt' && !scanState.manual) setTimeout(() => { const t = $('#scanTxt'); if (t && !scanState.manual) t.focus(); }, 0); });   // the scanner types into this box, so keep it focused
document.addEventListener('mousemove', () => { const h = $('header'); if (h && h.classList.contains('nohover')) h.classList.remove('nohover'); });
const doFind = q => run(async () => { view.findQ = String(q || '').trim(); { const f = view.findQ ? await api('/find?q=' + encodeURIComponent(view.findQ)) : { list: [], profiles: [] }; view.found = f.list; view.foundProfiles = f.profiles || []; } view.name = 'find'; render(); });
window.addEventListener('scroll', () => condMenuClose(), true); window.addEventListener('resize', () => condMenuClose());
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.band [data-nav], .availrow [data-nav]')) { e.preventDefault(); return e.target.click(); }   // the home numbers work from the keyboard too
  if ($('#condmenu')) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return condMenuClose(true); }
    if (e.key === 'Tab') return condMenuClose();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const it = [...document.querySelectorAll('#condmenu .cmi')], n = it.indexOf(document.activeElement); return it[(n + (e.key === 'ArrowDown' ? 1 : -1) + it.length) % it.length].focus(); }
  }
  if (e.key === 'Enter' && (e.target.id === 'find' || e.target.id === 'find2')) return doFind(e.target.value);
  if (e.key === 'Enter' && /^gs_(first|last|phone|email)$/.test(e.target.id)) return run(guestFind);
  if (e.key === 'Enter' && e.target.id === 'listDate' && e.target.value) { view.listDate = e.target.value; return render(); }
  if (e.key === 'Enter' && e.target.id === 'roomJump') { const no = e.target.value.trim(); if (!no) return; const g = S.res.find(r => r.status === 'inhouse' && String(r.room).toLowerCase() === no.toLowerCase()); if (!g) return toast('Nobody is checked in to room ' + no, true); e.target.value = ''; return run(() => openRes(g.id)); }
  if (e.key === 'Escape' && $('#modal').innerHTML && !$('#linkTxt')) { if ($('#ask')) askDone(false); else if ($('#kcm')) kEsc(); else if ($('#memwin')) $('#memwin').remove(); else if ($('#rwwin')) $('#rwwin').remove(); else if ($('#scan')) scanClose(); else if ($('#rcwin')) $('#rcwin').remove(); else if ($('#hist')) $('#hist').remove(); else if ($('#imp')) $('#imp').remove(); else { uxWizQuit(); $('#modal').innerHTML = ''; ED = null; FO = null; } }
});
// Keep every front-desk screen current: other computers' changes show up within 20 seconds.
// The check fetches the state and redraws ONLY when something really changed on the server (another computer, the night audit, a booking
// from the website). It used to redraw every time, which staff saw as "the page refreshes on its own": the Tape Chart jumped back to its
// first room, highlighted text was dropped, an open menu closed, all for nothing.
// Not while a Setup page or the Online selling screen is open (holdsWork). Those pages hold what the manager typed, added or checked until
// Save, and a redraw loads them again from the server: an unsaved Cancellation Tiers line, a typed Stay Rules number, a checked Import Data
// file and typed Online booking settings were silently lost. The Card Terminal page is the one exception: it is redrawn every time,
// because it reads its own data and that is how a helper shows as "Connected" while it is being paired (its unsaved rows are in K.terms).
const stateSig = s => { const o = { ...s }; delete o.at; return JSON.stringify(o); };   // "at" is the server's clock: it is different in every answer
const autoBusy = () => !S || M || !!$('#modal').innerHTML || document.visibilityState !== 'visible' || !!(document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName));
// Screens that hold unsaved work outside a window. A redraw loads them again from the server, so the check leaves them alone: every Setup
// page except Card Terminal, and Online selling except its two plain lists (Booking requests, Channel bookings).
const holdsWork = () => (view.name === 'setup' && !!view.setup && view.setup !== 'card') || (view.name === 'channels' && typeof CHN !== 'undefined' && !['req', 'cb'].includes(CHN.tab) && !(CHN.tab === 'rooms' && !(CHN.ticked && CHN.ticked.size)));
async function autoRefresh() {
  if (autoBusy() || holdsWork()) return;
  try {
    const s = await api('/state');
    if (autoBusy() || holdsWork()) return;   // a window was opened or typing started while the answer was on its way: leave the screen alone, the next check catches up
    const always = view.name === 'setup' && view.setup === 'card';   // Card Terminal reads its own data: drawn every time
    if (!always && stateSig(s) === stateSig(S)) return;   // nothing changed: do not touch the screen
    S = s; if (typeof offSave === 'function') offSave(S); if (!view.tapeStart) view.tapeStart = addDays(S.config.bdate, -1); render();
  } catch (e) { if (e.offline) return; if (e.status === 401 || e.status === 403) { S = null; showLogin(e.status === 403 ? e.message : ''); } }
}
setInterval(autoRefresh, 20000);
// After each release every open screen moves to the new version by itself (owner, Dec 4: people stayed on the old screens).
// Every 2 minutes, and when the tab comes back, the page asks the server for index.html and compares its ?v= tag with the one
// this page loaded. A newer one: the page reloads at once when nothing is open; while a window is open or a Setup page holds
// typed work, a bar says so and the reload happens as soon as it is closed (at the latest after 30 minutes). The sign-in stays.
const MY_V = ((document.querySelector('script[src*="app.js?v="]') || {}).src || '').replace(/.*[?&]v=([\w.-]+).*/, '$1');
let newV = '', newVAt = 0, lastVCheck = 0;
const verReload = () => { const u = new URL(location.href); u.searchParams.set('_v', newV); location.replace(u.toString()); };
async function verCheck(force) {
  if (!MY_V || (!force && Date.now() - lastVCheck < 120000)) return; lastVCheck = Date.now();
  if (!newV) { try { const t = await (await fetch(location.pathname + '?_vc=' + Date.now(), { cache: 'no-store' })).text(), m = t.match(/app\.js\?v=([\w.-]+)/); if (m && m[1] !== MY_V) { newV = m[1]; newVAt = Date.now(); } } catch (e) { return; } }
  if (!newV) return;
  const busy = !!$('#modal').innerHTML || holdsWork() || !!(document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName));
  if (!busy || Date.now() - newVAt > 30 * 60000) return verReload();
  if (!$('#verBar')) document.body.insertAdjacentHTML('beforeend', '<div id="verBar" role="status">Hotel Desk was updated. The screen switches to the new version as soon as you save and close this window.</div>');
}
setInterval(() => { verCheck(false); if (newV) verCheck(true); }, 20000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') verCheck(true); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoRefresh(); });   // back on this tab: catch up now instead of up to 20 seconds later
/* ---------- the browser's Back / Forward button (owner, Dec 8: Back left Hotel Desk for the website home page) ----------
   Hotel Desk is one page, so the browser had nothing to go back to. Now every screen change and every opened window (the Reservation page, Folio, wizard,
   pop-ups: everything drawn into #modal) is one history entry (history.pushState). Back closes the window, or goes to the screen before; Forward goes on.
   The entry carries a short snapshot of the screen (view.name, Setup page, report and its stage, dates: never a guest name) and the URL shows only the screen
   name (#inhouse, #reports/inhouse), so a reload stays on the same screen. Nothing is added for the 20-second refresh, sorting, typing or filtering: only
   the screen "key" (hbKey) and "a window is open" count. Sign-in, sign-out, switching hotel and the master's "open hotel" REPLACE the first entry (hbFresh).
   The first screen after sign-in is the bottom of the stack: Back there leaves the app as usual. Window entries have m:1; b is the screen key below them. */
const HB = { e: '', fresh: true, pending: false, tm: 0 };
const hbFresh = () => { HB.fresh = true; };
const hbKey = () => { const n = view.name; return n + (n === 'setup' ? '/' + (view.setup || '') : '') + (n === 'reports' ? '/' + (view.rep || '') + '/' + (view.repStage || '') : ''); };
const hbOpen = () => { const m = document.getElementById('modal'); return !!(m && m.children.length); };
const hbSnap = () => { const o = {}; for (const k of ['name', 'setup', 'rep', 'repLabel', 'repStage', 'from', 'to', 'listDate']) if (typeof view[k] === 'string') o[k] = view[k]; try { o.opt = JSON.parse(JSON.stringify(view.opt || {})); } catch (e) { o.opt = {}; } return o; };
const hbUrl = () => '#' + [view.name, view.name === 'setup' && view.setup, view.name === 'reports' && view.rep].filter(Boolean).join('/').replace(/[^a-zA-Z0-9_\/-]/g, '');
const hbWait = () => { HB.pending = true; clearTimeout(HB.tm); HB.tm = setTimeout(() => { HB.pending = false; hbSync(); }, 1500); };
const hbBackNow = () => { hbWait(); history.back(); };
function hbSync() {
  if (!S || HB.pending) return;
  const key = hbKey(), open = hbOpen(), mk = (m, b, i) => ({ hd: 1, e: HB.e, k: key, v: hbSnap(), m, b, i });
  let st = history.state;
  if (!st || !st.hd || HB.fresh) {   // first screen of a sign-in: replaces the entry that is there, so Back leaves the app from here
    HB.fresh = false; HB.e = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    history.replaceState(mk(0, key, 0), '', hbUrl()); st = history.state;
  }
  if (!st.m) {
    if (key !== st.k) history.pushState(mk(open ? 1 : 0, st.k, st.i + 1), '', hbUrl());     // a new screen (a window may open with it)
    else if (open) history.pushState(mk(1, key, st.i + 1), '', hbUrl());                    // a window opened on this screen
  } else if (open) {
    if (key !== st.k) history.replaceState({ ...mk(1, st.b, st.i) }, '', hbUrl());           // the screen behind the window changed: same entry, new screen
  } else if (st.b === st.k && key === st.k) hbBackNow();                                       // the window closed itself: take its entry off the stack
  else history.replaceState(mk(0, key, st.i), '', hbUrl());                                    // closed and went to another screen: the entry becomes that screen
}
// What Back does to a window that is open: the same as the Escape key (the top pop-up first), plus the one question the Home button asks about a payment being typed.
function hbClose() {
  const m = document.getElementById('modal');
  if ($('#rcScreen') || $('#linkTxt')) return false;   // the recovery code and e-mailed link boxes close only with their own button
  if ($('#txPage') && m.children.length === 1 && $('#p_got') && $('#p_got').value.trim() && !confirm('Leave this payment without saving it?')) return false;
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true;
}
function hbRestore(v) {
  for (const k of ['name', 'setup', 'rep', 'repLabel', 'repStage', 'from', 'to', 'listDate']) view[k] = typeof v[k] === 'string' ? v[k] : '';
  view.opt = v.opt && typeof v.opt === 'object' ? JSON.parse(JSON.stringify(v.opt)) : {}; view.q = ''; view.listSort = null;
  if ($('#sdForm') && sdDirty()) { SDK = SD; if (!(view.name === 'setup' && view.setup === SD.page)) toast((SETUP_NAMES[SD.page] || 'Your changes') + ': not saved yet. Open that page again to finish.', true); } SD = null;
  render(); window.scrollTo(0, 0);
}
window.addEventListener('popstate', e => {
  const st = e.state;
  if (HB.pending) { HB.pending = false; clearTimeout(HB.tm); return hbSync(); }   // the step back that the app asked for itself
  if (!S || !st || !st.hd) return;
  if (st.e !== HB.e) return hbBackNow();                                             // an entry of an earlier sign-in or hotel: keep going back
  if (hbOpen()) {
    if (!hbClose()) return hbSync();                                                 // the window said no (payment being typed): the entry is put back
    if (hbOpen() && st.k !== hbKey()) { uxWizQuit(); $('#modal').innerHTML = ''; ED = null; FO = null; CO = null; GR = null; }
  } else if (st.m) return hbBackNow();                                               // Forward onto a window that is closed now: not reopened, step back again
  if (!st.m && st.k !== hbKey()) hbRestore(st.v || { name: 'home' });
  hbSync();
});
// The Back button of the Hotel Desk Android app (MainActivity.onBackPressed asks this first): true = handled by going one step back in the history.
function hbBack() { const st = history.state; if (!S || HB.pending || !st || !st.hd || st.e !== HB.e || !(st.i > 0)) return false; history.back(); return true; }
document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[href="#"]'); if (a && !e.defaultPrevented) e.preventDefault(); });   // an empty "#" link would add a history entry of its own
document.addEventListener('DOMContentLoaded', () => {
  new MutationObserver(() => hbSync()).observe(document.getElementById('modal'), { childList: true });
  const st = history.state;
  if (st && st.hd) {   // a reload: the entry keeps the screen
    HB.e = st.e; HB.fresh = false; for (const k of ['name', 'setup', 'rep', 'repLabel', 'repStage', 'from', 'to', 'listDate']) if (typeof (st.v || {})[k] === 'string') view[k] = st.v[k]; if (st.v && st.v.opt) view.opt = st.v.opt;
    if (st.m) hbBackNow();   // a window cannot come back after a reload: drop its entry
  } else { const h = (location.hash || '').slice(1).split('/')[0]; try { if (/^[a-z]+$/.test(h) && typeof VIEWS()[h] === 'function') view.name = h; } catch (e) { /* the screens are not all loaded: stay on Home */ } }
});
// Start when every script (aicheckin.js, assistant.js, phone.js ...) has loaded: the first screen uses their helpers.
document.addEventListener('DOMContentLoaded', () => refresh().then(() => { if (typeof phSaveSession === 'function') phSaveSession(); }).catch(async e => { if (e.status === 401 && typeof phClearSession === 'function') phClearSession(); if (e.status === 401 && await tryTrivedi()) { if (typeof phSaveSession === 'function') phSaveSession(); return; } showLogin(e.status === 403 ? e.message : ''); }));   // the apps keep both sign-ins (Hotel Desk and Trivedi account) each time Hotel Desk opens

// A click on the dark area around a window closes it, the same as pressing Escape (the press AND the release must both be outside, so dragging a text selection out of a box does not close it).
let bdDown = null; document.addEventListener('mousedown', e => { bdDown = e.target.classList && e.target.classList.contains('mback') ? e.target : null; }, true);
document.addEventListener('click', e => { const t = e.target; if (!bdDown || t !== bdDown || !t.classList.contains('mback')) { bdDown = null; return; } bdDown = null; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });

/* ---------- Do Not Rent: a big red stop sign before renting to a listed guest ----------
   msg is the server's 428 text ("DO NOT RENT: name. Reason: ... Added by ... Continue anyway?"). Resolves true only for "Rent anyway". */
function dnrAlert(msg) {
  return new Promise(done => {
    const old = $('#dnrStop'); if (old) old.remove();
    const body = String(msg || '').replace(/^DO NOT RENT:\s*/i, '').replace(/\s*Continue anyway\?\s*$/i, '');
    $('#modal').insertAdjacentHTML('beforeend', `<div class="mback dnrstopbk" id="dnrStop"><div class="mbox sm dnrstop" role="alertdialog" aria-labelledby="dnrStopT" aria-describedby="dnrStopM">
      <div class="dnrsign" aria-hidden="true">🚫</div><div class="dnrstopt" id="dnrStopT">DO NOT RENT</div>
      <p class="dnrstopm" id="dnrStopM">${esc(body)}</p><p class="hint">This guest is on your Do Not Rent list. Do not give them a room unless a manager says it is OK.</p>
      <div class="mfoot"><button type="button" class="btn" id="dnrAnyway">Rent anyway</button><button type="button" class="btn red" id="dnrNo">Do not rent</button></div></div></div>`);
    const box = $('#dnrStop'), fin = v => { box.remove(); document.removeEventListener('keydown', key, true); done(v); };
    const key = e => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); fin(false); } };
    document.addEventListener('keydown', key, true);
    $('#dnrNo').onclick = () => fin(false);
    $('#dnrAnyway').onclick = () => { if (confirm('Rent to this guest anyway? This is written on the reservation.')) fin(true); };
    box.addEventListener('click', e => { if (e.target === box) { e.stopPropagation(); } });
    setTimeout(() => { const b = $('#dnrNo'); if (b) b.focus(); }, 30);
  });
}

/* ---------- Where people get stuck (owner, Dec 9): small counts for the owner's "Learning" screen (cloud/src/hotel-learn.js, recordUx) ----------
   Only: the screen name, a red message or error the screen showed (the server masks numbers, e-mails and guest names before keeping it),
   a New Reservation / Walk-In closed half way (which step), BACK used, screens opened. Never what was typed in a box, never who. Sent once a minute. */
const UXQ = new Map(); let uxLastScreen = '';
function uxWiz() { return ED && ED.mode === 'walkin' ? 'Walk-In' : 'New Reservation'; }
function uxPlace() {
  if (ED) return ED.mode === 'edit' ? 'Reservation window' : uxWiz() + ' step ' + ED.step;
  if (typeof FO !== 'undefined' && FO) return 'Guest Folio';
  return (view && view.name) || 'sign-in';
}
function uxNote(kind, place, msg) {
  try {
    if (kind === 'screen') { if (place === uxLastScreen) return; uxLastScreen = place; }
    if (kind === 'err' && !String(msg || '').trim()) return;
    const k = JSON.stringify([kind, String(place || '').slice(0, 40), kind === 'err' ? String(msg).slice(0, 160) : '']); UXQ.set(k, (UXQ.get(k) || 0) + 1);
    if (UXQ.size > 120) uxSend();
  } catch (e) { /* counting never bothers the desk */ }
}
// The window is closed before the reservation is booked: count it with the step it was on.
function uxWizQuit() { if (ED && ED.mode !== 'edit' && !ED.saved) uxNote('cancel', uxWiz() + ' step ' + ED.step); }
function uxSend(leaving) {
  if (!S || !UXQ.size) return; const ev = [...UXQ.entries()].slice(0, 60).map(([k, n]) => [...JSON.parse(k), n]); for (const [k] of [...UXQ.entries()].slice(0, 60)) UXQ.delete(k);
  try { fetch('/hotel/api/ux', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ev }), keepalive: !!leaving }).catch(() => {}); } catch (e) { /* offline */ }
}
setInterval(uxSend, 60e3);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') uxSend(true); });
