// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-oauth.test.mjs
// TrivediAI connectors with the other company's own sign-in page (Dec 30 2026, cloud/src/ai-oauth.js + ai-connect.js): the round trip, who may finish it,
// what is kept, and the rule that music is only changed when the person asks. The REAL Worker with a stand-in Spotify. Made-up people and keys only.
// (What each connector can do is tested in ai-sonos / ai-spotify / ai-gdrive.test.mjs.)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
import { runLookup } from '../src/ai-apps.js';
import { CONNECT_TOOLS, CONNECT_APPS, KINDS } from '../src/ai-connect.js';
import { playAsked, OAUTH, OAUTH_ACTIONS, OAUTH_TOOLS, BACK } from '../src/ai-oauth.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', ACCESS = 'ACCESS-made-up-111', REFRESH = 'REFRESH-made-up-222';
let h, L, anna, ben, nora, calls = [], spotify = {};

class Br {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  async call(method, p, body) {
    const r = await fetch(h.url + p, { method, redirect: 'manual', headers: { 'x-ld': '1', 'cf-connecting-ip': this.ip, cookie: Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; '), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
    const text = await r.text(); let data = {}; try { data = JSON.parse(text); } catch (e) { /* none */ }
    return { status: r.status, data, text, to: r.headers.get('location') || '' };
  }
  async login(u) { const r = await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); }
}
async function makeUser(name, extra) { const nv = await V.newVault(PW), u = { username: name, name: name.split('@')[0], email: name, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
const json = (status, data) => new Response(data === undefined ? null : JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
async function fakeSpotify(url, init) {
  const u = new URL(url), k = init.method + ' ' + u.pathname; calls.push({ k, host: u.host, body: String(init.body || ''), auth: (init.headers || {}).authorization || (init.headers || {}).Authorization || '' });
  if (spotify[k]) return spotify[k](u, init);
  if (k === 'POST /api/token') return json(200, { access_token: ACCESS, token_type: 'Bearer', expires_in: 3600, refresh_token: REFRESH, scope: 'x' });
  if (k === 'GET /v1/me') return json(200, { id: 'user-id-9', display_name: 'Anna Sample' });
  if (k === 'GET /v1/me/player') return json(200, { is_playing: true, currently_playing_type: 'track', item: { type: 'track', name: 'Blue Morning', uri: 'spotify:track:T1', id: 'T1', artists: [{ name: 'The Made Ups' }], album: { name: 'Demo' } }, device: { id: 'dev-1', name: 'Kitchen speaker', type: 'Speaker', is_active: true, volume_percent: 40, supports_volume: true } });
  if (k === 'GET /v1/me/player/devices') return json(200, { devices: [{ id: 'dev-1', name: 'Kitchen speaker', type: 'Speaker', is_active: true, volume_percent: 40, supports_volume: true }] });
  if (k === 'GET /v1/me/playlists') return json(200, { items: [{ name: 'Road Trip', uri: 'spotify:playlist:P1', id: 'P1', owner: { id: 'user-id-9', display_name: 'Anna' }, items: { total: 12 } }] });
  if (/^(PUT|POST) \/v1\/me\/player\//.test(k)) return new Response(null, { status: 204 });
  return json(404, { error: { status: 404, message: 'Not found' } });
}
const me = n => L.findUser(n);
const look = (n, tool, args, act, on) => runLookup(L, me(n), { now: () => Date.now() }, on || ['spotify', 'sonos', 'drive'], tool, args || {}, 'America/Chicago', null, act);
const stateOf = url => new URL(url).searchParams.get('state');
const connect = async (b) => { const s = await b.call('POST', '/api/tai/connect/start', { kind: 'spotify' }); assert.equal(s.status, 200, s.text); return b.call('GET', '/api/tai/connect/back?code=good-code-123456&state=' + stateOf(s.data.url)); };

before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  h.env.MAIL_SECRET = 'stand-in sealing secret, tests only'; h.env.SPOTIFY_FETCH = fakeSpotify; h.env.SPOTIFY_CLIENT_ID = 'made-up-client-id'; h.env.SPOTIFY_CLIENT_SECRET = 'made-up-client-key-ZZZ';
  for (const n of ['anna@example.com', 'ben@example.com']) await makeUser(n, { apps: { ai: true, books: false } });
  await makeUser('nora@example.com', { apps: { ai: false, books: false } });
  [anna, ben, nora] = await Promise.all(['anna', 'ben', 'nora'].map(async (n, i) => { const b = new Br('10.0.2.' + i); await b.login(n + '@example.com'); return b; }));
});
after(() => h.close());

test('the lists: three connectors, their tools, which ones change something, one return address', () => {
  assert.deepEqual(Object.keys(OAUTH), ['sonos', 'spotify', 'gdrive']); for (const k of Object.keys(OAUTH)) assert.ok(KINDS.includes(k));
  assert.equal(CONNECT_APPS.sonos, 'Sonos'); assert.equal(CONNECT_APPS.spotify, 'Spotify'); assert.equal(CONNECT_APPS.drive, 'Google Drive');
  assert.equal(CONNECT_TOOLS.sonos_volume, 'sonos'); assert.equal(CONNECT_TOOLS.spotify_play, 'spotify'); assert.equal(CONNECT_TOOLS.drive_read, 'drive');
  assert.deepEqual([...OAUTH_ACTIONS].sort(), ['sonos_control', 'sonos_play_favorite', 'sonos_volume', 'spotify_control', 'spotify_play', 'spotify_volume']);
  assert.ok(Object.keys(OAUTH_TOOLS).filter(t => t.startsWith('drive_')).every(t => !OAUTH_ACTIONS.has(t)), 'Google Drive can change nothing');
  assert.equal(BACK, 'https://trivedipos.com/api/tai/connect/back');
  for (const k of Object.keys(OAUTH)) for (const t of OAUTH[k].tools) assert.ok(OAUTH[k].specs.some(s => s.name === t), 'a description for ' + t);
});

test('music is changed only when the person\'s own newest message asks for it', () => {
  for (const s of ['Play some jazz in the kitchen', 'pause the music', 'can you turn it down a bit', 'Turn the volume up', 'skip this song', 'please stop', 'set the volume to 30', 'louder', 'Put on my road trip playlist', "it's too loud, turn down the music", 'Next song']) assert.equal(playAsked([s]), true, s);
  for (const s of ['what is playing in the kitchen?', 'which rooms do I have', 'how many songs are in my playlist', 'who plays guitar on this', 'summarize my e-mail', 'what did the volume of sales look like', 'the play was great last night', '']) assert.equal(playAsked([s]), false, s);
  assert.equal(playAsked(['play jazz', 'in the kitchen']), true, 'a short follow-up to a question that asked');
  assert.equal(playAsked(['play jazz', 'yes']), true); assert.equal(playAsked(['what is playing?', 'yes']), false);
  assert.equal(playAsked(['play jazz', 'a', 'b', 'c', 'yes']), false, 'not many messages later');
});

test('not set up: without the owner\'s key nothing starts; a login without TrivediAI cannot connect', async () => {
  const st = (await anna.call('GET', '/api/tai/connect')).data; assert.deepEqual(st.ready, { sonos: false, spotify: true, gdrive: false }); assert.equal(st.spotify, null);
  const s = await anna.call('POST', '/api/tai/connect/start', { kind: 'sonos' }); assert.equal(s.status, 503); assert.match(s.data.error, /Sonos is not set up on this site yet/);
  assert.equal((await nora.call('POST', '/api/tai/connect/start', { kind: 'spotify' })).status, 403);
  assert.equal((await anna.call('POST', '/api/tai/connect', { kind: 'spotify', token: 'x' })).status, 404, 'there is no way to paste a pass for these');
});

test('the round trip: sign-in address, one-time word, the passes are sealed and never shown', async () => {
  calls = [];
  const s = await anna.call('POST', '/api/tai/connect/start', { kind: 'spotify' }); assert.equal(s.status, 200);
  const u = new URL(s.data.url); assert.equal(u.host, 'accounts.spotify.com'); assert.equal(u.searchParams.get('redirect_uri'), BACK); assert.match(u.searchParams.get('state'), /^[0-9a-f]{48}$/); assert.ok(!s.data.url.includes('made-up-client-key'));
  const state = u.searchParams.get('state');
  // somebody else's browser, a made-up word, no code: nothing is saved
  const b = await ben.call('GET', '/api/tai/connect/back?code=good-code-123456&state=' + state); assert.equal(b.status, 302); assert.match(decodeURIComponent(b.to), /plugerr=That sign-in was not started here/);
  assert.equal((await anna.call('GET', '/api/tai/connect')).data.spotify, null, 'ben finishing anna\'s sign-in connects nobody'); assert.equal(calls.length, 0);
  const again = await anna.call('GET', '/api/tai/connect/back?code=good-code-123456&state=' + state); assert.match(decodeURIComponent(again.to), /not started here/, 'the word works once, and ben used it up');
  assert.match(decodeURIComponent((await anna.call('GET', '/api/tai/connect/back?code=x&state=' + 'a'.repeat(48))).to), /not started here/);
  const s2 = await anna.call('POST', '/api/tai/connect/start', { kind: 'spotify' }), no = await anna.call('GET', '/api/tai/connect/back?error=access_denied&state=' + stateOf(s2.data.url));
  assert.match(decodeURIComponent(no.to), /did not finish signing in to Spotify/); assert.equal((await anna.call('GET', '/api/tai/connect')).data.spotify, null);
  // the real one
  const ok = await connect(anna); assert.equal(ok.status, 302); assert.equal(ok.to, '/ai/?plug=spotify');
  const st = (await anna.call('GET', '/api/tai/connect')).data; assert.equal(st.spotify.name, 'Anna Sample'); assert.ok(st.spotify.since);
  assert.ok(!JSON.stringify(st).includes(ACCESS) && !JSON.stringify(st).includes(REFRESH), 'the page never gets a pass');
  const row = L.rows("SELECT info, sealed FROM tai_conn WHERE user='anna@example.com' AND kind='spotify'")[0]; assert.ok(row.sealed.startsWith('s.')); assert.ok(!row.sealed.includes(ACCESS) && !row.info.includes(ACCESS));
  assert.equal(L.rows('SELECT state FROM tai_oauth').length, 0, 'no one-time word is left behind');
  assert.ok(calls.every(c => c.host === 'accounts.spotify.com' || c.host === 'api.spotify.com'));
  assert.equal((await ben.call('GET', '/api/tai/connect')).data.spotify, null, 'private to anna');
});

test('looking works; changing needs the person to have asked; a scheduled task never changes anything', async () => {
  const p = await look('anna@example.com', 'spotify_playing'); assert.equal(p.ok, true); assert.match(p.text, /Blue Morning/); assert.equal(p.src.app, 'spotify');
  calls = [];
  const no = await look('anna@example.com', 'spotify_control', { action: 'pause' }, false); assert.equal(no.ok, false); assert.match(no.text, /Nothing was changed/); assert.equal(calls.length, 0, 'Spotify was not even called');
  const un = await look('anna@example.com', 'spotify_volume', { level: 90 }); assert.equal(un.ok, false); assert.equal(calls.length, 0, 'no flag at all (a scheduled task) = no change');
  const yes = await look('anna@example.com', 'spotify_control', { action: 'pause' }, true); assert.equal(yes.ok, true, yes.text); assert.ok(calls.some(c => c.k === 'PUT /v1/me/player/pause'));
  assert.match((await look('anna@example.com', 'spotify_playing', {}, false, ['sonos'])).text, /switched off/);
  assert.match((await look('ben@example.com', 'spotify_playing')).text, /Spotify is not connected/, 'ben cannot hear what anna plays');
  assert.match((await look('anna@example.com', 'sonos_rooms')).text, /Sonos is not connected/);
});

test('an old pass is renewed and the new one is saved; a refused one shows under "Needs attention"; Test and Disconnect', async () => {
  const t = await anna.call('POST', '/api/tai/connect/test', { kind: 'spotify' }); assert.equal(t.status, 200, t.text); assert.ok(t.data.items.length >= 1); assert.ok(!t.text.includes(ACCESS));
  const before = L.rows("SELECT sealed FROM tai_conn WHERE user='anna@example.com' AND kind='spotify'")[0].sealed;
  spotify['GET /v1/me/player'] = () => json(401, { error: { status: 401, message: 'The access token expired' } });
  const bad = await look('anna@example.com', 'spotify_playing'); assert.equal(bad.ok, false); assert.match(bad.text, /again/i);
  assert.ok((await anna.call('GET', '/api/tai/connect')).data.spotify.bad, 'said on the Plugins page');
  delete spotify['GET /v1/me/player'];
  assert.equal((await look('anna@example.com', 'spotify_playing')).ok, true); assert.equal((await anna.call('GET', '/api/tai/connect')).data.spotify.bad, undefined, 'and cleared when it works again');
  assert.equal(L.rows("SELECT sealed FROM tai_conn WHERE user='anna@example.com' AND kind='spotify'")[0].sealed, before, 'a pass that is still good is not saved again');
  const rm = await anna.call('POST', '/api/tai/connect/remove', { kind: 'spotify' }); assert.equal(rm.status, 200); assert.equal(rm.data.spotify, null);
  assert.equal(L.rows("SELECT 1 FROM tai_conn WHERE kind='spotify'").length, 0); assert.match((await look('anna@example.com', 'spotify_playing')).text, /not connected/);
});
