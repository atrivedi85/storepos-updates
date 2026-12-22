// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/account-delete.test.mjs
// Deleting a Trivedi account removes EVERYTHING of that person: website data, PdfStudio files (the real purge-user.js against
// Node's SQLite and an in-memory file store) and, through a queue, the files on the AI computers. Shared things stay. All made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
import { makeEnv } from '../../pdfstudio/scripts/_esign-env.mjs';
import { purgeByTicket, purgeUser } from '../../pdfstudio/worker/purge-user.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', KEY = 'ab'.repeat(32);
let h, L, P, pdfDown = false, boss;

async function call(jar, method, path, body) {
  const cookie = Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
  const r = await fetch(h.url + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.getSetCookie();
  for (const c of set) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) jar[m[1]] = m[2]; }
  let data = {}; try { data = await r.json(); } catch (e) { /* none */ } return { status: r.status, data, set };
}
async function makeUser(name, more) {
  const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, apps: { pos: true }, ...more };
  L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u);
}
const signIn = async name => { const jar = {}; const r = await call(jar, 'POST', '/api/login', { username: name, auth: await V.authFor(name, PW) }); assert.equal(r.status, 200, name + JSON.stringify(r.data)); return jar; };
const del = async (jar, name, more) => call(jar, 'POST', '/api/me/delete', { auth: await V.authFor(name, PW), confirm: 'DELETE', ...more });
const q = (s, ...p) => L.sql.exec(s, ...p);
const n = (t, where = '1', ...p) => L.one('SELECT COUNT(*) n FROM ' + t + ' WHERE ' + where, ...p).n;
const pdfCount = (t, where = '1', ...p) => P.sql.prepare('SELECT COUNT(*) n FROM ' + t + ' WHERE ' + where).get(...p).n;
const company = (file, owner, members) => { q('INSERT INTO companies(file,owner,keys,version,hdr,size) VALUES(?,?,?,?,?,?)', file, owner, JSON.stringify({ owner, members: Object.fromEntries(members.map(m => [m, { key: 'k', role: 'full' }])) }), '1', '{}', 1); q('INSERT INTO blobs(name,n,data) VALUES(?,0,?)', 'books:' + file, 'x'); };

/* a pretend PdfStudio user with one of everything */
function pdfUser(id, name) {
  const s = (sql, ...a) => P.sql.prepare(sql).run(...a);
  s("INSERT INTO users(id,username,email,pass_hash,salt,created_at) VALUES(?,?,?,'x','y',1)", id, name, name + '@pdf.test');
  s('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,1,?)', 't' + id, id, Date.now() + 1e6);
  s('INSERT INTO files(id,user_id,name,size,created_at,updated_at) VALUES(?,?,?,?,?,?)', 'f' + id, id, 'a.pdf', 1, 1, 1);
  s('INSERT INTO esign_requests(id,owner_id,title,fields,status,created_at) VALUES(?,?,?,?,?,?)', 'r' + id, id, 't', '[]', 'completed', 1);
  s('INSERT INTO esign_signers(id,request_id,idx,name,email,token,status) VALUES(?,?,0,?,?,?,?)', 'g' + id, 'r' + id, 'Signer', 'signer@real.test', 'tk' + id, 'signed');
  s('INSERT INTO esign_templates(id,owner_id) VALUES(?,?)', 'p' + id, id);
  s('INSERT INTO esign_signatures(id,owner_id) VALUES(?,?)', 'i' + id, id);
  s('INSERT INTO esign_contacts(id,owner_id,name,email) VALUES(?,?,?,?)', 'c' + id, id, 'n', 'e');
  s('INSERT INTO esign_profile(owner_id,from_name) VALUES(?,?)', id, 'x');
  for (const k of [`u/${id}/a.pdf`, `esign/r${id}/original.pdf`, `esign/r${id}/final.pdf`, `esign/tpl/p${id}.pdf`]) P.env.FILES.store.set(k, new Uint8Array(1));
}

before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  P = makeEnv({ LEDGER_URL: h.url });
  // the e-signature tables as the real Worker makes them (only the columns these tests use)
  for (const t of ['esign_requests(id TEXT PRIMARY KEY, owner_id TEXT, title TEXT, fields TEXT, status TEXT, created_at INTEGER)', 'esign_signers(id TEXT PRIMARY KEY, request_id TEXT, idx INTEGER, name TEXT, email TEXT, token TEXT, status TEXT)', 'esign_events(request_id TEXT)', 'esign_copies(request_id TEXT)', 'esign_otps(signer_id TEXT)', 'esign_tries(signer_id TEXT)', 'esign_templates(id TEXT, owner_id TEXT)', 'esign_signatures(id TEXT, owner_id TEXT)', 'esign_contacts(id TEXT, owner_id TEXT, name TEXT, email TEXT)', 'esign_profile(owner_id TEXT, from_name TEXT)']) P.sql.exec('CREATE TABLE ' + t);
  h.env.PDFSTUDIO = { fetch: async req => pdfDown ? new Response('down', { status: 503 }) : purgeByTicket(P.env, await req.json()) };
  await makeUser('boss', { admin: true });
  const C = L.cfg(); const { createHash } = await import('node:crypto'); C.studioKeyHash = createHash('sha256').update(KEY).digest('hex'); L.setCfg(C);
  boss = await signIn('boss');
});
after(() => h.close());

test('self-delete needs the password and the typed word, and the owner login cannot use it', async () => {
  await makeUser('pat'); const jar = await signIn('pat');
  const pre = await call(jar, 'GET', '/api/me/delete');
  assert.equal(pre.status, 200); assert.equal(pre.data.allowed, true); assert.equal(pre.data.tfa, ''); assert.match(pre.data.willDelete.join(' '), /AI computers/);
  assert.equal((await del(jar, 'pat', { confirm: 'delete' })).status, 400);
  assert.equal((await call(jar, 'POST', '/api/me/delete', { auth: await V.authFor('pat', 'wrong password here'), confirm: 'DELETE' })).status, 400);
  assert.ok(L.findUser('pat'));
  assert.equal((await call({}, 'GET', '/api/me/delete')).status, 401);
  assert.equal((await call(boss, 'GET', '/api/me/delete')).data.allowed, false);
  assert.equal((await del(boss, 'boss')).status, 403); assert.ok(L.findUser('boss'));
});

test('five wrong passwords lock the delete for a while, even for the right one', async () => {
  await makeUser('rita'); const jar = await signIn('rita');
  const wrong = await V.authFor('rita', 'not the password at all');
  for (let i = 0; i < 5; i++) assert.equal((await call(jar, 'POST', '/api/me/delete', { auth: wrong, confirm: 'DELETE' })).status, 400, 'try ' + i);
  assert.equal((await del(jar, 'rita')).status, 429); assert.ok(L.findUser('rita'));
});

test('with two-step sign-in the code is needed too', async () => {
  await makeUser('tess', { email: 'tess@real.test' }); const jar = await signIn('tess');
  const u = L.findUser('tess'); u.tfa = { method: 'app', secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', trusted: [] }; L.saveUser(u);
  assert.equal((await call(jar, 'GET', '/api/me/delete')).data.tfa, 'app');
  const r = await del(jar, 'tess'); assert.equal(r.status, 400); assert.match(r.data.error, /code/);
  assert.equal((await del(jar, 'tess', { code: '000000' })).status, 400); assert.ok(L.findUser('tess'));
  const { createHmac } = await import('node:crypto');
  const bytes = [...'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'].map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('').match(/.{8}/g).map(b => parseInt(b, 2));
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const m = createHmac('sha1', Buffer.from(bytes)).update(msg).digest(), o = m[19] & 15, code = String((m.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
  const ok = await del(jar, 'tess', { code }); assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(L.findUser('tess'), null);
});

test('what other people use has to be handed over first: books, a hotel, a FlyFast company', async () => {
  await makeUser('olga', { email: 'olga@real.test' }); await makeUser('friend'); const jar = await signIn('olga');
  company('shared1', 'olga', ['olga', 'friend']);
  let r = await call(jar, 'GET', '/api/me/delete'); assert.equal(r.data.allowed, false); assert.match(r.data.blockers.join(' '), /other people use \(friend\)/);
  r = await del(jar, 'olga'); assert.equal(r.status, 409); assert.equal(n('companies', 'file=?', 'shared1'), 1);
  q('DELETE FROM companies WHERE file=?', 'shared1');
  const D = h.inst('hotel|directory').dir;
  D.sql.exec('INSERT INTO d_hotels(id,data) VALUES(?,?)', 'h1', JSON.stringify({ id: 'h1', name: 'Sample Inn', status: 'active', ownerEmail: 'olga@real.test' }));
  D.saveUser({ email: 'olga@real.test', hotel: 'h1', role: 'owner' }); D.saveUser({ email: 'clerk@real.test', hotel: 'h1', role: 'desk' });
  r = await call(jar, 'GET', '/api/me/delete'); assert.equal(r.data.allowed, false); assert.match(r.data.blockers.join(' '), /Sample Inn/);
  D.sql.exec("DELETE FROM d_users WHERE email='clerk@real.test'");
  q("INSERT INTO ff_co(id,name,owner,data,at) VALUES(7,'Sample Freight','olga','{}',1)"); q("INSERT INTO ff_member(co,user,role,at) VALUES(7,'olga','owner',1)"); q("INSERT INTO ff_member(co,user,role,at) VALUES(7,'friend','clerk',1)");
  r = await call(jar, 'GET', '/api/me/delete'); assert.match(r.data.blockers.join(' '), /Sample Freight/);
  r = await call(boss, 'POST', '/api/admin/delete', { username: 'olga' }); assert.equal(r.status, 409); assert.match(r.data.error, /FlyFast/);
  q("DELETE FROM ff_member WHERE user='friend'");
  r = await call(jar, 'GET', '/api/me/delete'); assert.equal(r.data.allowed, true, JSON.stringify(r.data.blockers));
  assert.match(r.data.kept.join(' '), /Hotel Desk sign-in \(Sample Inn\)/);
});

test('deleting removes each kind of data and leaves everyone else alone', async () => {
  await makeUser('raj@real.test', { email: 'raj@real.test', formerUsernames: ['raj'] }); await makeUser('mina');
  const jar = await signIn('raj@real.test'), now = Date.now();
  for (const [u, id] of [['raj@real.test', '1'], ['mina', '2']]) {
    q('INSERT INTO tai_chat(user,id,title,data,upd) VALUES(?,?,?,?,?)', u, 'c' + id, 't', '{}', now);
    q('INSERT INTO tai_proj(user,id,name,made) VALUES(?,?,?,?)', u, 'p' + id, 'n', now);
    q('INSERT INTO tai_mem(user,id,fact,made) VALUES(?,?,?,?)', u, 'm' + id, 'f', now);
    q('INSERT INTO tai_memset(user,off) VALUES(?,1)', u);
    q('INSERT INTO tai_safety(user,uncensored) VALUES(?,1)', u);
    q("INSERT INTO tai_sched(user,id,title,prompt,rep,hhmm,tz,made) VALUES(?,?,'t','p','once','09:00','UTC',1)", u, 's' + id);
    q('INSERT INTO math_kids(id,user,name,grade,at) VALUES(?,?,?,?,?)', +id, u, 'kid', 2, now);
    q('INSERT INTO math_days(kid,day,n,ok) VALUES(?,?,1,1)', +id, '2026-12-20');
    q('INSERT INTO bo_member(place,user,at) VALUES(1,?,1)', u);
    q('INSERT INTO usettings(username,data) VALUES(?,?)', u, '{}');
  }
  for (const [i, u] of [['rp1', 'raj@real.test'], ['rp2', 'mina']]) q("INSERT INTO tai_report(id,user,name,chat,msg,reason,at) VALUES(?,?,'n','c','m','other',1)", i, u);
  company('solo', 'raj@real.test', ['raj@real.test']); company('minas', 'mina', ['mina', 'raj@real.test']);
  q("INSERT INTO blobs(name,n,data) VALUES('att:solo:aa',0,'x'),('att:minas:bb',0,'x')");   // receipt photos
  q("INSERT INTO ff_co(id,name,owner,data,at) VALUES(8,'Solo Freight','raj@real.test','{}',1)"); q("INSERT INTO ff_member(co,user,role,at) VALUES(8,'raj@real.test','owner',1)");
  q("INSERT INTO invites(id,hash,data) VALUES('i1','h',?)", JSON.stringify({ by: 'boss', sentTo: 'raj@real.test' })); q("INSERT INTO invites(id,hash,data) VALUES('i2','h',?)", JSON.stringify({ by: 'mina' }));
  pdfUser('u1', 'raj@real.test'); pdfUser('u2', 'mina');
  pdfDown = false;

  const r = await del(jar, 'raj@real.test');
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.deepEqual(r.data.pending, { pdf: false, computers: true });
  assert.ok(r.set.some(c => /^ld_s=;.*Max-Age=0/.test(c)));
  assert.equal(L.findUser('raj@real.test'), null);
  assert.equal((await call(jar, 'GET', '/api/me')).status, 401);
  for (const t of ['tai_chat', 'tai_proj', 'tai_mem', 'tai_memset', 'tai_safety', 'tai_sched', 'tai_report', 'math_kids', 'bo_member', 'ff_member', 'sessions']) assert.equal(n(t, "user IN ('raj@real.test','raj')"), 0, t);
  for (const t of ['tai_chat', 'tai_proj', 'tai_mem', 'tai_sched', 'tai_report', 'math_kids', 'bo_member']) assert.equal(n(t, "user='mina'"), 1, t);
  assert.equal(n('tai_safety', "user='mina'"), 1);
  assert.equal(n('math_days', 'kid=1'), 0); assert.equal(n('math_days', 'kid=2'), 1);
  assert.equal(n('usettings', "username='raj@real.test'"), 0);
  assert.equal(n('companies', "file='solo'"), 0); assert.equal(n('blobs', "name='books:solo'"), 0);
  assert.equal(n('blobs', "name='att:solo:aa'"), 0); assert.equal(n('blobs', "name='att:minas:bb'"), 1);
  assert.equal(n('companies', "file='minas'"), 1); assert.equal(n('blobs', "name='books:minas'"), 1);
  assert.deepEqual(Object.keys(JSON.parse(L.one("SELECT keys FROM companies WHERE file='minas'").keys).members), ['mina']);
  assert.equal(n('ff_co', 'id=8'), 0); assert.equal(n('invites', "id='i1'"), 0); assert.equal(n('invites', "id='i2'"), 1);
  // PdfStudio
  for (const [t, col, v] of [['users', 'id', 'u1'], ['sessions', 'user_id', 'u1'], ['files', 'user_id', 'u1'], ['esign_requests', 'owner_id', 'u1'], ['esign_signers', 'request_id', 'ru1'], ['esign_templates', 'owner_id', 'u1'], ['esign_signatures', 'owner_id', 'u1'], ['esign_contacts', 'owner_id', 'u1'], ['esign_profile', 'owner_id', 'u1']]) {
    assert.equal(pdfCount(t, col + '=?', v), 0, t); assert.equal(pdfCount(t, col + '=?', v.replace('u1', 'u2')), 1, t + ' other');
  }
  assert.deepEqual([...P.env.FILES.store.keys()].sort(), ['esign/ru2/final.pdf', 'esign/ru2/original.pdf', 'esign/tpl/pu2.pdf', 'u/u2/a.pdf']);
  // the audit line: who, when, kinds and counts, no content
  const a = L.one("SELECT * FROM del_audit WHERE user='raj@real.test' AND by='raj@real.test'"), what = JSON.parse(a.what);
  assert.equal(what.how, 'self'); assert.equal(what.removed.chats, 1); assert.equal(what.removed.books, 1); assert.deepEqual(what.queued, ['pdf', 'mac']);
  // Hotel Desk does not bring the Trivedi account back
  assert.equal(L.one('SELECT COUNT(*) n FROM del_gone').n > 0, true);
});

/* a pretend Mac */
const poll = async (version = '1.30.0') => {
  const r = await fetch(h.url + '/api/studio-agent/poll', { method: 'POST', headers: { 'x-ld': '1', 'x-studio-key': KEY }, body: JSON.stringify({ version }) });
  const x = r.headers.get('x-studio-req'); return x ? JSON.parse(Buffer.from(x, 'base64url').toString()) : null;
};
const answer = (id, body) => fetch(h.url + '/api/studio-agent/done', { method: 'POST', headers: { 'x-ld': '1', 'x-studio-key': KEY, 'x-studio-res': Buffer.from(JSON.stringify({ id, ...body })).toString('base64url') }, body: '' });
const tick = () => new Promise(r => setTimeout(r, 80));

test('the AI computer is asked when it connects, and again until it says it is done', async () => {
  q("DELETE FROM del_purge WHERE target='mac'");
  await makeUser('sam'); const r = await del(await signIn('sam'), 'sam');
  assert.equal(r.data.pending.computers, true);
  const row = () => L.one("SELECT * FROM del_purge WHERE user='sam' AND target='mac'");
  assert.ok(row(), 'kept while the Mac is off');
  // an old program does not know the request: it stays
  let req = await poll('1.29.1');
  assert.equal(req.op, 'delete_user'); assert.deepEqual(req.args.who, ['sam']); assert.equal(req.args.before, row().before);
  await answer(req.id, { error: 'Unknown request' }); await tick();
  assert.equal(row().tries, 1); assert.match(row().err, /Unknown request/);
  // updated program (another version): asked again at once; "not finished" keeps it
  req = await poll('1.30.0'); assert.equal(req.op, 'delete_user');
  await answer(req.id, { data: { done: false, why: 'still stopping a job' } }); await tick();
  assert.equal(row().tries, 2);
  q('UPDATE del_purge SET last=0');
  req = await poll('1.30.0'); await answer(req.id, { data: { done: true } }); await tick();
  assert.equal(row(), null);
  assert.equal(n('del_audit', "user='sam' AND what=?", '{"confirmed":"mac"}'), 1);
});

test('PdfStudio being down does not stop the delete; the 15-minute timer finishes it, and the name waits', async () => {
  await makeUser('lee'); const jar = await signIn('lee'); pdfUser('u3', 'lee');
  pdfDown = true;
  const r = await del(jar, 'lee'); assert.equal(r.status, 200); assert.equal(r.data.pending.pdf, true);
  assert.equal(pdfCount('files', "user_id='u3'"), 1);
  pdfDown = false; await L.schedTick();
  assert.equal(pdfCount('files', "user_id='u3'"), 0); assert.equal(n('del_purge', "user='lee' AND target='pdf'"), 0);
});

test('nobody can delete PdfStudio files without a real ticket from the account server', async () => {
  pdfUser('u4', 'kim');
  for (const ticket of ['', 'f'.repeat(64)]) assert.equal((await purgeByTicket(P.env, { ticket })).status, 403);
  assert.equal(pdfCount('users', "id='u4'"), 1);
  await purgeUser(P.env, 'u4');   // the admin's own delete button in PdfStudio
  assert.equal(pdfCount('files', "user_id='u4'"), 0);
});

test('the owner deleting a login clears the same data', async () => {
  await makeUser('wes'); q("INSERT INTO tai_chat(user,id,title,data,upd) VALUES('wes','c9','t','{}',1)"); pdfUser('u5', 'wes');
  const r = await call(boss, 'POST', '/api/admin/delete', { username: 'wes' });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(n('tai_chat', "user='wes'"), 0); assert.equal(pdfCount('users', "id='u5'"), 0);
  const list = await call(boss, 'GET', '/api/admin/deletions'); assert.ok(list.data.audit.some(a => a.user === 'wes' && a.by === 'boss'));
});

test('the delete page has the signed-in section and still the e-mail route', async () => {
  const html = await (await fetch(h.url + '/delete-account')).text();
  assert.match(html, /id="self"/); assert.match(html, /delete-account\.js/); assert.match(html, /atrivedi2508@gmail\.com/); assert.match(html, /next online/);
});
