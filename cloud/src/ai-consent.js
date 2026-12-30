// "Use the AI computer for my documents" (Dec 21 2026). The AI computer is run by the site owner, so nothing about a company goes to
// it unless that person said yes for that company. Also: the site owner may teach the AI computer from a company that someone else
// shared with him only if that company's owner turned it on, and the company's owner can have what was learned deleted.
const RELAY = /^\/api\/ai\/(categorize|ask|check|explain|review|document|statement-page|transcribe)$/;
export const OFF_TEXT = 'AI is turned off for this company. Turn it on in Company & Backup.';

export function aiConsentInit(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS doc_ai_train(file TEXT PRIMARY KEY, ok INTEGER NOT NULL DEFAULT 0, sent INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS doc_ai_forget(id INTEGER PRIMARY KEY AUTOINCREMENT, file TEXT NOT NULL, company TEXT NOT NULL DEFAULT '')`);
}
export const mayUse = (L, user, file) => (L.usettings(user).ai || {})[file] === true;
// The separate yes for typing payee names into an internet search (payee-lookup.js, Dec 22 2026). Off until that person says yes.
export const mayWeb = (L, user, file) => (L.usettings(user).aiweb || {})[file] === true;
export const WEB_OFF_TEXT = 'Internet look-up is off for this company. Turn it on in Company & Backup.';
const train = (L, file) => L.one('SELECT ok, sent FROM doc_ai_train WHERE file=?', file) || { ok: 0, sent: 0 };

// Asks the AI computer to drop what it learned. Kept in the list until it says it is done (it may be off).
export async function flushForget(L) {
  if (L.forgetting || !L.aiSocket()) return;
  L.forgetting = true;
  try {
    for (const r of L.rows('SELECT id, file, company FROM doc_ai_forget ORDER BY id')) {
      try { await L.aiCall('/api/ai/train-forget', { company: r.company, file: r.file }, 60e3); } catch (e) { break; }   // off, busy or an old program: tried again later
      L.sql.exec('DELETE FROM doc_ai_forget WHERE id=?', r.id);
    }
  } finally { L.forgetting = false; }
}
// A company is gone (deleted, or its owner's account was): forget what was learned from it.
export function forgetCompany(L, file, company = '') {
  if (train(L, file).sent) L.sql.exec('INSERT INTO doc_ai_forget(file, company) VALUES(?,?)', file, String(company).slice(0, 80));
  L.sql.exec('DELETE FROM doc_ai_train WHERE file=?', file);
}

// Stops an AI request for a company this person has not said yes for. The browser names the company in x-ld-co.
export function aiGate(L, req, p, me, H) {
  if (req.method !== 'POST' || !RELAY.test(p)) return null;
  const file = req.headers.get('x-ld-co') || '';
  let ok = false;
  if (file) { L.access(me, file, { allowNew: true }); ok = mayUse(L, me, file); }
  return ok ? null : H.json(403, { error: OFF_TEXT, aiOff: true });
}
// Teaching the AI computer from a company's books (site owner only; the caller checks that).
export function trainAllowed(L, me, file) {
  if (!file) return 'Reload Ledger Desk and try again.';
  const a = L.access(me, file);
  if (!mayUse(L, me, file)) return OFF_TEXT;
  if (a.role !== 'owner' && !train(L, file).ok) return 'This is someone else\'s company. Its owner has to allow teaching the AI computer first (in their Ledger Desk, under Company & Backup). It is off unless they turn it on.';
  return '';
}
export const trained = (L, file) => L.sql.exec('INSERT INTO doc_ai_train(file, ok, sent) VALUES(?,0,1) ON CONFLICT(file) DO UPDATE SET sent=1', file);

export async function aiConsentUser(L, req, url, me, H) {
  const p = url.pathname;
  if (p === '/api/me/ai-use') {
    const post = req.method === 'POST', b = post ? await H.jbody(2000) : {};
    const file = String((post ? b.file : url.searchParams.get('file')) || ''), a = L.access(me, file, { allowNew: true });
    if (post) {   // { on } = the AI computer, { lookup } = the internet look-up; either or both
      if (b.lookup !== undefined) L.setUsettings(me, { aiweb: { ...(L.usettings(me).aiweb || {}), [file]: b.lookup === true } });
      // Dec 30 2026: "Let TrivediAI ask questions about this company" (ledger/app/taibooks.js). Its own yes; it never changes the two above.
      if (b.tai !== undefined) L.setUsettings(me, { tai: { ...(L.usettings(me).tai || {}), [file]: b.tai === true } });
      if ((b.lookup === undefined && b.tai === undefined) || b.on !== undefined) L.setUsettings(me, { ai: { ...(L.usettings(me).ai || {}), [file]: b.on === true } });
      if ((!mayUse(L, me, file) || !mayWeb(L, me, file)) && L.payee) L.payee.stopFor(me.username, file);
    }
    const use = (L.usettings(me).ai || {})[file], lookup = (L.usettings(me).aiweb || {})[file], t = train(L, file);
    const withSiteOwner = Object.keys((a.keys && a.keys.members) || {}).some(n => n !== a.owner && (L.findUser(n) || {}).admin);
    const tai = (L.usettings(me).tai || {})[file];
    return H.json(200, { use: use === undefined ? null : !!use, lookup: lookup === undefined ? null : !!lookup, tai: tai === undefined ? null : !!tai, role: a.role, trainOk: !!t.ok, taught: !!t.sent, askTrain: a.role === 'owner' && !me.admin && (withSiteOwner || !!t.ok || !!t.sent) });
  }
  if ((p === '/api/companies/ai-training' || p === '/api/companies/ai-forget') && req.method === 'POST') {
    const b = await H.jbody(2000), a = L.access(me, String(b.file || ''));
    if (a.role !== 'owner') return H.json(403, { error: 'Only the company\'s owner can decide this.' });
    if (p === '/api/companies/ai-training') {
      L.sql.exec('INSERT INTO doc_ai_train(file, ok) VALUES(?,?) ON CONFLICT(file) DO UPDATE SET ok=excluded.ok', a.file, b.ok === true ? 1 : 0);
      L.log(me.username, b.ok === true ? 'allowed' : 'stopped', 'teaching the AI computer from a company');
      return H.json(200, { ok: true });
    }
    L.sql.exec('INSERT INTO doc_ai_forget(file, company) VALUES(?,?)', a.file, String(b.company || '').slice(0, 80));
    L.sql.exec('UPDATE doc_ai_train SET ok=0, sent=0 WHERE file=?', a.file);
    await flushForget(L);
    return H.json(200, { ok: true, waiting: !!L.one('SELECT 1 x FROM doc_ai_forget WHERE file=?', a.file) });
  }
  return null;
}
