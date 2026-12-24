/* Gujarati world arcade games: Kite Festival (Uttarayan) and Mango Basket. */
(function () {
'use strict';

/* ---------- drawings (made here, no files) ---------- */
const svgUrl = s => `url("data:image/svg+xml,${encodeURIComponent(s)}")`;
/* old-city rooftops with flat terraces, water tanks and lit windows; repeats sideways */
const ROOFS = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 100" width="420" height="100">
<path fill="#8d3f78" d="M0 100V52h30V40h8v12h34V30q18-22 36 0v34h40V44h52v20h26V22l14-12 14 12v36h44V46h46v14h30V36h46v64z"/>
<path fill="#4a1f55" d="M0 100V68h52v-6h6v6h24V56h66v18h22V64h58v-8h5v8h30v14h36V60h62v12h24V66h35v34z"/>
<path fill="#4a1f55" d="M94 56V42h24v14zM98 42v-4h16v4zM320 60V46h22v14zM324 46v-4h14v4z"/>
<path fill="#ffc861" d="M12 78h8v10h-8zM30 78h8v10h-8zM96 68h9v11h-9zM120 68h9v11h-9zM182 76h8v10h-8zM284 84h8v9h-8zM332 70h9v11h-9zM358 70h9v11h-9zM398 80h8v10h-8z"/>
<path stroke="#4a1f55" stroke-width="2" d="M70 68V48M250 78V50"/><path fill="#ff9933" d="M71 48l16 5-16 6z"/><path fill="#4cc46a" d="M251 50l16 5-16 6z"/></svg>`);

const PAL = [['#e8344e', '#ffd21f'], ['#1f9d55', '#ff8a1f'], ['#2f6fe4', '#ff77b5'], ['#8e44ad', '#35c9c3'], ['#ff6f1f', '#2f6fe4'], ['#d6227a', '#a6d93c']];
/* a diamond fighter kite, the Uttarayan patang */
function kiteSvg(a, b) {
  return `<svg viewBox="0 0 100 112" preserveAspectRatio="none" aria-hidden="true">
  <path d="M50 2L98 48H50z" fill="${a}"/><path d="M50 2L2 48h48z" fill="${b}"/><path d="M2 48L50 110V48z" fill="${a}"/><path d="M98 48L50 110V48z" fill="${b}"/>
  <path d="M50 2L98 48 50 110 2 48z" fill="none" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M50 3V109M3 48Q50 4 97 48" fill="none" stroke="#5a2a12" stroke-width="1.8" opacity=".75"/>
  <path d="M50 92l11 17q-11 6-22 0z" fill="${b}" stroke="#fff" stroke-width="1.5"/></svg>`;
}
const tailSvg = (a, b) => `<svg viewBox="0 0 30 40" aria-hidden="true"><path d="M15 0q9 10 0 20t0 20" fill="none" stroke="#fff" stroke-width="1.6"/><path d="M12 9l-8-4v9zM12 9l8-3-1 9z" fill="${a}"/><path d="M17 25l-9-3 2 9zM17 25l8-5 1 10z" fill="${b}"/></svg>`;

const MANGO = `<svg viewBox="0 0 100 100" aria-hidden="true">
<path d="M52 14C80 10 98 32 96 56 93 84 68 98 44 96 18 93 2 76 5 54 8 31 26 17 52 14z" fill="#ffb71f"/>
<path d="M76 22c22 16 27 45 8 62C70 97 48 99 32 93c36 0 68-32 44-71z" fill="#f0780f" opacity=".75"/>
<ellipse cx="28" cy="38" rx="11" ry="16" transform="rotate(36 28 38)" fill="#fff3a8" opacity=".8"/>
<path d="M52 16q-2-9 4-14" stroke="#6b3d12" stroke-width="5" fill="none" stroke-linecap="round"/>
<path d="M56 9q18-13 34 0-18 14-34 0z" fill="#2e9e44"/><path d="M58 9h28" stroke="#bfe88a" stroke-width="1.5"/></svg>`;

/* leaves of the mango tree along the top, with a few fruit hanging */
const CANOPY = (() => {
  let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 90" width="360" height="90">';
  const leaf = (x, y, r, c) => `<path transform="translate(${x} ${y}) rotate(${r})" d="M0 0q9 13 0 30-9-17 0-30z" fill="${c}"/>`;
  s += '<path fill="#1d6b35" d="M0 0h360v34q-20 18-45 4-22 24-50 4-26 22-55 2-24 22-52 3-26 21-55 0-25 20-52 2Q22 60 0 40z"/>';
  for (let i = 0; i < 46; i++) s += leaf(6 + (i * 8) % 356, 8 + (i * 17) % 34, ((i * 47) % 90) - 45, ['#2e9e44', '#3fb553', '#25853a'][i % 3]);
  [[40, 56], [128, 50], [226, 58], [318, 48]].forEach(([x, y]) => { s += `<path d="M${x} ${y - 24}v18" stroke="#4d7a22" stroke-width="2"/><path d="M${x} ${y - 9}c11 0 15 9 14 17-2 11-12 15-20 11-9-4-9-17-2-23q3-5 8-5z" fill="#ffb01f"/>`; });
  return svgUrl(s + '</svg>');
})();

const BASKET = `<svg viewBox="0 0 120 70" preserveAspectRatio="none" aria-hidden="true">
<path d="M8 16h104l-13 46q-3 7-12 7H33q-9 0-12-7z" fill="#c98a3c"/>
<path d="M13 30h94M17 43h86M21 56h78" stroke="#8a5418" stroke-width="4" fill="none"/>
<path d="M30 17l6 50M48 17l3 51M66 17l-1 51M84 17l-4 51M100 17l-9 48" stroke="#eab567" stroke-width="5" fill="none" opacity=".85"/>
<rect x="2" y="9" width="116" height="13" rx="6.5" fill="#e3a752" stroke="#8a5418" stroke-width="2.5"/></svg>`;

/* ---------- styles ---------- */
const style = document.createElement('style');
style.textContent = `
.g-kites,.g-basket{gap:8px!important;touch-action:none}
.g-kites .ask,.g-basket .ask{display:flex;flex-direction:column;gap:5px;padding:8px 10px;flex:none}
.g-kites .row1,.g-basket .row1{display:flex;align-items:center;gap:10px;min-height:66px}
.g-kites .txt,.g-basket .txt{flex:1;min-width:0;text-align:center;line-height:1.2}
.g-kites .txt small,.g-basket .txt small{display:block;color:var(--soft);font-size:15px}
.g-kites .txt b,.g-basket .txt b{display:block;font-size:27px;color:#c2410c}
.g-kites .txt b.gu,.g-basket .txt b.gu{font-size:36px;line-height:1.2}
.g-kites .hear,.g-basket .hear{width:56px;height:56px;min-height:56px;padding:0;font-size:26px;flex:none}
.g-kites .got,.g-basket .got{display:flex;justify-content:center;gap:4px;height:24px}
.g-kites .got i,.g-basket .got i{width:22px;height:24px;display:grid;place-items:center}
.g-kites .got i::before{content:"";width:13px;height:13px;transform:rotate(45deg);border-radius:3px;background:#d8ccf2}
.g-kites .got i.on::before{display:none}
.g-kites .got i svg{width:20px;height:24px;animation:g-kites-in .3s ease-out}
.g-basket .got i::before{content:"";width:16px;height:16px;border-radius:50%;background:#e3d9f6}
.g-basket .got i.on::before{display:none}
.g-basket .got i svg{width:23px;height:23px;animation:g-kites-in .3s ease-out}
@keyframes g-kites-in{from{transform:scale(2)}}
.g-kites .stage,.g-basket .stage{position:relative;flex:1 1 0;min-height:0;overflow:hidden;border-radius:24px;border:3px solid #fff6;touch-action:none;isolation:isolate}
.g-kites .stage{background:radial-gradient(circle at 78% 72%,#fff6c2 0 26px,#ffd35c 27px 30px,rgb(255 190 80 / .5) 31px,rgb(255 160 80 / 0) 110px),linear-gradient(180deg,#3d3a8c 0%,#8a4fa8 28%,#e8638f 55%,#ff9a57 80%,#ffd27a 100%)}
.g-kites .roofs{position:absolute;left:0;right:0;bottom:0;height:clamp(56px,18%,110px);background:${ROOFS} repeat-x center bottom/auto 100%;z-index:0}
.g-kites .cloud{position:absolute;width:120px;height:26px;border-radius:30px;background:rgb(255 225 235 / .38);box-shadow:22px -12px 0 -3px rgb(255 225 235 / .3);animation:g-kites-cloud 46s linear infinite alternate;z-index:0}
@keyframes g-kites-cloud{to{transform:translateX(120px)}}
.g-kites .kite{position:absolute;left:0;top:0;padding:0;margin:0;border:0;background:none;cursor:pointer;z-index:1;will-change:transform;-webkit-tap-highlight-color:transparent;font:inherit}
.g-kites .kite:focus-visible{outline:3px solid #fff;outline-offset:2px;border-radius:16px}
.g-kites .k-in{position:absolute;inset:0;display:block;transform-origin:50% 45%}
.g-kites .k-in>svg{width:100%;height:100%;filter:drop-shadow(0 5px 5px rgb(40 0 60 / .4))}
.g-kites .k-tail{position:absolute;left:50%;top:calc(100% - 3px);width:30px;height:38px;margin-left:-15px;pointer-events:none;transform-origin:50% 0;animation:g-kites-tail 1.3s ease-in-out infinite alternate}
.g-kites .k-tail svg{width:100%;height:100%}
@keyframes g-kites-tail{from{transform:rotate(-16deg)}to{transform:rotate(16deg)}}
.g-kites .lab,.g-basket .lab{position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);white-space:nowrap;background:rgb(255 253 244 / .96);color:#2a1250;border-radius:40px;padding:1px 8px;min-width:1.5em;text-align:center;box-shadow:0 2px 5px rgb(40 0 60 / .35);pointer-events:none}
.g-kites .k-in.gshake{animation:g-kites-no .55s ease-in-out}
@keyframes g-kites-no{20%{transform:rotate(-16deg)}45%{transform:rotate(14deg)}70%{transform:rotate(-8deg)}}
.g-kites .twirl .k-in{animation:g-kites-twirl .4s ease-out}
@keyframes g-kites-twirl{from{transform:scaleX(.05)}}
.g-kites .hint .k-in>svg{animation:g-kites-glow .7s ease-in-out infinite alternate}
@keyframes g-kites-glow{to{filter:drop-shadow(0 0 6px #fff) drop-shadow(0 0 14px #fff36b)}}
.g-kites .fly{position:absolute;left:0;top:0;z-index:5;pointer-events:none}
.g-kites .snip{position:absolute;z-index:2;font-size:28px;pointer-events:none;animation:g-kites-snip .7s ease-in forwards}
@keyframes g-kites-snip{to{transform:translateY(90px) rotate(60deg);opacity:0}}
.calm .g-kites .hint .k-in>svg{filter:drop-shadow(0 0 6px #fff) drop-shadow(0 0 12px #fff36b)}
.g-basket .stage{background:linear-gradient(180deg,#8fd4ff 0%,#cdeeff 55%,#fff2c4 100%);cursor:grab}
.g-basket .stage:focus-visible{outline:3px solid #fff}
.g-basket .tree{position:absolute;left:0;right:0;top:0;height:90px;background:${CANOPY} repeat-x center top/auto 100%;z-index:3;pointer-events:none}
.g-basket .ground{position:absolute;left:-10%;right:-10%;bottom:-34px;height:66px;border-radius:50% 50% 0 0;background:linear-gradient(#7fcf4d,#3d9a34);z-index:0}
.g-basket .fall{position:absolute;left:0;top:0;z-index:2;will-change:transform;pointer-events:none}
.g-basket .fall>svg{width:100%;height:100%;filter:drop-shadow(0 4px 4px rgb(60 40 0 / .3))}
.g-basket .fall .lab{top:58%}
.g-basket .holder{position:absolute;left:0;top:0;z-index:1;will-change:transform;pointer-events:none}
.g-basket .who{position:absolute;left:0;right:0;bottom:0;display:flex;justify-content:center;align-items:flex-end}
.g-basket .who svg{width:100%;height:100%}
.g-basket .bask{position:absolute;left:0;right:0;top:0;z-index:2}
.g-basket .bask>svg{position:absolute;left:0;top:0;width:100%;height:100%;filter:drop-shadow(0 5px 5px rgb(60 30 0 / .35))}
.g-basket .heap{position:absolute;left:8%;right:8%;top:-12px;height:26px;display:flex;justify-content:center}
.g-basket .heap svg{width:26px;height:26px;margin:0 -4px;flex:none}
.g-basket .hand{position:absolute;width:17px;height:17px;border-radius:50%;background:#e8a672;border:2px solid #9a5a30;top:52%;z-index:1}
.g-basket .hint{filter:drop-shadow(0 0 7px #fff) drop-shadow(0 0 14px #ff3d7f)}
.g-basket .tip{position:absolute;left:50%;top:38%;transform:translateX(-50%);z-index:4;white-space:nowrap;padding:4px 14px;border-radius:30px;background:rgb(40 20 90 / .82);color:#fff;font-size:17px;pointer-events:none;transition:opacity .4s}
@media (max-height:700px){.g-kites .row1,.g-basket .row1{min-height:58px}.g-kites .txt b,.g-basket .txt b{font-size:23px}.g-kites .txt b.gu,.g-basket .txt b.gu{font-size:30px}}
`;
document.head.appendChild(style);

/* ---------- shared: prompt panel, targets, loop ---------- */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = a => a[Math.floor(Math.random() * a.length)];

/* what to catch, without ever showing the Gujarati answer for letters, numbers and words */
function promptHtml(api, it, verb) {
  const e = api.esc;
  if (it.kind === 'color') return `<div class="txt"><small>${verb} the color</small><b class="gu">${it.g}</b><small>“${e(it.t)}”</small></div>`;
  const body = it.kind === 'letter' ? `<small>${verb} the letter that says</small><b>“${e(it.t)}”</b><small>as in ${e(it.word.t)} (${e(it.word.e)})</small>`
    : it.kind === 'number' ? `<small>${verb} the number</small><b>${it.n}</b><small>“${e(it.t)}”</small>`
      : `<small>${verb} the word for</small><b>${e(it.e)}</b><small>“${e(it.t)}”</small>`;
  return `${api.pic(it, it.kind === 'number' ? 76 : 54)}<div class="txt">${body}</div>`;
}
/* n targets going through the items, never the same one twice running */
function targets(items, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(items[i % items.length]);
  return out;
}
function setup(api, total, verb) {
  const root = api.root;
  root.innerHTML = `<div class="panel ask"><div class="row1"></div><div class="got" role="img">${'<i></i>'.repeat(total)}</div></div><div class="stage"></div>`;
  const row = root.querySelector('.row1'), got = root.querySelector('.got'), stage = root.querySelector('.stage');
  got.setAttribute('aria-label', `0 of ${total} caught`);
  return {
    root, stage, got,
    ask(it) {
      root.dataset.want = it.id;
      row.innerHTML = promptHtml(api, it, verb) + (api.canSpeak() ? '<button type="button" class="btn hear" aria-label="Hear it again">🔊</button>' : '');
      const h = row.querySelector('.hear'); if (h) h.onclick = () => api.say(it);
      api.say(it);
      api.live(row.querySelector('.txt').textContent);
    },
    mark(n, html) { const i = got.children[n]; i.className = 'on'; i.innerHTML = html; got.setAttribute('aria-label', `${n + 1} of ${total} caught`); }
  };
}
/* one animation loop, stopped when the game is left */
function loop(api, step) {
  let id = 0, last = 0, dead = false;
  const tick = t => {
    if (dead) return;
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0; last = t;
    step(dt, t / 1000);
    id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  api.onLeave(() => { dead = true; cancelAnimationFrame(id); });
}
function fit(el, max, base) {
  el.style.fontSize = base + 'px';
  const w = el.offsetWidth;
  if (w > max) el.style.fontSize = Math.max(13, Math.floor(base * max / w)) + 'px';
}
const spot = (el, host) => { const a = el.getBoundingClientRect(), b = host.getBoundingClientRect(), k = host.offsetWidth / (b.width || 1); return { x: (a.left - b.left) * k, y: (a.top - b.top) * k }; };
function watchSize(api, el, fn) {
  let w = el.clientWidth, h = el.clientHeight;
  const check = () => { if (el.clientWidth && (Math.abs(el.clientWidth - w) > 2 || Math.abs(el.clientHeight - h) > 2)) { w = el.clientWidth; h = el.clientHeight; fn(); } };
  window.addEventListener('resize', check);
  api.onLeave(() => window.removeEventListener('resize', check));
  if (window.ResizeObserver) { const ro = new ResizeObserver(check); ro.observe(el); api.onLeave(() => ro.disconnect()); }
}

/* ---------- Kite Festival ---------- */
function kites(api) {
  const TOTAL = 10, ui = setup(api, TOTAL, 'Catch'), stage = ui.stage, items = api.items, calm = api.calm();
  const order = targets(items, TOTAL), words = items[0].kind === 'word', colour = items[0].kind === 'color';
  stage.innerHTML = '<div class="cloud" style="left:6%;top:12%"></div><div class="cloud" style="right:18%;top:40%;animation-delay:-20s"></div><div class="roofs"></div>';
  let want = order[0], n = 0, misses = 0, list = [], W = 0, H = 0, kw = 0, kh = 0, v = 0, ring = 0, sway = 0, over = false;

  const onScreen = k => !k.gone && k.y > -kh * 0.3 && k.y < H - kh * 0.55;
  function distractor() {
    const count = x => list.filter(k => k.item === x).length;
    const pool = items.filter(x => x.id !== want.id);
    if (!pool.length) return want;
    const least = Math.min(...pool.map(count));
    return pick(pool.filter(x => count(x) === least));
  }
  function dress(k, item) {
    k.item = item;
    const pal = colour ? [item.hex, item.hex] : PAL[k.pal];
    k.inner.innerHTML = kiteSvg(pal[0], pal[1]) + (colour ? '' : `<span class="lab gu">${item.g}</span>`) + `<span class="k-tail">${tailSvg(colour ? item.hex : pal[1], colour ? item.hex : pal[0])}</span>`;
    k.el.dataset.id = item.id;
    k.el.setAttribute('aria-label', colour ? `${item.e} kite` : `Kite with ${item.g}`);
    const lab = k.inner.querySelector('.lab');
    if (lab) fit(lab, kw * 0.96, Math.round(kw * (words ? 0.24 : 0.36)));
    k.el.classList.remove('hint');
    mark(k);
  }
  function mark(k) {
    const ok = !over && !k.gone && k.item === want;
    if (ok) k.el.dataset.ok = '1'; else delete k.el.dataset.ok;
    k.el.classList.toggle('hint', ok && misses >= 2);
  }
  function place(k, t) {
    const s = calm ? 0 : Math.sin(t * 1.2 + k.phase);
    k.el.style.transform = `translate3d(${(k.x + s * sway).toFixed(1)}px,${k.y.toFixed(1)}px,0) rotate(${(s * 4).toFixed(1)}deg)`;
  }
  function build() {
    list.forEach(k => k.el.remove()); list = [];
    W = stage.clientWidth; H = stage.clientHeight;
    let cols = words ? clamp(Math.floor(W / 160), 2, 4) : clamp(Math.floor(W / 112), 3, 5);
    const colW = W / cols;
    kw = Math.min(colW - 14, 128, (H - 56) / 2 / 1.1); kw = Math.max(64, kw); kh = Math.round(kw * 1.1);
    const tail = 36, pitch = kh + tail + 6;
    sway = clamp((colW - kw) / 2 - 3, 0, 8);
    v = calm ? 0 : clamp(H / 15, 22, 40);
    const rows = calm ? Math.max(1, Math.floor((H + 6) / pitch)) : Math.ceil((H + kh + tail) / pitch);
    ring = rows * pitch;
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const el = document.createElement('button'); el.type = 'button'; el.className = 'kite';
      el.style.width = kw + 'px'; el.style.height = kh + 'px';
      const inner = document.createElement('span'); inner.className = 'k-in'; el.appendChild(inner);
      let y;
      if (calm) { const spare = H - rows * pitch; y = spare / (rows + 1) * (r + 1) + r * pitch + (c % 2 ? Math.min(14, spare / (rows + 1)) : 0); }
      else y = 6 + r * pitch + (c % 2) * pitch / 2;
      const k = { el, inner, x: c * colW + (colW - kw) / 2, y, phase: Math.random() * 6.28, speed: 1 + (c % 3) * 0.07, pal: (c * 2 + r) % PAL.length, item: null, gone: false };
      el.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); tap(k); });
      el.addEventListener('click', e => { if (e.detail === 0) tap(k); });
      stage.appendChild(el); list.push(k);
      dress(k, distractor()); place(k, 0);
    }
    ensure();
  }
  /* the right kite is always on screen, or arrives within two seconds */
  function ensure() {
    if (over || !list.length) return;
    const soon = k => !k.gone && k.y < H - kh * 0.55 + v * 1.8 && k.y > v * 2 - kh * 0.3;
    if (list.some(k => k.item === want && soon(k))) return;
    const free = list.filter(k => !k.gone);
    let c = free.filter(k => k.y >= H - kh * 0.55 && soon(k));
    if (!c.length) { const seen = free.filter(k => onScreen(k) && soon(k)); if (seen.length) c = calm ? seen : [seen.sort((a, b) => b.y - a.y)[0]]; }
    if (!c.length) c = free.filter(soon);
    if (!c.length) return;
    const k = pick(c); dress(k, want);
    if (onScreen(k)) { k.el.classList.remove('twirl'); void k.el.offsetWidth; k.el.classList.add('twirl'); }
  }
  function collect(k) {
    const at = spot(k.el, api.root), to = spot(ui.got.children[n], api.root), slot = n;
    const fly = document.createElement('span'); fly.className = 'fly';
    fly.innerHTML = k.inner.querySelector('svg').outerHTML; fly.style.width = kw + 'px'; fly.style.height = kh + 'px';
    api.root.appendChild(fly);
    const snip = document.createElement('span'); snip.className = 'snip'; snip.textContent = '✂️'; snip.setAttribute('aria-hidden', 'true');
    snip.style.left = (k.x + kw / 2 - 14) + 'px'; snip.style.top = (k.y + kh - 8) + 'px'; stage.appendChild(snip);
    const mini = fly.innerHTML;
    const end = `translate(${to.x + 11 - kw / 2}px,${to.y + 12 - kh / 2}px) rotate(${calm ? 0 : 720}deg) scale(${20 / kw})`;
    if (fly.animate && !calm) fly.animate([{ transform: `translate(${at.x}px,${at.y}px) rotate(0deg) scale(1)` }, { transform: `translate(${at.x}px,${at.y - 30}px) rotate(200deg) scale(1.15)`, offset: 0.3 }, { transform: end }], { duration: 750, easing: 'ease-in-out', fill: 'forwards' });
    else fly.style.transform = end;
    api.later(calm ? 250 : 750, () => { fly.remove(); snip.remove(); ui.mark(slot, mini); });
  }
  function tap(k) {
    if (over || k.gone) return;
    if (k.item !== want) {
      misses++;
      k.inner.classList.remove('gshake');
      api.wrong(want, k.inner);
      list.forEach(mark);
      return;
    }
    api.right(want, k.el);
    collect(k);
    k.gone = true; k.el.style.visibility = 'hidden'; delete k.el.dataset.ok;
    n++; misses = 0;
    if (n >= TOTAL) { over = true; delete ui.root.dataset.want; list.forEach(mark); api.later(1100, () => api.done()); return; }
    want = order[n]; if (want === k.item && items.length > 1) want = items.find(x => x !== k.item);
    ui.ask(want);
    const back = () => {
      if (!k.gone) return;
      k.gone = false; dress(k, distractor()); k.el.style.visibility = '';
      k.el.classList.remove('twirl'); void k.el.offsetWidth; k.el.classList.add('twirl');
      ensure();
    };
    api.later(700, back);
    list.forEach(mark); ensure();
  }

  ui.ask(want);
  build();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => list.forEach(k => { const l = k.inner.querySelector('.lab'); if (l) fit(l, kw * 0.96, Math.round(kw * (words ? 0.24 : 0.36))); }));
  watchSize(api, stage, build);
  let beat = 0;
  if (!calm) loop(api, (dt, t) => {
    for (const k of list) {
      k.y -= v * k.speed * dt;
      if (k.y < -(kh + 40)) { k.y += ring; if (!k.gone) { k.el.classList.remove('twirl'); dress(k, distractor()); } }
      place(k, t);
    }
    beat += dt; if (beat > 0.25) { beat = 0; ensure(); }
  });
}

/* ---------- Mango Basket ---------- */
function basket(api) {
  const TOTAL = 8, ui = setup(api, TOTAL, 'Catch'), stage = ui.stage, items = api.items, calm = api.calm();
  const order = targets(items, TOTAL);
  stage.tabIndex = 0;
  stage.setAttribute('role', 'application');
  stage.setAttribute('aria-label', 'Move the basket with the left and right arrow keys, or drag it');
  stage.innerHTML = `<div class="ground"></div><div class="holder"><div class="who">${api.hero(120)}</div><div class="bask">${BASKET}<span class="heap"></span><span class="hand" style="left:2px"></span><span class="hand" style="right:2px"></span></div></div><div class="tree"></div><div class="tip">Drag the basket ⬅️ ➡️</div>`;
  const holder = stage.querySelector('.holder'), who = stage.querySelector('.who'), bask = stage.querySelector('.bask'), heap = stage.querySelector('.heap'), tip = stage.querySelector('.tip'), tree = stage.querySelector('.tree');
  let want = order[0], n = 0, misses = 0, dry = 0, fallers = [], lastLane = -1, over = false;
  let W = 0, H = 0, lanes = 3, fw = 0, bw = 0, bh = 0, rim = 0, top = 0, speed = 0, x = 0, goal = 0, holdH = 0;

  function measure() {
    const ow = W || 1;
    W = stage.clientWidth; H = stage.clientHeight;
    lanes = clamp(Math.floor(W / 150), 3, 4);
    fw = Math.round(clamp(W / lanes - 6, 70, Math.min(112, H * 0.26)));
    bw = Math.round(clamp(W / lanes, 90, 140)); bh = Math.round(bw * 0.55);
    const heroH = clamp(H * 0.24, 64, 130);
    holdH = heroH + bh * 0.7;
    holder.style.width = bw + 'px'; holder.style.height = holdH + 'px';
    who.style.height = heroH + 'px'; bask.style.height = bh + 'px';
    rim = H - 8 - holdH + bh * 0.2;
    const treeH = clamp(H * 0.17, 48, 90); tree.style.height = treeH + 'px';
    top = treeH * 0.45;
    speed = (rim - top - fw) / (calm ? 6.5 : 4.6);
    x = goal = W === ow ? x : clamp(goal ? goal / ow * W : W / 2, bw / 2, W - bw / 2);
    fallers.forEach(f => { f.el.style.width = f.el.style.height = fw + 'px'; f.x = laneX(Math.min(f.lane, lanes - 1)); label(f); draw(f); });
    drawHolder();
  }
  const laneX = i => (i + 0.5) * W / lanes;
  const drawHolder = () => { holder.style.transform = `translate3d(${(x - bw / 2).toFixed(1)}px,${(H - 8 - holdH).toFixed(1)}px,0)`; };
  const label = f => { const l = f.el.querySelector('.lab'); fit(l, fw * 1.02, Math.round(fw * (f.item.kind === 'word' ? 0.24 : 0.36))); };
  function draw(f) {
    const grow = calm ? 1 : clamp(0.45 + f.age * 1.8, 0.45, 1);
    const spin = calm ? 0 : Math.sin(f.age * 3 + f.lane) * 7 + (f.spin || 0);
    f.el.style.transform = `translate3d(${(f.x - fw / 2).toFixed(1)}px,${f.y.toFixed(1)}px,0) rotate(${spin.toFixed(1)}deg) scale(${grow.toFixed(2)})`;
  }
  function mark(f) {
    const ok = !over && !f.out && f.item === want;
    if (ok) f.el.dataset.ok = '1'; else delete f.el.dataset.ok;
    f.el.classList.toggle('hint', ok && misses >= 2);
  }
  function spawn() {
    const coming = fallers.some(f => !f.out && f.item === want);
    const pool = items.filter(i => i.id !== want.id);
    const item = !pool.length || (!coming && (dry >= 1 || Math.random() < 0.6)) ? want : pick(pool);
    if (item === want) dry = 0; else if (!coming) dry++;
    let lane; do { lane = Math.floor(Math.random() * lanes); } while (lane === lastLane);
    lastLane = lane;
    const el = document.createElement('div'); el.className = 'fall'; el.dataset.id = item.id;
    el.setAttribute('role', 'img'); el.setAttribute('aria-label', `Mango with ${item.g}`);
    el.style.width = el.style.height = fw + 'px';
    el.innerHTML = MANGO + `<span class="lab gu">${item.g}</span>`;
    stage.appendChild(el);
    const f = { el, item, lane, x: laneX(lane), y: top, age: 0, out: false, vx: 0, vy: 0 };
    label(f); mark(f); draw(f); fallers.push(f);
  }
  const drop = f => { f.el.remove(); fallers.splice(fallers.indexOf(f), 1); };
  function caught(f) {
    f.out = true;
    if (f.item === want) {
      api.right(want, bask);
      drop(f);
      heap.insertAdjacentHTML('beforeend', MANGO);
      ui.mark(n, MANGO);
      n++; misses = 0; dry = 0;
      if (n >= TOTAL) { over = true; delete ui.root.dataset.want; fallers.forEach(mark); api.later(1100, () => api.done()); return; }
      want = order[n]; if (want === f.item && items.length > 1) want = items.find(i => i !== f.item);
      ui.ask(want);
      fallers.forEach(mark);
    } else {
      misses++;
      bask.classList.remove('gshake');
      api.wrong(want, bask);
      f.vx = (f.x < W / 2 ? 1 : -1) * W * 0.3; f.vy = -speed * 2.5;
      fallers.forEach(mark);
    }
  }

  const to = px => { goal = clamp(px, bw / 2, W - bw / 2); tip.style.opacity = 0; };
  const point = e => { const r = stage.getBoundingClientRect(); to((e.clientX - r.left) / r.width * W); };
  let held = null;
  stage.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); held = e.pointerId; try { stage.setPointerCapture(held); } catch (err) { /* gone */ } point(e); });
  stage.addEventListener('pointermove', e => { if (e.pointerId === held) point(e); });
  const release = () => { held = null; };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  const key = e => {
    const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!d) return;
    e.preventDefault();
    /* hop from tree column to tree column */
    const at = clamp(Math.round(goal / W * lanes - 0.5) + d, 0, lanes - 1);
    to(laneX(at));
  };
  document.addEventListener('keydown', key);
  api.onLeave(() => document.removeEventListener('keydown', key));

  ui.ask(want);
  measure();
  watchSize(api, stage, measure);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fallers.forEach(label));
  api.later(4000, () => { tip.style.opacity = 0; });
  let wait = 0.6;
  loop(api, dt => {
    x += (goal - x) * (calm ? 1 : Math.min(1, dt * 14));
    drawHolder();
    if (!over) {
      const newest = fallers.filter(f => !f.out).pop();
      wait -= dt;
      if (wait <= 0 && (!newest || newest.y - top > Math.max(fw * 1.2, (rim - top) * 0.55))) { spawn(); wait = 0.3; }
    }
    for (const f of fallers.slice()) {
      f.age += dt;
      const before = f.y + fw * 0.8;
      if (f.vx) { f.vy += speed * 8 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.spin = (f.spin || 0) + f.vx * dt; }
      else f.y += speed * dt;
      const after = f.y + fw * 0.8;
      if (!over && !f.out && before <= rim + bh * 0.6 && after >= rim && Math.abs(f.x - x) < bw * 0.52) { caught(f); if (!fallers.includes(f)) continue; }
      if (f.y > H - fw * 0.75 && !f.vx) { f.out = true; delete f.el.dataset.ok; f.y = H - fw * 0.75; f.rest = (f.rest || 0) + dt; f.el.style.opacity = clamp(1 - f.rest * 2.5, 0, 1); if (f.rest > 0.4) { drop(f); continue; } }
      if (f.vx && f.y > H) { drop(f); continue; }
      draw(f);
    }
  });
}

window.MQGuj.game({ id: 'kites', name: 'Kite Festival', icon: '🪁', kinds: ['letter', 'number', 'word', 'color'], start: kites });
window.MQGuj.game({ id: 'basket', name: 'Mango Basket', icon: '🧺', kinds: ['letter', 'number', 'word'], start: basket });
})();
