/* Ledger Desk answers TrivediAI (Dec 30 2026). The TrivediAI page (/ai, same website, another tab of the same browser) may ask this tab
   two things over a BroadcastChannel, and nothing else:
     hello  "are books open here, and what is the company called?"
     ask    "answer this plain money question"  -> the same short answer the Ledger Desk chat gives (askbooks-rules.js), as plain data
   Rules kept here: only while the books are unlocked; only for the same signed-in person; only after that person said yes for the company
   inside Ledger Desk; only the fixed kinds of question below; the reply is built field by field, so a key, the books themselves, a
   transaction id or an export can never be in it. Everything else is ignored. No screen, no network: taibooks.js does those.
   Tested by ledger/test/taibooks.test.mjs. */
(function (root) {
  'use strict';
  const CH = 'tai-books', MAX_Q = 140, MAX_TEXT = 3000;
  // the questions askbooks-rules.js answers by reading. Not here: undo, move, why, not (they are about changing or explaining lines).
  const KINDS = new Set(['paid', 'got', 'last', 'count', 'did', 'owe', 'balance', 'whichbank', 'bank', 'income', 'expenses', 'profit', 'made', 'deposits', 'dups', 'whatfor']);
  const CARDISH = /(?:\d[ -]?){13,19}/g;
  const str = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, ' ').replace(CARDISH, '[removed]').replace(/\s+/g, ' ').trim().slice(0, n);
  const norm = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const sameCo = (want, name) => { const w = norm(want), n = norm(name); return !w || (!!n && (w === n || n.includes(w) || w.includes(n))); };

  // The short text the person is shown before anything goes to the AI (and the only thing that then goes).
  function toText(r) {
    const out = ['Ledger Desk \u00b7 ' + r.company, r.say];
    for (const x of r.items || []) out.push('- ' + x[0] + ': ' + x[1] + (x[2] ? ' (' + x[2] + ')' : ''));
    if ((r.choices || []).length) out.push('It fits more than one thing: ' + r.choices.map(c => c.label).join('; ') + '. Ask the person which one they mean.');
    if (r.note) out.push(r.note);
    return out.filter(Boolean).join('\n').slice(0, MAX_TEXT);
  }

  /* env = { user, unlocked(), company() -> {file, name} | null, yes(file) -> true | false | null (may be a promise), askYes(file),
             parse(q) -> u | null, answer(u, pick) -> a | null, money(n), book() -> anything that changes when other books are opened, rand() } */
  function make(env) {
    const picks = new Map();   // key -> { u, pick, file, book }: "which one did you mean" stays here; the other tab only gets the label and the key
    async function handle(m) {
      if (!m || typeof m !== 'object' || m.t !== CH || m.v !== 1 || typeof m.id !== 'string' || !/^[a-z0-9]{16,40}$/.test(m.id)) return null;
      if (m.op !== 'hello' && m.op !== 'ask') return null;
      const no = why => ({ t: CH + '-re', id: m.id, ok: false, why });
      if (!env.unlocked()) return no('locked');
      if (typeof m.user !== 'string' || !m.user || m.user.toLowerCase() !== String(env.user || '').toLowerCase()) return no('user');
      const co = env.company(); if (!co || !co.file) return no('locked');
      let yes = null; try { yes = await env.yes(co.file); } catch (e) { return no('error'); }
      if (m.op === 'hello') return { t: CH + '-re', id: m.id, ok: true, open: true, companies: [str(co.name, 80)], yes: yes === true ? true : yes === false ? false : null };
      if (typeof m.q !== 'string' || !m.q.trim() || m.q.length > MAX_Q) return no('no');
      if (m.company != null && (typeof m.company !== 'string' || m.company.length > 80 || !sameCo(m.company, co.name))) return no('company');
      if (yes === false) return no('off');
      if (yes !== true) { try { env.askYes(co.file); } catch (e) { /* asked next time */ } return no('ask'); }
      let u, pick, a = null;
      if (m.pick != null) {
        const p = typeof m.pick === 'string' ? picks.get(m.pick) : null;
        if (!p || p.file !== co.file || p.book !== env.book()) return no('no');
        u = p.u; pick = p.pick;
      } else u = env.parse(m.q);
      if (!u || !KINDS.has(u.kind)) return no('no');
      try { a = env.answer(u, pick); } catch (e) { return no('error'); }
      if (!a || !a.say) return no('no');
      const r = { company: str(co.name, 80), say: str(a.say, 600),
        items: (a.items || []).slice(0, 60).map(x => [str(x[0], 80), env.money(Number(x[1]) || 0), str(x[2], 40)]),
        note: str(a.note, 600),
        choices: (a.choices || []).slice(0, 8).map(c => { const k = env.rand(); if (picks.size > 200) picks.clear(); picks.set(k, { u, pick: c.pick, file: co.file, book: env.book() }); return { label: str(c.label, 80), k }; }) };
      return { t: CH + '-re', id: m.id, ok: true, company: r.company, say: r.say, items: r.items, note: r.note, choices: r.choices, text: toText(r) };
    }
    return { handle };
  }
  root.LedgerTaiBooks = { CH, KINDS, MAX_Q, MAX_TEXT, make, toText, sameCo };
})(typeof window !== 'undefined' ? window : globalThis);
