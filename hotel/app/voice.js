// Hotel Desk: talk instead of typing (owner, Dec 4). A 🎤 button next to the boxes where people type sentences (Ask Hotel Desk,
// AI Check-in "What does the guest want?", and the housekeeping "say it" box).
// Two ways, chosen by itself:
//  1. The hotel's AI PC can turn voice into text (Dec 20): press the 🎤 once to start recording (red dot and seconds), press again to stop; the words
//     appear in the box. Works on phones, tablets and the Android app. Also a "Voice note" on a reservation's Notes. The audio is never saved.
//  2. Otherwise today's way: the browser's own speech recognition (Chrome and Edge on a computer), shown only where the browser can listen.
// Loaded after app.js. The sound goes only to the owner's own AI PC through trivedipos.com (cloud/src/hotel-voice.js) and is thrown away after the words come back.
'use strict';
const VOICE = { rec: null, target: '', ai: null, aiAt: 0, pc: null };
// may the 🎤 record for the AI PC? Asks the website (GET /voice/status) about every 2 minutes; the answer is "no" while the AI PC is off or too old.
function voiceProbe() {
  if (!window.PCSpeech || typeof api !== 'function' || (VOICE.aiAt && Date.now() - VOICE.aiAt < 120e3)) return; VOICE.aiAt = Date.now();
  api('/voice/status').then(j => { VOICE.ai = !!(j && j.can); }, e => { VOICE.ai = false; if (e && e.status === 401) VOICE.aiAt = 0; });
}
setInterval(() => { try { if (typeof S !== 'undefined' && S) voiceProbe(); } catch (e) { /* not signed in yet */ } }, 30e3);
const pcMicOk = () => { voiceProbe(); return VOICE.ai === true && !!window.PCSpeech && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && !!window.MediaRecorder; };
const browserMicOk = () => { try { return !!(window.SpeechRecognition || window.webkitSpeechRecognition) && !(typeof appBridge === 'function' && appBridge()); } catch (e) { return false; } };
const voiceOk = () => pcMicOk() || browserMicOk();
const micBtn = (target, submit) => voiceOk() ? `<button type="button" class="btn micbtn" data-mic="${target}" ${submit ? 'data-micgo="1"' : ''} aria-label="Talk instead of typing" title="Talk instead of typing">🎤</button>` : '';

/* ---------- recording for the AI PC ---------- */
// One recording at a time. `find()` gets the button again (the screen may have been redrawn while recording); `idle` is its normal label.
function pcFlag(btn, text, on) { if (!btn) return; btn.innerHTML = text; btn.classList.toggle('rec', !!on); btn.classList.toggle('on', false); }
function pcReset(find, idle) { const b = find(); if (b) { pcFlag(b, idle, false); b.disabled = false; } }
async function pcWords(wav) { const j = await api('/voice/transcribe', { audio: wav.b64 }); if (!j.ok) throw new Error(j.error || 'The AI could not turn that into text just now. Type instead.'); return String(j.text || '').trim(); }
function pcToggle(find, idle, onText) {
  const b0 = find(); if (!b0) return; const key = (b0.dataset.mic || '') + '|' + (b0.dataset.vn || '') + '|' + (b0.dataset.box || '');
  const cur = VOICE.pc;
  if (cur && cur.key === key) {   // pressed again: stop and turn it into words
    VOICE.pc = null; pcFlag(find(), 'Working…', false); const w = find(); if (w) w.disabled = true;
    cur.rec.stop().then(pcWords).then(t => { pcReset(find, idle); if (!t) toast('Nothing was heard. Try again, closer to the microphone.', true); else onText(t); })
      .catch(e => { pcReset(find, idle); if (e.message !== 'cancelled') toast(e.message, true); });
    return;
  }
  if (cur) { cur.rec.cancel(); VOICE.pc = null; pcReset(cur.find, cur.idle); }   // another box was recording: drop that one
  PCSpeech.record({ onTick: s => { const b = find(); if (b && VOICE.pc && VOICE.pc.key === key) pcFlag(b, '<span class="recdot"></span> ' + PCSpeech.clock(s), true); }, onAuto: () => toast('That is the 3-minute limit. Turning it into text.') })
    .then(rec => { VOICE.pc = { rec, find, idle, key }; pcFlag(find(), '<span class="recdot"></span> 0:00', true); })
    .catch(e => { toast(e.message, true); });
}
function pcFile(file, find, idle, onText) {
  const b = find(); if (b) { b.disabled = true; pcFlag(b, 'Reading…', false); }
  PCSpeech.blobToWav(file).then(pcWords).then(t => { pcReset(find, idle); if (!t) toast('Nothing was heard in that recording.', true); else onText(t); }).catch(e => { pcReset(find, idle); toast(e.message, true); });
}
// the 🎤 next to a box: the words are added after what is already there
function pcMic(btn) {
  const id = btn.dataset.mic, box = document.getElementById(id), go = !!btn.dataset.micgo; if (!box) return;
  pcToggle(() => document.querySelector('[data-mic="' + id + '"]'), '🎤', t => {
    const b2 = document.getElementById(id); if (!b2) return; b2.value = ((b2.value ? b2.value.replace(/\s*$/, ' ') : '') + t).trim(); b2.dispatchEvent(new Event('input', { bubbles: true }));
    if (go) { const f = b2.closest('form'); if (f) f.requestSubmit(); else if (b2.id === 'hkSay') hkSayRun(); }
  });
}

/* ---------- a voice note on a reservation's Notes ---------- */
// "Voice note (12/20 6:50 PM): words" is added to the Notes box. The desk still presses Save Changes. The audio is not saved anywhere.
const vnStamp = () => stamp(Date.now()).replace(',', '');
function vnAdd(boxId, text) {
  const box = document.getElementById(boxId); if (!box) return; const max = +box.getAttribute('maxlength') || 1000;
  let add = 'Voice note (' + vnStamp() + '): ' + text, cur = box.value.replace(/\s+$/, ''); const sep = cur ? '\n' : '';
  if (cur.length + sep.length + add.length > max) { add = add.slice(0, Math.max(0, max - cur.length - sep.length)); toast('The Notes box is full, so only part of the voice note was added.', true); }
  if (!add) return; box.value = cur + sep + add; box.dispatchEvent(new Event('input', { bubbles: true })); toast('Voice note added to Notes. Press Save Changes to keep it.');
}
const vnBar = boxId => pcMicOk() ? `<span></span><div class="vnbar"><button type="button" class="btn sm vnrec" data-vn="rec" data-box="${boxId}" title="Record a short voice note; the words are added to Notes">🎤 Voice note</button> <button type="button" class="btn sm vnfile" data-vn="file" data-box="${boxId}" title="Pick a voice memo or call recording; the words are added to Notes">Add a recording…</button><input type="file" class="vnpick" accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg,.aac,.mp4" hidden data-box="${boxId}"><span class="hint">The sound is not saved, only the words.</span></div>` : '';
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-vn]'); if (!b) return; e.preventDefault(); const box = b.dataset.box;
  if (b.dataset.vn === 'rec') pcToggle(() => document.querySelector('[data-vn="rec"][data-box="' + box + '"]'), '🎤 Voice note', t => vnAdd(box, t));
  else { const i = b.parentNode.querySelector('.vnpick'); if (i) { i.value = ''; i.click(); } }
});
document.addEventListener('change', e => {
  const i = e.target && e.target.classList && e.target.classList.contains('vnpick') ? e.target : null; if (!i || !i.files || !i.files[0]) return; const box = i.dataset.box, f = i.files[0];
  pcFile(f, () => document.querySelector('[data-vn="file"][data-box="' + box + '"]'), 'Add a recording…', t => vnAdd(box, t));
});

function micStop() { if (VOICE.rec) { try { VOICE.rec.stop(); } catch (e) { /* stopped */ } } VOICE.rec = null; document.querySelectorAll('.micbtn.on').forEach(b => b.classList.remove('on')); }
function micStart(btn) {
  if (pcMicOk()) return pcMic(btn);   // the AI PC can listen: record and send (see above). Otherwise the browser's own listening, as before.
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

/* ---------- housekeeping: "214 clean", "215 and 216 dirty" ---------- */
// Read the sentence here (room numbers that exist + clean / dirty); a bar asks "Mark 214 Clean?" and only Yes changes anything (op roomCond).
function hkSayParse(t) {
  const s = ' ' + String(t || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ') + ' ', W = { clean: 'C', cleaned: 'C', dirty: 'D', ready: 'C', inspected: 'C', done: 'C', finished: 'C' };
  const nos = new Map(S.config.rooms.map(r => [String(r.no).toLowerCase(), r.no])), out = [];
  // each part ends with a word: "214 and 215 clean 301 dirty" -> [214,215]=C, [301]=D
  let rooms = []; for (const w of s.trim().split(/\s+/)) { if (nos.has(w)) rooms.push(nos.get(w)); else if (W[w] && rooms.length) { out.push({ rooms, cond: W[w] }); rooms = []; } }
  return out;
}
function hkSayBar() { return `<div class="hksay"><input id="hkSay" placeholder="Say or type: 214 clean, 215 dirty" autocomplete="off" aria-label="Say or type rooms and clean, dirty or ready">${micBtn('hkSay', true)}<button type="button" class="btn sm blue" data-act="hkSayGo">Go</button><div id="hkSayAsk"></div></div>`; }
function hkSayRun() {
  const box = document.getElementById('hkSay'), ask = document.getElementById('hkSayAsk'); if (!box || !ask) return; const p = hkSayParse(box.value), W = { C: 'Clean', D: 'Dirty', R: 'Clean' };
  if (!p.length) { ask.innerHTML = '<span class="err">Say the room number and then clean or dirty. For example: 214 clean.</span>'; return; }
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
