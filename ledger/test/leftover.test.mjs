import test from 'node:test'; import assert from 'node:assert/strict';
await import('../app/leftover-rules.js'); const R = globalThis.LedgerLeftover;
const ask = q => R.asked(q, 'Sample Inn LLC', '2026-12-23');
test('asking whether it is all done, or what is left', () => {
  for (const q of ['is everything done for this company', 'what is still needs to be done', 'what still needs to be done', 'is everything done?', "what's left", 'whats left to do', 'what do I still need to do', 'anything else left to do?', 'are we done', 'are my books up to date?', 'is it all finished', 'what is missing', 'how far are we', 'what else do we need to do', 'is Sample Inn done', 'is everything done for sample inn llc?', "what's next", 'did you finish everything', 'so what is not done yet', 'what is pending', 'is anything missing', 'do i need to do anything else', 'what should I do next', 'what needs my attention'])
    assert.deepEqual(ask(q), { month: '' }, q);
  assert.deepEqual(ask('is October done?'), { month: '2026-10' }); assert.deepEqual(ask('what is left for november 2025'), { month: '2025-11' });
});
test('other questions stay other questions', () => {
  for (const q of ['how much is left on the loan', 'what is left on the Woodcreek loan', 'what did we pay Mike', 'he is done with the roof', 'what is this', 'is the payment to Comcast done', 'what do you do', 'show me the deposits', 'roof work, finished in May', 'yes', 'done', 'what were our biggest expenses last month?', 'show me all transactions', 'what is the date', 'how much profit do we have', 'what can you do', 'list all transactions', 'it is for the last payment', 'paid to Mike for AC repair'])
    assert.equal(ask(q), null, q);
});
test('the list: what to do now first, what can wait last', () => {
  const fmt = { money: x => '$' + x, date: d => d }, none = { checks: 0, cardpays: 0, other: 0, deposits: 0, depositTotal: 0, stale: [], unsplit: [], dups: 0 };
  assert.deepEqual(R.build(none, fmt), []);
  const l = R.build({ ...none, checks: 1, deposits: 487, depositTotal: 9, depFrom: 'a', depTo: 'b', stale: [{ name: 'Bank', last: 'x' }], unsplit: [{ name: 'L', n: 9, total: 5 }] }, fmt);
  assert.deepEqual(l.map(x => x.k), ['checks', 'stale', 'deposits', 'unsplit']); assert.equal(l[0].title, '1 check without a category'); assert.equal(l[3].now, false);
});
