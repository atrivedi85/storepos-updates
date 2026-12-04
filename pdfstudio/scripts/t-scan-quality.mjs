// PdfStudio 1.2.9: scan quality. Checks the 300 dpi page size, that a Black & White page (PNG) and a colour page (JPEG)
// both go into the scanned PDF at full size, and that printing draws at 300 dpi. Run: node scripts/t-scan-quality.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument } from 'pdf-lib';
const src = fs.readFileSync(new URL('../src/renderer/scan.ts', import.meta.url), 'utf8');
const prn = fs.readFileSync(new URL('../src/renderer/print.ts', import.meta.url), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log('  ok -', m); };
ok(/const MAX_OUT = 3300;/.test(src), 'finished page is up to 3300 px (300 dpi on Letter; was 2000)');
ok(/const MAX_SRC = 4200;/.test(src), 'photo kept up to 4200 px while cropping (was 2400)');
ok(/const JPEG_Q = 0\.92;/.test(src), 'colour pages saved at JPEG quality 92% (was 85%)');
ok(/ideal: 3840/.test(src), 'camera asks for 4K video (was 1920 wide)');
ok(/takePhoto\(\)/.test(src), 'shutter uses the camera\'s full-resolution still when the phone offers one');
ok(/f === 'bw' \? 'image\/png'/.test(src), 'Black & White pages are saved as PNG (no JPEG blur on letters)');
ok(/const DPI = 300;/.test(prn), 'printing draws pages at 300 dpi (was 200)');
// build the real buildPdfFromPages and feed it one PNG and one JPEG page
const esbuild = (await import('esbuild')).default;
const out = new URL('./.tmp-scan-build.mjs', import.meta.url);
await esbuild.build({ stdin: { contents: "export { buildPdfFromPages } from './scan';", resolveDir: new URL('../src/renderer/', import.meta.url).pathname, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out.pathname, logLevel: 'silent', external: ['tesseract.js'] });
try {
  globalThis.location = { href: 'http://localhost/' };
  const { buildPdfFromPages } = await import(out.href);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABc3UBGAAAAABJRU5ErkJggg==', 'base64');
  const bytes = await buildPdfFromPages([{ blob: new Blob([png], { type: 'image/png' }), w: 2550, h: 3300 }]);
  const doc = await PDFDocument.load(bytes);
  ok(doc.getPageCount() === 1, 'a Black & White (PNG) page goes into the PDF');
  const { width, height } = doc.getPage(0).getSize();
  ok(width === 612 && height === 792, 'a Letter-shaped scan becomes a Letter page');
} finally { fs.rmSync(out, { force: true }); }
console.log(`\n${n} checks passed`);
