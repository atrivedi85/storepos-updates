// The eye on password boxes: Store POS carries its own copy of cloud/site/pweye.js (registers work offline).
// The copy must be identical, and every place that packages the register must take it along.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('Store POS copy of pweye.js is identical to cloud/site/pweye.js', () => {
  assert.equal(read('source/app/pweye.js'), read('cloud/site/pweye.js'),
    'Edit only cloud/site/pweye.js, then copy it to source/app/pweye.js (build_update.py does that)');
});

test('the register loads pweye.js and every build packages it', () => {
  assert.match(read('source/app/index.html'), /<script src="pweye\.js" defer><\/script>/);
  for (const f of ['source/tools/build_update.py', 'cloud/build-public.sh', '.github/workflows/windows.yml', '.github/workflows/android.yml', 'ios-storepos/project.yml'])
    assert.ok(read(f).includes('pweye.js'), f + ' must take pweye.js along');
});

test('PIN boxes typed at the counter have no eye', () => {
  for (const id of ['su_pin', 'su_pin2']) assert.match(read('source/app/index.html'), new RegExp('<input id="' + id + '" data-no-eye '));
});

test('the web back office sign-in box does not restyle the eye as one of its big buttons', () => {
  assert.ok(read('source/app/web-shim.js').includes('#webGate button:where(:not(.pw-eye)),'));
});
