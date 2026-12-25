/* Kid Quest: the screens and the battles. Everything stays on this device: there are no server calls. */
(function () {
'use strict';
const C = window.MQCore, Q = window.MQQuestions, A = window.MQArt, S = window.MQSound;
const F = window.MQFx;
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
const app = $('#app'), over = $('#over'), bg = $('#bg');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pick = a => a[Math.floor(Math.random() * a.length)];
const store = (() => { try { return window.localStorage; } catch (e) { return null; } })() || { getItem: () => null, setItem() {} };

const data = C.load(store);
let me = data.players.find(p => p.id === data.last) || null;
const save = () => { data.last = me ? me.id : data.last; C.save(store, data); };

const style = document.createElement('style'); style.textContent = A.css || ''; document.head.appendChild(style);

/* ---------- small helpers ---------- */
let scene = 0, timers = [];
/* A delayed step that is dropped if the player has left the screen in the meantime. */
function later(ms, fn) { const at = scene; timers.push(setTimeout(() => { if (at === scene) fn(); }, ms)); }
const icon = (name, cls) => `<span class="ic ${cls || ''}" aria-hidden="true">${A.icon(name)}</span>`;
const calm = () => (me && me.set.calm) || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const live = text => { $('#live').textContent = text; };

const heroList = () => A.heroes || [];
const skinList = () => A.skins || [];
const FREE_HEROES = 4;
const heroPrice = i => (i < FREE_HEROES ? 0 : 10 + 5 * (i - FREE_HEROES));   // in gems
const owns = (p, id) => p.owned.includes(id);
const heroOwned = (p, h, i) => i < FREE_HEROES || owns(p, 'hero:' + h.id);
const heroOf = p => heroList().find(h => h.id === p.hero) || heroList()[0];
const heroSvg = (p, opts) => heroOf(p).svg(Object.assign({ skin: p.skin || undefined }, opts));
const cosmetics = () => [
  ...heroList().map((h, i) => ({ id: 'hero:' + h.id, name: h.name, i })).filter(h => h.i >= FREE_HEROES),
  ...skinList().map(s => ({ id: 'skin:' + s.id, name: s.name }))
];
const realmMonsters = (realm, boss) => A.monsters.filter(m => m.realm === realm && !!m.boss === boss);
const monsterFor = (realm, stage) => {
  if (stage === C.STAGES) return realmMonsters(realm, true)[0];
  const list = realmMonsters(realm, false);
  return list[(stage - 1) % list.length];
};

function setBg(realm) {
  const key = realm ? 'realm' + realm : 'menu';
  if (bg.dataset.key === key) return;
  bg.dataset.key = key;
  const old = bg.firstElementChild;
  const sky = layered(realm ? A.realmBackground(realm) : A.realmBackground(3));
  bg.appendChild(sky);
  if (old) { sky.classList.add('in'); setTimeout(() => { while (sky.previousElementSibling) sky.previousElementSibling.remove(); }, 600); }
}
/* Each depth of the scenery becomes its own sheet, so the graphics chip can slide them without repainting. */
function layered(svg) {
  const sky = document.createElement('div'); sky.className = 'sky'; sky.innerHTML = svg;
  const whole = sky.firstElementChild, parts = $$(':scope > [class^="mq-layer-"]', whole);
  if (parts.length < 2) return sky;
  parts.forEach(part => {
    const sheet = document.createElement('div'); sheet.className = 'lay ' + part.getAttribute('class').replace('mq-layer-', 'lay');
    const shell = whole.cloneNode(false); shell.appendChild(part); sheet.appendChild(shell); sky.appendChild(sheet);
  });
  if (whole.childNodes.length) sky.querySelector('.lay svg').prepend(...whole.childNodes);   // shared gradients
  whole.remove();
  return sky;
}
function theme() { document.body.dataset.theme = me ? me.theme : 'twilight'; document.documentElement.classList.toggle('calm', !!calm()); }

function show(name, html, opts) {
  opts = opts || {};
  scene++; timers.forEach(clearTimeout); timers = []; battle = null;
  over.innerHTML = '';
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  theme(); setBg(opts.realm || 0);
  S.music(opts.tune || 'menu');
  document.body.dataset.screen = name;
  document.body.dataset.realm = opts.realm || 0;
  F.scene(opts.realm || 0);
  app.className = 'screen s-' + name;
  app.innerHTML = html;
  app.scrollTop = 0;
  const first = $('[data-first]', app); if (first) first.focus({ preventScroll: true });
  tickWallet();
}
/* coins and gems count up (or down) from what was last shown for this player */
const seen = {};
function tickWallet() {
  if (!me || !$('[data-coins]', app)) return;
  const was = seen[me.id] || me;
  F.count($('[data-coins]', app), was.coins, me.coins);
  F.count($('[data-gems]', app), was.gems, me.gems);
  seen[me.id] = { coins: me.coins, gems: me.gems };
}

/* ---------- mute button ---------- */
const muteBtn = $('#mute');
function drawMute() {
  muteBtn.innerHTML = A.icon(data.muted ? 'mute' : 'sound');
  muteBtn.setAttribute('aria-label', data.muted ? 'Turn sound on' : 'Turn sound off');
  muteBtn.setAttribute('aria-pressed', String(data.muted));
}
S.set({ muted: data.muted, sound: data.sound, music: data.music });
drawMute();
muteBtn.addEventListener('click', () => { data.muted = !data.muted; S.set({ muted: data.muted }); if (data.muted) { if (window.MQGuj) window.MQGuj.hush(); else if (window.speechSynthesis) speechSynthesis.cancel(); } drawMute(); C.save(store, data); });

/* ---------- effects ---------- */
F.setup(() => !!calm());
const burst = (x, y, color, n) => F.burst(x, y, color, n);
function floatText(el, text, cls) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  F.float(r.left + r.width / 2, r.top + r.height * 0.3, text, cls);
}
const center = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
function pose(el, state, ms) {
  if (!el) return;
  el.classList.remove('is-idle', 'is-attack', 'is-hit', 'is-defeat');
  void el.offsetWidth;
  el.classList.add('is-' + state);
  if (ms) later(ms, () => { if (el.classList.contains('is-' + state)) { el.classList.remove('is-' + state); el.classList.add('is-idle'); } });
}

/* ---------- pop-up windows ---------- */
function modal(html, opts) {
  opts = opts || {};
  over.innerHTML = `<div class="veil"><div class="panel pop ${opts.cls || ''}" role="dialog" aria-modal="true">${html}</div></div>`;
  const first = $('[data-first]', over) || $('button', over);
  if (first) first.focus({ preventScroll: true });
}
const closeModal = () => { over.innerHTML = ''; };
function ask(title, text, yes, act, arg) {
  modal(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row"><button class="btn ghost" data-act="close" data-first>No</button><button class="btn red" data-act="${act}" data-arg="${esc(arg || '')}">${esc(yes)}</button></div>`);
}

/* ---------- shared pieces ---------- */
const wallet = p => `<span class="pill">${icon('coin')}<b data-coins>${p.coins}</b></span><span class="pill">${icon('gem')}<b data-gems>${p.gems}</b></span>`;
const topBar = (title, back) => `<header class="top"><button class="round" data-act="${back || 'home'}" aria-label="Back">${A.icon('back')}</button><h1>${esc(title)}</h1><div class="wallet">${me ? wallet(me) : ''}</div></header>`;
const backLink = '<a class="outlink" href="/">Back to trivedipos.com</a>';
function playerCard(p) {
  const L = C.levelInfo(p.xp);
  return `<section class="panel card">
    <div class="face is-idle">${heroSvg(p, { size: 96 })}</div>
    <div class="who"><h2>${esc(p.name)}</h2>
      <p class="rank">Level ${L.level} ${C.rankName(L.level)}</p>
      <div class="bar xp" role="img" aria-label="${L.into} of ${L.need} XP"><i style="width:${Math.round(100 * L.into / L.need)}%"></i><span>${L.into} / ${L.need} XP</span></div>
      <div class="wallet">${wallet(p)}<span class="pill">${icon('star')}<b>${C.totalStars(p)}</b></span></div>
    </div></section>`;
}

/* ---------- title and players ---------- */
function title() {
  const h = heroList(), m = A.monsters;
  show('title', `
    <div class="titleWrap">
      <h1 class="logo" aria-label="Kid Quest">${['KID', 'QUEST'].map(w => `<span class="word" data-t="${w}" aria-hidden="true"><b>${w}</b><i class="shine"><u>${w}</u></i></span>`).join('')}</h1>
      <p class="tag">Battle monsters. Win treasure. Learn math and Gujarati.</p>
      <div class="cast" aria-hidden="true"><div class="is-idle">${h[0].svg({ size: 130 })}</div><div class="is-idle">${m.find(x => x.boss && x.realm === 1).svg({ size: 150 })}</div><div class="is-idle">${h[1].svg({ size: 130 })}</div></div>
      <button class="btn big gold" data-act="start" data-first>PLAY</button>
      <p class="small">Free. No sign-in. Nothing leaves this device.</p>
      ${backLink}
    </div>`);
}
function players(then) {
  if (!data.players.length) return newPlayer(then);
  show('players', `${topBar('Who is playing?', then === 'duel' ? 'home' : 'title')}
    <div class="grid who">${data.players.map(p => `<button class="panel pickP" data-act="choose" data-arg="${p.id}"><span class="face">${heroSvg(p, { size: 80 })}</span><b>${esc(p.name)}</b><small>Level ${C.levelInfo(p.xp).level}</small></button>`).join('')}
      <button class="panel pickP add" data-act="newPlayer" data-arg="${then || ''}"><span class="plus">+</span><b>New player</b></button></div>`);
}
let draft = null;
function newPlayer(then) {
  draft = { age: 0, hero: heroList()[0].id, then: then || '' };
  show('new', `<header class="top"><button class="round" data-act="${data.players.length ? (then === 'duel' ? 'duelSetup' : 'start') : 'title'}" aria-label="Back">${A.icon('back')}</button><h1>New hero</h1></header>
    <form class="panel form" data-form="new" autocomplete="off">
      <label for="nm">Your first name or nickname</label>
      <input id="nm" maxlength="14" placeholder="first name or nickname" autocapitalize="words" spellcheck="false">
      <fieldset><legend>How old are you?</legend><div class="ages">${[4, 5, 6, 7, 8, 9, 10, 11, 12].map(a => `<button type="button" class="btn age" data-act="age" data-arg="${a}" aria-pressed="false">${a === 12 ? '12+' : a}</button>`).join('')}</div></fieldset>
      <fieldset><legend>Pick your hero</legend><div class="heroes">${heroList().slice(0, FREE_HEROES).map((h, i) => `<button type="button" class="heroPick is-idle" data-act="hero" data-arg="${h.id}" aria-pressed="${i === 0}">${h.svg({ size: 96 })}<b>${esc(h.name)}</b></button>`).join('')}</div></fieldset>
      <p class="err" role="alert"></p>
      <button class="btn big gold" type="submit">Start my quest</button>
    </form>`);
}
function createPlayer() {
  const name = C.cleanName($('#nm').value), err = $('.err', app);
  if (!name) { err.textContent = 'Type your name first.'; $('#nm').focus(); return; }
  if (!draft.age) { err.textContent = 'Tap your age.'; return; }
  const p = C.newPlayer(name, draft.age, draft.hero);
  data.players.push(p);
  if (draft.then === 'duel') { C.save(store, data); return window.MQ.duelSetup(p.id); }
  me = p; save(); S.play('level');
  tutorialIntro();
}
function tutorialIntro() {
  home();
  modal(`<h2>Welcome, ${esc(me.name)}!</h2><p>Let's try a short practice fight.</p><p class="how">Right answer: you hit the monster.</p><div class="row"><button class="btn ghost" data-act="skipTut">Skip</button><button class="btn gold" data-act="tutorial" data-first>Practice fight</button></div>`);
}

/* ---------- home ---------- */
function home() {
  if (!me) return title();
  const quests = C.todayQuests(me), s = C.streakState(me);
  const ready = quests.filter(q => C.questDone(me, q) && !me.daily.claimed.includes(q.id)).length + (s.ready ? 1 : 0);
  const tile = (act, ic, label, extra, cls) => `<button class="tile ${cls || ''}" data-act="${act}">${icon(ic)}<b>${label}</b>${extra || ''}</button>`;
  show('home', `<header class="top"><button class="pill switch" data-act="start">Switch player</button><h1 class="mini">KID QUEST</h1><span></span></header>
    ${playerCard(me)}
    <nav class="menu">
      ${tile('map', 'play', 'Adventure', '', 'main')}
      ${window.MQGuj ? '<button class="tile gujTile" data-act="guj"><span class="gu" aria-hidden="true">ક</span><b>ગુજરાતી Gujarati</b></button>' : ''}
      ${tile('duelSetup', 'duel', '2 Players')}
      ${tile('quests', 'quest', 'Quests', ready ? `<em class="dot">${ready}</em>` : '')}
      ${tile('shop', 'shop', 'Shop')}
      ${tile('leaders', 'trophy', 'Top Heroes')}
      ${tile('settings', 'settings', 'Settings')}
    </nav>${backLink}`);
  save();
}

/* ---------- map ---------- */
let viewRealm = 1;
const SPOTS = [[22, 6], [62, 16], [78, 29], [44, 40], [18, 52], [44, 64], [76, 74], [50, 89]];
function map(realm) {
  if (realm) viewRealm = realm;
  else viewRealm = C.REALMS.slice().reverse().find(r => C.realmOpen(me, r.id)).id;
  const R = C.REALMS[viewRealm - 1], open = C.realmOpen(me, viewRealm), next = C.nextStage(me, viewRealm);
  const path = SPOTS.map((s, i) => (i ? 'L' : 'M') + s[0] + ' ' + s[1]).join(' ');
  show('map', `${topBar('Adventure')}
    <div class="tabs" role="tablist">${C.REALMS.map(r => `<button role="tab" class="tab" data-act="realm" data-arg="${r.id}" aria-selected="${r.id === viewRealm}">${C.realmOpen(me, r.id) ? '' : icon('lock')}${r.short}</button>`).join('')}</div>
    <h2 class="realmName">${R.name} <small>${icon('star')} ${C.realmStars(me, viewRealm)} / 24</small></h2>
    ${open ? '' : `<p class="note">Beat the ${C.REALMS[viewRealm - 2].name} boss to open this realm.</p>`}
    <div class="trail">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${path}" class="road"/><path d="${path}" class="dash"/></svg>
      ${SPOTS.map((s, i) => {
        const n = i + 1, ok = C.unlocked(me, viewRealm, n), stars = me.stars[C.stageKey(viewRealm, n)] || 0, boss = n === C.STAGES;
        const face = boss ? monsterFor(viewRealm, n).svg({ size: 74 }) : ok ? n : A.icon('lock');
        return `<button class="node ${boss ? 'boss' : ''} ${ok ? '' : 'shut'} ${ok && n === next && !stars ? 'next' : ''}" style="left:${s[0]}%;top:${s[1]}%" data-act="stage" data-arg="${viewRealm}-${n}" ${ok ? '' : 'disabled'} aria-label="${boss ? 'Boss' : 'Stage ' + n}${ok ? '' : ', locked'}, ${stars} stars"><span class="face">${face}</span><span class="stars">${[1, 2, 3].map(k => `<i>${A.icon(k <= stars ? 'star' : 'star-empty')}</i>`).join('')}</span></button>`;
      }).join('')}
    </div>`, { realm: viewRealm });
  const n = $('.node.next', app); if (n) n.scrollIntoView({ block: 'center' });
}
function stageIntro(key) {
  const [realm, stage] = key.split('-').map(Number), info = C.stageInfo(realm, stage), m = monsterFor(realm, stage);
  modal(`<h2>${info.boss ? 'BOSS FIGHT' : 'Stage ' + stage}</h2><div class="face big is-idle">${m.svg({ size: 150 })}</div><p><b>${esc(m.name)}</b></p>
    ${info.boss ? `<p class="how">${C.REALMS[realm - 1].boss}</p>` : info.typed ? '<p class="how">Type your answers on the number pad.</p>' : ''}
    <div class="row"><button class="btn ghost" data-act="close">Back</button><button class="btn gold" data-act="fight" data-arg="${key}" data-first>Fight!</button></div>`);
}

/* ---------- battle ---------- */
let battle = null;
const TIME = { 1: 30, 2: 30, 3: 25, 4: 35, 5: 45, 6: 40 };
/* guj: a Gujarati battle, which brings its own questions and its own ending (see guj.js) */
function fight(realm, stage, tutorial, guj) {
  const info = tutorial ? { realm: 1, stage: 0, boss: false, hp: 3 * C.HIT, difficulty: 1, typed: false } : C.stageInfo(realm, stage);
  const monster = tutorial ? monsterFor(1, 1) : monsterFor(realm, stage);
  const grade = C.mathGrade(me);
  show('battle', `
    <header class="hud">
      <button class="round" data-act="pause" aria-label="Pause">II</button>
      <div class="side"><div class="name">${esc(me.name)}</div><div class="hearts" id="hearts"></div></div>
      <div class="side right"><div class="name">${esc(monster.name)}</div><div class="bar hp"><s id="hpLag"></s><i id="hp"></i><span id="hpText"></span></div></div>
    </header>
    <div class="arena" id="arena">
      <div class="actor hero is-idle" id="hero">${heroSvg(me)}</div>
      <div class="actor foe is-idle ${info.boss ? 'boss' : ''}" id="foe">${monster.svg()}</div>
      <div class="chips"><span class="pill" id="combo" hidden></span><span class="pill">Score <b id="score">0</b></span></div>
    </div>
    <div class="ask">
      <div class="time" id="time"><i id="timeBar"></i></div>
      <div class="panel qbox" id="qbox"></div>
      <div id="answers"></div>
      <div class="powers" id="powers"></div>
    </div>`, { realm: info.realm, tune: 'battle' });
  battle = {
    info, grade, guj: guj || null, tutorial: !!tutorial, monster, hp: info.hp, hearts: 3, maxHearts: 3, lost: 0, combo: 0, score: 0, double: 0,
    n: 0, right: 0, paused: false, locked: true, time: 0, max: 0, frozen: 0, chainBonus: false, last: performance.now()
  };
  drawHud();
  nextQuestion();
  tick();
}
function tick() {
  const b = battle; if (!b) return;
  const now = performance.now(), dt = Math.min(0.25, (now - b.last) / 1000); b.last = now;
  if (!b.paused && !b.locked && b.max && !document.hidden) {
    if (b.frozen > 0) b.frozen -= dt;
    else {
      const before = Math.ceil(b.time); b.time -= dt;
      if (b.time <= 5 && Math.ceil(b.time) < before && b.time > 0) S.play('tick');
      if (b.time <= 0) { b.time = 0; answered(false, null, true); }
    }
    const bar = $('#timeBar'); if (bar) { bar.style.transform = `scaleX(${b.time / b.max})`; $('#time').classList.toggle('low', b.time <= 5); $('#time').classList.toggle('frozen', b.frozen > 0); }
  }
  later(100, tick);
}
function drawHud() {
  const b = battle;
  $('#hearts').innerHTML = Array.from({ length: Math.max(b.maxHearts, b.hearts) }, (_, i) => `<i>${A.icon(i < b.hearts ? 'heart' : 'heart-empty')}</i>`).join('');
  $('#hearts').setAttribute('aria-label', b.hearts + ' hearts');
  setBar($('#hp'), $('#hpLag'), b.hp / b.info.hp); $('#hpText').textContent = Math.ceil(b.hp) + ' HP';
  $('#score').textContent = b.score;
  const c = $('#combo'); c.hidden = b.combo < 2; c.innerHTML = `${icon('flame')} <b>${b.combo}</b> in a row`;
  F.flames(c, b.combo);
}
/* the bar slides down at once, and a pale trail follows a moment later */
function setBar(fill, lag, part) {
  const move = 'translateX(' + (100 * part - 100) + '%)';
  fill.style.transform = move; if (lag) lag.style.transform = move;
}
function drawPowers() {
  const b = battle;
  $('#powers').innerHTML = b.tutorial ? '<p class="coach">Tap the right answer. You can also press 1, 2, 3 or 4.</p>' : C.POWERS.map(w => {
    const off = !me.inv[w.id] || (w.id === 'hint' && b.hinted) || (w.id === 'freeze' && (!b.max || b.frozen > 0)) || (w.id === 'double' && b.double > 0) || (w.id === 'life' && b.hearts >= 5);
    return `<button class="power" data-act="power" data-arg="${w.id}" ${off ? 'disabled' : ''} aria-label="${w.name}, ${me.inv[w.id]} left" title="${w.name}">${icon(w.id)}<b>${me.inv[w.id]}</b><small>${w.name.split(' ')[w.name.split(' ').length - 1]}</small></button>`;
  }).join('');
}
function makeQuestion(b) {
  if (b.guj) return b.guj.make(b);
  const skills = Q.skillsFor(b.grade);
  const boss3 = b.info.boss && b.info.realm === 3 && (b.n % 3 === 0);
  const weak = C.weights(me, skills), again = q => b.q && q.text === b.q.text;
  if (b.info.typed || boss3) {
    for (let i = 0; i < 20; i++) {
      const q = Q.make(b.grade, b.info.difficulty, { weak, type: 'type' });
      if (q.type === 'type' && PLAIN.test(plain(q.answer)) && !again(q)) return q;   // the number pad only does numbers
    }
  }
  let q, tries = 0;
  do { q = Q.make(b.grade, b.info.difficulty, { weak, type: 'choice' }); } while (again(q) && ++tries < 8);
  return q;
}
const PLAIN = /^-?\d+(\.\d+)?$/;
const plain = a => String(a).replace(/,/g, '');
/* show a real minus sign */
const nice = s => String(s).replace(/(^|[\s(])-(?=[\d.])/g, '$1−');
const sizeClass = t => (t.length > 46 ? 'long' : t.length > 16 ? 'mid' : '');
const questionHtml = q => q.html || `<p class="qtext ${sizeClass(q.text)}">${esc(nice(q.text))}</p>`;
/* extra keys go by grade, so they never give the answer away */
function padKeys(answer) {
  const extra = [];
  if (battle.grade >= 5 || answer.includes('.')) extra.push('.');
  if (battle.grade >= 6 || answer.startsWith('-')) extra.push('−');
  return extra;
}
function nextQuestion() {
  const b = battle; if (!b) return;
  b.n++; b.q = makeQuestion(b); b.hinted = false; b.typedText = ''; b.locked = false; b.ready = performance.now() + 250;
  b.max = !b.tutorial && !b.guj && me.set.timer ? TIME[b.grade] * (b.q.type === 'type' ? 1.3 : 1) : 0; b.time = b.max;
  $('#time').hidden = !b.max; $('#time').classList.remove('low', 'frozen'); $('#timeBar').style.transform = 'scaleX(1)';
  const speak = (b.guj ? b.guj.canSpeak() : window.speechSynthesis) ? '<button class="round say" data-act="say" aria-label="Read it to me">' + A.icon('speaker') + '</button>' : '';
  $('#qbox').innerHTML = speak + questionHtml(b.q) + '<p class="hintline" id="hintline" hidden></p>';
  const box = $('#answers');
  if (b.q.type === 'type') {
    const extra = padKeys(String(b.q.answer));
    box.innerHTML = `<div class="typed" id="typed" aria-live="polite">&nbsp;</div><div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button class="btn key" data-act="key" data-arg="${n}">${n}</button>`).join('')}<button class="btn key sub" data-act="key" data-arg="back" aria-label="Erase">&#9003;</button><button class="btn key" data-act="key" data-arg="0">0</button><button class="btn key go" data-act="key" data-arg="ok">OK</button>${extra.map(k => `<button class="btn key sub" data-act="key" data-arg="${k}">${k}</button>`).join('')}</div>`;
    box.className = 'typing';
  } else {
    box.className = 'choices';
    box.innerHTML = b.q.options.map((o, i) => `<button class="btn choice c${i}" data-act="choice" data-arg="${i}"><span class="keycap" aria-hidden="true">${i + 1}</span>${b.q.optHtml ? b.q.optHtml[i] : esc(nice(o))}<span class="mark" aria-hidden="true"></span></button>`).join('');
    box.classList.toggle('wordy', b.q.options.some(o => o.length > 6));
  }
  $('.ask').classList.toggle('isType', b.q.type === 'type');
  drawPowers();
  if (b.guj ? b.q.auto : me.set.read) say();
}
function say() {
  const b = battle; if (!b || !b.q || data.muted) return;
  if (b.guj) return void b.guj.say(b.q);
  if (!window.speechSynthesis) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(b.q.speak || b.q.text); u.rate = 0.9; u.lang = 'en-US'; speechSynthesis.speak(u); } catch (e) { /* no voice on this device */ }
}
function choose(i) {
  const b = battle; if (!b || b.locked || b.paused || b.q.type !== 'choice' || performance.now() < b.ready) return;
  const btn = $(`.choice[data-arg="${i}"]`); if (!btn || btn.disabled) return;
  answered(i === b.q.correct, i);
}
function typeKey(k) {
  const b = battle; if (!b || b.locked || b.paused || b.q.type !== 'type') return;
  if (k === 'ok') { if (b.typedText) answered(Q.check(b.q, b.typedText.replace(/−/g, '-')), null); return; }
  if (k === 'back') b.typedText = b.typedText.slice(0, -1);
  else if (b.typedText.length < 9) b.typedText += k;
  S.play('tap'); $('#typed').textContent = b.typedText || '\u00a0';
}
function answered(ok, chosen, timeout) {
  const b = battle; if (!b || b.locked) return;
  b.locked = true;
  if (b.guj) b.guj.mark(b.q.item, ok); else if (!b.tutorial) C.record(me, b.q.skill, ok);
  if (b.q.type === 'choice') {
    $$('.choice').forEach((el, i) => {
      el.disabled = true;
      if (i === b.q.correct) { el.classList.add('yes'); $('.mark', el).innerHTML = A.icon('check'); }
      else if (i === chosen) { el.classList.add('no'); $('.mark', el).innerHTML = A.icon('cross'); }
    });
  } else {
    const t = $('#typed'); t.classList.add(ok ? 'yes' : 'no'); t.innerHTML = esc(b.typedText || '…') + ' ' + icon(ok ? 'check' : 'cross');
    $$('.key').forEach(el => { el.disabled = true; });
  }
  $$('.power').forEach(el => { el.disabled = true; });
  const hero = $('#hero'), foe = $('#foe'), arena = $('#arena');
  if (ok) {
    b.combo++; b.right++;
    const dmg = b.tutorial ? C.HIT : C.damage(b.info, b.combo), pts = C.points(b.combo, b.double > 0);
    b.score += pts; if (b.double > 0) b.double--;
    b.hp = Math.max(0, b.hp - dmg);
    if (!b.tutorial) { me.stats.bestCombo = Math.max(me.stats.bestCombo, b.combo); C.bump(me, 'right', 1); C.bump(me, 'combo', b.combo); me.xp += 5; if (b.combo === 5) b.chainBonus = true; }
    S.play('right'); live('Right!');
    pose(hero, 'attack', 650);
    later(220, () => { pose(foe, b.hp ? 'hit' : 'defeat', b.hp ? 450 : 0); S.play('hit'); floatText(foe, '-' + dmg, 'dmg'); F.hit(...center(foe), 1); if (!b.hp) F.treasure(...center(foe), 'gold'); if (!calm()) { arena.classList.remove('shake'); void arena.offsetWidth; arena.classList.add('shake'); } drawHud(); });
    drawHud();
    later(b.hp ? 1100 : 1500, after);
  } else {
    b.combo = 0;
    if (!b.tutorial) { b.hearts--; b.lost++; }
    let regrow = 0;
    if (b.info.boss && b.info.realm === 1) { regrow = Math.min(C.HIT, b.info.hp - b.hp); b.hp += regrow; }
    S.play('wrong');
    pose(foe, 'attack', 650);
    later(220, () => { pose(hero, b.hearts ? 'hit' : 'defeat', b.hearts ? 450 : 0); S.play('hurt'); F.hit(...center(hero), -1, '#ff5d74'); floatText(hero, b.tutorial ? 'Oops' : '-1 heart', 'ouch'); if (regrow) floatText(foe, '+' + regrow, 'heal'); drawHud(); });
    const right = nice(b.q.type === 'choice' ? b.q.options[b.q.correct] : b.q.answer);
    live((timeout ? 'Time is up. ' : 'Not quite. ') + 'The answer is ' + right);
    $('#powers').innerHTML = '';
    $('#qbox').insertAdjacentHTML('beforeend', `<div class="teach" role="status"><p><b>${timeout ? 'Time is up!' : 'Not quite.'}</b> The answer is <strong>${esc(right)}</strong></p><p class="how">${esc(nice(b.q.how || ''))}</p><button class="btn gold" data-act="next">Got it</button></div>`);
    later(350, () => { const n = $('[data-act=next]', app); if (n) n.focus({ preventScroll: true }); });
  }
  save();
}
function after() {
  const b = battle; if (!b) return;
  if (b.hp <= 0) return win();
  if (b.hearts <= 0) return lose();
  nextQuestion();
}
function usePower(id) {
  const b = battle; if (!b || b.locked || b.paused || b.tutorial || !me.inv[id]) return;
  if (id === 'freeze') { if (!b.max || b.frozen > 0) return; b.frozen = 10; }
  if (id === 'double') { if (b.double > 0) return; b.double = 5; floatText($('#hero'), '2x points', 'heal'); }
  if (id === 'life') { if (b.hearts >= 5) return; b.hearts++; drawHud(); }
  if (id === 'hint') {
    if (b.hinted) return;
    b.hinted = true;
    const line = $('#hintline'); line.hidden = false; line.textContent = nice(b.q.hint || b.q.how || '');
    if (b.q.type === 'choice') $$('.choice').map((el, i) => [el, i]).filter(x => x[1] !== b.q.correct).sort(() => Math.random() - 0.5).slice(0, 2).forEach(x => { x[0].disabled = true; x[0].classList.add('gone'); });
  }
  me.inv[id]--; me.stats.powers++; C.bump(me, 'powers', 1); S.play('power'); burst(...center($('#hero')), '#7ab8ff'); save();
  F.ring(...center($('#hero')), '#8fd0ff'); F.twinkles(...center($('#hero')), 60, 10);
  if (id === 'skip') { b.locked = true; return nextQuestion(); }
  drawPowers();
}
function pause() {
  const b = battle; if (!b) return;
  b.paused = true;
  modal(`<h2>Paused</h2><div class="stack"><button class="btn gold" data-act="resume" data-first>Keep fighting</button><button class="btn ghost" data-act="${b.guj ? b.guj.back : b.tutorial ? 'skipTut' : 'map'}">Leave the battle</button></div>`);
}
function win() {
  const b = battle;
  if (b.guj) return b.guj.won(C.starsFor(b.lost));
  S.play('win');
  if (b.tutorial) {
    me.tutorial = true; save();
    modal(`<h2>You did it!</h2><p>Now the real adventure starts.</p><div class="row"><button class="btn gold" data-act="map" data-first>Go to the map</button></div>`, { cls: 'win' });
    F.confetti(80); burst(innerWidth / 2, innerHeight / 3, null, 30);
    return;
  }
  const { realm, stage, boss } = b.info, key = C.stageKey(realm, stage);
  const stars = C.starsFor(b.lost), first = !me.stars[key];
  const before = C.levelInfo(me.xp).level;
  me.stars[key] = Math.max(stars, me.stars[key] || 0);
  const coins = 10 + 3 * stars + (boss ? 40 : 0) + (first ? 10 : 0), xp = 20 + 10 * stars + (boss ? 60 : 0);
  me.coins += coins; me.xp += xp; me.stats.wins++; me.stats.bestScore = Math.max(me.stats.bestScore, b.score);
  C.bump(me, 'wins', 1); if (!b.lost) C.bump(me, 'perfect', 1);
  const level = C.levelInfo(me.xp).level;
  const chests = [boss ? 'gold' : stars === 3 ? 'silver' : 'wood'];
  if (b.chainBonus) chests.push('wood');
  save();
  result({ won: true, stars, coins, xp, score: b.score, realm, stage, chests, levelUp: level > before ? level : 0 });
}
function lose() {
  const b = battle;
  S.play('lose');
  if (b.guj) return b.guj.lost();
  const { realm, stage } = b.info;
  me.stats.losses++; me.xp += b.right * 2; save();
  result({ won: false, score: b.score, realm, stage, right: b.right });
}
let outcome = null;
function result(r) {
  outcome = r;
  const nextKey = !r.won ? null : r.stage < C.STAGES ? C.stageKey(r.realm, r.stage + 1) : r.realm < 3 ? C.stageKey(r.realm + 1, 1) : null;
  show('result', `<div class="panel res ${r.won ? 'won' : 'lost'}">
      <h1>${r.won ? (r.stage === C.STAGES ? 'BOSS BEATEN!' : 'VICTORY!') : 'Good try!'}</h1>
      ${r.won ? `<div class="wallet purse"><span class="pill">${icon('coin')}<b data-purse>${me.coins - r.coins}</b></span></div>` : ''}
      <div class="face big ${r.won ? 'is-idle' : 'is-hit'}">${heroSvg(me, { size: 150 })}</div>
      ${r.won ? `<div class="bigStars" aria-label="${r.stars} of 3 stars">${[1, 2, 3].map(k => `<i class="${k <= r.stars ? 'on' : ''}" style="--k:${k}">${A.icon(k <= r.stars ? 'star' : 'star-empty')}</i>`).join('')}</div>
        <p class="gains"><span>${icon('coin')} +<b data-up="${r.coins}">${r.coins}</b></span> <span>XP +<b data-up="${r.xp}">${r.xp}</b></span> <span>Score <b data-up="${r.score}">${r.score}</b></span></p>`
      : `<p>You got ${r.right} right. Every try makes you stronger.</p>`}
      ${r.levelUp ? `<p class="levelUp">LEVEL UP! Level ${r.levelUp} ${C.rankName(r.levelUp)}</p>` : ''}
      <div id="chestSpot"></div>
      <div class="row" id="resBtns">
        <button class="btn ghost" data-act="map" data-arg="${r.realm}">Map</button>
        ${r.won ? (nextKey ? `<button class="btn gold" data-act="stage2" data-arg="${nextKey}">Next</button>` : '') : `<button class="btn gold" data-act="fight" data-arg="${C.stageKey(r.realm, r.stage)}" data-first>Try again</button>`}
      </div></div>`, { realm: r.realm });
  if (r.won) {
    F.confetti(110);
    $$('[data-up]', app).forEach(el => F.count(el, 0, +el.dataset.up, 1100));
    later(650, () => { const from = $('.gains', app), to = $('.purse .pill', app); if (from && to) F.coins(...center(from), to, 12, () => F.count($('[data-purse]', app), me.coins - r.coins, me.coins)); });
    later(350, () => $$('.bigStars i.on', app).forEach((el, i) => later(i * 220, () => F.twinkles(...center(el), 30, 6))));
    later(900, () => chestSpot());
  }
  if (r.levelUp) later(500, () => { S.play('level'); const el = $('.levelUp', app); if (el) F.levelUp(...center(el)); });
}
function chestSpot() {
  const spot = $('#chestSpot'); if (!spot || !outcome) return;
  const tier = outcome.chests[0];
  if (!tier) { spot.innerHTML = ''; return; }
  spot.innerHTML = `<button class="chest wobble" data-act="openChest" data-first aria-label="Open the ${tier} treasure box">${A.chest('closed', tier)}<b>Tap to open!</b></button>`;
  const c = $('.chest', spot); c.focus({ preventScroll: true }); c.scrollIntoView({ block: 'nearest' });
}
function lootLine(l) {
  if (l.type === 'coins') return `${icon('coin')} ${l.n} coins`;
  if (l.type === 'gems') return `${icon('gem')} ${l.n} gems`;
  if (l.type === 'power') return `${icon(l.id)} ${C.POWERS.find(p => p.id === l.id).name}`;
  const c = cosmetics().find(x => x.id === l.id);
  return `${icon('star')} New: ${esc(c ? c.name : 'surprise')}`;
}
/* Shows one treasure box opening and gives what is inside. */
function openBox(tier, into) {
  const loot = C.chestLoot(me, tier, cosmetics());
  const had = me.coins;
  C.giveLoot(me, loot); me.stats.chests++; C.bump(me, 'chests', 1); save();
  S.play('chest');
  into.innerHTML = `<div class="chest open">${A.chest('open', tier)}</div><ul class="loot">${loot.map((l, i) => `<li style="--k:${i}">${lootLine(l)}</li>`).join('')}</ul>`;
  const at = center($('.chest', into));
  F.treasure(...at, tier);
  const purse = $('[data-purse]', app) || $('[data-coins]', app);
  if (purse && me.coins > had) {
    F.coins(...at, purse.parentElement, 14, () => F.count(purse, had, me.coins));
    if (seen[me.id]) seen[me.id].coins = me.coins;
  }
}
function openChest() {
  if (!outcome || !outcome.chests.length) return;
  const tier = outcome.chests.shift(), spot = $('#chestSpot');
  openBox(tier, spot);
  if (outcome.chests.length) spot.insertAdjacentHTML('beforeend', '<button class="btn" data-act="moreChest">One more box!</button>');
}

/* ---------- quests ---------- */
function quests() {
  const list = C.todayQuests(me), s = C.streakState(me);
  show('quests', `${topBar('Daily Quests')}
    <section class="panel streak"><h2>${icon('flame')} ${s.ready ? s.days - 1 : s.days} day streak</h2>
      <div class="days" aria-hidden="true">${[1, 2, 3, 4, 5, 6, 7].map(d => `<i class="${d <= ((s.days - (s.ready ? 1 : 0) - 1) % 7) + 1 && s.days - (s.ready ? 1 : 0) > 0 ? 'on' : ''}">${d === 7 ? A.chest('closed', 'gold') : d}</i>`).join('')}</div>
      ${s.ready ? `<button class="btn gold" data-act="streak">Get today's gift: ${s.coins} coins${s.gold ? ' + gold box' : ''}</button>` : '<p class="note">Gift collected. Come back tomorrow!</p>'}
      <div id="giftSpot"></div></section>
    <div class="list">${list.map(q => {
      const have = Math.min(q.goal, me.daily.prog[q.key] || 0), done = have >= q.goal, got = me.daily.claimed.includes(q.id);
      return `<section class="panel quest">${icon(q.icon, 'lg')}<div><b>${q.text}</b><div class="bar xp"><i style="width:${100 * have / q.goal}%"></i><span>${have} / ${q.goal}</span></div><small>${q.coins} coins + ${q.xp} XP</small></div>
        ${got ? '<em class="done">✓ Done</em>' : `<button class="btn ${done ? 'gold' : 'ghost'}" data-act="claim" data-arg="${q.id}" ${done ? '' : 'disabled'}>Claim</button>`}</section>`;
    }).join('')}</div>`);
}

/* ---------- shop ---------- */
let shopTab = 'powers';
function shop(tab) {
  shopTab = tab || shopTab;
  const card = (art, name, text, btn) => `<section class="panel item"><div class="art">${art}</div><b>${esc(name)}</b>${text ? `<small>${esc(text)}</small>` : ''}${btn}</section>`;
  const buy = (kind, id, price, cur) => `<button class="btn gold" data-act="buy" data-arg="${kind}|${id}" ${me[cur] < price ? 'disabled' : ''}>${icon(cur === 'gems' ? 'gem' : 'coin')} ${price}</button>`;
  const wear = (kind, id, on) => (on ? '<em class="done">✓ Using</em>' : `<button class="btn" data-act="wear" data-arg="${kind}|${id}">Use</button>`);
  let body;
  if (shopTab === 'powers') body = C.POWERS.map(w => card(icon(w.id, 'xl'), w.name + ' (you have ' + me.inv[w.id] + ')', w.text, buy('power', w.id, w.price, 'coins'))).join('');
  else if (shopTab === 'heroes') body = heroList().map((h, i) => card(h.svg({ size: 100 }), h.name, '', heroOwned(me, h, i) ? wear('hero', h.id, heroOf(me).id === h.id) : buy('hero', h.id, heroPrice(i), 'gems'))).join('')
    + `<h2 class="shopHead">Outfits for ${esc(heroOf(me).name)}</h2>`
    + [{ id: '', name: 'Classic', price: 0 }, ...skinList().filter(s => s.heroId === heroOf(me).id)].map(s => card(heroOf(me).svg({ size: 100, skin: s.id || undefined }), s.name, '', !s.id || owns(me, 'skin:' + s.id) ? wear('skin', s.id, (me.skin || '') === s.id) : buy('skin', s.id, s.price, 'coins'))).join('');
  else if (shopTab === 'themes') body = C.THEMES.map(t => card(`<span class="swatch" data-theme="${t.id}"></span>`, t.name, '', !t.price || owns(me, 'theme:' + t.id) ? wear('theme', t.id, me.theme === t.id) : buy('theme', t.id, t.price, 'coins'))).join('');
  else body = C.ACHIEVEMENTS.map(a => { const have = Math.min(a.goal, a.get(me)); return card(`<span class="medal ${have >= a.goal ? 'on' : ''}">${A.icon(have >= a.goal ? 'trophy' : 'lock')}</span>`, a.name, a.text, `<div class="bar xp"><i style="width:${100 * have / a.goal}%"></i><span>${have} / ${a.goal}</span></div>`); }).join('');
  const y = app.scrollTop, again = app.classList.contains('s-shop');
  show('shop', `${topBar('Rewards Shop')}<div class="tabs" role="tablist">${[['powers', 'Power-ups'], ['heroes', 'Heroes'], ['themes', 'Themes'], ['badges', 'Badges']].map(t => `<button role="tab" class="tab" data-act="shopTab" data-arg="${t[0]}" aria-selected="${t[0] === shopTab}">${t[1]}</button>`).join('')}</div><div class="grid shopGrid">${body}</div>`);
  if (again) app.scrollTop = y;
}
function buy(arg) {
  const [kind, id] = arg.split('|');
  let price, cur = 'coins';
  if (kind === 'power') price = (C.POWERS.find(w => w.id === id) || {}).price;
  else if (kind === 'theme') price = (C.THEMES.find(t => t.id === id) || {}).price;
  else if (kind === 'hero') { price = heroPrice(heroList().findIndex(h => h.id === id)); cur = 'gems'; }
  else price = (skinList().find(s => s.id === id) || {}).price;
  if (!(price > 0) || me[cur] < price || (kind !== 'power' && owns(me, kind + ':' + id))) return;
  me[cur] -= price;
  if (kind === 'power') me.inv[id]++;
  else { me.owned.push(kind + ':' + id); me[kind] = id; if (kind === 'hero') me.skin = ''; }
  S.play('coin'); save(); shop(); burst(innerWidth / 2, innerHeight / 2, '#ffc83d', 18);
}

/* ---------- leaderboard, settings, credits ---------- */
function leaders() {
  show('leaders', `${topBar('Top Heroes')}<p class="note">Heroes on this device</p><ol class="list ranks">${C.ranking(data.players).map((p, i) => `<li class="panel ${me && p.id === me.id ? 'mine' : ''}"><b class="pos">${i + 1}</b><span class="face">${heroSvg(p, { size: 64 })}</span><span class="nm"><b>${esc(p.name)}</b><small>Level ${C.levelInfo(p.xp).level} ${C.rankName(C.levelInfo(p.xp).level)}</small></span><span class="pill">${icon('star')}<b>${C.totalStars(p)}</b></span></li>`).join('')}</ol>`);
}
function settings() {
  const y = app.scrollTop, again = app.classList.contains('s-settings');
  const sw = (key, label, note, on) => `<button class="panel setRow" data-act="toggle" data-arg="${key}" role="switch" aria-checked="${on}"><span><b>${label}</b><small>${note}</small></span><i class="sw">${on ? 'ON' : 'OFF'}</i></button>`;
  const g = C.mathGrade(me);
  show('settings', `${topBar('Settings')}<div class="list">
    ${sw('sound', 'Sound effects', 'Hits, coins and fanfares', data.sound)}
    ${sw('music', 'Music', 'Background tune', data.music)}
    ${sw('timer', 'Question timer', 'Turn off for relaxed play', me.set.timer)}
    ${window.speechSynthesis ? sw('read', 'Read questions to me', 'Uses this device\'s voice', me.set.read) : ''}
    ${sw('calm', 'Less motion', 'No shaking or flying sparks', me.set.calm)}
    <section class="panel level"><b>Math level: grade ${g}</b><small>Age ${me.age === 12 ? '12+' : me.age}</small><div class="row"><button class="btn" data-act="easier" ${g <= 1 ? 'disabled' : ''}>Make it easier</button><button class="btn" data-act="harder" ${g >= 6 ? 'disabled' : ''}>Make it harder</button></div></section>
    <button class="btn" data-act="start">Switch player</button>
    <button class="btn ghost" data-act="tutorial">Practice fight</button>
    <button class="btn ghost" data-act="credits">Credits</button>
    <button class="btn red" data-act="askReset">Start over (reset this hero)</button>
    <button class="btn red" data-act="askDelete">Delete this player</button>
  </div>${backLink}`);
  if (again) app.scrollTop = y;
}
function toggle(key) {
  if (key === 'sound' || key === 'music') { data[key] = !data[key]; S.set({ [key]: data[key] }); }
  else me.set[key] = !me.set[key];
  S.play('tap'); save(); settings();
}
function level(step) {
  const g = C.clamp(C.mathGrade(me) + step, 1, 6);
  me.adj = g - C.ageGrade(me.age); save(); settings();
}
function credits() {
  modal(`<h2>Credits</h2><p>Game idea and structure adapted from <b>Math Quest: Realms of Knowledge</b>, Copyright (c) 2025 Monish.R, MIT License.</p><p><a href="THIRD_PARTY_NOTICES.txt">Read the license notice</a></p><p>Pictures, sounds and code here were made for this site.</p><div class="row"><button class="btn gold" data-act="close" data-first>OK</button></div>`);
}

/* ---------- what each button does ---------- */
function flyCoins() {
  const to = $('[data-coins]', app);
  if (to) F.coins(innerWidth / 2, innerHeight / 2, to.parentElement, 12);
}
const ACT = {
  title, home, quests, leaders, settings, credits, close: closeModal,
  start: () => players(), newPlayer: then => newPlayer(then),
  choose: id => { me = data.players.find(p => p.id === id); save(); home(); },
  age: (a, el) => { draft.age = +a; $$('.age', app).forEach(b => b.setAttribute('aria-pressed', String(b === el))); },
  hero: (id, el) => { draft.hero = id; $$('.heroPick', app).forEach(b => b.setAttribute('aria-pressed', String(b === el))); },
  tutorial: () => fight(1, 1, true), skipTut: () => { me.tutorial = true; save(); home(); },
  map: r => map(+r || 0), realm: r => map(+r), stage: k => stageIntro(k), stage2: k => { map(+k.split('-')[0]); stageIntro(k); },
  fight: k => { const [r, s] = k.split('-').map(Number); if (C.unlocked(me, r, s)) fight(r, s); },
  choice: i => choose(+i), key: k => typeKey(k), next: () => { if (battle && battle.locked) after(); }, say, power: usePower, pause,
  resume: () => { closeModal(); if (battle) { battle.paused = false; battle.last = performance.now(); } },
  openChest, moreChest: () => chestSpot(),
  claim: id => { const before = C.levelInfo(me.xp).level; if (C.claimQuest(me, id)) { const up = C.levelInfo(me.xp).level > before; S.play(up ? 'level' : 'coin'); save(); quests(); flyCoins(); if (up) F.levelUp(innerWidth / 2, innerHeight / 2); } },
  streak: () => { const s = C.claimStreak(me); if (!s) return; save(); S.play('coin'); quests(); flyCoins(); if (s.gold) openBox('gold', $('#giftSpot')); },
  shop: () => shop('powers'), shopTab: t => shop(t), buy,
  wear: arg => { const [kind, id] = arg.split('|'); if (!['hero', 'skin', 'theme'].includes(kind)) return; me[kind] = id; if (kind === 'hero') me.skin = ''; S.play('tap'); save(); shop(); },
  toggle, easier: () => level(-1), harder: () => level(1),
  askReset: () => ask('Start over?', 'Stars, coins and levels for ' + me.name + ' will be erased.', 'Erase', 'reset'),
  askDelete: () => ask('Delete player?', me.name + ' will be removed from this device.', 'Delete', 'remove'),
  reset: () => { const p = C.newPlayer(me.name, me.age, heroList()[0].id); p.id = me.id; data.players[data.players.indexOf(me)] = p; me = p; save(); home(); },
  remove: () => { data.players.splice(data.players.indexOf(me), 1); me = null; data.last = ''; C.save(store, data); players(); }
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act]; if (!fn) return;
  if (!['choice', 'key', 'age', 'hero', 'buy', 'power', 'toggle', 'fight'].includes(el.dataset.act)) S.play('tap');
  fn(el.dataset.arg, el);
});
document.addEventListener('submit', e => { e.preventDefault(); if (e.target.dataset.form === 'new') createPlayer(); });
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') { if (battle) { if (over.firstChild) ACT.resume(); else if (battle.hp > 0 && battle.hearts > 0) pause(); } else closeModal(); return; }
  const b = battle;
  if (!b || over.firstChild || b.locked || b.paused) return; // Enter on a focused button clicks it by itself
  if (b.q.type === 'choice') { if (/^[1-4]$/.test(e.key)) choose(+e.key - 1); return; }
  if (/^[0-9./:]$/.test(e.key)) typeKey(e.key);
  else if (e.key === '-') typeKey('−');
  else if (e.key === 'Backspace') { e.preventDefault(); typeKey('back'); }
  else if (e.key === 'Enter') { e.preventDefault(); typeKey('ok'); }
});

window.MQ = Object.assign(window.MQ || {}, {
  data, show, topBar, later, pose, burst, floatText, center, calm, icon, esc, heroSvg, questionHtml, players: () => data.players, save: () => C.save(store, data),
  me: () => me, live, monsterFor, nice, act: ACT, fight, openBox
});
title();
})();
