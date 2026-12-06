// Number Hop Math (trivedipos.com/math): a kids' math game for 4th, 5th and 6th grade, with a leaderboard per grade.
// Runs inside the Ledger Durable Object, so parents use their Trivedi account (switch: apps.math).
// - Each account holds its own kids (math_kids: name + grade). A kid plays only their own grade; scores are ranked per grade.
// - Kid code (Dec 2026): the parent makes a code per kid; the kid types it on any device (no e-mail) and gets a kid-only session
//   (cookie mk_s) that can play, shop and save rounds for that one kid, nothing else.
// - Skills: every topic is a skill, grouped by its Indiana Academic Standards area. Each round sends what happened per question,
//   so skills are "needs help" / "practicing" / "mastered" (last 10 answers) and the parent sees a report.
// - Game: game minutes for the Games room (free minutes per day set by the parent + 5 per 5 questions), coins and XP per round, levels open new worlds, a shop of pets and hats, goals with a reward (set by the parent), cheers.
// Tables: math_scores (one row per round, newest 5000), math_kids (+ data JSON, code), math_skill, math_days, math_ksess.

export function mathInit(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS math_scores(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, user TEXT NOT NULL,
    name TEXT NOT NULL, nkey TEXT NOT NULL, grade INTEGER NOT NULL, topic TEXT NOT NULL, points INTEGER NOT NULL, correct INTEGER NOT NULL, secs INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS math_kids(id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, name TEXT NOT NULL, grade INTEGER NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS math_skill(kid INTEGER NOT NULL, skill TEXT NOT NULL, n INTEGER NOT NULL, ok INTEGER NOT NULL, recent TEXT NOT NULL, last INTEGER NOT NULL, PRIMARY KEY(kid, skill));
    CREATE TABLE IF NOT EXISTS math_days(kid INTEGER NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, ok INTEGER NOT NULL, PRIMARY KEY(kid, day));
    CREATE TABLE IF NOT EXISTS math_ksess(h TEXT PRIMARY KEY, kid INTEGER NOT NULL, exp INTEGER NOT NULL)`);
  for (const c of ['data TEXT', 'code TEXT']) { try { sql.exec('ALTER TABLE math_kids ADD COLUMN ' + c); } catch (e) { /* already there */ } }
}

// Topics (= skills) per grade, with their Indiana Academic Standards area (2023 standards; area names only)
const AREA = { NS: 'Number Sense', CA: 'Computation and Algebraic Thinking', C: 'Computation', AF: 'Algebra and Functions', G: 'Geometry', M: 'Measurement', GM: 'Geometry and Measurement' };
export const SKILLS = {
  4: { mul: ['Multiplying', 'CA'], div: ['Dividing', 'CA'], facts: ['Times tables', 'CA'], add: ['Big adding', 'CA'], sub: ['Big subtracting', 'CA'], frac: ['Fraction of a number', 'NS'], round: ['Rounding', 'NS'], dec: ['Decimals (tenths)', 'NS'] },
  5: { mul: ['Multiplying', 'CA'], div: ['Dividing', 'CA'], dec: ['Decimals', 'CA'], pow: ['Times and ÷ by 10, 100, 1000', 'NS'], frac: ['Fractions', 'CA'], vol: ['Volume of a box', 'M'], ops: ['Parentheses', 'CA'], round: ['Rounding decimals', 'NS'] },
  6: { mul: ['Multiplying', 'C'], div: ['Long division', 'C'], int: ['Negative numbers', 'NS'], dec: ['Decimals', 'C'], pct: ['Percents', 'NS'], exp: ['Exponents', 'AF'], ops: ['Order of operations', 'AF'], ratio: ['Ratios', 'NS'], rate: ['Unit rates', 'NS'] },
};
const TOPICS = Object.fromEntries(Object.entries(SKILLS).map(([g, s]) => [g, ['mix', ...Object.keys(s)]]));

// The shop: pets walk next to Pip, hats sit on Pip. Prices in coins (a round of 10 right answers earns about 100-150).
export const SHOP = [
  { id: 'cap', name: 'Red cap', kind: 'hat', icon: '🧢', cost: 60 }, { id: 'tophat', name: 'Top hat', kind: 'hat', icon: '🎩', cost: 150 },
  { id: 'grad', name: 'Graduation cap', kind: 'hat', icon: '🎓', cost: 300 }, { id: 'crown', name: 'Crown', kind: 'hat', icon: '👑', cost: 600 },
  { id: 'chick', name: 'Chick', kind: 'pet', icon: '🐥', cost: 80 }, { id: 'turtle', name: 'Turtle', kind: 'pet', icon: '🐢', cost: 120 },
  { id: 'cat', name: 'Kitten', kind: 'pet', icon: '🐱', cost: 200 }, { id: 'fox', name: 'Fox', kind: 'pet', icon: '🦊', cost: 300 },
  { id: 'owl', name: 'Owl', kind: 'pet', icon: '🦉', cost: 400 }, { id: 'panda', name: 'Panda', kind: 'pet', icon: '🐼', cost: 500 },
  { id: 'unicorn', name: 'Unicorn', kind: 'pet', icon: '🦄', cost: 800 }, { id: 'dragon', name: 'Dragon', kind: 'pet', icon: '🐉', cost: 1200 },
];
// Spin the Wheel slots (8, equal chance): coins or extra game minutes
export const WHEEL = [{ label: '10', coins: 10 }, { label: '20', coins: 20 }, { label: '+5 min', mins: 5 }, { label: '15', coins: 15 }, { label: '50', coins: 50 }, { label: '10', coins: 10 }, { label: '+3 min', mins: 3 }, { label: '30', coins: 30 }];
export const WORLDS = [[1, 'Sunny Hill'], [3, 'Whisper Woods'], [5, 'Sandy Shore'], [7, 'Snow Peak'], [9, 'Star Garden']];
const levelOf = xp => Math.floor(Math.sqrt(Math.max(0, xp) / 500)) + 1;   // 500 XP for level 2, 2000 for 3, 4500 for 4 … (a strong round is about 1200)
const worldOf = lv => WORLDS.filter(w => lv >= w[0]).length - 1;
const CHEERS = ['Keep up the hard work!', 'Thumbs up for your math progress!', 'Great job! You have learned a lot!', 'I am proud of you!', 'You can do it!'];
const GOALS = [10, 20, 30, 40, 50, 60, 80, 100, 120];

const cleanName = s => String(s || '').replace(/[^A-Za-z0-9 .'\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const kidData = k => { let d = {}; try { d = JSON.parse(k.data || '{}') || {}; } catch (e) { d = {}; }
  const o = { coins: 0, xp: 0, items: [], wear: {}, goal: null, cheers: [], mins: 0, freeMin: 15, freeDay: null, ...d };
  if (o.tickets) { o.mins = Math.min(MAX_MINS, (o.mins || 0) + o.tickets * 5); delete o.tickets; }   // game tickets became game minutes (Dec 6)
  return o; };
// Game time (Dec 6): free minutes every day (the parent sets them, default 15) + earned minutes (5 per 5 questions, up to 120).
const MAX_MINS = 120, SPIN_MIN = 3;
const freeLeftSec = (d, day) => Math.max(0, (d.freeMin || 0) * 60 - (d.freeDay && d.freeDay.day === day ? d.freeDay.used : 0));
const gameLeftSec = (d, day) => freeLeftSec(d, day) + Math.round((d.mins || 0) * 60);
function useGameSec(d, day, sec) {   // free time first, then earned time
  if (!d.freeDay || d.freeDay.day !== day) d.freeDay = { day, used: 0 };
  const f = Math.min(sec, freeLeftSec(d, day)); d.freeDay.used += f; sec -= f;
  if (sec > 0) d.mins = Math.max(0, Math.round(((d.mins || 0) - sec / 60) * 100) / 100);
}
const saveData = (L, id, d) => L.sql.exec('UPDATE math_kids SET data=? WHERE id=?', JSON.stringify(d), id);
const dayOf = (t, tz) => new Date(t - 6 * 36e5).toISOString().slice(0, 10);   // the day in US Central time (good enough for a weekly chart)
function statusOf(s) {
  const r = s ? s.recent : ''; if (!r || r.length < 5) return 'new';
  const last = r.slice(-10), acc = [...last].filter(c => c === '1').length / last.length;
  if (last.length >= 8 && acc >= 0.9) return 'mastered';
  if (acc < 0.6) return 'help';
  return 'practicing';
}
const WEIGHT = { help: 3, new: 2, practicing: 2, mastered: 1 };

/* ---- what a kid (or the parent playing for them) can do ---- */
function kidView(L, k) {
  const d = kidData(k), lv = levelOf(d.xp), w = worldOf(lv);
  const stats = Object.fromEntries(L.rows('SELECT skill, n, ok, recent, last FROM math_skill WHERE kid=?', k.id).map(r => [r.skill, r]));
  const weights = {}; for (const t of Object.keys(SKILLS[k.grade] || {})) weights[t] = WEIGHT[statusOf(stats[k.grade + ':' + t])];
  const nextLv = 500 * lv * lv;
  return { id: k.id, name: k.name, grade: k.grade, coins: d.coins, xp: d.xp, level: lv, levelAt: 500 * (lv - 1) * (lv - 1), nextLevel: nextLv, world: w, worldName: WORLDS[w][1],
    items: d.items, wear: d.wear, goal: d.goal, cheers: d.cheers.filter(c => !c.seen), gameLeft: gameLeftSec(d, dayOf(Date.now())), freeLeft: freeLeftSec(d, dayOf(Date.now())), freeMin: d.freeMin, earnedMin: Math.floor(d.mins || 0), weights };
}
async function kidOps(L, req, p, H, k, who) {
  const j = H.json;
  if (p === '/api/math/play' && req.method === 'GET') return j(200, { kid: kidView(L, k), shop: SHOP, worlds: WORLDS, wheel: WHEEL });
  if (p === '/api/math/seen' && req.method === 'POST') { const d = kidData(k); d.cheers.forEach(c => { c.seen = true; }); d.cheers = d.cheers.slice(-20); saveData(L, k.id, d); return j(200, { ok: true }); }
  // games: start (needs game time left), tick (every ~15 s while a game is open), end (coins, at most 25 once per game)
  if (p === '/api/math/gamestart' && req.method === 'POST') {
    const d = kidData(k), day = dayOf(H.now());
    if (who === 'owner' && gameLeftSec(d, day) < 1) return j(200, { ok: true, gid: 'test', test: true, kid: kidView(L, k) });   // owner test: free, no coins
    if (gameLeftSec(d, day) < 1) return j(400, { error: 'No game time left today. Answer 5 questions to earn 5 more minutes!' });
    d.game = { gid: H.rnd(8).toString('hex'), at: H.now(), tick: H.now() }; saveData(L, k.id, d);
    return j(200, { ok: true, gid: d.game.gid, kid: kidView(L, { ...k, data: JSON.stringify(d) }) });
  }
  if (p === '/api/math/gametick' && req.method === 'POST') {
    const b = await H.jbody(500), d = kidData(k), g = d.game, t = H.now(), day = dayOf(t);
    if (b.gid === 'test' && who === 'owner') return j(200, { ok: true, left: 3600, test: true });
    if (!g || g.gid !== String(b.gid || '')) return j(200, { ok: true, left: gameLeftSec(d, day), over: gameLeftSec(d, day) < 1 });
    const sec = Math.max(0, Math.min(30, Math.round(Number(b.s) || 0), Math.round((t - (g.tick || g.at)) / 1000) + 2)); g.tick = t;
    useGameSec(d, day, sec); saveData(L, k.id, d); const left = gameLeftSec(d, day);
    return j(200, { ok: true, left, over: left < 1, kid: kidView(L, { ...k, data: JSON.stringify(d) }) });
  }
  if (p === '/api/math/gameend' && req.method === 'POST') {   // coins collected in a game: at most 25, once per game
    const b = await H.jbody(500), d = kidData(k), g = d.game;
    if (!g || g.gid !== String(b.gid || '') || H.now() - g.at > 60 * 60e3) return j(200, { ok: true, coins: 0, kid: kidView(L, k) });
    const c = Math.max(0, Math.min(25, Math.round(Number(b.coins) || 0))); d.coins += c; delete d.game; saveData(L, k.id, d);
    return j(200, { ok: true, coins: c, kid: kidView(L, { ...k, data: JSON.stringify(d) }) });
  }
  if (p === '/api/math/spin' && req.method === 'POST') {   // Spin the Wheel: costs 3 game minutes; the server picks the prize
    const d = kidData(k), day = dayOf(H.now());
    if (gameLeftSec(d, day) < SPIN_MIN * 60 && who === 'owner') { const n = H.rnd(1)[0] % WHEEL.length; return j(200, { ok: true, test: true, slot: n, prize: WHEEL[n], kid: kidView(L, k) }); }   // owner test: shows a prize, gives nothing
    if (gameLeftSec(d, day) < SPIN_MIN * 60) return j(400, { error: 'A spin needs 3 game minutes. Answer 5 questions to earn 5 more!' });
    const n = H.rnd(1)[0] % WHEEL.length, w = WHEEL[n]; useGameSec(d, day, SPIN_MIN * 60);
    if (w.coins) d.coins += w.coins; if (w.mins) d.mins = Math.min(MAX_MINS, (d.mins || 0) + w.mins); saveData(L, k.id, d);
    return j(200, { ok: true, slot: n, prize: w, kid: kidView(L, { ...k, data: JSON.stringify(d) }) });
  }
  if (p === '/api/math/buy' && req.method === 'POST') {
    const b = await H.jbody(1000), it = SHOP.find(x => x.id === b.item), d = kidData(k);
    if (!it) return j(400, { error: 'Unknown item.' }); if (d.items.includes(it.id)) return j(400, { error: 'You already have it.' });
    if (d.coins < it.cost) return j(400, { error: 'Not enough coins yet. Play a round to earn more!' });
    d.coins -= it.cost; d.items.push(it.id); d.wear[it.kind] = it.id; saveData(L, k.id, d); return j(200, { ok: true, kid: kidView(L, { ...k, data: JSON.stringify(d) }) });
  }
  if (p === '/api/math/wear' && req.method === 'POST') {
    const b = await H.jbody(1000), d = kidData(k), kind = b.kind === 'hat' ? 'hat' : 'pet';
    if (b.item && !(d.items.includes(b.item) && (SHOP.find(x => x.id === b.item) || {}).kind === kind)) return j(400, { error: 'You don\'t have that yet.' });
    if (b.item) d.wear[kind] = b.item; else delete d.wear[kind]; saveData(L, k.id, d); return j(200, { ok: true, kid: kidView(L, { ...k, data: JSON.stringify(d) }) });
  }
  if (p === '/api/math/score' && req.method === 'POST') {
    const b = await H.jbody(8000), grade = k.grade, topic = String(b.topic || '');
    const points = Math.round(Number(b.points)), correct = Math.round(Number(b.correct)), secs = Math.round(Number(b.secs));
    if (!TOPICS[grade] || !TOPICS[grade].includes(topic)) return j(400, { error: 'Unknown grade or topic.' });
    // 10 questions, at most 150 points each; a round takes real time (at least about 2 seconds a question)
    if (!(correct >= 0 && correct <= 10) || !(points >= 0 && points <= 1500) || points > correct * 150 + (10 - correct) * 30 || !(secs >= 15 && secs <= 7200)) return j(400, { error: 'That score does not look right.' });
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 10).filter(x => x && SKILLS[grade][x.s]).map(x => ({ s: x.s, ok: !!x.ok }));
    if (items.filter(x => x.ok).length > correct) return j(400, { error: 'That score does not look right.' });
    const t = H.now();
    if (L.one('SELECT COUNT(*) n FROM math_scores WHERE nkey=? AND at>?', 'k' + k.id, t - 60e3).n >= 4) return j(429, { error: 'Slow down a little and try again in a minute.' });
    L.sql.exec('INSERT INTO math_scores(at,user,name,nkey,grade,topic,points,correct,secs) VALUES(?,?,?,?,?,?,?,?,?)', t, k.user, k.name, 'k' + k.id, grade, topic, points, correct, secs);
    L.sql.exec('DELETE FROM math_scores WHERE id < (SELECT MAX(id) - 5000 FROM math_scores)');
    for (const it of items) {
      const key = grade + ':' + it.s, s = L.one('SELECT n, ok, recent FROM math_skill WHERE kid=? AND skill=?', k.id, key) || { n: 0, ok: 0, recent: '' };
      L.sql.exec('INSERT OR REPLACE INTO math_skill(kid,skill,n,ok,recent,last) VALUES(?,?,?,?,?,?)', k.id, key, s.n + 1, s.ok + (it.ok ? 1 : 0), (s.recent + (it.ok ? '1' : '0')).slice(-20), t);
    }
    const day = dayOf(t), dd = L.one('SELECT n, ok FROM math_days WHERE kid=? AND day=?', k.id, day) || { n: 0, ok: 0 };
    L.sql.exec('INSERT OR REPLACE INTO math_days(kid,day,n,ok) VALUES(?,?,?,?)', k.id, day, dd.n + 10, dd.ok + correct);
    const d = kidData(k), lvBefore = levelOf(d.xp), coins = Math.round(points / 10);
    d.coins += coins; d.xp += points; d.mins = Math.min(MAX_MINS, (d.mins || 0) + Math.floor(items.length / 5) * 5); let reward = null;
    if (d.goal && !d.goal.done) { d.goal.progress = (d.goal.progress || 0) + correct; if (d.goal.progress >= d.goal.target) { d.goal.done = true; d.goal.doneAt = t; reward = SHOP.find(x => x.id === d.goal.reward) || null; if (reward && !d.items.includes(reward.id)) d.items.push(reward.id); } }
    saveData(L, k.id, d);
    const lvAfter = levelOf(d.xp);
    return j(200, { ok: true, coins, minsEarned: Math.floor(items.length / 5) * 5, levelUp: lvAfter > lvBefore ? lvAfter : 0, newWorld: worldOf(lvAfter) > worldOf(lvBefore) ? WORLDS[worldOf(lvAfter)][1] : '', reward, goal: d.goal, kid: kidView(L, { ...k, data: JSON.stringify(d) }) });
  }
  return null;
}
function boardRows(L, me) {
  return L.rows('SELECT id, at, name, nkey, grade, topic, points, correct, user FROM math_scores ORDER BY id DESC LIMIT 3000')
    .map(r => ({ id: r.id, at: r.at, name: r.name, key: r.nkey, grade: r.grade, topic: r.topic, points: r.points, correct: r.correct, mine: !!me && r.user === me }));
}

/* ---- kid code sign-in and kid sessions (no Trivedi account needed; checked before the account sign-in) ---- */
const kidCookie = (t, age) => 'mk_s=' + t + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + age;
export async function mathPublic(L, req, p, H, ip) {
  if (!p.startsWith('/api/math/')) return null;
  const j = H.json;
  if (p === '/api/math/kid/login' && req.method === 'POST') {
    L.kidTries = L.kidTries || {}; const t0 = H.now(), a = L.kidTries[ip] = (L.kidTries[ip] || []).filter(x => x > t0 - 15 * 60e3);
    if (a.length >= 12) return j(429, { error: 'Too many tries. Ask a grown-up, or wait 15 minutes.' });
    const b = await H.jbody(500), code = String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const k = code.length === 8 ? L.one('SELECT * FROM math_kids WHERE code=?', code) : null;
    if (!k) { a.push(t0); return j(401, { error: 'That code doesn\'t work. Check it with your grown-up.' }); }
    const owner = L.findUser(k.user); if (!owner || owner.disabled || !H.appOn(owner, 'math')) return j(403, { error: 'Kids Math is turned off for this family. Ask your grown-up.' });
    const tok = H.rnd(32).toString('hex'); L.sql.exec('INSERT INTO math_ksess(h,kid,exp) VALUES(?,?,?)', H.sha(tok), k.id, t0 + 180 * 864e5);
    L.sql.exec('DELETE FROM math_ksess WHERE exp<?', t0);
    return j(200, { ok: true, name: k.name }, { 'Set-Cookie': kidCookie(tok, 180 * 86400) });
  }
  const m = /(?:^|;\s*)mk_s=([a-f0-9]{64})/.exec(req.headers.get('cookie') || '');
  if (p === '/api/math/kid/logout' && req.method === 'POST') { if (m) L.sql.exec('DELETE FROM math_ksess WHERE h=?', H.sha(m[1])); return j(200, { ok: true }, { 'Set-Cookie': kidCookie('', 0) }); }
  // a browser signed in with a kid code (and not with a parent's account): only that kid's game
  if (!m || /(?:^|;\s*)ld_s=/.test(req.headers.get('cookie') || '')) return null;
  const s = L.one('SELECT kid, exp FROM math_ksess WHERE h=?', H.sha(m[1])), k = s && s.exp > H.now() ? L.one('SELECT * FROM math_kids WHERE id=?', s.kid) : null;
  if (!k) return j(401, { error: 'Please type your kid code again.', kidSignedOut: true }, { 'Set-Cookie': kidCookie('', 0) });
  const owner = L.findUser(k.user); if (!owner || owner.disabled || !H.appOn(owner, 'math')) return j(403, { error: 'Kids Math is turned off for this family. Ask your grown-up.' });
  if (p === '/api/math/scores' && req.method === 'GET') return j(200, { kidMode: true, admin: false, kids: [{ id: k.id, name: k.name, grade: k.grade }], scores: boardRows(L, '') });
  const url = new URL(req.url), q = Number(url.searchParams.get('kid'));
  if (p === '/api/math/play' || p === '/api/math/seen' || p === '/api/math/buy' || p === '/api/math/wear' || p === '/api/math/score' || p === '/api/math/gamestart' || p === '/api/math/gametick' || p === '/api/math/gameend' || p === '/api/math/spin') {
    if (req.method === 'POST') { /* the kid is the session's kid whatever the body says */ }
    else if (q && q !== k.id) return j(403, { error: 'Not your game.' });
    const r = await kidOps(L, req, p, H, k, 'kid'); if (r) return r;
  }
  return j(403, { error: 'Ask your grown-up to sign in for that.' });
}

/* ---- the parent (Trivedi account) ---- */
export async function mathUser(L, req, p, me, H) {
  if (!p.startsWith('/api/math/')) return null;
  const j = H.json;
  if (!H.appOn(me, 'math')) return j(403, { error: 'Kids Math is turned off for this login. Ask the owner to turn it on.' });
  const mine = id => L.one('SELECT * FROM math_kids WHERE id=? AND user=?', Number(id), me.username);

  if (p === '/api/math/scores' && req.method === 'GET') {
    const kids = L.rows('SELECT id, name, grade, code FROM math_kids WHERE user=? ORDER BY name', me.username).map(k => ({ id: k.id, name: k.name, grade: k.grade, hasCode: !!k.code }));
    return j(200, { admin: !!me.admin, me: me.name || me.username, kids, scores: boardRows(L, me.username) });
  }
  if (p === '/api/math/kid' && req.method === 'POST') {   // add a kid to this account
    const b = await H.jbody(2000), name = cleanName(b.name), grade = Number(b.grade);
    if (name.length < 2) return j(400, { error: 'Please type the kid\'s name (at least 2 letters).' });
    if (!TOPICS[grade]) return j(400, { error: 'Pick 4th, 5th or 6th grade.' });
    const list = L.rows('SELECT name FROM math_kids WHERE user=?', me.username);
    if (list.length >= 40) return j(400, { error: 'This account already has 40 kids.' });
    if (list.some(k => k.name.toLowerCase() === name.toLowerCase())) return j(400, { error: 'There is already a kid with that name on this account.' });
    L.sql.exec('INSERT INTO math_kids(user,name,grade,at,data) VALUES(?,?,?,?,?)', me.username, name, grade, H.now(), '{}');
    return j(200, { ok: true, id: L.one('SELECT MAX(id) id FROM math_kids WHERE user=?', me.username).id });
  }
  if (p === '/api/math/kid/remove' && req.method === 'POST') {   // remove one of this account's kids (and their scores, skills and sessions)
    const b = await H.jbody(2000), k = mine(b.id);
    if (!k) return j(404, { error: 'No such kid on this account.' });
    for (const q of ['DELETE FROM math_kids WHERE id=?', 'DELETE FROM math_skill WHERE kid=?', 'DELETE FROM math_days WHERE kid=?', 'DELETE FROM math_ksess WHERE kid=?']) L.sql.exec(q, k.id);
    L.sql.exec('DELETE FROM math_scores WHERE nkey=?', 'k' + k.id);
    return j(200, { ok: true });
  }
  if (p === '/api/math/kid/code' && req.method === 'POST') {   // show the kid's code, or make a new one (the old one stops working)
    const b = await H.jbody(1000), k = mine(b.id); if (!k) return j(404, { error: 'No such kid on this account.' });
    let code = k.code;
    if (!code || b.renew) {
      do { code = ''; while (code.length < 8) { const x = H.rnd(1)[0]; if (x < 248) code += CODE_CHARS[x % 31]; } } while (L.one('SELECT 1 x FROM math_kids WHERE code=?', code));
      L.sql.exec('UPDATE math_kids SET code=? WHERE id=?', code, k.id); L.sql.exec('DELETE FROM math_ksess WHERE kid=?', k.id);
    }
    return j(200, { code: code.slice(0, 4) + '-' + code.slice(4) });
  }
  if (p === '/api/math/goal' && req.method === 'POST') {
    const b = await H.jbody(2000), k = mine(b.kid); if (!k) return j(404, { error: 'No such kid on this account.' });
    const target = Number(b.target), reward = SHOP.find(x => x.id === b.reward);
    if (!GOALS.includes(target)) return j(400, { error: 'Pick how many right answers.' }); if (!reward) return j(400, { error: 'Pick a reward.' });
    const d = kidData(k); d.goal = { target, reward: reward.id, note: H.clip(b.note, 80), progress: 0, done: false, at: H.now() }; saveData(L, k.id, d);
    return j(200, { ok: true, goal: d.goal });
  }
  if (p === '/api/math/freemin' && req.method === 'POST') {   // free game minutes per day for one kid (0-120)
    const b = await H.jbody(500), k = mine(b.kid); if (!k) return j(404, { error: 'No such kid on this account.' });
    const m = Math.round(Number(b.minutes)); if (!(m >= 0 && m <= 120)) return j(400, { error: 'Pick 0 to 120 minutes.' });
    const d = kidData(k); d.freeMin = m; saveData(L, k.id, d); return j(200, { ok: true, kid: kidView(L, { ...k, data: JSON.stringify(d) }) });
  }
  if (p === '/api/math/cheer' && req.method === 'POST') {
    const b = await H.jbody(1000), k = mine(b.kid); if (!k) return j(404, { error: 'No such kid on this account.' });
    if (!CHEERS.includes(b.text)) return j(400, { error: 'Pick a cheer.' });
    const d = kidData(k); d.cheers.push({ text: b.text, at: H.now() }); d.cheers = d.cheers.slice(-20); saveData(L, k.id, d); return j(200, { ok: true });
  }
  if (p === '/api/math/report' && req.method === 'GET') {
    const k = mine(new URL(req.url).searchParams.get('kid')); if (!k) return j(404, { error: 'No such kid on this account.' });
    const t = H.now(), sk = SKILLS[k.grade], stats = Object.fromEntries(L.rows('SELECT skill, n, ok, recent, last FROM math_skill WHERE kid=?', k.id).map(r => [r.skill, r]));
    const skills = Object.entries(sk).map(([topic, [name, area]]) => { const s = stats[k.grade + ':' + topic], last10 = s ? s.recent.slice(-10) : ''; return { topic, name, area: AREA[area], status: statusOf(s), n: s ? s.n : 0, ok: s ? s.ok : 0, recentAcc: last10.length ? Math.round(100 * [...last10].filter(c => c === '1').length / last10.length) : null, last: s ? s.last : 0 }; });
    const areas = {}; for (const s of skills) { const a = areas[s.area] = areas[s.area] || { area: s.area, n: 0, ok: 0 }; a.n += s.n; a.ok += s.ok; }
    const days = Object.fromEntries(L.rows('SELECT day, n, ok FROM math_days WHERE kid=? AND day>=?', k.id, dayOf(t - 70 * 864e5)).map(r => [r.day, r]));
    const week = []; for (let i = 6; i >= 0; i--) { const d = dayOf(t - i * 864e5); week.push({ day: d, n: (days[d] || {}).n || 0, ok: (days[d] || {}).ok || 0 }); }
    const month = (y, m) => { const pre = y + '-' + String(m).padStart(2, '0'); return Object.values(days).filter(r => r.day.startsWith(pre)).reduce((a, r) => ({ n: a.n + r.n, ok: a.ok + r.ok }), { n: 0, ok: 0 }); };
    const nowD = new Date(t - 6 * 36e5), y = nowD.getUTCFullYear(), mo = nowD.getUTCMonth() + 1, py = mo === 1 ? y - 1 : y, pm = mo === 1 ? 12 : mo - 1;
    const rounds = L.rows('SELECT at, topic, points, correct FROM math_scores WHERE nkey=? ORDER BY id DESC LIMIT 10', 'k' + k.id);
    const d = kidData(k);
    return j(200, { kid: { id: k.id, name: k.name, grade: k.grade, hasCode: !!k.code, ...kidView(L, k) }, skills, areas: Object.values(areas), week, month: { ...month(y, mo), label: nowD.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }) }, lastMonth: month(py, pm),
      mastered: skills.filter(s => s.status === 'mastered').length, total: skills.length, rounds, goal: d.goal, cheers: CHEERS, goals: GOALS, shop: SHOP });
  }
  const k = (() => { if (req.method === 'GET') return mine(new URL(req.url).searchParams.get('kid')); return null; })();
  if (req.method === 'POST' && /^\/api\/math\/(seen|buy|wear|score|gamestart|gametick|gameend|spin)$/.test(p)) {   // the parent playing for one of their kids
    const raw = await req.clone().json().catch(() => ({})), kk = mine(raw.kid);
    if (!kk) return j(400, { error: 'Pick who is playing first.' });
    const r = await kidOps(L, req, p, H, kk, me.admin ? 'owner' : 'parent'); if (r) return r;
  }
  if (req.method === 'GET' && p === '/api/math/play') { if (!k) return j(404, { error: 'No such kid on this account.' }); return kidOps(L, req, p, H, k, 'parent'); }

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
