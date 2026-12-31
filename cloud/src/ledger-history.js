// Ledger Desk: change history and automatic backups of each company's books (Dec 25 2026).
// Everything here stays locked: a backup is the same locked file the browser saved, and a history row is locked in the browser with the
// company's own key. The server adds only what it knows for sure itself: who saved it and when. No route changes or removes a history row.
//
// A company's key changes when somebody is taken off it (share/rekey). Older backups and rows stay locked with the key of their time ("gen");
// the browser that makes the new key sends the old one along, locked with the new one (keys.old = { gen: { iv, ct } }).
const DAY = 864e5, HOUR = 36e5;
const LOCAL = -6 * HOUR;                    // days are counted in US Central standard time: close enough to say "the last copy of a day"
const dayOf = t => Math.floor((t + LOCAL) / DAY), monthOf = t => new Date(t + LOCAL).toISOString().slice(0, 7);
export const SNAP_EVERY = 2 * HOUR, SNAP_MAX = 80, HIST_MAX = 20000, HIST_PAGE = 200;
const box = (b, max) => !!b && typeof b === 'object' && typeof b.iv === 'string' && /^[A-Za-z0-9+/=]{16}$/.test(b.iv) && typeof b.ct === 'string' && b.ct.length <= max && /^[A-Za-z0-9+/]+={0,2}$/.test(b.ct);
const savedAt = version => Number(String(version || '').split('-')[0]) || 0;
export const genOf = keys => Number(keys && keys.gen) || 0;

export function histInit(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS bk_snap(id INTEGER PRIMARY KEY AUTOINCREMENT, file TEXT NOT NULL, at INTEGER NOT NULL, gen INTEGER NOT NULL, size INTEGER, why TEXT);
    CREATE INDEX IF NOT EXISTS bk_snap_f ON bk_snap(file, at);
    CREATE TABLE IF NOT EXISTS bk_hist(id INTEGER PRIMARY KEY AUTOINCREMENT, file TEXT NOT NULL, at INTEGER NOT NULL, user TEXT NOT NULL, gen INTEGER NOT NULL, iv TEXT NOT NULL, ct TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS bk_hist_f ON bk_hist(file, id);`);
}

// Keep: everything of the last 2 days, then the last copy of each day for 35 days, then the last copy of each month for 13 months.
export function toDrop(snaps, now) {
  let kept = 0; const out = [], days = new Set(), months = new Set();
  snaps.slice().sort((a, b) => b.at - a.at).forEach(s => {
    const age = now - s.at, d = dayOf(s.at), m = monthOf(s.at);
    let keep = age <= 2 * DAY;
    if (!keep && age <= 35 * DAY) keep = !days.has(d);
    if (!keep && age <= 400 * DAY) keep = !months.has(m);
    if (kept >= SNAP_MAX) keep = false;
    if (keep) { kept++; days.add(d); months.add(m); } else out.push(s.id);
  });
  return out;
}

// Called before the saved books are replaced: keeps a copy of what is there now when it is time for one (or always, when `why` is given).
export function keepCopy(L, c, why, now = Date.now()) {
  const at = savedAt(c.version); if (!at) return 0;
  const last = L.one('SELECT MAX(at) t FROM bk_snap WHERE file=?', c.file).t || 0;
  if (last >= at) return 0;                                   // this very state is kept already
  if (!why && last && dayOf(at) === dayOf(now) && at - last < SNAP_EVERY) return 0;
  const text = L.getBlob('books:' + c.file); if (!text) return 0;
  const id = L.sql.exec('INSERT INTO bk_snap(file,at,gen,size,why) VALUES(?,?,?,?,?) RETURNING id', c.file, at, genOf(c.keys), text.length, why || '').one().id;
  L.putBlob('bksnap:' + id, text);
  for (const gone of toDrop(L.rows('SELECT id, at FROM bk_snap WHERE file=?', c.file), now)) {
    if (gone === id) continue;
    L.sql.exec('DELETE FROM blobs WHERE name=?', 'bksnap:' + gone); L.sql.exec('DELETE FROM bk_snap WHERE id=?', gone);
  }
  return id;
}

export const validHist = h => box(h, 6e5);
export function addHist(L, file, keys, user, h, now = Date.now()) {
  L.sql.exec('INSERT INTO bk_hist(file,at,user,gen,iv,ct) VALUES(?,?,?,?,?,?)', file, now, user, genOf(keys), h.iv, h.ct);
  L.sql.exec('DELETE FROM bk_hist WHERE file=? AND id <= COALESCE((SELECT id FROM bk_hist WHERE file=? ORDER BY id DESC LIMIT 1 OFFSET ?), 0)', file, file, HIST_MAX);
}

// The books sent by the page: the locked file itself (older pages), or { env, hist } with the locked list of what changed.
export function unpackSave(text) {
  let b; try { b = JSON.parse(text); } catch (e) { return { env: text, hist: null }; }
  return b && typeof b.env === 'string' ? { env: b.env, hist: validHist(b.hist) ? b.hist : null } : { env: text, hist: null };
}

// New company key: { gen, old } for the keys record. `sent` = the browser's { gen: box } of every older key it could open, locked with the new key.
export function nextKeys(keys, sent) {
  const gen = genOf(keys) + 1, old = {};
  for (let g = 0; g < gen; g++) { const b = sent && sent[g]; if (box(b, 200)) old[g] = { iv: b.iv, ct: b.ct }; }
  return { gen, old };
}

// The company is deleted: its backups and history go with it.
export function dropHistory(L, file) {
  L.sql.exec("DELETE FROM blobs WHERE name IN (SELECT 'bksnap:' || id FROM bk_snap WHERE file=?)", file);
  L.sql.exec('DELETE FROM bk_snap WHERE file=?', file); L.sql.exec('DELETE FROM bk_hist WHERE file=?', file);
}

export async function histUser(L, req, url, me, H) {
  const p = url.pathname, q = k => url.searchParams.get(k);
  if (p === '/api/books/backups' || p === '/api/books/backup' || p === '/api/books/history') {
    const post = req.method === 'POST', b = post ? await H.jbody() : null;
    const a = L.access(me, post ? b && b.file : q('file'));
    if (p === '/api/books/history') {
      if (post) return H.json(405, { error: 'Method not allowed.' });
      const before = Number(q('before')) || Number.MAX_SAFE_INTEGER, names = {};
      const name = u => names[u] || (names[u] = u === '-' ? 'A deleted login' : ((L.findUser(u) || {}).name || u));
      const rows = L.rows('SELECT id, at, user, gen, iv, ct FROM bk_hist WHERE file=? AND id<? ORDER BY id DESC LIMIT ?', a.file, before, HIST_PAGE + 1);
      return H.json(200, { rows: rows.slice(0, HIST_PAGE).map(r => ({ ...r, who: name(r.user), mine: r.user === me.username })), more: rows.length > HIST_PAGE, gen: genOf(a.keys), old: a.keys.old || {} });
    }
    if (a.role === 'view') return H.json(403, { error: 'You can only view this company.' });
    if (p === '/api/books/backups') return H.json(200, { list: L.rows('SELECT id, at, gen, size, why FROM bk_snap WHERE file=? ORDER BY at DESC', a.file), gen: genOf(a.keys), old: a.keys.old || {}, now: { at: savedAt(a.version) } });
    if (post) { const id = keepCopy(L, a, b.why === 'restore' ? 'restore' : 'hand'); return H.json(200, { ok: true, made: !!id }); }
    const s = L.one('SELECT id, at, gen FROM bk_snap WHERE file=? AND id=?', a.file, Number(q('id')) || 0), text = s && L.getBlob('bksnap:' + s.id);
    return text ? H.json(200, { ...s, text }) : H.json(404, { error: 'That backup is no longer here.' });
  }
  return null;
}
