import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const out = 'dist';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(`${out}/main`, { recursive: true });
fs.mkdirSync(`${out}/renderer`, { recursive: true });

await esbuild.build({
  entryPoints: ['src/main/main.ts'], outfile: `${out}/main/main.js`,
  bundle: true, platform: 'node', target: 'node22', external: ['electron', 'electron-updater'], sourcemap: true,
});
await esbuild.build({
  entryPoints: ['src/main/preload.ts'], outfile: `${out}/main/preload.js`,
  bundle: true, platform: 'node', target: 'node22', external: ['electron'], format: 'cjs',
});
await esbuild.build({
  entryPoints: ['src/renderer/app.ts'], outfile: `${out}/renderer/app.js`,
  bundle: true, platform: 'browser', target: 'chrome130', format: 'esm', sourcemap: true,
  loader: { '.svg': 'text' },
});

fs.copyFileSync('src/renderer/index.html', `${out}/renderer/index.html`);
fs.copyFileSync('src/renderer/styles.css', `${out}/renderer/styles.css`);
const pj = 'node_modules/pdfjs-dist';
fs.copyFileSync(`${pj}/build/pdf.worker.min.mjs`, `${out}/renderer/pdf.worker.min.mjs`);
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  if (fs.existsSync(`${pj}/${d}`)) fs.cpSync(`${pj}/${d}`, `${out}/renderer/${d}`, { recursive: true });
}
// ---- web build: same editor in a browser, served (behind login) by the Worker at /pdfstudio/app/ ----
const web = 'dist-web/app';
// The website runs on people's phones too: pdf.js's normal build needs the newest browsers (on an iPhone before iOS 26.2 no PDF
// would open), its "legacy" build carries what older ones are missing. The desktop app keeps the normal one.
const webPdfjs = { 'pdfjs-dist': 'pdfjs-dist/legacy/build/pdf.mjs' };
fs.rmSync('dist-web', { recursive: true, force: true });
fs.mkdirSync(web, { recursive: true });
await esbuild.build({
  entryPoints: ['src/web/entry.ts'], outfile: `${web}/app.js`,
  bundle: true, platform: 'browser', target: ['chrome130', 'safari16'], format: 'esm', sourcemap: false, minify: true,
  loader: { '.svg': 'text' },
  alias: webPdfjs,
});
// Web version only: put the shared Trivedi account button at the top-right (the desktop app has no website to ask)
fs.writeFileSync(`${web}/index.html`, fs.readFileSync('src/renderer/index.html', 'utf8')
  .replace('</header>', '<div id="acctSlot" style="margin-left:auto;display:flex;align-items:center"></div>\n  </header>')
  .replace('</body>', '<script src="/account-bar.js" defer></script>\n</body>'));
fs.copyFileSync('src/renderer/styles.css', `${web}/styles.css`);
fs.copyFileSync(`${pj}/legacy/build/pdf.worker.min.mjs`, `${web}/pdf.worker.min.mjs`);
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  if (fs.existsSync(`${pj}/${d}`)) fs.cpSync(`${pj}/${d}`, `${web}/${d}`, { recursive: true });
}
for (const target of [`${out}/renderer`, web]) {
  const ocr = path.join(target, 'ocr');
  fs.mkdirSync(ocr, { recursive: true });
  fs.copyFileSync('node_modules/tesseract.js/dist/worker.min.js', path.join(ocr, 'worker.min.js'));
  fs.copyFileSync('node_modules/tesseract.js/dist/worker.min.js.LICENSE.txt', path.join(ocr, 'worker.LICENSE.txt'));
  for (const file of fs.readdirSync('node_modules/tesseract.js-core').filter(f => f.endsWith('-lstm.wasm.js'))) {
    fs.copyFileSync(path.join('node_modules/tesseract.js-core', file), path.join(ocr, file));
  }
  fs.copyFileSync('node_modules/tesseract.js-core/LICENSE', path.join(ocr, 'core.LICENSE.txt'));
  fs.copyFileSync('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', path.join(ocr, 'eng.traineddata.gz'));
}
// password support (qpdf compiled to WebAssembly): loaded only when a protected PDF is opened or a password is set
for (const target of [`${out}/renderer`, web]) {
  fs.mkdirSync(path.join(target, 'qpdf'), { recursive: true });
  await esbuild.build({
    entryPoints: ['src/renderer/qpdf-glue.ts'], outfile: path.join(target, 'qpdf/qpdf-glue.js'),
    bundle: true, platform: 'browser', target: 'chrome110', format: 'esm', sourcemap: false, minify: true,
    external: ['fs', 'path', 'crypto'],
  });
  fs.copyFileSync('node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm', path.join(target, 'qpdf/qpdf.wasm'));
  fs.writeFileSync(path.join(target, 'qpdf/LICENSE.txt'), 'qpdf is Copyright (c) Jay Berkenbilt, Apache License 2.0 (https://github.com/qpdf/qpdf).\nThe WebAssembly build is from @neslinesli93/qpdf-wasm (ISC License).\n');
}
// public signing page (people sent a document to sign; no account): served by the Worker at /pdfstudio/s/<token>
fs.mkdirSync(`${web}/signer`, { recursive: true });
await esbuild.build({
  entryPoints: ['src/signer/signer.ts'], outfile: `${web}/signer/signer.js`,
  bundle: true, platform: 'browser', target: ['chrome110', 'safari16', 'firefox115'], format: 'esm', sourcemap: false, minify: true,
  loader: { '.svg': 'text' },
  alias: webPdfjs,
});
fs.copyFileSync('src/signer/index.html', `${web}/signer/index.html`);
fs.copyFileSync('src/signer/signer.css', `${web}/signer/signer.css`);
// show / hide password button: ONE source, cloud/site/pweye.js, copied here (the desktop app loads local files, so it needs its own).
// Never edit or commit a copy under pdfstudio/. scripts/t-pweye.mjs checks the copies are identical.
for (const target of [`${out}/renderer`, web, `${web}/signer`]) fs.copyFileSync('../cloud/site/pweye.js', `${target}/pweye.js`);
// speaking to Ask AI: the website's own recorder (cloud/site/speech.js), copied the same way
for (const target of [`${out}/renderer`, web]) fs.copyFileSync('../cloud/site/speech.js', `${target}/speech.js`);
fs.writeFileSync(`${web}/version.json`, JSON.stringify({ version: JSON.parse(fs.readFileSync('package.json', 'utf8')).version }));
console.log('build ok');
