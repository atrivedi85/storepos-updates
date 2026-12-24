// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ask-kit.test.mjs
// The reading of the person's own words (cloud/src/ask-kit.js): amounts, days, names.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/index.js';
import { parseAmount, amountSaid, saidIt, parseWhen, matchNames, alsoFits, namedPlace, extractJson } from '../src/ask-kit.js';

test('amounts: digits, lakh commas, k, Hindi and Gujarati words; only words the person really said', () => {
  for (const [s, n] of [['500', 500], ['₹1,25,000', 125000], ['Rs.500/-', 500], ['rs500', 500], ['5k', 5000], ['1.5 lakh', 150000], ['2 lakh 50 hazar', 250000], ['do hazar', 2000], ['paanch so', 500], ['pachso', 500], ['dedh lakh', 150000], ['be hajar', 2000], ['120 dollars', 120], ['$99.50', 99.5], ['one hundred and twenty', 120]]) assert.equal(parseAmount(s), n, s);
  for (const s of ['', 'lots', '-5', 'five boxes', '0']) assert.ok(Number.isNaN(parseAmount(s)), s);
  assert.equal(amountSaid('to pay 500 rupees', '500'), 500);
  assert.equal(amountSaid('got Rs.5,000 from them', '5000'), 5000);
  assert.ok(Number.isNaN(amountSaid('to pay 5000', '500')), 'part of a number is not what was said');
  assert.ok(Number.isNaN(amountSaid('record a payment from them', '9999')), 'an invented number is not used');
  assert.ok(saidIt('deliver JND-12 now', 'JND-12')); assert.ok(!saidIt('deliver JND-12 now', 'JND-1'));
});

test('days: period words, the person\'s own dates (India: day first), nothing invented', () => {
  const t = '2026-12-23';   // a Wednesday
  const w = (v, s, first) => { const r = parseWhen(v, s === undefined ? v : s, t, first); return r && [r.from, r.to]; };
  assert.deepEqual(w('today'), [t, t]); assert.deepEqual(w('yesterday'), ['2026-12-22', '2026-12-22']);
  assert.deepEqual(w('week'), ['2026-12-21', t]); assert.deepEqual(w('lastweek'), ['2026-12-14', '2026-12-20']);
  assert.deepEqual(w('month'), ['2026-12-01', t]); assert.deepEqual(w('lastmonth'), ['2026-11-01', '2026-11-30']);
  assert.deepEqual(w('12 december'), ['2026-12-12', '2026-12-12']); assert.deepEqual(w('12th Dec'), ['2026-12-12', '2026-12-12']); assert.deepEqual(w('december 30'), ['2025-12-30', '2025-12-30'], 'a day not reached yet means last year');
  assert.deepEqual(w('5/12', '5/12', true), ['2026-12-05', '2026-12-05']); assert.deepEqual(w('12/5', '12/5', false), ['2026-12-05', '2026-12-05']);
  assert.deepEqual(w('november'), ['2026-11-01', '2026-11-30']); assert.deepEqual(w('monday'), ['2026-12-21', '2026-12-21']);
  assert.equal(w('31 november'), null); assert.equal(w('someday'), null); assert.equal(w('2026-12-01', 'what about then'), null, 'a date the person did not type');
});

test('names: only the ones that share a word are sent, best first; JSON is pulled out of chatter', () => {
  const list = [{ name: 'Sample Traders' }, { name: 'Example Stores' }, { name: 'Sample Textiles' }, { name: 'Nothing Alike' }];
  assert.deepEqual(matchNames(list, 'boxes from sample traders to mehta', 15).map(x => x.name), ['Sample Traders', 'Sample Textiles']);
  const two = matchNames([{ id: 1, name: 'Sample Traders' }, { id: 2, name: 'Example Stores' }], 'boxes from sample traders to example stores', 15);
  assert.equal(two.length, 2); assert.ok(!alsoFits(two[0], two[1]) && !alsoFits(two[1], two[0]), 'the two parties named are not mistaken for each other');
  const mehta = matchNames([{ id: 1, name: 'Mehta Stores' }, { id: 2, name: 'Mehta Textiles' }], 'mehta paid 500', 15);
  assert.ok(alsoFits(mehta[0], mehta[1]), '"Mehta" fits both');
  assert.deepEqual(extractJson('<think>{x}</think> sure ```json\n{"do":"help"}\n``` ok'), { do: 'help' });
  assert.equal(extractJson('no'), null);
});

test('a place counts only when the person named it; two places with nearly the same name are asked about', () => {
  const L = [{ name: 'Sampletown Inn & Suites' }, { name: 'New Leaf studio & Suites' }, { name: 'Newleaf Studio & Suites North' }], [a, b, c] = L;
  const r = (text, chosen) => { const x = namedPlace(text, L, chosen); return [x.place && x.place.name, x.sure]; };
  assert.deepEqual(r('paid 45.50 for gas yesterday', a), [null, false], 'the first one is not assumed');
  assert.deepEqual(r('paid 45 for gas at the inn', a), [null, false], 'a word they all could have says nothing');
  assert.deepEqual(r('paid 45 for gas at sampletown', a), [a.name, true]); assert.deepEqual(r('50 to the guard, new leaf north', c), [c.name, true]);
  assert.deepEqual(r('50 to the guard at newleaf', b), [b.name, false], 'both fit'); assert.deepEqual(r('50 to the guard at north', c), [c.name, true]);
  assert.deepEqual(r('50 to the guard, newleaf north', b), [b.name, false], 'the model picked the worse one');
});
