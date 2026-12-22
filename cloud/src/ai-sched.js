// TrivediAI scheduled tasks (Dec 19 2026): "every weekday at 7am give me the weather for Evansville and today's news".
//
// A person makes a scheduled task in chat (the AI calls schedule_task, the page keeps the schedule) or in the "Scheduled" panel on trivedipos.com/ai.
// A task is: what to do (a chat question), when (once, daily, weekdays, weekly on a day, monthly on a day, at a time of day in the person's own
// time zone), and which chat it posts into. At the time THIS server runs it like a normal chat question on the Mac (web search on, pictures and
// video through the same make tools when the person may make them) and puts the answer into that chat, labelled "Scheduled"; the chat gets an unread dot.
//
// What wakes it up: the Ledger Durable Object sets its own alarm for the next due time (and every few seconds while an answer is being written);
// the Worker's 15-minute timer (index.js scheduled) also calls schedTick as a safety net. The AI work is done by the Mac over the same lines as chat
// (ai_start / ai_read in studio.js), so the Mac's answer state lives in memory here only while the object is awake; everything that must survive
// (the schedule, the answer so far) is in tables tai_sched and tai_chat.
// If the Mac is off or busy at the time, the run is tried again every 2 minutes for up to 2 hours; after that it is marked "missed" with a note.
//
// Limits: 10 tasks per person; nothing more often than once a day at a chosen time (so never more than hourly).
import { studioRpc } from './studio.js';
import { appOn } from './accounts.js';
import { runLookup, MAX_LOOKUPS } from './ai-apps.js';
import { connected, CONNECT_TOOLS } from './ai-connect.js';   // a scheduled "how's my day" reads the person's own e-mail and calendar
import { markPriv, kinds } from './ai-private.js';
import { checkPrompt, wantsUncensored, safeLists, modelFor } from './ai-safety.js';   // Dec 21 2026
import { SYSTEM, NO_MEDIA, NO_MEDIA_OFF, MEDIA_OFF, CHAT_MAX, cleanMake, mediaInfo, models, W, bare, tag, tagJob } from './ai.js';

export const MAX_TASKS = 10, MAX_PROMPT = 2000, RETRY_WINDOW = 2 * 3600 * 1000, RETRY_EVERY = 2 * 60 * 1000, POLL_EVERY = 4000, MAX_RUN = 25 * 60 * 1000, MAX_START = 3;
const REPEATS = ['once', 'daily', 'weekdays', 'weekly', 'monthly'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const chatId = s => (/^[a-z0-9]{4,40}$/.test(String(s || '')) ? String(s) : '');

export function schedInit(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS tai_sched(user TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, prompt TEXT NOT NULL, rep TEXT NOT NULL, hhmm TEXT NOT NULL, day TEXT NOT NULL DEFAULT \'\', date TEXT NOT NULL DEFAULT \'\', ' +
    'tz TEXT NOT NULL, chat TEXT NOT NULL DEFAULT \'\', proj TEXT NOT NULL DEFAULT \'\', model TEXT NOT NULL DEFAULT \'\', email INTEGER NOT NULL DEFAULT 0, paused INTEGER NOT NULL DEFAULT 0, ' +
    'next INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT \'\', made INTEGER NOT NULL, ' +
    'due INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, runid TEXT NOT NULL DEFAULT \'\', runfrom INTEGER NOT NULL DEFAULT 0, runat INTEGER NOT NULL DEFAULT 0, buf TEXT NOT NULL DEFAULT \'\', retry INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user, id))');
  try { sql.exec("ALTER TABLE tai_sched ADD COLUMN src TEXT NOT NULL DEFAULT ''"); } catch (e) { /* already there */ }   // the source chips of the run being written
}

// ---------------------------------------------------------------- time (in the person's own time zone, with daylight saving)
const FMT = new Map();
function fmt(tz) {
  let f = FMT.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); FMT.set(tz, f); }
  return f;
}
export const validTz = tz => { try { if (typeof tz !== 'string' || !tz || tz.length > 60) return false; fmt(tz); return true; } catch (e) { return false; } };
function parts(ms, tz) {   // the wall clock in that zone at that moment
  const o = {}; for (const p of fmt(tz).formatToParts(new Date(ms))) o[p.type] = Number(p.value);
  return { y: o.year, mo: o.month, d: o.day, h: o.hour % 24, mi: o.minute, s: o.second };
}
const offsetAt = (ms, tz) => { const p = parts(ms, tz); return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000; };   // wall clock minus UTC, in ms
// The moment a wall-clock time happens in a zone. A time that happens twice (clocks go back) is the first one; a time that does not exist
// (clocks go forward, e.g. 2:30 AM) is run at the same moment as the hour after it (3:30 AM).
export function localToUtc(y, mo, d, h, mi, tz) {
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const offs = [...new Set([offsetAt(wall - 86400000, tz), offsetAt(wall + 86400000, tz)])];
  const ok = offs.map(o => wall - o).filter(t => offsetAt(t, tz) === wall - t).sort((a, b) => a - b);
  return ok.length ? ok[0] : wall - offs[0];
}
const daysIn = (y, mo) => new Date(Date.UTC(y, mo, 0)).getUTCDate();
const hm = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m && +m[1] < 24 && +m[2] < 60 ? [+m[1], +m[2]] : null; };

// The first time after `after` (ms) that the task runs, or 0 when there is none (a one-time task that is over).
export function nextRun(t, after) {
  const tm = hm(t.hhmm), tz = t.tz; if (!tm || !validTz(tz)) return 0;
  const [h, mi] = tm;
  if (t.rep === 'once') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t.date || ''); if (!m) return 0;
    const at = localToUtc(+m[1], +m[2], +m[3], h, mi, tz); return at > after ? at : 0;
  }
  const p0 = parts(after, tz);
  for (let i = 0; i < 400; i++) {   // walk the person's calendar days from today
    const day = new Date(Date.UTC(p0.y, p0.mo - 1, p0.d + i)), y = day.getUTCFullYear(), mo = day.getUTCMonth() + 1, d = day.getUTCDate(), dow = day.getUTCDay();
    const fits = t.rep === 'daily' ? true : t.rep === 'weekdays' ? dow >= 1 && dow <= 5 : t.rep === 'weekly' ? dow === Number(t.day) : t.rep === 'monthly' ? d === Math.min(Number(t.day), daysIn(y, mo)) : false;   // the 31st runs on the last day of a shorter month
    if (!fits) continue;
    const at = localToUtc(y, mo, d, h, mi, tz); if (at > after) return at;
  }
  return 0;
}
const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10 > 3 ? 0 : n % 10] || 'th');
const clock = s => { const [h, mi] = hm(s) || [0, 0]; return (h % 12 || 12) + ':' + String(mi).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
export function describe(t) {   // in plain words, for the card and the panel
  const at = clock(t.hhmm);
  if (t.rep === 'daily') return 'every day at ' + at;
  if (t.rep === 'weekdays') return 'every weekday at ' + at;
  if (t.rep === 'weekly') return 'every ' + (DAY_NAMES[Number(t.day)] || 'week') + ' at ' + at;
  if (t.rep === 'monthly') return 'on the ' + ord(Number(t.day)) + ' of every month at ' + at;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t.date || '');
  return 'once on ' + (m ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1] : '?') + ' at ' + at;
}

// ---------------------------------------------------------------- what a person may send
function cleanSpec(b, now) {   // -> { ok: {rep, hhmm, day, date, tz} } or { error }
  const rep = String(b.repeat || b.rep || '').toLowerCase();
  if (!REPEATS.includes(rep)) return { error: 'Choose how often: once, every day, every weekday, every week or every month.' };
  const tm = /^(\d{1,2}):(\d{2})/.exec(String(b.time || '')), tz = String(b.tz || '');
  if (!tm || +tm[1] > 23 || +tm[2] > 59) return { error: 'Choose a time of day.' };
  if (!validTz(tz)) return { error: 'Your time zone could not be read. Reload the page and try again.' };
  const o = { rep, hhmm: String(+tm[1]).padStart(2, '0') + ':' + tm[2], day: '', date: '', tz };
  if (rep === 'weekly') {
    const v = String(b.day === undefined || b.day === null ? '' : b.day).trim().toLowerCase(), i = /^[0-6]$/.test(v) ? Number(v) : DAY_NAMES.findIndex(n => v && (n.toLowerCase() === v || n.toLowerCase().slice(0, 3) === v));
    if (i < 0) return { error: 'Choose the day of the week.' };
    o.day = String(i);
  } else if (rep === 'monthly') {
    const n = Number(String(b.day || '').replace(/\D/g, ''));
    if (!(n >= 1 && n <= 31)) return { error: 'Choose the day of the month (1 to 31).' };
    o.day = String(n);
  } else if (rep === 'once') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(b.date || ''));
    if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > daysIn(+m[1], +m[2])) return { error: 'Choose the date.' };
    o.date = m[0];
    if (nextRun(o, now) === 0) return { error: 'That time has already passed. Choose a time in the future.' };
  }
  return { ok: o };
}
const one = (sql, q, ...a) => sql.exec(q, ...a).toArray()[0] || null;
const row2out = (t, now) => ({ id: t.id, title: t.title, prompt: t.prompt, repeat: t.rep, time: t.hhmm, day: t.day, date: t.date, tz: t.tz, when: describe(t), chat: t.chat, proj: t.proj, model: t.model, email: !!t.email, paused: !!t.paused,
  next: t.paused ? 0 : t.next, last: t.last, note: t.note, running: !!t.due, finished: t.rep === 'once' && !t.next && !t.due });
const titleOf = p => { const s = String(p || '').replace(/\s+/g, ' ').trim(); return s.length > 60 ? s.slice(0, 57) + '...' : s; };
const newId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ---------------------------------------------------------------- the person's side (/api/tai/sched*)
export async function schedUser(L, req, p, me, H, can) {
  if (!p.startsWith('/api/tai/sched')) return null;
  if (!can) return H.json(403, { error: 'TrivediAI is not turned on for your login. Ask the owner to turn it on.' });
  const sql = L.sql, u = me.username, now = L.schedNow ? L.schedNow() : Date.now();
  const mine = id => one(sql, 'SELECT * FROM tai_sched WHERE user=? AND id=?', u, String(id || '').slice(0, 40));
  if (p === '/api/tai/sched' && req.method === 'GET') {
    const rows = sql.exec('SELECT * FROM tai_sched WHERE user=? ORDER BY made', u).toArray();
    return H.json(200, { tasks: rows.map(t => row2out(t, now)), unread: sql.exec('SELECT id FROM tai_chat WHERE user=? AND unread=1', u).toArray().map(r => r.id), max: MAX_TASKS, now });
  }
  if (req.method !== 'POST') return H.json(404, { error: 'Not found' });
  const b = await H.jbody(20000);
  if (p === '/api/tai/sched') {   // make one
    const prompt = String(b.prompt || '').trim();
    if (!prompt) return H.json(400, { error: 'Say what the AI should do.' });
    if (prompt.length > MAX_PROMPT) return H.json(400, { error: 'That is too long. Keep it under ' + MAX_PROMPT + ' letters.' });
    if (sql.exec('SELECT COUNT(*) n FROM tai_sched WHERE user=?', u).one().n >= MAX_TASKS) return H.json(400, { error: 'You already have ' + MAX_TASKS + ' scheduled tasks. Delete one first.' });
    const sp = cleanSpec(b, now); if (sp.error) return H.json(400, { error: sp.error });
    const s = sp.ok, id = newId(), chat = chatId(b.chat), proj = b.proj && one(sql, 'SELECT 1 x FROM tai_proj WHERE user=? AND id=?', u, chatId(b.proj)) ? chatId(b.proj) : '';
    const t = { id, title: titleOf(b.title || prompt), prompt, ...s, chat, proj, model: String(b.model || '').slice(0, 120), email: b.email === true ? 1 : 0, paused: 0, next: 0, last: 0, note: '', made: now };
    t.next = nextRun(t, now);
    sql.exec('INSERT INTO tai_sched(user,id,title,prompt,rep,hhmm,day,date,tz,chat,proj,model,email,paused,next,last,note,made) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', u, t.id, t.title, t.prompt, t.rep, t.hhmm, t.day, t.date, t.tz, t.chat, t.proj, t.model, t.email, 0, t.next, 0, '', now);
    L.log(u, 'TrivediAI: scheduled a task (' + describe(t) + ')'); schedArm(L, now);
    return H.json(200, { task: row2out(mine(id), now) });
  }
  const t = mine(b.id);
  if (!t) return H.json(404, { error: 'That scheduled task is gone.' });
  if (p === '/api/tai/sched/delete') { sql.exec('DELETE FROM tai_sched WHERE user=? AND id=?', u, t.id); return H.json(200, { ok: true }); }
  if (p === '/api/tai/sched/pause') {
    const paused = b.paused === false ? 0 : 1;
    if (paused) sql.exec('UPDATE tai_sched SET paused=1 WHERE user=? AND id=?', u, t.id);
    else { const nx = nextRun(t, now); sql.exec('UPDATE tai_sched SET paused=0, held=\'\', next=?, note=? WHERE user=? AND id=?', nx, t.rep === 'once' && !nx ? 'That time has already passed.' : t.note, u, t.id); }
    schedArm(L, now); return H.json(200, { task: row2out(mine(t.id), now) });
  }
  if (p === '/api/tai/sched/run') {   // "Run now"
    if (t.due) return H.json(400, { error: 'It is running right now.' });
    sql.exec('UPDATE tai_sched SET next=? WHERE user=? AND id=?', now, u, t.id); schedArm(L, now);
    return H.json(200, { task: row2out(mine(t.id), now) });
  }
  if (p === '/api/tai/sched/update') {
    const prompt = b.prompt === undefined ? t.prompt : String(b.prompt || '').trim();
    if (!prompt) return H.json(400, { error: 'Say what the AI should do.' });
    if (prompt.length > MAX_PROMPT) return H.json(400, { error: 'That is too long. Keep it under ' + MAX_PROMPT + ' letters.' });
    const sp = cleanSpec({ repeat: t.rep, time: t.hhmm, day: t.day, date: t.date, tz: t.tz, ...b }, now); if (sp.error) return H.json(400, { error: sp.error });
    const s = sp.ok, chat = b.chat === undefined ? t.chat : chatId(b.chat), proj = b.proj === undefined ? t.proj : (b.proj && one(sql, 'SELECT 1 x FROM tai_proj WHERE user=? AND id=?', u, chatId(b.proj)) ? chatId(b.proj) : '');
    const n = { ...t, ...s, prompt, chat, proj }, nx = t.paused ? 0 : nextRun(n, now);
    sql.exec('UPDATE tai_sched SET title=?, prompt=?, rep=?, hhmm=?, day=?, date=?, tz=?, chat=?, proj=?, model=?, email=?, next=?, note=\'\' WHERE user=? AND id=?', b.title ? titleOf(b.title) : titleOf(prompt), prompt, s.rep, s.hhmm, s.day, s.date, s.tz, chat, proj,
      b.model === undefined ? t.model : String(b.model || '').slice(0, 120), b.email === undefined ? t.email : (b.email === true ? 1 : 0), nx, u, t.id);
    schedArm(L, now); return H.json(200, { task: row2out(mine(t.id), now) });
  }
  return H.json(404, { error: 'Not found' });
}
// What the page may do with the AI's schedule_task call: only a schedule the page can send as it is (nothing else).
export function cleanSchedule(m, now = Date.now()) {
  if (!m || typeof m !== 'object') return null;
  const prompt = String(m.prompt || '').trim().slice(0, MAX_PROMPT); if (!prompt) return null;
  const sp = cleanSpec({ ...m, tz: 'UTC' }, now - 86400000 * 2);   // the time zone is the person's browser's; only the shape is checked here
  if (sp.error) return null;
  const o = { prompt, repeat: sp.ok.rep, time: sp.ok.hhmm };
  if (sp.ok.day) o.day = sp.ok.rep === 'weekly' ? DAY_NAMES[Number(sp.ok.day)].toLowerCase() : sp.ok.day;
  if (sp.ok.date) o.date = sp.ok.date;
  return o;
}

// ---------------------------------------------------------------- running them
function setRow(L, t, f) {   // change columns of one task
  const ks = Object.keys(f); if (!ks.length) return; Object.assign(t, f);
  L.sql.exec('UPDATE tai_sched SET ' + ks.map(k => k + '=?').join(', ') + ' WHERE user=? AND id=?', ...ks.map(k => f[k]), t.user, t.id);
}
function userOf(L, name) { const r = one(L.sql, 'SELECT data FROM users WHERE username=?', name); try { return r ? JSON.parse(r.data) : null; } catch (e) { return null; } }
function addToChat(L, t, msgs, now) {   // the server writes into the person's saved chat (the page merges these in: chats/save keeps messages that have "srv")
  const sql = L.sql, u = t.user;
  let id = chatId(t.chat), row = id ? one(sql, 'SELECT data, title FROM tai_chat WHERE user=? AND id=?', u, id) : null, data = [];
  if (row) { try { data = JSON.parse(row.data); } catch (e) { data = []; } }
  else {
    if (!id) id = 'sc' + now.toString(36) + Math.random().toString(36).slice(2, 6);
    const proj = t.proj && one(sql, 'SELECT 1 x FROM tai_proj WHERE user=? AND id=?', u, t.proj) ? t.proj : '';
    sql.exec('INSERT OR IGNORE INTO tai_chat(user,id,title,data,upd,proj,unread) VALUES(?,?,?,?,?,?,0)', u, id, ('Scheduled: ' + t.title).slice(0, 120), '[]', now, proj);
    setRow(L, t, { chat: id });
  }
  data = data.concat(msgs);
  let s = JSON.stringify(data); while (s.length > CHAT_MAX && data.length > 4) { data.splice(0, 2); s = JSON.stringify(data); }   // a very long chat loses its oldest messages, never the new ones
  sql.exec('UPDATE tai_chat SET data=?, upd=?, unread=1 WHERE user=? AND id=?', s, now, u, id);
}
const label = (t, due) => ({ id: t.id, title: t.title, when: describe(t), at: due });
function keep(L, t, now, f) { setRow(L, t, { due: 0, tries: 0, runid: '', runfrom: 0, runat: 0, buf: '', src: '', used: '', retry: 0, ...f }); }   // one run is over

async function startMedia(L, t, user, mk, canMake) {   // the AI chose a picture / video: start it as the normal job (the page then watches it, like any other)
  const who = { who: t.user, admin: !!user.admin }, mode = mk.mode, w = 'mac';   // the Mac makes pictures and video (PC pictures are off, see ai.js PC_PICTURES)
  const no = checkPrompt(mk.prompt); if (no) throw new Error(no.message);
  const r = tagJob(w, (await studioRpc(L, 'media_new', { ...who, mode, prompt: mk.prompt, shape: mk.shape, seconds: mk.seconds || 5, source: false, from: '', change: '' }, null, w)).data);
  return r.job;
}

async function finishRun(L, t, user, r, now, D) {
  const text = String(t.buf || '').trim(), due = t.due, key = 's:' + t.id + ':' + due, lab = label(t, due), msgs = [], model = String(r.model || '').replace(/:latest$/, '');
  const mi = mediaInfo(L), allow = !!user.admin || appOn(user, 'aimedia'), mk = allow ? cleanMake(r.make) : null;
  let src = []; try { src = JSON.parse(t.src || '[]'); } catch (e) { /* none */ }
  msgs.push({ role: 'user', content: t.prompt, srv: key + 'u', sched: lab, at: now });
  if (text) msgs.push({ role: 'assistant', content: text, ...(src.length ? { src } : {}), srv: key, sched: lab, at: now, meta: (model ? model + ' · ' : '') + 'scheduled' });
  let mdJob = '';
  if (mk && mi && mi.ready && (mk.mode === 'image' ? mi.image : mi.video)) {
    try {
      const job = await startMedia(L, t, user, mk);
      mdJob = job.id;
      msgs.push({ role: 'assistant', content: '', srv: key + 'm', sched: lab, at: now, media: { key: 'k' + now.toString(36), mode: mk.mode, state: 'waiting', prompt: mk.prompt, ask: { prompt: mk.prompt, shape: mk.shape, seconds: mk.seconds || 5 }, job: job.id } });
    } catch (e) { msgs.push({ role: 'assistant', content: '', srv: key + 'm', sched: lab, at: now, error: 'The ' + (mk.mode === 'video' ? 'video' : 'picture') + ' could not be started: ' + (e.message || 'the Mac did not answer.') }); }
  }
  if (r.error && !text && !mdJob) {   // the Mac stopped without an answer
    msgs.push({ role: 'assistant', content: '', srv: key, sched: lab, at: now, error: String(r.error) });
  } else if (!allow && cleanMake(r.make) && !text.includes(MEDIA_OFF)) {   // the task asked for a picture or video, and this login may not make them
    msgs.push({ role: 'assistant', content: '', srv: key + 'm', sched: lab, at: now, error: MEDIA_OFF });
  } else if (!text && !mdJob && msgs.length === 1) msgs.push({ role: 'assistant', content: '', srv: key, sched: lab, at: now, error: 'No answer came back.' });
  addToChat(L, t, msgs, now);
  if (t.used) markPriv(L, t.user, t.chat);
  keep(L, t, now, { last: now, note: r.error && !text && !mdJob ? 'It stopped with a problem: ' + String(r.error).slice(0, 150) : 'Ran at ' + new Date(now).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' });
  if (t.email && text) {   // e-mail the result, only when the site can send mail and the login has an address
    try {
      const C = L.cfg(), to = String(user.email || '').trim();
      if (D && D.sendMail && C.mail && C.mail.user && D.validEmail(to)) await D.sendMail(C.mail, { to, fromName: 'TrivediAI', subject: 'TrivediAI: ' + t.title, text: text.slice(0, 20000) + '\n\n(' + describe(t) + ' - manage it at https://trivedipos.com/ai)' });
    } catch (e) { L.log('scheduled task e-mail to', t.user, 'failed:', e && e.message); }
  }
}
function giveUp(L, t, now, why) {   // two hours of trying, or something that cannot work: tell the person in the chat
  const lab = label(t, t.due);
  addToChat(L, t, [{ role: 'user', content: t.prompt, srv: 's:' + t.id + ':' + t.due + 'u', sched: lab, at: now }, { role: 'assistant', content: '', srv: 's:' + t.id + ':' + t.due, sched: lab, at: now, error: 'Missed. ' + why }], now);
  keep(L, t, now, { last: now, note: 'Missed: ' + why });
}
function waitRetry(L, t, now, why) { setRow(L, t, { tries: t.tries + 1, retry: now + RETRY_EVERY, note: 'Waiting to run: ' + why }); }

async function stepRun(L, t, user, now, D, st) {
  const late = now - t.due > RETRY_WINDOW;
  const can = !!user.admin || appOn(user, 'ai') || appOn(user, 'aimedia');
  if (!can || user.disabled) { keep(L, t, now, { paused: 1, note: 'Paused: TrivediAI is turned off for this login.' }); return; }
  if (t.retry > now) return;
  if (!t.runid) {
    if (late) return giveUp(L, t, now, 'The AI computer was not available for 2 hours after ' + describe(t) + '.');
    if (st.started >= MAX_START) return;
    const every = await models(L), showAll = wantsUncensored(L.sql, user), ms = safeLists(every, showAll), has = (w, m) => !!(ms[w] && (ms[w].models || []).some(x => x.name === m)), load = w => (ms[w] ? (ms[w].busy || 0) / Math.max(1, ms[w].max || 1) : 9);
    if (!ms.mac && !ms.pc) return waitRetry(L, t, now, 'the AI computer is not connected.');
    const want = has('mac', t.model) || has('pc', t.model) ? t.model : '', order = ['mac', 'pc'].filter(w => ms[w]).sort((a, b) => (want && has(a, want) !== has(b, want) ? (has(a, want) ? -1 : 1) : load(a) - load(b) || (a === 'mac' ? -1 : 1)));
    const allow = !!user.admin || appOn(user, 'aimedia'), mi = allow ? mediaInfo(L) : null, canMake = { image: !!(mi && mi.ready && mi.image), video: !!(mi && mi.ready && mi.video) };
    let notes = '';
    if (t.proj) { const pr = one(L.sql, 'SELECT name, notes FROM tai_proj WHERE user=? AND id=?', t.user, t.proj); if (pr && pr.notes.trim()) notes += '\n\nThis chat is in the person\'s project "' + pr.name + '". Their notes for the project (follow them):\n' + pr.notes; }
    if (!allow) notes += NO_MEDIA_OFF; else if (!canMake.image && !canMake.video) notes += NO_MEDIA;
    notes += '\n\nThis is a scheduled task: the person asked for it to run by itself (' + describe(t) + '), and nobody is waiting to answer questions. Do the whole task now and give the finished result. Do not ask questions and do not offer options.';
    const mine = connected(L, t.user), apps = Object.keys(mine).length ? mine : undefined;   // only e-mail / calendar: the other apps' on/off switches live in the person's browser
    let err = null;
    for (const w of order) {
      const use = modelFor(every, ms, w, want);
      if (use === null) { err = new Error('No AI model is available right now.'); continue; }
      const body = new TextEncoder().encode(JSON.stringify({ model: use, uncensored: showAll || undefined, media: canMake, build: false, schedule: false, tz: t.tz, apps, messages: [{ role: 'system', content: SYSTEM + notes }, { role: 'user', content: t.prompt }] }));
      try { const r = (await studioRpc(L, 'ai_start', {}, body, w)).data; st.started++; setRow(L, t, { runid: tag(w, r.id), runfrom: 0, runat: now, buf: '', src: '', used: '', retry: now + POLL_EVERY, note: 'Running…' }); return; }
      catch (e) { err = e; if (![400, 503].includes(e.code)) break; }
    }
    return waitRetry(L, t, now, (err && err.message) || 'the AI computer did not answer.');
  }
  // an answer is being written on the Mac: read what is new
  let r;
  try { r = (await studioRpc(L, 'ai_read', { id: bare(t.runid), from: t.runfrom }, null, W(t.runid))).data; }
  catch (e) {
    if (e.code === 503 || e.code === 502) { setRow(L, t, { retry: now + 30000 }); return late && now - t.runat > MAX_RUN ? giveUp(L, t, now, 'The AI computer went away while it was working.') : undefined; }
    setRow(L, t, { runid: '', buf: '', runfrom: 0, tries: t.tries + 1, retry: now + RETRY_EVERY, note: 'Waiting to run again: ' + (e.message || 'the answer was lost.') });   // the Mac forgot the answer (it restarted): start it again
    return;
  }
  const buf = t.buf + (r.text || ''); setRow(L, t, { buf, runfrom: r.next || t.runfrom, retry: now + POLL_EVERY });
  if (r.ask && typeof r.ask === 'object' && Number.isInteger(r.ask.n) && !r.done) await schedLookup(L, t, user, r.ask);
  if (r.done) { if (r.error && !buf.trim() && !r.make && t.tries < 2) { setRow(L, t, { runid: '', buf: '', runfrom: 0, tries: t.tries + 1, retry: now + RETRY_EVERY, note: 'Trying again: ' + String(r.error).slice(0, 100) }); return; } await finishRun(L, t, user, r, now, D); return; }
  if (now - t.runat > MAX_RUN) { try { await studioRpc(L, 'ai_stop', { id: bare(t.runid) }, null, W(t.runid)); } catch (e) { /* gone */ } await finishRun(L, t, user, { ...r, done: true, error: buf.trim() ? '' : 'It took too long.' }, now, D); }
}

// The AI asked to read the person's own e-mail or calendar while doing a scheduled task: run it as them, hand the text back, keep the source chip.
async function schedLookup(L, t, user, ask) {
  const asked = (L.schedAsked = L.schedAsked || new Set()), key = t.runid + ':' + ask.n;
  if (asked.has(key)) return;
  if (asked.size > 500) asked.clear();
  asked.add(key);
  const done = [...asked].filter(k => k.startsWith(t.runid + ':')).length;
  const used = CONNECT_TOOLS[String(ask.tool || '')];
  if (used) setRow(L, t, { used: kinds(t.used, used), priv: kinds(t.priv, used) });
  const res = done > MAX_LOOKUPS + 2 ? { ok: false, text: 'No more lookups are allowed for this answer. Answer now with what you have.' }
    : await runLookup(L, user, { now: () => Date.now() }, Object.keys(connected(L, t.user)), String(ask.tool || ''), ask.args, t.tz);   // no drafts here: nobody asked in a chat just now
  try { await studioRpc(L, 'ai_tool', { id: bare(t.runid), n: ask.n, result: res.text.slice(0, 6000) }, null, W(t.runid)); } catch (e) { return; /* the Mac stopped waiting */ }
  if (res.ok && res.src) { let src = []; try { src = JSON.parse(t.src || '[]'); } catch (e) { /* none */ } setRow(L, t, { src: JSON.stringify(src.concat([res.src]).slice(0, 8)) }); }
}

// Run what is due, and move the runs that are going. `D` = what only the Ledger object has ({ sendMail, validEmail }).
export async function schedTick(L, now = Date.now(), D = null) {
  if (L._schedBusy) return; L._schedBusy = true;
  try {
    const st = { started: 0 };
    const rows = L._schedRows = L.sql.exec('SELECT * FROM tai_sched ORDER BY due DESC, next').toArray();   // a rename in the middle updates these (account-names.js)
    for (const t of rows) {
      try {
        if (!t.due) {
          if (t.paused || !t.next || t.next > now) continue;
          const due = t.next, nx = t.rep === 'once' ? 0 : nextRun(t, now);
          setRow(L, t, { due, next: nx, tries: 0, runid: '', runfrom: 0, runat: 0, buf: '', retry: 0, note: '' });
          if (t.rep === 'once') setRow(L, t, { next: 0 });
        }
        const user = userOf(L, t.user);
        if (!user) { L.sql.exec('DELETE FROM tai_sched WHERE user=?', t.user); continue; }
        await stepRun(L, t, user, now, D, st);
      } catch (e) { try { setRow(L, t, { retry: now + RETRY_EVERY, note: 'Waiting to run: ' + String((e && e.message) || e).slice(0, 150) }); } catch (x) { /* next tick */ } }
    }
  } finally { L._schedBusy = false; L._schedRows = null; schedArm(L, now); }
}
export function schedArm(L, now = Date.now()) {   // wake up at the next moment something is due
  let at = Infinity;
  for (const t of L.sql.exec('SELECT due, retry, next, paused FROM tai_sched').toArray()) {
    if (t.due) at = Math.min(at, Math.max(t.retry || 0, now + 1000));
    else if (!t.paused && t.next) at = Math.min(at, t.next);
  }
  L.schedAt = isFinite(at) ? at : 0;
  if (isFinite(at)) { try { L.ctx.storage.setAlarm(Math.max(at, now + 500)); } catch (e) { /* the 15-minute timer wakes it */ } }
}
