/* Math Quest, Gujarati world: three puzzle games. Memory Match, Word Builder and Barakhadi Train. */
(function () {
'use strict';
const style = document.createElement('style');
style.textContent = `
.g-memory .mm-bar,.g-build .wb-bar,.g-train .bt-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex:none;min-height:34px}
.g-memory .mm-say,.g-build .wb-say,.g-train .bt-say{color:#fff;font-weight:800;font-size:18px;text-shadow:0 1px 3px rgb(10 4 34 / .95),0 0 10px rgb(10 4 34 / .8)}
.g-memory .mm-pips,.g-build .wb-pips,.g-train .bt-pips{display:flex;gap:6px;flex:none}
.g-memory .mm-pips i,.g-build .wb-pips i,.g-train .bt-pips i{width:13px;height:13px;border-radius:50%;background:rgb(255 255 255 / .28);border:2px solid #fff}
.g-memory .mm-pips i.on,.g-build .wb-pips i.on,.g-train .bt-pips i.on{background:#ffc531;box-shadow:0 0 10px #ffd65c}

.g-memory .mm-board{flex:1 1 0;min-height:0;display:grid;gap:9px;grid-auto-rows:minmax(0,1fr)}
.g-memory .mm-card{position:relative;border:0;background:none;padding:0;perspective:700px;min-width:0;min-height:0;container-type:size;touch-action:manipulation}
.g-memory .mm-in{position:absolute;inset:0;transform-style:preserve-3d;transition:transform .42s cubic-bezier(.3,1.3,.5,1)}
.g-memory .mm-card.up .mm-in{transform:rotateY(180deg)}
.g-memory .mm-a,.g-memory .mm-b{position:absolute;inset:0;border-radius:18px;-webkit-backface-visibility:hidden;backface-visibility:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2cqmin;overflow:hidden}
.g-memory .mm-a{background:radial-gradient(circle at 50% 50%,#ffe58a 0 15%,transparent 16%),repeating-conic-gradient(from 0deg,#8e62ea 0 15deg,#7a4cd8 15deg 30deg);border:3px solid #fff;box-shadow:inset 0 0 0 4px #ffc531,0 5px 0 #4a2a93,0 10px 16px -5px rgb(20 8 52 / .7)}
.g-memory .mm-a span{font-size:24cqmin;font-weight:800;color:#5a2d00;line-height:1}
.g-memory .mm-b{transform:rotateY(180deg);background:linear-gradient(180deg,#fffefb,#fff3d6);border:3px solid #fff;box-shadow:0 5px 0 #c99a4a,0 10px 16px -5px rgb(20 8 52 / .7)}
.g-memory .mm-card.pc .mm-b{background:linear-gradient(180deg,#f4fdff,#d4efff);box-shadow:0 5px 0 #6da6cc,0 10px 16px -5px rgb(20 8 52 / .7)}
.g-memory .mm-card.done .mm-b{background:linear-gradient(180deg,#eefff2,#bff0cd);box-shadow:0 0 0 3px #2fce72,0 0 18px rgb(80 240 150 / .8)}
.g-memory .mm-card.done .mm-in{animation:g-memory-yay .6s .1s}
@keyframes g-memory-yay{40%{transform:rotateY(180deg) scale(1.09)}0%,100%{transform:rotateY(180deg)}}
.g-memory .mm-b .gu{font-size:46px;font-size:54cqmin;color:#c2410c;line-height:1.15;white-space:nowrap}
.g-memory .mm-b .gu.long{font-size:28px;font-size:min(30cqmin,19cqw)}
.g-memory .mm-b .gu.xlong{font-size:20px;font-size:min(24cqmin,13cqw)}
.g-memory .mm-b small{font-size:14px;font-size:max(12px,13cqmin);color:var(--soft);font-weight:800;line-height:1.1;text-align:center;padding:0 3px}
.g-memory .mm-b .gpic{width:58cqmin!important;height:58cqmin!important}
.g-memory .mm-b .gpic.emo{font-size:48cqmin!important}
.g-memory .mm-b .gswatch{width:56cqmin!important;height:56cqmin!important}
.g-memory .mm-dots{display:flex;flex-wrap:wrap;justify-content:center;gap:4cqmin;width:84cqmin}
.g-memory .mm-dots i{width:14cqmin;height:14cqmin;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffb27a,#e4531c)}
.g-memory .mm-zero{width:46cqmin;height:46cqmin;border-radius:50%;border:4px dashed #e4531c}
.g-memory .mm-note{flex:none;height:66px;display:flex;align-items:center;justify-content:center;gap:10px;text-align:center;border-radius:20px;background:rgb(28 18 66 / .7);border:1px solid var(--glassline);color:#fff;font-weight:800;font-size:18px;padding:4px 12px;line-height:1.2}
.g-memory .mm-note .gu{font-size:30px;color:#ffd65c}
@media (min-width:600px) and (min-height:700px){.g-memory .mm-say{font-size:24px}.g-memory .mm-note{height:96px;font-size:26px}.g-memory .mm-note .gu{font-size:44px}}
.g-memory.still .mm-in{transition:none}
.g-memory.still .mm-card.done .mm-in{animation:none}

.g-build .wb-show{flex:1 1 0;min-height:110px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:8px}
.g-build .wb-pic{flex:1 1 0;min-height:0;align-self:stretch;display:grid;place-items:center;container-type:size}
.g-build .wb-pic .gpic{width:92cqmin!important;height:92cqmin!important;max-width:340px;max-height:340px}
.g-build .wb-pic .gpic.emo{font-size:76cqmin!important;font-size:min(76cqmin,280px)!important}
.g-build .wb-alt{font-size:40px;font-weight:800;color:#c2410c;text-align:center}
.g-build .wb-mean{display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;flex:none;font-weight:800;font-size:23px;line-height:1.2;text-align:center}
.g-build .wb-mean small{display:block;font-size:16px;color:var(--soft)}
.g-build .wb-hear{width:56px;height:56px;font-size:26px}
.g-build .wb-slots{flex:none;display:flex;justify-content:center;gap:6px;min-height:74px;transition:gap .35s}
.g-build .wb-slot{flex:1 1 0;max-width:72px;display:grid;place-items:center;border-radius:16px;border:3px dashed rgb(255 255 255 / .75);background:rgb(28 18 66 / .6);font-size:34px;color:#fff;white-space:nowrap}
.g-build .wb-slot.ghost{color:rgb(255 255 255 / .42)}
.g-build .wb-slot.next{border-color:#ffd65c;border-style:solid;animation:g-build-next 1.2s ease-in-out infinite}
.g-build .wb-slot.in{border:3px solid #fff;background:linear-gradient(180deg,#a8ffca,#2fce72);color:#06391c;animation:g-build-drop .32s cubic-bezier(.3,1.6,.5,1)}
@keyframes g-build-next{50%{box-shadow:0 0 18px 4px rgb(255 214 90 / .85)}}
@keyframes g-build-drop{from{transform:translateY(-16px) scale(1.2)}}
.g-build .wb-slots.join{gap:0}
.g-build .wb-whole{display:grid;place-items:center;min-width:180px;padding:2px 26px;border-radius:22px;border:3px solid #fff;background:linear-gradient(180deg,#ffeb8f,#ffb81f);color:#4a2500;font-size:46px;box-shadow:0 0 28px 6px rgb(255 214 90 / .75);animation:g-build-pop .5s cubic-bezier(.3,1.7,.5,1)}
@keyframes g-build-pop{from{transform:scale(.6)}}
.g-build .wb-tray{flex:none;display:flex;flex-wrap:wrap;justify-content:center;align-content:center;gap:10px 8px;min-height:138px}
.g-build .wb-tile{width:60px;height:60px;border:0;border-radius:17px;font-size:32px;line-height:1;background:linear-gradient(180deg,#fff,#ffedc4);box-shadow:inset 0 2px 0 #fff,0 5px 0 #c99a4a,0 9px 14px -5px rgb(20 8 52 / .7);touch-action:none;position:relative;white-space:nowrap}
.g-build .wb-tile.used{visibility:hidden}
.g-build .wb-tile.drag{z-index:5;filter:brightness(1.08)}
.g-build .wb-tile.hint{animation:g-build-hint .9s ease-in-out infinite}
@keyframes g-build-hint{50%{box-shadow:0 0 0 4px #ffc531,0 0 22px 8px rgb(255 214 90 / .9)}}
@media (min-width:600px) and (min-height:700px){.g-build .wb-tile{width:76px;height:76px;font-size:42px}.g-build .wb-slot{max-width:88px;font-size:44px}.g-build .wb-slots{min-height:92px}.g-build .wb-mean{font-size:32px}.g-build .wb-mean small{font-size:22px}.g-build .wb-say{font-size:24px}.g-build .wb-tray{min-height:176px}}
.g-build.still .wb-slot,.g-build.still .wb-whole,.g-build.still .wb-tile.hint{animation:none}
.g-build.still .wb-slot.next{box-shadow:0 0 14px 3px rgb(255 214 90 / .85)}
.g-build.still .wb-tile.hint{outline:4px solid #ffc531}

.g-train .bt-scene{position:relative;flex:1 1 0;min-height:0;overflow:hidden;container-type:size;border-radius:24px;border:3px solid rgb(255 255 255 / .8);background:linear-gradient(#8fd6ff,#d9f3ff 56%,#8fd46a 56.5%,#4fa83f);box-shadow:0 10px 20px -8px rgb(20 8 52 / .7)}
.g-train .bt-scene::before{content:"";position:absolute;width:54px;height:54px;right:16px;top:14px;border-radius:50%;background:#ffd84a;box-shadow:0 0 24px 10px rgb(255 226 120 / .8)}
.g-train .bt-train{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;gap:2.5%;padding:6px 6px 10px}
.g-train .bt-front{flex:1.15 1 0;min-height:0;display:flex;justify-content:center;align-items:flex-end;border-bottom:6px solid #6b4a2f}
.g-train .bt-cars{flex:2 1 0;min-height:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:minmax(0,1fr);gap:6px 0}
.g-train .bt-engine{position:relative;height:100%;width:100%;display:flex;justify-content:center;align-items:flex-end;container-type:size}
.g-train .bt-loco{position:relative;width:min(100cqw,128cqh);height:min(78.1cqw,100cqh);flex:none;container-type:size}
.g-train .bt-loco svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.g-train .bt-loco>b{position:absolute;left:21%;top:36%;width:32%;height:39%;display:grid;place-items:center;border-radius:50%;background:#fff;border:4px solid #ffc531;font-size:27cqh;color:#c2410c;line-height:1}
.g-train .bt-puff{position:absolute;left:14%;top:6%;width:11cqh;height:11cqh;border-radius:50%;background:#fff;opacity:0;animation:g-train-puff 2.1s ease-out infinite}
.g-train .bt-puff:nth-of-type(2){animation-delay:.7s}.g-train .bt-puff:nth-of-type(3){animation-delay:1.4s}
@keyframes g-train-puff{0%{opacity:0;transform:translate(0,0) scale(.5)}20%{opacity:.95}100%{opacity:0;transform:translate(26cqw,-22cqh) scale(2.4)}}
.g-train .bt-car{position:relative;min-width:0;min-height:0;border:0;background:none;padding:0 4px;display:flex;flex-direction:column;justify-content:flex-end;border-bottom:6px solid #6b4a2f;container-type:size}
.g-train .bt-car::before{content:"";position:absolute;left:-4px;width:8px;bottom:26%;height:5px;background:#3b2b56;border-radius:3px}
.g-train .bt-box{display:flex;flex-direction:column;align-items:center;justify-content:center;height:min(80cqh,112cqw);border-radius:14px 14px 9px 9px;border:3px solid #fff;background:linear-gradient(180deg,var(--c1),var(--c2));box-shadow:inset 0 -5px 8px rgb(0 0 0 / .2),0 4px 8px -2px rgb(20 8 52 / .55);margin-bottom:-6px}
.g-train .bt-box b{font-size:30px;font-size:min(38cqh,44cqw);color:#fff;line-height:1.2;text-shadow:0 2px 0 rgb(0 0 0 / .35),0 0 6px rgb(0 0 0 / .25)}
.g-train .bt-box small{font-size:15px;font-size:max(13px,min(15cqh,20cqw));font-weight:800;color:#24174a;background:rgb(255 255 255 / .9);border-radius:12px;padding:0 9px;line-height:1.35}
.g-train .bt-wheels{display:flex;justify-content:space-around;position:relative;z-index:1;height:15px;height:min(18cqh,22cqw);padding:0 6%}
.g-train .bt-wheels i{height:100%;aspect-ratio:1;border-radius:50%;border:3px solid #24174a;background:repeating-conic-gradient(#ffc531 0 20deg,#5b4b85 20deg 60deg)}
.g-train .bt-car.blank .bt-box{background:linear-gradient(180deg,#f7f3ff,#cfc2ee);border:3px dashed #5b4b85}
.g-train .bt-car.blank .bt-box b{color:#5b4b85;text-shadow:none}
.g-train .bt-car.now .bt-box{border:4px solid #ffc531;animation:g-train-now 1.1s ease-in-out infinite}
.g-train .bt-car.heard .bt-box,.g-train .bt-car.sel .bt-box{box-shadow:0 0 0 3px #ffc531,0 0 16px 4px rgb(255 214 90 / .85)}
@keyframes g-train-now{50%{box-shadow:0 0 0 4px #fff,0 0 20px 8px rgb(255 190 40 / .95)}}
.g-train .wide .bt-train{flex-direction:row;align-items:stretch;justify-content:center;gap:0;padding:6px 8px 12%}
.g-train .wide .bt-front{flex:1.45 1 0;align-self:end;height:min(46%,190px)}
.g-train .wide .bt-cars{flex:6 1 0;align-self:end;height:min(36%,140px);grid-template-columns:repeat(6,minmax(0,1fr))}
.g-train .go .bt-engine,.g-train .go .bt-car{animation:g-train-go 1.7s cubic-bezier(.6,0,.9,.6) forwards}
.g-train .arrive .bt-engine,.g-train .arrive .bt-car{animation:g-train-in .7s cubic-bezier(.2,.8,.3,1) backwards}
.g-train .go .bt-wheels i,.g-train .arrive .bt-wheels i,.g-train .go .bt-wheel{animation:g-train-spin .45s linear infinite}
.g-train .go .bt-puff{animation-duration:.6s}
.g-train .bt-wheel{transform-box:fill-box;transform-origin:center}
@keyframes g-train-go{12%{transform:translateX(8px)}100%{transform:translateX(-115cqw)}}
@keyframes g-train-in{from{transform:translateX(105cqw)}}
@keyframes g-train-spin{to{transform:rotate(-1turn)}}
.g-train .bt-car.now,.g-train .bt-car.sel{z-index:2}
.g-train .bt-foot{flex:none;height:76px;display:flex;align-items:center;justify-content:center;gap:10px}
.g-train .bt-foot .btn{flex:1 1 0;max-width:340px;min-height:62px;padding:6px 8px;font-size:23px}
.g-train .bt-foot .bt-hear{flex:0 0 64px}
.g-train .bt-read{flex:none;min-height:46px;display:flex;align-items:center;justify-content:center;gap:10px;color:#fff;font-weight:800;font-size:20px;text-shadow:0 1px 3px rgb(10 4 34 / .95),0 0 10px rgb(10 4 34 / .8)}
.g-train .bt-read .gu{font-size:34px;color:#ffd65c}
@media (min-width:600px) and (min-height:700px){.g-train .bt-say{font-size:24px}.g-train .bt-read{font-size:28px;min-height:60px}.g-train .bt-read .gu{font-size:48px}.g-train .bt-foot .btn{font-size:30px}}
.g-train.still .bt-puff{display:none}
.g-train.still .bt-car.now .bt-box,.g-train.still .bt-engine,.g-train.still .bt-car,.g-train.still .bt-wheels i,.g-train.still .bt-wheel{animation:none}
`;
document.head.appendChild(style);

const frag = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
const pips = (el, n, k) => { el.innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < k ? 'on' : ''}"></i>`).join(''); el.setAttribute('aria-label', k + ' of ' + n + ' done'); };
const still = api => { if (api.calm()) api.root.classList.add('still'); };
const onResize = (api, fn) => { window.addEventListener('resize', fn); api.onLeave(() => window.removeEventListener('resize', fn)); };

/* ================================ Memory Match ================================ */
function memory(api) {
  const { D, root, esc } = api;
  still(api);
  let items = api.items.slice(0, 6);
  if (items.length < 3) items = items.concat(D.others(items[0], 3 - items.length));
  const n = items.length;
  root.innerHTML = `<div class="mm-bar"><span class="mm-say">Find the pairs!</span><span class="mm-pips" role="img"></span></div><div class="mm-board"></div><div class="mm-note" role="status"></div>`;
  const board = root.querySelector('.mm-board'), note = root.querySelector('.mm-note'), bar = root.querySelector('.mm-pips');
  note.textContent = items[0].kind === 'number' ? 'Match each number with its dots.' : items[0].kind === 'color' ? 'Match each word with its color.' : items[0].kind === 'letter' ? 'Match each letter with its picture.' : 'Match each word with its picture.';

  const guText = (g) => { const len = D.pieces(g).length; return `<b class="gu${len > 4 ? ' xlong' : len > 1 || g.length > 2 ? ' long' : ''}">${g}</b>`; };
  const dots = k => (k ? `<span class="mm-dots" style="${k > 5 ? '' : 'width:58cqmin'}">${'<i></i>'.repeat(k)}</span>` : '<span class="mm-zero"></span><small>no dots</small>');
  const face = (it, isPic) => {
    if (!isPic) return `${guText(it.g)}<small>${esc(it.t)}</small>`;
    if (it.kind === 'number') return dots(it.n);
    const en = it.kind === 'letter' ? it.word.e : it.e;
    const p = api.pic(it, 56);
    return p ? `${p}<small>${esc(en)}</small>` : `<small>${esc(en)}</small>`;
  };
  const label = (it, isPic) => (!isPic ? it.g + ', sounds ' + it.t : it.kind === 'number' ? it.n + ' dots' : 'picture of ' + (it.kind === 'letter' ? it.word.e : it.e));
  const cards = D.shuffle(items.reduce((a, it) => a.concat([{ it, isPic: false }, { it, isPic: true }]), []));
  cards.forEach((c, i) => {
    c.el = frag(`<button type="button" class="mm-card${c.isPic ? ' pc' : ''}" aria-label="Hidden card ${i + 1}"><span class="mm-in" aria-hidden="true"><span class="mm-a"><span>★</span></span><span class="mm-b">${face(c.it, c.isPic)}</span></span></button>`);
    c.el.addEventListener('click', () => flip(c));
    board.appendChild(c.el);
  });

  let open = [], turns = 0, found = 0;
  const mark = () => {
    cards.forEach(c => c.el.removeAttribute('data-ok'));
    const free = cards.filter(c => !c.done);
    const next = open.length === 1 ? free.find(c => c !== open[0] && c.it === open[0].it) : free.find(c => !open.includes(c));
    if (next) next.el.dataset.ok = '1';
  };
  const turn = (c, up) => { c.el.classList.toggle('up', up); c.el.setAttribute('aria-label', up ? label(c.it, c.isPic) : 'Hidden card ' + (cards.indexOf(c) + 1)); };
  const close = () => { if (open.length === 2) { open.forEach(c => turn(c, false)); open = []; mark(); } };
  let closing = 0;
  function flip(c) {
    if (c.done || open.includes(c)) { if (c.done || open.length < 2) api.say(c.isPic && c.it.kind === 'letter' ? c.it.word.g : c.it); return; }
    if (open.length === 2) { clearTimeout(closing); close(); }
    open.push(c); turn(c, true); api.sfx('tap');
    api.say(c.isPic && c.it.kind === 'letter' ? c.it.word.g : c.it);
    if (open.length === 2) {
      turns++;
      const [a, b] = open;
      if (a.it === b.it) {
        a.done = b.done = true; open = []; found++;
        a.el.classList.add('done'); b.el.classList.add('done');
        api.right(a.it, b.el); pips(bar, n, found); tell(a.it);
        if (found === n) api.later(1700, () => api.done(turns <= n * 2 + 1 ? 3 : turns <= n * 3 + 3 ? 2 : 1));
      } else closing = api.later(1400, close);
    }
    mark();
  }
  function tell(it) {
    const html = it.kind === 'letter' ? `<span class="gu">${it.g}</span> <span>${esc(it.t)}, as in <span class="gu">${it.word.g}</span> (${esc(it.word.e)})</span>`
      : it.kind === 'number' ? `<span class="gu">${it.g} ${it.word}</span> <span>${esc(it.t)} = ${esc(it.e)}</span>`
      : `<span class="gu">${it.g}</span> <span>${esc(it.t)} = ${esc(it.e)}</span>`;
    note.innerHTML = html; api.live('Match! ' + api.meaning(it));
  }
  /* columns that keep the cards as large and as square as the space allows */
  function layout() {
    const W = board.offsetWidth || 340, H = board.offsetHeight || 460, total = n * 2;
    let best = 3, score = 0;
    for (let cols = 2; cols <= 6; cols++) {
      /* a short last row is fine when it makes the cards bigger */
      const s = Math.min(W / cols, H / Math.ceil(total / cols)) * (total % cols ? 0.95 : 1);
      if (s > score) { score = s; best = cols; }
    }
    board.style.gridTemplateColumns = `repeat(${best},minmax(0,1fr))`;
  }
  layout(); onResize(api, layout); pips(bar, n, 0); mark();
}

/* ================================ Word Builder ================================ */
function build(api) {
  const { D, root, esc } = api;
  still(api);
  const asWord = it => (it.kind === 'letter' ? { item: it, g: it.word.g, t: it.word.t, e: it.word.e, p: it.word.p } : { item: it, g: it.g, t: it.t, e: it.e, p: it.p });
  const usable = w => !/[\s?]/.test(w.g) && D.pieces(w.g).length > 1;
  const everyWord = D.TOPICS.reduce((a, t) => a.concat(t.words), []);
  const list = [];
  const add = w => { if (list.length < 5 && usable(w) && !list.some(o => o.g === w.g)) list.push(w); };
  api.items.map(asWord).forEach(add);
  D.shuffle(everyWord).map(asWord).filter(w => D.pieces(w.g).length < 5).forEach(add);
  const spare = everyWord.concat(D.CONSONANTS.map(c => c.word)).filter(w => !/[\s?]/.test(w.g)).reduce((a, w) => a.concat(D.pieces(w.g)), []);

  root.innerHTML = `<div class="wb-bar"><span class="wb-say">Build the word!</span><span class="wb-pips" role="img"></span></div>
    <div class="panel wb-show"><div class="wb-pic"></div><div class="wb-mean"></div></div><div class="wb-slots"></div><div class="wb-tray"></div>`;
  const $ = s => root.querySelector(s);
  const picBox = $('.wb-pic'), mean = $('.wb-mean'), slots = $('.wb-slots'), tray = $('.wb-tray'), bar = $('.wb-pips');
  let at = 0, word, need, filled, misses, tiles;

  function show() {
    word = list[at]; need = D.pieces(word.g); filled = 0; misses = 0;
    const p = api.pic({ kind: 'word', p: word.p }, 120);
    picBox.innerHTML = p || `<span class="wb-alt">${esc(word.e)}</span>`;
    picBox.setAttribute('aria-label', 'Picture: ' + word.e); picBox.setAttribute('role', 'img');
    mean.innerHTML = `<span>${esc(word.t)}<small>${esc(word.e)}</small></span>${api.canSpeak() ? '<button type="button" class="round wb-hear" aria-label="Hear the word">🔊</button>' : ''}`;
    const hear = mean.querySelector('.wb-hear');
    if (hear) hear.addEventListener('click', () => api.say(word.g));
    slots.className = 'wb-slots';
    /* the first word shows faint letters to copy */
    slots.innerHTML = need.map((s, i) => `<span class="wb-slot gu${at === 0 ? ' ghost' : ''}" aria-label="Space ${i + 1}">${at === 0 ? s : ''}</span>`).join('');
    const sound = s => (/[શષ]/.test(s) ? s.replace('ષ', 'શ') : s);
    const taken = need.map(sound), decoys = [];
    for (const s of D.shuffle(spare)) { if (decoys.length === 2) break; if (!taken.includes(sound(s))) { decoys.push(s); taken.push(sound(s)); } }
    let set = D.shuffle(need.concat(decoys));
    if (set.slice(0, need.length).join('') === word.g) set = set.reverse();
    tray.innerHTML = ''; tiles = set.map(s => {
      const b = frag(`<button type="button" class="wb-tile gu" aria-label="Letter piece ${s}">${s}</button>`);
      b.dataset.s = s; wire(b); tray.appendChild(b); return b;
    });
    mark(); api.say(word.g);
  }
  function mark() {
    tiles.forEach(t => { t.removeAttribute('data-ok'); t.classList.remove('hint'); });
    [...slots.children].forEach((s, i) => s.classList.toggle('next', i === filled));
    if (filled >= need.length) return;
    const t = tiles.find(x => !x.classList.contains('used') && x.dataset.s === need[filled]);
    if (t) { t.dataset.ok = '1'; if (misses >= 2) t.classList.add('hint'); }
  }
  function place(tile) {
    if (filled >= need.length || tile.classList.contains('used')) return;
    if (tile.dataset.s !== need[filled]) { misses++; api.wrong(word.item, tile); mark(); return; }
    const slot = slots.children[filled];
    slot.textContent = need[filled]; slot.classList.remove('ghost', 'next'); slot.classList.add('in'); slot.setAttribute('aria-label', 'Filled: ' + need[filled]);
    tile.classList.add('used'); tile.disabled = true; filled++; misses = 0; api.sfx('tap'); mark();
    if (filled === need.length) {
      const cur = word;
      api.later(350, () => {
        slots.classList.add('join');
        api.later(250, () => {
          slots.innerHTML = `<span class="wb-whole gu">${cur.g}</span>`;
          api.right(cur.item, slots.firstChild); api.say(cur.g); api.live(cur.t + ', ' + cur.e);
          pips(bar, list.length, at + 1);
          api.later(1700, () => { at++; if (at >= list.length) api.done(); else show(); });
        });
      });
    }
  }
  /* tap, or drag up onto the spaces. Screen points are turned into layout points because the app is zoomed. */
  function wire(b) {
    let start = null, dragged = false;
    b.addEventListener('pointerdown', e => {
      if (e.button) return;
      const r = b.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, k: r.width / b.offsetWidth || 1 }; dragged = false;
      try { b.setPointerCapture(e.pointerId); } catch (x) { /* old browser */ }
    });
    b.addEventListener('pointermove', e => {
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!dragged && Math.hypot(dx, dy) < 10) return;
      dragged = true; b.classList.add('drag'); b.style.transform = `translate(${dx / start.k}px,${dy / start.k}px)`;
    });
    const end = e => {
      if (!start) return;
      start = null; b.classList.remove('drag'); b.style.transform = '';
      if (!dragged || e.type === 'pointercancel') return;
      const r = slots.getBoundingClientRect();
      if (e.clientY > r.top - r.height && e.clientY < r.bottom + r.height / 3) place(b);
    };
    b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end);
    b.addEventListener('click', () => { if (dragged) { dragged = false; return; } place(b); });
  }
  pips(bar, list.length, 0); show();
}

/* ================================ Barakhadi Train ================================ */
const COLORS = [['#ff8b98', '#dd2e48'], ['#ffc56b', '#e8760f'], ['#6fe39a', '#149150'], ['#7cc4ff', '#2467d6'], ['#c6a4ff', '#7141d0'], ['#ff9fd0', '#d83a8a']];
const wheel = (x, y, r) => `<g class="bt-wheel"><circle cx="${x}" cy="${y}" r="${r}" fill="#ffc531" stroke="#24174a" stroke-width="5"/><path d="M${x - r} ${y}H${x + r}M${x} ${y - r}V${y + r}" stroke="#24174a" stroke-width="3"/><circle cx="${x}" cy="${y}" r="4" fill="#24174a"/></g>`;
const LOCO = `<svg viewBox="0 0 160 125" aria-hidden="true">
<path d="M28 42h-8L16 18h24l-4 24z" fill="#3b2b56" stroke="#fff" stroke-width="3"/><rect x="13" y="12" width="30" height="9" rx="4" fill="#ffc531"/>
<rect x="14" y="40" width="92" height="56" rx="24" fill="#e5374d" stroke="#fff" stroke-width="3"/>
<rect x="96" y="22" width="54" height="76" rx="7" fill="#2f7df0" stroke="#fff" stroke-width="3"/><rect x="90" y="14" width="66" height="13" rx="6" fill="#ffc531"/>
<rect x="108" y="36" width="31" height="28" rx="6" fill="#d9f3ff" stroke="#24174a" stroke-width="3"/>
<rect x="8" y="92" width="146" height="11" rx="5" fill="#3b2b56"/><path d="M10 100L0 116h24l6-16z" fill="#ffc531" stroke="#24174a" stroke-width="3"/>
${wheel(48, 108, 15)}${wheel(92, 108, 15)}${wheel(130, 105, 18)}</svg>`;

function train(api) {
  const { D, root, esc } = api;
  still(api);
  const info = g => D.CONSONANTS.find(c => c.g === g);
  const mine = api.items.filter(i => i.kind === 'letter' && D.BARA.includes(i.g)).slice(0, 2);
  const picks = mine.concat(D.shuffle(D.BARA.filter(g => !mine.some(m => m.g === g))).map(info)).slice(0, 2);
  root.innerHTML = `<div class="bt-bar"><span class="bt-say"></span><span class="bt-pips" role="img"></span></div><div class="bt-scene"></div><div class="bt-read" role="status"></div><div class="bt-foot"></div>`;
  const $ = s => root.querySelector(s);
  const head = $('.bt-say'), bar = $('.bt-pips'), scene = $('.bt-scene'), read = $('.bt-read'), foot = $('.bt-foot');
  const wide = () => scene.classList.toggle('wide', scene.offsetWidth > scene.offsetHeight * 1.8);
  onResize(api, wide);

  let round = 0, item, cars;
  const soundOf = i => item.t.replace(/a$/, '') + D.SIGNS[i].s;
  const textOf = i => item.g + D.SIGNS[i].m;

  /* a train of six carriages, signs from..from+5; the ones in hide have no label */
  function draw(from, hide) {
    scene.classList.remove('go', 'arrive');
    scene.innerHTML = `<div class="bt-train"><div class="bt-front"><div class="bt-engine" role="img" aria-label="Engine carrying ${item.g}, ${esc(item.t)}"><div class="bt-loco">${LOCO}<b class="gu">${item.g}</b><i class="bt-puff"></i><i class="bt-puff"></i><i class="bt-puff"></i></div></div></div><div class="bt-cars"></div></div>`;
    const row = scene.querySelector('.bt-cars');
    cars = [];
    for (let k = 0; k < 6; k++) {
      const i = from + k, blank = hide.includes(i);
      const c = frag(`<button type="button" class="bt-car${blank ? ' blank' : ''}" style="--c1:${COLORS[k][0]};--c2:${COLORS[k][1]}"><span class="bt-box"></span><span class="bt-wheels"><i></i><i></i></span></button>`);
      c.sign = i; label(c, !blank); row.appendChild(c); cars.push(c);
    }
    wide();
    if (!api.calm()) { void scene.offsetWidth; scene.classList.add('arrive'); api.later(750, () => scene.classList.remove('arrive')); }
  }
  function label(c, on) {
    c.querySelector('.bt-box').innerHTML = on ? `<b class="gu">${textOf(c.sign)}</b><small>${soundOf(c.sign)}</small>` : '<b>?</b>';
    c.setAttribute('aria-label', on ? textOf(c.sign) + ', sounds ' + soundOf(c.sign) : 'Empty carriage');
  }
  const readout = i => { read.innerHTML = `<span class="gu">${textOf(i)}</span><span>says "${soundOf(i)}"</span>`; };

  function listen(half) {
    head.textContent = 'Tap each carriage and say it';
    draw(half * 6, []);
    read.innerHTML = `<span><span class="gu">${item.g}</span> takes a ride with every sign</span>`;
    foot.innerHTML = `<button type="button" class="btn gold bt-next">${half ? 'Play the game' : 'Next 6'} ▶</button>`;
    const next = foot.firstChild;
    next.dataset.ok = '1';
    cars.forEach(c => c.addEventListener('click', () => {
      cars.forEach(x => x.classList.remove('sel'));
      c.classList.add('sel'); api.sfx('tap'); api.say(textOf(c.sign)); readout(c.sign);
    }));
    next.addEventListener('click', () => { api.sfx('tap'); if (half) quiz(); else listen(1); });
  }

  function quiz() {
    /* first letter is tested on the first six signs, the second on the last six */
    const from = round % 2 * 6;
    const hide = D.shuffle([0, 1, 2, 3, 4, 5].map(k => from + k)).slice(0, 3).sort((a, b) => a - b);
    draw(from, hide);
    let at = 0;
    function ask() {
      const i = hide[at], car = cars.find(c => c.sign === i);
      let busy = false;
      head.textContent = 'What goes in the glowing carriage?';
      cars.forEach(c => c.classList.remove('now'));
      car.classList.add('now');
      read.innerHTML = '<span>Pick its sound</span>';
      const rest = hide.slice(at + 1), pool = D.shuffle(D.SIGNS.map((s, k) => k).filter(k => k !== i && !rest.includes(k)));
      const options = D.shuffle([i].concat(rest, pool).slice(0, 4));
      foot.innerHTML = '';
      if (api.canSpeak()) {
        const h = frag('<button type="button" class="btn bt-hear" aria-label="Hear it">🔊</button>');
        h.addEventListener('click', () => api.say(textOf(i)));
        foot.appendChild(h); api.say(textOf(i));
      }
      options.forEach(k => {
        const b = frag(`<button type="button" class="btn" aria-label="${soundOf(k)}">${soundOf(k)}</button>`);
        if (k === i) b.dataset.ok = '1';
        b.addEventListener('click', () => {
          if (busy) return;
          if (k !== i) { api.wrong(item, b); b.disabled = true; read.innerHTML = '<span>Try another one. Count along the train!</span>'; return; }
          busy = true; b.removeAttribute('data-ok'); b.classList.add('gold');
          car.classList.remove('blank', 'now'); label(car, true); car.classList.add('heard');
          api.right(item, car); api.say(textOf(i)); readout(i);
          api.later(1100, () => { at++; if (at < hide.length) ask(); else leave(); });
        });
        foot.appendChild(b);
      });
    }
    ask();
  }

  function leave() {
    head.textContent = 'All aboard! Choo choo!';
    foot.innerHTML = ''; round++; pips(bar, picks.length, round);
    api.sfx('power');
    if (!api.calm()) scene.classList.add('go');
    api.later(api.calm() ? 1200 : 1800, () => { if (round < picks.length) start(); else api.done(); });
  }
  function start() { item = picks[round]; listen(0); }
  pips(bar, picks.length, 0); start();
}

window.MQGuj.game({ id: 'memory', name: 'Memory Match', icon: '🃏', kinds: ['letter', 'number', 'word', 'color'], start: memory });
window.MQGuj.game({ id: 'build', name: 'Word Builder', icon: '🧩', kinds: ['letter', 'word'], start: build });
window.MQGuj.game({ id: 'train', name: 'Barakhadi Train', icon: '🚂', kinds: ['letter'], start: train });
})();
