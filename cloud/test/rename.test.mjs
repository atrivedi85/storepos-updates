// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/rename.test.mjs
// Moving an old user name (e.g. "raj") to the person's email as the sign-in name (cloud/src/accounts.js).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault;
const PW = 'correct horse battery';
let h, L;
class B {
  constructor(base) { this.base = base; this.jar = {}; }
  async call(method, path, body) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(this.base + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  login(u, pw = PW) { return V.authFor(u, pw).then(auth => this.call('POST', '/api/login', { username: u, auth })); }
}
async function mk(username, extra) { const nv = await V.newVault(PW), u = { username, name: username, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u); return nv; }
before(async () => { h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main'); });
after(() => h.close());

test('old user name moves to the email; books, shares, stores and kids move with it', async () => {
  const nv = await mk('raj', { email: 'Raj@Example.com' }); await mk('sam', { email: 'sam@example.com' });
  // things owned under "raj"
  L.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', 'c-0000000000000001.json', 'raj', JSON.stringify({ owner: 'raj', members: { raj: { key: 'k', role: 'owner' }, sam: { key: 'k2', role: 'edit', by: 'raj' } } }));
  L.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', 'c-0000000000000002.json', 'sam', JSON.stringify({ owner: 'sam', members: { sam: { key: 'k', role: 'owner' }, raj: { key: 'k3', role: 'view', by: 'sam' } } }));
  L.sql.exec('INSERT INTO stores(id,name,owner,created) VALUES(?,?,?,?)', 's1', 'Store', 'raj', Date.now());
  L.sql.exec('INSERT INTO store_members(store_id,user,role,created) VALUES(?,?,?,?)', 's1', 'raj', 'owner', Date.now());
  L.sql.exec('INSERT INTO math_kids(user,name,grade,at) VALUES(?,?,?,?)', 'raj', 'Maya', 5, Date.now());
  const raj = new B(h.url); assert.equal((await raj.login('raj')).status, 200);
  const body = { email: 'raj@example.com', auth: await V.authFor('raj', PW), newAuth: await V.authFor('raj@example.com', PW) };
  assert.equal((await raj.call('POST', '/api/me/rename', { ...body, auth: await V.authFor('raj', 'wrong password!!') })).status, 400);
  assert.equal((await raj.call('POST', '/api/me/rename', { ...body, email: 'sam@example.com' })).status, 409, "someone else's email");
  assert.match((await raj.call('POST', '/api/me/rename', { ...body, email: 'raj.new@example.com' })).data.error, /code/, 'another email needs the emailed code');
  const r = await raj.call('POST', '/api/me/rename', body); assert.equal(r.status, 200, JSON.stringify(r.data));
  // same browser stays signed in, now as the email
  const me = (await raj.call('GET', '/api/me')).data; assert.equal(me.username, 'raj@example.com'); assert.deepEqual(me.formerUsernames, ['raj']);
  assert.equal(L.findUser('raj'), null);
  const k1 = JSON.parse(L.one('SELECT owner, keys FROM companies WHERE file=?', 'c-0000000000000001.json').keys);
  assert.equal(L.one('SELECT owner FROM companies WHERE file=?', 'c-0000000000000001.json').owner, 'raj@example.com');
  assert.equal(k1.owner, 'raj@example.com'); assert.ok(k1.members['raj@example.com']); assert.ok(!k1.members.raj); assert.equal(k1.members.sam.by, 'raj@example.com');
  assert.ok(JSON.parse(L.one('SELECT keys FROM companies WHERE file=?', 'c-0000000000000002.json').keys).members['raj@example.com'], 'shared with him still');
  assert.equal(L.one('SELECT owner FROM stores WHERE id=?', 's1').owner, 'raj@example.com');
  assert.equal(L.one('SELECT user FROM store_members WHERE store_id=?', 's1').user, 'raj@example.com');
  assert.equal(L.one('SELECT user FROM math_kids WHERE name=?', 'Maya').user, 'raj@example.com');
  // sign in with the email, or with the old name (it finds him), same password and same books key
  const b2 = new B(h.url); const lg = await b2.login('raj@example.com'); assert.equal(lg.status, 200);
  assert.ok(await V.unlockWithPassword(lg.data.vault, PW));
  assert.equal((await new B(h.url).call('POST', '/api/login/resolve', { id: 'raj' })).data.username, 'raj@example.com');
  // Dec 22 2026: the old recovery code keeps working until a new one has been saved (its check was made with the old name, which
  // sign-in tells the page: recName). Saving a new one replaces it.
  const found = (await new B(h.url).call('POST', '/api/login/resolve', { id: 'raj@example.com' })).data; assert.equal(found.recName, 'raj');
  const oldOk = async () => (await new B(h.url).call('POST', '/api/recover/check', { username: 'raj@example.com', recAuth: await V.recAuthFor('raj', nv.recovery) })).status;
  assert.equal(await oldOk(), 200);
  const dek = await V.unlockWithPassword(L.findUser('raj@example.com').vault, PW), nr = await V.newRecovery(dek);
  const meNow = (await raj.call('GET', '/api/me')).data;
  assert.equal((await raj.call('POST', '/api/me/own-key', { auth: await V.authFor('raj@example.com', PW), recAuth: await V.recAuthFor('raj@example.com', nr.recovery), vaultRec: nr.rec, name: 'raj@example.com', seen: meNow.codeId })).status, 200);
  assert.equal((await new B(h.url).call('POST', '/api/recover/check', { username: 'raj@example.com', recAuth: await V.recAuthFor('raj@example.com', nr.recovery) })).status, 200);
  assert.equal(await oldOk(), 401);
  assert.equal((await raj.call('POST', '/api/me/rename', body)).status, 400, 'already moved');
});

/* ---------- everything a person has moves with the new name (Dec 22 2026) ---------- */
const all = (q, ...a) => L.sql.exec(q, ...a).toArray();
const q = (s, ...a) => L.sql.exec(s, ...a);
const tables = () => all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map(r => r.name);
// every place a name still appears as a value (or a "quoted" value inside JSON); the log and the login's own memory of its old name are expected
function mentions(name, skip = []) {
  const out = [];
  for (const t of tables()) {
    if (t === 'log' || skip.includes(t)) continue;
    for (let r of all('SELECT * FROM ' + t)) {
      if (t === 'users') { const u = JSON.parse(r.data); delete u.formerUsernames; delete u.aiName; delete u.name; delete u.recName; if (u.username !== name) delete u.email; r = { ...r, data: JSON.stringify(u) }; }   // recName: the name the saved recovery code was made with (own-key.js)
      for (const [k, v] of Object.entries(r)) if (typeof v === 'string' && k !== 'name' && (v === name || v.includes('"' + name + '"') || v.startsWith('#locked:' + name + ':'))) out.push(t + '.' + k);
    }
  }
  return [...new Set(out)];
}
async function giveEverything(user, other) {
  const now = Date.now();
  q('INSERT INTO tai_chat(user,id,title,data,upd,proj) VALUES(?,?,?,?,?,?)', user, 'chat1', 'My chat', '[{"role":"user","content":"hi"}]', now, 'proj1');
  q('INSERT INTO tai_proj(user,id,name,made) VALUES(?,?,?,?)', user, 'proj1', 'My project', now);
  q('INSERT INTO tai_mem(user,id,fact,made) VALUES(?,?,?,?)', user, 'mem1', 'Likes blue', now);
  q('INSERT INTO tai_memset(user,off) VALUES(?,0)', user);
  q("INSERT INTO tai_sched(user,id,title,prompt,rep,hhmm,tz,chat,next,made) VALUES(?,'task1','News','news','daily','09:00','UTC','chat1',?,?)", user, now + 3600e3, now);
  q("INSERT INTO tai_report(id,user,name,chat,msg,reason,at) VALUES('rep1',?,'Dev','chat1','m1','wrong',?)", user, now);
  q('INSERT INTO companies(file,owner,keys) VALUES(?,?,?)', 'c-00000000000000a1.json', user, JSON.stringify({ owner: user, members: { [user]: { key: 'k', role: 'owner' }, [other]: { key: 'k2', role: 'edit', by: user } } }));
  q('INSERT INTO companies(file,owner,keys) VALUES(?,?,?)', 'c-00000000000000a2.json', '#locked:' + user + ':2026-12-01', JSON.stringify({ owner: user, members: { [user]: { key: 'k', role: 'owner' } } }));
  q('INSERT INTO conflicts(username,file,at) VALUES(?,?,?)', user, 'c-00000000000000a1.json', now);
  q('INSERT OR REPLACE INTO usettings(username,data) VALUES(?,?)', user, '{"current":"c-00000000000000a1.json"}');
  q('INSERT INTO stores(id,name,owner,created) VALUES(?,?,?,?)', 'st1', 'Sample Store', user, now);
  q('INSERT INTO store_members(store_id,user,role,wrapped,created) VALUES(?,?,?,?,?)', 'st1', user, 'owner', 'w', now);
  q('INSERT INTO store_members(store_id,user,role,added_by,created) VALUES(?,?,?,?,?)', 'st1', other, 'cashier', user, now);
  q('INSERT INTO pos_push_sub(token,user,at) VALUES(?,?,?)', 'tok1', user, now);
  q("INSERT INTO pos_push_pref(store_id,user,data) VALUES('st1',?,'{}')", user);
  q("INSERT INTO math_kids(user,name,grade,at) VALUES(?,'Sam kid',5,?)", user, now);
  q("INSERT INTO math_scores(at,user,name,nkey,grade,topic,points,correct,secs) VALUES(?,?,'Sam kid','k1',5,'add',10,5,30)", now, user);
  q("INSERT INTO bo_place(id,name,data) VALUES(4,'Sample Inn','{\"openDay\":\"2026-12-01\",\"openCash\":0}')");
  q('INSERT INTO bo_member(place,user,at) VALUES(4,?,?)', user, now);
  q("INSERT INTO bo_entry(place,day,kind,payee,amount,by,at) VALUES(4,'2026-12-20','people','Pat',500,?,?)", user, now);
  q("INSERT INTO bo_gdep(place,day,amount,by,at) VALUES(4,'2026-12-20',100,?,?)", user, now);
  q("INSERT INTO rest_places(id,name,owner,status,created) VALUES('aaaaaaaaaaaaaaaaaaaa','Sample Grill',?,'active',?)", user, now);
  q("INSERT INTO rest_members(place,user,role,added_by,created) VALUES('aaaaaaaaaaaaaaaaaaaa',?,'owner',?,?)", user, user, now);
  q("INSERT INTO rest_link(code_hash,poll_hash,dev_name,exp,user,place) VALUES('c1','p1','PC',?,?,'aaaaaaaaaaaaaaaaaaaa')", now + 6e5, user); q('INSERT INTO rest_ask(user,at) VALUES(?,?)', user, now);
  q('INSERT INTO invites(id,hash,data) VALUES(?,?,?)', 'inv1', 'h1', JSON.stringify({ id: 'inv1', by: user, created: '2026-12-01' }));
  const o = L.findUser(other); o.invitedBy = user; L.saveUser(o);
}
const trustAndTwoStep = user => { const u = L.findUser(user); u.tfa = { method: 'app', secret: 'JBSWY3DPEHPK3PXP', trusted: [{ h: 'aa'.repeat(32), exp: Date.now() + 1e9 }] }; L.saveUser(u); };

// Dec 22 2026: the rename no longer sends a new recovery code; the saved one keeps working until a new one is typed back.
async function renameTo(browser, from, to) {
  return browser.call('POST', '/api/me/rename', { email: to, auth: await V.authFor(from, PW), newAuth: await V.authFor(to, PW) });
}

test('everything a person has is still theirs after the rename, on the website and the AI computer', async () => {
  const { _studioTest } = await import('../src/studio.js');
  const { schedTick } = await import('../src/ai-sched.js');
  await mk('dev', { email: 'dev@example.com', apps: { ai: true, aimedia: true, books: true, pos: true, math: true, pdf: true, fly: true } });
  await mk('pal', { email: 'pal@example.com' }); await mk('boss', { admin: true });
  await giveEverything('dev', 'pal');

  const dev = new B(h.url); assert.equal((await dev.login('dev')).status, 200);
  trustAndTwoStep('dev');
  const asked = [], S = _studioTest.st(L);
  const drain = setInterval(() => { S.seen = Date.now(); while (S.queue.length) { const it = S.queue.shift(), w = S.pending.get(it.id); if (!w) continue; S.pending.delete(it.id); clearTimeout(w.to); asked.push(it); w.resolve({ data: {}, bytes: new Uint8Array(0) }); } }, 2);
  try {
    const r = await renameTo(dev, 'dev', 'dev@example.com'); assert.equal(r.status, 200, JSON.stringify(r.data));
    const NEW = 'dev@example.com';
    assert.deepEqual(mentions('dev'), [], 'nothing is left under the old name');
    const chats = (await dev.call('GET', '/api/tai/chats')).data; assert.deepEqual(chats.chats.map(c => c.id), ['chat1']); assert.deepEqual(chats.projects.map(x => x.id), ['proj1']);
    assert.deepEqual((await dev.call('GET', '/api/tai/memory')).data.facts.map(f => f.fact), ['Likes blue']);
    await schedTick(L, Date.now() + 2 * 864e5);   // when it came due, the timer used to delete a task left under the old name
    assert.deepEqual((await dev.call('GET', '/api/tai/sched')).data.tasks.map(t => t.id), ['task1']);
    assert.equal(all('SELECT user FROM tai_report')[0].user, NEW);
    assert.deepEqual((await dev.call('GET', '/api/bo/me')).data.places.map(x => x.name), ['Sample Inn']);
    assert.equal(L.hasBooks(NEW), true);
    assert.equal(L.findUser(NEW).tfa.trusted.length, 1); assert.equal(L.findUser(NEW).tfa.method, 'app');
    // the AI computer still hears the name its files are under
    await dev.call('GET', '/api/tai/brand');
    assert.equal(asked.find(x => x.op === 'brand_info').args.who, 'dev');
  } finally { clearInterval(drain); }
  // nobody new can take the old name and be handed those files
  const boss = new B(h.url); assert.equal((await boss.login('boss')).status, 200);
  const inv = (await boss.call('POST', '/api/admin/invite', { name: 'Someone' })).data;
  const nv = await V.newVault(PW);
  const took = await new B(h.url).call('POST', '/api/invite/accept', { code: inv.code, username: 'dev', auth: await V.authFor('dev', PW), recAuth: await V.recAuthFor('dev', nv.recovery), vault: nv.vault });
  assert.equal(took.status, 400); assert.match(took.data.error, /taken/);

  // deleting the renamed account leaves nothing under either name
  const del = await boss.call('POST', '/api/admin/delete', { username: 'dev@example.com' });
  assert.equal(del.status, 409, 'owns books first');
  q("DELETE FROM companies WHERE file LIKE 'c-00000000000000a%'");
  q("DELETE FROM store_members WHERE user='pal'");
  assert.equal((await boss.call('POST', '/api/admin/delete', { username: 'dev@example.com' })).status, 200);
  const kept = ['del_audit', 'del_purge', 'bo_entry', 'bo_gdep'];   // records of what was done, and the queue for the computers
  const o = L.findUser('pal'); delete o.invitedBy; L.saveUser(o);
  assert.deepEqual(mentions('dev@example.com', kept), []); assert.deepEqual(mentions('dev', kept), []);
});

test('a rename in the middle of a scheduled run still lands in the person\'s chat', async () => {
  const { _studioTest } = await import('../src/studio.js');
  const { schedTick } = await import('../src/ai-sched.js');
  await mk('mid', { email: 'mid@example.com', apps: { ai: true } });
  const mid = new B(h.url); assert.equal((await mid.login('mid')).status, 200);
  const now = Date.now();
  q("INSERT INTO tai_sched(user,id,title,prompt,rep,hhmm,tz,next,made) VALUES('mid','tmid','News','news','daily','09:00','UTC',?,?)", now - 1000, now);
  const S = _studioTest.st(L); let renamed;
  const drain = setInterval(() => {
    S.seen = Date.now();
    while (S.queue.length) {
      const it = S.queue.shift(), w = S.pending.get(it.id); if (!w) continue; S.pending.delete(it.id); clearTimeout(w.to);
      const say = data => w.resolve({ data, bytes: new Uint8Array(0) });
      if (it.op === 'ai_models') say({ ready: true, models: [{ name: 'm' }], busy: 0, max: 3 });
      else if (it.op === 'ai_start') say({ id: 'abcdef123456', model: 'm' });
      else if (it.op === 'ai_read') renameTo(mid, 'mid', 'mid@example.com').then(r => { renamed = r.status; say({ text: 'The news.', next: 9, done: true }); });
      else say({});
    }
  }, 2);
  S.seen = Date.now();
  try { await schedTick(L, now); await schedTick(L, now + 10e3); } finally { clearInterval(drain); }
  assert.equal(renamed, 200);
  assert.deepEqual(mentions('mid'), []);
  const c = all("SELECT data FROM tai_chat WHERE user='mid@example.com'"); assert.equal(c.length, 1); assert.match(c[0].data, /The news/);
});

test('if any one part cannot move, nothing changes', async () => {
  await mk('uma', { email: 'uma@example.com', apps: { ai: true } }); await mk('oth', {});
  await giveEverythingSmall('uma');
  const uma = new B(h.url); assert.equal((await uma.login('uma')).status, 200);
  q("CREATE TRIGGER rename_fails BEFORE UPDATE ON tai_report WHEN OLD.user='uma' BEGIN SELECT RAISE(ABORT, 'made to fail'); END");
  try {
    const r = await renameTo(uma, 'uma', 'uma@example.com'); assert.equal(r.status, 409); assert.match(r.data.error, /nothing was changed/i);
  } finally { q('DROP TRIGGER rename_fails'); }
  assert.ok(L.findUser('uma')); assert.equal(L.findUser('uma@example.com'), null);
  assert.deepEqual(mentions('uma@example.com'), []);
  assert.equal(all("SELECT user FROM tai_chat WHERE id='chatu'")[0].user, 'uma');
  assert.equal((await uma.call('GET', '/api/me')).data.username, 'uma', 'still signed in');
});
function giveEverythingSmall(user) {
  q("INSERT INTO tai_chat(user,id,title,data,upd) VALUES(?,'chatu','t','[]',1)", user);
  q("INSERT INTO tai_report(id,user,name,chat,msg,reason,at) VALUES('repu',?,'U','chatu','m','wrong',1)", user);
}

test('a person who saved a recovery code and has set-aside books: the rename and the deletion take all of it', async () => {
  const nv = await mk('kit', { email: 'kit@example.com' }); await mk('bo2', { admin: true });
  const kit = new B(h.url); assert.equal((await kit.login('kit')).status, 200);
  const dek = await V.unlockWithPassword(L.findUser('kit').vault, PW), nr = await V.newRecovery(dek);
  assert.equal((await kit.call('POST', '/api/me/own-key', { auth: await V.authFor('kit', PW), recAuth: await V.recAuthFor('kit', nr.recovery), vaultRec: nr.rec, name: 'kit', seen: null })).status, 200);
  const u = L.findUser('kit'); u.setAside = [{ stamp: 's1', rec: nv.vault.rec, pw: nv.vault.pw, pub: null, priv: 'x' }]; L.saveUser(u);
  q('INSERT INTO companies(file,owner,keys) VALUES(?,?,?)', 'c-00000000000000b1.json', '#locked:kit:s1', JSON.stringify({ owner: 'kit', members: { kit: { key: 'k', role: 'owner' } } }));
  assert.equal((await renameTo(kit, 'kit', 'kit@example.com')).status, 200);
  const NEW = 'kit@example.com', moved = L.findUser(NEW);
  assert.ok(moved.noCopy, 'still has a saved code'); assert.equal(moved.renewCode, true); assert.equal(moved.recName, 'kit'); assert.equal(moved.setAside.length, 1);
  assert.equal(all("SELECT owner FROM companies WHERE file='c-00000000000000b1.json'")[0].owner, '#locked:' + NEW + ':s1');
  assert.deepEqual(mentions('kit'), []);
  assert.equal((await kit.call('GET', '/api/setaside')).data.sets[0].companies.length, 1, 'still openable under the new name');
  const boss = new B(h.url); assert.equal((await boss.login('bo2')).status, 200);
  assert.equal((await boss.call('POST', '/api/admin/delete', { username: NEW })).status, 200);
  assert.equal(L.findUser(NEW), null);
  assert.deepEqual(mentions(NEW, ['del_audit', 'del_purge']), []); assert.deepEqual(mentions('kit', ['del_audit', 'del_purge']), []);
});

test('every table that holds a person is listed in account-names.js', async () => {
  const { NAME_COLUMNS, NOT_MOVED } = await import('../src/account-names.js');
  const listed = new Set(NAME_COLUMNS.map(c => c[0] + '.' + c[1]).concat(Object.keys(NOT_MOVED)));
  const missing = [];
  for (const t of tables()) for (const c of all('SELECT name FROM pragma_table_info(?)', t))
    if (/user|owner|^by$|_by$|By$|^who$|member|email|login/i.test(c.name) && !listed.has(t + '.' + c.name)) missing.push(t + '.' + c.name);
  assert.deepEqual(missing, [], 'add these to NAME_COLUMNS (or NOT_MOVED) in cloud/src/account-names.js');
});

test('PdfStudio keeps the same account (files, signing requests, contacts) after a rename', async t => {
  let handleApi, makeEnv;
  try { ({ handleApi } = await import('../../pdfstudio/worker/api.js')); ({ makeEnv } = await import('../../pdfstudio/scripts/_esign-env.mjs')); }
  catch (e) { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; return t.skip('PdfStudio packages are not installed (run npm ci in pdfstudio)'); }
  await mk('pip', { email: 'pip@example.com', apps: { pdf: true } });
  const P = makeEnv({ LEDGER_URL: h.url });
  const pdfLogin = async name => { const url = new URL('https://trivedipos.com/pdfstudio/api/login'); const r = await handleApi(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: name, auth: await V.authFor(name, PW) }) }), P.env, url); assert.equal(r.status, 200, await r.clone().text()); };
  await pdfLogin('pip');
  const id = P.sql.prepare("SELECT id FROM users WHERE username='pip'").get().id;   // files, requests, contacts and signatures hang on this id
  P.sql.prepare('INSERT INTO files(id,user_id,name,size,created_at,updated_at) VALUES(?,?,?,?,?,?)').run('f1', id, 'a.pdf', 1, 1, 1);
  const pip = new B(h.url); assert.equal((await pip.login('pip')).status, 200);
  assert.equal((await renameTo(pip, 'pip', 'pip@example.com')).status, 200);
  await pdfLogin('pip@example.com');
  assert.equal(P.sql.prepare('SELECT username FROM users WHERE id=?').get(id).username, 'pip@example.com');
  assert.equal(P.sql.prepare('SELECT COUNT(*) n FROM users').get().n, 1);
});
