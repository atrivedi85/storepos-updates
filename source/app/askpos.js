/* Ask Store POS (Dec 21 2026; on the register since Dec 22 2026) - the "✨ Ask" box: the web back office (trivedipos.com/pos), the Windows
   register and the Android / iPad app (there: owner and managers only). Plus "Read photo or PDF with AI" in Receive Invoice (bottom of this file).
   The owner types (or dictates with the phone keyboard's mic) a sentence; the AI on the Mac turns it into a small list of actions;
   THIS file shows them, asks "Yes, change it?", and only then saves through the normal item save path.
   How it reaches the Mac: the web back office calls /api/tai/pos-intent with its sign-in; a register calls posAPI.askAI, and the store PC sends
   it with the device token of its Trivedi account link (main.js askAI). No password or key is ever in this page.
   - The AI never gets the store key. It only sees the sentence, the store name, category names and up to 300 matching items
     (id, name, price, stock, category). Never sales, customers or employees. Questions about sales are answered here in the browser.
   - Nothing changes without a tap on "Yes, change it". Undo puts the old values back the same way.
   - The web back office loads this at start. A register loads it only when the button is tapped (index.html loadAsk), so nothing about it can
     slow or stop the register from starting or selling. A failed or missing AI only ever shows a message in this box.
   It uses the back office's own globals (S, DB, can, findSku, reindex, saveKV, rangeOf, posAPI.report ...). */
(function () {
  'use strict';
  if (window.AskPOS) return;
  var isWeb = function () { return typeof WEB !== 'undefined' && !!WEB; };
  var MAX_CANDIDATES = 300, UNDO_MS = 10 * 60 * 1000;
  // The only questions there are. The server has the same list (cloud/src/pos-intent.js LOOKUPS); anything else is refused here too.
  var LOOKUPS = ['best_sellers', 'worst_sellers', 'low_stock', 'reorder', 'sales', 'by_category', 'by_payment', 'by_hour', 'by_cashier', 'item', 'last_sale', 'refunds', 'voids', 'no_sales', 'tax'];
  var EXAMPLES = [
    'Change the price of Marlboro Red carton to $89.99',
    'Raise all Juul pods by 50 cents',
    'We got 20 cases of Red Bull',
    'What sold most this week?',
    'What\u2019s low on stock?',
    'Sales this week compared with last week',
    'What should I reorder?',
    'Sales by cashier today'
  ];
  var RANGE_NAME = { today: 'today', yesterday: 'yesterday', week: 'this week', lastweek: 'last week', month: 'this month', lastmonth: 'last month', year: 'this year', all: 'all time', day: '', custom: '' };
  var P = { open: false, busy: false, view: { type: 'intro' }, undo: null, undoTimer: null, text: '', session: 0, abort: null, toPages: null };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function r2(x) { return Math.round((+x + (x < 0 ? -Number.EPSILON : Number.EPSILON)) * 100) / 100; }
  function $$(x) { return '$' + r2(x).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function num(x) { return String(r2(x)); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------- who may do what ---------- */
  // Owner and Manager (account roles, or the Admin / Manager PIN users). On a register only they get the box at all.
  function isBoss() {
    var u = S.user; if (!u) return false;
    if (u.acctRole) return u.acctRole === 'owner' || u.acctRole === 'manager';
    return u.role === 'admin' || u.role === 'manager';
  }
  // May change things. In the web back office everyone else may only ask questions. On a register the PIN's own permissions count too (mayField).
  function canChange() { return isBoss(); }
  function mayField(field) { return canChange() && (isWeb() || can(field === 'price' ? 'items_edit' : 'stock')); }
  function mayAll(rows) { return canChange() && rows.every(function (r) { return mayField(r.field); }); }
  // Money totals (owner's choice, Dec 21 2026): a Cashier sees counts but not money, the same as the phone screens.
  // On a register it is the same permission as the Reports screen.
  function canMoney() {
    var u = S.user; if (!u) return false;
    if (!isWeb()) return isBoss() && can('reports_view');
    if (u.acctRole) return u.acctRole !== 'cashier';
    return canChange() || can('reports_view');
  }
  function canAsk() { return !!S.user && (isWeb() ? can('txn_view') || can('reports_view') || can('items_view') || canChange() : isBoss()); }
  // -> '' when this person may see that answer, or the words why not.
  function refused(ask) {
    var stockOnly = ask === 'low_stock' || ask === 'reorder';
    if (!isWeb()) {
      var need = stockOnly ? 'items_view' : ask === 'last_sale' ? (can('txn_view') ? 'txn_view' : 'reports_view') : ask === 'item' ? (can('items_view') ? 'items_view' : 'reports_view') : 'reports_view';
      return isBoss() && can(need) ? '' : 'Your sign-in may not see that in Store POS.';
    }
    if (stockOnly || ask === 'best_sellers' || ask === 'worst_sellers' || ask === 'item' || ask === 'last_sale') return '';
    return canMoney() ? '' : 'Sales money totals are for an Owner, a Manager or a Reports login.';
  }

  /* ---------- 2. which items the AI gets to see ---------- */
  var STOP = new Set(('change the price prices of to a an all by cents cent dollar dollars bucks raise lower drop cut set increase decrease reduce add we got get have ' +
    'cases case boxes box packs units unit on for and what whats is are was sold most this week today yesterday month low stock in my store show me please make up down ' +
    'percent pct from new now each every item items about how many much best selling sellers seller sell sales sale running out of ' +
    'compare compared with than before worst last year when did do does our by day date range between cashier hour payment category tax refund refunds void voids reorder order should drawer').split(/\s+/));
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
  var BY_HAND = 'Typing the change by hand still works.';
  function todayStr(t) { var d = new Date(t || Date.now()); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  // How to link, in the words of the screen it is read on.
  function linkHelp(why) {
    if (why === 'tablet') return 'This device is not linked to your store PC yet, so it can\u2019t reach the AI. To use Ask: 1) On the store PC: Settings \u2192 Tablets \u2192 Trivedi account \u2192 \u201cLink to my Trivedi account\u201d. 2) On this device: Settings \u2192 Link to Store PC. Selling works as always without it.';
    if (why === 'hostpc') return 'The store PC is not linked to your Trivedi account yet. On the store PC: Settings \u2192 Tablets \u2192 Trivedi account \u2192 \u201cLink to my Trivedi account\u201d. Selling works as always without it.';
    return 'This store is not linked to your Trivedi account yet, so it can\u2019t reach the AI. On this PC: Settings \u2192 Tablets \u2192 Trivedi account \u2192 \u201cLink to my Trivedi account\u201d. Selling works as always without it.';
  }
  // One answer from the server (or from the store PC) -> { ok, json } or { fail: words }.
  function readReply(status, j) {
    j = j || {};
    var said = typeof j.error === 'string' && j.error.length < 200 ? j.error : '';
    if (status === 503) return { fail: MAC_OFF };
    if (status === 401) return { fail: isWeb() ? 'Please sign in again, then try once more.' : 'This store is not linked to your account any more. Link it again on the store PC: Settings \u2192 Tablets.' };
    if (status === 403) return { fail: isWeb() ? 'Please sign in again, then try once more.' : said || 'Store POS is not turned on for this account.' };
    if (status >= 400 || j.error) return { fail: (said ? said + ' ' : 'Something went wrong. ') + BY_HAND };
    return { ok: true, json: j };
  }
  // The register's way: posAPI.askAI (main.js / android-shim.js). kind: 'status' | 'ask' | 'invoice'.
  async function viaRegister(kind, body) {
    var r;
    try { r = await posAPI.askAI(kind, body); } catch (e) { return { fail: 'I couldn\u2019t reach the AI. Check the internet and try again. ' + BY_HAND }; }
    if (!r) return { fail: 'I couldn\u2019t reach the AI. ' + BY_HAND };
    if (r.notLinked) return { fail: linkHelp(r.why), notLinked: true };
    if (r.oldPc) return { fail: 'The store PC needs the newest Store POS before this device can use Ask. Update Store POS on the store PC.' };
    if (r.offline) return { fail: String(r.offline).slice(0, 200) + ' Selling works as always.' };
    if (kind === 'status') return { ok: true };
    return readReply(r.status, r.json);
  }
  async function viaWeb(path, body, ms) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, ms), r, j = {};
    P.abort = ctl;
    try {
      r = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'x-ld': '1', 'x-pos-today': todayStr(), 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined });
    } catch (e) { clearTimeout(to); return { fail: 'I couldn\u2019t reach the server. Check the internet and try again. ' + BY_HAND }; }
    clearTimeout(to);
    try { j = await r.json(); } catch (e) { j = {}; }
    return readReply(r.status, j);
  }
  async function callAI(text, items) {
    var body = { text: text, storeName: String((S.settings && S.settings.storeName) || ''), items: items, cats: catNames() };
    if (!isWeb()) body.today = todayStr();
    var r = isWeb() ? await viaWeb('/api/tai/pos-intent', body, 130000) : await viaRegister('ask', body);
    if (r.fail) return r;
    return { reply: String(r.json.reply || ''), actions: Array.isArray(r.json.actions) ? r.json.actions : [] };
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
          if (!(a.set != null && a.set !== '')) rows[rows.length - 1].delta = r2(st - w.stock);   // "we got 20": added to what is there when Yes is tapped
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
    for (var k = 0; k < rows.length; k++) {
      var r = rows[k], p = r.delta != null && findSku(r.sku);   // a stock difference goes on top of today's count (a sale may have happened since the card was shown)
      if (await setField(r.sku, r.field, p ? (+p.stock || 0) + r.delta : r.to, mk(r))) n++;
    }
    if (n) { saveKV('invlog'); if (typeof quietRender === 'function') quietRender(); }
    return n;
  }
  async function doApply() {
    var v = P.view; if (v.type !== 'confirm' || P.busy) return;
    if (!mayAll(v.rows)) { setView({ type: 'msg', cls: 'warn', reply: 'Only an Owner or a Manager can make changes. You can still ask questions.' }); return; }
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
    if (!mayAll(u.rows) || Date.now() - u.time > UNDO_MS) { P.undo = null; draw(); return; }
    P.busy = true;
    var back = u.rows.map(function (r) { return { sku: r.sku, name: r.name, field: r.field, to: r.from, delta: r.delta != null ? -r.delta : null }; });
    var n = await applyRows(back, function () { return 'Undo of Ask Store POS: \u201c' + u.text.slice(0, 160) + '\u201d'; });
    P.busy = false; P.undo = null; clearTimeout(P.undoTimer);
    setView({ type: 'msg', cls: 'ok', reply: 'Undone. ' + n + (n === 1 ? ' item is' : ' items are') + ' back the way they were.' });
  }

  /* ---------- questions, answered here from the store's own data (the same numbers as Reports) ---------- */
  var DAY = 86400000;
  async function getReport(a, b) {
    if (typeof posAPI !== 'undefined' && posAPI.report) return await posAPI.report(a, b);
    return report(a, b);
  }
  // Every transaction between two moments (a long stretch is asked for in halves, because one question gives at most 5,000).
  async function ordersIn(a, b, status) {
    if (typeof DESK === 'undefined' || !DESK) return S.orders.filter(function (o) { return o.time >= a && o.time <= b && (!status || status.indexOf(o.status) >= 0); });
    var r = await posAPI.ordersQuery({ a: a, b: b, q: '', status: status || null, limit: 5000 });
    if (r.count > 60000) throw new Error('that is too long a time; ask about a shorter one');
    if (r.count > r.rows.length && b - a > 1000) { var m = Math.floor((a + b) / 2); return (await ordersIn(a, m, status)).concat(await ordersIn(m + 1, b, status)); }
    return r.rows;
  }
  function addDays(t, n) { var d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); }
  function dayName(iso) { return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }); }
  function period(q) {
    var range = RANGE_NAME[q.range] !== undefined ? q.range : 'week', ab, label = RANGE_NAME[range];
    if (range === 'day' || range === 'custom') {
      var from = /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') ? q.from : todayStr(), to = /^\d{4}-\d{2}-\d{2}$/.test(q.to || '') ? q.to : from;
      ab = rangeOf('custom', from, to); label = from === to ? 'on ' + dayName(from) : 'from ' + dayName(from) + ' to ' + dayName(to);
    } else if (range === 'lastweek') { var w = rangeOf('week')[0]; ab = [addDays(w, -7), w - 1]; }
    else ab = rangeOf(range);
    return { range: range, a: ab[0], b: ab[1], label: label };
  }
  // The period before. A period that is still going on is compared with the same part of the one before (today so far with yesterday up to this time).
  function before(p) {
    var now = Math.min(Date.now(), p.b), d = new Date(p.a);
    if (p.range === 'today') return { a: addDays(p.a, -1), b: addDays(now, -1), label: 'Yesterday by now' };
    if (p.range === 'week') return { a: addDays(p.a, -7), b: addDays(now, -7), label: 'Last week by now' };
    if (p.range === 'month' || p.range === 'year') {
      var back = function (t) { var x = new Date(t), day = x.getDate(); x.setDate(1); if (p.range === 'month') x.setMonth(x.getMonth() - 1); else x.setFullYear(x.getFullYear() - 1); x.setDate(Math.min(day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x.getTime(); };
      return { a: back(p.a), b: back(now), label: p.range === 'month' ? 'Last month by now' : 'Last year by now' };
    }
    if (p.range === 'lastmonth') return { a: new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(), b: p.a - 1, label: 'The month before' };
    if (p.range === 'all') return null;
    var days = Math.max(1, Math.round((p.b - p.a) / DAY));
    return { a: addDays(p.a, -days), b: p.a - 1, label: days === 1 ? 'The day before' : 'The ' + days + ' days before' };
  }
  function tbl(title, head, rows, empty, note) { return { type: 'table', title: title, head: head, rows: rows, empty: empty || '', note: note || '' }; }
  function itemList(R) { return Object.keys(R.items || {}).map(function (k) { return R.items[k]; }); }
  function when(t) { return typeof fmtDT === 'function' ? fmtDT(t) : new Date(t).toLocaleString(); }
  function live() { return S.products.filter(function (p) { return !p.nonInventory && !p.discontinued; }); }
  // A linked tablet or browser only holds about a month of sales itself; say so when the store PC can't be asked.
  async function shortHistory(a) {
    if (a >= Date.now() - 31 * DAY || !posAPI.linkState) return '';
    try { var l = await posAPI.linkState(); if (l && l.linked && (!l.online || l.hostOn === false)) return 'The store PC is not reachable right now, so this only counts what is on this device (about the last month).'; } catch (e) { /* no note */ }
    return '';
  }

  async function answer(q) {
    if (LOOKUPS.indexOf(q.ask) < 0) return { type: 'msg', cls: '', reply: 'I don\u2019t know how to look that up yet.' };
    var no = refused(q.ask); if (no) return { type: 'msg', cls: 'warn', reply: no };
    var money = canMoney(), P0 = period(q), name = P0.label;

    if (q.ask === 'low_stock') {
      var low = live().filter(function (p) { return p.stock <= (p.low || 0); }).sort(function (x, y) { return x.stock - y.stock; });
      return tbl('Low on stock (' + low.length + ')', ['Item', 'In stock', 'Low at'], low.slice(0, 30).map(function (p) { return [p.name, num(p.stock), num(p.low || 0)]; }), 'Nothing is at or below its low level.');
    }
    if (q.ask === 'reorder') {   // at or below its low level (the Purchase Orders rule), or less on the shelf than sold in the last 14 days
      var end = Date.now(), R30 = await getReport(addDays(end, -30), end), R14 = await getReport(addDays(end, -14), end), s30 = {}, s14 = {};
      itemList(R30).forEach(function (i) { s30[i.sku] = (s30[i.sku] || 0) + i.qty; }); itemList(R14).forEach(function (i) { s14[i.sku] = (s14[i.sku] || 0) + i.qty; });
      var need = [];
      live().forEach(function (p) {
        var st = +p.stock || 0, sold = s30[p.sku] || 0, atLow = typeof needOrder === 'function' ? needOrder(p) : st <= (p.low || 0);
        if (!atLow && !((s14[p.sku] || 0) > st)) return;
        var order = Math.max(atLow && typeof suggestQty === 'function' ? suggestQty(p) : 1, Math.ceil(sold - st));
        need.push({ p: p, sold: sold, order: order });
      });
      need.sort(function (x, y) { return y.sold - x.sold || x.p.stock - y.p.stock; });
      return tbl('What to reorder (' + need.length + ')', ['Item', 'In stock', 'Sold 30 days', 'Suggested'], need.slice(0, 30).map(function (x) { return [x.p.name, num(x.p.stock), num(x.sold), num(x.order)]; }),
        'Nothing needs ordering right now.', need.length ? 'Suggested = your reorder quantity, or enough for another month at the rate it sold. Nothing is ordered.' : '');
    }
    if (q.ask === 'item' || q.ask === 'last_sale') {
      var p = findSku(String((q.ids || [])[0] || '')); if (!p) return { type: 'msg', cls: '', reply: 'Which item? Say its name.' };
      var stockTxt = p.nonInventory ? 'not tracked' : num(p.stock);
      if (q.ask === 'last_sale') {
        var F = typeof DESK !== 'undefined' && DESK ? await posAPI.ordersQuery({ a: 0, b: 8640000000000000, q: '', sku: p.sku, status: null, limit: 50 }) : null;
        var rows0 = F ? F.rows : S.orders.filter(function (o) { return (o.lines || []).some(function (l) { return l.sku === p.sku; }); }).sort(function (x, y) { return y.time - x.time; });
        var sale = rows0.filter(function (o) { return o.status !== 'void' && (o.lines || []).some(function (l) { return String(l.sku) === String(p.sku) && l.qty > 0; }); })[0];
        if (!sale) return tbl('Last sale of ' + p.name, ['', ''], [], 'No sale of this item is on record.', await shortHistory(0));
        var qty = sale.lines.reduce(function (t, l) { return String(l.sku) === String(p.sku) ? t + l.qty : t; }, 0);
        return tbl('Last sale of ' + p.name, ['', ''], [['When', when(sale.time)], ['Transaction', '#' + sale.num], ['Quantity', num(qty)], ['In stock now', stockTxt]], '', await shortHistory(0));
      }
      var one = [['In stock now', stockTxt], ['Price', $$(p.price)]];
      if (isWeb() || can('reports_view')) {
        var Ri = await getReport(P0.a, P0.b), sold = 0, amt = 0;
        itemList(Ri).forEach(function (i) { if (String(i.sku) === String(p.sku)) { sold += i.qty; amt += i.sales; } });
        one.push(['Sold ' + name, num(sold)]); if (money) one.push(['Sales ' + name, $$(amt)]);
      }
      return tbl(p.name, ['', ''], one, '', await shortHistory(P0.a));
    }

    var note = await shortHistory(P0.a);
    if (q.ask === 'refunds' || q.ask === 'voids') {
      var want = q.ask === 'refunds' ? 'refund' : 'void', title = (q.ask === 'refunds' ? 'Refunds ' : 'Voids ') + name;
      var os = (await ordersIn(P0.a, P0.b, [want])).sort(function (x, y) { return y.time - x.time; }), tot = os.reduce(function (t, o) { return t + Math.abs(o.total || 0); }, 0);
      return tbl(title + ' (' + os.length + ', ' + $$(tot) + ')', ['When', '#', 'By', 'Amount'], os.slice(0, 50).map(function (o) { return [when(o.time), '#' + o.num, (want === 'void' ? o.voidBy : o.user) || '', $$(Math.abs(o.total || 0))]; }),
        'No ' + (q.ask === 'refunds' ? 'refunds ' : 'voids ') + name + '.', note || (os.length > 50 ? 'Showing the newest 50. Transactions has them all.' : ''));
    }
    if (q.ask === 'no_sales') {
      var ns = (S.nosales || []).filter(function (x) { return x.time >= P0.a && x.time <= P0.b; }).sort(function (x, y) { return y.time - x.time; });
      return tbl('Drawer opened with no sale ' + name + ' (' + ns.length + ')', ['When', 'By', 'OK by'], ns.slice(0, 50).map(function (x) { return [when(x.time), x.by || '', x.approvedBy || '']; }), 'No no-sale drawer opens ' + name + '.');
    }
    if (q.ask === 'by_hour' || q.ask === 'by_cashier') {
      var sales = await ordersIn(P0.a, P0.b, ['paid', 'refunded', 'refund']), by = {};
      sales.forEach(function (o) {
        var k = q.ask === 'by_hour' ? new Date(o.time).getHours() : (o.user || '(no name)');
        var x = by[k] || (by[k] = { n: 0, ref: 0, total: 0 });
        if (o.status === 'refund') x.ref++; else x.n++;
        x.total += o.total || 0;
      });
      if (q.ask === 'by_hour') {
        var hr = function (h) { return (h % 12 || 12) + (h < 12 ? ' am' : ' pm'); };
        return tbl('Sales by hour ' + name, ['Hour', 'Sales', 'Total taken'], Object.keys(by).map(Number).sort(function (x, y) { return x - y; }).map(function (h) { return [hr(h), num(by[h].n), $$(by[h].total)]; }), 'No sales ' + name + '.', note);
      }
      return tbl('Sales by cashier ' + name, ['Cashier', 'Sales', 'Refunds', 'Total taken'], Object.keys(by).sort(function (x, y) { return by[y].total - by[x].total; }).map(function (k) { return [k, num(by[k].n), num(by[k].ref), $$(by[k].total)]; }), 'No sales ' + name + '.', note);
    }

    var R = await getReport(P0.a, P0.b);
    if (q.ask === 'best_sellers' || q.ask === 'worst_sellers') {
      var best = q.ask === 'best_sellers', items;
      if (best) items = itemList(R).sort(function (x, y) { return y.qty - x.qty; }).slice(0, 10);
      else {   // every item on sale, also the ones that did not sell at all
        var got = {}; itemList(R).forEach(function (i) { var g = got[i.sku] || (got[i.sku] = { qty: 0, sales: 0 }); g.qty += i.qty; g.sales += i.sales; });
        items = live().filter(function (p) { return p.show !== false; }).map(function (p) { var g = got[p.sku] || { qty: 0, sales: 0 }; return { name: p.name, qty: g.qty, sales: g.sales, stock: +p.stock || 0 }; })
          .sort(function (x, y) { return x.qty - y.qty || y.stock - x.stock; }).slice(0, 15);
      }
      var head = ['Item', 'Sold'].concat(money ? ['Sales'] : []).concat(best ? [] : ['In stock']);
      return tbl((best ? 'Best sellers ' : 'Slowest sellers ') + name, head, items.map(function (it) { return [it.name, num(it.qty)].concat(money ? [$$(it.sales)] : []).concat(best ? [] : [num(it.stock)]); }), 'No sales ' + name + '.', note);
    }
    if (q.ask === 'by_category') {
      var cats = Object.keys(R.cats || {}).sort(function (x, y) { return R.cats[y].sales - R.cats[x].sales; });
      return tbl('Sales by category ' + name, ['Category', 'Qty', 'Sales'], cats.map(function (k) { return [k, num(R.cats[k].qty), $$(R.cats[k].sales)]; }), 'No sales ' + name + '.', note);
    }
    if (q.ask === 'by_payment') {
      var tend = Object.keys(R.tend || {}).sort(function (x, y) { return R.tend[y] - R.tend[x]; });
      return tbl('Payments by type ' + name, ['Paid with', 'Amount'], tend.map(function (k) { return [k, $$(R.tend[k])]; }), 'No payments ' + name + '.', note);
    }
    if (q.ask === 'tax') {
      var rows = Object.keys(R.taxes || {}).map(function (k) { return [k, $$(R.taxes[k])]; });
      rows.push(['Tax collected', $$(R.tax || 0)]);
      return tbl('Tax collected ' + name, ['Tax', 'Amount'], rows, '', note);
    }
    // sales
    var lines = [['Sales', String(R.n || 0)], ['Net sales', $$(R.net || 0)], ['Tax', $$(R.tax || 0)], ['Total taken', $$(R.total || 0)]];
    var B = q.compare ? before(P0) : null;
    if (B) {
      var Q = await getReport(B.a, B.b);
      var diff = function (now, was, isMoney) { var d = r2(now - was), t = (d > 0 ? '+' : d < 0 ? '\u2212' : '') + (isMoney ? $$(Math.abs(d)) : num(Math.abs(d))); return was ? t + ' (' + (d >= 0 ? '+' : '\u2212') + Math.round(Math.abs(d) / Math.abs(was) * 100) + '%)' : t; };
      return tbl('Sales ' + name, ['', 'This', B.label, 'Change'], [['Sales', String(R.n || 0), String(Q.n || 0), diff(R.n || 0, Q.n || 0)]].concat([['Net sales', 'net'], ['Tax', 'tax'], ['Total taken', 'total'], ['Refunds', 'refunds']].map(function (f) {
        return [f[0], $$(R[f[1]] || 0), $$(Q[f[1]] || 0), diff(R[f[1]] || 0, Q[f[1]] || 0, true)];
      })), '', note || await shortHistory(B.a));
    }
    Object.keys(R.tend || {}).forEach(function (k) { lines.push([k, $$(R.tend[k])]); });
    if (R.refN) lines.splice(1, 0, ['Refunds', R.refN + ' (' + $$(R.refunds || 0) + ')']);
    return tbl('Sales ' + name, ['', ''], lines, '', note);
  }

  /* ---------- the flow: sentence -> AI -> card ---------- */
  async function send(text) {
    text = String(text || '').trim(); if (!text || P.busy) return;
    if (!canAsk()) { setView({ type: 'msg', cls: 'warn', reply: 'You are not allowed to use this.' }); return; }
    var my = P.session; P.busy = true; P.text = text; setView({ type: 'thinking', text: text });
    try {
      var items = candidates(text), res = await callAI(text, items);
      if (my !== P.session) return;   // the box was closed (someone is selling): the answer is dropped
      if (res.fail) { setView({ type: 'msg', cls: 'warn', text: text, reply: res.fail }); return; }
      await handle(text, res, new Set(items.map(function (i) { return i.id; })), items);
    } catch (e) {
      if (my === P.session) setView({ type: 'msg', cls: 'warn', text: text, reply: 'Something went wrong on my side (' + (e && e.message || e) + '). Nothing was changed.' });
    } finally { if (my === P.session) { P.busy = false; draw(); } }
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
      var mine = P.session;
      q = Object.assign({}, q, { ids: (Array.isArray(q.ids) ? q.ids : []).map(String).filter(function (id) { return sentIds.has(id); }) });   // only items we sent
      try { var v = await answer(q); if (v.type !== 'msg') { v.reply = res.reply; v.text = text; } if (mine === P.session) setView(v); }
      catch (e) { if (mine === P.session) setView({ type: 'msg', cls: 'warn', reply: 'I couldn\u2019t read the sales right now (' + (e && e.message || e) + '). Try again in a moment.' }); }
      return;
    }
    var ch = buildChanges(acts, sentIds);
    if (ch.rows.length) { setView({ type: 'confirm', text: text, reply: res.reply, rows: ch.rows, notes: ch.notes, allowed: mayAll(ch.rows) }); return; }
    setView({ type: 'msg', cls: '', text: text, reply: res.reply || 'I didn\u2019t find anything to change.', notes: ch.notes });
  }
  async function pickOption(id) {   // a tapped "which one?" answer: ask again about just that item
    var p = findSku(id); if (!p || P.busy) return;
    var orig = P.text, my = P.session;
    P.busy = true; setView({ type: 'thinking', text: orig });
    try {
      var items = [pubItem(p)], res = await callAI(orig + ' (I mean this item: ' + p.name + ')', items);
      if (my !== P.session) return;
      if (res.fail) { setView({ type: 'msg', cls: 'warn', reply: res.fail }); return; }
      await handle(orig, res, new Set([String(p.sku)]), items);
    } catch (e) { if (my === P.session) setView({ type: 'msg', cls: 'warn', reply: 'Something went wrong. Nothing was changed.' }); }
    finally { if (my === P.session) { P.busy = false; draw(); } }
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
    '#apBtn{background:#2b3a8f!important}' +
    // on a register the box sits above the app's own windows but under its on-screen keyboard
    '#askpos.ap-reg{z-index:70}body.osk-on #askpos{bottom:var(--oskh,330px);align-items:flex-start}body.osk-on #askpos .ap-box{max-height:100%}' +
    '#askpos .ap-tblwrap{overflow-x:auto}' +
    '#askpos .ap-pick{display:flex;flex-direction:column;gap:12px}#askpos .ap-file{display:flex;align-items:center;justify-content:center;min-height:66px;border-radius:14px;background:#2563eb;color:#fff;font-weight:800;font-size:19px;cursor:pointer}' +
    '#askpos .ap-file.alt{background:#243554}' +
    '#askpos input.ap-f,#askpos select.ap-f{background:#091221;color:#fff;border:1px solid #33496f;border-radius:10px;min-height:46px;padding:0 10px;font-size:16px;font-family:inherit;width:100%;box-sizing:border-box}' +
    '#askpos .ap-hd{display:grid;grid-template-columns:2fr 1fr 1fr;gap:8px;margin-bottom:10px}#askpos .ap-hd label,#askpos .ap-nums label{display:block;font-size:13px;color:#93a4bf}' +
    '#askpos .ap-line{border:1px solid #243554;border-left:6px solid #16a34a;border-radius:12px;padding:10px 12px;margin:8px 0}' +
    '#askpos .ap-line.check{border-left-color:#f59e0b}#askpos .ap-line.none{border-left-color:#ef4444}#askpos .ap-line.out{opacity:.55;border-left-color:#475569}' +
    '#askpos .ap-ln{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}#askpos .ap-ln small{color:#93a4bf}' +
    '#askpos .ap-how{border-radius:8px;padding:2px 8px;font-size:13px;font-weight:700;background:#14532d;color:#bbf7d0;white-space:nowrap}' +
    '#askpos .check .ap-how{background:#78350f;color:#fde68a}#askpos .none .ap-how{background:#7f1d1d;color:#fecaca}#askpos .out .ap-how{background:#334155;color:#e2e8f0}' +
    '#askpos .ap-match{display:grid;grid-template-columns:1fr auto;gap:8px;margin:8px 0}#askpos .ap-small{background:#243554;color:#e6edf7;border:0;border-radius:10px;min-height:46px;padding:0 14px;font-size:15px}' +
    '#askpos .ap-nums{display:grid;grid-template-columns:1fr 1fr 1fr 1.3fr;gap:8px;align-items:end}#askpos .ap-nums .ap-u{font-size:15px;color:#cbd5e1;padding-bottom:12px}' +
    '#askpos .ap-found button{display:block;width:100%;text-align:left;margin:4px 0}' +
    '#askpos .ap-foot{position:sticky;bottom:-16px;background:#0f1a2e;padding:10px 0 4px;margin-top:10px}#askpos .ap-yes:disabled{opacity:.45}' +
    '@media(max-width:600px){#askpos .ap-hd{grid-template-columns:1fr 1fr}#askpos .ap-hd label:first-child{grid-column:1/-1}#askpos .ap-nums{grid-template-columns:1fr 1fr 1fr}#askpos .ap-nums .ap-u{grid-column:1/-1;padding:0}#askpos table{font-size:14px}#askpos td,#askpos th{padding:6px 4px}#askpos td{white-space:normal!important}}';
  function ensureCss() { if (document.getElementById('askposCss')) return; var s = document.createElement('style'); s.id = 'askposCss'; s.textContent = CSS; document.head.appendChild(s); }

  function setView(v) { P.view = v; draw(); }
  function bodyHtml() {
    var v = P.view, said = v.text ? '<div class="ap-said">\u201c' + esc(v.text) + '\u201d</div>' : '';
    if (v.type === 'intro') {
      return '<p class="ap-hint">Type what you want in plain words (on a phone, tap the mic on your keyboard). I will show you what I understood, and nothing changes until you tap Yes.' +
        (canChange() ? '' : ' You can ask questions here. Only an Owner or a Manager can change things.') + (isWeb() ? '' : ' You can close this at any time and keep selling.') + '</p><div class="ap-ex">' +
        EXAMPLES.map(function (e, i) { return '<button class="ap-chip" data-ap="ex" data-i="' + i + '">' + esc(e) + '</button>'; }).join('') + '</div>';
    }
    if (v.type === 'thinking') return said + '<p class="ap-dots">Thinking\u2026</p>' + (isWeb() ? '' : '<p class="ap-hint">You can close this and keep selling.</p>');
    if (v.type.indexOf('inv-') === 0) return invoiceHtml(v);
    if (v.type === 'msg') return said + '<p class="ap-reply ' + (v.cls || '') + '">' + esc(v.reply) + '</p>' + (v.notes || []).map(function (n) { return '<div class="ap-note">' + esc(n) + '</div>'; }).join('');
    if (v.type === 'clarify') {
      return said + '<p class="ap-reply">' + esc(v.question) + '</p>' + v.options.map(function (o) {
        return '<button class="ap-opt" data-ap="opt" data-id="' + esc(o.id) + '"><b>' + esc(o.name) + '</b><span>' + $$(o.price) + '</span></button>';
      }).join('');
    }
    if (v.type === 'table') {
      var t = v.rows.length ? '<div class="ap-tblwrap"><table><thead><tr>' + v.head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        v.rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' : '<p class="ap-hint">' + esc(v.empty) + '</p>';
      return said + (v.reply ? '<p class="ap-reply">' + esc(v.reply) + '</p>' : '') + '<h3 style="margin:6px 0">' + esc(v.title) + '</h3>' + t + (v.note ? '<p class="ap-note">' + esc(v.note) + '</p>' : '') +
        '<div class="ap-btns"><button class="ap-no" data-ap="again">Ask something else</button></div>';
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
          : '<p class="ap-reply warn">' + (canChange() ? 'Your sign-in may not make these changes (prices need \u201cAdd and edit items\u201d, stock needs \u201cAdd / adjust inventory\u201d), so I can\u2019t apply them.' : 'Only an Owner or a Manager can make these changes, so I can\u2019t apply them for you.') + '</p><div class="ap-btns"><button class="ap-no" data-ap="cancel">OK</button></div>');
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
  // mode 'ask' (the sentence box) or 'invoice' (reading a vendor invoice: no sentence box)
  function shell(mode) {
    if (document.getElementById('askpos')) return null;
    ensureCss(); P.session++; P.busy = false; P.mode = mode;
    var title = mode === 'invoice' ? '\u2728 Read a vendor invoice' : '\u2728 Ask Store POS';
    var d = document.createElement('div'); d.id = 'askpos'; d.className = isWeb() ? '' : 'ap-reg'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', title.slice(2));
    d.innerHTML = '<div class="ap-box"><div class="ap-head"><b>' + title + '</b><button class="ap-x" data-ap="close" aria-label="Close">\u2715</button></div>' +
      '<div class="ap-body"></div>' + (mode === 'invoice' ? '' : '<div class="ap-in"><textarea id="ap_text" rows="2" maxlength="500" placeholder="Type what you want, for example: raise all Juul pods by 50 cents"></textarea><button class="ap-send" data-ap="send">Send</button></div>') + '</div>';
    document.body.appendChild(d); P.open = true; P.view = { type: 'intro' };
    // web back office: the app's own on-screen keyboard must not pop up, the phone's keyboard (with its mic) is used. A register keeps its own keyboard.
    if (isWeb()) d.addEventListener('focusin', function (e) { e.stopPropagation(); });
    d.addEventListener('click', function (e) {
      var t = e.target.closest('[data-ap]'); if (!t) { if (e.target === d && mode === 'ask') close(); return; }
      var a = t.dataset.ap, ta = document.getElementById('ap_text');
      if (a === 'close') close();
      else if (a === 'send') send(ta.value);
      else if (a === 'ex') { ta.value = EXAMPLES[+t.dataset.i]; ta.focus(); }
      else if (a === 'yes') doApply();
      else if (a === 'cancel') { setView({ type: 'msg', cls: '', reply: 'Cancelled. Nothing was changed.' }); }
      else if (a === 'undo') doUndo();
      else if (a === 'again') { ta.value = ''; setView({ type: 'intro' }); ta.focus(); }
      else if (a === 'opt') pickOption(t.dataset.id);
      else if (a.indexOf('inv') === 0) invoiceClick(a, t);
    });
    d.addEventListener('change', invoiceChange);
    d.addEventListener('input', invoiceInput);
    if (mode === 'ask') d.querySelector('#ap_text').addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(e.target.value); } if (e.key === 'Escape') close(); });
    return d;
  }
  function open() {
    if (!S.user || !canAsk() || !shell('ask')) return;
    draw(); setTimeout(function () { try { var ta = document.getElementById('ap_text'); if (ta && (isWeb() || !S.settings || S.settings.osk !== 'on')) ta.focus(); } catch (e) { } }, 30);
    if (!isWeb()) {   // not linked: say how, before anyone types
      var my = P.session;
      viaRegister('status').then(function (r) { if (my === P.session && r.fail && P.view.type === 'intro') setView({ type: 'msg', cls: 'warn', reply: r.fail }); }, function () { });
    }
  }
  function close() {
    var el = document.getElementById('askpos'); if (el) el.remove();
    if (P.abort) { try { P.abort.abort(); } catch (e) { } P.abort = null; }
    P.session++; P.open = false; P.undo = null; clearTimeout(P.undoTimer); P.view = { type: 'intro' }; P.busy = false;   // closing drops the Undo
    if (typeof oskHide === 'function' && !isWeb()) oskHide();
  }

  /* ================= a photo (or PDF) of a vendor invoice -> the normal Receive Invoice draft =================
     The picture goes to the AI on the owner's Mac, which copies what is printed. THIS device matches the lines to its own items and shows
     every line for a person to check. It only fills the draft: stock and cost change with the normal "Receive" button, as always. */
  var MAX_PAGES = 5, MAX_SIDE = 2000, MAX_B64 = 2400000;
  var CONSENT = 'The picture of the invoice is sent through trivedipos.com to the owner\u2019s own AI computer, which reads it. It is not kept there or on the website. Is that OK for this store?';

  async function openInvoice() {
    var inv = rvCur();
    if (!S.user || !isBoss() || !can('stock')) { toast('Only an Owner or a Manager who may add inventory can use this', 1); return; }
    if (!inv || inv.status !== 'draft') { toast('Tap + New Invoice first', 1); return; }
    if (!shell('invoice')) return;
    P.invId = inv.id; setView({ type: S.settings.aiInvoiceOk ? 'inv-pick' : 'inv-consent' });
    if (!isWeb()) { var my = P.session, r = await viaRegister('status'); if (my === P.session && r.fail) setView({ type: 'inv-msg', reply: r.fail }); }
  }

  function canvasJpeg(source, w, h) {
    for (var side = MAX_SIDE, q = 0.85; ; side = Math.round(side * 0.8), q = 0.75) {
      var sc = Math.min(1, side / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
      var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(source, 0, 0, c.width, c.height);
      var b64 = c.toDataURL('image/jpeg', q).split(',')[1] || '';
      if (b64.length <= MAX_B64 || side < 900) return b64;
    }
  }
  // A picture or a PDF -> up to five JPEG pages (base64), made small on this device.
  async function toPages(file) {
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      var L = await loadPdfJs(), doc = await L.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise, out = [];
      for (var n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
        var pg = await doc.getPage(n), v0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.min(3, MAX_SIDE / Math.max(v0.width, v0.height)) });
        var c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); await pg.render({ canvasContext: g, viewport: vp }).promise;
        out.push(canvasJpeg(c, c.width, c.height));
      }
      out.more = doc.numPages > MAX_PAGES;
      return out;
    }
    if (/\.hei[cf]$/i.test(file.name)) throw new Error('HEIC pictures can\u2019t be read. Set the camera to \u201cMost Compatible\u201d (JPG), or take a screenshot of the picture');
    var bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return [canvasJpeg(bmp, bmp.width, bmp.height)];
  }

  async function readFile(file) {
    if (!file || P.busy) return;
    if (!S.settings.aiInvoiceOk) { setView({ type: 'inv-consent' }); return; }
    var my = P.session; P.busy = true; setView({ type: 'inv-busy', msg: 'Getting the picture ready\u2026' });
    try {
      var pages = await (P.toPages || toPages)(file), all = { vendor: '', number: '', date: '', lines: [], subtotal: null, total: null }, more = !!pages.more;
      for (var i = 0; i < pages.length; i++) {
        if (my !== P.session) return;
        setView({ type: 'inv-busy', msg: 'Reading ' + (pages.length > 1 ? 'page ' + (i + 1) + ' of ' + pages.length : 'the invoice') + '\u2026 this can take a minute or two.' });
        var r = isWeb() ? await viaWeb('/api/tai/pos-invoice', { image: pages[i] }, 400000) : await viaRegister('invoice', { image: pages[i] });
        if (my !== P.session) return;
        if (r.fail) { setView({ type: 'inv-msg', reply: r.fail === MAC_OFF ? 'The AI on the Mac is turned off right now. Scan the items or type the invoice in as usual.' : r.fail }); return; }
        var j = r.json || {};
        ['vendor', 'number', 'date'].forEach(function (k) { if (!all[k] && j[k]) all[k] = String(j[k]); });
        ['subtotal', 'total'].forEach(function (k) { if (typeof j[k] === 'number') all[k] = j[k]; });   // the totals are on the last page
        all.lines = all.lines.concat(Array.isArray(j.lines) ? j.lines : []); more = more || !!j.more;
      }
      if (!all.lines.length) { setView({ type: 'inv-msg', reply: 'I could not find item lines in that picture. Try a straighter, closer picture in good light, or scan the items.' }); return; }
      await keepFile(file);
      if (my !== P.session) return;
      setView(card(all, file.name, more));
    } catch (e) {
      if (my === P.session) setView({ type: 'inv-msg', reply: 'I couldn\u2019t read that file (' + (e && e.message || e) + '). Nothing was changed.' });
    } finally { if (my === P.session) { P.busy = false; draw(); } }
  }
  async function keepFile(file) {   // attach the invoice to the draft, as "Upload invoice" does
    var inv = rvCur(); if (!inv || inv.status !== 'draft' || inv.file) return;
    inv.file = { name: file.name };
    try {
      if (typeof DESK !== 'undefined' && DESK && posAPI.saveInvoiceFile) { var r = await posAPI.saveInvoiceFile({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }); if (r && r.path) inv.file.path = r.path; }
    } catch (e) { /* the name is enough */ }
    rvSave();
  }

  /* ---------- matching a line to the store's items ---------- */
  function nameKey(s) { return words(s).join(' '); }
  function likeness(a, b) {   // share of words two names have in common, 0 to 1
    var A = words(a), B = words(b); if (!A.length || !B.length) return 0;
    var left = B.slice(), same = 0;
    A.forEach(function (w) { var i = left.indexOf(w); if (i >= 0) { same++; left.splice(i, 1); } });
    return 2 * same / (A.length + B.length);
  }
  function partKey(s) { return String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^0+/, ''); }
  // -> { sku, how: 'barcode'|'part'|'name'|'similar'|'', sure: true|false, options: [sku] }
  function matchLine(line, vendor) {
    var code = String(line.code || '').trim(), prods = S.products || [];
    var scored = prods.map(function (p) { return [Math.max(likeness(line.name, p.name), p.label ? likeness(line.name, p.label) : 0), p]; })
      .filter(function (x) { return x[0] >= 0.3; }).sort(function (x, y) { return y[0] - x[0]; }).slice(0, 5);
    var options = scored.map(function (x) { return x[1].sku; });
    var got = function (p, how, sure) { return { sku: p.sku, how: how, sure: sure, options: [p.sku].concat(options.filter(function (s) { return s !== p.sku; })).slice(0, 6) }; };
    var p = code ? findSku(code) : null;
    // a short number can be the vendor's own item number that happens to equal one of ours: sure only for a long barcode or when the names agree too
    if (p) return got(p, 'barcode', partKey(code).length >= 6 || likeness(line.name, p.name) >= 0.5);
    var k = partKey(code);
    if (k.length >= 2) {
      var V = String(vendor || '').trim().toUpperCase();
      var has = function (q, same) { return (q.vendors || []).some(function (v) { return partKey(v.part) === k && (!same || String(v.name || '').trim().toUpperCase() === V); }); };
      var mine = V ? prods.filter(function (q) { return has(q, true); }) : [], any = mine.length ? mine : prods.filter(function (q) { return has(q, false); });
      if (any.length === 1) return got(any[0], 'part', !!mine.length || likeness(line.name, any[0].name) >= 0.5);
    }
    var nk = nameKey(line.name), same = nk ? prods.filter(function (q) { return nameKey(q.name) === nk; }) : [];
    if (same.length === 1) return got(same[0], 'name', true);
    if (scored.length && scored[0][0] >= 0.75 && (scored.length < 2 || scored[0][0] - scored[1][0] >= 0.12)) return got(scored[0][1], 'similar', false);
    return { sku: '', how: '', sure: false, options: options };
  }
  function card(all, fileName, more) {
    var inv = rvCur() || {};
    return { type: 'inv-card', fileName: fileName, more: more, vendor: inv.vendor || all.vendor, number: inv.number || all.number, date: inv.date && inv.number ? inv.date : (all.date || inv.date || ''), subtotal: all.subtotal, total: all.total,
      lines: all.lines.slice(0, 400).map(function (l) {
        var m = matchLine(l, inv.vendor || all.vendor), p = m.sku && findSku(m.sku), qty = +l.qty > 0 ? +l.qty : 1;
        var pack = +l.pack > 1 ? +l.pack : (p && +p.pack > 1 ? +p.pack : 1);
        var cost = l.cost != null ? +l.cost : (l.total != null && l.qty > 0 ? r2(l.total / l.qty) : null);
        return { name: String(l.name || ''), code: String(l.code || ''), qty: qty, pack: pack, cost: cost, total: l.total != null ? +l.total : null, qtyRead: +l.qty > 0, costRead: cost != null,
          choice: m.sku ? 'item' : '', sku: m.sku, how: m.how, sure: m.sure, options: m.options, finding: false };
      }) };
  }
  var HOW = { barcode: 'Barcode match', part: 'Vendor part # match', name: 'Same name', similar: 'Looks like \u2014 check', chosen: 'You picked it' };
  function lineState(l) {
    if (l.choice === 'skip') return { cls: 'out', text: 'Left out' };
    if (l.choice === 'new') return { cls: 'check', text: 'New item (suggested)' };
    if (l.choice !== 'item') return { cls: 'none', text: 'Not in your items' };
    return { cls: l.sure ? '' : 'check', text: HOW[l.how] + (!l.sure && l.how !== 'similar' ? ' \u2014 check' : '') };
  }
  function lineWarn(l) {
    var w = [];
    if (!l.qtyRead) w.push('Quantity could not be read (1 was put in).');
    if (!l.costRead) w.push('Cost could not be read.');
    if (l.total != null && l.cost != null && Math.abs(l.qty * l.cost - l.total) > Math.max(0.02, l.total * 0.001)) w.push('Check: ' + num(l.qty) + ' \u00d7 ' + $$(l.cost) + ' = ' + $$(l.qty * l.cost) + ', but the invoice line says ' + $$(l.total) + '.');
    return w;
  }
  function totalWarn(v) {
    var sum = v.lines.reduce(function (t, l) { return t + (l.cost != null ? l.qty * l.cost : (l.total || 0)); }, 0), want = v.subtotal != null ? v.subtotal : v.total;
    if (want == null) return 'No total could be read from the invoice. Check the amounts against the paper.';
    if (Math.abs(sum - want) <= 0.05) return '';
    return 'The lines add up to ' + $$(sum) + ', but the invoice says ' + $$(want) + '. A line may be missing or misread (tax or delivery can also explain it). Check before you receive.';
  }
  function unresolved(v) { return v.lines.filter(function (l) { return !l.choice; }).length; }
  function lineHtml(l, i) {
    var st = lineState(l), p = l.sku && findSku(l.sku);
    var opts = (l.choice === '' ? '<option value="" selected>Choose what this is\u2026</option>' : '') +
      l.options.map(function (sku) { var q = findSku(sku); return q ? '<option value="s:' + esc(sku) + '"' + (l.choice === 'item' && l.sku === q.sku ? ' selected' : '') + '>' + esc(q.name) + '</option>' : ''; }).join('') +
      '<option value="new"' + (l.choice === 'new' ? ' selected' : '') + '>Add as a new item</option><option value="skip"' + (l.choice === 'skip' ? ' selected' : '') + '>Leave this line out</option>';
    var field = function (k, label, val) { return '<label>' + label + '<input class="ap-f" inputmode="decimal" data-inv="' + k + '" data-i="' + i + '" value="' + esc(val) + '" autocomplete="off"></label>'; };
    return '<div class="ap-line ' + st.cls + '" data-line="' + i + '"><div class="ap-ln"><b>' + esc(l.name || l.code) + '</b><span class="ap-how">' + esc(st.text) + '</span></div>' +
      (l.code ? '<div class="ap-ln"><small>' + esc(l.code) + '</small></div>' : '') +
      '<div class="ap-match"><select class="ap-f" data-inv="match" data-i="' + i + '" aria-label="Which item">' + opts + '</select><button class="ap-small" data-ap="invfind" data-i="' + i + '">\ud83d\udd0d Another item</button></div>' +
      (l.finding ? '<input class="ap-f" data-inv="find" data-i="' + i + '" placeholder="Type part of the name or barcode" autocomplete="off"><div class="ap-found" data-found="' + i + '"></div>' : '') +
      '<div class="ap-nums">' + field('qty', 'Qty', num(l.qty)) + field('pack', 'Units per case', num(l.pack)) + field('cost', 'Cost each / case', l.cost == null ? '' : r2(l.cost).toFixed(2)) +
      '<div class="ap-u">' + num(l.qty * l.pack) + ' units' + (l.cost != null ? ' \u00b7 ' + $$(l.cost / (l.pack || 1)) + ' each' : '') + (p && !p.nonInventory ? ' \u00b7 ' + num(p.stock) + ' in stock' : '') + '</div></div>' +
      lineWarn(l).map(function (w) { return '<div class="ap-note">' + esc(w) + '</div>'; }).join('') + '</div>';
  }
  function invoiceHtml(v) {
    if (v.type === 'inv-consent') return '<p class="ap-reply">' + esc(CONSENT) + '</p><div class="ap-btns"><button class="ap-yes" data-ap="invok">Yes, send invoice pictures</button><button class="ap-no" data-ap="close">No</button></div><p class="ap-hint" style="margin-top:12px">You are asked this once for the store.</p>';
    if (v.type === 'inv-pick') return '<p class="ap-hint">Lay the invoice flat, in good light, with the whole page in the picture. Up to 5 pages of a PDF. Nothing is added to stock until you tap Receive.</p><div class="ap-pick">' +
      '<label class="ap-file">\ud83d\udcf7 Take a picture<input type="file" accept="image/*" capture="environment" data-inv="file" hidden></label>' +
      '<label class="ap-file alt">\ud83d\udcc4 Choose a picture or PDF<input type="file" accept="image/*,.pdf" data-inv="file" hidden></label></div>';
    if (v.type === 'inv-busy') return '<p class="ap-dots">' + esc(v.msg) + '</p><p class="ap-hint">You can close this and keep selling.</p>';
    if (v.type === 'inv-msg') return '<p class="ap-reply warn">' + esc(v.reply) + '</p><div class="ap-btns"><button class="ap-no" data-ap="close">OK</button></div>';
    var n = v.lines.filter(function (l) { return l.choice === 'item' || l.choice === 'new'; }).length, left = unresolved(v), tw = totalWarn(v), inv = rvCur();
    var twice = (S.invoices || []).some(function (x) { return inv && x.id !== inv.id && x.status !== 'draft' && v.number && String(x.number || '').trim() === String(v.number).trim() && String(x.vendor || '').trim().toUpperCase() === String(v.vendor || '').trim().toUpperCase(); });
    var head = function (k, label, val, type) { return '<label>' + label + '<input class="ap-f" data-inv="h_' + k + '" value="' + esc(val) + '" type="' + (type || 'text') + '" autocomplete="off"></label>'; };
    return '<p class="ap-hint">Check every line: a picture can be misread. This only fills the draft.</p><div class="ap-hd">' + head('vendor', 'Vendor', v.vendor) + head('number', 'Invoice #', v.number) + head('date', 'Invoice date', v.date, 'date') + '</div>' +
      (twice ? '<div class="ap-note">An invoice with this vendor and number was already received. Check before adding it again.</div>' : '') +
      (inv && inv.lines.length ? '<div class="ap-note">This draft already has ' + inv.lines.length + ' lines; these are added to them.</div>' : '') +
      (v.more ? '<div class="ap-note">The invoice is longer than what was read. Add the rest by hand.</div>' : '') +
      v.lines.map(lineHtml).join('') +
      '<div class="ap-foot">' + (tw ? '<div class="ap-note">\u26a0 ' + esc(tw) + '</div>' : '') +
      (left ? '<div class="ap-note">' + left + (left === 1 ? ' line is' : ' lines are') + ' not matched. Pick an item, add it as new, or leave it out.</div>' : '') +
      '<div class="ap-btns"><button class="ap-yes" data-ap="invadd"' + (left || !n ? ' disabled' : '') + '>Add ' + n + (n === 1 ? ' line' : ' lines') + ' to the draft</button><button class="ap-no" data-ap="close">Cancel</button></div></div>';
  }
  function redraw() {   // the card is long: keep the place in it
    var b = document.querySelector('#askpos .ap-body'), at = b ? b.scrollTop : 0; draw(); b = document.querySelector('#askpos .ap-body'); if (b) b.scrollTop = at;
  }
  function pick(i, sku) { var l = P.view.lines[i], p = findSku(sku); if (!l || !p) return; l.choice = 'item'; l.sku = p.sku; l.how = 'chosen'; l.sure = true; l.finding = false; if (l.options.indexOf(p.sku) < 0) l.options.unshift(p.sku); if (+p.pack > 1 && l.pack === 1) l.pack = +p.pack; redraw(); }
  function invoiceClick(a, t) {
    var v = P.view;
    if (a === 'invok') { if (!isBoss()) return; S.settings.aiInvoiceOk = { at: Date.now(), by: (S.user && S.user.name) || '' }; saveKV('settings'); setView({ type: 'inv-pick' }); }
    else if (a === 'invfind' && v.type === 'inv-card') { var l = v.lines[+t.dataset.i]; l.finding = !l.finding; redraw(); var inp = document.querySelector('#askpos [data-inv=find][data-i="' + t.dataset.i + '"]'); if (inp) inp.focus(); }
    else if (a === 'invpick' && v.type === 'inv-card') pick(+t.dataset.i, t.dataset.sku);
    else if (a === 'invadd') addToDraft();
  }
  function invoiceInput(e) {
    var t = e.target, v = P.view; if (!t.dataset || t.dataset.inv !== 'find' || v.type !== 'inv-card') return;
    var q = words(t.value), raw = t.value.trim().toUpperCase(), box = document.querySelector('#askpos [data-found="' + t.dataset.i + '"]'); if (!box) return;
    var found = !raw ? [] : S.products.filter(function (p) { var w = words(p.name); return String(p.sku).toUpperCase() === raw || q.length && q.every(function (x) { return w.some(function (y) { return y.indexOf(x) === 0; }); }); }).slice(0, 6);
    box.innerHTML = found.map(function (p) { return '<button class="ap-small" data-ap="invpick" data-i="' + t.dataset.i + '" data-sku="' + esc(p.sku) + '">' + esc(p.name) + ' \u00b7 ' + $$(p.price) + '</button>'; }).join('') || (raw ? '<p class="ap-hint">No item like that.</p>' : '');
  }
  function invoiceChange(e) {
    var t = e.target, k = t.dataset && t.dataset.inv; if (!k) return;
    if (k === 'file') { var f = t.files && t.files[0]; t.value = ''; if (f) readFile(f); return; }
    var v = P.view; if (v.type !== 'inv-card' || k === 'find') return;
    if (k.slice(0, 2) === 'h_') { v[k.slice(2)] = t.value.trim(); return; }
    var l = v.lines[+t.dataset.i]; if (!l) return;
    if (k === 'match') {
      if (t.value.slice(0, 2) === 's:') pick(+t.dataset.i, t.value.slice(2));
      else { l.choice = t.value; l.sku = ''; redraw(); }
      return;
    }
    var x = parseFloat(String(t.value).replace(/[$,\s]/g, ''));
    if (k === 'qty') { if (x > 0) { l.qty = x; l.qtyRead = true; } }
    else if (k === 'pack') { if (x > 0) l.pack = x; }
    else if (k === 'cost') { if (x >= 0) { l.cost = x; l.costRead = true; } else { l.cost = null; l.costRead = false; } }
    redraw();
  }
  function addToDraft() {
    var v = P.view; if (v.type !== 'inv-card' || unresolved(v) || !isBoss() || !can('stock')) return;
    var inv = rvCur();
    if (!inv || inv.id !== P.invId || inv.status !== 'draft') { setView({ type: 'inv-msg', reply: 'That draft is not open any more. Nothing was added.' }); return; }
    var n = 0, nw = 0;
    v.lines.forEach(function (l) {
      if (l.choice !== 'item' && l.choice !== 'new') return;
      var code = l.choice === 'item' ? l.sku : (l.code && !findSku(l.code) ? l.code : '');   // a new item never takes another item's code
      var line = rvNewLine(code, { qty: l.qty, pack: l.pack, caseCost: l.cost == null ? (l.choice === 'item' ? null : 0) : l.cost, name: l.name });
      if (line.newItem) nw++;
      var same = !line.newItem && inv.lines.filter(function (y) { return y.sku === line.sku && rvNum(y.pack || 1) === rvNum(line.pack || 1) && Math.abs(rvNum(y.caseCost) - rvNum(line.caseCost)) < 0.005; })[0];
      if (same) same.qty = rvNum(same.qty) + rvNum(line.qty); else inv.lines.push(line);
      n++;
    });
    if (v.vendor && !inv.vendor) inv.vendor = v.vendor;
    if (v.number && !inv.number) inv.number = v.number;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v.date)) inv.date = v.date;
    rvSave(); close(); render();
    toast('Added ' + n + (n === 1 ? ' line' : ' lines') + ' to the draft' + (nw ? ' (' + nw + ' new, shown in yellow)' : '') + '. Check them, then tap Receive.');
  }
  function rvNum(x) { var n = parseFloat(x); return isNaN(n) ? 0 : n; }

  /* ---------- the button in the bottom bar (index.html's footer() calls askposBtn()) ---------- */
  window.askposBtn = function () {   // the web back office's button; a register's is drawn by index.html before this file is loaded
    return isWeb() && S.user && canAsk() ? '<button class="lock" id="apBtn" data-askpos-open="1" title="Ask Store POS">\u2728 Ask Store POS</button>' : '';
  };
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-askpos-open]'); if (b) { e.preventDefault(); open(); } });
  window.AskPOS = { open: open, close: close, candidates: candidates, buildChanges: buildChanges, invoice: openInvoice, matchLine: matchLine, answer: answer, _state: P };
  if (isWeb() && typeof render === 'function' && S && S.user) { try { render(); } catch (e) { /* the page draws it on the next change */ } }
  else if (isWeb() && typeof render === 'function') { setTimeout(function () { try { render(); } catch (e) { } }, 500); }
})();
