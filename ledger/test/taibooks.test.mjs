// Run:  node --test ledger/test/taibooks.test.mjs
// Ledger Desk answers TrivediAI (ledger/app/taibooks-rules.js): what the Ledger Desk tab says to the TrivediAI tab, and what it never says.
// The real rule files answer; every name and figure is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../app/core.js'); await import('../app/chatlist-rules.js'); await import('../app/askbooks-rules.js'); await import('../app/taibooks-rules.js');
const A = globalThis.LedgerAskBooks, R = globalThis.LedgerChatRules, T = globalThis.LedgerTaiBooks;

const TODAY = '2026-12-23', SECRET = 'KEY-made-up-0123456789abcdef';
const acct = (id, name, type, detail, sys) => ({ id, name, type, detail: detail || 'other', sys: sys || '' });
const accounts = [acct('chk', 'Business Checking', 'asset', 'bank'), acct('amex', 'Amex Rewards 1001', 'liability', 'credit'), acct('citi', 'Citi Rewards 3003', 'liability', 'credit'),
  acct('un', 'Uncategorized Expense', 'expense', 'other', 'uncatOut'), acct('obe', 'Opening Balance Equity', 'equity', 'other', 'obe'),
  acct('util', 'Utilities', 'expense'), acct('travel', 'Travel', 'expense'), acct('sales', 'Sales', 'income')];
let n = 0;
const t = (date, payee, amount, accountId, categoryId, more) => Object.assign({ id: 'txn-id-' + n++, date, payee, amount, accountId, categoryId, source: 'qbo', memo: '' }, more);
const txns = [t('2026-01-01', 'Opening balance', 9000, 'chk', 'obe', { source: 'opening' })];
for (let m = 1; m <= 11; m++) { const d = x => '2026-' + String(m).padStart(2, '0') + '-' + x; txns.push(t(d('05'), 'NORTH POWER CO', -(400 + m), 'chk', 'util'), t(d('20'), 'SKY AIR', -350, 'citi', 'travel'), t(d('25'), 'Counter sales', 3000 + m, 'chk', 'sales')); }
txns.push(t('2026-11-28', 'PAT <b>SAMPLE</b>', -75, 'chk', 'util', { memo: 'ref 4111 1111 1111 1111' }));
const S = { company: 'Sample Corner Shop', accounts, txns, secretKey: SECRET };
const books = () => ({ accounts: S.accounts, txns: S.txns, journals: [], isUncat: x => x.categoryId === 'un', isCardPay: () => false, dups: () => [] });

function world(over = {}) {
  const w = { unlocked: true, user: 'sam@example.com', yes: true, asked: 0, file: 'co-file-1', seq: 0, ...over };
  w.r = T.make({ user: w.user, unlocked: () => w.unlocked, company: () => ({ file: w.file, name: S.company }), yes: () => w.yes, askYes: () => { w.asked++; },
    parse: q => A.parse(q, R.makeVocab(S.accounts, S.txns), TODAY), answer: (u, pick) => A.answer(u, books(), TODAY, pick), money: A.money, book: () => S, rand: () => 'pick' + String(++w.seq).padStart(20, '0') });
  w.send = (more, base) => w.r.handle({ t: 'tai-books', v: 1, id: 'abcdef0123456789abcd', user: 'sam@example.com', ...base, ...more });
  return w;
}
const q = (w, text, more) => w.send({ op: 'ask', q: text, ...more });

test('hello: says books are open and the company name, nothing else', async () => {
  const r = await world().send({ op: 'hello' });
  assert.deepEqual(r, { t: 'tai-books-re', id: 'abcdef0123456789abcd', ok: true, open: true, companies: ['Sample Corner Shop'], yes: true });
  assert.equal((await world({ yes: null }).send({ op: 'hello' })).yes, null);
});

test('a plain money question gets the same answer Ledger Desk gives, as plain data', async () => {
  const r = await q(world(), 'how much did we pay north power this year');
  const u = A.parse('how much did we pay north power this year', R.makeVocab(S.accounts, S.txns), TODAY), a = A.answer(u, books(), TODAY);
  assert.equal(r.ok, true); assert.equal(r.say, a.say); assert.match(r.say, /^You paid \$4,466\.00 to NORTH POWER CO/);
  assert.deepEqual(Object.keys(r).sort(), ['choices', 'company', 'id', 'items', 'note', 'ok', 'say', 't', 'text']);
  assert.equal(r.text, 'Ledger Desk \u00b7 Sample Corner Shop\n' + a.say);
  const p = await q(world(), 'what is my profit this year');
  assert.match(p.say, /profit of \$/); assert.ok(p.items.length >= 2); assert.ok(p.items.every(x => x.length === 3 && typeof x[1] === 'string' && /^-?\$[\d,]+\.\d\d$/.test(x[1])), 'amounts arrive as written money');
  assert.match(p.text, /\n- Sales: \$33,066\.00 \(income\)/);
});

test('never a key, the books, a transaction id or an export in a reply', async () => {
  for (const text of ['what is my profit this year', 'how much did we pay north power', 'what is in the bank', 'what do i owe', 'what was the 75 charge for', 'how much did we pay sky air in march', 'any double charges']) {
    const r = await q(world(), text), j = JSON.stringify(r);
    assert.equal(r.ok, true, text);
    assert.ok(!j.includes(SECRET) && !j.includes('txn-id-') && !j.includes('"ids"') && !j.includes('"total"') && !j.includes('accountId') && !j.includes('"txns"'), text + ': ' + j.slice(0, 200));
    assert.ok(j.length < 9000 && r.text.length <= 3000);
  }
  const w = await q(world(), 'what was the 75 charge for');
  assert.ok(!/[<>]/.test(JSON.stringify(w)), 'no angle brackets from a payee name'); assert.ok(!w.text.includes('4111'), 'a card-like number in a memo is blanked'); assert.match(w.text, /\[removed\]/);
});

test('refuses when the books are locked, for another person, and for anything that is not one of the two questions', async () => {
  assert.deepEqual(await q(world({ unlocked: false }), 'what is my profit'), { t: 'tai-books-re', id: 'abcdef0123456789abcd', ok: false, why: 'locked' });
  assert.deepEqual(await world({ unlocked: false }).send({ op: 'hello' }), { t: 'tai-books-re', id: 'abcdef0123456789abcd', ok: false, why: 'locked' });
  for (const user of ['pat@example.com', '', undefined, 7]) assert.deepEqual(await world().send({ op: 'ask', q: 'what is my profit', user }), { t: 'tai-books-re', id: 'abcdef0123456789abcd', ok: false, why: 'user' });
  assert.equal((await world().send({ op: 'hello', user: 'SAM@example.com' })).ok, true, 'the same name in other letters is the same person');
  const w = world();
  for (const m of [null, 'hello', 7, {}, { t: 'tai-books', v: 1, id: 'abcdef0123456789abcd', op: 'export' }, { t: 'tai-books', v: 1, id: 'abcdef0123456789abcd', op: 'key' }, { t: 'tai-books', v: 2, id: 'abcdef0123456789abcd', op: 'hello' },
    { t: 'other', v: 1, id: 'abcdef0123456789abcd', op: 'hello' }, { t: 'tai-books', v: 1, id: 'short', op: 'hello' }, { t: 'tai-books', v: 1, op: 'hello' }, { t: 'tai-books-re', id: 'abcdef0123456789abcd', ok: true }])
    assert.equal(await w.r.handle(m), null, JSON.stringify(m));
});

test('only the fixed kinds of question; the rest is "no" and goes nowhere', async () => {
  for (const text of ['undo', 'all north power is travel', 'why is sky air travel', 'sky air is not travel', 'write me a poem about my profit', 'show me every transaction', 'export the books', '', 'x'.repeat(141)])
    assert.deepEqual(await q(world(), text), { t: 'tai-books-re', id: 'abcdef0123456789abcd', ok: false, why: 'no' }, text);
  assert.equal((await world().send({ op: 'ask', q: { a: 1 } })).why, 'no');
  assert.equal((await q(world(), 'what is my profit', { company: 'Other Company LLC' })).why, 'company');
  assert.equal((await q(world(), 'what is my profit', { company: 'sample corner shop' })).ok, true);
  assert.equal((await q(world(), 'what is my profit', { company: 7 })).why, 'company');
});

test('the yes for the company: asked once here, off means off', async () => {
  const a = world({ yes: null });
  assert.deepEqual(await q(a, 'what is my profit this year'), { t: 'tai-books-re', id: 'abcdef0123456789abcd', ok: false, why: 'ask' }); assert.equal(a.asked, 1, 'Ledger Desk asks the person');
  a.yes = true; assert.equal((await q(a, 'what is my profit this year')).ok, true);
  const b = world({ yes: false });
  assert.deepEqual(await q(b, 'what is my profit this year'), { t: 'tai-books-re', id: 'abcdef0123456789abcd', ok: false, why: 'off' }); assert.equal(b.asked, 0, 'turned off: not asked again');
  const c = world(); c.yes = () => { throw new Error('offline'); };
  assert.equal((await world({ yes: Promise.reject(new Error('x')) }).send({ op: 'ask', q: 'what is my profit' })).why, 'error');
});

test('"which one did you mean": the other tab only gets labels and a random key', async () => {
  const w = world(), r = await q(w, 'what do i owe on rewards');
  assert.equal(r.ok, true); assert.deepEqual(r.choices.map(c => c.label), ['Amex Rewards 1001', 'Citi Rewards 3003']);
  assert.ok(r.choices.every(c => Object.keys(c).sort().join() === 'k,label' && !JSON.stringify(c).includes('amex')), 'no account id in a choice');
  assert.match(r.text, /It fits more than one thing: Amex Rewards 1001; Citi Rewards 3003\. Ask the person which one they mean\./);
  const p = await q(w, 'what do i owe on rewards', { pick: r.choices[1].k });
  assert.match(p.say, /^You owe \$3,850\.00 on Citi Rewards 3003/);
  assert.equal((await q(w, 'what do i owe on rewards', { pick: 'nope' })).why, 'no');
  assert.equal((await q(w, 'what do i owe on rewards', { pick: { type: 'acct', id: 'chk' } })).why, 'no', 'a made-up pick is not taken');
  w.file = 'co-file-2'; assert.equal((await q(w, 'what do i owe on rewards', { pick: r.choices[0].k })).why, 'no', 'another company was opened');
});
