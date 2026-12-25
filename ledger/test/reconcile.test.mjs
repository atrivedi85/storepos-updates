// Rules of Reconcile & lock and of the change history. Made-up names and amounts.   Run: node --test ledger/test/reconcile.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../app/reconcile-rules.js'); await import('../app/history-rules.js');
const R = globalThis.LedgerReconcileRules, H = globalThis.LedgerHistoryRules;
const plain = x => JSON.parse(JSON.stringify(x));
const books = () => ({ company: 'Sample Inn LLC', rules: [], accounts: [{ id: 'chk', name: 'Checking', type: 'asset', detail: 'bank' }, { id: 'card', name: 'Card', type: 'liability', detail: 'credit' }, { id: 'sup', name: 'Supplies', type: 'expense' }, { id: 'pow', name: 'Utilities', type: 'expense' }, { id: 'obe', name: 'Opening Balance Equity', type: 'equity' }],
  txns: [
    { id: 'o', date: '2026-09-30', payee: 'Opening balance', amount: 1000, accountId: 'chk', categoryId: 'obe', source: 'opening' },
    { id: 'a', date: '2026-10-05', payee: 'Sample Power', amount: -100.1, accountId: 'chk', categoryId: 'pow', source: 'qbo' },
    { id: 'b', date: '2026-10-20', payee: 'Paper Barn', amount: -40.2, accountId: 'card', categoryId: 'sup', source: 'csv' },
    { id: 'p', date: '2026-10-30', payee: 'CARD PAYMENT', amount: -40.2, accountId: 'chk', categoryId: 'card', source: 'qbo', transferWith: 'h' },
    { id: 'h', date: '2026-11-02', payee: 'PAYMENT THANK YOU', amount: 40.2, accountId: 'card', categoryId: 'x', source: 'csv', ignored: true, matchOf: 'p' },
    { id: 'm', date: '2026-10-31', payee: 'Check 101', amount: -25, accountId: 'chk', categoryId: 'sup', source: 'manual' },
    { id: 'n', date: '2026-11-04', payee: 'Sample Power', amount: -99, accountId: 'chk', categoryId: 'pow', source: 'qbo' }],
  journals: [{ id: 'j', date: '2026-10-15', memo: 'Fix', lines: [{ accountId: 'chk', cents: 500 }, { accountId: 'sup', cents: -500 }] }] });

test('an account\'s lines: both sides of a transfer, the card\'s own date, journals, nothing hidden twice', () => {
  const S = books(), c = R.lines(S, 'card'), k = R.lines(S, 'chk');
  assert.deepEqual(c.map(x => [x.id, x.date, x.cents, x.bank]), [['b', '2026-10-20', -4020, true], ['p', '2026-11-02', 4020, true]]);
  assert.equal(R.sum(k), 100000 - 10010 + 500 - 4020 - 2500 - 9900);
  assert.deepEqual(k.filter(x => !x.bank).map(x => x.id), ['j', 'm']);
});
test('a statement period', () => {
  assert.equal(R.monthBefore('2026-10-31'), '2026-10-01'); assert.equal(R.monthBefore('2026-02-28'), '2026-02-01'); assert.equal(R.monthBefore('2026-10-15'), '2026-09-16'); assert.equal(R.monthBefore('2026-01-15'), '2025-12-16');
});
test('reconcile, the next statement starts from it, changes are noticed, undo', () => {
  const S = books(), sh = R.sheet(S, 'chk', '2026-10-31'), on = new Set(sh.older.concat(sh.now).filter(R.tickedAtFirst).map(x => x.id));
  assert.deepEqual(sh.older.map(x => x.id), ['o']); assert.ok(sh.first);
  const bal = 100000 - 10010 - 4020 + 500, args = { id: 'chk', end: '2026-10-31', bal, recId: 'r1', by: 'Pat', at: 1 };
  assert.equal(R.finish(S, { ...args, ticked: on }), null, 'not at $0.00: nothing is saved'); assert.equal(S.recons, undefined);
  assert.deepEqual(R.hints(sh, on, 500).map(h => [h.k, h.x.id]), [['tick', 'j']]);
  on.add('j'); assert.equal(R.finish(S, { ...args, ticked: on }).n, 4);
  assert.equal(R.check(S, 'chk').off, 0); assert.ok(!S.txns.find(t => t.id === 'm').rec);
  const next = R.sheet(S, 'chk', '2026-11-30'); assert.equal(next.begin, bal); assert.equal(next.start, '2026-11-01'); assert.deepEqual(next.older.map(x => x.id), ['m'], 'the open check is still there'); assert.deepEqual(next.now.map(x => x.id), ['n']);
  assert.equal(R.finish(S, { ...args, end: '2026-10-31', ticked: new Set(), recId: 'r9' }), null, 'the same period is not done twice');
  S.txns.find(t => t.id === 'a').amount = -110.1; const c = R.check(S, 'chk'); assert.equal(c.off, -1000); assert.deepEqual(c.changed.map(x => x.id), ['a']);
  S.txns.find(t => t.id === 'a').amount = -100.1;
  assert.ok(R.finish(S, { ...args, end: '2026-11-30', bal: bal - 9900 - 2500, ticked: new Set(['m', 'n']), recId: 'r2' }));
  assert.equal(R.undo(S, 'r1'), false, 'only the newest'); assert.ok(R.undo(S, 'r2')); assert.ok(R.undo(S, 'r1')); assert.deepEqual(plain(S), plain(books()));
});
test('one line reconciled on both of its accounts', () => {
  const S = books(), t = S.txns.find(x => x.id === 'p');
  assert.ok(R.finish(S, { id: 'card', end: '2026-11-02', bal: 0, ticked: new Set(['b', 'p']), recId: 'c1', by: '', at: 1 }));
  assert.ok(R.finish(S, { id: 'chk', end: '2026-10-31', bal: 100000 - 10010 - 4020, ticked: new Set(['o', 'a', 'p']), recId: 'k1', by: '', at: 1 }));
  assert.deepEqual(t.rec, { card: ['c1', 4020], chk: ['k1', -4020] }); assert.ok(R.undo(S, 'c1')); assert.deepEqual(t.rec, { chk: ['k1', -4020] });
});
test('hints: ticked by mistake, wrong direction, twice, switched digits', () => {
  const S = books(), sh = R.sheet(S, 'chk', '2026-10-31'), on = new Set(['o', 'a', 'p', 'm']);
  assert.deepEqual(R.hints(sh, on, 2500).map(h => h.k), ['untick']); assert.deepEqual(R.hints(sh, on, 5000).map(h => h.k), ['sign']); assert.deepEqual(R.hints(sh, on, 27).map(h => h.k), ['swap']); assert.deepEqual(R.hints(sh, on, 0), []);
  S.txns.push({ ...S.txns[1], id: 'a2' }); const s2 = R.sheet(S, 'chk', '2026-10-31'); assert.ok(R.hints(s2, new Set(['o', 'a', 'a2']), 10010).some(h => h.k === 'double'));
});

const lockCase = change => { const S = books(); S.lock = { through: '2026-10-31' }; const a = H.snap(S); change(S); return H.locked(a, S).map(x => x.id + ':' + x.how); };
const T = (S, id) => S.txns.find(t => t.id === id);
test('the lock stops money changes in the locked time, from any side', () => {
  assert.deepEqual(lockCase(S => { T(S, 'a').amount = -1; }), ['a:changed']); assert.deepEqual(lockCase(S => { T(S, 'a').categoryId = 'sup'; }), ['a:changed']); assert.deepEqual(lockCase(S => { T(S, 'a').date = '2026-11-05'; }), ['a:changed'], 'moved out');
  assert.deepEqual(lockCase(S => { T(S, 'n').date = '2026-10-31'; }), ['n:changed'], 'moved in'); assert.deepEqual(lockCase(S => { S.txns = S.txns.filter(t => t.id !== 'a'); }), ['a:gone']); assert.deepEqual(lockCase(S => { S.txns.push({ ...T(S, 'a'), id: 'z' }); }), ['z:new']);
  assert.deepEqual(lockCase(S => { T(S, 'a').ignored = true; }), ['a:changed']); assert.deepEqual(lockCase(S => { S.journals = []; }), ['j:gone']); assert.deepEqual(lockCase(S => { S.journals[0].lines[0].cents = 1; }), ['j:changed']);
  assert.deepEqual(lockCase(S => { delete S.lock; T(S, 'a').amount = -1; }), ['a:changed'], 'taking the lock off in the same step does not help');
});
test('the lock leaves alone what moves no money', () => {
  assert.deepEqual(lockCase(S => { const t = T(S, 'a'); t.payee = 'X'; t.memo = 'y'; t.att = [1]; t.rec = { chk: ['r', 1] }; t.why = 'z'; }), []);
  assert.deepEqual(lockCase(S => { T(S, 'n').amount = -5; S.txns.push({ id: 'q', date: '2026-11-01', amount: 1, accountId: 'chk', categoryId: 'sup' }); }), []);
  assert.deepEqual(lockCase(S => { S.txns.push({ id: 'i', date: '2026-10-02', amount: 1, accountId: 'chk', categoryId: 'sup', ignored: true }); }), [], 'a left-out line counts nowhere');
  assert.deepEqual(lockCase(S => { delete S.lock; }), []);
});
test('the history in words', () => {
  const S = books(), a = H.snap(S), day = s => s, say = e => H.headline(e, day); assert.equal(H.diff(a, S), null);
  T(S, 'a').categoryId = 'sup'; T(S, 'a').why = 'Your rule: “power”'; let e = H.diff(a, S);
  assert.deepEqual(say(e), ['Changed the category on 1 transaction']); assert.deepEqual(e.i[0].f, { category: ['Utilities', 'Supplies'] }); assert.equal(e.i[0].w, 'Your rule: “power”'); assert.equal(e.lk, undefined);
  S.txns = S.txns.filter(t => t.id !== 'n'); S.txns.push({ id: 'z1', date: '2026-11-09', payee: 'New', amount: 5, accountId: 'chk', categoryId: 'sup', auto: { cat: 'sup' } }); T(S, 'm').ignored = true; S.lock = { through: '2026-10-31' }; S.accounts.push({ id: 'k', name: 'Rent', type: 'expense' });
  e = H.diff(a, S); assert.deepEqual(say(e), ['Locked the books through 2026-10-31', 'Added 1 transaction to Checking', 'Changed the category on 1 transaction', 'Left out 1 transaction', 'Deleted 1 transaction', 'Added 1 account']); assert.equal(e.i.find(x => x.k === '+' && x.o === 'txn').ai, 1);
  const b = H.snap(S); T(S, 'o').amount = 5; assert.equal(H.diff(b, S).lk, 1);
  R.finish(S, { id: 'card', end: '2026-11-02', bal: 0, ticked: new Set(['b', 'p']), recId: 'c1', by: '', at: 1 }); assert.ok(say(H.diff(b, S)).includes('Reconciled Card through 2026-11-02'));
});
test('a big import keeps the count but only the first lines', () => {
  const S = books(), a = H.snap(S); for (let i = 0; i < 500; i++) S.txns.push({ id: 'k' + i, date: '2026-12-01', payee: 'P' + i, amount: -1, accountId: 'chk', categoryId: 'sup' });
  const e = H.diff(a, S); assert.equal(e.n['txn+'], 500); assert.equal(e.i.length, H.MAX_ITEMS); assert.deepEqual(H.headline(e, x => x), ['Added 500 transactions']);
});
