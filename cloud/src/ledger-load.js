// "How busy is the AI computer?" gauge for Ledger Desk (Dec 23 2026; screen: ledger/app/gauge.js). Like ai-load.js for TrivediAI, but the
// computer is the AI PC. The website already knows the jobs that are open (ledger.js aiCall: path, who, when; memory only, never written
// down or logged). The PC's own numbers are asked with a small {t:'load'} message that does not wait in the job line and loads no model;
// only a program that says `load: true` in its status is asked. Everybody who looks within LOAD_TTL shares one question.
// Each person gets a PRIVATE view: their own jobs are marked mine, others show only as a KIND of job. No names, companies or words.
//   GET /api/ai/load?file=   -> { can: false, aiOff: true }  (AI not turned on for this company)
//                            -> { can: true, online: false, problem: ''|'program'|'model', mac }
//                            -> { can: true, online: true, state: 'free'|'busy', busy, waiting, place, jobs: [{kind, app, mine, state}], training, reports,
//                                 model, gpu, vramUsedGB, vramTotalGB, cpu, ramUsedGB, ramTotalGB, update?, mac }
import { mayUse } from './ai-consent.js';
import { appOn } from './accounts.js';
import { payeeReady, LIMITS } from './payee-lookup.js';

export const LOAD_TTL = 3000, LOAD_WAIT = 2500;
const KINDS = { '/api/ai/categorize': 'sort', '/api/ai/ask': 'ask', '/api/ai/reply': 'reply', '/api/ai/check': 'check', '/api/ai/document': 'document',
  '/api/ai/statement-page': 'statement', '/api/ai/explain': 'explain', '/api/ai/review': 'review', '/api/ai/transcribe': 'voice',
  '/api/ai/pdfstudio/scan': 'scan', '/api/ai/copy-list': 'scan', '/api/ai/train-collect': 'learn', '/api/ai/train-forget': 'forget' };
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);

// The open jobs in the order the PC got them: it works on one at a time, so the first is running and the rest wait.
export function jobsFor(ai, username) {
  let open = [...ai.pending.values()].filter(w => w.conn === (ai.conn || 0));   // jobs sent over an earlier connection are no longer in its line
  // version 4 of the AI PC program says which job it took, and takes Hotel Desk's first among those waiting
  if (open.some(w => w.started)) open = open.slice().sort((a, b) => !!b.started - !!a.started || (b.app === 'hotel') - (a.app === 'hotel'));
  const list = open.map((w, i) => ({ kind: KINDS[w.path] || 'other', app: w.app || '', mine: !!username && w.app !== 'hotel' && w.user === username, state: i ? 'waiting' : 'running' }));
  const place = list.filter(j => j.state === 'waiting').findIndex(j => j.mine);
  return { busy: list.length ? 1 : 0, waiting: Math.max(0, list.length - 1), place: place < 0 ? null : place + 1, jobs: list.slice(0, 20) };
}

// What the PC sent, checked: only numbers in range and short model names.
export function shapeNumbers(d) {
  const r = d && typeof d === 'object' ? d : {};
  const said = Array.isArray(r.models), models = (said ? r.models : []).filter(m => typeof m === 'string' && /^[\w.:\/-]{1,80}$/.test(m)).slice(0, 3);
  return { gpu: num(r.gpu, 0, 100), vramUsedGB: num(r.vramUsedGB, 0, 1000), vramTotalGB: num(r.vramTotalGB, 0, 1000),
    cpu: num(r.cpu, 0, 100), ramUsedGB: num(r.ramUsedGB, 0, 100000), ramTotalGB: num(r.ramTotalGB, 0, 100000), model: said ? models.join(', ') : null };   // '' = it said no model is loaded; null = it did not say
}

function askPc(L, ws, id) {
  return new Promise(resolve => {
    const done = v => { clearTimeout(to); if (L.ai.loadWait && L.ai.loadWait.id === id) L.ai.loadWait = null; resolve(v); };
    const to = setTimeout(() => done(null), LOAD_WAIT);
    L.ai.loadWait = { id, done };
    try { ws.send(JSON.stringify({ t: 'load', id })); } catch (e) { done(null); }
  });
}
export function loadAnswer(L, m) { const w = L.ai.loadWait; if (w && w.id === m.id) w.done(m.data || null); }

async function numbers(L, ws, now) {
  let c = L.ai.load;
  if (!c || c.conn !== (L.ai.conn || 0) || now - c.at >= LOAD_TTL) c = L.ai.load = { at: now, conn: L.ai.conn || 0, p: askPc(L, ws, 'load' + now.toString(36) + Math.random().toString(36).slice(2, 8)) };
  return c.p;
}

function mac(L) {
  if (!payeeReady(L).ok) return { state: 'off' };
  const working = !!L.payee && [...L.payee.jobs.values()].some(j => !j.doneAt && !j.stopped && Date.now() - j.seen < LIMITS.fresh);
  return { state: working ? 'working' : 'ready' };
}

export async function aiLoadUser(L, req, url, me, H) {
  if (url.pathname !== '/api/ai/load' || req.method !== 'GET') return null;
  if (!me.admin && !appOn(me, 'books')) return H.json(403, { error: 'Ledger Desk is not turned on for you.' });
  const file = String(url.searchParams.get('file') || '');
  if (file) L.access(me, file, { allowNew: true });   // somebody else's company that is not shared with this person: 403
  if (!file || !mayUse(L, me, file)) return H.json(200, { can: false, aiOff: true });
  const ws = L.aiSocket(), st = L.ai.status || {};
  if (!ws) return H.json(200, { can: true, online: false, problem: '', mac: mac(L) });
  if (st.ok === false || st.hasText === false) return H.json(200, { can: true, online: false, problem: st.ok === false ? 'program' : 'model', mac: mac(L) });
  let att = null; try { att = ws.deserializeAttachment(); } catch (e) { /* closed */ }
  const can = !!(att && att.load === true);
  const raw = can ? await numbers(L, ws, H.now()) : null;
  const q = jobsFor(L.ai, me.username), training = st.training === true;   // after the wait: the line as it is now
  return H.json(200, { can: true, online: true, state: q.busy || training ? 'busy' : 'free', ...q, training, reports: can, ...shapeNumbers(raw), ...(!can && me.admin ? { update: true } : {}), mac: mac(L) });
}
