import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { buildItems } = createRequire(import.meta.url)('../lib/contextmenu.js');
const labels = i => i.map(x => x.type === 'separator' ? '-' : x.label);

test('wrong word in a box: suggestions, Add to dictionary, then the edit items', () => {
  const i = buildItems({ isEditable: true, misspelledWord: 'alaram', dictionarySuggestions: ['alarm', 'alarum'], editFlags: { canCut: false, canCopy: false, canPaste: true, canSelectAll: true } });
  assert.deepEqual(labels(i), ['alarm', 'alarum', 'Add to dictionary', '-', 'Paste', '-', 'Select all']);
  assert.deepEqual(i[0], { label: 'alarm', action: 'replace', arg: 'alarm' });
  assert.deepEqual(i[2], { label: 'Add to dictionary', action: 'addword', arg: 'alaram' });
});
test('wrong word with no suggestions says so', () => {
  const i = buildItems({ isEditable: true, misspelledWord: 'zzqx', dictionarySuggestions: [], editFlags: {} });
  assert.deepEqual(labels(i), ['No suggestions', 'Add to dictionary']);
  assert.equal(i[0].enabled, false);
});
test('only the edit items that make sense', () => {
  const i = buildItems({ isEditable: true, editFlags: { canCut: true, canCopy: true, canPaste: false, canSelectAll: true } });
  assert.deepEqual(labels(i), ['Cut', 'Copy', '-', 'Select all']);
});
test('page text: Copy only with a selection; links get Copy link; web addresses only', () => {
  assert.deepEqual(labels(buildItems({ isEditable: false, selectionText: 'hi', editFlags: { canCopy: true } })), ['Copy']);
  assert.deepEqual(labels(buildItems({ isEditable: false, linkURL: 'https://trivedipos.com/', editFlags: {} })), ['Copy link']);
  assert.deepEqual(buildItems({ isEditable: false, linkURL: 'javascript:alert(1)', editFlags: {} }), []);
});
test('nothing to show gives an empty list', () => { assert.deepEqual(buildItems({}), []); assert.deepEqual(buildItems(), []); });
