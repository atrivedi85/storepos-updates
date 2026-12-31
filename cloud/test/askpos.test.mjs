// Run: node --import ./cloud/test/hooks.mjs --test cloud/test/askpos.test.mjs
// "Ask Store POS" (source/app/askpos.js) inside the REAL back office page (source/app/index.html) in jsdom, with a fake store and a pretend /api/tai/pos-intent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openPos, until, sleep, ITEMS } from './askpos-fake.mjs';

const ask = async (p, text) => { const d = p.w.document; d.querySelector('[data-askpos-open]').click(); d.querySelector('#ap_text').value = text; d.querySelector('[data-ap=send]').click(); };
const panel = p => p.w.document.querySelector('#askpos');
const txt = p => (panel(p) ? panel(p).textContent : '');
const prod = (p, sku) => p.store.products.get(sku);

test('button only for web mode and only with a signed-in person', async () => {
  const p = await openPos({ intent: async () => ({ status: 200, json: { reply: '', actions: [] } }) });
  assert.ok(p.w.document.querySelector('[data-askpos-open]'), 'button shown in the web back office');
  assert.ok(!/ASKPOS|\/\*/.test(p.w.document.querySelector('footer').textContent), 'no stray code text in the bar');
  p.close();
  // not web: the loader line never runs and askpos.js refuses (WEB false)
  const { indexHtml } = await import('./askpos-fake.mjs');
  assert.match(indexHtml, /if\(WEB\)\{const s=document\.createElement\('script'\);s\.src='askpos\.js'/);
});

test('candidates are capped at 300, hold only id/name/price/stock/cat, and no sales data goes out', async () => {
  const many = Array.from({ length: 500 }, (_, i) => ({ sku: 'J' + i, name: 'Juul Pods Flavor ' + i, price: 17.99, stock: i, cat: 'Juul Pods', cost: 9, secretNote: 'x', low: 5, taxes: [] }));
  let body;
  const p = await openPos({ items: many, intent: async b => { body = b; return { status: 200, json: { reply: 'ok', actions: [] } }; } });
  p.w.eval('S').orders = [{ id: 'o1', total: 99, customer: 'Secret Person' }]; p.w.eval('S').users.push({ id: 'u9', name: 'Employee', pin: '1234' });
  await ask(p, 'raise all Juul pods by 50 cents');
  assert.ok(await until(() => body));
  assert.equal(body.items.length, 300);
  for (const it of body.items) assert.deepEqual(Object.keys(it).sort(), ['cat', 'id', 'name', 'price', 'stock']);
  assert.deepEqual(Object.keys(body).sort(), ['cats', 'items', 'storeName', 'text']);
  const s = JSON.stringify(body); assert.ok(!/Secret Person|1234|Employee|secretNote|"cost"/.test(s));
  // the AI busy chip (Dec 26 2026) asks the server how busy the AI computer is: a GET with nothing in it. Apart from that, nothing else is sent anywhere.
  const load = p.calls.filter(c => c.url === '/api/tai/pos-load'); assert.ok(load.every(c => c.body === null), 'the busy chip sends nothing');
  assert.equal(p.calls.filter(c => c.url !== '/api/tai/pos-intent' && c.url !== '/api/tai/pos-load').length, 0, 'nothing else is sent anywhere');
  await until(() => !p.w.document.querySelector('.ap-dots'));
  p.close();
});

test('price card shows old and new, nothing saves until Yes; Cancel changes nothing', async () => {
  const p = await openPos({ intent: async () => ({ status: 200, json: { reply: 'I will change the price.', actions: [{ kind: 'price', ids: ['MRC'], set: 89.99 }] } }) });
  await ask(p, 'change the price of Marlboro Red carton to $89.99');
  assert.ok(await until(() => panel(p).querySelector('.ap-yes')));
  assert.match(txt(p), /Marlboro Red Carton\$85\.99 → \$89\.99/);
  assert.equal(prod(p, 'MRC').price, 85.99, 'not saved yet');
  panel(p).querySelector('[data-ap=cancel]').click();
  await sleep(50);
  assert.equal(prod(p, 'MRC').price, 85.99); assert.equal(p.saved.length, 0); assert.match(txt(p), /Cancelled/);
  p.close();
});

test('Yes saves through the normal item save (DB.put + synced list + stock log), Done shows, Undo restores', async () => {
  const p = await openPos({ intent: async () => ({ status: 200, json: { reply: 'ok', actions: [{ kind: 'price', ids: ['JP1', 'JP2', 'JP3', 'JP4', 'JP5', 'JP6'], add: 0.5 }] } }) });
  await ask(p, 'raise all Juul pods by 50 cents');
  assert.ok(await until(() => panel(p).querySelector('.ap-yes')));
  assert.match(txt(p), /6 changes/); assert.match(txt(p), /\$17\.99 → \$18\.49/);
  panel(p).querySelector('[data-ap=yes]').click();
  assert.ok(await until(() => /Done: 6 items changed/.test(txt(p))));
  for (const k of ['JP1', 'JP2', 'JP3', 'JP4', 'JP5', 'JP6']) assert.equal(prod(p, k).price, 18.49);
  assert.equal(p.w.findSku('JP1').price, 18.49, 'the open back office list is updated too');
  assert.equal(p.saved.filter(s => s.store === 'products').length, 6);
  const log = p.w.eval('S').invlog.filter(l => /via Ask Store POS/.test(l.reason));
  assert.equal(log.length, 6); assert.equal(log[0].user, 'Pat Owner'); assert.match(log[0].reason, /raise all Juul pods by 50 cents/);
  assert.ok(await until(() => p.saved.some(s => s.key === 'invlog')), 'stock log saved');
  panel(p).querySelector('[data-ap=undo]').click();
  assert.ok(await until(() => /Undone/.test(txt(p))));
  for (const k of ['JP1', 'JP2', 'JP3', 'JP4', 'JP5', 'JP6']) assert.equal(prod(p, k).price, 17.99);
  assert.equal(p.w.findSku('JP3').price, 17.99);
  p.close();
});

test('stock card, and rounding / negative prices are refused', async () => {
  const p = await openPos({ intent: async () => ({ status: 200, json: { reply: 'ok', actions: [{ kind: 'stock', ids: ['RB1'], add: 240, note: '20 cases' }, { kind: 'price', ids: ['CK1'], add: -5 }, { kind: 'price', ids: ['RB2'], set: 3.456 }] } }) });
  await ask(p, 'we got 20 cases of Red Bull, coke and red bull sugar free');
  assert.ok(await until(() => panel(p).querySelector('.ap-yes')));
  assert.match(txt(p), /stock 12 → 252/); assert.match(txt(p), /\$3\.49 → \$3\.46/); assert.match(txt(p), /below \$0\.00/);
  panel(p).querySelector('[data-ap=yes]').click();
  assert.ok(await until(() => /Done/.test(txt(p))));
  assert.equal(prod(p, 'RB1').stock, 252); assert.equal(prod(p, 'RB2').price, 3.46); assert.equal(prod(p, 'CK1').price, 1.5);
  p.close();
});

test('over 25 items: all are listed with the count', async () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ sku: 'J' + i, name: 'Juul Pods ' + i, price: 10, stock: 1, cat: 'Juul Pods' }));
  const p = await openPos({ items: many, intent: async b => ({ status: 200, json: { reply: 'ok', actions: [{ kind: 'price', ids: b.items.map(i => i.id), pct: 10 }] } }) });
  await ask(p, 'raise all juul pods by 10 percent');
  assert.ok(await until(() => panel(p).querySelector('.ap-yes')));
  assert.equal(panel(p).querySelectorAll('.ap-row').length, 40); assert.match(txt(p), /40 changes/); assert.match(txt(p), /\$10\.00 → \$11\.00/);
  p.close();
});

test('a Cashier cannot apply; reports-only cannot either', async () => {
  for (const role of ['cashier', 'reports']) {
    const p = await openPos({ user: { acctRole: role, name: 'Sam' }, intent: async () => ({ status: 200, json: { reply: 'ok', actions: [{ kind: 'price', ids: ['MRC'], set: 1 }] } }) });
    await ask(p, 'change the price of Marlboro Red carton to $1');
    assert.ok(await until(() => /can.t apply them/.test(txt(p))), role);
    assert.equal(panel(p).querySelector('[data-ap=yes]'), null); assert.equal(prod(p, 'MRC').price, 85.99); assert.equal(p.saved.length, 0);
    p.close();
  }
});

test('a cashier can still ask a question; best sellers come from the report data', async () => {
  const p = await openPos({ user: { acctRole: 'cashier', name: 'Sam' },
    report: () => ({ n: 3, items: { a: { name: 'Red Bull', qty: 9, sales: 31.41 }, b: { name: 'Coke Can', qty: 20, sales: 30 } }, tend: {} }),
    intent: async () => ({ status: 200, json: { reply: 'Here you go.', actions: [{ kind: 'question', ask: 'best_sellers', range: 'week' }] } }) });
  await ask(p, 'what sold most this week?');
  assert.ok(await until(() => /Best sellers this week/.test(txt(p))));
  const rows = [...panel(p).querySelectorAll('tbody tr')].map(r => r.textContent);
  assert.match(rows[0], /Coke Can.*20/); assert.match(rows[1], /Red Bull.*9/); assert.ok(!/\$/.test(rows.join(' ')), 'a cashier sees no money in best sellers (owner, Dec 21)');
  p.close();
});

test('a cashier gets no money totals; an owner does', async () => {
  const rep = () => ({ n: 3, net: 50, tax: 4, total: 54, items: {}, tend: { Cash: 54 } });
  const q = { status: 200, json: { reply: '', actions: [{ kind: 'question', ask: 'sales', range: 'today' }] } };
  const c = await openPos({ user: { acctRole: 'cashier', name: 'Sam' }, report: rep, intent: async () => q });
  await ask(c, 'what were sales today?');
  assert.ok(await until(() => /for an Owner, a Manager or a Reports login/.test(txt(c)))); assert.ok(!/54\.00/.test(txt(c))); c.close();
  const o = await openPos({ report: rep, intent: async () => q });
  await ask(o, 'what were sales today?');
  assert.ok(await until(() => /54\.00/.test(txt(o)))); o.close();
});

test('low stock answer uses the same rule as Reports', async () => {
  const p = await openPos({ intent: async () => ({ status: 200, json: { reply: '', actions: [{ kind: 'question', ask: 'low_stock', range: 'week' }] } }) });
  await ask(p, "what's low on stock?");
  assert.ok(await until(() => /Low on stock/.test(txt(p))));
  assert.match(txt(p), /Juul Pods Berry/); assert.ok(!/Coke Can/.test(txt(p)));
  p.close();
});

test('clarify shows options; tapping one asks again about just that item', async () => {
  let n = 0, last;
  const p = await openPos({ intent: async b => { last = b; return n++ === 0 ? { status: 200, json: { reply: '', actions: [{ kind: 'clarify', question: 'Which Marlboro?', options: ['MRC', 'MGC'] }] } }
    : { status: 200, json: { reply: 'ok', actions: [{ kind: 'price', ids: ['MGC'], set: 90 }] } }; } });
  await ask(p, 'change marlboro carton to $90');
  assert.ok(await until(() => panel(p).querySelectorAll('[data-ap=opt]').length === 2));
  assert.match(txt(p), /Which Marlboro\?/);
  panel(p).querySelector('[data-id=MGC]').click();
  assert.ok(await until(() => panel(p).querySelector('.ap-yes')));
  assert.deepEqual(last.items.map(i => i.id), ['MGC']); assert.match(txt(p), /\$85\.99 → \$90\.00/);
  p.close();
});

test('Mac off (503) and a network failure show a plain message and change nothing', async () => {
  let p = await openPos({ intent: async () => ({ status: 503, json: { error: 'mac off' } }) });
  await ask(p, 'raise all Juul pods by 50 cents');
  assert.ok(await until(() => /turned off right now/.test(txt(p))));
  assert.match(txt(p), /by hand/); assert.equal(p.saved.length, 0); p.close();
  p = await openPos({ intent: async () => { throw new Error('down'); } });
  await ask(p, 'raise all Juul pods by 50 cents');
  assert.ok(await until(() => /couldn.t reach the server/.test(txt(p)))); p.close();
});

test('an id the AI invents (not one we sent) is skipped', async () => {
  const p = await openPos({ intent: async () => ({ status: 200, json: { reply: 'ok', actions: [{ kind: 'price', ids: ['CK1'], set: 0.01 }] } }) });
  await ask(p, 'change the price of Marlboro Red carton to $89.99');
  assert.ok(await until(() => /Skipped/.test(txt(p))));
  assert.equal(panel(p).querySelector('[data-ap=yes]'), null); assert.equal(prod(p, 'CK1').price, 1.5);
  p.close();
});

test('no script errors happened', async () => {
  const p = await openPos({ intent: async () => ({ status: 200, json: { reply: '', actions: [] } }) });
  assert.deepEqual(p.errors, []); p.close();
});
