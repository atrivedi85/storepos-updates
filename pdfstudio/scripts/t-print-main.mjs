// Windows print handler (src/main/print.ts) without Electron: a fake window stands in for the hidden BrowserWindow.
// Checks: temp files are written, the page of pictures is right, Windows' print dialog would be asked for (not silent),
// and the temp folder is deleted afterwards in every case (printed, cancelled, failed, window could not load).
// Run: node scripts/t-print-main.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tpm-'));
await build({ entryPoints: [new URL('../src/main/print.ts', import.meta.url).pathname], outfile: path.join(out, 'print.mjs'), bundle: true, platform: 'node', format: 'esm' });
const { printPages } = await import(path.join(out, 'print.mjs'));

let n = 0;
const ok = (m) => { n++; console.log('  ok -', m); };
const mine = () => fs.readdirSync(os.tmpdir()).filter((d) => d.startsWith('pdfstudio-print-'));
const pages = [{ jpeg: new Uint8Array([0xff, 0xd8, 1, 2, 3]), wPt: 612, hPt: 792 }, { jpeg: new Uint8Array([0xff, 0xd8, 4]), wPt: 792, hPt: 612 }];
const mk = (behaviour) => {
  const seen = {};
  const deps = {
    tmpdir: os.tmpdir(), fs, join: path.join,
    createWindow: () => ({
      async loadFile(f) {
        if (behaviour === 'loadfail') throw new Error('cannot load');
        seen.dir = path.dirname(f); seen.files = fs.readdirSync(seen.dir).sort(); seen.html = fs.readFileSync(f, 'utf8');
      },
      print(opts, cb) { seen.opts = opts; if (behaviour === 'ok') cb(true, ''); else if (behaviour === 'cancel') cb(false, 'cancelled'); else cb(false, 'Printer is offline'); },
      destroy() { seen.destroyed = true; },
    }),
  };
  return { deps, seen };
};
const before = mine().length;

let t = mk('ok');
let r = await printPages(pages, t.deps);
assert.deepEqual(r, { ok: true });
assert.deepEqual(t.seen.files, ['page-1.jpg', 'page-2.jpg', 'print.html']); ok('temp folder got the 2 page pictures and print.html');
assert.equal((t.seen.html.match(/<img /g) || []).length, 2); assert.match(t.seen.html, /size: 792\.00pt 612\.00pt/); ok('page of pictures: 2 sheets, landscape size kept');
assert.equal(t.seen.opts.silent, false); assert.equal(t.seen.opts.margins.marginType, 'none'); ok("print dialog is shown (silent:false), no margins");
assert.ok(t.seen.destroyed); assert.ok(!fs.existsSync(t.seen.dir)); ok('hidden window closed, temp folder deleted after printing');

t = mk('cancel'); r = await printPages(pages, t.deps);
assert.equal(r.ok, false); assert.equal(r.cancelled, true); assert.ok(!fs.existsSync(t.seen.dir)); ok('cancelled: reported as cancelled, temp folder deleted');
t = mk('fail'); r = await printPages(pages, t.deps);
assert.equal(r.ok, false); assert.equal(r.error, 'Printer is offline'); assert.ok(!fs.existsSync(t.seen.dir)); ok('print error is passed back, temp folder deleted');
t = mk('loadfail'); r = await printPages(pages, t.deps);
assert.equal(r.ok, false); assert.ok(t.seen.destroyed); ok('window that cannot load: error, window closed');
r = await printPages([], mk('ok').deps); assert.equal(r.ok, false); ok('nothing to print is refused');
r = await printPages([{ jpeg: new Uint8Array(1), wPt: -5, hPt: 10 }], mk('ok').deps); assert.equal(r.ok, false); ok('bad page size refused');
assert.equal(mine().length, before); ok('no pdfstudio-print-* folders left in the temp folder');
fs.rmSync(out, { recursive: true, force: true });
console.log(`ALL OK: ${n} checks`);
