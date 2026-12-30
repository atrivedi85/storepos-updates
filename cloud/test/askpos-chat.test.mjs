// Run: node --import ./cloud/test/hooks.mjs --test cloud/test/askpos-chat.test.mjs
// Ask Store POS, Dec 26 2026: "any vape juice" covers the whole category (not only the 300 items one request carries), the box is a chat that stays,
// the AI busy chip, and the notice on a register when a price or special is changed from another device. REAL index.html + askpos.js in jsdom,
// a pretend AI, made-up items only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openPos, until, sleep, ITEMS } from './askpos-fake.mjs';
import { cleanRequest, promptFor, MAX_PREV } from '../src/pos-intent.js';

const item = (sku, name, price, cat) => ({ sku, name, price, stock: 10, cat, cost: 4, low: 2, taxes: [], show: false });
const JUICE = Array.from({ length: 412 }, (_, i) => item('VJ' + String(i).padStart(3, '0'), 'Twist Flavor No.' + i + ' 60ml', 12.99 + (i % 4) * 5, 'Vape Juice'));
const says = (actions, reply = 'ok') => ({ status: 200, json: { reply, actions } });
const deal = (ids, buy, total, more = {}) => ({ kind: 'deal', ids, buy, total, start: '', end: '', days: [], max: 0, name: '', ...more });
const pages = [];
test.afterEach(async () => { await sleep(60); for (const p of pages.splice(0)) p.close(); });
async function till(opts = {}) {
  const box = { asked: [] };
  const p = await openPos({ register: { user: opts.user, askAI: (kind, body) => { if (kind === 'status') return { linked: true }; if (kind === 'load') return box.load === undefined ? { offline: 'x' } : { status: 200, json: box.load }; box.asked.push(body); return typeof box.next === 'function' ? box.next(body) : box.next; } }, items: opts.items || JSON.parse(JSON.stringify([...ITEMS, ...JUICE])) });
  p.w.Element.prototype.scrollIntoView = () => { }; p.box = box; pages.push(p);
  const s = p.w.eval('S'); s.settings.categories.push({ name: 'Vape Juice' });
  return p;
}
const panel = p => p.w.document.querySelector('#askpos'), txt = p => (p && p.nodeType ? p.textContent : panel(p) ? panel(p).textContent : ''), S = p => p.w.eval('S'), panelNow = p => panel(p).querySelector('.ap-now');
const tap = (p, sel) => { const e = p.w.document.querySelector(sel); assert.ok(e, 'no ' + sel + ' in: ' + txt(p)); e.click(); };
async function ask(p, text, answer, wait = '.ap-yes,.ap-all,.ap-special,.ap-reply.warn,.ap-reply') {
  p.box.next = answer;
  if (!panel(p)) { tap(p, '#apBtn'); assert.ok(await until(() => panel(p) && panel(p).querySelector('#ap_text'))); await sleep(30); }
  panel(p).querySelector('#ap_text').value = text; tap(p, '#askpos [data-ap=send]');
  assert.ok(await until(() => !panel(p).querySelector('.ap-dots') && panel(p).querySelector('.ap-now').querySelector(wait)), txt(p));
}
const yes = async p => { tap(p, '#askpos [data-ap=yes]'); assert.ok(await until(() => /Done/.test(txt(p))), txt(p)); await sleep(30); };
function total(p, ...skus) { const s = S(p); s.cart = p.w.newCart(); s.cart.ageOk = true; for (const k of skus) p.w.addItem(p.w.findSku(k)); return p.w.calc(s.cart).total; }

test('"any vape juice for $9.99" covers the WHOLE category, all 412 items, though one request carries only 300; every one rings at the deal price', async () => {
  const p = await till();
  await ask(p, 'Can you do a vape juice deal? Any vape juice for $9.99 until the end of the week', b => says([deal(b.items.map(i => i.id), 1, 9.99)]));
  assert.equal(p.box.asked[0].items.length, 300, 'the request still carries at most 300');
  assert.match(txt(p), /Whole category: Vape Juice/); assert.match(txt(p), /412 items/); assert.doesNotMatch(txt(p), /more than I can read at once/);
  assert.equal(S(p).mixmatch.length, 0, 'nothing before Yes'); await yes(p);
  assert.equal(S(p).mixmatch[0].skus.length, 412); assert.match(txt(p), /Done: the special is on/); assert.match(txt(p), /\$9\.99 each on 412 items/);
  // a correction keeps the whole category: "no, make it $8.99 instead" is about the same 412 items, not the 300 that were read
  await ask(p, 'No, make it $8.99 instead', b => says([deal(b.items.map(i => i.id), 1, 8.99)]));
  assert.match(txt(panelNow(p)), /\$8\.99 each/); assert.match(txt(panelNow(p)), /Whole category: Vape Juice/); assert.match(txt(panelNow(p)), /412 items/); assert.match(txt(panelNow(p)), /Yes, replace it/); await yes(p);
  assert.deepEqual(JSON.parse(JSON.stringify(S(p).mixmatch)).filter(m => m.active !== false).map(m => [m.amount, m.skus.length]), [[8.99, 412]]);
  assert.deepEqual([total(p, 'VJ000'), total(p, 'VJ299'), total(p, 'VJ300'), total(p, 'VJ411'), total(p, 'VJ411', 'VJ003')], [8.99, 8.99, 8.99, 8.99, 17.98], 'the 301st and the last bottle too');
  assert.equal(total(p, 'CK1'), 1.5, 'nothing outside the category');
});

test('no category named: only the items read are in the special, and the card says so plainly; a discontinued item of a named category stays out', async () => {
  const p = await till();
  await ask(p, 'any juice for $9.99', b => says([deal(b.items.map(i => i.id), 1, 9.99)]));   // "juice" is only part of the category name
  assert.match(txt(p), /412 items matched those words, more than I can read at once \(300\)/); assert.match(txt(p), /300 items/); assert.doesNotMatch(txt(p), /Whole category/); assert.match(txt(p), /say “any Vape Juice”/);
  tap(p, '#askpos [data-ap=cancel]');
  await ask(p, 'all twist flavor for $9.99', b => says([deal(b.items.map(i => i.id), 1, 9.99)]));   // by name: it asks which, with all 412 to pick from
  assert.match(txt(p), /All of them \(412\)/); tap(p, '#askpos [data-ap=dall]'); assert.match(txt(p), /412 items/); assert.doesNotMatch(txt(p), /more than I can read at once/);
  tap(p, '#askpos [data-ap=cancel]'); S(p).products.find(x => x.sku === 'VJ400').discontinued = true;
  await ask(p, 'any vape juice 2 for $20', b => says([deal(b.items.slice(0, 5).map(i => i.id), 2, 20)]));
  assert.match(txt(p), /Whole category: Vape Juice/); assert.match(txt(p), /411 items/);
});

test('the box is a chat: what was asked and what came of it stays above, the next sentence carries it to the AI, it survives closing, and another sign-in starts empty', async () => {
  const p = await till();
  await ask(p, 'coke can on sale for $1.25', says([deal(['CK1'], 1, 1.25)])); await yes(p);
  assert.equal(panel(p).querySelector('.ap-log'), null, 'nothing above yet: the Done card is the answer');
  await ask(p, 'no, make it $1.10 instead', b => says([deal(['CK1'], 1, 1.1)]));
  const log = [...panel(p).querySelectorAll('.ap-log .ap-turn')].map(t => t.textContent);
  assert.equal(log.length, 1); assert.match(log[0], /coke can on sale for \$1\.25/); assert.match(log[0], /Done: the special is on/); assert.ok(panel(p).querySelector('.ap-log .ap-res.ok'));
  const sent = p.box.asked[1]; assert.equal(sent.prev.length, 1); assert.match(sent.prev[0].q, /coke can on sale/); assert.match(sent.prev[0].a, /Done: the special is on/);
  assert.ok(sent.items.some(i => i.id === 'CK1'), '"make it $1.10" names no item: the items of the sentence before go along');
  assert.match(txt(p), /already in/); await yes(p);
  tap(p, '#askpos [data-ap=close]'); assert.equal(panel(p), null);
  tap(p, '#apBtn'); assert.ok(await until(() => panel(p) && panel(p).querySelector('.ap-log')));
  assert.equal(panel(p).querySelectorAll('.ap-log .ap-turn').length, 2, 'both turns are still there after closing'); assert.match(txt(p), /Type or say the next thing/);
  await ask(p, 'never mind', says([], 'OK.')); assert.equal(panel(p).querySelectorAll('.ap-log .ap-turn').length, 2);
  await ask(p, 'coke can 3 for 3', says([deal(['CK1'], 3, 3)])); await ask(p, 'forget it', says([], 'OK.'));
  assert.match([...panel(p).querySelectorAll('.ap-log .ap-res.warn')].pop().textContent, /Not saved: you went on before tapping Yes/);
  tap(p, '#askpos [data-ap=clearlog]'); assert.equal(panel(p).querySelector('.ap-log'), null);
  await ask(p, 'coke can on sale for $1.30', says([deal(['CK1'], 1, 1.3)])); tap(p, '#askpos [data-ap=close]');
  S(p).user = { id: 'u2', name: 'Mo Manager', role: 'manager', perms: null }; p.w.render();
  tap(p, '#apBtn'); assert.ok(await until(() => panel(p) && panel(p).querySelector('#ap_text'))); assert.equal(panel(p).querySelector('.ap-log'), null, 'another person does not see the chat');
  assert.deepEqual(p.errors, []);
});

test('the AI busy chip: ready, busy, full with a line, off; no answer means no chip', async () => {
  const p = await till(); const chip = () => panel(p).querySelector('.ap-gauge');
  tap(p, '#apBtn'); assert.ok(await until(() => panel(p))); await sleep(60); assert.equal(chip().hidden, true, 'the store PC gave no answer: no chip');
  tap(p, '#askpos [data-ap=close]');
  for (const [load, cls, words] of [[{ online: true, state: 'free', busy: 0, max: 3, waiting: 0 }, 'free', 'AI ready'], [{ online: true, state: 'busy', busy: 2, max: 3, waiting: 0 }, 'busy', 'AI busy · 2 of 3'],
    [{ online: true, state: 'full', busy: 3, max: 3, waiting: 2 }, 'full', 'AI full · 2 waiting'], [{ online: false }, 'off', 'AI is off']]) {
    p.box.load = load; tap(p, '#apBtn'); assert.ok(await until(() => panel(p) && !chip().hidden), 'chip for ' + cls);
    assert.ok(chip().classList.contains(cls)); assert.equal(chip().textContent, words); tap(p, '#askpos [data-ap=close]');
  }
  assert.deepEqual(p.errors, []);
});

test('a register says so when a special or a price was changed on another device, and stays quiet for its own or for nothing', async () => {
  const p = await till(); const w = p.w, note = () => w.document.getElementById('rnote');
  w.applyRemote({ products: [], kv: { held: [] } }); assert.ok(!note() || !note().classList.contains('show'), 'nothing to tell');
  const mm = { id: 'd1', name: 'Vape Juice $9.99 each', active: true, buy: 1, amount: 9.99, max: 0, start: '', end: '', days: [], skus: JUICE.map(x => x.sku) };
  w.applyRemote({ products: [], kv: { mixmatch: [mm] } });
  assert.ok(note().classList.contains('show')); assert.match(note().textContent, /Changed from another device/); assert.match(note().textContent, /Special ON: Vape Juice \$9\.99 each \(\$9\.99 each, 412 items\)/);
  assert.equal(total(p, 'VJ411'), 9.99, 'and it rings up at once');
  note().click(); assert.ok(!note().classList.contains('show'), 'a tap closes it');
  w.applyRemote({ products: [], kv: { mixmatch: [mm] } }); assert.ok(!note().classList.contains('show'), 'the same thing again is not news');
  w.applyRemote({ products: [], kv: { mixmatch: [{ ...mm, active: false }] } }); assert.match(note().textContent, /Special stopped: Vape Juice/);
  const ck = { ...JSON.parse(JSON.stringify(S(p).products.find(x => x.sku === 'CK1'))), price: 1.75 };
  w.applyRemote({ products: [ck], kv: {} }); assert.match(note().textContent, /Price changed: Coke Can: \$1\.50 → \$1\.75/);
  w.applyRemote({ products: JUICE.slice(0, 9).map(x => ({ ...x, price: 1 })), kv: {} }); assert.match(note().textContent, /9 prices changed/);
  S(p).user = null; note().className = ''; w.applyRemote({ products: [{ ...ck, price: 2 }], kv: {} }); assert.ok(!note().classList.contains('show'), 'nobody signed in: nothing shown');
  assert.deepEqual(p.errors, []);
});

test('server: the chat so far is short text only, at most a few turns, and goes into the question; without it the question is as before', () => {
  const base = { text: 'make it 8.99', items: [{ id: 'A', name: 'Juice', price: 12.99, stock: 1, cat: 'Vape Juice' }], cats: ['Vape Juice'] };
  const plain = cleanRequest(base); assert.deepEqual(plain.prev, []); assert.doesNotMatch(promptFor(plain), /Earlier in this chat/);
  const q = cleanRequest({ ...base, prev: [...Array(9).fill({ q: 'old', a: 'x' }), { q: 'any vape juice for $9.99 <b>', a: 'Done: the special is on' + 'y'.repeat(400), items: [1, 2, 3] }, { a: 'no question' }, 'junk'] });
  assert.equal(q.prev.length <= MAX_PREV, true); const last = q.prev[q.prev.length - 1]; assert.deepEqual(Object.keys(last), ['q', 'a']); assert.ok(last.a.length <= 200); assert.ok(q.prev.every(x => x.q));
  const text = promptFor(q); assert.match(text, /Earlier in this chat, oldest first/); assert.match(text, /Person: any vape juice for \$9\.99/); assert.ok(text.indexOf('Earlier in this chat') < text.indexOf('The person says: make it 8.99'));
});
