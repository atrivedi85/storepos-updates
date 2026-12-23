// The chat's rules for "show me those payments" (ledger/app/chatlist-rules.js): real ways people ask, short, misspelled, half sentences.
// Every company, name, date and amount here is invented. Run: node --test ledger/test/chatlist.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../app/cardpay.js');
await import('../app/chatlist-rules.js');
const R = globalThis.LedgerChatRules, CP = globalThis.LedgerCardPay;
const TODAY = '2026-12-23';

const A = (id, name, type, detail, sys) => ({ id, name, type, detail: detail || '', sys: sys || '' });
const accounts = [
  A('chk', 'Maple Sample Checking •1111', 'asset', 'bank'), A('biz', 'Business Checking', 'asset', 'bank'),
  A('amex', 'Amex Sample Blue •2222', 'liability', 'credit'), A('citi', 'Citi Sample Red •3333', 'liability', 'credit'),
  A('util', 'Utilities', 'expense'), A('fee', 'Permit Fees', 'expense'), A('travel', 'Travel', 'expense'), A('sup', 'Office Supplies', 'expense'), A('shop', 'Shopping', 'expense'),
  A('inc', 'Room Sales', 'income'), A('obe', 'Opening Balance Equity', 'equity', '', 'obe'), A('uo', 'Uncategorized Expense', 'expense', '', 'uncatOut'), A('ui', 'Uncategorized Money In', 'income', '', 'uncatIn')
];
let n = 0;
const T = (date, payee, amount, accountId, categoryId, more) => Object.assign({ id: 't' + (++n), date, payee, amount, accountId, categoryId, memo: '', source: 'qbo' }, more || {});
const txns = [
  T('2026-01-01', 'Opening balance', 5000, 'chk', 'obe', { source: 'opening', id: 'o1' }),
  T('2026-01-01', 'Opening balance', -700, 'amex', 'obe', { source: 'opening', id: 'o2' }),
  T('2026-09-21', 'CITY PERMIT OFFICE', -111, 'chk', 'fee'), T('2026-08-18', 'CITY PERMIT OFFICE', -222, 'chk', 'fee'), T('2026-07-21', 'CITY PERMIT OFFICE', -333, 'chk', 'fee'),
  T('2026-07-12', 'BLUE TABLET DINER', -14, 'citi', 'travel'), T('2026-07-08', 'THE BOOKLET INN', -15, 'citi', 'travel'),
  T('2026-05-24', 'SAMPLE GARDEN CENTER 12', -55, 'citi', 'shop'), T('2026-04-28', 'ACME GARDEN SUPPLY', -66, 'citi', 'sup'),
  T('2026-11-05', 'RIVER POWER AND LIGHT', -410, 'biz', 'util'), T('2026-12-02', 'RIVER POWER AND LIGHT', -420, 'biz', 'util'), T('2026-09-14', 'RIVER GAS SERVICE', -61, 'biz', 'uo'),
  T('2026-12-21', 'HARBOR HARDWARE #12', -640, 'amex', 'sup'), T('2026-09-03', 'THE HARBOR HARDWARE 34', -89.5, 'amex', 'uo'), T('2026-09-09', 'BIG-BOX SUPERSTORE', -120, 'amex', 'sup'),
  T('2026-02-06', 'ONLINE PAYMENT THANK YOU', 800, 'amex', 'ui', { id: 'p1' }), T('2026-05-12', 'ONLINE PAYMENT THANK YOU', 900, 'amex', 'ui', { id: 'p2' }),
  T('2026-10-02', 'AMEX EPAYMENT ACH PMT', -500, 'chk', 'amex', { id: 'p3', transferWith: 'p3b' }), T('2026-10-02', 'PAYMENT THANK YOU', 500, 'amex', 'chk', { id: 'p3b', matchOf: 'p3', ignored: true }),
  T('2026-09-28', 'CHECK 1042', -300, 'biz', 'sup', { checkNum: '1042' }), T('2026-12-22', 'MOBILE DEPOSIT', 950, 'biz', 'uo'),
  T('2026-03-03', 'SAMPLE IGNORED CAFE', -5, 'biz', 'uo', { ignored: true })
];
const vocab = R.makeVocab(accounts, txns);
const ctx = { acc: vocab.acc, isUncat: t => ['uo', 'ui'].includes(t.categoryId), isCardPay: t => CP.isCardPay(t, vocab.acc.get(t.accountId)) };
const ask = q => R.understand(q, vocab, TODAY);
const run = f => R.apply(f, txns, ctx).hits;
const payees = q => [...new Set(run(ask(q).filter).map(t => t.payee))].sort();

// ---------- pointing at what we are talking about ----------
const POINTING = [
  'show me the transaction', 'Show me the transaction', 'show me the transactions', 'show me those payments', 'show me those transactions', 'show those', 'show them', 'show me them', 'show me these', 'show me these payments',
  'let me see those', 'let me see them', 'let me see it', 'let me see', 'lemme see those', 'can i see those', 'can i see the payments', 'i want to see them', 'i wanna see those transactions', 'pull up those',
  'pull them up', 'bring up those payments', 'list them', 'list those', 'view them', 'display those transactions', 'which ones', 'which ones are they', 'which transactions', 'which payments', 'what are they',
  'what are those', 'what were those', 'what are the ones', 'details', 'detail', 'show details', 'show me the details', 'more details please', 'more info', 'give me the details', 'see transactions',
  'show transactions', 'the transactions please show', 'those', 'those ones', 'these', 'shwo me thsoe', 'shwo me the transactons', 'show me thos paymnets', 'sho me those', 'show me teh transaction', 'pls show those txns',
  'can you show me those transactions?', 'could you please list these', 'show me the 2 payments', 'where are they', 'open the transaction', 'show me it', 'what transactions', 'show me that one'
];
test('pointing: "show me those" and its cousins use the subject, and name nothing new', () => {
  for (const q of POINTING) {
    const u = ask(q);
    assert.ok(u && u.type === 'list', q + ' -> ' + JSON.stringify(u));
    assert.ok(u.ref, q + ' points at the subject');
    assert.ok(R.empty(u.filter), q + ' names nothing: ' + JSON.stringify(u.filter));
  }
});

// ---------- naming something new ----------
const HH = ['HARBOR HARDWARE #12', 'THE HARBOR HARDWARE 34'];
const NAMING = [
  ['let me see permit fees payments', ['CITY PERMIT OFFICE']], ['show me permit fees', ['CITY PERMIT OFFICE']], ['permit payments', ['CITY PERMIT OFFICE']], ['show me the city permit payments', ['CITY PERMIT OFFICE']],
  ['show me harbor hardware', HH], ['harbor hardware charges', HH], ['harborhardware', HH], ['list all harbor hardware purchases', HH],
  ['harbor hardwrae transactions', HH], ['bigbox', ['BIG-BOX SUPERSTORE']], ['pull up big box', ['BIG-BOX SUPERSTORE']], ["show me acme's", ['ACME GARDEN SUPPLY']],
  ['garden purchases', ['ACME GARDEN SUPPLY', 'SAMPLE GARDEN CENTER 12']], ['river power', ['RIVER POWER AND LIGHT']], ['show me utilities', ['RIVER POWER AND LIGHT']], ['utility payments', ['RIVER POWER AND LIGHT']],
  ['travel charges', ['BLUE TABLET DINER', 'THE BOOKLET INN']], ['show me travel', ['BLUE TABLET DINER', 'THE BOOKLET INN']], ['booklet', ['THE BOOKLET INN']], ['shopping', ['SAMPLE GARDEN CENTER 12']],
  ['harbor hardware and superstore', ['BIG-BOX SUPERSTORE'].concat(HH)], ['checks', ['CHECK 1042']], ['show me the checks', ['CHECK 1042']], ['check 1042', ['CHECK 1042']], ['check #1042', ['CHECK 1042']],
  ['show me check number 1042', ['CHECK 1042']], ['office supplies transactions', ['ACME GARDEN SUPPLY', 'BIG-BOX SUPERSTORE', 'CHECK 1042', 'HARBOR HARDWARE #12']]
];
test('naming: a payee or category finds its lines by whole words', () => {
  for (const [q, want] of NAMING) { const u = ask(q); assert.ok(u && u.type === 'list', q + ' -> ' + JSON.stringify(u)); assert.deepEqual(payees(q), want.slice().sort(), q + ' ' + JSON.stringify(u.filter)); }
});

// ---------- dates, amounts, direction, accounts ----------
const FILTERS = [
  ['show me september transactions', { from: '2026-09-01', to: '2026-09-30' }], ['septmber charges', { from: '2026-09-01', to: '2026-09-30' }], ['sept transactions', { from: '2026-09-01', to: '2026-09-30' }],
  ['transactions in sep 2026', { from: '2026-09-01', to: '2026-09-30' }], ['show me december 2025', { from: '2025-12-01', to: '2025-12-31' }], ['transactions for 2025', { from: '2025-01-01', to: '2025-12-31' }],
  ['show me last month', { from: '2026-11-01', to: '2026-11-30' }], ['this month transactions', { from: '2026-12-01', to: '2026-12-31' }], ['list this week', { from: '2026-12-21', to: '2026-12-27' }],
  ['charges last week', { from: '2026-12-14', to: '2026-12-20' }], ['what payments today', { from: TODAY, to: TODAY }], ['transactions yesterday', { from: '2026-12-22', to: '2026-12-22' }],
  ['show last 30 days transactions', { from: '2026-11-23', to: TODAY }], ['last year charges', { from: '2025-01-01', to: '2025-12-31' }], ['transactions from march to june', { from: '2026-03-01', to: '2026-06-30' }],
  ['charges between 9/1 and 9/15', { from: '2026-09-01', to: '2026-09-15' }], ['show 9/14 transactions', { from: '2026-09-14', to: '2026-09-14' }], ['payments on sep 14', { from: '2026-09-14', to: '2026-09-14' }],
  ['transactions since august', { from: '2026-08-01' }], ['charges before march', { to: '2026-02-28' }], ['show Q3 transactions', { from: '2026-07-01', to: '2026-09-30' }],
  ['charges over $500', { min: 500 }], ['show payments over 1,000', { min: 1000 }], ['anything more than 2k', { min: 2000 }, true], ['transactions under 50', { max: 50 }], ['charges less than $20', { max: 20 }],
  ['show payments between $100 and $300', { min: 100, max: 300 }], ['the $89.50 transaction', { equal: 89.5 }], ['show money in', { dir: 'in' }], ['deposits', { dir: 'in' }], ['show me money out', { dir: 'out' }], ['list withdrawals', { dir: 'out' }],
  ['uncategorized', { uncat: true }], ['show uncategorised transactions', { uncat: true }], ['uncatagorized ones', { uncat: true }], ['what transactions are not categorized', { uncat: true }], ['do we have any transactions without a category', { uncat: true }],
  ['card payments', { cardPay: true }], ['credit card payments', { cardPay: true }], ['show me payments to the credit card', { cardPay: true }],
  ['amex transactions', { account: ['amex'] }], ['show me the citi charges', { account: ['citi'] }], ['transactions on 2222', { account: ['amex'] }], ['charges on •3333', { account: ['citi'] }], ['card ending 2222 transactions', { account: ['amex'] }],
  ['business checking transactions', { account: ['biz'] }], ['show me maple checking', { account: ['chk'] }], ['payments to amex', { paidTo: ['amex'] }], ['payments to Amex Sample Blue •2222', { paidTo: ['amex'] }],
  ['biggest 3 charges', { sort: 'largest', limit: 3 }], ['last 5 transactions', { limit: 5 }], ['show me the largest expenses', { sort: 'largest', expense: true }],
  ['show ignored transactions', { ignored: true }], ['show opening balances', { opening: true }]
];
test('filters: dates, amounts, money in or out, accounts, checks, card payments', () => {
  for (const [q, want, loose] of FILTERS) {
    const f = R.parseFilter(q, vocab, TODAY);
    for (const [k, v] of Object.entries(want)) assert.deepEqual(f[k], v, q + ' ' + k + ' ' + JSON.stringify(f));
    if (!loose) assert.ok(!f.groups, q + ' leaves no stray words: ' + JSON.stringify(f.groups));
    const u = ask(q); assert.ok(u && u.type === 'list', q + ' is a request to see: ' + JSON.stringify(u));
  }
});

// ---------- follow-ups ----------
test('follow-ups: only September, totals, why, what, changes', () => {
  for (const q of ['only September', 'just september', 'september only', 'only the september ones', 'what about august', 'and only amex', 'just the ones over 1000', 'only harbor hardware', 'show only sep', 'onyl september'])
    { const u = ask(q); assert.ok(u && u.type === 'list' && u.refine, q + ' -> ' + JSON.stringify(u)); }
  for (const q of ['how much is that in total', 'how much is that', 'how much in total', 'what is the total', 'total those', 'add them up', 'add those up', 'sum them', 'total?', 'how many are there', 'whats the total of these', 'how much are they altogether', 'toal for those'])
    { const u = ask(q); assert.ok(u && u.type === 'total', q + ' -> ' + JSON.stringify(u)); }
  for (const q of ['why is it there', 'why is that there', 'why is this under travel', 'why are those in shopping', 'why is it in utilities?', 'why did that go there', 'how come its there'])
    { const u = ask(q); assert.ok(u && u.type === 'why', q + ' -> ' + JSON.stringify(u)); }
  for (const q of ['what is this one', 'what is this', 'whats that', 'what is that charge', 'who is this', 'wat is this one', 'what is this one for', 'look it up', 'look this up', 'research that', 'search for it'])
    { const u = ask(q); assert.ok(u && u.type === 'what', q + ' -> ' + JSON.stringify(u)); }
  for (const q of ['put them under Utilities', 'move those to Travel', 'categorize these as Shopping', 'put it under utilities', 'move them all to Office Supplies', 'can you put those under Travel', 'ignore those', 'delete these', 'rename them to Sample Co', 'mark these payments as Utilities'])
    { const u = ask(q); assert.ok(u && u.type === 'change' && /ZZSUBJECT/.test(u.command), q + ' -> ' + JSON.stringify(u)); }
});

test('totals by name are worked out here; general questions still go to the AI', () => {
  for (const q of ['total harbor hardware charges', 'how many harbor hardware transactions']) { const u = ask(q); assert.ok(u && u.type === 'total' && !u.ref, q + ' -> ' + JSON.stringify(u)); }
  for (const q of ['What were our biggest expenses last month?', 'How much do we owe on all credit cards?', 'What did we spend on utilities?', 'Our utilities this month?', 'how much did we spend last month', 'how much did we spend at harbor hardware', 'how much have we paid river power', 'why is my profit low', 'how do I import a statement',
    'can I deduct these charges', 'what is depreciation', 'hello', 'thanks', 'thank you', 'ok', 'yes', 'towels for the rooms', 'this is the man who fixes our AC', 'new TVs for the rooms', 'skip it', 'it was for the pool',
    'show me the balance sheet', 'open the import page', 'show me my invoices', 'run the P&L for last year', 'what is the balance of amex', 'show me how to add a company', 'Move all that say SPECTRUM to Utilities', 'ignore everything that says PAYMENT THANK YOU', 'delete all transactions that say SAMPLE', 'move all RIVER GAS to Utilities'])
    assert.equal(ask(q), null, q + ' -> ' + JSON.stringify(ask(q)));
});

test('there are at least 120 ways tried', () => { assert.ok(POINTING.length + NAMING.length + FILTERS.length >= 120, String(POINTING.length + NAMING.length + FILTERS.length)); });

// ---------- the three things that went wrong ----------
test('"let" is never found inside a longer word', () => {
  assert.ok(!R.wordIs('let', 'tablet') && !R.wordIs('let', 'booklet'));
  assert.deepEqual(payees('let me see permit fees payments'), ['CITY PERMIT OFFICE']);
  assert.ok(R.wordIs('util', 'utilities') && R.wordIs('payment', 'payments') && !R.wordIs('tax', 'taxi') && !R.wordIs('out', 'outdoor'));
});
test('opening balances, ignored lines and the twin of a transfer are left out unless asked for', () => {
  const all = run({});
  assert.ok(!all.some(t => t.source === 'opening' || t.ignored || t.matchOf));
  assert.deepEqual(run(R.parseFilter('payments to amex', vocab, TODAY)).map(t => t.id), ['p3', 'p2', 'p1']);
  assert.ok(run(R.parseFilter('amex transactions', vocab, TODAY)).every(t => t.source !== 'opening'));
  assert.equal(run(R.parseFilter('opening balances', vocab, TODAY)).length, 2);
});
test('newest first, and only lines that fit', () => {
  const d = run(R.parseFilter('permit fees', vocab, TODAY)).map(t => t.date);
  assert.deepEqual(d, ['2026-09-21', '2026-08-18', '2026-07-21']);
  assert.equal(run(R.merge(R.parseFilter('permit fees', vocab, TODAY), R.parseFilter('only september', vocab, TODAY))).length, 1);
});

test('the AI may only give a filter from the fixed list, and code checks it', () => {
  assert.deepEqual(R.fromAI('Sure: {"words":["hardware","DROP TABLE"],"min":100,"evil":"x","account":"Amex Sample Blue •2222","category":"nope"}', vocab), { groups: [['hardware']], account: ['amex'], min: 100 });
  for (const bad of ['no idea', '{}', '{"delete":true}', '{"from":"last week"}', '[1,2]', '{"words":["zzzz"]}', '{broken']) assert.equal(R.fromAI(bad, vocab), null, bad);
});

test('bold and lists are drawn, dates read MM/DD/YYYY, and no HTML from the AI gets through', () => {
  const h = R.markdown('The **Permit** total is **$5**.\n\n* **Amex**: one\n- two on 2026-03-05\n\n1. first\n2. second\n<img src=x onerror=alert(1)> <b>no</b> a * b Mar 6, 2026');
  assert.match(h, /<b>Permit<\/b>/); assert.match(h, /<ul><li><b>Amex<\/b>: one<\/li><li>two on 03\/05\/2026<\/li><\/ul>/); assert.match(h, /<ol><li>first<\/li><li>second<\/li><\/ol>/);
  assert.ok(!h.includes('**') && !h.includes('<img') && !h.includes('<b>no') && h.includes('&lt;img') && h.includes('03/06/2026') && h.includes('a * b'));
});

test('amounts typed without "$": "find the 899 charge", "what is this 80,000"', () => {
  const V = R.makeVocab(accounts, txns), f = q => R.parseFilter(q, V, TODAY);
  for (const [q, v] of [['find the 899 charge', 899], ['what is this 80,000', 80000], ['find 450', 450], ['where is the 80000 check', 80000], ['who did we pay 80000 to', 80000]]) assert.equal(f(q).equal, v, q);
  for (const q of ['the 2222 payments', 'show me the 2026 payments', 'the 2 card payments', 'check 1042', 'last 3 charges']) assert.equal(f(q).equal, undefined, q);
  for (const q of ['what is this 80,000', 'where is the 80000 check', 'who did we pay 80000 to']) {
    const u = R.understand(q, V, TODAY); assert.equal(u && u.type, 'list', q); assert.equal(u.ref, false, q);
  }
});
test('"big" and "not" are not a payee or an account; "how much was it" after a name is about that name', () => {
  const V = R.makeVocab(accounts.concat(A('dep', 'Bank Deposits (not income)', 'asset', '', 'deposits')), txns);
  const big = R.parseFilter('show big payments over 5000', V, TODAY); assert.equal(big.groups, undefined); assert.equal(big.min, 5000);
  assert.equal(R.parseFilter('the tablet diner is not travel', V, TODAY).account, undefined);
  assert.equal(R.understand('amex bill how much was it last month', V, TODAY).ref, false);
  assert.equal(R.understand('how much was it', V, TODAY).ref, true);
});
test('"find the 899 charge" means the amount, not the line on the screen', () => {
  const V = R.makeVocab(accounts, txns);
  assert.equal(R.understand('find the 899 charge', V, TODAY).ref, false);
  assert.equal(R.understand('amex bill how much was it last month', V, TODAY).type, 'total');
});
