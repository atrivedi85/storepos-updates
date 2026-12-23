/** Run: node tests/run-electron-node-test.cjs tests/ai-addon-proposals.test.ts */
const Module = require('module');
const originalLoad = Module._load;
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flo-ai-addons-'));
Module._load = function (requestName: string, _parent: unknown, _isMain: boolean) {
  if (requestName === 'electron') {
    return {
      app: { isPackaged: false, getPath: () => testDir, getVersion: () => '1.0.0' },
      safeStorage: {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'gnome_libsecret',
        encryptString: (value: string) => Buffer.from(value, 'utf8').reverse(),
        decryptString: (value: Buffer) => Buffer.from(value).reverse().toString('utf8'),
      },
    };
  }
  return originalLoad.apply(this, arguments as any);
};
process.env.NODE_ENV = 'test';
process.env.FLO_E2E_DB_PATH = path.join(testDir, 'flo.db');

const {
  initTestDb,
  assertOrThrow,
  assertEqualOrThrow,
  closeDatabase,
  seedOwnerUser,
  seedCategory,
  seedProduct,
} = require('./helpers/test-setup');
const { startMockTrivediAi } = require('./helpers/mock-trivediai.cjs');

function statusOf(fn: () => unknown): number {
  try {
    fn();
    return 200;
  } catch (err: any) {
    return err.statusCode ?? 500;
  }
}

async function main(): Promise<void> {
  const mock = await startMockTrivediAi();
  process.env.RESTAURANT_DESK_TAI_URL = mock.baseUrl;
  initTestDb();
  const { getDatabase } = require('../main/db');
  const db = getDatabase();
  const owner = seedOwnerUser(db);
  for (const [id, role] of [
    ['cashier-ad', 'cashier'],
    ['mgr-ad', 'manager'],
  ]) {
    db.prepare(
      "INSERT INTO users (id, name, email, password, role, is_active, created_at, updated_at) VALUES (?, ?, ?, 'x', ?, 1, datetime('now'), datetime('now'))",
    ).run(id, id, `${id}@x.local`, role);
  }
  const override = (userId: string, permission: string, effect: string) =>
    db
      .prepare(
        "INSERT OR REPLACE INTO user_permission_overrides (user_id, permission_id, effect, updated_by, updated_at) VALUES (?, ?, ?, ?, datetime('now'))",
      )
      .run(userId, permission, effect, owner.userId);
  override('cashier-ad', 'ai.use', 'allow');

  seedCategory(db, 'cat-drinks', 'Drinks');
  seedProduct(db, 'prod-latte', 'cat-drinks', 'Latte', 4.5);
  seedProduct(db, 'prod-chai', 'cat-drinks', 'Chai', 4);

  const executor = require('../main/services/ai/tools/executor');
  const registry = require('../main/services/ai/tools/registry');
  const settings = require('../main/services/ai/tools/settings');
  const aiTools = require('../main/services/ai-tools');
  const proposals = require('../main/services/ai-proposals');
  const { AI_TOOLS_OFFERED_MAX } = require('../shared/ai');

  const run = (tool: string, args: unknown, userId = owner.userId) =>
    executor.executeToolSync({ userId, modelId: 'test-model', runId: 'run-1' }, tool, args);
  const stage = (tool: string, args: unknown): string => {
    const result = run(tool, args);
    assertOrThrow(result.ok, `${tool} prepares a card (${JSON.stringify(result)})`);
    return result.proposalId;
  };
  const refused = (tool: string, args: unknown, label: string) => {
    const before = proposals.listProposalsAndBatches(owner.userId).proposals.length;
    assertEqualOrThrow(run(tool, args).ok, false, label);
    assertEqualOrThrow(
      proposals.listProposalsAndBatches(owner.userId).proposals.length,
      before,
      `${label}: nothing prepared`,
    );
  };
  const card = (id: string) =>
    proposals.listProposalsAndBatches(owner.userId).proposals.find((item: any) => item.id === id);
  const groups = () => db.prepare('SELECT * FROM addon_groups WHERE is_active = 1').all() as any[];
  const addons = (groupId: string) =>
    db
      .prepare(
        'SELECT id, name, price, sort_order FROM addons WHERE addon_group_id = ? AND is_active = 1 ORDER BY sort_order',
      )
      .all(groupId) as any[];
  const links = (productId: string) =>
    (
      db
        .prepare('SELECT addon_group_id AS id FROM addon_group_product WHERE product_id = ?')
        .all(productId) as { id: string }[]
    ).map((row) => row.id);
  const audits = (action: string) =>
    db.prepare('SELECT * FROM audit_log WHERE action = ? ORDER BY rowid').all(action) as any[];

  // Same shape as the price tool: a proposal, chat only, its own switch, ai.use + catalog.manage.
  for (const id of ['catalog.addon_group.add', 'catalog.addon.save']) {
    const tool = registry.findAiTool(id);
    assertOrThrow(
      tool && tool.tier === 1 && tool.chatOnly && tool.switchable,
      `${id} is a switchable chat-only proposal tool`,
    );
    assertEqualOrThrow(
      [...tool.permissions].sort().join(','),
      'ai.use,catalog.manage',
      `${id} permissions`,
    );
  }
  const offered = aiTools.getPermittedAiToolDefinitions(owner.userId, 'general');
  assertOrThrow(
    offered.length <= AI_TOOLS_OFFERED_MAX,
    `the owner is offered ${offered.length} tools; the service accepts ${AI_TOOLS_OFFERED_MAX}`,
  );
  assertOrThrow(
    !aiTools
      .getPermittedReadOnlyAiTools(owner.userId)
      .some((tool: any) => tool.name.includes('addon')),
    'add-on writes never reach local MCP clients',
  );

  // A new group on one item: the card shows everything, and nothing is saved before a person says so.
  const milk = {
    product_id: 'prod-latte',
    name: 'Milk',
    addons: [
      { name: 'Oat milk', price: 0.6 },
      { name: 'Soy milk', price: 0.5 },
    ],
    is_required: true,
    max_selection: 1,
  };
  const first = stage('catalog.addon_group.add', milk);
  assertEqualOrThrow(groups().length, 0, 'NOT saved before a person confirms');
  const shown = card(first).changes[0];
  assertEqualOrThrow(shown.labels['prod-latte'], 'Latte', 'the card names the item');
  assertEqualOrThrow(
    shown.record.addons,
    JSON.stringify(milk.addons),
    'the card lists every add-on',
  );
  let batch = proposals.applyProposal(owner.userId, first);
  let group = groups()[0];
  assertEqualOrThrow(
    `${group.name}/${group.is_required}/${group.min_selection}/${group.max_selection}`,
    'Milk/1/1/1',
    'the group is saved as shown',
  );
  assertEqualOrThrow(
    addons(group.id)
      .map((a) => `${a.name}=${a.price}`)
      .join(','),
    'Oat milk=0.6,Soy milk=0.5',
    'with its add-ons in order',
  );
  assertEqualOrThrow(links('prod-latte').join(), group.id, 'on that item');
  assertEqualOrThrow(links('prod-chai').length, 0, 'and on no other');
  const created = audits('addon_group.created')[0];
  assertEqualOrThrow(created.source, 'ai', 'audited as the assistant');
  assertOrThrow(String(created.details_json).includes(batch), 'the audit row names the batch');
  proposals.undoBatch(owner.userId, batch);
  assertEqualOrThrow(groups().length, 0, 'undo takes the group away');
  assertEqualOrThrow(links('prod-latte').length, 0, 'and off the item');
  assertEqualOrThrow(audits('addon_group.archived').at(-1).source, 'ai', 'undo is audited too');

  batch = proposals.applyProposal(owner.userId, stage('catalog.addon_group.add', milk));
  group = groups()[0];
  const oat = addons(group.id)[0];

  // What the server refuses, whatever the model says.
  refused('catalog.addon_group.add', milk, 'the same group twice on one item');
  refused('catalog.addon_group.add', { ...milk, product_id: 'nope' }, 'an unknown item');
  for (const [label, change] of [
    ['a missing price', { addons: [{ name: 'Oat' }] }],
    ['a negative price', { addons: [{ name: 'Oat', price: -1 }] }],
    ['a price as text', { addons: [{ name: 'Oat', price: '0.60' }] }],
    ['no add-ons', { addons: [] }],
    ['two add-ons with one name', { addons: [milk.addons[0], { name: 'OAT MILK', price: 1 }] }],
    ['a choice limit above the add-ons', { max_selection: 9 }],
    ['a tax field', { tax_category_id: 'x' }],
    ['a stock field', { addons: [{ name: 'Oat', price: 1, stock_quantity: 5 }] }],
  ] as const) {
    refused('catalog.addon_group.add', { ...milk, name: 'Other milk', ...change }, label);
  }
  refused(
    'catalog.addon_group.add',
    { ...milk, addon_group_id: group.id },
    'an existing group and a new one at once',
  );
  refused('catalog.addon.save', { addon_id: oat.id }, 'nothing to change');
  refused('catalog.addon.save', { addon_id: oat.id, price: -0.1 }, 'a negative add-on price');
  refused('catalog.addon.save', { addon_id: oat.id, price: '1' }, 'an add-on price as text');
  refused('catalog.addon.save', { addon_id: oat.id, name: 'soy MILK' }, 'a name already in use');
  refused('catalog.addon.save', { addon_id: oat.id, is_active: false }, 'switching an add-on off');
  refused('catalog.addon.save', { addon_id: 'nope', price: 1 }, 'an unknown add-on');
  refused('catalog.addon.save', { addon_group_id: group.id, name: 'Almond' }, 'no price given');
  refused(
    'catalog.addon.save',
    { addon_id: oat.id, name: 'Gluten-free oat milk' },
    'a made-up dietary claim',
  );
  assertEqualOrThrow(
    statusOf(() =>
      proposals.createProposal(owner.userId, {
        changes: [
          {
            tool: 'catalog.product.price',
            entityType: 'addon',
            entityId: oat.id,
            field: 'price',
            before: 0.6,
            after: 1,
          },
        ],
      }),
    ),
    403,
    'the item price tool cannot reach add-ons',
  );

  // The same group on one more item: only the link is added, and only the link is undone.
  const attach = stage('catalog.addon_group.add', {
    product_id: 'prod-chai',
    addon_group_id: group.id,
  });
  assertEqualOrThrow(card(attach).changes[0].record.name, 'Milk', 'the card names the group');
  const attached = proposals.applyProposal(owner.userId, attach);
  assertEqualOrThrow(groups().length, 1, 'no second group is made');
  assertEqualOrThrow(links('prod-chai').join(), group.id, 'the item has the group');
  assertEqualOrThrow(
    statusOf(() => proposals.undoBatch(owner.userId, batch)),
    409,
    'a group now used on another item is not taken away',
  );
  proposals.undoBatch(owner.userId, attached);
  assertEqualOrThrow(links('prod-chai').length, 0, 'undo takes it off that item');
  assertEqualOrThrow(groups().length, 1, 'and keeps the group');
  proposals.applyProposal(
    owner.userId,
    stage('catalog.addon_group.add', { product_id: 'prod-chai', addon_group_id: group.id }),
  );

  // A new price and name: before and after, how many items it touches, apply, undo.
  const edit = stage('catalog.addon.save', { addon_id: oat.id, name: 'Oat drink', price: 0.8 });
  const [nameChange, priceChange] = card(edit).changes;
  assertEqualOrThrow(
    `${nameChange.before}>${nameChange.after}`,
    'Oat milk>Oat drink',
    'name before and after',
  );
  assertEqualOrThrow(
    `${priceChange.before}>${priceChange.after}`,
    '0.6>0.8',
    'price before and after',
  );
  assertEqualOrThrow(priceChange.labels.items, '2', 'the card says how many items have it');
  assertEqualOrThrow(priceChange.entityName, 'Oat milk (Milk)', 'and which group it is in');
  assertEqualOrThrow(addons(group.id)[0].price, 0.6, 'nothing saved yet');
  const edited = proposals.applyProposal(owner.userId, edit);
  assertEqualOrThrow(
    `${addons(group.id)[0].name}=${addons(group.id)[0].price}`,
    'Oat drink=0.8',
    'both saved',
  );
  assertEqualOrThrow(audits('addon.price_changed').at(-1).source, 'ai', 'price change audited');
  proposals.undoBatch(owner.userId, edited);
  assertEqualOrThrow(
    `${addons(group.id)[0].name}=${addons(group.id)[0].price}`,
    'Oat milk=0.6',
    'undo puts both back',
  );

  // Someone changes the price on the Products screen while the card waits.
  const late = stage('catalog.addon.save', { addon_id: oat.id, price: 0.9 });
  db.prepare('UPDATE addons SET price = 0.7 WHERE id = ?').run(oat.id);
  assertEqualOrThrow(
    statusOf(() => proposals.applyProposal(owner.userId, late)),
    409,
    'an outdated card is refused',
  );
  assertEqualOrThrow(addons(group.id)[0].price, 0.7, 'and the newer price stays');
  proposals.discardProposal(owner.userId, late);

  // A new add-on in the group, last in the list; undo refuses once a guest ordered it.
  const almond = { addon_group_id: group.id, name: 'Almond milk', price: 0.75 };
  const added = proposals.applyProposal(owner.userId, stage('catalog.addon.save', almond));
  assertEqualOrThrow(addons(group.id).at(-1).name, 'Almond milk', 'added at the end');
  proposals.undoBatch(owner.userId, added);
  assertEqualOrThrow(addons(group.id).length, 2, 'undo removes it');
  const again = proposals.applyProposal(owner.userId, stage('catalog.addon.save', almond));
  db.prepare("INSERT INTO orders (order_number, status) VALUES ('AD-1', 'completed')").run();
  const orderId = db.prepare("SELECT id FROM orders WHERE order_number = 'AD-1'").get().id;
  const line = db
    .prepare(
      "INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, subtotal, total) VALUES (?, 'prod-latte', 'Latte', 4.5, 1, 4.5, 4.5)",
    )
    .run(orderId);
  db.prepare(
    "INSERT INTO order_item_addons (order_item_id, addon_id, addon_name, price, created_at) VALUES (?, ?, 'Almond milk', 0.75, datetime('now'))",
  ).run(line.lastInsertRowid, addons(group.id).at(-1).id);
  assertEqualOrThrow(
    statusOf(() => proposals.undoBatch(owner.userId, again)),
    409,
    'an ordered add-on is not taken away',
  );
  assertEqualOrThrow(addons(group.id).length, 3, 'it stays');

  // Two cards for one item in one conversation: saving the group does not spoil the price card.
  const priceCard = stage('catalog.product.price', { product_id: 'prod-latte', price: 5 });
  proposals.applyProposal(
    owner.userId,
    stage('catalog.addon_group.add', {
      product_id: 'prod-latte',
      name: 'Syrup',
      addons: [{ name: 'Vanilla', price: 0 }],
    }),
  );
  assertEqualOrThrow(
    statusOf(() => proposals.applyProposal(owner.userId, priceCard)),
    200,
    'the waiting price card still works',
  );

  // People: a cashier with the assistant cannot, a manager can, and a lost permission counts at once.
  assertEqualOrThrow(
    run('catalog.addon.save', { addon_id: oat.id, price: 1 }, 'cashier-ad').error?.code,
    'permission_denied',
    'a cashier cannot prepare add-on changes',
  );
  const managers = run('catalog.addon.save', { addon_id: oat.id, price: 1 }, 'mgr-ad');
  assertOrThrow(managers.ok, 'a manager can');
  assertEqualOrThrow(
    statusOf(() => proposals.applyProposal(owner.userId, managers.proposalId)),
    400,
    'a card belongs to the person who asked',
  );
  override('mgr-ad', 'catalog.manage', 'deny');
  assertEqualOrThrow(
    statusOf(() => proposals.applyProposal('mgr-ad', managers.proposalId)),
    403,
    'confirming needs the permission at that moment',
  );

  // The owner's switch.
  settings.saveAiToolSettings({ disabledReadTools: ['catalog.addon.save'] });
  assertEqualOrThrow(
    run('catalog.addon.save', { addon_id: oat.id, price: 1 }).ok,
    false,
    'switched off means off',
  );
  settings.saveAiToolSettings({ disabledReadTools: [] });

  // The lookups give a model the ids it needs.
  const found = run('catalog.search', { query: 'oat' }).data;
  assertEqualOrThrow(found.addons[0].id, oat.id, 'search finds an add-on by name');
  assertEqualOrThrow(found.addons[0].addonGroupId, group.id, 'with its group');
  assertEqualOrThrow(
    run('catalog.search', { query: '%' }).data.addons,
    undefined,
    'a % is not a wildcard',
  );
  const latte = run('catalog.product.get', { product_id: 'prod-latte' }).data;
  assertEqualOrThrow(
    latte.addonGroups.map((g: any) => g.name).join(),
    'Milk,Syrup',
    'an item lists its groups',
  );

  // End to end through the TrivediAI stand-in: look up, prepare, confirm, undo.
  const express = require('express');
  const request = require('supertest');
  const { aiRoutes } = require('../main/routes/ai');
  const app = express();
  let actor = owner.userId;
  app.use(express.json());
  app.use((req: any, _res: unknown, next: () => void) => {
    req.user = { userId: actor };
    next();
  });
  app.use('/api/ai', aiRoutes);
  const api = request(app);
  const status = async () => (await api.get('/api/ai/status')).body;

  let state = await status();
  assertEqualOrThrow(state.ready, false, 'status: not connected');
  assertEqualOrThrow(state.service, null, 'status: no service named');
  await api.post('/api/ai/trivediai/connect').send({ apiKey: mock.key, consent: true });
  state = await status();
  assertEqualOrThrow(state.ready, true, 'status: connected');
  assertEqualOrThrow(state.service, 'trivediai', 'status: TrivediAI is the service');
  assertOrThrow(state.tools.includes('catalog_addon_save'), 'status: the owner may change add-ons');
  assertOrThrow(!JSON.stringify(state).includes(mock.key), 'status never carries the key');
  actor = 'cashier-ad';
  state = await status();
  assertEqualOrThrow(state.ready, true, 'status: works for staff with the permission');
  assertOrThrow(!state.tools.includes('catalog_addon_save'), 'status: only their own tools');
  actor = owner.userId;

  mock.next(
    { toolCalls: [{ name: 'catalog_search', arguments: { query: 'oat milk' } }] },
    { toolCalls: [{ name: 'catalog_addon_save', arguments: { addon_id: oat.id, price: 0.85 } }] },
    { text: 'Ready for you to check.' },
  );
  const asked = await api.post('/api/ai/chat').send({ message: 'make oat milk 0.85' });
  assertEqualOrThrow(asked.status, 200, `the turn works (${JSON.stringify(asked.body)})`);
  assertEqualOrThrow(addons(group.id)[0].price, 0.7, 'nothing saved by the model');
  const applied = await api.post(`/api/ai/proposals/${asked.body.proposalId}/apply`).send({});
  assertEqualOrThrow(applied.status, 200, 'the person confirms');
  assertEqualOrThrow(addons(group.id)[0].price, 0.85, 'saved');
  await api.post(`/api/ai/batches/${applied.body.batchId}/undo`).send({});
  assertEqualOrThrow(addons(group.id)[0].price, 0.7, 'and undone');

  await api.put('/api/ai/trivediai/enabled').send({ enabled: false });
  assertEqualOrThrow((await status()).ready, false, 'status: switched off');

  await mock.close();
  closeDatabase();
  console.log('AI add-on proposals: all checks passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
