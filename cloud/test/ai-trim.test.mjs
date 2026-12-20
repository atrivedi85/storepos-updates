// Dec 19 2026: a long chat (a big page rewritten several times) must not stop with "too much text": the oldest messages are left out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trimHistory } from '../src/ai.js';

test('a chat over the text limit keeps the newest messages and still ends with the question', () => {
  const big = 'x'.repeat(120000);
  const msgs = [];
  for (let i = 0; i < 6; i++) { msgs.push({ role: 'user', content: 'change ' + i }); msgs.push({ role: 'assistant', content: big }); }
  msgs.push({ role: 'user', content: 'only the questions I told you to change' });
  trimHistory(msgs);
  const total = msgs.reduce((n, m) => n + m.content.length, 0);
  assert.ok(total <= 400000, 'still too big: ' + total);
  assert.equal(msgs[msgs.length - 1].content, 'only the questions I told you to change');
  assert.equal(msgs[0].role, 'user');
  assert.ok(msgs.length >= 3);
});

test('an older message longer than one message may be is cut short, not refused', () => {
  const msgs = [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'y'.repeat(300000) }, { role: 'user', content: 'b' }];
  trimHistory(msgs);
  assert.ok(msgs[1].content.length < 3000 && /left out/.test(msgs[1].content));
  assert.equal(msgs.length, 3);
});

test('more than 80 messages keeps the newest 80 or fewer', () => {
  const msgs = []; for (let i = 0; i < 100; i++) msgs.push({ role: i % 2 ? 'assistant' : 'user', content: 'm' + i });
  msgs.push({ role: 'user', content: 'last' });
  trimHistory(msgs);
  assert.ok(msgs.length <= 80); assert.equal(msgs.at(-1).content, 'last'); assert.equal(msgs[0].role, 'user');
});
