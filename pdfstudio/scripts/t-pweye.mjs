// The show / hide password button has ONE source, cloud/site/pweye.js. PdfStudio's copies (desktop, web, signing page) are made
// by build.mjs and must be identical; every PdfStudio page that has a password box must load it. No browser needed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const source = fs.readFileSync(path.join(root, '../cloud/site/pweye.js'));

execFileSync(process.execPath, ['build.mjs'], { cwd: root, stdio: 'ignore' });
for (const f of ['dist/renderer/pweye.js', 'dist-web/app/pweye.js', 'dist-web/app/signer/pweye.js'])
  assert.ok(source.equals(fs.readFileSync(path.join(root, f))), f + ' is not the same as cloud/site/pweye.js');
for (const d of ['src', 'worker'])
  assert.ok(!fs.readdirSync(path.join(root, d), { recursive: true }).some((f) => path.basename(String(f)) === 'pweye.js'), 'a second source copy of pweye.js in ' + d);

for (const f of ['dist/renderer/index.html', 'dist-web/app/index.html', 'dist-web/app/signer/index.html'])
  assert.match(read(f), /<script src="pweye\.js" defer><\/script>/, f);
for (const f of ['worker/app-login.html', 'worker/join.html', 'worker/admin.html'])
  assert.match(read(f), /<script src="\/pweye\.js" defer><\/script>/, f);
// any other worker page that gets a password box later must load it too
for (const f of fs.readdirSync(path.join(root, 'worker')).filter((n) => /\.(html|js)$/.test(n)))
  if (/type=["']password["']/.test(read('worker/' + f))) assert.match(read('worker/' + f), /src="\/pweye\.js"/, f + ' has a password box but no eye button');
// the signing page may only fetch the files the Worker lists
assert.match(read('worker/index.js'), /signer\\\.css\|pweye\\\.js/);
console.log('ok - show/hide password button: identical copies, loaded by every page with a password box');
