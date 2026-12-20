// Hotel Desk: the plain rules behind "keeps working offline" (Dec 20 2026). No screen code and no storage here, so the tests can run it in Node.
// Used by offline.js (the browser side) and hotel/test/hk.test.mjs. Rules in short:
//  - the device keeps a recent copy of the room board and today's lists (guest names yes; never card numbers, ID numbers, phone, e-mail, money);
//  - room-status changes made without internet wait in a queue: the newest change for a room wins, and the room's first "seen" time stamp stays,
//    so the server can tell whether somebody else changed the room meanwhile (then the server wins and the person is told);
//  - a damage report waits too (never merged).
(function (g) {
  'use strict';
  const SPEC = { dirty: { cond: 'D', stage: '' }, cleaning: { cond: 'D', stage: 'cleaning' }, clean: { cond: 'C', stage: '' }, inspected: { cond: 'C', stage: 'inspected' } };
  const WORD = { dirty: 'Dirty', cleaning: 'Cleaning', clean: 'Clean', inspected: 'Inspected' };
  const MAX_AGE = 72 * 36e5;   // a saved copy older than 3 days is not shown (it would only mislead)
  const statusOf = st => { st = st || {}; const d = st.cond === 'D'; return d ? (st.stage === 'cleaning' ? 'cleaning' : 'dirty') : (st.stage === 'inspected' ? 'inspected' : 'clean'); };
  // adds one change to the waiting list (returns a new list)
  function mergeQueue(q, item) {
    q = (q || []).slice();
    if (item.kind !== 'mark') { q.push(item); return q; }
    const i = q.findIndex(x => x.kind === 'mark' && x.room === item.room); let it = { ...item };
    if (i >= 0) { it.seen = q[i].seen; it.base = q[i].base; q.splice(i, 1); }
    if (it.status === it.base) return q;   // back where it started: nothing to send
    q.push(it); return q;
  }
  const pending = q => (q || []).length;
  const pendingText = n => n > 0 ? n + (n === 1 ? ' change' : ' changes') + ' waiting to send' : '';
  function applyToRoomstate(rs, q) {
    const out = {}; for (const k of Object.keys(rs || {})) out[k] = { ...rs[k] };
    for (const x of q || []) if (x.kind === 'mark' && SPEC[x.status]) out[x.room] = { ...(out[x.room] || {}), cond: SPEC[x.status].cond, stage: SPEC[x.status].stage, queued: true };
    return out;
  }
  const timeText = ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');
  const savedText = timeText;
  const bannerText = (savedAt, n) => 'Offline — showing the last saved copy from ' + savedText(savedAt) + (n > 0 ? ' · ' + pendingText(n) : '');
  const conflictText = (newer, wanted) => 'Room ' + newer.room + ': ' + (newer.by || 'Someone') + ' already changed it to ' + (WORD[newer.status] || newer.status) + ' at ' + timeText(newer.at) + ', so that was kept. Your change to ' + (WORD[wanted] || wanted) + ' was not saved.';
  const fresh = (snap, now) => !!snap && (now - snap.savedAt) <= MAX_AGE;
  const pick = (o, keys) => { const r = {}; for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; };
  // The housekeeping login gets the full /state from the server (owner's choice), but the copy kept on the PHONE is trimmed: rooms, room state, who is in
  // a room (a number only: no names, phone, money). The housekeeping screen needs nothing else.
  const KEEP_CFG = ['name', 'address', 'phone', 'bdate', 'rooms', 'housekeepers', 'checkoutTime', 'checkinTime', 'cleanSchedules', 'woReasons', 'wifiOn'];
  function deviceCopy(S) {
    const st = S || {}, c = st.config || {}, cfg = {}; for (const k of KEEP_CFG) if (c[k] !== undefined) cfg[k] = c[k];
    cfg.rooms = (c.rooms || []).map(r => pick(r, ['no', 'type', 'floor', 'sched', 'nosmoke', 'accessible', 'rentLast', 'connects']));
    cfg.types = (c.types || []).map(t => ({ code: t.code, name: t.name }));
    const bd = c.bdate || '', res = (st.res || []).filter(r => ['inhouse', 'reserved'].includes(r.status) || (r.status === 'out' && r.depart >= bd)).map(r => ({ id: r.id, room: r.room || '', status: r.status, arrive: r.arrive, depart: r.depart, dayUse: !!r.dayUse, crib: !!r.crib, rollaway: !!r.rollaway, type: r.type, last: r.last || '', first: r.first || '' }));   // owner (Dec 20 2026): housekeepers see guest names offline too, as they do online
    return { ...st, config: cfg, res, bal: {}, stats: null, companies: [], arBal: {}, groups: [], members: [], shift: null, lostfound: [], brand: { name: (st.brand || {}).name || '' }, rewards: { enabled: false }, repTop: [], reportCat: [], notify: undefined, hkDmg: undefined };
  }
  function slim(S, now) {
    const role = (S.me || {}).role;
    if (role === 'hk' || role === 'hks') return { v: 1, savedAt: now, role, full: deviceCopy(S) };
    return { v: 1, savedAt: now, role, hotel: pick(S.config || {}, ['name', 'bdate']), me: pick(S.me || {}, ['name', 'email', 'role']),
      rooms: ((S.config || {}).rooms || []).map(r => pick(r, ['no', 'type', 'floor'])),
      roomstate: Object.fromEntries(Object.entries(S.roomstate || {}).map(([k, v]) => [k, pick(v, ['cond', 'stage', 'dnd', 'note', 'markAt', 'markBy'])])),
      blocks: (S.blocks || []).map(b => pick(b, ['room', 'start', 'end', 'reason'])),
      res: (S.res || []).filter(r => ['inhouse', 'reserved'].includes(r.status) || (r.status === 'out' && r.depart >= (S.config || {}).bdate)).map(r => pick(r, ['id', 'last', 'first', 'room', 'type', 'status', 'arrive', 'depart', 'adults', 'children', 'dayUse', 'vip', 'crib', 'rollaway'])) };
  }
  const api = { deviceCopy, SPEC, WORD, MAX_AGE, statusOf, mergeQueue, pending, pendingText, applyToRoomstate, savedText, bannerText, conflictText, fresh, slim };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else g.HDOff = api;
})(typeof window !== 'undefined' ? window : globalThis);
