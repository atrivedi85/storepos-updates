/* Voice to text on the owner's AI PC: the browser part shared by Hotel Desk, TrivediAI and Ledger Desk (Dec 20 2026).
   Records with the microphone (or opens an audio file: voice memo, call recording), turns it into a small 16 kHz mono WAV in the browser,
   and hands it back as base64 for the page to send to its own website path (see cloud/src/speech.js). Nothing is stored by this file.
   Works in the browser and in Node (the unit test cloud/test/speech-wav.test.mjs only uses encodeWav / toBase64 / fromBase64). */
(function (root) {
  'use strict';
  var RATE = 16000, MAX_SECONDS = 180;
  // Float32 samples (-1..1) -> a 16-bit mono WAV file as bytes
  function encodeWav(samples, rate) {
    rate = rate || RATE; var n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    function str(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) { var s = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return new Uint8Array(buf);
  }
  function toBase64(bytes) { var s = '', CH = 0x8000; for (var i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH)); return (root.btoa || function (x) { return Buffer.from(x, 'latin1').toString('base64'); })(s); }
  function fromBase64(b64) { var s = (root.atob || function (x) { return Buffer.from(x, 'base64').toString('latin1'); })(b64), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }

  // any audio the browser can play (webm, ogg, m4a, mp3, wav...) -> { b64, seconds } as 16 kHz mono WAV
  function blobToWav(blob) {
    var AC = root.AudioContext || root.webkitAudioContext, OAC = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    if (!AC || !OAC) return Promise.reject(new Error('This browser cannot read audio. Try Chrome, Edge, Safari or Firefox.'));
    return blob.arrayBuffer().then(function (data) {
      var ctx = new AC();
      return new Promise(function (ok, bad) { var p = ctx.decodeAudioData(data, ok, bad); if (p && p.catch) p.catch(bad); })
        .then(function (dec) { try { ctx.close(); } catch (e) { /* closed */ } return dec; }, function () { try { ctx.close(); } catch (e) { /* closed */ } throw new Error('That recording could not be read. Use a voice memo or recording in a common format (m4a, mp3, wav, webm, ogg).'); });
    }).then(function (dec) {
      var seconds = dec.duration;
      if (seconds > MAX_SECONDS + 0.5) throw new Error('That recording is longer than 3 minutes. Use a shorter one.');
      var off = new OAC(1, Math.max(1, Math.ceil(dec.duration * RATE)), RATE), src = off.createBufferSource();
      src.buffer = dec; src.connect(off.destination); src.start(0);
      return new Promise(function (ok, bad) { var p = off.startRendering(); if (p && p.then) p.then(ok, bad); else off.oncomplete = function (e) { ok(e.renderedBuffer); }; })
        .then(function (r) { return { b64: toBase64(encodeWav(r.getChannelData(0), RATE)), seconds: seconds }; });
    });
  }

  // press to start: record(...) -> { stop(): Promise<{b64, seconds}>, cancel() }. onTick(secondsSoFar) every half second; onAuto() when the 3-minute limit stops it.
  function record(o) {
    o = o || {};
    if (!root.navigator || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !root.MediaRecorder) return Promise.reject(new Error('This browser cannot record. Try Chrome, Edge or Safari, or add a recording instead.'));
    return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      var rec = new MediaRecorder(stream), chunks = [], t0 = Date.now(), tick = null, done = null, cancelled = false;
      function release() { clearInterval(tick); try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* stopped */ } }
      var finished = new Promise(function (ok) { done = ok; });
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () { release(); done(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })); };
      rec.start();
      tick = setInterval(function () { var s = (Date.now() - t0) / 1000; if (o.onTick) o.onTick(s); if (s >= MAX_SECONDS - 0.5 && rec.state === 'recording') { if (o.onAuto) o.onAuto(); rec.stop(); } }, 500);
      return {
        stop: function () { if (rec.state === 'recording') rec.stop(); return finished.then(function (blob) { if (cancelled) throw new Error('cancelled'); if ((Date.now() - t0) < 600 || blob.size < 500) throw new Error('That was too short. Press the microphone, speak, then press it again.'); return blobToWav(blob); }); },
        cancel: function () { cancelled = true; if (rec.state === 'recording') rec.stop(); else release(); }
      };
    }, function (e) {
      var denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError'), none = e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError');
      throw new Error(denied ? 'The browser is not allowed to use the microphone. Click the lock next to the web address and allow the microphone.' : none ? 'No microphone was found on this device.' : 'The microphone did not start.');
    });
  }
  // "0:07"
  function clock(s) { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  // ask a website path whether the AI PC can do voice to text (cached for 2 minutes per path); never throws
  var cache = {};
  function available(url) {
    var c = cache[url]; if (c && Date.now() - c.at < 120000) return c.p;
    var p = fetch(url, { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : { can: false }; }).then(function (j) { return !!(j && j.can); }, function () { return false; });
    cache[url] = { at: Date.now(), p: p }; return p;
  }
  // send to a website path that answers { text }  (TrivediAI, Ledger Desk)
  function send(url, b64, hint, lang) {
    return fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'x-ld': '1' }, body: JSON.stringify({ audio: b64, hint: hint || '', lang: lang || 'en' }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || j.ok === false) throw new Error(j.error || 'The AI could not turn that into text just now. Try again or type.'); return String(j.text || ''); }); },
        function () { throw new Error('No internet connection.'); });
  }
  root.PCSpeech = { RATE: RATE, MAX_SECONDS: MAX_SECONDS, encodeWav: encodeWav, toBase64: toBase64, fromBase64: fromBase64, blobToWav: blobToWav, record: record, clock: clock, available: available, send: send };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PCSpeech;
})(typeof window !== 'undefined' ? window : globalThis);
