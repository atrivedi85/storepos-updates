// Hotel Desk: one sentence with desk work AND online selling in it ("check out 101 and make 105 OTA only"). Our own rules, no AI.
// The sentence is cut into its jobs; the online-selling parts go to hotel-otachat.js, the rest to hotel-actmore.js, one card each, in the
// order said. A part that gives no card is always named in the answer: nothing is dropped silently. Nothing is changed here.
import * as OC from './hotel-otachat.js';
import * as MORE from './hotel-actmore.js';
import * as ACT from './hotel-act.js';
import { plain } from './hotel-actspeech.js';
import { named } from './hotel-actname.js';

const HK = ['hk', 'hks'];
// words that are only copied (a note, a message): never cut, never read as an online-selling order
const freeText = t => /:\s|\b(that says|saying)\b|^\s*(please )?(tell|message|remind|post)\b|\b(add|put|make|leave|write)\b.{0,20}\bnote\b|\bwork ?order\b/i.test(t);
const words = s => OC.tokens(s).w;
const MARKS = ['xota', 'xweb', 'xonl', 'xwalk', 'xboth', 'xall', 'xsite'], ONLINE = ['xota', 'xweb', 'xonl', 'xsite'];
const marked = s => words(s).some(w => MARKS.includes(w));
const ctxOf = OC.ctxOf;
// ("no, ..." and "ok, ..." at the start of a follow-up are not jobs)
const deskOrder = (core, c, s) => { if (/^\s*(no|nope|yes|yeah|ok|okay|sorry|actually|wait|please|hey|hi|so|and|thanks|thank you)?\s*[.!]*\s*$/i.test(s)) return false; const said = plain(s, c), x = MORE.parse(said, c, core); return x ? !x.drop : !!(ACT.parseLocal(said, c) || named(core, c, said)); };
const otaOrder = (c, s) => { const x = OC.read(s, ctxOf(c)); return x && x.k !== 'unsure' ? x : null; };

const VERB = /^\s*(?:please |pls |plz )?(?:also |then )?(check|book|walk|stop|start|open|close|block|unblock|make|mark|set|keep|put|sell|rent|move|cancel|charge|post|take|refund|extend|clean|new|add|print|e-?mail|send|remind|note|void|assign|raise|lower|change|show|run|tell|give|reserve)\b/i;
const BARE = /^\s*(?:please |pls )?(?:block|stop|make|mark|put|set|sell|rent|keep|close|open|reserve|hold|save)\s+(?:rooms?\s+)?#?[a-z]?\d{1,4}[a-z]?(?:(?:\s*,|\s+and)?\s+#?[a-z]?\d{1,4}[a-z]?)*\s*$/i;
// "... OTA and walk-in both": "walk-in" there is a way of selling, not the desk's walk-in verb
const WAYONLY = /^\s*walk[\s-]*ins?(\s+(both|only|too|also|as well))*\s*[.!]*\s*$/i;
const CUT = /(\s*(?:,|;|\.(?=\s|$)|\band then\b|\bthen\b|\band\b|\bplus\b)\s*|\s+(?=(?:make|stop|check ?out|check ?in|book)\s))/i;   // the last one: said with no "and"

// -> [{ kind: 'ota'|'desk', text }] when the sentence holds both kinds, else null
export function split(core, c, text) {
  const t = String(text || '').trim().replace(/\bo\.\s?t\.\s?a\.?/gi, 'OTA');
  if (!t || t.length > 300 || freeText(t) || !marked(t)) return null;
  const bits = t.split(CUT), segs = [{ text: bits[0], sep: '' }];
  const complete = s => !!s.trim() && (deskOrder(core, c, s) || (marked(s) && !!otaOrder(c, s)));
  for (let i = 1; i + 1 < bits.length; i += 2) {
    const sep = bits[i], p = bits[i + 1], cur = segs[segs.length - 1];
    if (!p.trim()) continue;
    const verb = VERB.test(p) && !WAYONLY.test(p), mc = marked(cur.text), mp = marked(p);
    let cut = verb && complete(cur.text);
    if (!cut && mc !== mp && !(!verb && /^\s*#?\d/.test(p) && BARE.test(cur.text)))
      cut = mc ? deskOrder(core, c, p) : deskOrder(core, c, cur.text) && (mp || deskOrder(core, c, p));
    if (cut) segs.push({ text: p, sep }); else cur.text += sep + p;
  }
  const kind = s => !marked(s) ? 'desk' : otaOrder(c, s) ? 'ota' : deskOrder(core, c, s) ? 'desk' : 'ota';
  const out = [];
  for (const s of segs) {
    if (!s.text.trim()) continue;
    const k = kind(s.text), last = out[out.length - 1];
    if (last && last.kind === k) last.text += s.sep + s.text; else out.push({ kind: k, text: s.text });
  }
  return out.some(s => s.kind === 'ota') && out.some(s => s.kind === 'desk') ? out : null;
}

const desk = (core, c, me, s) => {
  const x = MORE.handle(core, c, me, s, {}); if (x) return x;
  const a = ACT.parseLocal(plain(s, c), c); return a ? MORE.actCard(core, c, me, a) : null;
};

// The whole answer for a sentence with both kinds, or null (the usual order of readers then applies).
export function mixed(core, c, me, text) {
  if (!me || HK.includes(me.role) || !c.rooms) return null;
  const parts = split(core, c, text); if (!parts || parts.length > 8) return null;
  const cards = [], notes = []; let ask = null;
  for (const p of parts) {
    const said = p.text.trim().replace(/[\s,;.]+$/, ''), r = p.kind === 'ota' ? OC.handle(core, c, me, said) : desk(core, c, me, said);
    const got = r ? (r.card ? [r.card] : r.cards || []) : [];
    cards.push(...got);
    if (!got.length) { notes.push('Nothing was done for “' + said + '”: ' + (r ? r.summary : 'I did not understand it. Say that part on its own.')); if (!ask && r && (r.need || r.choices)) ask = r; }
    else if (r.cards && /Not ready:/.test(r.summary)) notes.push(r.summary.slice(r.summary.indexOf('Not ready:')));
  }
  if (parts[parts.length - 1].kind === 'desk') OC.forget(core, me);   // a follow-up is then about the desk card
  const head = cards.length ? cards.length + (cards.length === 1 ? ' card. Check it first.' : ' cards. Press the button on each one, in order.') : '';
  return { ok: true, understood: true, tool: 'action', summary: [head, ...notes].filter(Boolean).join(' '), ...(notes.length ? { problem: true } : {}), ...(cards.length ? { cards } : {}), ...(ask && ask.need ? { need: ask.need } : {}), ...(ask && ask.choices ? { choices: ask.choices } : {}) };
}

// The online-selling reader, as it runs before the desk's own orders. Free text is left alone, and a plain desk order that it could only
// half read ("walk in Patel in a king") goes on to the desk.
export function ota(core, c, me, text) {
  if (freeText(text)) return null;
  // "two queens at 89 for the desk only" is a front desk price (online not said): the desk's reader has it
  if (MORE.deskPrice(plain(text, c), c) && !words(text).some(w => w !== 'xwalk' && MARKS.includes(w))) { OC.forget(core, me); return null; }
  const x = OC.handle(core, c, me, text);
  if (x && x.unsure && !words(text).some(w => w === 'only' || ONLINE.includes(w)) && deskOrder(core, c, text)) { OC.forget(core, me); return null; }
  return x;
}
// A desk card made from a sentence that also asked for an online-selling change which could not be cut out: say so.
export function guard(out, text) {
  if (!out || !(out.card || out.cards) || freeText(text)) return out;
  const w = words(text);
  if (!w.some(x => ONLINE.includes(x)) || !w.some(x => /^(only|stop|block|close|open)$/.test(x))) return out;
  return { ...out, problem: true, summary: out.summary + ' Nothing was done about online (OTA) selling: say that part on its own.', ...(out.card ? { card: { ...out.card, warnings: [...(out.card.warnings || []), 'Nothing is done here about online (OTA) selling: say that part on its own.'] } } : {}) };
}
// Is this sentence handled here or by the online-selling reader? (the how-to guide then stays out of it)
export const claims = (core, c, me, text) => !!(c && c.rooms && ((!freeText(text) && OC.mine(c, text)) || (me && !HK.includes(me.role) && split(core, c, text))));
