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

// ---------------- the person said yes to "sort by myself" (Dec 23 2026) ----------------
const web = (name, category, conf = 'high', what) => ({ name: category, conf, state: 'found', what: what === undefined ? name + ' sells sample things' : what });
const plain = payee => ({ payee, kind: '', dir: 'out' });

test('a line "Looks right" was pressed on teaches; one the program filed and nobody touched does not', () => {
  const auto = extra => Object.assign({ auto: { cat: 'sup' } }, extra);
  assert.equal(R.weight(Object.assign({ categoryId: 'sup' }, auto())), 0);
  assert.equal(R.weight({ categoryId: 'sup', auto: { cat: 'sup', ok: 1 } }), 3);
  assert.equal(R.weight(Object.assign({ categoryId: 'uti' }, auto())), 3);   // moved by a person
  assert.equal(learn(past('LOOKED AT', 'sup', 2, { auto: { cat: 'sup' } })).teaching, 0);
  assert.equal(ask(learn(past('LOOKED AT', 'sup', 2, { auto: { cat: 'sup', ok: 1 } })), 'LOOKED AT').level, 'high');
});

test('files by itself: the internet, about this name, high or medium; never low, not found or about something else', () => {
  const own = (know, name = 'QUARTZ HARBOR') => R.own(plain(name), know, name);
  assert.deepEqual([own({ web: web('Quartz Harbor', 'Supplies', 'medium') }).src, own({ web: web('Quartz Harbor', 'Supplies', 'medium') }).conf], ['web', 'medium']);
  assert.equal(own({ web: web('Quartz Harbor', 'Supplies', 'low') }), null);
  assert.equal(own({ web: Object.assign(web('Quartz Harbor', 'Supplies'), { state: 'none' }) }), null);
  assert.equal(own({ web: web('Quartz Harbor', 'Supplies', 'high', '') }), null);
  assert.equal(own({ web: web('x', 'Supplies', 'high', 'A different company altogether') }), null);
  assert.equal(own({ ai: { name: 'Supplies', conf: 'high' } }), null, 'the AI alone never files');
  assert.equal(own({ ai: { name: 'Advertising', conf: 'high' }, web: web('Quartz Harbor', 'Security') }).name, 'Security', 'the internet wins');
});

test('files by itself: the past and the internet disagreeing clearly asks; the person’s own answer wins', () => {
  const past_ = (level, extra) => Object.assign({ name: 'Utilities', level }, extra);
  const own = past => R.own(plain('QUARTZ HARBOR'), { past, web: web('Quartz Harbor', 'Supplies') }, 'QUARTZ HARBOR');
  assert.equal(own(past_('high')), null);
  assert.equal(own(past_('high', { told: true })).name, 'Utilities');
  assert.equal(own(past_('split')), null);
  assert.equal(own(past_('medium')), null);
  assert.equal(R.own(plain('QUARTZ HARBOR'), { past: past_('medium'), web: web('Quartz Harbor', 'Utilities') }, 'QUARTZ HARBOR').src, 'web');
  for (const kind of ['person', 'check', 'tax']) assert.equal(R.own({ payee: 'X', kind, dir: 'out' }, { web: web('X', 'Supplies') }, 'X'), null, kind);
  for (const kind of ['deposit', 'transfer']) assert.equal(R.own({ payee: 'X', kind, dir: 'in' }, { list: { name: 'Sales' } }, 'X'), null, kind);
});

test('files by itself: never money paid out as income, never a bank account, never a big one as an asset', () => {
  const ok = (src, account, amount = -10, told) => R.ownOk(plain('QUARTZ'), { src, told }, account, amount);
  assert.equal(ok('web', { type: 'expense' }, -9000), true);
  assert.equal(ok('web', { type: 'asset' }), false);
  assert.equal(ok('past', { type: 'asset' }, -9000), false);
  assert.equal(ok('past', { type: 'asset' }, -100), true);
  assert.equal(ok('past', { type: 'income' }), false);
  assert.equal(ok('past', { type: 'equity' }), false);
  assert.equal(ok('past', { type: 'equity' }, -10, true), true);
  assert.equal(ok('list', { type: 'expense', detail: 'bank' }), false);
  assert.equal(R.ownOk(plain('SAMPLE LENDING'), { src: 'web' }, { type: 'expense' }, -10), false);
});

test('two usual sizes: each line goes by its size, one in between stays a question', () => {
  const list = [...[1000, 1100].map(amt => ({ cat: 'sup', amt })), ...[5000, 5200].map(amt => ({ cat: 'lab', amt }))];
  assert.equal(R.bySize(list, 1200).cat, 'sup');
  assert.equal(R.bySize(list, 4500).cat, 'lab');
  assert.equal(R.bySize(list, 2400).cat, '');
  assert.equal(R.bySize(list.slice(0, 2), 1200), null);
  assert.equal(R.bySize([{ cat: 'sup', amt: 50 }, { cat: 'sup', amt: 60 }, { cat: 'lab', amt: 55 }, { cat: 'lab', amt: 58 }], 55), null);
});

const chart = [['pay', 'Payroll', 'expense'], ['uti', 'Utilities', 'expense'], ['bank', 'Checking', 'asset']].map(([id, name, type]) => ({ id, name, type }));
const simKey = x => String(x.payee).toUpperCase().replace(/#?\s*\d+/g, '').trim() + '|' + (x.amount < 0 ? 'o' : 'i');
const follow = (answered, waiting, history = answered) => R.follow({ accounts: chart, answered, waiting, history, key: simKey });
const line = (id, payee, amount, categoryId = 'un', date = '2026-05-10') => ({ id, payee, amount, categoryId, date, accountId: 'bank' });

test('one answer: the other waiting lines of the payee and direction follow, big ones too; not money the other way', () => {
  const waiting = [line('b', 'A SAMPLE #12', -40), line('c', 'A SAMPLE #9', -9000), line('d', 'A SAMPLE', 40), line('e', 'A SAMPLE ITEM FEE', -35), line('f', 'ANOTHER', -40)];
  assert.deepEqual(follow([line('a', 'A SAMPLE #7', -45, 'pay')], waiting)[0].ids, ['b', 'c']);
  assert.deepEqual(follow([line('a', 'A SAMPLE', -45, 'bank')], waiting), []);
});

test('one answer for a payee split by size: only the lines of about that size', () => {
  const history = [line('1', 'CREW', -1000, 'pay'), line('2', 'CREW', -1050, 'pay'), line('3', 'CREW', -5000, 'uti'), line('4', 'CREW', -5100, 'uti')];
  const out = follow([line('5', 'CREW', -1020, 'pay')], [line('a', 'CREW', -990), line('b', 'CREW', -5050), line('c', 'CREW', -2400)], history);
  assert.deepEqual(out.map(g => g.ids), [['a']]);
});

test('a bounced payment: same account, same amount, within 5 days, the payee’s words, expense only, once', () => {
  const run = txns => R.bounces({ txns, accounts: chart, deposit: x => x.categoryId === 'un' });
  const paid = line('p', 'SAMPLE POWER CO', -120, 'uti', '2026-05-10');
  const back = (id, payee, date, amount = 120, extra) => Object.assign(line(id, payee, amount, 'un', date), extra);
  assert.deepEqual(run([paid, back('r', 'RETURNED PAYMENT SAMPLE POWER', '2026-05-13')]), [{ id: 'r', from: 'p', catId: 'uti' }]);
  assert.equal(run([paid, back('r', 'REVERSAL SAMPLE POWER', '2026-05-16')]).length, 0, 'too late');
  assert.equal(run([paid, back('r', 'REVERSAL SAMPLE POWER', '2026-05-09')]).length, 0, 'before the payment');
  assert.equal(run([paid, back('r', 'REVERSAL SAMPLE POWER', '2026-05-12', 121)]).length, 0);
  assert.equal(run([paid, back('r', 'REVERSAL OTHER PEOPLE', '2026-05-12')]).length, 0);
  assert.equal(run([paid, back('r', 'REVERSAL SAMPLE POWER', '2026-05-12', 120, { accountId: 'other' })]).length, 0);
  assert.equal(run([Object.assign({}, paid, { categoryId: 'bank' }), back('r', 'REVERSAL SAMPLE POWER', '2026-05-12')]).length, 0);
  assert.equal(run([paid, back('r', 'REVERSAL SAMPLE POWER', '2026-05-12'), back('s', 'REVERSAL SAMPLE POWER', '2026-05-13')]).length, 1);
});

test('found on the internet, but asked: a customer of the company, and insurance that is not insurance', () => {
  const R = globalThis.LedgerDoBooksRules, it = p => ({ payee: p, kind: '', dir: 'out' }), w = (name, what, conf) => ({ state: 'found', name, what, conf: conf || 'high' });
  const lodge = w('Travel', 'Sample Lodging Card is a corporate lodging service');
  assert.equal(R.own(it('SAMPLE LODGING CARD'), { web: lodge }, 'SAMPLE LODGING CARD').name, 'Travel');
  assert.equal(R.own(it('SAMPLE LODGING CARD'), { web: lodge, payer: true }, 'SAMPLE LODGING CARD'), null);
  assert.equal(R.own(it('SAMPLE PAY'), { web: w('Bank & Card Fees', 'Sample Pay is a card processor'), payer: true }, 'SAMPLE PAY').name, 'Bank & Card Fees');
  assert.equal(R.own(it('SAMPLE SECURITY'), { web: w('Insurance', 'Sample Security provides alarm monitoring and protection', 'medium') }, 'SAMPLE SECURITY'), null);
  assert.equal(R.own(it('SAMPLE MUTUAL'), { web: w('Insurance', 'Sample Mutual is an insurance company') }, 'SAMPLE MUTUAL').name, 'Insurance');
});
test('brand names that are ordinary words', async () => {
  await import('../app/merchants.js'); const M = globalThis.LedgerMerchants, c = p => (M.lookup(p, '') || {}).category;
  for (const p of ['DELTA AIR LINES', 'DELTA 0062341', 'SHELL OIL 57441', 'MARATHON 1234 SAMPLETOWN KY', 'TARGET 00014811']) assert.ok(c(p), p);
  for (const p of ['MARLIN DELTA FOODS', 'PILOT ROCK LANDSCAPING', 'LIBERTY LOCKSMITHS', 'UNITED PEST CONTROL']) assert.ok(!/Travel|Auto|Insurance/.test(c(p) || ''), p + ' ' + c(p));
});
