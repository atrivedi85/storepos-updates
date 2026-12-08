// Number Hop Math: action games (Dec 2026). Our own characters and names.
//   NHGames.adventure(host, opts)  Pip's Adventure: run, jump, stomp snails, collect coins, bump the block with the right answer
//   NHGames.blocks(host, opts)     Block Stack: falling blocks; clear lines; a bonus math question every 2 lines
//   NHGames.wheel(host, opts)      Spin the Wheel: the server picks the prize, the wheel shows it
//   NHGames.pinball(host, opts)    LED Pinball
//   NHGames.tanks(host, opts)      Tank Squad: 1 or 2 players protect the castle from robot tanks
// opts: { question() -> {t, a}, onEnd(result), sound: {beep, yay, oops}, world (0-4), hat, pet, spin() (wheel) }
// Each returns stop() to end the game (timers, keys, animation).
(function () {
  'use strict';
  const r = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const choicesFor = a => { const s = new Set([a]); let tries = 0; while (s.size < 3 && tries++ < 50) { const w = a + r(-5, 5) * (a > 30 ? 2 : 1); if (w >= 0 && w !== a) s.add(w); } while (s.size < 3) s.add(a + s.size * 3); return [...s].sort(() => Math.random() - 0.5); };
  const SKIES = [['#7ec8ff', '#d7f0ff', '#78c95b', '#4a9a3a'], ['#9fd5b0', '#e2f3e6', '#3f8f45', '#245c2a'], ['#5cc6ff', '#c8f0ff', '#f2cf73', '#c99a35'], ['#b8cde6', '#eef4fb', '#e9f1fb', '#9fb3cc'], ['#141238', '#3b2f7a', '#6a58c4', '#3d2f86']];

  // on-screen buttons for tablets (pointer events) + keyboard
  function controls(host, defs, keys) {
    const bar = document.createElement('div'); bar.className = 'nhpad';
    bar.innerHTML = defs.map(d => `<button type="button" data-k="${d.k}" aria-label="${d.label}" class="${d.cls || ''}">${d.icon}</button>`).join('');
    host.appendChild(bar);
    const down = e => { const b = e.target.closest('button[data-k]'); if (!b) return; e.preventDefault(); keys[b.dataset.k] = true; keys['tap_' + b.dataset.k] = true; b.classList.add('on'); try { b.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } };
    const up = e => { const b = e.target.closest('button[data-k]'); if (!b) return; keys[b.dataset.k] = false; b.classList.remove('on'); };
    bar.addEventListener('pointerdown', down); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up); bar.addEventListener('lostpointercapture', up);
    bar.addEventListener('contextmenu', e => e.preventDefault());
    return bar;
  }
  function keyboard(map, keys) {
    const kd = e => { const k = map[e.key]; if (!k) return; e.preventDefault(); if (!keys[k]) keys['tap_' + k] = true; keys[k] = true; };
    const ku = e => { const k = map[e.key]; if (k) keys[k] = false; };
    addEventListener('keydown', kd); addEventListener('keyup', ku);
    return () => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); };
  }
  function canvasIn(host, aspect) {
    const wrap = document.createElement('div'); wrap.className = 'nhstage'; const c = document.createElement('canvas'); wrap.appendChild(c); host.appendChild(wrap);
    const ctx = c.getContext('2d'); let W = 0, H = 0, S = 1;
    const fit = () => { const w = wrap.clientWidth, h = Math.min(wrap.clientHeight || w / aspect, w / aspect * 1.25); const dpr = Math.min(2, devicePixelRatio || 1); c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = w + 'px'; c.style.height = h + 'px'; W = w; H = h; S = dpr; };
    fit(); const ro = new ResizeObserver(fit); ro.observe(wrap);
    return { c, ctx, wrap, get W() { return W; }, get H() { return H; }, get S() { return S; }, stop: () => ro.disconnect() };
  }
  const rr = (ctx, x, y, w, h, rad) => { ctx.beginPath(); ctx.moveTo(x + rad, y); ctx.arcTo(x + w, y, x + w, y + h, rad); ctx.arcTo(x + w, y + h, x, y + h, rad); ctx.arcTo(x, y + h, x, y, rad); ctx.arcTo(x, y, x + w, y, rad); ctx.closePath(); };

  /* ================= Pip's Adventure ================= */
  function adventure(host, o) {
    const T = 30, VH = 450, GROUND = 390, LEN = 150;   // tile size, view height in world px, ground top, level length in tiles
    const cv = canvasIn(host, 16 / 9), ctx = cv.ctx, keys = {};
    const offKeys = keyboard({ ArrowLeft: 'L', a: 'L', A: 'L', ArrowRight: 'R', d: 'R', D: 'R', ArrowUp: 'J', w: 'J', W: 'J', ' ': 'J' }, keys);
    controls(host, [{ k: 'L', icon: '◀', label: 'Left' }, { k: 'R', icon: '▶', label: 'Right' }, { k: 'J', icon: '⤒', label: 'Jump', cls: 'jump' }], keys);
    // ---- build the level ----
    const solids = [], coins = [], snails = [], gates = [], gaps = [];
    let x = 0; const groundSegs = [];
    while (x < LEN) {
      const len = x === 0 ? 14 : r(6, 12); groundSegs.push([x, Math.min(LEN, x + len)]); x += len;
      if (x < LEN - 12) { const g = x < LEN / 2 ? 2 : r(2, 3); gaps.push([x, x + g]); x += g; }   // small gaps first, wider later
    }
    groundSegs.forEach(([a, b]) => solids.push({ x: a * T, y: GROUND, w: (b - a) * T, h: VH - GROUND + 200, kind: 'ground' }));
    // math gates: three answer blocks over solid ground
    for (let t = 24; t < LEN - 14; t += 30) {
      const seg = groundSegs.find(([a, b]) => t >= a + 1 && t + 6 <= b) || groundSegs.find(([a, b]) => b - a >= 8 && a > t - 6);
      if (!seg) continue; const at = Math.max(seg[0] + 1, Math.min(t, seg[1] - 7));
      const q = o.question(), ch = choicesFor(q.a), blocks = ch.map((v, i) => { const b = { x: (at + i * 2) * T, y: GROUND - 4 * T, w: T * 1.4, h: T * 1.4, kind: 'qblock', v, gate: null, state: 0 }; solids.push(b); return b; });
      const g = { q, blocks, x: at * T, done: false }; blocks.forEach(b => { b.gate = g; }); gates.push(g);
    }
    for (let t = 16; t < LEN - 10; t += r(7, 12)) {   // floating planks with coins (never above the answer blocks)
      if (gates.some(g => t * T < g.x + 7 * T && (t + 6) * T > g.x - T)) continue;
      const y = pick([GROUND - 3 * T, GROUND - 4 * T + 6]), w = r(3, 5);   // Pip jumps about 130 px, so planks sit 90-114 px up
      solids.push({ x: t * T, y, w: w * T, h: 18, kind: 'plank' });
      for (let i = 0; i < w; i++) coins.push({ x: (t + i) * T + T / 2, y: y - 22, got: false });
    }
    groundSegs.forEach(([a, b], i) => {
      for (let t = a + 2; t < b - 1; t += 3) if (Math.random() < 0.55) coins.push({ x: t * T + T / 2, y: GROUND - 26, got: false });
      if (i > 0 && b - a >= 7) snails.push({ x: (a + 3) * T, y: GROUND - 24, w: 30, h: 24, min: (a + 1) * T, max: (b - 1) * T - 30, vx: -45, dead: 0 });
    });
    const flagX = (LEN - 4) * T;
    // ---- Pip ----
    const P = { x: 60, y: GROUND - 40, w: 30, h: 36, vx: 0, vy: 0, on: false, face: 1, hurt: 0, coyote: 0, jbuf: 0, safeX: 60 };
    let hearts = 5, got = 0, right = 0, wrong = 0, cam = 0, done = false, win = false, msg = '', msgT = 0, raf = 0, last = performance.now();
    const parts = [];
    const say = (m, t = 1.6) => { msg = m; msgT = t; };
    const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    function hurt(why) {
      if (P.hurt > 0 || done) return; hearts--; P.hurt = 1.6; o.sound.oops(); say(why);
      if (hearts <= 0) end(false);
    }
    function end(w) { if (done) return; done = true; win = w; if (w) o.sound.yay(); setTimeout(() => o.onEnd({ win: w, coins: got, right, wrong, score: got + right * 5 }), 1400); }
    function step(dt) {
      if (done) return;
      const acc = P.on ? 2200 : 1400, max = 250;
      if (keys.L && !keys.R) { P.vx = Math.max(-max, P.vx - acc * dt); P.face = -1; } else if (keys.R && !keys.L) { P.vx = Math.min(max, P.vx + acc * dt); P.face = 1; } else { const f = (P.on ? 1800 : 500) * dt; P.vx = Math.abs(P.vx) < f ? 0 : P.vx - Math.sign(P.vx) * f; }
      if (keys.tap_J) { P.jbuf = 0.15; keys.tap_J = false; } else P.jbuf -= dt;
      P.coyote = P.on ? 0.1 : P.coyote - dt;
      if (P.jbuf > 0 && P.coyote > 0) { P.vy = -690; P.on = false; P.coyote = 0; P.jbuf = 0; o.sound.beep(520, 0.06); }
      if (!keys.J && P.vy < -260) P.vy = -260;   // short hop when the jump key is let go
      P.vy = Math.min(900, P.vy + 1800 * dt);
      // move x, then y, against solids
      P.x += P.vx * dt; if (P.x < 0) P.x = 0;
      for (const s of solids) if (hit(P, s)) { if (P.vx > 0) P.x = s.x - P.w; else if (P.vx < 0) P.x = s.x + s.w; P.vx = 0; }
      P.y += P.vy * dt; P.on = false;
      for (const s of solids) if (hit(P, s)) {
        if (P.vy > 0) { P.y = s.y - P.h; P.vy = 0; P.on = true; if (s.kind === 'ground') P.safeX = Math.min(Math.max(P.x, s.x + 10), s.x + s.w - 40); }
        else if (P.vy < 0) { P.y = s.y + s.h; P.vy = 60; if (s.kind === 'qblock') bump(s); }
      }
      if (P.y > VH + 60) { hurt('Oops, you fell!'); if (!done) { P.x = P.safeX; P.y = GROUND - 80; P.vx = 0; P.vy = 0; } }
      if (P.hurt > 0) P.hurt -= dt;
      for (const c of coins) if (!c.got && Math.abs(c.x - (P.x + P.w / 2)) < 22 && Math.abs(c.y - (P.y + P.h / 2)) < 26) { c.got = true; got++; o.sound.beep(880, 0.05); }
      for (const s of snails) {
        if (s.dead) { s.dead += dt; continue; }
        s.x += s.vx * dt; if (s.x < s.min || s.x > s.max) { s.vx *= -1; s.x = Math.max(s.min, Math.min(s.max, s.x)); }
        if (hit(P, s)) { if (P.vy > 0 && P.y + P.h - s.y < 16) { s.dead = 0.01; P.vy = -420; got += 2; o.sound.beep(300, 0.08); say('Stomp! +2'); } else hurt('Ouch, a snail!'); }
      }
      const g = gates.find(g => !g.done && g.x - P.x < 360 && g.x - P.x > -90); activeGate = g || null;
      if (P.x + P.w >= flagX && !done) { say('You made it! 🏁', 3); end(true); }
      cam = Math.max(0, Math.min(P.x - cv.W / (cv.H / VH) * 0.35, LEN * T - cv.W / (cv.H / VH)));
      for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 600 * dt; if (p.t <= 0) parts.splice(i, 1); }
      if (msgT > 0) msgT -= dt;
    }
    let activeGate = null;
    function bump(b) {
      const g = b.gate; if (!g || g.done || b.state) return;
      if (b.v === g.q.a) { g.done = true; b.state = 1; g.blocks.forEach(x => { if (x !== b) x.state = 3; }); right++; got += 5; o.sound.yay(); say('Right! +5 coins ⭐');
        for (let i = 0; i < 12; i++) parts.push({ x: b.x + b.w / 2, y: b.y, vx: r(-160, 160), vy: r(-380, -160), t: 0.9, c: '#ffd23f' }); }
      else { b.state = 2; wrong++; hurt('Not that one! ' + g.q.t + ' = ' + g.q.a); if (!done && g.blocks.every(x => x.state)) g.done = true; }
    }
    // ---- drawing ----
    const sky = SKIES[o.world || 0];
    function draw() {
      const W = cv.W, H = cv.H, k = H / VH; ctx.setTransform(cv.S, 0, 0, cv.S, 0, 0);
      const gr = ctx.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, sky[0]); gr.addColorStop(1, sky[1]); ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
      ctx.save(); ctx.scale(k, k); const vw = W / k;
      // far hills (parallax)
      ctx.fillStyle = sky[2] + '88'; for (let i = -1; i < vw / 260 + 2; i++) { const hx = i * 260 - (cam * 0.3) % 260; ctx.beginPath(); ctx.ellipse(hx + 130, GROUND + 30, 170, 120, 0, Math.PI, 0); ctx.fill(); }
      if ((o.world || 0) === 4) { ctx.fillStyle = '#fff8c4'; for (let i = 0; i < 40; i++) { ctx.fillRect((i * 97 - cam * 0.1) % vw, (i * 53) % 220, 2, 2); } }
      ctx.translate(-cam, 0);
      for (const s of solids) {
        if (s.x > cam + vw + 50 || s.x + s.w < cam - 50) continue;
        if (s.kind === 'ground') { ctx.fillStyle = sky[3]; ctx.fillRect(s.x, s.y + 12, s.w, s.h); ctx.fillStyle = sky[2]; rr(ctx, s.x, s.y, s.w, 18, 6); ctx.fill(); ctx.strokeStyle = '#2a1d0e'; ctx.lineWidth = 2.5; ctx.stroke(); }
        else if (s.kind === 'plank') { ctx.fillStyle = '#b07a3e'; rr(ctx, s.x, s.y, s.w, s.h, 6); ctx.fill(); ctx.strokeStyle = '#2a1d0e'; ctx.lineWidth = 2.5; ctx.stroke(); ctx.strokeStyle = '#8a5a26'; ctx.lineWidth = 1.5; for (let i = 1; i < s.w / T; i++) { ctx.beginPath(); ctx.moveTo(s.x + i * T, s.y + 3); ctx.lineTo(s.x + i * T, s.y + s.h - 3); ctx.stroke(); } }
        else if (s.kind === 'qblock') { ctx.fillStyle = ['#ffd23f', '#2f9e4a', '#ff5a36', '#d9d0bd'][s.state]; rr(ctx, s.x, s.y, s.w, s.h, 8); ctx.fill(); ctx.strokeStyle = '#2a1d0e'; ctx.lineWidth = 3; ctx.stroke();
          ctx.fillStyle = s.state === 1 || s.state === 2 ? '#fff' : '#2a1d0e'; ctx.font = '800 ' + (String(s.v).length > 3 ? 15 : 20) + 'px "Baloo 2",Nunito,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s.state === 1 ? '✓ ' + s.v : s.v, s.x + s.w / 2, s.y + s.h / 2 + 1); }
      }
      for (const c of coins) if (!c.got && c.x > cam - 20 && c.x < cam + vw + 20) { ctx.fillStyle = '#ffcf33'; ctx.beginPath(); ctx.ellipse(c.x, c.y, 8, 10, 0, 0, 7); ctx.fill(); ctx.strokeStyle = '#a8740a'; ctx.lineWidth = 2; ctx.stroke(); }
      for (const s of snails) { if (s.dead > 0.5) continue; ctx.save(); ctx.translate(s.x + s.w / 2, s.y + s.h); if (s.dead) ctx.scale(1, 0.35); ctx.scale(s.vx > 0 ? -1 : 1, 1);
        ctx.fillStyle = '#9ccc65'; rr(ctx, -16, -10, 32, 10, 5); ctx.fill(); ctx.strokeStyle = '#2a1d0e'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = '#8e5cc4'; ctx.beginPath(); ctx.arc(3, -14, 12, 0, 7); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#d7c2ff'; ctx.beginPath(); ctx.arc(3, -14, 6, 0, 5); ctx.stroke();
        ctx.fillStyle = '#2a1d0e'; ctx.beginPath(); ctx.arc(-13, -14, 2, 0, 7); ctx.fill(); ctx.restore(); }
      // flag
      ctx.fillStyle = '#5a3a1a'; ctx.fillRect(flagX, GROUND - 150, 6, 150); ctx.fillStyle = '#ff5a36'; ctx.beginPath(); ctx.moveTo(flagX + 6, GROUND - 150); ctx.lineTo(flagX + 56, GROUND - 132); ctx.lineTo(flagX + 6, GROUND - 114); ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#2a1d0e'; ctx.lineWidth = 2; ctx.stroke();
      // Pip
      if (!(P.hurt > 0 && Math.floor(P.hurt * 10) % 2)) {
        ctx.save(); ctx.translate(P.x + P.w / 2, P.y + P.h); ctx.scale(P.face, 1);
        const sq = P.on ? 1 : 1.06; ctx.scale(1 / sq, sq);
        ctx.fillStyle = '#ff5a36'; ctx.strokeStyle = '#2a1d0e'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-17, -8); ctx.quadraticCurveTo(-17, -38, 0, -38); ctx.quadraticCurveTo(17, -38, 17, -8); ctx.quadraticCurveTo(17, 2, 0, 2); ctx.quadraticCurveTo(-17, 2, -17, -8); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.ellipse(-6, -30, 5, 3, 0, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
        ctx.fillStyle = '#2a1d0e'; ctx.beginPath(); ctx.arc(-2, -20, 3, 0, 7); ctx.arc(9, -20, 3, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.lineWidth = 2; ctx.arc(4, -13, 4, 0.2, Math.PI - 0.2); ctx.stroke();
        if (o.hat) { ctx.font = '22px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(o.hat, 0, -36); }
        ctx.restore();
        if (o.pet) { ctx.font = '20px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(o.pet, P.x - P.face * 22 + P.w / 2, P.y + P.h - 2); }
      }
      for (const p of parts) { ctx.fillStyle = p.c; ctx.fillRect(p.x - 3, p.y - 3, 6, 6); }
      ctx.restore();
      // HUD
      ctx.setTransform(cv.S, 0, 0, cv.S, 0, 0); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,250,240,.92)'; rr(ctx, 8, 8, 230, 38, 12); ctx.fill(); ctx.strokeStyle = '#2a1d0e'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.fillStyle = '#2a1d0e'; ctx.font = '800 18px "Baloo 2",Nunito,sans-serif'; ctx.fillText('❤'.repeat(Math.max(0, hearts)) + '♡'.repeat(Math.max(0, 5 - hearts)) + '   🪙 ' + got, 18, 28);
      const prog = Math.min(1, P.x / flagX); ctx.fillStyle = 'rgba(255,250,240,.92)'; rr(ctx, W - 170, 14, 156, 22, 10); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#2f9e4a'; rr(ctx, W - 168, 16, 152 * prog, 18, 9); ctx.fill(); ctx.fillStyle = '#2a1d0e'; ctx.font = '800 13px Nunito,sans-serif'; ctx.textAlign = 'center'; ctx.fillText('to the flag 🏁', W - 92, 26);
      if (activeGate) { const t = 'Bump the right answer: ' + activeGate.q.t + ' = ?'; ctx.font = '800 ' + Math.max(16, Math.min(26, W / 30)) + 'px "Baloo 2",Nunito,sans-serif'; const tw = ctx.measureText(t).width + 30; ctx.fillStyle = '#2a1d0e'; rr(ctx, W / 2 - tw / 2, 54, tw, 40, 14); ctx.fill(); ctx.fillStyle = '#ffd23f'; ctx.textAlign = 'center'; ctx.fillText(t, W / 2, 75); }
      if (msgT > 0 && msg) { ctx.font = '800 20px "Baloo 2",Nunito,sans-serif'; const tw = ctx.measureText(msg).width + 28; ctx.fillStyle = 'rgba(255,250,240,.95)'; rr(ctx, W / 2 - tw / 2, H - 120, tw, 38, 14); ctx.fill(); ctx.strokeStyle = '#2a1d0e'; ctx.stroke(); ctx.fillStyle = '#2a1d0e'; ctx.textAlign = 'center'; ctx.fillText(msg, W / 2, H - 100); }
      if (done) { ctx.fillStyle = 'rgba(20,12,30,.45)'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#fff'; ctx.font = '800 ' + Math.min(48, W / 12) + 'px "Baloo 2",Nunito,sans-serif'; ctx.textAlign = 'center'; ctx.fillText(win ? 'You made it! 🏁' : 'Game over', W / 2, H / 2 - 10); ctx.font = '800 20px Nunito,sans-serif'; ctx.fillText('🪙 ' + got + ' coins · ' + right + ' right answers', W / 2, H / 2 + 30); }
    }
    function loop(t) { const dt = Math.min(0.033, (t - last) / 1000); last = t; step(dt); draw(); raf = requestAnimationFrame(loop); }
    say('Run with ◀ ▶, jump with ⤒. Get to the flag!', 3);
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); offKeys(); cv.stop(); done = true; };
  }
  const pick = a => a[Math.floor(Math.random() * a.length)];

  /* ================= Block Stack ================= */
  function blocks(host, o) {
    const COLS = 10, ROWS = 20, cv = canvasIn(host, 0.9), ctx = cv.ctx, keys = {};
    const offKeys = keyboard({ ArrowLeft: 'L', ArrowRight: 'R', ArrowDown: 'D', ArrowUp: 'U', x: 'U', X: 'U', ' ': 'H' }, keys);
    controls(host, [{ k: 'L', icon: '◀', label: 'Left' }, { k: 'R', icon: '▶', label: 'Right' }, { k: 'U', icon: '⟳', label: 'Turn' }, { k: 'D', icon: '▼', label: 'Down' }, { k: 'H', icon: '⤓', label: 'Drop', cls: 'jump' }], keys);
    const SH = { I: [[0, 1], [1, 1], [2, 1], [3, 1]], O: [[1, 0], [2, 0], [1, 1], [2, 1]], T: [[1, 0], [0, 1], [1, 1], [2, 1]], S: [[1, 0], [2, 0], [0, 1], [1, 1]], Z: [[0, 0], [1, 0], [1, 1], [2, 1]], J: [[0, 0], [0, 1], [1, 1], [2, 1]], Lp: [[2, 0], [0, 1], [1, 1], [2, 1]] };
    const COL = { I: '#4fc3f7', O: '#ffd23f', T: '#b65cff', S: '#2f9e4a', Z: '#ff5a36', J: '#2f6fe8', Lp: '#ff9f1c' };
    const grid = [...Array(ROWS)].map(() => Array(COLS).fill(null));
    let bag = [], cur = null, next = null, score = 0, lines = 0, level = 1, fallT = 0, done = false, raf = 0, last = performance.now(), quiz = null, toQuiz = 2, hold = { L: 0, R: 0, D: 0 };
    const draw7 = () => { if (!bag.length) bag = Object.keys(SH).sort(() => Math.random() - 0.5); return bag.pop(); };
    const spawn = () => { const t = next || draw7(); next = draw7(); cur = { t, cells: SH[t].map(c => [...c]), x: 3, y: 0 }; if (!fits(cur.cells, cur.x, cur.y)) end(); };
    const fits = (cells, x, y) => cells.every(([cx, cy]) => { const gx = cx + x, gy = cy + y; return gx >= 0 && gx < COLS && gy < ROWS && (gy < 0 || !grid[gy][gx]); });
    const rotate = () => { if (cur.t === 'O') return; const size = cur.t === 'I' ? 4 : 3; const rot = cur.cells.map(([x, y]) => [size - 1 - y, x]); for (const dx of [0, -1, 1, -2, 2]) if (fits(rot, cur.x + dx, cur.y)) { cur.cells = rot; cur.x += dx; o.sound.beep(600, 0.03); return; } };
    function lock() {
      cur.cells.forEach(([cx, cy]) => { if (cy + cur.y >= 0) grid[cy + cur.y][cx + cur.x] = COL[cur.t]; });
      let cl = 0; for (let y = ROWS - 1; y >= 0; y--) if (grid[y].every(Boolean)) { grid.splice(y, 1); grid.unshift(Array(COLS).fill(null)); cl++; y++; }
      if (cl) { score += [0, 100, 300, 500, 800][cl] * level; lines += cl; level = 1 + Math.floor(lines / 8); o.sound.yay(); toQuiz -= cl; if (toQuiz <= 0) { toQuiz = 2; askQuiz(); } }
      else o.sound.beep(260, 0.04);
      spawn();
    }
    function askQuiz() {
      const q = o.question(), ch = choicesFor(q.a), box = document.createElement('div'); box.className = 'nhquiz';
      box.innerHTML = `<div><b>Bonus question!</b><div class="qq">${q.t} = ?</div><div class="qc">${ch.map(v => `<button type="button" data-v="${v}">${v}</button>`).join('')}</div></div>`;
      cv.wrap.appendChild(box); quiz = box;
      box.addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (!b) return; const good = +b.dataset.v === q.a; if (good) { score += 200; o.sound.yay(); } else o.sound.oops();
        box.querySelector('.qq').textContent = good ? 'Right! +200' : q.t + ' = ' + q.a; setTimeout(() => { box.remove(); quiz = null; last = performance.now(); }, good ? 600 : 1300); });
    }
    function end() { if (done) return; done = true; o.sound.oops(); setTimeout(() => o.onEnd({ score, lines, coins: Math.min(25, Math.floor(score / 100)) }), 1400); }
    function step(dt) {
      if (done || quiz) return;
      const rep = (k, f) => { if (keys['tap_' + k]) { keys['tap_' + k] = false; hold[k] = 0.18; f(); } else if (keys[k]) { hold[k] -= dt; if (hold[k] <= 0) { hold[k] = 0.05; f(); } } };
      rep('L', () => { if (fits(cur.cells, cur.x - 1, cur.y)) cur.x--; });
      rep('R', () => { if (fits(cur.cells, cur.x + 1, cur.y)) cur.x++; });
      rep('D', () => { if (fits(cur.cells, cur.x, cur.y + 1)) { cur.y++; score += 1; fallT = 0; } });
      if (keys.tap_U) { keys.tap_U = false; rotate(); }
      if (keys.tap_H) { keys.tap_H = false; let d = 0; while (fits(cur.cells, cur.x, cur.y + 1)) { cur.y++; d++; } score += d * 2; lock(); return; }
      fallT += dt; const iv = Math.max(0.08, 0.8 - (level - 1) * 0.07);
      if (fallT >= iv) { fallT = 0; if (fits(cur.cells, cur.x, cur.y + 1)) cur.y++; else lock(); }
    }
    function draw() {
      const W = cv.W, H = cv.H; ctx.setTransform(cv.S, 0, 0, cv.S, 0, 0); ctx.clearRect(0, 0, W, H);
      const cs = Math.floor(Math.min((H - 16) / ROWS, (W * 0.62) / COLS)), gw = cs * COLS, gh = cs * ROWS, gx = Math.round((W - gw - Math.max(110, cs * 5)) / 2), gy = 8;
      ctx.fillStyle = '#1d1530'; rr(ctx, gx - 6, gy - 6, gw + 12, gh + 12, 12); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1; for (let i = 1; i < COLS; i++) { ctx.beginPath(); ctx.moveTo(gx + i * cs, gy); ctx.lineTo(gx + i * cs, gy + gh); ctx.stroke(); }
      const cell = (x, y, c, a = 1) => { ctx.globalAlpha = a; ctx.fillStyle = c; rr(ctx, gx + x * cs + 1, gy + y * cs + 1, cs - 2, cs - 2, Math.max(3, cs / 6)); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(gx + x * cs + 4, gy + y * cs + 4, cs - 8, Math.max(2, cs / 6)); ctx.globalAlpha = 1; };
      grid.forEach((row, y) => row.forEach((c, x) => { if (c) cell(x, y, c); }));
      if (cur && !done) { let gyy = cur.y; while (fits(cur.cells, cur.x, gyy + 1)) gyy++; cur.cells.forEach(([cx, cy]) => { if (cy + gyy >= 0) cell(cx + cur.x, cy + gyy, COL[cur.t], 0.22); }); cur.cells.forEach(([cx, cy]) => { if (cy + cur.y >= 0) cell(cx + cur.x, cy + cur.y, COL[cur.t]); }); }
      const sx = gx + gw + 18; ctx.fillStyle = '#2a1d0e'; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.font = '800 15px Nunito,sans-serif';
      ctx.fillText('Next', sx, gy); if (next) { const ns = Math.round(cs * 0.7); SH[next].forEach(([cx, cy]) => { ctx.fillStyle = COL[next]; rr(ctx, sx + cx * ns, gy + 24 + cy * ns, ns - 2, ns - 2, 4); ctx.fill(); }); }
      ctx.fillStyle = '#2a1d0e'; ctx.font = '800 15px Nunito,sans-serif'; ctx.fillText('Score', sx, gy + 100); ctx.font = '800 26px "Baloo 2",Nunito,sans-serif'; ctx.fillText(score, sx, gy + 118);
      ctx.font = '800 15px Nunito,sans-serif'; ctx.fillText('Lines ' + lines, sx, gy + 156); ctx.fillText('Level ' + level, sx, gy + 178); ctx.fillText('🪙 ' + Math.min(25, Math.floor(score / 100)), sx, gy + 200);
      if (done) { ctx.fillStyle = 'rgba(20,12,30,.55)'; ctx.fillRect(gx, gy, gw, gh); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '800 ' + Math.round(cs * 1.4) + 'px "Baloo 2",Nunito,sans-serif'; ctx.fillText('Game over', gx + gw / 2, gy + gh / 2); }
    }
    function loop(t) { const dt = Math.min(0.05, (t - last) / 1000); last = t; step(dt); draw(); raf = requestAnimationFrame(loop); }
    spawn(); raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); offKeys(); cv.stop(); done = true; if (quiz) quiz.remove(); };
  }

  /* ================= Spin the Wheel ================= */
  function wheel(host, o) {
    const cv = canvasIn(host, 1.4), ctx = cv.ctx, slots = o.slots, n = slots.length, cols = ['#ffd23f', '#4fc3f7', '#ff9f1c', '#2f9e4a', '#ff5a36', '#b65cff', '#ffd23f', '#2f6fe8'];
    let ang = 0, spinning = false, raf = 0, result = '';
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'startBtn nhspin'; btn.textContent = 'Spin! 🎡'; host.appendChild(btn);
    function draw() {
      const W = cv.W, H = cv.H, R = Math.min(W, H) / 2 - 14, cx = W / 2, cy = H / 2 + 6; ctx.setTransform(cv.S, 0, 0, cv.S, 0, 0); ctx.clearRect(0, 0, W, H);
      for (let i = 0; i < n; i++) { const a0 = ang + i * 2 * Math.PI / n - Math.PI / 2 - Math.PI / n, a1 = a0 + 2 * Math.PI / n;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a0, a1); ctx.closePath(); ctx.fillStyle = cols[i % cols.length]; ctx.fill(); ctx.strokeStyle = '#2a1d0e'; ctx.lineWidth = 3; ctx.stroke();
        ctx.save(); ctx.translate(cx, cy); ctx.rotate((a0 + a1) / 2); ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#2a1d0e'; ctx.font = '800 ' + Math.round(R / 7) + 'px "Baloo 2",Nunito,sans-serif'; ctx.fillText(slots[i].mins ? '🎮' + slots[i].label : '🪙' + slots[i].label, R - 12, 0); ctx.restore(); }
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.14, 0, 7); ctx.fillStyle = '#fffaf0'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - 16, cy - R - 12); ctx.lineTo(cx + 16, cy - R - 12); ctx.lineTo(cx, cy - R + 18); ctx.closePath(); ctx.fillStyle = '#ff5a36'; ctx.fill(); ctx.stroke();
      if (result) { ctx.font = '800 ' + Math.round(R / 5.5) + 'px "Baloo 2",Nunito,sans-serif'; const tw = ctx.measureText(result).width + 30; ctx.fillStyle = 'rgba(255,250,240,.96)'; rr(ctx, cx - tw / 2, cy - R / 6, tw, R / 3, 14); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#2a1d0e'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(result, cx, cy); }
    }
    btn.addEventListener('click', async () => {
      if (spinning) return; spinning = true; btn.disabled = true; result = '';
      let res; try { res = await o.spin(); } catch (e) { result = ''; btn.disabled = false; spinning = false; o.onEnd({ error: e.message }); return; }
      const from = ang, target = -res.slot * 2 * Math.PI / n, turns = 5 * 2 * Math.PI, delta = ((from - target) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI), to = from - delta - turns;   // ends with the prize slot under the pointer
      const t0 = performance.now(), dur = 3600; let lastTick = 0;
      const anim = t => { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); ang = from + (to - from) * e; const tick = Math.floor(ang / (2 * Math.PI / n)); if (tick !== lastTick) { lastTick = tick; o.sound.beep(900, 0.02); } draw();
        if (p < 1) raf = requestAnimationFrame(anim); else { const pz = res.prize; result = pz.mins ? '+' + pz.mins + ' game minutes!' : '+' + pz.coins + ' coins!'; draw(); o.sound.yay(); spinning = false; btn.disabled = false; btn.textContent = 'Spin again'; o.onEnd(res); } };
      raf = requestAnimationFrame(anim);
    });
    const ro = new ResizeObserver(draw); ro.observe(cv.wrap); draw();
    return () => { cancelAnimationFrame(raf); ro.disconnect(); cv.stop(); };
  }


  /* ================= LED Pinball ================= */
  // Table in its own units (400 × 700), drawn scaled. Walls are segments; the ball is a circle; flippers are moving segments.
  function pinball(host, o) {
    const TW = 400, TH = 700, BR = 9, cv = canvasIn(host, 0.62), ctx = cv.ctx, keys = {};
    const offKeys = keyboard({ ArrowLeft: 'L', z: 'L', Z: 'L', ArrowRight: 'R', m: 'R', M: 'R', '/': 'R', ' ': 'P', ArrowDown: 'P', Enter: 'P' }, keys);
    controls(host, [{ k: 'L', icon: '◀ Flip', label: 'Left flipper', cls: 'flip' }, { k: 'P', icon: '🚀', label: 'Launch the ball', cls: 'jump' }, { k: 'R', icon: 'Flip ▶', label: 'Right flipper', cls: 'flip' }], keys);
    const seg = (x1, y1, x2, y2, kick = 0, tag = '') => ({ x1, y1, x2, y2, kick, tag });
    const walls = [
      seg(20, 700, 20, 120), seg(20, 120, 50, 60), seg(50, 60, 110, 28), seg(110, 28, 200, 16), seg(200, 16, 290, 28), seg(290, 28, 350, 52), seg(350, 52, 384, 110), seg(384, 110, 384, 700),
      seg(350, 700, 350, 180),                 // the launch lane wall
      seg(20, 520, 112, 598), seg(350, 520, 258, 598),   // in-lane guides to the flippers
      seg(72, 420, 104, 500, 520, 'sl'), seg(104, 500, 72, 500), seg(72, 500, 72, 420),       // left slingshot
      seg(298, 420, 266, 500, 520, 'sr'), seg(266, 500, 298, 500), seg(298, 500, 298, 420), // right slingshot
    ];
    const bumpers = [{ x: 135, y: 235, r: 28, c: '#ff5a36', lit: 0 }, { x: 240, y: 235, r: 28, c: '#4fc3f7', lit: 0 }, { x: 188, y: 320, r: 28, c: '#ffd23f', lit: 0 }];
    const lanes = [{ x: 92, y: 128, on: false, t: 0 }, { x: 152, y: 104, on: false, t: 0 }, { x: 222, y: 104, on: false, t: 0 }, { x: 282, y: 128, on: false, t: 0 }];   // M A T H
    const FL = [{ px: 112, py: 604, len: 66, rest: 0.52, up: -0.48, dir: 1, a: 0.52, w: 0, key: 'L' }, { px: 258, py: 604, len: 66, rest: Math.PI - 0.52, up: Math.PI + 0.48, dir: -1, a: Math.PI - 0.52, w: 0, key: 'R' }];
    let ball = null, balls = 3, score = 0, bonus = 0, power = 0, done = false, raf = 0, last = performance.now(), quiz = null, msg = 'Press 🚀 to launch!', msgT = 4, tclock = 0, flash = 0, stuck = 0;
    const newBall = () => { ball = { x: 367, y: 660, vx: 0, vy: 0, inLane: true }; power = 0; };
    newBall();
    const say = (m, t = 1.8) => { msg = m; msgT = t; };
    function collideSeg(b, x1, y1, x2, y2, rad, svx = 0, svy = 0, e = 0.55) {
      const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy; let t = ((b.x - x1) * dx + (b.y - y1) * dy) / L2; t = Math.max(0, Math.min(1, t));
      const cx = x1 + t * dx, cy = y1 + t * dy; let nx = b.x - cx, ny = b.y - cy; const d = Math.hypot(nx, ny), min = BR + rad;
      if (d >= min || d === 0) return false; nx /= d; ny /= d; b.x = cx + nx * min; b.y = cy + ny * min;
      const rvx = b.vx - svx, rvy = b.vy - svy, vn = rvx * nx + rvy * ny; if (vn < 0) { b.vx = svx + rvx - (1 + e) * vn * nx; b.vy = svy + rvy - (1 + e) * vn * ny; }
      return { nx, ny, t };
    }
    function askQuiz() {
      const q = o.question(), ch = choicesFor(q.a), box = document.createElement('div'); box.className = 'nhquiz';
      box.innerHTML = `<div><b>⭐ Bonus question! ⭐</b><div class="qq">${q.t} = ?</div><div class="qc">${ch.map(v => `<button type="button" data-v="${v}">${v}</button>`).join('')}</div></div>`;
      cv.wrap.appendChild(box); quiz = box;
      box.addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (!b) return; const good = +b.dataset.v === q.a; if (good) { score += 1000; bonus++; o.sound.yay(); flash = 1.2; } else o.sound.oops();
        box.querySelector('.qq').textContent = good ? 'Right! +1000 ✨' : q.t + ' = ' + q.a; setTimeout(() => { box.remove(); quiz = null; last = performance.now(); }, good ? 700 : 1400); });
    }
    function drain() {
      balls--; o.sound.oops(); if (balls <= 0) { done = true; say('Game over!', 99); setTimeout(() => o.onEnd({ score, coins: Math.min(25, Math.floor(score / 400)), bonus }), 1500); ball = null; return; }
      say('Ball lost! ' + balls + ' left', 2); newBall();
    }
    function step(dt) {
      tclock += dt; if (msgT > 0) msgT -= dt; if (flash > 0) flash -= dt;
      bumpers.forEach(b => { if (b.lit > 0) b.lit -= dt; }); lanes.forEach(l => { if (l.t > 0) l.t -= dt; });
      for (const f of FL) { const target = keys[f.key] ? f.up : f.rest, prev = f.a, sp = 22 * dt; f.a = Math.abs(target - f.a) < sp ? target : f.a + Math.sign(target - f.a) * sp; f.w = (f.a - prev) / dt; if (keys['tap_' + f.key]) { keys['tap_' + f.key] = false; o.sound.beep(180, 0.03); } }
      if (done || quiz || !ball) return;
      if (ball.inLane) {   // plunger: hold to pull back, let go to launch
        if (keys.P) { power = Math.min(1, power + dt * 1.2); ball.y = 660 + power * 22; }
        else if (power > 0) { ball.vy = -(820 + 520 * power); ball.inLane = false; power = 0; o.sound.beep(300, 0.12); }
        else if (keys.tap_P) { keys.tap_P = false; }
        return;
      }
      const N = 8, h = dt / N;
      for (let i = 0; i < N; i++) {
        ball.vy += 820 * h; const sp = Math.hypot(ball.vx, ball.vy); if (sp > 1500) { ball.vx *= 1500 / sp; ball.vy *= 1500 / sp; }
        ball.x += ball.vx * h; ball.y += ball.vy * h;
        for (const w of walls) { const c = collideSeg(ball, w.x1, w.y1, w.x2, w.y2, 3, 0, 0, w.kick ? 0.2 : 0.55); if (c && w.kick && i === 0) { ball.vx += c.nx * w.kick; ball.vy += c.ny * w.kick; score += 50; o.sound.beep(420, 0.04); flash = 0.15; } }
        for (const b of bumpers) { const dx = ball.x - b.x, dy = ball.y - b.y, d = Math.hypot(dx, dy); if (d < b.r + BR) { const nx = dx / d, ny = dy / d; ball.x = b.x + nx * (b.r + BR); ball.y = b.y + ny * (b.r + BR); const vn = ball.vx * nx + ball.vy * ny; ball.vx -= 2 * vn * nx; ball.vy -= 2 * vn * ny; ball.vx += nx * 260; ball.vy += ny * 260; if (b.lit < 0.15) { score += 100; o.sound.beep(600 + Math.random() * 300, 0.05); } b.lit = 0.35; } }
        for (const f of FL) {
          const tx = f.px + Math.cos(f.a) * f.len, ty = f.py + Math.sin(f.a) * f.len;
          const dx = tx - f.px, dy = ty - f.py, L2 = dx * dx + dy * dy; let t = ((ball.x - f.px) * dx + (ball.y - f.py) * dy) / L2; t = Math.max(0, Math.min(1, t));
          const rx = t * dx, ry = t * dy;   // contact point relative to the pivot: surface speed = w × r
          collideSeg(ball, f.px, f.py, tx, ty, 7 - 3 * t, -f.w * ry, f.w * rx, 0.35);
        }
        // the ball leaving the launch lane at the top goes into play
        if (ball.y > 712) { drain(); return; }
      }
      // stuck ball (barely moving for 2 seconds, not on a flipper): give it a little nudge
      if (Math.hypot(ball.vx, ball.vy) < 40 && ball.y < 590) { stuck += dt; if (stuck > 2) { stuck = 0; ball.vy = -260; ball.vx = ball.x < 185 ? 140 : -140; say('Nudge!', 0.8); } } else stuck = 0;
      for (const l of lanes) if (!l.on && Math.hypot(ball.x - l.x, ball.y - l.y) < 20) { l.on = true; l.t = 0.6; score += 250; o.sound.beep(988, 0.08); if (lanes.every(x => x.on)) { lanes.forEach(x => { x.on = false; }); say('⭐ All lights on! Bonus! ⭐', 2); askQuiz(); } }
      if (ball.x > 350 && ball.y > 180 && ball.vy > 0 && ball.y > 640) { ball.inLane = true; ball.x = 367; ball.y = 660; ball.vx = 0; ball.vy = 0; }   // rolled back into the lane: launch again
    }
    // ---- drawing (bright and friendly, lots of lights) ----
    const LEDC = ['#ff5a36', '#ffd23f', '#2f9e4a', '#4fc3f7', '#b65cff', '#ff8fc7'];
    function led(x, y, rad, color, on) { ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fillStyle = on ? color : '#3a2c5a'; if (on) { ctx.shadowColor = color; ctx.shadowBlur = 12; } ctx.fill(); ctx.shadowBlur = 0; }
    function draw() {
      const W = cv.W, H = cv.H, k = Math.min(W / TW, H / TH), ox = (W - TW * k) / 2, oy = (H - TH * k) / 2;
      ctx.setTransform(cv.S, 0, 0, cv.S, 0, 0); ctx.clearRect(0, 0, W, H); ctx.translate(ox, oy); ctx.scale(k, k);
      const g = ctx.createLinearGradient(0, 0, 0, TH); g.addColorStop(0, '#2b1d5c'); g.addColorStop(1, '#14102e'); ctx.fillStyle = g; rr(ctx, 6, 4, TW - 12, TH - 6, 28); ctx.fill();
      if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${Math.min(0.25, flash)})`; rr(ctx, 6, 4, TW - 12, TH - 6, 28); ctx.fill(); }
      // chasing LED strips along both sides
      const ph = Math.floor(tclock * 10);
      for (let i = 0; i < 24; i++) { const y = 140 + i * 22; led(10, y, 3.5, LEDC[i % 6], (i + ph) % 4 === 0); led(TW - 10, y, 3.5, LEDC[(i + 3) % 6], (i + ph) % 4 === 2); }
      for (let i = 0; i < 14; i++) { const a = Math.PI + (i + 0.5) * Math.PI / 14, x = 200 + Math.cos(a) * 172, y = 120 + Math.sin(a) * 98; led(x, y, 3.5, LEDC[i % 6], (i + ph) % 3 === 0); }
      // stars
      ctx.fillStyle = '#fff8c4'; for (let i = 0; i < 18; i++) { const x = (i * 71) % 320 + 40, y = (i * 113) % 380 + 150; if ((i + ph) % 7) ctx.fillRect(x, y, 2, 2); }
      // walls
      ctx.lineCap = 'round'; ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 6;
      for (const w of walls) { ctx.strokeStyle = w.tag ? '#ff8fc7' : '#ffd23f'; ctx.beginPath(); ctx.moveTo(w.x1, w.y1); ctx.lineTo(w.x2, w.y2); ctx.stroke(); }
      // slingshot faces glow
      [[72, 420, 104, 500], [298, 420, 266, 500]].forEach(([a, b, c, d]) => { ctx.strokeStyle = flash > 0 ? '#fff' : '#ff5a36'; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); });
      // rollover lights at the top
      lanes.forEach((l, i) => { led(l.x, l.y, 13, LEDC[[0, 1, 3, 4][i]], l.on || l.t > 0 || (Math.floor(tclock * 3) % 2 && !l.on && lanes.some(x => x.on))); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(l.x, l.y, 13, 0, 7); ctx.stroke(); ctx.fillStyle = '#fff'; ctx.font = '800 11px Nunito,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('MATH'[i], l.x, l.y + 25); });
      // smiley bumpers with LED rings
      bumpers.forEach(b => {
        for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6 + tclock * (b.lit > 0 ? 6 : 1); led(b.x + Math.cos(a) * (b.r + 9), b.y + Math.sin(a) * (b.r + 9), 3.2, b.c, b.lit > 0 || (i + ph) % 3 === 0); }
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.fillStyle = b.lit > 0 ? '#fff' : b.c; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#2a1d0e'; ctx.stroke();
        ctx.fillStyle = '#2a1d0e'; ctx.beginPath(); ctx.arc(b.x - 9, b.y - 6, 3.5, 0, 7); ctx.arc(b.x + 9, b.y - 6, 3.5, 0, 7); ctx.fill();
        ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(b.x, b.y + 2, b.lit > 0 ? 12 : 10, 0.2, Math.PI - 0.2); ctx.stroke();
      });
      // flippers
      FL.forEach(f => { const tx = f.px + Math.cos(f.a) * f.len, ty = f.py + Math.sin(f.a) * f.len; ctx.strokeStyle = '#2a1d0e'; ctx.lineWidth = 18; ctx.beginPath(); ctx.moveTo(f.px, f.py); ctx.lineTo(tx, ty); ctx.stroke(); ctx.strokeStyle = keys[f.key] ? '#ffd23f' : '#4fc3f7'; ctx.lineWidth = 12; ctx.stroke(); led(f.px, f.py, 4, '#fff', true); });
      // plunger
      ctx.fillStyle = '#ff5a36'; rr(ctx, 358, 672 + power * 22, 18, 26, 4); ctx.fill(); led(367, 692 - 40 * power, 3, '#ffd23f', power > 0);
      // ball
      if (ball) { const bg = ctx.createRadialGradient(ball.x - 3, ball.y - 3, 1, ball.x, ball.y, BR); bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, '#9aa7b8'); ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(ball.x, ball.y, BR, 0, 7); ctx.fill(); ctx.strokeStyle = '#2a1d0e'; ctx.lineWidth = 1.5; ctx.stroke(); }
      // LED scoreboard
      ctx.fillStyle = '#0b0820'; rr(ctx, 120, 40, 160, 40, 10); ctx.fill(); ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#ffdf5e'; ctx.shadowColor = '#ffd23f'; ctx.shadowBlur = 10; ctx.font = '800 24px "Baloo 2",Nunito,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(score).padStart(6, '0'), 200, 61); ctx.shadowBlur = 0;
      ctx.font = '800 13px Nunito,sans-serif'; ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText('Balls ' + '●'.repeat(Math.max(0, balls)), 30, 690); ctx.textAlign = 'right'; ctx.fillText('🪙 ' + Math.min(25, Math.floor(score / 400)), 340, 690);
      if (msgT > 0 && msg) { ctx.font = '800 17px "Baloo 2",Nunito,sans-serif'; const tw = ctx.measureText(msg).width + 26; ctx.fillStyle = 'rgba(255,250,240,.95)'; rr(ctx, 185 - tw / 2, 400, tw, 34, 12); ctx.fill(); ctx.fillStyle = '#2a1d0e'; ctx.textAlign = 'center'; ctx.fillText(msg, 185, 418); }
    }
    function loop(t) { const dt = Math.min(0.033, (t - last) / 1000); last = t; step(dt); draw(); if (o.debug) o.debug({ ball, score, balls, lanes: lanes.map(l => l.on) }); raf = requestAnimationFrame(loop); }
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); offKeys(); cv.stop(); done = true; if (quiz) quiz.remove(); };
  }

  /* ================= Tank Squad (1 or 2 players) ================= */
  // Protect the castle at the bottom from the robot tanks. 2 players share one screen:
  //   1 player: arrows or WASD to drive, space or F to shoot.
  //   2 players: player 1 = WASD + F (or space), player 2 = arrows + Enter (or /). On a tablet each player gets a pad.
  function tanks(host, o) {
    const T = 32, N = 13, BW = T * N, cv = canvasIn(host, 1.3), ctx = cv.ctx, keys = {};
    const MAPS = [
      ['.............', '.b.b.b.b.b.b.', '.b.b.b.b.b.b.', '.b.b.bsb.b.b.', '.b.b.....b.b.', '.....b.b.....', 's.bb.....bb.s', '.....b.b.....', '.b.b.bbb.b.b.', '.b.b.b.b.b.b.', '.b.b.....b.b.', '.b...bbb...b.', '.....b.b.....'],
      ['.............', '.gg.b...b.gg.', '.gg.b.s.b.gg.', '....b...b....', '.ww.......ww.', '.ww.bbsbb.ww.', '......g......', 'bb.s.bbb.s.bb', '...g.....g...', '.b.b.www.b.b.', '.b.b.....b.b.', '.....bbb.....', '...g.b.b.g...'],
      ['.............', '.s.bbb.bbb.s.', '...b.....b...', '.g.b.www.b.g.', '.g.........g.', 'bbb.s...s.bbb', '.....bbb.....', '.ww.......ww.', '.ww.b.s.b.ww.', '....b...b....', '.gg.b...b.gg.', '.gg..bbb..gg.', '.....b.b.....']
    ];
    const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];   // up right down left
    const BASE = { x: 6, y: 12 };
    let map = [], players = [], enemies = [], shots = [], booms = [], spawns = [], level = 0, left = 0, score = 0, kills = 0, toQuiz = 5, right = 0;
    let started = false, done = false, quiz = null, raf = 0, last = performance.now(), msg = '', msgT = 0, spawnT = 0, nextSpawn = 0, two = false, offKeys = () => {}, baseHit = false;
    const say = (m, t = 1.6) => { msg = m; msgT = t; };
    function loadLevel() {
      const m = MAPS[level % MAPS.length]; map = m.map(row => row.split(''));
      enemies = []; shots = []; spawns = []; left = 10 + level * 2 + (two ? 4 : 0); spawnT = 1; nextSpawn = 0;
      players.forEach((p, i) => { if (p.lives > 0) place(p, i); });
      say('Level ' + (level + 1) + ' — protect the castle!', 2.2);
    }
    const place = (p, i) => { p.x = (i ? 8 : 4) * T + 2; p.y = 12 * T + 2; p.d = 0; p.shield = 2.5; p.alive = true; };
    const tile = (tx, ty) => (tx < 0 || ty < 0 || tx >= N || ty >= N) ? 's' : (tx === BASE.x && ty === BASE.y ? 'B' : map[ty][tx]);
    const solid = c => c === 'b' || c === 's' || c === 'w' || c === 'B';
    const S = 28;   // tank size (a little smaller than a tile so it fits through gaps)
    function blockedRect(x, y, me) {
      if (x < 0 || y < 0 || x + S > BW || y + S > BW) return true;
      for (let ty = Math.floor(y / T); ty <= Math.floor((y + S - 1) / T); ty++) for (let tx = Math.floor(x / T); tx <= Math.floor((x + S - 1) / T); tx++) if (solid(tile(tx, ty))) return true;
      for (const t of [...players, ...enemies]) { if (t === me || !t.alive) continue; const over = (ax, ay) => ax < t.x + S && ax + S > t.x && ay < t.y + S && ay + S > t.y; if (over(x, y) && !over(me.x, me.y)) return true; }
      return false;
    }
    function drive(t, d, sp, dt) {
      if (d !== t.d) {   // turning: line up with the grid so the tank fits between walls
        if (d % 2 === 0) { const nx = Math.round((t.x - 2) / 16) * 16 + 2; if (!blockedRect(nx, t.y, t)) t.x = nx; }
        else { const ny = Math.round((t.y - 2) / 16) * 16 + 2; if (!blockedRect(t.x, ny, t)) t.y = ny; }
        t.d = d;
      }
      const nx = t.x + DIRS[d][0] * sp * dt, ny = t.y + DIRS[d][1] * sp * dt;
      if (!blockedRect(nx, ny, t)) { t.x = nx; t.y = ny; t.track = (t.track || 0) + dt; return true; }
      return false;
    }
    function fire(t) {
      const cx = t.x + S / 2, cy = t.y + S / 2, [dx, dy] = DIRS[t.d];
      shots.push({ x: cx + dx * 15, y: cy + dy * 15, dx, dy, sp: t.enemy ? 190 + level * 12 : 300, from: t });
      if (!t.enemy) o.sound.beep(520, 0.04);
    }
    function boom(x, y, big) { booms.push({ x, y, t: 0, big }); }
    function hitTile(tx, ty, s) {
      const c = tile(tx, ty);
      if (!s.from.enemy && Math.abs(tx - BASE.x) <= 1 && ty >= BASE.y - 1) return solid(c);   // players can't hurt their own castle or its walls
      if (c === 'b') { map[ty][tx] = '.'; return true; }
      if (c === 's') { if (s.from.power) map[ty][tx] = '.'; return true; }
      if (c === 'B') { baseHit = true; return true; }
      return false;
    }
    function stepShots(dt) {
      for (const s of shots) {
        if (s.dead) continue;
        s.x += s.dx * s.sp * dt; s.y += s.dy * s.sp * dt;
        if (s.x < 0 || s.y < 0 || s.x > BW || s.y > BW) { s.dead = true; continue; }
        // two points across the shot, so a shot between two bricks breaks both
        const px = s.dy ? 6 : 0, py = s.dx ? 6 : 0; let hit = false;
        for (const [ax, ay] of [[s.x - px, s.y - py], [s.x + px, s.y + py]]) { if (hitTile(Math.floor(ax / T), Math.floor(ay / T), s)) hit = true; }
        if (hit) { s.dead = true; boom(s.x, s.y, false); if (!s.from.enemy) o.sound.beep(200, 0.03); continue; }
        const targets = s.from.enemy ? players : enemies;
        for (const t of targets) {
          if (!t.alive || s.x < t.x || s.x > t.x + S || s.y < t.y || s.y > t.y + S) continue;
          s.dead = true;
          if (t.enemy) {
            t.hp--; if (t.hp > 0) { o.sound.beep(700, 0.04); t.flash = 0.2; break; }
            t.alive = false; boom(t.x + S / 2, t.y + S / 2, true); o.sound.yay(); kills++; score += t.hp0 > 1 ? 200 : 100; s.from.kills = (s.from.kills || 0) + 1;
            toQuiz--; if (toQuiz <= 0) { toQuiz = 5; setTimeout(askQuiz, 400); }
          } else if (t.shield <= 0) {
            t.alive = false; t.lives--; boom(t.x + S / 2, t.y + S / 2, true); o.sound.oops();
            t.back = t.lives > 0 ? 1.5 : 0; if (t.lives <= 0) say((two ? 'Player ' + (t.n + 1) : 'You') + ' — out of tanks!');
          }
          break;
        }
        if (s.dead) continue;
        for (const s2 of shots) if (s2 !== s && !s2.dead && !!s2.from.enemy !== !!s.from.enemy && Math.abs(s2.x - s.x) < 7 && Math.abs(s2.y - s.y) < 7) { s.dead = s2.dead = true; boom(s.x, s.y, false); }
      }
      shots = shots.filter(s => !s.dead);
    }
    function stepPlayers(dt) {
      for (const p of players) {
        if (!p.alive) { if (p.lives > 0 && p.back > 0) { p.back -= dt; if (p.back <= 0) place(p, p.n); } continue; }
        if (p.shield > 0) p.shield -= dt;
        const k = p.n ? 'b' : 'a', want = keys[k + 'U'] ? 0 : keys[k + 'R'] ? 1 : keys[k + 'D'] ? 2 : keys[k + 'L'] ? 3 : -1;
        if (want >= 0) drive(p, want, 96, dt);
        p.cool -= dt;
        if ((keys[k + 'F'] || keys['tap_' + k + 'F']) && p.cool <= 0 && !shots.some(s => s.from === p)) { keys['tap_' + k + 'F'] = false; fire(p); p.cool = 0.25; }
      }
    }
    function stepEnemies(dt) {
      spawnT -= dt;
      const alive = enemies.filter(e => e.alive).length, cap = two ? 5 : 4;
      if (spawnT <= 0 && left > 0 && alive + spawns.length < cap) {
        const sx = [0, 6, 12][nextSpawn++ % 3] * T + 2; spawns.push({ x: sx, y: 2, t: 0.9 }); spawnT = Math.max(1.2, 3 - level * 0.25);
      }
      for (const sp of spawns) { sp.t -= dt; if (sp.t <= 0) { const e = { x: sp.x, y: sp.y, d: 2, enemy: true, alive: true, turn: 1 + Math.random() * 2, cool: 1 + Math.random(), flash: 0 }; e.hp0 = e.hp = (level >= 1 && Math.random() < 0.15 + level * 0.08) ? 2 : 1; e.c = e.hp > 1 ? '#ff5a36' : ['#b65cff', '#4fc3f7', '#ff8fc7'][Math.floor(Math.random() * 3)]; if (blockedRect(e.x, e.y, e)) sp.t = 0.3; else { enemies.push(e); left--; sp.used = true; } } }
      spawns = spawns.filter(s => !s.used);
      for (const e of enemies) {
        if (!e.alive) continue; if (e.flash > 0) e.flash -= dt;
        e.turn -= dt; const sp = 52 + level * 6;
        if (!drive(e, e.d, sp, dt) || e.turn <= 0) {
          e.turn = 0.8 + Math.random() * 2.2;
          const r0 = Math.random(); e.d = r0 < 0.4 ? 2 : r0 < 0.6 ? 1 : r0 < 0.8 ? 3 : 0;   // mostly heads down toward the castle
        }
        e.cool -= dt; if (e.cool <= 0 && !shots.some(s => s.from === e)) { fire(e); e.cool = 0.9 + Math.random() * 1.6 - Math.min(0.5, level * 0.1); }
      }
      enemies = enemies.filter(e => e.alive);
      if (left <= 0 && !spawns.length && !enemies.length) { level++; score += 500; o.sound.yay(); setTimeout(() => { if (!done) loadLevel(); }, 800); left = -1; }
    }
    function askQuiz() {
      if (done || quiz) return;
      const q = o.question(), ch = choicesFor(q.a), box = document.createElement('div'); box.className = 'nhquiz';
      box.innerHTML = `<div><b>Bonus question!</b><div class="qq">${q.t} = ?</div><div class="qc">${ch.map(v => `<button type="button" data-v="${v}">${v}</button>`).join('')}</div><div style="font-size:14px;margin-top:8px">Right = +300 and an extra tank${two ? ' for each player' : ''}!</div></div>`;
      cv.wrap.appendChild(box); quiz = box;
      box.addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (!b) return; const good = +b.dataset.v === q.a;
        if (good) { score += 300; right++; players.forEach(p => { p.lives = Math.min(5, p.lives + 1); if (!p.alive && p.back <= 0) { p.back = 0.5; } }); o.sound.yay(); } else o.sound.oops();
        box.querySelector('.qq').textContent = good ? 'Right! +300 🛡️' : q.t + ' = ' + q.a; setTimeout(() => { box.remove(); quiz = null; last = performance.now(); }, good ? 700 : 1400); });
    }
    function end(why) { if (done) return; done = true; say(why, 99); o.sound.oops(); setTimeout(() => o.onEnd({ score, kills, level: level + 1, right, players: two ? 2 : 1, coins: Math.min(25, Math.floor(score / 200)) }), 1800); }
    function step(dt) {
      if (msgT > 0 && msgT < 90) msgT -= dt;
      booms.forEach(b => { b.t += dt; }); booms = booms.filter(b => b.t < (b.big ? 0.6 : 0.25));
      if (!started || done || quiz) return;
      stepPlayers(dt); stepEnemies(dt); stepShots(dt);
      if (baseHit) { boom((BASE.x + 0.5) * T, (BASE.y + 0.5) * T, true); end('The castle was hit! Game over'); }
      else if (players.every(p => p.lives <= 0)) end('Out of tanks! Game over');
    }
    // ---- drawing: bright colours, friendly robot tanks ----
    function tankPic(t, col, eyes) {
      const x = t.x, y = t.y, a = [0, 90, 180, 270][t.d] * Math.PI / 180;
      ctx.save(); ctx.translate(x + S / 2, y + S / 2); ctx.rotate(a);
      ctx.fillStyle = '#2a1d0e'; const tr = Math.floor((t.track || 0) * 20) % 2;
      for (const sx of [-14, 9]) { rr(ctx, sx, -14, 5, 28, 2); ctx.fill(); ctx.fillStyle = '#6b5a45'; for (let i = -12 + tr * 3; i < 13; i += 6) ctx.fillRect(sx, i, 5, 2); ctx.fillStyle = '#2a1d0e'; }
      ctx.fillStyle = t.flash > 0 ? '#fff' : col; rr(ctx, -10, -11, 20, 23, 5); ctx.fill(); ctx.strokeStyle = '#2a1d0e'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#2a1d0e'; ctx.fillRect(-2.5, -17, 5, 12);
      ctx.beginPath(); ctx.arc(0, 1, 7, 0, 7); ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fill();
      ctx.restore();
      // eyes always face the viewer (cute, not scary)
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + 10, y + 15, 3.4, 0, 7); ctx.arc(x + 18, y + 15, 3.4, 0, 7); ctx.fill();
      ctx.fillStyle = '#2a1d0e'; ctx.beginPath(); ctx.arc(x + 10 + DIRS[t.d][0], y + 15 + DIRS[t.d][1], 1.6, 0, 7); ctx.arc(x + 18 + DIRS[t.d][0], y + 15 + DIRS[t.d][1], 1.6, 0, 7); ctx.fill();
      if (eyes) { ctx.fillStyle = '#fff'; ctx.font = '800 11px Nunito,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(eyes, x + S / 2, y - 6); }
    }
    function draw() {
      const W = cv.W, H = cv.H; ctx.setTransform(cv.S, 0, 0, cv.S, 0, 0); ctx.clearRect(0, 0, W, H);
      const side = 120, k = Math.min((H - 8) / BW, (W - side - 12) / BW), ox = Math.max(4, (W - side - BW * k) / 2), oy = (H - BW * k) / 2;
      ctx.save(); ctx.translate(ox, oy); ctx.scale(k, k);
      ctx.fillStyle = '#20183a'; rr(ctx, -4, -4, BW + 8, BW + 8, 10); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.04)'; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if ((i + j) % 2) ctx.fillRect(i * T, j * T, T, T);
      const now = performance.now() / 1000;
      for (let ty = 0; ty < N; ty++) for (let tx = 0; tx < N; tx++) {
        const c = map[ty] && map[ty][tx], X = tx * T, Y = ty * T;
        if (c === 'b') { ctx.fillStyle = '#e07a3f'; ctx.fillRect(X, Y, T, T); ctx.fillStyle = '#f7c59f'; for (let r0 = 0; r0 < 4; r0++) { ctx.fillRect(X, Y + r0 * 8 + 7, T, 1.5); const off = r0 % 2 ? 0 : 8; ctx.fillRect(X + off + 7, Y + r0 * 8, 1.5, 8); ctx.fillRect(X + off + 23, Y + r0 * 8, 1.5, 8); } }
        else if (c === 's') { ctx.fillStyle = '#b9c4d6'; ctx.fillRect(X, Y, T, T); ctx.fillStyle = '#eef3fb'; ctx.fillRect(X + 4, Y + 4, 10, 10); ctx.fillRect(X + 18, Y + 18, 10, 10); ctx.strokeStyle = '#6f7d93'; ctx.lineWidth = 2; ctx.strokeRect(X + 1, Y + 1, T - 2, T - 2); }
        else if (c === 'w') { ctx.fillStyle = '#3d8fe0'; ctx.fillRect(X, Y, T, T); ctx.strokeStyle = '#a9dcff'; ctx.lineWidth = 2; for (let i = 0; i < 3; i++) { ctx.beginPath(); for (let xx = 0; xx <= T; xx += 4) ctx.lineTo(X + xx, Y + 8 + i * 9 + Math.sin(xx / 5 + now * 3 + i) * 2); ctx.stroke(); } }
      }
      // castle (the base)
      { const X = BASE.x * T, Y = BASE.y * T; ctx.fillStyle = baseHit ? '#555' : '#ffd23f'; ctx.fillRect(X + 4, Y + 10, 24, 20); ctx.fillRect(X + 4, Y + 5, 6, 7); ctx.fillRect(X + 13, Y + 5, 6, 7); ctx.fillRect(X + 22, Y + 5, 6, 7); ctx.fillStyle = '#2a1d0e'; rr(ctx, X + 12, Y + 18, 8, 12, 4); ctx.fill(); ctx.fillStyle = '#ff5a36'; ctx.beginPath(); ctx.moveTo(X + 16, Y - 2); ctx.lineTo(X + 16, Y + 6); ctx.stroke(); ctx.fillRect(X + 16, Y - 2, 8, 5); }
      spawns.forEach(sp => { ctx.fillStyle = '#fff8c4'; const r0 = 6 + Math.sin(now * 20) * 4; ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rad = i % 2 ? r0 / 2 : r0; ctx.lineTo(sp.x + S / 2 + Math.cos(a) * rad, sp.y + S / 2 + Math.sin(a) * rad); } ctx.fill(); });
      players.forEach(p => { if (!p.alive) return; if (p.shield > 0 && Math.floor(now * 10) % 2) { ctx.strokeStyle = '#4fc3f7'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(p.x + S / 2, p.y + S / 2, 19, 0, 7); ctx.stroke(); } tankPic(p, p.n ? '#2f9e4a' : '#ffd23f', two ? 'P' + (p.n + 1) : ''); });
      enemies.forEach(e => tankPic(e, e.c));
      ctx.fillStyle = '#fff'; shots.forEach(s => { ctx.beginPath(); ctx.arc(s.x, s.y, 3.5, 0, 7); ctx.fillStyle = s.from.enemy ? '#ff8fc7' : '#fff8c4'; ctx.fill(); });
      for (let ty = 0; ty < N; ty++) for (let tx = 0; tx < N; tx++) if (map[ty] && map[ty][tx] === 'g') { const X = tx * T, Y = ty * T; ctx.fillStyle = '#3fae4f'; for (const [a, b] of [[8, 8], [24, 8], [8, 24], [24, 24], [16, 16]]) { ctx.beginPath(); ctx.arc(X + a, Y + b, 10, 0, 7); ctx.fill(); } ctx.fillStyle = '#6fd47a'; ctx.beginPath(); ctx.arc(X + 12, Y + 12, 4, 0, 7); ctx.fill(); }
      booms.forEach(b => { const f = b.t / (b.big ? 0.6 : 0.25), rad = (b.big ? 26 : 10) * f + 4; ['#ffd23f', '#ff9f1c', '#fff'].forEach((c, i) => { ctx.globalAlpha = 1 - f; ctx.fillStyle = c; ctx.beginPath(); ctx.arc(b.x, b.y, rad * (1 - i * 0.3), 0, 7); ctx.fill(); }); ctx.globalAlpha = 1; });
      if (msgT > 0 && msg) { ctx.font = '800 20px "Baloo 2",Nunito,sans-serif'; const tw = ctx.measureText(msg).width + 28; ctx.fillStyle = 'rgba(255,250,240,.95)'; rr(ctx, BW / 2 - tw / 2, BW / 2 - 22, tw, 40, 12); ctx.fill(); ctx.fillStyle = '#2a1d0e'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(msg, BW / 2, BW / 2 - 1); }
      ctx.restore();
      // side panel
      const sx = ox + BW * k + 14; let y = oy + 4; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = '#2a1d0e';
      ctx.font = '800 14px Nunito,sans-serif'; ctx.fillText('Level ' + (level + 1), sx, y); y += 22;
      ctx.fillText('Score', sx, y); y += 16; ctx.font = '800 24px "Baloo 2",Nunito,sans-serif'; ctx.fillText(score, sx, y); y += 34;
      ctx.font = '800 14px Nunito,sans-serif'; ctx.fillText('🤖 left ' + Math.max(0, left + enemies.length + spawns.length), sx, y); y += 22;
      players.forEach(p => { ctx.fillStyle = p.n ? '#2f9e4a' : '#c98f00'; ctx.fillText((two ? 'P' + (p.n + 1) + ' ' : 'Tanks ') + '♥'.repeat(Math.max(0, p.lives)), sx, y); y += 22; });
      ctx.fillStyle = '#2a1d0e'; ctx.fillText('🪙 ' + Math.min(25, Math.floor(score / 200)), sx, y);
    }
    function loop(t) { const dt = Math.min(0.04, (t - last) / 1000); last = t; step(dt); draw(); if (o.debug) o.debug({ players, enemies, score, kills, level, left, done }); raf = requestAnimationFrame(loop); }
    function start(n) {
      two = n === 2;
      players = [{ n: 0, lives: 3, cool: 0 }]; if (two) players.push({ n: 1, lives: 3, cool: 0 });
      offKeys = keyboard(two
        ? { w: 'aU', W: 'aU', s: 'aD', S: 'aD', a: 'aL', A: 'aL', d: 'aR', D: 'aR', f: 'aF', F: 'aF', ' ': 'aF', ArrowUp: 'bU', ArrowDown: 'bD', ArrowLeft: 'bL', ArrowRight: 'bR', Enter: 'bF', '/': 'bF', '0': 'bF' }
        : { w: 'aU', W: 'aU', s: 'aD', S: 'aD', a: 'aL', A: 'aL', d: 'aR', D: 'aR', f: 'aF', F: 'aF', ' ': 'aF', Enter: 'aF', ArrowUp: 'aU', ArrowDown: 'aD', ArrowLeft: 'aL', ArrowRight: 'aR' }, keys);
      const pads = document.createElement('div'); pads.className = 'nhpads' + (two ? ' two' : ''); host.appendChild(pads);
      players.forEach(p => { const k = p.n ? 'b' : 'a'; const bar = controls(pads, [{ k: k + 'L', icon: '◀', label: 'Left' }, { k: k + 'U', icon: '▲', label: 'Up' }, { k: k + 'D', icon: '▼', label: 'Down' }, { k: k + 'R', icon: '▶', label: 'Right' }, { k: k + 'F', icon: '💥', label: 'Shoot', cls: 'jump' }], keys); bar.classList.add('p' + (p.n + 1)); if (two) bar.setAttribute('data-who', 'P' + (p.n + 1)); });
      loadLevel(); started = true; last = performance.now();
    }
    // pick 1 or 2 players
    map = MAPS[0].map(row => row.split(''));
    const pick = document.createElement('div'); pick.className = 'nhquiz';
    pick.innerHTML = '<div><b style="font-size:22px">🛡️ Tank Squad</b><div style="margin:6px 0 12px;font-size:15px">Protect the castle from the robot tanks!</div><div class="qc"><button type="button" data-n="1">1 Player</button><button type="button" data-n="2">2 Players</button></div><div style="font-size:13px;margin-top:10px;font-weight:700">2 players: P1 = W A S D + F · P2 = arrows + Enter</div></div>';
    cv.wrap.appendChild(pick);
    pick.addEventListener('click', e => { const b = e.target.closest('button[data-n]'); if (!b) return; pick.remove(); start(+b.dataset.n); });
    if (o.players) { pick.remove(); start(o.players); }
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); offKeys(); cv.stop(); done = true; if (quiz) quiz.remove(); };
  }

  window.NHGames = { adventure, blocks, wheel, pinball, tanks };
})();
