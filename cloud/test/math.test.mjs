// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/math.test.mjs
// Number Hop Math leaderboard (cloud/src/math.js) through the real Worker and Ledger Desk sign-in.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault;
const PW = 'correct horse battery';
let h;
class B {
  constructor(base) { this.base = base; this.jar = {}; }
  async call(method, path, body) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(this.base + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async signIn(u) { const r = await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); }
}
async function makeUser(L, username, name, extra) {
  const nv = await V.newVault(PW), u = { username, name, created: new Date().toISOString(), vault: nv.vault, ...extra };
  L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u);
}
before(async () => { h = await start(); await fetch(h.url + '/api/setup-needed'); });
after(() => h.close());

test('math leaderboard: sign-in, who can play, checks, grades apart, owner removes', async () => {
  const L = h.inst('ledger|main');
  await makeUser(L, 'boss', 'Boss', { admin: true }); await makeUser(L, 'kid1', 'Kid One'); await makeUser(L, 'cash', 'Cashier', { posOnly: true });
  const anon = new B(h.url);
  assert.equal((await anon.call('GET', '/api/math/scores')).status, 401);
  const cash = new B(h.url); await cash.signIn('cash');
  assert.equal((await cash.call('GET', '/api/math/scores')).status, 403);
  const kid = new B(h.url); await kid.signIn('kid1');
  // the account adds its kids (name + grade); a score needs one of this account's kids
  const good = { grade: 4, topic: 'mix', points: 1320, correct: 9, secs: 90 };
  assert.equal((await kid.call('POST', '/api/math/score', { ...good, kid: 1 })).status, 400);
  const maya = (await kid.call('POST', '/api/math/kid', { name: 'Maya R', grade: 5 })).data.id;
  const leo = (await kid.call('POST', '/api/math/kid', { name: 'Leo', grade: 4 })).data.id;
  assert.equal((await kid.call('POST', '/api/math/kid', { name: 'leo', grade: 6 })).status, 400, 'same name twice');
  assert.equal((await kid.call('POST', '/api/math/kid', { name: 'Ana', grade: 7 })).status, 400);
  // grade comes from the kid, never from the page: Maya's "grade 4" round is saved as 5th grade
  assert.equal((await kid.call('POST', '/api/math/score', { ...good, kid: maya })).status, 200);
  assert.equal((await kid.call('POST', '/api/math/score', { ...good, kid: leo, topic: 'facts', points: 500, correct: 5 })).status, 200);
  assert.equal((await kid.call('POST', '/api/math/score', { ...good, kid: leo, topic: 'pow' })).status, 400, '5th grade topic for a 4th grader');
  for (const bad of [{ points: 2000 }, { correct: 11 }, { points: 1500, correct: 5 }, { secs: 3 }])
    assert.equal((await kid.call('POST', '/api/math/score', { ...good, kid: maya, ...bad })).status, 400, JSON.stringify(bad));
  // another account can't use these kids
  const boss = new B(h.url); await boss.signIn('boss');
  assert.equal((await boss.call('POST', '/api/math/score', { ...good, kid: maya })).status, 400);
  const list = (await kid.call('GET', '/api/math/scores')).data;
  assert.equal(list.admin, false); assert.equal(list.kids.length, 2); assert.equal(list.scores.length, 2);
  assert.deepEqual(list.scores.map(s => [s.name, s.grade]).sort(), [['Leo', 4], ['Maya R', 5]]);
  assert.ok(!('user' in list.scores[0]), 'login names are not sent to other players');
  assert.equal((await boss.call('GET', '/api/math/scores')).data.kids.length, 0, 'each account sees only its own kids');
  // only the owner removes from the board, only in that grade
  assert.equal((await kid.call('POST', '/api/math/remove', { key: 'k' + maya, grade: 5 })).status, 403);
  assert.equal((await boss.call('GET', '/api/math/scores')).data.admin, true);
  assert.equal((await boss.call('POST', '/api/math/remove', { key: 'k' + maya, grade: 4 })).status, 200);
  assert.equal((await boss.call('GET', '/api/math/scores')).data.scores.length, 2);
  assert.equal((await boss.call('POST', '/api/math/remove', { key: 'k' + maya, grade: 5 })).status, 200);
  assert.deepEqual((await boss.call('GET', '/api/math/scores')).data.scores.map(s => s.name), ['Leo']);
  // removing a kid removes their scores
  assert.equal((await kid.call('POST', '/api/math/kid/remove', { id: leo })).status, 200);
  assert.equal((await kid.call('GET', '/api/math/scores')).data.scores.length, 0);
  // too many rounds in a minute
  let last; for (let i = 0; i < 5; i++) last = await kid.call('POST', '/api/math/score', { ...good, kid: maya });
  assert.equal(last.status, 429);
});
