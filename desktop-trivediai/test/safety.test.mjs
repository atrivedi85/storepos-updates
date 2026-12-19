import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const S = createRequire(import.meta.url)('../lib/safety.js'); const { isSensitiveField, isRiskyClick, safeUrl } = S;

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

test('whole words only: Address and Download do not ask; Add and Save do; Enter only searches in a search box', () => {
  assert.equal(S.isRiskyClick({ label: 'Address' }), false);
  assert.equal(S.isRiskyClick({ label: 'Download report' }), false);
  assert.equal(S.isRiskyClick({ label: 'Add device' }), true);
  assert.equal(S.isRiskyClick({ label: 'Save' }), true);
  assert.equal(S.isSearchField({ type: 'search' }), true);
  assert.equal(S.isSearchField({ name: 'q' }), true);
  assert.equal(S.isSearchField({ label: 'Automation name' }), false);
});
