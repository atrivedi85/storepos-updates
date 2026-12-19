import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { isSensitiveField, isRiskyClick, safeUrl } = createRequire(import.meta.url)('../lib/safety.js');

test('password and code fields are private', () => {
  assert.ok(isSensitiveField({ tag: 'input', type: 'password' }));
  for (const label of ['Password', 'user_pass', 'Verification code', 'One-time code', 'Card number', 'CVV', 'Account number', 'Routing number', 'Passcode', 'OTP'])
    assert.ok(isSensitiveField({ tag: 'input', type: 'text', label }), label);
  assert.ok(isSensitiveField({ tag: 'input', type: 'text', autocomplete: 'one-time-code' }));
  assert.ok(isSensitiveField({ tag: 'input', type: 'text', name: 'cardNumber' }));
});
test('normal fields are not private', () => {
  for (const label of ['Search', 'Email', 'Passenger name', 'Compass', 'Room number', 'Name', 'Spinning'])
    assert.ok(!isSensitiveField({ tag: 'input', type: 'text', label }), label);
});
test('risky clicks are flagged', () => {
  for (const label of ['Save', 'Send message', 'Delete', 'Pay now', 'Restart', 'Sign out', 'Log out', 'Block', 'Update firmware', 'Add device', 'Confirm', 'Install'])
    assert.ok(isRiskyClick({ label }), label);
  assert.ok(isRiskyClick({ label: 'Go', type: 'submit' }));
  assert.ok(!isRiskyClick({ label: 'Settings' }));
  assert.ok(!isRiskyClick({ label: 'Home' }));
});
test('only web addresses are allowed', () => {
  assert.equal(safeUrl('https://example.com/a'), 'https://example.com/a');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('file:///C:/x'), null);
  assert.equal(safeUrl('nonsense'), null);
});
