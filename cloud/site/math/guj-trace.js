/* Gujarati world of Math Quest: two games. "Trace It" (paint over a big letter or number with a finger) and
   "Letter Hunt" (find every copy of one letter on a tree). No stroke order is taught or shown. */
(function () {
'use strict';
if (!window.MQGuj) return;

const style = document.createElement('style');
style.textContent = `
.g-trace,.g-hunt{container-type:size}
.g-trace .tw,.g-hunt .hw{flex:1;min-height:0;display:grid;gap:10px;grid-template-columns:minmax(0,1fr)}
.g-trace .tw{grid-template-rows:auto minmax(0,1fr) auto auto;grid-template-areas:"info" "stage" "meter" "acts"}
.g-trace .info,.g-hunt .info{grid-area:info;display:flex;align-items:center;gap:12px;padding:8px 12px;width:min(100%,620px);justify-self:center}
.g-trace .txt,.g-hunt .txt{flex:1;min-width:0;display:grid;line-height:1.25}
.g-trace .txt .w{font-size:28px;color:#c2410c}
.g-trace .txt small,.g-hunt .txt small{color:var(--soft);font-size:15px}
.g-trace .snd,.g-hunt .snd{width:56px;min-height:56px;flex:none;padding:0;font-size:24px}
.g-trace .count{flex:none;font-size:15px;color:var(--soft);white-space:nowrap}
.g-trace .stage{grid-area:stage;min-height:0;min-width:0;container-type:size;display:grid;place-items:center}
.g-trace .board{position:relative;width:min(100cqw,100cqh - 6px);aspect-ratio:1;border-radius:28px;border:4px solid #fff;background:radial-gradient(circle at 30% 22%,#fff 0,#fff8e8 45%,#ffe9bd 100%);box-shadow:0 6px 0 #c98a2e,0 14px 24px -10px rgb(15 5 45 / .8)}
.g-trace canvas{position:absolute;inset:0;width:100%;height:100%;border-radius:24px;touch-action:none;cursor:crosshair}
.g-trace .board.done{animation:gtpop .6s ease-out;background:radial-gradient(circle at 50% 45%,#fff 0,#fff3b8 55%,#ffd65c 100%)}
.g-trace .board.done canvas{cursor:default}
@keyframes gtpop{35%{transform:scale(1.06) rotate(-1.5deg)}65%{transform:scale(.98) rotate(1deg)}}
.g-trace .meter{grid-area:meter;justify-self:center;width:min(100%,620px);display:grid;gap:4px}
.g-trace .bar{height:18px;border-radius:12px;background:rgb(255 255 255 / .28);border:2px solid #fff;overflow:hidden}
.g-trace .bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#ff77b5,#ff9b45,#ffd21f,#3ecf73);transition:width .15s}
.g-trace .msg{margin:0;text-align:center;color:#fff;font-size:17px;font-weight:800;text-shadow:0 2px 5px rgb(10 4 34 / .95);min-height:23px}
.g-trace .msg.warn{color:#ffe27a}
.g-trace .acts{grid-area:acts;justify-self:center;display:flex;gap:12px;width:min(100%,620px);padding-bottom:6px}
.g-trace .acts .btn{flex:1;min-height:58px;font-size:20px}
.g-trace .acts [hidden]{display:none}
.g-trace .acts .call{animation:gtcall .8s ease-in-out 3}
@keyframes gtcall{50%{transform:scale(1.05)}}
@container (min-aspect-ratio:1/1){
  .g-trace .tw{grid-template-columns:minmax(0,1.35fr) minmax(250px,1fr);grid-template-rows:1fr auto auto auto 1fr;grid-template-areas:"stage ." "stage info" "stage meter" "stage acts" "stage .";column-gap:18px}
  .g-trace .info{flex-direction:column;text-align:center;padding:14px}
  .g-trace .txt{flex:none}
}

.g-hunt .hw{grid-template-rows:auto minmax(0,1fr);grid-template-areas:"info" "tree"}
.g-hunt .info .find{font-size:21px;font-weight:800;display:flex;align-items:center;gap:8px;flex-wrap:wrap;column-gap:8px}
.g-hunt .info .find b.gu{font-size:40px;color:#c2410c;line-height:1.15}
.g-hunt .found{display:flex;gap:4px;margin-top:2px}
.g-hunt .found i{width:15px;height:15px;border-radius:50%;background:#e3d8f7;box-shadow:inset 0 2px 3px rgb(50 20 110 / .3)}
.g-hunt .found i.on{background:radial-gradient(circle at 35% 30%,#9cf5ba,#17934c)}
.g-hunt .tree{grid-area:tree;min-height:0;min-width:0;container-type:size;display:grid;place-items:center}
.g-hunt .plant{--s:min(100cqw,100cqh - 40px,720px);display:flex;flex-direction:column;align-items:center}
.g-hunt .crown{position:relative;isolation:isolate;width:var(--s);height:var(--s);padding:calc(var(--s) * .035);display:grid;gap:calc(var(--s) * .014);grid-template-columns:repeat(var(--n),minmax(0,1fr));grid-template-rows:repeat(var(--n),minmax(0,1fr));border-radius:17%;
  background:radial-gradient(circle at 25% 20%,#8fe36a 0 9%,transparent 9.5%),radial-gradient(circle at 76% 34%,#46b54a 0 13%,transparent 13.5%),radial-gradient(circle at 30% 74%,#46b54a 0 15%,transparent 15.5%),radial-gradient(circle at 72% 82%,#2f9440 0 12%,transparent 12.5%),linear-gradient(170deg,#63cc55,#237a3a);box-shadow:inset 0 4px 0 rgb(255 255 255 / .3),0 12px 22px -10px rgb(10 5 40 / .8)}
.g-hunt .trunk{width:calc(var(--s) * .2);height:34px;margin-top:-4px;background:linear-gradient(90deg,#7a451f,#b9743a 45%,#6d3b18);border-radius:4px 4px 14px 14px;box-shadow:0 6px 0 -2px #2f9440}
.g-hunt .fruit{position:relative;min-width:0;min-height:0;padding:0;border:0;border-radius:50% 50% 48% 48%;cursor:pointer;display:grid;place-items:center;color:#4a1d00;
  background:radial-gradient(circle at 34% 26%,#fffdf0 0,#ffe98c 38%,#ffb52e 100%);box-shadow:inset 0 -4px 6px rgb(160 70 0 / .35),0 4px 6px rgb(5 40 10 / .5);font-size:calc(var(--s) / var(--n) * .52)}
.g-hunt .fruit::after{content:"";position:absolute;top:-3%;left:52%;width:24%;height:14%;border-radius:0 100% 0 100%;background:linear-gradient(135deg,#b7f36b,#2f9440);transform:rotate(-12deg)}
.g-hunt .fruit span{line-height:1;padding-top:.12em;pointer-events:none}
.g-hunt .fruit:focus-visible{outline:4px solid #fff;outline-offset:1px}
.g-hunt .fruit:active{transform:scale(.93)}
.g-hunt .fruit.got{cursor:default;color:#fff;background:radial-gradient(circle at 34% 26%,#b9ffd0 0,#2fc66a 45%,#0f7a3d 100%);text-shadow:0 2px 3px rgb(0 50 20 / .7);animation:ghpop .45s ease-out}
.g-hunt .fruit.got::before{content:"\\2713";position:absolute;right:2%;bottom:0;font:900 calc(var(--s) / var(--n) * .24)/1 system-ui,sans-serif;background:#fff;color:#0f7a3d;border-radius:50%;padding:.15em;text-shadow:none}
@keyframes ghpop{40%{transform:scale(1.22) rotate(8deg)}}
.g-hunt .crown.all .fruit:not(.got){opacity:.35}
.g-hunt .crown.all{animation:ghcheer .6s ease-out}
@keyframes ghcheer{40%{transform:scale(1.04)}}
.g-hunt .say{margin:0;height:24px;margin-top:-30px;position:relative;z-index:1;color:#fff;font-weight:800;font-size:16px;text-align:center;white-space:nowrap;text-shadow:0 2px 4px #000,0 0 8px #000}
@container (min-aspect-ratio:1/1){
  .g-hunt .hw{grid-template-columns:minmax(230px,1fr) minmax(0,1.8fr);grid-template-rows:minmax(0,1fr);grid-template-areas:"info tree"}
  .g-hunt .info{flex-direction:column;text-align:center;align-self:center;padding:16px}
  .g-hunt .txt{flex:none;justify-items:center}
  .g-hunt .info .find{justify-content:center}
}
.calm .g-trace .bar i{transition:none}
`;
document.head.appendChild(style);

/* ---------- Trace It ---------- */
const SIZE = 720, GOAL = 0.8, MAX_OUT = 0.4;
const canvas = () => { const c = document.createElement('canvas'); c.width = c.height = SIZE; return c; };

/* Draw one glyph centred in a square, sized to fit. `grow` fattens it by that many pixels all round. */
function glyph(ctx, text, box, fill, grow) {
  ctx.font = `700 ${box.font}px "MQ Gujarati","Noto Sans Gujarati","Nirmala UI",sans-serif`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = ctx.lineCap = 'round';
  ctx.fillStyle = fill; ctx.fillText(text, box.x, box.y);
  if (grow) { ctx.strokeStyle = fill; ctx.lineWidth = grow * 2; ctx.strokeText(text, box.x, box.y); }
}
function fit(text) {
  const c = canvas().getContext('2d');
  c.font = '700 400px "MQ Gujarati","Noto Sans Gujarati","Nirmala UI",sans-serif';
  const m = c.measureText(text), w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  const k = Math.min(SIZE * 0.76 / w, SIZE * 0.74 / h);
  return { font: 400 * k, x: (SIZE - w * k) / 2 + m.actualBoundingBoxLeft * k, y: (SIZE - h * k) / 2 + m.actualBoundingBoxAscent * k };
}
function alphaOf(text, box, grow) {
  const c = canvas(), x = c.getContext('2d', { willReadFrequently: true });
  glyph(x, text, box, '#000', grow);
  const d = x.getImageData(0, 0, SIZE, SIZE).data, a = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] > 120 ? 1 : 0;
  return a;
}
/* what the glyph is made of: points to cover, how wide the brush is, and where a finger still counts as "on it" */
function shapeOf(text) {
  const box = fit(text), a = alphaOf(text, box, 0), pts = [];
  let area = 0, edge = 0;
  for (let y = 1; y < SIZE - 1; y++) for (let x = 1; x < SIZE - 1; x++) {
    const i = y * SIZE + x; if (!a[i]) continue;
    area++; if (!a[i - 1] || !a[i + 1] || !a[i - SIZE] || !a[i + SIZE]) edge++;
    if (x % 7 === 0 && y % 7 === 0) pts.push({ x, y, on: false });
  }
  const wide = 2 * area / Math.max(1, edge);
  const r = Math.max(30, Math.min(52, wide * 0.6));
  return { text, box, pts, r, near: alphaOf(text, box, r * 0.6) };
}

window.MQGuj.game({
  id: 'trace', name: 'Trace It', icon: '✍️', kinds: ['letter', 'number'],
  start(api) {
    const items = api.items.slice(0, 4);
    let at = 0, skipped = 0, gone = false, raf = 0;
    let item, shape, covered, inside, outside, done, ready, pen = null, last = null, run = 0, lastOut = false;
    api.onLeave(() => { gone = true; cancelAnimationFrame(raf); });
    api.root.innerHTML = `<div class="tw">
      <div class="panel info"></div>
      <div class="stage"><div class="board"><canvas width="${SIZE}" height="${SIZE}" role="img"></canvas></div></div>
      <div class="meter"><div class="bar" role="progressbar" aria-label="How much of the shape is colored" aria-valuemin="0" aria-valuemax="100"><i></i></div><p class="msg" aria-live="polite"></p></div>
      <div class="acts"><button type="button" class="btn ghost" data-t="clear">Clear</button><button type="button" class="btn ghost" data-t="skip">Skip</button><button type="button" class="btn gold" data-t="next" hidden>Next</button></div></div>`;
    const $ = s => api.root.querySelector(s);
    const info = $('.info'), board = $('.board'), view = $('canvas'), ctx = view.getContext('2d'), bar = $('.bar'), msg = $('.msg');
    const bClear = $('[data-t=clear]'), bSkip = $('[data-t=skip]'), bNext = $('[data-t=next]');
    const guide = canvas(), trail = canvas(), paint = canvas(), clip = canvas(), tmp = canvas();
    const tx = trail.getContext('2d'), px = paint.getContext('2d'), qx = tmp.getContext('2d');

    const tell = (text, warn) => { if (msg.textContent !== text) msg.textContent = text; msg.classList.toggle('warn', !!warn); bClear.classList.toggle('call', !!warn && !api.calm()); };
    const speak = () => (item.kind === 'letter' ? api.sayText(item.g + '. ' + item.word.g) : api.say(item));
    const noun = () => (item.kind === 'number' ? 'number' : 'letter');

    function draw() {
      raf = 0; if (gone || !shape) return;
      ctx.clearRect(0, 0, SIZE, SIZE);
      ctx.drawImage(guide, 0, 0);
      if (done) {
        const g = ctx.createLinearGradient(100, 100, 620, 620);
        ['#ff3d8b', '#ff7a1a', '#f5a800', '#1fae5f', '#2f7df0', '#8b4de8'].forEach((c, i) => g.addColorStop(i / 5, c));
        /* paint the filled shape off screen first, so its glow stays behind it */
        qx.globalCompositeOperation = 'source-over'; qx.clearRect(0, 0, SIZE, SIZE); glyph(qx, item.g, shape.box, g, 8);
        ctx.save(); ctx.shadowColor = 'rgba(255,150,0,.85)'; ctx.shadowBlur = 36; ctx.drawImage(tmp, 0, 0); ctx.restore();
        ctx.fillStyle = '#fff';
        [[70, 110, 26], [640, 90, 34], [660, 560, 22], [90, 620, 30], [370, 46, 18]].forEach(([x, y, s]) => {
          ctx.beginPath(); ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x, y, x + s, y); ctx.quadraticCurveTo(x, y, x, y + s); ctx.quadraticCurveTo(x, y, x - s, y); ctx.quadraticCurveTo(x, y, x, y - s); ctx.fill();
        });
        return;
      }
      ctx.globalAlpha = 0.28; ctx.drawImage(trail, 0, 0); ctx.globalAlpha = 1;
      qx.globalCompositeOperation = 'source-over'; qx.clearRect(0, 0, SIZE, SIZE); qx.drawImage(paint, 0, 0);
      qx.globalCompositeOperation = 'destination-in'; qx.drawImage(clip, 0, 0);
      ctx.drawImage(tmp, 0, 0);
      if (pen !== null && last) {
        const g = ctx.createRadialGradient(last[0], last[1], 0, last[0], last[1], shape.r);
        g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.4, 'rgba(255,215,60,.7)'); g.addColorStop(1, 'rgba(255,120,200,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(last[0], last[1], shape.r, 0, 7); ctx.fill();
      }
    }
    const redraw = () => { if (!raf) raf = requestAnimationFrame(draw); };

    const amount = () => (shape && shape.pts.length ? covered / shape.pts.length : 0);
    function progress() {
      const v = done ? 100 : Math.min(99, Math.round(amount() / GOAL * 100));
      bar.firstChild.style.width = v + '%'; bar.setAttribute('aria-valuenow', v);
    }
    function clear() {
      if (done || !shape) return;
      shape.pts.forEach(p => { p.on = false; });
      covered = inside = outside = run = 0; last = null; pen = null; lastOut = false;
      tx.clearRect(0, 0, SIZE, SIZE); px.clearRect(0, 0, SIZE, SIZE);
      tell('Color the ' + noun() + ' with your finger'); progress(); redraw();
    }

    function line(c, a, b, w, col) {
      c.strokeStyle = col; c.lineWidth = w; c.lineCap = c.lineJoin = 'round';
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0] + 0.01, b[1]); c.stroke();
    }
    function stroke(a, b) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]); run += len;
      line(tx, a, b, shape.r * 0.7, '#6d4bd0');
      line(px, a, b, shape.r * 2, `hsl(${(330 + run * 0.22) % 360} 95% 55%)`);
      line(px, a, b, shape.r * 0.7, 'rgba(255,255,255,.28)');
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, r2 = shape.r * shape.r;
      for (const p of shape.pts) {
        if (p.on) continue;
        const k = l2 ? Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / l2)) : 0;
        const ex = p.x - a[0] - k * dx, ey = p.y - a[1] - k * dy;
        if (ex * ex + ey * ey <= r2) { p.on = true; covered++; }
      }
      /* count how much of the line, in small equal steps, runs away from the shape */
      const n = Math.max(1, Math.round(len / 8));
      for (let i = 1; i <= n; i++) {
        const x = Math.round(a[0] + dx * i / n), y = Math.round(a[1] + dy * i / n);
        lastOut = !(x >= 0 && y >= 0 && x < SIZE && y < SIZE && shape.near[y * SIZE + x]);
        const w = Math.max(0.15, len / n / 8);
        if (lastOut) outside += w; else inside += w;
      }
    }
    function check() {
      progress();
      const messy = outside > 12 && outside / (inside + outside) > MAX_OUT;
      if (messy) return tell('Stay on the ' + noun() + '. Tap Clear to try again.', true);
      if (amount() >= GOAL) return win();
      if (lastOut && pen !== null) tell('Stay on the ' + noun(), false);
      else tell(amount() > 0.5 ? 'Great! Fill in the rest' : 'Keep going!');
    }
    function win() {
      done = true; pen = null; progress(); board.classList.add('done');
      view.setAttribute('aria-label', item.g + ', colored in');
      tell(item.kind === 'letter' ? `You made it! It says "${item.t}"` : `You made it! ${item.n} is "${item.t}"`);
      bSkip.hidden = true; bClear.hidden = true; bNext.hidden = false; bNext.textContent = at === items.length - 1 ? 'Finish' : 'Next';
      api.right(item, board); redraw(); speak();
      bNext.focus({ preventScroll: true });
    }

    const point = e => { const r = view.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * SIZE, (e.clientY - r.top) / r.height * SIZE]; };
    view.addEventListener('pointerdown', e => {
      if (!ready || done || pen !== null || e.button > 0) return;
      e.preventDefault(); pen = e.pointerId;
      try { view.setPointerCapture(pen); } catch (err) { /* pointer already gone */ }
      last = point(e); stroke(last, last); api.sfx('tap'); check(); redraw();
    });
    view.addEventListener('pointermove', e => {
      if (e.pointerId !== pen || done) return;
      e.preventDefault();
      const p = point(e); stroke(last, p); last = p; check(); redraw();
    });
    const lift = e => { if (e.pointerId === pen) { pen = null; redraw(); } };
    view.addEventListener('pointerup', lift);
    view.addEventListener('pointercancel', lift);

    function load() {
      item = items[at]; shape = null; done = ready = false; pen = last = null;
      board.classList.remove('done'); ctx.clearRect(0, 0, SIZE, SIZE);
      bSkip.hidden = false; bClear.hidden = false; bNext.hidden = true; bar.firstChild.style.width = '0'; tell('');
      const letter = item.kind === 'letter';
      info.innerHTML = `${api.pic(item, 66)}<span class="txt">${letter
        ? `<b class="gu w">${item.word.g}</b><b>${api.esc(item.word.t)} · ${api.esc(item.word.e)}</b><small>Letter sound: "${api.esc(item.t)}"</small>`
        : `<b class="gu w">${item.word}</b><b>${api.esc(item.t)}</b><small>Number ${item.n}</small>`}</span>
        ${api.canSpeak() ? '<button type="button" class="btn snd" aria-label="Hear it">🔊</button>' : ''}<span class="count">${at + 1} of ${items.length}</span>`;
      const snd = info.querySelector('.snd'); if (snd) snd.addEventListener('click', speak);
      view.setAttribute('aria-label', `Drawing area. ${letter ? 'Letter' : 'Number'} ${item.g}. Color it with your finger or mouse, or press Skip.`);
      const mine = item, begin = () => {
        if (gone || item !== mine || ready) return;
        shape = shapeOf(item.g);
        const g = guide.getContext('2d'); g.clearRect(0, 0, SIZE, SIZE);
        glyph(g, item.g, shape.box, '#cdbdf2', 12); glyph(g, item.g, shape.box, '#e9e0fc', 0);
        const c = clip.getContext('2d'); c.clearRect(0, 0, SIZE, SIZE); glyph(c, item.g, shape.box, '#000', 8);
        ready = true; clear(); speak();
      };
      if (document.fonts && document.fonts.load) document.fonts.load('700 400px "MQ Gujarati"', item.g).then(begin, begin); else begin();
    }
    function next() {
      at++;
      if (at < items.length) return load();
      api.done(skipped <= 1 ? 3 : skipped === 2 && items.length > 2 ? 2 : 1);
    }
    bClear.addEventListener('click', () => { api.sfx('tap'); clear(); });
    bSkip.addEventListener('click', () => { if (done) return; skipped++; api.sfx('tap'); next(); });
    bNext.addEventListener('click', () => { if (done) { api.sfx('tap'); next(); } });
    load();
  }
});

/* ---------- Letter Hunt ---------- */
/* letters that are easy to mix up by eye: good practice as decoys */
const ALIKE = ['કફ', 'ઘધય', 'ગભ', 'ભમ', 'પષય', 'પફ', 'તન', 'દટ', 'ટઢડ', 'ડઠ', 'રસ', 'વચ', 'ળણ', 'છઇ', 'હઠ', 'ઇઈ', 'ઉઊ', 'એઐ', 'ઓઔ', 'અઆ'];

function board(target, step, D, n) {
  const all = D.CONSONANTS.concat(D.VOWELS);
  /* sha and sha never share a board; a, an and ah differ by only a tiny mark, so keep them apart too */
  const never = g => g === target.g || (/^[શષ]$/.test(target.g) && /^[શષ]$/.test(g)) || (/^અ[ંઃ]?$/.test(target.g) && /^અ[ંઃ]?$/.test(g));
  const alike = D.shuffle(all.filter(x => !never(x.g) && ALIKE.some(s => s.includes(target.g) && s.includes(x.g))));
  const near = D.shuffle(step.items.filter(x => !never(x.g)));
  const rest = D.shuffle(all.filter(x => !never(x.g)));
  const decoys = [];
  for (const x of alike.slice(0, 3).concat(near.slice(0, 3), rest)) {
    if (decoys.length === (n === 4 ? 6 : 8)) break;
    if (!decoys.some(d => d.g === x.g) && !(/^[શષ]$/.test(x.g) && decoys.some(d => /^[શષ]$/.test(d.g)))) decoys.push(x);
  }
  const copies = n === 4 ? 4 : 6, cells = [];
  for (let i = 0; i < copies; i++) cells.push(target);
  for (let i = 0; cells.length < n * n; i++) cells.push(decoys[i % decoys.length]);
  return { cells: D.shuffle(cells), copies };
}

window.MQGuj.game({
  id: 'hunt', name: 'Letter Hunt', icon: '🔎', kinds: ['letter'],
  start(api) {
    const items = api.items.slice(0, 4);
    let at = 0;
    function load() {
      const item = items[at], n = at < 2 ? 4 : 5, b = board(item, api.step, api.D, n);
      let left = b.copies;
      api.root.innerHTML = `<div class="hw">
        <div class="panel info">${api.pic(item, 62)}<span class="txt">
          <span class="find">Find every <b class="gu">${item.g}</b></span>
          <b>"${api.esc(item.t)}" as in <span class="gu">${item.word.g}</span></b>
          <small>${api.esc(item.word.t)} · ${api.esc(item.word.e)} · tree ${at + 1} of ${items.length}</small>
          <span class="found" role="img">${'<i></i>'.repeat(b.copies)}</span></span>
          ${api.canSpeak() ? '<button type="button" class="btn snd" aria-label="Hear it">🔊</button>' : ''}</div>
        <div class="tree"><div class="plant"><div class="crown" style="--n:${n}" role="group" aria-label="Letters on the tree">${b.cells.map((c, i) => `<button type="button" class="fruit" data-i="${i}" aria-label="${c.g}, ${api.esc(c.t)}"${c === item ? ' data-ok="1"' : ''}><span class="gu" aria-hidden="true">${c.g}</span></button>`).join('')}</div>
          <div class="trunk" aria-hidden="true"></div><p class="say" aria-live="polite"></p></div></div></div>`;
      const crown = api.root.querySelector('.crown'), note = api.root.querySelector('.say'), pips = api.root.querySelectorAll('.found i');
      const found = api.root.querySelector('.found'), count = () => found.setAttribute('aria-label', `${b.copies - left} of ${b.copies} found`);
      count();
      const speak = () => api.sayText(item.g + '. ' + item.word.g);
      const snd = api.root.querySelector('.snd'); if (snd) snd.addEventListener('click', speak);
      speak();
      crown.addEventListener('click', e => {
        const el = e.target.closest('.fruit'); if (!el || !left || el.classList.contains('got')) return;
        const c = b.cells[+el.dataset.i];
        if (c !== item) {
          note.textContent = `That one says "${c.t}". Look for ${item.g}`;
          api.wrong(item, el); return;
        }
        el.classList.add('got'); el.removeAttribute('data-ok'); el.setAttribute('aria-disabled', 'true'); el.setAttribute('aria-label', `${c.g}, found`);
        pips[b.copies - left].classList.add('on'); left--; count();
        note.textContent = left ? `Yes! ${left} more` : 'You found them all!';
        if (left) { api.sfx('coin'); return; }
        crown.classList.add('all'); api.right(item, crown); speak();
        api.later(1700, () => { at++; if (at < items.length) load(); else api.done(); });
      });
    }
    load();
  }
});
})();
