/* A pretend web back office for tests and pictures: the same window.posAPI the real web-shim.js gives index.html, with a made-up store
   ("Sample Smoke Shop") and made-up sales. Never real data. Set window.__FAKE = { role: 'owner' | 'manager' | 'cashier' | 'reports' } before this loads. */
(function () {
  var FK = window.__FAKE || {}, role = FK.role || 'owner', DAY = 864e5;
  var seed = 7; function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  var NAMES = [['Mint Ice 5000 Puffs', 'Disposables', 21.99, 11], ['Mango Blast 5000 Puffs', 'Disposables', 21.99, 11], ['Blue Razz 3500 Puffs', 'Disposables', 17.99, 8.5], ['Watermelon 2-pack Pods', 'Pods', 12.99, 6], ['Starter Kit Black', 'Devices', 29.99, 14], ['E-Liquid Strawberry 60ml', 'E-Liquid', 16.99, 7], ['E-Liquid Menthol 30ml', 'E-Liquid', 11.99, 5], ['Rolling Papers King', 'Papers', 2.49, 1], ['Rolling Papers 1 1/4', 'Papers', 1.99, 0.9], ['Lighter Clipper', 'Accessories', 1.99, 0.6], ['Glass Pipe 4in', 'Glass', 9.99, 3.5], ['Grinder 4-piece', 'Accessories', 12.99, 5], ['Energy Drink 16oz', 'Drinks', 3.49, 1.9], ['Bottled Water', 'Drinks', 1.49, 0.5], ['Sports Drink 20oz', 'Drinks', 2.29, 1.2], ['Potato Chips Large', 'Snacks', 3.29, 1.7], ['Gummy Bears', 'Snacks', 1.99, 0.9], ['Beef Jerky 3oz', 'Snacks', 6.99, 3.8], ['Cigar Singles', 'Tobacco', 2.99, 1.6], ['Pre-Rolled Cone 6pk', 'Papers', 5.99, 2.4], ['Charger USB-C', 'Accessories', 9.99, 3], ['Coil 5-pack', 'Devices', 14.99, 6.5], ['Stickers Pack', 'Accessories', 3.99, 1], ['Rolling Tray', 'Accessories', 14.99, 6], ['Butane Can', 'Accessories', 4.99, 2.1]];
  var products = NAMES.map(function (n, i) { var stock = i === 3 ? 2 : i === 6 ? 0 : i === 10 ? 3 : i === 21 ? 1 : i === 17 ? 4 : 8 + Math.floor(rnd() * 40); return { sku: String(100100 + i * 7), name: n[0], label: n[0], cat: n[1], price: n[2], cost: n[3], stock: stock, low: 5, taxes: [], promo: { on: false, days: [] } }; });
  var USERS = ['Sam', 'Dana', 'Priya'], orders = [], num = 1000, now = Date.now(), sod = new Date(now); sod.setHours(0, 0, 0, 0); var sodMs = sod.getTime();
  function makeDay(dayStart, upTo, count, scale) {
    for (var i = 0; i < count; i++) {
      var t = dayStart + (upTo - dayStart) * ((i + rnd() * 0.8) / count); if (t > upTo || t < dayStart) continue;
      var lines = [], sub = 0, nl = 1 + Math.floor(rnd() * 3);
      for (var k = 0; k < nl; k++) { var p = products[Math.floor(Math.pow(rnd(), 1.6) * products.length)], q = 1 + (rnd() < .2 ? 1 : 0), net = Math.round(p.price * q * scale * 100) / 100; sub += net; lines.push({ sku: p.sku, name: p.name, qty: q, price: p.price, disc: 0, net: net, cat: p.cat, cost: p.cost }); }
      var tax = Math.round(sub * 0.07 * 100) / 100, total = Math.round((sub + tax) * 100) / 100, cash = rnd() < 0.38, pay = cash ? [{ type: 'Cash', amount: Math.ceil(total) }] : [{ type: rnd() < .8 ? 'Credit' : 'Debit', amount: total, last4: String(1000 + Math.floor(rnd() * 8999)) }];
      orders.push({ id: 'o' + (++num), num: num, time: t, status: 'paid', user: USERS[Math.floor(rnd() * 3)], lines: lines, subtotal: sub, discount: 0, tax: tax, taxes: [{ name: 'Sales tax', amount: tax }], total: total, payments: pay, change: cash ? Math.round((Math.ceil(total) - total) * 100) / 100 : 0 });
    }
  }
  for (var d = 14; d >= 0; d--) { var ds = sodMs - d * DAY, dd = new Date(ds); dd.setDate(dd.getDate()); makeDay(ds, d === 0 ? now : ds + DAY - 1, d === 0 ? Math.max(14, Math.round(70 * (now - sodMs) / DAY)) : 62 + Math.floor(rnd() * 20), 1); }
  // two refunds today
  var rf = [[18.99, 'Sam'], [64.5, 'Dana']]; rf.forEach(function (r, i) { var t = sodMs + (now - sodMs) * (0.4 + i * 0.3); if (t > now) t = now - 60000; orders.push({ id: 'r' + i, num: ++num, time: t, status: 'refund', user: r[1], lines: [{ sku: products[0].sku, name: products[0].name, qty: -1, price: r[0], disc: 0, net: -r[0], cat: 'Disposables', cost: 11 }], subtotal: -r[0], discount: 0, tax: 0, taxes: [], total: -r[0], payments: [{ type: 'Credit', amount: -r[0] }], change: 0 }); });
  orders.sort(function (a, b) { return a.time - b.time; });
  var KV = { settings: { storeName: 'Sample Smoke Shop', categories: [] }, users: [], discounts: [], mixmatch: [], held: [], invlog: [], payouts: [{ id: 'p1', time: sodMs + 3600e3 * 10, amount: 40, reason: 'Vendor', type: 'Vendor payout', payee: 'Sample Distributing', user: 'Sam' }], invoices: [], fixedcosts: [], timeclock: [], vendors: [], porders: [], dellog: [] };
  var P = {}; products.forEach(function (p) { P[p.sku] = p; });
  var MEMBERS = { store: { id: 'store-sample', name: 'Sample Smoke Shop', pcSeen: now - 120000 }, members: [{ username: 'olivia', name: 'Olivia Owner', email: 'olivia@example.com', role: 'owner', isCreator: true, ready: true, lastLogin: new Date(now - 3600e3).toISOString() }, { username: 'maya', name: 'Maya Manager', email: 'maya@example.com', role: 'manager', ready: true, lastLogin: new Date(now - DAY).toISOString() }, { username: 'carl', name: 'Carl Cashier', email: 'carl@example.com', role: 'cashier', ready: true, lastLogin: new Date(now - 2 * DAY).toISOString() }, { username: 'rita', name: 'Rita Reports', email: 'rita@example.com', role: 'reports', ready: false, waiting: 'Waiting for Rita Reports to sign in once.', lastLogin: '' }], invites: [{ id: 'i1', email: 'newhire@example.com', role: 'cashier', expires: now + 6 * DAY }], devices: [{ name: 'Front counter', reg: 1, lastSeen: now - 60000 }] };
  function inRange(a, b) { return orders.filter(function (o) { return o.time >= a && o.time <= b; }); }
  var Q = {
    report: function (a, b) {
      var R = { n: 0, refN: 0, refunds: 0, gross: 0, disc: 0, tax: 0, total: 0, tend: {}, cats: {}, items: {}, taxes: {}, cost: 0 };
      inRange(a, b).forEach(function (o) { if (o.status === 'void') return; if (o.status === 'refund') { R.refN++; R.refunds += o.total; } else R.n++; R.gross += o.subtotal; R.disc += o.discount; R.tax += o.tax; R.total += o.total; o.payments.forEach(function (p) { R.tend[p.type] = (R.tend[p.type] || 0) + p.amount; }); if (o.change) R.tend.Cash = (R.tend.Cash || 0) - o.change; o.taxes.forEach(function (t) { R.taxes[t.name] = (R.taxes[t.name] || 0) + t.amount; });
        o.lines.forEach(function (l) { var c = l.cat || 'Other', k = R.cats[c] = R.cats[c] || { qty: 0, sales: 0, cost: 0 }; k.qty += l.qty; k.sales += l.net; k.cost += l.cost * l.qty; R.cost += l.cost * l.qty; var key = l.sku + '|' + l.name, it = R.items[key] = R.items[key] || { sku: l.sku, name: l.name, cat: l.cat, qty: 0, sales: 0, cost: 0 }; it.qty += l.qty; it.sales += l.net; it.cost += l.cost * l.qty; }); });
      R.net = R.gross - R.disc; return R;
    },
    ordersQuery: function (o) { var q = String(o.q || '').trim().toUpperCase(), list = inRange(o.a, o.b); if (/^\d{1,7}$/.test(q)) list = orders.filter(function (x) { return x.num === Number(q); }); else if (q) list = list.filter(function (x) { return JSON.stringify(x).toUpperCase().indexOf(q) >= 0; }); if (Array.isArray(o.status) && o.status.length) list = list.filter(function (x) { return o.status.indexOf(x.status) >= 0; }); list = list.slice().sort(function (x, y) { return y.time - x.time; }); return { count: list.length, total: list.reduce(function (s, x) { return s + x.total; }, 0), rows: list.slice(0, o.limit || 400), item: null, local: true }; }
  };
  var puts = []; var cbs = [];
  window.__FAKE_STATE = { products: P, kv: KV, puts: puts, orders: orders };
  var ok = function (v) { return Promise.resolve(v); };
  window.posAPI = {
    isDesktop: true, isAndroid: false, isWeb: FK.web !== false,
    db: function (op, store, a, b) {
      if (op === 'all') return ok(store === 'products' ? products.slice() : store === 'orders' ? orders.slice() : []);
      if (op === 'get') return ok(a === 'cart' ? undefined : KV[a]);
      if (op === 'put') { puts.push([store, a]); if (store === 'products') P[a.sku] = a; if (store === 'kv') KV[b] = a; return ok(true); }
      return ok(true);
    },
    firstRunData: function () { return ok(null); },
    ordersQuery: function (o) { return ok(Q.ordersQuery(o)); }, orderGet: function (id) { return ok(orders.find(function (o) { return o.id === id; })); },
    report: function (a, b) { return ok(Q.report(a, b)); }, reportDaily: function () { return ok({}); }, itemMonthly: function () { return ok({ cur: [], prev: [] }); },
    stats: function () { return ok({ orders: orders.length, firstOrder: orders[0].time, products: products.length, history: { finished: true } }); }, historyState: function () { return ok({ running: false, finished: true }); }, onHistory: function () { },
    getConfig: function () { return ok({ appVersion: 'test', platform: 'web', drawerMode: 'none', paper: 80, cols: 48 }); }, setConfig: function () { return ok({}); },
    printers: function () { return ok([]); }, comPorts: function () { return ok([]); }, scannerState: function () { return ok({ status: 'off' }); }, onScan: function () { }, onScannerState: function () { },
    licenseState: function () { return ok({ status: 'licensed', locked: false, free: true }); }, checkUpdate: function () { return ok({ ok: true }); }, onUpdateAvailable: function () { },
    onSync: function (f) { cbs.push(f); }, onLink: function () { }, onLan: function () { },
    linkState: function () { return ok({ acct: true, linked: true, ready: true, online: true, store: 'Sample Smoke Shop', pending: 0 }); }, linkSyncNow: function () { return ok({}); }, lanState: function () { return ok({}); },
    acctInfo: function () { return ok({ user: role + '1', name: ({ owner: 'Olivia Owner', manager: 'Maya Manager', cashier: 'Carl Cashier', reports: 'Rita Reports' })[role], role: role, storeId: 'store-sample', store: 'Sample Smoke Shop' }); },
    acctMembers: function () { return ok(MEMBERS); }, acctInvite: function () { return ok({}); }, acctRole: function () { return ok({}); }, acctRemove: function () { return ok({}); }, acctCancelInvite: function () { return ok({}); },
    unlink: function () { return ok({ ok: true }); }, print: function () { return ok({}); }, rawPrint: function () { return ok({}); }, openDrawer: function () { return ok({ ok: false }); }
  };
  if (FK.app) window.PosAndroid = { getPushToken: function () { return 'tok_sample_phone_0000000000000000'; }, getVersion: function () { return '1.0.0'; } };
  // push calls the page makes: answer from memory, never the network
  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (u, init) {
    u = String(u); var json = function (o, s) { return Promise.resolve({ ok: (s || 200) < 300, status: s || 200, json: function () { return Promise.resolve(o); } }); };
    if (u.indexOf('/api/pos/push/prefs') >= 0) return json({ ok: true, prefs: window.__PREFS = window.__PREFS || { eod: true, eodHour: 21, low: true, refund: true, refundOver: 50, nosale: false }, ready: FK.pushReady !== false, phones: FK.phones == null ? 1 : FK.phones });
    if (u.indexOf('/api/pos/push/') >= 0) return json({ ok: true, ready: true, phones: 1, sent: 1 });
    return realFetch ? realFetch(u, init) : json({}, 404);
  };
})();
