// 1099 rules. Every name, amount and tax number is invented.   Run: node --test ledger/test/t1099.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../app/core.js'); await import('../app/t1099-rules.js');
const R = globalThis.Ledger1099Rules;
const ACC = [['chk', 'asset', 'bank'], ['visa', 'liability', 'credit'], ['loan', 'liability', 'loan'], ['rep', 'expense'], ['rent', 'expense'], ['sup', 'expense'], ['law', 'expense'], ['wage', 'expense'], ['un', 'expense'], ['draw', 'equity'], ['build', 'asset', 'other']].map(([id, type, detail]) => ({ id, name: id, type, detail }));
const B = { rep: 'repairs', rent: 'rent', sup: 'supplies', law: 'legal', wage: 'wages', draw: 'draw', build: 'asset', loan: 'none', un: '' };
const run = (list, t99, y = '2026') => {
  const S = { t99, txns: list.map((x, i) => ({ id: 't' + i, date: x[3] || y + '-05-05', payee: x[0], amount: x[1], categoryId: x[2], accountId: x[4] || 'chk', memo: x[5] || '' })) };
  const wording = p => !String(p).toLowerCase().split(/[^a-z]+/).filter(w => w.length > 1 && !['check', 'on', 'us', 'debit'].includes(w)).length;
  return R.build(S, y, { live: S.txns, acc: id => ACC.find(a => a.id === id), bucket: a => B[a.id], isUncat: t => t.categoryId === 'un', isBankWording: wording });
};
const say = b => b.rows.map(r => [r.label, r.kind, r.cents / 100, r.state]);
const full = o => ({ id: 'p1', keys: ['joe fixit'], label: 'Joe Fixit', name: 'Joseph Fixit', cls: 'person', tt: 'SSN', tin: '400-11-2233', street: '1 Sample St', city: 'Sampleton', state: 'IN', zip: '47700', ...o });

test('limits and due days', () => {
  assert.equal(R.limit('nec', '2025'), 60000); assert.equal(R.limit('nec', '2026'), 200000); assert.equal(R.limit('rent', '2026'), 200000); assert.equal(R.limit('gross', '2026'), 60000);
  assert.deepEqual(R.dueDates('2026'), { nec: '2027-02-01', copy: '2027-02-01', miscPaper: '2027-03-01', misc: '2027-03-31' }); assert.equal(R.dueDates('2025').nec, '2026-02-02');
});
test('names: check numbers and store numbers do not split a person; two people stay two', () => {
  assert.equal(R.keyOf('Check 2041 Handyman Joe'), R.keyOf('HANDYMAN JOE #12')); assert.notEqual(R.keyOf('Check 1 Handyman Joe'), R.keyOf('Check 2 Handyman Bob')); assert.equal(R.keyOf('Zelle payment to Ana Lopez 8837261'), 'ana lopez'); assert.equal(R.keyOf('CHECK 1176'), '');
});
test('$2,000 exactly counts, one cent less does not', () => {
  assert.deepEqual(say(run([['Joe Fixit', -1500, 'rep'], ['Check 12 Joe Fixit', -500, 'rep'], ['Ann Mop', -1999.99, 'rep']])), [['Joe Fixit', 'nec', 2000, 'w9'], ['Ann Mop', 'nec', 1999.99, 'small']]);
  assert.equal(run([['Joe Fixit', -700, 'rep', '2025-05-05']], undefined, '2025').need.length, 1); assert.equal(run([['Joe Fixit', -5000, 'rep', '2025-12-31']]).rows.length, 0, 'other years stay out');
});
test('cards and payment apps are not counted, money that came back is taken off', () => {
  const b = run([['Joe Fixit', -2500, 'rep'], ['Joe Fixit', -900, 'rep', 0, 'visa'], ['Joe Fixit', -300, 'rep', 0, 'chk', 'PAYPAL TRANSFER'], ['Joe Fixit', 600, 'rep']]);
  assert.deepEqual(say(b), [['Joe Fixit', 'nec', 1900, 'small']]); assert.equal(b.rows[0].card, 120000); assert.equal(b.rows[0].cardN, 2);
  assert.equal(run([['Random Refund', 5000, 'rep']]).rows.length, 0);
});
test('a payment can be counted or left out by hand', () => {
  const y = { co: {}, people: [], y: { 2026: { off: { t0: 1, t1: 0 }, p: {} } } }; assert.deepEqual(say(run([['Joe Fixit', -2500, 'rep'], ['Joe Fixit', -2100, 'rep', 0, 'visa']], y)), [['Joe Fixit', 'nec', 2100, 'w9']]);
});
test('what is left out: goods, wages, draws, loans; what is asked about: unsorted lines and nameless checks', () => {
  const b = run([['Towel Barn', -9000, 'sup'], ['Pat Clerk', -9000, 'wage'], ['Owner', -9000, 'draw'], ['Sam Unknown', -5000, 'un'], ['CHECK 1176', -800, 'rep'], ['On-Us Check', -200, 'un'], ['Roof Crew', -8000, 'build']]);
  assert.deepEqual(say(b), [['Roof Crew', 'nec', 8000, 'w9'], ['Sam Unknown', 'nec', 5000, 'w9']]); assert.equal(b.rows[1].unsorted, 500000); assert.deepEqual([b.unnamed.n, b.unnamed.cents], [2, 100000]);
});
test('rent and work for the same person are two forms with their own limits', () => {
  assert.deepEqual(say(run([['Lena Land', -12000, 'rent'], ['Lena Land', -1500, 'rep']])), [['Lena Land', 'rent', 12000, 'w9'], ['Lena Land', 'nec', 1500, 'small']]);
});
test('corporations: none, but lawyers yes; a store name is only a guess', () => {
  const t99 = o => ({ co: {}, people: [full(o)], y: {} });
  assert.equal(run([['Joe Fixit', -9000, 'rep']], t99({ cls: 'corp', tt: 'EIN', tin: '35-1112223' })).rows[0].state, 'no'); assert.equal(run([['Joe Fixit', -9000, 'law']], t99({ cls: 'corp', lawyer: true, tt: 'EIN', tin: '35-1112223' })).rows[0].state, 'ready');
  const s = run([['Sample Plumbing Inc', -9000, 'rep'], ['Sample Law Offices Inc', -2500, 'law'], ['Sample Law Offices Two', -700, 'law']]).rows; assert.deepEqual(s.map(r => r.state), ['no', 'w9', 'small'], 'lawyer fees have the $2,000 limit in 2026 too'); assert.ok(s[0].guess);
  assert.equal(run([['Joe Fixit', -700, 'law']], { co: {}, people: [full()], y: { 2026: { off: {}, p: { p1: { kind: 'gross' } } } } }).rows[0].state, 'ready', 'settlement money: $600');
});
test('tax held back needs a form at any amount; a reason or a foreign person needs none', () => {
  const t99 = (m, o) => ({ co: {}, people: [full(o)], y: { 2026: { off: {}, p: { p1: m } } } }), l = [['Joe Fixit', -300, 'rep']];
  assert.equal(run(l, t99({ held: 7200 })).rows[0].state, 'ready'); assert.equal(run([['Joe Fixit', -3000, 'rep']], t99({ no: 'wages' })).rows[0].state, 'no'); assert.equal(run([['Joe Fixit', -3000, 'rep']], t99({}, { cls: 'foreign' })).rows[0].state, 'no');
});
test('sent, and the books changed afterwards', () => {
  const r = run([['Joe Fixit', -3000, 'rep']], { co: {}, people: [full()], y: { 2026: { off: {}, p: { p1: { sent: { nec: { cents: 250000 } } } } } } }).rows[0]; assert.equal(r.state, 'sent'); assert.equal(r.off, 50000);
});
test('tax numbers', () => {
  for (const [t, n] of [['SSN', '400-11-2233'], ['SSN', '912-70-1234'], ['EIN', '35-1112223']]) assert.equal(R.tinProblem(t, n), '', n);
  for (const [t, n] of [['SSN', ''], ['SSN', '12345'], ['SSN', '000-11-2233'], ['SSN', '666-11-2233'], ['SSN', '400-00-2233'], ['SSN', '400-11-0000'], ['SSN', '123-45-6789'], ['SSN', '111111111'], ['SSN', '900-10-1234'], ['EIN', '00-1112223']]) assert.ok(R.tinProblem(t, n), n);
  assert.equal(R.maskTin('SSN', '400112233'), '•••-••-2233'); assert.equal(R.maskTin('EIN', '351112223'), '••-•••2223'); assert.equal(R.showTin('EIN', '351112223'), '35-1112223');
  assert.deepEqual(R.missing(full()), []); assert.deepEqual(R.missing(full({ zip: '4770', tin: '' })), ['tax number', 'address']);
});
test('the file: only finished rows, exact cents, nothing Excel would run', () => {
  const co = { name: 'Sample Inn, LLC', tin: '351112223', street: '9 Main St', city: 'Sampleton', state: 'IN', zip: '47700', phone: '(812) 555-0100' };
  const b = run([['Joe Fixit', -2000.1, 'rep'], ['Joe Fixit', -0.2, 'rep'], ['Ann Mop', -5000, 'rep']], { co, people: [full({ biz: '=cmd()' })], y: {} }), l = R.csv(co, b.rows, '2026').trim().split('\r\n');
  assert.equal(l.length, 2); assert.equal(l[0], R.HEAD.join(',')); assert.equal(l[1], '1099-NEC,2026,1a,2000.30,,"Sample Inn, LLC",35-1112223,9 Main St,Sampleton,IN,47700,8125550100,Joseph Fixit,\'=cmd(),SSN,400-11-2233,1 Sample St,Sampleton,IN,47700,');
});
