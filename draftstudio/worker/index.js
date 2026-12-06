// DraftStudio (trivedipos.com/draft). Serves the built drawing program, but only to someone signed in to a Trivedi account whose
// "DraftStudio" switch is on (Ledger Desk > Logins). Who is signed in is asked from Ledger Desk with the visitor's own cookie;
// this Worker keeps no accounts, no passwords and no drawings.
const BASE = '/draft';
const page = (status, title, body) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b1424;color:#dbe4f2;font:16px -apple-system,"Segoe UI",Roboto,Arial,sans-serif;text-align:center;padding:24px}div{max-width:440px}h1{font-size:26px;color:#fff;margin:0 0 10px}a{display:inline-block;margin-top:18px;background:#2563eb;color:#fff;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:11px}</style>
<div><h1>${title}</h1>${body}</div>`, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

// { status: 200, apps } when signed in; 401 when not; 0 when Ledger Desk could not be asked.
export async function whoIs(env, request) {
  const m = (request.headers.get('cookie') || '').match(/(?:^|;\s*)ld_s=([a-f0-9]{64})/); if (!m) return { status: 401 };
  try {
    const init = { method: 'GET', headers: { 'x-ld': '1', cookie: 'ld_s=' + m[1] }, signal: AbortSignal.timeout(8000) };
    const r = env.LEDGER_SVC ? await env.LEDGER_SVC.fetch(new Request('https://trivedipos.com/api/me', init)) : await fetch('https://trivedipos.com/api/me', init);
    if (r.status === 200) { const d = await r.json().catch(() => ({})); return { status: 200, apps: d.apps || {}, admin: !!d.admin }; }
    return { status: r.status === 401 || r.status === 403 ? 401 : 0 };
  } catch (e) { return { status: 0 }; }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url); let p = url.pathname;
    if (p !== BASE && !p.startsWith(BASE + '/')) return new Response('Not found', { status: 404 });
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    if (p === BASE) return Response.redirect(url.origin + BASE + '/' + url.search, 302);
    p = p.slice(BASE.length);   // "/", "/cadcraft-web-abc_bg.wasm", ...
    // The licence texts are public (they have to be readable by anyone who is given the program).
    if (!p.startsWith('/licenses/')) {
      const me = await whoIs(env, request);
      if (me.status === 401) { if (p === '/' || p === '/index.html') return Response.redirect(url.origin + '/books/login?next=' + encodeURIComponent(BASE + '/'), 302); return new Response('Sign in first.', { status: 401 }); }
      if (me.status !== 200) return page(503, 'One moment', '<p>DraftStudio could not check your sign-in just now. Please try again in a minute.</p><a href="/draft/">Try again</a>');
      if (!me.admin && me.apps.draft === false) return page(403, 'DraftStudio is turned off', '<p>DraftStudio is turned off for this login. Ask the owner to turn it on in Ledger Desk, under Logins.</p><a href="/">Back to trivedipos.com</a>');
    }
    if (p === '/wasm.json' || p.startsWith('/wasm.br.part')) return new Response('Not found', { status: 404 });   // the pieces are only sent put together (below)
    if (p.endsWith('_bg.wasm')) return program(env, url, request, p);
    const r = await env.ASSETS.fetch(new Request(new URL(p === '/' ? '/index.html' : p, url.origin), { method: request.method, headers: request.headers }));
    if (r.status >= 300 && r.status < 400) { const loc = r.headers.get('Location') || '/'; const r2 = await env.ASSETS.fetch(new Request(new URL(loc, url.origin), { method: request.method })); return wrap(r2, p); }
    return wrap(r, p);
  }
};
function wrap(r, p) {
  const h = new Headers(r.headers);
  h.set('cache-control', /\.(wasm|js|css)$/.test(p) && /-[0-9a-f]{8,}/.test(p) ? 'private, max-age=31536000, immutable' : 'no-cache');   // hashed files never change; the page itself is always checked
  h.set('x-content-type-options', 'nosniff'); h.set('referrer-policy', 'same-origin'); h.set('cross-origin-opener-policy', 'same-origin');
  return new Response(r.body, { status: r.status, headers: h });
}

// The program itself (about 48 MB) is stored packed (brotli) in 20 MB pieces, because Cloudflare takes at most 25 MB per file.
// They are sent one after the other as a single packed file; the browser unpacks it while it downloads.
async function program(env, url, request, p) {
  const get = path => env.ASSETS.fetch(new Request(new URL(path, url.origin), { method: 'GET' }));
  const mr = await get('/wasm.json'); if (mr.status !== 200) return new Response('Not found', { status: 404 });
  const man = await mr.json(); if ('/' + man.wasm !== p || !Array.isArray(man.parts) || !man.parts.length) return new Response('Not found', { status: 404 });
  if (!/\bbr\b/.test(request.headers.get('accept-encoding') || '')) return new Response('This browser is too old for DraftStudio. Please use a current Chrome, Edge or Firefox.', { status: 406 });
  const headers = { 'content-type': 'application/wasm', 'content-encoding': 'br', 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', vary: 'accept-encoding' };
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
  const { readable, writable } = new TransformStream();
  (async () => {
    try { for (const part of man.parts) { const r = await get('/' + part); if (r.status !== 200 || !r.body) throw new Error('missing ' + part); await r.body.pipeTo(writable, { preventClose: true }); } await writable.close(); }
    catch (e) { try { await writable.abort(e); } catch (e2) { /* already closed */ } }
  })();
  return new Response(readable, { status: 200, headers, encodeBody: 'manual' });
}
