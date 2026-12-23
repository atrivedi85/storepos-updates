/** Run: node tests/run-electron-node-test.cjs tests/trivedi-account.test.ts */
import * as assert from 'node:assert/strict';
const Module = require('module');
const originalLoad = Module._load;
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-account-'));
const electron = { isPackaged: false, storage: true };
Module._load = function (requestName: string, _parent: unknown, _isMain: boolean) {
  if (requestName === 'electron') {
    return {
      app: {
        get isPackaged() {
          return electron.isPackaged;
        },
        getPath: () => testDir,
        getVersion: () => '1.2.3',
      },
      safeStorage: {
        isEncryptionAvailable: () => electron.storage,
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
  closeDatabase,
  seedOwnerUser,
  seedCategory,
  seedProduct,
} = require('./helpers/test-setup');
const { startMockTrivediAccount } = require('./helpers/mock-trivedi-account.cjs');
const rules = require('../main/services/trivedi-account/state');
const client = require('../main/services/trivedi-account/device-client');
const accounts = require('../main/services/trivedi-account/service');
const shared = require('../shared/trivedi-account');

const DAY = 24 * 3_600_000;
const HOUR = 3_600_000;
const STATE_FILE = path.join(testDir, 'trivedi-account.json');
const TOKEN_FILE = path.join(testDir, 'trivedi-device.enc');

/** A clock and timers that only move when told to. */
function fakeTime(start = Date.parse('2027-01-10T12:00:00Z')) {
  let wall = start;
  let steady = 1000;
  let nextId = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    deps: {
      clock: { wall: () => wall, steady: () => steady },
      setTimer: (run: () => void, ms: number) => {
        timers.set(nextId, { at: steady + ms, run });
        return nextId++;
      },
      clearTimer: (id: unknown) => void timers.delete(id as number),
    },
    /** Time passes while the program runs; due timers are not fired unless asked. */
    pass: (ms: number) => {
      wall += ms;
      steady += ms;
    },
    /** Somebody changes the PC's clock. */
    setClock: (ms: number) => {
      wall += ms;
    },
    delays: () => [...timers.values()].map((timer) => timer.at - steady).sort((a, b) => a - b),
    fireNext: () => {
      const due = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      assert.ok(due, 'a timer is waiting');
      timers.delete(due[0]);
      if (due[1].at > steady) {
        wall += due[1].at - steady;
        steady = due[1].at;
      }
      due[1].run();
    },
  };
}

const settle = async (ready: () => boolean, what: string) => {
  const end = Date.now() + 5000;
  while (!ready()) {
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

const LINK = {
  place: { id: 'p1', name: 'Diner' },
  account: { name: 'O', email: 'o@example.com' },
  connectedAt: '2027-01-01T00:00:00.000Z',
};

function testRules(): void {
  const { newState, countRunning, countGap, evaluate, connected, cutHere, applyHeartbeat } = rules;
  const at = '2027-01-10T12:00:00.000Z';
  const run = (state: unknown, ms: number) => countRunning(state, ms, 0);

  // Never connected: 14 days from the first start.
  let state = newState(1_000_000);
  assert.deepEqual(evaluate(state), { phase: 'not_connected', stopped: false, daysLeft: 14 });
  assert.equal(evaluate(run(state, 13 * DAY + HOUR)).daysLeft, 1);
  assert.equal(evaluate(run(state, 14 * DAY - 1)).stopped, false);
  assert.deepEqual(evaluate(run(state, 14 * DAY)), {
    phase: 'not_connected',
    stopped: true,
    daysLeft: 0,
  });

  // Connected, then no answer: nothing for 30 days, a notice until 45, then new orders stop.
  state = connected(run(state, 20 * DAY), LINK, at);
  assert.deepEqual(evaluate(state), { phase: 'connected', stopped: false, daysLeft: null });
  assert.equal(evaluate(run(state, 30 * DAY - 1)).phase, 'connected');
  assert.deepEqual(evaluate(run(state, 30 * DAY)), {
    phase: 'offline',
    stopped: false,
    daysLeft: 15,
  });
  assert.equal(evaluate(run(state, 45 * DAY - 1)).stopped, false);
  assert.equal(evaluate(run(state, 45 * DAY)).stopped, true);

  // Off and unlinked: a notice at once, new orders stop after 72 hours, "active" clears it all.
  const off = { meaning: 'off', place: LINK.place };
  const unlinked = { meaning: 'unlinked', place: null };
  const active = { meaning: 'active', place: { id: 'p1', name: 'Diner Two' } };
  for (const heard of [off, unlinked]) {
    const cut = applyHeartbeat(run(state, 40 * DAY), heard, at);
    assert.deepEqual(evaluate(cut), { phase: heard.meaning, stopped: false, daysLeft: 3 });
    assert.equal(evaluate(run(cut, 72 * HOUR - 1)).stopped, false);
    const stopped = run(cut, 72 * HOUR);
    assert.equal(evaluate(stopped).stopped, true);
    assert.equal(evaluate(applyHeartbeat(stopped, heard, at)).stopped, true, 'said again: same');
    const other = heard === off ? unlinked : off;
    assert.equal(evaluate(applyHeartbeat(stopped, other, at)).stopped, true, 'no second 72 hours');
    const back = applyHeartbeat(stopped, active, at);
    assert.deepEqual(evaluate(back), { phase: 'connected', stopped: false, daysLeft: null });
    assert.equal(back.offlineMs, 0);
    assert.equal(back.link.place.name, 'Diner Two', 'a new restaurant name is taken over');
  }

  // Disconnected here: never less than 72 hours, and never less than what is left of 14 days.
  assert.equal(evaluate(cutHere(state, 'disconnected')).daysLeft, 3);
  assert.equal(evaluate(run(cutHere(state, 'disconnected'), 72 * HOUR)).stopped, true);
  const early = connected(newState(0), LINK, at);
  assert.equal(evaluate(cutHere(early, 'disconnected')).daysLeft, 14);

  // The clock: set back or forward while running changes nothing (only the steady clock counts).
  assert.equal(evaluate(countRunning(newState(0), 1000, 400 * DAY)).daysLeft, 14);
  assert.equal(evaluate(countRunning(newState(400 * DAY), 1000, 0)).daysLeft, 14);
  assert.equal(run(newState(0), -5 * DAY).trialMs, 0, 'never negative');
  // Across a restart, a clock set back counts nothing and one jump forward never stops orders.
  assert.equal(countGap(newState(400 * DAY), 0).trialMs, 0);
  const jump = 4000 * DAY;
  assert.equal(evaluate(countGap(newState(0), jump)).stopped, false);
  assert.equal(evaluate(countGap(connected(newState(0), LINK, at), jump)).phase, 'connected');
  const justOff = applyHeartbeat(connected(newState(0), LINK, at), off, at);
  assert.equal(evaluate(countGap(justOff, jump)).stopped, false);
  // An ordinary night with the PC off counts in full.
  assert.equal(countGap(justOff, 12 * HOUR).cutMs, 12 * HOUR);

  // Only the contract's exact words mean something.
  const { readHeartbeat } = rules;
  const place = { id: 'p1', name: 'Diner' };
  const unclear: [number, unknown][] = [
    [0, null],
    [500, { status: 'off', place }],
    [502, null],
    [503, { status: 'off', place }],
    [404, { code: 'unlinked' }],
    [403, { code: 'unlinked' }],
    [429, { error: 'busy' }],
    [401, null],
    [401, { error: 'Sign in' }],
    [200, null],
    [200, {}],
    [200, { status: 'off' }],
    [200, { status: 'OFF', place }],
    [200, { status: 'pending', place }],
    [200, { status: false, place }],
    [200, { status: 'off', place: { id: 'someone-else', name: 'x' } }],
    [302, { status: 'off', place }],
  ];
  for (const [status, data] of unclear) {
    const heard = readHeartbeat({ status, data }, 'p1');
    assert.equal(heard.meaning, 'unclear', `${status} ${JSON.stringify(data)}`);
    assert.equal(applyHeartbeat(state, heard, at), state, 'an unclear answer changes nothing');
  }
  assert.equal(readHeartbeat({ status: 200, data: { status: 'off', place } }, 'p1').meaning, 'off');
  assert.equal(
    readHeartbeat({ status: 401, data: { code: 'unlinked' } }, 'p1').meaning,
    'unlinked',
  );

  // A damaged state file starts afresh instead of stopping anything.
  for (const bad of [null, 'x', 7, {}, { v: 2 }, { v: 1, trialMs: 'a', cut: 'boo', link: 3 }]) {
    assert.equal(evaluate(rules.parseState(bad, 5)).stopped, false);
  }
  assert.equal(rules.parseState({ v: 1, trialMs: Infinity }, 5).trialMs, 0);
  console.log('   ok the rules: 14 days, 30/45 days, 72 hours, clock changes, odd answers');
}

async function testClient(mock: any): Promise<void> {
  assert.equal(client.trivediOrigin(), mock.origin, 'development build: the stand-in is used');
  process.env.RESTAURANT_DESK_ACCOUNT_URL = 'https://evil.example.com';
  assert.equal(client.trivediOrigin(), 'https://trivedipos.com', 'never another host');
  process.env.RESTAURANT_DESK_ACCOUNT_URL = 'http://192.168.1.5:80';
  assert.equal(client.trivediOrigin(), 'https://trivedipos.com', 'loopback only');
  process.env.RESTAURANT_DESK_ACCOUNT_URL = mock.origin;
  electron.isPackaged = true;
  assert.equal(client.trivediOrigin(), 'https://trivedipos.com', 'installed program: fixed');
  electron.isPackaged = false;

  assert.deepEqual(await client.postDevice('totals', {}), {
    ok: false,
    status: 0,
    data: null,
    reason: 'not_connected',
  });
  assert.equal(mock.state.requests.length, 0, 'without a token nothing is sent');
  assert.throws(() => client.requestDevice('../admin', {}, null), /Unknown device request/);

  for (const [url, ok] of [
    ['https://trivedipos.com/restaurant/link?c=ABCD-EFGH', true],
    ['https://trivedipos.com/restaurant/terms', true],
    ['https://trivedipos.com/restaurant/../signin', false],
    ['https://trivedipos.com/pos', false],
    ['http://trivedipos.com/restaurant/link', false],
    ['https://trivedipos.com.evil.example/restaurant/link', false],
    ['https://user@trivedipos.com/restaurant/link', false],
    ['https://trivedipos.com:444/restaurant/link', false],
    ['javascript:alert(1)', false],
    [null, false],
  ] as const) {
    assert.equal(shared.isRestaurantPage(url), ok, String(url));
  }
  console.log('   ok the address is fixed, only restaurant pages open');
}

async function testService(mock: any): Promise<void> {
  const time = fakeTime();
  let service = accounts.createAccountService(time.deps);
  assert.equal(service.newOrdersStopped(), null, 'not started: nothing is refused');
  assert.equal(service.getStatus().available, false);
  await assert.rejects(service.startConnect(), /cannot be connected here/);

  service.start();
  await service.heartbeat();
  assert.equal(mock.state.requests.length, 0, 'not connected: nothing is sent');
  assert.deepEqual(time.delays(), [], 'and nothing is scheduled');
  assert.equal(service.getStatus().daysLeft, 14);

  // No protected storage: said plainly, nothing is asked of the website.
  electron.storage = false;
  await assert.rejects(
    service.startConnect(),
    (error: any) => error.code === 'storage_unavailable' && /protected storage/.test(error.message),
  );
  assert.equal(service.getStatus().storageAvailable, false);
  electron.storage = true;
  assert.equal(mock.state.requests.length, 0);

  // A page address that is not ours is refused.
  mock.state.linkUrl = 'https://evil.example.com/restaurant/link?c=1';
  await assert.rejects(service.startConnect(), (error: any) => error.code === 'unreachable');
  mock.state.linkUrl = null;
  mock.state.next.push({ raw: { status: 500, body: 'oops', type: 'text/html' } });
  await assert.rejects(service.startConnect(), (error: any) => error.code === 'unreachable');
  assert.equal(service.getConnect().state, 'idle');

  // Waiting, one lost answer, then expired.
  const first = await service.startConnect();
  assert.equal(first.state, 'waiting');
  assert.match(first.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.equal(first.url, `${mock.origin}/restaurant/link?c=${first.code}`);
  assert.equal(first.expiresInSeconds, 900);
  assert.deepEqual(time.delays(), [accounts.POLL_MS]);
  const start = mock.state.requests.find((request: any) => request.route === 'start');
  assert.deepEqual(Object.keys(start.body).sort(), ['name', 'ver']);
  mock.state.next.push({ drop: true });
  time.fireNext();
  await settle(() => service.getConnect().unreachable, 'unreachable is shown');
  assert.equal(service.getConnect().state, 'waiting', 'a lost answer does not end the attempt');
  mock.expire();
  time.fireNext();
  await settle(() => service.getConnect().state === 'expired', 'expired');
  assert.deepEqual(time.delays(), [], 'polling stops');

  // Expires here too when the website never answers again.
  await service.startConnect();
  time.pass(accounts.LINK_LIFETIME_MS);
  time.fireNext();
  await settle(() => service.getConnect().state === 'expired', 'expired by our own clock');

  // Cancelled at the moment the website says yes: the connection is given back.
  await service.startConnect();
  mock.approve();
  time.fireNext();
  service.cancelConnect();
  await settle(() => mock.count('unlink') === 1, 'given back');
  assert.equal(service.getStatus().linked, false);
  assert.equal(fs.existsSync(TOKEN_FILE), false);

  // Connected.
  await service.startConnect();
  mock.approve();
  time.fireNext();
  await settle(() => service.getConnect().state === 'connected', 'connected');
  let status = service.getStatus();
  assert.equal(status.phase, 'connected');
  assert.equal(status.linked, true);
  assert.equal(status.placeName, 'Sample Diner');
  assert.equal(status.accountEmail, 'owner@example.com');
  assert.ok(status.connectedAt && status.lastContactAt);
  assert.ok(!('token' in status) && !JSON.stringify(status).match(/[a-f0-9]{64}/));
  const token = client.readDeviceToken();
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(fs.readFileSync(TOKEN_FILE).includes(token), false, 'the token is not readable');
  assert.equal(fs.readFileSync(STATE_FILE, 'utf8').includes(token), false);
  await assert.rejects(service.startConnect(), (error: any) => error.code === 'already_connected');

  // The check-in: version and time zone only, then every 15 minutes.
  time.fireNext();
  await settle(() => mock.count('heartbeat') === 1, 'first check-in');
  await service.heartbeat();
  const beat = mock.state.requests.find((request: any) => request.route === 'heartbeat');
  assert.deepEqual(Object.keys(beat.body).sort(), ['tz', 'ver']);
  assert.equal(beat.token, token);
  assert.equal(beat.cookie, null);
  assert.deepEqual(time.delays(), [accounts.HEARTBEAT_MS]);

  // No clear answer: 1, 2, 5, 10 minutes, then the normal rhythm; still connected.
  const odd = [
    { drop: true },
    { raw: { status: 500, body: { status: 'off', place: mock.place } } },
    { raw: { status: 200, body: '<html>Sign in to the Wi-Fi</html>', type: 'text/html' } },
    { raw: { status: 401, body: 'no', type: 'text/plain' } },
    { raw: { status: 200, body: { status: 'closed', place: mock.place } } },
  ];
  const waits: number[] = [];
  for (const answer of odd) {
    mock.state.next.push(answer);
    await service.heartbeat();
    waits.push(time.delays()[0]! / 60_000);
    assert.equal(service.getStatus().phase, 'connected', JSON.stringify(answer));
  }
  assert.deepEqual(waits, [1, 2, 5, 10, 15]);
  await service.heartbeat();
  assert.deepEqual(time.delays(), [accounts.HEARTBEAT_MS], 'a good answer resets the rhythm');

  // Starting or cancelling an attempt while a check-in is under way does not end the check-ins.
  const under = service.heartbeat();
  service.cancelConnect();
  await under;
  assert.deepEqual(time.delays(), [accounts.HEARTBEAT_MS], 'the next check-in is still planned');

  // The totals helper's function uses the same token.
  assert.deepEqual(await client.postDevice('totals', { tz: 'UTC', days: [] }), {
    ok: true,
    status: 200,
    data: { ok: true },
  });

  // Offline for weeks, including restarts.
  time.pass(29 * DAY);
  assert.equal(service.getNotice().phase, 'connected');
  service.stop();
  service = accounts.createAccountService(time.deps);
  mock.state.next.push({ drop: true });
  service.start();
  await service.heartbeat();
  time.pass(2 * DAY);
  assert.equal(service.getNotice().phase, 'offline');
  assert.equal(service.newOrdersStopped(), null);
  time.pass(15 * DAY);
  assert.equal(service.newOrdersStopped()?.phase, 'offline');
  await service.heartbeat();
  assert.equal(service.getNotice().phase, 'connected', 'one good answer and all is well');

  // Switched off by the website, then on again.
  mock.state.placeStatus = 'off';
  await service.heartbeat();
  assert.deepEqual(service.getNotice(), { phase: 'off', stopped: false, daysLeft: 3 });
  time.setClock(10 * 365 * DAY);
  assert.equal(service.newOrdersStopped(), null, 'a wrong clock does not stop orders');
  time.setClock(-10 * 365 * DAY);
  time.pass(72 * HOUR);
  assert.equal(service.newOrdersStopped()?.phase, 'off');
  mock.state.next.push({ raw: { status: 503, body: '' } });
  await service.heartbeat();
  assert.equal(service.newOrdersStopped()?.phase, 'off', 'an error does not switch it on either');
  mock.state.placeStatus = 'active';
  await service.heartbeat();
  assert.equal(service.newOrdersStopped(), null);

  // Unlinked by the website; connecting again is allowed and clears it.
  mock.state.linked = null;
  await service.heartbeat();
  assert.equal(service.getNotice().phase, 'unlinked');
  await service.startConnect();
  mock.approve();
  const polls = mock.count('poll');
  while (mock.count('poll') === polls) {
    time.fireNext();
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await settle(() => service.getNotice().phase === 'connected', 'connected again');

  // The saved connection becomes unreadable (another Windows user), then readable again.
  electron.storage = false;
  await service.heartbeat();
  assert.equal(service.getNotice().phase, 'not_connected');
  assert.equal(service.getNotice().stopped, false);
  assert.equal(service.getStatus().linked, false);
  electron.storage = true;
  await service.heartbeat();
  assert.equal(service.getNotice().phase, 'connected');

  // Disconnect without internet: forgotten here, and it says the website was not told.
  mock.state.next.push({ drop: true });
  assert.deepEqual(await service.disconnect(), { told: false });
  assert.equal(client.readDeviceToken(), null);
  status = service.getStatus();
  assert.equal(status.linked, false);
  assert.equal(status.placeName, null);
  assert.equal(status.stopped, false);
  assert.equal(status.daysLeft, 3);
  assert.deepEqual(time.delays(), []);

  // Owner's Offline mode: nothing is sent, and it is said.
  const { getDatabase, now } = require('../main/db');
  const setOffline = (value: string) =>
    getDatabase()
      .prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES ('offline_mode', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(value, now());
  setOffline('true');
  const sent = mock.state.requests.length;
  await assert.rejects(service.startConnect(), (error: any) => error.code === 'offline_mode');
  assert.equal(mock.state.requests.length, sent);
  setOffline('false');
  service.stop();
  console.log('   ok connect, check-in, back-off, off, unlinked, offline, disconnect');
}

async function testOrders(mock: any): Promise<void> {
  const { getDatabase } = require('../main/db');
  const express = require('express');
  const request = require('supertest');
  const { registerRoutes } = require('../main/routes');
  const db = getDatabase();
  const owner = seedOwnerUser(db);
  db.prepare(
    `INSERT INTO users (id, name, email, password, role, is_active, created_at, updated_at)
     VALUES ('cashier-1', 'Cashier', 'cashier@example.com', 'x', 'cashier', 1, datetime('now'), datetime('now'))`,
  ).run();
  seedCategory(db, 'cat-food', 'Food');
  seedProduct(db, 'prod-burger', 'cat-food', 'Cheeseburger', 11.5);

  let userId = owner.userId;
  const app = express();
  app.use(express.json());
  app.use((req: any, _res: unknown, next: () => void) => {
    req.user = { userId, role: userId === owner.userId ? 'owner' : 'cashier' };
    next();
  });
  registerRoutes(app);
  const api = request(app);
  const items = [{ product_id: 'prod-burger', quantity: 1 }];
  const create = (key?: string) => {
    const call = api.post('/api/orders').send({ type: 'takeaway', items });
    return key ? call.set('Idempotency-Key', key) : call;
  };

  // Without the running service (as in every other test) nothing is checked.
  assert.equal((await create()).status, 201);

  fs.rmSync(STATE_FILE, { force: true });
  const time = fakeTime();
  const service = accounts.createAccountService(time.deps);
  accounts.setTrivediAccountForTests(service);
  service.start();
  const key = 'order-key-0001';
  const open = await create(key);
  assert.equal(open.status, 201);
  const id = open.body.order.id;

  const notice = await api.get('/api/trivedi-account/notice');
  assert.deepEqual(notice.body.notice, { phase: 'not_connected', stopped: false, daysLeft: 14 });

  time.pass(14 * DAY);
  const count = () => (db.prepare('SELECT COUNT(*) AS n FROM orders').get() as { n: number }).n;
  const before = count();
  const refused = await create();
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, 'account_new_orders_stopped');
  assert.equal(refused.body.display_code, 'account_new_orders_stopped');
  assert.equal(refused.body.outcome, 'not_applied');
  assert.match(refused.body.error, /New orders are stopped.*finished and paid/);
  assert.equal(count(), before, 'nothing was saved');
  const more = await api.post(`/api/orders/${id}/items`).send({ items });
  assert.ok([200, 201].includes(more.status), 'a table mid-meal can still order more');
  const lines = () =>
    db.prepare('SELECT COUNT(*) AS n FROM order_items WHERE order_id = ?').get(id).n as number;
  assert.equal(lines(), 2);
  const openedAgo = (ms: number) =>
    db
      .prepare('UPDATE orders SET created_at = ? WHERE id = ?')
      .run(new Date(Date.now() - ms).toISOString().replace('T', ' ').replace(/\..*$/, ''), id);
  const add = () => api.post(`/api/orders/${id}/items`).send({ items });
  openedAgo(DAY - 60_000);
  assert.ok([200, 201].includes((await add()).status), 'just under 24 hours');
  openedAgo(-5 * HOUR);
  assert.ok([200, 201].includes((await add()).status), 'a clock set back does not refuse');
  openedAgo(DAY + 60_000);
  const old = await add();
  assert.equal(old.status, 409);
  assert.equal(old.body.code, 'account_order_too_old');
  assert.equal(old.body.outcome, 'not_applied');
  assert.match(old.body.error, /more than 24 hours old.*finished and paid/);
  assert.equal(lines(), 4, 'nothing was added');
  const replay = await create(key);
  assert.equal(replay.status, 200, 'an order already taken is confirmed, not refused');
  assert.equal(replay.body.order.id, id);

  // The open order, now more than a day old, can be looked at, billed, paid and finished; reports and settings work.
  assert.equal((await api.get(`/api/orders/${id}`)).status, 200);
  const bill = await api.post('/api/bills/generate').send({ order_id: id });
  assert.ok([200, 201].includes(bill.status), JSON.stringify(bill.body));
  const { id: billId, total } = bill.body.bill;
  const paid = await api
    .post(`/api/bills/${billId}/payment`)
    .set('Idempotency-Key', 'payment-key-0001')
    .send({ method: 'cash', payment_method: 'cash', amount: total });
  assert.ok([200, 201].includes(paid.status), JSON.stringify(paid.body));
  for (const url of ['/api/reports/daily-stats', '/api/settings', '/api/orders', '/api/bills']) {
    assert.equal((await api.get(url)).status, 200, url);
  }

  // Owner and manager only; every signed-in person may read the notice.
  userId = 'cashier-1';
  for (const [method, url] of [
    ['get', ''],
    ['post', '/connect'],
    ['delete', '/connect'],
    ['post', '/check'],
    ['delete', ''],
  ] as const) {
    const answer = await (api as any)[method](`/api/trivedi-account${url}`);
    assert.equal(answer.status, 403, `${method} ${url}`);
  }
  const seen = await api.get('/api/trivedi-account/notice');
  assert.deepEqual(Object.keys(seen.body.notice).sort(), ['daysLeft', 'phase', 'stopped']);
  userId = owner.userId;

  // Connecting through the routes puts everything right.
  const started = await api.post('/api/trivedi-account/connect');
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(started.body.connect.state, 'waiting');
  assert.ok(!JSON.stringify(started.body).match(/[a-f0-9]{64}/), 'the poll secret stays here');
  mock.approve();
  time.fireNext();
  await settle(() => service.getConnect().state === 'connected', 'connected by route');
  const now = await api.get('/api/trivedi-account');
  assert.equal(now.body.status.placeName, 'Sample Diner');
  assert.equal((await create()).status, 201);
  const early = (await create()).body.order.id;
  db.prepare("UPDATE orders SET created_at = '2026-01-01 00:00:00' WHERE id = ?").run(early);
  const freely = await api.post(`/api/orders/${early}/items`).send({ items });
  assert.ok([200, 201].includes(freely.status), 'connected: an old order is no problem');
  assert.equal((await api.post('/api/trivedi-account/check')).body.status.phase, 'connected');
  const gone = await api.delete('/api/trivedi-account');
  assert.equal(gone.body.told, true);
  assert.equal(gone.body.status.linked, false);
  assert.equal(mock.state.linked, null, 'the website knows');

  accounts.setTrivediAccountForTests(null);
  assert.equal((await create()).status, 201);
  console.log('   ok new orders stop with a clear message; paying, reports and settings go on');
}

function testWiring(): void {
  const index = fs.readFileSync(path.join(__dirname, '../main/index.ts'), 'utf8');
  assert.match(index, /trivediAccount\(\)\.start\(\);/, 'the program starts the service');
  assert.match(index, /trivediAccount\(\)\.stop\(\)/, 'and stops it');
  const read = (file: string) => fs.readFileSync(path.join(__dirname, '../main', file), 'utf8');
  assert.equal(read('routes/orders.ts').match(/assertNewOrdersAllowed\(\);/g)?.length, 1);
  assert.equal(read('routes/orders.ts').match(/assertItemsAllowed\(/g)?.length, 1);
  for (const file of ['routes/bills.ts', 'routes/reports.ts', 'routes/settings.ts']) {
    assert.ok(!/assert(NewOrders|Items)Allowed/.test(read(file)), `${file} is never stopped`);
  }
}

async function main(): Promise<void> {
  const mock = await startMockTrivediAccount();
  process.env.RESTAURANT_DESK_ACCOUNT_URL = mock.origin;
  try {
    testRules();
    testWiring();
    initTestDb();
    await testClient(mock);
    await testService(mock);
    await testOrders(mock);
    console.log('Trivedi account tests passed');
  } finally {
    accounts.setTrivediAccountForTests(null);
    closeDatabase();
    await mock.close();
    fs.rmSync(testDir, { recursive: true, force: true });
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
