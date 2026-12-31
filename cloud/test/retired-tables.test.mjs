// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/retired-tables.test.mjs
// The one-time clean-up (cloud/src/retired.js): a database that still has the removed booking program's ten tables loses exactly those,
// at the next start of the Ledger object. Every other row stays. All data here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';
import { makeCtx } from './stubs.mjs';

const GONE = ['ff_co', 'ff_member', 'ff_branch', 'ff_party', 'ff_lr', 'ff_ls', 'ff_inv', 'ff_cash', 'ff_seq', 'ff_log'];
// the columns do not matter to a drop; most had AUTOINCREMENT ids, so their counters are covered too
const NOID = ['ff_member', 'ff_seq'];

test('start erases the ten old tables once, and nothing else', async () => {
  const { Ledger } = await import('../src/index.js');
  const ctx = makeCtx(), env = {};
  const L = new Ledger(ctx, env);
  const q = (s, ...p) => L.sql.exec(s, ...p);
  for (const t of GONE) {
    q('CREATE TABLE ' + t + (NOID.includes(t) ? '(co INTEGER, note TEXT)' : '(id INTEGER PRIMARY KEY AUTOINCREMENT, co INTEGER, note TEXT)'));
    q('INSERT INTO ' + t + '(co,note) VALUES(1,?)', 'made up ' + t);
  }
  // Ledger Desk, Store POS, Back Office and account data
  q("INSERT INTO companies(file,owner,keys) VALUES('c-1.json','olga','{}')"); q("INSERT INTO blobs(name,n,data) VALUES('books:c-1.json',0,'locked')");
  q("INSERT INTO stores(id,name,owner,created) VALUES('st1','Sample Store','olga',1)"); q("INSERT INTO store_members(store_id,user,role,wrapped,created) VALUES('st1','olga','owner','w',1)");
  q("INSERT INTO bo_place(id,name,data) VALUES(4,'Sample Inn','{}')"); q("INSERT INTO bo_entry(place,day,kind,payee,amount,by,at) VALUES(4,'2026-12-20','people','Pat',500,'olga',1)");
  L.saveUser({ username: 'olga', apps: { books: true, pos: true, fly: true } });
  L.saveUser({ username: 'mina', apps: { books: true, fly: false } });
  L.saveUser({ username: 'pat' });

  const tables = () => L.rows("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map(t => t.name);
  const rowsOf = t => L.rows('SELECT * FROM "' + t + '"').map(r => JSON.stringify(r)).sort();
  const before = {}; for (const t of tables()) before[t] = rowsOf(t);
  const seqBefore = L.rows('SELECT name, seq FROM sqlite_sequence ORDER BY name');

  new Ledger(ctx, env);   // the next start
  assert.deepEqual(tables(), Object.keys(before).filter(t => !GONE.includes(t)), 'exactly the ten are gone');
  for (const t of tables()) {
    if (t === 'users' || t === 'log') continue;
    assert.deepEqual(rowsOf(t), before[t], t);
  }
  assert.deepEqual(L.rows('SELECT name, seq FROM sqlite_sequence ORDER BY name').filter(r => r.name !== 'log'), seqBefore.filter(r => !GONE.includes(r.name) && r.name !== 'log'));
  // the logins: only the old switch is gone
  assert.deepEqual(L.findUser('olga'), { username: 'olga', apps: { books: true, pos: true } });
  assert.deepEqual(L.findUser('mina'), { username: 'mina', apps: { books: true } });
  assert.deepEqual(L.findUser('pat'), { username: 'pat' });
  // one line in the log, with no names in it
  const added = rowsOf('log').filter(r => !before.log.includes(r)).map(r => JSON.parse(r).line);
  assert.equal(added.length, 1); assert.doesNotMatch(added[0], /olga|mina|pat|Sample/);

  // again: harmless, and silent
  const after = {}; for (const t of tables()) after[t] = rowsOf(t);
  new Ledger(ctx, env);
  for (const t of tables()) assert.deepEqual(rowsOf(t), after[t], t);
});

test('a new database never has the old tables, and the clean-up does nothing', async () => {
  const { Ledger } = await import('../src/index.js');
  const L = new Ledger(makeCtx(), {});
  assert.equal(L.rows("SELECT name FROM sqlite_master WHERE name LIKE 'ff!_%' ESCAPE '!'").length, 0);
  assert.equal(L.rows("SELECT * FROM log WHERE line LIKE 'one-time clean-up%'").length, 0);
});
