import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Builder } = require('../lib/builder.js');
const { runCommand } = require('../lib/runner.js');
const { safeProjectPath, safeProjectName, safeLocalUrl } = require('../lib/safety.js');

const tick = (ms = 10) => new Promise(r => setTimeout(r, ms));
function setup(actions, o = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tai-proj-')); const proj = path.join(root, 'My site');
  const events = [], bodies = [], ran = [], previews = []; let i = 0;
  const net = { step: async b => { bodies.push(JSON.parse(JSON.stringify(b))); return 'id' + (i++); }, read: async id => ({ done: true, action: actions[Number(id.slice(2))] }) };
  const run = o.run || ((cmd, cwd) => { ran.push([cmd, cwd]); return { done: Promise.resolve({ exit: 0, out: 'ok ' + cmd, background: false }), kill() {} }; });
  const b = new Builder({ task: 'make a site', taskId: 'T', root: proj, net, emit: e => events.push(e), sleep: async () => {}, run, detect: async () => ({ node: '22.0.0', npm: '10', python: null, git: null }), preview: p => previews.push(p), maxSteps: o.maxSteps });
  return { b, proj, events, bodies, ran, previews, root };
}

const NODE = '"' + process.execPath + '"';   // works on Windows and Linux (no sleep / head / ; there)

test('safeProjectPath refuses .., absolute, drive letters, links out, and program files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tai-sp-')); const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tai-out-'));
  assert.equal(safeProjectPath(dir, 'src/a.js').rel, 'src/a.js');
  assert.equal(safeProjectPath(dir, 'src\\b.js').rel, 'src/b.js');
  for (const bad of ['../x', 'a/../../x', '/etc/passwd', 'C:\\Windows\\x.txt', 'C:/x', '\\\\server\\share\\x', 'a:b', '', 'a/b.txt.', 'a<b']) assert.throws(() => safeProjectPath(dir, bad), Error, bad);
  for (const ext of ['a.exe', 'a.BAT', 'a.cmd', 'a.ps1', 'a.vbs', 'a.scr', 'a.dll']) assert.throws(() => safeProjectPath(dir, ext, { write: true }), /program files/);
  safeProjectPath(dir, 'a.exe');   // reading the name alone is not blocked, writing is
  fs.symlinkSync(out, path.join(dir, 'link'), 'dir');
  assert.throws(() => safeProjectPath(dir, 'link/evil.txt', { write: true }), /outside/);
  assert.equal(safeLocalUrl('http://localhost:3000/x'), 'http://localhost:3000/x'); assert.equal(safeLocalUrl('https://evil.com'), null); assert.equal(safeLocalUrl('file:///etc/passwd'), null);
  assert.equal(safeProjectName('Build me: a "pizza" site?'), 'Build me a pizza site'); assert.equal(safeProjectName('???'), 'My project');
});

test('write and edit land inside the project folder', async () => {
  const t = setup([{ do: 'write', path: 'index.html', content: '<h1>Hi</h1>', say: 'Make the page' }, { do: 'write', path: 'css/site.css', content: 'body{}' },
    { do: 'edit', path: 'index.html', find: 'Hi', replace: 'Hello', say: 'Change' }, { do: 'done', answer: 'Built it' }]);
  await t.b.run();
  assert.equal(fs.readFileSync(path.join(t.proj, 'index.html'), 'utf8'), '<h1>Hello</h1>');
  assert.ok(fs.existsSync(path.join(t.proj, 'css', 'site.css')));
  assert.deepEqual(t.events.map(e => e.type), ['step', 'step', 'step', 'done']);
  assert.deepEqual(t.events[1].files, ['css/site.css', 'index.html']);
  assert.equal(t.events.at(-1).answer, 'Built it');
  assert.equal(t.bodies[0].tools.node, '22.0.0'); assert.equal(t.bodies[0].project.name, 'My site');
  assert.ok(t.bodies[3].project.open['index.html'].includes('Hello'));   // key files are shown
  assert.equal(t.bodies[3].history.length, 3);
});
test('edit: missing or repeated text is told to the model', async () => {
  const t = setup([{ do: 'write', path: 'a.txt', content: 'x x' }, { do: 'edit', path: 'a.txt', find: 'x', replace: 'y' }, { do: 'edit', path: 'a.txt', find: 'zzz', replace: 'y' }, { do: 'done' }]);
  await t.b.run();
  assert.match(t.bodies[2].history[1].result, /more than once/); assert.match(t.bodies[3].history[2].result, /not found/);
  assert.equal(fs.readFileSync(path.join(t.proj, 'a.txt'), 'utf8'), 'x x');
});
test('.., absolute and .exe paths are refused and nothing is written', async () => {
  const t = setup([{ do: 'write', path: '../evil.txt', content: 'x' }, { do: 'write', path: '/tmp/evil2.txt', content: 'x' }, { do: 'write', path: 'tool.exe', content: 'x' }, { do: 'write', path: 'C:\\evil3.txt', content: 'x' }, { do: 'read', path: '../../etc/passwd' }, { do: 'done' }]);
  await t.b.run();
  assert.ok(!fs.existsSync(path.join(t.root, 'evil.txt'))); assert.ok(!fs.existsSync('/tmp/evil2.txt')); assert.ok(!fs.existsSync(path.join(t.proj, 'tool.exe')));
  const h = t.bodies.at(-1).history; assert.equal(h.length, 5); assert.ok(h.every(x => /did not work/.test(x.result))); assert.match(h[2].result, /program files/);
  assert.deepEqual(t.events.map(e => e.type), ['done']);
});
test('read shows the file in project.open next step, but not big, binary or hidden folders', async () => {
  const t = setup([{ do: 'read', path: 'notes/deep.txt' }, { do: 'read', path: 'pic.bin' }, { do: 'done' }]);
  fs.mkdirSync(path.join(t.proj, 'notes'), { recursive: true }); fs.mkdirSync(path.join(t.proj, 'node_modules/x'), { recursive: true });
  fs.writeFileSync(path.join(t.proj, 'notes/deep.txt'), 'secret plans'); fs.writeFileSync(path.join(t.proj, 'node_modules/x/i.js'), 'x'); fs.writeFileSync(path.join(t.proj, 'big.txt'), 'a'.repeat(250 * 1024)); fs.writeFileSync(path.join(t.proj, 'pic.bin'), 'x');
  await t.b.run();
  const names = t.bodies[0].project.files.map(f => f.path); assert.deepEqual(names, ['notes/deep.txt']);
  assert.equal(t.bodies[1].project.open['notes/deep.txt'], 'secret plans'); assert.ok(!('notes/deep.txt' in t.bodies[2].project.open));
  assert.match(t.bodies[2].history[1].result, /did not work/);
});
test('run asks first; No skips it and tells the model', async () => {
  const t = setup([{ do: 'run', cmd: 'npm install', say: 'Install' }, { do: 'done' }]);
  const p = t.b.run(); await tick();
  const c = t.events.find(e => e.type === 'confirm'); assert.equal(c.kind, 'run'); assert.equal(c.cmd, 'npm install'); assert.equal(t.ran.length, 0);
  t.b.reply({ yes: false }); await p;
  assert.equal(t.ran.length, 0); assert.equal(t.bodies[1].history[0].result, 'The person said no'); assert.equal(t.bodies[1].lastRun, null);
});
test('run Yes runs it in the project folder; output goes back as lastRun; "don\'t ask again" is remembered', async () => {
  const t = setup([{ do: 'run', cmd: 'npm test' }, { do: 'run', cmd: 'npm test' }, { do: 'done' }]);
  const p = t.b.run(); await tick(); t.b.reply({ yes: true, always: true }); await p;
  assert.equal(t.events.filter(e => e.type === 'confirm').length, 1);
  assert.deepEqual(t.ran.map(r => r[0]), ['npm test', 'npm test']); assert.equal(t.ran[0][1], t.proj);
  assert.deepEqual(t.bodies[1].lastRun, { cmd: 'npm test', exit: 0, out: 'ok npm test' });
});
test('delete asks; No keeps the file, Yes removes it', async () => {
  const t = setup([{ do: 'write', path: 'old.txt', content: 'x' }, { do: 'delete', path: 'old.txt' }, { do: 'delete', path: 'old.txt' }, { do: 'done' }]);
  const p = t.b.run(); await tick(); assert.equal(t.events.at(-1).kind, 'delete'); assert.equal(t.events.at(-1).label, 'old.txt');
  t.b.reply({ yes: false }); await tick(); assert.ok(fs.existsSync(path.join(t.proj, 'old.txt')));
  t.b.reply({ yes: true }); await p; assert.ok(!fs.existsSync(path.join(t.proj, 'old.txt')));
});
test('delete cannot reach outside the project', async () => {
  const t = setup([{ do: 'delete', path: '..' }, { do: 'delete', path: '.' }, { do: 'done' }]); await t.b.run();
  assert.ok(fs.existsSync(t.proj)); assert.ok(!t.events.some(e => e.type === 'confirm'));
});
test('Stop kills a long command', async () => {
  const t = setup([{ do: 'run', cmd: NODE + ' -e "setTimeout(()=>{},30000)"' }], { run: (cmd, cwd) => runCommand(cmd, cwd, { timeoutMs: 60000, backgroundMs: 60000 }) });
  const p = t.b.run(); await tick(); t.b.reply({ yes: true }); await tick(150);
  const t0 = Date.now(); t.b.stop(); await p;
  assert.ok(Date.now() - t0 < 3000); assert.equal(t.events.at(-1).type, 'stopped');
});
test('a command that keeps running becomes a background server, stopped when the task ends', async () => {
  let handle;
  const t = setup([{ do: 'run', cmd: NODE + ' -e "console.log(\'up\');setTimeout(()=>{},30000)"' }, { do: 'done', answer: 'ok' }], { run: (cmd, cwd) => (handle = runCommand(cmd, cwd, { timeoutMs: 60000, backgroundMs: 300 })) });
  const p = t.b.run(); await tick(); t.b.reply({ yes: true }); await p;
  assert.match(t.bodies[1].lastRun.out, /up/); assert.match(t.bodies[1].lastRun.out, /background/); assert.equal(t.bodies[1].lastRun.exit, null);
  await tick(300); assert.equal(handle.running, false);   // killed at the end
});
test('a normal command reports exit code and output', async () => {
  const r = await runCommand(NODE + ' -e "console.log(\'hi\');console.error(\'bad\');process.exit(3)"', os.tmpdir(), { backgroundMs: 5000 }).done;
  assert.equal(r.exit, 3); assert.match(r.out, /hi/); assert.match(r.out, /bad/);
  const big = await runCommand(NODE + ' -e "process.stdout.write(\'a\'.repeat(30000))"', os.tmpdir(), { backgroundMs: 5000 }).done; assert.ok(big.out.length <= 8010);
});
test('preview: a project .html file works; outside files and web sites do not; localhost does', async () => {
  const t = setup([{ do: 'write', path: 'index.html', content: '<p>x</p>' }, { do: 'preview', path: 'index.html' }, { do: 'preview', path: '../x.html' }, { do: 'preview', path: 'a.txt' }, { do: 'preview', url: 'https://evil.com' }, { do: 'preview', url: 'http://localhost:5173/' }, { do: 'done' }]);
  await t.b.run();
  assert.deepEqual(t.previews, [{ file: path.join(t.proj, 'index.html') }, { url: 'http://localhost:5173/' }]);
  const h = t.bodies.at(-1).history; assert.ok(h.slice(2, 5).every(x => /did not work/.test(x.result)));
});
test('ask_user passes the answer back; Done ends', async () => {
  const t = setup([{ do: 'ask_user', answer: 'Which colour?' }, { do: 'ask_user', answer: 'More?' }]);
  const p = t.b.run(); await tick(); assert.equal(t.events[0].type, 'ask'); t.b.reply({ text: 'blue' }); await tick(); t.b.reply({ done: true }); await p;
  assert.equal(t.bodies[1].history[0].result, 'blue'); assert.equal(t.events.at(-1).type, 'done');
});
test('stops after the step limit; history is capped at 30; server errors are shown', async () => {
  const t = setup(Array(80).fill({ do: 'wait' }).map((x, i) => ({ do: 'write', path: 'f' + (i % 3) + '.txt', content: String(i) })), { maxSteps: 60 });
  await t.b.run(); assert.equal(t.bodies.length, 60); assert.equal(t.bodies[59].history.length, 30); assert.equal(t.events.at(-1).type, 'error');
  const u = setup([]); u.b.net.step = async () => { const e = new Error('Not turned on for you'); e.fatal = true; throw e; };
  await u.b.run(); assert.deepEqual(u.events.at(-1), { taskId: 'T', type: 'error', say: 'Not turned on for you' });
});
test('open files stay under 300000 letters and unknown actions are ignored', async () => {
  const t = setup([{ do: 'dance' }, { do: 'done' }]);
  fs.mkdirSync(t.proj, { recursive: true }); for (const n of ['index.html', 'package.json', 'README.md', 'main.js']) fs.writeFileSync(path.join(t.proj, n), 'x'.repeat(150000 > 190000 ? 1 : 100000));
  await t.b.run();
  const open = t.bodies[0].project.open; assert.ok(Object.values(open).join('').length <= 300000); assert.equal(Object.keys(open).length, 3);
  assert.equal(t.bodies[1].history[0].result, 'Unknown action');
});

// ---------- Dec 19 2026: the AI looks at the page it built ----------
const { captureSite } = require('../lib/sitecheck.js');
const SHOT = [{ view: 'desktop', at: 'top', shot: 'AAAA' }, { view: 'phone', at: 'top', shot: 'BBBB' }];
function setupCheck(actions, o = {}) {
  const t = setup(actions, o); let captures = 0;
  const b = new Builder({ task: 'make a site', taskId: 'T', root: t.proj, net: { step: async x => { t.bodies.push(JSON.parse(JSON.stringify(x))); return 'id' + (t.bodies.length - 1); }, read: async id => ({ done: true, action: actions[Number(id.slice(2))] }) },
    emit: e => t.events.push(e), sleep: async () => {}, detect: async () => ({}), preview: p => t.previews.push(p),
    capture: o.capture || (async () => { captures++; return SHOT; }) });
  return Object.assign(t, { b, count: () => captures });
}
test('preview of a website sends pictures with the next step, once per look', async () => {
  const t = setupCheck([{ do: 'write', path: 'index.html', content: '<h1>x</h1>' }, { do: 'preview', path: 'index.html' }, { do: 'edit', path: 'index.html', find: 'x', replace: 'y' }, { do: 'done', answer: 'ok' }]);
  await t.b.run();
  assert.equal(t.bodies[0].shots, undefined); assert.equal(t.bodies[1].shots, undefined);
  assert.deepEqual(t.bodies[2].shots, SHOT); assert.deepEqual(t.bodies[2].check, { round: 1 });
  assert.equal(t.bodies[3].shots, undefined);   // pictures are sent once
  assert.match(t.bodies[2].history.at(-1).result, /checked/);
  assert.ok(t.events.some(e => /how the page looks/.test(e.say || '')));
  assert.equal(t.count(), 2);   // the edit after the first look made "done" look again (round 2), then done is let through
  assert.deepEqual(t.bodies[3].check, undefined);
});
test('done on a website that was never looked at: it is shown and checked first, then done goes through', async () => {
  const t = setupCheck([{ do: 'write', path: 'index.html', content: '<h1>x</h1>' }, { do: 'done', answer: 'Built' }, { do: 'done', answer: 'Built' }]);
  await t.b.run();
  assert.equal(t.events.at(-1).type, 'done'); assert.equal(t.count(), 1);
  assert.deepEqual(t.previews, [{ file: path.join(t.proj, 'index.html') }]);
  assert.deepEqual(t.bodies[2].shots, SHOT); assert.match(t.bodies[2].history.at(-1).result, /Held back/);
  assert.equal(t.bodies.length, 3);
});
test('at most 2 check rounds, then done goes through', async () => {
  const t = setupCheck([{ do: 'write', path: 'index.html', content: 'a' }, { do: 'preview', path: 'index.html' }, { do: 'edit', path: 'index.html', find: 'a', replace: 'b' }, { do: 'preview', path: 'index.html' },
    { do: 'edit', path: 'index.html', find: 'b', replace: 'c' }, { do: 'preview', path: 'index.html' }, { do: 'done', answer: 'ok' }]);
  await t.b.run();
  assert.equal(t.count(), 2); assert.equal(t.events.at(-1).type, 'done');
  assert.deepEqual(t.bodies[4].check, { round: 2 }); assert.equal(t.bodies[6].shots, undefined);
  assert.match(t.bodies[6].history.at(-1).result, /already checked twice/);
});
test('when pictures cannot be taken, building goes on as before', async () => {
  for (const cap of [async () => { throw new Error('no'); }, async () => [], undefined]) {
    const t = setupCheck([{ do: 'write', path: 'index.html', content: 'a' }, { do: 'preview', path: 'index.html' }, { do: 'done', answer: 'ok' }], cap ? { capture: cap } : {});
    if (!cap) t.b.capture = null;
    await t.b.run();
    assert.equal(t.events.at(-1).type, 'done'); assert.ok(t.bodies.every(b => b.shots === undefined)); assert.equal(t.bodies.length, 3);
  }
});
test('nothing written and no page: done is not held back', async () => {
  const t = setupCheck([{ do: 'done', answer: 'Nothing to do' }]); await t.b.run();
  assert.equal(t.count(), 0); assert.equal(t.events.at(-1).type, 'done');
});

function fakePane({ phoneWorks = true, pageH = 3000 } = {}) {
  const log = []; let w = 700, scroll = 0;
  const img = (iw) => ({ getSize: () => ({ width: iw, height: 600 }), resize: ({ width }) => img(width), toJPEG: q => Buffer.from('jpg' + iw + 'q' + q + 's' + scroll) });
  return { log, isLoading: () => false,
    enableDeviceEmulation: o => { log.push('emu ' + o.viewSize.width); w = o.viewSize.width <= 400 && !phoneWorks ? 1200 : o.viewSize.width; },
    disableDeviceEmulation: () => { log.push('off'); w = 700; },
    executeJavaScript: async code => { if (/scrollTo/.test(code)) { scroll = /scrollTo\(0,0\)/.test(code) ? 0 : 1; return null; } return { w, h: 800, sh: pageH }; },
    capturePage: async () => img(w * 2) };
}
test('captureSite: desktop and phone, top and lower; emulation is switched off again', async () => {
  const wc = fakePane(); const r = await captureSite(wc, { sleep: async () => {} });
  assert.deepEqual(r.map(x => x.view + ':' + x.at), ['desktop:top', 'desktop:lower', 'phone:top', 'phone:lower']);
  assert.deepEqual(wc.log, ['emu 1280', 'off', 'emu 390', 'off']);
  assert.ok(r.every(x => /^[A-Za-z0-9+/]+=*$/.test(x.shot) && x.shot.length < 250000));
  assert.match(Buffer.from(r[0].shot, 'base64').toString(), /^jpg900/); assert.match(Buffer.from(r[2].shot, 'base64').toString(), /^jpg390/);
});
test('captureSite: a short page gives one picture per view; a phone that cannot be made narrow is left out; failures never throw', async () => {
  const r = await captureSite(fakePane({ pageH: 700, phoneWorks: false }), { sleep: async () => {} });
  assert.deepEqual(r.map(x => x.view + ':' + x.at), ['desktop:top']);
  const bad = { isLoading: () => false, executeJavaScript: async () => { throw new Error('x'); }, capturePage: async () => { throw new Error('y'); } };
  assert.deepEqual(await captureSite(bad, { sleep: async () => {} }), []);
  const big = fakePane(); const huge = { getSize: () => ({ width: 100, height: 100 }), resize: () => huge, toJPEG: () => Buffer.alloc(400000) }; big.capturePage = async () => huge;
  assert.deepEqual(await captureSite(big, { sleep: async () => {} }), []);   // too big even at low quality: dropped
  const noEmu = fakePane(); delete noEmu.enableDeviceEmulation; delete noEmu.disableDeviceEmulation;
  assert.ok((await captureSite(noEmu, { sleep: async () => {} })).length >= 1);
});
