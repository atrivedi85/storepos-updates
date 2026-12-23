/* Math Quest effects: one canvas over the whole game for sparks, slashes, rings, numbers, coins, confetti,
   combo flames and the gentle drifting lights of each realm. Particles are capped, the loop stops when the tab
   is hidden, and with "Less motion" (or the device's own setting) only still, fading numbers are shown. */
(function () {
'use strict';
const MAX = 260, TAU = Math.PI * 2;
const layer = document.querySelector('#fx');
const cv = document.createElement('canvas'), g = cv.getContext('2d');
layer.appendChild(cv);
let W = 0, H = 0, dpr = 1, raf = 0, last = 0, isCalm = () => false;
let parts = [], motes = [], realm = 0, flameAt = null, flameN = 0, skip = false;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const out = t => 1 - Math.pow(1 - t, 3);
const FONT = '"MQ Display",ui-rounded,"SF Pro Rounded","Nunito","Trebuchet MS",system-ui,sans-serif';

function size() {
  W = window.innerWidth; H = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, Math.min(W, H) >= 900 ? 3 : 2);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  seed(); wake();
}
/* a soft round light, drawn once per colour and then only copied */
const dots = {};
function dot(color) {
  if (dots[color]) return dots[color];
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, '#fff'); r.addColorStop(0.22, color); r.addColorStop(0.5, color + '66'); r.addColorStop(1, color + '00');
  x.fillStyle = r; x.fillRect(0, 0, 64, 64);
  return (dots[color] = c);
}

function add(p) {
  if (parts.length >= MAX) parts.shift();
  p.t = -(p.delay || 0); parts.push(p); wake();
}
function wake() { if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }

/* ---------- ambience ---------- */
const AIR = {
  0: { n: 22, col: ['#ffe9a8', '#c9b6ff', '#9fd8ff'], vy: -9, vx: 3, r: [3, 9], star: 0.25 },
  1: { n: 20, col: ['#fff3a6', '#ffffff', '#ffd27a'], vy: -8, vx: 12, r: [2, 6], star: 0 },
  2: { n: 26, col: ['#7ff8e8', '#c79bff', '#8ab8ff'], vy: -6, vx: 0, r: [3, 10], star: 0.2 },
  3: { n: 22, col: ['#ffe28a', '#ffffff', '#ffc4a0'], vy: 7, vx: 14, r: [2, 8], star: 0.35 }
};
function seed() {
  const a = AIR[realm];
  motes = isCalm() || !a ? [] : Array.from({ length: W > 900 ? a.n + 8 : a.n }, () => ({
    x: rnd(0, W), y: rnd(0, H), r: rnd(a.r[0], a.r[1]), c: pick(a.col), ph: rnd(0, TAU), sp: rnd(0.5, 1.4), star: Math.random() < a.star
  }));
}
function star4(x, y, r, color) {
  g.fillStyle = color; g.beginPath();
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, q = i % 2 ? r * 0.26 : r; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
  g.fill();
}
function drawMotes(dt, now) {
  const a = AIR[realm];
  for (const m of motes) {
    m.y += a.vy * m.sp * dt; m.x += (a.vx * m.sp + Math.sin(now / 1400 + m.ph) * 9) * dt;
    if (m.y < -12) m.y = H + 10; if (m.y > H + 12) m.y = -10; if (m.x > W + 12) m.x = -10; if (m.x < -12) m.x = W + 10;
    const glow = 0.5 + 0.5 * Math.sin(now / 700 * m.sp + m.ph);
    g.globalAlpha = 0.18 + 0.5 * glow;
    if (m.star) star4(m.x, m.y, m.r * (0.6 + 0.6 * glow), m.c);
    else g.drawImage(dot(m.c), m.x - m.r, m.y - m.r, m.r * 2, m.r * 2);
  }
  g.globalAlpha = 1;
}

/* ---------- drawing each kind ---------- */
const DRAW = {
  spark(p, k, dt) {
    p.vy += p.grav * dt; p.vx *= 1 - 2.2 * dt; p.vy *= 1 - 1.4 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    g.globalAlpha = 1 - k * k;
    g.strokeStyle = p.c; g.lineWidth = p.r * (1 - k); g.lineCap = 'round';
    g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); g.stroke();
    g.drawImage(dot(p.c), p.x - p.r * 1.6, p.y - p.r * 1.6, p.r * 3.2, p.r * 3.2);
  },
  twinkle(p, k, dt) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    g.globalAlpha = Math.sin(Math.PI * k); star4(p.x, p.y, p.r * (0.5 + Math.sin(Math.PI * k)), p.c);
  },
  ring(p, k) {
    g.globalAlpha = 1 - k; g.strokeStyle = p.c; g.lineWidth = 1 + 9 * (1 - k);
    g.beginPath(); g.arc(p.x, p.y, 8 + p.r * out(k), 0, TAU); g.stroke();
  },
  flash(p, k) {
    g.globalAlpha = 1 - k; const r = p.r * (0.6 + 0.6 * out(k)); g.drawImage(dot(p.c), p.x - r, p.y - r, r * 2, r * 2);
  },
  slash(p, k) {
    const head = out(Math.min(1, k * 1.7)), tail = out(Math.max(0, k * 1.7 - 0.55));
    g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.globalAlpha = 1 - k * k;
    const half = p.r, from = -half + 2 * half * tail, to = -half + 2 * half * head;
    if (to > from) {
      const mid = (from + to) / 2;
      g.fillStyle = p.c; g.beginPath(); g.moveTo(from, 0); g.quadraticCurveTo(mid, -p.r * 0.42, to, 0); g.quadraticCurveTo(mid, -p.r * 0.18, from, 0); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.moveTo(from, 0); g.quadraticCurveTo(mid, -p.r * 0.34, to, 0); g.quadraticCurveTo(mid, -p.r * 0.25, from, 0); g.fill();
    }
    g.restore();
  },
  text(p, k) {
    const pop = p.still ? 1 : k < 0.18 ? 0.4 + 0.95 * out(k / 0.18) : k < 0.32 ? 1.35 - 0.35 * out((k - 0.18) / 0.14) : 1;
    const y = p.y - (p.still ? 0 : 74 * out(k));
    g.globalAlpha = k > 0.7 ? Math.max(0, (1 - k) / 0.3) : 1;
    g.save(); g.translate(Math.max(p.w / 2 + 6, Math.min(W - p.w / 2 - 6, p.x)), y); g.scale(pop, pop);
    g.font = '800 ' + p.s + 'px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = p.s * 0.2; g.strokeStyle = 'rgba(30,12,60,.85)'; g.strokeText(p.text, 0, 2);
    const f = g.createLinearGradient(0, -p.s / 2, 0, p.s / 2); f.addColorStop(0, '#fff'); f.addColorStop(0.45, p.c[0]); f.addColorStop(1, p.c[1]);
    g.fillStyle = f; g.fillText(p.text, 0, 0); g.restore();
  },
  coin(p, k) {
    const e = k * k * (3 - 2 * k), u = 1 - e;
    const x = u * u * p.x + 2 * u * e * p.cx + e * e * p.tx, y = u * u * p.y + 2 * u * e * p.cy + e * e * p.ty;
    const r = p.r * (1 - 0.3 * e), flat = Math.max(0.2, Math.abs(Math.cos(k * 11 + p.ph)));
    g.globalAlpha = 1;
    g.save(); g.translate(x, y); g.scale(flat, 1);
    g.fillStyle = '#b86e00'; g.beginPath(); g.arc(0, 1.5, r, 0, TAU); g.fill();
    g.fillStyle = '#ffc933'; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
    g.fillStyle = '#ffe98a'; g.beginPath(); g.arc(-r * 0.12, -r * 0.14, r * 0.62, 0, TAU); g.fill();
    star4(0, 0, r * 0.55, '#d98a00'); g.restore();
  },
  confetti(p, k, dt) {
    p.vy = Math.min(p.vy + 420 * dt, 190); p.vx *= 1 - 1.2 * dt; p.x += (p.vx + Math.sin(p.t * 4 + p.ph) * 34) * dt; p.y += p.vy * dt;
    g.globalAlpha = k > 0.8 ? (1 - k) / 0.2 : 1;
    g.save(); g.translate(p.x, p.y); g.rotate(p.ph + p.t * p.spin); g.scale(1, Math.cos(p.t * 7 + p.ph));
    g.fillStyle = p.c; g.fillRect(-p.r / 2, -p.r * 0.8, p.r, p.r * 1.6); g.restore();
  },
  flame(p, k, dt) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.75 * (1 - k);
    const r = p.r * (1 - 0.6 * k); g.drawImage(dot(k < 0.35 ? '#ffd23a' : k < 0.7 ? '#ff7a1f' : '#e23a3a'), p.x - r, p.y - r, r * 2, r * 2);
    g.globalCompositeOperation = 'source-over';
  }
};

function frame(now) {
  if (document.hidden) { raf = 0; return; }
  raf = -1;   // busy drawing: anything added now must not start a second loop
  const busy = parts.length || flameAt;
  /* with only the slow drifting lights on screen, every other frame is enough */
  if (!busy && (skip = !skip)) { raf = requestAnimationFrame(frame); return; }
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  if (motes.length) drawMotes(dt, now);
  if (flameAt && flameAt.el.isConnected && !flameAt.el.hidden) {
    if (++flameN % 2 === 0) { const b = flameAt.box; add({ kind: 'flame', x: rnd(b.left + 6, b.right - 6), y: rnd(b.top, b.top + 10), vx: rnd(-8, 8), vy: rnd(-55, -25), r: rnd(7, 7 + flameAt.power * 2), life: rnd(0.4, 0.75) }); }
  } else flameAt = null;
  parts = parts.filter(p => {
    p.t += dt;
    if (p.t < 0) return true;
    const k = p.t / p.life;
    if (k >= 1) { if (p.done) p.done(); return false; }
    DRAW[p.kind](p, k, dt); return true;
  });
  g.globalAlpha = 1;
  raf = parts.length || motes.length || flameAt ? requestAnimationFrame(frame) : 0;
}

/* ---------- what the game asks for ---------- */
const BRIGHT = ['#ffd23a', '#ff6b8a', '#4fe6a8', '#6fb2ff', '#c58bff'];
function burst(x, y, color, n) {
  if (isCalm()) return;
  for (let i = 0; i < (n || 14); i++) {
    const a = rnd(0, TAU), v = rnd(110, 430);
    add({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, grav: 380, r: rnd(3, 6), c: color || pick(BRIGHT), life: rnd(0.5, 0.95) });
  }
}
function twinkles(x, y, spread, n, color) {
  if (isCalm()) return;
  for (let i = 0; i < n; i++) add({ kind: 'twinkle', x: x + rnd(-spread, spread), y: y + rnd(-spread, spread), vx: rnd(-10, 10), vy: rnd(-34, -6), r: rnd(4, 10), c: color || pick(['#fff', '#ffe98a', '#bdf3ff']), life: rnd(0.6, 1.2), delay: rnd(0, 0.35) });
}
/* a sword or claw hit: slash trail, flash, ring and sparks. dir is 1 when it comes from the left */
function hit(x, y, dir, color) {
  if (isCalm()) return;
  const c = color || '#ffd23a';
  add({ kind: 'slash', x, y, a: dir > 0 ? 0.7 : Math.PI - 0.7, r: 86, c, life: 0.34 });
  add({ kind: 'slash', x, y: y + 8, a: dir > 0 ? -0.5 : Math.PI + 0.5, r: 62, c, life: 0.34, delay: 0.07 });
  add({ kind: 'flash', x, y, r: 90, c, life: 0.3 });
  add({ kind: 'ring', x, y, r: 82, c: '#fff', life: 0.45, delay: 0.03 });
  burst(x, y, c, 16); burst(x, y, '#ffffff', 7);
}
function ring(x, y, color, r) { if (!isCalm()) add({ kind: 'ring', x, y, r: r || 90, c: color || '#fff', life: 0.6 }); }
const TONE = { dmg: ['#ffe14d', '#ff9a14'], ouch: ['#ff9aa4', '#f0364e'], heal: ['#a4ffd0', '#20c777'] };
function float(x, y, text, cls) {
  const s = cls === 'dmg' ? 46 : 32;
  g.font = '800 ' + s + 'px ' + FONT;
  add({ kind: 'text', x, y, text: String(text), s, w: g.measureText(text).width, c: TONE[cls] || ['#fff', '#d9ccff'], life: 1.1, still: isCalm() });
}
/* coins fly from a point to the element that counts them */
function coins(x, y, target, n, done) {
  if (isCalm() || !target || !target.isConnected) { if (done) done(); return; }
  const r = target.getBoundingClientRect(), tx = r.left + 12, ty = r.top + r.height / 2;
  n = Math.min(18, Math.max(5, n || 10));
  for (let i = 0; i < n; i++) add({ kind: 'coin', x, y, cx: x + rnd(-150, 150), cy: y + rnd(-130, 60), tx, ty, r: rnd(9, 13), ph: rnd(0, 6), life: rnd(0.7, 0.95), delay: i * 0.045, done: i === 0 ? done : null });
}
function confetti(n) {
  if (isCalm()) return;
  for (let i = 0; i < (n || 90); i++) {
    const left = i % 2 === 0;
    add({ kind: 'confetti', x: left ? -10 : W + 10, y: rnd(H * 0.15, H * 0.6), vx: (left ? 1 : -1) * rnd(80, Math.max(220, W * 0.7)), vy: rnd(-420, -120), r: rnd(6, 11), c: pick(BRIGHT), ph: rnd(0, TAU), spin: rnd(-5, 5), life: rnd(2.2, 3.4), delay: rnd(0, 0.25) });
  }
}
function treasure(x, y, tier) {
  if (isCalm()) return;
  const c = tier === 'gold' ? '#ffd23a' : tier === 'silver' ? '#bfe4ff' : '#ffb45a';
  add({ kind: 'flash', x, y, r: 180, c, life: 0.7 }); ring(x, y, c, 130); add({ kind: 'ring', x, y, r: 180, c: '#fff', life: 0.7, delay: 0.12 });
  burst(x, y, c, 34); burst(x, y, null, 16); twinkles(x, y, 100, 16);
}
function levelUp(x, y) {
  if (isCalm()) return;
  add({ kind: 'flash', x, y, r: 200, c: '#c58bff', life: 0.8 });
  for (let i = 0; i < 3; i++) add({ kind: 'ring', x, y, r: 110 + i * 45, c: i % 2 ? '#fff' : '#ffd23a', life: 0.75, delay: i * 0.14 });
  burst(x, y, '#ffd23a', 30); twinkles(x, y, 130, 22);
}
/* small flames on the "in a row" badge; bigger with a longer chain */
function flames(el, combo) {
  if (!el || combo < 2 || isCalm()) { flameAt = null; return; }
  flameAt = { el, box: el.getBoundingClientRect(), power: Math.min(6, combo) }; wake();
}
/* a number that ticks up or down to its new value */
function count(el, from, to, ms) {
  if (!el) return;
  if (isCalm() || from === to) { el.textContent = to; return; }
  const start = performance.now(), dur = ms || 900;
  el.textContent = from;
  const step = now => {
    const k = Math.min(1, (now - start) / dur);
    el.textContent = Math.round(from + (to - from) * out(Math.max(0, k)));
    if (k < 1 && el.isConnected) requestAnimationFrame(step); else el.textContent = to;
  };
  requestAnimationFrame(step);
}
/* a new screen: old effects go, the new realm's lights come in */
function scene(r) {
  parts = []; flameAt = null; realm = r || 0;
  seed();
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  wake();
}

window.addEventListener('resize', size);
document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else wake(); });
window.MQFx = { setup: calm => { isCalm = calm; size(); }, scene, burst, twinkles, hit, ring, float, coins, confetti, treasure, levelUp, flames, count };
})();
