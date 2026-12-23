// Ledger Desk "Look up payees" (owner approved the plan Dec 22 2026): the website's part.
// The browser sends the uncategorized payee groups of one company; each name is cleaned again here (ledger/app/payeeclean.js) and only the
// cleaned words go to the owner's Mac, which searches the internet and suggests a category (home/agent/trivedi_home.py, payee_*).
// Kept here: a job in memory only (whose it is, and which of the Mac's numbers is which payee). Nothing is written down; the log gets counts.
//
//   GET  /api/ai/lookup-payees?file=              -> { payeeLookup, why, ai, lookup, canEdit, running: {id, total}|null }
//   POST /api/ai/lookup-payees { file, items: [{k, name, dir: 'out'|'in'}] (max 300), categories: [names], notes?, company? } -> { id, total }
//                                                  company: the company's name, only used to take its words OUT of what is searched
//   GET  /api/ai/lookup-payees?id=&from=N          -> { done, total, now: {k, step: 'search'|'read'|'think', site?}|null,
//                                                  items: [{k, state: 'found'|'unsure'|'none', what, category|null, conf, why, link: {title,url}|null, skip?}],
//                                                  next, note?, stopped?, error? }
//     done = how many of `total` have been delivered (finished when done >= total). `error` comes only with the last of the items;
//     a look-up the Mac gave up on has stopped: true and an error. `note` says why it is waiting.
//   POST /api/ai/lookup-payees/stop { id }         -> { ok }
// Errors are { error: plain words } with aiOff / lookupOff (not allowed yet), off (Mac or program not there), busy, gone (the job is lost).
import '../../ledger/app/payeeclean.js';
import { studioRpc, studioOnline, studioInfo } from './studio.js';
import { mayUse, mayWeb, OFF_TEXT, WEB_OFF_TEXT } from './ai-consent.js';
import { appOn } from './accounts.js';

const P = () => globalThis.LedgerPayee;
export const LIMITS = { items: 300, perDay: 1500, keep: 60 * 60e3, after: 60e3, fresh: 20e3 };
const MAC_OFF = 'Your Mac is not connected right now, so payees cannot be looked up. Check that it is on and awake.';
const MAC_OLD = 'The program on your Mac is too old to look up payees. Update it, then try again.';
const GONE = 'That look-up is no longer there (the Mac or the website restarted). Press Look up payees again.';
const BUSY_RUNNING = 'A look-up is already running. Stop it, or wait until it is done.';

const macSays = e => (e.code === 504 ? 'Your Mac did not answer in time. Try again.' : clip(e.message, 200));
const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export function payeeReady(L) {
  if (!studioOnline(L)) return { ok: false, why: MAC_OFF };
  const i = studioInfo(L);
  return i && i.payeeLookup === true ? { ok: true, why: '' } : { ok: false, why: MAC_OLD };
}

function mem(L) {
  if (L.payee) return L.payee;
  const M = L.payee = { jobs: new Map(), days: new Map() };
  M.stopFor = (user, file) => { for (const j of M.jobs.values()) if (j.user === user && j.file === file) stop(L, j); };   // a "yes" was taken back
  return M;
}
const who = j => ({ who: j.user });
function stop(L, j) {
  j.stopped = true;
  if (j.mac) studioRpc(L, 'payee_stop', { id: j.mac, ...who(j) }, null).catch(() => {});
}
export function payeeSweep(L, at = Date.now()) {
  if (!L.payee) return;
  for (const [id, j] of L.payee.jobs) if (at - j.seen > LIMITS.keep || (j.doneAt && at - j.doneAt > LIMITS.after)) { if (!j.doneAt) stop(L, j); L.payee.jobs.delete(id); }
}

// Names that must never be searched: the company's, and those of the people on it.
function ownNames(L, me, a, company) {
  const out = [clip(company, 120)];
  for (const n of new Set([me.username, a.owner, ...Object.keys((a.keys && a.keys.members) || {})])) {
    const u = n === me.username ? me : L.findUser(n) || {};
    out.push(n, u.name, u.email);
  }
  return out.filter(Boolean);
}

// The Mac's answer about one payee, checked once more before it reaches the page.
function cleanItem(x, j) {
  const k = j.keys[x && x.i];
  if (k === undefined) return null;
  const category = j.categories.has(x.category) ? x.category : null;
  let state = ['found', 'unsure', 'none'].includes(x.state) ? x.state : 'none';
  if (state === 'found' && !category) state = 'unsure';
  let conf = ['high', 'medium', 'low'].includes(x.conf) ? x.conf : 'low';
  if (conf === 'high' && (j.trimmed.has(x.i) || state !== 'found')) conf = 'medium';
  const u = x.link && String(x.link.url || '');
  const link = u && u.length <= 600 && /^https?:\/\/[^\s"'<>\\]+$/i.test(u) ? { title: clip(x.link.title, 140), url: u } : null;
  return { k, state, what: clip(x.what, 220), category, conf, why: clip(x.why, 220), link, ...(x.skip === 'refused' ? { skip: 'refused' } : {}) };
}

async function start(L, me, b, H) {
  const M = mem(L), bad = (code, error, more) => H.json(code, { error, ...more });
  const file = String(b.file || ''), a = L.access(me, file);
  if (a.role === 'view') return bad(403, 'You can only look at this company, so you cannot categorize its transactions.');
  if (!mayUse(L, me, file)) return bad(403, OFF_TEXT, { aiOff: true });
  if (!mayWeb(L, me, file)) return bad(403, WEB_OFF_TEXT, { lookupOff: true });
  if (!Array.isArray(b.items) || !b.items.length) return bad(400, 'There are no payees to look up.');
  if (b.items.length > LIMITS.items) return bad(413, 'That is too many at once: ' + LIMITS.items + ' payees at most.');
  const categories = [...new Set((Array.isArray(b.categories) ? b.categories : []).filter(c => typeof c === 'string' && c.trim() && c.length <= 120))].slice(0, 300);
  if (!categories.length) return bad(400, 'There are no categories to choose from.');
  const ready = payeeReady(L);
  if (!ready.ok) return bad(503, ready.why, { off: true });

  const own = ownNames(L, me, a, b.company), seen = new Set(), skipped = [], send = [], keys = [], trimmed = new Set();
  for (const it of b.items) {
    const k = it && typeof it.k === 'string' ? it.k.slice(0, 120) : '';
    if (!k || seen.has(k)) continue;
    seen.add(k);
    const c = P().clean(it.name, { own, business: it.biz === true });   // biz: a purchase on a credit card, or the person pressed "It's a business"; own names, taxes, checks and payment apps are still refused
    if (c.skip) { skipped.push({ k, state: 'none', what: '', category: null, conf: 'low', why: c.why, link: null, skip: c.skip }); continue; }
    const i = keys.push(k) - 1;
    if (c.trimmed) trimmed.add(i);
    send.push({ i, q: c.q, dir: it.dir === 'in' ? 'in' : 'out', trimmed: c.trimmed });
  }
  if (!seen.size) return bad(400, 'There are no payees to look up.');

  payeeSweep(L);
  for (const [id, j] of M.jobs) {
    if (j.user !== me.username) continue;
    if (!j.doneAt && !j.stopped && Date.now() - j.seen < LIMITS.fresh) return bad(409, BUSY_RUNNING, { busy: true, id });
    stop(L, j); M.jobs.delete(id);   // the page that started it is gone
  }
  const day = new Date().toISOString().slice(0, 10), used = M.days.get(me.username), n = used && used.day === day ? used.n : 0;
  if (n + send.length > LIMITS.perDay) return bad(429, 'That is too many payees for one day (' + LIMITS.perDay + '). Try again tomorrow.');
  const id = H.rnd(12).toString('hex');
  const j = { id, user: me.username, file, total: seen.size, skipped, keys, trimmed, categories: new Set(categories), mac: null, seen: Date.now(), doneAt: 0, stopped: false };
  M.jobs.set(id, j);   // taken before the Mac is asked, so two presses cannot both start
  if (send.length) {
    try {
      const body = new TextEncoder().encode(JSON.stringify({ items: send, categories, notes: String(b.notes || '').slice(0, 2000) }));
      const d = (await studioRpc(L, 'payee_start', who(j), body)).data || {};
      if (d.busy) { M.jobs.delete(id); return bad(429, clip(d.why, 200) || 'The Mac is busy with other look-ups. Try again in a few minutes.', { busy: true }); }
      if (typeof d.id !== 'string' || !d.id) throw Object.assign(new Error(MAC_OLD), { code: 503 });
      j.mac = d.id;
    } catch (e) { M.jobs.delete(id); return bad(503, /unknown request/i.test(e.message) ? MAC_OLD : macSays(e), { off: true }); }
    M.days.set(me.username, { day, n: n + send.length });
  }
  L.log(me.username, 'looked up payees on the internet: ' + send.length + ' searched, ' + skipped.length + ' not searched');
  return H.json(200, { id, total: j.total });
}

async function read(L, me, url, H) {
  payeeSweep(L);
  const M = mem(L), j = M.jobs.get(String(url.searchParams.get('id') || ''));
  if (!j || j.user !== me.username) return H.json(410, { error: GONE, gone: true });
  j.seen = Date.now();
  let allowed = false;
  try { allowed = L.access(me, j.file).role !== 'view' && mayUse(L, me, j.file) && mayWeb(L, me, j.file); } catch (e) { allowed = false; }
  if (!allowed) { stop(L, j); M.jobs.delete(j.id); return H.json(403, { error: WEB_OFF_TEXT, lookupOff: true }); }
  const from = Math.max(0, Math.min(j.total, Math.floor(Number(url.searchParams.get('from')) || 0))), s = j.skipped.length;
  const out = { done: 0, total: j.total, now: null, items: j.skipped.slice(from), next: Math.max(from, s) };
  let finished = true, count = s, error = '', stopped = j.stopped;
  if (j.mac) {
    const macFrom = Math.max(0, from - s);
    let d;
    try { d = (await studioRpc(L, 'payee_read', { id: j.mac, from: macFrom, ...who(j) }, null)).data || {}; }
    catch (e) {
      if (/no longer on the Mac/i.test(e.message)) { M.jobs.delete(j.id); return H.json(410, { error: GONE, gone: true }); }
      return H.json(503, { error: macSays(e), off: true });
    }
    const got = Array.isArray(d.items) ? d.items : [];
    out.items = out.items.concat(got.map(x => cleanItem(x, j)).filter(Boolean));
    out.next = s + macFrom + got.length;
    finished = !!d.done;
    count += Math.max(0, Math.min(j.keys.length, Number(d.count) || 0));
    const now = d.now;
    if (now && j.keys[now.i] !== undefined && ['search', 'read', 'think'].includes(now.step)) out.now = { k: j.keys[now.i], step: now.step, ...(/^[a-z0-9.-]{1,80}$/i.test(now.site || '') ? { site: now.site } : {}) };
    if (d.note) out.note = clip(d.note, 200);
    if (d.error) error = clip(d.error, 200);
    if (d.stopped) stopped = true;
  }
  out.done = Math.min(out.next, j.total);
  if (stopped) out.stopped = true;
  if (finished && out.next >= count) {                 // everything there is has been handed over
    if (stopped && out.done < j.total) error = error || 'The look-up was stopped.';
    if (error) out.error = error;
    if (!j.doneAt) j.doneAt = Date.now();
  }
  return H.json(200, out);
}

export async function payeeLookupUser(L, req, url, me, H) {
  const p = url.pathname;
  if (p !== '/api/ai/lookup-payees' && p !== '/api/ai/lookup-payees/stop') return null;
  if (!me.admin && !appOn(me, 'books')) return H.json(403, { error: 'Ledger Desk is turned off for this login. Ask the owner to turn it on.' });
  if (p.endsWith('/stop')) {
    if (req.method !== 'POST') return H.json(405, { error: 'POST only' });
    const b = await H.jbody(2000), j = mem(L).jobs.get(String(b.id || ''));
    if (j && j.user === me.username) { j.seen = Date.now(); stop(L, j); }
    return H.json(200, { ok: true });
  }
  if (req.method === 'POST') return start(L, me, await H.jbody(400000), H);
  if (url.searchParams.get('id')) return read(L, me, url, H);
  const file = String(url.searchParams.get('file') || ''), a = L.access(me, file), ready = payeeReady(L);
  payeeSweep(L);
  const mine = [...mem(L).jobs.values()].find(j => j.user === me.username && j.file === file && !j.doneAt && !j.stopped);
  const u = L.usettings(me), yes = m => ((u[m] || {})[file] === undefined ? null : !!u[m][file]);
  return H.json(200, { payeeLookup: ready.ok, why: ready.why, ai: yes('ai'), lookup: yes('aiweb'), canEdit: a.role !== 'view', running: mine ? { id: mine.id, total: mine.total } : null });
}
