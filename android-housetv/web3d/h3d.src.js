// The house as a real 3D model you can turn (three.js, MIT). Built into assets/house/h3d.js by get-3d.sh.
// The app gives it a canvas, the model file of a floor, and what is there right now (cars, people).
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';

let r, scene, cam, ctl, sun, cv, opt = {}, floors = {}, cur = null, want = null, figs = {}, last = 0, dirty = true, goal = null, raf = 0, on = false;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

function start(canvas, o) {
  cv = canvas; opt = o || {};
  r = new THREE.WebGLRenderer({canvas: cv, antialias: !opt.tv, alpha: true, powerPreference: 'high-performance'});
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  r.shadowMap.enabled = !opt.tv; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
  scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(38, 16 / 9, .1, 600);
  ctl = new OrbitControls(cam, cv); ctl.enableDamping = true; ctl.maxPolarAngle = Math.PI * .49; ctl.autoRotateSpeed = .5; ctl.autoRotate = !!opt.spin;
  ctl.addEventListener('change', () => { dirty = true }); ctl.addEventListener('start', () => { goal = null });
  scene.add(new THREE.HemisphereLight(0xffffff, 0x56606c, 1.5));
  sun = new THREE.DirectionalLight(0xfff1dc, 2.6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .03; scene.add(sun, sun.target);
  let tap = 0; cv.addEventListener('pointerup', e => { const n = Date.now(); if (e.isPrimary && n - tap < 320) home(true); tap = n });
}
function size(w, h, px, shift) {   // w,h: the canvas as the page lays it out; px: real dots per layout dot; shift: how far to slide the house left (the side panel)
  if (!r) return; r.setPixelRatio(1); r.setSize(Math.round(w * px), Math.round(h * px), false); cam.aspect = w / h;
  if (shift) cam.setViewOffset(w, h, shift, 0, w, h); else cam.clearViewOffset(); cam.updateProjectionMatrix(); dirty = true;
}
function home(smooth) {
  if (!cur) return; const f = cur, up = cam.aspect < 1.2 ? 1.75 : 1.12, p = new THREE.Vector3(f.c.x + 1.25 * f.R * up, f.c.y + 1.25 * f.R * up, f.c.z + .75 * f.R * up);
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
// what to show: {floor, src, info, layers:{name:{v,dim}}, at:[{f,x,y,k}]}
async function show(st) {
  want = st; const f = await load(st.floor, st.src, st.info); if (want !== st) return;
  if (cur !== f) { if (cur) cur.m.visible = false; cur = f; f.m.visible = true; const R = f.R;
    sun.position.set(f.c.x + R * .9, f.c.y + R * 1.6, f.c.z + R * .5); sun.target.position.copy(f.c); const sc = sun.shadow.camera; sc.left = sc.bottom = -R * 1.3; sc.right = sc.top = R * 1.3; sc.near = 1; sc.far = R * 5; sc.updateProjectionMatrix();
    ctl.minDistance = R * .12; ctl.maxDistance = R * 4; home(false) }
  let ch = false;
  for (const n in f.lay) { const l = st.layers[n], v = !!(l && l.v), o = f.lay[n]; if (o.visible !== v) { o.visible = v; ch = true }
    if (v && n.startsWith('p_')) o.traverse(x => { if (x.isMesh) { const op = l.dim ? .35 : x.userData.op; if (x.material.opacity !== op) { x.material.opacity = op; x.material.transparent = op < 1; ch = true } } }) }
  const use = {}, cnt = {};
  for (const p of st.at || []) { if ((p.f || '1') !== st.floor || !f.H) continue; const id = p.k + '#' + (cnt[p.k] = (cnt[p.k] || 0) + 1), H = f.H, w = H[6] * p.x + H[7] * p.y + 1, X = (H[0] * p.x + H[1] * p.y + H[2]) / w, Y = (H[3] * p.x + H[4] * p.y + H[5]) / w;
    let g = figs[id]; if (!g) { g = figs[id] = person(); g.position.set(X, f.y, -Y); scene.add(g) } g.userData.to = new THREE.Vector3(X, f.y, -Y); use[id] = 1; ch = true }
  for (const id in figs) if (!use[id]) { scene.remove(figs[id]); delete figs[id]; ch = true }
  if (ch) { r.shadowMap.needsUpdate = true; dirty = true }
}
function tick() {
  raf = on ? requestAnimationFrame(tick) : 0; if (!cur) return;
  if (goal) { cam.position.lerp(goal.p, .09); ctl.target.lerp(goal.t, .09); if (cam.position.distanceTo(goal.p) < .05) goal = null; dirty = true }
  for (const id in figs) { const g = figs[id], to = g.userData.to; if (to && g.position.distanceToSquared(to) > 1e-4) { g.position.lerp(to, .06); dirty = true; r.shadowMap.needsUpdate = true } }
  ctl.update(); if (dirty) { dirty = false; r.render(scene, cam) }
}
window.House3D = {
  start, size, show, home,
  run(yes) { on = yes; if (yes && !raf) { dirty = true; if (r) r.shadowMap.needsUpdate = true; tick() } },
  spin(yes) { if (ctl) ctl.autoRotate = yes },
  loaded: id => !!floors[id]
};
