/* "What is this payee?" (Dec 23 2026). window.LedgerPayeeAbout(names) answers for each name:
     { name, what, agency?, site?, url?, from: 'list' | 'books' | 'web' | 'none', why }
   in this order: the built-in lists (government payees in payeeclean.js, well-known businesses), what was looked up before
   (S.payeeInfo), then the internet, under the same two yeses as "Look up payees", at most 5 names, with only the cleaned name sent.
   A payee that already has a category can be asked about too. Nothing here changes a transaction.
   It also answers "what is <name>" typed in the chat. Loaded by bridge.js after payeelookup.js. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, P = window.LedgerPayee;
  if (!L || !SV || !P || !L.viewState.ai) return;
  const { C, M, acts, esc, acc } = L;
  const ST = L.viewState.ai, S = () => L.S;
  const URL_API = '/api/ai/lookup-payees', MOST = 5, WAIT = 180000;
  const canEdit = () => SV.current().role !== 'view';
  const own = () => [S().company, SV.me.name, SV.me.username, SV.me.email].filter(Boolean);
  const safeUrl = u => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
  const siteOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  const categories = () => S().accounts.filter(a => !a.archived && !a.sys && (a.type === 'expense' || a.type === 'income' || a.type === 'equity'));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const NOTHING = 'I looked it up on the internet and found nothing clear about this name.';

  function fromList(name) {
    const g = P.gov(name);
    if (g) return { name, what: g.what, agency: g.agency, from: 'list', why: '' };
    const hit = M.lookup(name, '');
    return hit && /^Recognized /.test(hit.why) ? { name, what: 'A well-known business (' + hit.why.slice(11) + '). Usually ' + hit.category + '.', from: 'list', why: '' } : null;
  }
  function fromBooks(name) {
    const m = (S().payeeInfo || {})[C.normPayee(name)];
    if (!m || !m.what) return null;
    // two different payees can share their first two words: what was looked up must be about this same name
    const c = P.clean(name, { own: own() });
    if (m.name !== undefined && m.name !== c.q) return null;
    const url = safeUrl(m.url);
    return Object.assign({ name, what: m.what, from: 'books', why: '' }, url ? { url, site: m.site || siteOf(url) } : {});
  }
  const none = (name, why) => ({ name, what: '', from: 'none', why });

  // One small look-up of its own: it does not touch the "Look up payees" screen. -> fills out[i] for every job.
  async function search(jobs, out) {
    const fail = why => jobs.forEach(j => { out[j.i] = none(j.name, why); });
    if (!canEdit()) return fail('This company was shared with you to look at only, so I did not search the internet.');
    let st = null; try { st = await ST.h.status(); } catch (e) { /* off */ }
    if (!(st && st.payeeLookup)) return fail('The computer that searches the internet is off or not ready, so I could not look it up.');
    if (ST.lookup && ST.lookup.running()) return fail('A payee look-up is running right now. Ask again when it is finished.');
    const AI = window.LedgerAI;
    if (AI && !(await AI.ready() && await AI.lookupReady())) return fail('Internet look-up is not turned on for this company, so I did not search.');
    const file = SV.current().file;
    const by = new Map(jobs.map((j, n) => ['a' + n, j])), body = { file, company: S().company, items: jobs.map((j, n) => ({ k: 'a' + n, name: j.q, dir: 'out' })), categories: categories().map(a => a.name) };
    let id = '', next = 0, fails = 0;
    try {
      id = (await SV.post(URL_API, body, { 'x-ld-co': file })).id;
      const until = Date.now() + WAIT;
      let learned = false;
      for (;;) {
        await sleep(700);
        if (SV.current().file !== file) throw new Error('The company was changed.');
        let r;
        try { r = await SV.api(URL_API + '?id=' + encodeURIComponent(id) + '&from=' + next); fails = 0; }
        catch (e) { if ((e.status && e.status < 500) || ++fails > 4) throw e; continue; }
        (r.items || []).forEach(it => {
          const j = by.get(it.k); if (!j) return;
          by.delete(it.k);
          if (it.skip) { out[j.i] = none(j.name, String(it.why || 'Not searched.')); return; }
          const what = String(it.what || ''), url = safeUrl(it.link && it.link.url);
          if (!what || (it.state !== 'found' && it.state !== 'unsure')) { out[j.i] = none(j.name, String(it.why || '') || NOTHING); return; }
          out[j.i] = Object.assign({ name: j.name, what, from: 'web', why: it.state === 'unsure' ? 'I am not sure this is the same business.' : '' }, url ? { url, site: siteOf(url) } : {});
          if (!canEdit()) return;
          const a = categories().find(x => x.name.toLowerCase() === String(it.category || '').toLowerCase());
          const conf = ['high', 'medium', 'low'].includes(it.conf) ? it.conf : 'low';
          (S().payeeInfo || (S().payeeInfo = {}))[C.normPayee(j.name)] = { what: what.slice(0, 300), site: url ? siteOf(url) : '', url: url.slice(0, 300), conf: j.trimmed && conf === 'high' ? 'medium' : conf, at: L.today(), catId: a ? a.id : '', name: j.q, dir: j.dir };
          learned = true;
        });
        next = typeof r.next === 'number' ? r.next : next;
        if (r.error || r.done >= r.total || !by.size) { by.forEach(j => { out[j.i] = none(j.name, String(r.error || '') || NOTHING); }); break; }
        if (Date.now() > until) { SV.post(URL_API + '/stop', { id }).catch(() => {}); by.forEach(j => { out[j.i] = none(j.name, 'The search took too long. Try again later.'); }); break; }
      }
      if (learned) L.save();
    } catch (e) {
      if (id) SV.post(URL_API + '/stop', { id }).catch(() => {});
      by.forEach(j => { out[j.i] = none(j.name, 'I could not look it up: ' + e.message); });
    }
  }

  window.LedgerPayeeAbout = async function (names) {
    const list = (Array.isArray(names) ? names : [names]).map(n => String(n == null ? '' : n).trim().slice(0, 200));
    const out = [], jobs = [];
    list.forEach((name, i) => {
      if (!name) { out[i] = none(name, 'There is no name to look up.'); return; }
      const known = fromList(name) || fromBooks(name);
      if (known) { out[i] = known; return; }
      const c = P.clean(name, { own: own() });
      if (c.skip) { out[i] = none(name, c.why); return; }
      if (jobs.length >= MOST) { out[i] = none(name, 'I look up ' + MOST + ' names at a time. Ask again for this one.'); return; }
      const line = S().txns.find(t => t.payee === name);
      jobs.push({ i, name, q: c.q, trimmed: c.trimmed, dir: line && line.amount > 0 ? 'in' : 'out' });
    });
    if (jobs.length) await search(jobs, out);
    return out;
  };

  // ---------------- "what is <name>" in the chat ----------------
  let last = '';
  const flat = s => String(s || '').toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // the payee in these books that the typed words name (newest first), or ''
  function payeeNamed(typed) {
    const want = flat(typed);
    if (want.length < 3 || S().accounts.some(a => flat(a.name) === want)) return '';
    const lines = L.live().slice().sort((a, b) => b.date.localeCompare(a.date));
    const hit = lines.find(t => flat(t.payee) === want) || lines.find(t => (' ' + flat(t.payee) + ' ').includes(' ' + want + ' '));
    return hit ? hit.payee : '';
  }
  // -> the name asked about, or '' when these words are something else (the AI then answers as before)
  function asked(q) {
    const s = q.trim().replace(/[?.!\s]+$/, '');
    if (/^(who\s*(is|'s|’s)\s+(this|that|it)|look\s+(it|this|that)\s+up|(research|look up|search for)\s+(it|this|that))$/i.test(s)) {
      const cur = ST.bk && ST.bk.cur, t = cur && cur.ids && S().txns.find(x => x.id === cur.ids[0]);
      return t ? t.payee : last;
    }
    let m = /^(?:what|who)(?:\s+is|\s+are|'s|’s)\s+(.+)$/i.exec(s);
    const plain = m && m[1].replace(/^["“']|["”']$/g, '');
    if (plain) return payeeNamed(plain) || (P.gov(plain) ? plain : '');
    m = /^(?:look\s*up|research)\s+(.+)$/i.exec(s);
    if (!m || /^(my\s+|the\s+|all\s+)?payees?\b/i.test(m[1])) return '';
    const name = m[1].replace(/^["“']|["”']$/g, '');
    return payeeNamed(name) || name;
  }
  function answerHtml(a) {
    if (a.from === 'none') return `<b>${esc(a.name)}</b>: ${esc(a.why || NOTHING)}`;
    const head = a.agency ? `<b>${esc(a.name)}</b> is <b>${esc(a.agency)}</b>. ${esc(a.what)}.` : `<b>${esc(a.name)}</b>: ${esc(a.what)}`;
    const where = a.from === 'books' ? ' <span class="muted">Looked up before.</span>' : a.from === 'web' ? ' <span class="muted">Found on the internet.</span>' : '';
    return head + (a.why ? ' ' + esc(a.why) : '') + where + (a.url ? `<div><a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${esc(a.site || a.url)}</a></div>` : '');
  }
  async function reply(q, name) {
    last = name;
    const msg = { n: ST.stamp(), role: 'assistant', text: 'Looking up ' + name + '…' };
    ST.chat.push({ n: ST.stamp(), role: 'user', text: q }, msg);
    msg.n = ST.stamp();
    const draw = () => { if (L.view === 'ai') L.render(); };
    draw();
    const [a] = await window.LedgerPayeeAbout([name]);
    msg.html = answerHtml(a);
    msg.text = a.from === 'none' ? a.name + ': ' + (a.why || NOTHING) : a.name + ': ' + (a.agency ? a.agency + '. ' : '') + a.what;
    draw();
  }
  const baseAsk = acts.aiAsk;
  acts.aiAsk = (...args) => {
    const el = document.querySelector('#askQ'), q = el ? el.value.trim() : '', name = q && asked(q);
    if (!name) return baseAsk && baseAsk(...args);
    el.value = ''; ST.draft = '';
    reply(q, name);
  };
  ST.payeeAbout = { asked };   // for tests
})();
