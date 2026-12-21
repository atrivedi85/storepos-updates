// Hotel Desk: phone notifications (owner, Dec 20 2026). Server side: cloud/src/hotel-alerts.js. Loaded after app.js and phone.js.
//   - "Notifications" in the person menu, on the phone Menu, and in Setup > People: which messages this person gets, and (managers) the "not checked in by" time.
//   - A tapped notification opens the right screen: the address ends in #go=<hotel id>/<where> (res/12, room/101, audit/2026-12-19, gmsg, arrivals).
//     The Android app opens that address (or calls window.pnOpenRoute while it is open); a browser notification opens it the same way.
'use strict';
const PN = { d: null, into: '', busy: false };
const pnCan = () => !!(S && S.me && !M && !(typeof isHkRole === 'function' && isHkRole()) && S.me.role !== 'hk');
const pnMenuItem = () => (pnCan() ? ['<a href="#" data-pn="open">Notifications</a>'] : []);
const pnPhoneBtn = () => (pnCan() ? '<button type="button" class="btn" data-pn="open">Notifications</button>' : '');
function pnSetup() { setTimeout(() => pnLoad('#pnBox'), 0); return '<p class="backl"><a href="#" data-act="setupHome">‹ Setup</a></p><h1>Notifications</h1><div id="pnBox"><div class="hint">Loading…</div></div>'; }
async function pnLoad(into) { PN.into = into || ''; await run(async () => { PN.d = (await op('alertsGet')); pnDraw(); }); }
const pnTimes = cur => ['', '17:00', '18:00', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30', '22:00', '22:30', '23:00'].map(v => `<option value="${v}" ${v === cur ? 'selected' : ''}>${v ? esc(t12(v)) : 'Off (no reminder)'}</option>`).join('');
function pnHtml(d) {
  const dev = d.devices, has = dev.phones + dev.browsers > 0;
  const where = !has ? '<span class="badge r">No phone yet</span> Open Hotel Desk in the Android app on your phone and stay signed in. Then this phone shows up here.'
    : `<span class="badge g">${dev.phones ? dev.phones + ' phone' + (dev.phones > 1 ? 's' : '') : ''}${dev.phones && dev.browsers ? ' and ' : ''}${dev.browsers ? dev.browsers + ' browser' + (dev.browsers > 1 ? 's' : '') : ''} ready</span> Messages go to the phones where you are signed in. Signing out stops them.`;
  const rows = d.events.map(e => `<label class="chk alrow"><input type="checkbox" data-pnk="${esc(e.k)}" ${e.on ? 'checked' : ''}><span><b>${esc(e.label)}</b><br><span class="hint">${esc(e.help)}</span></span></label>`).join('');
  const time = d.canTime ? `<div class="alsec"><label>Guests due today and still not checked in: remind at<select id="al_notin">${pnTimes(d.notIn)}</select></label><p class="hint">One reminder a day for this hotel, at the hotel's own time. It lists last names and rooms only.</p></div>` : '';
  const mail = d.mail ? `<div class="alsec"><label class="chk"><input type="checkbox" id="al_mail" ${d.mail.on ? 'checked' : ''}><span><b>Also e-mail me the 7 AM summary</b><br><span class="hint">To ${esc(d.mail.email || 'your e-mail address')}. It works even if phone notifications are not set up yet.</span></span></label></div>` : '';
  const off = d.serverReady ? '' : '<p class="alwarn">Phone notifications are not switched on for the hotel yet (the owner still has to finish the Firebase setup). Your choices are saved and the 7 AM e-mail already works.</p>';
  return `<div class="alwrap"><p class="hint">${where}</p>${off}<div class="alsec">${rows}</div>${time}${mail}<p class="hint">Messages never show card numbers, ID details, phone numbers, e-mail addresses or what a guest wrote. Several of the same kind in a row are joined into one message.</p></div>`;
}
function pnDraw() {
  const d = PN.d; if (!d) return; const inner = pnHtml(d);
  const btns = '<button type="button" class="btn green" data-pn="save">Save</button><button type="button" class="btn" data-pn="test">Send me a test</button>';
  if (PN.into && $(PN.into)) { $(PN.into).innerHTML = `<div class="card">${inner}<div class="mfoot">${btns}</div></div>`; return; }
  $('#modal').innerHTML = `<div class="mback"><div class="mbox"><div class="mtitle">Notifications</div>${inner}<div class="mfoot">${btns}<button type="button" class="btn" data-act="closeModal">Close</button></div></div></div>`;
}
async function pnSave(quiet) {
  const events = {}; document.querySelectorAll('[data-pnk]').forEach(i => { events[i.dataset.pnk] = i.checked; });
  const a = { events }, ni = $('#al_notin'), ml = $('#al_mail'); if (ni) a.notIn = ni.value; if (ml) a.mail = ml.checked;
  await run(async () => { PN.d = await op('alertsSave', a); pnDraw(); if (!quiet) toast('Saved.'); });
}
async function pnTest() {
  await pnSave(true);
  await run(async () => { const r = await op('alertsTest'); toast(r.sent ? 'Test sent. It should show on your phone in a few seconds.' : 'No phone is registered for you yet. Open Hotel Desk in the Android app first.', !r.sent); });
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-pn]'); if (!b) return; e.preventDefault(); const a = b.dataset.pn;
  if (a === 'open') { PN.into = ''; return pnLoad(''); } if (a === 'save') return pnSave(); if (a === 'test') return pnTest();
});

/* ---------- a tapped notification: go to the right screen ---------- */
// route = "<hotel id>/<where>" (from #go=...). Switches hotel first when the person works in more than one.
async function pnOpenRoute(route) {
  const m = /^([A-Za-z0-9_-]{1,64})(?:\/(.*))?$/.exec(String(route || '')); if (!m || !S || !S.me) return false;
  const hid = m[1], to = m[2] || '', cur = S.me.hotels && S.me.hotels.find(h => h.current);
  if (cur && cur.id !== hid && (S.me.hotels || []).some(h => h.id === hid)) { await api('/auth/switch', { hotel: hid }); hbFresh(); S = null; view.setup = ''; await refresh(); }
  const [what, arg] = to.split('/');
  await run(async () => {
    if (what === 'res' && /^\d+$/.test(arg || '') && typeof openRes === 'function') return openRes(+arg);
    if (what === 'room') { view.name = 'hk'; return render(); }
    if (what === 'audit' && typeof ahOpen === 'function') return ahOpen();
    if (what === 'gmsg') { view.name = 'gmsg'; return render(); }
    const ph = typeof phOn === 'function' && phOn();   // the phone's simple screens (phone.js) have their own names
    if (what === 'arrivals') { if (ph) return phGo('arr'); view.name = 'arrivals'; return render(); }
    if (what === 'inhouse') { if (ph) return phGo('in'); view.name = 'inhouse'; return render(); }   // the Android widget's numbers (HotelWidget.java)
    if (what === 'departures') { if (ph) return phGo('out'); view.name = 'departures'; return render(); }
    if (what === 'owner' && typeof ownCan === 'function' && ownCan()) { if (ph) return phGo('owner'); view.name = 'owner'; return render(); }
    if (what === 'owner') { view.name = 'reports'; return render(); }   // one hotel only: no owner view, the reports have the money
    view.name = 'home'; return render();
  });
  return true;
}
window.pnOpenRoute = r => { try { pnGo(String(r || '').replace(/^.*#go=/, '')); } catch (e) { /* the app stays where it is */ } };
function pnGo(route) { let tries = 0; const t = setInterval(() => { if (S && S.me) { clearInterval(t); pnOpenRoute(route).catch(() => {}); } else if (++tries > 80) clearInterval(t); }, 250); }
(function () {
  const m = /^#go=(.+)$/.exec(location.hash || ''); if (!m) return;
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* stays */ }
  pnGo(decodeURIComponent(m[1]).replace(/%2F/gi, '/'));
})();
(function () {
  const s = document.createElement('style');
  s.textContent = 'body:has(#modal .alwrap) #chFab,body:has(#modal .alwrap) #asFab{display:none}#pnBox{padding-bottom:84px}.mbox .alwrap{max-height:calc(100vh - 230px);overflow-y:auto;padding-right:4px}.alwrap .alsec{margin:12px 0;display:flex;flex-direction:column;gap:10px}.alwrap .alrow{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--line,#2c3a4f);border-radius:8px}.alwrap .alrow input,.alwrap .chk input{margin-top:4px;width:20px;height:20px}.alwrap .chk{display:flex;gap:10px;align-items:flex-start;color:var(--ink)}.alwrap select{margin-left:8px}.alwarn{background:#fff4d6;border:1px solid #e8c870;color:#6b4e00;padding:10px 12px;border-radius:8px;font-size:14px}';
  document.head.appendChild(s);
})();
