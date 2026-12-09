// Hotel Desk: video calls between staff (owner, Dec 5 2026). Server side: cloud/src/hotel-call.js. Loaded after chat.js.
// The call button is in the Staff Chat header. It asks who to call and rings only that person (owner, Dec 8 2026).
// Picture and sound travel straight between the two devices (WebRTC); nothing of the call is recorded or stored.
'use strict';
const CL = { id: '', state: '', pc: null, local: null, timer: 0, ring: null, ringT: 0, ignored: {}, video: true, started: 0, pending: [], haveRemote: false };
const CL_IC = {
  video: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="13" height="12" rx="3"/><path d="M15.5 10.5l6-3.500v10l-6-3.500"/></svg>'.replace(/(\d)\.(\d)00/g, '$1.$2'),
  phone: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h3.500l1.800 4.500-2.300 1.500a12 12 0 0 0 6 6l1.500-2.300 4.500 1.800V19a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>'.replace(/(\d)\.(\d)00/g, '$1.$2'),
  hang: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 14.500c0-1 .3-2 1-2.600 4.500-3.800 11.500-3.800 16 0 .7.600 1 1.600 1 2.600v.800a1.200 1.200 0 0 1-1.500 1.200l-3-.800a1.200 1.200 0 0 1-.9-1.200v-1.700a12 12 0 0 0-7.200 0v1.700a1.200 1.200 0 0 1-.9 1.200l-3 .8A1.200 1.200 0 0 1 3 15.300z"/></svg>'.replace(/(\d)\.(\d)00/g, '$1.$2'),
  mic: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.500V21"/></svg>'.replace(/(\d)\.(\d)00/g, '$1.$2'),
  cam: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="13" height="12" rx="3"/><path d="M15.5 10.5l6-3.500v10l-6-3.500"/></svg>'.replace(/(\d)\.(\d)00/g, '$1.$2')
};
// Inside the Android app the microphone is not allowed yet (it comes with the next app version, which will have micOk): no call button there for now.
const clCan = () => { try { if (typeof phApp === 'function' && phApp() && typeof appBridge().micOk !== 'function') return false; return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.RTCPeerConnection); } catch (e) { return false; } };
const clOp = (name, a) => api('/op', { op: name, a: a || {} });
const clBtn = () => clCan() ? `<button type="button" class="chhb" data-cl="start" aria-label="Video call" title="Video call: pick who to call">${CL_IC.video}</button>` : '';
function clTone(kind) {   // a soft ring (incoming) or ring-back (calling); stops with clToneStop
  clToneStop(); const beep = () => { try { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const a = CH.ac || (CH.ac = new C()), t = a.currentTime; (kind === 'in' ? [[784, 0], [988, .18], [784, .36], [988, .54]] : [[440, 0], [440, .5]]).forEach(([f, d]) => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(kind === 'in' ? .2 : .07, t + d + .02); g.gain.exponentialRampToValueAtTime(.001, t + d + (kind === 'in' ? .16 : .4)); o.connect(g).connect(a.destination); o.start(t + d); o.stop(t + d + .45); }); } catch (e) { /* silent */ } };
  beep(); CL.ringT = setInterval(beep, kind === 'in' ? 2200 : 3000);
}
function clToneStop() { clearInterval(CL.ringT); CL.ringT = 0; }

/* ---------- the call window ---------- */
function clDraw(status) {
  let w = $('#clwin'); if (!w) { document.body.insertAdjacentHTML('beforeend', '<div class="clwin" id="clwin" role="dialog" aria-label="Video call"></div>'); w = $('#clwin'); w.innerHTML = `<video id="clRemote" autoplay playsinline></video><div class="clwait" id="clWait"><span class="chav" id="clAv"></span><b id="clName"></b><span id="clStatus"></span></div><video id="clLocal" autoplay playsinline muted></video>
    <div class="clbar"><button type="button" class="clb" data-cl="mute" aria-label="Mute the microphone" title="Mute">${CL_IC.mic}</button><button type="button" class="clb" data-cl="camoff" aria-label="Turn the camera off" title="Camera">${CL_IC.cam}</button><button type="button" class="clb red" data-cl="end" aria-label="End the call" title="End the call">${CL_IC.hang}</button></div>`; }
  const peer = CL.peer || 'Everyone at ' + S.config.name; $('#clName').textContent = peer; const av = $('#clAv'); av.textContent = CL.peer ? chInitials(CL.peer) : '📞'; av.style.background = CL.peer ? chColor(CL.peer) : '#12a150';
  $('#clStatus').textContent = status || ''; const lv = $('#clLocal'); if (CL.local && lv.srcObject !== CL.local) lv.srcObject = CL.local;
}
function clClose(msg) {
  clToneStop(); clearInterval(CL.timer); CL.timer = 0; if (CL.pc) { try { CL.pc.close(); } catch (e) { /* closed */ } } CL.pc = null;
  if (CL.local) CL.local.getTracks().forEach(t => t.stop()); CL.local = null; CL.id = ''; CL.state = ''; CL.peer = ''; CL.pending = []; CL.haveRemote = false;
  const w = $('#clwin'); if (w) w.remove(); if (msg) toast(msg);
}
async function clMedia(video) {
  try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false }); }
  catch (e) { if (video) { try { const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: false }); toast('No camera found: this will be a voice call.'); return s; } catch (e2) { /* below */ } }
    throw new Error(e && e.name === 'NotAllowedError' ? 'The browser is not allowed to use the camera and microphone. Click the lock next to the web address and allow them.' : 'No microphone was found on this device.'); }
}
function clPeer(caller) {
  const pc = CL.pc = new RTCPeerConnection({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }] });
  CL.local.getTracks().forEach(t => pc.addTrack(t, CL.local));
  pc.onicecandidate = e => { if (e.candidate && CL.id) clOp('callSignal', { id: CL.id, data: { ice: e.candidate.toJSON() } }).catch(() => {}); };
  pc.ontrack = e => { const v = $('#clRemote'); if (v && v.srcObject !== e.streams[0]) { v.srcObject = e.streams[0]; } };
  pc.onconnectionstatechange = () => { const st = pc.connectionState; if (st === 'connected') { CL.state = 'talk'; CL.started = Date.now(); const w = $('#clwin'); if (w) w.classList.add('live'); clDraw(''); } else if (st === 'failed') { clHang('The call could not connect. One of the networks is blocking it.'); } else if (st === 'disconnected') { clDraw('Reconnecting…'); } };
  if (caller) (async () => { const o = await pc.createOffer(); await pc.setLocalDescription(o); await clOp('callSignal', { id: CL.id, data: { sdp: pc.localDescription.toJSON() } }); })().catch(e => clHang(e.message));
  return pc;
}
async function clSignal(m) {
  const pc = CL.pc; if (!pc || !m) return;
  if (m.sdp) { await pc.setRemoteDescription(m.sdp); CL.haveRemote = true; if (m.sdp.type === 'offer') { const an = await pc.createAnswer(); await pc.setLocalDescription(an); await clOp('callSignal', { id: CL.id, data: { sdp: pc.localDescription.toJSON() } }); } for (const c of CL.pending.splice(0)) await pc.addIceCandidate(c).catch(() => {}); }
  else if (m.ice) { if (CL.haveRemote) await pc.addIceCandidate(m.ice).catch(() => {}); else CL.pending.push(m.ice); }
}
// While a call is being set up or going on, ask the server every second (two people only): the other side's answers, and whether it ended.
async function clTick() {
  if (!CL.id || CL.busy) return; CL.busy = true;
  try {
    const d = await clOp('callPoll'), k = d.call;
    if (!k || k.id !== CL.id || k.state === 'end') return clClose(k && k.why === 'missed' && CL.state === 'calling' ? 'Nobody answered.' : CL.state === 'calling' ? 'The call was not answered.' : 'The call ended.');
    if (CL.state === 'calling' && k.state === 'live') { CL.state = 'connecting'; CL.peer = k.to; clToneStop(); clDraw('Connecting…'); clPeer(true); }
    for (const m of d.sig) await clSignal(m);
  } catch (e) { if (e.status === 401) clClose(); } finally { CL.busy = false; }
}
async function clPick() {   // who to call: the people who use Staff Chat here, most recently active first
  if (CL.id) return; if (!clCan()) return toast('This browser cannot make video calls.', true);
  const d = await clOp('callPeople'), P = (d.people || []).sort((a, b) => b.at - a.at), now = Date.now();
  if (!P.length) return toast('Nobody else has used Staff Chat here yet.', true);
  $('#clPick') && $('#clPick').remove();
  document.body.insertAdjacentHTML('beforeend', `<div class="clpick" id="clPick" role="dialog" aria-label="Who to call"><div class="clpbox"><b>Who do you want to call?</b><div class="clplist">${P.map(x => `<button type="button" data-cl="call" data-to="${x.id}" data-name="${esc(x.name)}"><span class="clpav" style="background:${chColor(x.name)}">${esc(chInitials(x.name))}</span><span>${esc(x.name)}${now - x.at < 10 * 60e3 ? ' <small>· active now</small>' : ''}</span></button>`).join('')}</div><button type="button" class="clpx" data-cl="pickx">Cancel</button></div></div>`);
}
async function clStart(to, name) {
  if (CL.id) return; if (!clCan()) return toast('This browser cannot make video calls.', true);
  CL.local = await clMedia(true); CL.state = 'calling'; CL.peer = name || '';
  try { const d = await clOp('callStart', { to, video: CL.local.getVideoTracks().length > 0 }); CL.id = d.call.id; } catch (e) { clClose(); throw e; }
  clDraw('Calling ' + (name || '') + '…'); clTone('out'); CL.timer = setInterval(clTick, 1000);
}
async function clAnswer() {
  const r = CL.ring; if (!r || CL.id) return; clRingHide(); CL.local = await clMedia(r.video);
  try { await clOp('callAnswer', { id: r.id }); } catch (e) { clClose(); throw e; }
  CL.id = r.id; CL.state = 'connecting'; CL.peer = r.from; clDraw('Connecting…'); clPeer(false); CL.timer = setInterval(clTick, 1000);
}
function clHang(msg) { const id = CL.id; clClose(msg); if (id) clOp('callEnd', { id }).catch(() => {}); }

/* ---------- somebody is calling ---------- */
function clRingHide() { clToneStop(); const b = $('#clRing'); if (b) b.remove(); }
function clRingShow(r) {
  if (CL.id || CL.ignored[r.id] || (CL.ring && CL.ring.id === r.id && $('#clRing'))) return; CL.ring = r; clRingHide();
  document.body.insertAdjacentHTML('beforeend', `<div class="clring" id="clRing" role="alertdialog" aria-label="Incoming call"><span class="chav" style="background:${chColor(r.from)}">${esc(chInitials(r.from))}</span><div class="clringtx"><b>${esc(r.from)}</b><span>${r.video ? 'Video call' : 'Voice call'} · ${esc(S.config.name)}</span></div>
    <button type="button" class="clb red" data-cl="decline" aria-label="Decline">${CL_IC.hang}</button><button type="button" class="clb green" data-cl="answer" aria-label="Answer">${CL_IC.phone}</button></div>`);
  if (clCan()) clTone('in'); else $('#clRing [data-cl=answer]').remove();
  clearInterval(CL.ringWatch); CL.ringWatch = setInterval(async () => { if (!$('#clRing')) return clearInterval(CL.ringWatch); try { const d = await clOp('callPoll'); if (!d.call || d.call.id !== r.id || d.call.state !== 'ring') { clearInterval(CL.ringWatch); clRingHide(); if (d.call && d.call.state === 'live') toast(d.call.to + ' answered the call.'); } } catch (e) { /* next time */ } }, 3000);
}
// chat.js calls this with every count it gets (every 15 seconds, at once after a notification)
function clCheck(counts) { if (counts && counts.ring && S && S.me) clRingShow(counts.ring); }

document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-cl]'); if (!el) return; e.preventDefault(); e.stopPropagation(); const a = el.dataset.cl;
  if (a === 'start') return run(clPick);
  if (a === 'pickx') { const p = $('#clPick'); if (p) p.remove(); return; }
  if (a === 'call') { const p = $('#clPick'); if (p) p.remove(); return run(() => clStart(Number(el.dataset.to), el.dataset.name)); }
  if (a === 'answer') return run(clAnswer);
  if (a === 'decline') { if (CL.ring) CL.ignored[CL.ring.id] = 1; return clRingHide(); }
  if (a === 'end') return clHang();
  if (a === 'mute' && CL.local) { const on = el.classList.toggle('off'); CL.local.getAudioTracks().forEach(t => { t.enabled = !on; }); return; }
  if (a === 'camoff' && CL.local) { const on = el.classList.toggle('off'); CL.local.getVideoTracks().forEach(t => { t.enabled = !on; }); $('#clLocal').style.visibility = on ? 'hidden' : ''; return; }
}, true);
window.addEventListener('pagehide', () => { if (CL.id) { try { navigator.sendBeacon('/hotel/api/op', new Blob([JSON.stringify({ op: 'callEnd', a: { id: CL.id } })], { type: 'application/json' })); } catch (e) { /* gone */ } } });
