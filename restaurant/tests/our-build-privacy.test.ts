/**
 * Restaurant Desk privacy guard. Fails if the default configuration of our build would contact a
 * host owned by the FloCafe project (flopos.com, flo.best, flocafe.*, PostHog, the
 * FreeOpenSourcePOS GitHub releases) or if the auto-updater could run.
 *
 * The other suites opt in to FloCafe's dormant online code through tests/register-tsx.cjs. This
 * suite removes that opt-in first, so it sees exactly what the shipped app sees.
 */
process.env.FLO_UPSTREAM_TEST_MODE = '';

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';

const Module = require('module');
const originalLoad = Module._load;
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'our-build-privacy-'));
const repoRoot = path.resolve(__dirname, '..');

// A packaged app, as the restaurant runs it.
Module._load = function (request: string, _parent: unknown, _isMain: boolean) {
  if (request === 'electron') {
    return {
      app: {
        isPackaged: true,
        getPath: () => testDir,
        getVersion: () => '9.9.9-test',
        getName: () => 'restaurant-desk',
      },
      safeStorage: { isEncryptionAvailable: () => false },
      shell: { openExternal: async () => undefined },
    };
  }
  return originalLoad.apply(this, arguments as any);
};

const ourBuild = require('../shared/our-build');
const mainOurBuild = require('../main/our-build');

const UPSTREAM_HOSTS = [
  'telemetry.flopos.com',
  'blue.flopos.com',
  'flopos.com',
  'connect.flo.best',
  'flo.best',
  'flocafe.com',
  'www.flocafe.app',
  'eu.i.posthog.com',
  'eu.posthog.com',
  'us.i.posthog.com',
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
];

// Things the owner sets up himself with his own accounts stay reachable.
const OWNER_HOSTS = [
  'localhost',
  '127.0.0.1',
  '192.168.1.20',
  'trivedipos.com',
  'www.googleapis.com',
  'oauth2.googleapis.com',
  'api.dropboxapi.com',
  'content.dropboxapi.com',
  'api.stripe.com',
  'connect.squareup.com',
  'api.openai.com',
  'notflopos.com',
  'flocafe.example.com',
];

/** Files allowed to still mention a FloCafe host, and why nothing is sent from them. */
const DORMANT_URL_FILES: Record<string, string> = {
  'main/db.ts': 'old default cloud address kept for the settings migration; cloud sync is off',
  'main/services/cloud-sync.ts': 'cloud sync: every request goes through the our-build gate',
  'main/services/telemetry.ts': 'telemetry: suppressed by the our-build gate',
  'main/services/posthog-config.ts': 'PostHog: no environment resolves in our build',
  'main/services/connect/connector.ts': 'FloConnect: connector refuses to start',
  'main/tax-packs/catalog.ts': 'tax pack catalog on FloCafe GitHub: refused by the gate',
  'main/routes/more-apps.ts': 'RevFlo advert: route returns nothing in our build',
  'main/printers/escpos-printer-db.json':
    'bundled printer data file naming where it came from on GitHub; never fetched by the app',
  'shared/connect-protocol.ts': 'FloConnect default address: feature is off',
  'shared/gateway-protocol.ts': 'hosted ordering gateway default address: feature is off',
  'shared/review-prompt.ts': 'review links: prompts and menu entry are off',
  'shared/support-links.ts': 'sponsor link: dialog is hidden',
  'frontend/src/app/setup/page.tsx': 'cloud step of the setup wizard: hidden and not submitted',
  'frontend/src/components/settings/AboutSettingsTab.tsx':
    'credit link to the printer database project on GitHub; opens in the browser on a click',
};

function listSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'out', '.next', 'messages'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listSourceFiles(full, out);
    else if (/\.(ts|tsx|cjs|js|json)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function testSwitch(): void {
  assert.equal(ourBuild.PRODUCT_NAME, 'Restaurant Desk');
  assert.equal(ourBuild.upstreamServicesEnabled(), false, 'FloCafe services are off by default');
  assert.equal(ourBuild.upstreamServicesOff(), true);

  // The test-only opt-in must not work inside the running Electron app, even if someone sets it.
  // This suite runs in Electron's "run as Node" mode; without that flag it is the real app.
  assert.ok(process.versions.electron, 'this suite must run through run-electron-node-test.cjs');
  const runAsNode = process.env.ELECTRON_RUN_AS_NODE;
  process.env.FLO_UPSTREAM_TEST_MODE = '1';
  try {
    assert.equal(ourBuild.upstreamServicesEnabled(), true, 'opt-in works for the test runner');
    delete process.env.ELECTRON_RUN_AS_NODE;
    assert.equal(ourBuild.upstreamServicesEnabled(), false, 'opt-in is ignored in the real app');
  } finally {
    process.env.ELECTRON_RUN_AS_NODE = runAsNode;
    process.env.FLO_UPSTREAM_TEST_MODE = '';
  }

  for (const host of UPSTREAM_HOSTS) {
    assert.equal(ourBuild.isUpstreamHost(host), true, `${host} is a FloCafe-owned host`);
    assert.equal(ourBuild.isUpstreamUrl(`https://${host}/x`), true, `${host} URL is blocked`);
  }
  for (const host of OWNER_HOSTS) {
    assert.equal(ourBuild.isUpstreamHost(host), false, `${host} is not blocked`);
  }
  assert.equal(ourBuild.isUpstreamUrl('not a url'), false);
}

function testPackageConfig(): void {
  const raw = fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8');
  const pkg = JSON.parse(raw);
  assert.equal(pkg.build.publish, undefined, 'no update feed: build.publish must not exist');
  assert.equal(pkg.build.productName, 'Restaurant Desk');
  assert.equal(pkg.productName, 'Restaurant Desk');
  assert.equal(pkg.build.appId, 'com.trivedipos.restaurant');
  assert.equal(pkg.build.appx, undefined, "FloCafe's Microsoft Store identity must not be used");
  assert.equal(pkg.build.mas, undefined, "FloCafe's Mac App Store identity must not be used");
  for (const banned of [
    'FreeOpenSourcePOS',
    'flopos.com',
    'flo.best',
    'posthog',
    'Codify',
    'Flo Cafe',
    'com.flo.desktop',
  ]) {
    const inBuildOrMeta =
      JSON.stringify({
        ...pkg,
        scripts: undefined,
        dependencies: undefined,
        devDependencies: undefined,
      }).includes(banned) ||
      Object.entries(pkg.scripts as Record<string, string>).some(
        ([name, command]) => /^(release|build|dist|pack)/.test(name) && command.includes(banned),
      );
    assert.equal(inBuildOrMeta, false, `package.json must not mention ${banned} in build config`);
  }
  assert.equal(
    fs.existsSync(path.join(repoRoot, '.github')),
    false,
    "FloCafe's build robots stay switched off in upstream-github/",
  );
  for (const name of ['dev-app-update.yml', 'app-update.yml']) {
    assert.equal(fs.existsSync(path.join(repoRoot, name)), false, `${name} must not exist`);
  }
}

function testNoNewUpstreamAddresses(): void {
  const offenders: string[] = [];
  const seen = new Set<string>();
  for (const root of ['main', 'shared', 'frontend/src', 'frontend/public']) {
    for (const file of listSourceFiles(path.join(repoRoot, root))) {
      const rel = path.relative(repoRoot, file).split(path.sep).join('/');
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(/\b(?:https?|wss?):\/\/[A-Za-z0-9.-]+/g)) {
        if (!ourBuild.isUpstreamUrl(match[0])) continue;
        seen.add(rel);
        if (!DORMANT_URL_FILES[rel]) offenders.push(`${rel}: ${match[0]}`);
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    'a FloCafe-owned address appears in a file that is not on the reviewed list',
  );
  for (const rel of Object.keys(DORMANT_URL_FILES)) {
    assert.ok(seen.has(rel), `${rel} no longer mentions a FloCafe host; drop it from the list`);
  }
}

async function testGuardRefusesConnections(): Promise<void> {
  mainOurBuild.installUpstreamNetworkGuard();
  try {
    for (const host of ['telemetry.flopos.com', 'connect.flo.best', 'eu.i.posthog.com']) {
      const error = await new Promise<Error | null>((resolve) => {
        const socket = net.connect({ host, port: 443 });
        socket.once('error', (err) => resolve(err));
        socket.once('connect', () => {
          socket.destroy();
          resolve(null);
        });
      });
      assert.ok(error, `connection to ${host} must be refused`);
      assert.equal(error.name, 'UpstreamServiceOffError', `${host} refused by our guard`);
    }
    const viaHttp = await new Promise<Error | null>((resolve) => {
      const req = http.get('http://blue.flopos.com/api', () => resolve(null));
      req.once('error', (err) => resolve(err));
    });
    assert.equal(viaHttp?.name, 'UpstreamServiceOffError', 'http client is refused as well');
    assert.ok(mainOurBuild.blockedUpstreamConnections().includes('telemetry.flopos.com'));

    // This computer and the local network are untouched.
    const server = http.createServer((_req, res) => res.end('ok'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port;
    const body = await new Promise<string>((resolve, reject) => {
      http
        .get(`http://127.0.0.1:${port}/`, (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => resolve(data));
        })
        .once('error', reject);
    });
    assert.equal(body, 'ok', 'local connections still work with the guard installed');
    await new Promise<void>((resolve) => server.close(() => resolve()));
  } finally {
    mainOurBuild.removeUpstreamNetworkGuard();
  }
}

async function testServicesStaySilent(): Promise<void> {
  const { initDatabase, getDatabase, closeDatabase, now } = require('../main/db');
  initDatabase();
  const db = getDatabase();
  const set = db.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  // The worst case: a database where every FloCafe service was switched on and registered.
  for (const [key, value] of [
    ['telemetry_enabled', 'true'],
    ['anonymous_data_consent', 'true'],
    ['product_analytics_level', 'full'],
    ['posthog_project_token', 'phc_test_token'],
    ['offline_mode', 'false'],
    ['cloud_sync_enabled', '1'],
    ['cloud_server_url', 'https://blue.flopos.com/'],
    ['cloud_registration_status', 'registered'],
    ['cloud_api_key', 'test-key'],
    ['cloud_pos_hash', 'test-hash'],
    ['cloud_services_disabled_by_user', 'false'],
    ['connect_enabled', 'true'],
    ['auto_update_check_enabled', 'true'],
    ['country', 'US'],
    ['country_confirmed_at', new Date().toISOString()],
  ]) {
    set.run(key, value, now());
  }

  const calls: string[] = [];
  const originalFetch = globalThis.fetch;
  const envBackup = { ...process.env };
  // Remove the switches FloCafe's own test and CI runs use, so only our gate is holding.
  for (const name of ['CI', 'NODE_ENV', 'FLO_MATRIX_OFFLINE', 'E2E_TASK_LOCAL_PORTS']) {
    delete process.env[name];
  }
  process.env.FLO_TELEMETRY_DEV = '1';
  process.env.FLO_POSTHOG_DEV = '1';
  process.env.FLO_POSTHOG_DEV_TOKEN = 'phc_dev_token';
  process.env.FLO_OFFICIAL_RELEASE = '1';
  globalThis.fetch = (async (url: string | URL | Request) => {
    calls.push(String(url instanceof Request ? url.url : url));
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

  const proc = process as NodeJS.Process & { type?: string };
  try {
    const telemetry = require('../main/services/telemetry');
    assert.equal(telemetry.isTelemetrySuppressed(), true, 'telemetry is suppressed');
    assert.equal(await telemetry.sendEvent('app_launch'), false, 'no telemetry event is sent');
    telemetry.telemetry.start();
    assert.equal(telemetry.isTelemetryDailyTimerActive(), false, 'no daily telemetry timer');
    telemetry.telemetry.stop();

    const posthogConfig = require('../main/services/posthog-config');
    assert.equal(posthogConfig.postHogEnvironment(), null, 'PostHog has no environment');
    Object.defineProperty(proc, 'type', { value: 'browser', configurable: true });
    assert.equal(posthogConfig.postHogEnvironment(), null, 'nor in the Electron main process');
    assert.equal(posthogConfig.postHogNetworkSuppressed(), true);
    assert.equal(posthogConfig.postHogConnectOrigin(), null, 'PostHog is not allowed in the CSP');
    delete proc.type;
    const posthog = require('../main/services/posthog');
    posthog.startPostHog();
    posthog.capturePostHogUsage('setup_completed', {});
    await posthog.stopPostHog();

    const { cloudSync } = require('../main/services/cloud-sync');
    cloudSync.start();
    cloudSync.reload();
    cloudSync.refreshRegistrationProfile();
    await assert.rejects(() => cloudSync.testConnection(), 'cloud connection test is refused');
    await assert.rejects(() => cloudSync.register(), 'cloud registration is refused');

    const taxCatalog = require('../main/tax-packs/catalog');
    await assert.rejects(
      () => taxCatalog.fetchRemoteTaxPackCatalog(),
      'tax packs are not downloaded from FloCafe GitHub',
    );

    const credits = require('../main/services/ai/credits/availability');
    assert.equal(credits.creditsBlocker(), 'offline', 'Flo Credits is unavailable');
    assert.equal(credits.creditsAvailable(), false);

    const connectEnroll = require('../main/services/connect/enroll');
    await assert.rejects(() => connectEnroll.enrollNow(), 'FloConnect enrolment is refused');
    const { connectConnector } = require('../main/services/connect/connector');
    connectConnector.start();
    const { gatewayConnector } = require('../main/services/gateway/connector');
    gatewayConnector.start();
    const gateway = require('../main/services/gateway/service');
    await assert.rejects(
      () => gateway.enrollGateway({ url: 'https://blue.flopos.com', domain: '', setup_code: '' }),
      'the hosted ordering gateway cannot be enrolled',
    );

    const review = require('../main/services/review-prompt');
    const eligibility = review.evaluateReviewEligibility('9.9.9-test');
    assert.notEqual(eligibility.decision.show, true, 'no "rate us" prompt is shown');

    const flavor = require('../main/build-flavor');
    assert.equal(flavor.isUpdaterOff(), true, 'the auto-updater is off');
    assert.deepEqual(
      flavor.reviewMenuItems(() => undefined),
      [],
      'no review entry in the Help menu',
    );

    // Staff must not be offered features that cannot work.
    const { isHiddenUpstreamSetting } = require('../frontend/src/lib/upstream-settings');
    for (const id of ['cloud-services', 'privacy-telemetry', 'software-updates', 'revflo-mobile']) {
      assert.equal(isHiddenUpstreamSetting(id), true, `${id} is hidden from settings search`);
    }
    assert.equal(isHiddenUpstreamSetting('online-ordering'), false);
    const express = require('express');
    const { supportTicketRoutes } = require('../main/routes/support-ticket');
    const ticketApp = express();
    ticketApp.use(express.json());
    ticketApp.use('/t', supportTicketRoutes);
    const ticketResponse = await require('supertest')(ticketApp)
      .post('/t/pre-login')
      .send({ subject: 'Help', message: 'Help', client_ticket_id: 'x' });
    assert.equal(ticketResponse.status, 404, 'support tickets are refused, not queued for FloCafe');
    assert.equal(
      db.prepare('SELECT COUNT(*) AS n FROM support_ticket_outbox').get().n,
      0,
      'nothing is stored for sending to FloCafe',
    );

    await new Promise((resolve) => setTimeout(resolve, 300));
    cloudSync.stop();
    connectConnector.stop?.();
    gatewayConnector.stop?.();
    assert.deepEqual(calls, [], 'no outside request was made by any FloCafe service');
  } finally {
    delete proc.type;
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.env.FLO_UPSTREAM_TEST_MODE = '';
    closeDatabase();
  }
}

function testUpdaterWiring(): void {
  const index = fs.readFileSync(path.join(repoRoot, 'main/index.ts'), 'utf8');
  assert.match(
    index,
    /if \(!isUpdaterOff\(\)\) \{[\s\S]{0,200}setupAutoUpdater\(\);/,
    'the updater is only set up when isUpdaterOff() is false',
  );
  assert.match(
    index,
    /if \(isUpdaterOff\(\)\) \{[\s\S]{0,200}oneShotUpdateState\('store-managed'\)/,
    'a manual update check returns before contacting any feed',
  );
  assert.match(index, /isUpstreamUrl\(details\.url\)/, 'windows refuse FloCafe addresses');
  const early = fs.readFileSync(path.join(repoRoot, 'main/early-startup.ts'), 'utf8');
  assert.match(early, /installUpstreamNetworkGuard\(\);/, 'the network guard is installed first');
}

/**
 * TrivediAI (the owner's own AI service on trivedipos.com) must stay reachable for the assistant,
 * while a FloCafe host stays refused even if someone typed it in as an "AI service" address.
 * Host names are pointed at a listener on this computer, so nothing leaves it.
 */
async function testTrivediAiReachableFloCafeBlocked(): Promise<void> {
  const tai = require('../shared/trivediai');
  const { trivediAiBaseUrl } = require('../main/services/ai/trivediai');
  const { validateRemoteProviderUrl } = require('../main/services/ai-provider');
  const address = new URL(tai.TRIVEDIAI_BASE_URL);
  assert.equal(address.hostname, 'trivedipos.com');
  assert.equal(address.protocol, 'https:', 'TrivediAI is only reached over HTTPS');
  assert.equal(ourBuild.isUpstreamHost(address.hostname), false, 'trivedipos.com is not FloCafe');
  assert.equal(ourBuild.isUpstreamUrl(tai.TRIVEDIAI_BASE_URL), false);
  assert.doesNotThrow(
    () => validateRemoteProviderUrl(tai.TRIVEDIAI_BASE_URL, false),
    'the installed program accepts the TrivediAI address',
  );
  assert.doesNotThrow(() => mainOurBuild.assertNotUpstreamUrl(tai.TRIVEDIAI_BASE_URL));
  assert.throws(
    () => mainOurBuild.assertNotUpstreamUrl('https://connect.flo.best/v1'),
    'a FloCafe address is refused',
  );
  // The installed program cannot be pointed at a stand-in service.
  process.env.RESTAURANT_DESK_TAI_URL = 'http://127.0.0.1:9/api/tai/v1';
  assert.equal(trivediAiBaseUrl(), tai.TRIVEDIAI_BASE_URL, 'packaged: the address is fixed');
  delete process.env.RESTAURANT_DESK_TAI_URL;

  const server = http.createServer((_req, res) => res.end('ok'));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  const toThisComputer = (_host: string, options: { all?: boolean }, done: Function) =>
    options?.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4);
  const tryHost = (host: string) =>
    new Promise<string>((resolve) => {
      const req = http.get(
        { host, port, path: '/api/tai/v1/models', lookup: toThisComputer as never, agent: false },
        (res) => {
          res.resume();
          res.on('end', () => resolve('reached'));
        },
      );
      req.once('error', (err) => resolve(err.name));
    });
  mainOurBuild.installUpstreamNetworkGuard();
  try {
    assert.equal(await tryHost('trivedipos.com'), 'reached', 'the guard lets TrivediAI through');
    for (const host of ['flopos.com', 'connect.flo.best', 'api.flocafe.com', 'eu.i.posthog.com']) {
      assert.equal(
        await tryHost(host),
        'UpstreamServiceOffError',
        `${host} stays blocked, also as an AI service address`,
      );
    }
  } finally {
    mainOurBuild.removeUpstreamNetworkGuard();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function main(): Promise<void> {
  testSwitch();
  testPackageConfig();
  testNoNewUpstreamAddresses();
  testUpdaterWiring();
  await testGuardRefusesConnections();
  await testTrivediAiReachableFloCafeBlocked();
  await testServicesStaySilent();
  console.log('Our-build privacy tests passed: no FloCafe host is contacted, updater is off');
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
