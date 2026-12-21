// Hotel Desk voice to text (Dec 20 2026): the microphone button and the "Voice note" on a reservation record a few seconds, the browser makes a 16 kHz WAV,
// and this file passes it to the owner's AI PC (Whisper) through hotel-ai.js viaLedger (kind 'transcribe'). The words come back; the audio is never kept and never logged.
// Any signed-in hotel login may use it (housekeeping too: "214 clean"). Only who / when is logged, never the words.
import { MAX_B64 } from './speech.js';
const err = (code, message) => Object.assign(new Error(message), { code });
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);

// Words the hotel will say, so the AI spells them right: room numbers, room type names, the names of staff who use this hotel's desk.
export function hintWords(core, c, me) {
  const out = [];
  const add = w => { w = clip(w, 40).replace(/[\r\n]+/g, ' ').trim(); if (w && !out.includes(w)) out.push(w); };
  const first = n => String(n || '').trim().split(/\s+/)[0].replace(/[^A-Za-z'’-]/g, '');
  if (me) { const f = first(me.name); if (f.length > 1) add(f); }
  try { for (const x of core.rows('SELECT name FROM chatread LIMIT 40')) { const f = first(x.name); if (f.length > 1) add(f); } } catch (e) { /* the staff chat is not set up yet */ }
  try { for (const t of (c.types || []).slice(0, 20)) add(t.name); } catch (e) { /* no types yet */ }
  try { for (const r of (c.rooms || []).slice(0, 150)) add(r.no); } catch (e) { /* no rooms yet */ }   // last: the longest list is the one that gets cut to fit
  let s = 'Front desk: ' + out.join(', ');
  while (s.length > 380 && out.length) { out.pop(); s = 'Front desk: ' + out.join(', '); }
  return s;
}

// GET /voice/status: may the microphone button record for the AI PC? (hotel.js then asks the website: kind 'transcribeStatus')
export function statusTask() { return { status: 200, json: { ok: true, can: false }, task: { kind: 'voiceStatus' } }; }
// POST /voice/transcribe { audio }  (any signed-in login; hotel-core.js)
export function prepare(core, c, me, b, limited) {
  if (limited(core, 'voice:' + me.username, 20, 60e3)) throw err(429, 'Too many recordings this minute. Wait a moment.');
  const audio = b && typeof b.audio === 'string' ? b.audio : '';
  if (!audio) throw err(400, 'Record something first.');
  if (audio.length > MAX_B64) throw err(413, 'The recording is longer than 3 minutes. Record a shorter one.');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(audio) || audio.length % 4 || !audio.startsWith('UklGR')) throw err(400, 'The recording is not in the right format.');
  core.log(me.username, 'voice to text: sent a recording to the AI PC (not kept)');   // who and when: never the audio or the words
  return { status: 200, json: { ok: true }, task: { kind: 'transcribe', audio, hint: hintWords(core, c, me) } };
}
const failure = e => {
  if (e && e.off) return { ok: false, offline: true, error: 'The AI PC is off. Type instead.' };
  if (e && e.update) return { ok: false, error: 'The AI PC needs its program updated before it can turn voice into text. Type instead.' };
  if (e && e.code === 429) return { ok: false, error: e.message };
  return { ok: false, error: 'The AI could not turn that into text just now (' + clip(e && e.message, 120) + '). Try again or type.' };
};
export async function run(core, task, aiFn) {
  if (typeof aiFn !== 'function') return failure({ off: true });
  if (task.kind === 'voiceStatus') { try { const r = await aiFn('transcribeStatus', {}); return { ok: true, can: !!(r && r.can) }; } catch (e) { return { ok: true, can: false }; } }
  try { const r = await aiFn('transcribe', { audio: task.audio, hint: task.hint, lang: 'en' }); return { ok: true, text: clip(r && r.text, 20000).trim() }; }
  catch (e) { return failure(e); }
}
