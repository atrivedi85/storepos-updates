// The house as a real 3D model you can turn (three.js, MIT). Built into assets/house/h3d.js by get-3d.sh.
// The app gives it a canvas, the model file of a floor, and what is there right now (cars, people).
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';

let r, scene, cam, ctl, sun, cv, opt = {}, floors = {}, cur = null, curKey = '', want = null, figs = {}, last = 0, dirty = true, goal = null, raf = 0, on = false;
let prop = null, propBusy = null, scriptBusy = null, tags = [], tagSets = {}, tagsOn = false, roofOff = false, wedge = null, picked = null;   // the whole property (only when the house pack has one)
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

function start(canvas, o) {
  cv = canvas; opt = o || {};
  r = new THREE.WebGLRenderer({canvas: cv, antialias: !opt.tv, alpha: true, powerPreference: 'high-performance'});
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  r.shadowMap.enabled = !opt.tv; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
  scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(38, 16 / 9, .15, 900);
  ctl = new OrbitControls(cam, cv); ctl.enableDamping = true; ctl.maxPolarAngle = Math.PI * .49; ctl.autoRotateSpeed = .5; ctl.autoRotate = !!opt.spin;
  ctl.addEventListener('change', () => { dirty = true }); ctl.addEventListener('start', () => { goal = null });
  scene.add(new THREE.HemisphereLight(0xffffff, 0x56606c, 1.5));
  sun = new THREE.DirectionalLight(0xfff1dc, 2.6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .03; scene.add(sun, sun.target);
  let tap = 0; cv.addEventListener('pointerup', e => { const n = Date.now(); if (e.isPrimary && e.pointerType !== 'touch' && n - tap < 320) home(true); tap = n });
  fingers();
}
/* Fingers work like a map: one finger slides the ground, two fingers pinch to zoom, twist to turn, and both up or down to tilt.
   A double tap goes back to the start view. (A mouse still turns with the left button and slides with the right.) */
function fingers() {
  ctl.touches = {ONE: -1, TWO: -1};   // the turning control leaves fingers alone; this does them
  let g = null, lastTap = 0, moved = 0; const sp = new THREE.Spherical(), off = new THREE.Vector3(), right = new THREE.Vector3(), fwd = new THREE.Vector3();
  const pts = e => [...e.touches].map(t => [t.clientX, t.clientY]);
  const begin = e => { const p = pts(e); g = {p, p0: p, n: p.length, mode: ''}; goal = null; if (p.length === 1) moved = 0 };
  cv.addEventListener('touchstart', e => { e.preventDefault(); begin(e) }, {passive: false});
  cv.addEventListener('touchmove', e => {
    e.preventDefault(); if (!g) return; const p = pts(e); if (p.length !== g.n) return begin(e);
    const H = cv.getBoundingClientRect().height || 1; off.copy(cam.position).sub(ctl.target); sp.setFromVector3(off);
    if (p.length === 1) {
      const dx = p[0][0] - g.p[0][0], dy = p[0][1] - g.p[0][1]; moved += Math.abs(dx) + Math.abs(dy);
      const k = sp.radius * 2 * Math.tan(cam.fov * Math.PI / 360) / H; right.setFromMatrixColumn(cam.matrix, 0); right.y = 0; right.normalize(); fwd.set(-right.z, 0, right.x);
      const tilt = Math.max(.35, Math.cos(sp.phi));   // looking flat across the ground, a finger covers more of it
      ctl.target.addScaledVector(right, -dx * k).addScaledVector(fwd, -dy * k / tilt);
    } else if (p.length >= 2) {
      const d = q => Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]) || 1, an = q => Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]);
      // one thing at a time, decided by how the two fingers start out: both sliding up or down together = tilt;
      // anything else = zoom (pinch) and turn (twist), and the picture turns the same way the fingers do
      if (!g.mode) { const u = [p[0][0] - g.p0[0][0], p[0][1] - g.p0[0][1]], v = [p[1][0] - g.p0[1][0], p[1][1] - g.p0[1][1]];
        if (Math.max(Math.hypot(u[0], u[1]), Math.hypot(v[0], v[1])) > 10) g.mode = u[1] * v[1] > 0 && Math.abs(u[1]) > 1.4 * Math.abs(u[0]) && Math.abs(v[1]) > 1.4 * Math.abs(v[0]) && Math.abs(d(p) - d(g.p0)) < 24 ? 'tilt' : 'turn' }
      if (g.mode === 'tilt') sp.phi = Math.min(ctl.maxPolarAngle, Math.max(.06, sp.phi - ((p[0][1] - g.p[0][1]) + (p[1][1] - g.p[1][1])) / 2 * .006));
      else if (g.mode === 'turn') { sp.radius = Math.min(ctl.maxDistance, Math.max(ctl.minDistance, sp.radius * d(g.p) / d(p)));
        let da = an(p) - an(g.p); if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; sp.theta += da }
      moved += 99;
    }
    if (PP()) ctl.target.y = PP().ground(ctl.target.x, ctl.target.z);
    cam.position.copy(ctl.target).add(off.setFromSpherical(sp)); cam.lookAt(ctl.target); g.p = p; dirty = true;
  }, {passive: false});
  const end = e => { e.preventDefault(); if (e.touches.length) return begin(e);
    if (g && g.n === 1 && moved < 14) { const n = e.timeStamp; if (n - lastTap < 400) { home(true); lastTap = 0 } else lastTap = n } g = null };
  cv.addEventListener('touchend', end, {passive: false}); cv.addEventListener('touchcancel', end, {passive: false});
}
function size(w, h, px, shift) {   // w,h: the canvas as the page lays it out; px: real dots per layout dot; shift: how far to slide the house left (the side panel)
  if (!r) return; r.setPixelRatio(1); r.setSize(Math.round(w * px), Math.round(h * px), false); cam.aspect = w / h;
  if (shift) cam.setViewOffset(w, h, shift, 0, w, h); else cam.clearViewOffset(); cam.updateProjectionMatrix(); dirty = true;
}
function home(smooth) {
  if (!cur) return; if (PP()) return go(0, smooth);
  const f = cur, up = cam.aspect < 1.2 ? 1.75 : 1.12, p = new THREE.Vector3(f.c.x + 1.25 * f.R * up, f.c.y + 1.25 * f.R * up, f.c.z + .75 * f.R * up);
  if (smooth) goal = {p, t: f.c.clone()}; else { cam.position.copy(p); ctl.target.copy(f.c); ctl.update() } dirty = true;
}
function person() {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({color: 0x3d8dff, emissive: 0x1d5fd0, emissiveIntensity: .55, roughness: .45});
  const add = (geo, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o };
  add(new THREE.CapsuleGeometry(.1, .7, 4, 10), -.12, .45, 0); add(new THREE.CapsuleGeometry(.1, .7, 4, 10), .12, .45, 0);
  add(new THREE.SphereGeometry(.27, 16, 12), 0, 1.22, 0).scale.set(1, 1.45, .72); add(new THREE.SphereGeometry(.17, 16, 12), 0, 1.82, 0);
  add(new THREE.CapsuleGeometry(.06, .55, 4, 8), -.32, 1.18, 0); add(new THREE.CapsuleGeometry(.06, .55, 4, 8), .32, 1.18, 0);
  for (const [rad, al] of [[1.05, .28], [.66, .35]]) { const d = new THREE.Mesh(new THREE.CircleGeometry(rad, 40), new THREE.MeshBasicMaterial({color: 0x4da3ff, transparent: true, opacity: al, depthWrite: false})); d.rotation.x = -Math.PI / 2; d.position.y = .04; g.add(d) }
  g.scale.setScalar(1.12); return g;
}
function load(id, src, info) {
  if (floors[id]) return Promise.resolve(floors[id]);
  return new Promise((ok, no) => loader.load(src, g => {
    const m = g.scene, b = new THREE.Box3(), t = new THREE.Box3(), ts = new THREE.Vector3(), lay = {};
    m.updateMatrixWorld(true);
    m.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (o.material.transparent && o.material.opacity < .6) o.castShadow = false; t.setFromObject(o); t.getSize(ts); if (Math.max(ts.x, ts.z) < 60) b.union(t) } });
    for (const n of info.layers || []) { const o = m.getObjectByName('lay_' + n); if (o) { o.visible = false; lay[n] = o; if (n.startsWith('p_')) o.traverse(x => { if (x.isMesh) { x.material = x.material.clone(); x.userData.op = x.material.opacity } }) } }
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(ts); c.y = b.min.y; m.visible = false; scene.add(m);
    ok(floors[id] = {m, lay, c, R: Math.max(s.x, s.z) / 2, H: info.ground, y: b.min.y});
  }, null, no));
}
/* ---------- the whole property: land, lake, both houses, barn (drawn by the pack's own prop.js), with the 1st floor inside it ---------- */
// the pack's own prop.js: where the cameras hang, and how to draw the property
// another place with its own drawing (a business, a second property): the pack has one file for it, which sets
// window.HouseSites[id] = {build, ground, PLACES, CAMS, SUN:[[sun from],[sun to],half width]}. It is shown alone, without the house.
const sites = {}, siteBusy = {};
function loadSite(id, src) {
  if (sites[id]) return Promise.resolve(sites[id].f);
  return siteBusy[id] || (siteBusy[id] = new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onerror = () => { delete siteBusy[id]; no(Error('could not load ' + src)) };
    s.onload = () => { try { const P = (window.HouseSites || {})[id], m = new THREE.Group(), lifts = []; for (const g of P.build()) { g.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (o.material && o.material.transparent && o.material.opacity < .6) o.castShadow = false } }); m.add(g); const o = g.getObjectByName('roof'); if (o) lifts.push(o) }
      m.visible = false; scene.add(m); sites[id] = {P, lifts, f: {m, lay: {}, H: null, y: 0, c: new THREE.Vector3(), R: 40}}; ok(sites[id].f) } catch (e) { delete siteBusy[id]; no(e) } };
    document.head.append(s) }));
}
const PP = () => sites[curKey] ? sites[curKey].P : curKey === 'out' && prop ? prop.P : null;   // the land the view is over now
function loadScript(src) {
  if (window.HouseProp) return Promise.resolve();
  return scriptBusy || (scriptBusy = new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onerror = () => { scriptBusy = null; no(Error('could not load ' + src)) }; s.onload = () => ok(); document.head.append(s) }));
}
function loadProp(src) {
  if (prop) return Promise.resolve(prop);
  return propBusy || (propBusy = loadScript(src).then(() => new Promise((ok, no) => {
    { try {
      const P = window.HouseProp, groups = P.build(), lifts = [];
      for (const g of groups) { g.visible = false; g.traverse(m => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; if (m.material && m.material.transparent && m.material.opacity < .6) m.castShadow = false } }); scene.add(g); for (const n of ['shell', 'barnroof']) { const o = g.getObjectByName(n); if (o) lifts.push(o) } }
      ok(prop = {P, groups, lifts, yard: null, cars: {}});
    } catch (e) { propBusy = null; no(e) } }
  })));
}
function setProp(yes, f) {
  if (!prop) return;
  for (const g of prop.groups) g.visible = yes;
  if (f) {
    if (!prop.yard) {   // the small yard of the house model is replaced by the real land
      const b = new THREE.Box3(), c = new THREE.Vector3(), P = prop.P; prop.yard = [];
      f.m.traverse(o => { if (!o.isMesh) return; const n = o.material.name; b.setFromObject(o); b.getCenter(c); const d = P.sdf(P.HOUSE, c.x, c.z);
        if (n === '#22352a' || n === '#a09a90' || n === '#6d6a64' || (c.x < 8.2 && c.z > -16.45 && d > .1) || (n === '#35603f' && d > .3 && (c.z > -.5 || b.max.y > 1.6))) prop.yard.push(o) });
      const src = f.lay.blue || f.lay.veh;   // a parked car to show at the spots outside the house model
      if (src) for (const [id, [x, z, turn]] of Object.entries(P.CARS || {})) {
        const was = src.visible; src.visible = true; const k = src.clone(true); src.visible = was; b.setFromObject(k); b.getCenter(c);
        const piv = new THREE.Group(); piv.position.set(x, P.ground(x, z) - b.min.y, z); piv.rotation.y = turn; k.position.x -= c.x; k.position.z -= c.z; k.visible = true; piv.add(k); piv.visible = false; scene.add(piv); prop.cars[id] = piv }
    }
    for (const o of prop.yard) o.visible = !yes;
  }
  if (!yes) for (const id in prop.cars) prop.cars[id].visible = false;
  for (const o of prop.lifts) o.visible = yes && !roofOff;
}
function light(out, f) {
  const S = sites[curKey] && sites[curKey].P.SUN;
  if (S) { sun.position.set(...S[0]); sun.target.position.set(...S[1]); Object.assign(sun.shadow.camera, {left: -S[2], right: S[2], top: S[2], bottom: -S[2], near: 1, far: S[2] * 6}); ctl.minDistance = 1.5; ctl.maxDistance = S[2] * 5 }
  else if (out) { sun.position.set(-30, 110, 120); sun.target.position.set(35, 0, 25); Object.assign(sun.shadow.camera, {left: -95, right: 95, top: 95, bottom: -95, near: 10, far: 330}); ctl.minDistance = 1.5; ctl.maxDistance = 330 }
  else { const R = f.R; sun.position.set(f.c.x + R * .9, f.c.y + R * 1.6, f.c.z + R * .5); sun.target.position.copy(f.c); Object.assign(sun.shadow.camera, {left: -R * 1.3, right: R * 1.3, top: R * 1.3, bottom: -R * 1.3, near: 1, far: R * 5}); ctl.minDistance = R * .12; ctl.maxDistance = R * 4 }
  sun.shadow.camera.updateProjectionMatrix(); if (r) r.shadowMap.needsUpdate = true;
}
function go(i, smooth) {
  if (!PP()) return; const [, p, t] = PP().PLACES[i] || PP().PLACES[0], P = new THREE.Vector3(...p), T = new THREE.Vector3(...t);
  if (cam.aspect < 1.2) P.sub(T).multiplyScalar(1.35).add(T);
  if (smooth) goal = {p: P, t: T}; else { goal = null; cam.position.copy(P); ctl.target.copy(T); ctl.update() } dirty = true;
}
function makeTags(key) {
  for (const t of tags) t.el.style.display = 'none'; if (picked) pick(null);
  const P = sites[key] ? sites[key].P : window.HouseProp; tags = tagSets[key] || []; if (tagSets[key] || !opt.tags || !P) return;
  // on a floor's own view the cameras of that floor, at that floor's height; outside, all of them
  const list = key === 'out' || sites[key] ? P.CAMS : P.CAMS.filter(c => ((P.FLOORS || {})[key] || []).includes(c[0])).map(c => key === '1' ? [c[0], c[1], c[2], 0] : [c[0], [c[1][0], 2.4, c[1][2]], [c[2][0], .4, c[2][2]], 0]);
  tags = tagSets[key] = [];
  for (const c of list) { const el = document.createElement('button'), i = document.createElement('i'), e = document.createElement('em'), th = document.createElement('span'); el.className = 'ctag'; e.textContent = c[0]; th.className = 'th'; th.dataset.n = c[0]; const ln = document.createElement('b'); ln.className = 'ln'; el.setAttribute('aria-label', c[0] + ' camera'); el.append(ln, i, th, e);
    el.onclick = ev => { ev.stopPropagation(); pick(picked === c ? null : c) }; el.style.display = 'none'; opt.tags.append(el); tags.push({el, p: new THREE.Vector3(...c[1]), c}) }
}
// the chosen camera: an orange wedge shows where it looks, and the app shows its live picture in a small window
function pick(c) {
  picked = c; for (const t of tags) t.el.classList.toggle('sel', t.c === c);
  if (!wedge) { wedge = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4, 1, true), new THREE.MeshBasicMaterial({color: 0xffa043, transparent: true, opacity: .3, side: THREE.DoubleSide, depthWrite: false})); wedge.geometry.rotateY(Math.PI / 4); wedge.geometry.translate(0, -.5, 0); scene.add(wedge) }
  wedge.visible = !!c;
  if (c) { const a = new THREE.Vector3(...c[1]), d = new THREE.Vector3(...c[2]).sub(a), L = Math.min(d.length(), 24); d.normalize(); wedge.position.copy(a); wedge.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d); wedge.scale.set(L * .75, L, L * .55) }
  dirty = true; opt.onCam && opt.onCam(c ? c[0] : null);
}
const tv = new THREE.Vector3();
function placeTags() {
  if (!tagsOn || !tags.length) return; const W = opt.tags.clientWidth, H = opt.tags.clientHeight, used = [], taken = [], slots = []; let shots = 0;
  for (let k = 0; 24 + k * 212 + 198 < W - 520; k++) slots.push([24 + k * 212, 104]); for (let k = 1; 104 + k * 124 + 114 < H - 230; k++) slots.push([24, 104 + k * 124]);
  for (const q of tags.map(t => { tv.copy(t.p).project(cam); return {t, x: (tv.x + 1) / 2 * W, y: (1 - tv.y) / 2 * H, z: tv.z} }).sort((a, b) => a.z - b.z)) {
    const off = q.z > 1 || q.x < -20 || q.x > W + 20 || q.y < 0 || q.y > H || (q.t.c[3] && !roofOff); q.t.el.style.display = off ? 'none' : ''; if (off) continue;
    // nearest first: a small live picture if there is room for one, else the name, else only the dot
    // (a wide screen, a TV: names only, so nothing covers the drawing; the live pictures are in the column on the right)
    const wide = W >= 1600, big = wide ? [230, 175] : [330, 250], free = (w, h) => !used.some(u => q.y < u.y + u.h && u.y < q.y + h && q.x < u.x + u.w && u.x < q.x + w);
    const w = 60 + q.t.c[0].length * 13, el = q.t.el, th = el.children[2], ln = el.children[0];
    if (wide) {
      // a wide screen (a TV): the live pictures sit along the top and the left edge, off the drawing, each with a thin line to its camera
      let best = -1, bd = 1e9; if (q.t.slot >= 0 && q.t.slot < slots.length && !taken[q.t.slot]) best = q.t.slot; else for (let k = 0; k < slots.length; k++) if (!taken[k]) { const d = Math.hypot(slots[k][0] + 99 - q.x, slots[k][1] + 57 - q.y); if (d < bd) { bd = d; best = k } }
      const pic = best >= 0, name = free(w, 44); if (name) used.push({x: q.x, y: q.y, w, h: 44});
      el.classList.toggle('pic', pic); el.classList.toggle('edge', pic); el.classList.toggle('dot', !name); el.style.transform = `translate(${q.x - 16}px,${q.y - 18}px)`;
      q.t.slot = best; if (pic) { taken[best] = 1; const sx = slots[best][0], sy = slots[best][1], dx = sx + 99 - q.x, dy = sy + 57 - q.y;
        th.style.transform = `translate(${sx - q.x + 16}px,${sy - q.y + 18}px)`; ln.style.width = Math.hypot(dx, dy) + 'px'; ln.style.transform = `rotate(${Math.atan2(dy, dx)}rad)` }
      continue;
    }
    if (th.style.transform) { th.style.transform = ''; el.classList.remove('edge') }
    const pic = shots < 6 && q.x + big[0] < W + 40 && q.y + big[1] < H + 40 && free(big[0], big[1]), name = pic || free(w, 44);
    if (pic) { shots++; used.push({x: q.x, y: q.y, w: big[0], h: big[1]}) } else if (name) used.push({x: q.x, y: q.y, w, h: 44});
    el.classList.toggle('pic', pic); el.classList.toggle('dot', !name); el.style.transform = `translate(${q.x - 16}px,${q.y - 18}px)`;
  }
}
// what to show: {floor, src, info, layers:{name:{v,dim}}, at:[{f,x,y,k}]}
// for the whole property: {floor:'out', prop:'prop.js', src/info of the 1st floor, layers, at, people:[{id,x,z}], cars:{spot:true}}
async function show(st) {
  want = st; const out = st.floor === 'out', fl = out ? '1' : st.floor;
  const f = st.site ? await loadSite(st.floor, st.site) : await load(fl, st.src, st.info); if (st.prop && !st.site) await (out ? loadProp(st.prop) : loadScript(st.prop).catch(() => {})); if (want !== st) return;
  if (curKey !== st.floor) { if (cur) cur.m.visible = false; if (prop) setProp(false, floors['1']); cur = f; curKey = st.floor; f.m.visible = true;
    if (out) setProp(true, f); makeTags(st.floor); light(out, f); if (sites[curKey]) for (const o of sites[curKey].lifts) o.visible = !roofOff; if (out) go(0, false); else home(false) }
  let ch = false;
  for (const n in f.lay) { const l = st.layers[n], v = !!(l && l.v), o = f.lay[n]; if (o.visible !== v) { o.visible = v; ch = true }
    if (v && n.startsWith('p_')) o.traverse(x => { if (x.isMesh) { const op = l.dim ? .35 : x.userData.op; if (x.material.opacity !== op) { x.material.opacity = op; x.material.transparent = op < 1; ch = true } } }) }
  const use = {}, cnt = {};
  for (const p of st.at || []) { if ((p.f || '1') !== fl || !f.H) continue; const id = p.k + '#' + (cnt[p.k] = (cnt[p.k] || 0) + 1), H = f.H, w = H[6] * p.x + H[7] * p.y + 1, X = (H[0] * p.x + H[1] * p.y + H[2]) / w, Y = (H[3] * p.x + H[4] * p.y + H[5]) / w;
    let g = figs[id]; if (!g) { g = figs[id] = person(); g.position.set(X, f.y, -Y); scene.add(g) } g.userData.to = new THREE.Vector3(X, f.y, -Y); use[id] = 1; ch = true }
  if (out) {
    for (const p of st.people || []) { const id = 'o:' + p.id, y = prop.P.ground(p.x, p.z); let g = figs[id]; if (!g) { g = figs[id] = person(); g.position.set(p.x, y, p.z); scene.add(g); ch = true } g.userData.to = new THREE.Vector3(p.x, y, p.z); use[id] = 1 }
    for (const id in prop.cars) { const v = !!(st.cars && st.cars[id]); if (prop.cars[id].visible !== v) { prop.cars[id].visible = v; ch = true } }
  }
  for (const id in figs) if (!use[id]) { scene.remove(figs[id]); delete figs[id]; ch = true }
  if (ch) { r.shadowMap.needsUpdate = true; dirty = true }
}
let lazy = 0;
function tick() {
  raf = on ? requestAnimationFrame(tick) : 0; if (!cur) return;
  if (opt.tv && ++lazy % 3) return;   // a TV stick: a third of the frames is plenty for a slow turn, and keeps the remote quick
  if (goal) { cam.position.lerp(goal.p, .09); ctl.target.lerp(goal.t, .09); if (cam.position.distanceTo(goal.p) < .05) goal = null; dirty = true }
  for (const id in figs) { const g = figs[id], to = g.userData.to; if (to && g.position.distanceToSquared(to) > 1e-4) { g.position.lerp(to, .06); dirty = true; r.shadowMap.needsUpdate = true } }
  ctl.update();
  if (PP()) { const y = PP().ground(cam.position.x, cam.position.z) + .5; if (cam.position.y < y) { cam.position.y = y; dirty = true } }
  if (dirty) { dirty = false; r.render(scene, cam); placeTags() }
}
window.House3D = {
  THREE, start, size, show, home, go: i => go(i, true),
  places: () => sites[curKey] ? sites[curKey].P.PLACES.map(p => p[0]) : window.HouseProp ? window.HouseProp.PLACES.map(p => p[0]) : [],
  placeKey: () => sites[curKey] ? curKey : 'out',
  roof(off) { roofOff = off; if (sites[curKey]) { for (const o of sites[curKey].lifts) o.visible = !off; r.shadowMap.needsUpdate = true; dirty = true } if (prop && curKey === 'out') { for (const o of prop.lifts) o.visible = !off; r.shadowMap.needsUpdate = true; dirty = true } },
  cams(yes) { tagsOn = yes; if (!yes) { for (const t of tags) t.el.style.display = 'none'; if (picked) pick(null) } dirty = true },
  unpick() { if (picked) pick(null) },
  view: () => [ctl.target.x, ctl.target.y, ctl.target.z, cam.position.distanceTo(ctl.target), Math.atan2(cam.position.x - ctl.target.x, cam.position.z - ctl.target.z)].map(v => Math.round(v * 100) / 100),   // for tests
  // the cameras that have room for a small live picture right now: [name, the place to put the picture]
  shots: () => tagsOn ? tags.filter(t => t.el.style.display !== 'none' && t.el.classList.contains('pic')).map(t => [t.c[0], t.el.querySelector('.th')]) : [],
  run(yes) { on = yes; if (yes && !raf) { dirty = true; if (r) r.shadowMap.needsUpdate = true; tick() } },
  spin(yes) { if (ctl) ctl.autoRotate = yes },
  loaded: id => !!floors[id]
};
