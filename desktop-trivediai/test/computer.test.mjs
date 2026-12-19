import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { Computer } = createRequire(import.meta.url)('../lib/computer.js');

// fakes: a screen of 1920x1080 real pixels, an input that logs what it was told to do, a ui that logs hide/show
function setup(actions, opts = {}) {
  const log = [], events = [], bodies = [], ui = []; let i = 0;
  const size = opts.size || { width: 1920, height: 1080 };
  let cursor = { x: 100, y: 100 }, calls = 0;
  const input = {
    click: async (x, y, b, n) => { log.push(['click', x, y, b, n]); cursor = { x, y }; calls = 0; },
    wheel: async (x, y, d) => { log.push(['wheel', x, y, d]); },
    type: async t => { log.push(['type', t]); },
    keys: async k => { log.push(['keys', k]); },
    cursor: async () => { calls++; return opts.moveBy && log.length >= 1 && calls > 1 ? { x: cursor.x + opts.moveBy, y: cursor.y } : cursor; },   // the first look after a click is ours; later ones show the person's move
    focused: async () => 'Untitled - Notepad', windows: async () => ['Untitled - Notepad', 'TrivediAI'],
  };
  const uiFake = { begin: async () => ui.push('begin'), end: async () => ui.push('end'), hideApp: async () => ui.push('hide'), showApp: async () => ui.push('show') };
  const net = { step: async b => { bodies.push(b); return 'id' + (i++); }, read: async id => ({ done: true, action: actions[Number(id.slice(2))] }) };
  const c = new Computer({ task: 'do it', taskId: 'T', screen: { capture: async () => ({ shot: 'AAAA', ...size }) }, input, ui: uiFake, net, emit: e => events.push(e), sleep: async () => {}, maxSteps: opts.maxSteps });
  return { c, log, events, bodies, ui };
}
const tick = () => new Promise(r => setTimeout(r, 5));

test('a click maps 0-1000 to real pixels; the server gets the screen size, window list and a picture', async () => {
  const { c, log, bodies, events, ui } = setup([{ do: 'click', x: 500, y: 250, say: 'Clicking' }, { do: 'done', answer: 'ok' }]);
  await c.run();
  assert.deepEqual(log[0], ['click', 960, 270, 'left', 1]);   // 500/1000*1919 = 960 (rounded), 250/1000*1079 = 270
  assert.equal(bodies[0].mode, 'screen'); assert.equal(bodies[0].shot, 'AAAA');
  assert.deepEqual(bodies[0].screen, { width: 1920, height: 1080, apps: ['Untitled - Notepad'], focused: 'Untitled - Notepad' }, 'the TrivediAI window is not listed');
  assert.deepEqual(events.map(e => e.type), ['step', 'done']);
  assert.equal(ui[0], 'begin'); assert.equal(ui.at(-1), 'end'); assert.ok(ui.includes('show'));
  assert.equal(bodies[1].history[0].x, 500); assert.equal(bodies[1].history[0].result, 'Clicked.');
});
test('Windows scale 150%: 1280x720 points are 1920x1080 real pixels', async () => {
  // the screen module reports real pixels (points x scaleFactor); the corners map onto the real corners
  const { c, log } = setup([{ do: 'click', x: 0, y: 0 }, { do: 'right_click', x: 1000, y: 1000 }, { do: 'double_click', x: 1000, y: 0 }, { do: 'done', answer: 'k' }], { size: { width: Math.round(1280 * 1.5), height: Math.round(720 * 1.5) } });
  await c.run();
  assert.deepEqual(log[0], ['click', 0, 0, 'left', 1]); assert.deepEqual(log[1], ['click', 1919, 1079, 'right', 1]); assert.deepEqual(log[2], ['click', 1919, 0, 'left', 2]);
});
test('scroll sends wheel steps (down is negative)', async () => {
  const { c, log } = setup([{ do: 'scroll', x: 500, y: 500, direction: 'down', amount: 3 }, { do: 'scroll', x: 500, y: 500, direction: 'up', amount: 2 }, { do: 'done', answer: 'k' }]);
  await c.run(); assert.deepEqual(log[0], ['wheel', 960, 540, -360]); assert.deepEqual(log[1], ['wheel', 960, 540, 240]);
});
test('a risky action asks Yes/No first; the TrivediAI window comes back for the question and goes away again', async () => {
  const { c, log, events, ui } = setup([{ do: 'click', x: 100, y: 100, risky: true, say: 'Press Send' }, { do: 'done', answer: 'k' }]);
  const p = c.run(); await tick();
  assert.equal(events.find(e => e.type === 'confirm').say, 'Press Send'); assert.equal(log.length, 0);
  assert.ok(ui.includes('show')); c.reply({ yes: true }); await p;
  assert.equal(log.length, 1); assert.ok(ui.indexOf('hide') > ui.indexOf('show'));
});
test('No is told to the AI and nothing is clicked', async () => {
  const { c, log, bodies } = setup([{ do: 'click', x: 1, y: 1, risky: true }, { do: 'done', answer: 'k' }]);
  const p = c.run(); await tick(); c.reply({ yes: false }); await p;
  assert.equal(log.length, 0); assert.equal(bodies[1].history[0].result, 'The person said no');
});
test('Enter, Ctrl+S and Delete ask first; Tab and Ctrl+C do not', async () => {
  for (const k of ['enter', 'ctrl+s', 'delete', 'Alt + F4']) {
    const { c, log, events } = setup([{ do: 'key', keys: k }, { do: 'done', answer: 'k' }]);
    const p = c.run(); await tick(); assert.ok(events.some(e => e.type === 'confirm'), k); assert.equal(log.length, 0, k); c.reply({ yes: true }); await p; assert.deepEqual(log, [['keys', k]]);
  }
  for (const k of ['tab', 'ctrl+c', 'alt+tab']) {
    const { c, log, events } = setup([{ do: 'key', keys: k }, { do: 'done', answer: 'k' }]);
    await c.run(); assert.ok(!events.some(e => e.type === 'confirm'), k); assert.deepEqual(log, [['keys', k]]);
  }
});
test('open_app asks first, then uses the Start menu', async () => {
  const { c, log, events } = setup([{ do: 'open_app', name: 'Notepad', say: 'Open Notepad' }, { do: 'done', answer: 'k' }]);
  const p = c.run(); await tick();
  const q = events.find(e => e.type === 'confirm'); assert.equal(q.label, 'Notepad'); assert.equal(log.length, 0);
  c.reply({ yes: true }); await p;
  assert.deepEqual(log, [['keys', 'win'], ['type', 'Notepad'], ['keys', 'enter']]);
});
test('password: the AI asking the person is passed on and nothing is typed; typing into a password box is refused', async () => {
  let s = setup([{ do: 'ask_user', answer: 'Please type your password, then press Continue.' }, { do: 'done', answer: 'k' }]);
  let p = s.c.run(); await tick();
  assert.equal(s.events.find(e => e.type === 'ask').say, 'Please type your password, then press Continue.'); assert.ok(s.ui.includes('show'));
  s.c.reply({ text: '' }); await p; assert.equal(s.log.length, 0); assert.equal(s.bodies[1].history[0].result, 'The person pressed Continue');
  s = setup([{ do: 'type', text: 'hunter2', say: 'Typing the password' }, { do: 'done', answer: 'k' }]);
  p = s.c.run(); await tick();
  assert.ok(s.events.some(e => e.type === 'ask' && e.sensitive)); assert.ok(!s.log.some(l => l[0] === 'type'));
  s.c.reply({}); await p; assert.ok(!s.log.some(l => l[0] === 'type'));
});
test('plain typing works', async () => {
  const { c, log } = setup([{ do: 'type', text: 'Hello there' }, { do: 'done', answer: 'k' }]); await c.run(); assert.deepEqual(log, [['type', 'Hello there']]);
});
test('Stop ends the task and puts the window back', async () => {
  const { c, events, ui } = setup([{ do: 'ask_user', answer: 'q' }]);
  const p = c.run(); await tick(); c.stop(); await p;
  assert.equal(events.at(-1).type, 'stopped'); assert.equal(ui.at(-1), 'end'); assert.ok(ui.includes('show'));
});
test('moving the real mouse more than 150 px pauses and asks; Stop ends it, Continue looks again', async () => {
  let s = setup([{ do: 'click', x: 10, y: 10 }, { do: 'click', x: 20, y: 20 }, { do: 'click', x: 30, y: 30 }, { do: 'done', answer: 'k' }], { moveBy: 400 });
  let p = s.c.run(); await tick();
  assert.equal(s.log.length, 1);   // the first click happened (nothing moved before it); then the person moved the mouse
  const q = s.events.find(e => e.takeover); assert.match(q.say, /take over/);
  s.c.reply({ done: true }); await p; assert.equal(s.events.at(-1).type, 'done'); assert.match(s.events.at(-1).answer, /Stopped/);
  s = setup([{ do: 'click', x: 10, y: 10 }, { do: 'click', x: 20, y: 20 }, { do: 'done', answer: 'k' }], { moveBy: 400 });
  p = s.c.run(); await tick(); s.c.reply({ text: '' }); await p;
  assert.equal(s.bodies[2].history[1].result.startsWith('The person moved the mouse'), true);
});
test('stops after 60 steps; history is capped at 30', async () => {
  const { c, events, bodies } = setup(Array(80).fill({ do: 'wait' }));
  await c.run(); assert.equal(events.at(-1).type, 'error'); assert.equal(bodies.length, 60); assert.equal(bodies[59].history.length, 30);
});
test('a server error stops with its message', async () => {
  const { c, events } = setup([]); c.net.step = async () => { const e = new Error('The desktop helpers are not turned on for your login.'); e.fatal = true; throw e; };
  await c.run(); assert.deepEqual(events.at(-1), { taskId: 'T', type: 'error', say: 'The desktop helpers are not turned on for your login.' });
});
test('an input that fails is told to the AI, not fatal', async () => {
  const { c, bodies } = setup([{ do: 'key', keys: 'tab' }, { do: 'done', answer: 'k' }]); c.input.keys = async () => { throw new Error('Windows did not accept the input'); };
  await c.run(); assert.match(bodies[1].history[0].result, /That did not work: Windows did not accept/);
});
