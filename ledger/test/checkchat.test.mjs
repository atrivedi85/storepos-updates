import test from 'node:test'; import assert from 'node:assert/strict';
await import('../app/checkchat-rules.js'); const W = globalThis.LedgerCheckWords;
test('short answers', () => {
  for (const q of ['yes', 'Yes.', 'yep', 'ok', 'yes, save it', 'correct']) assert.equal(W.short(q), 'yes', q);
  for (const q of ['no', 'Nope', 'wrong', "that's wrong"]) assert.equal(W.short(q), 'no', q);
  for (const q of ['skip', 'next', 'I don’t know', 'not sure', 'skip this one']) assert.equal(W.short(q), 'skip', q);
  for (const q of ['skip all', 'skip all checks for now', 'skip the rest']) assert.equal(W.short(q), 'skipall', q);
  for (const q of ['undo', 'undo that']) assert.equal(W.short(q), 'undo', q);
  for (const q of ['no it was plumbing', 'yes plumbing', 'next month rent', 'skip hire dumpster', 'ok tire repair']) assert.equal(W.short(q), '', q);
});
test('starting', () => {
  for (const q of ['Go through the checks', 'go thru my checks', 'can you go through all the checks', 'sort the checks', "let's go over the checks", 'go through the checks one by one']) assert.ok(W.isStart(q), q);
  for (const q of ['show me the checks', 'check the month', 'how many checks are there', 'delete all checks', 'go through the deposits']) assert.ok(!W.isStart(q), q);
});
test('who and what for', () => {
  const r = (q, payee, purpose) => assert.deepEqual(W.read(q), { payee, purpose }, q);
  r('he fixed the AC in room 12', '', 'he fixed the AC in room 12');
  r('paid to Mike for AC repair', 'Mike', 'AC repair');
  r('paid to mike johnson for ac repair', 'Mike Johnson', 'ac repair');
  r('it was to Dave, plumbing', 'Dave', 'plumbing');
  r('we paid Garcia Roofing for the roof', 'Garcia Roofing', 'the roof');
  r('paid to mike johnson, he fixed the AC in room 12', 'Mike Johnson', 'he fixed the AC in room 12');
  r('paid to Dave', 'Dave', '');
  r('the name is dave smith', 'Dave Smith', '');
  r('towels for the rooms', '', 'towels for the rooms');
  r('towels, soap', '', 'towels, soap');
  r('no, it was plumbing', '', 'plumbing');
  r('put it under Utilities', '', 'Utilities');
  r('Utilities', '', 'Utilities');
  r('to fix the sink', '', 'fix the sink');
  r('paid him for lawn work', '', 'paid him for lawn work');
  r('rent', '', 'rent');
});
test('a category by its name', () => {
  const cats = [{ name: 'Repairs & Maintenance' }, { name: 'Utilities' }];
  assert.equal(W.category('repair and maintenance', cats), cats[0]); assert.equal(W.category('utility', cats), cats[1]);
  assert.equal(W.category('repairs to the roof', cats), null);
});
test('payroll is not payroll taxes', () => {
  const pay = { name: 'Payroll' }, tax = { name: 'Payroll Taxes' }, rep = { name: 'Repairs & Maintenance' }, cats = [tax, rep, pay];
  for (const q of ['payroll', 'no its not taxes it is just a payroll', 'put it under payroll', "it isn't taxes, just payroll", 'pay roll please', 'no, it is payroll']) assert.equal(W.named(q, W.allowed(q, cats)), pay, q);
  assert.equal(W.named('payroll taxes', cats), tax); assert.equal(W.named('payroll for the man who does repairs', cats), null); assert.equal(W.named('he fixed the roof', cats), null);
  assert.deepEqual(W.allowed('not taxes', cats), [rep, pay]); assert.deepEqual(W.allowed('roof work', cats), cats); assert.deepEqual(W.allowed('not payroll', [pay]), [pay]);
});
test('the number and what else the bank wrote', () => {
  assert.equal(W.numberOf({ payee: 'On-Us Check', memo: 'On-Us Check CK # 1176' }), '1176');
  assert.equal(W.numberOf({ payee: 'CHECK 01042' }), '1042'); assert.equal(W.numberOf({ payee: 'x', checkNum: '0007' }), '7'); assert.equal(W.numberOf({ payee: 'On-Us Check' }), '');
  assert.equal(W.leftover({ memo: 'On-Us Check CK # 1176' }), ''); assert.match(W.leftover({ memo: 'On-Us Check TRANSFER TO LOANS 99999' }), /TRANSFER TO LOANS/);
});
test('questions and commands are not answers', () => {
  assert.ok(W.isQuestion('how much did we pay Mike?')); assert.ok(!W.isQuestion('did the roof')); assert.ok(W.aboutThis('put this under Utilities')); assert.ok(!W.aboutThis('move all SPECTRUM to Utilities'));
});
test('a question typed without its "?" is not the answer', () => {
  for (const q of ['did we pay the light bill in october', 'did spectrum get paid this month', 'was the citi card paid in november', 'whats my profit this month', 'balance of citi card',
    'walmart total', 'find 450', 'home depot how much', 'total of those', 'add up all the gas', 'any double charges', 'run profit and loss for last year', 'i need balance sheet',
    'biggest expense this year', 'only october', 'and last year', 'undo what you did', 'go back', 'help me', 'thank you']) assert.ok(W.isQuestion(q), q);
});
test('and what a check was for stays an answer', () => {
  for (const q of ['was for plumbing', 'did the drywall work', 'it was from business checking', 'paid to Mike for AC repair', 'supplies', 'this is for the roof repair',
    'balance on the roof job', 'deposit for the new sign', 'only towels', 'owner draw', 'room 12 door', 'he was paid for painting', 'we bought towels']) assert.ok(!W.isQuestion(q), q);
  assert.equal(W.short('no that is wrong'), 'no');
});
