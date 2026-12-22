// API-level lock-out / data-loss / privacy probes.  node --import ./cloud/test/hooks.mjs review-keys/api.mjs
import { h, L, V, PW, NEW, say, post, get, raw, login, person, company, saveCode, codeWorks, oldCopy, fake, resetToken } from './lib.mjs';
fake.useFakeMail(L);
const forgot = async email => { L.acctLimits = undefined; await post('/api/forgot', { email }); return resetToken(); };
const boss = await person('boss@example.com', { admin: true });

// A. two tabs / two devices migrating: who wins
{ const a = await person('a@example.com'); await company(a, 'A Co'); await oldCopy('a@example.com', a.dek);
  const c1 = (await login(a.username)).cookie, c2 = (await login(a.username)).cookie;
  const first = await saveCode(a, c1), second = await saveCode(a, c2);
  say('A', 'first save ' + first.status + ', second save ' + second.status + '; code from device 1 still works: ' + await codeWorks(a.username, first.code) + '; code from device 2: ' + await codeWorks(a.username, second.code)); }

// B. mistaken "I lost my recovery code": what is kept, can the old code reopen it
{ const b = await person('b@example.com'); const co = await company(b, 'B Bakery'); await oldCopy(b.username, b.dek);
  let c = (await login(b.username)).cookie; const saved = await saveCode(b, c);
  const t = await forgot(b.username); await post('/api/reset', { token: t, auth: await V.authFor(b.username, NEW) });
  const lg = await login(b.username, NEW); const nv = await V.newVault(NEW);
  const r = await post('/api/vault/restart', { old: await V.authFor(b.username, NEW), auth: await V.authFor(b.username, NEW), recAuth: await V.recAuthFor(b.username, nv.recovery), vault: nv.vault }, lg.cookie);
  const u = L.findUser(b.username), row = L.one('SELECT owner, keys FROM companies WHERE file=?', co.file);
  say('B', 'restart ' + r.status + '; company owner now "' + row.owner.replace(/:\d.*/, ':<stamp>') + '"; kept in setAside: ' + Object.keys(u.setAside[0]).join(','));
  const sa = u.setAside[0], dek = await V.unlockWithRecovery({ rec: sa.rec }, saved.code), priv = await V.openPrivate(dek, sa.priv);
  const ck = await V.unlockCompanyKey(priv, JSON.parse(row.keys).members[b.username].key);
  const text = await V.openBooks(ck, L.getBlob('books:' + co.file));
  say('B', 'old code + setAside record + database opens the set-aside books: ' + text.includes('MADE UP PAYEE B Bakery'));
  say('B', 'old code still accepted by any screen/route: ' + await codeWorks(b.username, saved.code) + '; old PASSWORD wrap kept anywhere: ' + !!sa.pw);
  const eb = L.findUser(b.username); say('B', 'old books listed to the person: ' + L.listCompanies(eb).length); }

// C. forgot password, then remembers the old one: before pressing anything else
{ const c = await person('c@example.com'); await company(c, 'C Co'); await oldCopy(c.username, c.dek);
  await saveCode(c, (await login(c.username)).cookie);
  const t = await forgot(c.username); await post('/api/reset', { token: t, auth: await V.authFor(c.username, NEW) });
  const u = L.findUser(c.username); let oldOpens = false; try { await V.unlockWithPassword(u.vault, PW); oldOpens = true; } catch (e) {}
  say('C', 'after reset the OLD password still opens the stored wrap: ' + oldOpens + ' (no screen offers it)');
  let fails = 0; for (let i = 0; i < 40; i++) { try { await V.unlockWithRecovery(u.vault, 'AAAAA-AAAAA-AAAAA-AAAAA-AAAAA'); } catch (e) { fails++; } }
  say('C', '40 wrong codes after reset (checked in the browser): ' + fails + ' refused, server lock: "' + L.lockedFor(c.username) + '"'); }

// D. shared company: e-mail-holder presses "lost code" for an invited member; owner browser re-hands the key
{ const own = await person('owner2@example.com'), acc = await person('acct@example.com');
  const co = await company(own, 'Shared Co'); await oldCopy(own.username, own.dek); await oldCopy(acc.username, acc.dek);
  const oc = (await login(own.username)).cookie, ac = (await login(acc.username)).cookie;
  const apk = await V.newPersonKeys(acc.dek); await post('/api/me/keys', apk, ac);
  await post('/api/share/add', { file: co.file, username: acc.username, role: 'edit', key: await V.lockCompanyKeyFor(apk.pub, co.ck) }, oc);
  await saveCode(own, oc); await saveCode(acc, ac);
  // somebody who can read the e-mail (the website sends it from the site owner's mailbox), never knew password or code
  const t = await forgot(acc.username); await post('/api/reset', { token: t, auth: await V.authFor(acc.username, 'attacker password 1') });
  const lg = await login(acc.username, 'attacker password 1'), nv = await V.newVault('attacker password 1');
  await post('/api/vault/restart', { old: await V.authFor(acc.username, 'attacker password 1'), auth: await V.authFor(acc.username, 'attacker password 1'), recAuth: await V.recAuthFor(acc.username, nv.recovery), vault: nv.vault }, lg.cookie);
  const lg2 = await login(acc.username, 'attacker password 1'), pk = await V.newPersonKeys(nv.dek); await post('/api/me/keys', pk, lg2.cookie);
  const pend = (await get('/api/share/pending', oc)).data.pending;
  say('D', 'owner browser is offered to re-hand the key automatically: ' + JSON.stringify(pend.map(p => p.username)));
  await post('/api/share/add', { file: co.file, username: acc.username, role: 'edit', key: await V.lockCompanyKeyFor(pk.pub, co.ck) }, oc);   // bridge.js finishPending() does this silently
  const mine = (await get('/api/companies', lg2.cookie)).data.list.find(x => x.file === co.file);
  const text = await V.openBooks(await V.unlockCompanyKey(await V.openPrivate(nv.dek, pk.priv), mine.key), (await get('/api/books?file=' + co.file, lg2.cookie)).data.text);
  say('D', 'e-mail holder reads the shared company without password or recovery code: ' + text.includes('MADE UP PAYEE Shared Co')); }

// E. sign-in name change: what happens to the saved code before the new one is shown
{ const e = await person('emil', { email: 'emil@example.com' }); await company(e, 'E Co'); await oldCopy('emil', e.dek);
  let c = (await login('emil')).cookie; const s = await saveCode(e, c);
  const nr = await V.newRecovery(e.dek), em = 'emil@example.com';
  const r = await post('/api/me/rename', { email: em, auth: await V.authFor('emil', PW), newAuth: await V.authFor(em, PW), recAuth: await V.recAuthFor(em, nr.recovery), vaultRec: nr.rec }, c);
  const u = L.findUser(em); let saved = false; try { await V.unlockWithRecovery(u.vault, s.code); saved = true; } catch (x) {}
  say('E', 'rename ' + r.status + '; saved code still opens: ' + saved + '; new code was never shown; noCopy now ' + !!u.noCopy + ', escrow ' + !!u.escrow); }

// F. missing / corrupt old copy
{ const f = await person('f@example.com'); await company(f, 'F Co'); await oldCopy(f.username, f.dek);
  const u = L.findUser(f.username); u.escrow.ct = Buffer.from('garbage garbage garbage garbage garbage garbage!').toString('base64'); L.saveUser(u);
  const t = await forgot(f.username); const chk = (await post('/api/reset/check', { token: t })).data;
  say('F', 'corrupt copy: dek=' + chk.dek + ' needsRecoveryCode=' + chk.needsRecoveryCode + ' (false = no warning on the reset screen)');
  const lg = await login(f.username); say('F', 'corrupt copy, ordinary sign-in still asks to save a code: ' + lg.data.needsCode + '; save -> ' + (await saveCode(f, lg.cookie)).status); }

// G. no-books login keeps its old copy for ever; owner count does not include it
{ const g = await person('cashier@example.com', { apps: { pos: true } }); await oldCopy(g.username, g.dek);
  const lg = await login(g.username); const n = (await get('/api/admin/users', (await login(boss.username)).cookie)).data.waitingForCode;
  say('G', 'login without books: needsCode ' + lg.data.needsCode + ', old copy kept ' + !!L.findUser(g.username).escrow + ', counted as waiting by owner screen: (waiting=' + n + ')'); }

// H. new store-only owner (no books, no old copy) forgets the password: the store key
{ const s = await person('store@example.com', { apps: { pos: true } });
  const pk = await V.newPersonKeys(s.dek); await post('/api/me/keys', pk, (await login(s.username)).cookie);
  L.sql.exec("INSERT INTO stores(id,name,owner,created,dev_hash,seen) VALUES('st1','Sample',?,1,'x',1)", s.username);
  L.sql.exec("INSERT INTO store_members(store_id,user,role,wrapped,added_by,created) VALUES('st1',?,'owner','OLDWRAP',?,1)", s.username, s.username);
  const t = await forgot(s.username); await post('/api/reset', { token: t, auth: await V.authFor(s.username, NEW) });
  const lg = await login(s.username, NEW), nv = await V.newVault(NEW);
  await post('/api/vault/restart', { old: await V.authFor(s.username, NEW), auth: await V.authFor(s.username, NEW), recAuth: await V.recAuthFor(s.username, nv.recovery), vault: nv.vault }, lg.cookie);
  say('H', 'store-only owner after reset: noBooks ' + lg.data.noBooks + '; store_members.wrapped still = ' + L.one("SELECT wrapped FROM store_members WHERE store_id='st1'").wrapped + ' (locked to the thrown-away key, and not null so the store PC never re-wraps)'); }
h.close(); process.exit(0);
