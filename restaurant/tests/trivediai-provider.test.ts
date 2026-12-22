/** Run: node tests/run-electron-node-test.cjs tests/trivediai-provider.test.ts */
const Module = require('module');
const originalLoad = Module._load;
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-trivediai-'));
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
const { startMockTrivediAi, makeTrivediAiKey } = require('./helpers/mock-trivediai.cjs');

function parseSse(text: string): { event: string; data: any }[] {
  return text
    .split('\n\n')
    .filter((block) => block.trim())
    .map((block) => ({
      event: /^event: (.*)$/m.exec(block)?.[1] ?? '',
      data: JSON.parse(/^data: (.*)$/m.exec(block)?.[1] ?? 'null'),
    }));
}

async function main(): Promise<void> {
  const mock = await startMockTrivediAi();
  process.env.RESTAURANT_DESK_TAI_URL = mock.baseUrl;

  initTestDb();
  const { getDatabase } = require('../main/db');
  const shared = require('../shared/trivediai');
  const trivediai = require('../main/services/ai/trivediai');
  const provider = require('../main/services/ai-provider');
  const { repairToolArgsJson } = require('../main/services/ai/tools/executor');
  const { aiRetryPolicy } = require('../main/services/ai/resilient-chat');
  const proposals = require('../main/services/ai-proposals');
  const express = require('express');
  const request = require('supertest');
  const { aiRoutes } = require('../main/routes/ai');
  const db = getDatabase();
  const owner = seedOwnerUser(db);
  aiRetryPolicy.retryDelayMs = 0;
  aiRetryPolicy.jitterMs = 0;
  seedCategory(db, 'cat-food', 'Food');
  seedProduct(db, 'prod-burger', 'cat-food', 'Cheeseburger', 11.5);
  seedProduct(db, 'prod-fries', 'cat-food', 'Fries', 4);
  const price = (id = 'prod-burger') =>
    (db.prepare('SELECT price FROM products WHERE id = ?').get(id) as { price: number }).price;

  const app = express();
  app.use(express.json());
  app.use((req: any, _res: unknown, next: () => void) => {
    req.user = { userId: owner.userId };
    next();
  });
  app.use('/api/ai', aiRoutes);
  const api = request(app);
  const post = (url: string, body: unknown = {}) => api.post(`/api/ai${url}`).send(body);
  const stream = async (body: unknown) =>
    parseSse(
      (
        await post('/chat/stream', body)
          .buffer(true)
          .parse((res: any, done: (err: Error | null, body: string) => void) => {
            let text = '';
            res.setEncoding('utf8');
            res.on('data', (chunk: string) => (text += chunk));
            res.on('end', () => done(null, text));
          })
      ).body,
    );
  const pending = () => proposals.listProposalsAndBatches(owner.userId).proposals;

  // The preset: the real address is fixed, and only a development build may point elsewhere.
  assertEqualOrThrow(shared.TRIVEDIAI_BASE_URL, 'https://trivedipos.com/api/tai/v1', 'address');
  assertEqualOrThrow(shared.TRIVEDIAI_MODEL, 'trivediai', 'model');
  assertEqualOrThrow(trivediai.trivediAiBaseUrl(), mock.baseUrl, 'tests use the stand-in');
  process.env.RESTAURANT_DESK_TAI_URL = 'https://evil.example.com/v1';
  assertEqualOrThrow(
    trivediai.trivediAiBaseUrl(),
    shared.TRIVEDIAI_BASE_URL,
    'the address cannot be pointed at another site',
  );
  process.env.RESTAURANT_DESK_TAI_URL = mock.baseUrl;
  assertOrThrow(
    provider.SELF_HOSTED_TIMEOUT_MS > 120_000 && provider.SELF_HOSTED_TIMEOUT_MS <= 300_000,
    'the wait is longer than the service own 120 seconds, and bounded',
  );
  assertOrThrow(
    provider.SELF_HOSTED_STREAM_TIMEOUT_MS > 120_000 &&
      provider.SELF_HOSTED_STREAM_TIMEOUT_MS <= 300_000,
    'the streaming wait is generous and bounded',
  );

  // Connecting: needs the consent tick and a key of the right shape; nothing is saved otherwise.
  const start = await api.get('/api/ai/trivediai');
  assertEqualOrThrow(start.body.status.connected, false, 'starts not connected');
  assertEqualOrThrow(start.body.status.enabled, false, 'starts switched off');
  assertEqualOrThrow(
    (await post('/trivediai/connect', { apiKey: mock.key, consent: false })).status,
    400,
    'no consent, no connection',
  );
  assertEqualOrThrow(
    (await post('/trivediai/connect', { apiKey: 'sk-something-else', consent: true })).status,
    400,
    'a key of the wrong shape is refused',
  );
  assertEqualOrThrow(
    db.prepare('SELECT COUNT(*) AS n FROM ai_providers').get().n,
    0,
    'a refused connect saves nothing',
  );
  const connected = await post('/trivediai/connect', { apiKey: mock.key, consent: true });
  assertEqualOrThrow(connected.status, 200, 'connects');
  assertEqualOrThrow(connected.body.status.connected, true, 'connected');
  assertEqualOrThrow(connected.body.status.enabled, true, 'the assistant is on after connecting');
  assertEqualOrThrow(connected.body.status.keyLastFour, mock.key.slice(-4), 'last four shown');
  assertOrThrow(!JSON.stringify(connected.body).includes(mock.key), 'the key is never sent back');
  const row = db.prepare('SELECT * FROM ai_providers').get();
  assertEqualOrThrow(row.kind, 'openai-compatible', 'saved as an OpenAI-compatible service');
  assertEqualOrThrow(row.name, 'TrivediAI', 'named TrivediAI');
  assertOrThrow(row.consent_at, 'consent is recorded');
  const dump = JSON.stringify(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((table: { name: string }) => db.prepare(`SELECT * FROM "${table.name}"`).all()),
  );
  assertOrThrow(!dump.includes(mock.key), 'the key is not in the database');
  const vault = fs.readFileSync(path.join(testDir, 'ai-provider-vault.enc'));
  assertOrThrow(vault.length > 0, 'the key is in the vault file');
  assertOrThrow(!vault.toString('utf8').includes(mock.key), 'and not readable there');
  const assignment = db
    .prepare("SELECT * FROM ai_capability_assignments WHERE capability = 'chat'")
    .get();
  assertEqualOrThrow(assignment.model, 'trivediai', 'chat uses the trivediai model');

  // The Test button, one plain state per outcome. It carries no store data and no tools.
  const test = async () => (await post('/trivediai/test')).body.result;
  mock.reset();
  assertEqualOrThrow((await test()).state, 'ok', 'test: works');
  assertEqualOrThrow(mock.requests.length, 1, 'one request');
  assertEqualOrThrow(mock.requests[0].headers.authorization, `Bearer ${mock.key}`, 'bearer key');
  assertEqualOrThrow(mock.requests[0].body.model, 'trivediai', 'asks for the trivediai model');
  assertEqualOrThrow(mock.requests[0].body.tools, undefined, 'a test offers no tools');
  assertOrThrow(
    !JSON.stringify(mock.requests[0].body).includes('Cheeseburger'),
    'a test sends no store data',
  );
  const realKey = mock.key;
  mock.setKey(makeTrivediAiKey());
  assertEqualOrThrow((await test()).state, 'wrong_key', 'test: wrong key');
  mock.setKey(realKey);
  mock.switchOff(realKey);
  assertEqualOrThrow((await test()).state, 'switched_off', 'test: key switched off');
  mock.switchOn(realKey);
  mock.next({ error: 503 });
  assertEqualOrThrow((await test()).state, 'ai_offline', 'test: AI computer not connected');
  mock.next({ error: 429, retryAfter: 12 });
  const busy = await test();
  assertEqualOrThrow(busy.state, 'busy', 'test: busy');
  assertEqualOrThrow(busy.retryAfterSeconds, 12, 'test: says how long to wait');
  mock.next({ error: 504 });
  assertEqualOrThrow((await test()).state, 'timeout', 'test: timed out');

  // The on/off switch keeps the key.
  const off = await api.put('/api/ai/trivediai/enabled').send({ enabled: false });
  assertEqualOrThrow(off.body.status.enabled, false, 'switched off');
  assertEqualOrThrow(off.body.status.connected, true, 'the key stays');
  mock.reset();
  const refused = await post('/chat', { message: 'Hi' });
  assertEqualOrThrow(refused.body.code, 'capability_unavailable', 'off means nothing is sent');
  assertEqualOrThrow(mock.requests.length, 0, 'no request while off');
  await api.put('/api/ai/trivediai/enabled').send({ enabled: true });

  // A question answered by a read tool, streamed, with keep-alive lines in the stream.
  mock.reset();
  mock.next(
    {
      keepAlives: 3,
      toolCalls: [{ name: 'catalog_search', arguments: { query: 'cheeseburger' } }],
    },
    { keepAlives: 1, text: 'The Cheeseburger is on the menu at 11.50.' },
  );
  const asked = await stream({ message: 'How much is the cheeseburger?' });
  const names = asked.map((event) => event.event);
  assertOrThrow(names.includes('tool.start') && names.includes('tool.result'), 'the tool ran');
  assertEqualOrThrow(
    asked.find((event) => event.event === 'tool.result')?.data.ok,
    true,
    'the read tool succeeded',
  );
  const done = asked.find((event) => event.event === 'done');
  assertOrThrow(done, `the turn finished (${JSON.stringify(asked.at(-1))})`);
  assertOrThrow(done!.data.message.includes('11.50'), 'the streamed answer arrives whole');
  assertOrThrow(
    asked.filter((event) => event.event === 'delta').length > 1,
    'the answer streamed in pieces',
  );
  assertEqualOrThrow(mock.requests.length, 2, 'two rounds: tool call, then the answer');
  assertEqualOrThrow(mock.requests[0].body.stream, true, 'streaming was asked for');
  assertOrThrow(
    mock.requests[0].body.tools.some((tool: any) => tool.function.name === 'catalog_product_price'),
    'the price tool is offered',
  );
  assertOrThrow(
    mock.requests[0].body.tools.length <= 64,
    'at most 64 tools, as the service allows',
  );
  const toolMessage = mock.requests[1].body.messages.find((item: any) => item.role === 'tool');
  assertOrThrow(
    toolMessage && String(toolMessage.content).includes('prod-burger'),
    'the tool result went back to the model',
  );
  assertEqualOrThrow(pending().length, 0, 'a question prepares no change');

  // "Make the cheeseburger 12.99", not streaming: a pending proposal, nothing saved yet.
  mock.reset();
  mock.next(
    { toolCalls: [{ name: 'catalog_search', arguments: { query: 'cheeseburger' } }] },
    {
      toolCalls: [
        { name: 'catalog_product_price', arguments: { product_id: 'prod-burger', price: 12.99 } },
      ],
    },
    { text: 'I prepared the new price for you to check.' },
  );
  const change = await post('/chat', { message: 'make the cheeseburger 12.99' });
  assertEqualOrThrow(change.status, 200, `price turn ok (${JSON.stringify(change.body)})`);
  assertEqualOrThrow(mock.requests[0].body.stream, undefined, 'the plain call does not stream');
  const proposalId = change.body.proposalId;
  assertOrThrow(proposalId, 'a proposal was prepared');
  assertEqualOrThrow(price(), 11.5, 'NOT saved before a person confirms');
  const staged = pending().find((item: any) => item.id === proposalId);
  assertEqualOrThrow(staged.changes.length, 1, 'one change');
  assertEqualOrThrow(staged.changes[0].field, 'price', 'it is the price');
  assertEqualOrThrow(staged.changes[0].before, 11.5, 'old price shown');
  assertEqualOrThrow(staged.changes[0].after, 12.99, 'new price shown');
  // Confirm, through the same apply route the card uses.
  const applied = await post(`/proposals/${proposalId}/apply`);
  assertEqualOrThrow(applied.status, 200, 'confirm applies');
  assertEqualOrThrow(price(), 12.99, 'saved after confirm');
  const audit = db
    .prepare(
      "SELECT * FROM audit_log WHERE action = 'product.price_changed' ORDER BY rowid DESC LIMIT 1",
    )
    .get();
  assertOrThrow(audit, 'the change is in the audit log');
  assertOrThrow(JSON.stringify(audit).includes('ai'), 'and marked as coming from the assistant');
  // Undo.
  const undone = await post(`/batches/${applied.body.batchId}/undo`);
  assertEqualOrThrow(undone.status, 200, 'undo works');
  assertEqualOrThrow(price(), 11.5, 'the old price is back');

  // The same change streamed: whole tool call at the end (as the service sends it), then in fragments.
  mock.reset();
  mock.next(
    {
      keepAlives: 2,
      toolCalls: [
        { name: 'catalog_product_price', arguments: { product_id: 'prod-burger', price: 12.99 } },
      ],
    },
    { text: 'Ready for you to check.' },
  );
  const whole = (await stream({ message: 'make the cheeseburger 12.99' })).find(
    (event) => event.event === 'done',
  );
  assertOrThrow(whole?.data.proposalId, 'a tool call sent whole at the end prepares the proposal');
  assertEqualOrThrow(price(), 11.5, 'and saves nothing');
  await post(`/proposals/${whole!.data.proposalId}/discard`);
  mock.reset();
  mock.next(
    {
      keepAlives: 2,
      split: true,
      toolCalls: [
        { name: 'catalog_product_price', arguments: { product_id: 'prod-burger', price: 12.99 } },
      ],
    },
    { text: 'Ready for you to check.' },
  );
  const streamed = await stream({ message: 'make the cheeseburger 12.99' });
  const streamedDone = streamed.find((event) => event.event === 'done');
  assertOrThrow(streamedDone?.data.proposalId, 'streamed turn prepared a proposal');
  assertEqualOrThrow(price(), 11.5, 'streamed proposal is not saved either');
  assertEqualOrThrow(
    pending().find((item: any) => item.id === streamedDone!.data.proposalId).changes[0].after,
    12.99,
    'fragments were joined into the exact price',
  );
  await post(`/proposals/${streamedDone!.data.proposalId}/discard`);
  assertEqualOrThrow(price(), 11.5, 'cancel leaves the price alone');

  // Slightly broken arguments from a small model.
  assertEqualOrThrow(
    JSON.stringify(repairToolArgsJson('```json\n{"a": [1, 2,], "b": "x,}",}\n```')),
    '{"a":[1,2],"b":"x,}"}',
    'a code fence and trailing commas are undone, text inside quotes is kept',
  );
  assertEqualOrThrow(
    repairToolArgsJson('{"price": 12.'),
    undefined,
    'a cut-off value is not guessed',
  );
  assertEqualOrThrow(repairToolArgsJson('price=12.99'), undefined, 'free text is not guessed');
  // A trailing comma: understood as written.
  mock.reset();
  mock.next(
    {
      toolCalls: [
        { name: 'catalog_product_price', arguments: '{"product_id":"prod-burger","price":12.99,}' },
      ],
    },
    { text: 'Ready.' },
  );
  const comma = await post('/chat', { message: 'make the cheeseburger 12.99' });
  assertOrThrow(comma.body.proposalId, 'a trailing comma still gives the proposal');
  assertEqualOrThrow(
    pending().find((item: any) => item.id === comma.body.proposalId).changes[0].after,
    12.99,
    'with the exact price',
  );
  await post(`/proposals/${comma.body.proposalId}/discard`);
  // Cut-off arguments: the model is told once, sends it again, and that one counts.
  mock.reset();
  mock.next(
    {
      toolCalls: [{ name: 'catalog_product_price', arguments: '{"product_id":"prod-burger","pri' }],
    },
    {
      toolCalls: [
        { name: 'catalog_product_price', arguments: { product_id: 'prod-burger', price: 12.99 } },
      ],
    },
    { text: 'Ready.' },
  );
  const retried = await post('/chat', { message: 'make the cheeseburger 12.99' });
  assertEqualOrThrow(retried.status, 200, 'broken arguments do not crash the turn');
  const told = mock.requests[1].body.messages.filter((item: any) => item.role === 'tool').at(-1);
  assertOrThrow(/Invalid JSON/.test(String(told.content)), 'the model is told what was wrong');
  assertEqualOrThrow(
    mock.requests[1].body.messages.find((item: any) => item.tool_calls).tool_calls[0].function
      .arguments,
    '{}',
    'the broken text is not sent back to the service',
  );
  assertOrThrow(retried.body.proposalId, 'the second, valid call prepares the proposal');
  assertEqualOrThrow(pending().length, 1, 'exactly one proposal, none from the broken call');
  await post(`/proposals/${retried.body.proposalId}/discard`);
  // Broken and never fixed, or a price sent as text: a plain answer, and no change at all.
  for (const bad of [
    '{"product_id":"prod-burger","pri',
    '{"product_id":"prod-burger","price":"12.99"}',
  ]) {
    mock.reset();
    mock.next(
      { toolCalls: [{ name: 'catalog_product_price', arguments: bad }] },
      { text: 'Sorry, I could not prepare that. Please try again.' },
    );
    const gaveUp = await post('/chat', { message: 'make the cheeseburger 12.99' });
    assertEqualOrThrow(gaveUp.status, 200, 'still answers');
    assertEqualOrThrow(gaveUp.body.proposalId, undefined, 'no proposal from bad arguments');
    assertEqualOrThrow(gaveUp.body.toolsUsed[0].ok, false, 'the tool call is reported as failed');
    assertEqualOrThrow(pending().length, 0, 'nothing pending');
    assertEqualOrThrow(price(), 11.5, 'price untouched');
  }
  // An item the model made up, and a negative price.
  for (const args of [
    { product_id: 'prod-nope', price: 5 },
    { product_id: 'prod-burger', price: -1 },
    { product_id: 'prod-burger', price: 5, tax_rate: 0 },
  ]) {
    mock.reset();
    mock.next({ toolCalls: [{ name: 'catalog_product_price', arguments: args }] }, { text: 'No.' });
    const res = await post('/chat', { message: 'change a price' });
    assertEqualOrThrow(res.body.proposalId, undefined, `refused: ${JSON.stringify(args)}`);
  }
  assertEqualOrThrow(pending().length, 0, 'no proposal from refused calls');

  // Each error of the contract, as the panel receives it.
  const failing = async (reply: Record<string, unknown>, times = 1) => {
    mock.reset();
    for (let i = 0; i < times; i += 1) mock.next(reply);
    const res = await post('/chat', { message: 'Hi' });
    assertOrThrow(!JSON.stringify(res.body).includes(realKey), 'an error never carries the key');
    return res.body;
  };
  mock.setKey(makeTrivediAiKey());
  const wrongKey = await failing({});
  assertEqualOrThrow(wrongKey.code, 'invalid_credentials', '401 is a key problem');
  mock.setKey(realKey);
  mock.switchOff(realKey);
  const switchedOff = await failing({});
  assertEqualOrThrow(switchedOff.code, 'invalid_credentials', '403 is a key problem');
  assertEqualOrThrow(switchedOff.details.reason, 'switched_off', '403 says it is switched off');
  mock.switchOn(realKey);
  const limited = await failing({ error: 429, retryAfter: 20 });
  assertEqualOrThrow(limited.code, 'rate_limited', '429 is busy');
  assertEqualOrThrow(limited.details.retryAfterMs, 20_000, 'with the wait');
  assertEqualOrThrow(limited.retryable, true, 'busy can be tried again');
  const offline = await failing({ error: 503 }, 2);
  assertEqualOrThrow(offline.code, 'ai_offline', '503 ai_offline has its own code');
  assertEqualOrThrow(
    offline.message,
    'The AI computer is not connected right now. The register keeps working.',
    'and its plain sentence',
  );
  assertEqualOrThrow(offline.retryable, true, 'offline can be tried again');
  assertEqualOrThrow(mock.requests.length, 2, 'offline is tried once more quietly');
  const timedOut = await failing({ error: 504 });
  assertEqualOrThrow(timedOut.code, 'timeout', '504 is a timeout');
  assertEqualOrThrow(timedOut.retryable, true, 'the person can try again');
  assertEqualOrThrow(mock.requests.length, 1, 'a 120 second timeout is not silently repeated');
  const tooLarge = await failing({ error: 413 });
  assertEqualOrThrow(tooLarge.code, 'context_limit', '413 asks for a shorter conversation');
  // The contract word in error.code decides, whatever the status or error.type say.
  const byCode = await failing({ error: 500, code: 'ai_offline' }, 2);
  assertEqualOrThrow(byCode.code, 'ai_offline', 'error.code wins over the HTTP status');
  const typeOnly = await failing({ error: 400, code: 'rate_limit_exceeded' });
  assertEqualOrThrow(typeOnly.code, 'rate_limited', 'error.code wins over error.type');
  const notFound = await failing({ error: 404 });
  assertEqualOrThrow(notFound.code, 'model_unavailable', 'not_found asks for another model');
  // A 503 with the service's own short sentence shows that sentence; a long or odd one does not.
  const UPDATE = 'The AI computer needs an update. Please update Trivedi Home on the Mac.';
  const needsUpdate = await failing({ error: 503, message: UPDATE }, 2);
  assertEqualOrThrow(needsUpdate.code, 'ai_offline', 'still the offline code');
  assertEqualOrThrow(
    needsUpdate.message,
    `${UPDATE} The register keeps working.`,
    'the service sentence is shown',
  );
  assertEqualOrThrow(
    needsUpdate.details.serviceMessage,
    true,
    'and marked as the service own words',
  );
  for (const odd of [
    'x'.repeat(400),
    `Key ${realKey} failed`,
    'See https://evil.example/fix now',
    '<b>broken</b> page',
  ]) {
    const plain = await failing({ error: 503, message: odd }, 2);
    assertEqualOrThrow(
      plain.message,
      'The AI computer is not connected right now. The register keeps working.',
      'a long, key-like or odd sentence falls back to the fixed one',
    );
  }
  mock.reset();
  mock.next({ error: 503, message: UPDATE });
  const testUpdate = await test();
  assertEqualOrThrow(testUpdate.state, 'ai_offline', 'test: offline state');
  assertOrThrow(testUpdate.message.startsWith(UPDATE), 'test: with the service sentence');
  // A failure inside the stream, after some text: one error line before the end marker.
  mock.reset();
  mock.next({ text: 'Let me look', streamError: 503 });
  const midStream = await stream({ message: 'Hi' });
  const midError = midStream.find((event) => event.event === 'error');
  assertEqualOrThrow(midError?.data.code, 'ai_offline', 'a mid-stream error keeps its code');
  assertEqualOrThrow(mock.requests.length, 1, 'nothing is retried once text has streamed');
  assertOrThrow(
    !midStream.some((event) => event.event === 'done'),
    'the broken reply is not saved',
  );
  mock.reset();
  mock.next({ text: 'One moment', streamError: 504 });
  assertEqualOrThrow(
    (await stream({ message: 'Hi' })).find((event) => event.event === 'error')?.data.code,
    'timeout',
    'a mid-stream timeout is a timeout',
  );
  // The models list may name real models besides trivediai; the app keeps asking for trivediai.
  const models = await fetch(`${mock.baseUrl}/models`, {
    headers: { Authorization: `Bearer ${realKey}` },
  }).then((res) => res.json());
  assertOrThrow(models.data.length > 1 && models.data[0].id === 'trivediai', 'models list shape');
  mock.reset();
  mock.next({ text: 'Hello' });
  await post('/chat', { message: 'Hi' });
  assertEqualOrThrow(mock.requests[0].body.model, 'trivediai', 'chat asks for trivediai');

  // A streamed turn that fails before any text answers with the same body.
  mock.reset();
  mock.next({ error: 503 }, { error: 503 });
  const streamFailure = await post('/chat/stream', { message: 'Hi' });
  assertEqualOrThrow(streamFailure.body.code, 'ai_offline', 'streamed: ai_offline');
  // The service gone altogether.
  mock.reset();
  await mock.close();
  assertEqualOrThrow((await test()).state, 'unreachable', 'test: cannot be reached');
  const gone = await post('/chat', { message: 'Hi' });
  assertEqualOrThrow(gone.body.code, 'provider_unreachable', 'unreachable is typed');
  assertEqualOrThrow(price(), 11.5, 'after every failure the price is unchanged');

  // Disconnecting removes the key.
  const removed = await api.delete('/api/ai/trivediai');
  assertEqualOrThrow(removed.body.status.connected, false, 'disconnected');
  assertEqualOrThrow(db.prepare('SELECT COUNT(*) AS n FROM ai_providers').get().n, 0, 'removed');

  closeDatabase();
  fs.rmSync(testDir, { recursive: true, force: true });
  console.log('trivediai-provider tests passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
