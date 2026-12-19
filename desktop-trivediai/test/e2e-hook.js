'use strict';
// TEST ONLY. Used only when the app is started with TAI_E2E=1 (by test/e2e-electron.cjs on GitHub's Windows machine).
// 1) answers https://trivedipos.com/... for the LEFT side from memory with a small fake chat page (no internet, no sign-in, no real account),
//    so the real preload and the real "only trivedipos.com may press the buttons" checks run unchanged;
// 2) lets the test reach the real left page, pane and page-check code (globalThis.__e2e).
const Response = globalThis.Response;
const FAKE = '<!doctype html><meta charset=utf-8><title>Fake TrivediAI</title><body style="font:16px sans-serif"><h1 id=h>Fake TrivediAI chat</h1></body>';
exports.install = function (ctx) {
  ctx.ses.protocol.handle('https', req => {
    let u; try { u = new URL(req.url); } catch (e) { return new Response('bad', { status: 400 }); }
    if (u.hostname === 'trivedipos.com') return new Response(FAKE, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    return new Response('not available in the test', { status: 404 });
  });
  // the browser pane (its own session) gets a tiny fake site too, so links and window.open can be tried without the internet
  ctx.paneSes.protocol.handle('https', req => {
    let u; try { u = new URL(req.url); } catch (e) { return new Response('bad', { status: 400 }); }
    if (u.hostname === 'e2e.example') return new Response('<!doctype html><meta charset=utf-8><title>Fake site ' + u.pathname + '</title><body style="background:#123456"><h1 id=site>site ' + u.pathname + '</h1></body>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    return new Response('not available in the test', { status: 404 });
  });
  Object.defineProperty(globalThis, '__e2e', { configurable: true, get: () => Object.assign({ ses: ctx.ses, paneSes: ctx.paneSes, captureSite: require("./../lib/sitecheck").captureSite }, ctx.get()) });
};
