// Hotel Desk: video calls between staff of one hotel (owner, Dec 5 2026). Screen: hotel/app/call.js. hotel-chat.js passes the call* ops here.
// The picture and sound go straight from one browser to the other (WebRTC); the server only helps the two find each other ("signalling")
// and never sees or keeps any of the call. One call per hotel at a time, between two people: the caller picks ONE person (owner, Dec 8 2026: was everyone who has Hotel Desk
// open), only that person rings and can answer. The call state lives in memory only (nothing is written to storage).
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const RING_MS = 45000, LIVE_MS = 4 * 3600e3, END_SHOW_MS = 12000, SIG_MAX = 30000, QUEUE_MAX = 200;
const OPS = ['callPeople', 'callStart', 'callPoll', 'callAnswer', 'callSignal', 'callEnd'];
export const isOp = n => OPS.includes(n);

function current(core, now) {
  const k = core._call; if (!k) return null;
  if (k.state === 'ring' && now - k.at > RING_MS) { k.state = 'end'; k.why = 'missed'; k.endAt = now; }
  if (k.state === 'live' && now - k.at > LIVE_MS) { k.state = 'end'; k.endAt = now; }
  if (k.state === 'end' && now - k.endAt > END_SHOW_MS) { core._call = null; return null; }
  return k;
}
const view = (k, u) => k ? { id: k.id, state: k.state, video: k.video, from: k.from.name, to: k.to ? k.to.name : '', mine: k.from.u === u, me: k.from.u === u || (k.to && k.to.u === u), why: k.why || '' } : null;
// For the chat's own count poll: is somebody ringing me right now?
export function ringFor(core, u, now) { const k = current(core, now); return k && k.state === 'ring' && k.from.u !== u && (!k.only || k.only === u) ? { id: k.id, from: k.from.name, video: k.video } : null; }   // a call rings only the person called (owner, Dec 8)

export function op(core, name, a, me, u, nameOf, now) {
  const ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } }); let k = current(core, now);
  if (name === 'callPoll') { const sig = k && k.sig[u] ? k.sig[u].splice(0) : []; return ok({ call: view(k, u), sig }); }
  // Owner, Dec 8 2026: a call rings ONE person, picked from the people who use Staff Chat (chatread), not everybody.
  if (name === 'callPeople') return ok({ people: core.rows('SELECT rowid id, user, name, at FROM chatread ORDER BY name').filter(x => x.user !== u).map(x => ({ id: x.id, name: x.name, at: x.at })) });
  if (name === 'callStart') {
    const to = core.one('SELECT user, name FROM chatread WHERE rowid=?', Number(a.to) || 0); if (!to || to.user === u) throw err(400, 'Pick who to call.');
    if (k && k.state !== 'end') throw err(409, k.from.u === u ? 'You are already calling.' : 'Another call is going on right now. Try again in a moment.');
    core._callN = (core._callN || 0) + 1; k = core._call = { id: now + '-' + core._callN, state: 'ring', video: a.video !== false, from: { u, name: nameOf(me) }, to: null, only: to.user, onlyName: to.name, at: now, sig: {} };
    return { ...ok({ call: view(k, u) }), task: { kind: 'push', act: 'send', from: nameOf(me), text: '📞 ' + (k.video ? 'Video call' : 'Call') + ': open Hotel Desk to answer', except: u, only: to.user, call: true } };
  }
  if (!k || k.id !== String(a.id || '')) throw err(404, 'That call has ended.');
  if (name === 'callAnswer') {
    if (k.state !== 'ring') throw err(409, k.state === 'live' ? clip(k.to.name, 60) + ' already answered.' : 'That call has ended.'); if (k.from.u === u) throw err(400, 'You cannot answer your own call.'); if (k.only && k.only !== u) throw err(403, 'This call is for ' + clip(k.onlyName, 60) + '.');
    k.state = 'live'; k.to = { u, name: nameOf(me) }; k.at = now; return ok({ call: view(k, u) });
  }
  if (name === 'callSignal') {
    if (k.state !== 'live' || (k.from.u !== u && k.to.u !== u)) throw err(403, 'You are not in this call.');
    const data = JSON.stringify(a.data || null); if (data.length > SIG_MAX) throw err(413, 'Too big.');
    const other = k.from.u === u ? k.to.u : k.from.u, q = k.sig[other] = k.sig[other] || []; if (q.length < QUEUE_MAX) q.push(JSON.parse(data)); return ok();
  }
  if (name === 'callEnd') {   // the caller, or either person once it is answered; somebody else pressing Decline only stops their own ringing (the screen does that)
    if (k.state !== 'end' && (k.from.u === u || (k.to && k.to.u === u))) { k.state = 'end'; k.endAt = now; k.why = a.why === 'busy' ? 'busy' : ''; }
    return ok({ call: view(k, u) });
  }
  throw err(400, 'Unknown action.');
}
