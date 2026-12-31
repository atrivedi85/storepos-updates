/* Ledger Desk: receipts file themselves (owner's plan, Dec 29 2026).
   1. decide(): what was read from a receipt -> attach it to the bank charge it belongs to, enter it as a new expense, or ask. Only a sure answer is filed.
   2. "Snap receipt" (snap.js): photos sent without unlocking wait on the server, locked for this person; they are read and filed here when the company is open.
   3. The receipt on its transaction: small picture in the lists, the picture and its lines in Edit, "Add a receipt", and Search over the words on it.
   Rules: never a second entry for a charge that is already there; the account is never guessed; a locked month is never touched by itself. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, Q = window.LedgerScan;
  if (!L || !SV || !Q) return;
  const { acts, save, toast, modal, closeModal, esc, money, usDate, acc } = L, main = document.getElementById('main');
  const ST = Q.ST, canEdit = () => SV.current().role !== 'view', enc = encodeURIComponent;
  const one = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const byId = id => L.S.txns.find(t => t.id === id);

  // ---------------- which charge, which category, which account ----------------
  const squish = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const words = s => String(s || '').toLowerCase().replace(/[’']/g, '').split(/[^a-z0-9&]+/).filter(w => w.length > 1 && !/^\d+$/.test(w) && !/^(the|and|inc|llc|co|corp|company|ltd|store|of)$/.test(w));
  function named(t, vendor) {   // the bank's words for a vendor: "POS SAMPLE FLOUR CO 8841", "SAMSCLUB #42"
    if (Q.sameName(t.payee, vendor) || (t.doc && Q.sameName(t.doc.vendor, vendor))) return true;
    const key = words(vendor).slice(0, 2).join('').replace(/[^a-z0-9]/g, '');
    return key.length >= 5 && squish(t.payee + ' ' + (t.memo || '')).includes(key);
  }
  const spending = t => { const a = acc(t.accountId); return t.amount < 0 && !t.matchOf && !t.ignored && !t.transferWith && !!a && (a.type === 'asset' || a.type === 'liability') && !['opening', 'income', 'qb'].includes(t.source); };
  function charges(f) {   // same amount, no receipt on it yet
    const total = Q.cents(f.total), strong = [], weak = [];
    for (const t of L.live()) {
      if (!spending(t) || (t.att && t.att.length) || Q.cents(-t.amount) !== total) continue;
      const gap = Q.dayGap(f.date, t.date);
      if (named(t, f.vendor)) { if (gap >= -3 && gap <= 10) strong.push(t); } else if (gap >= -1 && gap <= 5) weak.push(t);
    }
    return { strong, weak };
  }
  function already(f) {   // this very receipt is on a transaction or bill
    const nr = String(f.number || '').trim().toLowerCase(), total = Q.cents(f.total);
    return L.live().find(t => t.att && t.att.length && Q.cents(-t.amount) === total && named(t, f.vendor) && (nr && t.doc && t.doc.number ? String(t.doc.number).trim().toLowerCase() === nr : (t.doc && t.doc.date ? t.doc.date : t.date) === f.date)) ||
      (Q.duplicates(f).some(d => d.bill) ? { bill: true } : null);
  }
  const past = vendor => L.live().filter(t => spending(t) && named(t, vendor)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
  const same = list => (list.length && list.every(x => x === list[0]) ? list[0] : '');
  function payer(vendor) {
    const from = Q.paidFromAccounts(); if (from.length === 1) return from[0].id;
    const id = same(past(vendor).map(t => t.accountId)); return from.some(a => a.id === id) ? id : '';
  }
  const autoOn = () => !!(window.LedgerDoBooks && window.LedgerDoBooks.autoMode() === true);
  // A vendor never seen before: its name (cleaned by the website) is looked up on the internet, only if this person allowed that for this company
  async function lookup(vendor, stop) {
    try {
      if (!window.LedgerAI || !(await window.LedgerAI.allowed()).web) return null;
      const file = SV.current().file, r = await SV.post('/api/ai/lookup-payees', { file, items: [{ k: 'r', name: vendor, dir: 'out' }], categories: Q.expenses().map(a => a.name), company: L.S.company }, { 'x-ld-co': file });
      for (let i = 0, from = 0; i < 40; i++) {
        await new Promise(ok => setTimeout(ok, window.ledgerReceiptPoll || 1200));
        if (stop && stop()) { SV.post('/api/ai/lookup-payees/stop', { id: r.id }).catch(() => {}); return null; }
        const x = await SV.api('/api/ai/lookup-payees?id=' + enc(r.id) + '&from=' + from); from = x.next || from;
        const it = (x.items || [])[0];
        if (it) {
          const a = it.state === 'found' && it.category && Q.expenses().find(y => y.name.toLowerCase() === String(it.category).toLowerCase());
          return a && (it.conf === 'high' || (it.conf === 'medium' && autoOn())) ? { id: a.id, how: 'web', text: 'Looked up online' + (it.what ? ': ' + String(it.what).slice(0, 120) : ''), conf: it.conf } : null;
        }
        if (x.error || x.stopped) return null;
      }
      SV.post('/api/ai/lookup-payees/stop', { id: r.id }).catch(() => {});
    } catch (e) { /* no look-up: it is asked instead */ }
    return null;
  }
  async function category(f, ai, stop) {
    const s = Q.suggest(f.vendor, Number(f.total) || 0, ai);
    if (s.how === 'rule' || s.how === 'history') return s;
    const id = same(past(f.vendor).map(t => t.categoryId)); if (id && Q.expense(id)) return { id, how: 'history', text: 'Same as before for this vendor' };
    const web = await lookup(f.vendor, stop); if (web) return web;
    if (s.how === 'ai' && autoOn()) return { id: s.id, how: 'ai', text: 'The AI picked it from the receipt', conf: 'medium' };
    return { id: '', guess: s.id, how: '', text: s.text };
  }
  const row = (t, why) => ({ txn: t.id, title: t.payee + ' · ' + (acc(t.accountId) || {}).name, date: t.date, amount: -t.amount, why, bank: true });
  // -> { do: 'attach', t, cat } | { do: 'new', from, cat } | { do: 'ask', why, rows, wait }
  async function decide(d, stop) {
    const r = Q.formOf(d), f = r.form, ask = (why, more) => Object.assign({ do: 'ask', f, why, rows: [] }, more);
    if (!f.vendor || !(Number(f.total) > 0) || !d.date) return ask(r.flags.vendor || r.flags.total || r.flags.date || 'Part of it could not be read.');
    if (d.kind === 'check') return ask('This looks like a check.');
    if (already(f)) return ask('This receipt looks like one that is already in your books.', { dup: true });
    const c = charges(f);
    if (c.strong.length > 1) return ask('Which charge is it?', { rows: c.strong.slice(0, 4).map(t => row(t, 'Same vendor and amount')) });
    if (c.strong.length === 1) {
      const t = c.strong[0];
      if (L.lockedOn(t.date)) return ask('That charge is in a locked month.', { rows: [row(t, 'In a locked month')] });
      return { do: 'attach', f, t, cat: L.isUncat(t) ? await category(f, r.ai, stop) : null };
    }
    if (c.weak.length) return ask('Is it this charge?', { rows: c.weak.slice(0, 4).map(t => row(t, 'Same amount, but the bank wrote another name')) });
    if (r.flags.total || r.flags.date) return ask(r.flags.total || r.flags.date);   // no bank charge to prove it, so a doubt about the total or the date is asked
    if (d.kind === 'bill' || d.kind === 'invoice') return ask('Has this bill been paid?');
    if (L.lockedOn(f.date)) return ask('The date is in a locked month.');
    const cat = await category(f, r.ai, stop), from = payer(f.vendor);
    if (!from) return ask('The bank charge is not here yet. It joins by itself when it comes in, or pick what it was paid from to save it now.', { wait: true, cat });
    if (!cat.id) return ask('Pick a category.', { cat });
    return { do: 'new', f: Object.assign(f, { from, category: cat.id }), cat };
  }

  // ---------------- filing ----------------
  const FIELDS = ['categoryId', 'why', 'auto', 'doc', 'aiCat', 'snap'];
  const before = t => { const o = {}; FIELDS.forEach(k => { if (t[k] !== undefined) o[k] = JSON.parse(JSON.stringify(t[k])); }); return { id: t.id, o }; };
  function mark_(t, cat) {   // where the category came from; "Done by the AI" shows the ones no person chose
    t.why = cat.how === 'ai' || cat.how === 'web' ? cat.text : 'Receipt: ' + cat.text;
    if (cat.how === 'ai' || cat.how === 'web') t.auto = { cat: t.categoryId, why: cat.text, src: cat.how, at: Date.now(), run: 'receipt', conf: cat.conf || 'high' };
  }
  function put(plan) {   // into the books (the caller saves)
    if (plan.do === 'attach') {
      const t = byId(plan.t.id), undo = before(t);
      t.doc = Q.scanDoc(plan.f);
      if (plan.cat && plan.cat.id && L.isUncat(t) && L.allowedCat(t, plan.cat.id)) { t.categoryId = plan.cat.id; mark_(t, plan.cat); }
      return { ref: { txn: t.id }, undo };
    }
    const last = lastFromKeep(), ref = Q.addExpense(plan.f); last();
    mark_(byId(ref.txn), plan.cat);
    return { ref: { txn: ref.txn }, undo: { id: ref.txn, made: true } };
  }
  // addExpense remembers "paid from" for the next scan; an account the program worked out is not a choice the person made
  function lastFromKeep() { const k = 'ld-scan-from:' + SV.current().file; let v = null; try { v = localStorage.getItem(k); } catch (e) { /* none */ } return () => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* none */ } }; }
  function undoIt(u) {
    const t = byId(u.id); if (!t) return false;
    const gone = { att: u.made ? t.att : (t.att || []).slice(u.had || 0) };
    if (u.made) L.S.txns = L.S.txns.filter(x => x !== t);
    else { FIELDS.forEach(k => { if (k in u.o) t[k] = u.o[k]; else delete t[k]; }); t.att = (t.att || []).slice(0, u.had || 0); if (!t.att.length) delete t.att; }
    if (window.ledgerPhotos.deleted) window.ledgerPhotos.deleted([gone]);
    return save() !== false;
  }

  // The scan screen has just read a receipt: true = it is filed, and the screen says so
  async function now(d, gone) {
    const plan = await decide(d, gone); if (gone()) return true;
    if (plan.do === 'ask') { prepare(plan); return false; }
    const { ref, undo } = put(plan), t = byId(ref.txn);
    if (save() === false) return false;
    Q.finish(ref, { auto: true, undo, what: plan.do === 'attach' ? 'attached' : 'expense', how: plan.cat ? plan.cat.text : 'It already had a category.', guess: plan.cat ? plan.cat.guess : '', f: plan.f, vendor: plan.f.vendor, total: Number(plan.f.total), category: L.isUncat(t) ? '' : (acc(t.categoryId) || {}).name });
    return true;
  }
  function prepare(plan) {   // the form, with what is known filled in and the possible charges on top
    const cat = plan.cat || {};
    if (cat.id) { ST.form.category = cat.id; ST.how = cat.text; delete ST.flags.category; }
    ST.dup = plan.rows.length ? plan.rows : null; ST.dupTitle = plan.why;
    if (plan.wait) ST.flags.from = ''; ST.ask = plan.why;
  }
  const picture = pages => (pages[0] ? `<img class="rc-pic" src="${pages[0]}" alt="The receipt">` : '');
  function savedCard(s, head) {
    const t = byId(s.ref.txn); if (!t) return '';
    const kv = [['Vendor', esc(s.f.vendor)], ['Total', money(s.total)], ['Date', usDate(s.f.date)], Number(s.f.tax) > 0 ? ['Tax', money(Number(s.f.tax))] : null, ['Category', s.category ? esc(s.category) : 'Not picked yet']].filter(Boolean);
    return head('Done', 'In ' + L.S.company) + `<div class="panel scan-box rc-done"><p class="rc-h" role="status"><span class="rc-ok" aria-hidden="true">✓</span> ${s.what === 'attached' ? 'Matched to your bank charge' : 'Saved as a new expense'}</p>
      <div class="rc-row">${picture(ST.pages)}<dl>${kv.map(x => `<dt>${x[0]}</dt><dd>${x[1]}</dd>`).join('')}</dl></div>
      ${s.what === 'attached' ? `<div class="rc-box">${esc(t.payee)} · ${esc((acc(t.accountId) || {}).name)}<small>${usDate(t.date)} · ${money(-t.amount)}</small></div>` : `<div class="rc-box wait">Paid from ${esc((acc(t.accountId) || {}).name)}. The bank charge is not here yet.<small>When you import the statement for that account, it is not entered a second time.</small></div>`}
      ${s.category ? '' : `<label class="field">Pick a category<select data-rc-cat="${t.id}"><option value="">Choose…</option>${L.catOptions('', t.accountId, false, true)}</select></label>${s.guess && acc(s.guess) ? `<button type="button" class="btn scan-big" data-act="rcGuess" data-id="${t.id}" data-c="${esc(s.guess)}">Use the AI’s guess: ${esc(acc(s.guess).name)}</button>` : ''}`}
      <p class="small muted">${s.category ? 'Category: ' + esc(s.how) + '. ' : ''}${s.photo === 'saving' ? '<span class="spin"></span>Keeping the photo…' : s.photo === 'ok' ? 'The picture is attached and locked like your books.' : ''}</p>
      ${s.photo === 'failed' ? `<p class="neg" role="alert">It is saved, but the photo was not: ${esc(s.photoError)}</p><button type="button" class="btn" data-act="scanPhotoRetry">Try the photo again</button>` : ''}
      <div class="scan-buttons"><button type="button" class="btn primary scan-big" data-act="scanAnother"${s.photo === 'saving' ? ' disabled' : ''}>Scan another</button><button type="button" class="btn scan-big" data-act="scanView">See the transaction</button>
      <button type="button" class="btn scan-big" data-act="rcChange">Change something</button><button type="button" class="btn scan-big" data-act="rcUndo"${s.photo === 'saving' ? ' disabled' : ''}>Undo</button></div></div>`;
  }

  function pick(id, cat) {
    const t = byId(id), c = acc(cat); if (!t || !c || !L.allowedCat(t, cat)) return;
    t.categoryId = cat; delete t.auto; t.why = 'Picked with the receipt'; if (save() === false) return;
    if (ST.saved) { ST.saved.category = c.name; ST.saved.how = 'you picked it'; }
    if (window.LedgerAutoBooks) window.LedgerAutoBooks.learn([t.id]);
    L.updateBadge(); Q.show();
  }
  main.addEventListener('change', e => { const s = e.target.closest && e.target.closest('[data-rc-cat]'); if (s && s.value) pick(s.dataset.rcCat, s.value); });

  // ---------------- "Snap receipt": photos waiting for these books ----------------
  const IN = { list: [], busy: false, now: 0, of: 0, filed: [], hidden: false, trouble: '', again: 0, others: {} };
  const reads = () => L.S.snapRead || (L.S.snapRead = {});
  const mine = () => IN.list.filter(x => x.file === SV.current().file && !x.gone);
  const needs = () => mine().filter(x => x.plan && !x.plan.wait);
  const quiet = () => { const a = document.activeElement; return !(a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) && document.getElementById('modal').hidden && !document.querySelector('dialog[open]'); };
  const redraw = () => { bar(); if (quiet() && (L.view === 'register' || L.view === 'dashboard' || (L.view === 'scan' && ST.step === 'start'))) { const y = main.scrollTop; L.render(); main.scrollTop = y; } };
  const fetchPages = async x => { const o = await SV.openSnap(await SV.api('/api/snap?id=' + x.id)); if (o.file !== x.file || !Array.isArray(o.pages)) throw new Error('This photo was sent for other books.'); return o.pages.filter(p => /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p)); };
  async function readPages(pages) {
    const categories = Q.expenses().map(a => a.name), out = [];
    for (const image of pages) out.push(await SV.post('/api/ai/document', { image, categories }));
    const d = Q.merge(out); return { kind: d.kind, vendor: d.vendor, number: d.number, date: d.date, dueDate: d.dueDate, memo: d.memo, category: d.category, total: d.total, tax: d.tax, items: d.items, totals: d.totals };
  }
  async function forget(ids) {   // only after the books that hold the receipt are saved
    await SV.flushed(); if (!SV.saveOk()) return;
    await SV.post('/api/snap/delete', { ids });
    IN.list = IN.list.filter(x => !ids.includes(x.id));
    if (L.S.snapRead) { let n = 0; ids.forEach(id => { if (L.S.snapRead[id]) { delete L.S.snapRead[id]; n++; } }); if (!Object.keys(L.S.snapRead).length) delete L.S.snapRead; if (n) save(); }
  }
  const inBooks = id => L.S.txns.some(t => t.snap === id) || ((L.S.business || {}).documents || []).some(d => d.snap === id);
  function filed(id) { const x = IN.list.find(y => y.id === id); if (x) x.gone = true; forget([id]).catch(() => {}).then(bar); }
  async function run() {
    if (IN.busy || !canEdit() || !SV.current().saved || !(window.ledgerDesk && window.ledgerDesk.ready)) return;
    IN.busy = true; IN.again = 0; IN.trouble = '';
    const file = SV.current().file, stop = () => SV.current().file !== file;
    try {
      const got = (await SV.api('/api/snap/list')).list, old = new Map(IN.list.map(x => [x.id, x]));
      IN.list = got.map(x => Object.assign(old.get(x.id) || {}, x)); IN.others = {};
      got.forEach(x => { if (x.file !== file) IN.others[x.file] = (IN.others[x.file] || 0) + 1; });
      const done = mine().filter(x => inBooks(x.id)).map(x => x.id); if (done.length) await forget(done);
      const todo = mine().filter(x => x.id !== ST.snapId); if (!todo.length) return;
      IN.of = todo.length; IN.now = 0; IN.hidden = false; bar();
      let ok = null;
      for (const x of todo) {
        if (stop()) return; IN.now++; bar();
        try {
          let pages = null, d = reads()[x.id];
          if (!d) {
            if (ok === null) { const a = window.LedgerAI ? await window.LedgerAI.allowed() : { ai: true }; ok = a.ai ? 'yes' : a.askedAi ? 'off' : 'ask'; if (ok === 'yes') { const s = await SV.api('/api/ai/status'); if (!s.ok || s.hasVision === false) ok = 'away'; } }
            if (ok === 'away') { IN.trouble = 'The AI computer is not connected. Waiting receipts are filed when it is back.'; IN.again = Date.now() + 120e3; break; }
            if (ok !== 'yes') { x.plan = { do: 'ask', why: ok === 'ask' ? 'Say yes to the AI for this company first, or type it in.' : 'AI is turned off for this company. Type it in.', rows: [], blank: true }; IN.again = Date.now() + 60e3; continue; }
            pages = await fetchPages(x); d = await readPages(pages); reads()[x.id] = d; save();
          }
          x.d = d; x.plan = await decide(d, stop); if (stop()) return;
          if (x.plan.do === 'ask' || (ST.snapId === x.id)) continue;
          const att = await Q.storePhotos(pages || await fetchPages(x));
          // looked at again: the books may have changed while the photo went up
          const plan = inBooks(x.id) ? { do: 'ask' } : x.plan.do === 'attach' ? (byId(x.plan.t.id) && !(byId(x.plan.t.id).att || []).length ? x.plan : null) : already(x.plan.f) || charges(x.plan.f).strong.length ? null : x.plan;
          if (!plan || plan.do === 'ask') { window.ledgerPhotos.deleted([{ att }]); save(); IN.again = Date.now() + 3000; continue; }
          const { ref } = put(plan), t = byId(ref.txn); t.att = (t.att || []).concat(att); t.snap = x.id;
          if (save() === false) { x.plan = { do: 'ask', why: 'The books could not be changed.', rows: [] }; continue; }
          x.gone = true; IN.filed.push(ref.txn); await forget([x.id]); L.updateBadge(); redraw();
        } catch (e) {
          if (e.message === 'signed out') return;
          if (e.status === 404) { x.gone = true; continue; }
          if (!e.status || e.status >= 500 || e.status === 429) { IN.trouble = 'Waiting receipts could not be read just now: ' + e.message; IN.again = Date.now() + 120e3; break; }
          x.plan = { do: 'ask', why: 'It could not be read: ' + e.message, rows: [], blank: true };
        }
      }
    } catch (e) { IN.again = Date.now() + 120e3; } finally { IN.busy = false; redraw(); }
  }
  async function openSnap(id) {
    const x = IN.list.find(y => y.id === id); if (!x || !canEdit()) return;
    let pages; try { pages = await fetchPages(x); } catch (e) { toast('Could not open it: ' + e.message); return; }
    if (window.ledgerScanGo) window.ledgerScanGo();
    Q.reset(); L.go('scan'); ST.snapId = id; ST.pages = pages;
    if (x.plan && x.plan.blank) { ST.step = 'pages'; }
    else { Q.fillForm(x.d || { kind: 'receipt', items: [] }); if (x.plan) prepare(x.plan); ST.step = 'review'; }
    Q.top(); bar();
  }
  function panel() {   // on the scan page: what is waiting here
    const list = mine(), others = Object.entries(IN.others);
    const label = x => (x.d && x.d.vendor ? esc(x.d.vendor) + (x.d.total ? ' · ' + money(x.d.total) : '') : 'Receipt from ' + new Date(x.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
    return `<div class="panel scan-box rc-wait"><h2>Snap receipt</h2><p class="small muted">Take pictures without unlocking your books: put the shortcut on your phone, then tap it, take the picture and pick the company.</p><a class="btn scan-big" href="/books/snap">Open Snap receipt</a>
      ${IN.trouble ? `<p class="small neg" role="alert">${esc(IN.trouble)}</p>` : ''}
      ${list.length ? `<h3>Waiting in these books</h3>${list.map(x => `<div class="rc-item"><div>${label(x)}<small>${x.plan ? esc(x.plan.why || '') : IN.busy ? 'Being read…' : 'Not read yet'}</small></div><span><button type="button" class="btn" data-act="rcOpen" data-id="${x.id}">${x.plan && x.plan.wait ? 'Save it now' : 'Look'}</button><button type="button" class="btn danger" data-act="rcDrop" data-id="${x.id}">Delete</button></span></div>`).join('')}` : ''}
      ${others.length ? `<p class="small muted">Also waiting: ${others.map(([f, n]) => esc((SV.companies().find(c => c.file === f) || {}).name || 'another company') + ' (' + n + ')').join(', ')}. Open that company to file them.</p>` : ''}</div>`;
  }
  const strip = document.createElement('div'); strip.id = 'rcBar'; strip.hidden = true; strip.setAttribute('role', 'status'); main.parentNode.insertBefore(strip, main);
  strip.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && acts[b.dataset.act]) acts[b.dataset.act](b); });   // it sits outside the page area the app listens to
  function bar() {
    const n = needs().length, w = mine().filter(x => x.plan && x.plan.wait).length, f = IN.filed.filter(byId).length;
    const text = IN.busy && IN.of ? `<span class="spin"></span><p>Filing receipt ${IN.now} of ${IN.of}…</p>` :
      n || f || w ? `<p>${[f ? one(f, 'receipt') + ' filed' : '', n ? one(n, 'receipt') + (n === 1 ? ' needs' : ' need') + ' you' : '', w ? one(w, 'receipt') + ' waiting for the bank charge' : ''].filter(Boolean).join(' · ')}</p><button type="button" class="btn rc-x" data-act="rcHide" aria-label="Hide this">✕</button>${f || n ? '<i></i>' : ''}${f ? '<button type="button" class="btn" data-act="rcSee">See</button>' : ''}${n ? '<button type="button" class="btn primary" data-act="rcNext">Look</button>' : ''}` : '';
    strip.hidden = !text || (IN.hidden && !IN.busy) || !!ST.snapId; if (strip.innerHTML !== text) strip.innerHTML = text;
  }

  // ---------------- the receipt on its transaction ----------------
  const thumbs = new Map(), wait = []; let going = 0;
  async function thumb(t) {
    const a = t.att[0], [src] = await window.ledgerPhotos.open([a]), img = new Image(); img.src = src; await img.decode();
    const cv = document.createElement('canvas'), k = 120 / img.naturalWidth; cv.width = 120; cv.height = Math.min(160, Math.round(img.naturalHeight * k)); cv.getContext('2d').drawImage(img, 0, 0, 120, img.naturalHeight * k);
    return cv.toDataURL('image/jpeg', 0.7);
  }
  function pump() {
    while (going < 3 && wait.length) {
      const el = wait.shift(), t = el.isConnected && byId(el.dataset.t); if (!t || !t.att || !t.att.length) continue;
      const key = t.att[0].id; if (thumbs.has(key)) { show(el, thumbs.get(key)); continue; }
      going++; thumb(t).then(s => { if (thumbs.size > 400) thumbs.delete(thumbs.keys().next().value); thumbs.set(key, s); show(el, s); }, () => {}).finally(() => { going--; pump(); });
    }
  }
  const show = (el, src) => { if (src) { el.src = src; el.classList.add('on'); } };
  const seen = new IntersectionObserver(es => { es.forEach(e => { if (e.isIntersecting) { seen.unobserve(e.target); wait.push(e.target); } }); pump(); }, { rootMargin: '150px' });
  new MutationObserver(() => main.querySelectorAll('img.rc-th:not([data-w])').forEach(el => { el.dataset.w = '1'; const t = byId(el.dataset.t), k = t && t.att && t.att[0] && t.att[0].id; if (thumbs.has(k)) show(el, thumbs.get(k)); else seen.observe(el); })).observe(main, { childList: true, subtree: true });
  const EMPTY = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  function mark(t, q, phone) {
    if (!t.att || !t.att.length) return '';
    const s = String(q || '').trim().toLowerCase(), hit = s && t.doc && (t.doc.items || []).find(i => i.d.toLowerCase().includes(s));
    const img = `<img class="rc-th" data-t="${t.id}" src="${EMPTY}" alt="${phone ? 'Has a receipt' : ''}">`, line = hit ? `<small>On the receipt: ${esc(hit.d)}</small>` : '';
    return phone ? `<span class="rc-mark">${img}${line}</span>` : `<button type="button" class="rc-mark" data-act="rcView" data-id="${t.id}" aria-label="See the receipt">${img}</button>${line ? `<div class="memo">${line}</div>` : ''}`;
  }
  function inEdit(t) {
    const has = t.att && t.att.length, items = (t.doc && t.doc.items) || [];
    if (!has && !(t.amount < 0)) return '';
    return `<div class="rc-edit">${has ? '<button type="button" class="rc-big" id="rcOpenPic" aria-label="Open the receipt"><span class="spin"></span></button>' : ''}
      ${items.length ? `<details class="scan-lines"${has ? ' open' : ''}><summary>${one(items.length, 'line')} on the receipt</summary><ul>${items.map(i => `<li><span>${esc(i.d)}</span><span class="num">${money(i.a)}</span></li>`).join('')}</ul></details>` : ''}
      ${canEdit() ? `<label class="btn">📎 ${has ? 'Add another picture' : 'Add a receipt'}<input type="file" id="rcAdd" accept="image/*" hidden></label>` : ''}<p class="small muted" id="rcSay" role="status"></p></div>`;
  }
  function wireEdit(card, t) {
    const pic = card.querySelector('#rcOpenPic'), add = card.querySelector('#rcAdd'), say = card.querySelector('#rcSay');
    if (pic) { pic.onclick = () => window.ledgerPhotos.view(t.att); window.ledgerPhotos.open(t.att.slice(0, 1)).then(p => { if (pic.isConnected) pic.innerHTML = `<img src="${p[0]}" alt="The receipt">`; }, e => { pic.textContent = 'Could not open the picture: ' + e.message; }); }
    if (add) add.onchange = async () => {
      const file = add.files[0]; if (!file) return; add.disabled = true; say.innerHTML = '<span class="spin"></span>Keeping the photo…';
      try {
        const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k); cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close();
        const page = cv.toDataURL('image/jpeg', 0.85), att = await Q.storePhotos([page]), x = byId(t.id);
        if (!x) throw new Error('This transaction was deleted.');
        x.att = (x.att || []).concat(att); if (save() === false) return;
        if (card.isConnected && card.querySelector('#rcSay') === say) { closeModal(); L.render(); } toast('The receipt is attached');
        if (!x.doc && window.LedgerAI && (await window.LedgerAI.allowed()).ai) {   // read too, so Search finds what is on it; amount, vendor and category stay as they are
          const d = await readPages([page]), y = byId(t.id); if (y && !y.doc && d.vendor) { y.doc = Q.scanDoc(Q.formOf(d).form); save(); }
        }
      } catch (e) { if (say.isConnected) { say.textContent = 'The photo was not attached: ' + e.message; add.disabled = false; } }
    };
  }

  // a receipt dropped in the chat: filed the same way. Returns what to say, or null to let the chat ask.
  async function chat(d, img) {
    if (!canEdit()) return null;
    const plan = await decide(d); if (plan.do === 'ask') return plan.rows.length ? null : { ask: plan };
    const att = await Q.storePhotos([img]), { ref } = put(plan), t = byId(ref.txn); t.att = (t.att || []).concat(att);
    if (save() === false) return null; L.updateBadge();
    return { filed: plan.do, t, cat: L.isUncat(t) ? '' : (acc(t.categoryId) || {}).name, how: plan.cat ? plan.cat.text : '' };
  }
  function finishOnPage(d, img, plan) { if (window.ledgerScanGo) window.ledgerScanGo(); Q.reset(); L.go('scan'); ST.pages = [img]; Q.fillForm(d); prepare(plan); ST.step = 'review'; Q.top(); }

  Object.assign(acts, {
    rcView: b => { const t = byId(b.dataset.id); if (t) window.ledgerPhotos.view(t.att); },
    rcUndo: () => { const s = ST.saved, pages = ST.pages.slice(), f = s.f; if (!undoIt(s.undo)) return; Q.reset(); ST.pages = pages; ST.form = Object.assign({}, f, { from: '' }); ST.flags = {}; ST.step = 'review'; Q.top(); L.updateBadge(); toast('Undone. Nothing from this receipt is in your books.'); },
    rcGuess: b => pick(b.dataset.id, b.dataset.c),
    rcChange: () => { const t = byId(ST.saved.ref.txn); if (t) L.txnModal(t); },
    rcOpen: b => openSnap(b.dataset.id),
    rcNext: () => { const x = needs()[0]; if (x) openSnap(x.id); },
    rcHide: () => { IN.hidden = true; IN.filed = []; bar(); },
    rcSee: () => { const ids = new Set(IN.filed); IN.filed = []; L.go('register', { q: '', acct: 'all', range: 'all', from: '', to: '', uncat: false, store: 'all', photo: '', dir: '' }); L.viewState.register.only = { ids, key: ['all', '', '', '', false].join('|'), label: 'receipts just filed' }; L.render(); bar(); },
    rcDrop: async b => { if (!(await L.confirmBox('Delete this waiting receipt?', 'The picture is removed for good. Nothing in your books changes.', 'Delete', true))) return; const x = IN.list.find(y => y.id === b.dataset.id); if (x) x.gone = true; try { await forget([b.dataset.id]); } catch (e) { toast('Not deleted: ' + e.message); if (x) x.gone = false; } redraw(); }
  });
  window.LedgerReceipts = { decide, now, before, panel, savedCard, filed, mark, inEdit, wireEdit, chat, finishOnPage, run, state: IN };

  // ---------------- when ----------------
  let count = L.S.txns.length, last = 0;
  setInterval(() => {   // when the books open, when transactions came in, when the page is looked at again, and after a pause when something was in the way
    if (document.hidden || IN.busy || !canEdit()) return;
    const more = L.S.txns.length !== count && mine().length; count = L.S.txns.length;
    if (!last || more || (IN.again && Date.now() > IN.again) || Date.now() - last > 300e3) { last = Date.now(); run(); }
    bar();
  }, window.ledgerReceiptTick || 1500);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 20e3) last = 0; });

  const css = document.createElement('style');
  css.textContent = `#rcBar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:10px 16px 0;padding:10px 14px;border:1px solid var(--workspace-accent);border-radius:10px;background:var(--panel,var(--workspace-bg));font-size:14px}#rcBar[hidden]{display:none}#rcBar p{margin:0;flex:1 1 150px}#rcBar i{flex:0 0 100%;height:0}#rcBar .rc-x{border:0;min-width:44px}@media (min-width:761px){#rcBar i{display:none}#rcBar .rc-x{order:5}}#rcBar .btn{min-height:44px}
  .rc-h{margin:0;font-size:17px;font-weight:700}.rc-ok{color:var(--workspace-accent)}.rc-row{display:grid;grid-template-columns:86px 1fr;gap:14px;margin:12px 0;align-items:start}.rc-pic{width:86px;height:124px;object-fit:cover;object-position:top;border-radius:8px;background:#fff}
  .rc-row dl{display:grid;grid-template-columns:auto 1fr;gap:5px 12px;margin:0}.rc-row dt{color:var(--muted)}.rc-row dd{margin:0;font-weight:600}.rc-box{border:1px solid var(--workspace-accent);border-radius:10px;padding:11px 12px;margin:12px 0}.rc-box.wait{border-color:var(--warn)}.rc-box small,.rc-item small{display:block;color:var(--muted);margin-top:3px}
  .rc-wait{margin-top:14px}.rc-wait h3{font-size:14px;margin:16px 0 4px}.rc-item{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding:10px 0;border-top:1px solid var(--line)}.rc-item>div{flex:1 1 180px}.rc-item span{display:flex;gap:8px}.rc-item .btn{min-height:44px}
  .rc-mark{display:inline-flex;align-items:center;gap:8px;vertical-align:middle;border:0;background:none;padding:0 0 0 8px;color:inherit;cursor:pointer}.ph-txn .rc-mark{flex:1 0 100%;padding:2px 0 0}.rc-mark small{color:var(--muted)}.rc-th{width:26px;height:34px;object-fit:cover;object-position:top;border-radius:4px;background:var(--line)}.rc-th.on{background:#fff}
  .rc-wait a.btn,.rc-wait a.btn:visited{color:inherit;text-decoration:none;display:flex;align-items:center;justify-content:center}
  .rc-edit{margin:12px 0}.rc-big{display:block;width:100%;min-height:80px;padding:0;border:1px solid var(--line);border-radius:10px;background:none;color:inherit;overflow:hidden;cursor:zoom-in}.rc-big img{display:block;width:100%;max-height:320px;object-fit:cover;object-position:top;background:#fff}.rc-edit .btn{min-height:44px;margin-top:8px;display:inline-flex;align-items:center;cursor:pointer}`;
  document.head.appendChild(css);
})();
