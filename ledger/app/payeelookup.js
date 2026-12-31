/* "Look up payees" (Dec 2026). One press looks up every uncategorized payee group on the internet (the owner's Mac does the looking)
   and suggests a category for each. Only a cleaned payee name is sent: see payeeclean.js. Nothing in the books' transactions changes
   until "Accept all ticked", which categorizes each group the same way "Category for all of them" does, and has one Undo.
   What was found is kept in the books as S.payeeInfo so a payee is not searched twice. Loaded by bridge.js after aiconsent.js. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer;
  if (!L || !SV || !L.viewState.ai) return;
  const { C, views, acts, afterRender, viewState, esc, money, toast, acc } = L;
  const ST = viewState.ai, S = () => L.S, $ = s => document.querySelector(s);
  const URL_API = '/api/ai/lookup-payees', MAX = 300, POLL = 1200;
  const canEdit = () => SV.current().role !== 'view';
  const available = () => canEdit() && !!(ST.status && ST.status.payeeLookup);
  const plural = (n, w) => n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's');
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let followPick = null; try { followPick = localStorage.getItem('ld-follow'); } catch (e) { /* default */ }
  const following = () => (followPick == null ? !reduced() : followPick === '1');

  // phase: idle (nothing asked) | running | done | stopped | error
  const LK = { rows: [], phase: 'idle', id: '', next: 0, now: null, error: '', note: '', total: 0, done: 0, batchDone: 0, started: 0, timer: 0, fails: 0, seq: 0, undo: null, dirty: false, saved: 0, starting: false };

  // ---------------- what there is to look up ----------------
  const waitingTxns = () => L.live().filter(t => L.isUncat(t) && t.source !== 'income' && t.source !== 'opening' && !t.matchOf && !t.transferWith)
    .sort((a, b) => b.date.localeCompare(a.date));
  const groups = () => L.similarGroups(waitingTxns());
  const count = () => groups().filter(g => !(ST.nameless && g.ts.every(ST.nameless))).length;   // a check with no name can't be looked up
  const txnsOf = r => { const set = new Set(r.ids); return S().txns.filter(t => set.has(t.id) && !t.ignored && L.isUncat(t)); };
  const info = () => S().payeeInfo || {};
  const categories = () => S().accounts.filter(a => !a.archived && !a.sys && (a.type === 'expense' || a.type === 'income' || a.type === 'equity'));
  const catByName = n => categories().find(a => a.name.toLowerCase() === String(n || '').toLowerCase());
  const fits = (ts, id) => !!id && ts.some(t => L.allowedCat(t, id));
  const taxCats = () => S().accounts.filter(a => !a.archived && !a.sys && /\btax(es)?\b/i.test(a.name)).slice(0, 6);
  const safeUrl = u => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
  const siteOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };

  // payeeclean.js: the only text that may be searched. The website and the Mac clean it again.
  const own = () => [S().company, SV.me.name, SV.me.username, SV.me.email].filter(Boolean);
  function classify(t) {
    const a = acc(t.accountId) || {};
    const c = window.LedgerPayee.clean(t.payee, { own: own(), business: !!(S().notPerson || {})[C.normPayee(t.payee)], card: a.type === 'liability' && a.detail === 'credit' && t.amount < 0 });
    if (!c.skip && ST.isCardPay && ST.isCardPay(t)) return { name: c.q, skip: 'This looks like a credit card payment, so it was not searched. A card payment is money moving between your own accounts.', kind: 'card' };
    // "Search myself" for a name that is not searched by us: the numbers are still taken out
    const why = c.gov && t.amount > 0 ? window.LedgerPayee.govWhy(c.gov, true) : c.why;
    return { name: c.q || window.LedgerPayee.scrub(t.payee), skip: c.skip ? why : '', kind: c.skip, trimmed: c.trimmed, biz: !c.skip && window.LedgerPayee.clean(t.payee, { own: own() }).skip === 'person' };   // biz: only searched because it is a card purchase, or the person said so
  }
  // One row per uncategorized group. Rows already here keep what was found and what the person picked.
  function gather() {
    const old = new Map(LK.rows.map(r => [r.gk, r]));
    const rows = groups().map(g => {
      const t = g.ts[0], gk = L.similarKey(t), ids = g.ts.map(x => x.id), total = g.total, dir = t.amount < 0 ? 'out' : 'in';
      const was = old.get(gk);
      if (was && was.kind === 'person') { const c = classify(t); if (!c.skip) { Object.assign(was, { name: c.name || '', skip: '', kind: '', biz: c.biz, state: 'wait' }); } }   // the person said it is a business
      if (was) { old.delete(gk); was.ids = ids; was.total = total; return was; }
      const c = classify(t);
      const r = { key: 'p' + (++LK.seq), gk, ids, total, payee: t.payee, norm: C.normPayee(t.payee), dir, name: c.name || '', skip: c.skip, kind: c.kind, biz: !!c.biz, trimmed: !!c.trimmed,
        state: c.skip ? 'skipped' : 'wait', what: '', why: '', conf: '', link: null, sugg: '', cat: '', tick: false, touched: false, memory: false, hidden: false };
      const m = !r.skip && info()[r.norm];
      // kept before Dec 23 2026 without what the internet itself said, and the AI alone once filed this payee: searched again
      const doubt = m && m.web === undefined && S().txns.some(x => x.auto && x.auto.src === 'ai' && C.normPayee(x.payee) === r.norm);
      if (m && !doubt && (m.name === undefined || m.name === r.name) && (!m.dir || m.dir === dir)) {
        const id = m.catId && acc(m.catId) && !acc(m.catId).archived && fits(g.ts, m.catId) ? m.catId : '';
        Object.assign(r, { cname: String(m.web !== undefined ? m.web : (id && acc(id).name) || ''), state: 'found', memory: true, what: m.what || '', conf: m.conf || 'medium', link: m.url ? { url: m.url, title: m.site || siteOf(m.url) } : null, sugg: id, cat: id, tick: !!id && m.conf === 'high' });
      }
      return r;
    });
    // rows whose lines are all categorized now stay (hidden), so that Undo brings them back with their results
    LK.rows = rows.concat([...old.values()]);
  }
  const liveRows = () => LK.rows.map(r => ({ r, ts: txnsOf(r) })).filter(x => x.ts.length && !x.r.hidden);
  // not looked up yet, or the search site refused last time
  const toLook = r => r.state === 'wait' || r.refused;
  const toSend = () => liveRows().filter(x => toLook(x.r) && (!LK.only || LK.only.has(x.r.gk))).map(x => x.r);

  // ---------------- the job ----------------
  async function begin() {
    if (LK.starting) return;
    if (!canEdit()) { toast('This company was shared with you to look at only.'); return; }
    LK.starting = true;
    try {
      if (!window.LedgerAI || !(await window.LedgerAI.ready()) || !(await window.LedgerAI.lookupReady())) return;
      LK.only = null; LK.extra = null; LK.quiet = false;
      gather();
      L.go('lookup');
      if (LK.phase !== 'running') run();
    } finally { LK.starting = false; }
  }
  function run() {
    clearTimeout(LK.timer);
    const list = toSend();
    list.forEach(r => { r.refused = false; r.state = 'wait'; r.why = ''; });
    LK.error = ''; LK.note = ''; LK.refused = 0; LK.now = null; LK.done = 0; LK.batchDone = 0; LK.total = list.length;
    if (!list.length) { LK.phase = 'done'; draw(); return; }
    LK.phase = 'running'; LK.started = Date.now(); LK.notice = ''; mark(true);
    draw(); sendBatch();
  }
  async function sendBatch() {
    const list = toSend().slice(0, MAX), mine = (LK.run = (LK.run || 0) + 1);
    if (!list.length) return finish('done');
    LK.id = ''; LK.next = 0; LK.got = 0; LK.fails = 0; LK.batch = new Map(list.map(r => [r.key, r]));
    // Only the cleaned names are to be searched: no amounts, dates or account names. The company's name goes to the website on its own
    // (never into an item's name) so that it can take those words out a second time: the books are locked, it cannot know it otherwise.
    const body = { file: SV.current().file, company: S().company, items: list.map(r => Object.assign({ k: r.key, name: r.name, dir: r.dir }, r.biz ? { biz: true } : {})), categories: categories().map(a => a.name).concat(LK.extra || []) };
    const notes = String(S().aiNotes || '').trim();
    if (notes) body.notes = notes.slice(0, 2000);
    try {
      const res = await SV.post(URL_API, body, { 'x-ld-co': SV.current().file });
      if (mine !== LK.run || LK.phase !== 'running') { SV.post(URL_API + '/stop', { id: res.id }).catch(() => {}); return; }
      LK.id = res.id; LK.timer = setTimeout(poll, 300);
    } catch (e) { if (mine === LK.run && LK.phase === 'running') finish('error', e.message); }
  }
  async function poll() {
    const id = LK.id, mine = LK.run;
    if (!id || LK.phase !== 'running' || LK.polling === mine) return;
    clearTimeout(LK.timer);
    let r;
    LK.polling = mine;
    try { r = await SV.api(URL_API + '?id=' + encodeURIComponent(id) + '&from=' + LK.next, AbortSignal.timeout ? { signal: AbortSignal.timeout(20000) } : {}); }
    catch (e) {
      LK.polling = 0;
      if (mine !== LK.run || LK.phase !== 'running') return;
      // No connection (a phone in the background, a dead spot) or the Mac not answering: the job is still on the website, so keep
      // asking for it. Anything else (the job is gone, the yes was taken back) ends it.
      if (e.status && e.status < 500) return finish('error', e.message);
      LK.note = (e.status ? e.message : 'No connection to the website.') + ' Trying again…'; LK.now = null;
      paint();
      LK.timer = setTimeout(poll, Math.min(10000, POLL * ++LK.fails));
      return;
    }
    LK.polling = 0;
    if (mine !== LK.run || LK.phase !== 'running') return;
    LK.fails = 0;
    take(r.items || []);
    LK.next = typeof r.next === 'number' ? r.next : LK.next + (r.items || []).length;
    // `done` is how many of `total` have been handed over. A look-up that was given up on ends with an error.
    LK.done = LK.batchDone + (r.done || 0);
    LK.now = r.now || null; LK.note = String(r.note || '');
    if (r.error) return LK.refused ? finish('done') : finish('error', String(r.error));
    if (r.done >= r.total) {
      LK.batchDone += LK.batch.size; LK.done = LK.batchDone; LK.now = null;
      LK.batch.forEach(x => { if (x.state === 'wait') x.state = 'none'; });
      // refused by the search site: stop there instead of sending it the next lot
      if (!LK.refused && liveRows().some(x => x.r.state === 'wait')) { paint(); return sendBatch(); }
      return finish('done');
    }
    paint();
    LK.timer = setTimeout(poll, POLL);
  }
  function take(items) {
    items.forEach(it => {
      const r = LK.batch && LK.batch.get(it.k); if (!r) return;
      const ts = txnsOf(r), a = catByName(it.category), id = a && fits(ts, a.id) ? a.id : '';
      r.fresh = true; r.cname = String(it.category || '');
      if (it.skip === 'refused') { r.refused = true; LK.refused++; }
      else if (it.skip) { r.state = 'skipped'; r.skip = String(it.why || 'Not searched.'); r.kind = it.skip; return; }
      r.state = it.state === 'found' || it.state === 'unsure' ? it.state : 'none';
      r.what = String(it.what || ''); r.why = String(it.why || ''); r.conf = ['high', 'medium', 'low'].includes(it.conf) ? it.conf : 'low';
      if (r.trimmed && r.conf === 'high') r.conf = 'medium';
      const url = safeUrl(it.link && it.link.url);
      r.link = url ? { url, title: String(it.link.title || siteOf(url) || url) } : null;
      r.sugg = r.state === 'none' ? '' : id;
      if (!r.touched) { r.cat = r.sugg; r.tick = !!r.sugg && r.state === 'found' && r.conf === 'high'; }
      if (r.state !== 'none') remember(r, r.sugg);
    });
  }
  // Kept in the books (not a change to any transaction), so the same payee is not searched again.
  function remember(r, catId) {
    const s = S(); (s.payeeInfo || (s.payeeInfo = {}))[r.norm] = { what: r.what.slice(0, 300), site: r.link ? siteOf(r.link.url) : '', url: r.link ? r.link.url.slice(0, 300) : '', conf: r.conf, at: L.today(), catId: catId || '', web: String(r.cname || '').slice(0, 120), name: r.name, dir: r.dir };
    LK.dirty = true;
  }
  function keep(force) {
    if (!LK.dirty || !canEdit() || (!force && Date.now() - LK.saved < 15000)) return;
    LK.dirty = false; LK.saved = Date.now(); L.save();
  }
  function finish(phase, error) {
    clearTimeout(LK.timer); mark(false);
    LK.phase = phase; LK.error = error || ''; LK.now = null; LK.id = '';
    keep(true); draw();
    if (phase === 'done' && !LK.quiet && L.view !== 'lookup') toast('The payee look-up is finished.', 'See the results', () => L.go('lookup'));
  }
  function stop() {
    const id = LK.id;
    LK.run = (LK.run || 0) + 1;
    if (id) SV.post(URL_API + '/stop', { id }).catch(() => {});
    finish('stopped');
  }
  // ---------------- the page in the background, closed or reloaded ----------------
  // Phones pause a page that is not in front. Coming back, the answers are collected from the same job at once.
  function wake() {
    if (document.hidden) { keep(true); return; }
    if (LK.phase === 'running' && LK.id) { LK.fails = 0; poll(); }
  }
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake);
  addEventListener('pageshow', wake);
  // closing or reloading the page: tell the website, so the next look-up does not have to wait for this one
  addEventListener('pagehide', e => {
    if (!e.persisted && LK.phase === 'running' && LK.id) try { fetch(URL_API + '/stop', { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'X-LD': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ id: LK.id }) }); } catch (x) { /* it times out by itself */ }
  });
  // Remembered while it runs, so that a page that was reloaded can say what happened. (The app has one window, and may restart it.)
  const stores = () => [() => sessionStorage].concat(document.documentElement.classList.contains('inapp') ? [() => localStorage] : []);
  function mark(on) { stores().forEach(g => { try { if (on) g().setItem('ld-lookup-run', SV.current().file); else g().removeItem('ld-lookup-run'); } catch (e) { /* no notice then */ } }); }
  function wasCut() { return stores().some(g => { try { return g().getItem('ld-lookup-run') === SV.current().file; } catch (e) { return false; } }); }

  // ---------------- accept ----------------
  const ticked = () => liveRows().filter(x => x.r.tick && x.r.cat && acc(x.r.cat) && fits(x.ts, x.r.cat));
  function accept() {
    if (!canEdit()) return;
    const picked = ticked(); if (!picked.length) return;
    const s = S(), log = (s.aiLog || []).slice(), had = {}, txns = [];
    let n = 0, skipped = 0, payees = 0;
    picked.forEach(({ r, ts }) => {
      const before = ts.map(t => ({ id: t.id, categoryId: t.categoryId, why: t.why, aiCat: t.aiCat, aiFixed: t.aiFixed }));
      const res = L.applyToGroup(ts.map(t => t.id), r.cat);
      n += res.n; skipped += res.skipped; if (res.n) payees++;
      const done = ts.filter(t => t.categoryId === r.cat);
      // the same score as for the AI's other suggestions: right when the person kept its pick
      if (r.sugg && ST.h && ST.h.logResult) done.forEach(t => ST.h.logResult(t, r.sugg, r.cat));
      before.forEach(b => txns.push(Object.assign(b, { to: r.cat })));
      if (!r.skip && info()[r.norm]) { if (!(r.norm in had)) had[r.norm] = info()[r.norm].catId; info()[r.norm].catId = r.cat; }
    });
    LK.undo = { txns, log, had, n };
    L.save(); LK.dirty = false; L.updateBadge(); draw();
    setTimeout(() => { if (window.LedgerAutoBooks && window.LedgerAutoBooks.learn(txns.map(b => b.id))) draw(); });
    toast(plural(n, 'transaction') + ' categorized for ' + plural(payees, 'payee') + (skipped ? ' · ' + skipped + ' skipped (money coming in can\'t be income)' : '') + '.', 'Undo', undo);
  }
  function undo() {
    const u = LK.undo; if (!u || !canEdit()) return;
    LK.undo = null;
    const s = S(), ids = new Set();
    let n = 0;
    u.txns.forEach(b => {
      const t = s.txns.find(x => x.id === b.id); if (!t || t.categoryId !== b.to) return;   // changed again since: left alone
      t.categoryId = b.categoryId; ids.add(t.id); n++;
      ['why', 'aiCat', 'aiFixed'].forEach(k => { if (b[k] === undefined) delete t[k]; else t[k] = b[k]; });
    });
    // the score log: the lines put back get the entries they had before (none, mostly); everything else stays as it is now
    if (s.aiLog) s.aiLog = s.aiLog.filter(e => !ids.has(e.id)).concat(u.log.filter(e => ids.has(e.id)));
    Object.keys(u.had).forEach(k => { if (info()[k]) info()[k].catId = u.had[k]; });
    L.save(); L.updateBadge(); draw(); toast('Undone. ' + plural(n, 'transaction') + (n === 1 ? ' is' : ' are') + ' back to review.');
  }

  // ---------------- the screen ----------------
  const isNeeds = r => r.state === 'skipped' || (LK.phase !== 'running' && r.state !== 'wait' && !r.sugg);
  const rank = r => ({ high: 0, medium: 1, low: 2 }[r.conf] ?? 3) + (r.state === 'unsure' ? 0.5 : 0);
  function lists() {
    const all = liveRows(), found = all.filter(x => !isNeeds(x.r) && (LK.phase === 'running' || x.r.state !== 'wait')), needs = all.filter(x => isNeeds(x.r));
    if (LK.phase !== 'running') found.sort((a, b) => rank(a.r) - rank(b.r) || b.ts.length - a.ts.length);
    return { found, needs, left: all.filter(x => toLook(x.r)).length };
  }
  const total = ts => Math.round(ts.reduce((a, t) => a + t.amount, 0) * 100) / 100;
  // the same list as "Category for all of them": deposits never become income
  function catSelect(r, ts) {
    const deposit = ts.some(t => t.amount > 0 && (acc(t.accountId) || {}).type === 'asset');
    const income = S().accounts.find(a => a.type === 'income' && !a.archived), hideIncome = !!income && ts.some(t => !L.allowedCat(t, income.id));
    return `<select class="cat${r.cat ? '' : ' uncat'}" data-pl="cat" aria-label="Category for ${esc(r.payee)}"><option value=""${r.cat ? '' : ' selected'}>Choose a category…</option>${L.catOptions(r.cat, ts[0].accountId, deposit, hideIncome)}</select>`;
  }
  const linkHtml = r => (r.link && safeUrl(r.link.url) ? `<a class="pl-link" href="${esc(r.link.url)}" target="_blank" rel="noopener noreferrer">${esc(r.link.title)}</a>` : '');
  const CONF = { high: 'Sure', medium: 'Fairly sure', low: 'Not sure' };
  // the choices for a tax payment: what this agency's payments were filed under before comes first, with how often
  function taxChips(ts) {
    const past = L.memorized().past, p = past && past.recall(ts[0]), counts = p ? p.counts : [];
    const first = counts.map(c => acc(c[0])).filter(a => a && !a.archived && !a.sys);
    return first.concat(taxCats().filter(a => !first.includes(a))).filter(a => fits(ts, a.id)).map(a => {
      const c = counts.find(x => x[0] === a.id);
      return `<button type="button" class="pl-chip" data-act="plPick" data-cat="${esc(a.id)}">${esc(a.name)}${c ? ` <small>${plural(c[1], 'time')} before</small>` : ''}</button>`;
    }).join('');
  }
  function rowHtml(x) {
    const r = x.r, ts = x.ts, needs = isNeeds(r), sum = total(ts);
    const waiting = r.state === 'wait';
    const what = r.state === 'skipped' ? `<p class="pl-why">${esc(r.skip)}</p>`
      : waiting ? '<p class="pl-why pl-wait">Waiting to be looked up</p>'
        : `${r.what ? `<p>${esc(r.what)}</p>` : ''}${r.state === 'none' || !r.cat && !r.sugg ? `<p class="pl-why">${esc(r.why || (r.state === 'none' ? 'Nothing clear was found.' : 'No category of yours clearly fits.'))}</p>` : ''}${linkHtml(r)}${r.memory ? '<span class="pl-note">Looked up before</span>' : ''}`;
    const search = needs && r.name ? `<a class="btn pl-btn" href="https://www.google.com/search?q=${encodeURIComponent(r.name)}" target="_blank" rel="noopener noreferrer">Search myself</a>` : '';
    const chips = needs && (r.kind === 'tax' || r.kind === 'gov') ? taxChips(ts) : '';
    return `<li class="pl-row${needs ? ' needs' : ''}" data-k="${esc(r.key)}">
      <label class="pl-tick"><input type="checkbox" class="check" data-pl="tick"${(r.cat ? r.tick : r.wantMany) ? ' checked' : ''}${r.cat || needs ? '' : ' disabled'} aria-label="Tick ${esc(r.payee)}"></label>
      <div class="pl-who"><b>${esc(r.payee)}</b><span>${plural(ts.length, 'transaction')} · <span class="num${sum > 0 ? ' pos' : ''}">${money(sum)}</span></span></div>
      <div class="pl-what">${what}</div>
      <div class="pl-cat">${waiting ? '' : catSelect(r, ts)}${chips ? `<div class="pl-chips">${chips}</div>` : ''}${needs ? `<div class="pl-acts">${search}<button type="button" class="btn pl-btn" data-act="plSkip">Skip</button><button type="button" class="btn pl-btn" data-act="plIgnore" title="Keep them, but leave them out of balances and reports">Ignore all</button></div>` : ''}</div>
      <div class="pl-conf">${!needs && r.conf && r.state !== 'none' ? `<span class="pl-badge ${r.conf}">${CONF[r.conf]}</span>` : ''}</div></li>`;
  }
  function eta() {
    if (LK.done < 3 || LK.done >= LK.total) return '';
    const s = (Date.now() - LK.started) / 1000 / LK.done * (LK.total - LK.done);
    return s < 50 ? 'less than a minute left' : s < 90 ? 'about a minute left' : 'about ' + Math.round(s / 60) + ' minutes left';
  }
  const progressText = () => (LK.done ? 'Looking up ' + Math.min(LK.total, LK.done + 1) + ' of ' + LK.total : LK.now ? 'Looking up 1 of ' + LK.total : 'Waiting for the computer. ' + plural(LK.total, 'payee') + ' to look up');
  function headHtml(left) {
    const running = LK.phase === 'running';
    let top = '';
    if (running) top = `<div class="pl-progress"><div class="pl-line"><b id="plCount" role="status">${esc(progressText())}</b><span class="small muted" id="plEta">${eta()}</span></div>
        <progress id="plBar" max="${LK.total}" value="${LK.done}" aria-label="Payees looked up"></progress>
        <div class="pl-line"><label class="pl-follow"><input type="checkbox" class="check" data-pl="follow"${following() ? ' checked' : ''}> Follow along</label><button type="button" class="btn pl-btn" data-act="plStop">Stop</button></div>
        <p class="small pl-jobnote" id="plNote">${esc(LK.note)}</p>
        <p class="small muted">You can use the other pages of Ledger Desk while this runs. Keep this window open.</p></div>`;
    else {
      const msg = LK.phase === 'error' ? `<div class="notice pl-error" role="alert">${esc(LK.error)}</div>`
        : LK.phase === 'done' && LK.refused && left ? '<div class="notice pl-error" role="alert">The search site refused more searches for now. The payees it refused were not looked up. Try again later.</div>'
        : LK.phase === 'stopped' ? `<p class="pl-status">Stopped. ${left ? plural(left, 'payee') + (left === 1 ? ' was' : ' were') + ' not looked up.' : ''}</p>` : '';
      top = msg + (left && available() ? `<p><button type="button" class="btn primary pl-btn" data-act="plGo">${LK.phase === 'done' ? 'Look up ' + left + ' more' : 'Look up the rest (' + left + ')'}</button></p>` : '');
    }
    return (LK.notice ? '<div class="notice pl-reload" role="status">' + esc(LK.notice) + '</div>' : '') + top + (LK.undo ? '<p><button type="button" class="btn pl-btn" data-act="plUndo">Undo the last accept</button></p>' : '');
  }
  function barHtml() {
    const t = ticked(), n = t.reduce((a, x) => a + x.ts.length, 0);
    return `<button type="button" class="btn primary" data-act="plAccept"${t.length ? '' : ' disabled'}>Accept all ticked (${plural(t.length, 'payee')}, ${plural(n, 'transaction')})</button><span class="small muted">Nothing in the books changes until you press this.</span>`;
  }
  views.lookup = () => {
    const head = `<div class="page-head"><div><h1>Look up payees</h1><p class="sub">${esc(S().company)} · <button class="link" data-act="plBack">Back to Transactions</button></p></div></div>`;
    if (!canEdit()) return head + '<p class="muted">This company was shared with you to look at only.</p>';
    gather();
    const { found, needs, left } = lists(), pickable = found.filter(x => x.r.cat);
    if (!found.length && !needs.length && LK.phase !== 'error' && !left) return head + `<div class="pl">${headHtml(left)}<p class="empty">No payees are waiting for a category.</p></div>`;
    return head + `<div class="pl">${headHtml(left)}
      ${found.length ? `<section class="panel pl-panel"><div class="pl-sect"><label class="pl-all"><input type="checkbox" class="check" data-pl="all"${pickable.length && pickable.every(x => x.r.tick) ? ' checked' : ''}${pickable.length ? '' : ' disabled'}> Select all</label><h2>${LK.phase === 'running' ? 'Payees' : 'Results (' + found.length + ')'}</h2></div>
        <ul class="pl-list" id="plFound">${found.map(rowHtml).join('')}</ul></section>` : ''}
      ${needs.length ? `<section class="panel pl-panel"><div class="pl-sect"><h2>Needs you (${needs.length})</h2></div>
        <p class="small muted pl-hint">These were not found, or are not the kind of name to search. Pick a category and tick them, then accept.</p>
        <div class="pl-many"><label>One category for all ticked here <select class="cat" data-pl="many"><option value="" selected>Choose a category…</option>${L.catOptions('', '', true)}</select></label><button type="button" class="btn pl-btn" data-act="plTickAll">Tick all here</button></div>
        <ul class="pl-list" id="plNeeds">${needs.map(rowHtml).join('')}</ul></section>` : ''}
      <div class="pl-bar" id="plAcceptBar">${barHtml()}</div></div>`;
  };
  afterRender.lookup = () => { LK.rows.forEach(r => { r.fresh = false; }); shownKey = ''; point(true); };

  const draw = () => {
    if (L.view === 'lookup') { const m = $('#main'), y = m.scrollTop; L.render(); m.scrollTop = y; }
    else refreshButton();
  };
  // While it runs, only the rows that changed are redrawn, so an open list or the scroll position is not lost.
  function paint() {
    keep(false);
    if (L.view !== 'lookup') { refreshButton(); return; }
    const c = $('#plCount'); if (!c) { draw(); return; }
    c.textContent = progressText(); $('#plEta').textContent = eta(); $('#plNote').textContent = LK.note;
    const bar = $('#plBar'); bar.max = LK.total; bar.value = LK.done;
    LK.rows.filter(r => r.fresh).forEach(r => {
      const li = document.querySelector('.pl-row[data-k="' + r.key + '"]'); if (!li) return;
      if (li.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
      const t = document.createElement('template'); t.innerHTML = rowHtml({ r, ts: txnsOf(r) }).trim();
      li.replaceWith(t.content.firstChild); r.fresh = false;
    });
    refreshBar(); point(false);
  }
  function refreshBar() {
    const bar = $('#plAcceptBar'); if (bar) bar.innerHTML = barHtml();
    const all = document.querySelector('[data-pl=all]');
    if (all) { const p = lists().found.filter(x => x.r.cat); all.disabled = !p.length; all.checked = !!p.length && p.every(x => x.r.tick); }
  }

  // ---------------- "Follow along": the pointer goes where the work really is (the `now` the website reports) ----------------
  let shownKey = '', handsOff = 0;
  ['wheel', 'touchstart', 'mousedown'].forEach(ev => $('#main').addEventListener(ev, () => { handsOff = Date.now(); }, { passive: true }));
  function point(redrawn) {
    if (L.view !== 'lookup') return;
    let p = $('#plPointer');
    const r = LK.phase === 'running' && LK.now && LK.batch && LK.batch.get(LK.now.k);
    const li = r && following() ? document.querySelector('.pl-row[data-k="' + r.key + '"]') : null;
    document.querySelectorAll('.pl-row.now').forEach(e => { if (e !== li) e.classList.remove('now'); });
    if (!li) { if (p) p.remove(); shownKey = ''; return; }
    li.classList.add('now');
    const box = $('.pl');
    if (!p) {
      p = document.createElement('div'); p.id = 'plPointer'; p.className = 'pl-pointer'; p.setAttribute('aria-hidden', 'true');
      p.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 2l16 9-7 1.5L9.5 20z"/></svg><span></span>';
      box.appendChild(p);
    }
    const n = LK.now, site = String(n.site || '').slice(0, 60);
    p.querySelector('span').textContent = n.step === 'read' ? 'Reading ' + (site || 'a page') : n.step === 'think' ? 'Thinking about ' + r.name : 'Searching ' + r.name;
    p.dataset.k = r.key; p.dataset.step = n.step || '';
    // over the empty part of the row's middle column, so it does not hide the payee's name; kept inside the page's width
    const a = (li.querySelector('.pl-what') || li).getBoundingClientRect(), b = box.getBoundingClientRect();
    const x = Math.min(a.left - b.left + Math.min(190, a.width * 0.55), b.width - p.offsetWidth - 4);
    p.style.transform = 'translate(' + Math.round(Math.max(0, x)) + 'px,' + Math.round(a.top - b.top + 10) + 'px)';
    if (shownKey !== r.key && (redrawn || Date.now() - handsOff > 6000)) li.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    shownKey = r.key;
  }
  addEventListener('resize', () => point(false));

  // ---------------- what is pressed and changed ----------------
  const rowOf = el => { const li = el.closest('.pl-row'); return li && LK.rows.find(r => r.key === li.dataset.k); };
  $('#main').addEventListener('change', e => {
    const el = e.target, k = el.dataset && el.dataset.pl; if (!k || L.view !== 'lookup') return;
    if (k === 'follow') { followPick = el.checked ? '1' : '0'; try { localStorage.setItem('ld-follow', followPick); } catch (x) { /* this visit only */ } shownKey = ''; point(true); return; }
    if (k === 'all') { lists().found.forEach(x => { if (x.r.cat) { x.r.tick = el.checked; x.r.touched = true; } }); draw(); return; }
    if (k === 'many') {
      const id = el.value, needs = lists().needs.filter(x => x.r.tick || x.r.wantMany);
      if (!needs.length) { el.value = ''; toast('Tick the payees first, then pick the category.'); return; }
      let n = 0; needs.forEach(x => { if (fits(x.ts, id)) { x.r.cat = id; x.r.tick = true; x.r.wantMany = false; x.r.touched = true; n++; } });
      draw(); toast(n + ' of ' + needs.length + ' set to ' + acc(id).name + (n < needs.length ? ' (money coming in can\'t be income)' : '')); return;
    }
    const r = rowOf(el); if (!r) return;
    if (k === 'cat') {
      r.cat = el.value; r.tick = !!el.value; r.touched = true; r.wantMany = false;
      const li = el.closest('.pl-row'), box = li.querySelector('[data-pl=tick]');
      box.disabled = !el.value && !isNeeds(r); box.checked = r.tick; el.classList.toggle('uncat', !el.value);
    } else if (k === 'tick') { if (r.cat) { r.tick = el.checked; r.touched = true; } else r.wantMany = el.checked; }
    refreshBar();
  });
  Object.assign(acts, {
    plStart: () => { if (LK.phase !== 'idle' && liveRows().length) { L.go('lookup'); } else begin(); },
    plGo: () => begin(),
    plStop: () => stop(),
    plAccept: () => accept(),
    plUndo: () => undo(),
    plBack: () => { viewState.register.uncat = true; viewState.register.group = true; L.go('register'); },
    plSkip: b => { const r = rowOf(b); if (r) { r.hidden = true; r.tick = false; draw(); } },
    plIgnore: b => { const r = rowOf(b); if (r && canEdit()) { L.ignoreTxns(txnsOf(r).map(t => t.id), true); draw(); } },
    plTickAll: () => { lists().needs.forEach(x => { if (x.r.cat) x.r.tick = true; else x.r.wantMany = true; }); draw(); },
    plPick: b => { const r = rowOf(b); if (r) { r.cat = b.dataset.cat; r.tick = true; r.touched = true; draw(); } },
  });

  // ---------------- for "Do my books" (dobooks.js): the same look-up, for the payees it names, without this screen ----------------
  ST.lookup = {
    available, classify,
    running: () => LK.phase === 'running',
    row: gk => LK.rows.find(r => r.gk === gk),
    stop: () => { if (LK.phase === 'running') stop(); },
    // keys = payee group keys. again = search them even if looked up before. extra = category names offered besides the books' own.
    async run(keys, { again, extra, tick } = {}) {
      const wait = async () => { while (LK.phase === 'running') { if (tick) tick(LK.done, LK.total); await new Promise(r => setTimeout(r, 200)); } };
      const busy = LK.phase === 'running';
      await wait();   // one that was started from the other screen finishes first
      LK.only = new Set(keys); LK.extra = extra || null; LK.quiet = true;
      gather();
      LK.rows.forEach(r => { if (again && LK.only.has(r.gk) && !r.skip) { r.state = 'wait'; r.memory = false; r.touched = false; } });
      run(); await wait();
      LK.only = null; LK.extra = null;
      return { phase: LK.phase, error: LK.error, refused: !!LK.refused, busy };
    }
  };

  // ---------------- the buttons: Transactions, the AI card, the chat, More tools ----------------
  function label() {
    if (LK.phase === 'running') return LK.done ? 'Looking up ' + Math.min(LK.total, LK.done + 1) + ' of ' + LK.total : 'Looking up payees…';
    if (LK.phase !== 'idle' && liveRows().some(x => x.r.state !== 'wait')) return 'Look up payees: results';
    return 'Look up payees (' + count() + ')';
  }
  const shows = () => available() && (LK.phase !== 'idle' || count() > 0);
  const button = cls => (shows() ? `<button type="button" class="${cls} pl-start" data-act="plStart">${label()}</button>` : '');
  function refreshButton() { document.querySelectorAll('.pl-start').forEach(b => { b.textContent = label(); }); }
  ST.lookupButton = button;
  const baseReg = views.register;
  views.register = () => {
    const html = baseReg();
    if (!shows()) return html;
    return html.includes('class="ph-list"') ? html.replace('<div class="ph-card ph-lines ph-rows">', button('btn ph-wide') + '<div class="ph-card ph-lines ph-rows">')
      : html.replace(/<button class="btn" data-act="(goto" data-v="ai"|autoAll")/, m => button('btn') + m);
  };
  // the status arrives after the page is drawn: draw again once it says look-up can be used
  let had = false;
  ST.onStatus = () => { const now = available(); if (now === had) return; had = now; if (['register', 'accounts', 'dashboard'].includes(L.view)) L.render(); };
  ST.onStatus();
  const css = document.createElement('style');
  css.textContent = `
  .pl{position:relative;max-width:1100px}
  .pl .pl-btn,.pl select,.pl-bar .btn{min-height:44px}
  .pl a.pl-btn{display:inline-flex;align-items:center;text-decoration:none;color:inherit}
  .pl-progress{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:12px 16px;margin-bottom:14px}
  .pl-progress progress{width:100%;height:10px;accent-color:var(--accent);margin:8px 0}
  .pl-progress p{margin:8px 0 0}.pl-jobnote:empty{display:none}
  .pl-line{display:flex;gap:12px;justify-content:space-between;align-items:center;flex-wrap:wrap}
  .pl-follow,.pl-all{display:inline-flex;gap:10px;align-items:center;min-height:44px}
  .pl .check{width:22px;height:22px}
  .pl-panel{padding:0;margin-bottom:14px}
  .pl-sect{display:flex;gap:16px;align-items:center;padding:4px 14px;border-bottom:1px solid var(--line)}
  .pl-sect h2{margin:0;padding:10px 8px}.pl-sect .pl-all+h2{margin-left:auto}
  .pl-hint{margin:10px 14px}
  .pl-many{display:flex;gap:10px;flex-wrap:wrap;align-items:center;padding:0 14px 10px}
  .pl-many label{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .pl-list{list-style:none;margin:0;padding:0}
  .pl-row{display:grid;grid-template-columns:44px minmax(0,1.1fr) minmax(0,1.4fr) minmax(0,1fr) 92px;gap:4px 14px;align-items:start;padding:10px 14px 10px 6px;border-top:1px solid var(--line);scroll-margin:120px 0}
  .pl-row:first-child{border-top:0}
  .pl-row.now{background:var(--accent-soft);box-shadow:inset 3px 0 0 var(--accent)}
  .pl-tick{display:grid;place-items:center;width:44px;height:44px}
  .pl-who b,.pl-who span{display:block;overflow-wrap:anywhere}
  .pl-who>span{color:var(--muted);font-size:12.5px}
  .pl-who>span span{display:inline}
  .pl-what p{margin:0 0 4px;overflow-wrap:anywhere}
  .pl-why,.pl-note{color:var(--muted);font-size:13px}
  .pl-note{display:inline-block;margin-left:8px}
  .pl-link{color:var(--accent);overflow-wrap:anywhere;display:inline-block;min-height:24px}
  .pl-cat select{width:100%;max-width:100%}
  .pl-chips,.pl-acts{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
  .pl-chip{min-height:44px;border:1px solid var(--line);border-radius:22px;background:var(--panel-2);padding:0 14px;cursor:pointer}
  .pl-badge{display:inline-block;border-radius:10px;padding:1px 9px;font-size:12px;border:1px solid var(--line);white-space:nowrap}
  .pl-badge.high{background:var(--accent-soft);color:var(--pos);border-color:transparent}
  .pl-badge.low{background:var(--warn-soft);color:var(--warn);border-color:transparent}
  @media (min-width:901px){.pl-row.needs{grid-template-columns:44px minmax(0,1fr) minmax(0,1.2fr) minmax(0,1.6fr) 0}}
  .pl-bar{position:sticky;bottom:calc(max(env(safe-area-inset-bottom,0px),var(--host-bottom-inset,0px)) - 48px);z-index:4;display:flex;gap:12px;align-items:center;flex-wrap:wrap;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:10px 14px;box-shadow:0 -6px 20px rgba(0,0,0,.2)}
  .pl-bar .btn:disabled{opacity:.5;cursor:default}
  @media (pointer:coarse){.pl select{font-size:max(16px,1rem)}.pl-link,.workspace main .page-head [data-act=plBack]{display:inline-flex;align-items:center;min-height:44px;height:44px}}
  .pl-pointer{position:absolute;left:0;top:0;z-index:3;pointer-events:none;display:flex;align-items:flex-start;gap:2px;transition:transform .6s cubic-bezier(.3,.7,.2,1)}
  .pl-pointer svg{width:26px;height:26px;fill:#fff;stroke:#111;stroke-width:1.4;flex:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))}
  .pl-pointer span{margin-top:18px;background:var(--accent);color:var(--accent-ink);font-weight:600;font-size:12.5px;border-radius:12px;padding:3px 10px;white-space:nowrap;max-width:min(280px,52vw);overflow:hidden;text-overflow:ellipsis}
  @media (prefers-reduced-motion:reduce){.pl-pointer{transition:none}}
  .ph-wide.pl-start{margin:4px 0 8px}
  @media (max-width:900px){
    .pl-row{grid-template-columns:44px minmax(0,1fr) auto;grid-template-areas:'tick who conf' 'what what what' 'cat cat cat';padding-right:12px}
    .pl-tick{grid-area:tick}.pl-who{grid-area:who}.pl-what{grid-area:what;padding-left:8px}.pl-cat{grid-area:cat;padding-left:8px}.pl-conf{grid-area:conf}
  }
  @media (max-width:760px){.pl-bar{bottom:-8px}.pl-bar .btn{width:100%;white-space:normal}.pl-bar span{display:none}.pl-many label,.pl-many select{width:100%}}`;
  document.head.appendChild(css);
  if (wasCut()) {
    mark(false);
    LK.notice = 'Ledger Desk was reloaded while payees were being looked up, so that look-up stopped. Anything you accepted is saved, and payees already saved are not searched again. Press "Look up payees" to go on.';
    toast('The payee look-up stopped because the page was reloaded.', 'What happened', () => L.go('lookup'));
  }
  if (L.view === 'register') L.render();
})();
