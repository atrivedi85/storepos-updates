// Hotel Desk: "Suggest reply" for guest messages, and the masked question-and-reply pairs the owner's AI PC learns from (owner, Dec 9).
//
// Suggest reply: the desk presses the button in Guest Messages; the last messages of that conversation and this hotel's own facts
// (check-in time, breakfast, pets...) go to the owner's AI PC (job /api/ai/reply in ledger/ai-pc/ledger-desk-ai.js) and come back as a draft
// in the reply box. Nothing is sent: the desk reads it, changes it and presses Send. The conversation is passed on and forgotten, never stored here.
//
// Learning: exportReplies() lists pairs "what the guest wrote" -> "what the desk answered" for the AI PC's training (ai-train, skill "reply").
// Before a pair may leave the hotel:
//   1. both texts are masked like Ask Hotel Desk questions (hotel-learn.js maskText: every run of 4+ digits, phone numbers, e-mails and every
//      first or last name of a guest, profile, member, message thread or staff member of THIS hotel become [#] / [email] / [name]);
//   2. a pair is dropped when either text has an e-mail, a link, or a capitalized word inside a sentence that is not an everyday word
//      (a name the hotel never saw, a street, a company, the hotel's own name);
//   3. a reply that still holds [#] or [name] is dropped (the AI must never learn to write those);
//   4. the hotel facts that go with it have no phone number, address, Wi-Fi name or password, and the same checks.
// The AI PC checks everything again (ai-train/privacy.py clean_replies). No hotel name or id, no guest, no date, no booking site goes with a pair.
import { clip, err } from './hotel-rules.js';
import { maskText } from './hotel-learn.js';
import { VOCAB } from './hotel-train.js';

export const MAX_REPLIES_PER_HOTEL = 1500, MAX_REPLIES_TOTAL = 6000, PAIR_GAP = 24 * 3600e3;
const hm = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); if (!m) return ''; const h = +m[1]; return (h % 12 || 12) + ':' + m[2] + (h < 12 ? ' AM' : ' PM'); };
const one = s => String(s || '').replace(/\s+/g, ' ').trim();

// The hotel's own facts for the AI, one line each. forTraining leaves out the phone, the Wi-Fi name and anything else that could name the hotel.
export function hotelFacts(c, forTraining) {
  const R = c.rules || {}, gi = R.guestinfo || {}, pr = R.profile || {}, out = [];
  const add = (label, v, n) => { v = one(v); if (v) out.push(label + ': ' + clip(v, n || 300)); };
  add('Check-in from', hm(c.checkinTime)); add('Check-out by', hm(c.checkoutTime));
  add('Breakfast', gi.breakfast, 120); add('Pets', pr.petPolicy); add('Children', pr.childPolicy); add('Extra beds', pr.bedPolicy); add('House rules', pr.houseRules, 400); add('Other information', gi.otherInfo, 400);
  if (!forTraining) { add('Wi-Fi network', gi.wifiName, 60); add('Front desk phone', gi.emergency || c.phone, 40); add('Hotel', c.name, 80); }
  return out.join('\n');
}

const EVERY = new Set([...VOCAB, ...('i im ive id ill hi hello hey thanks thank ok okay yes no please sorry dear wifi wi-fi tv ac usa us mr mrs ms dr').split(' ')]);
// A capitalized word that does not start a sentence and is not an everyday word: maybe a name, a place or the hotel's name.
export function looksPrivate(t) {
  const s = String(t || ''); if (/\[email\]|@|https?:|www\./i.test(s)) return true;
  for (const sent of s.split(/(?<=[.!?\n])\s+/)) {
    const words = sent.match(/[A-Za-z][A-Za-z'’-]*/g) || [];
    for (let i = 1; i < words.length; i++) { const w = words[i]; if (/^[A-Z]/.test(w) && !EVERY.has(w.toLowerCase()) && !EVERY.has(w.toLowerCase().replace(/['’].*$/, ''))) return true; }
  }
  return false;
}
const okText = (t, max) => t.length >= 3 && t.length <= max && !looksPrivate(t);

// One hotel's pairs: [{ facts, convo: [{who: 'guest'|'desk', text}], reply }]
export function exportReplies(core, max = MAX_REPLIES_PER_HOTEL) {
  if (((core.cfg().rules || {}).privacy || {}).aiLearnMsgs === false) return [];   // the hotel switched it off (Setup > Privacy and Data)
  let msgs = []; try { msgs = core.rows("SELECT thread, dir, text, at, state FROM gmsgs WHERE text<>'' ORDER BY thread, at, id LIMIT 40000"); } catch (e) { return []; }
  const factsRaw = hotelFacts(core.cfg(), true), facts = factsRaw.split('\n').map(x => maskText(core, x, 400)).filter(x => x && !looksPrivate(x) && !/\[#\]|\[name\]/.test(x)).join('\n');
  const out = [], seen = new Set(); let i = 0;
  while (i < msgs.length && out.length < max) {
    const m = msgs[i];
    if (m.dir !== 'out' || m.state === 'error' || m.state === 'sending') { i++; continue; }
    // the guest messages just before this reply, in the same conversation, sent less than a day before it
    const guest = []; let j = i - 1; while (j >= 0 && msgs[j].thread === m.thread && msgs[j].dir === 'in' && m.at - msgs[j].at < PAIR_GAP && guest.length < 3) guest.unshift(msgs[j--]);
    i++; if (!guest.length) continue;
    const g = maskText(core, guest.map(x => x.text).join('\n'), 600).trim(), r = maskText(core, m.text, 600).trim();
    if (!okText(g, 600) || !okText(r, 600) || /\[(?:#|name|email)\]/.test(r)) continue;
    const before = j >= 0 && msgs[j].thread === m.thread && msgs[j].dir === 'out' ? maskText(core, msgs[j].text, 400).trim() : '';   // the desk's message before, when there is one
    const convo = (before && okText(before, 400) && !/\[(?:#|name|email)\]/.test(before) ? [{ who: 'desk', text: before }] : []).concat([{ who: 'guest', text: g }]);
    const key = (g + '|' + r).toLowerCase(); if (seen.has(key)) continue; seen.add(key);
    out.push({ facts, convo, reply: r });
  }
  return out;
}
// Many hotels together: the same pair is listed once, the hotel is not named.
export function mergeReplies(lists, max = MAX_REPLIES_TOTAL) {
  const by = new Map();
  for (const list of lists) for (const p of Array.isArray(list) ? list : []) {
    if (!p || typeof p.reply !== 'string' || !Array.isArray(p.convo) || !p.convo.length || looksPrivate(p.reply) || p.convo.some(x => !x || typeof x.text !== 'string' || looksPrivate(x.text))) continue;
    const key = (p.convo.map(x => x.text).join('|') + '|' + p.reply).toLowerCase(); if (!by.has(key)) by.set(key, { facts: String(p.facts || ''), convo: p.convo.map(x => ({ who: x.who === 'desk' ? 'desk' : 'guest', text: x.text })), reply: p.reply });
  }
  return { rows: [...by.values()].slice(0, max), hotels: lists.length };
}

/* ---------- Suggest reply ---------- */
// The conversation text as the AI reads it (the same layout the training uses: ai-train/prompts.py reply_user).
export const convoText = convo => convo.map(x => (x.who === 'desk' ? 'Front desk: ' : 'Guest: ') + one(x.text)).join('\n');
// POST /gm/suggest { id: thread }  (the desk; hotel-core.js checks the login)
export function prepare(core, c, me, b, limited) {
  if (limited(core, 'ai:reply:' + me.username, 10, 60e3)) throw err(429, 'Too many suggestions this minute. Wait a moment.');
  const t = core.one('SELECT id FROM gthreads WHERE id=?', Number(b.id) || 0); if (!t) throw err(404, 'That conversation was not found.');
  const msgs = core.rows("SELECT dir, text FROM gmsgs WHERE thread=? AND text<>'' AND state<>'error' ORDER BY at DESC, id DESC LIMIT 6", t.id).reverse();
  if (!msgs.length || msgs[msgs.length - 1].dir !== 'in') throw err(400, 'There is no new guest message to answer.');
  const convo = msgs.map(m => ({ who: m.dir === 'out' ? 'desk' : 'guest', text: clip(m.text, 1500) }));
  return { status: 200, json: { ok: true }, task: { kind: 'replySuggest', facts: hotelFacts(c, false), convo: convoText(convo) } };
}
export async function run(core, task, aiFn, fail) {
  if (typeof aiFn !== 'function') return fail({ off: true });
  try {
    const out = await aiFn('reply', { facts: task.facts, convo: task.convo });
    const s = one(String((out && out.reply) || '')).slice(0, 1500);
    return s ? { ok: true, suggestion: s } : { ok: false, error: 'The AI did not write a reply. Try again or write it yourself.' };
  } catch (e) { return fail(e); }
}
