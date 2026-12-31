// A small stand-in for cloud/src/rest.js, written from the accounts contract, so the Restaurant Desk web pages can be tested on their own.
// Made-up people and restaurants only. fake.call(user, method, path, body) -> { status, data }.
export function restFake() {
  let n = 0; const id = () => (++n).toString(16).padStart(20, '0'), now = Date.now();
  const F = { calls: [], mails: [], users: {}, asks: [], places: [], members: [], links: {}, info: { windows: { version: '0.3.0', bytes: 148000000 }, tablet: { version: '1.2', bytes: 1200000 } } };
  const err = (status, error) => ({ status, data: { error } }), ok = data => ({ status: 200, data });
  F.user = (user, o = {}) => { F.users[user] = { user, name: o.name || user, email: o.email || user, on: !!o.on, admin: !!o.admin }; return F.users[user]; };
  F.place = (owner, name, o = {}) => { const p = { id: id(), owner, name, status: 'active', note: '', created: now - 7200e3, linked: false, seen: 0, ver: '', devName: '', tz: 'America/Chicago', ...o }; F.places.push(p); F.members.push({ place: p.id, user: owner, role: 'owner' }); return p; };
  F.code = (code, devName, exp = Date.now() + 9e5) => { F.links[code] = { devName, exp }; };
  const role = (u, p) => (F.members.find(m => m.user === u && m.place === p) || {}).role;
  const seen = (u, p) => ({ id: p.id, name: p.name, role: role(u, p.id), status: p.status, linked: p.linked, seen: p.seen, ver: p.ver, devName: p.devName, tz: p.tz, everLinked: p.everLinked });
  const mine = u => F.places.filter(p => role(u, p.id)).map(p => seen(u, p));
  const canAdd = u => { const own = F.places.filter(p => p.owner === u); return !F.users[u].on ? 'no' : !own.length ? 'yes' : own.filter(p => p.status === 'pending').length >= 3 ? 'no' : 'ask'; };
  F.call = (u, method, url, b = {}) => {
    const [path, qs] = url.split('?'), q = new URLSearchParams(qs), me = F.users[u], k = method + ' ' + path; F.calls.push(k);
    if (!me) return err(401, 'Sign in first.');
    const p = F.places.find(x => x.id === (b.id || b.place || q.get('place'))), own = () => p && role(u, p.id) === 'owner';
    if (k === 'GET /api/me') return ok({ username: u, name: me.name, email: me.email, admin: me.admin });
    if (k === 'GET /restaurant/dl/info') return me.on ? ok(F.info) : err(403, 'Ask for access first.');
    if (k === 'POST /api/admin/apps') { if (!me.admin) return err(403, 'Owner only.'); F.users[b.username].on = !!b.apps.rest; F.asks = F.asks.filter(a => a.user !== b.username); return ok({ ok: true }); }
    if (k === 'GET /api/rest/me') return ok({ on: me.on, asked: F.asks.some(a => a.user === u), admin: me.admin, canAdd: canAdd(u), places: mine(u) });
    if (k === 'POST /api/rest/ask') { F.asks.push({ user: u, name: me.name, email: me.email, at: Date.now() }); return ok({ ok: true }); }
    if (k === 'POST /api/rest/place') { const c = canAdd(u); if (c === 'no') return err(403, 'You cannot add another restaurant right now.'); const x = F.place(u, b.name, { status: c === 'yes' ? 'active' : 'pending', note: b.note || '', created: Date.now() }); return ok({ id: x.id, status: x.status }); }
    if (k === 'POST /api/rest/admin/decide' || k === 'POST /api/rest/admin/status' || k === 'GET /api/rest/admin') {
      if (!me.admin) return err(403, 'Owner only.');
      if (k === 'GET /api/rest/admin') { const o = x => ({ id: x.id, name: x.name, note: x.note, owner: x.owner, ownerName: F.users[x.owner].name, status: x.status, created: x.created, linked: x.linked, seen: x.seen, ver: x.ver }); return ok({ asks: F.asks, pending: F.places.filter(x => x.status === 'pending').map(o), places: F.places.map(o) }); }
      p.status = b.status || (b.ok ? 'active' : 'denied'); return ok({ ok: true });
    }
    if (k === 'GET /api/rest/link') { const l = F.links[q.get('c')]; if (!l || l.exp < Date.now()) return err(404, 'This code is not right or has run out.'); return ok({ devName: l.devName, exp: l.exp, places: mine(u) }); }
    if (k === 'POST /api/rest/link') { const l = F.links[b.c]; if (!l) return err(404, 'This code is not right or has run out.'); if (!own()) return err(403, 'You cannot connect a PC to this restaurant.'); if (p.linked && !b.replace) return { status: 409, data: { error: 'This restaurant already has a PC.', code: 'replace' } }; Object.assign(p, { linked: true, devName: l.devName, seen: Date.now(), ver: '0.3.0' }); delete F.links[b.c]; return ok({ ok: true, place: { id: p.id, name: p.name } }); }
    if (!own()) return err(403, 'Only the owner of this restaurant can do that.');
    if (k === 'POST /api/rest/place/rename') { p.name = b.name; return ok({ ok: true }); }
    if (k === 'POST /api/rest/place/unlink') { Object.assign(p, { linked: false, devName: '' }); return ok({ ok: true }); }
    if (k === 'POST /api/rest/place/remove') { if (p.linked) return err(400, 'Disconnect the PC first.'); F.places.splice(F.places.indexOf(p), 1); return ok({ ok: true }); }
    if (k === 'GET /api/rest/members') return ok({ members: F.members.filter(m => m.place === p.id).map(m => ({ user: m.user, name: F.users[m.user].name, email: F.users[m.user].email, role: m.role })) });
    if (k === 'POST /api/rest/member') { if (b.remove) { F.members = F.members.filter(m => !(m.place === p.id && m.user === b.user)); return ok({ ok: true }); } const x = Object.values(F.users).find(y => y.email === b.email); if (!x) return err(404, 'Ask them to create a Trivedi account first.'); F.members.push({ place: p.id, user: x.user, role: b.role }); return ok({ ok: true }); }
    return err(404, 'Not found');
  };
  return F;
}
