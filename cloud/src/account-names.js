// EVERY place in the Ledger object's database that holds a person's sign-in name is listed HERE, once (Dec 22 2026).
// A rename ("raj" -> raj@example.com) used to be a hand-written list that new features forgot: TrivediAI memory, scheduled tasks,
// reported answers and the Back Office stayed under the old name. ADDING A TABLE WITH A PERSON IN IT? Add its column below;
// cloud/test/rename.test.mjs fails until you do. A table listed here that does not exist yet (another branch) is simply skipped.
//
// The AI computers (Mac / PC) keep each person's pictures, videos, documents and brand kit under the name they were first told.
// Nothing is moved there: the login remembers that name (u.aiName) and studio.js sends it instead of the new one.

// [table, column, 'replace' = a settings row: the moving person's wins over a leftover under the new name]
export const NAME_COLUMNS = [
  ['sessions', 'user'], ['usettings', 'username', 'replace'], ['conflicts', 'username'], ['bk_hist', 'user'], ['ld_snaps', 'user'],   // Ledger Desk change history
  ['companies', 'owner'],                                              // also '#locked:<name>:...' and the names inside keys (below)
  ['stores', 'owner'], ['store_members', 'user'], ['store_members', 'added_by'], ['pos_push_sub', 'user'], ['pos_push_pref', 'user'], ['pos_codes', 'by'],
  ['math_scores', 'user'], ['math_kids', 'user'],
  ['tai_chat', 'user'], ['tai_proj', 'user'], ['tai_mem', 'user'], ['tai_memset', 'user', 'replace'], ['tai_skill', 'user'], ['tai_sched', 'user'], ['tai_report', 'user'],
  ['acct_activity', 'user'],   // Sign-in activity (branch privacy-fixes)
  ['tai_oauth', 'user'],   // a connector sign-in that is under way (ai-oauth.js)
  ['tai_conn', 'user'], ['tai_priv', 'user'], ['tai_gone', 'user'], ['tai_jobdel', 'user'], ['tai_safety', 'user', 'replace'], ['tai_rdkey', 'user'],   // e-mail / calendar and safety (branch ai-combined)
  ['bo_member', 'user'], ['bo_entry', 'by'], ['bo_entry', 'voidBy'], ['bo_gdep', 'by'], ['bo_gdep', 'voidBy'],
  ['rest_places', 'owner'], ['rest_members', 'user'], ['rest_members', 'added_by'], ['rest_link', 'user'], ['rest_ask', 'user', 'replace'],   // Restaurant Desk (rest.js)
];
// Columns that look like a person but are NOT moved, and why.
export const NOT_MOVED = {
  'acct_tokens.user': 'one-time e-mail links: thrown away by the rename',
  'del_audit.by': 'record of past deletions', 'del_audit.user': 'record of past deletions', 'del_purge.user': 'a queued deletion keeps the name it was for',
  'tai_report.name': 'the display name, not the sign-in name',
  'users.username': 'the login itself (the rename writes it)', 'tai_sched.email': 'a yes/no switch: e-mail me the result',
};

/** Is this name an earlier name of somebody (or the name the AI computers know them by)? A new login must not get it: it would be given their files. */
export const oldNameOfSomeone = (L, name) => L.users().some(u => u.username !== name && (u.aiName === name || (u.formerUsernames || []).includes(name)));

/** The name the AI computers know this login by. */
export function aiNameOf(L, name) {
  const r = L.one && L.one('SELECT data FROM users WHERE username=?', name);
  if (!r) return name;
  try { return JSON.parse(r.data).aiName || name; } catch (e) { return name; }
}

const has = (L, table, col) => L.rows('SELECT name FROM pragma_table_info(?)', table).some(c => c.name === col);

/** Move every row from one sign-in name to another. Call inside a transaction: any clash throws and nothing moves. */
export function moveName(L, from, to) {
  const x = (q, ...a) => L.sql.exec(q, ...a);
  for (const [table, col, how] of NAME_COLUMNS) {
    if (has(L, table, col)) x('UPDATE ' + (how === 'replace' ? 'OR REPLACE ' : '') + table + ' SET "' + col + '"=? WHERE "' + col + '"=?', to, from);
  }
  // names kept inside other values
  const locked = '#locked:' + from + ':';   // books set aside after a lost recovery code
  x('UPDATE companies SET owner = ? || substr(owner, ?) WHERE substr(owner, 1, ?) = ?', '#locked:' + to + ':', locked.length + 1, locked.length, locked);
  for (const r of L.rows('SELECT file, keys FROM companies')) {
    const k = JSON.parse(r.keys); let ch = false;
    if (k.owner === from) { k.owner = to; ch = true; }
    if (k.members && k.members[from]) { k.members[to] = k.members[from]; delete k.members[from]; ch = true; }
    if (k.members) for (const m of Object.values(k.members)) if (m && m.by === from) { m.by = to; ch = true; }
    if (ch) x('UPDATE companies SET keys=? WHERE file=?', JSON.stringify(k), r.file);
  }
  x('DELETE FROM acct_tokens WHERE user=?', from);
  for (const r of L.rows('SELECT id, data FROM invites')) {
    const i = JSON.parse(r.data); let ch = false;
    if (i.by === from) { i.by = to; ch = true; } if (i.usedBy === from) { i.usedBy = to; ch = true; }
    if (ch) x('UPDATE invites SET data=? WHERE id=?', JSON.stringify(i), r.id);
  }
  for (const u of L.users()) {
    let ch = false;
    if (u.invitedBy === from) { u.invitedBy = to; ch = true; }
    if (u.approvedBy === from || u.approvedBy === from + ' (friend invite)') { u.approvedBy = to + u.approvedBy.slice(from.length); ch = true; }
    if (ch) L.saveUser(u);
  }
}

/** Things only held in memory while the server is awake (call after the rename is saved). */
export function moveNameInMemory(L, from, to) {
  for (const t of L._schedRows || []) if (t.user === from) t.user = to;   // a scheduled task being written right now lands under the new name
  if (L.aiAppsCache) L.aiAppsCache.delete(from);
  if (L.tai) {
    if (L.tai.run && L.tai.run.has(from)) { L.tai.run.set(to, L.tai.run.get(from)); L.tai.run.delete(from); }
    for (const map of [L.tai.ans, L.tai.agent, L.tai.build, L.tai.files]) if (map) for (const [k, v] of map) if (v === from) map.set(k, to);
  }
}
