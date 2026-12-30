/* Ledger Desk in TrivediAI (Dec 30 2026). The person's books are unlocked only inside a Ledger Desk tab of this browser. This file lets
   the TrivediAI page ask THAT TAB (never the website) over a same-website BroadcastChannel, in two ways:
   1. ON THIS DEVICE ONLY. A plain money question about the person's own books ("how much did we pay Duke Energy this year") is answered
      by the Ledger Desk tab and shown as a card. Nothing with numbers is sent to the website or the AI computer, and nothing with numbers
      is saved in the chat: the saved turn is the question and the line SAVED below. The card lives in this page's memory only.
   2. AN APPROVAL CARD. When the AI asks for numbers (its tool books_ask; the request arrives in /api/tai/part as "ask"), the page asks the
      Ledger Desk tab, shows the EXACT text that would go, and posts it to /api/tai/tool only when the person presses "Send to the AI".
      "Don't send", no Ledger Desk tab, locked books or no answer in time -> only a short code goes back and the AI is told it is not available.
   Off until the person switches "Ledger Desk" on under Plugins (kept in this browser). Cards show text only: everything is escaped.
   Ledger Desk side: ledger/app/taibooks.js + taibooks-rules.js. Server: cloud/src/ai-books.js. app.js calls TaiBooks.mount / local / asked / under;
   apps.js calls TaiBooks.login / row parts / wanted. Tests: cloud/test/ai-books-page.test.mjs (real browser), ai-books.test.mjs. */
(() => {
'use strict';
const CH = 'tai-books', ONKEY = 'tai.books.on', MAX_TEXT = 3000, DECIDE_MS = 150e3;
const SAVED = 'Answered from Ledger Desk on this device. The numbers are not saved in this chat.';
const NEED_YES = 'Ledger Desk needs your OK first. Open your Ledger Desk tab, press Allow, then ask again.';
const CARDISH = /(?:\d[ -]?){13,19}/g;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// the same cleaning the server does again (cloud/src/ai-books.js), so what the card shows is exactly what is sent
const clean = s => String(s == null ? '' : s).replace(/[\u0000-\u0009\u000b-\u001f<>]/g, ' ').replace(CARDISH, '[removed]').slice(0, MAX_TEXT).trim();
/* Is this a question about the person's OWN books? Only then is the Ledger Desk tab asked first. "what is profit" (a meaning) or
   "how much is a new roof" go to the AI as always; "what is my profit this year" and "how much did we pay Acme" are theirs. */
const OWN = /\b(?:my|our|we|i|us|ours|mine)\b|\bthe books\b|\bledger desk\b/i;
const MONEY = /\b(?:profit|income|sales|revenue|expenses?|spen[dt]|pa(?:y|id)|owed?|balances?|bank|deposit(?:s|ed)?|made?|earn(?:ed)?|received?|got|get|charges?|charged|billed|payments?|add up|total)\b|\$\s?\d/i;
const mine = q => { const t = String(q || '').trim(); return t.length >= 6 && t.length <= 140 && !/\n/.test(t) && OWN.test(t) && MONEY.test(t); };
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');

let call = null, hooks = null, ch = null, user = '', has = false, working = false;
let here = { open: false, companies: [], yes: null };
const waits = new Map();     // request id -> { best, done }
const cards = new Map();     // message time -> the card of an answer made on this device (memory only, never saved)
const asks = new Map();      // message time -> [{ id, n, state, text }] approval cards (memory only)
const seen = new Set(), changed = [];
const isOn = () => { try { return localStorage.getItem(ONKEY) === '1'; } catch (e) { return false; } };
function setOn(v) { try { if (v) localStorage.setItem(ONKEY, '1'); else localStorage.removeItem(ONKEY); } catch (e) { /* private mode */ } if (v) ping(); tell(); }
const tell = () => changed.forEach(f => { try { f(); } catch (e) { /* next time */ } });

function open() {
  if (ch || typeof BroadcastChannel !== 'function') return;
  ch = new BroadcastChannel(CH);
  ch.onmessage = e => {
    const m = e.data; if (!m || typeof m !== 'object') return;
    if (m.t === CH + '-here' || m.t === CH + '-gone') { setTimeout(ping, m.t === CH + '-gone' ? 400 : 0); return; }
    if (m.t !== CH + '-re' || typeof m.id !== 'string') return;
    const w = waits.get(m.id); if (!w) return;
    if (m.ok === true) w.done(m); else if (!w.best) { w.best = m; setTimeout(() => w.done(w.best), 200); }   // another Ledger Desk tab may still say yes
  };
}
// One question to the Ledger Desk tab(s). -> the reply, or null when nobody answered in time.
function request(msg, ms) {
  open(); if (!ch || !user) return Promise.resolve(null);
  return new Promise(res => {
    const id = rid(), t = setTimeout(() => w.done(w.best || null), ms), w = { best: null, done: r => { if (!waits.has(id)) return; waits.delete(id); clearTimeout(t); res(r); } };
    waits.set(id, w);
    try { ch.postMessage({ t: CH, v: 1, id, user, ...msg }); } catch (e) { w.done(null); }
  });
}
let pinging = null;
function ping() {
  if (!has || !isOn()) { const was = here.open; here = { open: false, companies: [], yes: null }; if (was) tell(); return Promise.resolve(here); }
  return pinging || (pinging = request({ op: 'hello' }, 700).then(r => {
    const was = JSON.stringify(here);
    here = r && r.ok && r.open ? { open: true, companies: (Array.isArray(r.companies) ? r.companies : []).map(x => String(x).slice(0, 80)).slice(0, 8), yes: r.yes === true ? true : r.yes === false ? false : null } : { open: false, companies: [], yes: null };
    if (JSON.stringify(here) !== was) tell();
    return here;
  }).finally(() => { pinging = null; }));
}

/* ---------- 1. answered on this device ---------- */
// -> true when the question was handled here (nothing went to the website); false = send it to the AI as always.
async function local(text) {
  if (working) return true;   // a second press while the Ledger Desk tab is being asked
  if (!hooks || !has || !isOn() || !mine(text)) return false;
  working = true;
  try {
    if (!(await ping()).open) return false;
    const r = await request({ op: 'ask', q: String(text).trim() }, 2500);
    if (r && !r.ok && r.why === 'ask') { hooks.add(text, { role: 'assistant', content: NEED_YES, at: Date.now() }); return true; }   // nothing was sent anywhere
    if (!r || !r.ok || !r.say) return false;
    const a = { role: 'assistant', content: SAVED, books: 1, at: Date.now() };
    cards.set(a.at, { q: String(text).trim(), r: tidy(r) });
    hooks.add(text, a);
    return true;
  } catch (e) { return false; } finally { working = false; }
}
const tidy = r => ({ company: String(r.company || '').slice(0, 80), say: String(r.say || '').slice(0, 600), note: String(r.note || '').slice(0, 600),
  items: (Array.isArray(r.items) ? r.items : []).slice(0, 60).map(x => [String(x[0] || '').slice(0, 80), String(x[1] || '').slice(0, 30), String(x[2] || '').slice(0, 40)]),
  choices: (Array.isArray(r.choices) ? r.choices : []).slice(0, 8).map(c => ({ label: String(c.label || '').slice(0, 80), k: String(c.k || '').slice(0, 40) })) });
function localCard(m) {
  const c = cards.get(m.at);
  if (!c) return '<div class="tbk tbk-gone"><p class="tbk-small">The numbers were shown only on the device where you asked. Ask again to see them here.</p></div>';
  const r = c.r, at = esc(m.at);
  return '<div class="tbk" data-tbk="local"><div class="tbk-head"><b>From Ledger Desk, on this device</b>' + (r.company ? '<span>' + esc(r.company) + '</span>' : '') + '</div>' +
    '<p class="tbk-say">' + esc(r.say) + '</p>' +
    (r.items.length ? '<ul class="tbk-list">' + r.items.map(x => '<li><span>' + esc(x[0]) + (x[2] ? ' <small>' + esc(x[2]) + '</small>' : '') + '</span><b>' + esc(x[1]) + '</b></li>').join('') + '</ul>' : '') +
    (r.choices.length ? '<div class="acts">' + r.choices.map(x => '<button type="button" class="btn line sm" data-tbpick="' + esc(x.k) + '" data-tbat="' + at + '">' + esc(x.label) + '</button>').join('') + '</div>' : '') +
    (r.note ? '<p class="tbk-small">' + esc(r.note) + '</p>' : '') +
    '<p class="tbk-small">Worked out in your Ledger Desk tab. Not sent to the AI and not saved in this chat, so after a reload or on another device the numbers are gone.</p>' +
    '<div class="acts"><button type="button" class="btn line sm" data-tbai="' + at + '">Ask the AI instead</button></div></div>';
}

/* ---------- 2. the AI asks: an approval card ---------- */
const WHY = { ask: 'ask', off: 'cooff', company: 'company', no: 'none', locked: 'closed', user: 'closed', error: 'closed' };
const STATE_TEXT = {
  looking: 'Asking your Ledger Desk tab\u2026',
  closed: 'Ledger Desk did not answer, so nothing was sent. Open Ledger Desk in this browser and unlock your books, then ask again.',
  off: 'Ledger Desk is switched off under Plugins, so nothing was sent.',
  ask: 'Ledger Desk needs your OK first. Nothing was sent. Open your Ledger Desk tab, press Allow, then ask again.',
  cooff: 'TrivediAI is turned off for this company in Ledger Desk (Company & Backup). Nothing was sent.',
  company: 'That company is not the one open in Ledger Desk. Nothing was sent.',
  none: 'Ledger Desk could not answer that question by itself. Nothing was sent.',
  no: 'Not sent. Nothing from your books went to the AI.',
  late: 'No answer in time. Nothing was sent.',
  gone: 'The AI is no longer waiting. Nothing was sent.',
  sending: 'Sending\u2026',
  sent: 'Sent to the AI.',
};
async function post(x, body) { try { return await call('POST', 'tool', { id: x.id, n: x.n, ...body }); } catch (e) { return { failed: true, status: e.status }; } }
async function decline(x, why) { x.state = why; x.text = ''; clearTimeout(x.timer); redraw(); await post(x, { ok: false, why }); }
// p = the "ask" of /api/tai/part { n, tool, question, company }; o = { id: answer id, a: the answer's message }
async function asked(p, o) {
  if (!p || p.tool !== 'books_ask' || !Number.isInteger(p.n) || !o || !o.a) return;
  const key = o.id + ':' + p.n; if (seen.has(key)) return; seen.add(key);
  if (!o.a.at) o.a.at = Date.now();
  const x = { id: o.id, n: p.n, a: o.a, state: 'looking', text: '', q: String(p.question || '').slice(0, 140) };
  asks.set(o.a.at, (asks.get(o.a.at) || []).concat([x])); redraw();
  if (!has || !isOn()) return decline(x, 'off');
  const r = await request({ op: 'ask', q: x.q, ...(p.company ? { company: String(p.company).slice(0, 80) } : {}) }, 6000);
  if (!r) return decline(x, 'closed');
  if (!r.ok) return decline(x, WHY[r.why] || 'closed');
  const text = clean(r.text); if (!text) return decline(x, 'none');
  x.text = text; x.state = 'confirm'; x.timer = setTimeout(() => { if (x.state === 'confirm') decline(x, 'late'); }, DECIDE_MS); redraw();
}
async function decide(at, n, yes) {
  const x = (asks.get(Number(at)) || []).find(y => String(y.n) === String(n)); if (!x || x.state !== 'confirm') return;
  clearTimeout(x.timer);
  if (!yes) return decline(x, 'no');
  x.state = 'sending'; redraw();
  const r = await post(x, { ok: true, text: x.text });
  if (r && r.ok && r.sent) { x.state = 'sent'; x.a.src = (x.a.src || []).concat([{ app: 'books', name: 'Ledger Desk', what: 'you pressed Send' }]); }   // the chip is saved with the chat; the server marks the chat too
  else { x.state = 'gone'; x.text = ''; }
  redraw();
}
function askCard(x, at) {
  if (x.state === 'confirm' || x.state === 'sending') return '<div class="tbk tbk-ask" data-tbk="ask"><div class="tbk-head"><b>The AI is asking for numbers from your books</b></div>' +
    '<p class="tbk-small">Ledger Desk would send exactly this:</p><pre class="tbk-text">' + esc(x.text) + '</pre>' +
    '<p class="tbk-small">If you press Send, this text goes to the AI computer run by the person who runs this website and can be read there. The AI\u2019s answer will repeat these numbers and is saved in this chat.</p>' +
    '<div class="acts"><button type="button" class="btn sun sm" data-tbsend="' + esc(at) + '" data-tbn="' + esc(x.n) + '"' + (x.state === 'sending' ? ' disabled' : '') + '>' + (x.state === 'sending' ? 'Sending\u2026' : 'Send to the AI') + '</button>' +
    '<button type="button" class="btn line sm" data-tbno="' + esc(at) + '" data-tbn="' + esc(x.n) + '"' + (x.state === 'sending' ? ' disabled' : '') + '>Don\u2019t send</button></div></div>';
  return '<div class="tbk tbk-note" data-tbk="' + esc(x.state) + '" role="status"><div class="tbk-head"><b>Ledger Desk</b></div><p class="tbk-say">' + esc(STATE_TEXT[x.state] || STATE_TEXT.closed) + '</p>' +
    (x.state === 'sent' && x.text ? '<pre class="tbk-text">' + esc(x.text) + '</pre>' : '') + '</div>';
}
// What goes under an answer in the chat (app.js bubble).
function under(m) {
  if (!m || m.role !== 'assistant') return '';
  return (m.books ? localCard(m) : '') + (asks.get(m.at) || []).map(x => askCard(x, m.at)).join('');
}
const redraw = () => { if (hooks && hooks.redraw) hooks.redraw(); };

document.addEventListener('click', async e => {
  const t = e.target && e.target.closest ? e.target : null; if (!t) return;
  const s = t.closest('[data-tbsend]'); if (s) return decide(s.dataset.tbsend, s.dataset.tbn, true);
  const n = t.closest('[data-tbno]'); if (n) return decide(n.dataset.tbno, n.dataset.tbn, false);
  const ai = t.closest('[data-tbai]'); if (ai) { const c = cards.get(Number(ai.dataset.tbai)); if (c && hooks && hooks.askAi) hooks.askAi(c.q); return; }
  const p = t.closest('[data-tbpick]'); if (!p) return;
  const c = cards.get(Number(p.dataset.tbat)); if (!c) return;
  p.disabled = true;
  const r = await request({ op: 'ask', q: c.q, pick: p.dataset.tbpick }, 2500);
  if (r && r.ok && r.say) c.r = tidy(r); else c.r = { ...c.r, choices: [], note: 'Ledger Desk did not answer. Open Ledger Desk in this browser and ask again.' };
  redraw();
});

/* ---------- Plugins row (apps.js) and start-up ---------- */
const status = () => (here.open ? 'Open in this browser' + (here.companies.length ? ' \u00b7 ' + here.companies.join(' \u00b7 ') : '') + (here.yes === true ? '' : here.yes === false ? ' \u00b7 turned off for this company in Ledger Desk' : ' \u00b7 Ledger Desk will ask you once') : isOn() ? 'Open Ledger Desk and unlock your books in this browser to use it' : 'Off. Switch it on to ask about your own books here.');
const FACT = '<p><b>Ledger Desk:</b> off until you switch it on here. It only works while your books are unlocked in a Ledger Desk tab in this same browser. Plain money questions are answered on this device: the numbers are not sent to the AI and not saved in the chat. When the AI itself needs a number, you are shown the exact words first, and they are sent only if you press Send to the AI. It never works from a scheduled task.</p>';
function login(b) { has = !!(b && b.on && b.user); user = has ? String(b.user) : ''; if (has && isOn()) ping(); tell(); }
function mount(o) {
  call = o.api; hooks = o;
  const css = document.createElement('style');
  css.textContent = '.tbk{margin:10px 0 4px;border:1px solid var(--c-edge,#45443f);border-radius:14px;background:var(--c-card,#2c2b29);padding:12px 14px;display:grid;gap:8px;min-width:0;max-width:100%}' +
    '.tbk-head{display:flex;flex-wrap:wrap;gap:2px 10px;align-items:baseline}.tbk-head b{font-size:.9375rem}.tbk-head span{font-size:.8438rem;color:var(--mut,#a7a49b);overflow-wrap:anywhere}' +
    '.tbk p{margin:0}.tbk-say{font-size:1rem;line-height:1.5;overflow-wrap:anywhere}.tbk-small{font-size:.8438rem;line-height:1.45;color:var(--mut,#a7a49b)}' +
    '.tbk-list{list-style:none;margin:0;padding:0;max-height:260px;overflow:auto}.tbk-list li{display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px solid var(--c-line,#3d3c39);font-size:.9062rem}' +
    '.tbk-list li span{min-width:0;overflow-wrap:anywhere}.tbk-list small{color:var(--mut,#a7a49b)}.tbk-list b{white-space:nowrap;font-variant-numeric:tabular-nums}' +
    '.tbk-text{margin:0;padding:10px 12px;border-radius:10px;background:var(--c-code,#1a1a19);border:1px solid var(--c-line,#3d3c39);font:.875rem/1.5 var(--font,inherit);white-space:pre-wrap;overflow-wrap:anywhere;max-height:260px;overflow:auto}' +
    '.tbk-ask{border-color:var(--sun,#ffc531)}.tbk .acts{display:flex;flex-wrap:wrap;gap:8px}.tbk .btn.sm{min-height:44px}';
  document.head.appendChild(css);
  open();
  addEventListener('focus', () => { if (has && isOn()) ping(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && has && isOn()) ping(); });
}
window.TaiBooks = { mount, login, local, asked, under, has: () => has, isOn, setOn, ping, status, FACT, wanted: () => has && isOn() && here.open, onChange: f => changed.push(f), SAVED,
  _: { mine, clean, here: () => here, cards, asks } };
})();
