// Hotel Desk: "Setup help until the hotel goes live". The master's ONLY way into a private hotel besides the owner's support visit.
// While the hotel is being set up and its owner has setup help on, the master may use the set-up chat (hotel-setupchat.js) for it:
// rooms, room types, prices, taxes, address and phone. He does not open the hotel, and everything else is refused.
//
//   - Who and when: hotel-dir.js /master/setupVisit says yes or no for EVERY request (master sign-in, private hotel, owner's switch,
//     not live or inside the owner's 30 days). hotel.js (kind 'setup') only then calls handle() here.
//   - What: the ALLOW list below. Anything else, including anything added to Hotel Desk later, is refused.
//   - Answers carry setup data only. A room with a guest or reservation is only "cannot be changed from here. Ask the hotel."
//   - The owner sees every saved change: Change History ("Support (setup help)"), a line under Support visits, and a bell alert.
import { runAny } from './hotel-ai.js';

export const ALLOW = { method: 'POST', path: '/op', op: 'setupChat', acts: new Set(['state', 'photo', 'read', 'apply', 'undo']) };
export const ONLY_SETUP = 'Setup help can only set up rooms, prices, taxes, address and phone. Only the hotel\'s own people can do that.';
export const LIVE_NOW = 'This hotel is live: setup help is closed.';
const WRONG = 'Something went wrong on the server.';
// what of a set-up chat message is passed on: no PIN, no "yes, go ahead" answers, nothing else
const FIELDS = ['act', 'text', 'changes', 'answers', 'ask', 'step', 'last', 'list', 'image', 'way', 'twice', 'consent', 'stamp', 'id'];

// Has a reservation (or check-in) ever been saved here? Once seen it is remembered, also if the stay is deleted later.
function hadStay(core) {
  if (core.kv('hadStay', false)) return true;
  if (!core.one('SELECT 1 AS x FROM res LIMIT 1')) return false;
  core.setKv('hadStay', true); return true;
}
// After every request to a private hotel (hotel.js): the first reservation or check-in makes it live. The directory is told once.
export async function noteLive(core, hotel, dirCall) {
  try {
    if (!core || !hotel || !hotel.private || core.kv('liveTold', false) || !hadStay(core)) return;
    const r = await dirCall('/internal/private/live', 'POST', { hotel: hotel.id }); if (r.status === 200) core.setKv('liveTold', true);
  } catch (e) { /* told at the next request; a setup visit checks the hotel itself, so it is closed all the same */ }
}

// "26 rooms, prices, taxes" : what is different between two setups ('' = nothing)
export function whatChanged(a, b) {
  const by = (l, k) => new Map((l || []).map(x => [x[k], JSON.stringify(x)])), diff = (x, y) => [...new Set([...x.keys(), ...y.keys()])].filter(k => x.get(k) !== y.get(k));
  const parts = [], rooms = diff(by(a.rooms, 'no'), by(b.rooms, 'no')).length; if (rooms) parts.push(rooms + (rooms === 1 ? ' room' : ' rooms'));
  if (diff(by(a.types, 'code'), by(b.types, 'code')).length) parts.push('room types and prices');
  if (diff(by(a.taxes, 'code'), by(b.taxes, 'code')).length) parts.push('taxes');
  if (['address', 'city', 'state', 'zip'].some(k => (a[k] || '') !== (b[k] || ''))) parts.push('address');
  if ((a.phone || '') !== (b.phone || '')) parts.push('phone');
  return parts.join(', ');
}

// req = { method, path, query, body, me (the directory's "Support (setup help)"), hotel (with .setup), origin } -> { status, json }
// io = { dirCall, ai(kind, body), fetchFn }
export async function handle(core, req, io) {
  const no = (status, error) => ({ status, json: { error } });
  try {
    const b = req.body || {}, a = b.a && typeof b.a === 'object' ? b.a : {};
    if (!(req.me && req.me.master && req.hotel && req.hotel.private && req.hotel.setup && req.hotel.setup.open)) return no(403, ONLY_SETUP);
    if (!(req.method === ALLOW.method && req.path === ALLOW.path && b.op === ALLOW.op && ALLOW.acts.has(a.act))) return no(403, ONLY_SETUP);
    if (!req.hotel.setup.live && hadStay(core)) { core.setKv('liveTold', false); await noteLive(core, req.hotel, io.dirCall); return no(403, LIVE_NOW); }   // the hotel knows first: tell the directory (again)
    const clean = Object.fromEntries(FIELDS.filter(k => a[k] !== undefined).map(k => [k, a[k]]));
    const visit = { method: 'POST', path: '/op', query: {}, body: { op: 'setupChat', a: clean }, me: { ...req.me }, hotel: req.hotel, origin: req.origin, setupVisit: true };
    core.firstConfig(visit); const before = core.cfg();
    const r = core.handle(visit);
    if (r.status >= 500) return no(500, WRONG);
    if (r.status !== 200) return no(r.status, r.json.error);
    let json = r.json;
    if (r.task && r.task.kind === 'setupChat') {
      // the picture is the master's own, so the AI computer reads it also when the hotel has not allowed the AI; the hotel's own data goes only if it has
      const ai = async (kind, body) => { if (kind === 'list' || kind === 'listStatus' || (kind === 'vision' && r.task.image) || (kind === 'text' && req.hotel.aiOk)) return io.ai(kind, body); const e = new Error('The AI is off for this hotel.'); e.off = true; throw e; };
      try { json = { ...json, ...(await runAny(core, r.task, io.fetchFn, ai)) }; } catch (e) { return no(502, 'The AI computer did not answer. Try again.'); }
    }
    const undone = clean.act === 'undo' && json.undone;
    if ((undone || (clean.act === 'apply' && json.saved && !json.changed))) {
      const what = whatChanged(before, core.cfg());
      if (what) {
        const verb = undone ? 'undid a change to your setup: ' : 'changed your setup: ';
        core.note('alerts', 'Support', 'setlog', 'Support ' + verb + what);
        try { await io.dirCall('/internal/private/setupchange', 'POST', { hotel: req.hotel.id, text: verb + what }); } catch (e) { /* Change History and the bell have it */ }
      }
    }
    return { status: 200, json };
  } catch (e) { return no(typeof e.code === 'number' ? e.code : 500, typeof e.code === 'number' ? e.message : WRONG); }
}