// Ledger Desk in TrivediAI (Dec 30 2026). THIS SERVER NEVER READS BOOKS, here or anywhere else.
//
// The AI's tool `books_ask` is the one tool the person's own PAGE answers, not the server:
//   the AI computer asks (a["ask"]) -> /api/tai/part hands the question to the page -> the page asks the person's Ledger Desk tab in the same browser
//   (cloud/site/ai/books.js, ledger/app/taibooks.js) -> the page shows the exact short text and two buttons -> only on "Send to the AI" the page
//   posts that text to POST /api/tai/tool -> it goes to the AI computer with the same RPC the other lookups use (ai_tool).
// What this file checks: the tool is only offered to a login that has Ledger Desk and switched it on in the page; an answer is taken only for this
// person's own waiting question, once; it is cut to 3,000 letters and card-like numbers are blanked; when the answer is "no" the AI gets one of
// the fixed sentences below and nothing the page typed. A scheduled task has no page, so it is never offered the tool (ai-sched.js) and
// runLookup (ai-apps.js) answers "not available". A chat that got book numbers is marked like a mail chat (ai-private.js): a reset erases it.
import { appOn } from './accounts.js';

export const BOOKS_TOOL = 'books_ask', BOOKS_APP = 'books';
export const BOOKS_PLACE = ['open in this browser'];   // what the AI computer is told instead of place names: no company name leaves the browser unasked
export const BOOKS_WAIT = 180e3, BOOKS_MAX = 3000, BOOKS_PER = 3;   // the person has three minutes to answer; three questions per answer at most
const CARDISH = /(?:\d[ -]?){13,19}/g;
const TELL = ' Do not guess or make up any number.';
export const BOOKS_NA = {
  closed: 'Ledger Desk did not answer, so nothing was looked up. Tell the person: open Ledger Desk in this same browser, unlock the books, then ask again.' + TELL,
  off: 'Ledger Desk is not switched on for TrivediAI in this chat. Tell the person: switch Ledger Desk on under Plugins, and have Ledger Desk open with the books unlocked in this same browser.' + TELL,
  ask: 'Ledger Desk needs the person\'s yes first. Tell the person: open the Ledger Desk tab, press Allow on the question there, then ask again.' + TELL,
  cooff: 'TrivediAI is turned off for this company inside Ledger Desk. Tell the person they can turn it on in Ledger Desk under Company & Backup.' + TELL,
  company: 'That company is not the one open in Ledger Desk right now. Tell the person to open that company in Ledger Desk, then ask again.' + TELL,
  none: 'Ledger Desk cannot answer that question by itself. It answers plain questions like: what is my profit this year, how much did we pay a name, what do I owe on a card, what is in the bank. Ask it one of those in plain words, or tell the person what you could not look up.' + TELL,
  no: 'The person chose not to send this from their books. Do not ask the books again in this answer. Say that you did not get the numbers and ask what they would like instead.' + TELL,
  late: 'The person did not answer in time, so nothing was sent from their books. Tell them to ask again when they are ready.' + TELL,
  more: 'No more questions to the books are allowed for this answer. Answer now with what you have.' + TELL,
};
const WHY = { locked: 'closed', user: 'closed', error: 'closed', closed: 'closed', off: 'off', ask: 'ask', cooff: 'cooff', company: 'company', none: 'none', no: 'no', late: 'late' };
export const booksText = s => String(s == null ? '' : s).replace(/[\u0000-\u0009\u000b-\u001f<>]/g, ' ').replace(CARDISH, '[removed]').slice(0, BOOKS_MAX).trim();
const short = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// May this question offer the tool? Only when the page says Ledger Desk is switched on and open, and this login has Ledger Desk at all.
export const booksOffer = (me, wanted) => Array.isArray(wanted) && wanted.map(String).includes(BOOKS_APP) && appOn(me, 'books');
function waits(M) { if (!M.books) M.books = new Map(); return M.books; }   // answer id -> { n, at, user, q, company, used }. In memory only.

/** The AI asked. -> a text to hand straight back (not available), or null: the page will answer through /api/tai/tool. */
export function booksAsked(M, me, id, ask, on, over) {
  const W = waits(M); if (W.size > 500) W.clear();
  if (!(on || []).includes(BOOKS_APP) || !appOn(me, 'books')) return { ok: false, text: BOOKS_NA.off };
  const had = (W.get(id) || {}).count || 0;
  if (over || had >= BOOKS_PER) return { ok: false, text: BOOKS_NA.more };
  const a = ask.args && typeof ask.args === 'object' && !Array.isArray(ask.args) ? ask.args : {};
  W.set(id, { n: ask.n, at: Date.now(), user: me.username, q: typeof a.question === 'string' ? short(a.question, 140) : '', company: typeof a.company === 'string' ? short(a.company, 80) : '', used: false, count: had + 1 });
  return null;
}
/** What the page is told while a question waits (every poll until it is answered). */
export function booksPending(M, id, me) {
  const w = waits(M).get(id);
  return w && !w.used && w.user === me.username && Date.now() - w.at < BOOKS_WAIT ? { n: w.n, tool: BOOKS_TOOL, question: w.q, ...(w.company ? { company: w.company } : {}) } : null;
}
/** POST /api/tai/tool { id, n, ok, text | why }: the page's answer to this person's own waiting books question. `mark()` marks the chat (ai-private.js), `send(result)` hands the text to the AI computer. */
export async function booksTool(M, me, H, b, mark, send) {
  const id = String(b.id || ''), w = waits(M).get(id);
  if (M.ans.get(id) !== me.username || !w || w.user !== me.username || w.used || w.n !== b.n || Date.now() - w.at > BOOKS_WAIT + 20e3)
    return H.json(404, { error: 'The AI is no longer waiting for this. Nothing was sent.' });
  w.used = true;   // once
  const text = b.ok === true && typeof b.text === 'string' ? booksText(b.text) : '';
  if (text) mark();   // the answer will repeat these numbers: a password / two-step reset erases this chat
  try { await send(text || BOOKS_NA[WHY[String(b.why || '')] || 'closed']); } catch (e) { return H.json(200, { ok: true, sent: false, late: true }); }   // the AI computer stopped waiting
  return H.json(200, { ok: true, sent: !!text });
}
