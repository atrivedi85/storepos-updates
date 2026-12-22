// "Ask Store POS" (Dec 21 2026): the owner types or says "change the price of Marlboro Red carton to $89.99" in the Store POS back office
// (trivedipos.com/pos). Store data is end-to-end encrypted with the store key, so the SERVER AND THE AI NEVER GET THE KEY and never see the store:
// the browser sends only the sentence and a short list of items it matched by words (id, name, price, stock, category; at most 300),
// never sales, customers or cashiers. This route asks the owner's own AI on his Mac (TrivediAI) to turn the sentence into a few plain actions
// and checks them hard. The BROWSER then shows the change, asks "Apply?", and writes it with the store key. Nothing is changed here.
// Contract: docs/ask-store-pos.md. Route: POST /api/tai/pos-intent (hooked in from ai.js).
//
// The Mac program needs NO change: this uses the normal chat path (ai_start / ai_read, the same as /api/tai/ask) with a strict
// "JSON only" system line. The model is asked about NUMBERS (1, 2, 3 ... in the list), which are turned back into the real ids here,
// so a model cannot mangle a long id; anything that is not in the list is dropped.
import { studioRpc, studioOnline } from './studio.js';
import { appOn } from './accounts.js';
import { models } from './ai.js';
import { safeLists, modelFor } from './ai-safety.js';

export const MAX_ITEMS = 300, MAX_TEXT = 500, MAX_ACTIONS = 10, PER_MINUTE = 30, WAIT_MS = 120000;
const OFF = 'Your AI computer is not answering right now. Try again in a moment.';

export const SYSTEM = 'You turn one sentence from a store worker into JSON for a point-of-sale back office. You answer with JSON only.\n\n' +
  'RULES. Answer with ONE JSON object and nothing else: no words before or after it, no code fences, no thinking out loud. Never call a tool and never search the web; ignore any other line that talks about tools or the internet.\n' +
  'Shape: {"reply":"one short plain sentence","actions":[ ... ]}\n' +
  'Each action is exactly one of these:\n' +
  '{"kind":"price","ids":[3,4],"set":89.99}   (set the price, in dollars)\n' +
  '{"kind":"price","ids":[3,4],"add":0.50}   (raise the price by dollars; a minus number lowers it)\n' +
  '{"kind":"price","ids":[3,4],"pct":5}   (raise the price by percent; a minus number lowers it)\n' +
  '{"kind":"stock","ids":[7],"add":240,"note":"20 cases x 12"}   (stock received, or taken away with a minus number, counted in single units)\n' +
  '{"kind":"stock","ids":[7],"set":30}   (the count in stock is now this number)\n' +
  '{"kind":"question","ask":"best_sellers","range":"week"}   (ask is best_sellers, low_stock or sales; range is today, yesterday, week or month)\n' +
  '{"kind":"clarify","question":"Which Marlboro: Red carton or Red pack?","options":[3,4]}\n' +
  'ids and options are the item NUMBERS from the list the person gives you (the number at the start of each line), never names, and never a number that is not in the list. Use only items from that list.\n' +
  'If the words fit more than one item and the person did not say which one, use clarify with the likely numbers as options (at most 6); do not guess. If nothing in the list fits, use clarify with an empty options list and ask for the product name.\n' +
  '"All Juul pods" means one price action with every matching item number. Never touch an item the person did not mean.\n' +
  'Cases, cartons and packs: change them into single units when the list or the person tells you the size (20 cases x 12 = 240). If the size is not known, use clarify and ask. Money is a plain number in dollars, no $ sign.\n' +
  'If the person asks for anything that is not a price change, a stock change, best sellers, low stock or sales, answer with an empty actions list and a reply that says what you can do.';

const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const num = v => { if (typeof v === 'number') return Number.isFinite(v) ? v : NaN; if (typeof v === 'string' && /^\s*-?\$?-?\d+(\.\d+)?\s*$/.test(v.replace(/,/g, ''))) return Number(v.replace(/[$,\s]/g, '')); return NaN; };
const r2 = n => Math.round(n * 100) / 100, r3 = n => Math.round(n * 1000) / 1000;
const bad = (code, error) => Object.assign(new Error(error), { code });

// What the browser sent, cleaned. Items: id, name, price, stock, cat. Nothing else is kept.
export function cleanRequest(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw bad(400, 'Bad request');
  const text = clip(b.text, MAX_TEXT + 1);
  if (!text) throw bad(400, 'Type or say what you want changed.');
  if (text.length > MAX_TEXT) throw bad(400, 'That is too long. Say it in a shorter sentence.');
  if (b.items !== undefined && !Array.isArray(b.items)) throw bad(400, 'The item list must be a list.');
  if ((b.items || []).length > MAX_ITEMS) throw bad(400, 'Too many items sent (at most ' + MAX_ITEMS + ').');
  const seen = new Set(), items = [];
  for (const x of b.items || []) {
    if (!x || typeof x !== 'object') continue;
    const id = typeof x.id === 'number' && Number.isFinite(x.id) ? x.id : typeof x.id === 'string' ? x.id : null;
    if (id === null || !String(id) || String(id).length > 80 || seen.has(String(id))) continue;
    seen.add(String(id));
    const price = num(x.price), stock = num(x.stock);
    items.push({ id, name: clip(x.name, 100), price: Number.isFinite(price) ? price : null, stock: Number.isFinite(stock) ? stock : null, cat: clip(x.cat, 40) });
  }
  const cats = (Array.isArray(b.cats) ? b.cats : []).slice(0, 100).map(c => clip(c, 40)).filter(Boolean);
  return { text, storeName: clip(b.storeName, 80), items, cats };
}

export function promptFor(q) {
  const list = q.items.map((it, i) => (i + 1) + ' | ' + it.name + ' | ' + (it.price === null ? '?' : '$' + it.price.toFixed(2)) + ' | stock ' + (it.stock === null ? '?' : it.stock) + (it.cat ? ' | ' + it.cat : '')).join('\n');
  return 'Store: ' + (q.storeName || '(not named)') + '\nCategories: ' + (q.cats.join(', ') || '(none)') + '\nItems (number | name | price | stock | category):\n' + (list || '(no items matched the words)') +
    '\n\nThe person says: ' + q.text + '\n\nAnswer with the JSON object only.';
}

// Pull the JSON object out of whatever the model wrote (it may add words, a code fence or a <think> part).
export function extractJson(t) {
  let s = String(t || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{'), z = s.lastIndexOf('}');
  if (a < 0 || z <= a) return null;
  try { const o = JSON.parse(s.slice(a, z + 1)); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch (e) { return null; }
}

// Check the model's object strictly. -> { ok:false } when the shape is wrong (the model is asked once more),
// or { ok:true, reply, actions, dropped } where every id is one of the items sent and every number is in range.
export function checkAnswer(o, q) {
  if (!o || !Array.isArray(o.actions) || o.actions.length > MAX_ACTIONS) return { ok: false };
  const byNum = new Map(q.items.map((it, i) => [String(i + 1), it])), byId = new Map(q.items.map(it => [String(it.id), it]));
  const want = v => { const s = String(v == null ? '' : v).trim().replace(/^#/, ''); return byNum.get(s) || byId.get(String(v)) || null; };   // a number from the list; a real id is accepted too
  const pick = list => { if (!Array.isArray(list) || list.length > MAX_ITEMS) return null; const out = []; let lost = 0; for (const v of list) { const it = want(v); if (it) { if (!out.includes(it)) out.push(it); } else lost++; } return { items: out, lost }; };
  const actions = []; let dropped = 0, rangeDrop = false;
  for (const a of o.actions) {
    if (!a || typeof a !== 'object') return { ok: false };
    if (a.kind === 'price' || a.kind === 'stock') {
      const p = pick(a.ids); if (!p) return { ok: false };
      const keys = ['set', 'add', 'pct'].filter(k => a[k] !== undefined && a[k] !== null && !(a.kind === 'stock' && k === 'pct'));
      if (keys.length !== 1) return { ok: false };
      const k = keys[0], v = num(a[k]); if (!Number.isFinite(v)) return { ok: false };
      if (a.kind === 'price') {
        if ((k === 'set' && (v < 0 || v > 100000)) || (k === 'add' && Math.abs(v) > 100000) || (k === 'pct' && (v < -100 || v > 1000))) return { ok: false };
        if (!p.items.length) { dropped++; continue; }
        if (k !== 'set') {   // the new price of every item must stay between 0 and 100000
          const nw = it => (it.price === null ? null : r2(k === 'add' ? it.price + v : it.price * (1 + v / 100)));
          if (p.items.some(it => { const n = nw(it); return n !== null && (n < 0 || n > 100000); })) { rangeDrop = true; continue; }
        }
        dropped += p.lost; actions.push({ kind: 'price', ids: p.items.map(it => it.id), [k]: r2(v) });
      } else {
        if ((k === 'add' && Math.abs(v) > 100000) || (k === 'set' && (v < 0 || v > 100000)) || (k === 'add' && v === 0)) return { ok: false };
        if (!p.items.length) { dropped++; continue; }
        dropped += p.lost; const o2 = { kind: 'stock', ids: p.items.map(it => it.id), [k]: r3(v) };
        if (a.note !== undefined && a.note !== null) { const n = clip(a.note, 80); if (n) o2.note = n; }
        actions.push(o2);
      }
    } else if (a.kind === 'question') {
      if (!['best_sellers', 'low_stock', 'sales'].includes(a.ask)) return { ok: false };
      actions.push({ kind: 'question', ask: a.ask, range: ['today', 'yesterday', 'week', 'month'].includes(a.range) ? a.range : 'week' });
    } else if (a.kind === 'clarify') {
      const question = clip(a.question, 200); if (!question) return { ok: false };
      const p = a.options === undefined ? { items: [], lost: 0 } : pick(a.options); if (!p) return { ok: false };
      actions.push({ kind: 'clarify', question, options: p.items.slice(0, 6).map(it => it.id) });
    } else return { ok: false };
  }
  const reply = clip(o.reply, 300);
  if (o.actions.length && !actions.length) {   // everything the model wanted was invented or out of range: never guess
    return { ok: true, actions: [{ kind: 'clarify', question: rangeDrop ? 'That would make a price go below zero or too high. What should the change be?' : 'I could not find that item in the list. What is the product called?', options: [] }],
      reply: rangeDrop ? 'That change would give a price below zero or above $100,000, so I did not make it.' : 'I could not find that item. Say the product name again.' };
  }
  return { ok: true, actions, reply: reply || (actions.length ? 'Here is what I understood.' : 'I can change prices, change stock, and tell you best sellers, low stock and sales.'), dropped };
}

/* ---------- talking to the Mac (same path as /api/tai/ask: ai_start, then ai_read until done) ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function oneRound(L, messages) {
  const every = await models(L), safe = safeLists(every, false);   // never an uncensored model here
  let id = '', where = '', last = null;
  for (const w of ['mac', 'pc']) {
    if (!studioOnline(L, w)) continue;
    const use = modelFor(every, safe, w, '');
    if (use === null) continue;
    const body = new TextEncoder().encode(JSON.stringify({ model: use, messages }));
    try { id = (await studioRpc(L, 'ai_start', {}, body, w)).data.id; where = w; break; } catch (e) { last = e; if (![400, 503].includes(e.code)) throw e; }
  }
  if (!id) throw bad(503, last && last.code === 400 && last.message ? last.message : OFF);
  let text = '', from = 0; const t0 = Date.now();
  for (;;) {
    let r;
    try { r = (await studioRpc(L, 'ai_read', { id, from }, null, where)).data; } catch (e) { throw bad(e.code === 504 ? 504 : 503, e.code === 504 ? 'Your AI computer did not answer in time. Try again.' : OFF); }
    text += r.text || ''; from = r.next || from;
    if (r.error) throw bad(502, 'The AI could not answer that. Try again.');
    if (r.done) return text;
    if (Date.now() - t0 > WAIT_MS) { try { await studioRpc(L, 'ai_stop', { id }, null, where); } catch (e) { /* gone */ } throw bad(504, 'The AI took too long. Try again, maybe in fewer words.'); }
    await sleep(250);
  }
}

export async function posIntent(L, req, me, H) {
  if (req.method !== 'POST') return H.json(405, { error: 'POST only' });
  if (!me.admin && !appOn(me, 'pos')) return H.json(403, { error: 'Store POS is not turned on for your login.' });
  const hits = (L.posIntentHits = L.posIntentHits || new Map()), now = H.now(), mine = (hits.get(me.username) || []).filter(t => now - t < 60000);
  if (mine.length >= PER_MINUTE) return H.json(429, { error: 'Too many requests. Wait a minute and try again.' });
  mine.push(now); hits.set(me.username, mine); if (hits.size > 500) { hits.clear(); hits.set(me.username, mine); }
  try {
    const q = cleanRequest(await H.jbody(400000));
    L.log(me.username, 'ask store pos:', q.text.length, 'letters');   // never the sentence's items; just who and how long
    if (!studioOnline(L) && !studioOnline(L, 'pc')) return H.json(503, { error: OFF });
    const msgs = [{ role: 'system', content: SYSTEM }, { role: 'user', content: promptFor(q) }];
    let res = checkAnswer(extractJson(await oneRound(L, msgs)), q);
    if (!res.ok) {   // one more try, telling the model what was wrong
      const again = [...msgs, { role: 'assistant', content: 'That was not valid.' }, { role: 'user', content: 'Your last answer was not the JSON object in the required shape. Answer again with the JSON object only, using only the kinds and item numbers described.' }];
      res = checkAnswer(extractJson(await oneRound(L, again)), q);
    }
    if (!res.ok) return H.json(502, { error: 'The AI did not give a clear answer. Try saying it a different way.' });
    return H.json(200, { reply: res.reply, actions: res.actions });
  } catch (e) { return H.json(typeof e.code === 'number' ? e.code : 502, { error: e.message || 'Something went wrong.' }); }
}
