// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/pos-intent-deals.test.mjs
// The server's checks on specials (cloud/src/pos-intent.js): what the AI writes is never trusted. Made-up items only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAnswer, cleanRequest, promptFor, SYSTEM, MAX_DEALS, MAX_BUY, MAX_PER_SALE, MAX_ACTIONS } from '../src/pos-intent.js';

const q = cleanRequest({ text: 'coke 2 for 5', today: '2026-12-23', storeName: 'Test Mart',
  items: [{ id: 'A1', name: 'Coca-Cola 20oz', price: 2.5, stock: 10, cat: 'Drinks' }, { id: 'A2', name: 'Coca-Cola 2 Liter', price: 3.5, stock: 4, cat: 'Drinks' }],
  deals: [{ id: 'm1', name: 'Coke 2 for $4' }, { id: 'item:A2', name: '2 Liter deal' }] });
const one = a => checkAnswer({ reply: 'Done!', actions: [a] }, q);
const deal = extra => one({ kind: 'deal', ids: [1, 2], buy: 2, total: 5, ...extra });

test('a good special comes back with real ids, clean numbers and dates', () => {
  const r = deal({ end: '2026-12-27', days: [5, 5, 6], max: '3', name: 'Coke <b>deal</b>', total: '$5.00', extra: 'ignored' });
  assert.deepEqual(r.actions, [{ kind: 'deal', ids: ['A1', 'A2'], buy: 2, total: 5, start: '', end: '2026-12-27', days: [5, 6], max: 3, name: 'Coke b deal /b' }]);
  assert.equal(deal({ buy: 1, total: 1.25 }).actions[0].buy, 1);   // a plain sale price
  assert.deepEqual(deal({ days: [0, 1, 2, 3, 4, 5, 6] }).actions[0].days, []);   // every day
});

test('numbers out of range or of the wrong kind are refused: nothing free, no half items, no huge amounts', () => {
  for (const bad of [{ buy: 0 }, { buy: -2 }, { buy: 1.5 }, { buy: MAX_BUY + 1 }, { buy: 'two' }, { buy: undefined },
    { total: 0 }, { total: 0.001 }, { total: -5 }, { total: 100001 }, { total: 'free' }, { total: null },
    { max: -1 }, { max: 1.5 }, { max: MAX_PER_SALE + 1 }, { days: [7] }, { days: [-1] }, { days: 'friday' }, { days: [1, 2, 3, 4, 5, 6, 0, 1] }, { ids: 'all' }])
    assert.equal(deal(bad).ok, false, JSON.stringify(bad));
  assert.equal(checkAnswer({ actions: Array(MAX_ACTIONS + 1).fill({ kind: 'deal', ids: [1], buy: 2, total: 5 }) }, q).ok, false);
  assert.equal(one({ kind: 'give_away', ids: [1] }).ok, false);
});

test('dates that cannot be right are asked about, never dropped', () => {
  for (const d of [{ end: 'sunday' }, { end: '2026-02-30' }, { start: '12/27/2026' }, { start: '2026-12-28', end: '2026-12-26' }, { end: '2026-12-01' }]) {
    const r = deal(d);
    assert.equal(r.ok, true); assert.equal(r.actions.length, 1); assert.equal(r.actions[0].kind, 'clarify', JSON.stringify(d));
    assert.equal(r.reply, r.actions[0].question, 'the AI\'s "Done!" does not stand above the question');
  }
});

test('items that were not sent are never used', () => {
  assert.deepEqual(deal({ ids: [1, 9, 'ZZZ'] }).actions[0].ids, ['A1']);
  assert.equal(deal({ ids: [9] }).actions[0].kind, 'clarify');
});

test('stopping: only a special that was in the list sent', () => {
  assert.deepEqual(one({ kind: 'deal_stop', deals: ['S1', 's1', 'item:A2'] }).actions, [{ kind: 'deal_stop', deals: ['m1', 'item:A2'] }]);
  assert.equal(one({ kind: 'deal_stop', deals: ['S7', 'm999'] }).actions[0].kind, 'clarify');
  assert.equal(one({ kind: 'deal_stop', deals: 'S1' }).ok, false);
  assert.equal(checkAnswer({ actions: [{ kind: 'deal_stop', deals: ['S1'] }] }, cleanRequest({ text: 'stop it' })).actions[0].kind, 'clarify');
});

test('"what specials are running" is one of the lookups', () => {
  assert.deepEqual(one({ kind: 'question', ask: 'specials' }).actions, [{ kind: 'question', ask: 'specials', range: 'week' }]);
});

test('the specials sent by the device are only id and name, and limited', () => {
  const r = cleanRequest({ text: 'x', deals: [{ id: 'm1', name: 'A', sales: 99, user: 'someone' }, { id: 'm1', name: 'again' }, { id: 5 }, null, { id: 'z'.repeat(101) }] });
  assert.deepEqual(r.deals, [{ id: 'm1', name: 'A' }]);
  assert.throws(() => cleanRequest({ text: 'x', deals: 'all' }), e => e.code === 400);
  assert.throws(() => cleanRequest({ text: 'x', deals: Array.from({ length: MAX_DEALS + 1 }, (_, i) => ({ id: 'm' + i })) }), e => e.code === 400);
});

test('the model is given the next days written out and the specials by S number, never their real ids', () => {
  const p = promptFor(q);
  assert.match(p, /Today is Wednesday 2026-12-23/); assert.match(p, /Sunday 2026-12-27/);
  assert.match(p, /S1 \| Coke 2 for \$4\nS2 \| 2 Liter deal/); assert.doesNotMatch(p, /m1|item:A2/);
  assert.match(SYSTEM, /Never make a special that gives things away for nothing/);
});

test('"today compared to yesterday" is today with the day before, whatever dates the model gives', () => {
  const act = { kind: 'question', ask: 'sales', range: 'custom', from: '2026-03-04', to: '2026-03-05' };
  assert.deepEqual(checkAnswer({ reply: 'r', actions: [act] }, { ...q, text: 'sales today compared to yesterday' }).actions, [{ kind: 'question', ask: 'sales', range: 'today', compare: true }]);
  assert.deepEqual(checkAnswer({ reply: 'r', actions: [act] }, { ...q, text: 'sales from march 4 to march 5' }).actions, [act]);
});
