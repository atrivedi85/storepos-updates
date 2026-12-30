// My House (the owner's own Fire TV / phone app, android-housetv on the branch house-tv), added Dec 26 2026.
// The app file has NO house in it: the house (plan, pictures, room and camera list) is fetched by the app from the owner's own
// Home Assistant after sign-in, and never passes through this site. What lives here is only the empty app:
//   /myhouse            the app file for anyone (owner's choice, Dec 26 2026: short enough to type in Downloader on a Fire TV;
//                       the file is useless without a Home Assistant name and password he gave out)
//   /house              the owner's page: only the site owner (me.admin), signed in with his Trivedi account
//   /house/app.apk      the same file, for the signed-in owner
//   /house/latest.json  what an installed app reads to see if there is a newer version
//   /house/update.apk   the newer version, for an installed app
// The two app addresses answer only to a copy of the app: it sends a word (header X-House-App) that is built into the app from a
// GitHub secret; this site keeps only the word's SHA-256 (KV key house.keyhash). So nobody without the app can fetch it here.
// The file is in KV (binding IPTV, prefix "house"; key house.meta = {"version","code","sha256","size"}), put there by the
// workflow house-apk-upload.yml (branch house-apk). Only /myhouse is open to everyone; it hands out the same empty app.
const TXT = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function meta(env) { try { const m = env.IPTV && await env.IPTV.get('house.meta'); const j = m ? JSON.parse(m) : null; return j && j.version && /^[0-9a-f]{64}$/.test(j.sha256 || '') ? j : null; } catch (e) { return null; } }
async function sha(s) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join(''); }
export async function isOwner(req, env) {
  try { const r = await env.LEDGER.get(env.LEDGER.idFromName('main')).fetch(new Request(new URL('/api/me', req.url), { headers: { cookie: req.headers.get('cookie') || '' } })); return r.ok && (await r.json()).admin === true; } catch (e) { return false; }
}
async function isApp(req, env) {
  const w = req.headers.get('x-house-app') || ''; if (w.length < 24 || w.length > 200) return false;
  let want = ''; try { want = (env.IPTV && await env.IPTV.get('house.keyhash')) || ''; } catch (e) { /* none */ }
  if (!/^[0-9a-f]{64}$/.test(want)) return false;
  const got = await sha(w); let diff = 0; for (let i = 0; i < 64; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);   // same time whether right or wrong
  return diff === 0;
}
async function apk(env, m) {
  const n = parseInt(await env.IPTV.get('house.parts') || '0', 10); if (!(n > 0)) return new Response('Not here yet.', { status: 404, headers: TXT });
  const { readable, writable } = new TransformStream();
  (async () => { try { for (let i = 0; i < n; i++) { const part = await env.IPTV.get('house.apk.' + i, { type: 'stream' }); if (!part) break; await part.pipeTo(writable, { preventClose: true }); } } finally { try { await writable.close(); } catch (e) { /* gone */ } } })();
  const h = { 'content-type': 'application/vnd.android.package-archive', 'content-disposition': 'attachment; filename="My-House.apk"', 'cache-control': 'private, no-store' };
  if (m && m.size) h['content-length'] = String(m.size);
  return new Response(readable, { headers: h });
}
const page = body => new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>My House</title>' +
  '<style>body{margin:0;background:#07131c;color:#e8eef6;font:18px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center}main{max-width:520px;padding:28px}h1{font-size:30px;margin:0 0 10px}p{color:#b4c3d6}a.b{display:inline-block;margin:14px 0;padding:14px 22px;border-radius:12px;background:#f1f5fa;color:#0b121b;font-weight:700;text-decoration:none}a{color:#8ec5ff}small{color:#8496aa}</style>' +
  '<main>' + body + '</main></html>', { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' } });

// Returns an answer for /house addresses, or null when the address is not one of them.
export async function houseRoute(req, env, path) {
  // /myhouse.apk is the same open file as /myhouse: the Downloader app on a Fire TV only saves an address that ends in .apk (Dec 26 2026).
  const open = path === '/myhouse' || path === '/myhouse/' || path === '/myhouse.apk';
  if (path !== '/house' && !path.startsWith('/house/') && !open) return null;
  // typed without https (Downloader puts http:// in front): send the open download to the safe address, so the file cannot be swapped on the way
  { const u = new URL(req.url); if (open && u.protocol === 'http:' && /(^|\.)trivedipos\.com$/.test(u.hostname)) { u.protocol = 'https:'; u.pathname = '/myhouse.apk'; return Response.redirect(u.toString(), 302); } }
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('No.', { status: 405, headers: TXT });
  if (!env.IPTV) return new Response('Not set up.', { status: 404, headers: TXT });
  const m = await meta(env);
  if (open) return m ? apk(env, m) : new Response('Not here yet.', { status: 404, headers: TXT });
  if (path === '/house/latest.json' || path === '/house/update.apk') {
    if (!(await isApp(req, env)) || !m) return new Response('Not found.', { status: 404, headers: TXT });   // the same answer for "no such thing" and "not for you"
    if (path === '/house/update.apk') return apk(env, m);
    return new Response(JSON.stringify({ version: String(m.version), code: Number(m.code) || 0, sha256: m.sha256, size: Number(m.size) || 0 }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  }
  if (path === '/house' || path === '/house/' || path === '/house/app.apk') {
    if (!(await isOwner(req, env))) {
      if (path === '/house/app.apk') return new Response('Not found.', { status: 404, headers: TXT });
      // not signed in (a TV browser often cannot sign in): the same open download as /myhouse, nothing else
      return page('<h1>My House</h1><p>The app for Android phones and Fire TV. It shows nothing until you sign in with a Home Assistant name and password.</p>' + (m ? '<a class="b" href="/myhouse.apk">Download the app</a><p><small>On a Fire TV, type trivedipos.com/myhouse.apk in the Downloader app.</small></p>' : '<p>No version has been put here yet.</p>'));
    }
    if (path === '/house/app.apk') return m ? apk(env, m) : new Response('Not here yet.', { status: 404, headers: TXT });
    if (!m) return page('<h1>My House</h1><p>No version has been put here yet.</p>');
    return page('<h1>My House</h1><p>Version ' + esc(m.version) + '. The app is empty until someone signs in with a Home Assistant name and password you gave them; your house comes from your own Home Assistant, not from this file.</p>' +
      '<a class="b" href="/house/app.apk">Download the app (Android, Fire TV)</a><p>For a Fire TV or anyone you share it with: <b>trivedipos.com/myhouse</b> downloads the same file without signing in here.</p><p><small>Installed copies update themselves. Only you can open this page.</small></p>');
  }
  return new Response('Not found.', { status: 404, headers: TXT });
}
