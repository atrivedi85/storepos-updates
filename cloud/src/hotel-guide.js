// Hotel Desk "Help" (owner, Dec 23 2026): the written guide (hotel-help.js) for every hotel and login, and help from a picture.
//   GET  /help/topics  the guide for this person's role (no hotel data)
//   POST /help/ask     a typed question, matched by our own code. Nothing goes to any AI.
//   POST /help/photo   a picture of where someone is stuck: the owner's AI PC only reads the words on it, our code picks the topic.
// The picture is not stored or logged, and no words from it are ever shown back or followed.
import { err, clip } from './hotel-rules.js';
import * as HP from './hotel-help.js';
import * as LR from './hotel-learn.js';
import * as ACT from './hotel-act.js';
import * as MORE from './hotel-actmore.js';
import * as BOTH from './hotel-actboth.js';

export const PHOTO_MAX = 1_100_000;   // bytes: about 1.47 million characters, under the AI job's 1.5 million limit
const AI_PC_OFF = 'The computer that reads pictures is off right now. Type your question instead: the written steps still work.';
const who = (req, me) => ({ priv: !!(req.hotel && req.hotel.private), owner: !me.master && me.role === 'owner' && !!(req.hotel && req.hotel.mine) });
const aiOk = req => !(req.hotel && req.hotel.private) || (!req.me.master && !!req.hotel.aiOk);
const askDesk = me => !HP.isHk(me);

export function topics(req, me) {
  const o = who(req, me);
  return { status: 200, json: { ok: true, ai: aiOk(req), private: o.priv, owner: o.owner, ask: askDesk(me),
    topics: HP.topicsFor(me, o).map(t => ({ id: t.id, title: t.title, steps: t.steps, tip: t.tip || '', go: HP.goFor(t, me, o), act: doFor(t.id, me), screens: t.screens || [], errs: t.errs || [] })) } };
}

// May the chat do this topic for this person? Setting up needs the right to change Setup (logins: owner or manager), orders need a front desk login.
function doFor(id, me) {
  const d = HP.DO[id]; if (!d || HP.isHk(me)) return null;
  if (d.boss && !(me.can ? me.can.setup : (me.master || ['owner', 'manager'].includes(me.role)))) return null;
  if (d.setup === 'logins' && !(me.master || ['owner', 'manager'].includes(me.role))) return null;
  return d;
}
// An order in plain words, read by OUR rules only (no AI), so it works in a private hotel too. It only prepares the card: Confirm runs the
// ordinary operation with all its rules. `need` = the half-done order whose question was just answered.
export function act(core, c, me, b, req, limited) {
  if (HP.isHk(me)) throw err(403, 'This is for the front desk, the night auditor, a manager or the owner.');
  if (limited(core, 'help:act:' + me.username, 40, 60e3)) throw err(429, 'Too many questions this minute. Wait a moment and ask again.');
  if (b.redo && typeof b.redo === 'object' && JSON.stringify(b.redo).length <= 20000) return { status: 200, json: { ...MORE.redo(core, c, me, b.redo), matched: true } };   // a card was refused: a new one
  const q = clip(b.q, 300); if (!q) throw err(400, 'Type your answer.');
  const both = BOTH.mixed(core, c, me, q); if (both) return { status: 200, json: { ...both, matched: true } };   // desk work and online selling in one sentence
  const ota = BOTH.ota(core, c, me, q); if (ota) return { status: 200, json: { ...ota, matched: true } };   // selling online, before the other orders ("block 109 for OTA" is not out of order)
  const need = b.need && typeof b.need === 'object' && !Array.isArray(b.need) ? ACT.fromAi(JSON.parse(JSON.stringify(b.need).slice(0, 2000)), c) : null;
  const prev = b.prev && typeof b.prev === 'object' && !Array.isArray(b.prev) && JSON.stringify(b.prev).length <= 20000 ? b.prev : null;
  const more = BOTH.guard(MORE.handle(core, c, me, q, { need: b.need, prev }), q);
  if (more) { core.log(me.username, 'Ask Hotel Desk prepared ' + (more.card ? more.card.action : more.cards ? 'several jobs' : 'an answer')); return { status: 200, json: { ...more, matched: true } }; }
  const asked = /^\s*(has|have|had|why|should|if)\b/i.test(q);   // a question, not an order
  const x = (!asked && ACT.parseLocal(q, c)) || (need && ACT.fill(q, need, c)); if (!x) return { status: 200, json: { ok: true, matched: false } };
  core.log(me.username, 'Ask Hotel Desk prepared ' + x.action); return { status: 200, json: { ...MORE.actCard(core, c, me, x), matched: true } };
}

const noMatch = (q, me, o) => ({ status: 200, json: { ok: true, matched: false, nearest: HP.nearest(q, me, o) } });

// mode 'ask': the Ask box, before anything else — only answers a "how do I / I am stuck" question. mode 'help': always try the guide.
export function ask(core, c, me, b, req, limited) {
  if (limited(core, 'help:ask:' + me.username, 40, 60e3)) throw err(429, 'Too many questions this minute. Wait a moment and ask again.');
  const q = clip(b.q, 300); if (q.length < 3) throw err(400, 'Type your question.');
  if (b.mode === 'ask' && !HP.isHowTo(q) && BOTH.claims(core, c, me, q)) return { status: 200, json: { ok: true, matched: false, nearest: [] } };   // "stop selling kings online" is for hotel-otachat.js, not a how-to
  const at = b.at || b.hint, hint = HP.TOPICS.some(t => t.id === at) ? at : '', o = { ...who(req, me), hint };
  // "can you do it for me?" after an answer, or "can you add my rooms for me"
  const want = HP.wantsDone(q), last = HP.TOPICS.find(t => t.id === b.last && HP.allowed(t, me, o));
  if (want && HP.justIt(q) && last) return { status: 200, json: { ...HP.answer(last, {}, me, o), matched: true, ...(doFor(last.id, me) ? { doit: true } : { cannot: true }) } };
  if (b.mode === 'ask' && !want && !HP.isHk(me) && MORE.claims(core, c, me, q, { prev: b.prev })) return { status: 200, json: { ok: true, matched: false, nearest: [] } };   // the chat does this itself
  if (b.mode === 'ask' && !want && !HP.forGuide(q)) return { status: 200, json: { ok: true, matched: false, nearest: [] } };
  const all = HP.rank(q, HP.TOPICS.filter(t => !t.priv || o.priv), hint), mine = all.find(x => HP.allowed(x.topic, me, o));
  let best = mine && mine.score >= 2 ? mine.topic : null;
  // "how do I do this?" on a page that has a topic of its own
  if (!best && hint && /\b(this|here|it)\b/i.test(q)) best = HP.topicsFor(me, o).find(t => t.id === hint) || null;
  const barred = all[0] && !HP.allowed(all[0].topic, me, o) && (!mine || all[0].score > mine.score + 1) ? all[0].topic : null;
  // a private hotel that has not allowed the AI: its questions are not written down either (the list can train the AI PC)
  const keep = out => { if (aiOk(req) && !core.visitor && !(req.hotel && req.hotel.trial && req.hotel.trial.ended)) out.qid = LR.recordAsk(core, c, me, { q, outcome: 'answered', tool: 'how_to', params: { topic: out.help.id }, total: 1 }); return { status: 200, json: { ...out, matched: true } }; };
  if (barred) return { status: 200, json: { ok: true, matched: true, understood: true, tool: 'how_to', problem: true, asked: 'How to: ' + barred.title, summary: (barred.who === 'owner' ? 'Only the owner can do that.' : barred.who === 'audit' ? 'Only the owner, a manager or the night auditor can do that.' : 'Only the owner or a manager can do that.') + ' Ask them to help you with this.' } };
  if (!best) return noMatch(q, me, o);
  const doit = doFor(best.id, me) && (want || (HP.isCommand(q) && !HP.isHowTo(q)));
  return keep({ ...HP.answer(best, {}, me, o), ...(doit ? { doit: true } : want ? { cannot: true } : {}) });
}

export function photoPrepare(core, me, b, req, picture, limited) {
  if (HP.isHk(me)) throw err(403, 'Sending a picture is for the front desk, the night auditor, a manager or the owner. Type your question instead.');
  if (b.consent !== true) throw err(400, 'Say yes to sending the picture first.');
  const img = picture(b.image, PHOTO_MAX, 'picture');
  if (img.mime !== 'image/jpeg' || !String(img.data).startsWith('/9j/')) throw err(400, 'Send a JPEG picture.');
  if (limited(core, 'help:photo:' + me.username, 10, 60e3)) throw err(429, 'Too many pictures this minute. Wait a moment and try again.');
  core.log(me.username, 'Help: a picture was sent to the AI computer to read');
  const hint = HP.TOPICS.some(t => t.id === b.at) ? b.at : '';
  return { status: 200, json: { ok: true }, task: { kind: 'helpPhoto', image: img.data, q: clip(b.q, 300), o: { ...who(req, me), hint }, me: { username: me.username, role: me.role, master: !!me.master, can: me.can } } };
}

export async function run(core, task, aiFn) {
  const me = task.me, o = { ...task.o, q: task.q }, near = () => HP.nearest(task.q, me, o);
  if (typeof aiFn !== 'function') return { matched: false, offline: true, note: AI_PC_OFF, nearest: near() };
  let v; try { v = await aiFn('vision', { image: task.image }); }   // no `hint`: that would switch the AI PC to its ID card reader
  catch (e) { return { matched: false, offline: true, note: e && e.code === 429 ? clip(e.message, 160) : e && e.update ? 'The AI computer needs its program updated before it can read pictures. Type your question instead.' : e && e.off ? AI_PC_OFF : 'The picture could not be read just now. Try again, or type your question.', nearest: near() }; }
  const read = [v && v.title, v && v.summary, ...(Array.isArray(v && v.fields) ? v.fields.slice(0, 60).map(f => f && (f.label + ' . ' + f.value)) : [])].filter(x => typeof x === 'string').join(' . ');
  const found = HP.fromPicture(read, me, o);
  if (!found.length) return { matched: false, note: 'I could not tell from the picture which page or job this is. Is one of these it? You can also type what you are trying to do.', nearest: near() };
  return { ...HP.answer(found[0].topic, { note: 'This is what your picture looks like it is about. If it is something else, type what you are trying to do.' }, me, o), matched: true, nearest: found.slice(1, 4).map(x => ({ id: x.topic.id, title: x.topic.title })) };
}
