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
  var LOOKUPS = ['best_sellers', 'worst_sellers', 'low_stock', 'reorder', 'sales', 'by_category', 'by_payment', 'by_hour', 'by_cashier', 'item', 'last_sale', 'refunds', 'voids', 'no_sales', 'tax', 'specials'];
  var EXAMPLES = [
    'Change the price of Marlboro Red carton to $89.99',
    'Raise all Juul pods by 50 cents',
    'We got 20 cases of Red Bull',
    'Coca-Cola 2 for $5 through Sunday',
    'What sold most this week?',
    'What\u2019s low on stock?',
    'Sales this week compared with last week',
    'What should I reorder?',
    'Sales by cashier today',
    'What specials are running?'
  ];
  var RANGE_NAME = { today: 'today', yesterday: 'yesterday', week: 'this week', lastweek: 'last week', month: 'this month', lastmonth: 'last month', year: 'this year', all: 'all time', day: '', custom: '' };
  var P = { open: false, busy: false, view: { type: 'intro' }, undo: null, undoTimer: null, text: '', session: 0, abort: null, toPages: null, log: [], logUser: '' };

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
  // Specials (mix & match and item deals): Owner or Manager AND "Manage promos & discounts", checked again at the moment of saving.
  function canDeal() { return isBoss() && can('promos'); }
  var NO_DEAL = 'Only an Owner or a Manager with \u201cManage promos & discounts\u201d can make or stop specials. Nothing was changed.';
  function canAsk() { return !!S.user && (isWeb() ? can('txn_view') || can('reports_view') || can('items_view') || canChange() : isBoss()); }
  // -> '' when this person may see that answer, or the words why not.
  function refused(ask) {
    var stockOnly = ask === 'low_stock' || ask === 'reorder';
    if (ask === 'specials') return isWeb() || canDeal() || (isBoss() && can('items_view')) ? '' : 'Your sign-in may not see that in Store POS.';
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
    'special specials deal deals promo through thru until till monday tuesday wednesday thursday friday saturday sunday weekend tomorrow only stop start end cancel remove turn buy get ' +
    'compare compared with than before worst last year when did do does our by day date range between cashier hour payment category tax refund refunds void voids reorder order should drawer').split(/\s+/));
  function stem(w) { return w.length > 3 && w.slice(-1) === 's' && w.slice(-2) !== 'ss' ? w.slice(0, -1) : w; }
  function words(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).map(stem); }
  // "Coca-Cola" and "Coke" are the same thing when looking for items
  function itemWords(s) { return words(String(s || '').replace(/coca[\s-]*cola/gi, 'coke')); }
  function hasWord(list, t) { return list.some(function (w) { return w === t || (t.length >= 3 && w.indexOf(t) === 0); }); }
  function tokens(text) {
    var seen = {}, out = [];
    itemWords(text).forEach(function (w) { if (w.length < 2 || /^\d+$/.test(w) && w.length < 4 || STOP.has(w) || STOP.has(w + 's') || seen[w]) return; seen[w] = 1; out.push(w); });
    return out;
  }
  function pubItem(p) { return { id: String(p.sku), name: String(p.name || ''), price: r2(+p.price || 0), stock: +p.stock || 0, cat: String(p.cat || '') }; }
  function candidates(text) {
    var toks = tokens(text), prods = S.products || []; P.cut = 0; P.hit = false;
    if (!toks.length) {   // a question or a sentence with no item words: a few of the lowest-stock items so the AI has something to name
      return prods.filter(function (p) { return !p.nonInventory && !p.discontinued; }).sort(function (a, b) { return (a.stock || 0) - (b.stock || 0); }).slice(0, 50).map(pubItem);
    }
    var scored = [];
    prods.forEach(function (p) {
      var nameW = itemWords(p.name).concat(itemWords(p.label)), catW = itemWords(p.cat), sku = String(p.sku).toLowerCase(), sc = 0;
      toks.forEach(function (t) {
        var hit = false;
        if (sku === t || (t.length >= 4 && /^\d+$/.test(t) && sku.replace(/^0+/, '') === t.replace(/^0+/, ''))) hit = true;
        else if (hasWord(nameW, t) || hasWord(catW, t)) hit = true;
        if (hit) sc++;
      });
      if (sc) scored.push([sc, p]);
    });
    scored.sort(function (a, b) { return b[0] - a[0] || String(a[1].name).localeCompare(String(b[1].name)); });
    P.cut = scored.length > MAX_CANDIDATES ? scored.length : 0; P.hit = scored.length > 0;   // cut: more items matched the words than one request can carry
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
    // the names of the running specials go along only when the sentence is about specials
    if (canDeal() && /\b(stop|end|cancel|remove|turn off|take off|special|specials|deal|deals|promo|promos|promotion)\b/i.test(text)) body.deals = runningDeals().slice(0, 50).map(function (d) { return { id: d.id, name: (d.name + ' (' + dealHead(d.buy, d.amount) + ': ' + d.skus.slice(0, 3).map(itemName).join(', ') + ')').slice(0, 100) }; });
    if (!isWeb()) body.today = todayStr();
    var prev = (P.log || []).slice(-4).map(function (t) { return { q: String(t.q || '').slice(0, 200), a: String(t.a || '').slice(0, 200) }; }).filter(function (t) { return t.q; });
    if (prev.length) body.prev = prev;   // the chat so far, so “no, make it $8.99” is understood (short text only)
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
    setView({ type: 'done', n: n, text: v.text, rows: v.rows.slice(0, 3).map(function (r) { return r.name + ' ' + (r.field === 'price' ? $$(r.to) : 'stock ' + num(r.to)); }), more: Math.max(0, v.rows.length - 3) });
  }
  async function doUndo() {
    var u = P.undo; if (!u || P.busy) return;
    if (u.deal) return undoDeal(u);
    if (!mayAll(u.rows) || Date.now() - u.time > UNDO_MS) { P.undo = null; draw(); return; }
    P.busy = true;
    var back = u.rows.map(function (r) { return { sku: r.sku, name: r.name, field: r.field, to: r.from, delta: r.delta != null ? -r.delta : null }; });
    var n = await applyRows(back, function () { return 'Undo of Ask Store POS: \u201c' + u.text.slice(0, 160) + '\u201d'; });
    P.busy = false; P.undo = null; clearTimeout(P.undoTimer);
    setView({ type: 'msg', cls: 'ok', reply: 'Undone. ' + n + (n === 1 ? ' item is' : ' items are') + ' back the way they were.' });
  }

  /* ---------- specials ----------
     Everything here is the register's own deal engine (index.html calc / promoActive) and its own storage: a special made from the box is an
     ordinary mix & match deal (S.mixmatch, saveKV('mixmatch')), so it is on Promos \u2192 Mix & Match like any other and reaches the other
     registers the same way. Item deals (an item's Promo tab) are only listed, stopped or turned off to make room. No deal maths here. */
  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var AGE_LINE = 'Check that specials on tobacco or vapes are allowed where your store is.';
  function isoDay(s) { if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false; var d = new Date(s + 'T12:00:00Z'); return isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s; }
  function longDay(iso) { var d = new Date(iso + 'T12:00:00'), o = { weekday: 'long', month: 'long', day: 'numeric' }; if (iso.slice(0, 4) !== todayStr().slice(0, 4)) o.year = 'numeric'; return d.toLocaleDateString('en-US', o); }
  function itemName(sku) { var p = findSku(sku); return p ? p.name : String(sku); }
  function dealHead(buy, amount) { return buy > 1 ? buy + ' for ' + $$(amount) : $$(amount) + ' each'; }
  function datesText(d) {
    var t = todayStr(), from = d.start && d.start > t ? longDay(d.start) : 'today';
    if (d.end) return d.end === t && from === 'today' ? 'Today only (' + longDay(t) + ')' : d.end === d.start ? longDay(d.end) + ' only' : 'From ' + from + ' through ' + longDay(d.end);
    return d.start && d.start > t ? 'From ' + from + ', until you stop it' : 'Until you stop it';
  }
  function daysText(days) {
    if (!days || !days.length || days.length > 6) return 'Every day of the week';
    var n = days.slice().sort().map(function (i) { return DAY_NAMES[i] + 's'; });
    return 'Only on ' + (n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0]);
  }
  // Every special that is on and not over (one that starts later counts), mix & match first, then item deals.
  function runningDeals() {
    var t = todayStr(), out = [];
    (S.mixmatch || []).forEach(function (m) {
      if (!m || m.active === false || !(m.buy > 0) || !(m.skus || []).length || (m.end && m.end < t)) return;
      out.push({ id: String(m.id), kind: 'mm', name: String(m.name || 'Deal'), buy: +m.buy, amount: +m.amount || 0, max: +m.max || 0, start: m.start || '', end: m.end || '', days: m.days || [], skus: m.skus.map(String) });
    });
    (S.products || []).forEach(function (p) {
      var pr = p.promo; if (!pr || !pr.on || !(pr.buy > 0) || pr.active === false || (pr.end && pr.end < t)) return;
      out.push({ id: 'item:' + p.sku, kind: 'item', name: String(p.name), buy: +pr.buy, amount: +pr.amount || 0, max: +pr.max || 0, start: pr.start || '', end: pr.end || '', days: pr.days || [], skus: [String(p.sku)] });
    });
    return out;
  }
  function overlaps(a, b) {   // could both be on at the same time?
    var t = todayStr(), s1 = a.start > t ? a.start : t, s2 = b.start > t ? b.start : t;
    if ((s1 > s2 ? s1 : s2) > ((a.end || '9999') < (b.end || '9999') ? (a.end || '9999') : (b.end || '9999'))) return false;
    return !(a.days || []).length || !(b.days || []).length || a.days.some(function (d) { return b.days.indexOf(d) >= 0; });
  }
  // The deal the AI named, checked again on this device. -> the deal, or null.
  function readDeal(a) {
    var buy = +a.buy, amount = r2(+a.total), max = a.max == null || a.max === '' ? 0 : +a.max, start = a.start || '', end = a.end || '';
    var days = Array.isArray(a.days) ? a.days.map(Number) : [];
    if (!(Math.floor(buy) === buy && buy >= 1 && buy <= 100) || !(amount >= 0.01 && amount <= 100000) || !(Math.floor(max) === max && max >= 0 && max <= 1000)) return null;
    if ((start && !isoDay(start)) || (end && !isoDay(end)) || (start && end && end < start) || (end && end < todayStr())) return null;
    if (days.some(function (d) { return !(Math.floor(d) === d && d >= 0 && d <= 6); })) return null;
    days = days.filter(function (d, i) { return days.indexOf(d) === i; }).sort(); if (days.length === 7) days = [];
    return { buy: buy, amount: amount, max: max, start: start, end: end, days: days, name: String(a.name || '').replace(/[<>\u0000-\u001f]/g, ' ').trim().slice(0, 40) };
  }
  // Which items the words could mean: all that carry every word of the sentence that names one of the chosen items.
  function sameWords(text, chosen) {
    var have = []; chosen.forEach(function (p) { have = have.concat(itemWords(p.name), itemWords(p.label)); });
    var toks = tokens(text).filter(function (t) { return hasWord(have, t); });
    if (!toks.length) return [];
    return S.products.filter(function (p) { if (p.discontinued) return false; var w = itemWords(p.name).concat(itemWords(p.label)); return toks.every(function (t) { return hasWord(w, t); }); });
  }
  function dealName(d, skus, text) {
    if (d.name) return d.name;
    var what = itemName(skus[0]);
    if (skus.length > 1) {
      var have = []; skus.forEach(function (s) { have = have.concat(itemWords(itemName(s))); });
      var t = tokens(text).filter(function (w) { return hasWord(have, w); });
      what = t.length ? t.map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' ') : what;
    }
    return (what.slice(0, 24).trim() + ' ' + dealHead(d.buy, d.amount)).slice(0, 40);
  }
  // Everything the card says about a deal, worked out from the store's data as it is now.
  function dealInfo(d, skus) {
    var items = skus.map(findSku).filter(Boolean), warns = [], conflicts = [];
    var prices = items.map(function (p) { return r2(+p.price || 0); }), lo = r2(d.buy * Math.min.apply(null, prices)), hi = r2(d.buy * Math.max.apply(null, prices));
    var forN = d.buy > 1 ? ' for ' + d.buy : '';
    var list = function (ps) { return ps.slice(0, 3).map(function (p) { return p.name; }).join(', ') + (ps.length > 3 ? ' and ' + (ps.length - 3) + ' more' : ''); };
    var noCut = items.filter(function (p) { return d.amount >= r2(d.buy * p.price) - 0.004; });
    if (noCut.length === items.length) warns.push('This ' + (d.amount > hi + 0.004 ? 'costs MORE than' : 'is the same as') + ' the regular price (' + $$(hi) + forN + '), so the register would not change anything.');
    else if (noCut.length) warns.push('Not cheaper than the regular price for: ' + list(noCut) + '. Those would ring up as usual.');
    if (can('items_view') || can('items_edit')) {   // cost is only for people who may see items
      var under = items.filter(function (p) { return +p.cost > 0 && d.amount < r2(d.buy * p.cost) - 0.004; });
      if (under.length) warns.push('Below cost: ' + (under.length === 1 ? 'you pay ' + $$(d.buy * under[0].cost) + forN + ' of ' + under[0].name + '.' : 'you pay more than this for ' + list(under) + '.'));
    }
    if (items.some(function (p) { return p.price > 0 && d.amount < d.buy * p.price * 0.5 - 0.004; })) warns.push('Very big cut: more than half off the regular price. Check that the amount is right.');
    if (d.end && d.days.length) {
      var t = new Date((d.start && d.start > todayStr() ? d.start : todayStr()) + 'T12:00:00'), any = false;
      for (var i = 0; i < 7; i++) { if (todayStr(t.getTime()) <= d.end && d.days.indexOf(t.getDay()) >= 0) any = true; t.setDate(t.getDate() + 1); }
      if (!any) warns.push('None of those weekdays fall between those dates, so it would never be on.');
    }
    runningDeals().forEach(function (o) {
      var both = o.skus.filter(function (s) { return skus.indexOf(s) >= 0; });
      if (both.length && overlaps(d, o)) conflicts.push({ id: o.id, kind: o.kind, name: o.name, buy: o.buy, amount: o.amount, shared: both, rest: o.skus.length - both.length });
    });
    var save = lo === hi ? (d.amount < hi - 0.004 ? 'customer saves ' + $$(hi - d.amount) : '') : d.amount < lo - 0.004 ? 'customer saves ' + $$(lo - d.amount) + ' to ' + $$(hi - d.amount) : d.amount < hi - 0.004 ? 'customer saves up to ' + $$(hi - d.amount) : '';
    return {
      items: items, warns: warns, conflicts: conflicts, age: items.some(function (p) { return !!p.ageCheck; }),
      regular: 'Regular price' + forN + ': ' + (lo === hi ? $$(hi) : $$(lo) + ' to ' + $$(hi)) + (save ? ' \u00b7 ' + save : ''),
      sig: JSON.stringify([items.map(function (p) { return [p.sku, p.price, p.cost]; }), conflicts.map(function (c) { return [c.id, c.buy, c.amount, c.shared, c.rest]; })])
    };
  }
  function dealCard(d, skus, text) {
    d = Object.assign({}, d, { name: dealName(d, skus, text) });
    return { type: 'deal', text: text, d: d, skus: skus, sig: dealInfo(d, skus).sig };
  }
  // The AI's answer about a special -> the card, the "which ones?" list, or a plain message. Nothing is saved here.
  /* “Any vape juice” means the whole category (owner, Dec 26 2026): when the sentence says all / any / every and names a category of the chosen
     items in full, the deal covers EVERY item of that category, however many there are (one request carries at most 300, the store may have more). */
  function wholeCats(text, chosen) {
    var said = itemWords(text), seen = {}, out = [];
    chosen.forEach(function (p) {
      var c = String(p.cat || ''); if (!c || seen[c]) return; seen[c] = 1;
      var w = itemWords(c).filter(function (x) { return x.length > 1 && !STOP.has(x); });
      if (w.length && w.every(function (x) { return said.indexOf(x) >= 0; })) out.push(c);
    });
    return out;
  }
  function startDeal(text, a, sentIds, picked, more) {
    if (!canDeal()) { setView({ type: 'msg', cls: 'warn', text: text, reply: NO_DEAL }); return; }
    var d = readDeal(a);
    if (!d) { setView({ type: 'msg', cls: 'warn', text: text, reply: 'I did not understand that special. Say it like \u201cCoke 2 for $5 through Sunday\u201d. Nothing was changed.' }); return; }
    var chosen = (Array.isArray(a.ids) ? a.ids : []).map(String).filter(function (id, i, all) { return sentIds.has(id) && all.indexOf(id) === i; }).map(findSku).filter(Boolean);
    if (!chosen.length) { setView({ type: 'msg', cls: '', text: text, reply: 'I could not find that item. Say the product name again.' }); return; }
    var skus = chosen.map(function (p) { return p.sku; });
    var fits = chosen.slice(); if (!picked) sameWords(text, chosen).forEach(function (p) { if (skus.indexOf(p.sku) < 0) fits.push(p); });
    var saidAll = /\b(all|every|any|mix)\b/i.test(text), view, cats = saidAll && !picked ? wholeCats(text, chosen) : [];
    var same = P.follow && !picked && P.lastDeal ? P.lastDeal.skus.filter(findSku) : [];
    if (same.length) {   // “no, make it $8.99”: the same items as the special just before (the whole category stays the whole category)
      skus = same; cats = P.lastDeal.cats || []; view = dealCard(d, skus, text); if (cats.length) view.cats = cats;
    } else if (cats.length) {   // the whole category: straight to the card, which says how many items that is
      S.products.forEach(function (p) { if (!p.discontinued && cats.indexOf(String(p.cat || '')) >= 0 && skus.indexOf(p.sku) < 0) skus.push(p.sku); });
      view = dealCard(d, skus, text); view.cats = cats;
    } else if (!picked && fits.length > 1 && !(saidAll && fits.length === chosen.length)) {
      fits.sort(function (x, y) { return String(x.name).localeCompare(String(y.name)); });
      var sel = {}; if (saidAll) skus.forEach(function (s) { sel[s] = true; });
      view = { type: 'which', text: text, d: d, options: fits.map(function (p) { return p.sku; }), sel: sel };
    } else view = dealCard(d, skus, text);
    if (!cats.length && P.cut && view.type === 'deal') { view.cut = P.cut; var c0 = String(chosen[0].cat || ''); view.cutCat = c0 && chosen.every(function (p) { return String(p.cat || '') === c0; }) ? c0 : ''; }
    view.more = more; if (view.type === 'deal') P.lastDeal = { skus: view.skus.slice(), cats: view.cats || [] };
    setView(view);
  }
  function startStop(text, ids, more) {
    if (!canDeal()) { setView({ type: 'msg', cls: 'warn', text: text, reply: NO_DEAL }); return; }
    var list = runningDeals().filter(function (d) { return ids.indexOf(d.id) >= 0; });
    if (!list.length) { setView({ type: 'msg', cls: '', text: text, reply: 'That special is not running any more. Nothing was changed.' }); return; }
    var sel = {}; if (list.length === 1 || /\b(all|every)\b/i.test(text || '')) list.forEach(function (d) { sel[d.id] = true; });
    setView({ type: 'stop', text: text, list: list, sel: sel, more: more });
  }

  /* saving: the same ways the Promos page and the item screen save */
  async function itemDealOn(sku, on) {
    var i = S.products.findIndex(function (p) { return p.sku === sku; }); if (i < 0 || !S.products[i].promo) return false;
    var rec = clone(S.products[i]); rec.promo.on = on;
    S.products[i] = rec; await DB.put('products', rec); reindex();
    if (S.edit && S.editOrig === sku && S.edit.promo) S.edit.promo.on = on;
    return true;
  }
  function dealLog(skus, reason) {   // the item's own history, where "via Ask Store POS" price changes are noted too
    var now = Date.now(), u = (S.user && S.user.name) || '';
    skus.forEach(function (s) { var p = findSku(s); if (p) S.invlog.push({ time: now, sku: p.sku, name: p.name, change: 0, reason: reason, user: u, before: p.stock, after: p.stock, cost: p.cost }); });
    saveKV('invlog');
  }
  function dealsSaved() {
    saveKV('mixmatch');
    // a deal open on the Promos page (with nothing typed yet) must not put the old version back with its Save button
    if (S.mmEdit && !S.mmDirty) { var m = S.mixmatch.filter(function (x) { return x.id === S.mmEdit.id; })[0]; S.mmEdit = m ? clone(m) : null; }
    if (typeof quietRender === 'function') quietRender();
  }
  function keepUndo(u) {
    clearTimeout(P.undoTimer); P.undo = u; u.time = Date.now();
    P.undoTimer = setTimeout(function () { P.undo = null; if (P.view.type === 'done') draw(); }, UNDO_MS);
  }
  var NEED_EDIT = 'One of these is a deal on the item itself. Changing it needs \u201cAdd and edit items\u201d as well. Nothing was changed.';
  async function doDeal() {
    var v = P.view; if (v.type !== 'deal' || P.busy) return;
    if (!canDeal()) { setView({ type: 'msg', cls: 'warn', reply: NO_DEAL }); return; }
    var info = dealInfo(v.d, v.skus);
    if (!info.items.length) { setView({ type: 'msg', cls: 'warn', reply: 'Those items are not in your list any more. Nothing was changed.' }); return; }
    if (info.sig !== v.sig) { v.sig = info.sig; v.skus = info.items.map(function (p) { return p.sku; }); v.changed = true; draw(); return; }   // look again before saying Yes
    if (info.conflicts.some(function (c) { return c.kind === 'item'; }) && !can('items_edit')) { setView({ type: 'msg', cls: 'warn', reply: NEED_EDIT }); return; }
    P.busy = true;
    var d = v.d, id = uid(), before = [], said = 'via Ask Store POS: \u201c' + v.text.slice(0, 160) + '\u201d';
    for (var k = 0; k < info.conflicts.length; k++) {
      var c = info.conflicts[k];
      if (c.kind === 'item') { if (await itemDealOn(c.shared[0], false)) before.push({ kind: 'item', sku: c.shared[0] }); continue; }
      var m = S.mixmatch.filter(function (x) { return String(x.id) === c.id; })[0]; if (!m) continue;
      before.push({ kind: 'mm', id: c.id, active: m.active, skus: m.skus.slice() });
      if (c.rest) m.skus = m.skus.filter(function (s) { return c.shared.indexOf(String(s)) < 0; }); else m.active = false;
    }
    S.mixmatch.push({ id: id, name: d.name, active: true, buy: d.buy, amount: d.amount, max: d.max, start: d.start, end: d.end, days: d.days.slice(), skus: info.items.map(function (p) { return p.sku; }) });
    dealsSaved(); dealLog(v.skus, 'Special on: ' + dealHead(d.buy, d.amount) + ' \u2014 ' + said);
    P.busy = false;
    keepUndo({ deal: true, made: id, before: before, skus: v.skus, text: v.text });
    setView({ type: 'done', text: v.text, title: d.start && d.start > todayStr() ? 'Done: the special is set' : 'Done: the special is on',
      hint: dealHead(d.buy, d.amount) + ' on ' + info.items.length + (info.items.length === 1 ? ' item' : ' items') + ' \u00b7 ' + datesText(d) + '. It rings up by itself. You can see or change it under Promos \u2192 Mix & Match. It reaches your other registers the same way a save on that page does.' });
  }
  async function doStop() {
    var v = P.view; if (v.type !== 'stop' || P.busy) return;
    if (!canDeal()) { setView({ type: 'msg', cls: 'warn', reply: NO_DEAL }); return; }
    var now = runningDeals(), list = v.list.filter(function (d) { return v.sel[d.id]; }).map(function (d) { return now.filter(function (x) { return x.id === d.id; })[0]; }).filter(Boolean);
    if (!list.length) { setView({ type: 'msg', cls: '', reply: 'Nothing to stop. Nothing was changed.' }); return; }
    if (list.some(function (d) { return d.kind === 'item'; }) && !can('items_edit')) { setView({ type: 'msg', cls: 'warn', reply: NEED_EDIT }); return; }
    P.busy = true;
    var before = [], skus = [], said = 'via Ask Store POS: \u201c' + String(v.text || 'Stop button').slice(0, 160) + '\u201d';
    for (var k = 0; k < list.length; k++) {
      var d = list[k];
      if (d.kind === 'item') { if (await itemDealOn(d.skus[0], false)) { before.push({ kind: 'item', sku: d.skus[0] }); skus = skus.concat(d.skus); } continue; }
      var m = S.mixmatch.filter(function (x) { return String(x.id) === d.id; })[0]; if (!m) continue;
      before.push({ kind: 'mm', id: d.id, active: m.active, skus: m.skus.slice() }); m.active = false; skus = skus.concat(d.skus);
    }
    dealsSaved(); dealLog(skus, 'Special stopped \u2014 ' + said);
    P.busy = false;
    keepUndo({ deal: true, made: '', before: before, skus: skus, text: v.text || '' });
    setView({ type: 'done', text: v.text || '', title: 'Done: ' + (before.length === 1 ? 'the special is stopped' : before.length + ' specials are stopped'), hint: 'Regular prices ring up again. A stopped special stays under Promos, turned off, so you can turn it on again.' });
  }
  async function undoDeal(u) {
    if (!canDeal() || Date.now() - u.time > UNDO_MS) { P.undo = null; draw(); return; }
    P.busy = true;
    if (u.made) S.mixmatch = S.mixmatch.filter(function (x) { return x.id !== u.made; });
    for (var k = 0; k < u.before.length; k++) {
      var b = u.before[k];
      if (b.kind === 'item') { await itemDealOn(b.sku, true); continue; }
      var m = S.mixmatch.filter(function (x) { return String(x.id) === b.id; })[0];
      if (m) { m.active = b.active; m.skus = b.skus.slice(); }
    }
    dealsSaved(); dealLog(u.skus, 'Undo of Ask Store POS: \u201c' + u.text.slice(0, 160) + '\u201d');
    P.busy = false; P.undo = null; clearTimeout(P.undoTimer);
    setView({ type: 'msg', cls: 'ok', reply: 'Undone. The specials are back the way they were.' });
  }

  /* the screens */
  function tickRow(act, id, on, main, side) {
    return '<button class="ap-opt ap-tick' + (on ? ' on' : '') + '" role="checkbox" aria-checked="' + (on ? 'true' : 'false') + '" data-ap="' + act + '" data-id="' + esc(id) + '"><i>' + (on ? '\u2713' : '') + '</i><b>' + esc(main) + '</b><span>' + esc(side) + '</span></button>';
  }
  function moreNote(v) { return v.more ? '<div class="ap-note">Only the special is on this card. Ask for the other changes separately.</div>' : ''; }
  function dealHtml(v, said) {
    if (v.type === 'which') {
      var n = v.options.filter(function (s) { return v.sel[s]; }).length;
      return said + '<p class="ap-reply"><b>Which ones should be ' + esc(dealHead(v.d.buy, v.d.amount)) + '?</b></p>' +
        '<div class="ap-btns"><button class="ap-all" data-ap="dall">All of them (' + v.options.length + ')</button></div><p class="ap-hint" style="margin:12px 0 4px">Or tick the ones you want:</p>' +
        '<div class="ap-list ap-ticks">' + v.options.map(function (s) { var p = findSku(s); return p ? tickRow('dtick', p.sku, v.sel[s], p.name, $$(p.price)) : ''; }).join('') + '</div>' +
        '<div class="ap-btns ap-foot"><button class="ap-yes" data-ap="dnext"' + (n ? '' : ' disabled') + '>Next (' + n + ' ticked)</button><button class="ap-no" data-ap="cancel">Cancel</button></div>';
    }
    if (v.type === 'deal') {
      var d = v.d, I = dealInfo(d, v.skus), c = I.conflicts;
      return said + (v.changed ? '<div class="ap-note">Something changed while this was open. Please check the card again.</div>' : '') +
        '<div class="ap-deal' + (P.spoken ? ' ap-spoken' : '') + '"><div class="ap-kicker">' + (P.spoken ? 'New special \u00b7 check the price' : 'New special') + '</div><div class="ap-big">' + esc(dealHead(d.buy, d.amount)) + '</div><div class="ap-reg-line">' + esc(I.regular) + '</div></div>' +
        I.warns.map(function (w) { return '<div class="ap-warn">\u26a0 ' + esc(w) + '</div>'; }).join('') +
        c.map(function (o) {
          var who = o.shared.slice(0, 3).map(itemName).join(', ') + (o.shared.length > 3 ? ' and ' + (o.shared.length - 3) + ' more' : '');
          return '<div class="ap-warn">\u26a0 ' + esc(who + (o.shared.length === 1 ? ' is' : ' are') + ' already in ' + (o.kind === 'item' ? 'a deal on the item' : '\u201c' + o.name + '\u201d') + ' (' + dealHead(o.buy, o.amount) + '). Replacing ' +
            (o.kind === 'mm' && o.rest ? 'takes ' + (o.shared.length === 1 ? 'it' : 'them') + ' out of that deal; the deal stays on for its other items.' : 'turns that deal off.')) + '</div>';
        }).join('') +
        (I.age ? '<div class="ap-age">' + AGE_LINE + '</div>' : '') +
        '<dl class="ap-facts"><dt>When</dt><dd>' + esc(datesText(d)) + '</dd><dt>Days</dt><dd>' + esc(daysText(d.days)) + '</dd>' + (d.max ? '<dt>Limit</dt><dd>' + d.max + (d.max === 1 ? ' time' : ' times') + ' per sale</dd>' : '') + '</dl>' +
        (v.cats && v.cats.length ? '<div class="ap-note ap-whole">Whole category: <b>' + esc(v.cats.join(', ')) + '</b>. Every item in it today is in this special. Items you add to the category later are not.</div>' : '') +
        (v.cut ? '<div class="ap-warn">\u26a0 ' + v.cut + ' items matched those words, more than I can read at once (' + MAX_CANDIDATES + '). Only the ones listed below are in this special. ' + (v.cutCat ? 'To put the whole category in, say \u201cany ' + esc(v.cutCat) + '\u201d.' : 'To put a whole category in, say \u201cany\u201d and the category name.') + '</div>' : '') +
        '<div class="ap-tot">' + (I.items.length === 1 ? '<b>1 item</b>' : '<b>' + I.items.length + ' items</b>, any mix counts' + (I.items.length > 4 ? '. Scroll to see all.' : '')) + '</div>' +
        '<div class="ap-list ap-ditems">' + I.items.map(function (p) { return '<div class="ap-row"><b>' + esc(p.name) + '</b><span>' + $$(p.price) + '</span></div>'; }).join('') + '</div>' +
        '<dl class="ap-facts"><dt>On receipt</dt><dd>' + esc(d.name) + '</dd></dl>' + moreNote(v) +
        '<div class="ap-btns ap-foot"><button class="ap-yes" data-ap="yes">' + (c.length ? 'Yes, replace it' : 'Yes, start the special') + '</button><button class="ap-no" data-ap="cancel">Cancel</button></div>';
    }
    if (v.type === 'stop') {
      var one = v.list.length === 1, ticked = v.list.filter(function (d2) { return v.sel[d2.id]; }).length;
      return said + '<p class="ap-reply"><b>' + (one ? 'Stop this special?' : 'Which specials should stop?') + '</b></p>' +
        (one ? specialHtml(v.list[0], false) : '<div class="ap-list ap-ticks">' + v.list.map(function (d2) { return tickRow('stick', d2.id, v.sel[d2.id], d2.name, dealHead(d2.buy, d2.amount)); }).join('') + '</div>') + moreNote(v) +
        '<div class="ap-btns ap-foot"><button class="ap-yes ap-stop" data-ap="yes"' + (ticked ? '' : ' disabled') + '>' + (one || ticked < 2 ? 'Yes, stop it' : 'Yes, stop ' + ticked) + '</button><button class="ap-no" data-ap="cancel">Keep it</button></div>';
    }
    // specials: what is running
    var list = runningDeals(), mayStop = canDeal();
    return said + '<h3 style="margin:6px 0">Specials running now (' + list.length + ')</h3>' +
      (list.length ? list.map(function (d3) { return specialHtml(d3, mayStop && (d3.kind === 'mm' || can('items_edit'))); }).join('') : '<p class="ap-hint">No specials are running.</p>') +
      '<div class="ap-btns"><button class="ap-no" data-ap="again">Ask something else</button></div>';
  }
  function specialHtml(d, stopButton) {
    var later = d.start && d.start > todayStr(), today = !later && (!d.days.length || d.days.indexOf(new Date().getDay()) >= 0);
    return '<div class="ap-special"><div class="ap-ln"><b>' + esc(d.name) + '</b><span class="ap-how' + (today ? '' : ' wait') + '">' + (later ? 'Starts later' : today ? 'On today' : 'Not today') + '</span></div>' +
      '<div class="ap-mid">' + esc(dealHead(d.buy, d.amount)) + (d.kind === 'item' ? ' <small>(set on the item)</small>' : '') + '</div>' +
      '<div class="ap-names">' + d.skus.map(function (s) { return esc(itemName(s)); }).join(', ') + '</div>' +
      '<div class="ap-ln"><small>' + esc(datesText(d) + ' \u00b7 ' + daysText(d.days)) + '</small>' + (stopButton ? '<button class="ap-small" data-ap="sstop" data-id="' + esc(d.id) + '">Stop</button>' : '') + '</div></div>';
  }
  function dealClick(a, t) {
    var v = P.view;
    if (a === 'dall' && v.type === 'which') { var c = dealCard(v.d, v.options.filter(findSku), v.text); c.more = v.more; P.lastDeal = { skus: c.skus.slice(), cats: [] }; setView(c); }
    else if (a === 'dnext' && v.type === 'which') { var s = v.options.filter(function (x) { return v.sel[x] && findSku(x); }); if (s.length) { var c2 = dealCard(v.d, s, v.text); c2.more = v.more; P.lastDeal = { skus: c2.skus.slice(), cats: [] }; setView(c2); } }
    else if ((a === 'dtick' && v.type === 'which') || (a === 'stick' && v.type === 'stop')) { v.sel[t.dataset.id] = !v.sel[t.dataset.id]; redraw(); }
    else if (a === 'sstop' && v.type === 'specials') startStop('', [t.dataset.id]);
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
    if (q.ask === 'specials') return { type: 'specials' };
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
  async function send(text, spoken) {
    if (P.rec) return;
    text = String(text || '').trim(); if (!text || P.busy) return;
    P.spoken = !!spoken;
    if (!canAsk()) { setView({ type: 'msg', cls: 'warn', reply: 'You are not allowed to use this.' }); return; }
    // put the keyboard away: the answer card (and its warnings) needs the whole screen. The register keeps the cursor in the box when a
    // button is tapped, so it has to be taken out by hand. A tap in the box brings the keyboard back.
    var box = document.getElementById('ap_text'); if (box && document.activeElement === box) box.blur();
    if (typeof oskHide === 'function' && !isWeb()) oskHide();
    keepTurn();   // what was on the screen goes into the chat above
    if (box && !spoken) box.value = '';   // a chat: the box is empty for the next thing (the sentence is shown above the answer)
    var my = P.session; P.busy = true; P.text = text; setView({ type: 'thinking', text: text });
    try {
      var items = candidates(text), last = (P.log || []).slice(-1)[0];
      // “no, make it $8.99 instead” names no item: the items of the sentence before go along (first, so they are not pushed out).
      // The cue words themselves are not item words (“No” would match every “No.1” bottle).
      var CUE = /\b(no|it|that|those|them|this|these|instead|same|again|rather|actually|make)\b/gi;
      if (last && last.q && (!P.hit || /\b(it|that|those|them|this|these|instead|same|again|rather|actually)\b|^\s*no\b/i.test(text))) {
        var own = candidates(text.replace(CUE, ' ')), hit0 = P.hit, cut0 = P.cut, before0 = candidates(last.q);
        if (P.hit) { var got = {}; before0 = before0.slice(0, hit0 ? 150 : MAX_CANDIDATES); before0.forEach(function (i) { got[i.id] = 1; }); items = before0.concat(hit0 ? own.filter(function (i) { return !got[i.id]; }) : []).slice(0, MAX_CANDIDATES); }
        else if (!hit0) items = own;
        P.cut = hit0 ? cut0 : 0; P.hit = hit0 || P.hit; P.follow = !hit0;   // follow: the sentence names no item of its own, it is about the one before
      } else P.follow = false;
      var res = await callAI(text, items);
      if (my !== P.session) return;   // the box was closed (someone is selling): the answer is dropped
      if (res.fail) { setView({ type: 'msg', cls: 'warn', text: text, reply: res.fail }); return; }
      await handle(text, res, new Set(items.map(function (i) { return i.id; })), items);
    } catch (e) {
      if (my === P.session) setView({ type: 'msg', cls: 'warn', text: text, reply: 'Something went wrong on my side (' + (e && e.message || e) + '). Nothing was changed.' });
    } finally { if (my === P.session) { P.busy = false; draw(); } }
  }
  async function handle(text, res, sentIds, items, picked) {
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
      try { var v = await answer(q); if (v.type !== 'msg') { if (v.type !== 'specials') v.reply = res.reply; v.text = text; } if (mine === P.session) setView(v); }
      catch (e) { if (mine === P.session) setView({ type: 'msg', cls: 'warn', reply: 'I couldn\u2019t read the sales right now (' + (e && e.message || e) + '). Try again in a moment.' }); }
      return;
    }
    // a special gets its own card (the AI's own words are not shown on it: the card is made from the store's data)
    var deal = acts.filter(function (a) { return a && a.kind === 'deal'; }), stop = acts.filter(function (a) { return a && a.kind === 'deal_stop'; })[0];
    var others = acts.filter(function (a) { return a && /^(price|stock|deal|deal_stop)$/.test(a.kind); }).length;
    if (deal.length) { startDeal(text, deal[0], sentIds, picked, others > 1); return; }
    if (stop) { startStop(text, (Array.isArray(stop.deals) ? stop.deals : []).map(String), others > 1); return; }
    var ch = buildChanges(acts, sentIds);
    if (ch.rows.length) { setView({ type: 'confirm', text: text, reply: 'Is this right? Nothing changes until you tap Yes.', rows: ch.rows, notes: ch.notes, allowed: mayAll(ch.rows) }); return; }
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
      await handle(orig, res, new Set([String(p.sku)]), items, true);
    } catch (e) { if (my === P.session) setView({ type: 'msg', cls: 'warn', reply: 'Something went wrong. Nothing was changed.' }); }
    finally { if (my === P.session) { P.busy = false; draw(); } }
  }

  /* ---------- speaking instead of typing ----------
     Tap the microphone, talk, tap again (it also stops by itself after about 2 seconds of quiet, and after 60 seconds at the most). The sound is
     made into a small WAV here and read by the speech program on the owner's AI PC; the words come back into the box and are sent. What was heard
     is always shown, and nothing changes without the Yes on the card. The sound is not kept anywhere. */
  var NO_VOICE = 'Speaking is not available right now. You can type it.';
  var PLUG_IN = 'To speak, plug in a USB microphone.';
  var REC = { quietMs: 2000, maxMs: 60000 };   // the tests make these shorter
  function hintWords() {   // brand names of this store, so they are spelled right
    var n = {};
    (S.products || []).forEach(function (p) { if (p.discontinued) return; var w = String(p.name || '').trim().split(/\s+/)[0]; if (w && w.length > 2 && !/^\d/.test(w)) { var k = w.toLowerCase(); (n[k] = n[k] || [w, 0])[1]++; } });
    var list = Object.keys(n).sort(function (a, b) { return n[b][1] - n[a][1]; }).map(function (k) { return n[k][0]; }), s = 'Store register. Items: ';
    for (var i = 0; i < list.length && s.length + list[i].length < 380; i++) s += (i ? ', ' : '') + list[i];
    return s;
  }
  function wavB64(samples) {   // 16 kHz, 16 bit, one channel
    var n = samples.length, v = new DataView(new ArrayBuffer(44 + n * 2)), o;
    var str = function (at, s) { for (var i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
    for (o = 0; o < n; o++) { var x = Math.max(-1, Math.min(1, samples[o])); v.setInt16(44 + o * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
    var bytes = new Uint8Array(v.buffer), bin = '';
    for (o = 0; o < bytes.length; o += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(o, o + 0x8000));
    return btoa(bin);
  }
  async function toWav(blob) {
    var AC = window.AudioContext || window.webkitAudioContext, OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext, ctx = new AC(), dec;
    try { var data = await blob.arrayBuffer(); dec = await new Promise(function (ok, bad) { var p = ctx.decodeAudioData(data, ok, bad); if (p && p.catch) p.catch(bad); }); }
    finally { try { ctx.close(); } catch (e) { /* closed */ } }
    var off = new OAC(1, Math.max(1, Math.ceil(Math.min(dec.duration, 60) * 16000)), 16000), src = off.createBufferSource();
    src.buffer = dec; src.connect(off.destination); src.start(0);
    return wavB64((await off.startRendering()).getChannelData(0));
  }
  // The microphone button is there only when this device has a microphone (index.html micCheck keeps looking); otherwise one small line.
  function micUi() {
    var box = document.querySelector('#askpos .ap-in'); if (!box) return;
    var b = box.querySelector('.ap-mic'), on = !!P.rec, hint = document.querySelector('#askpos .ap-nomic');
    if (P.hasMic && !b) { b = document.createElement('button'); b.className = 'ap-mic'; b.setAttribute('data-ap', 'mic'); box.insertBefore(b, box.querySelector('.ap-send')); }
    if (!P.hasMic && b) { b.remove(); b = null; }
    if (hint) hint.hidden = P.hasMic !== false;
    if (!b) return;
    b.classList.toggle('on', on); b.textContent = on ? '\u25a0 Stop' : '\ud83c\udfa4'; b.setAttribute('aria-label', on ? 'Stop listening' : 'Speak');
    b.disabled = P.busy && !on;
  }
  function micChanged(has) {
    P.hasMic = !!has;
    if (!has && P.rec) { dropRecording(); setView({ type: 'intro' }); }   // unplugged while listening
    micUi();
  }
  function voiceFail(why) { setView({ type: 'msg', cls: 'warn', reply: NO_VOICE + (why ? ' (' + why + ')' : '') }); }
  function dropRecording() {   // stop the microphone and throw the sound away
    var r = P.rec; if (!r) return; P.rec = null; r.cancelled = true; r.release();
    try { if (r.media && r.media.state !== 'inactive') r.media.stop(); } catch (e) { /* stopped */ }
  }
  async function listen() {
    if (P.rec) { stopListening(); return; }
    if (P.busy || !P.hasMic || !canAsk() || !document.getElementById('askpos')) return;
    var md = navigator.mediaDevices, AC = window.AudioContext || window.webkitAudioContext, my = P.session;
    if (!AC) { voiceFail('this device cannot record'); return; }
    var r = P.rec = { cancelled: false, release: function () { }, said: false };
    setView({ type: 'listening' });
    var stream;
    try { stream = await md.getUserMedia({ audio: true }); }
    catch (e) {
      if (P.rec !== r) return; P.rec = null;
      voiceFail(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'the microphone is not allowed' : 'the microphone did not start'); return;
    }
    var stopTracks = function () { try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* stopped */ } };
    if (P.rec !== r || my !== P.session) { stopTracks(); return; }   // cancelled while the question was on the screen
    try {
      var ctx = new AC(), an = ctx.createAnalyser(), chunks = [], t0 = Date.now(), last = t0, floor = 1, loud = 0;
      an.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(an); if (ctx.resume) ctx.resume();
      var buf = new Float32Array(an.fftSize);
      r.media = new MediaRecorder(stream);
      r.media.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      r.media.onstop = function () { r.release(); if (!r.cancelled) heard(new Blob(chunks, { type: r.media.mimeType || 'audio/webm' }), my); };
      var tick = setInterval(function () {
        an.getFloatTimeDomainData(buf);
        var sum = 0; for (var i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        var level = Math.sqrt(sum / buf.length), now = Date.now();
        floor = Math.min(floor, Math.max(level, 0.001));
        if (level > Math.max(0.015, Math.min(floor * 3, 0.08))) { if (++loud >= 2) r.said = true; last = now; } else loud = 0;
        var bar = document.querySelector('#askpos .ap-level i'); if (bar) bar.style.width = Math.min(100, Math.round(level * 500)) + '%';
        var clk = document.querySelector('#askpos .ap-clock'); if (clk) { var s = Math.floor((now - t0) / 1000); clk.textContent = Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
        if ((r.said && now - last >= REC.quietMs) || now - t0 >= REC.maxMs) stopListening();
      }, 100);
      r.release = function () { clearInterval(tick); stopTracks(); try { ctx.close(); } catch (e) { /* closed */ } r.release = function () { }; };
      r.started = t0; r.media.start(); micUi();
    } catch (e) { stopTracks(); P.rec = null; voiceFail('the microphone did not start'); }
  }
  function stopListening() {
    var r = P.rec; if (!r || !r.media || r.media.state !== 'recording') return;
    var ran = Date.now() - r.started;
    if (!r.said && ran >= REC.maxMs) { dropRecording(); setView({ type: 'msg', cls: 'warn', reply: 'I did not hear anything. Tap the microphone and try again, or type it.' }); return; }
    if (ran < 500) { dropRecording(); setView({ type: 'msg', cls: 'warn', reply: 'That was too short. Tap the microphone, speak, then tap it again.' }); return; }
    r.media.stop();
  }
  async function heard(blob, my) {
    P.rec = null; if (my !== P.session) return;
    P.busy = true; setView({ type: 'writing' });
    var mine = P.voice = (P.voice || 0) + 1, stale = function () { return my !== P.session || mine !== P.voice; };
    try {
      var body = { audio: await toWav(blob), hint: hintWords() };
      if (stale()) return;
      var res = isWeb() ? await viaWeb('/api/tai/pos-voice', body, 150000) : await viaRegister('voice', body);
      if (stale()) return;
      P.busy = false;
      if (res.fail) { setView({ type: 'msg', cls: 'warn', reply: res.notLinked || /Too many|too long/i.test(res.fail) ? res.fail : NO_VOICE }); return; }
      var text = String((res.json && res.json.text) || '').replace(/\s+/g, ' ').trim().slice(0, 500);
      if (!text) { setView({ type: 'msg', cls: 'warn', reply: 'I did not catch any words. Try again, or type it.' }); return; }
      var ta = document.getElementById('ap_text'); if (ta) ta.value = text;
      send(text, true);
    } catch (e) { if (!stale()) { P.busy = false; voiceFail('the recording could not be read'); } }
    finally { if (!stale()) micUi(); }
  }
  function cancelVoice() { dropRecording(); P.voice = (P.voice || 0) + 1; P.busy = false; if (P.abort) { try { P.abort.abort(); } catch (e) { } P.abort = null; } setView({ type: 'intro' }); }

  /* ---------- a barcode scanned while the box is open ----------
     A scanner "types" very fast and ends with Enter. That must never land in the sentence box and be sent: it is taken out again and goes to the
     register, which rings it up as usual. */
  function scanGuard(d) {
    var buf = '', t0 = 0, last = 0, before = '', idle = null;
    var fast = function () { return (last - t0) / Math.max(1, buf.length - 1) < 35; };
    var take = function (ta) { clearTimeout(idle); var code = buf; buf = ''; ta.value = before; if (typeof onScan === 'function') onScan(code); };
    d.addEventListener('keydown', function (e) {
      var ta = e.target; if (!ta || ta.id !== 'ap_text') return;
      var now = Date.now();
      if (e.key === 'Enter' || e.key === 'Tab') {
        clearTimeout(idle);
        if (buf.length >= 4 && now - last < 100 && fast()) { e.preventDefault(); e.stopPropagation(); take(ta); }
        buf = ''; return;
      }
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      if (now - last > 60 || !buf) { buf = ''; t0 = now; before = ta.value; }
      buf += e.key; last = now;
      clearTimeout(idle); idle = setTimeout(function () { if (buf.length >= 6 && fast() && d.isConnected) take(ta); }, 180);   // a scanner with no Enter
    }, true);
  }
  // index.html tells us after it handled a scan: say what happened, or get out of the way when it needs an answer (age check, unknown barcode)
  function scanned(code) {
    if (!P.open) return;
    if (typeof modalOpen === 'function' && modalOpen()) { close(); return; }
    var p = (S.screen === 'register' || S.screen === 'pay') && findSku(code);
    if (p && typeof toast === 'function') toast('Added to the sale: ' + p.name);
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
    '#askpos .ap-ok{color:#7ee0a8;font-size:22px;font-weight:800;margin:0 0 12px}#askpos .ap-ok:before{content:"\\2713";display:inline-block;width:30px;height:30px;line-height:30px;text-align:center;border-radius:50%;background:#1f7a4c;color:#fff;font-size:19px;margin-right:10px;vertical-align:2px}' +
    '#askpos .ap-log{border-bottom:1px dashed #2c4068;margin:0 0 14px;padding:0 0 6px}#askpos .ap-logtop{display:flex;justify-content:space-between;align-items:center;color:#8ea3c4;font-size:13px;margin-bottom:8px}' +
    '#askpos .ap-turn{margin:0 0 10px}#askpos .ap-said.ap-old{margin:0 0 4px;padding:7px 12px;font-size:15px;opacity:.85}#askpos .ap-res{padding:2px 12px 2px 14px;border-left:3px solid #3a527d;color:#c9d6ea;font-size:15px}#askpos .ap-res.ok{border-color:#2fa36b;color:#8ee6b4;font-weight:600}#askpos .ap-res.warn{border-color:#c98a1b;color:#f0c987}' +
    '#askpos .ap-whole{border-left:3px solid #2fa36b}' +
    '#askpos .ap-gauge{margin-left:auto;margin-right:12px;display:inline-flex;align-items:center;gap:7px;font-size:13px;font-weight:600;padding:5px 11px;border-radius:999px;background:#16243f;color:#c9d6ea;white-space:nowrap}#askpos .ap-gauge[hidden]{display:none}#askpos .ap-gauge i{width:9px;height:9px;border-radius:50%;background:#6b7a94}#askpos .ap-gauge.free i{background:#35c97f}#askpos .ap-gauge.busy i{background:#f0b232}#askpos .ap-gauge.full i{background:#ef5350}' +
    '#askpos .warn{color:#fbbf6a}#askpos .ap-note{color:#fbbf6a;font-size:15px;margin:4px 0}' +
    '#askpos table{width:100%;border-collapse:collapse;font-size:16px;margin:8px 0}#askpos th{text-align:left;color:#93a4bf;font-weight:600;padding:6px 8px;border-bottom:1px solid #243554}' +
    '#askpos td{padding:8px;border-bottom:1px solid #1d2c49}#askpos td:not(:first-child),#askpos th:not(:first-child){text-align:right;white-space:nowrap}' +
    '#askpos .ap-opt{display:flex;justify-content:space-between;width:100%;background:#16243f;color:#fff;border:1px solid #2c4268;border-radius:12px;padding:14px;margin:6px 0;font-size:17px;min-height:56px;text-align:left}' +
    '#askpos .ap-dots{color:#93a4bf}' +
    '#askpos .ap-deal{background:#12233f;border:1px solid #2c4268;border-radius:14px;padding:12px 16px;margin-bottom:10px;text-align:center}' +
    '#askpos .ap-kicker{color:#93a4bf;font-size:14px;text-transform:uppercase;letter-spacing:.08em}#askpos .ap-big{font-size:38px;font-weight:800;color:#7ee0a8;line-height:1.15;margin:2px 0}#askpos .ap-reg-line{color:#cbd5e1;font-size:16px}' +
    '#askpos .ap-list.ap-ditems{max-height:24vh}#askpos .ap-row b{min-width:0;overflow-wrap:anywhere}' +
    '#askpos .ap-facts{display:grid;grid-template-columns:auto 1fr;gap:4px 16px;margin:10px 0}#askpos .ap-facts dt{color:#93a4bf}#askpos .ap-facts dd{margin:0;font-weight:600}' +
    '#askpos .ap-warn{background:#3b2a10;border:1px solid #a16207;color:#fde68a;border-radius:10px;padding:8px 12px;margin:6px 0;font-size:16px}' +
    '#askpos .ap-age{color:#cbd5e1;border-left:4px solid #64748b;padding:2px 10px;margin:8px 0;font-size:15px}' +
    '#askpos .ap-all{width:100%;background:#2563eb;color:#fff;border:0;border-radius:14px;min-height:62px;font-size:20px;font-weight:800}' +
    '#askpos .ap-list.ap-ticks{max-height:36vh;padding:0 8px}#askpos .ap-tick{justify-content:flex-start;align-items:center;gap:12px}#askpos .ap-tick b{flex:1;min-width:0}#askpos .ap-tick span{white-space:nowrap}' +
    '#askpos .ap-tick i{flex:none;width:28px;height:28px;border:2px solid #64748b;border-radius:7px;display:flex;align-items:center;justify-content:center;font-style:normal;font-weight:800;font-size:20px}#askpos .ap-tick.on{border-color:#3b82f6;background:#1d3053}#askpos .ap-tick.on i{background:#16a34a;border-color:#16a34a}' +
    '#askpos .ap-special{border:1px solid #243554;border-radius:12px;padding:10px 14px;margin:8px 0}#askpos .ap-special .ap-ln{align-items:center}#askpos .ap-mid{font-size:24px;font-weight:800;color:#7ee0a8}#askpos .ap-mid small{font-size:14px;color:#93a4bf;font-weight:400}#askpos .ap-names{color:#cbd5e1;font-size:15px;margin:2px 0 4px}#askpos .ap-how.wait{background:#334155;color:#e2e8f0}#askpos .ap-yes.ap-stop{background:#b91c1c}' +
    '#askpos .ap-mic{background:#3b4bab;color:#fff;border:0;border-radius:12px;min-height:54px;min-width:64px;font-size:26px;flex:none}#askpos .ap-mic.on{background:#b91c1c;font-size:17px;font-weight:800;padding:0 14px}#askpos .ap-mic:disabled{opacity:.5}#askpos .ap-nomic{color:#93a4bf;font-size:14px;margin:-8px 18px 12px}' +
    '#askpos .ap-voice{text-align:center;padding:10px 0}#askpos .ap-listen{font-size:30px;font-weight:800;margin:6px 0 16px}#askpos .ap-level{height:18px;background:#091221;border:1px solid #33496f;border-radius:10px;overflow:hidden;max-width:420px;margin:0 auto}#askpos .ap-level i{display:block;height:100%;width:0;background:#22c55e;transition:width .1s linear}#askpos .ap-clock{color:#93a4bf;margin:8px 0;font-size:18px}#askpos .ap-voice .ap-btns{justify-content:center}#askpos .ap-voice .ap-yes,#askpos .ap-voice .ap-no{flex:0 1 220px}#askpos .ap-yes.ap-done{background:#b91c1c}#askpos .ap-deal.ap-spoken{border:2px solid #fbbf24}#askpos .ap-deal.ap-spoken .ap-big{font-size:52px}' +
    '@media(max-width:600px){#askpos{align-items:stretch}#askpos .ap-in{gap:6px}#askpos .ap-send{padding:0 14px}#askpos .ap-mic{min-width:54px}#askpos .ap-box{width:100vw;max-height:100vh;height:100%;border-radius:0;border:0}#askpos .ap-head{font-size:18px;padding:10px 14px}#askpos .ap-body{padding:12px 14px}#askpos .ap-in{padding:10px 14px 14px}#askpos .ap-list{max-height:40vh}#askpos .ap-yes,#askpos .ap-no{flex:1 1 100%}}' +
    '#apBtn{background:#2b3a8f!important}' +
    // on a register the box sits above the app's own windows but under its on-screen keyboard
    // a short register screen (768 high): tighter, so the price, warnings, dates and item names show above Yes
    '@media(max-height:820px) and (min-width:601px){#askpos .ap-box{max-height:98vh}#askpos .ap-head{padding:7px 18px}#askpos .ap-body{padding:10px 18px}#askpos .ap-in{padding:8px 18px 10px}#askpos textarea{min-height:44px;height:54px;padding:6px 12px;font-size:16px;line-height:20px}#askpos .ap-said{margin:0 0 8px;padding:7px 12px}#askpos .ap-deal{padding:7px 12px;margin-bottom:8px}#askpos .ap-deal .ap-big{font-size:32px;line-height:1.15}#askpos .ap-deal.ap-spoken .ap-big{font-size:48px}#askpos .ap-facts{margin:6px 0}#askpos .ap-ditems .ap-row{padding-top:7px;padding-bottom:7px}#askpos .ap-list.ap-ditems{margin:6px 0;max-height:30vh}#askpos .ap-warn{margin:6px 0;padding:7px 12px}}' +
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

  /* ---------- the chat (Dec 26 2026): the box keeps what was asked and what came of it, so you can go on from there ----------
     P.log = [{q: the sentence, a: one line about the outcome, cls}], newest last, for the person signed in; another sign-in starts empty.
     The last few lines also go to the AI with the next sentence (callAI), so a correction or “make it $8.99” is understood. */
  var MAX_LOG = 20;
  function sumView(v) {
    if (!v) return null;
    if (v.type === 'done') return { cls: 'ok', a: (v.title || 'Done: ' + v.n + (v.n === 1 ? ' item' : ' items') + ' changed') + (v.rows && v.rows.length ? ' (' + v.rows.join(', ') + (v.more ? ' and ' + v.more + ' more' : '') + ')' : v.title && v.hint ? ' · ' + String(v.hint).split('. ')[0] : '') };
    if (v.type === 'msg') return v.text || v.cls === 'ok' || /^Cancelled/.test(v.reply || '') ? { cls: v.cls || '', a: String(v.reply || '') } : null;
    if (v.type === 'confirm' || v.type === 'deal' || v.type === 'stop' || v.type === 'which') return { cls: 'warn', a: 'Not saved: you went on before tapping Yes.' };
    if (v.type === 'clarify') return { cls: '', a: String(v.question || '') + ' (not answered)' };
    if (v.type === 'table') return { cls: '', a: (v.reply ? v.reply + ' ' : '') + v.title + (v.rows.length ? ' (' + v.rows.length + (v.rows.length === 1 ? ' line)' : ' lines)') : '') };
    if (v.type === 'specials') return { cls: '', a: 'Showed the specials running now.' };
    return null;
  }
  function keepTurn() {
    if (P.mode !== 'ask') return;
    var v = P.view, t = sumView(v); if (!t) return;
    P.log.push({ q: String(v.text || '').slice(0, 300), a: t.a.slice(0, 300), cls: t.cls }); if (P.log.length > MAX_LOG) P.log = P.log.slice(-MAX_LOG);
  }
  function logHtml() {
    if (P.mode !== 'ask' || !P.log.length || /^(listening|writing)$/.test(P.view.type) || P.view.type.indexOf('inv-') === 0) return '';
    return '<div class="ap-log"><div class="ap-logtop"><span>Earlier in this chat</span><button class="ap-small" data-ap="clearlog">Clear chat</button></div>' + P.log.map(function (t) {
      return '<div class="ap-turn">' + (t.q ? '<div class="ap-said ap-old">\u201c' + esc(t.q) + '\u201d</div>' : '') + '<div class="ap-res ' + (t.cls || '') + '">' + (t.cls === 'ok' ? '\u2713 ' : '') + esc(t.a) + '</div></div>';
    }).join('') + '</div>';
  }
  function bodyHtml() { return logHtml() + '<div class="ap-now">' + viewHtml() + '</div>'; }
  function setView(v) { P.view = v; P.toNow = true; draw(); }
  function viewHtml() {
    var v = P.view, said = v.text ? '<div class="ap-said">' + (P.spoken ? 'I heard: ' : '') + '\u201c' + esc(v.text) + '\u201d</div>' : '';
    if (v.type === 'listening') return '<div class="ap-voice"><div class="ap-listen">\ud83c\udfa4 Listening\u2026</div><div class="ap-level"><i></i></div><div class="ap-clock">0:00</div>' +
      '<p class="ap-hint">Say it, then stop talking or tap Stop. For example: \u201cCoke, two for five dollars, through Sunday.\u201d</p><div class="ap-btns"><button class="ap-yes ap-done" data-ap="stopmic">\u25a0 Stop</button><button class="ap-no" data-ap="novoice">Cancel</button></div></div>';
    if (v.type === 'writing') return '<div class="ap-voice"><div class="ap-listen">Writing it down\u2026</div><p class="ap-hint">This takes a few seconds.' + (isWeb() ? '' : ' You can close this and keep selling.') + '</p><div class="ap-btns"><button class="ap-no" data-ap="novoice">Cancel</button></div></div>';
    if (v.type === 'intro' && P.log.length && P.mode === 'ask') return '<p class="ap-hint">Type or say the next thing. I remember what we just did, so you can say \u201cmake it $8.99 instead\u201d or \u201cstop that special\u201d.</p>';
    if (v.type === 'intro') {
      return '<p class="ap-hint">Type what you want in plain words (on a phone, tap the mic on your keyboard). I will show you what I understood, and nothing changes until you tap Yes.' +
        (canChange() ? '' : ' You can ask questions here. Only an Owner or a Manager can change things.') + (isWeb() ? '' : ' You can close this at any time and keep selling.') + '</p><div class="ap-ex">' +
        EXAMPLES.map(function (e, i) { return / for \$/.test(e) && !canDeal() ? '' : '<button class="ap-chip" data-ap="ex" data-i="' + i + '">' + esc(e) + '</button>'; }).join('') + '</div>';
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
      var big = P.spoken && np ? v.rows.filter(function (r) { return r.field === 'price'; }).map(function (r) { return $$(r.to); }).filter(function (x, i, a) { return a.indexOf(x) === i; }) : [];
      return said + (v.reply ? '<p class="ap-reply">' + esc(v.reply) + '</p>' : '') +
        (big.length ? '<div class="ap-deal ap-spoken"><div class="ap-kicker">Check the new price</div><div class="ap-big">' + big.slice(0, 4).join(' \u00b7 ') + (big.length > 4 ? ' \u2026' : '') + '</div></div>' : '') +
        '<div class="ap-tot"><b>' + v.rows.length + (v.rows.length === 1 ? ' change' : ' changes') + '</b>: ' + tot + (v.rows.length > 25 ? '. Scroll the list to see all ' + v.rows.length + '.' : '') + '</div>' +
        '<div class="ap-list">' + v.rows.map(function (r) { return '<div class="ap-row">' + rowText(r) + '</div>'; }).join('') + '</div>' +
        (v.notes || []).map(function (n) { return '<div class="ap-note">' + esc(n) + '</div>'; }).join('') +
        (v.allowed ? '<div class="ap-btns"><button class="ap-yes" data-ap="yes">Yes, change it</button><button class="ap-no" data-ap="cancel">Cancel</button></div>'
          : '<p class="ap-reply warn">' + (canChange() ? 'Your sign-in may not make these changes (prices need \u201cAdd and edit items\u201d, stock needs \u201cAdd / adjust inventory\u201d), so I can\u2019t apply them.' : 'Only an Owner or a Manager can make these changes, so I can\u2019t apply them for you.') + '</p><div class="ap-btns"><button class="ap-no" data-ap="cancel">OK</button></div>');
    }
    if (v.type === 'which' || v.type === 'deal' || v.type === 'stop' || v.type === 'specials') return dealHtml(v, said);
    if (v.type === 'done') {
      return '<p class="ap-ok">' + esc(v.title || 'Done: ' + v.n + (v.n === 1 ? ' item' : ' items') + ' changed') + '</p><p class="ap-hint">' + esc(v.hint || 'The change is saved and will reach your registers like a normal edit. Each one is noted in the stock log as \u201cvia Ask Store POS\u201d.') + '</p>' +
        '<div class="ap-btns">' + (P.undo ? '<button class="ap-undo" data-ap="undo">Undo</button>' : '') + '<button class="ap-no" data-ap="again">Ask something else</button></div>' +
        (P.undo ? '<p class="ap-hint" style="margin-top:10px">Undo works for 10 minutes, or until you close this window.</p>' : '');
    }
    return '';
  }
  function draw() {
    var el = document.getElementById('askpos'); if (!el) return;
    var b = el.querySelector('.ap-body'); if (b) { b.innerHTML = bodyHtml(); if (P.toNow) { P.toNow = false; var now = b.querySelector('.ap-now'); if (now && P.log.length) b.scrollTop = Math.max(0, now.offsetTop - b.offsetTop - 6); } }
    var s = el.querySelector('.ap-send'); if (s) s.disabled = P.busy || !!P.rec;
    micUi();
  }
  // mode 'ask' (the sentence box) or 'invoice' (reading a vendor invoice: no sentence box)
  function shell(mode) {
    if (document.getElementById('askpos')) return null;
    ensureCss(); P.session++; P.busy = false; P.mode = mode;
    var title = mode === 'invoice' ? '\u2728 Read a vendor invoice' : '\u2728 Ask Store POS';
    var d = document.createElement('div'); d.id = 'askpos'; d.className = isWeb() ? '' : 'ap-reg'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', title.slice(2));
    d.innerHTML = '<div class="ap-box"><div class="ap-head"><b>' + title + '</b><span class="ap-gauge" hidden></span><button class="ap-x" data-ap="close" aria-label="Close">\u2715</button></div>' +
      '<div class="ap-body"></div>' + (mode === 'invoice' ? '' : '<div class="ap-in"><textarea id="ap_text" rows="2" maxlength="500" placeholder="Type what you want, for example: raise all Juul pods by 50 cents"></textarea><button class="ap-send" data-ap="send">Send</button></div><p class="ap-nomic" hidden>' + PLUG_IN + '</p>') + '</div>';
    document.body.appendChild(d); P.open = true; P.view = { type: 'intro' };
    // web back office: the app's own on-screen keyboard must not pop up, the phone's keyboard (with its mic) is used. A register keeps its own keyboard.
    if (isWeb()) d.addEventListener('focusin', function (e) { e.stopPropagation(); });
    d.addEventListener('click', function (e) {
      var t = e.target.closest('[data-ap]'); if (!t) { if (e.target === d && mode === 'ask') close(); return; }
      var a = t.dataset.ap, ta = document.getElementById('ap_text');
      if (a === 'close') close();
      else if (a === 'send') send(ta.value);
      else if (a === 'mic') listen();
      else if (a === 'stopmic') stopListening();
      else if (a === 'novoice') cancelVoice();
      else if (a === 'ex') { ta.value = EXAMPLES[+t.dataset.i]; ta.focus(); }
      else if (a === 'yes') { if (P.view.type === 'deal') doDeal(); else if (P.view.type === 'stop') doStop(); else doApply(); }
      else if (a === 'dall' || a === 'dnext' || a === 'dtick' || a === 'stick' || a === 'sstop') dealClick(a, t);
      else if (a === 'cancel') { setView({ type: 'msg', cls: '', text: P.view.text || '', reply: 'Cancelled. Nothing was changed.' }); }
      else if (a === 'clearlog') { P.log = []; P.lastDeal = null; draw(); }
      else if (a === 'undo') doUndo();
      else if (a === 'again') { keepTurn(); ta.value = ''; setView({ type: 'intro' }); ta.focus(); }
      else if (a === 'opt') pickOption(t.dataset.id);
      else if (a.indexOf('inv') === 0) invoiceClick(a, t);
    });
    if (mode === 'ask') scanGuard(d);
    d.addEventListener('change', invoiceChange);
    d.addEventListener('input', invoiceInput);
    if (mode === 'ask') d.querySelector('#ap_text').addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(e.target.value); } if (e.key === 'Escape') close(); });
    return d;
  }
  /* ---------- how busy the AI computer is (Dec 26 2026): a small chip in the title bar, asked every few seconds while the box is open ----------
     Four numbers from the server (cloud/src/pos-intent.js posLoad). No answer (old store PC, not linked, no internet) = no chip. Never in the way of a sale. */
  var GAUGE_MS = 6000;
  async function gaugeAsk() {
    try {
      if (isWeb()) { var r = await fetch('/api/tai/pos-load', { credentials: 'same-origin', headers: { 'x-ld': '1' } }); return r.ok ? await r.json() : null; }
      var x = await posAPI.askAI('load', {}); return x && x.status === 200 && x.json ? x.json : null;
    } catch (e) { return null; }
  }
  function gaugeDraw(d) {
    var el = document.querySelector('#askpos .ap-gauge'); if (!el) return;
    if (!d || typeof d !== 'object') { el.hidden = true; return; }
    var st = !d.online ? 'off' : d.state === 'full' ? 'full' : d.state === 'busy' ? 'busy' : 'free', w = +d.waiting || 0;
    el.hidden = false; el.className = 'ap-gauge ' + st; el.title = 'How busy the AI computer is';
    el.innerHTML = '<i></i>' + (st === 'off' ? 'AI is off' : st === 'free' ? 'AI ready' : st === 'busy' ? 'AI busy \u00b7 ' + (+d.busy || 1) + ' of ' + (+d.max || 3) : 'AI full' + (w ? ' \u00b7 ' + w + ' waiting' : ''));
  }
  function gaugeStart() {
    clearInterval(P.gaugeT); var my = P.session, go = function () { if (my !== P.session || !document.getElementById('askpos')) { clearInterval(P.gaugeT); return; } gaugeAsk().then(function (d) { if (my === P.session) gaugeDraw(d); }); };
    P.gaugeT = setInterval(go, GAUGE_MS); go();
  }
  function open(speak) {
    if (!S.user || !canAsk() || !shell('ask')) return;
    var who = String((S.user && (S.user.id || S.user.name)) || ''); if (P.logUser !== who) { P.log = []; P.logUser = who; P.lastDeal = null; }   // the chat is the signed-in person's own
    P.spoken = false; P.hasMic = undefined; P.toNow = true; draw(); gaugeStart();
    var at = P.session;
    // look for a microphone every time the box opens; the microphone button on the Register screen starts listening right away
    Promise.resolve(typeof micCheck === 'function' ? micCheck() : false).then(function (has) {
      if (at !== P.session) return;
      micChanged(has);
      if (speak && has) listen();
    });
    if (!speak) setTimeout(function () { try { var ta = document.getElementById('ap_text'); if (ta && !P.rec && (isWeb() || !S.settings || S.settings.osk !== 'on')) ta.focus(); } catch (e) { } }, 30);
    if (!isWeb()) {   // not linked: say how, before anyone types
      var my = P.session;
      viaRegister('status').then(function (r) { if (my === P.session && r.fail && P.view.type === 'intro') setView({ type: 'msg', cls: 'warn', reply: r.fail }); }, function () { });
    }
  }
  function close() {
    keepTurn(); clearInterval(P.gaugeT); P.gaugeT = null;   // what was on the screen stays in the chat for next time
    dropRecording(); P.voice = (P.voice || 0) + 1;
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
    if (l.choice !== 'item') return { cls: 'none', text: 'Not matched' };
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
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-askpos-open]'); if (b) { e.preventDefault(); open(!!b.getAttribute('data-askpos-mic')); } });
  window.AskPOS = { open: open, close: close, scanned: scanned, micChanged: micChanged, _rec: REC, candidates: candidates, buildChanges: buildChanges, invoice: openInvoice, matchLine: matchLine, answer: answer, _state: P };
  if (isWeb() && typeof render === 'function' && S && S.user) { try { render(); } catch (e) { /* the page draws it on the next change */ } }
  else if (isWeb() && typeof render === 'function') { setTimeout(function () { try { render(); } catch (e) { } }, 500); }
})();
