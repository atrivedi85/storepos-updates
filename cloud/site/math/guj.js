/* Kid Quest, Gujarati world: the screens around the games (steps, cards, stars, rewards), the voice, and the
   Gujarati monster battle. Each game is its own file and joins in with MQGuj.game({...}). No server calls. */
(function () {
'use strict';
const D = window.MQGujData, M = window.MQ, C = window.MQCore, F = window.MQFx, S = window.MQSound, A = window.MQArt;
const esc = M.esc, icon = M.icon;
const games = [];
let cleanups = [], world = 'letters', now = null;
const leave = () => { const c = cleanups; cleanups = []; c.forEach(f => { try { f(); } catch (e) { /* already gone */ } }); hush(); };

/* ---------- voice: our own recorded clips first (guj-voice.js lists them), then the device's voice ---------- */
const clips = window.MQGujVoice || {};
const clipKey = t => Array.from(t, c => c.codePointAt(0).toString(16)).join('-');
const clipped = text => String(text).split('. ').filter(x => clips[clipKey(x)]);
const hasClips = text => clipped(text).length === String(text).split('. ').length;
let player = null, turn = 0;
const SILENCE = 'data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YaAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA';
if (Object.keys(clips).length) {
  player = new Audio(); player.preload = 'auto';
  const wake = () => {
    if (!player.paused) return;
    player.onended = player.onerror = null; player.src = SILENCE;
    player.play().then(() => ['click', 'keydown'].forEach(e => removeEventListener(e, wake, true))).catch(() => {});
  };
  ['click', 'keydown'].forEach(e => addEventListener(e, wake, true));
}
const hush = () => { turn++; if (player && player.src !== SILENCE) player.pause(); if (window.speechSynthesis) speechSynthesis.cancel(); };
/* one clip after the other; a clip that is missing or broken is read by the device's voice instead */
function playClips(parts) {
  const mineNow = ++turn; let i = 0;
  const go = () => {
    if (mineNow !== turn || i >= parts.length) return;
    let done = false;
    const once = f => () => { if (!done && mineNow === turn) { done = true; f(); } };
    const failed = once(() => { if (!speakDevice(parts.slice(i).join('. '))) { cantHear(); i++; go(); } });
    player.onended = once(() => { i++; setTimeout(go, 160); }); player.onerror = failed;
    player.src = 'voice/' + clipKey(parts[i]) + '.mp3';
    player.play().catch(e => { if (!e || !/^(Abort|NotAllowed)Error$/.test(e.name)) failed(); });   // those two only mean: a newer sound took over, or no tap yet
  };
  go();
}
/* "Tap what you hear" with nothing to hear: show the sound in English letters instead */
const cantHear = () => { const e = document.querySelector('[data-hear]'); if (e) e.textContent = 'Find: ' + e.dataset.hear; };
/* a Gujarati voice if the device has one, else a Hindi voice reading the same sounds ---------- */
let voices = [];
const loadVoices = () => { try { voices = speechSynthesis.getVoices() || []; } catch (e) { voices = []; } };
if (window.speechSynthesis) { loadVoices(); if (speechSynthesis.addEventListener) speechSynthesis.addEventListener('voiceschanged', loadVoices); }
const byLang = l => voices.find(v => String(v.lang).toLowerCase().replace('_', '-').startsWith(l));
/* the two alphabets sit in the same order, so each Gujarati letter has its Hindi twin a fixed distance away */
const toHindi = s => s.replace(/જ્ઞ/g, 'ગ્ન').replace(/ઋ/g, 'રુ').replace(/ફ/g, 'ફ઼').replace(/ૅ/g, 'ૈ').replace(/[\u0A81-\u0AEF]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x180));
/* can this be heard here? (with nothing given: can anything be heard?) */
const canSpeak = x => !M.data.muted && !!((player && (x === undefined || hasClips(spoken(x)))) || byLang('gu') || byLang('hi'));
function sayText(text) {
  if (!canSpeak()) return false;
  hush();
  /* all of it from clips; or, on a device with no voice of its own, whichever part we have */
  const have = player ? clipped(text) : [];
  if (have.length && (hasClips(text) || !(byLang('gu') || byLang('hi')))) { playClips(have); return true; }
  return speakDevice(text);
}
function speakDevice(text) {
  if (!byLang('gu') && !byLang('hi')) return false;
  const gu = byLang('gu'), v = gu || byLang('hi');
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(gu ? text : toHindi(text));
    u.voice = v; u.lang = v.lang; u.rate = 0.75; speechSynthesis.speak(u);
  } catch (e) { return false; }
  return true;
}
const spoken = x => (typeof x === 'string' ? x : x.kind === 'number' ? x.word : x.g);
const say = x => sayText(spoken(x));

/* ---------- pictures ---------- */
function picture(p, size) {
  size = size || 64;
  if (!p) return '';
  if (p.startsWith('art:')) { const f = window.MQGujArt && window.MQGujArt.pics[p.slice(4)]; return f ? `<span class="gpic" style="width:${size}px;height:${size}px" aria-hidden="true">${f()}</span>` : ''; }
  return `<span class="gpic emo" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.8)}px" aria-hidden="true">${p}</span>`;
}
const dots = (n, size) => `<span class="gdots" style="width:${size}px" aria-hidden="true">${n ? '<i></i>'.repeat(n) : '<em>0</em>'}</span>`;
function pic(item, size) {
  size = size || 64;
  if (item.kind === 'letter') return picture(item.word.p, size);
  if (item.kind === 'number') return dots(item.n, size);
  if (item.kind === 'color') return `<span class="gswatch" style="width:${size}px;height:${size}px;background:${item.hex}" aria-hidden="true"></span>`;
  return picture(item.p, size);
}
const meaning = x => (x.kind === 'letter' ? x.t : x.e);

/* ---------- progress, kept with the player on this device ---------- */
const mine = () => M.me().guj;
const starsOf = (step, game) => (mine().stars[step.id + '|' + game] || 0);
const gamesFor = step => games.filter(g => g.kinds.includes(step.items[0].kind));
const stepStars = step => gamesFor(step).reduce((n, g) => n + starsOf(step, g.id), 0);
function mark(item, ok) {
  const h = mine().heat; if (!item || !item.id) return;
  h[item.id] = C.clamp((h[item.id] || 0) + (ok ? -1 : 2), 0, 4); if (!h[item.id]) delete h[item.id];
}
/* mixed order, with the ones this child missed first */
const mixed = items => D.shuffle(items).sort((a, b) => (mine().heat[b.id] || 0) - (mine().heat[a.id] || 0));

/* ---------- screens ---------- */
function hub(w) {
  leave(); world = w || world; now = null;
  const W = D.WORLDS.find(x => x.id === world);
  M.show('guj', `${M.topBar('ગુજરાતી Gujarati')}
    <div class="tabs" role="tablist">${D.WORLDS.map(x => `<button role="tab" class="tab" data-act="guj" data-arg="${x.id}" aria-selected="${x.id === world}">${x.name}</button>`).join('')}</div>
    <div class="gsteps">${W.steps.map(s => { const max = gamesFor(s).length * 3, got = stepStars(s); return `<button class="panel gstep ${got >= max ? 'full' : ''}" data-act="gujStep" data-arg="${s.id}">
      <span class="gface">${s.items.slice(0, 3).map(i => (i.kind === 'letter' || i.kind === 'number' ? `<b class="gu">${i.g}</b>` : pic(i, 38))).join('')}</span>
      <span class="gname"><b>${esc(s.name)}</b><small>${icon('star')} ${got} / ${max}</small></span></button>`; }).join('')}</div>`);
}
const card = (i, n) => `<button class="panel gcard" data-act="gujSay" data-arg="${n}">
  ${i.kind === 'letter' ? `<b class="gu big">${i.g}</b><small>${esc(i.t)}</small>${pic(i, 54)}<b class="gu word">${i.word.g}</b><small>${esc(i.word.t)} · ${esc(i.word.e)}</small>`
    : i.kind === 'number' ? `<b class="gu big">${i.g}</b>${pic(i, 62)}<b class="gu word">${i.word}</b><small>${i.t} · ${i.e}</small>`
    : `${pic(i, 62)}<b class="gu word">${i.g}</b><small>${esc(i.t)}</small><small class="mean">${esc(i.e)}</small>`}</button>`;
function openStep(id) {
  leave(); const step = D.STEPS.find(s => s.id === id); if (!step) return hub();
  now = step; world = step.world;
  M.show('gujstep', `${M.topBar(step.name, 'guj')}
    <h2 class="ghead">Play</h2>
    <div class="ggames">${gamesFor(step).map(g => { const k = starsOf(step, g.id); return `<button class="tile ggame" data-act="gujPlay" data-arg="${g.id}"><span class="gic" aria-hidden="true">${g.icon}</span><b>${esc(g.name)}</b><span class="gst" aria-label="${k} of 3 stars">${[1, 2, 3].map(n => `<i>${A.icon(n <= k ? 'star' : 'star-empty')}</i>`).join('')}</span></button>`; }).join('')}</div>
    ${step.items[0].kind === 'letter' && step.items.some(i => /^[A-Z]/.test(i.t)) ? '<p class="note">Big letter in the sound (Ta, Da, Na)? Curl your tongue back.</p>' : ''}<h2 class="ghead">Learn${canSpeak() ? ': tap a card to hear it' : ''}</h2>
    <div class="gcards">${step.items.map(card).join('')}</div>`);
}
function sayCard(n, el) {
  const i = now && now.items[+n]; if (!i) return;
  sayText(i.kind === 'letter' ? i.g + '. ' + i.word.g : spoken(i));
  el.classList.remove('pop1'); void el.offsetWidth; el.classList.add('pop1');
}
function play(id) {
  const g = games.find(x => x.id === id), step = now; if (!g || !step) return;
  leave();
  if (g.run) return g.run(step);
  M.show('gujgame', `${M.topBar(g.name, 'gujBack')}<div class="groot g-${g.id}"></div>`, { realm: g.realm || 1, tune: 'battle' });
  const root = document.querySelector('#app .groot');
  let over = false, wrongs = 0; const missed = new Set();
  cleanups.push(() => { over = true; });
  const at = el => (el && el.getBoundingClientRect ? M.center(el) : [innerWidth / 2, innerHeight / 2]);
  g.start({
    root, step, items: mixed(step.items), D, pic, esc, say, sayText, canSpeak, spoken, meaning,
    calm: () => !!M.calm(), sfx: S.play, hero: size => M.heroSvg(M.me(), { size: size || 90 }), live: M.live,
    onLeave: f => cleanups.push(f),
    later: (ms, f) => { const t = setTimeout(() => { if (!over) f(); }, ms); cleanups.push(() => clearTimeout(t)); return t; },
    right(item, el) { if (over) return; if (item && !missed.has(item.id)) mark(item, true); S.play('right'); F.burst(...at(el), '#ffd65c', 14); C.bump(M.me(), 'right', 1); M.live('Right!'); },
    wrong(item, el) { if (over) return; wrongs++; if (item) { missed.add(item.id); mark(item, false); } S.play('wrong'); if (el && el.classList) { el.classList.remove('gshake'); void el.offsetWidth; el.classList.add('gshake'); } M.live('Not quite. Try again.'); },
    done(stars) { if (over) return; leave(); finish(g, step, stars || (wrongs <= 1 ? 3 : wrongs <= 4 ? 2 : 1)); }
  });
}
function finish(g, step, stars) {
  const me = M.me(), key = step.id + '|' + g.id, had = mine().stars[key] || 0, before = C.levelInfo(me.xp).level;
  mine().stars[key] = Math.max(had, stars);
  const fresh = Math.max(0, stars - had), coins = 6 + 6 * fresh, xp = 10 + 10 * stars;
  me.coins += coins; me.xp += xp; C.bump(me, 'wins', 1); M.save();
  const list = gamesFor(step), next = list.find(x => x.id !== g.id && !starsOf(step, x.id)) || list[(list.indexOf(g) + 1) % list.length], level = C.levelInfo(me.xp).level;
  now = step;
  M.show('result', `<div class="panel res won"><h1>${stars === 3 ? 'શાબાશ! Well done!' : 'Good work!'}</h1>
      <div class="face big is-idle">${M.heroSvg(me, { size: 140 })}</div>
      <div class="bigStars" aria-label="${stars} of 3 stars">${[1, 2, 3].map(k => `<i class="${k <= stars ? 'on' : ''}" style="--k:${k}">${A.icon(k <= stars ? 'star' : 'star-empty')}</i>`).join('')}</div>
      <p class="gains"><span>${icon('coin')} +<b>${coins}</b></span> <span>XP +<b>${xp}</b></span></p>
      ${level > before ? `<p class="levelUp">LEVEL UP! Level ${level} ${C.rankName(level)}</p>` : ''}
      <div id="chestSpot">${stars === 3 && had < 3 ? `<button class="chest wobble" data-act="gujChest" aria-label="Open the treasure box">${A.chest('closed', 'wood')}<b>Tap to open!</b></button>` : ''}</div>
      <div class="row"><button class="btn ghost" data-act="gujBack">Back</button><button class="btn" data-act="gujPlay" data-arg="${g.id}">Again</button><button class="btn gold" data-act="gujPlay" data-arg="${next.id}">Next: ${esc(next.name)}</button></div></div>`, { realm: 1 });
  S.play(level > before ? 'level' : 'win'); F.confetti(stars * 35);
}

/* ---------- Gujarati monster battle (uses the normal battle screen) ---------- */
function question(item, step) {
  const wrong = D.others(item, 3), all = D.shuffle([item, ...wrong]), correct = all.indexOf(item);
  const q = (text, html, show, extra) => Object.assign({ type: 'choice', skill: '', text, html, correct, options: all.map(meaning), optHtml: all.map(show), item, how: '' }, extra);
  const gu = x => `<span class="gu">${x.g}</span>`, en = x => esc(meaning(x)), im = x => pic(x, 62) + (x.topic === 'talk' ? `<small class="gsub">${esc(x.e)}</small>` : '');
  const line = i => (i.kind === 'letter' ? `${i.g} sounds like "${i.t}", as in ${i.word.g} (${i.word.t}): ${i.word.e}.` : i.kind === 'number' ? `${i.g} is ${i.n}: ${i.word} (${i.t}).` : `${i.g} (${i.t}) means ${i.e}${/[?!]$/.test(i.e) ? '' : '.'}`);
  const ask = (t, big) => `<p class="qtext mid">${t}</p>${big || ''}`;
  const kinds = [];
  if (canSpeak(item)) kinds.push(() => q('Tap what you hear', `<p class="qtext mid" data-hear="${esc(item.t)}">Tap what you hear</p>`, item.kind === 'letter' || item.kind === 'number' ? gu : im, { auto: true }));
  if (item.kind === 'letter') {
    kinds.push(() => q('What sound does ' + item.g + ' make?', ask('What sound does it make?', `<b class="gu huge">${item.g}</b>`), en));
    kinds.push(() => q('Which letter goes with ' + item.word.e + '?', ask(`Which letter is in <span class="gu">${D.pieces(item.word.g).map(() => '•').join(' ')}</span> (${esc(item.word.t)})?`, pic(item, 70)), gu));
    if (all.every(x => x.word.p)) kinds.push(() => q('Which picture goes with ' + item.g + '?', ask('Which picture goes with', `<b class="gu huge">${item.g}</b>`), im));
  } else if (item.kind === 'number') {
    kinds.push(() => q('What number is ' + item.g + '?', ask('What number is this?', `<b class="gu huge">${item.g}</b>`), en));
    kinds.push(() => q('How many dots?', ask('How many?', pic(item, 96)), gu));
    if (item.n > 0) kinds.push(() => { const a = Math.floor(Math.random() * (item.n + 1)), b = item.n - a; return q('Add them up', ask('Add them up', `<b class="gu huge">${D.NUMBERS[a].g} + ${D.NUMBERS[b].g}</b>`), gu); });
  } else {
    kinds.push(() => q('What is this?', ask('What is this in Gujarati?', im(item)), gu));
    kinds.push(() => q('What does ' + item.g + ' mean?', ask('What does it mean?', `<b class="gu huge w">${item.g}</b>`), en));
    kinds.push(() => q('Find ' + item.g, ask('Find the picture', `<b class="gu huge w">${item.g}</b>`), im));
  }
  const out = kinds[Math.floor(Math.random() * kinds.length)]();
  out.how = line(item); out.options = all.map(x => (x.kind === 'letter' ? x.g + ' (' + x.t + ')' : x.g + ' (' + x.e + ')'));
  return out;
}
games.push({ id: 'battle', name: 'Monster Battle', icon: '⚔️', kinds: ['letter', 'number', 'word', 'color'], run(step) {
  const n = D.STEPS.indexOf(step), queue = [];
  M.fight(1 + (n % 3), 1 + (n % 7), false, {
    make() { if (!queue.length) queue.push(...mixed(step.items)); return question(queue.shift(), step); },
    say: q => say(q.item), mark, canSpeak, back: 'gujBack',
    won: stars => finish(games.find(g => g.id === 'battle'), step, stars),
    lost: () => { M.show('result', `<div class="panel res lost"><h1>Good try!</h1><div class="face big is-hit">${M.heroSvg(M.me(), { size: 150 })}</div><p>Look at the cards once more, then come back.</p><div class="row"><button class="btn ghost" data-act="gujBack">See the cards</button><button class="btn gold" data-act="gujPlay" data-arg="battle">Try again</button></div></div>`, { realm: 1 }); }
  });
} });

const back = () => (now ? openStep(now.id) : hub());
Object.assign(M.act, { guj: w => hub(D.WORLDS.some(x => x.id === w) ? w : ''), gujStep: openStep, gujPlay: play, gujSay: sayCard, gujBack: back,
  gujChest: () => { const s = document.querySelector('#chestSpot'); if (s && s.querySelector('[data-act=gujChest]')) M.openBox('wood', s); } });
window.MQGuj = { game: g => games.splice(games.length - 1, 0, g), games, say, hush, canSpeak, pic, picture, toHindi, question, hub, openStep };
})();
