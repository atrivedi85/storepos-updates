/**
 * "Show me": the fixed registry of screens and fields, and the walkthrough state machine.
 * Run: npm run test:ai-show-me
 */
import { strict as assert } from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AI_SEMANTIC_TOOL_NAMES, AI_TOOL_IDS, type AiProposalChange } from '../shared/ai';
import {
  TOOL_LABEL_KEYS,
  proposalTitleKeys,
  toolLabelKey,
} from '../frontend/src/components/ai/tool-labels';
import {
  WALKTHROUGH_TARGETS,
  canAutoShowFrom,
  isBigPriceChange,
  planProposalWalkthrough,
  planWalkthrough,
} from '../frontend/src/lib/ai-walkthrough/registry';
import {
  FIND_TIMEOUT_MS,
  WALKTHROUGH_IDLE,
  isWalkthroughActive,
  shouldSave,
  typedText,
  typingSteps,
  walkthroughEndNotice,
  walkthroughReducer,
  walkthroughShowMs,
  walkthroughTimerMs,
  type WalkthroughEvent,
  type WalkthroughState,
} from '../frontend/src/lib/ai-walkthrough/machine';

const change = (over: Partial<AiProposalChange> = {}): AiProposalChange =>
  ({
    id: 'chg-1',
    tool: 'catalog.product.price',
    entityType: 'product',
    entityId: 'prod-burger',
    entityName: 'Cheeseburger',
    field: 'price',
    before: 11.5,
    after: 12.99,
    expectedUpdatedAt: null,
    ...over,
  }) as AiProposalChange;

// The registry: exactly the known screens and fields.
assert.deepEqual(Object.keys(WALKTHROUGH_TARGETS).sort(), [
  'category:is_available',
  'category:name',
  'charge:name',
  'charge:value',
  'product:is_available',
  'product:name',
  'product:price',
  'setting:receipt_footer',
]);

const price = planWalkthrough(change(), 7)!;
assert.equal(price.target, 'product:price');
assert.equal(price.href, '/products?search=Cheeseburger&opened=7', 'goes to the item by its name');
assert.deepEqual(price.anchor, {
  kind: 'row',
  rowAttribute: 'data-ai-row',
  rowId: 'prod-burger',
  field: 'price',
});
assert.equal(price.format, 'money');
assert.equal(price.before, 11.5);
assert.equal(price.after, 12.99);

const category = planWalkthrough(
  change({
    entityType: 'category',
    entityId: 'cat-1',
    entityName: 'Drinks & Co',
    field: 'name',
    before: 'Drinks & Co',
    after: 'Cold drinks',
  }),
)!;
assert.equal(category.href, '/products?tab=categories&search=Drinks%20%26%20Co&opened=0');
assert.equal(category.anchor.kind === 'row' && category.anchor.rowAttribute, 'data-category-id');

const footer = planWalkthrough(
  change({
    entityType: 'setting',
    entityId: 'receipt_footer',
    field: 'receipt_footer',
    before: 'Thanks',
    after: 'Thank you, see you soon',
  }),
)!;
assert.equal(footer.href, '/settings?tab=receipts-printers');
assert.deepEqual(footer.anchor, { kind: 'element', elementId: 'footer-message' });

const charge = planWalkthrough(
  change({
    entityType: 'charge',
    entityId: 'service_charge',
    entityName: 'Service',
    field: 'value',
    before: 10,
    after: 12,
  }),
)!;
assert.equal(charge.href, '/settings?tab=pos');

// Every address comes from the fixed list; nothing in a change can point the app somewhere else.
for (const plan of [price, category, footer, charge]) {
  assert.match(plan.href, /^\/(products|settings)(\?|$)/, `${plan.target} stays inside the app`);
}
const hostile = planWalkthrough(
  change({ entityName: 'https://evil.example/x?y=1#z"><script>alert(1)</script>' }),
)!;
assert.ok(hostile.href.startsWith('/products?search='), 'a strange name is only ever search text');
assert.ok(!/[<>"]/.test(hostile.href), 'and is encoded');

// Unknown targets fall back to the card (null), and so does anything malformed.
const fallBack: [string, Partial<AiProposalChange>][] = [
  ['a field the pointer does not know', { field: 'description' }],
  ['a customer change', { entityType: 'customer', field: 'phone' }],
  ['a setting it does not know', { entityType: 'setting', field: 'qr_card_text' }],
  ['a new record', { operation: 'create', field: 'record' }],
  ['an archive', { operation: 'archive' }],
  ['an id that is not an id', { entityId: 'x"] , body , [x="' }],
  ['an id with a selector in it', { entityId: 'a b' }],
  ['an empty id', { entityId: '' }],
  ['a price that is text', { after: '12.99' as unknown as number }],
  ['a price that is not a number', { after: Number.NaN }],
  ['an object value', { after: { toString: () => 'x' } as unknown as string }],
  ['a prototype field name', { field: 'constructor' as AiProposalChange['field'] }],
  ['a prototype kind', { entityType: '__proto__' as AiProposalChange['entityType'] }],
];
for (const [label, over] of fallBack) {
  assert.equal(planWalkthrough(change(over)), null, `${label} stays a card`);
}
for (const extra of ['selector', 'url', 'href', 'x', 'y', 'script']) {
  const plan = planWalkthrough({
    ...change(),
    [extra]: 'javascript:alert(1)',
  } as AiProposalChange)!;
  assert.ok(!JSON.stringify(plan).includes('javascript:'), `a model-supplied ${extra} is ignored`);
}

// A card with several changes: only the ticked, known ones are shown, in order.
const mixed = [
  change({ id: 'a' }),
  change({ id: 'b', field: 'description', before: 'x', after: 'y' }),
  change({ id: 'c', field: 'name', before: 'Cheeseburger', after: 'Cheese Burger' }),
  change({ id: 'd', field: 'is_available', before: 1, after: 0 }),
];
assert.deepEqual(
  planProposalWalkthrough(mixed, ['a', 'b', 'c', 'd']).map((plan) => plan.changeId),
  ['a', 'c', 'd'],
);
assert.deepEqual(
  planProposalWalkthrough(mixed, ['b']).map((plan) => plan.changeId),
  [],
  'nothing to show means no Show me button',
);
assert.deepEqual(
  planProposalWalkthrough(mixed, ['d', 'a']).map((plan) => plan.changeId),
  ['a', 'd'],
);

// The screen is never taken away from a sale or the kitchen.
assert.equal(canAutoShowFrom('/pos'), false);
assert.equal(canAutoShowFrom('/pos/'), false);
assert.equal(canAutoShowFrom('/kds'), false);
assert.equal(canAutoShowFrom('/products/'), true);
assert.equal(canAutoShowFrom('/dashboard'), true);

// --- The state machine ---
const run = (events: WalkthroughEvent[], from: WalkthroughState = WALKTHROUGH_IDLE) => {
  let state = from;
  let saves = 0;
  for (const event of events) {
    const next = walkthroughReducer(state, event);
    if (shouldSave(state, next)) saves += 1;
    state = next;
  }
  return { state, saves };
};
const start = (count = 1, reducedMotion = false): WalkthroughEvent => ({
  type: 'start',
  count,
  typeSteps: 5,
  reducedMotion,
});
const timers = (n: number): WalkthroughEvent[] =>
  Array.from({ length: n }, () => ({ type: 'timer' }));
// found, glide to the item, glide to the field, then five typing ticks.
const toReady: WalkthroughEvent[] = [start(), { type: 'found' }, ...timers(2 + 5)];

assert.equal(isWalkthroughActive(WALKTHROUGH_IDLE), false);
assert.equal(run([start()]).state.phase, 'finding');
assert.equal(run([start(), { type: 'found' }]).state.phase, 'toItem');
assert.equal(run([start(), { type: 'found' }, ...timers(1)]).state.phase, 'toField');
assert.equal(run([start(), { type: 'found' }, ...timers(2)]).state.phase, 'typing');
const midTyping = run([start(), { type: 'found' }, ...timers(4)]).state;
assert.equal(midTyping.phase, 'typing');
assert.equal(midTyping.typed, 2, 'the value appears a step at a time');
const ready = run(toReady);
assert.equal(ready.state.phase, 'ready', 'it stops and waits at Confirm / Cancel');
assert.equal(ready.state.typed, 5, 'with the whole new value shown');
assert.equal(ready.saves, 0, 'and nothing has been saved');
assert.equal(walkthroughTimerMs(ready.state), null, 'it waits there as long as the person likes');
assert.equal(run([...toReady, ...timers(50)]).state.phase, 'ready', 'time alone never confirms');

// Confirm is the only way to a save, and it saves once.
const confirmed = run([...toReady, { type: 'confirm' }, { type: 'confirm' }]);
assert.equal(confirmed.state.phase, 'saving');
assert.equal(confirmed.saves, 1);
assert.equal(run([...toReady, { type: 'confirm' }, { type: 'saveOk' }]).state.phase, 'saved');
const failedSave = run([...toReady, { type: 'confirm' }, { type: 'saveFailed' }]).state;
assert.equal(failedSave.phase, 'failed');
assert.equal(failedSave.reason, 'saveFailed');
const cancelled = run([...toReady, { type: 'cancel' }, { type: 'confirm' }]);
assert.equal(cancelled.state.phase, 'cancelled');
assert.equal(cancelled.saves, 0, 'Cancel saves nothing, and Confirm afterwards does nothing');

// Confirm before the value is on screen does nothing, in every earlier phase.
for (let i = 1; i < toReady.length; i += 1) {
  const early = run([...toReady.slice(0, i), { type: 'confirm' }]);
  assert.equal(early.saves, 0, `no save from phase ${early.state.phase}`);
  assert.notEqual(early.state.phase, 'saving');
}
// A touch or a key, or Stop, ends it at once from every phase before the save, with no save.
for (const interrupt of ['touch', 'stop'] as const) {
  for (let i = 1; i <= toReady.length; i += 1) {
    const stopped = run([
      ...toReady.slice(0, i),
      { type: interrupt },
      { type: 'confirm' },
      ...timers(3),
    ]);
    assert.equal(stopped.state.phase, 'stopped', `${interrupt} stops it after ${i} events`);
    assert.equal(stopped.state.reason, interrupt);
    assert.equal(stopped.saves, 0);
    assert.equal(isWalkthroughActive(stopped.state), false);
    assert.equal(walkthroughTimerMs(stopped.state), null, 'no timer keeps running');
  }
}
// Once the person confirmed, a stray touch cannot leave the save half told.
assert.equal(
  run([...toReady, { type: 'confirm' }, { type: 'touch' }, { type: 'stop' }]).state.phase,
  'saving',
);

// The item is not on screen: back to the card, nothing saved.
const lost = run([start(), { type: 'notFound' }]).state;
assert.equal(lost.phase, 'failed');
assert.equal(lost.reason, 'notFound');
assert.equal(
  run([start(), { type: 'timer' }]).state.reason,
  'notFound',
  'the search gives up by itself',
);
assert.ok(FIND_TIMEOUT_MS <= 10_000);

// Several changes: each is shown, Confirm exists only on the last one.
const two = [start(2), { type: 'found' }, ...timers(7)] as WalkthroughEvent[];
const firstOfTwo = run([...two, { type: 'confirm' }]);
assert.equal(firstOfTwo.state.phase, 'ready', 'Confirm is not possible before the last change');
assert.equal(firstOfTwo.saves, 0);
const second = run([...two, { type: 'next', typeSteps: 3 }]).state;
assert.equal(second.phase, 'finding');
assert.equal(second.index, 1);
const both = run([
  ...two,
  { type: 'next', typeSteps: 3 },
  { type: 'found' },
  ...timers(5),
  { type: 'confirm' },
]);
assert.equal(both.state.phase, 'saving');
assert.equal(both.saves, 1);
assert.equal(
  run([...toReady, { type: 'next', typeSteps: 3 }]).state.phase,
  'ready',
  'no next after the last',
);

// A second walkthrough cannot start over a running one; a finished one can be followed by another.
assert.equal(run([...toReady, start(3)]).state.count, 1);
assert.equal(run([...toReady, { type: 'cancel' }, start(3)]).state.count, 3);
assert.equal(
  run([{ type: 'start', count: 0, typeSteps: 1, reducedMotion: false }]).state.phase,
  'idle',
);
// Events with nothing running change nothing.
for (const type of ['found', 'timer', 'touch', 'stop', 'confirm', 'cancel', 'saveOk'] as const) {
  assert.deepEqual(walkthroughReducer(WALKTHROUGH_IDLE, { type }), WALKTHROUGH_IDLE);
}

// Reduced motion: jump and highlight only, still waiting for Confirm.
const calm = run([start(1, true), { type: 'found' }]);
assert.equal(calm.state.phase, 'ready');
assert.equal(calm.state.typed, calm.state.typeSteps);
assert.equal(calm.saves, 0);
assert.equal(walkthroughShowMs(5, true), 0);

// Smooth but quick: two to four seconds from finding the item to Confirm, whatever the text.
for (const text of ['$12.99', 'Cheeseburger', 'x', 'A very long receipt footer line '.repeat(20)]) {
  const ms = walkthroughShowMs(typingSteps(text), false);
  assert.ok(ms >= 2000 && ms <= 4000, `${text.length} characters take ${ms} ms`);
}
assert.equal(typedText('$12.99', 0, 6), '');
assert.equal(typedText('$12.99', 3, 6), '$12');
assert.equal(typedText('$12.99', 6, 6), '$12.99');
assert.equal(
  typedText('abcdefghijklmnopqrstuvwxyz0123456789', 24, 24).length,
  36,
  'long text ends complete',
);

// The screen code keeps to the rules the machine cannot see.
const read = (file: string) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const host = read('frontend/src/components/ai/AiShowMeHost.tsx');
assert.ok(
  !/\.click\(\)|dispatchEvent\(new (Mouse|Keyboard|Input)Event/.test(host),
  'it never clicks or types into the page',
);
assert.ok(
  !/api\.(post|put|patch|delete)\(/.test(host),
  'it has no way to save except the card apply it is given',
);
assert.equal(
  (host.match(/onConfirm\(/g) ?? []).length,
  1,
  'one call to the card apply, behind shouldSave',
);
assert.ok(/shouldSave\(before, after\)/.test(host));
assert.ok(
  !/querySelector(All)?\(`[^`]*\$\{(?!anchor\.rowAttribute)/.test(host),
  'no selector is built from proposal text',
);
assert.ok(/prefers-reduced-motion/.test(host), 'reduced motion is respected');
const registry = read('frontend/src/lib/ai-walkthrough/registry.ts');
assert.ok(!/https?:\/\//.test(registry), 'the registry holds no outside address');
// The markers the registry points at exist on the screens.
const products = read('frontend/src/app/(dashboard)/products/page.tsx');
for (const marker of [
  'data-ai-row={product.id}',
  'data-ai-field="price"',
  'data-ai-field="name"',
  'data-ai-field="is_available"',
  'data-category-id={cat.id}',
]) {
  assert.ok(products.includes(marker), `products page has ${marker}`);
}
assert.ok(
  read('frontend/src/components/settings/PrintersSettingsTab.tsx').includes('id="footer-message"'),
);
const charges = read('frontend/src/components/settings/ChargesSettingsCard.tsx');
assert.ok(charges.includes('data-ai-row={charge.id}') && charges.includes('data-ai-field="value"'));

// Every tool has a plain name, in every place a tool id becomes words, so "unknown" cannot come back.
const english = JSON.parse(read('frontend/src/lib/i18n/messages/en.json')).ai as Record<
  string,
  string
>;
for (const id of [...AI_TOOL_IDS, ...AI_SEMANTIC_TOOL_NAMES]) {
  const key = toolLabelKey(id.replace(/\./g, '_'));
  assert.ok(key, `tool ${id} has a label`);
  assert.ok(english[key!]?.trim(), `the label of ${id} has wording`);
  assert.notEqual(english[key!].toLowerCase(), 'unknown');
}
// The tools in the code are the ones in the list above: a new tool file cannot skip the label.
const definitionDir = path.join(__dirname, '..', 'main/services/ai/tools/definitions');
for (const file of fs.readdirSync(definitionDir)) {
  const source = fs.readFileSync(path.join(definitionDir, file), 'utf8');
  for (const match of source.matchAll(/^\s+id: '([a-z_.]+)',$/gm)) {
    assert.ok(toolLabelKey(match[1].replace(/\./g, '_')), `tool ${match[1]} (${file}) has a label`);
  }
}
for (const key of Object.values(TOOL_LABEL_KEYS)) assert.ok(english[key], `${key} is worded`);
assert.equal(english[toolLabelKey('catalog_product_price')!], 'Price change');
assert.deepEqual(proposalTitleKeys([change(), change({ id: 'x' })]), ['toolCatalogProductPrice']);
assert.deepEqual(
  proposalTitleKeys([
    change(),
    change({ tool: 'catalog.product.update' as AiProposalChange['tool'] }),
  ]),
  ['toolCatalogProductPrice', 'toolCatalogProductUpdate'],
);
assert.deepEqual(proposalTitleKeys([{ tool: 'made.up' }]), ['toolGeneric'], 'never "unknown"');
const cardSource = read('frontend/src/components/ai/AiProposalSection.tsx');
assert.ok(!cardSource.includes('{proposal.modelId}'), 'the card is not headed by a model id');

// The "Stopped" notice: only when a person stops or cancels, never after Confirm, never mid-show.
for (let i = 0; i <= toReady.length; i += 1) {
  assert.equal(
    walkthroughEndNotice(run(toReady.slice(0, i)).state),
    null,
    'no notice while it runs',
  );
}
assert.equal(walkthroughEndNotice(run([...toReady, { type: 'confirm' }]).state), null);
assert.equal(
  walkthroughEndNotice(run([...toReady, { type: 'confirm' }, { type: 'saveOk' }]).state),
  'saved',
);
assert.equal(
  walkthroughEndNotice(
    run([...toReady, { type: 'confirm' }, { type: 'touch' }, { type: 'saveOk' }, { type: 'stop' }])
      .state,
  ),
  'saved',
  'a saved change is never reported as stopped',
);
assert.equal(
  walkthroughEndNotice(run([...toReady, { type: 'confirm' }, { type: 'saveFailed' }]).state),
  'saveFailed',
);
assert.equal(walkthroughEndNotice(run([...toReady, { type: 'cancel' }]).state), 'stopped');
assert.equal(walkthroughEndNotice(run([...toReady, { type: 'touch' }]).state), 'stopped');
assert.equal(walkthroughEndNotice(run([start(), { type: 'stop' }]).state), 'stopped');
assert.equal(walkthroughEndNotice(run([start(), { type: 'notFound' }]).state), 'notFound');
assert.equal((host.match(/showStopped/g) ?? []).length, 1, 'one place says Stopped');
assert.ok(
  /notice === 'stopped'\) \{\s+toast\(t\('showStopped'\)/.test(host),
  'and only for that notice',
);
assert.ok(/toast\.dismiss\(SHOW_TOAST_ID\)/.test(host), 'a new show clears the last notice');
assert.ok(!host.includes("tSettings('allSaved')"), 'the saved notice says what was saved');
assert.equal(english.showSavedLine, '{field} saved: {name} {value}');

// Big change: more than three times, or less than a third; presentation only.
const big: [number, number, boolean][] = [
  [3.75, 12.99, true],
  [11.5, 12.99, false],
  [10, 30, false],
  [10, 30.01, true],
  [9, 3, false],
  [9, 2.99, true],
  [12.99, 1.29, true],
  [10, 0, true],
  [0, 12.99, false],
  [-1, 5, false],
];
for (const [before, after, expected] of big) {
  assert.equal(isBigPriceChange(before, after), expected, `${before} -> ${after}`);
  assert.equal(planWalkthrough(change({ before, after }))!.bigChange, expected);
}
assert.equal(isBigPriceChange('3.75', 12.99), false);
assert.equal(isBigPriceChange(3.75, Number.NaN), false);
assert.equal(planWalkthrough(change({ field: 'name', before: 'A', after: 'B' }))!.bigChange, false);
assert.equal(charge.bigChange, false, 'only prices are checked');
assert.ok(host.includes('ai-show-big-change') && host.includes("t('showBigChange')"));
const rowSource = read('frontend/src/components/ai/ProposalChangeRow.tsx');
assert.ok(
  rowSource.includes('ai-big-change') &&
    rowSource.includes('isBigPriceChange(change.before, change.after)'),
);
assert.equal(english.showBigChange, 'Big change: check the price');
assert.ok(
  !/isBigPriceChange|BIG_PRICE/.test(read('main/services/ai/proposals/product.ts')),
  'the backend rules are unchanged',
);

console.log('ai-show-me tests passed');
