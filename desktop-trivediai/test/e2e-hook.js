'use strict';
// TEST ONLY. Used only when the app is started with TAI_E2E=1 (by test/e2e-electron.cjs on GitHub's Windows machine).
// 1) answers https://trivedipos.com/... for the LEFT side from memory with a small fake chat page (no internet, no sign-in, no real account),
//    so the real preload and the real "only trivedipos.com may press the buttons" checks run unchanged;
// 2) lets the test reach the real left page, pane and page-check code (globalThis.__e2e).
const Response = globalThis.Response;
// the pretend website the browser helper works on: box 1, button "Go 2", a password box, and a "Save" button (which needs a Yes)
const FORM = p => '<!doctype html><meta charset=utf-8><title>Fake form ' + p + '</title><body style="font:20px sans-serif;background:#123456;color:#fff;margin:16px">'
  + '<h1 id=site>form ' + p + '</h1><label for=box1>Box 1</label> <input id=box1 name=box1 type=text style="font-size:20px"><br><br>'
  + '<button id=go2 style="font-size:22px;padding:8px 16px" onclick="document.getElementById(\'out\').textContent=\'clicked 2:\'+document.getElementById(\'box1\').value">Go 2</button> '
  + '<button id=save style="font-size:22px;padding:8px 16px" onclick="document.getElementById(\'out\').textContent=\'saved\'">Save</button><br><br>'
  + '<label for=pw>Password</label> <input id=pw name=pw type=password style="font-size:20px"><p id=out>nothing yet</p></body>';
const FAKE = '<!doctype html><meta charset=utf-8><title>Fake TrivediAI</title><body style="font:16px sans-serif"><h1 id=h>Fake TrivediAI chat</h1></body>';
// A scripted pretend "brain" for the browser helper (Dec 19 2026). The real app asks https://trivedipos.com/api/tai/agent/step and then .../read with the real sign-in;
// under TAI_E2E=1 those two calls are answered here from a list the test fills in, so a whole Browser task can run with no account and no internet.
// brain.queue: functions (body) => action. brain.calls: what the app sent for each step (page text, numbered items, picture size, history).
const brain = { queue: [], calls: [], answers: new Map(), seq: 0 };
exports.brain = brain;
const refOf = (body, re) => { const el = ((body.page || {}).elements || []).find(e => re.test(e)); const m = el && /^\[(\d+)\]/.exec(el); return m ? Number(m[1]) : null; };
exports.refOf = refOf;
function apiAnswer(u, req) {
  const json = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { 'content-type': 'application/json' } });
  if (u.pathname === '/api/tai/agent/step' && req.method === 'POST') {
    return req.text().then(t => {
      let body; try { body = JSON.parse(t); } catch (e) { return json({ error: 'bad json' }, 400); }
      brain.calls.push({ task: body.task, mode: body.mode, url: body.page && body.page.url, title: body.page && body.page.title, text: body.page && body.page.text, elements: body.page && body.page.elements, history: body.history, shotLen: String(body.shot || '').length, shotHead: String(body.shot || '').slice(0, 8) });
      const next = brain.queue.shift();
      const id = 'e2e' + (++brain.seq);
      brain.answers.set(id, next ? (typeof next === 'function' ? next(body) : next) : { do: 'done', answer: 'Nothing more to do (the test script ran out).' });
      return json({ id });
    });
  }
  if (u.pathname === '/api/tai/agent/read' && req.method === 'GET') {
    const a = brain.answers.get(u.searchParams.get('id'));
    return json(a ? { done: true, action: a } : { error: 'unknown step' }, a ? 200 : 404);
  }
  return null;
}
exports.install = function (ctx) {
  ctx.ses.protocol.handle('https', req => {
    let u; try { u = new URL(req.url); } catch (e) { return new Response('bad', { status: 400 }); }
    if (u.hostname === 'trivedipos.com' && u.pathname.startsWith('/api/tai/agent/')) { const r = apiAnswer(u, req); if (r) return r; }
    if (u.hostname === 'trivedipos.com') return new Response(FAKE, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    return new Response('not available in the test', { status: 404 });
  });
  // the browser pane (its own session) gets a tiny fake site too, so links and window.open can be tried without the internet
  ctx.paneSes.protocol.handle('https', req => {
    let u; try { u = new URL(req.url); } catch (e) { return new Response('bad', { status: 400 }); }
    if (u.hostname === 'e2e.example' && u.pathname.startsWith('/form')) return new Response(FORM(u.pathname), { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (u.hostname === 'e2e.example') return new Response('<!doctype html><meta charset=utf-8><title>Fake site ' + u.pathname + '</title><body style="background:#123456"><h1 id=site>site ' + u.pathname + '</h1></body>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    return new Response('not available in the test', { status: 404 });
  });
  Object.defineProperty(globalThis, '__e2e', { configurable: true, get: () => Object.assign({ ses: ctx.ses, paneSes: ctx.paneSes, brain, refOf, captureSite: require("./../lib/sitecheck").captureSite,
    // Computer mode's own screen picture (the same lib/screen.js capture that startComputer uses); it does not touch the mouse or keyboard
    captureScreen: () => { const { desktopCapturer, screen } = require('electron'); return require('./../lib/screen').capture({ desktopCapturer, screen }); } }, ctx.get()) });
};
