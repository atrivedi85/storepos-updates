// TrivediAI (trivedipos.com/ai): chat with an AI model that runs on the owner's own Mac (Dec 15 2026).
//
// The Mac is the one Studio already talks to (studio.js): it runs home/agent/trivedi_home.py, which calls OUT to this server, and
// Ollama, which runs the model. A question goes  page -> here -> the Mac -> Ollama;  the answer comes back in pieces that the
// page fetches every moment. This server keeps NO conversation: no table, no file, nothing in the log but "who asked, when".
// Conversations are kept only in the person's own browser.
//
// Who may use it: the site owner, and every login with the "TrivediAI" box ticked in People and logins (app switch "ai").
import { studioRpc, studioOnline } from './studio.js';
import { appOn } from './accounts.js';

const MAX_MSGS = 80, MAX_CHARS = 200000, MAX_ONE = 60000;
const SYSTEM = 'You are TrivediAI, an AI assistant on trivedipos.com. You run on Trivedi POS\'s own computer, not on another company\'s servers. Answer clearly and get to the point. When you write code, put it in a code block. If you are not sure of something, say so plainly instead of guessing. You cannot browse the internet or open files; you only see this conversation.';

function mem(L) { if (!L.tai) L.tai = { ans: new Map(), run: new Map() }; return L.tai; }   // answer id -> user; user -> answer id being written. In memory only.
const fail = (H, e) => H.json(typeof e.code === 'number' ? e.code : 502, { error: e.message || 'Something went wrong.' });

export async function aiUser(L, req, p, me, H) {
  if (!p.startsWith('/api/tai/')) return null;
  const can = !!me.admin || appOn(me, 'ai');
  if (p === '/api/tai/status' && req.method === 'GET') {
    if (!can) return H.json(200, { can: false, name: me.name });
    if (!studioOnline(L)) return H.json(200, { can: true, name: me.name, admin: !!me.admin, online: false, models: [] });
    try { const r = (await studioRpc(L, 'ai_models', {})).data; return H.json(200, { can: true, name: me.name, admin: !!me.admin, online: true, ready: !!r.ready, models: (r.models || []).slice(0, 30), busy: r.busy || 0, max: r.max || 0 }); }
    catch (e) { return H.json(200, { can: true, name: me.name, admin: !!me.admin, online: false, models: [], why: e.message }); }
  }
  if (!can) return H.json(403, { error: 'TrivediAI is not turned on for your login. Ask the owner to turn it on.' });
  const M = mem(L), url = new URL(req.url);
  try {
    if (p === '/api/tai/ask' && req.method === 'POST') {
      const b = await H.jbody(MAX_CHARS * 4 + 4000), list = Array.isArray(b.messages) ? b.messages : [];
      const msgs = list.filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim()).map(m => ({ role: m.role, content: m.content }));
      if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return H.json(400, { error: 'Type a question first.' });
      if (msgs.length > MAX_MSGS) return H.json(400, { error: 'This chat is very long. Start a new chat.' });
      if (msgs.some(m => m.content.length > MAX_ONE) || msgs.reduce((n, m) => n + m.content.length, 0) > MAX_CHARS) return H.json(400, { error: 'That is too much text for one chat. Shorten it or start a new chat.' });
      const prev = M.run.get(me.username);
      if (prev) { try { const r = (await studioRpc(L, 'ai_read', { id: prev, from: 1e9 })).data; if (!r.done) return H.json(429, { error: 'Your last question is still being answered. Wait for it or press Stop.' }); } catch (e) { /* that answer is gone */ } M.run.delete(me.username); }
      const body = new TextEncoder().encode(JSON.stringify({ model: typeof b.model === 'string' ? b.model.slice(0, 120) : '', messages: [{ role: 'system', content: SYSTEM }, ...msgs] }));
      const r = (await studioRpc(L, 'ai_start', {}, body)).data;
      if (M.ans.size > 500) M.ans.clear();
      M.ans.set(r.id, me.username); M.run.set(me.username, r.id);
      return H.json(200, { id: r.id, model: r.model });
    }
    if (p === '/api/tai/part' && req.method === 'GET') {
      const id = String(url.searchParams.get('id') || '');
      if (M.ans.get(id) !== me.username) return H.json(404, { error: 'That answer is no longer available. Ask again.' });
      const r = (await studioRpc(L, 'ai_read', { id, from: Math.max(0, Number(url.searchParams.get('from')) || 0) })).data;
      if (r.done) { if (M.run.get(me.username) === id) M.run.delete(me.username); }
      return H.json(200, { text: r.text || '', next: r.next || 0, done: !!r.done, error: r.error || '', stats: r.stats || {}, thinking: !!r.thinking });
    }
    if (p === '/api/tai/stop' && req.method === 'POST') {
      const b = await H.jbody(), id = String(b.id || '');
      if (M.ans.get(id) !== me.username) return H.json(200, { ok: true });
      await studioRpc(L, 'ai_stop', { id }); return H.json(200, { ok: true });
    }
  } catch (e) { return fail(H, e); }
  return H.json(404, { error: 'Not found' });
}
