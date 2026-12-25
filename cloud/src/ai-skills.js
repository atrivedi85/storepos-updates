// TrivediAI skills (Dec 24 2026): saved instructions a person writes once ("how we do month-end books") and TrivediAI follows when they fit.
// A skill is used when the person types /its-name, or when their message has the skill's name or one of its "use it when I say" phrases.
// Private to the login (table tai_skill), only words: a skill cannot run anything or give the AI a tool it does not already have.
export const SKILL_MAX = 30, NAME_MAX = 50, SAY_MAX = 200, TEXT_MAX = 4000, USE_MAX = 3;
export function skillInit(sql) { sql.exec('CREATE TABLE IF NOT EXISTS tai_skill(user TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, say TEXT NOT NULL, body TEXT NOT NULL, off INTEGER NOT NULL DEFAULT 0, made INTEGER NOT NULL, PRIMARY KEY(user, id))'); }
export const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, NAME_MAX);
const plain = s => ' ' + String(s || '').toLowerCase().replace(/\u2019/g, "'").replace(/[^a-z0-9/]+/g, ' ').trim() + ' ';
const rows = (sql, u) => sql.exec('SELECT id, name, say, body, off FROM tai_skill WHERE user=? ORDER BY name COLLATE NOCASE', u).toArray();
const show = r => ({ id: r.id, name: r.name, say: r.say, body: r.body, on: !r.off, slug: slug(r.name) });
export const skillList = (sql, u) => rows(sql, u).map(show);

/** The skills that fit this message (switched on, at most USE_MAX; a typed /name comes first). */
export function skillsFor(sql, u, text) {
  const all = rows(sql, u).filter(r => !r.off); if (!all.length) return [];
  const t = plain(text), typed = new Set((String(text || '').toLowerCase().match(/(?:^|\s)\/([a-z0-9-]+)/g) || []).map(x => x.trim().slice(1)));
  const hit = r => typed.has(slug(r.name)) ? 2 : [r.name, ...r.say.split(/[,\n;]/)].map(x => plain(x)).some(x => x.trim().length > 3 && t.includes(x)) ? 1 : 0;
  return all.map(r => [hit(r), r]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).slice(0, USE_MAX).map(x => show(x[1]));
}
/** The lines for the AI ('' when none fit). */
export const skillNote = list => list.map(s => '\n\nThe person\'s own skill "' + s.name + '" fits this message. Follow these instructions they wrote:\n' + s.body).join('');

export async function skillRoutes(sql, req, p, me, H) {
  const u = me.username, all = () => H.json(200, { ok: true, max: SKILL_MAX, skills: skillList(sql, u) });
  if (p === '/api/tai/skills' && req.method === 'GET') return all();
  if (req.method !== 'POST') return H.json(404, { error: 'Not found' });
  const b = await H.jbody(20000), id = /^[a-z0-9]{6,24}$/.test(String(b.id || '')) ? String(b.id) : '';
  if (p === '/api/tai/skills/delete') { sql.exec('DELETE FROM tai_skill WHERE user=? AND id=?', u, id); return all(); }
  if (p === '/api/tai/skills/switch') { sql.exec('UPDATE tai_skill SET off=? WHERE user=? AND id=?', b.on ? 0 : 1, u, id); return all(); }
  if (p !== '/api/tai/skills/save') return H.json(404, { error: 'Not found' });
  const one = (v, n) => String(v || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n), name = one(b.name, NAME_MAX), say = one(b.say, SAY_MAX), body = String(b.body || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
  if (!slug(name)) return H.json(400, { error: 'Give the skill a name.' });
  if (!body) return H.json(400, { error: 'Write what TrivediAI should do.' });
  if (body.length > TEXT_MAX) return H.json(400, { error: 'That is too long. Keep it under 4,000 letters.' });
  const have = rows(sql, u);
  if (have.some(r => r.id !== id && slug(r.name) === slug(name))) return H.json(400, { error: 'You already have a skill with that name.' });
  if (id) { if (!have.some(r => r.id === id)) return H.json(404, { error: 'That skill is gone.' }); sql.exec('UPDATE tai_skill SET name=?, say=?, body=? WHERE user=? AND id=?', name, say, body, u, id); return all(); }
  if (have.length >= SKILL_MAX) return H.json(400, { error: 'You can keep up to ' + SKILL_MAX + ' skills. Delete one first.' });
  sql.exec('INSERT INTO tai_skill(user,id,name,say,body,off,made) VALUES(?,?,?,?,?,0,?)', u, Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, say, body, Date.now());
  return all();
}
