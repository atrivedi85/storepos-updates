// Hotel Desk: "Alert my phone" on the master's Hotels page (owner asked, Jan 1 2027). Server side: cloud/src/hotel-supportalert.js.
// When the owner of a private hotel lets support in, the phones and browsers turned on here get a message, and the master gets an e-mail.
'use strict';
const SAL = { d: null, here: '', on: null, busy: false };
const saLs = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* not kept */ } return ''; };
const saCan = () => !!chAppTok() || chPushCan();
const saBtn = () => '<button class="btn" data-sa="open">Alert my phone</button>';
// This phone or browser as the server knows it: the app's token, or the browser's own subscription (asked for only when `make`).
async function saSub(make) {
  const t = chAppTok(); if (t) return { fcm: t }; if (!chPushCan()) return null;
  if (!make) { const reg = await navigator.serviceWorker.getRegistration(), s = reg && await reg.pushManager.getSubscription(); return s ? s.toJSON() : null; }
  if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked in this browser. Allow them for trivedipos.com, then press the button again.');
  const key = SAL.d && SAL.d.pushKey; if (!key) throw new Error('Alerts are not ready yet. Try again in a minute.');
  await navigator.serviceWorker.register('sw.js'); const reg = await navigator.serviceWorker.ready; let s = await reg.pushManager.getSubscription();
  if (s && s.options && s.options.applicationServerKey && chB64(s.options.applicationServerKey) !== key) { await s.unsubscribe(); s = null; }
  return (s || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chUnB64(key) })).toJSON();
}
const saId = s => (s ? (s.fcm ? 'fcm:' + s.fcm : s.endpoint) : '');
function saDraw() {
  const d = SAL.d, n = d.phones + d.browsers, on = !!SAL.here && saLs('saOn') === SAL.here, mail = M && M.mail.user && M.mail.hasPass;
  const many = [d.phones ? d.phones + (d.phones > 1 ? ' phones' : ' phone') : '', d.browsers ? d.browsers + (d.browsers > 1 ? ' browsers' : ' browser') : ''].filter(Boolean).join(' and ');
  $('#modal').innerHTML = `<div class="mback"><div class="mbox sm" id="saBox"><div class="mtitle">Alert my phone</div>
    <p>When a hotel lets you in, you get a message with the hotel's name and how long you have.</p>
    <p>${on ? '<span class="badge g">ON</span> This device gets the alerts.' : saCan() ? '<span class="badge r">OFF</span> This device does not get the alerts yet.' : '<span class="badge a">E-mail only</span> This device cannot get alerts. Use the Hotel Desk Android app, or Chrome or Edge on a computer.'}</p>
    <p class="hint">${n ? 'Turned on for ' + many + '.' : 'Not turned on for any phone or browser yet.'} ${mail ? 'You also get an e-mail at ' + esc(d.to) + ' every time.' : 'E-mail is not set up, so no e-mail goes out. Set it up in E-mail settings.'}</p>
    <div class="mfoot">${on ? '<button class="btn" data-sa="off">Turn off here</button>' : saCan() ? '<button class="btn green" data-sa="on">Turn on for this device</button>' : ''}${n ? '<button class="btn" data-sa="test">Send me a test</button>' : ''}<button class="btn" data-act="closeModal">Close</button></div></div></div>`;
}
async function saOpen() { SAL.d = await api('/master/phone', { act: 'state' }); SAL.here = saId(await saSub(false).catch(() => null)); saDraw(); }
// Signing out on this device: its alerts stop.
async function saOff() {
  const id = saLs('saOn'); if (!id || !((typeof M !== 'undefined' && M) || (S && S.me && S.me.master))) return;
  try { await api('/master/phone', { act: 'off', endpoint: id }); saLs('saOn', ''); } catch (e) { /* signed out anyway */ }
}
// The Hotels page opened: a phone whose app got a new number is kept up to date. Once per visit, and only where it is on.
async function saKeep() {
  if (SAL.busy || !saLs('saOn')) return; SAL.busy = true;
  try { const s = await saSub(false), id = saId(s), old = saLs('saOn'); if (id && id !== old) { await api('/master/phone', { act: 'on', sub: s }); await api('/master/phone', { act: 'off', endpoint: old }); saLs('saOn', id); } } catch (e) { /* next time */ }
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-sa]'); if (!b) return; e.preventDefault(); const a = b.dataset.sa;
  if (a === 'open') return run(saOpen);
  if (a === 'on') return run(async () => { const s = await saSub(true); await api('/master/phone', { act: 'on', sub: s }); saLs('saOn', saId(s)); await saOpen(); toast('Alerts are on for this device.'); });
  if (a === 'off') return run(async () => { await saOff(); await saOpen(); toast('Alerts are off for this device.'); });
  if (a === 'test') return run(async () => { const r = await api('/master/phone', { act: 'test' }); toast(r.phones + r.browsers ? 'Test sent. It should show in a few seconds.' : 'Turn it on for a phone first.'); });
});
try { if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.hdChat === 'support' && typeof M !== 'undefined' && M && !$('#modal').innerHTML.trim()) masterLoad().catch(() => {}); }); } catch (e) { /* no notifications in this browser */ }
