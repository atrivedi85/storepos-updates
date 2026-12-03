// Hotel Desk for Android download: trivedipos.com/hotel/app streams the APK from the GitHub release, /hotel/app/latest.json reports its version.
// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/hotel-app.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';

let h; const realFetch = globalThis.fetch, asked = [];
const REL = 'https://github.com/atrivedi85/storepos-updates/releases/download/hoteldesk-android-latest/';
before(async () => {
  h = await start();
  globalThis.fetch = async (u, o) => {
    const url = String(u && u.url || u);
    if (url.startsWith(REL)) {
      asked.push(url);
      if (process.env.APK_DOWN) return new Response('nope', { status: 404 });
      if (url.endsWith('HotelDesk.apk')) return new Response('PK-fake-apk', { status: 200, headers: { 'content-length': '11' } });
      if (url.endsWith('hoteldesk-android-build.json')) return new Response('{"version":"1.2.3","build":9,"signed":"release"}', { status: 200 });
    }
    return realFetch(u, o);
  };
});
after(() => { globalThis.fetch = realFetch; h.close(); });

test('/hotel/app streams the APK as a download, never cached', async () => {
  for (const p of ['/hotel/app', '/hotel/app/']) {
    const r = await fetch(h.url + p); assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/vnd.android.package-archive');
    assert.match(r.headers.get('content-disposition'), /filename="HotelDesk\.apk"/); assert.match(r.headers.get('cache-control'), /no-store/);
    assert.equal(await r.text(), 'PK-fake-apk');
  }
  assert.ok(asked.every(u => u === REL + 'HotelDesk.apk'));
});
test('/hotel/app/latest.json says the version; a missing release is a plain 503 / 404', async () => {
  const r = await fetch(h.url + '/hotel/app/latest.json'); assert.equal(r.status, 200);
  const j = await r.json(); assert.equal(j.version, '1.2.3'); assert.equal(j.url, 'https://trivedipos.com/hotel/app'); assert.match(r.headers.get('cache-control'), /no-store/);
  process.env.APK_DOWN = '1';
  const a = await fetch(h.url + '/hotel/app'); assert.equal(a.status, 503); assert.match(await a.text(), /not available/);
  assert.equal((await fetch(h.url + '/hotel/app/latest.json')).status, 404);
  delete process.env.APK_DOWN;
});

test('/hotel/privacy serves the Hotel Desk privacy policy as a plain HTML page (no sign-in)', async () => {
  const site = await start({ publicDir: new URL('../site', import.meta.url).pathname });
  try {
    for (const p of ['/hotel/privacy', '/hotel/privacy/']) {
      const r = await fetch(site.url + p); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/html/);
      const t = await r.text(); assert.match(t, /Hotel Desk Privacy Policy/); assert.match(t, /atrivedi2508@gmail\.com/);
    }
  } finally { site.close(); }
});
