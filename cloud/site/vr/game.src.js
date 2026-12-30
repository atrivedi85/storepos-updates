// Drone Blaster: a small shooting game for a VR headset's browser (WebXR). Also plays with a mouse on a computer.
// Friendly on purpose: you shoot flying robot drones and targets, nothing else. Three.js (MIT) is the only library.
import * as THREE from 'three';

const $ = s => document.querySelector(s);
const r = new THREE.WebGLRenderer({ antialias: true }); r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.setSize(innerWidth, innerHeight); r.xr.enabled = true; r.xr.setReferenceSpaceType('local-floor');
document.body.append(r.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#070b16'); scene.fog = new THREE.Fog('#070b16', 30, 90);
const cam = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, .05, 200); cam.position.set(0, 1.6, 0);
const rig = new THREE.Group(); rig.add(cam); scene.add(rig);
scene.add(new THREE.HemisphereLight('#bcd4ff', '#20263a', 1.6)); const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(4, 10, 6); scene.add(sun);
addEventListener('resize', () => { if (r.xr.isPresenting) return; cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); r.setSize(innerWidth, innerHeight) });

const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .6, ...o }), glow = c => new THREE.MeshBasicMaterial({ color: c });

/* ---------- the arena ---------- */
{
  const g = new THREE.GridHelper(120, 60, '#2c7be5', '#16233f'); g.position.y = .01; scene.add(g);
  const f = new THREE.Mesh(new THREE.CircleGeometry(60, 48), M('#0b1222')); f.rotation.x = -Math.PI / 2; scene.add(f);
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.3, .06, 32), M('#1b2c4f')); pad.position.y = .03; scene.add(pad);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, .03, 8, 48), glow('#3ea6ff')); ring.rotation.x = Math.PI / 2; ring.position.y = .07; scene.add(ring);
  const s = new Float32Array(900); for (let i = 0; i < 300; i++) { const a = Math.random() * 6.283, e = .15 + Math.random() * 1.3, d = 95; s.set([Math.cos(a) * Math.cos(e) * d, Math.sin(e) * d, Math.sin(a) * Math.cos(e) * d], i * 3) }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(s, 3)); scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: '#cfe0ff', size: .5, fog: false })));
  for (let i = 0; i < 14; i++) { const a = -Math.PI * .9 + i * Math.PI * 1.8 / 13 - Math.PI / 2, h = 3 + (i * 7 % 5) * 1.6, p = new THREE.Mesh(new THREE.BoxGeometry(1.6, h, 1.6), M('#12203c')); p.position.set(Math.cos(a) * 34, h / 2, Math.sin(a) * 34); scene.add(p);
    const t = new THREE.Mesh(new THREE.BoxGeometry(1.7, .12, 1.7), glow(i % 2 ? '#3ea6ff' : '#ff8a3d')); t.position.set(p.position.x, h + .06, p.position.z); scene.add(t) }
}

/* ---------- words in the world (score board, buttons) ---------- */
function board(w, h) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round(1024 * h / w); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true })); m.userData.last = '';
  m.userData.say = (lines, bg = 'rgba(8,14,30,.82)') => { const k = JSON.stringify(lines) + bg; if (k === m.userData.last) return; m.userData.last = k; const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height);
    x.fillStyle = bg; x.beginPath(); x.roundRect(0, 0, c.width, c.height, 40); x.fill(); x.textAlign = 'center'; x.textBaseline = 'middle';
    lines.forEach(([txt, size, col], i) => { x.font = '700 ' + size + 'px system-ui,sans-serif'; x.fillStyle = col || '#fff'; x.fillText(txt, c.width / 2, c.height * (i + .5) / lines.length, c.width - 60) }); t.needsUpdate = true };
  return m;
}
const hud = board(3.2, 1.1); hud.position.set(0, 3.5, -9); scene.add(hud);
const menu = board(3.4, 1.9); menu.position.set(0, 1.75, -4.2); scene.add(menu);
const startBtn = new THREE.Mesh(new THREE.CylinderGeometry(.42, .42, .12, 28), M('#31d07c', { emissive: '#0c6b3b' })); startBtn.rotation.x = Math.PI / 2; startBtn.position.set(0, .95, -4); scene.add(startBtn);
const startTxt = board(.62, .26); startTxt.position.set(0, .95, -3.92); scene.add(startTxt); startTxt.userData.say([['START', 150, '#04220f']], 'rgba(0,0,0,0)');

/* ---------- sound (made on the spot, no files) ---------- */
let ac = null; const beep = (f, d = .08, type = 'square', v = .06, to) => { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; if (to) o.frequency.exponentialRampToValueAtTime(to, ac.currentTime + d);
  g.gain.value = v; g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + d); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + d) } catch (e) {} };

/* ---------- the two blasters (one per hand); on a computer, one that follows the mouse ---------- */
function blaster(col) {
  const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.BoxGeometry(.05, .07, .22), M('#dfe7f5')); b.position.set(0, -.01, -.06); g.add(b);
  const h = new THREE.Mesh(new THREE.BoxGeometry(.04, .11, .05), M('#39445e')); h.position.set(0, -.08, .02); h.rotation.x = .3; g.add(h);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, .06, 10), glow(col)); tip.rotation.x = Math.PI / 2; tip.position.set(0, 0, -.2); g.add(tip);
  const aim = new THREE.Mesh(new THREE.CylinderGeometry(.002, .002, 1, 4), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .35 })); aim.rotation.x = Math.PI / 2; aim.scale.y = 6; aim.position.z = -3.2; g.add(aim);
  g.userData.col = col; return g;
}
const hands = [0, 1].map(i => { const c = r.xr.getController(i), col = i ? '#ff8a3d' : '#3ea6ff'; c.add(blaster(col)); c.userData = { col, next: 0, pad: null, held: false }; rig.add(c);
  c.addEventListener('connected', e => { c.userData.pad = e.data.gamepad || null; c.visible = true }); c.addEventListener('disconnected', () => { c.userData.pad = null; c.userData.held = false });
  c.addEventListener('selectstart', () => { c.userData.held = true }); c.addEventListener('selectend', () => { c.userData.held = false }); return c });
const mouseGun = blaster('#3ea6ff'); mouseGun.position.set(.22, -.2, -.45); cam.add(mouseGun);
const mouse = { held: false, next: 0, dir: new THREE.Vector3(0, 0, -1) };
const ndc = new THREE.Vector2(), rayc = new THREE.Raycaster();
r.domElement.addEventListener('pointermove', e => { ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1) });
r.domElement.addEventListener('pointerdown', e => { ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); mouse.held = true }); addEventListener('pointerup', () => { mouse.held = false });

/* ---------- shots, drones, sparks ---------- */
const shots = [], drones = [], sparks = [], P = new THREE.Vector3(), Q = new THREE.Vector3(), D = new THREE.Vector3();
const shotGeo = new THREE.CylinderGeometry(.018, .018, .5, 6); shotGeo.rotateX(Math.PI / 2);
function fire(from, dir, col) { const m = new THREE.Mesh(shotGeo, glow(col)); m.position.copy(from); m.lookAt(Q.copy(from).add(dir)); m.userData = { v: dir.clone().multiplyScalar(42), life: 1.6 }; scene.add(m); shots.push(m); beep(880, .07, 'square', .05, 300) }
const KINDS = { scout: { col: '#ff5a5a', r: .3, hp: 1, pts: 10, sp: 1 }, tank: { col: '#b06bff', r: .46, hp: 3, pts: 30, sp: .62 }, zip: { col: '#ffd23e', r: .22, hp: 1, pts: 25, sp: 1.7 }, gold: { col: '#ffe98a', r: .26, hp: 1, pts: 100, sp: 1.1, bonus: true } };
function drone(kind) {
  const k = KINDS[kind], g = new THREE.Group(); const body = new THREE.Mesh(new THREE.IcosahedronGeometry(k.r, 1), M(k.col, { emissive: k.col, emissiveIntensity: .25, flatShading: true })); g.add(body);
  const eye = new THREE.Mesh(new THREE.SphereGeometry(k.r * .38, 12, 8), glow('#ffffff')); eye.position.z = k.r * .8; g.add(eye); const pu = new THREE.Mesh(new THREE.SphereGeometry(k.r * .18, 8, 6), glow('#101522')); pu.position.z = k.r * 1.12; g.add(pu);
  const ringm = new THREE.Mesh(new THREE.TorusGeometry(k.r * 1.35, k.r * .07, 6, 20), M('#dfe7f5')); ringm.rotation.x = Math.PI / 2; g.add(ringm);
  const a = -Math.PI / 2 + (Math.random() - .5) * (Math.PI * (k.bonus ? 1.1 : .95)), d = 22 + Math.random() * 8;
  g.position.set(Math.cos(a) * d, 1.2 + Math.random() * 3.2, Math.sin(a) * d);
  g.userData = { kind, k, hp: k.hp, t: Math.random() * 9, body, ring: ringm, side: (Math.random() - .5) * 2, speed: k.sp * (2.1 + wave * .22) * (.85 + Math.random() * .3), across: k.bonus ? (Math.random() < .5 ? -1 : 1) : 0 };
  if (k.bonus) g.position.set(g.userData.across * -16, 2 + Math.random() * 2, -11 - Math.random() * 4);
  scene.add(g); drones.push(g);
}
function burst(at, col, n = 14) { for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.TetrahedronGeometry(.06 + Math.random() * .05), glow(col)); m.position.copy(at); m.userData = { v: new THREE.Vector3((Math.random() - .5) * 6, Math.random() * 5, (Math.random() - .5) * 6), life: .7 }; scene.add(m); sparks.push(m) } }
const buzz = (c, v, ms) => { try { const a = c && c.userData.pad && c.userData.pad.hapticActuators; if (a && a[0]) a[0].pulse(v, ms) } catch (e) {} };

/* ---------- the game ---------- */
let state = 'menu', score = 0, best = 0, shields = 3, wave = 1, left = 0, spawnAt = 0, waveNote = 0, hitFlash = 0, shotsFired = 0, hits = 0;
try { best = +localStorage.getItem('blaster_best') || 0 } catch (e) {}
const head = new THREE.Vector3();
function showMenu(over) {
  state = over ? 'over' : 'menu'; startBtn.visible = startTxt.visible = menu.visible = true;
  const acc = shotsFired ? Math.round(hits / shotsFired * 100) : 0;
  menu.userData.say(over ? [['GAME OVER', 120, '#ff7a7a'], ['Score ' + score + '   Best ' + best, 80], ['Wave ' + wave + '   Aim ' + acc + '%', 64, '#9fb6dd'], ['Shoot START to play again', 60, '#8ff0b8']]
    : [['DRONE BLASTER', 120, '#7fc4ff'], ['Shoot the flying robots before they reach you', 56], ['Pull the trigger to shoot. You have 3 shields.', 56, '#9fb6dd'], ['Shoot START to begin', 64, '#8ff0b8']]);
}
function begin() { for (const d of drones.splice(0)) scene.remove(d); score = 0; shields = 3; wave = 1; shotsFired = hits = 0; state = 'play'; startBtn.visible = startTxt.visible = menu.visible = false; newWave(); beep(440, .12, 'triangle', .08, 880) }
function newWave() { left = 5 + wave * 3; spawnAt = 0; waveNote = 2.2 }
function end() { if (score > best) { best = score; try { localStorage.setItem('blaster_best', best) } catch (e) {} } showMenu(true); beep(300, .5, 'sawtooth', .07, 80) }
showMenu(false);

function shoot(c, origin, dir, now, holder) {
  if (now < holder.next) return; holder.next = now + .16; fire(origin, dir, c ? c.userData.col : '#3ea6ff'); buzz(c, .5, 35); if (state === 'play') shotsFired++;
}
let last = 0;
function frame(ms) {
  const now = ms / 1000, dt = Math.min(.05, now - last || .016); last = now;
  const xr = r.xr.isPresenting; mouseGun.visible = !xr; for (const c of hands) c.visible = xr;
  // triggers
  if (xr) for (const c of hands) { const pad = c.userData.pad, down = c.userData.held || !!(pad && pad.buttons[0] && pad.buttons[0].pressed); if (down) { c.getWorldPosition(P); c.getWorldDirection(D).negate(); shoot(c, P.addScaledVector(D, .22), D, now, c.userData) } }
  else { rayc.setFromCamera(ndc, cam); mouse.dir.copy(rayc.ray.direction); mouseGun.getWorldPosition(P); Q.copy(rayc.ray.origin).addScaledVector(mouse.dir, 30); D.copy(Q).sub(P).normalize(); mouseGun.lookAt(Q); if (mouse.held) shoot(null, P.addScaledVector(D, .2), D, now, mouse) }
  // shots
  for (let i = shots.length - 1; i >= 0; i--) { const s = shots[i], u = s.userData; s.position.addScaledVector(u.v, dt); u.life -= dt; let gone = u.life <= 0;
    if (!gone && state !== 'play' && s.position.distanceTo(startBtn.position) < .55) { gone = true; burst(startBtn.position, '#31d07c'); begin() }
    if (!gone) for (let j = drones.length - 1; j >= 0; j--) { const d = drones[j]; if (s.position.distanceTo(d.position) < d.userData.k.r + .14) { gone = true; hits++; d.userData.hp--; burst(s.position, d.userData.k.col, 5); beep(520, .05, 'triangle', .07);
        if (d.userData.hp <= 0) { score += d.userData.k.pts; burst(d.position, d.userData.k.col, 18); beep(d.userData.k.bonus ? 1200 : 220, .18, 'sawtooth', .08, d.userData.k.bonus ? 2400 : 60); for (const c of hands) buzz(c, .3, 40); scene.remove(d); drones.splice(j, 1) } else d.userData.body.material.emissiveIntensity = 1.2; break } }
    if (gone) { scene.remove(s); shots.splice(i, 1) } }
  // drones fly at your head
  cam.getWorldPosition(head);
  for (let i = drones.length - 1; i >= 0; i--) { const d = drones[i], u = d.userData; u.t += dt; u.ring.rotation.z += dt * 4; u.body.material.emissiveIntensity += (.25 - u.body.material.emissiveIntensity) * dt * 6;
    if (u.across) { d.position.x += u.across * u.speed * 2.2 * dt; d.position.y += Math.sin(u.t * 3) * dt; d.lookAt(head); if (Math.abs(d.position.x) > 18) { scene.remove(d); drones.splice(i, 1) } continue }
    D.copy(head).sub(d.position); const dist = D.length(); D.normalize(); d.position.addScaledVector(D, u.speed * dt); Q.set(-D.z, 0, D.x); d.position.addScaledVector(Q, Math.sin(u.t * 1.7) * u.side * 1.4 * dt); d.position.y += Math.cos(u.t * 2.3) * .5 * dt; d.position.y = Math.max(.5, d.position.y); d.lookAt(head);
    if (dist < .75) { scene.remove(d); drones.splice(i, 1); burst(d.position, '#ffffff', 10); shields--; hitFlash = .35; beep(140, .3, 'sawtooth', .1, 60); for (const c of hands) buzz(c, 1, 160); if (shields <= 0 && state === 'play') end() } }
  // sparks
  for (let i = sparks.length - 1; i >= 0; i--) { const s = sparks[i], u = s.userData; u.v.y -= 9 * dt; s.position.addScaledVector(u.v, dt); s.rotation.x += dt * 9; u.life -= dt; if (u.life <= 0) { scene.remove(s); sparks.splice(i, 1) } }
  // waves
  if (state === 'play') { waveNote -= dt; spawnAt -= dt;
    if (left > 0 && spawnAt <= 0 && drones.length < 5 + wave) { const q = Math.random(); drone(q < .07 ? 'gold' : wave >= 3 && q < .25 ? 'tank' : wave >= 2 && q < .5 ? 'zip' : 'scout'); left--; spawnAt = Math.max(.35, 1.5 - wave * .12) }
    if (left <= 0 && !drones.length) { wave++; score += 50; newWave(); beep(660, .1, 'triangle', .08); setTimeout(() => beep(990, .16, 'triangle', .08), 110) } }
  else if (state !== 'play' && drones.length < 2 && Math.random() < dt * .4) { wave = Math.max(wave, 1); drone('gold') }
  startBtn.scale.setScalar(1 + Math.sin(now * 4) * .05);
  hud.userData.say(state === 'play' ? [[waveNote > 0 ? 'WAVE ' + wave : 'Score ' + score, 150, waveNote > 0 ? '#7fc4ff' : '#fff'], ['Shields ' + '●'.repeat(Math.max(0, shields)) + '○'.repeat(3 - Math.max(0, shields)) + '    Wave ' + wave, 84, shields > 1 ? '#8ff0b8' : '#ff9a9a']] : [['Best ' + best, 130, '#ffd23e'], ['trivedipos.com/vr', 70, '#9fb6dd']]);
  hitFlash = Math.max(0, hitFlash - dt); scene.background.setRGB(.027 + hitFlash * 1.6, .043, .086); scene.fog.color.copy(scene.background);
  r.render(scene, cam);
}
r.setAnimationLoop(frame);

/* ---------- getting into VR ---------- */
const btn = $('#enter'), note = $('#note');
async function setup() {
  const ok = navigator.xr && await navigator.xr.isSessionSupported('immersive-vr').catch(() => false);
  if (!ok) { btn.textContent = 'Play here with the mouse'; btn.onclick = () => { $('#top').classList.add('hide') }; note.textContent = 'To play in VR, open this page in the browser inside your headset.'; return }
  btn.textContent = 'Enter VR'; btn.onclick = async () => { try { const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] }); await r.xr.setSession(s); $('#top').classList.add('hide'); s.addEventListener('end', () => $('#top').classList.remove('hide')) } catch (e) { note.textContent = 'VR did not start: ' + (e && e.message || e) } };
}
setup();
window.__game = { get state() { return state }, get score() { return score }, get shields() { return shields }, get wave() { return wave }, drones, shots, begin };   // for tests
