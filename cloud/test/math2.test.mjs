// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/math2.test.mjs
// Kids Math 2 (cloud/src/math.js): kid codes, skills per question, coins / levels / shop, goals with a reward, cheers, parent report.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
let h, L;
class B {
  constructor(base) { this.base = base; this.jar = {}; }
  async call(method, path, body) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(this.base + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) { if (m[2]) this.jar[m[1]] = m[2]; else delete this.jar[m[1]]; } }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  login(u) { return V.authFor(u, PW).then(auth => this.call('POST', '/api/login', { username: u, auth })); }
}
async function mk(username, extra) { const nv = await V.newVault(PW), u = { username, name: username, email: username, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u); }
before(async () => { h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main'); await mk('mom@example.com'); await mk('dad@example.com'); });
after(() => h.close());
const round = (o = {}) => ({ topic: 'mix', points: 1200, correct: 9, secs: 120, items: [...Array(9)].map(() => ({ s: 'dec', ok: true })).concat([{ s: 'vol', ok: false }]), ...o });

test('kid code, skills, coins, shop, goal reward, cheers, report', async () => {
  const mom = new B(h.url); await mom.login('mom@example.com');
  const maya = (await mom.call('POST', '/api/math/kid', { name: 'Maya', grade: 5 })).data.id;
  // code: made once, shown again, renew changes it
  const c1 = (await mom.call('POST', '/api/math/kid/code', { id: maya })).data.code; assert.match(c1, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal((await mom.call('POST', '/api/math/kid/code', { id: maya })).data.code, c1);
  const dad = new B(h.url); await dad.login('dad@example.com');
  assert.equal((await dad.call('POST', '/api/math/kid/code', { id: maya })).status, 404, "not dad's kid");
  // the kid signs in with the code on another device
  const kid = new B(h.url);
  assert.equal((await kid.call('POST', '/api/math/kid/login', { code: 'WRONG-CODE' })).status, 401);
  const kl = await kid.call('POST', '/api/math/kid/login', { code: c1.toLowerCase() }); assert.equal(kl.status, 200); assert.equal(kl.data.name, 'Maya'); assert.ok(kid.jar.mk_s);
  const sc = (await kid.call('GET', '/api/math/scores')).data; assert.equal(sc.kidMode, true); assert.deepEqual(sc.kids.map(k => k.name), ['Maya']);
  let play = (await kid.call('GET', '/api/math/play')).data; assert.equal(play.kid.coins, 0); assert.equal(play.kid.level, 1); assert.equal(play.kid.worldName, 'Sunny Hill'); assert.ok(play.shop.length >= 10);
  // the kid can't do parent things
  for (const [m, p, b] of [['POST', '/api/math/kid', { name: 'X', grade: 4 }], ['POST', '/api/math/goal', { kid: maya, target: 10, reward: 'cat' }], ['GET', '/api/math/report?kid=' + maya], ['POST', '/api/math/kid/code', { id: maya }]])
    assert.equal((await kid.call(m, p, b)).status, 403, p);
  // the parent sets a goal with a reward, and sends a cheer
  assert.equal((await mom.call('POST', '/api/math/goal', { kid: maya, target: 10, reward: 'fox', note: 'Ice cream on Friday' })).status, 200);
  assert.equal((await mom.call('POST', '/api/math/cheer', { kid: maya, text: 'You can do it!' })).status, 200);
  assert.equal((await mom.call('POST', '/api/math/cheer', { kid: maya, text: 'anything I like' })).status, 400);
  play = (await kid.call('GET', '/api/math/play')).data; assert.equal(play.kid.cheers[0].text, 'You can do it!'); assert.equal(play.kid.goal.target, 10);
  await kid.call('POST', '/api/math/seen', {}); assert.equal((await kid.call('GET', '/api/math/play')).data.kid.cheers.length, 0);
  // rounds: per-question skills, coins, XP, goal reward
  assert.equal((await kid.call('POST', '/api/math/score', round({ items: [...Array(10)].map(() => ({ s: 'dec', ok: true })) }))).status, 400, 'more right answers than correct');
  assert.equal((await kid.call('POST', '/api/math/score', round({ topic: 'pct' }))).status, 400, '6th grade topic');
  let r = await kid.call('POST', '/api/math/score', round()); assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.coins, 120); assert.equal(r.data.goal.progress, 9); assert.equal(r.data.reward, null); assert.equal(r.data.levelUp, 2);
  r = await kid.call('POST', '/api/math/score', round({ points: 300, correct: 2, items: [{ s: 'dec', ok: true }, { s: 'vol', ok: true }, ...[...Array(8)].map(() => ({ s: 'vol', ok: false }))] }));
  assert.equal(r.data.reward.id, 'fox'); assert.equal(r.data.goal.done, true); assert.ok(r.data.kid.items.includes('fox')); assert.equal(r.data.levelUp, 0);
  play = (await kid.call('GET', '/api/math/play')).data; assert.equal(play.kid.coins, 150); assert.equal(play.kid.xp, 1500); assert.equal(play.kid.level, 2); assert.equal(play.kid.worldName, 'Sunny Hill'); assert.equal(play.kid.nextLevel, 2000);
  assert.ok(play.kid.weights.vol > play.kid.weights.dec, 'weak skill comes up more often');
  // game tickets: 2 per round, one per game
  assert.equal(play.kid.tickets, 4);
  { const t1 = await kid.call('POST', '/api/math/ticket', {}); assert.ok(t1.data.gid);
    const c0 = (await kid.call('GET', '/api/math/play')).data.kid.coins;
    const ge = await kid.call('POST', '/api/math/gameend', { gid: t1.data.gid, coins: 999 }); assert.equal(ge.data.coins, 25, 'capped at 25');
    assert.equal((await kid.call('POST', '/api/math/gameend', { gid: t1.data.gid, coins: 10 })).data.coins, 0, 'once per ticket');
    assert.equal((await kid.call('GET', '/api/math/play')).data.kid.coins, c0 + 25);
    const sp = await kid.call('POST', '/api/math/spin', {}); assert.equal(sp.status, 200); assert.ok(sp.data.slot >= 0 && sp.data.slot < 8); assert.ok(sp.data.prize.label);
    const c1 = (await kid.call('GET', '/api/math/play')).data.kid; assert.equal(c1.coins, c0 + 25 + (sp.data.prize.coins || 0));
    const back = sp.data.prize.tickets || 0;
    for (let i = 0; i < 2 + back; i++) assert.equal((await kid.call('POST', '/api/math/ticket', {})).status, 200);
    // the spent coins/tickets keep the rest of this test the same as before
    const dd = JSON.parse(L.one('SELECT data FROM math_kids WHERE id=?', maya).data); dd.coins = c0; dd.tickets = 0; L.sql.exec('UPDATE math_kids SET data=? WHERE id=?', JSON.stringify(dd), maya); }
  assert.equal((await kid.call('POST', '/api/math/spin', {})).status, 400, 'no ticket, no spin');
  const nt = await kid.call('POST', '/api/math/ticket', {}); assert.equal(nt.status, 400); assert.match(nt.data.error, /5 more questions/);
  assert.equal((await mom.call('POST', '/api/math/ticket', { kid: maya })).status, 400, 'the parent playing for the kid uses the same tickets');
  // shop
  assert.equal((await kid.call('POST', '/api/math/buy', { item: 'dragon' })).status, 400, 'too expensive');
  const buy = await kid.call('POST', '/api/math/buy', { item: 'tophat' }); assert.equal(buy.status, 200); assert.equal(buy.data.kid.coins, 0); assert.equal(buy.data.kid.wear.hat, 'tophat');
  assert.equal((await kid.call('POST', '/api/math/buy', { item: 'tophat' })).status, 400, 'already has it');
  assert.equal((await kid.call('POST', '/api/math/wear', { kind: 'pet', item: 'fox' })).data.kid.wear.pet, 'fox');
  assert.equal((await kid.call('POST', '/api/math/wear', { kind: 'pet', item: 'dragon' })).status, 400);
  // report for the parent
  const rep = (await mom.call('GET', '/api/math/report?kid=' + maya)).data;
  const dec = rep.skills.find(s => s.topic === 'dec'), vol = rep.skills.find(s => s.topic === 'vol');
  assert.equal(dec.n, 10); assert.equal(dec.status, 'mastered'); assert.equal(vol.status, 'help'); assert.equal(vol.area, 'Measurement');
  assert.equal(rep.mastered, 1); assert.equal(rep.total, 8); assert.equal(rep.week.length, 7); assert.equal(rep.week[6].n, 20); assert.equal(rep.week[6].ok, 11);
  assert.equal(rep.month.n, 20); assert.equal(rep.rounds.length, 2); assert.ok(rep.areas.find(a => a.area === 'Measurement'));
  // the parent can play for the kid too (same game)
  assert.equal((await mom.call('GET', '/api/math/play?kid=' + maya)).data.kid.wear.pet, 'fox');
  assert.equal((await dad.call('GET', '/api/math/play?kid=' + maya)).status, 404);
  // a new code signs the kid out everywhere
  const c2 = (await mom.call('POST', '/api/math/kid/code', { id: maya, renew: true })).data.code; assert.notEqual(c2, c1);
  const out = await kid.call('GET', '/api/math/play'); assert.equal(out.status, 401); assert.equal(out.data.kidSignedOut, true);
  assert.equal((await new B(h.url).call('POST', '/api/math/kid/login', { code: c1 })).status, 401, 'old code stops working');
  // Kids Math turned off for the family: the kid code stops too
  const k2 = new B(h.url); await k2.call('POST', '/api/math/kid/login', { code: c2 });
  const u = L.findUser('mom@example.com'); u.apps = { math: false }; L.saveUser(u);
  assert.equal((await k2.call('GET', '/api/math/play')).status, 403);
  assert.equal((await new B(h.url).call('POST', '/api/math/kid/login', { code: c2 })).status, 403);
  u.apps = { math: true }; L.saveUser(u);
  // removing the kid removes everything
  assert.equal((await mom.call('POST', '/api/math/kid/remove', { id: maya })).status, 200);
  assert.equal(L.one('SELECT COUNT(*) n FROM math_skill WHERE kid=?', maya).n, 0);
  assert.equal((await k2.call('GET', '/api/math/play')).status, 401);
});
