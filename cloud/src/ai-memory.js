// TrivediAI memory (Dec 19 2026): short facts the AI keeps about each person, private to their login.
// The AI on the Mac calls remember(fact) / forget(fact) (home/agent/mem_tools.py); the Mac stores nothing: the calls come back with the
// answer and are saved HERE, in the person's own account (table tai_mem, like chats). Each question carries the person's facts in the system
// message. Nobody can read another person's memory. Projects have their own notes: those stay separate (tai_proj).
// Rules: up to 100 short facts per login; never passwords, card / bank / ID numbers or health details; the person can turn memory off.
export const MEM_MAX = 100, FACT_MAX = 200;

export function memInit(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS tai_mem(user TEXT NOT NULL, id TEXT NOT NULL, fact TEXT NOT NULL, made INTEGER NOT NULL, PRIMARY KEY(user, id)); CREATE INDEX IF NOT EXISTS tai_mem_u ON tai_mem(user, made)');
  sql.exec('CREATE TABLE IF NOT EXISTS tai_memset(user TEXT PRIMARY KEY, off INTEGER NOT NULL DEFAULT 0)');
}

// Same rules as home/agent/mem_tools.py (the Mac checks first, this is the one that counts).
const REFUSE = [
  [/(?<!\d)(?:\d[ -]?){13,19}(?!\d)/, 'a card or account number'],
  [/(?<!\d)\d{3}[- ]?\d{2}[- ]?\d{4}(?!\d)/, 'an ID number'],
  [/\b(password|passcode|passphrase|pin ?(?:code|number)?|cvv|cvc|security code|api ?key|secret key|private key|token|login code)\b/i, 'a password or secret code'],
  [/\b(social security|ssn|passport|driver.?s licen[cs]e|routing number|account number|card number|credit card|debit card|bank account|tax id|ein)\b/i, 'an ID, card or bank number'],
  [/\b(diagnos\w*|medication|medicine|prescri\w+|illness|disease|cancer|diabet\w*|surgery|pregnan\w*|therapy|therapist|depress\w*|anxiety|disorder|blood pressure|hiv|medical condition|health condition|my doctor|allerg\w+)\b/i, 'health details'],
];
export function checkFact(x) {   // -> { fact } or { why }
  const f = String(x == null ? '' : x).replace(/\s+/g, ' ').trim();
  if (!f) return { why: 'There was nothing to remember.' };
  for (const [rx, what] of REFUSE) if (rx.test(f)) return { why: 'I do not keep ' + what + ' in memory.' };
  return { fact: f.slice(0, FACT_MAX) };
}

export const memoryOn = (sql, u) => !sql.exec('SELECT off FROM tai_memset WHERE user=?', u).toArray().some(r => r.off);
const list = (sql, u) => sql.exec('SELECT id, fact, made FROM tai_mem WHERE user=? ORDER BY made, id', u).toArray();
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

export function memoryNote(sql, u) {   // what goes into each question's system message ('' when off or empty)
  if (!memoryOn(sql, u)) return '';
  const rows = list(sql, u); if (!rows.length) return '';
  return '\n\nWhat you know about this person (their private memory; use it quietly to help them, and only list it if they ask):\n' + rows.map(r => '- ' + r.fact).join('\n');
}

function words(s) { return new Set(String(s).toLowerCase().match(/[a-z0-9]{3,}/g) || []); }
function findForget(rows, text) {   // the facts a "forget ..." means: the words appear in it, or most of its words do
  const t = String(text).toLowerCase().trim(); if (!t) return [];
  const hit = rows.filter(r => r.fact.toLowerCase().includes(t) || t.includes(r.fact.toLowerCase()));
  if (hit.length) return hit;
  const tw = words(t); if (!tw.size) return [];
  let best = null, bs = 0;
  for (const r of rows) { const fw = words(r.fact); let n = 0; for (const x of tw) if (fw.has(x)) n++; const sc = n / tw.size; if (sc > bs) { bs = sc; best = r; } }
  return best && bs >= 0.6 ? [best] : [];
}

export function addFact(sql, u, text, chat = '') {   // -> { ok, fact?, why? }
  const c = checkFact(text); if (c.why) return { ok: false, why: c.why };
  const rows = list(sql, u);
  if (rows.some(r => same(r.fact, c.fact))) return { ok: true, fact: c.fact, dup: true };
  if (rows.length >= MEM_MAX) return { ok: false, why: 'Memory is full (' + MEM_MAX + ' things). Delete some in the Memory panel first.' };
  const id = newId(); sql.exec('INSERT INTO tai_mem(user,id,fact,made) VALUES(?,?,?,?)', u, id, c.fact, Date.now());
  if (chat) sql.exec('UPDATE tai_mem SET chat=? WHERE user=? AND id=?', chat, u, id);   // so a reset can remove what a mail chat saved (ai-private.js)
  return { ok: true, fact: c.fact, id };
}

// Calls the AI made (from the Mac): saved only when memory is on. Returns what the page shows as chips.
export function applyOps(sql, u, ops, chat = '') {
  const out = [], got = new Set();   // got: facts already answered in this batch (a model may call remember with the same fact several times)
  if (!memoryOn(sql, u)) return out;
  for (const o of (Array.isArray(ops) ? ops : []).slice(0, 20)) {
    if (!o || typeof o !== 'object') continue;
    if (o.op === 'remember') { const r = addFact(sql, u, o.fact, chat); if (r.ok) { const k = r.fact.toLowerCase(); if (got.has(k)) continue; got.add(k); } out.push(r.ok ? { op: 'remember', fact: r.fact } : { op: 'refused', fact: String(o.fact || '').slice(0, 60), why: r.why }); }
    else if (o.op === 'forget') {
      const hit = findForget(list(sql, u), o.fact);
      if (!hit.length) { out.push({ op: 'refused', fact: String(o.fact || '').slice(0, 60), why: 'I did not have that in memory.' }); continue; }
      for (const r of hit) sql.exec('DELETE FROM tai_mem WHERE user=? AND id=?', u, r.id);
      out.push({ op: 'forget', fact: hit.map(r => r.fact).join('; ').slice(0, 200) });
    }
  }
  return out;
}

// The Memory panel: /api/tai/memory*  (only ever the signed-in person's own)
export async function memoryRoutes(sql, req, p, me, H) {
  const u = me.username;
  if (p === '/api/tai/memory' && req.method === 'GET') return H.json(200, { on: memoryOn(sql, u), max: MEM_MAX, facts: list(sql, u) });
  if (req.method !== 'POST') return H.json(404, { error: 'Not found' });
  const b = await H.jbody(20000);
  if (p === '/api/tai/memory/switch') { sql.exec('INSERT INTO tai_memset(user, off) VALUES(?,?) ON CONFLICT(user) DO UPDATE SET off=excluded.off', u, b.on === false ? 1 : 0); return H.json(200, { on: b.on !== false }); }
  if (p === '/api/tai/memory/save') {   // add (no id) or change (id) one fact by hand
    const id = String(b.id || '');
    if (!id) { const r = addFact(sql, u, b.fact); return r.ok ? H.json(200, { fact: { id: r.id || list(sql, u).find(x => same(x.fact, r.fact)).id, fact: r.fact }, dup: !!r.dup }) : H.json(400, { error: r.why }); }
    const c = checkFact(b.fact); if (c.why) return H.json(400, { error: c.why });
    if (!sql.exec('SELECT 1 FROM tai_mem WHERE user=? AND id=?', u, id).toArray().length) return H.json(404, { error: 'That one is already gone.' });
    sql.exec('UPDATE tai_mem SET fact=? WHERE user=? AND id=?', c.fact, u, id); return H.json(200, { fact: { id, fact: c.fact } });
  }
  if (p === '/api/tai/memory/delete') { sql.exec('DELETE FROM tai_mem WHERE user=? AND id=?', u, String(b.id || '')); return H.json(200, { ok: true }); }
  if (p === '/api/tai/memory/clear') { sql.exec('DELETE FROM tai_mem WHERE user=?', u); return H.json(200, { ok: true }); }
  return H.json(404, { error: 'Not found' });
}
