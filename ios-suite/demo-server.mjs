// The real website (this branch's files, the real Worker code) on this computer only, with a made-up person and made-up books, so the
// pictures ci.sh takes show what the owner will really see. Nothing touches trivedipos.com. Needs the "ws" package in /opt/npm-tools.
// Run (after `bash cloud/build-public.sh`):  QA_PLAIN_COOKIES=1 node --import ./cloud/test/hooks.mjs ios-suite/demo-server.mjs 8787
import { start } from '../cloud/test/harness.mjs';
globalThis.window = globalThis;
await import('../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'made up words 1';
const h = await start({ port: Number(process.argv[2] || 8787) });
await fetch(h.url + '/api/setup-needed');
const L = h.inst('ledger|main'), nv = await V.newVault(PW);
const u = { username: 'sam', name: 'Sam Sample', admin: true, email: 'sam@example.com', created: new Date().toISOString(), vault: nv.vault };
L.setPw(u, await V.authFor('sam', PW)); L.setRec(u, await V.recAuthFor('sam', nv.recovery)); L.saveUser(u);
console.log('ready ' + h.url);
