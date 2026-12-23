// Run:  node --test cloud/test/rest-office-page.test.mjs
// Pictures (made-up numbers): PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node cloud/test/rest-office-page.test.mjs --shots <folder>
// The restaurant back office page (cloud/site/restaurant/office) in a pretend browser with pretend answers of /api/rest/me and /api/rest/totals.
// Three made-up restaurants; nothing here is shipped in the page.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
const need = createRequire('/opt/npm-tools/node_modules/');
const { JSDOM } = need('jsdom');
const DIR = new URL('../site/restaurant/office/', import.meta.url), read = f => fs.readFileSync(new URL(f, DIR), 'utf8');
const NOW = Date.parse('2026-12-23T19:20:00Z');   // Wed Dec 23, 2:20 PM in New York, 11:20 AM in Los Angeles

/* ---------- the pretend server ---------- */
const iso = n => new Date(n).toISOString().slice(0, 10), add = (d, n) => iso(Date.parse(d + 'T00:00:00Z') + n * 864e5);
const r2 = n => Math.round(n * 100) / 100;
function rand(seed) { let x = seed >>> 0; return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296); }
const MENU = [['Smash burger', 'Burgers', 13.5, 9], ['Chicken sandwich', 'Burgers', 12.75, 6], ['Loaded fries', 'Sides', 7.25, 8], ['Onion rings', 'Sides', 6.5, 4], ['Caesar salad', 'Salads', 11, 4], ['Margherita pizza', 'Pizza', 15.5, 7], ['Pepperoni pizza', 'Pizza', 17, 6], ['Iced tea', 'Drinks', 3.5, 11], ['Lemonade', 'Drinks', 4.25, 6], ['House red, glass', 'Wine and beer', 9, 4], ['Draft lager', 'Wine and beer', 7, 7], ['Cheesecake', 'Desserts', 8, 3]];
const SHAPE = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 5, 10, 8, 3, 2, 4, 9, 13, 11, 6, 2, 0, 0];
function makeDay(day, seed, size, until = 24) {
  const r = rand(seed * 7919 + Number(day.replace(/-/g, ''))), wd = new Date(day + 'T00:00:00Z').getUTCDay(), busy = [1.05, .7, .75, .85, 1, 1.45, 1.55][wd] * size * (.9 + r() * .2);
  const hours = SHAPE.map((s, i) => i < until ? r2(s * busy * 34 * (.8 + r() * .4)) : 0), sales = r2(hours.reduce((a, b) => a + b, 0)), orders = Math.round(sales / (31 + r() * 6));
  const w = MENU.map(m => m[3] * (.7 + r() * .6)), W = w.reduce((a, b) => a + b, 0), top = MENU.map((m, i) => ({ name: m[0], qty: Math.round(sales * w[i] / W / m[2]), net: r2(sales * w[i] / W) })).sort((a, b) => b.net - a.net), cats = {};
  for (const t of top) { const c = MENU.find(m => m[0] === t.name)[1]; cats[c] = cats[c] || { qty: 0, net: 0 }; cats[c].qty += t.qty; cats[c].net = r2(cats[c].net + t.net); }
  const tax = r2(sales * .07), tips = r2(sales * (.13 + r() * .05)), all = sales + tax + tips, card = r2(all * .71), gift = r2(all * .04), d = r2(sales * .58), ta = r2(sales * .27);
  return { day, orders, guests: Math.round(orders * 1.9), sales, tax, tips, charges: 0, discounts: r2(sales * .03 * r()), refunds: { n: r() > .6 ? 1 : 0, amount: 0 }, voids: 1, pay: { Card: card, Cash: r2(all - card - gift), 'Gift card': gift }, types: { dineIn: { n: Math.round(orders * .5), sales: d }, takeaway: { n: Math.round(orders * .32), sales: ta }, delivery: { n: orders - Math.round(orders * .5) - Math.round(orders * .32), sales: r2(sales - d - ta) } }, hours, cats, top };
}
function world() {
  const place = (id, name, tz, seen, x) => ({ id, name, role: 'owner', status: 'active', linked: true, seen, ver: '1.0.0', devName: 'Counter', tz, ...x });
  const places = [place('a1', 'Main St Grill', 'America/New_York', NOW - 4 * 60e3), place('b2', 'Harbor Pizza', 'America/New_York', NOW - 70 * 60e3), place('c3', 'Sunset Corner', 'America/Los_Angeles', NOW - 9 * 60e3)];
  const days = {}; [['a1', 1, 1.15, 14], ['b2', 2, .8, 13], ['c3', 3, .95, 11]].forEach(([id, s, z, u]) => { days[id] = []; for (let d = add('2026-12-23', -399); d <= '2026-12-23'; d = add(d, 1)) { const x = makeDay(d, s, z, d === '2026-12-23' ? u : 24); if (x.refunds.n) x.refunds.amount = 12.5 * s; days[id].push(x); } });
  return { me: { on: true, asked: false, admin: false, canAdd: 'ask', places }, days };
}
const totals = (W, from, to) => ({ places: W.me.places.filter(p => p.status === 'active').map(p => ({ id: p.id, name: p.name, tz: p.tz, seen: p.seen, ...('totalsAt' in p ? { totalsAt: p.totalsAt } : {}), ...('dayStart' in p ? { dayStart: p.dayStart } : {}), days: (W.days[p.id] || []).filter(d => d.day >= from && d.day <= to) })) });

/* ---------- the pretend browser ---------- */
const wait = (n = 30) => new Promise(r => setTimeout(r, n));
const OPEN = [];   // closed after each test, so the page's own refresh timer stops
afterEach(() => { for (const w of OPEN.splice(0)) w.close(); });
async function page(W, o = {}) {
  const dom = new JSDOM(read('index.html'), { url: 'https://trivedipos.com/restaurant/office/', runScripts: 'outside-only' }), w = dom.window; OPEN.push(w); w.calls = []; w.went = '';
  w.Date.now = () => w.NOW; w.NOW = o.now || NOW; w.scrollTo = () => {}; w.__restGo = u => { w.went = u; };
  for (const [k, v] of Object.entries(o.store || {})) w.localStorage.setItem('rdo.' + k, v);
  w.fetch = async (u, op) => {
    w.calls.push(u); assert.equal(op.headers['x-ld'], '1'); assert.ok(!op.method || op.method === 'GET', 'the page only reads');
    const say = (status, body) => ({ status, ok: status < 400, json: async () => body }); const f = w.fail && w.fail(u); if (f) return f instanceof Error ? Promise.reject(f) : say(f[0], f[1]);
    if (o.status) return say(o.status, { error: o.error || 'Please sign in.' });
    const q = new URL(u, 'https://trivedipos.com'); if (q.pathname === '/api/rest/me') return say(200, structuredClone(W.me));
    assert.equal(q.pathname, '/api/rest/totals'); const a = q.searchParams.get('from'), b = q.searchParams.get('to'); assert.ok((Date.parse(b) - Date.parse(a)) / 864e5 < 400, 'never more than 400 days'); return say(200, structuredClone(totals(W, a, b)));
  };
  w.eval(read('app.js')); await wait(); w.R = w.RestOffice; return w;
}
const text = w => w.document.getElementById('main').textContent.replace(/\s+/g, ' ');
const go = async (w, p) => { w.document.querySelector('[data-p="' + p + '"]').click(); await wait(); };
const usd = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sum = (W, id, a, b, f = d => d.sales) => r2(W.days[id].filter(d => d.day >= a && d.day <= b).reduce((s, d) => s + f(d), 0));
const plain = x => JSON.parse(JSON.stringify(x));

if (process.argv.includes('--shots')) await shots(process.argv[process.argv.indexOf('--shots') + 1]);
else {
test('the page: own scripts only, the two addresses only, no made-up data inside', () => {
  const html = read('index.html'), js = read('app.js');
  assert.match(html, /script-src 'self';/); assert.ok(!/<script(?![^>]*src=)/.test(html)); assert.ok(!/ on[a-z]+="/.test(html + js));
  assert.deepEqual([...new Set(js.match(/api\('[a-z]+/g))], ["api('me", "api('totals"]);
  assert.ok(!/Main St|Harbor|Sunset/.test(html + js));
  assert.match(html, /about every 15 minutes/); assert.match(html, /menu, prices or staff from this page is not available yet/);
});

test('periods: weeks, months, leap day, new year and clock changes', async () => {
  const { range, todayIn } = (await page(world())).R, r = (p, t, c) => { const x = plain(range(p, t, c)); return [x.from, x.to, x.end, x.pf, x.pe, x.mode, x.cf, x.ct, x.cpf, x.cpe].join(' '); };
  assert.equal(r('today', '2026-01-01').slice(0, 54), '2026-01-01 2026-01-01 2026-01-01 2025-12-31 2025-12-31'); assert.equal(range('today', '2026-01-01').mode, 'started');
  assert.equal(r('yesterday', '2028-03-01'), '2028-02-29 2028-02-29 2028-02-29 2028-02-28 2028-02-28 full 2028-02-29 2028-02-29 2028-02-28 2028-02-28');
  assert.equal(r('week', '2026-12-23'), '2026-12-21 2026-12-23 2026-12-27 2026-12-14 2026-12-20 finished 2026-12-21 2026-12-22 2026-12-14 2026-12-15');
  assert.equal(range('week', '2026-12-21').mode, 'started'); assert.equal(range('week', '2026-12-27').from, '2026-12-21', 'Sunday ends the week');
  assert.equal(r('lastweek', '2027-01-02'), '2026-12-21 2026-12-27 2026-12-27 2026-12-14 2026-12-20 full 2026-12-21 2026-12-27 2026-12-14 2026-12-20');
  assert.equal(r('month', '2026-03-31'), '2026-03-01 2026-03-31 2026-03-31 2026-02-01 2026-02-28 finished 2026-03-01 2026-03-30 2026-02-01 2026-02-28');
  assert.equal(r('lastmonth', '2026-01-31'), '2025-12-01 2025-12-31 2025-12-31 2025-11-01 2025-11-30 full 2025-12-01 2025-12-31 2025-11-01 2025-11-30');
  // clock changes in 2026: Mar 8 (23 hours) and Nov 1 (25 hours); every day is there once
  assert.equal(range('week', '2026-03-10').pf, '2026-03-02'); assert.equal(range('month', '2026-11-30').n, 30); assert.equal(range('month', '2026-03-09').n, 9);
  assert.equal(r('custom', '2026-12-23', { from: '2026-11-01', to: '2026-11-02' }), '2026-11-01 2026-11-02 2026-11-02 2026-10-30 2026-10-31 full 2026-11-01 2026-11-02 2026-10-30 2026-10-31');
  assert.equal(range('custom', '2026-12-23', { from: '2026-12-20', to: '2027-02-01' }).to, '2026-12-23', 'never after today');
  assert.equal(range('custom', '2026-12-23', { from: '2025-12-01', to: '2026-11-30' }).mode, 'none', 'the days before are no longer kept');
  assert.equal(todayIn('America/New_York', Date.parse('2026-03-08T04:59:00Z')), '2026-03-07'); assert.equal(todayIn('America/New_York', Date.parse('2026-03-09T03:59:00Z')), '2026-03-08'); assert.equal(todayIn('America/New_York', Date.parse('2026-11-02T04:59:00Z')), '2026-11-01');
  assert.match(todayIn('Not/AZone', NOW), /^2026-12-2\d$/, 'an odd time zone never breaks the page');
});

test('sums are exact to the cent, broken fields count as nothing', async () => {
  const { sumDays, avg } = (await page(world())).R;
  const t = sumDays([{ day: '2026-12-01', orders: 1, sales: .1, refunds: { n: 1, amount: 5 }, pay: { Cash: .1, constructor: 2 }, cats: { ' Pizza ': { qty: 1, net: 1 } }, top: [{ name: 'Tea', qty: 1, net: 2 }] }, { day: '2026-12-02', orders: 2, sales: .2, pay: { cash: .2 }, cats: { pizza: { qty: 2, net: 2 } }, top: [{ name: 'tea', qty: 2, net: 4 }, null] }, { day: '2026-12-03', orders: 'x', sales: null, hours: 'no' }, { day: '2026-12-09', sales: 99 }], '2026-12-01', '2026-12-05');
  assert.equal(t.sales, 30); assert.equal(t.orders, 3); assert.equal(avg(t), 10); assert.equal(t.refunds, 500); assert.equal(t.n, 3);
  assert.equal(t.pay.get('cash').net, 30); assert.equal(t.pay.get('constructor').net, 200); assert.equal(t.cats.get('pizza').qty, 3); assert.equal(t.top.get('tea').net, 600);
});

test('all restaurants: totals, side by side, picker; one restaurant shows only its own', async () => {
  const W = world(), w = await page(W, { store: { period: 'lastweek' } }), d = w.document, ids = ['a1', 'b2', 'c3'], a = '2026-12-14', b = '2026-12-20';
  const all = ids.reduce((s, i) => s + sum(W, i, a, b), 0), was = ids.reduce((s, i) => s + sum(W, i, '2026-12-07', '2026-12-13'), 0);
  assert.equal(d.querySelector('.big').textContent, usd(r2(all))); assert.match(d.querySelector('.hero .d').textContent, new RegExp('was \\' + usd(r2(was)).replace(/\./g, '\\.')));
  assert.match(d.querySelector('.hero .chg').textContent, new RegExp((all >= was ? 'up ' : 'down ') + Math.round(Math.abs(all - was) / was * 100) + '%|no change'));
  assert.equal(d.querySelectorAll('.cmp tbody tr').length, 3); assert.equal(d.querySelector('.cmp tfoot .s').textContent, usd(r2(all)));
  const rows = [...d.querySelectorAll('.cmp tbody .s')].map(x => Number(x.textContent.replace(/[$,]/g, ''))); assert.deepEqual(rows, [...rows].sort((x, y) => y - x)); assert.equal(r2(rows.reduce((x, y) => x + y, 0)), r2(all));
  assert.equal(d.querySelectorAll('#c1 .slot').length, 7); assert.equal(d.querySelectorAll('.tile').length, 6);
  assert.deepEqual([...d.querySelectorAll('.types tbody th')].map(x => x.textContent), ['Dine in', 'Takeaway', 'Delivery']); assert.equal(d.querySelectorAll('.was').length, 7);
  await go(w, 'lastmonth'); assert.equal(d.querySelectorAll('.was').length, 0, 'a month is not marked day by day: its weekdays do not line up'); await go(w, 'lastweek');
  const cards = h => [...d.querySelectorAll('.card')].find(c => c.querySelector('h2').textContent.startsWith(h)), qty = {}; for (const i of ids) for (const x of W.days[i]) if (x.day >= a && x.day <= b) for (const y of x.top) qty[y.name] = (qty[y.name] || 0) + y.qty;
  const sold = [...cards('Most sold items').querySelectorAll('.am')].map(x => Number(x.textContent.replace(/[^\d]/g, ''))); assert.deepEqual(sold, Object.values(qty).sort((x, y) => y - x).slice(0, 8), 'most sold first, by how many'); assert.match(cards('Most sold items').querySelector('.sb').textContent, /^\$/);
  for (const c of ['Dine in', 'How guests paid']) { assert.ok(!cards(c).textContent.includes('%'), 'no shares that would have to add up to Sales'); assert.match(cards(c).textContent, /can differ from Sales/); }
  assert.match(text(w), /dine-in guests/); assert.match(d.querySelector('.hero h2').textContent, /with tax and charges, no tips/); assert.match(d.getElementById('about').textContent, /late refund lowers the day its bill was paid/); assert.ok(!/tables are still open/.test(text(w)));
  const calls = w.calls.length; d.querySelector('[data-place="b2"]').click(); await wait();
  assert.equal(w.calls.length, calls, 'no new question to the server'); assert.equal(d.querySelector('.big').textContent, usd(sum(W, 'b2', a, b))); assert.equal(d.querySelector('.cmp'), null); assert.equal(d.getElementById('place').value, 'b2');
  assert.equal(d.querySelectorAll('.tile .v')[1].textContent, usd(r2(Math.round(sum(W, 'b2', a, b) * 100 / sum(W, 'b2', a, b, x => x.orders)) / 100)));
  assert.equal((await page(W, { store: { place: 'b2', period: 'lastweek' } })).document.getElementById('place').value, 'b2', 'remembered');
});

test('each restaurant has its own "today", and an unfinished day gets no arrows', async () => {
  const W = world(), now = Date.parse('2026-12-24T06:30:00Z');   // 1:30 AM on the 24th in New York, still 10:30 PM on the 23rd in Los Angeles
  W.days.a1.push(makeDay('2026-12-24', 1, 1, 24)); const w = await page(W, { now, store: { period: 'today' } }), d = w.document;
  assert.equal(d.querySelector('.big').textContent, usd(r2(sum(W, 'a1', '2026-12-24', '2026-12-24') + sum(W, 'c3', '2026-12-23', '2026-12-23'))));
  assert.match(text(w), /follows its own local day/); assert.equal(d.querySelector('.hero .chg'), null); assert.match(d.querySelector('.hero .d').textContent, /^Yesterday \$/); assert.match(text(w), /still going/);
  await go(w, 'week'); assert.match(text(w), /finished days only/); assert.ok(d.querySelector('.hero .chg'));
});

test('a business day that starts at 4 AM: "Today" after midnight, clock changes, the order of the hours', async () => {
  const { bizDay } = (await page(world())).R, ny = (s, d) => bizDay('America/New_York', Date.parse(s), d);
  assert.equal(ny('2026-12-24T06:30:00Z', 240), '2026-12-23'); assert.equal(ny('2026-12-24T08:59:00Z', 240), '2026-12-23'); assert.equal(ny('2026-12-24T09:00:00Z', 240), '2026-12-24');
  assert.equal(ny('2026-03-08T07:59:00Z', 240), '2026-03-07', '3:59 AM on the short night'); assert.equal(ny('2026-03-08T08:01:00Z', 240), '2026-03-08', '4:01 AM on the short night');
  assert.equal(ny('2026-11-01T08:59:00Z', 240), '2026-10-31', '3:59 AM on the long night'); assert.equal(ny('2026-11-01T09:01:00Z', 240), '2026-11-01', '4:01 AM on the long night');
  for (const bad of [undefined, null, 'x', -5, 9999, 0]) assert.equal(ny('2026-12-24T06:30:00Z', bad), '2026-12-24');
  const W = world(), now = Date.parse('2026-12-24T06:30:00Z'); W.me.places = [{ ...W.me.places[0], dayStart: 240 }]; const t = W.days.a1.at(-1); t.hours = Array(24).fill(0); Object.assign(t.hours, { 18: 50, 23: 30, 0: 20, 1: 10 });
  const w = await page(W, { now, store: { period: 'today' } }), d = w.document; assert.equal(d.querySelector('.big').textContent, usd(t.sales)); assert.match(d.querySelector('.when').textContent, /Wed, Dec 23/);
  const when = [...d.querySelectorAll('#c1t tbody th')].map(x => x.textContent); assert.ok(when.indexOf('11 PM to 12 AM') >= 0 && when.indexOf('1 to 2 AM') > when.indexOf('11 PM to 12 AM'), when.join('; '));
  assert.match(text(w), /Reads low while tables are still open/);
});

test('"last numbers" is the time of the last numbers, not of the last sign of life', async () => {
  const W = world(), one = x => { W.me.places = [{ ...W.me.places[0], seen: NOW - 60e3, ...x }]; };
  one({ totalsAt: NOW - 2 * 36e5 }); let w = await page(W); assert.match(text(w), /hasn't sent numbers since 12:20 PM\. Its counter PC is on/); assert.match(text(w), /Last numbers 12:20 PM/);
  one({ totalsAt: NOW - 2 * 36e5, seen: NOW - 2 * 36e5 }); assert.match(text(await page(W)), /normal when its counter PC is switched off/);
  one({ totalsAt: NOW - 6 * 60e3 }); w = await page(W); assert.ok(!/hasn't sent/.test(text(w))); assert.match(text(w), /Last numbers 6 min ago/);
  one({ role: 'reports', linked: false, seen: 0, totalsAt: NOW - 6 * 60e3 }); w = await page(W); await go(w, 'lastmonth'); assert.match(text(w), /Last numbers 6 min ago/);
  one({ totalsAt: null }); W.days.a1 = []; w = await page(W); assert.ok(!/Last numbers|hasn't sent/.test(text(w))); assert.match(text(w), /No numbers for today yet/);
});

test('a restaurant with nothing in the days before is left out of the arrows, and named', async () => {
  const W = world(); W.days.b2 = W.days.b2.filter(d => d.day >= '2026-12-14'); const w = await page(W, { store: { period: 'lastweek' } }), d = w.document;
  assert.match(text(w), /Left out of the arrows, because one side has no numbers: Harbor Pizza/);
  assert.match(d.querySelector('.hero .d').textContent, new RegExp('was \\' + usd(r2(sum(W, 'a1', '2026-12-07', '2026-12-13') + sum(W, 'c3', '2026-12-07', '2026-12-13'))).replace(/\./g, '\\.')));
  assert.match([...d.querySelectorAll('.cmp tbody tr')].find(r => /Harbor/.test(r.textContent)).textContent, /none before/);
});

test('a PC that went quiet is named with its own local time', async () => {
  const W = world(); W.me.places[2].seen = NOW - 3 * 36e5; let w = await page(W); assert.match(text(w), /Harbor Pizza hasn't sent numbers since 1:10 PM ET/); assert.match(text(w), /Sunset Corner hasn't sent numbers since 8:20 AM PT/); assert.ok(!/Main St Grill hasn't/.test(text(w)));
  W.me.places[1].seen = new Date(NOW - 26 * 36e5).toISOString(); w = await page(W); assert.match(text(w), /Harbor Pizza hasn't sent numbers since yesterday 12:20 PM ET/);
});

test('names are shown as text, never as page code', async () => {
  const W = world(), evil = '<img src=x onerror=alert(1)>"\'&'; W.me.places[0].name = evil; const t = W.days.a1.at(-1); t.top[0].name = evil; t.cats = { [evil]: { qty: 1, net: 5 } }; t.pay = { [evil]: 5 };
  for (const place of ['all', 'a1']) { const w = await page(W, { store: { place, period: 'today' } }), d = w.document; assert.equal(d.querySelectorAll('img, [onerror]').length, 0); assert.ok(text(w).includes(evil)); d.getElementById('c1').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'End' })); assert.equal(d.querySelectorAll('img').length, 0); }
});

test('no access, waiting, nothing connected, no numbers, signed out, server trouble', async () => {
  const me = x => ({ me: { on: false, asked: false, admin: false, canAdd: 'no', places: [], ...x }, days: {} }), P = x => ({ id: 'z', name: 'New Place', role: 'owner', status: 'active', linked: false, seen: null, tz: null, ...x });
  let w = await page(me({})); assert.match(text(w), /not on for your login/); assert.equal(w.document.querySelector('.btn.pri').getAttribute('href'), '/account#restaurant'); assert.ok(!w.calls.some(c => /totals/.test(c)));
  assert.match(text(await page(me({ asked: true }))), /request has been sent/); assert.match(text(await page(me({ on: true, canAdd: 'yes' }))), /Add your first restaurant/);
  assert.match(text(await page(me({ on: true, places: [P({ status: 'pending' })] }))), /New Place has to be approved/); assert.match(text(await page(me({ on: true, places: [P({ status: 'off' })] }))), /Nothing has been deleted/);
  w = await page(me({ on: true, places: [P({})] })); assert.match(text(w), /No counter PC is connected yet.*pick New Place/); assert.ok(w.document.getElementById('csv').disabled);
  assert.match(text(await page(me({ on: true, places: [P({ linked: true, seen: NOW - 1000 })] }))), /No numbers for today yet.*about every 15 minutes/);
  assert.match(text(await page(me({ places: [P({ role: 'reports', linked: true, seen: NOW })] }))), /No numbers for today yet/, 'a helper without the product still sees his restaurant');
  w = await page(me({}), { status: 401 }); assert.equal(w.went, '/signin?next=/restaurant/office/');
  w = await page(me({}), { status: 500, error: 'The server is <b>busy</b>.' }); assert.match(text(w), /The server is <b>busy<\/b>\./); assert.ok(w.document.getElementById('again'));
  w = await page(world()); const big = w.document.querySelector('.big').textContent; w.fail = () => new Error('Failed to fetch'); w.document.getElementById('refresh').click(); await wait(); assert.match(text(w), /No connection just now.*numbers from/); assert.equal(w.document.querySelector('.big').textContent, big, 'the old numbers stay');
  const dates = w.document.querySelector('.when').textContent; w.fail = u => /totals/.test(u) && [400, { error: 'That is too much at once. Pick a shorter time.' }]; await go(w, 'lastmonth'); assert.match(text(w), /too much at once/); assert.equal(w.document.querySelector('[data-p="today"]').getAttribute('aria-pressed'), 'true'); assert.equal(w.document.querySelector('.when').textContent, dates, 'never old numbers under a new date');
});

test('a reports-only login: the PC is not shown, and it is never told to connect one', async () => {
  const W = world(); W.me.places = [{ ...W.me.places[0], role: 'reports', linked: false, seen: 0 }]; const at = NOW - 5 * 60e3; let w = await page(W, { store: { period: 'today' } }); assert.ok(w.document.querySelector('.big'), 'numbers without a PC status'); assert.ok(!/connect/i.test(text(w)));
  W.me.places[0].seen = at; w = await page(W, { store: { period: 'today' } }); assert.match(text(w), /Last numbers 5 min ago/); await go(w, 'lastmonth'); assert.ok(!/hasn't sent|Last numbers|connect/i.test(text(w)));
  W.days.a1 = []; W.me.places[0].seen = 0; w = await page(W); assert.ok(!/Connect your|No counter PC/.test(text(w))); assert.match(text(w), /No numbers for today yet/);
});

test('own dates: checks in plain words, then the numbers; long ranges by week', async () => {
  const W = world(), w = await page(W), d = w.document, set = async (a, b) => { d.getElementById('dF').value = a; d.getElementById('dT').value = b; d.getElementById('dates').dispatchEvent(new w.Event('submit', { cancelable: true })); await wait(); };
  await go(w, 'custom'); assert.ok(d.getElementById('dF')); const n = w.calls.length;
  await set('2026-12-10', '2026-12-01'); assert.match(d.getElementById('dE').textContent, /before the last/); await set('', '2026-12-01'); assert.match(d.getElementById('dE').textContent, /both dates/); await set('2024-01-01', '2026-12-01'); assert.match(d.getElementById('dE').textContent, /kept for 400 days/); assert.equal(w.calls.length, n);
  await set('2026-10-30', '2026-11-03'); assert.equal(d.querySelector('.big').textContent, usd(r2(['a1', 'b2', 'c3'].reduce((s, i) => s + sum(W, i, '2026-10-30', '2026-11-03'), 0)))); assert.equal(d.querySelectorAll('#c1 .slot').length, 5);
  await set('2025-12-01', '2026-12-20'); assert.match(d.querySelector('.when').textContent, /Dec 1, 2025 to Dec 20, 2026/); assert.match(text(w), /Nothing is compared/); assert.match(d.querySelector('.ht').textContent, /By week/); assert.equal(d.querySelector('.big').textContent, usd(r2(['a1', 'b2', 'c3'].reduce((s, i) => s + sum(W, i, '2025-12-01', '2026-12-20'), 0)))); assert.equal(d.querySelector('.hero .chg'), null);
});

test('CSV: the same totals, and a name can never become a formula', async () => {
  const W = world(); W.me.places[0].name = '=HYPERLINK("x")'; const w = await page(W, { store: { period: 'lastweek' } }); let blob = null, name = '';
  w.URL.createObjectURL = b => { blob = b; return 'blob:x'; }; w.URL.revokeObjectURL = () => {}; w.HTMLAnchorElement.prototype.click = function () { name = this.download; }; w.document.getElementById('csv').click();
  const t = await new Promise(r => { const f = new w.FileReader(); f.onload = () => r(f.result); f.readAsText(blob); });
  assert.equal(name, 'All restaurants 2026-12-14 to 2026-12-20.csv'); assert.ok(t.includes('"\'=HYPERLINK(""x"")"')); const all = r2(['a1', 'b2', 'c3'].reduce((s, i) => s + sum(W, i, '2026-12-14', '2026-12-20'), 0));
  assert.ok(t.includes('"All restaurants","' + all.toFixed(2) + '"')); assert.equal(t.split('\r\n').filter(l => /^"2026-12-1\d|^"2026-12-20/.test(l)).length, 21);
});

test('keyboard and screen reader: the chart reads out, everything has a name', async () => {
  const w = await page(world(), { store: { period: 'lastweek' } }), d = w.document, c = d.getElementById('c1');
  c.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Home', cancelable: true })); assert.match(d.getElementById('say').textContent, /^Mon, Dec 14: \$[\d,.]+, \d+ orders\. on Mon, Dec 7: \$/);
  c.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', cancelable: true })); assert.ok(c.querySelector('.tip').hidden);
  assert.equal(d.querySelectorAll('h1').length, 1); assert.equal(c.closest('.card').querySelectorAll('.asTable tbody tr').length, 7);
  for (const b of d.querySelectorAll('main button, main select')) assert.ok(b.textContent.trim() || b.closest('label'), 'no button without a name'); assert.equal(d.querySelector('[data-p="lastweek"]').getAttribute('aria-pressed'), 'true');
});
}

/* ---------- pictures with a real browser, still made-up numbers ---------- */
async function shots(out) {
  const { chromium } = need('playwright'); fs.mkdirSync(out, { recursive: true }); let W = world();
  const S = new URL('../site/', import.meta.url), TYPE = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2' };
  const srv = http.createServer((q, s) => {
    const u = new URL(q.url, 'http://x'), js = o => { s.setHeader('content-type', 'application/json'); s.end(JSON.stringify(o)); };
    if (u.pathname === '/api/rest/me') return js(W.me); if (u.pathname === '/api/rest/totals') return js(totals(W, u.searchParams.get('from'), u.searchParams.get('to')));
    const f = new URL('.' + (u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname), S); if (!fs.existsSync(f)) { s.statusCode = 404; return s.end('{}'); }
    s.setHeader('content-type', TYPE[f.pathname.split('.').pop()] || 'application/octet-stream'); s.end(fs.readFileSync(f));
  }); await new Promise(r => srv.listen(0, '127.0.0.1', r)); const url = 'http://127.0.0.1:' + srv.address().port + '/restaurant/office/';
  const b = await chromium.launch({ args: ['--no-sandbox'] });
  const shoot = async (name, size, store, o = {}) => {
    W = o.world || world(); const c = await b.newContext({ viewport: size, hasTouch: size.width < 500, deviceScaleFactor: size.width < 500 ? 2 : 1 }), p = await c.newPage(); p.on('pageerror', e => console.log('PAGE ERROR', name, e.message)); p.on('console', m => { if (/Content Security/.test(m.text())) console.log('CSP', m.text()); });
    await p.addInitScript(([n, st]) => { Date.now = () => n; for (const k in st) localStorage.setItem('rdo.' + k, st[k]); }, [NOW, store]); await p.goto(url); await p.waitForTimeout(500); if (o.act) { await o.act(p); await p.waitForTimeout(250); }
    const m = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('main button, main select, main input, main summary, main a, .top a')].filter(e => e.offsetParent && !e.closest('.notes') && e.getBoundingClientRect().height < 43.5).map(e => e.textContent.slice(0, 20)) })); console.log(name, JSON.stringify(m));
    if (o.pdf) await p.pdf({ path: out + '/' + name + '.pdf', format: 'Letter', landscape: true }); else await p.screenshot({ path: out + '/' + name + '.png', fullPage: !!o.full }); await c.close();
  };
  const pc = { width: 1366, height: 900 }, ph = { width: 400, height: 830 }, none = { me: { on: false, places: [] }, days: {} }, fresh1 = { me: { on: true, places: [{ id: 'n', name: 'New Place', status: 'active', role: 'owner', linked: false, seen: null, tz: null }] }, days: {} };
  await shoot('pc-all-week', pc, { period: 'week' }); await shoot('pc-all-week-full', pc, { period: 'week' }, { full: true }); await shoot('pc-one-today-full', pc, { period: 'today', place: 'a1' }, { full: true });
  await shoot('pc-all-lastmonth-hover', pc, { period: 'lastmonth' }, { act: p => p.locator('#c1 .slot').nth(12).hover() }); await shoot('pc-dates-year', pc, { period: 'custom', custom: '{"from":"2026-01-01","to":"2026-12-20"}' });
  await shoot('phone-all-week', ph, { period: 'week' }); await shoot('phone-all-week-full', ph, { period: 'week' }, { full: true }); await shoot('phone-one-month-full', ph, { period: 'month', place: 'c3' }, { full: true }); await shoot('phone-dates', ph, { period: 'custom', custom: '{"from":"2026-12-01","to":"2026-12-10"}' });
  await shoot('pc-no-access', pc, {}, { world: none }); await shoot('phone-no-pc', ph, {}, { world: fresh1 }); await shoot('print-all-lastweek', pc, { period: 'lastweek' }, { pdf: true });
  await b.close(); srv.close();
}
