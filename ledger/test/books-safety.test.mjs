// Safety of the parts without a screen, on random made-up changes: a step can always be put back, a line the person changed since
// is left alone, and the page loads what start-up work needs before it starts. Run: node ledger/test/books-safety.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
await import('../app/dobooks-rules.js');
const R = globalThis.LedgerDoBooksRules;
const copy = v => JSON.parse(JSON.stringify(v));
let s = 41; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647), int = n => Math.floor(rnd() * n), pick = a => a[int(a.length)];

const books = () => ({ accounts: ['bank', 'sav', 'a', 'b', 'c'].map(id => ({ id, name: id })), rules: [],
  txns: Array.from({ length: 500 }, (_, i) => ({ id: 't' + i, date: '2026-0' + (1 + int(9)) + '-11', payee: pick(['ACORN', '上海商店', '', 'CAFÉ']) + int(9), amount: pick([-12.5, -12.5, 0, 40, -2600]), accountId: 'bank', categoryId: pick(['a', 'b']) })) });
function step(S) {   // what a run does to books
  for (let i = 0; i < 60; i++) { const t = pick(S.txns); t.categoryId = pick(['c', 'sav', 'new']); if (rnd() < 0.5) t.why = 'x'; else delete t.why; if (rnd() < 0.3) t.store = 'n'; }
  for (let i = 0; i < 6; i++) { const k = pick(S.txns), h = pick(S.txns); if (k === h || k.transferWith || k.matchOf || h.transferWith || h.matchOf) continue; k.transferWith = h.id; k.categoryId = 'sav'; h.matchOf = k.id; h.ignored = true; }
  S.accounts.push({ id: 'new', name: 'Made by the run' });
  (S.payeeInfo || (S.payeeInfo = {}))['acorn'] = { what: 'w' };
}

test('a step put back gives exactly the books from before, many times over', () => {
  for (let n = 0; n < 30; n++) {
    const S = books(), before = copy(S); step(S);
    const change = R.pack(R.diff(before, copy(S)));
    assert.equal(R.revert(S, change).kept, 0);
    assert.deepEqual(S, before);
  }
});
test('a line the person changed since is left as he has it, and the rest goes back', () => {
  for (let n = 0; n < 30; n++) {
    const S = books(), before = copy(S); step(S);
    const change = R.pack(R.diff(before, copy(S)));
    const t = S.txns.find(t => t.categoryId === 'c' && !t.transferWith && !t.matchOf); t.categoryId = 'b'; t.memo = 'mine';
    const mine = copy(t);
    R.revert(S, change);
    assert.deepEqual(S.txns.find(x => x.id === t.id), mine);
    assert.deepEqual(S.txns.filter(x => x.id !== t.id), before.txns.filter(x => x.id !== t.id));
  }
});
test('a match put back also drops the note the card rules add to it later', () => {
  const before = { accounts: [], txns: [{ id: 'k', categoryId: 'u' }, { id: 'h', categoryId: 'u' }] }, S = copy(before);
  Object.assign(S.txns[0], { categoryId: 'visa', transferWith: 'h' }); Object.assign(S.txns[1], { matchOf: 'k', ignored: true });
  const change = R.pack(R.diff(before, copy(S)));
  S.txns[0].cardAuto = { to: 'visa', how: 'matched', with: 'h' };   // cardpay.js, the next time the books are opened
  R.revert(S, change);
  assert.deepEqual(S, before);
});
test('the page loads what start-up work needs before the app', () => {
  const src = fs.readFileSync(new URL('../app/bridge.js', import.meta.url), 'utf8');
  const list = JSON.parse(/\[('core\.js'[^\]]*)\]\.forEach/.exec(src)[0].replace(/\.forEach$/, '').replace(/'/g, '"'));
  const before = (a, b) => assert.ok(list.indexOf(a) >= 0 && list.indexOf(a) < list.indexOf(b), a + ' before ' + b);
  ['core.js', 'merchants.js', 'cardpay.js', 'payeeclean.js', 'dobooks-rules.js'].forEach(f => before(f, 'app.js'));
  ['app.js', 'ai.js', 'aiconsent.js', 'payeelookup.js'].forEach(f => before(f, 'dobooks.js'));
  before('dobooks.js', 'autobooks.js'); before('autobooks.js', 'hooks.js');
});
