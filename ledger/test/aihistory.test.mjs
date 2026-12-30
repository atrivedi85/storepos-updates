// "Done by the AI": the rules without a screen. Every name and amount is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../app/aihistory-rules.js');
const H = globalThis.LedgerAIHistoryRules;

const norm = p => String(p).toUpperCase().split(/\s+/).slice(0, 2).join(' ');
const opts = more => Object.assign({ key: t => norm(t.payee) + (t.amount < 0 ? '|o' : '|i'), norm, uncat: t => t.categoryId === 'un', today: '2026-12-23', period: 'all', cat: '', q: '', open: false }, more);
let n = 0;
const line = (payee, amount, cat, auto, more) => Object.assign({ id: 't' + n++, date: '2026-12-10', payee, amount, accountId: 'bank', categoryId: cat },
  auto ? { auto: Object.assign({ cat, why: 'Recognized ' + payee }, auto) } : {}, more);
const books = txns => ({ txns, accounts: [{ id: 'sup', name: 'Supplies' }, { id: 'util', name: 'Utilities' }, { id: 'un', name: 'Uncategorized' }], payeeInfo: {}, auto: {} });
const rows = d => d.worth.concat(d.cats.flatMap(c => c.rows));
const row = (d, payee) => rows(d).find(r => r.payee === payee);

test('only lines the program filed and nobody moved', () => {
  const d = H.build(books([line('A CO', -10, 'sup', {}), line('B CO', -10, 'sup'), line('C CO', -10, 'sup', {}, { categoryId: 'util' }),
    line('D CO', -10, 'sup', {}, { ignored: true }), line('E CO', -10, 'sup', {}, { matchOf: 'x' })]), opts());
  assert.equal(d.total.n, 1); assert.equal(d.total.sum, 10);
});

test('counts, cents and biggest first', () => {
  const d = H.build(books([line('SMALL CO', -0.1, 'sup', { src: 'past' }), line('SMALL CO', -0.2, 'sup', { src: 'past' }), line('LARGE CO', -90, 'util', { src: 'past' })]), opts());
  assert.deepEqual([d.total.n, d.total.sum, d.total.unchecked, d.total.worth], [3, 90.3, 3, 0]);
  assert.deepEqual(d.cats.map(c => [c.name, c.n, c.sum]), [['Utilities', 1, 90], ['Supplies', 2, 0.3]]);
});

test('worth a look, with the reason', () => {
  const past = [line('USUAL CO', -90, 'sup'), line('USUAL CO', -95, 'sup'), line('USUAL CO', -85, 'sup')];
  const b = books(past.concat([line('USUAL CO', -900, 'sup', { src: 'past' }), line('USUAL CO', -92, 'sup', { src: 'past' }),
    line('BIG CO', -2600, 'sup', { src: 'past' }), line('FLAGGED CO', -5, 'sup', { src: 'past', big: true }), line('MONEY IN', 9000, 'util', { src: 'past' }),
    line('NEW CO', -20, 'sup', { src: 'web', run: 'r1' }), line('NEW CO', -21, 'sup', { src: 'web', run: 'r1' }), line('RULED CO', -20, 'sup', { src: 'rule' }),
    line('MAYBE CO', -20, 'sup', { src: 'past', conf: 'medium' }), line('WEB CO', -20, 'sup', { src: 'web', run: 'r2' }), line('MADE CO', -20, 'util', { src: 'past', made: true })]));
  b.payeeInfo['WEB CO'] = { conf: 'medium' };
  const d = H.build(b, opts()), why = p => (row(d, p).reasons || []).join(' | ');
  assert.match(why('USUAL CO'), /\$900\.00 is much more than usual.*about \$9/);
  assert.equal(row(d, 'USUAL CO').worthN, 1);
  assert.match(why('BIG CO'), /A big one: \$2,600\.00/);
  assert.match(why('FLAGGED CO'), /A big one/);
  assert.equal(row(d, 'MONEY IN').worthN, 0);
  assert.match(why('NEW CO'), /First time/); assert.equal(row(d, 'NEW CO').worthN, 2);
  assert.equal(row(d, 'RULED CO').worthN, 0);
  assert.match(why('MAYBE CO'), /not completely sure/);
  assert.match(why('WEB CO'), /First time.*not completely sure/);
  assert.match(why('MADE CO'), /“Utilities” is a category the program made itself/);
});

test('a category made by the last run is noticed', () => {
  const b = books([line('A CO', -10, 'sup', { src: 'past' })]);
  b.auto.last = { changes: [{ accounts: { items: [{ id: 'sup', a: { id: 'sup' } }] } }] };
  assert.match(H.build(b, opts()).worth[0].reasons[0], /made itself/);
});

test('checked lines are not worth a look and can be hidden', () => {
  const b = books([line('BIG CO', -2600, 'sup', { src: 'past', ok: 5 }), line('A CO', -1, 'sup', { src: 'past' })]);
  const d = H.build(b, opts());
  assert.deepEqual([d.total.worth, d.total.unchecked, row(d, 'BIG CO').checked], [0, 1, 1]);
  assert.equal(H.build(b, opts({ open: true })).shown.n, 1);
});

test('filters: when it was filed, else the line date; category; name', () => {
  const at = s => new Date(s + 'T10:00:00').getTime();
  const b = books([line('TODAY CO', -1, 'sup', { at: at('2026-12-21') }, { date: '2026-01-05' }), line('MONTH CO', -2, 'sup', { at: at('2026-12-02') }),
    line('OLD LINE', -3, 'util', {}, { date: '2026-12-22' }), line('OLDER', -4, 'util', {}, { date: '2026-03-01' }),
    line('LAST RUN', -5, 'util', { run: 'r9' }, { date: '2026-03-01' })]);
  b.auto.last = { id: 'r9', at: at('2026-12-22'), changes: [] };
  const names = o => rows(H.build(b, opts(o))).map(r => r.payee).sort();
  assert.equal(H.since('week', '2026-12-23'), '2026-12-20');
  assert.deepEqual(names({ period: 'week' }), ['LAST RUN', 'OLD LINE', 'TODAY CO']);
  assert.deepEqual(names({ period: 'month' }), ['LAST RUN', 'MONTH CO', 'OLD LINE', 'TODAY CO']);
  assert.deepEqual(names({ cat: 'util' }), ['LAST RUN', 'OLD LINE', 'OLDER']);
  assert.deepEqual(names({ q: 'old' }), ['OLD LINE', 'OLDER']);
  assert.equal(H.build(b, opts({ q: 'old' })).total.n, 5);
});

test('the reason in plain words', () => {
  const r = (auto, info) => H.reason({ auto }, info);
  assert.deepEqual(r({ src: 'web', why: 'sells supplies' }, { what: 'HD Supply sells maintenance supplies.', url: 'https://example.com/hd', site: 'example.com' }),
    { text: 'Looked up: HD Supply sells maintenance supplies', url: 'https://example.com/hd', site: 'example.com' });
  assert.equal(r({ src: 'web', why: '' }, { url: 'javascript:alert(1)' }).url, '');
  assert.equal(r({ src: 'past', why: 'You put this payee under Supplies 3 times before' }).text, 'Same as you did before. You put this payee under Supplies 3 times before');
  assert.equal(r({ why: 'Your rule: “SHELL”' }).text, 'Your Bank Rule: “SHELL”');
  assert.equal(r({ why: 'Recognized Shell' }).text, 'Known business. Recognized Shell');
  assert.equal(r({ src: 'bounce', why: 'A returned item fee' }).text, 'A returned item fee');
  assert.equal(r({ why: '' }).text, 'No reason was saved');
});

test('typed words', () => {
  for (const q of ['show me what the ai did', 'What did you do by yourself?', 'show me the automatic ones', 'what did the AI do', 'show what you did on your own', 'please show me what you sorted', 'show me the ones you did by yourself'])
    assert.ok(H.asks(q), q);
  for (const q of ['undo what you did', 'what did we pay Duke', 'what did i do', 'show me the checks', 'what did you do with the Home Depot one', 'show me what the ai did to utilities and move it', 'what is this'])
    assert.ok(!H.asks(q), q);
});
