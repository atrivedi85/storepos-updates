// Hotel Desk: talk instead of typing (owner, Dec 4). A 🎤 button next to the boxes where people type sentences (Ask Hotel Desk,
// AI Check-in "What does the guest want?", and the housekeeping "say it" box). It uses the browser's own speech recognition (Chrome and Edge
// on a computer). On a phone the keyboard's own microphone already does this, so the button is only shown where the browser can listen.
// Loaded after app.js. Nothing is sent anywhere by this file except what the browser itself does to turn speech into text.
'use strict';
const VOICE = { rec: null, target: '' };
const voiceOk = () => { try { return !!(window.SpeechRecognition || window.webkitSpeechRecognition) && !(typeof appBridge === 'function' && appBridge()); } catch (e) { return false; } };
const micBtn = (target, submit) => voiceOk() ? `<button type="button" class="btn micbtn" data-mic="${target}" ${submit ? 'data-micgo="1"' : ''} aria-label="Talk instead of typing" title="Talk instead of typing">🎤</button>` : '';
function micStop() { if (VOICE.rec) { try { VOICE.rec.stop(); } catch (e) { /* stopped */ } } VOICE.rec = null; document.querySelectorAll('.micbtn.on').forEach(b => b.classList.remove('on')); }
function micStart(btn) {
  if (VOICE.rec) { const same = VOICE.target === btn.dataset.mic; micStop(); if (same) return; }
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition, box = document.getElementById(btn.dataset.mic); if (!Rec || !box) return;
  const r = new Rec(); r.lang = 'en-US'; r.interimResults = true; r.maxAlternatives = 1; VOICE.rec = r; VOICE.target = btn.dataset.mic; btn.classList.add('on');
  const start = box.value ? box.value.replace(/\s*$/, ' ') : ''; let final = '';
  r.onresult = e => { let interim = ''; for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) final += e.results[i][0].transcript; else interim += e.results[i][0].transcript; } box.value = (start + final + interim).trim(); box.dispatchEvent(new Event('input', { bubbles: true })); };
  r.onerror = e => { micStop(); if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('The browser is not allowed to use the microphone. Click the lock next to the web address and allow the microphone.', true); else if (e.error !== 'no-speech' && e.error !== 'aborted') toast('The microphone did not work (' + e.error + '). Type instead.', true); };
  r.onend = () => { const go = btn.dataset.micgo && final.trim(); micStop(); if (go) { const f = box.closest('form'); if (f) f.requestSubmit(); else if (box.id === 'hkSay') hkSayRun(); } };
  try { r.start(); } catch (e) { micStop(); }
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-mic]'); if (!b) return; e.preventDefault(); micStart(b); });

/* ---------- housekeeping: "214 clean", "215 and 216 dirty", "301 ready" ---------- */
// Read the sentence here (room numbers that exist + clean / dirty / ready); a bar asks "Mark 214 Clean?" and only Yes changes anything (op roomCond).
function hkSayParse(t) {
  const s = ' ' + String(t || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ') + ' ', W = { clean: 'C', cleaned: 'C', dirty: 'D', ready: 'R', inspected: 'R', done: 'C', finished: 'C' };
  const nos = new Map(S.config.rooms.map(r => [String(r.no).toLowerCase(), r.no])), out = [];
  // each part ends with a word: "214 and 215 clean 301 dirty" -> [214,215]=C, [301]=D
  let rooms = []; for (const w of s.trim().split(/\s+/)) { if (nos.has(w)) rooms.push(nos.get(w)); else if (W[w] && rooms.length) { out.push({ rooms, cond: W[w] }); rooms = []; } }
  return out;
}
function hkSayBar() { return `<div class="hksay"><input id="hkSay" placeholder="Say or type: 214 clean, 215 dirty" autocomplete="off" aria-label="Say or type rooms and clean, dirty or ready">${micBtn('hkSay', true)}<button type="button" class="btn sm blue" data-act="hkSayGo">Go</button><div id="hkSayAsk"></div></div>`; }
function hkSayRun() {
  const box = document.getElementById('hkSay'), ask = document.getElementById('hkSayAsk'); if (!box || !ask) return; const p = hkSayParse(box.value), W = { C: 'Clean', D: 'Dirty', R: 'Ready' };
  if (!p.length) { ask.innerHTML = '<span class="err">Say the room number and then clean, dirty or ready. For example: 214 clean.</span>'; return; }
  HKSAY.p = p; ask.innerHTML = `<span>${p.map(x => 'Mark ' + esc(x.rooms.join(', ')) + ' <b>' + W[x.cond] + '</b>').join('; ')}?</span> <button type="button" class="btn sm green" data-act="hkSayYes">Yes</button> <button type="button" class="btn sm" data-act="hkSayNo">No</button>`;
}
const HKSAY = { p: null };
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && e.target.id === 'hkSay') { e.preventDefault(); hkSayRun(); } });
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-act]'); if (!el) return; const a = el.dataset.act;
  if (a === 'hkSayGo') { e.stopPropagation(); return hkSayRun(); }
  if (a === 'hkSayNo') { e.stopPropagation(); HKSAY.p = null; const k = document.getElementById('hkSayAsk'); if (k) k.innerHTML = ''; return; }
  if (a === 'hkSayYes') { e.stopPropagation(); const p = HKSAY.p; HKSAY.p = null; if (!p) return;
    return run(async () => { for (const x of p) await op('roomCond', { rooms: x.rooms, cond: x.cond }); toast('Done: ' + p.map(x => x.rooms.join(', ')).join('; ') + '.'); await refresh(); const b = document.getElementById('hkSay'); if (b) { b.value = ''; b.focus(); } }); }
}, true);
