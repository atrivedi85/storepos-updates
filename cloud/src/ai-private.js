// TrivediAI chats that used a person's e-mail or calendar (owner's decision Dec 21 2026: "Erase Gmail-related chats only").
//
// When somebody else (the owner) or an e-mail link resets a password or two-step sign-in, ai-connect.js connForget() removes the saved connections
// and calls erasePrivate() here: whoever gets in afterwards must not find the old answers that quote the mail either. Ordinary chats stay.
//
// How a chat is known to have used them:
//   * tai_priv (user, chat): written by the server the moment a mail / calendar lookup runs for a chat (ai.js /api/tai/part, ai-sched.js), and when a saved
//     chat carries a "From Gmail" / "From Calendar" chip or a draft card. It stays even when the chat was deleted, so its traces can still be found.
//   * a scan of every saved chat for those chips, draft cards or mail_* / calendar_* calls (chats from before the marker).
// What goes with such a chat: its messages (chips, stored results and draft cards are inside them), "Report this answer" copies, memory facts saved in it,
// pictures / videos / documents made in it (queued for the AI computer, table tai_jobdel). Its id is kept in tai_gone so an open page cannot save it back.
// Scheduled tasks that used mail / calendar are kept, paused, and carry on once the person has connected again (resumeHeld).
import { studioRpc, studioOnline } from './studio.js';
import { nextRun, schedArm } from './ai-sched.js';
import { connected, CONNECT_TOOLS } from './ai-connect.js';

const RETRY_AFTER = 10 * 60e3;
const PAUSED_NOTE = 'Paused because your password or two-step sign-in was reset. Connect your e-mail or calendar again to carry on.';
const jobId = s => (/^(pc)?[a-z0-9]{6,32}$/.test(String(s || '')) ? String(s) : '');

export function privInit(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS tai_priv(user TEXT NOT NULL, chat TEXT NOT NULL, PRIMARY KEY(user, chat))');
  sql.exec('CREATE TABLE IF NOT EXISTS tai_gone(user TEXT NOT NULL, chat TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(user, chat))');
  sql.exec("CREATE TABLE IF NOT EXISTS tai_jobdel(id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, target TEXT NOT NULL, jobs TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0, ver TEXT NOT NULL DEFAULT '', err TEXT NOT NULL DEFAULT '')");
  for (const q of ["ALTER TABLE tai_mem ADD COLUMN chat TEXT NOT NULL DEFAULT ''",     // the chat a fact was saved in
    "ALTER TABLE tai_sched ADD COLUMN used TEXT NOT NULL DEFAULT ''",                  // what the run being written has looked at
    "ALTER TABLE tai_sched ADD COLUMN priv TEXT NOT NULL DEFAULT ''",                  // what any run of this task has looked at: 'mail', 'calendar'
    "ALTER TABLE tai_sched ADD COLUMN held TEXT NOT NULL DEFAULT ''"]) {               // paused by a reset until these are connected again
    try { sql.exec(q); } catch (e) { /* already there */ }
  }
}

export const markPriv = (L, user, chat) => { if (chat) L.sql.exec('INSERT OR IGNORE INTO tai_priv(user,chat) VALUES(?,?)', user, chat); };
export const isGone = (L, user, chat) => !!L.one('SELECT 1 x FROM tai_gone WHERE user=? AND chat=?', user, chat);
export const kinds = (...lists) => [...new Set(lists.flatMap(s => String(s || '').split(',')).filter(Boolean))].sort().join(',');

/** What one saved message shows it used: 'mail', 'calendar' or nothing. */
export function usedBy(m) {
  const out = [];
  if (!m || typeof m !== 'object') return out;
  for (const x of Array.isArray(m.src) ? m.src : []) if (x && (x.app === 'mail' || x.app === 'calendar' || x.app === 'github' || x.draft)) out.push(x.app === 'calendar' || x.app === 'github' ? x.app : 'mail');
  for (const c of Array.isArray(m.tool_calls) ? m.tool_calls : []) { const k = CONNECT_TOOLS[c && c.function && c.function.name]; if (k) out.push(k); }
  if (m.draft) out.push('mail');
  if ((Array.isArray(m.src) ? m.src : []).some(x => x && x.app === 'books')) out.push('books');   // Dec 30 2026: the person sent numbers from their Ledger Desk to the AI in this chat
  return out;
}
export const usedPrivate = msgs => Array.isArray(msgs) && msgs.some(m => usedBy(m).length);

function erasedJobs(msgs) {   // pictures, videos, ads and documents made in the chat: their description may quote the mail
  const out = [];
  for (const m of msgs) if (m && m.media && m.media.mode !== 'code' && jobId(m.media.job)) out.push(m.media.job);
  return out;
}

/** The reset: everything of `user` that came from their mail or calendar. Returns how much went. */
export function erasePrivate(L, user, why) {
  const sql = L.sql, now = Date.now();
  const ids = new Set(L.rows('SELECT chat FROM tai_priv WHERE user=?', user).map(r => r.chat)), saved = new Map();
  const taskUsed = new Map();   // scheduled task id -> what its old results show
  for (const r of L.rows('SELECT id, data FROM tai_chat WHERE user=?', user)) {
    let msgs = []; try { msgs = JSON.parse(r.data); } catch (e) { /* damaged: only the marker can tell */ }
    if (!Array.isArray(msgs)) msgs = [];
    for (const m of msgs) if (m && m.sched && usedBy(m).length) taskUsed.set(m.sched.id, kinds(taskUsed.get(m.sched.id), usedBy(m).join(',')));
    if (usedPrivate(msgs)) ids.add(r.id);
    saved.set(r.id, msgs);
  }
  let chats = 0, facts = 0, tasks = 0; const jobs = [];
  for (const id of ids) {
    const msgs = saved.get(id);
    if (msgs) {
      chats++; jobs.push(...erasedJobs(msgs));
      for (const m of msgs) for (const o of m && Array.isArray(m.mem) ? m.mem : []) if (o && o.op === 'remember') facts += sql.exec('DELETE FROM tai_mem WHERE user=? AND lower(fact)=lower(?) RETURNING id', user, String(o.fact || '')).toArray().length;
    }
    facts += sql.exec('DELETE FROM tai_mem WHERE user=? AND chat=? RETURNING id', user, id).toArray().length;
    sql.exec('DELETE FROM tai_report WHERE user=? AND chat=?', user, id);
    sql.exec('DELETE FROM tai_chat WHERE user=? AND id=?', user, id);
    sql.exec('INSERT OR REPLACE INTO tai_gone(user,chat,at) VALUES(?,?,?)', user, id, now);
  }
  sql.exec('DELETE FROM tai_priv WHERE user=?', user);
  // scheduled tasks: the schedule stays; one that used mail / calendar stops and drops what it was writing
  for (const t of L.rows('SELECT id, chat, due, next, paused, runid, used, priv, held FROM tai_sched WHERE user=?', user)) {
    const k = kinds(t.priv, t.used, taskUsed.get(t.id));
    if (ids.has(t.chat)) sql.exec("UPDATE tai_sched SET chat='' WHERE user=? AND id=?", user, t.id);   // its next run starts a new chat
    if (!k) continue;
    sql.exec("UPDATE tai_sched SET due=0, tries=0, runid='', runfrom=0, runat=0, buf='', src='', used='', priv='', retry=0 WHERE user=? AND id=?", user, t.id);
    if (t.runid) stopAnswer(L, t.runid);
    if (!t.paused && (t.next || t.due)) { sql.exec('UPDATE tai_sched SET paused=1, held=?, note=? WHERE user=? AND id=?', kinds(t.held, k), PAUSED_NOTE, user, t.id); tasks++; }
  }
  // answers being written and drafts held in memory
  const M = L.tai;
  if (M) {
    if (M.lastDraft) M.lastDraft.delete(user);
    for (const [aid, who] of M.ans) {
      if (who !== user) continue;
      const on = (M.appsOn && M.appsOn.get(aid)) || [], chat = (M.chatOf && M.chatOf.get(aid)) || '';
      if (!on.includes('mail') && !on.includes('calendar') && !ids.has(chat)) continue;
      stopAnswer(L, aid);
      M.ans.delete(aid); if (M.run.get(user) === aid) M.run.delete(user); if (M.draft) M.draft.delete(aid);
    }
  }
  for (const [target, list] of [['mac', jobs.filter(j => !j.startsWith('pc'))], ['pc', jobs.filter(j => j.startsWith('pc')).map(j => j.slice(2))]]) {
    if (list.length) sql.exec('INSERT INTO tai_jobdel(user,target,jobs) VALUES(?,?,?)', user, target, JSON.stringify([...new Set(list)]));
  }
  if (chats || facts || tasks) L.log(user, 'TrivediAI: erased ' + chats + ' chat(s) that used e-mail or calendar, ' + facts + ' memory item(s); paused ' + tasks + ' scheduled task(s) (' + why + ')');
  if (jobs.length) later(L, runJobDeletes(L));
  return { chats, facts, tasks, jobs: jobs.length };
}
const later = (L, p) => { const q = p.catch(() => {}); try { L.ctx.waitUntil(q); } catch (e) { /* the timer tries again */ } };
function stopAnswer(L, aid) {
  const w = String(aid).startsWith('pc') ? 'pc' : 'mac';
  if (studioOnline(L, w)) later(L, studioRpc(L, 'ai_stop', { id: w === 'pc' ? String(aid).slice(2) : String(aid) }, null, w));
}

/** Ask a connected AI computer to remove the files of erased chats. Kept and tried again until it says done. */
export async function runJobDeletes(L, info = null, only = '') {
  const busy = (L.jobDelBusy = L.jobDelBusy || new Set()), ver = String((info && info.version) || '');
  await Promise.all(L.rows('SELECT * FROM tai_jobdel').map(async r => {
    if ((only && r.target !== only) || !studioOnline(L, r.target) || busy.has(r.id)) return;
    if (r.tries && Date.now() - r.last < RETRY_AFTER && (!ver || ver === r.ver)) return;
    busy.add(r.id);
    try {
      const d = (await studioRpc(L, 'delete_jobs', { who: [r.user], ids: JSON.parse(r.jobs) }, null, r.target)).data;
      if (!d || d.done !== true) throw new Error((d && d.why) || 'not finished yet');
      L.sql.exec('DELETE FROM tai_jobdel WHERE id=?', r.id);
    } catch (e) { L.sql.exec('UPDATE tai_jobdel SET tries=tries+1, last=?, err=?, ver=? WHERE id=?', Date.now(), String((e && e.message) || e).slice(0, 200), ver, r.id); }
    finally { busy.delete(r.id); }
  }));
}

/** The person connected again: tasks a reset had paused carry on once everything they used is back. */
export function resumeHeld(L, user, now = Date.now()) {
  const have = Object.keys(connected(L, user));
  let n = 0;
  for (const t of L.rows("SELECT * FROM tai_sched WHERE user=? AND held<>''", user)) {
    if (!t.held.split(',').every(k => have.includes(k))) continue;
    const next = nextRun(t, now);
    L.sql.exec("UPDATE tai_sched SET paused=0, held='', next=?, note=? WHERE user=? AND id=?", next, t.rep === 'once' && !next ? 'That time has already passed.' : '', user, t.id); n++;
  }
  if (n) schedArm(L, now);
}
