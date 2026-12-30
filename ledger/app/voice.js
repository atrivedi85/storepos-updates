/* Ledger Desk: a 🎤 button on the AI Assistant question box (Dec 20 2026). It records, the owner's AI PC turns the voice into text (Whisper), and the words
   are put in the question box. It never sends the question by itself. The sound is not kept anywhere. Shown only when the AI PC can do it. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer;
  if (!L || !SV || !L.afterRender) return;
  const $ = s => document.querySelector(s);
  let can = null, rec = null, loading = null;
  const load = () => loading || (loading = new Promise(ok => {   // the shared recorder (also used by Hotel Desk and TrivediAI) lives at /speech.js
    if (window.PCSpeech) return ok(true);
    const s = document.createElement('script'); s.src = '/speech.js'; s.onload = () => ok(!!window.PCSpeech); s.onerror = () => ok(false); document.head.appendChild(s);
  }));
  const probe = () => load().then(ok => ok ? PCSpeech.available('/api/ai/transcribe/status') : false).then(v => { can = v; if (v) addButton(); });
  function addButton() {
    const q = $('#askQ'); if (!q || !can || $('#askMic')) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.id = 'askMic'; b.textContent = '🎤'; b.title = 'Talk instead of typing'; b.setAttribute('aria-label', 'Talk instead of typing');
    b.style.minWidth = '44px'; b.addEventListener('click', toggle);
    const row = q.parentNode, send = row && row.querySelector('[data-act="aiAsk"]'); if (row) row.insertBefore(b, send || null);
  }
  // for another box of the same kind (dobooks.js): can the AI PC turn voice into text now? Loads the recorder.
  window.ledgerVoice = () => load().then(ok => (ok ? PCSpeech.available('/api/ai/transcribe/status') : false));
  const idle = () => { const b = $('#askMic'); if (b) { b.textContent = '🎤'; b.disabled = false; b.style.color = ''; } };
  async function toggle() {
    const b = $('#askMic'); if (!b) return;
    if (rec) {
      const r = rec; rec = null; b.textContent = 'Working…'; b.disabled = true;
      try {
        const w = await r.stop(), j = await SV.post('/api/ai/transcribe', { audio: w.b64 }), t = String(j.text || '').trim(), q = $('#askQ');
        if (!t) L.toast('Nothing was heard. Try again, closer to the microphone.'); else if (q) { q.value = (q.value ? q.value.replace(/\s*$/, ' ') : '') + t; q.focus(); }
      } catch (e) { if (e.message !== 'cancelled') L.toast(e.message); }
      idle(); return;
    }
    if (window.LedgerAI && !(await window.LedgerAI.ready())) return;   // asked before anything is recorded
    try {
      rec = await PCSpeech.record({ onTick: s => { const x = $('#askMic'); if (x && rec) { x.textContent = '● ' + PCSpeech.clock(s); x.style.color = '#d93025'; } }, onAuto: () => L.toast('That is the 3-minute limit. Turning it into text.') });
      b.textContent = '● 0:00'; b.style.color = '#d93025';
    } catch (e) { rec = null; L.toast(e.message); }
  }
  const prev = L.afterRender.ai;
  L.afterRender.ai = () => { if (prev) prev(); if (can === true) addButton(); else probe(); };   // not yet known / AI PC was off: ask again (at most every 2 minutes)
  if (L.view === 'ai') probe();
})();
