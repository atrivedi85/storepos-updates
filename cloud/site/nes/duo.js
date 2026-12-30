// Retro Duo: the host phone runs the game, the other phone sees the same picture and holds the second controller. See README.txt.
(() => {
'use strict';
const $ = id => document.getElementById(id), C = NesCodec, B = { b: 1, sel: 4, start: 8, up: 16, down: 32, left: 64, right: 128, a: 256 };
const small = m => m & 255 & ~2 | (m & 256 ? 2 : 0), big = m => m & ~2 | (m & 2 ? 256 : 0);   // buttons in one byte for the trip
const S = window.duo = { role: '', me: 1, paused: false, touch: 0, keys: 0, pads: 0, other: 0, tapped: 0, frames: 0, got: 0, path: '', peer: false, code: '' };
const say = t => { $('msg').textContent = t || ''; };
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
let phoneKey = ''; try { phoneKey = localStorage.getItem('duo.key') || ''; if (!/^[a-f0-9]{32}$/.test(phoneKey)) localStorage.setItem('duo.key', phoneKey = hex(16)); } catch (e) { phoneKey = hex(16); }

// ---- this phone's own storage: the last game and where you were
const db = new Promise((ok, no) => { const r = indexedDB.open('duo', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); db.catch(() => {});
const put = async (k, v) => { try { const d = await db; await new Promise((ok, no) => { const t = d.transaction('k', 'readwrite'); t.objectStore('k').put(v, k); t.oncomplete = ok; t.onerror = no; }); return true; } catch (e) { return false; } };
const get = async k => { try { const d = await db; return await new Promise((ok, no) => { const r = d.transaction('k').objectStore('k').get(k); r.onsuccess = () => ok(r.result); r.onerror = no; }); } catch (e) { return undefined; } };

// ---- picture
const cv = $('screen'), cx = cv.getContext('2d', { alpha: false }); let img, px, shown = null; const LUT = new Uint32Array(65536);
for (let i = 0; i < 65536; i++) { const r = i >> 11, g = i >> 5 & 63, b = i & 31; LUT[i] = (255 << 24 | (b << 3 | b >> 2) << 16 | (g << 2 | g >> 4) << 8 | (r << 3 | r >> 2)) >>> 0; }
function draw(f, w, h) { if (!img || img.width !== w || img.height !== h) { cv.width = w; cv.height = h; img = cx.createImageData(w, h); px = new Uint32Array(img.data.buffer); } for (let i = 0; i < f.length; i++) px[i] = LUT[f[i]]; cx.putImageData(img, 0, 0); shown = f; }
const over = t => { $('over').hidden = !t; $('over').textContent = t || ''; };

// ---- sound
let ac, node, muted = false;
async function sound(rate, want) {
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); ac.resume(); await ac.audioWorklet.addModule('/nes/sound.js'); node = new AudioWorkletNode(ac, 'duo', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { rate, want } }); node.connect(ac.destination); } catch (e) { console.warn('no sound', e); }
}
const hear = f => { if (node && !muted) node.port.postMessage(f, [f.buffer]); };
const wake = () => { if (ac && ac.state !== 'running') ac.resume(); };

// ---- keep the screen on
let lock; async function stayOn() { try { lock = await navigator.wakeLock.request('screen'); } catch (e) { /* not offered */ } }

// ---- buttons: touch, keyboard, bluetooth pads
const mine = () => { let m = S.touch | S.keys | S.pads; if ((m & 48) === 48) m &= ~48; if ((m & 192) === 192) m &= ~192; return m; };
const fingers = new Map();
function lit() { for (const p of document.querySelectorAll('#dpad [data-d]')) p.classList.toggle('on', !!(S.touch & B[p.dataset.d])); for (const b of document.querySelectorAll('[data-b]')) b.classList.toggle('on', !!(S.touch & B[b.dataset.b])); }
function total() { let m = 0; for (const f of fingers.values()) m |= f.m; const up = m & ~S.touch; S.touch = m; if (up) { S.tapped |= up; if (navigator.vibrate) try { navigator.vibrate(8); } catch (e) { /* no */ } } lit(); if (S.role === 'guest') sendPad(); }
function where(f, x, y) {
  if (f.k === 'd') { const r = $('dpad').getBoundingClientRect(), dx = x - r.left - r.width / 2, dy = y - r.top - r.height / 2; if (Math.hypot(dx, dy) < r.width * .09) return f.m; const a = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, near = t => Math.abs((a - t + 540) % 360 - 180) < 57; return (near(0) ? B.right : 0) | (near(90) ? B.down : 0) | (near(180) ? B.left : 0) | (near(270) ? B.up : 0); }
  if (f.k === 'ab') { let m = 0; for (const b of $('ab').children) { const r = b.getBoundingClientRect(); if (Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2) < r.width * .72) m |= B[b.dataset.b]; } return m || f.m; }
  return f.m;
}
function grab(el, k, m) {
  el.addEventListener('pointerdown', e => { e.preventDefault(); wake(); const f = { k, m: m || 0 }; try { el.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } f.m = where(f, e.clientX, e.clientY); fingers.set(e.pointerId, f); total(); });
  el.addEventListener('pointermove', e => { const f = fingers.get(e.pointerId); if (f) { const n = where(f, e.clientX, e.clientY); if (n !== f.m) { f.m = n; total(); } } });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, e => { if (fingers.delete(e.pointerId)) total(); });
}
grab($('dpad'), 'd'); grab($('ab'), 'ab'); for (const b of $('mid').children) grab(b, 'x', B[b.dataset.b]);
addEventListener('touchstart', () => document.documentElement.classList.add('touch'), { passive: true, capture: true });   // a computer with a touch screen gets the buttons once it is touched
$('play').addEventListener('contextmenu', e => e.preventDefault()); $('play').addEventListener('touchmove', e => e.preventDefault(), { passive: false });
const KEY = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', Space: 'a', KeyX: 'a', KeyK: 'a', KeyZ: 'b', KeyJ: 'b', Enter: 'start', ShiftRight: 'sel', ShiftLeft: 'sel' };
for (const t of ['keydown', 'keyup']) addEventListener(t, e => { const k = B[KEY[e.code]]; if (!k || !S.role || $('menu').open) return; e.preventDefault(); wake(); if (t === 'keydown') { if (!e.repeat) { S.keys |= k; S.tapped |= k; } } else S.keys &= ~k; if (S.role === 'guest') sendPad(); });
function readPads() { let m = 0; for (const g of navigator.getGamepads ? navigator.getGamepads() : []) { if (!g) continue; const b = i => g.buttons[i] && g.buttons[i].pressed, x = g.axes[0] || 0, y = g.axes[1] || 0; if (b(0) || b(1)) m |= B.a; if (b(2) || b(3)) m |= B.b; if (b(8)) m |= B.sel; if (b(9)) m |= B.start; if (b(12) || y < -.5) m |= B.up; if (b(13) || y > .5) m |= B.down; if (b(14) || x < -.5) m |= B.left; if (b(15) || x > .5) m |= B.right; } S.tapped |= m & ~S.pads; S.pads = m; }
const letGo = () => { fingers.clear(); S.touch = S.keys = 0; lit(); };

// ---- the line between the two phones: straight from phone to phone when possible, through trivedipos.com when not
let ws, pc, dc, tries = 0, pingT, closed = false, iceWait = [];
const text = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
function bin(o) { if (dc && dc.readyState === 'open') { if (dc.bufferedAmount < 60000) try { dc.send(o); } catch (e) { /* closing */ } return; } if (ws && ws.readyState === 1 && S.peer && ws.bufferedAmount < 60000) ws.send(o); }
function connect() {
  closed = false; ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/nes/room?code=' + S.code + '&role=' + S.role + '&key=' + phoneKey); ws.binaryType = 'arraybuffer'; const w = ws;
  ws.onopen = () => { tries = 0; clearInterval(pingT); pingT = setInterval(() => { if (w.readyState === 1) w.send('ping'); }, 20000); };
  ws.onmessage = e => { if (typeof e.data !== 'string') return data(new Uint8Array(e.data)); if (e.data === 'pong') return; let m; try { m = JSON.parse(e.data); } catch (x) { return; } note(m); };
  ws.onclose = e => { if (ws !== w) return; clearInterval(pingT); if (closed || e.code === 4001) return; if (e.code === 4000) return ended('This game was opened somewhere else on this phone.'); tries++; if (S.role === 'guest' && !S.got && tries > 3) return ended('Could not reach the other phone. Check the internet and try again.'); setTimeout(() => { if (ws === w && !closed) connect(); }, Math.min(4000, 400 * tries)); };
}
function hang() { closed = true; drop(); if (ws) { const w = ws; ws = null; w.close(1000); } S.peer = false; }
function drop() { if (dc) { dc.onclose = null; dc = null; } if (pc) { pc.close(); pc = null; } iceWait = []; S.path = ''; }
function newPc() {
  drop(); if (!window.RTCPeerConnection || S.noDirect) return null; const p = pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }] });
  p.onicecandidate = e => { if (e.candidate && pc === p) text({ t: 'ice', c: e.candidate }); };
  p.onconnectionstatechange = () => { if (pc === p && p.connectionState === 'failed') { drop(); badge(); } }; p.ondatachannel = e => line(e.channel); return p;
}
function line(c) { dc = c; c.binaryType = 'arraybuffer'; c.onopen = () => { S.path = 'direct'; badge(); }; c.onclose = () => { if (dc === c) { dc = null; S.path = ''; badge(); } }; c.onmessage = e => data(new Uint8Array(e.data)); }
async function note(m) {
  try {
    if (m.t === 'no') { closed = true; if (m.why === 'empty' && S.got) { over('The other phone left.\nWaiting for it to come back.'); setTimeout(() => { if (S.role) connect(); }, 2000); return; } if (m.why === 'taken') { S.code = newCode(); return connect(); } return ended(m.why === 'full' ? 'Two players are already in that game.' : 'No game with that code. Check the letters, and that the game is open on the other phone.'); }
    if (m.t === 'peer') {
      S.peer = m.on; S.other = 0;
      if (S.role === 'host') { ack = 0; if (m.on) { text({ t: 'you', p: 3 - S.me }); text({ t: 'pause', on: S.paused }); if ($('menu').open && $('menu').dataset.k === 'invite') closeMenu(); const p = newPc(); if (p) { line(p.createDataChannel('duo', { ordered: false, maxRetransmits: 0 })); await p.setLocalDescription(await p.createOffer()); text({ t: 'sdp', d: p.localDescription }); } } else drop(); }
      else if (!m.on) { drop(); over('The other phone left.\nWaiting for it to come back.'); } else over('');
      badge();
    } else if (m.t === 'sdp') {
      if (S.role === 'guest') { const p = newPc(); if (!p) return; await p.setRemoteDescription(m.d); for (const c of iceWait.splice(0)) await p.addIceCandidate(c); await p.setLocalDescription(await p.createAnswer()); text({ t: 'sdp', d: p.localDescription }); }
      else if (pc) { await pc.setRemoteDescription(m.d); for (const c of iceWait.splice(0)) await pc.addIceCandidate(c); }
    } else if (m.t === 'ice') { if (pc && pc.remoteDescription) await pc.addIceCandidate(m.c); else iceWait.push(m.c); }
    else if (m.t === 'you' && S.role === 'guest') { S.me = m.p === 1 ? 1 : 2; document.body.className = 'p' + S.me; badge(); }
    else if (m.t === 'pause' && S.role === 'guest') { S.paused = m.on; over(m.on ? 'Paused on the other phone' : ''); }
    else if (m.t === 'ask' && S.role === 'host') pause(!S.paused);
    else if (m.t === 'end' && S.role === 'guest') ended('The other player closed the game.');
  } catch (e) { console.warn('line', e); }
}
function data(o) { if (S.role === 'host' && o[0] === 2 && o.length === 17) padIn(o); else if (S.role === 'guest' && o[0] === 1 && o.length > 17) frameIn(o); }

// ---- host: runs the game
let M, ack = 0, seq = 0, hist = [], ad = { p: 0, i: 0 }, before = null, odd = 0, oddV = 0, acc = 0, lastT = 0, padSeq = 0, otherTap = 0, game = null, saveT = 0;
const KNOWN = { b535957d54d5cba15322b7c2db22e6e877c34ac4: { name: '64-in-1', quick: 'Battle City, 2 players' } };
async function core() { if (!M) M = await NesCore({ locateFile: f => '/nes/core/' + f }); return M; }
function unpack(bytes, name) {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) { let hit = null; const z = fflate.unzipSync(bytes, { filter: f => /\.(nes|unf|unif|fds)$/i.test(f.name) && f.originalSize < 2 ** 25 }); for (const k in z) if (!hit) { hit = z[k]; name = k.split('/').pop(); } if (!hit) throw Error('There is no .nes game inside that zip file.'); bytes = hit; }
  return { bytes, name };
}
async function openGame(bytes, name) {
  ({ bytes, name } = unpack(bytes, name));
  if (bytes.length > 2 ** 25) throw Error('That file is too big to be one of these games.');
  await core(); const p = M._malloc(bytes.length); M.HEAPU8.set(bytes, p); const ok = M.ccall('nes_load', 'number', ['number', 'number', 'string'], [p, bytes.length, name]); if (S.rom) M._free(S.rom); S.rom = p;   // the core may read the file while it runs
  if (!ok) throw Error('That file did not open as an NES game.');
  const id = [...new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
  return game = { bytes, name, id, title: (KNOWN[id] || {}).name || name.replace(/\.\w+$/, '') };
}
const fast = (n, m = 0) => { for (let i = 0; i < n; i++) M._nes_run(m, 0); }, tap = (m, w = 20) => { fast(4, m); fast(w); };
function battleCity() { M._nes_reset(); fast(120); tap(B.sel); tap(B.sel); for (let i = 0; i < 7; i++) tap(B.up); tap(B.start, 400); tap(B.sel, 30); }   // menu page 3, number 45, "2 PLAYERS" picked
function state() { const n = M._nes_ssize(), p = M._malloc(n), ok = M._nes_save(p, n), o = ok ? M.HEAPU8.slice(p, p + n) : null; M._free(p); return o; }
function restore(b) { const p = M._malloc(b.length); M.HEAPU8.set(b, p); const ok = M._nes_restore(p, b.length); M._free(p); return ok; }
const keep = () => { if (S.role === 'host' && game) { try { localStorage.setItem('duo.room', JSON.stringify({ code: S.code, at: Date.now() })); } catch (e) { /* no */ } const s = state(); if (s) put('auto:' + game.id, s); } };
function one() {
  const me = mine() | S.tapped, ot = S.peer ? S.other | otherTap : 0; S.tapped = 0; otherTap = 0; const n = M._nes_run(S.me === 1 ? me : ot, S.me === 1 ? ot : me);
  const w = M._nes_w(), h = M._nes_h(), a = new Int16Array(M.HEAPU8.buffer, M._nes_au(), n * 2), f = new Float32Array(n), half = new Int16Array(n + odd >> 1); let k = 0;
  for (let i = 0; i < n; i++) { const v = a[i * 2]; f[i] = v / 32768; if (odd) { half[k++] = oddV + v >> 1; odd = 0; } else { oddV = v; odd = 1; } }
  hear(f); S.frames++; const pic = new Uint16Array(M.HEAPU8.buffer, M._nes_fb(), w * h).slice(); seq++;
  if (S.peer) { const snd = C.packSound(half, ad), r = ack && seq - ack < 60 && hist[ack & 63], ref = r && r.seq === ack && r.w === w && r.h === h ? r : null; hist[seq & 63] = { seq, f: pic, w, h }; bin(C.packFrame({ seq, ref: ref ? ack : 0, w, h, sound: snd, before, video: C.encode(pic, ref && ref.f, w, h) })); before = snd; }
  return [pic, w, h];
}
function loop(t) {
  if (S.role !== 'host') return; requestAnimationFrame(loop); const dt = Math.min(100, t - lastT); lastT = t; readPads(); if (S.paused || !M) return; acc += dt * 60.0988 / 1000; let r = null; if (Math.abs(acc - 1) < .08) acc = 1; for (let i = 0; acc >= .999 && i < 5; i++) { acc--; r = one(); } if (acc > 2) acc = 0; if (r) draw(r[0], r[1], r[2]);
  if (t - saveT > 10000) { saveT = t; keep(); }
}
function padIn(o) { const p = C.openPad(o); if (p.ack > ack && p.ack <= seq) ack = p.ack; if (p.seq <= padSeq && padSeq - p.seq < 1000) return; const n = Math.min(8, p.seq - padSeq); if (n > 0) for (let i = 0; i < n; i++) otherTap |= big(p.last[i]) & ~S.other; padSeq = p.seq; S.other = big(p.last[0]); S.got++; }
function pause(on) { S.paused = on; if (S.role === 'host') { text({ t: 'pause', on }); over(on ? 'Paused' : ''); acc = 0; if (node) node.port.postMessage(null); } }
const newCode = () => { const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return [...crypto.getRandomValues(new Uint8Array(5))].map(b => L[b & 31]).join(''); };
// the room code stays the same for an hour, so the other phone finds its way back
async function begin(quick, saved) {
  S.role = 'host'; S.me = 1; S.paused = false; enter(); sound(48000, .045); if (quick) { over('Opening Battle City'); await new Promise(r => setTimeout(r, 30)); battleCity(); over(''); } else if (saved) restore(saved);
  let old = null; try { old = JSON.parse(localStorage.getItem('duo.room')); } catch (e) { /* none */ } S.code = old && Date.now() - old.at < 3600e3 && /^[A-HJ-NP-Z2-9]{5}$/.test(old.code) ? old.code : newCode(); connect(); lastT = performance.now(); requestAnimationFrame(loop); stayOn(); invite();
}

// ---- guest: shows the picture, sends the buttons
let have = [], newest = 0, sent = 0, last8 = [], fresh = null, lastPic = 0;
function frameIn(o) {
  const f = C.openFrame(o); if (f.seq <= newest) { if (newest - f.seq > 600) { newest = 0; have = []; } else return; }
  let ref = null; if (f.ref) { const r = have[f.ref & 63]; if (!r || r.seq !== f.ref || r.f.length !== f.w * f.h) return; ref = r.f; }
  let pic; try { pic = C.decode(f.video, ref, f.w, f.h); } catch (e) { return; }
  if (newest && f.seq === newest + 2 && f.before.length > 5) hear(C.openSound(f.before)); if (f.sound.length > 5) hear(C.openSound(f.sound));
  have[f.seq & 63] = { seq: f.seq, f: pic }; newest = f.seq; fresh = [pic, f.w, f.h]; S.got++; lastPic = performance.now(); sendPad(true);
}
function sendPad(tick) { const m = small(mine()); if (tick || m !== last8[0]) { sent++; last8.unshift(m); last8.length = Math.min(8, last8.length); } bin(C.packPad(newest, sent, last8)); }
function guestLoop(t) { if (S.role !== 'guest') return; requestAnimationFrame(guestLoop); const p = S.pads; readPads(); if (p !== S.pads) sendPad(); if (fresh) { draw(...fresh); fresh = null; if (!$('over').hidden && !S.paused) over(''); } else if (S.got && !S.paused && S.peer && t - lastPic > 1500) { over('Reconnecting'); if (t - (S.nag || 0) > 500) { S.nag = t; sendPad(true); } } }
function join(code) { S.role = 'guest'; S.me = 2; S.code = code; S.got = 0; newest = 0; have = []; sent = Date.now() % 1e9 >>> 0; last8 = [0]; enter(); over('Connecting'); sound(24000, .06); connect(); requestAnimationFrame(guestLoop); stayOn(); }

// ---- screens
function badge() { const b = $('friend'); b.className = ''; if (S.role === 'host') { if (S.peer) b.textContent = 'Player ' + (3 - S.me) + ' is in'; else { b.textContent = 'Invite player ' + (3 - S.me); b.className = 'go'; } } else b.textContent = 'You are player ' + S.me; b.title = S.path === 'direct' ? 'Phone to phone' : 'Through trivedipos.com'; }
function enter() { say(''); $('home').hidden = true; $('play').hidden = false; document.body.className = 'p' + S.me; badge(); letGo(); if (matchMedia('(pointer:coarse)').matches && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {}); }
function ended(t) { if (S.role === 'host') { keep(); text({ t: 'end' }); } hang(); S.role = ''; closeMenu(); over(''); if (node) { node.disconnect(); node = null; } if (lock) lock.release().catch(() => {}); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); $('play').hidden = true; $('home').hidden = false; document.body.className = 'p1'; say(t); if (location.hash) history.replaceState(null, '', location.pathname); home(); }
const D = $('menu'); function closeMenu() { if (D.open) D.close(); }
function sheet(k, title, body, list) { D.dataset.k = k; D.innerHTML = '<h2></h2>'; D.firstChild.textContent = title; if (body) D.append(...body); for (const [t, f, c] of list) { const b = document.createElement('button'); b.className = 'big ' + (c ?? 'plain'); b.textContent = t; b.onclick = () => f(b); D.append(b); } if (!D.open) D.showModal(); letGo(); }
const el = (t, c, s) => { const e = document.createElement(t); e.className = c; e.textContent = s; return e; };
function invite() {
  const url = location.origin + '/nes#' + S.code; sheet('invite', 'Get player ' + (3 - S.me) + ' in', [el('p', '', 'On the other phone, open trivedipos.com/nes and type this code, or send the link.'), el('div', 'code', S.code)], [
    ['Send the link', async b => { try { if (navigator.share) await navigator.share({ title: 'Retro Duo', text: 'Play with me. Code ' + S.code, url }); else { await navigator.clipboard.writeText(url); b.textContent = 'Link copied'; } } catch (e) { /* closed */ } }, 'two'], ['Keep playing while you wait', closeMenu]]);
}
$('friend').onclick = () => { if (S.role === 'host' && !S.peer) invite(); };
$('menuBtn').onclick = () => {
  const snd = [muted ? 'Turn sound on' : 'Turn sound off', () => { muted = !muted; closeMenu(); }];
  if (S.role === 'guest') return sheet('menu', 'Menu', null, [['Keep playing', closeMenu, ''], [S.paused ? 'Ask to continue' : 'Pause for both', () => { text({ t: 'ask' }); closeMenu(); }], snd, ['Leave the game', () => ended('')]]);
  const was = S.paused; pause(true); const back = () => { closeMenu(); };
  D.onclose = () => { D.onclose = null; if (S.role === 'host') pause(false); };
  const K = KNOWN[game.id];
  sheet('menu', game.title, null, [['Keep playing', back, ''], ...(S.peer ? [] : [['Invite the other player', () => { D.onclose = null; pause(false); invite(); }, 'two']]),
    ['Swap: make me player ' + (3 - S.me), () => { S.me = 3 - S.me; document.body.className = 'p' + S.me; text({ t: 'you', p: 3 - S.me }); badge(); back(); }],
    ['Save this spot', async b => { const s = state(); b.textContent = s && await put('save:' + game.id, s) ? 'Saved' : 'Could not save'; }], ['Go back to the saved spot', async b => { const s = await get('save:' + game.id); if (s && restore(s)) back(); else b.textContent = 'Nothing saved yet'; }],
    ...(K ? [[K.quick, () => { battleCity(); back(); }]] : []), [K ? 'Back to the list of games' : 'Restart the game', () => { M._nes_reset(); back(); }], snd, ['Close the game', () => { D.onclose = null; ended(''); }]]);
};
document.addEventListener('visibilitychange', () => { if (!S.role) return; letGo(); if (document.hidden) { if (S.role === 'host') { keep(); if (!S.paused) { S.away = true; pause(true); } } else sendPad(); } else { stayOn(); wake(); if (S.away) { S.away = false; if (!D.open || D.dataset.k !== 'menu') pause(false); } } });
addEventListener('pagehide', keep);
async function picked(bytes, name, fromFile) {
  say('Opening the game'); try { await openGame(bytes, name); if (fromFile) put('last', { bytes: game.bytes, name: game.name }); say(''); } catch (e) { return say(e.message || 'That file did not open.'); }
  const K = KNOWN[game.id], saved = await get('auto:' + game.id), list = []; if (K) list.push([K.quick, () => { closeMenu(); begin(true); }, '']); if (saved) list.push(['Continue where I stopped', () => { closeMenu(); begin(false, saved); }]); list.push([K ? 'Show all the games' : 'Start from the beginning', () => { closeMenu(); begin(false); }, K || saved ? 'plain' : '']); list.push(['Cancel', closeMenu]); sheet('pick', game.title, null, list);
}
$('open').onclick = () => $('file').click(); $('file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) { if (f.size > 2 ** 26) return say('That file is too big to be one of these games.'); picked(new Uint8Array(await f.arrayBuffer()), f.name, true); } };
// ---- the private family game: kept by the owner behind his sign-in, played on the devices that opened his family link (nes-shelf.js)
const api = async (p, o) => { const r = await fetch('/nes/shelf' + p, { credentials: 'same-origin', ...o, headers: { 'x-duo': '1', ...(o && o.headers) } }), j = await r.json().catch(() => ({})); if (!r.ok) throw Error(j.error || 'That did not work. Try again.'); return j; };
const post = (p, b) => api(p, { method: 'POST', body: JSON.stringify(b || {}) }), bare = n => n.replace(/\.\w+$/, '').replace(/(\s*[([][^)\]]*[)\]])+$/, '') || n;
let shelf = {};
async function playShelf() { const b = $('family'); b.disabled = true; say('Getting the game'); try { const r = await fetch('/nes/shelf/file', { credentials: 'same-origin' }); if (!r.ok) throw Error('The family game is not here any more.'); await picked(new Uint8Array(await r.arrayBuffer()), shelf.name); } catch (e) { say(e.message); } b.disabled = false; }
function showShelf(s) {
  shelf = s; const b = $('family'); b.hidden = !s.name; b.textContent = 'Play ' + bare(s.name || ''); b.onclick = playShelf; $('own').hidden = s.owner || !!s.name; if (s.name) $('resume').hidden = true;
  if (s.name) { $('start').querySelector('p').textContent = 'The game is ready. This device runs it; a friend can join with a code.'; $('open').className = 'big plain'; $('open').textContent = 'Open another file'; }
  const x = $('shelf'); x.hidden = !s.owner; if (!s.owner) return; x.textContent = ''; const btn = (t, f, c) => { const e = document.createElement('button'); e.className = 'big ' + (c ?? 'plain'); e.textContent = t; e.onclick = async () => { e.disabled = true; try { await f(e); } catch (er) { say(er.message); } e.disabled = false; }; return e; };
  x.append(el('h2', '', 'Your family game')); const up = btn(s.name ? 'Change the file' : 'Upload the game file', () => $('shelfFile').click(), s.name ? 'plain' : 'two');
  if (!s.name) { x.append(el('p', '', 'Upload your game file once. Only you and the family devices you let in can play it.'), up); return; }
  const url = location.origin + '/nes#family=' + s.key;
  x.append(el('p', '', bare(s.name) + ' is loaded. ' + (s.key ? 'Send this link to your family. Each phone or computer opens it once and the game is there from then on.' : 'The family link is off. Devices already in can still play.')));
  if (s.key) x.append(btn('Send the family link', async e => { try { if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ title: 'Retro Duo', text: 'Our family game', url }); else { await navigator.clipboard.writeText(url); e.textContent = 'Link copied'; } } catch (er) { if (er.name !== 'AbortError') prompt('Copy this link', url); } }, 'two'));
  x.append(btn(s.key ? 'Turn the link off' : 'Make a new link', async () => showShelf(await post('/link', { on: !s.key }))), el('p', 'gap', s.devices.length ? 'Devices let in: ' + s.devices.length + ' of ' + s.max : 'No family devices yet. Up to ' + s.max + ' can be let in.'));
  for (const d of s.devices) { const r = el('div', 'row', ''); r.append(el('span', '', d.name + ', since ' + new Date(d.added).toLocaleDateString()), btn('Remove', async () => showShelf(await post('/drop', { id: d.id })), '')); r.lastChild.className = ''; x.append(r); }
  x.append(up, btn('Remove the game', async e => { if (e.dataset.sure) showShelf(await post('/remove')); else { e.dataset.sure = 1; e.textContent = 'Tap again to remove it for everyone'; } }));
}
$('shelfFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { say('Uploading'); const g = unpack(new Uint8Array(await f.arrayBuffer()), f.name); showShelf(await api('/file?name=' + encodeURIComponent(g.name), { method: 'PUT', body: g.bytes })); say(''); } catch (er) { say(er.message); } };
async function checkShelf() {
  const k = /^#family=([a-f0-9]{48})$/.exec(location.hash); if (k) { history.replaceState(null, '', location.pathname); try { await post('/join', { key: k[1] }); say(''); } catch (e) { say(e.message); } }
  try { showShelf(await api('')); } catch (e) { /* no internet: a file kept on this phone still works */ }
}
async function home() { const l = await get('last'); const b = $('resume'); b.hidden = !l || !!shelf.name; if (l) { const t = bare(l.name); b.textContent = 'Play ' + t; b.onclick = () => picked(l.bytes, l.name); $('open').className = 'big plain'; $('open').textContent = 'Open another file'; } }
$('join').onsubmit = e => { e.preventDefault(); const c = $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (!/^[A-HJ-NP-Z2-9]{5}$/.test(c)) return say('The code is 5 letters and numbers, like K7MPA.'); $('code').blur(); join(c); };
const link = () => { const h = location.hash.slice(1).toUpperCase(); if (/^[A-HJ-NP-Z2-9]{5}$/.test(h) && !S.role) { $('code').value = h; $('start').hidden = true; } else $('start').hidden = false; }; addEventListener('hashchange', () => { link(); if (/^#family=/.test(location.hash)) checkShelf(); }); link(); home().then(checkShelf);
})();
