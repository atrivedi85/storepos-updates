// Hotel Desk: keeps working when the hotel's internet is down (Dec 20 2026). Rules live in offcore.js (tested); this file does the storing and the screens.
//  - After every good /state answer a small copy is kept on the device (IndexedDB). Guest names yes; never card numbers, ID numbers, phone, e-mail or money.
//  - Internet gone: a bar says "Offline — showing the last saved copy from 10:42 AM". Room board, In house, Arrivals and Departures are shown read-only.
//  - Room-status changes (and housekeeping damage reports) wait in a list on the device and are sent when the connection returns. If the server already has a
//    newer change for that room, the server wins and the person is told. Check-in, payments and editing say "needs the internet".
//  - sw.js keeps the app files so the page itself opens without internet (browser and Android app).
'use strict';
const OFFS = { down: false, savedAt: 0, q: [], notes: [], busy: false, board: false, snap: null, tab: 'rooms', lastSave: 0, probe: 0 };
const OFF_QUEUEABLE = ['roomCond', 'hkMark', 'hkDamageAdd'];
/* ---- storage (IndexedDB; plain memory if the browser has none) ---- */
let offDbP = null;
const offDb = () => offDbP || (offDbP = new Promise((res, rej) => { try { if (!window.indexedDB) return rej(new Error('none')); const r = indexedDB.open('hotel-desk-offline', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } }));
const offGet = k => offDb().then(d => new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); })).catch(() => undefined);
const offPut = (k, v) => offDb().then(d => new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); if (v === undefined) t.objectStore('kv').delete(k); else t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); })).catch(() => {});
const offReady = offGet('queue').then(q => { if (Array.isArray(q)) OFFS.q = q; });
const offSaveQ = () => offPut('queue', OFFS.q);
/* ---- the saved copy ---- */
function offSave(state) {
  if (!state || !state.config || !window.HDOff) return; const now = Date.now(); OFFS.savedAt = now;
  if (now - OFFS.lastSave < 30000) return; OFFS.lastSave = now;
  try { offPut('snap', HDOff.slim(state, now)); } catch (e) { /* the copy is a convenience */ }
}
async function offClear() { OFFS.q = []; OFFS.snap = null; OFFS.notes = []; await offPut('snap', undefined); await offPut('queue', undefined); offBar(); }
/* ---- the bar ---- */
function offBar() {
  let el = document.getElementById('offbar'); const n = HDOff.pending(OFFS.q), show = OFFS.down || n > 0 || OFFS.notes.length;
  if (!show) { if (el) el.remove(); document.body.classList.remove('offline'); return; }
  if (!el) { el = document.createElement('div'); el.id = 'offbar'; el.setAttribute('role', 'status'); document.body.prepend(el); }
  document.body.classList.add('offline');
  const head = OFFS.down ? HDOff.bannerText(OFFS.savedAt || Date.now(), n) : (n ? 'Back online — sending ' + HDOff.pendingText(n).replace(' waiting to send', '') + '…' : '');
  el.className = OFFS.down ? 'down' : 'up';
  el.innerHTML = (head ? '<div class="offl">' + (OFFS.down ? '<span class="offdot"></span>' : '') + esc(head) + '</div>' : '') + OFFS.notes.map((x, i) => '<div class="offn">' + esc(x) + ' <button type="button" data-off="dismiss" data-i="' + i + '">OK</button></div>').join('');
}
/* ---- the connection ---- */
function offDown() { if (!OFFS.down) { OFFS.down = true; if (!OFFS.savedAt && S) OFFS.savedAt = Date.now(); clearInterval(OFFS.probe); OFFS.probe = setInterval(offProbe, 8000); } offBar(); }
function offUp() { if (!OFFS.down) return; OFFS.down = false; clearInterval(OFFS.probe); offBar(); offFlush(); }
const offIsDown = () => OFFS.down;
async function offProbe() { try { await fetch('/hotel/api/auth/whoami', { cache: 'no-store' }); offUp(); } catch (e) { /* still down */ } }
window.addEventListener('online', () => { if (OFFS.down) offProbe(); });
window.addEventListener('offline', () => { offDown(); });
/* ---- changes waiting to be sent ---- */
const offStamp = st => Math.max(+(st || {}).markAt || 0, +(st || {}).cleanAt || 0, +(st || {}).dirtyAt || 0);
function offQueueable(name) { return OFF_QUEUEABLE.includes(name); }
function offNeedsNet(name) { const e = new Error('You are offline. This needs the internet. Room status and damage reports can still be saved; they are sent when the connection comes back.'); e.offline = true; return e; }
// Called by op() in app.js: returns an answer when the change was put in the waiting list, nothing otherwise.
async function offQueue(name, a) {
  await offReady; const user = (S && S.me && S.me.email) || (OFFS.snap && OFFS.snap.me && OFFS.snap.me.email) || '', now = Date.now(), rs = (S && S.roomstate) || (OFFS.snap && OFFS.snap.roomstate) || {};
  if (name === 'hkDamageAdd') OFFS.q = HDOff.mergeQueue(OFFS.q, { kind: 'damage', room: a.room, note: a.note || '', photo: a.photo || '', thumb: a.thumb || '', at: now, user });
  else {
    const list = name === 'roomCond' ? (a.rooms || []).map(no => [no, a.cond === 'D' ? 'dirty' : 'clean']) : [[a.room, a.status]];
    for (const [room, status] of list) { const st = rs[room]; OFFS.q = HDOff.mergeQueue(OFFS.q, { kind: 'mark', room, status, base: HDOff.statusOf(st), seen: offStamp(st), at: now, user }); }
  }
  await offSaveQ(); if (S) S.roomstate = HDOff.applyToRoomstate(S.roomstate, OFFS.q); if (OFFS.snap) OFFS.snap.roomstate = HDOff.applyToRoomstate(OFFS.snap.roomstate, OFFS.q);
  offBar(); if (OFFS.board) offDrawBoard(); else if (S && typeof render === 'function') render();
  return { ok: true, queued: true };
}
async function offFlush() {
  await offReady; if (!OFFS.q.length && OFFS.board && !OFFS.down) { location.reload(); return; } if (OFFS.busy || !OFFS.q.length) { offBar(); return; } OFFS.busy = true; const me = (S && S.me && S.me.email) || '', told = []; let sent = 0, stop = false;
  try {
    for (const it of OFFS.q.slice()) {
      if (it.user && me && it.user !== me) continue;   // somebody else's change waits for that person
      try {
        const body = it.kind === 'damage' ? { op: 'hkDamageAdd', a: { room: it.room, note: it.note, photo: it.photo, thumb: it.thumb } } : { op: 'hkMark', a: { room: it.room, status: it.status, seen: it.seen, queued: true } };
        const r = await api('/op', body); sent++;
        if (r.applied === false) told.push(HDOff.conflictText({ room: it.room, status: r.status, by: r.by, at: r.at }, it.status));
      } catch (e) {
        if (e.offline || e.status === 401 || !e.status) { stop = true; break; }   // no connection or signed out: keep the rest for later
        told.push('Room ' + it.room + ': this change could not be saved (' + e.message + ')');
      }
      OFFS.q = OFFS.q.filter(x => x !== it); await offSaveQ(); offBar();
    }
  } finally { OFFS.busy = false; }
  if (told.length) OFFS.notes.push(...told);
  if (sent && !told.length) toast(sent + (sent === 1 ? ' change was' : ' changes were') + ' sent.');
  offBar();
  if (!stop && (sent || told.length)) { if (OFFS.board) location.reload(); else if (S) { try { await refresh(); } catch (e) { /* the next check catches up */ } } }
  else if (!stop && OFFS.board) location.reload();
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-off]'); if (!b) return; const k = b.dataset.off;
  if (k === 'dismiss') { OFFS.notes.splice(+b.dataset.i, 1); offBar(); }
  else if (k === 'tab') { OFFS.tab = b.dataset.tab; offDrawBoard(); }
  else if (k === 'room') offRoomMenu(b.dataset.room);
  else if (k === 'set') { document.getElementById('modal').innerHTML = ''; offQueue('hkMark', { room: b.dataset.room, status: b.dataset.status }); }
  else if (k === 'close') document.getElementById('modal').innerHTML = ''; else if (k === 'retry') offProbe(); });
/* ---- when the page cannot reach the server ---- */
// Called by refresh() in app.js when the server cannot be reached. true = handled (a saved copy is on the screen).
async function offFallback() {
  await offReady;
  if (S) { S.roomstate = HDOff.applyToRoomstate(S.roomstate, OFFS.q); render(); offBar(); return true; }
  const snap = await offGet('snap'); if (!snap || !HDOff.fresh(snap, Date.now())) return false;
  OFFS.savedAt = snap.savedAt; OFFS.down = true; clearInterval(OFFS.probe); OFFS.probe = setInterval(offProbe, 8000);
  if (snap.full) { S = snap.full; S.roomstate = HDOff.applyToRoomstate(S.roomstate, OFFS.q); if (!view.tapeStart) view.tapeStart = S.config.bdate; render(); offBar(); return true; }
  OFFS.snap = snap; snap.roomstate = HDOff.applyToRoomstate(snap.roomstate, OFFS.q); OFFS.board = true; offDrawBoard(); offBar(); return true;
}
/* ---- the read-only board (desk, manager, owner) ---- */
const offName = r => (r.last || '') + (r.first ? ', ' + r.first : '');
function offRoomMenu(no) {
  const s = OFFS.snap, st = (s.roomstate || {})[no] || {}, now = HDOff.statusOf(st);
  document.getElementById('modal').innerHTML = '<div class="mback"><div class="mbox sm offmenu"><h3>Room ' + esc(no) + ' is ' + esc(HDOff.WORD[now]) + '</h3><p class="hint">Saved on this device and sent when the internet is back.</p>'
    + ['dirty', 'cleaning', 'clean', 'inspected'].map(k => '<button type="button" class="offbtn ' + k + (k === now ? ' on' : '') + '" data-off="set" data-room="' + esc(no) + '" data-status="' + k + '">' + HDOff.WORD[k] + '</button>').join('') + '<button type="button" class="btn" data-off="close">Cancel</button></div></div>';
}
function offDrawBoard() {
  const s = OFFS.snap; if (!s) return; const bd = s.hotel.bdate, res = s.res || [], byRoom = {}; for (const r of res) if (r.status === 'inhouse' && r.room) byRoom[r.room] = r;
  const blocked = no => (s.blocks || []).some(b => b.room === no && b.start <= bd && bd <= b.end);
  const inh = res.filter(r => r.status === 'inhouse').sort((a, b) => String(a.room).localeCompare(String(b.room), 'en', { numeric: true }));
  const arr = res.filter(r => r.status === 'reserved' && r.arrive === bd), dep = res.filter(r => r.status === 'inhouse' && r.depart <= bd);
  const tabs = [['rooms', 'Rooms'], ['inhouse', 'In house (' + inh.length + ')'], ['arrivals', 'Arrivals (' + arr.length + ')'], ['departures', 'Departures (' + dep.length + ')']];
  const row = (r, extra) => '<tr><td><b>' + esc(r.room || '—') + '</b></td><td>' + esc(offName(r)) + '</td><td>' + esc(r.type || '') + '</td><td>' + esc(extra) + '</td></tr>';
  let body = '';
  if (OFFS.tab === 'rooms') {
    const floors = [...new Set(s.rooms.map(r => r.floor || ''))].sort();
    body = floors.map(f => '<div class="offfl">' + (f ? 'Floor ' + esc(f) : 'Rooms') + '</div><div class="offgrid">' + s.rooms.filter(r => (r.floor || '') === f).map(r => { const st = (s.roomstate || {})[r.no] || {}, k = HDOff.statusOf(st), g = byRoom[r.no];
      return '<button type="button" class="offroom ' + k + '" data-off="room" data-room="' + esc(r.no) + '"><b>' + esc(r.no) + '</b><span>' + HDOff.WORD[k] + (st.queued ? ' ⏳' : '') + '</span><i>' + (blocked(r.no) ? 'Out of order' : g ? esc(g.last || 'Occupied') : 'Vacant') + '</i></button>'; }).join('') + '</div>').join('');
  } else {
    const l = OFFS.tab === 'inhouse' ? inh.map(r => row(r, 'Out ' + r.depart)) : OFFS.tab === 'arrivals' ? arr.map(r => row(r, r.vip ? 'VIP' : '')) : dep.map(r => row(r, 'Today'));
    body = l.length ? '<div class="wrap"><table class="offtbl"><tr><th>Room</th><th>Guest</th><th>Type</th><th></th></tr>' + l.join('') + '</table></div>' : '<div class="empty">Nothing on this list.</div>';
  }
  document.getElementById('app').innerHTML = '<header class="hkbar"><div class="brand"><img src="icon.png" alt="">' + esc(s.hotel.name) + '</div><div class="hright"><span class="bdate">' + esc(dshort(bd)) + '</span></div></header>'
    + '<main class="offmain"><div class="offtabs">' + tabs.map(t => '<button type="button" class="' + (OFFS.tab === t[0] ? 'on' : '') + '" data-off="tab" data-tab="' + t[0] + '">' + esc(t[1]) + '</button>').join('') + '<button type="button" data-off="retry" class="offretry">Try the connection</button></div>'
    + '<p class="hint offhint">Read-only. Tap a room to change its status; it is saved here and sent when the internet is back. Check-in, payments and editing need the internet.</p>' + body + '</main>';
}
/* ---- the app files (service worker) ---- */
try { if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) { /* no service worker here */ }
