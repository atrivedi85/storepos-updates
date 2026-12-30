// Ledger Desk "Snap receipt" (owner, Dec 29 2026): a photo taken without unlocking the books waits here until the books are opened.
// The phone locks each photo with a new key, and that key with the PERSON's own public key (ledger/app/snap.js). Only that person's password opens the
// matching private key, so nobody else, the website included, can look at a photo while it waits. Each person sees only what they sent themselves.
//   POST /api/snap?file=  { key, iv, ct } -> { id }     GET /api/snap?id= -> { id, file, at, key, iv, ct }
//   GET  /api/snap/list -> { list: [{ id, file, at }] }  POST /api/snap/delete { ids } -> { removed }
export const SNAP_MAX = 200, SNAP_BYTES = 8e6;
const table = L => L.sql.exec('CREATE TABLE IF NOT EXISTS ld_snaps(id TEXT PRIMARY KEY, user TEXT NOT NULL, file TEXT NOT NULL, at INTEGER NOT NULL)');
const isId = x => typeof x === 'string' && /^[a-f0-9]{24}$/.test(x);
function drop(L, where, ...p) {
  table(L);
  L.sql.exec("DELETE FROM blobs WHERE name IN (SELECT 'snap:' || id FROM ld_snaps WHERE " + where + ')', ...p);
  L.sql.exec('DELETE FROM ld_snaps WHERE ' + where, ...p);
}
export const dropSnapsOfCompany = (L, file) => drop(L, 'file=?', file);
export const dropSnapsOfUser = (L, user) => drop(L, 'user=?', user);
const canAdd = (L, me, file) => { try { return L.access(me, file).role !== 'view'; } catch (e) { return false; } };

export async function snapUser(L, req, url, me, H) {
  const p = url.pathname, post = req.method === 'POST';
  if (p !== '/api/snap' && p !== '/api/snap/list' && p !== '/api/snap/delete') return null;
  table(L);
  if (p === '/api/snap/list') {   // only companies this person can still add to
    const ok = {};
    const list = L.rows('SELECT id, file, at FROM ld_snaps WHERE user=? ORDER BY at, id', me.username).filter(x => (x.file in ok ? ok[x.file] : (ok[x.file] = canAdd(L, me, x.file))));
    return H.json(200, { list });
  }
  if (p === '/api/snap/delete') {
    if (!post) return H.json(405, { error: 'Method not allowed.' });
    const b = await H.jbody(), ids = b && Array.isArray(b.ids) ? b.ids.filter(isId).slice(0, SNAP_MAX) : []; let removed = 0;
    for (const id of ids) if (L.one('SELECT 1 x FROM ld_snaps WHERE id=? AND user=?', id, me.username)) { drop(L, 'id=?', id); removed++; }
    return H.json(200, { ok: true, removed });
  }
  if (!post) {
    const id = url.searchParams.get('id') || '', r = isId(id) && L.one('SELECT id, file, at FROM ld_snaps WHERE id=? AND user=?', id, me.username);
    const text = r && canAdd(L, me, r.file) ? L.getBlob('snap:' + id) : null;
    return text ? H.json(200, Object.assign({ id, file: r.file, at: r.at }, JSON.parse(text))) : H.json(404, { error: 'That photo is not waiting any more.' });
  }
  const file = url.searchParams.get('file') || '', b = await H.jbody(SNAP_BYTES);
  if (L.access(me, file).role === 'view') return H.json(403, { error: 'You can only view this company. The photo was not sent.' });
  const b64 = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max && /^[A-Za-z0-9+/]+={0,2}$/.test(v);
  if (!b || !b64(b.key, 300, 1200) || !b64(b.iv, 16, 16) || !b64(b.ct, 40, SNAP_BYTES)) return H.json(400, { error: 'Only locked photos can be sent.' });
  // the phone sends the same photo again when it never heard the answer: it is kept once
  if (b.id !== undefined && !isId(b.id)) return H.json(400, { error: 'Bad photo id.' });
  if (b.id && L.one('SELECT 1 x FROM ld_snaps WHERE id=?', b.id)) return L.one('SELECT 1 x FROM ld_snaps WHERE id=? AND user=?', b.id, me.username) ? H.json(200, { id: b.id, had: true }) : H.json(400, { error: 'Bad photo id.' });
  if (L.one('SELECT COUNT(*) n FROM ld_snaps WHERE user=?', me.username).n >= SNAP_MAX) return H.json(409, { error: 'You have ' + SNAP_MAX + ' photos waiting. Open Ledger Desk so it can file them first.' });
  const id = b.id || H.rnd(12).toString('hex');
  L.ctx.storage.transactionSync(() => { L.putBlob('snap:' + id, JSON.stringify({ key: b.key, iv: b.iv, ct: b.ct })); L.sql.exec('INSERT INTO ld_snaps(id,user,file,at) VALUES(?,?,?,?)', id, me.username, file, Date.now()); });
  return H.json(200, { id });
}
