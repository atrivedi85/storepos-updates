// "How busy is the AI computer?" (Dec 19 2026): the gauge on trivedipos.com/ai. The Mac (home/agent/load_stats.py + op "ai_load") reports its
// processor / graphics / memory numbers and the jobs it is running or has waiting. This keeps that answer for a few seconds (the Mac is
// never asked more than once per LOAD_TTL, however many people look) and hands each person a PRIVATE view: their own jobs are marked
// mine, everybody else's show only as "another person" with the kind of job and the timing. Names, words and files never leave here.
export const LOAD_TTL = 3000;
const KINDS = ['chat', 'image', 'video', 'ad', 'doc', 'build', 'browser', 'files'];
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);

// raw = what the Mac sent; chatOwner(id) says who asked a chat answer (the website remembers that, the Mac does not).
export function shapeLoad(raw, me, chatOwner) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const max = Math.max(1, Math.min(20, Math.floor(num(r.max, 1, 20) || 3)));
  const mineOf = j => (j.kind === 'chat' ? chatOwner(String(j.id || '')) === me.username : j.who === (me.aiName || me.username));   // the Mac knows a renamed person by the first name (account-names.js)
  const list = (Array.isArray(r.jobs) ? r.jobs : []).filter(j => j && typeof j === 'object' && KINDS.includes(j.kind)).slice(0, 60)
    .map(j => ({ kind: j.kind, mine: !!me.username && mineOf(j), state: j.state === 'waiting' ? 'waiting' : 'running', left: num(j.left, 0, 86400) === null ? null : Math.round(num(j.left, 0, 86400)) }));
  const running = list.filter(j => j.state === 'running'), waiting = list.filter(j => j.state === 'waiting');
  const place = waiting.findIndex(j => j.mine);
  const busy = running.length, full = busy >= max || waiting.length > 0;
  return { can: true, online: true, state: full ? 'full' : busy ? 'busy' : 'free', busy, max, waiting: waiting.length, place: place >= 0 ? place + 1 : null,
    cpu: num(r.cpu, 0, 100), gpu: num(r.gpu, 0, 100), memUsedGB: num(r.memUsedGB, 0, 100000), memTotalGB: num(r.memTotalGB, 0, 100000),
    model: typeof r.model === 'string' && r.model ? r.model.slice(0, 80) : null, jobs: running.concat(waiting) };
}

// deps: { online(L), rpc(L), owner(id) } so tests can stand in for the Mac.
export async function loadFor(L, me, deps, now = Date.now) {
  if (!deps.online(L)) return { can: true, online: false };
  if (!L.tai) L.tai = {};
  let c = L.tai.load;
  if (!c || now() - c.at >= LOAD_TTL) {
    const at = now();
    c = L.tai.load = { at, p: Promise.resolve().then(() => deps.rpc(L)).then(r => (r && r.data) || {}).catch(() => null) };   // everybody who asks meanwhile shares this one question
  }
  const raw = await c.p;
  if (raw === null) { if (L.tai.load === c) delete L.tai.load; return { can: true, online: true, state: 'free', busy: 0, max: 3, waiting: 0, place: null, cpu: null, gpu: null, memUsedGB: null, memTotalGB: null, model: null, jobs: [], unknown: true }; }
  return shapeLoad(raw, me, deps.owner);
}
