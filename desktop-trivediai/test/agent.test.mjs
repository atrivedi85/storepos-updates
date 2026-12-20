import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { Agent } = createRequire(import.meta.url)('../lib/agent.js');

function setup(actions, metaByRef = {}) {
  const log = [], events = [], bodies = []; let i = 0;
  const pane = {
    getState: async () => ({ url: 'https://x.test', title: 't', text: 'hi', elements: ['[1] button "Go"'], meta: metaByRef }),
    describe: async ref => metaByRef[ref] || null, screenshot: async () => 'AAAA', settle: async () => {},
  };
  for (const k of ['click', 'type', 'hover', 'key', 'scroll', 'navigate', 'back', 'wait']) pane[k] = async (...a) => { log.push([k, ...a]); return 'ok'; };
  const net = { step: async b => { bodies.push(b); return 'id' + (i++); }, read: async id => ({ done: true, action: actions[Number(id.slice(2))] }) };
  const agent = new Agent({ task: 'do it', taskId: 'T', pane, net, emit: e => events.push(e), sleep: async () => {} });
  return { agent, log, events, bodies };
}
const tick = () => new Promise(r => setTimeout(r, 5));

test('runs steps then finishes', async () => {
  const { agent, log, events } = setup([{ do: 'scroll', direction: 'down', say: 'Scrolling' }, { do: 'done', answer: 'All good' }]);
  await agent.run();
  assert.deepEqual(log, [['scroll', 'down']]);
  assert.deepEqual(events.map(e => e.type), ['step', 'done']);
  assert.equal(events[1].answer, 'All good');
});
test('never types into a password field; waits for the person', async () => {
  const { agent, log, events } = setup([{ do: 'type', ref: 1, text: 'hunter2', say: 'Typing' }, { do: 'done', answer: 'k' }], { 1: { tag: 'input', type: 'password', label: 'Password' } });
  const p = agent.run(); await tick();
  assert.ok(events.some(e => e.type === 'ask' && e.sensitive));
  assert.ok(!log.some(l => l[0] === 'type'));
  agent.reply({ text: '' }); await p;
  assert.ok(!log.some(l => l[0] === 'type'));
});
test('risky click asks first; No is told to the model', async () => {
  const { agent, log, events, bodies } = setup([{ do: 'click', ref: 1, say: 'Save it' }, { do: 'done', answer: 'k' }], { 1: { tag: 'button', label: 'Save' } });
  const p = agent.run(); await tick();
  assert.equal(events.find(e => e.type === 'confirm').label, 'Save');
  assert.equal(log.length, 0);
  agent.reply({ yes: false }); await p;
  assert.equal(log.length, 0);
  assert.equal(bodies[1].history[0].result, 'The person said no');
});
test('Yes lets the click happen; model-flagged risky also asks', async () => {
  const { agent, log, events } = setup([{ do: 'click', ref: 1, risky: true }, { do: 'done', answer: 'k' }], { 1: { tag: 'a', label: 'Settings' } });
  const p = agent.run(); await tick();
  assert.ok(events.some(e => e.type === 'confirm')); agent.reply({ yes: true }); await p;
  assert.deepEqual(log, [['click', 1]]);
});
test('ask_user passes the reply back', async () => {
  const { agent, bodies, events } = setup([{ do: 'ask_user', answer: 'Which room?' }, { do: 'done', answer: 'k' }]);
  const p = agent.run(); await tick(); assert.equal(events[0].type, 'ask'); agent.reply({ text: 'Room 5' }); await p;
  assert.equal(bodies[1].history[0].result, 'Room 5');
});
test('non-web addresses are refused', async () => {
  const { agent, log, bodies } = setup([{ do: 'navigate', url: 'file:///C:/secret' }, { do: 'done', answer: 'k' }]);
  await agent.run(); assert.equal(log.length, 0); assert.match(bodies[1].history[0].result, /http/);
});
test('stop ends the task', async () => {
  const { agent, events } = setup([{ do: 'ask_user', answer: 'q' }]);
  const p = agent.run(); await tick(); agent.stop(); await p;
  assert.equal(events.at(-1).type, 'stopped');
});
test('server error stops with the message', async () => {
  const { agent, events } = setup([]);
  agent.net.step = async () => { const e = new Error('Not turned on for you'); e.fatal = true; throw e; };
  await agent.run(); assert.deepEqual(events.at(-1), { taskId: 'T', type: 'error', say: 'Not turned on for you' });
});
test('stops after 40 steps; history is capped at 30', async () => {
  const { agent, events, bodies } = setup(Array(60).fill({ do: 'wait' }));
  await agent.run(); assert.equal(events.at(-1).type, 'error'); assert.equal(bodies.length, 40); assert.equal(bodies[39].history.length, 30);
});
test('Enter after typing in a form asks first; Enter in a search box does not', async () => {
  let s = setup([{ do: 'type', ref: 1, text: 'Pool lights' }, { do: 'key', key: 'Enter' }, { do: 'done', answer: 'k' }], { 1: { tag: 'input', type: 'text', label: 'Automation name' } });
  let p = s.agent.run(); await tick();
  assert.ok(s.events.some(e => e.type === 'confirm')); assert.ok(!s.log.some(l => l[0] === 'key'));
  s.agent.reply({ yes: true }); await p; assert.ok(s.log.some(l => l[0] === 'key'));
  s = setup([{ do: 'type', ref: 1, text: 'lights' }, { do: 'key', key: 'Enter' }, { do: 'done', answer: 'k' }], { 1: { tag: 'input', type: 'search', label: 'Search' } });
  await s.agent.run(); assert.ok(!s.events.some(e => e.type === 'confirm')); assert.ok(s.log.some(l => l[0] === 'key'));
});

test('hover (icons, 0.6.2): looks at the item, reads the tooltip back to the model, needs no Yes and passes the tooltip along', async () => {
  const { agent, log, events, bodies } = setup([{ do: 'hover', ref: 1, say: 'Looking at the icon' }, { do: 'done', answer: 'k' }], { 1: { tag: 'button', label: '' } });
  agent.pane.hover = async ref => { log.push(['hover', ref]); return 'Hovered. Tooltip: "Alarm Manager"'; };
  agent.pane.getState = async () => ({ url: 'https://x.test', title: 't', text: 'hi', elements: ['[1] button'], meta: { 1: { tag: 'button', label: '' } }, tooltip: 'Alarm Manager' });
  await agent.run();
  assert.deepEqual(log, [['hover', 1]]);
  assert.ok(!events.some(e => e.type === 'confirm'));
  assert.equal(events.find(e => e.type === 'step').say, 'Looking at the icon');
  assert.equal(bodies[0].page.tooltip, 'Alarm Manager');
  assert.equal(bodies[1].history[0].do, 'hover');
  assert.equal(bodies[1].history[0].result, 'Hovered. Tooltip: "Alarm Manager"');
});
test('hover on an item that is gone is told to the model and does nothing', async () => {
  const { agent, log, bodies } = setup([{ do: 'hover', ref: 9 }, { do: 'done', answer: 'k' }]);
  await agent.run();
  assert.equal(log.length, 0); assert.match(bodies[1].history[0].result, /not on the page/);
});
test('hover that fails is reported, not thrown', async () => {
  const { agent, bodies } = setup([{ do: 'hover', ref: 1 }, { do: 'done', answer: 'k' }], { 1: { tag: 'button', label: 'x' } });
  agent.pane.hover = async () => { throw new Error('boom'); };
  await agent.run(); assert.match(bodies[1].history[0].result, /did not work: boom/);
});
