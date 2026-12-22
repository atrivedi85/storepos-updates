// The shared rules of "Send for signature" (used by the desktop dialogs and the phone steps). No browser needed.
//   node scripts/t-esign-logic.mjs
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'esl-')), 'logic.mjs');
await esbuild.build({ entryPoints: [path.join(here, '../src/renderer/esign-logic.ts')], outfile: out, bundle: true, format: 'esm', platform: 'node' });
const m = await import(pathToFileURL(out).href);
let fails = 0;
const check = (n, ok, i = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (i ? '  ' + i : '')); if (!ok) fails++; };
const okMail = (e) => /^\S+@\S+\.\w+$/.test(e);
const s = (name, email, accessCode = '') => ({ name, email, accessCode, emailCode: false, orig: -1 });
const msg = (signers, copies = []) => m.peopleProblem(signers, copies, okMail)?.message || '';

check('rows are tidied and empty ones dropped', JSON.stringify(m.tidySigners([s(' Ann ', ' ANN@X.COM ', ' abcd '), s('', '')]).map((x) => [x.name, x.email, x.accessCode])) === '[["Ann","ann@x.com","abcd"]]');
check('nobody listed', msg([]) === 'Add at least one signer');
check('bad email', msg([s('Ann', 'nope')]) === 'Check the name and email for Ann');
check('same email twice', /listed twice/.test(msg([s('Ann', 'a@x.com'), s('Bob', 'a@x.com')])));
check('short access code', /at least 4/.test(msg([s('Ann', 'a@x.com', 'ab')])));
check('bad copy person is reported as a copy problem', m.peopleProblem([s('Ann', 'a@x.com')], [{ name: '', email: 'c@x.com' }], okMail).at === 'copies');
check('good people', m.peopleProblem([s('Ann', 'a@x.com', 'abcd')], [], okMail) === null);
const two = [{ name: 'Ann', email: 'a@x.com' }, { name: 'Bob', email: 'b@x.com' }];
check('no boxes', /at least one box/.test(m.fieldsProblem([], two)));
check('a person without a box is named', /^Bob has no boxes yet/.test(m.fieldsProblem([{ page: 0, signer: 0, kind: 'signature' }], two)));
check('a dropdown needs two choices', /two choices/.test(m.fieldsProblem([{ page: 0, signer: 0, kind: 'dropdown', options: ['One'] }], [two[0]])));
check('boxes ready', m.fieldsProblem([{ page: 0, signer: 0, kind: 'signature' }, { page: 0, signer: 1, kind: 'date' }], two) === null);
check('sender details', /real email/.test(m.detailsProblem('', 30, 'Sam', okMail)) && /3 and 90/.test(m.detailsProblem('s@x.com', 2, 'Sam', okMail)) && /3 and 90/.test(m.detailsProblem('s@x.com', 91, 'Sam', okMail)) && /your name/.test(m.detailsProblem('s@x.com', 30, '', okMail)) && m.detailsProblem('s@x.com', 3, 'Sam', okMail) === null);
console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
