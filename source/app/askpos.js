/* Ask Store POS (Dec 21 2026) - the "✨ Ask Store POS" box in the WEB back office only (trivedipos.com/pos).
   The owner types (or dictates with the phone keyboard's mic) a sentence; the AI on the Mac turns it into a small list of actions
   (POST /api/tai/pos-intent); THIS file shows them, asks "Yes, change it?", and only then saves through the normal item save path.
   - The AI never gets the store key. It only sees the sentence, the store name, category names and up to 300 matching items
     (id, name, price, stock, category). Never sales, customers or employees. Questions about sales are answered here in the browser.
   - Nothing changes without a tap on "Yes, change it". Undo puts the old values back the same way.
   - Loaded only in WEB mode (index.html adds the script tag at boot), so registers / Electron / the Android app never run it.
   It uses the back office's own globals (S, DB, can, findSku, reindex, saveKV, rangeOf, posAPI.report ...). */
(function () {
  'use strict';
  if (window.AskPOS) return;
  var isWeb = function () { return typeof WEB !== 'undefined' && !!WEB; };
  var MAX_CANDIDATES = 300, UNDO_MS = 10 * 60 * 1000;
  var EXAMPLES = [
    'Change the price of Marlboro Red carton to $89.99',
    'Raise all Juul pods by 50 cents',
    'We got 20 cases of Red Bull',
    'What sold most this week?',
    'What\u2019s low on stock?'
  ];
  var RANGE_NAME = { today: 'today', yesterday: 'yesterday', week: 'this week', month: 'this month' };
  var P = { open: false, busy: false, view: { type: 'intro' }, undo: null, undoTimer: null, text: '' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function r2(x) { return Math.round((+x + (x < 0 ? -Number.EPSILON : Number.EPSILON)) * 100) / 100; }
  function $$(x) { return '$' + r2(x).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function num(x) { return String(r2(x)); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------- who may do what ---------- */
  // Owner and Manager (account roles, or the Admin / Manager PIN users) may change things; everyone else may only ask questions.
  function canChange() {
    var u = S.user; if (!u) return false;
    if (u.acctRole) return u.acctRole === 'owner' || u.acctRole === 'manager';
    return u.role === 'admin' || u.role === 'manager';
  }
  // Money totals (owner's choice, Dec 21 2026): a Cashier sees counts but not money, the same as the phone screens.
  function canMoney() {
    var u = S.user; if (!u) return false;
    if (u.acctRole) return u.acctRole !== 'cashier';
    return canChange() || can('reports_view');
  }
  function canAsk() { return !!S.user && (can('txn_view') || can('reports_view') || can('items_view') || canChange()); }

  /* ---------- 2. which items the AI gets to see ---------- */
  var STOP = new Set(('change the price prices of to a an all by cents cent dollar dollars bucks raise lower drop cut set increase decrease reduce add we got get have ' +
    'cases case boxes box packs units unit on for and what whats is are was sold most this week today yesterday month low stock in my store show me please make up down ' +
    'percent pct from new now each every item items about how many much best selling sellers seller sell sales sale running out of').split(/\s+/));
  function stem(w) { return w.length > 3 && w.slice(-1) === 's' && w.slice(-2) !== 'ss' ? w.slice(0, -1) : w; }
  function words(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).map(stem); }
  function tokens(text) {
    var seen = {}, out = [];
    words(text).forEach(function (w) { if (w.length < 2 || /^\d+$/.test(w) && w.length < 4 || STOP.has(w) || STOP.has(w + 's') || seen[w]) return; seen[w] = 1; out.push(w); });
    return out;
  }
  function pubItem(p) { return { id: String(p.sku), name: String(p.name || ''), price: r2(+p.price || 0), stock: +p.stock || 0, cat: String(p.cat || '') }; }
  function candidates(text) {
    var toks = tokens(text), prods = S.products || [];
    if (!toks.length) {   // a question or a sentence with no item words: a few of the lowest-stock items so the AI has something to name
      return prods.filter(function (p) { return !p.nonInventory && !p.discontinued; }).sort(function (a, b) { return (a.stock || 0) - (b.stock || 0); }).slice(0, 50).map(pubItem);
    }
    var scored = [];
    prods.forEach(function (p) {
      var nameW = words(p.name).concat(words(p.label)), catW = words(p.cat), sku = String(p.sku).toLowerCase(), sc = 0;
      toks.forEach(function (t) {
        var hit = false;
        if (sku === t || (t.length >= 4 && /^\d+$/.test(t) && sku.replace(/^0+/, '') === t.replace(/^0+/, ''))) hit = true;
        else if (nameW.some(function (w) { return w === t || (t.length >= 3 && w.indexOf(t) === 0); })) hit = true;
        else if (catW.some(function (w) { return w === t || (t.length >= 3 && w.indexOf(t) === 0); })) hit = true;
        if (hit) sc++;
      });
      if (sc) scored.push([sc, p]);
    });
    scored.sort(function (a, b) { return b[0] - a[0] || String(a[1].name).localeCompare(String(b[1].name)); });
    return scored.slice(0, MAX_CANDIDATES).map(function (x) { return pubItem(x[1]); });
  }
  function catNames() { return ((S.settings && S.settings.categories) || []).map(function (c) { return String(c.name); }); }

  /* ---------- the call to the Mac (through the server) ---------- */
  var MAC_OFF = 'The AI on the Mac is turned off right now, so I can\u2019t read sentences. You can still change items by hand, exactly as always.';
  async function callAI(text, items) {
    var body = { text: text, storeName: String((S.settings && S.settings.storeName) || ''), items: items, cats: catNames() };
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 120000), r, j = {};
    try {
      r = await fetch('/api/tai/pos-intent', { method: 'POST', credentials: 'same-origin', headers: { 'x-ld': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined });
    } catch (e) { clearTimeout(to); return { fail: 'I couldn\u2019t reach the server. Check the internet and try again. Typing the change by hand still works.' }; }
    clearTimeout(to);
    try { j = await r.json(); } catch (e) { j = {}; }
    if (r.status === 503) return { fail: MAC_OFF };
    if (r.status === 401 || r.status === 403) return { fail: 'Please sign in again, then try once more.' };
    if (!r.ok || (j && j.error)) return { fail: (j && typeof j.error === 'string' && j.error.length < 200 ? j.error + ' ' : 'Something went wrong. ') + 'Typing the change by hand still works.' };
    return { reply: String(j.reply || ''), actions: Array.isArray(j.actions) ? j.actions : [] };
  }

  /* ---------- 3. turning actions into a list of changes ---------- */
  function buildChanges(actions, sentIds) {
    var rows = [], notes = [], work = {};   // work[sku] = {price, stock} as they will be after the earlier actions
    function cur(p) { return work[p.sku] || (work[p.sku] = { price: +p.price || 0, stock: +p.stock || 0 }); }
    function row(p, field, from, to, why) { rows.push({ sku: p.sku, name: p.name, field: field, from: from, to: to, why: why || '' }); }
    actions.forEach(function (a) {
      if (!a || (a.kind !== 'price' && a.kind !== 'stock')) return;
      var ids = Array.isArray(a.ids) ? a.ids : [];
      ids.forEach(function (id) {
        id = String(id);
        if (!sentIds.has(id)) { notes.push('Skipped an item I did not ask about.'); return; }
        var p = findSku(id); if (!p) { notes.push('Skipped an item that is no longer in your list.'); return; }
        var w = cur(p);
        if (a.kind === 'price') {
          var to;
          if (a.set != null && a.set !== '') to = +a.set;
          else if (a.add != null && a.add !== '') to = w.price + +a.add;
          else if (a.pct != null && a.pct !== '') to = w.price * (1 + +a.pct / 100);
          else { notes.push(p.name + ': no new price given.'); return; }
          if (!isFinite(to)) { notes.push(p.name + ': the new price did not make sense.'); return; }
          to = r2(to);
          if (to < 0) { notes.push(p.name + ': skipped, the price would be below $0.00.'); return; }
          if (Math.abs(to - w.price) < 0.004) return;
          row(p, 'price', w.price, to); w.price = to;
        } else {
          if (p.nonInventory) { notes.push(p.name + ': skipped, this item is not tracked in stock.'); return; }
          var st;
          if (a.set != null && a.set !== '') st = +a.set;
          else if (a.add != null && a.add !== '') st = w.stock + +a.add;
          else { notes.push(p.name + ': no stock amount given.'); return; }
          if (!isFinite(st)) { notes.push(p.name + ': the stock number did not make sense.'); return; }
          st = r2(st);
          if (st < 0) { notes.push(p.name + ': skipped, stock would go below 0.'); return; }
          if (st === w.stock) return;
          row(p, 'stock', w.stock, st, a.note ? String(a.note).slice(0, 80) : '');
          w.stock = st;
        }
      });
    });
    return { rows: rows, notes: notes.filter(function (n, i, ar) { return ar.indexOf(n) === i; }) };
  }
  function rowText(r) {
    return r.field === 'price' ? '<b>' + esc(r.name) + '</b><span>' + $$(r.from) + ' \u2192 ' + $$(r.to) + '</span>'
      : '<b>' + esc(r.name) + '</b><span>stock ' + num(r.from) + ' \u2192 ' + num(r.to) + '</span>';
  }

  /* ---------- applying (the SAME way a hand edit saves: replace the item in S.products, DB.put, reindex, stock log) ---------- */
  async function setField(sku, field, value, reason) {
    var i = S.products.findIndex(function (p) { return p.sku === sku; }); if (i < 0) return null;
    var old = S.products[i], rec = clone(old), before = +old[field] || 0;
    rec[field] = r2(value);
    if (field === 'price' && rec.priceCheck && Math.abs(before - rec.price) > 0.004) delete rec.priceCheck;   // same as Save on the item screen
    S.products[i] = rec; await DB.put('products', rec); reindex(); if (typeof PCN !== 'undefined' && PCN) PCN.at = 0;
    if (S.edit && S.editOrig === sku) S.edit[field] = rec[field];
    var u = (S.user && S.user.name) || '';
    S.invlog.push({
      time: Date.now(), sku: rec.sku, name: rec.name, change: field === 'stock' ? r2(rec.stock - before) : 0,
      reason: field === 'price' ? 'Price ' + $$(before) + ' \u2192 ' + $$(rec.price) + ' \u2014 ' + reason : reason,
      user: u, before: field === 'stock' ? before : rec.stock, after: rec.stock, cost: rec.cost
    });
    return rec;
  }
  async function applyRows(rows, mk) {
    var n = 0;
    for (var k = 0; k < rows.length; k++) { var r = rows[k]; if (await setField(r.sku, r.field, r.to, mk(r))) n++; }
    if (n) { saveKV('invlog'); if (typeof quietRender === 'function') quietRender(); }
    return n;
  }
  async function doApply() {
    var v = P.view; if (v.type !== 'confirm' || P.busy) return;
    if (!canChange()) { setView({ type: 'msg', cls: 'warn', reply: 'Only an Owner or a Manager can make changes. You can still ask questions.' }); return; }
    P.busy = true;
    var said = 'via Ask Store POS: \u201c' + v.text.slice(0, 160) + '\u201d';
    var n = await applyRows(v.rows, function (r) { return r.field === 'price' ? said : 'Stock set by ' + said; });
    P.busy = false;
    clearTimeout(P.undoTimer); P.undo = { rows: v.rows, text: v.text, time: Date.now() };
    P.undoTimer = setTimeout(function () { P.undo = null; if (P.view.type === 'done') draw(); }, UNDO_MS);
    setView({ type: 'done', n: n });
  }
  async function doUndo() {
    var u = P.undo; if (!u || P.busy) return;
    if (!canChange() || Date.now() - u.time > UNDO_MS) { P.undo = null; draw(); return; }
    P.busy = true;
    var back = u.rows.map(function (r) { return { sku: r.sku, name: r.name, field: r.field, to: r.from }; });
    var n = await applyRows(back, function () { return 'Undo of Ask Store POS: \u201c' + u.text.slice(0, 160) + '\u201d'; });
    P.busy = false; P.undo = null; clearTimeout(P.undoTimer);
    setView({ type: 'msg', cls: 'ok', reply: 'Undone. ' + n + (n === 1 ? ' item is' : ' items are') + ' back the way they were.' });
  }

  /* ---------- questions, answered here from the store's own data (the same numbers as Reports) ---------- */
  async function getReport(range) {
    var ab = rangeOf(range);
    if (typeof posAPI !== 'undefined' && posAPI.report) return await posAPI.report(ab[0], ab[1]);
    return report(ab[0], ab[1]);
  }
  async function answer(a) {
    var range = RANGE_NAME[a.range] ? a.range : 'week', name = RANGE_NAME[range];
    if (a.ask === 'low_stock') {
      var low = S.products.filter(function (p) { return !p.nonInventory && !p.discontinued && p.stock <= (p.low || 0); }).sort(function (x, y) { return x.stock - y.stock; });
      return { type: 'table', title: 'Low on stock (' + low.length + ')', head: ['Item', 'In stock', 'Low at'], rows: low.slice(0, 30).map(function (p) { return [p.name, num(p.stock), num(p.low || 0)]; }), empty: 'Nothing is at or below its low level.' };
    }
    var R = await getReport(range);
    if (a.ask === 'best_sellers') {
      var items = Object.keys(R.items || {}).map(function (k) { return R.items[k]; }).sort(function (x, y) { return y.qty - x.qty; }).slice(0, 10);
      if (!canMoney()) return { type: 'table', title: 'Best sellers ' + name, head: ['Item', 'Sold'], rows: items.map(function (it) { return [it.name, num(it.qty)]; }), empty: 'No sales ' + name + '.' };
      return { type: 'table', title: 'Best sellers ' + name, head: ['Item', 'Sold', 'Sales'], rows: items.map(function (it) { return [it.name, num(it.qty), $$(it.sales)]; }), empty: 'No sales ' + name + '.' };
    }
    if (a.ask === 'sales') {
      if (!canMoney()) return { type: 'msg', cls: 'warn', reply: 'Sales money totals are for an Owner, a Manager or a Reports login.' };
      var rows = [['Sales', String(R.n || 0)], ['Net sales', $$(R.net || 0)], ['Tax', $$(R.tax || 0)], ['Total taken', $$(R.total || 0)]];
      Object.keys(R.tend || {}).forEach(function (k) { rows.push([k, $$(R.tend[k])]); });
      if (R.refN) rows.splice(1, 0, ['Refunds', R.refN + ' (' + $$(R.refunds || 0) + ')']);
      return { type: 'table', title: 'Sales ' + name, head: ['', ''], rows: rows, empty: '' };
    }
    return { type: 'msg', cls: '', reply: 'I don\u2019t know how to look that up yet.' };
  }

  /* ---------- the flow: sentence -> AI -> card ---------- */
  async function send(text) {
    text = String(text || '').trim(); if (!text || P.busy) return;
    if (!canAsk()) { setView({ type: 'msg', cls: 'warn', reply: 'You are not allowed to use this.' }); return; }
    P.busy = true; P.text = text; setView({ type: 'thinking', text: text });
    try {
      var items = candidates(text), res = await callAI(text, items);
      if (res.fail) { setView({ type: 'msg', cls: 'warn', text: text, reply: res.fail }); return; }
      await handle(text, res, new Set(items.map(function (i) { return i.id; })), items);
    } catch (e) {
      setView({ type: 'msg', cls: 'warn', text: text, reply: 'Something went wrong on my side (' + esc(e && e.message || e) + '). Nothing was changed.' });
    } finally { P.busy = false; draw(); }
  }
  async function handle(text, res, sentIds, items) {
    var acts = res.actions || [], clar = acts.filter(function (a) { return a && a.kind === 'clarify'; })[0];
    if (clar) {
      var opts = (clar.options || []).map(function (id) { return findSku(String(id)); }).filter(Boolean).slice(0, 12);
      if (opts.length) { setView({ type: 'clarify', text: text, question: String(clar.question || 'Which one do you mean?'), options: opts.map(function (p) { return { id: String(p.sku), name: p.name, price: p.price, stock: p.stock }; }) }); return; }
    }
    var q = acts.filter(function (a) { return a && a.kind === 'question'; })[0];
    if (q) {
      if (!canAsk()) { setView({ type: 'msg', cls: 'warn', reply: 'You are not allowed to see that.' }); return; }
      try { var v = await answer(q); if (v.type !== 'msg') v.reply = res.reply; setView(v); }
      catch (e) { setView({ type: 'msg', cls: 'warn', reply: 'I couldn\u2019t read the sales right now (' + esc(e && e.message || e) + '). Try again in a moment.' }); }
      return;
    }
    var ch = buildChanges(acts, sentIds);
    if (ch.rows.length) { setView({ type: 'confirm', text: text, reply: res.reply, rows: ch.rows, notes: ch.notes, allowed: canChange() }); return; }
    setView({ type: 'msg', cls: '', text: text, reply: res.reply || 'I didn\u2019t find anything to change.', notes: ch.notes });
  }
  async function pickOption(id) {   // a tapped "which one?" answer: ask again about just that item
    var p = findSku(id); if (!p || P.busy) return;
    var orig = P.text;
    P.busy = true; setView({ type: 'thinking', text: orig });
    try {
      var items = [pubItem(p)], res = await callAI(orig + ' (I mean this item: ' + p.name + ')', items);
      if (res.fail) { setView({ type: 'msg', cls: 'warn', reply: res.fail }); return; }
      await handle(orig, res, new Set([String(p.sku)]), items);
    } catch (e) { setView({ type: 'msg', cls: 'warn', reply: 'Something went wrong. Nothing was changed.' }); }
    finally { P.busy = false; draw(); }
  }

  /* ---------- screen ---------- */
  var CSS = '#askpos{position:fixed;inset:0;z-index:9500;background:rgba(3,8,18,.78);display:flex;align-items:center;justify-content:center;font-family:inherit}' +
    '#askpos .ap-box{background:#0f1a2e;color:#e6edf7;border:1px solid #243554;border-radius:16px;width:min(720px,96vw);max-height:92vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.6)}' +
    '#askpos .ap-head{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid #243554;font-size:20px}' +
    '#askpos .ap-x{background:#1b2a47;color:#cfd8e6;border:0;border-radius:10px;min-width:44px;min-height:44px;font-size:20px;cursor:pointer}' +
    '#askpos .ap-body{padding:16px 18px;overflow:auto;flex:1;min-height:120px;font-size:17px;line-height:1.4}' +
    '#askpos .ap-in{display:flex;gap:10px;padding:12px 18px 16px;border-top:1px solid #243554;align-items:flex-end}' +
    '#askpos textarea{flex:1;background:#091221;color:#fff;border:1px solid #33496f;border-radius:12px;padding:12px;font-size:18px;font-family:inherit;resize:none;min-height:54px}' +
    '#askpos textarea:focus{outline:2px solid #3b82f6;border-color:#3b82f6}' +
    '#askpos button{font-family:inherit;cursor:pointer}' +
    '#askpos .ap-send{background:#2563eb;color:#fff;border:0;border-radius:12px;min-height:54px;padding:0 22px;font-size:18px;font-weight:700}' +
    '#askpos .ap-send:disabled{opacity:.5}' +
    '#askpos .ap-hint{color:#93a4bf;font-size:15px;margin:0 0 10px}' +
    '#askpos .ap-ex{display:flex;flex-direction:column;gap:8px}' +
    '#askpos .ap-chip{background:#16243f;color:#dbe6f7;border:1px solid #2c4268;border-radius:12px;padding:12px 14px;text-align:left;font-size:16px;min-height:46px}' +
    '#askpos .ap-chip:hover{background:#1d3053}' +
    '#askpos .ap-said{background:#16243f;border-radius:12px;padding:10px 14px;margin-bottom:12px;color:#b9c8e0;font-size:16px}' +
    '#askpos .ap-reply{margin:0 0 12px}' +
    '#askpos .ap-list{border:1px solid #243554;border-radius:12px;max-height:44vh;overflow:auto;margin:10px 0}' +
    '#askpos .ap-row{display:flex;justify-content:space-between;gap:12px;padding:10px 14px;border-bottom:1px solid #1d2c49;font-size:16px}' +
    '#askpos .ap-row:last-child{border-bottom:0}#askpos .ap-row span{white-space:nowrap;color:#7ee0a8;font-weight:700}' +
    '#askpos .ap-tot{color:#93a4bf;font-size:15px;margin:6px 0 14px}' +
    '#askpos .ap-btns{display:flex;gap:10px;flex-wrap:wrap}' +
    '#askpos .ap-yes{flex:2;background:#16a34a;color:#fff;border:0;border-radius:14px;min-height:62px;font-size:21px;font-weight:800;min-width:200px}' +
    '#askpos .ap-no{flex:1;background:#243554;color:#e6edf7;border:0;border-radius:14px;min-height:62px;font-size:18px;min-width:110px}' +
    '#askpos .ap-undo{background:#b45309;color:#fff;border:0;border-radius:14px;min-height:56px;padding:0 24px;font-size:19px;font-weight:700}' +
    '#askpos .ap-ok{color:#7ee0a8;font-size:22px;font-weight:800;margin:0 0 12px}' +
    '#askpos .warn{color:#fbbf6a}#askpos .ap-note{color:#fbbf6a;font-size:15px;margin:4px 0}' +
    '#askpos table{width:100%;border-collapse:collapse;font-size:16px;margin:8px 0}#askpos th{text-align:left;color:#93a4bf;font-weight:600;padding:6px 8px;border-bottom:1px solid #243554}' +
    '#askpos td{padding:8px;border-bottom:1px solid #1d2c49}#askpos td:not(:first-child),#askpos th:not(:first-child){text-align:right;white-space:nowrap}' +
    '#askpos .ap-opt{display:flex;justify-content:space-between;width:100%;background:#16243f;color:#fff;border:1px solid #2c4268;border-radius:12px;padding:14px;margin:6px 0;font-size:17px;min-height:56px;text-align:left}' +
    '#askpos .ap-dots{color:#93a4bf}' +
    '@media(max-width:600px){#askpos{align-items:stretch}#askpos .ap-box{width:100vw;max-height:100vh;height:100%;border-radius:0;border:0}#askpos .ap-head{font-size:18px;padding:10px 14px}#askpos .ap-body{padding:12px 14px}#askpos .ap-in{padding:10px 14px 14px}#askpos .ap-list{max-height:40vh}#askpos .ap-yes,#askpos .ap-no{flex:1 1 100%}}' +
    '#apBtn{background:#2b3a8f!important}';
  function ensureCss() { if (document.getElementById('askposCss')) return; var s = document.createElement('style'); s.id = 'askposCss'; s.textContent = CSS; document.head.appendChild(s); }

  function setView(v) { P.view = v; draw(); }
  function bodyHtml() {
    var v = P.view, said = v.text ? '<div class="ap-said">\u201c' + esc(v.text) + '\u201d</div>' : '';
    if (v.type === 'intro') {
      return '<p class="ap-hint">Type what you want in plain words (on a phone, tap the mic on your keyboard). I will show you what I understood, and nothing changes until you tap Yes.' +
        (canChange() ? '' : ' You can ask questions here. Only an Owner or a Manager can change things.') + '</p><div class="ap-ex">' +
        EXAMPLES.map(function (e, i) { return '<button class="ap-chip" data-ap="ex" data-i="' + i + '">' + esc(e) + '</button>'; }).join('') + '</div>';
    }
    if (v.type === 'thinking') return said + '<p class="ap-dots">Thinking\u2026</p>';
    if (v.type === 'msg') return said + '<p class="ap-reply ' + (v.cls || '') + '">' + esc(v.reply) + '</p>' + (v.notes || []).map(function (n) { return '<div class="ap-note">' + esc(n) + '</div>'; }).join('');
    if (v.type === 'clarify') {
      return said + '<p class="ap-reply">' + esc(v.question) + '</p>' + v.options.map(function (o) {
        return '<button class="ap-opt" data-ap="opt" data-id="' + esc(o.id) + '"><b>' + esc(o.name) + '</b><span>' + $$(o.price) + '</span></button>';
      }).join('');
    }
    if (v.type === 'table') {
      var t = v.rows.length ? '<table><thead><tr>' + v.head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        v.rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>' : '<p class="ap-hint">' + esc(v.empty) + '</p>';
      return said + (v.reply ? '<p class="ap-reply">' + esc(v.reply) + '</p>' : '') + '<h3 style="margin:6px 0">' + esc(v.title) + '</h3>' + t;
    }
    if (v.type === 'confirm') {
      var np = v.rows.filter(function (r) { return r.field === 'price'; }).length, ns = v.rows.length - np, units = 0;
      v.rows.forEach(function (r) { if (r.field === 'stock') units += r.to - r.from; });
      var tot = [np ? np + (np === 1 ? ' price' : ' prices') : '', ns ? ns + ' stock ' + (ns === 1 ? 'count' : 'counts') + ' (' + (units >= 0 ? '+' : '') + num(units) + ' units in all)' : ''].filter(Boolean).join(' and ');
      return said + (v.reply ? '<p class="ap-reply">' + esc(v.reply) + '</p>' : '') +
        '<div class="ap-tot"><b>' + v.rows.length + (v.rows.length === 1 ? ' change' : ' changes') + '</b>: ' + tot + (v.rows.length > 25 ? '. Scroll the list to see all ' + v.rows.length + '.' : '') + '</div>' +
        '<div class="ap-list">' + v.rows.map(function (r) { return '<div class="ap-row">' + rowText(r) + '</div>'; }).join('') + '</div>' +
        (v.notes || []).map(function (n) { return '<div class="ap-note">' + esc(n) + '</div>'; }).join('') +
        (v.allowed ? '<div class="ap-btns"><button class="ap-yes" data-ap="yes">Yes, change it</button><button class="ap-no" data-ap="cancel">Cancel</button></div>'
          : '<p class="ap-reply warn">Only an Owner or a Manager can make these changes, so I can\u2019t apply them for you.</p><div class="ap-btns"><button class="ap-no" data-ap="cancel">OK</button></div>');
    }
    if (v.type === 'done') {
      return '<p class="ap-ok">Done: ' + v.n + (v.n === 1 ? ' item' : ' items') + ' changed</p><p class="ap-hint">The change is saved and will reach your registers like a normal edit. Each one is noted in the stock log as \u201cvia Ask Store POS\u201d.</p>' +
        '<div class="ap-btns">' + (P.undo ? '<button class="ap-undo" data-ap="undo">Undo</button>' : '') + '<button class="ap-no" data-ap="again">Ask something else</button></div>' +
        (P.undo ? '<p class="ap-hint" style="margin-top:10px">Undo works for 10 minutes, or until you close this window.</p>' : '');
    }
    return '';
  }
  function draw() {
    var el = document.getElementById('askpos'); if (!el) return;
    var b = el.querySelector('.ap-body'); if (b) b.innerHTML = bodyHtml();
    var s = el.querySelector('.ap-send'); if (s) s.disabled = P.busy;
  }
  function open() {
    if (!isWeb() || !S.user || document.getElementById('askpos')) return;
    ensureCss();
    var d = document.createElement('div'); d.id = 'askpos'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Ask Store POS');
    d.innerHTML = '<div class="ap-box"><div class="ap-head"><b>\u2728 Ask Store POS</b><button class="ap-x" data-ap="close" aria-label="Close">\u2715</button></div>' +
      '<div class="ap-body"></div><div class="ap-in"><textarea id="ap_text" rows="2" maxlength="500" placeholder="Type what you want, for example: raise all Juul pods by 50 cents"></textarea><button class="ap-send" data-ap="send">Send</button></div></div>';
    document.body.appendChild(d); P.open = true; P.view = { type: 'intro' };
    d.addEventListener('focusin', function (e) { e.stopPropagation(); });   // the on-screen keyboard of the register must not pop up here: the phone's own keyboard (with its mic) is used
    d.addEventListener('click', function (e) {
      var t = e.target.closest('[data-ap]'); if (!t) { if (e.target === d) close(); return; }
      var a = t.dataset.ap, ta = document.getElementById('ap_text');
      if (a === 'close') close();
      else if (a === 'send') send(ta.value);
      else if (a === 'ex') { ta.value = EXAMPLES[+t.dataset.i]; ta.focus(); }
      else if (a === 'yes') doApply();
      else if (a === 'cancel') { setView({ type: 'msg', cls: '', reply: 'Cancelled. Nothing was changed.' }); }
      else if (a === 'undo') doUndo();
      else if (a === 'again') { ta.value = ''; setView({ type: 'intro' }); ta.focus(); }
      else if (a === 'opt') pickOption(t.dataset.id);
    });
    d.querySelector('#ap_text').addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(e.target.value); } if (e.key === 'Escape') close(); });
    draw(); setTimeout(function () { try { var ta = document.getElementById('ap_text'); if (ta) ta.focus(); } catch (e) { } }, 30);
  }
  function close() {
    var el = document.getElementById('askpos'); if (el) el.remove();
    P.open = false; P.undo = null; clearTimeout(P.undoTimer); P.view = { type: 'intro' }; P.busy = false;   // closing drops the Undo
  }

  /* ---------- the button in the bottom bar (index.html's footer() calls askposBtn()) ---------- */
  window.askposBtn = function () {
    return isWeb() && S.user && canAsk() ? '<button class="lock" id="apBtn" data-askpos-open="1" title="Ask Store POS">\u2728 Ask Store POS</button>' : '';
  };
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-askpos-open]'); if (b) { e.preventDefault(); open(); } });
  window.AskPOS = { open: open, close: close, candidates: candidates, buildChanges: buildChanges, _state: P };
  if (isWeb() && typeof render === 'function' && S && S.user) { try { render(); } catch (e) { /* the page draws it on the next change */ } }
  else if (isWeb() && typeof render === 'function') { setTimeout(function () { try { render(); } catch (e) { } }, 500); }
})();
