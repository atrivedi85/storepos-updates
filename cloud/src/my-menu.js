// "My menu" in Ledger Desk: each person's own order of the left-hand menu, kept with his other settings (usettings) so it is the same
// in every company and on every device. It holds menu ids only, never anything from the books. The page is ledger/app/mymenu.js.
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;

const only = (o, keys) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every(k => keys.includes(k));
const ids = (a, max) => Array.isArray(a) && a.length <= max && a.every(x => typeof x === 'string' && ID.test(x)) && new Set(a).size === a.length;

// The menu as it is stored, or null when what was sent is not exactly the known shape.
export function cleanMenu(m) {
  if (!only(m, ['v', 'groups', 'hidden']) || m.v !== 1 || !Array.isArray(m.groups) || !m.groups.length || m.groups.length > 20) return null;
  if (!m.groups.every(g => only(g, ['id', 'items']) && typeof g.id === 'string' && ID.test(g.id) && ids(g.items, 100))) return null;
  const all = m.groups.flatMap(g => g.items);
  if (!ids(m.groups.map(g => g.id), 20) || !ids(all, 100) || !ids(m.hidden, 100) || m.hidden.includes('settings')) return null;
  return { v: 1, groups: m.groups.map(g => ({ id: g.id, items: g.items })), hidden: m.hidden };
}

export async function myMenu(L, req, p, me, H) {
  if (p !== '/api/me/menu') return null;
  if (req.method === 'GET') return H.json(200, { menu: L.usettings(me).menu || null });
  if (req.method !== 'POST') return null;
  const b = await H.jbody(8000);
  if (!only(b, ['menu']) || b.menu === undefined) return H.json(400, { error: 'Bad menu' });
  const menu = b.menu === null ? null : cleanMenu(b.menu);
  if (b.menu !== null && !menu) return H.json(400, { error: 'Bad menu' });
  L.setUsettings(me, { menu });   // null = the usual order
  return H.json(200, { ok: true });
}
