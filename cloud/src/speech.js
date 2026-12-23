// Speech to text on the owner's AI PC (Dec 20 2026). The browser records or opens an audio file, makes it a 16 kHz mono 16-bit WAV and sends it
// as base64 (cloud/site/speech.js). This file checks it and passes it to the AI PC job /api/ai/transcribe (ledger/ai-pc/ledger-desk-ai.js).
// Nothing is kept here: the audio and the text pass through; only "who / when / how long" is logged, never the words.
export const MAX_SECONDS = 180;
export const MAX_WAV = 16000 * 2 * MAX_SECONDS + 44;
export const MAX_B64 = Math.ceil(MAX_WAV / 3) * 4;
export const BODY_LIMIT = MAX_B64 + 4000;   // JSON body: the audio plus a short hint list
export const NEEDS_UPDATE = 'The AI PC program needs an update before it can turn voice into text. Ask the owner to update it (Get speech AI).';
export const OFF = 'The AI PC is off, so voice to text is not available right now. Type instead.';
const err = (code, message, extra) => Object.assign(new Error(message), { code }, extra || {});

// true when the AI PC is on AND its program says it can transcribe
export const speechReady = L => { const ws = L.aiSocket && L.aiSocket(); let a = null; try { a = ws && ws.deserializeAttachment(); } catch (e) { /* closed */ } return !!(ws && a && a.transcribe === true); };

export function limited(L, who, max = 20, ms = 60e3) {
  L.speechHits = L.speechHits || new Map(); const t = Date.now(), a = (L.speechHits.get(who) || []).filter(x => x > t - ms);
  if (a.length >= max) { L.speechHits.set(who, a); return true; }
  a.push(t); L.speechHits.set(who, a); return false;
}

// Checks the request and asks the AI PC. `b` is { audio: base64 WAV, hint?: string, lang?: 'en' }. Throws errors with .code (and .update / .off) for the callers to show.
export async function transcribe(L, who, b) {
  const audio = b && typeof b.audio === 'string' ? b.audio : '';
  if (!audio) throw err(400, 'Record something first.');
  if (audio.length > MAX_B64) throw err(413, 'The recording is longer than 3 minutes. Record a shorter one.');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(audio) || audio.length % 4 || !audio.startsWith('UklGR')) throw err(400, 'The recording is not in the right format.');   // "UklGR" = base64 of "RIFF"
  if (limited(L, who)) throw err(429, 'Too many recordings this minute. Wait a moment and try again.');
  const ws = L.aiSocket(); if (!ws) throw err(503, OFF, { off: true });
  if (!speechReady(L)) throw err(503, NEEDS_UPDATE, { update: true });
  const hint = String(b.hint || '').replace(/[\r\n]+/g, ' ').slice(0, 400), lang = /^[a-z]{2,3}$/.test(String(b.lang || '')) ? b.lang : 'en';
  const t0 = Date.now();
  const out = await L.aiCall('/api/ai/transcribe', { audio, hint, lang }, 130e3, /^hotel /.test(who) ? { app: 'hotel' } : { user: who });
  L.log(who, 'voice to text on the AI PC: ' + Math.round(audio.length * 0.75 / 32000) + ' s of audio, ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s (nothing kept)');
  return { text: String((out && out.text) || '').slice(0, 20000) };
}
