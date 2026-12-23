/** Run: node tests/run-electron-node-test.cjs tests/ai-examples.test.ts */
const Module = require('module');
const originalLoad = Module._load;
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flo-ai-examples-'));
Module._load = function (requestName: string, _parent: unknown, _isMain: boolean) {
  if (requestName === 'electron') {
    return {
      app: { isPackaged: true, getPath: () => testDir, getVersion: () => '1.0.0' },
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

/**
 * The assistant's one-tap examples must really work: each one names a tool, and this file runs
 * that tool with the arguments the question asks for, on a store with a few sales.
 */
async function main(): Promise<void> {
  initTestDb();
  const { getDatabase } = require('../main/db');
  const db = getDatabase();
  const owner = seedOwnerUser(db);
  seedCategory(db, 'cat-food', 'Food');
  seedProduct(db, 'prod-burger', 'cat-food', 'Cheeseburger', 11.5);
  seedProduct(db, 'prod-fries', 'cat-food', 'Fries', 4);
  db.prepare(
    "UPDATE products SET track_inventory = 1, stock_quantity = 1, low_stock_threshold = 5 WHERE id = 'prod-fries'",
  ).run();
  const sell = (number: string, ago: string, quantity: number) => {
    const total = 11.5 * quantity;
    db.prepare(
      `INSERT INTO orders (order_number, status, total, created_at, updated_at)
       VALUES (?, 'completed', ?, datetime('now', ?), datetime('now', ?))`,
    ).run(number, total, ago, ago);
    const { id } = db.prepare('SELECT id FROM orders WHERE order_number = ?').get(number);
    db.prepare(
      `INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, subtotal, total, created_at)
       VALUES (?, 'prod-burger', 'Cheeseburger', 11.5, ?, ?, ?, datetime('now', ?))`,
    ).run(id, quantity, total, total, ago);
  };
  sell('EX-1', '-0 seconds', 2);
  sell('EX-2', '-1 day', 3);

  const { AI_EXAMPLES, EXAMPLE_GAP } = require('../frontend/src/components/ai/examples');
  const en = require('../frontend/src/lib/i18n/messages/en.json');
  const executor = require('../main/services/ai/tools/executor');
  const aiTools = require('../main/services/ai-tools');
  const run = (tool: string, args: unknown) =>
    executor.executeToolSync(
      { userId: owner.userId, modelId: 'test-model', runId: 'run-1' },
      tool,
      args,
    );
  const offered = aiTools
    .getPermittedAiToolDefinitions(owner.userId, 'general')
    .map((tool: any) => tool.function.name);

  /** For each example: the call its words ask for, and a sign that the answer is in the result. */
  const CASES: Record<string, { args: unknown; answer: (data: any) => boolean }> = {
    exampleBestSellers: {
      args: { period: 'this_week' },
      answer: (data) => JSON.stringify(data).includes('Cheeseburger'),
    },
    exampleBusy: {
      args: { period: 'yesterday', by: 'hour' },
      answer: (data) => /"order(s|Count)":1/.test(JSON.stringify(data)),
    },
    exampleToday: {
      args: {},
      answer: (data) => Object.keys(data.ordersByStatus).length > 0,
    },
    starterInventoryLow: {
      args: {},
      answer: (data) => JSON.stringify(data).includes('Fries'),
    },
    examplePrice: {
      args: { product_id: 'prod-burger', price: 12.99 },
      answer: (data) => data.requiresHumanApproval === true,
    },
    exampleAddon: {
      args: {
        product_id: 'prod-burger',
        name: 'Extras',
        addons: [{ name: 'Bacon', price: 1.5 }],
      },
      answer: (data) => data.requiresHumanApproval === true,
    },
    exampleCompare: {
      args: { a_period: 'last_week', b_period: 'this_week' },
      answer: (data) => JSON.stringify(data).includes('change'),
    },
    exampleMenu: {
      args: {},
      answer: (data) => data.products.some((item: any) => item.price === 11.5),
    },
  };
  assertEqualOrThrow(
    Object.keys(CASES).sort().join(),
    AI_EXAMPLES.map((item: any) => item.key)
      .sort()
      .join(),
    'every example is checked here',
  );
  for (const example of AI_EXAMPLES) {
    assertOrThrow(offered.includes(example.tool), `${example.key}: ${example.tool} is offered`);
    assertEqualOrThrow(
      en.ai[example.key].includes(EXAMPLE_GAP),
      Boolean(example.fill),
      `${example.key}: typed in when it has a gap to fill, sent when it has none`,
    );
    const { args, answer } = CASES[example.key];
    const result = run(example.tool, args);
    assertOrThrow(result.ok, `${example.key}: the tool answers (${JSON.stringify(result)})`);
    assertOrThrow(
      answer(result.data),
      `${example.key}: the answer is there (${JSON.stringify(result.data).slice(0, 600)})`,
    );
  }
  assertEqualOrThrow(
    db.prepare("SELECT price FROM products WHERE id = 'prod-burger'").get().price,
    11.5,
    'the examples change nothing by themselves',
  );

  closeDatabase();
  console.log(`AI examples: all ${AI_EXAMPLES.length} work`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
