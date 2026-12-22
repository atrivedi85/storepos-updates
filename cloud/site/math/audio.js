/* Math Quest sounds and music, all made with the Web Audio API (no audio files).
   Nothing makes a sound until the player's first tap or key press. */
(function () {
'use strict';
let ac = null, master = null, sfxBus = null, musicBus = null, timer = 0, next = 0, step = 0, tune = 'menu';
const state = { muted: false, sound: true, music: true };

function apply() {
  if (!ac) return;
  master.gain.value = state.muted ? 0 : 1;
  sfxBus.gain.value = state.sound ? 0.9 : 0;
  musicBus.gain.value = state.music ? 0.22 : 0;
  if (!state.muted && state.music && !document.hidden) start(); else stop();
}
function unlock() {
  try {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ac = new AC();
      master = ac.createGain(); master.connect(ac.destination);
      sfxBus = ac.createGain(); sfxBus.connect(master);
      musicBus = ac.createGain(); musicBus.connect(master);
      apply();
    }
    if (ac.state === 'suspended') ac.resume();
  } catch (e) { ac = null; }
}
function note(freq, at, len, type, vol, bus, slide) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, at);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, at + len);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g); g.connect(bus); o.start(at); o.stop(at + len + 0.02);
}
/* [frequency, delay, length, wave, volume, slide-to] */
const SFX = {
  tap: [[520, 0, 0.06, 'triangle', 0.18, 700]],
  right: [[660, 0, 0.1, 'square', 0.12], [880, 0.08, 0.12, 'square', 0.12], [1320, 0.16, 0.18, 'triangle', 0.2]],
  hit: [[220, 0, 0.18, 'sawtooth', 0.2, 60]],
  wrong: [[300, 0, 0.16, 'square', 0.12, 220], [200, 0.15, 0.3, 'square', 0.12, 130]],
  hurt: [[140, 0, 0.3, 'sawtooth', 0.22, 45]],
  coin: [[990, 0, 0.07, 'square', 0.1], [1480, 0.07, 0.2, 'square', 0.1]],
  chest: [[260, 0, 0.3, 'triangle', 0.25, 520], [660, 0.22, 0.14, 'square', 0.1], [880, 0.34, 0.14, 'square', 0.1], [1100, 0.46, 0.35, 'square', 0.1]],
  power: [[300, 0, 0.3, 'triangle', 0.25, 1200]],
  tick: [[900, 0, 0.04, 'square', 0.07]],
  win: [[523, 0, 0.14, 'square', 0.13], [659, 0.13, 0.14, 'square', 0.13], [784, 0.26, 0.14, 'square', 0.13], [1047, 0.39, 0.5, 'square', 0.15], [523, 0.39, 0.5, 'triangle', 0.2]],
  lose: [[392, 0, 0.22, 'triangle', 0.22], [330, 0.2, 0.22, 'triangle', 0.22], [262, 0.4, 0.55, 'triangle', 0.22]],
  level: [[523, 0, 0.1, 'square', 0.12], [784, 0.1, 0.1, 'square', 0.12], [1047, 0.2, 0.1, 'square', 0.12], [784, 0.3, 0.1, 'square', 0.12], [1568, 0.4, 0.6, 'square', 0.14]]
};
function play(name) {
  if (!ac || state.muted || !state.sound) return;
  try { const t = ac.currentTime + 0.005; for (const [f, d, len, type, vol, slide] of SFX[name] || []) note(f, t + d, len, type, vol, sfxBus, slide); } catch (e) { /* no sound */ }
}
/* Two short looping tunes: a bouncy menu one and a quicker battle one. 0 = rest, numbers are semitones above A3. */
const TUNES = {
  menu: { gap: 0.23, lead: [15, 0, 19, 22, 0, 19, 15, 0, 17, 0, 20, 24, 0, 20, 17, 0, 14, 0, 17, 20, 0, 22, 20, 17, 19, 0, 22, 19, 15, 0, 10, 0], bass: [3, 8, 5, 10] },
  battle: { gap: 0.17, lead: [12, 0, 12, 15, 17, 0, 15, 12, 19, 0, 17, 15, 17, 0, 10, 0, 12, 0, 12, 15, 17, 0, 19, 20, 19, 17, 15, 14, 12, 0, 7, 0], bass: [0, 0, -4, -2] }
};
const hz = n => 220 * Math.pow(2, n / 12);
function pump() {
  const t = TUNES[tune];
  while (next < ac.currentTime + 0.3) {
    const n = t.lead[step % t.lead.length];
    if (n) note(hz(n), next, t.gap * 0.9, 'triangle', 0.5, musicBus);
    if (step % 2 === 0) note(hz(t.bass[Math.floor(step / 8) % t.bass.length] - 12 + (step % 4 ? 7 : 0)), next, t.gap * 1.2, 'square', 0.14, musicBus);
    step++; next += t.gap;
  }
}
function start() { if (timer || !ac) return; next = ac.currentTime + 0.05; timer = setInterval(pump, 90); }
function stop() { clearInterval(timer); timer = 0; }
function music(name) { if (name !== tune) { tune = name; step = 0; } }
function set(patch) { Object.assign(state, patch); apply(); }

document.addEventListener('visibilitychange', () => {
  if (!ac) return;
  if (document.hidden) { stop(); ac.suspend(); } else { ac.resume(); apply(); }
});
for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, unlock, { capture: true, passive: true });
window.MQSound = { play, music, set, state };
})();
