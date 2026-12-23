// "Do my books", the parts without a screen (ledger/app/dobooks-rules.js). All names and amounts are made up.
// Run: node --test ledger/test/dobooks.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../app/dobooks-rules.js');
const R = globalThis.LedgerDoBooksRules;
const copy = v => JSON.parse(JSON.stringify(v));
const t = (id, payee, amount, extra) => Object.assign({ id, payee, amount, date: '2026-01-0' + (1 + (id.length % 8)), accountId: 'bank', categoryId: 'unc' }, extra);

test('the steps go in the owner’s order', () => {
  assert.deepEqual(R.STEPS.map(s => s[0]), ['match', 'memory', 'list', 'ai', 'web']);
});

test('which card a payee gets', () => {
  assert.equal(R.kindOf('transfer', false, -10), 'transfer');
  assert.equal(R.kindOf('wire', true, 10), 'transfer');
  assert.equal(R.kindOf('', true, 500), 'deposit');
  assert.equal(R.kindOf('check', false, -10), 'check');
  assert.equal(R.kindOf('tax', false, -10), 'tax');
  assert.equal(R.kindOf('person', false, -10), 'person');
  assert.equal(R.kindOf('p2p', false, -10), 'person');
  assert.equal(R.kindOf('', false, -2500.01), 'big');
  assert.equal(R.kindOf('', false, -2500), '');
});

test('a single big purchase gets its own card; biggest first', () => {
  const groups = [{ gk: 'a', ts: [t('a1', 'Acme', -20), t('a2', 'Acme', -3000), t('a3', 'Acme', -30)] }, { gk: 'b', ts: [t('b1', 'Bee', -900)] }];
  const out = R.items(groups, () => ({ skip: '', bankIn: false }));
  assert.deepEqual(out.map(i => [i.id, i.kind, i.n, i.total]), [['a#a2', 'big', 1, -3000], ['b', '', 1, -900], ['a', '', 2, -50]]);
});

test('the suggestion: list, then a sure AI, then the internet; unsure stays unsure', () => {
  assert.equal(R.suggestion(), null);
  assert.equal(R.suggestion({ list: { name: 'Fuel' }, ai: { name: 'X', conf: 'high' } }).name, 'Fuel');
  assert.equal(R.suggestion({ ai: { name: 'X', conf: 'high' }, web: { name: 'X', conf: 'high', state: 'found' } }).name, 'X');
  assert.equal(R.suggestion({ ai: { name: 'X', conf: 'low' }, web: { name: 'Y', conf: 'medium', state: 'found' } }).name, 'Y');
  assert.equal(R.suggestion({ web: { name: 'Y', conf: 'high', state: 'none' } }), null);
  assert.equal(R.suggestion({ web: { name: 'Y', conf: 'high', state: 'unsure' } }).conf, 'low');
});

test('only a plain payee with a high answer and an existing income or expense category is sure', () => {
  const s = { conf: 'high' }, exp = { type: 'expense' };
  assert.equal(R.isSure({ kind: '' }, s, exp), true);
  for (const kind of ['person', 'check', 'tax', 'big', 'deposit', 'transfer']) assert.equal(R.isSure({ kind }, s, exp), false, kind);
  assert.equal(R.isSure({ kind: '' }, { conf: 'medium' }, exp), false);
  assert.equal(R.isSure({ kind: '' }, s, null), false);
  assert.equal(R.isSure({ kind: '' }, s, { type: 'equity' }), false);
  assert.equal(R.isSure({ kind: '' }, s, { type: 'expense', sys: 'uncatExp' }), false);
});

test('new categories: only from the standard list, never a second one of the same thing', () => {
  const have = [{ name: 'Repairs and Maintenance' }, { name: 'Hotel Supplies' }, { name: 'Utility' }];
  const names = R.missing(have, ['expense']).map(x => x.name);
  for (const n of ['Repairs & Maintenance', 'Supplies', 'Utilities']) assert.ok(!names.includes(n), n);
  assert.ok(names.includes('Software & Subscriptions'));
  assert.ok(R.sameName(have, 'Repairs & Maintenance'));
  assert.equal(R.standard('Flying Carpets'), undefined);
  assert.ok(R.missing([], ['equity']).every(x => x.type === 'equity'));
});

test('category buttons: the AI’s choices first, then similar payees, then most used; six at most', () => {
  const accounts = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(n => ({ id: n, name: n, type: 'expense' })).concat({ id: 'inc', name: 'Sales', type: 'income' }, { id: 'old', name: 'Z', type: 'expense', archived: true });
  const txns = [t('1', 'Sample Pool Care', -5, { categoryId: 'D' }), t('2', 'Other', -5, { categoryId: 'E' }), t('3', 'Other', -5, { categoryId: 'E' }), t('4', 'Other', -5, { categoryId: 'old' }), t('5', 'Guest', 5, { categoryId: 'inc' })];
  const out = R.likely({ item: { payee: 'Sample Pool Supply', dir: 'out' }, accounts, txns, first: ['G', undefined], ok: id => id !== 'A' });
  assert.deepEqual(out, ['G', 'D', 'E', 'B', 'C', 'F']);
});

test('undo puts back exactly what a step changed, and leaves what was changed since', () => {
  const S = { txns: [t('1', 'A', -1), t('2', 'B', -2)], accounts: [{ id: 'unc', name: 'U' }], payeeInfo: { A: { n: 1 } } };
  const before = copy(S);
  S.accounts.push({ id: 'new', name: 'Fresh' });
  S.txns[0].categoryId = 'new'; S.txns[1].categoryId = 'new';
  S.rules = [{ id: 'r1', match: 'A' }];
  S.payeeInfo.A.catId = 'new';
  S.txns.push(t('3', 'C', 3));
  const change = R.diff(before, copy(S));
  const all = copy(S); assert.equal(R.revert(all, change).kept, 0); assert.deepEqual(all, before);
  S.txns[1].categoryId = 'mine';
  assert.equal(R.revert(S, change).kept, 1);
  assert.equal(S.txns[1].categoryId, 'mine');
  assert.equal(S.txns[0].categoryId, 'unc');
  assert.equal(S.accounts.length, 1, 'the new category goes: no line uses it');
  assert.equal(R.diff(before, copy(before)), null);
});

test('a new category that another line uses by then is kept', () => {
  const S = { txns: [t('1', 'A', -1)], accounts: [] };
  const before = copy(S);
  S.accounts.push({ id: 'new', name: 'Fresh' }); S.txns[0].categoryId = 'new';
  const change = R.diff(before, copy(S));
  S.txns.push(t('9', 'Z', -1, { categoryId: 'new' }));
  R.revert(S, change);
  assert.equal(S.accounts.length, 1);
});

test('a removed line comes back in its place', () => {
  const S = { deleted: [], txns: [t('1', 'A', -1), t('2', 'B', -2), t('3', 'C', -3)] };
  const before = copy(S);
  S.txns.splice(1, 1); S.deleted.push({ id: 'd2' });
  R.revert(S, R.diff(before, copy(S)));
  assert.deepEqual(S, before);
});

// ---------------- learned from the past ----------------
const accounts = [['sup', 'Supplies', 'expense'], ['draw', "Owner's draw", 'equity'], ['uti', 'Utilities', 'expense'], ['lab', 'Contract Labor', 'expense'], ['old', 'Gone', 'expense'], ['un', 'Uncategorized Expense', 'expense']]
  .map(([id, name, type]) => ({ id, name, type, archived: id === 'old', sys: id === 'un' ? 'uncatOut' : '' }));
const H = { norm: p => String(p).toUpperCase().trim(), simKey: x => String(x.payee).toUpperCase().replace(/#?\s*\d+/g, '').trim() + '|' + (x.amount < 0 ? 'o' : 'i'), skip: x => /^CHECK #/i.test(x.payee), risky: x => /PATEL|TAX/i.test(x.payee) };
let serial = 0;
const past = (payee, cat, n = 1, extra) => Array.from({ length: n }, () => Object.assign({ id: 'p' + (serial++), payee, amount: -50, date: '2026-03-01', categoryId: cat, source: 'qbo' }, extra));
const learn = (txns, stores) => R.learn({ accounts, txns, stores }, H);
const ask = (l, payee, extra) => l.recall(Object.assign({ id: 'new', payee, amount: -50, date: '2026-12-01', categoryId: 'un' }, extra));

test('learned: two or more the same is sure, one is only likely, any source and any year', () => {
  const l = learn([...past('ACME', 'sup', 14, { source: 'qb', date: '2021-05-05' }), ...past('ONCE', 'sup'), ...past('BY HAND', 'uti', 2, { source: undefined })]);
  assert.equal(l.teaching, 17);
  assert.deepEqual([ask(l, 'ACME').level, ask(l, 'ACME').catId, ask(l, 'ACME').why], ['high', 'sup', 'You put this payee under Supplies 14 times before']);
  assert.equal(ask(l, 'acme ').level, 'high');
  assert.equal(ask(l, 'ONCE').level, 'medium');
  assert.equal(ask(l, 'BY HAND').level, 'high');
  assert.equal(ask(l, 'NEVER SEEN'), null);
});
test('learned: store numbers are stripped; money in and out are apart', () => {
  const l = learn(past('SHOP #12', 'sup', 3));
  assert.equal(ask(l, 'SHOP #99').level, 'high');
  assert.equal(ask(l, 'SHOP #12', { amount: 50 }), null);
});
test('learned: what the app or the AI filed by itself and nobody touched does not teach', () => {
  const l = learn([...past('BOT', 'sup', 5, { auto: { cat: 'sup' } }), ...past('BOT2', 'sup', 5, { why: 'Sorted by the AI Bookkeeper: x' }), ...past('LIST', 'sup', 5, { why: 'Recognized Shell' }), ...past('AGAIN', 'sup', 5, { why: 'Same as before for this payee' })]);
  assert.equal(l.teaching, 0);
  for (const p of ['BOT', 'BOT2', 'LIST', 'AGAIN']) assert.equal(ask(l, p), null, p);
});
test('learned: a correction wins over older history', () => {
  const l = learn([...past('ACME', 'sup', 8, { date: '2025-01-01' }), ...past('ACME', 'uti', 1, { date: '2026-06-01', auto: { cat: 'sup' } })]);
  assert.deepEqual([ask(l, 'ACME').level, ask(l, 'ACME').catId], ['high', 'uti']);
});
test('learned: newer years count more', () => {
  const l = learn([...past('ACME', 'sup', 3, { date: '2018-01-01' }), ...past('ACME', 'uti', 3, { date: '2026-01-01' })]);
  assert.equal(ask(l, 'ACME').catId, 'uti');
});
test('learned: a split history asks, with the counts', () => {
  const l = learn([...past('WALMART', 'sup', 14), ...past('WALMART', 'draw', 6)]), r = ask(l, 'WALMART');
  assert.equal(r.level, 'split');
  assert.deepEqual(r.counts, [['sup', 14], ['draw', 6]]);
  assert.equal(r.why, "Supplies 14 times, Owner's draw 6 times");
});
test('learned: much more than usual is asked', () => {
  const l = learn(past('ACME', 'sup', 5));
  assert.equal(ask(l, 'ACME', { amount: -400 }).level, 'high');
  assert.equal(ask(l, 'ACME', { amount: -900 }).level, 'ask');
});
test('learned: a person or a tax needs three the same; the owner’s own money is always asked', () => {
  assert.equal(ask(learn(past('RAMESH PATEL', 'lab', 2)), 'RAMESH PATEL').level, 'medium');
  assert.equal(ask(learn(past('RAMESH PATEL', 'lab', 3)), 'RAMESH PATEL').level, 'high');
  assert.equal(ask(learn(past('ATM CASH', 'draw', 9)), 'ATM CASH').level, 'medium');
});
test('learned: archived, uncategorized and check numbers never teach; stores are apart', () => {
  assert.equal(learn([...past('A', 'old', 3), ...past('B', 'un', 3), ...past('CHECK #5', 'sup', 3)]).teaching, 0);
  const l = learn([...past('ACME', 'sup', 3, { store: 'n' }), ...past('ACME', 'uti', 3, { store: 's' })], [{ id: 'n' }, { id: 's' }]);
  assert.equal(ask(l, 'ACME', { store: 'n' }).catId, 'sup');
  assert.equal(ask(l, 'ACME', { store: 's' }).catId, 'uti');
  assert.equal(ask(l, 'ACME').level, 'split');
});
test('learned: one odd line out of twenty is only pointed out', () => {
  const txns = [...past('ACME', 'sup', 19), ...past('ACME', 'uti', 1)], before = copy(txns), o = learn(txns).odd();
  assert.deepEqual([o.length, o[0].n, o[0].ids.length], [1, 20, 1]);
  assert.deepEqual(txns, before);
});
test('learned: fast on 20,000 lines', () => {
  const txns = []; for (let i = 0; i < 20000; i++) txns.push({ id: 'z' + i, payee: 'PAYEE ' + String.fromCharCode(65 + i % 26, 65 + (i / 26 | 0) % 26), amount: -20, date: '2025-02-02', categoryId: 'sup' });
  const at = performance.now(), l = learn(txns);
  for (let i = 0; i < 1000; i++) ask(l, txns[i].payee);
  assert.ok(performance.now() - at < 3000, (performance.now() - at) + ' ms');
});

test('the AI alone is never sure; the internet has to say the same', () => {
  const w = (name, conf = 'high', state = 'found') => ({ name, conf, state });
  assert.equal(R.suggestion({ ai: { name: 'X', conf: 'high' } }).conf, 'medium');
  assert.equal(R.suggestion({ ai: { name: 'X', conf: 'high' }, web: w('X', 'low') }).conf, 'medium');
  assert.equal(R.suggestion({ ai: { name: 'X', conf: 'high' }, web: w('X', 'medium') }).conf, 'high');
  assert.equal(R.suggestion({ web: w('X') }).conf, 'high');
  assert.equal(R.suggestion({ ai: { name: 'Y', conf: 'low' }, web: w('X') }).conf, 'high');
  const s = R.suggestion({ ai: { name: 'Y', conf: 'high' }, web: w('X') }); assert.deepEqual([s.name, s.conf], ['X', 'medium']);
});
test('the AI and the internet disagreeing is never sure; the past comes first', () => {
  assert.equal(R.suggestion({ ai: { name: 'X', conf: 'high' }, web: { name: 'Y', conf: 'high', state: 'found' } }).conf, 'medium');
  assert.equal(R.suggestion({ past: { name: 'P', level: 'high' }, ai: { name: 'X', conf: 'high' } }).name, 'P');
  assert.equal(R.suggestion({ past: { name: 'P', level: 'split' }, ai: { name: 'X', conf: 'high' } }), null);
});

test('a packed change is small and puts back exactly', () => {
  const S = { txns: [t('1', 'A', -1, { memo: 'x'.repeat(100) })], accounts: [] };
  const before = copy(S);
  S.txns[0].categoryId = 'new'; S.txns[0].auto = { cat: 'new' };
  const change = R.pack(R.diff(before, copy(S)));
  assert.ok(JSON.stringify(change).length < 200);
  assert.equal(R.revert(S, change).kept, 0);
  assert.deepEqual(S, before);
});

test('Payroll is still offered when the books only have Payroll Taxes', () => {
  const R = globalThis.LedgerDoBooksRules, n = R.missing([{ name: 'Payroll Taxes' }, { name: 'Hotel Supplies' }]).map(c => c.name);
  assert.ok(n.includes('Payroll')); assert.ok(!n.includes('Payroll Taxes')); assert.ok(!n.includes('Supplies'));
});
