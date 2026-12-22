// The AI PC program updating itself (ledger/ai-pc/ledger-desk-ai.js), against a stand-in website. Each test runs a COPY of the
// program in its own folder. Updating is OFF unless config.json says so; pc() turns it on for the tests of the updater itself.  Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-pc-update.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SOURCE = fs.readFileSync(path.join(ROOT, 'ledger/ai-pc/ledger-desk-ai.js'), 'utf8');
const NOW = Number(/^const PROGRAM_VERSION = (\d+);/m.exec(SOURCE)[1]);
const asVersion = (v, extra = '') => SOURCE.replace(/^const PROGRAM_VERSION = \d+;/m, 'const PROGRAM_VERSION = ' + v + ';') + extra;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
let srv, base, served = { info: null, code: '' }, asked = [];

before(async () => {
  srv = http.createServer((req, res) => {
    asked.push(req.url);
    if (req.url === '/ai-pc/version.json') return res.end(JSON.stringify(served.info));
    if (req.url === '/ai-pc/ledger-desk-ai.js') return res.end(served.code);
    res.statusCode = 404; res.end();
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
});
after(() => srv.close());
const publish = (version, code, over = {}) => { served = { code, info: { version, file: 'ledger-desk-ai.js', size: Buffer.byteLength(code), sha256: sha(code), ...over } }; asked = []; };

// A folder like the one on the AI PC. run(expr) loads that copy and prints the result of expr.
function pc(t, config = {}, on = { autoUpdate: true }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ldup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'ledger-desk-ai.js');
  fs.writeFileSync(file, SOURCE);
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ updateUrl: base + '/ai-pc/version.json', trainDir: path.join(dir, 'train'), ...on, ...config }));
  const run = expr => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', `const A = require(${JSON.stringify(file)}); Promise.resolve(${expr}).then(r => { process.stdout.write('\\nRESULT ' + JSON.stringify(r ?? null)); process.exit(0); })`], { env: { ...process.env, LDAI_HOME: dir } });
    let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
    child.on('close', () => { const m = /RESULT (.*)$/.exec(out); if (m) resolve(JSON.parse(m[1])); else reject(new Error(out)); });
  });
  const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
  return { dir, file, run, read, has: name => fs.existsSync(path.join(dir, name)), state: () => JSON.parse(read('update-state.json')) };
}
const check = '(A.updateStartup(), A.checkForUpdate())';

test('a newer version is downloaded, checked, swapped in, and the old one is kept', async t => {
  const p = pc(t), next = asVersion(NOW + 1);
  publish(NOW + 1, next);
  assert.equal(await p.run(check), 'updated');
  assert.equal(p.read('ledger-desk-ai.js'), next);
  assert.equal(p.read('ledger-desk-ai.previous.js'), SOURCE);
  assert.equal(p.has('ledger-desk-ai.new.js'), false);
  assert.equal(p.state().version, NOW + 1);
  assert.equal(await p.run('A.PROGRAM_VERSION'), NOW + 1);
});

test('off unless config.json says true: no update check and no download, asked directly or started the real way', async t => {
  publish(NOW + 1, asVersion(NOW + 1));
  for (const setting of [{}, { autoUpdate: false }, { autoUpdate: 'true' }, { autoUpdate: 1 }]) {
    const p = pc(t, {}, setting);
    assert.equal(await p.run(check), 'off', JSON.stringify(setting));
    const child = spawn(process.execPath, [p.file], { env: { ...process.env, LDAI_HOME: p.dir, LDAI_UPDATE_DELAY_MS: '50' } });
    t.after(() => child.kill());
    let exited = false; child.on('exit', () => { exited = true; });
    await new Promise(r => setTimeout(r, 1500));
    assert.equal(exited, false, 'it keeps running');
    child.kill();
    assert.equal(p.read('ledger-desk-ai.js'), SOURCE);
    assert.equal(p.has('ledger-desk-ai.new.js') || p.has('ledger-desk-ai.previous.js'), false);
    assert.doesNotMatch(p.read('ledger-desk-ai.log'), /Update/);
  }
  assert.deepEqual(asked, [], 'the website was never asked');
});

test('nothing changes for the same or an older version', async t => {
  const p = pc(t);
  publish(NOW, SOURCE); assert.equal(await p.run(check), 'current');
  publish(NOW - 1, asVersion(NOW - 1)); assert.equal(await p.run(check), 'current');
});

test('a wrong checksum, a broken program, another website or plain http are all refused', async t => {
  const p = pc(t), good = asVersion(NOW + 1);
  for (const [code, over] of [
    [good, { sha256: sha('something else') }],
    [good, { size: 5 }],
    [good, { file: 'http://example.com/ledger-desk-ai.js' }],
    [good, { version: NOW + 2 }],                                  // the file says it is another version
    [asVersion(NOW + 1, '\nfunction (\n'), {}],                    // does not parse
    [asVersion(NOW + 1).replace("'use strict';", "'use strict'; throw new Error('boom');"), {}],   // parses but does not start
  ]) {
    publish(NOW + 1, code, over);
    assert.equal(await p.run(check), 'failed');
    assert.equal(p.read('ledger-desk-ai.js'), SOURCE);
    assert.equal(p.has('ledger-desk-ai.new.js'), false);
  }
  const plain = pc(t, { updateUrl: 'http://example.com/ai-pc/version.json' });
  assert.equal(await plain.run(check), 'failed');
});

test('never while a job is running', async t => {
  const p = pc(t);
  publish(NOW + 1, asVersion(NOW + 1));
  fs.mkdirSync(path.join(p.dir, 'train', 'data'), { recursive: true });
  fs.writeFileSync(path.join(p.dir, 'train', 'data', 'training.lock'), JSON.stringify({ at: Date.now() }));
  assert.equal(await p.run(check), 'busy');
  fs.rmSync(path.join(p.dir, 'train'), { recursive: true });
  // a website job that is still being answered (Ollama here never answers)
  const slow = http.createServer(() => {}); await new Promise(r => slow.listen(0, '127.0.0.1', r)); t.after(() => { slow.closeAllConnections(); slow.close(); });
  fs.writeFileSync(path.join(p.dir, 'config.json'), JSON.stringify({ autoUpdate: true, updateUrl: base + '/ai-pc/version.json', ollama: 'http://127.0.0.1:' + slow.address().port }));
  assert.equal(await p.run(`(A.updateStartup(), A.onMessage(JSON.stringify({ t: 'job', id: '1', path: '/api/ai/ask', body: { question: 'q', context: 'c' } })), A.checkForUpdate())`), 'busy');
  assert.equal(p.read('ledger-desk-ai.js'), SOURCE);
});

test('a program changed on the PC itself is not overwritten', async t => {
  const p = pc(t);
  await p.run('A.updateStartup()');
  fs.appendFileSync(p.file, '\n// a change made on this PC\n');
  publish(NOW + 1, asVersion(NOW + 1));
  assert.equal(await p.run(check), 'skipped');
  assert.ok(p.read('ledger-desk-ai.js').includes('a change made on this PC'));
});

test('rolling back by hand sticks; a newer version after that is taken', async t => {
  const p = pc(t);
  publish(NOW + 1, asVersion(NOW + 1)); await p.run(check);
  fs.copyFileSync(path.join(p.dir, 'ledger-desk-ai.previous.js'), p.file);
  assert.equal(await p.run(check), 'skipped');
  publish(NOW + 2, asVersion(NOW + 2)); assert.equal(await p.run(check), 'updated');
});

test('a new version that keeps stopping is put back by itself and not fetched again', async t => {
  const p = pc(t), next = asVersion(NOW + 1);
  publish(NOW + 1, next); await p.run(check);
  for (let i = 0; i < 3; i++) assert.equal(await p.run('A.updateStartup()'), 'ok');
  await p.run('A.updateStartup()');
  assert.equal(p.read('ledger-desk-ai.js'), SOURCE);
  assert.equal(await p.run(check), 'skipped');
  const fine = pc(t); await fine.run(check);
  await fine.run('(A.updateStartup(), A.updateHealthy())');
  for (let i = 0; i < 6; i++) await fine.run('A.updateStartup()');
  assert.equal(fine.read('ledger-desk-ai.js'), next, 'one that ran well stays');
});

test('turned on and started the real way, it updates by itself and stops so run-ai.vbs starts the new one', async t => {
  const p = pc(t);
  publish(NOW + 1, asVersion(NOW + 1));
  const child = spawn(process.execPath, [p.file], { env: { ...process.env, LDAI_HOME: p.dir, LDAI_UPDATE_DELAY_MS: '200' } });
  t.after(() => child.kill());
  const code = await new Promise((resolve, reject) => { const to = setTimeout(() => reject(new Error('it did not stop')), 30e3); child.on('exit', c => { clearTimeout(to); resolve(c); }); });
  assert.equal(code, 0);
  assert.equal(p.read('ledger-desk-ai.js'), asVersion(NOW + 1));
  assert.match(p.read('ledger-desk-ai.log'), /Updated from version/);
});

test('the website build publishes the program with a matching version file', () => {
  execFileSync('bash', [path.join(ROOT, 'cloud/build-public.sh')], { stdio: 'pipe' });
  const dir = path.join(ROOT, 'cloud/public/ai-pc'), file = fs.readFileSync(path.join(dir, 'ledger-desk-ai.js'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8')), { version: NOW, file: 'ledger-desk-ai.js', size: file.length, sha256: sha(file) });
});
