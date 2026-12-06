// Number Hop Math (trivedipos.com/math): a kids' math game with a class leaderboard.
// Runs inside the Ledger Durable Object, so it uses the same Trivedi account sign-in.
// Who can play: any signed-in login that can use Ledger Desk (not "Store POS only" logins). Owner can remove names.
// Each account holds its own kids (math_kids: name + grade). A kid plays only their own grade; scores are ranked per grade.
// Table math_scores keeps one row per finished round (newest 5000 kept); nkey = 'k' + kid id.

export function mathInit(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS math_scores(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, user TEXT NOT NULL,
    name TEXT NOT NULL, nkey TEXT NOT NULL, grade INTEGER NOT NULL, topic TEXT NOT NULL, points INTEGER NOT NULL, correct INTEGER NOT NULL, secs INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS math_kids(id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, name TEXT NOT NULL, grade INTEGER NOT NULL, at INTEGER NOT NULL)`);
}

const TOPICS = {
  4: ['mix', 'mul', 'div', 'facts', 'add', 'sub', 'frac', 'round', 'dec'],
  5: ['mix', 'mul', 'div', 'dec', 'pow', 'frac', 'vol', 'ops', 'round'],
  6: ['mix', 'mul', 'div', 'int', 'dec', 'pct', 'exp', 'ops', 'ratio', 'rate'],
};
const cleanName = s => String(s || '').replace(/[^A-Za-z0-9 .'\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);

export async function mathUser(L, req, p, me, H) {
  if (!p.startsWith('/api/math/')) return null;
  const j = H.json;
  if (me.posOnly) return j(403, { error: 'This login can\'t use the math game. Ask the owner to turn on Ledger Desk for it.' });

  if (p === '/api/math/scores' && req.method === 'GET') {
    const rows = L.rows('SELECT id, at, name, nkey, grade, topic, points, correct, user FROM math_scores ORDER BY id DESC LIMIT 3000');
    const kids = L.rows('SELECT id, name, grade FROM math_kids WHERE user=? ORDER BY name', me.username);
    return j(200, { admin: !!me.admin, me: me.name || me.username, kids, scores: rows.map(r => ({ id: r.id, at: r.at, name: r.name, key: r.nkey, grade: r.grade, topic: r.topic, points: r.points, correct: r.correct, mine: r.user === me.username })) });
  }

  if (p === '/api/math/kid' && req.method === 'POST') {   // add a kid to this account
    const b = await H.jbody(2000), name = cleanName(b.name), grade = Number(b.grade);
    if (name.length < 2) return j(400, { error: 'Please type the kid\'s name (at least 2 letters).' });
    if (!TOPICS[grade]) return j(400, { error: 'Pick 4th, 5th or 6th grade.' });
    const mine = L.rows('SELECT name FROM math_kids WHERE user=?', me.username);
    if (mine.length >= 40) return j(400, { error: 'This account already has 40 kids.' });
    if (mine.some(k => k.name.toLowerCase() === name.toLowerCase())) return j(400, { error: 'There is already a kid with that name on this account.' });
    L.sql.exec('INSERT INTO math_kids(user,name,grade,at) VALUES(?,?,?,?)', me.username, name, grade, H.now());
    return j(200, { ok: true, id: L.one('SELECT MAX(id) id FROM math_kids WHERE user=?', me.username).id });
  }
  if (p === '/api/math/kid/remove' && req.method === 'POST') {   // remove one of this account's kids (and their scores)
    const b = await H.jbody(2000), id = Number(b.id), k = L.one('SELECT id FROM math_kids WHERE id=? AND user=?', id, me.username);
    if (!k) return j(404, { error: 'No such kid on this account.' });
    L.sql.exec('DELETE FROM math_kids WHERE id=?', id); L.sql.exec('DELETE FROM math_scores WHERE nkey=?', 'k' + id);
    return j(200, { ok: true });
  }

  if (p === '/api/math/score' && req.method === 'POST') {
    const b = await H.jbody(4000);
    const kid = L.one('SELECT id, name, grade FROM math_kids WHERE id=? AND user=?', Number(b.kid), me.username);
    if (!kid) return j(400, { error: 'Pick who is playing first.' });
    const name = kid.name, grade = kid.grade, topic = String(b.topic || '');
    const points = Math.round(Number(b.points)), correct = Math.round(Number(b.correct)), secs = Math.round(Number(b.secs));
    if (!TOPICS[grade] || !TOPICS[grade].includes(topic)) return j(400, { error: 'Unknown grade or topic.' });
    // 10 questions, at most 150 points each; a round takes real time (at least about 2 seconds a question)
    if (!(correct >= 0 && correct <= 10) || !(points >= 0 && points <= 1500) || points > correct * 150 + (10 - correct) * 30 || !(secs >= 15 && secs <= 7200)) return j(400, { error: 'That score does not look right.' });
    const t = H.now();
    const recent = L.one('SELECT COUNT(*) n FROM math_scores WHERE user=? AND at>?', me.username, t - 60e3).n;
    if (recent >= 4) return j(429, { error: 'Slow down a little and try again in a minute.' });
    L.sql.exec('INSERT INTO math_scores(at,user,name,nkey,grade,topic,points,correct,secs) VALUES(?,?,?,?,?,?,?,?,?)', t, me.username, name, 'k' + kid.id, grade, topic, points, correct, secs);
    L.sql.exec('DELETE FROM math_scores WHERE id < (SELECT MAX(id) - 5000 FROM math_scores)');
    return j(200, { ok: true });
  }

  if (p === '/api/math/remove' && req.method === 'POST') {
    if (!me.admin) return j(403, { error: 'Only the owner can remove names.' });
    const b = await H.jbody(2000), key = String(b.key || '').replace(/[^a-z0-9]/g, '').slice(0, 20), grade = Number(b.grade);
    if (!key || !TOPICS[grade]) return j(400, { error: 'Bad request' });
    L.sql.exec('DELETE FROM math_scores WHERE nkey=? AND grade=?', key, grade);
    L.log(me.username, 'removed math player', key, 'grade', grade);
    return j(200, { ok: true });
  }
  return j(404, { error: 'Not found' });
}
