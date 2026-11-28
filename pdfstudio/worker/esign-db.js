// "Send for signature": database setup (tables are created / extended on first use) and the history log.
import { sha256Hex, eventHash, GENESIS } from './esign-core.js';

let ready = false;
export function resetReady() { ready = false; }   // tests

// Columns added after the first release. They are added one by one only when missing, so old requests keep working.
const ADD = {
  esign_requests: [
    ['expires_at', 'INTEGER'], ['reminder_days', 'INTEGER NOT NULL DEFAULT 0'], ['ordered', 'INTEGER NOT NULL DEFAULT 0'],
    ['voided_at', 'INTEGER'], ['void_reason', 'TEXT'], ['audit_head', 'TEXT'], ['audit_n', 'INTEGER NOT NULL DEFAULT 0'],
    ['has_thumb', 'INTEGER NOT NULL DEFAULT 0'], ['template_id', 'TEXT'], ['sealed', 'INTEGER NOT NULL DEFAULT 0'], ['finalize_error', 'TEXT'],
    ['expired_notified', 'INTEGER NOT NULL DEFAULT 0'], ['updated_at', 'INTEGER'],
  ],
  esign_signers: [
    ['invited_at', 'INTEGER'], ['reminded_at', 'INTEGER'], ['access_code_hash', 'TEXT'], ['access_salt', 'TEXT'],
    ['email_code', 'INTEGER NOT NULL DEFAULT 0'], ['id_method', 'TEXT'], ['id_verified_at', 'INTEGER'], ['id_ip', 'TEXT'],
  ],
  esign_events: [['seq', 'INTEGER'], ['prev_hash', 'TEXT'], ['hash', 'TEXT'], ['detail', 'TEXT']],
};

export async function ensureTables(env) {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS esign_requests (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, owner_name TEXT, notify_email TEXT, title TEXT NOT NULL, message TEXT,
      file_name TEXT, fields TEXT NOT NULL, status TEXT NOT NULL, doc_hash TEXT, final_hash TEXT,
      created_at INTEGER NOT NULL, completed_at INTEGER, finalized_at INTEGER, canceled_at INTEGER)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS esign_signers (
      id TEXT PRIMARY KEY, request_id TEXT NOT NULL, idx INTEGER NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE, status TEXT NOT NULL, emailed_at INTEGER, email_error TEXT, viewed_at INTEGER,
      signed_at INTEGER, declined_at INTEGER, decline_reason TEXT, ip TEXT, ua TEXT)`),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS esign_events (request_id TEXT NOT NULL, at INTEGER NOT NULL, who TEXT, what TEXT NOT NULL, ip TEXT)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS esign_contacts (
      owner_id TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL, last_used INTEGER NOT NULL DEFAULT 0, uses INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (owner_id, email))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS esign_signatures (
      owner_id TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, png TEXT NOT NULL, created_at INTEGER NOT NULL,
      PRIMARY KEY (owner_id, id))`),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS esign_profile (owner_id TEXT PRIMARY KEY, from_name TEXT, notify_email TEXT)'),
    // owner settings: email (password encrypted), branding, the seal certificate
    env.DB.prepare('CREATE TABLE IF NOT EXISTS esign_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)'),
    // people who only receive the finished copy (and the sender, who also gets a download link)
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS esign_copies (
      id TEXT PRIMARY KEY, request_id TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, token TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'copy',
      emailed_at INTEGER, email_error TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS esign_templates (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, title TEXT, message TEXT, file_name TEXT, roles TEXT NOT NULL, fields TEXT NOT NULL,
      ordered INTEGER NOT NULL DEFAULT 1, deadline_days INTEGER, reminder_days INTEGER NOT NULL DEFAULT 0, has_thumb INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS esign_otps (signer_id TEXT PRIMARY KEY, code_hash TEXT NOT NULL, salt TEXT NOT NULL, expires_at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS esign_tries (signer_id TEXT NOT NULL, at INTEGER NOT NULL)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS esign_req_owner ON esign_requests(owner_id, created_at)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS esign_sig_req ON esign_signers(request_id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS esign_ev_req ON esign_events(request_id, at)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS esign_copy_req ON esign_copies(request_id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS esign_tpl_owner ON esign_templates(owner_id, created_at)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS esign_tries_s ON esign_tries(signer_id, at)'),
  ]);
  for (const [table, cols] of Object.entries(ADD)) {
    let have = new Set();
    try { have = new Set(((await env.DB.prepare(`SELECT name FROM pragma_table_info('${table}')`).all()).results || []).map((r) => r.name)); } catch { /* then every ALTER is tried and "duplicate column" is ignored */ }
    for (const [c, type] of cols) if (!have.has(c)) {
      try { await env.DB.prepare(`ALTER TABLE ${table} ADD COLUMN ${c} ${type}`).run(); } catch (e) { if (!/duplicate column/i.test(String(e?.message || e))) throw e; }
    }
  }
  await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS esign_ev_seq ON esign_events(request_id, seq) WHERE seq IS NOT NULL').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS esign_req_status ON esign_requests(status, expires_at)').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS esign_req_hash ON esign_requests(final_hash)').run();
  ready = true;
}

// Adds one entry to the request's history. Each entry holds the hash of the previous one (see esign-core.js verifyChain).
// detail: short text, e.g. how the signer was checked and their browser.
export async function logEvent(env, reqId, who, what, ip = '', detail = '') {
  for (let attempt = 0; attempt < 6; attempt++) {
    const last = await env.DB.prepare('SELECT seq, hash FROM esign_events WHERE request_id = ? AND seq IS NOT NULL ORDER BY seq DESC LIMIT 1').bind(reqId).first();
    const seq = (last?.seq || 0) + 1, prev = last?.hash || GENESIS, at = Date.now();
    const e = { seq, at, who: String(who || ''), what: String(what || ''), ip: String(ip || ''), detail: String(detail || '') };
    const hash = await eventHash(prev, e);
    try {
      await env.DB.prepare('INSERT INTO esign_events (request_id, at, who, what, ip, seq, prev_hash, hash, detail) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(reqId, at, e.who, e.what, e.ip, seq, prev, hash, e.detail).run();
    } catch (err) {
      if (/unique|constraint/i.test(String(err?.message || err))) { await new Promise((r) => setTimeout(r, 20 * (attempt + 1))); continue; }   // somebody else wrote at the same moment: try again after theirs
      throw err;
    }
    await env.DB.prepare('UPDATE esign_requests SET audit_head = ?, audit_n = ? WHERE id = ?').bind(hash, seq, reqId).run();
    return hash;
  }
  throw new Error('Could not record the history entry.');
}

export async function getEvents(env, reqId) {
  const { results } = await env.DB.prepare('SELECT seq, at, who, what, ip, detail, prev_hash, hash FROM esign_events WHERE request_id = ? ORDER BY COALESCE(seq, 0), at').bind(reqId).all();
  return results || [];
}

export async function loadRequest(env, id) {
  const rq = await env.DB.prepare('SELECT * FROM esign_requests WHERE id = ?').bind(id).first();
  if (!rq) return null;
  const { results } = await env.DB.prepare('SELECT * FROM esign_signers WHERE request_id = ? ORDER BY idx').bind(id).all();
  const { results: copies } = await env.DB.prepare('SELECT * FROM esign_copies WHERE request_id = ? ORDER BY name').bind(id).all();
  return { rq, signers: results || [], copies: copies || [] };
}

// short browser description from a user-agent string: "Chrome on Windows"
export function browserOf(ua) {
  ua = String(ua || '');
  if (!ua) return '';
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\/|CriOS\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const o = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return o ? `${b} on ${o}` : b;
}
export { sha256Hex };
