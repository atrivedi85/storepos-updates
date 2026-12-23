/* Math Quest, two players on one device. Each side gets questions for its own math level,
   so a small child can fairly play an older one. First to empty the other's HP bar wins. */
(function () {
'use strict';
const C = window.MQCore, Q = window.MQQuestions, A = window.MQArt, S = window.MQSound, M = window.MQ;
const app = document.querySelector('#app'), esc = M.esc;
const HP = 100;
let pickIds = ['', ''], flip = false, game = null;

function duelSetup(added) {
  const list = M.players(), me = M.me();
  const has = id => list.some(p => p.id === id);
  if (added && has(added)) pickIds[pickIds[0] && has(pickIds[0]) ? 1 : 0] = added;
  if (!has(pickIds[0])) pickIds[0] = me ? me.id : '';
  if (!has(pickIds[1]) || pickIds[1] === pickIds[0]) pickIds[1] = (list.find(p => p.id !== pickIds[0]) || {}).id || '';
  const column = i => `<section class="panel duelPick"><h2>Player ${i + 1}</h2>${list.map(p => `<button class="pickRow" data-duel="pick" data-arg="${i}|${p.id}" aria-pressed="${pickIds[i] === p.id}" ${pickIds[1 - i] === p.id ? 'disabled' : ''}><span class="face">${M.heroSvg(p, { size: 44 })}</span><b>${esc(p.name)}</b><small>grade ${C.mathGrade(p)}</small></button>`).join('')}</section>`;
  const y = app.scrollTop, again = app.classList.contains('s-duelSetup');
  M.show('duelSetup', `${M.topBar('2 Players')}<p class="note">Each player gets questions for their own level. A fair fight for everyone!</p>
    <div class="duelCols">${column(0)}${column(1)}</div>
    <button class="btn" data-act="newPlayer" data-arg="duel">+ Add a player</button>
    <button class="btn ghost flipBtn" data-duel="flip" role="switch" aria-checked="${flip}">Sitting face to face: ${flip ? 'ON' : 'OFF'}</button>
    <button class="btn big gold" data-duel="go" ${pickIds[0] && pickIds[1] ? '' : 'disabled'}>Start the duel</button>`);
  if (again) app.scrollTop = y;
}
function start() {
  const ps = pickIds.map(id => M.players().find(p => p.id === id));
  if (!ps[0] || !ps[1]) return;
  M.show('duel', `<div class="split ${flip ? 'flip' : ''}">${ps.map((p, i) => `
    <section class="half h${i}" aria-label="${esc(p.name)}">
      <header><span class="face is-idle" id="face${i}">${M.heroSvg(p, { size: 72 })}</span><div class="grow"><b>${esc(p.name)}</b><div class="bar hp"><s id="dlag${i}"></s><i id="dhp${i}"></i><span id="dhpt${i}">${HP} HP</span></div></div></header>
      <div class="panel qbox" id="dq${i}"></div><div class="choices" id="da${i}"></div>
    </section>`).join('')}
    <button class="round quit" data-duel="quit" aria-label="Leave the duel">${A.icon('back')}</button></div>`, { realm: 2, tune: 'battle' });
  game = { sides: ps.map(p => ({ p, grade: C.mathGrade(p), hp: HP, combo: 0, locked: false, q: null, ready: 0 })), over: false };
  question(0); question(1);
}
function question(i) {
  const s = game.sides[i], skills = Q.skillsFor(s.grade), last = s.q && s.q.text;
  let q, tries = 0;
  do { q = Q.make(s.grade, 1, { weak: C.weights(s.p, skills), type: 'choice' }); } while (q.text === last && ++tries < 8);
  document.querySelector('#da' + i).classList.toggle('wordy', q.options.some(o => o.length > 6));
  s.q = q; s.locked = false; s.ready = performance.now() + 250;
  document.querySelector('#dq' + i).innerHTML = M.questionHtml(q);
  document.querySelector('#da' + i).innerHTML = q.options.map((o, k) => `<button class="btn choice c${k}" data-duel="answer" data-arg="${i}|${k}">${esc(M.nice(o))}<span class="mark" aria-hidden="true"></span></button>`).join('');
}
function answer(i, k) {
  const g = game; if (!g || g.over || !app.classList.contains('s-duel')) return;
  const s = g.sides[i], o = g.sides[1 - i];
  if (s.locked || performance.now() < s.ready) return;
  s.locked = true;
  const ok = k === s.q.correct;
  C.record(s.p, s.q.skill, ok);
  document.querySelectorAll('#da' + i + ' .choice').forEach((el, n) => {
    el.disabled = true;
    if (n === s.q.correct) { el.classList.add('yes'); el.querySelector('.mark').innerHTML = A.icon('check'); }
    else if (n === k) { el.classList.add('no'); el.querySelector('.mark').innerHTML = A.icon('cross'); }
  });
  const mine = document.querySelector('#face' + i), theirs = document.querySelector('#face' + (1 - i));
  if (ok) {
    s.combo++;
    const dmg = Math.min(20, 12 + 2 * (s.combo - 1));
    o.hp = Math.max(0, o.hp - dmg);
    S.play('right'); M.pose(mine, 'attack', 450); M.pose(theirs, o.hp ? 'hit' : 'defeat', o.hp ? 450 : 0);
    M.floatText(theirs, '-' + dmg, 'dmg'); window.MQFx.hit(...M.center(theirs), i ? -1 : 1);
    ['#dhp', '#dlag'].forEach(id => { document.querySelector(id + (1 - i)).style.transform = 'translateX(' + (100 * o.hp / HP - 100) + '%)'; });
    document.querySelector('#dhpt' + (1 - i)).textContent = o.hp + ' HP';
    if (!o.hp) { g.over = true; return M.later(1100, () => done(i)); }
    M.later(700, () => question(i));
  } else {
    s.combo = 0; S.play('wrong'); M.pose(mine, 'hit', 450);
    document.querySelector('#dq' + i).insertAdjacentHTML('beforeend', `<p class="how">${esc(M.nice(s.q.how || ''))}</p>`);
    M.later(2500, () => { if (!g.over) question(i); });
  }
}
function done(w) {
  const win = game.sides[w], lose = game.sides[1 - w];
  win.p.stats.duelWins++; win.p.coins += 20; win.p.xp += 30; lose.p.coins += 8; lose.p.xp += 10; M.save();
  S.play('win');
  M.show('result', `<div class="panel res won"><h1>${esc(win.p.name)} wins!</h1><div class="face big is-idle">${M.heroSvg(win.p, { size: 170 })}</div>
    <p>Great duel, ${esc(lose.p.name)}!</p><p class="gains">${esc(win.p.name)}: +20 coins &nbsp; ${esc(lose.p.name)}: +8 coins</p>
    <div class="row"><button class="btn ghost" data-act="home">Menu</button><button class="btn gold" data-duel="go" data-first>Rematch</button></div></div>`, { realm: 2 });
  window.MQFx.confetti(120); M.burst(innerWidth / 2, innerHeight / 3, null, 30);
}
document.addEventListener('click', e => {
  const el = e.target.closest('[data-duel]'); if (!el || el.disabled) return;
  const [a, b] = (el.dataset.arg || '').split('|'), what = el.dataset.duel;
  if (what === 'pick') { pickIds[+a] = b; S.play('tap'); duelSetup(); }
  else if (what === 'flip') { flip = !flip; S.play('tap'); duelSetup(); }
  else if (what === 'go') start();
  else if (what === 'answer') answer(+a, +b);
  else if (what === 'quit') duelSetup();
});
/* Keyboard: player 1 uses 1 2 3 4, player 2 uses 7 8 9 0. */
document.addEventListener('keydown', e => {
  if (!app.classList.contains('s-duel') || e.ctrlKey || e.metaKey) return;
  const one = '1234'.indexOf(e.key), two = '7890'.indexOf(e.key);
  if (one >= 0) answer(0, one); else if (two >= 0) answer(1, two);
});
M.duelSetup = duelSetup;
/* the menu tile uses the same button system as the rest of the game */
document.addEventListener('click', e => { const el = e.target.closest('[data-act="duelSetup"]'); if (el) { if (M.players().length < 1) return; duelSetup(); } });
})();
