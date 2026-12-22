// TrivediAI for Restaurant Desk (Dec 22 2026): a doorway in the "OpenAI" chat format. Contract: docs/trivediai-for-restaurant-desk.md.
//
//   GET  /api/tai/v1/models
//   POST /api/tai/v1/chat/completions      (tool calling; streaming or not)
//
// Restaurant Desk (a Windows PC in each restaurant) has its own assistant with its own tools. It sends the conversation here with a
// "Restaurant Desk AI key" (ai-keys.js); this hands it to the owner's AI computer (home/agent/trivedi_home.py, ops ai_raw_*), which asks
// the model with ONLY the caller's messages and tools, and hands back words and tool calls. No tool is ever run here or on the Mac.
//
// Safety of the doorway:
//  - It is reached with a key, not with the website sign-in. ledger.js sends every /api/tai/v1/ request straight here and nowhere else,
//    and nothing outside this file ever reads a key, so a key can open these two addresses and nothing more. The cookie is not looked at.
//  - Nothing of a conversation is stored or logged: per key only "when, how many questions, how many failed, how many tokens".
//  - No browser access: no Access-Control-Allow-Origin is ever sent.
//  - Uncensored models are never listed and never used (the Mac leaves them out; this checks again).
//  - One request to the Mac may wait 30 seconds, so the answer is fetched in pieces (like chat) for at most 120 seconds.
import { studioRpc, studioOnline } from './studio.js';
import { uncensored } from './ai-safety.js';
import { keyFor, keyUsed } from './ai-keys.js';

export const LIMITS = { perMinute: 30, modelsPerMinute: 120, ceilingMs: 120000, pollMs: 300, keepAliveMs: 10000, maxBody: 1500000, maxMessages: 400, maxTools: 64, maxTokens: 8192, badTries: 30 };
const MODEL = 'trivediai';
const TYPE = { 400: 'invalid_request_error', 401: 'authentication_error', 403: 'permission_error', 404: 'invalid_request_error', 405: 'invalid_request_error', 413: 'invalid_request_error', 429: 'rate_limit_error' };
const SAY = {
  noKey: 'This Restaurant Desk AI key is not right. Open Settings > AI and paste the key again, or make a new one on trivedipos.com (My account).',
  off: 'This Restaurant Desk AI key is switched off. Switch it on again on trivedipos.com (My account), or make a new key.',
  login: 'TrivediAI is not turned on any more for the account that made this key. Ask Trivedi support.',
  many: 'Too many questions in one minute from this restaurant. Wait a little and ask again.',
  busy: 'TrivediAI is busy answering other people right now. Try again in a moment.',
  offline: 'TrivediAI is not available right now (the AI computer is not connected). The register keeps working; try the assistant again later.',
  silent: 'TrivediAI did not answer. The register keeps working; try the assistant again in a moment.',
  update: 'TrivediAI cannot answer Restaurant Desk yet: the program on the AI computer needs an update (update Trivedi Home on the Mac). Tell Trivedi support.',
  noModel: 'TrivediAI has no AI model that can work with Restaurant Desk right now. Tell Trivedi support.',
  slow: 'TrivediAI took too long to answer (over 2 minutes). Try again, maybe in fewer words.',
  failed: 'TrivediAI could not answer that. Try again.',
};
const oerr = (H, status, code, message, headers) => H.json(status, { error: { message, type: TYPE[status] || 'server_error', code } }, headers);
const bad = message => Object.assign(new Error(message), { oai: [400, 'invalid_request_error'] });
const fail = (status, code, message, retry) => Object.assign(new Error(message), { oai: [status, code], retry });
const isOld = e => !!e && e.code === 400 && /unknown request/i.test(String(e.message || ''));   // a Mac program from before 1.33.0 does not know the ai_raw_* requests
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rid = n => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'; let s = ''; for (const x of crypto.getRandomValues(new Uint8Array(n))) s += A[x % 62]; return s; };
const NAME = /^[A-Za-z0-9_-]{1,64}$/;

function mem(L) { if (!L.oai) L.oai = { hits: new Map(), bad: new Map() }; return L.oai; }
// "At most n in a minute" for one name. -> 0 when fine (and counted), else the seconds to wait.
function tooMany(map, name, n, now, windowMs = 60000) {
  const mine = (map.get(name) || []).filter(t => now - t < windowMs);
  if (mine.length >= n) { map.set(name, mine); return Math.max(1, Math.ceil((mine[0] + windowMs - now) / 1000)); }
  mine.push(now); if (map.size > 2000) map.clear(); map.set(name, mine); return 0;
}

// ---------- the request, checked and turned into what the Mac takes ----------
function textOf(c, who) {
  if (typeof c === 'string') return c;
  if (c === null || c === undefined) return '';
  if (!Array.isArray(c)) throw bad('The content of a ' + who + ' message must be text.');
  return c.map(part => {
    if (!part || typeof part !== 'object' || part.type !== 'text' || typeof part.text !== 'string') throw bad('Only text can be sent to TrivediAI here: no pictures, sound or files.');
    return part.text;
  }).join('\n');
}
export function cleanChat(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw bad('The request must be a JSON object.');
  if (b.n !== undefined && b.n !== null && b.n !== 1) throw bad('Only one answer at a time is supported (n must be 1).');
  const model = b.model === undefined || b.model === null || b.model === '' ? MODEL : b.model;
  if (typeof model !== 'string' || model.length > 120) throw bad('The model name is not valid. Use "' + MODEL + '".');
  if (uncensored(model)) throw bad('That model is not available here. Use "' + MODEL + '".');
  if (!Array.isArray(b.messages) || !b.messages.length) throw bad('There is no message to answer.');
  if (b.messages.length > LIMITS.maxMessages) throw bad('The conversation is too long (more than ' + LIMITS.maxMessages + ' messages). Start a new one.');
  // tools
  let tools = [];
  if (b.tools !== undefined && b.tools !== null) {
    if (!Array.isArray(b.tools)) throw bad('The tools must be a list.');
    if (b.tools.length > LIMITS.maxTools) throw bad('Too many tools (at most ' + LIMITS.maxTools + ').');
    const seen = new Set();
    tools = b.tools.map(t => {
      const f = t && typeof t === 'object' && t.type === 'function' && t.function && typeof t.function === 'object' ? t.function : null;
      if (!f || typeof f.name !== 'string' || !NAME.test(f.name)) throw bad('Every tool must be {"type":"function","function":{"name": ...}} with a name of letters, digits, - or _ (at most 64).');
      if (seen.has(f.name)) throw bad('Two tools have the same name: ' + f.name + '.');
      seen.add(f.name);
      if (f.description !== undefined && f.description !== null && typeof f.description !== 'string') throw bad('The description of the tool ' + f.name + ' must be text.');
      if (f.parameters !== undefined && f.parameters !== null && (typeof f.parameters !== 'object' || Array.isArray(f.parameters))) throw bad('The parameters of the tool ' + f.name + ' must be an object.');
      return { type: 'function', function: { name: f.name, description: String(f.description || '').slice(0, 4000), parameters: f.parameters || { type: 'object', properties: {} } } };
    });
  }
  const tc = b.tool_choice;
  if (tc === 'none') tools = [];
  else if (tc && typeof tc === 'object') {   // one named tool: the model is given only that one (it cannot be forced to call it)
    const want = tc.type === 'function' && tc.function && typeof tc.function.name === 'string' ? tc.function.name : '';
    if (!tools.some(t => t.function.name === want)) throw bad('tool_choice names a tool that is not in the tools list.');
    tools = tools.filter(t => t.function.name === want);
  } else if (tc !== undefined && tc !== null && tc !== 'auto' && tc !== 'required') throw bad('tool_choice must be "auto", "none", "required" or one named tool.');
  // messages
  const calls = new Map();   // tool_call_id -> tool name, from the assistant messages before it
  let real = 0;
  const messages = b.messages.map(m => {
    if (!m || typeof m !== 'object' || Array.isArray(m)) throw bad('Every message must be an object with a role.');
    const role = m.role === 'developer' ? 'system' : m.role;
    if (role === 'system' || role === 'user') { if (role === 'user') real++; return { role, content: textOf(m.content, role) }; }
    if (role === 'assistant') {
      const o = { role, content: textOf(m.content, role) }; real++;
      if (m.tool_calls !== undefined && m.tool_calls !== null) {
        if (!Array.isArray(m.tool_calls)) throw bad('tool_calls must be a list.');
        o.tool_calls = m.tool_calls.map(c => {
          const f = c && typeof c === 'object' && c.function && typeof c.function === 'object' ? c.function : null;
          if (!f || typeof c.id !== 'string' || !c.id || c.id.length > 200 || typeof f.name !== 'string' || !NAME.test(f.name) || typeof f.arguments !== 'string') throw bad('Every tool call needs an id, a function name and its arguments as a JSON string.');
          let args; try { args = JSON.parse(f.arguments || '{}'); } catch (e) { throw bad('The arguments of the tool call ' + f.name + ' are not valid JSON.'); }
          if (!args || typeof args !== 'object' || Array.isArray(args)) throw bad('The arguments of the tool call ' + f.name + ' must be a JSON object.');
          calls.set(c.id, f.name);
          return { function: { name: f.name, arguments: args } };
        });
        if (!o.tool_calls.length) delete o.tool_calls;
      }
      return o;
    }
    if (role === 'tool') {
      if (typeof m.tool_call_id !== 'string' || !calls.has(m.tool_call_id)) throw bad('A tool message needs the tool_call_id of a tool call made earlier in the conversation.');
      real++;
      return { role, content: textOf(m.content, role), tool_name: calls.get(m.tool_call_id) };
    }
    throw bad('The role of a message must be system, user, assistant or tool.');
  });
  if (!real) throw bad('There is no message to answer.');
  const out = { model, messages, tools, stream: b.stream === true, usage: !!(b.stream_options && typeof b.stream_options === 'object' && b.stream_options.include_usage === true) };
  if (b.temperature !== undefined && b.temperature !== null) { if (typeof b.temperature !== 'number' || !(b.temperature >= 0 && b.temperature <= 2)) throw bad('temperature must be a number from 0 to 2.'); out.temperature = b.temperature; }
  const mt = b.max_tokens !== undefined && b.max_tokens !== null ? b.max_tokens : b.max_completion_tokens;
  if (mt !== undefined && mt !== null) { if (!Number.isInteger(mt) || mt < 1) throw bad('max_tokens must be a whole number above 0.'); out.max_tokens = Math.min(LIMITS.maxTokens, mt); }
  return out;
}

// ---------- the Mac (and the PC helper, when it answers chats) ----------
async function listModels(L) {
  const names = [];
  for (const w of ['mac', 'pc']) {
    if (!studioOnline(L, w)) continue;
    try { for (const m of ((await studioRpc(L, 'ai_raw_models', {}, null, w)).data.models || [])) if (m && typeof m.name === 'string' && m.name && m.name !== MODEL && !uncensored(m) && !names.includes(m.name)) names.push(m.name.slice(0, 120)); }
    catch (e) { /* old program or not answering: only "trivediai" is listed */ }
  }
  return names.slice(0, 50);
}
const stopOn = (L, a) => studioRpc(L, 'ai_raw_stop', { id: a.id }, null, a.w).catch(() => {});   // also tells the Mac to erase the answer
async function startOn(L, q) {
  const body = new TextEncoder().encode(JSON.stringify({ model: q.model, messages: q.messages, tools: q.tools, temperature: q.temperature, max_tokens: q.max_tokens }));
  let tried = 0, old = 0, busy = false, none = 0;
  for (const w of ['mac', 'pc']) {
    if (!studioOnline(L, w)) continue;
    tried++;
    let d;
    try { d = (await studioRpc(L, 'ai_raw_start', {}, body, w)).data || {}; } catch (e) { if (isOld(e)) old++; continue; }
    if (d.busy) { busy = true; continue; }
    if (d.none) { none++; continue; }
    if (typeof d.id !== 'string' || !d.id) continue;
    const a = { w, id: d.id, model: String(d.model || '') };
    if (!a.model || uncensored(a.model)) { await stopOn(L, a); continue; }   // never an uncensored model, whatever the computer says
    return a;
  }
  if (!tried) throw fail(503, 'ai_offline', SAY.offline);
  if (busy) throw fail(429, 'rate_limit_exceeded', SAY.busy, 5);
  if (none) throw q.model === MODEL ? fail(503, 'ai_offline', SAY.noModel) : bad('The model "' + q.model + '" is not available. Use "' + MODEL + '".');
  if (old) throw fail(503, 'ai_offline', SAY.update);
  throw fail(503, 'ai_offline', SAY.silent);
}
// Fetch the answer in pieces until it is done. onText gets each new piece. -> { calls, finish, usage }
async function readAll(L, a, deadline, onText, alive) {
  let from = 0;
  for (;;) {
    const left = deadline - Date.now();
    if (!alive()) { stopOn(L, a); throw fail(499, 'cancelled', 'cancelled'); }
    if (left <= 0) { stopOn(L, a); throw fail(504, 'ai_timeout', SAY.slow); }
    let r, timer;
    try {
      r = await Promise.race([studioRpc(L, 'ai_raw_read', { id: a.id, from }, null, a.w), new Promise((_, no) => { timer = setTimeout(() => no(fail(504, 'ai_timeout', SAY.slow)), left); })]);
      r = r.data || {};
    } catch (e) { stopOn(L, a); throw e.oai ? e : fail(503, 'ai_offline', SAY.silent); }
    finally { clearTimeout(timer); }
    if (typeof r.text === 'string' && r.text) onText(r.text);
    from = Number(r.next) || from;
    if (r.error) { stopOn(L, a); throw fail(503, 'ai_offline', SAY.failed); }
    if (r.done) { await stopOn(L, a); return r; }   // "I have it": the Mac erases its copy
    await sleep(LIMITS.pollMs);
  }
}
function shape(r, q) {   // what the model asked for, in the OpenAI shapes
  const allowed = new Set(q.tools.map(t => t.function.name));
  const tool_calls = (Array.isArray(r.calls) ? r.calls : []).filter(c => c && typeof c.name === 'string' && allowed.has(c.name)).slice(0, 32)
    .map(c => ({ id: 'call_' + rid(24), type: 'function', function: { name: c.name, arguments: JSON.stringify(c.arguments && typeof c.arguments === 'object' && !Array.isArray(c.arguments) ? c.arguments : {}) } }));
  const n = v => Math.max(0, Math.floor(Number(v) || 0)), u = r.usage || {};
  return { tool_calls, finish_reason: tool_calls.length ? 'tool_calls' : r.finish === 'length' ? 'length' : 'stop',
    usage: { prompt_tokens: n(u.prompt), completion_tokens: n(u.completion), total_tokens: n(u.prompt) + n(u.completion) } };
}

// ---------- the doorway ----------
export async function aiOpenAI(L, req, url, H, ip) {
  if (!url.pathname.startsWith('/api/tai/v1/')) return null;
  // Whatever goes wrong inside, the answer keeps the error shape and nothing is written to the log (an error text could carry words of the request).
  try { return await doorway(L, req, url, H, ip); } catch (e) { return oerr(H, 503, 'ai_offline', SAY.silent); }
}
async function doorway(L, req, url, H, ip) {
  const p = url.pathname;
  const M = mem(L), now = H.now();
  // 1. the key (the website cookie is never looked at here)
  const lockout = (M.bad.get(ip) || []).filter(t => now - t < 300000);
  if (lockout.length >= LIMITS.badTries) return oerr(H, 429, 'rate_limit_exceeded', 'Too many tries with a wrong key. Wait a few minutes.', { 'Retry-After': '300' });
  const m = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get('authorization') || ''), k = m ? await keyFor(L, m[1]) : { status: 401 };
  if (k.status === 401) { lockout.push(now); if (M.bad.size > 2000) M.bad.clear(); M.bad.set(ip, lockout); return oerr(H, 401, 'invalid_api_key', SAY.noKey); }
  if (k.status === 403) return oerr(H, 403, 'access_denied', k.why === 'off' ? SAY.off : SAY.login);
  const key = k.row;
  // 2. the two addresses
  if (p === '/api/tai/v1/models') {
    if (req.method !== 'GET') return oerr(H, 405, 'invalid_request_error', 'Use GET for this address.');
    const wait = tooMany(M.hits, 'm:' + key.id, LIMITS.modelsPerMinute, now);
    if (wait) return oerr(H, 429, 'rate_limit_exceeded', SAY.many, { 'Retry-After': String(wait) });
    const data = [MODEL, ...await listModels(L)].map(id => ({ id, object: 'model', created: 0, owned_by: 'trivediai' }));
    return H.json(200, { object: 'list', data });
  }
  if (p !== '/api/tai/v1/chat/completions') return oerr(H, 404, 'not_found', 'There is nothing at this address. TrivediAI answers at /api/tai/v1/chat/completions.');
  if (req.method !== 'POST') return oerr(H, 405, 'invalid_request_error', 'Use POST for this address.');
  const wait = tooMany(M.hits, 'c:' + key.id, LIMITS.perMinute, now);
  if (wait) return oerr(H, 429, 'rate_limit_exceeded', SAY.many, { 'Retry-After': String(wait) });
  // 3. the request
  if (Number(req.headers.get('content-length')) > LIMITS.maxBody) return oerr(H, 413, 'request_too_large', 'That is too much to send at once (over 1.5 MB). Start a new conversation.');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > LIMITS.maxBody) return oerr(H, 413, 'request_too_large', 'That is too much to send at once (over 1.5 MB). Start a new conversation.');
  let q;
  try { let b; try { b = JSON.parse(new TextDecoder().decode(bytes)); } catch (e) { throw bad('The request is not valid JSON.'); } q = cleanChat(b); }
  catch (e) { if (!e.oai) throw e; return oerr(H, e.oai[0], e.oai[1], e.message); }
  // 4. ask
  const t0 = Date.now(), deadline = t0 + LIMITS.ceilingMs, used = (ok, tokens) => { try { keyUsed(L, key.id, ok, tokens, H.now()); } catch (e) { /* the count is a nice-to-have */ } };
  const refuse = e => { if (!e.oai) throw e; return oerr(H, e.oai[0], e.oai[1], e.message, e.retry ? { 'Retry-After': String(e.retry) } : undefined); };
  let a;
  try { a = await startOn(L, q); } catch (e) { if (e.oai) used(false, 0); return refuse(e); }
  const id = 'chatcmpl-' + rid(24), created = Math.floor(t0 / 1000);
  if (!q.stream) {
    let text = '';
    try {
      const s = shape(await readAll(L, a, deadline, t => { text += t; }, () => true), q);
      used(true, s.usage.total_tokens);
      const message = { role: 'assistant', content: text };
      if (s.tool_calls.length) message.tool_calls = s.tool_calls;
      return H.json(200, { id, object: 'chat.completion', created, model: a.model, choices: [{ index: 0, message, finish_reason: s.finish_reason }], usage: s.usage });
    } catch (e) { if (e.oai) used(false, 0); return refuse(e); }
  }
  // streaming: server-sent events; a comment line every 10 seconds while the Mac is thinking
  const enc = new TextEncoder();
  let open = true, last = Date.now(), beat = null;
  const body = new ReadableStream({
    start(c) {
      const put = s => { if (!open) return; try { c.enqueue(enc.encode(s)); last = Date.now(); } catch (e) { open = false; } };
      const chunk = (delta, finish_reason, extra) => put('data: ' + JSON.stringify({ id, object: 'chat.completion.chunk', created, model: a.model, choices: [{ index: 0, delta, finish_reason: finish_reason || null }], ...(q.usage ? { usage: null } : {}), ...extra }) + '\n\n');
      const end = () => { clearInterval(beat); if (open) { open = false; try { c.close(); } catch (e) { /* already closed */ } } };
      beat = setInterval(() => { if (Date.now() - last >= LIMITS.keepAliveMs) put(': keep-alive\n\n'); }, Math.max(50, Math.floor(LIMITS.keepAliveMs / 4)));
      chunk({ role: 'assistant', content: '' });
      (async () => {
        try {
          const s = shape(await readAll(L, a, deadline, t => chunk({ content: t }), () => open), q);
          s.tool_calls.forEach((tc, index) => chunk({ tool_calls: [{ index, ...tc }] }));
          chunk({}, s.finish_reason);
          if (q.usage) put('data: ' + JSON.stringify({ id, object: 'chat.completion.chunk', created, model: a.model, choices: [], usage: s.usage }) + '\n\n');
          used(true, s.usage.total_tokens);
        } catch (e) {
          used(false, 0);
          const o = e && e.oai ? e : fail(503, 'ai_offline', SAY.failed);
          put('data: ' + JSON.stringify({ error: { message: o.message, type: TYPE[o.oai[0]] || 'server_error', code: o.oai[1] } }) + '\n\n');
        }
        put('data: [DONE]\n\n'); end();
      })();
    },
    cancel() { open = false; clearInterval(beat); },   // the restaurant's PC hung up: readAll sees it and tells the Mac to stop
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' } });
}
export const _oaiTest = { LIMITS, reset: L => { delete L.oai; } };
