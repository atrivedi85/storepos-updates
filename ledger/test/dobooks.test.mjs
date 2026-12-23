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
  assert.equal(R.suggestion({ ai: { name: 'X', conf: 'high' }, web: { name: 'Y', conf: 'high', state: 'found' } }).name, 'X');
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

test('when the pop-up may show', () => {
  const x = { waiting: 3, canEdit: true, laterOn: null, today: '2026-01-02', opened: false, dialog: false, typing: false, busy: false, quiet: true, view: 'dashboard' };
  assert.equal(R.mayPop(x), true);
  assert.equal(R.mayPop({ ...x, laterOn: '2026-01-01' }), true);
  for (const no of [{ waiting: 0 }, { canEdit: false }, { laterOn: '2026-01-02' }, { opened: true }, { dialog: true }, { typing: true }, { busy: true }, { quiet: false }, { view: 'reports' }]) assert.equal(R.mayPop({ ...x, ...no }), false, JSON.stringify(no));
});
