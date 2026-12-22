// The phone layout's rules (document list, scanned page list, file names, tool sheets, inside-the-app detection). No browser needed.
//   node scripts/t-phone-logic.mjs
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'phone-')), 'logic.mjs');
await esbuild.build({ entryPoints: [path.join(here, '../src/renderer/mobile-logic.ts')], outfile: out, bundle: true, format: 'esm', platform: 'node' });
const m = await import(pathToFileURL(out).href);

let fails = 0;
const check = (name, ok, info = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (info ? '  ' + info : '')); if (!ok) fails++; };
const same = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a));

// file names
same('scan name, afternoon', m.scanName('Scan', new Date(2026, 11, 21, 15, 15)), 'Scan 2026-12-21 3.15 PM.pdf');
same('scan name, just after midnight', m.scanName('Scan', new Date(2026, 0, 2, 0, 5)), 'Scan 2026-01-02 12.05 AM.pdf');
same('scan name, noon, photos', m.scanName('Photos', new Date(2026, 0, 2, 12, 0)), 'Photos 2026-01-02 12.00 PM.pdf');
same('typed name gets .pdf once', [m.pdfName(' Lease '), m.pdfName('Lease.PDF'), m.pdfName('a/b:c'), m.pdfName('  '), m.pdfName('.pdf')], ['Lease.pdf', 'Lease.pdf', 'a_b_c.pdf', '', '']);
same('a second scan in the same minute keeps its own name', m.uniqueName('Scan.pdf', ['scan.pdf', 'Scan (2).pdf']), 'Scan (3).pdf');
same('a free name is left alone', m.uniqueName('New.pdf', ['Scan.pdf']), 'New.pdf');

// document list
const docs = [
  { name: 'b10.pdf', time: 1, size: 5, source: 'device' },
  { name: 'b2.pdf', time: 3, size: 9, source: 'scan', starred: true },
  { name: 'Sample lease.pdf', time: 2, size: 1, source: 'cloud' },
];
const names = (f, q, s) => m.listDocs(docs, f, q, s).map((d) => d.name);
same('recent: newest first', names('recent', '', 'new'), ['b2.pdf', 'Sample lease.pdf', 'b10.pdf']);
same('by name, numbers in order', names('recent', '', 'name'), ['b2.pdf', 'b10.pdf', 'Sample lease.pdf']);
same('by size', names('recent', '', 'size'), ['b2.pdf', 'b10.pdf', 'Sample lease.pdf']);
same('starred only', names('starred', '', 'new'), ['b2.pdf']);
same('on this phone leaves cloud files out', names('device', '', 'new'), ['b2.pdf', 'b10.pdf']);
same('search ignores case', names('recent', 'LEASE', 'new'), ['Sample lease.pdf']);
same('sorting does not change the stored list', docs.map((d) => d.name), ['b10.pdf', 'b2.pdf', 'Sample lease.pdf']);
same('row text', m.metaLine('Today', 2, '86.0 KB'), 'Today · 2 pages · 86.0 KB');
same('row text: one page, unknown pages', [m.metaLine('Today', 1, '1 KB'), m.metaLine('Today', undefined, '1 KB')], ['Today · 1 page · 1 KB', 'Today · 1 KB']);

// scanned page list
const p = ['a', 'b', 'c', 'd'];
same('add at the end', m.insertItem(p, 'e'), ['a', 'b', 'c', 'd', 'e']);
same('retake puts the new page in the same place', m.insertItem(m.removeItem(p, 1), 'B', 1), ['a', 'B', 'c', 'd']);
same('delete', m.removeItem(p, 0), ['b', 'c', 'd']);
same('move later', m.moveItems(p, [0], 3), ['b', 'c', 'a', 'd']);
same('move to the end', m.moveItems(p, [1], 4), ['a', 'c', 'd', 'b']);
same('move earlier', m.moveItems(p, [3], 0), ['d', 'a', 'b', 'c']);
same('the old list is unchanged', p, ['a', 'b', 'c', 'd']);
same('rotate swaps the sides', m.turnedSize(3, 4), { w: 4, h: 3 });

// tool sheets: every desktop toolbar button has a home on a phone
const html = fs.readFileSync(path.join(here, '../src/renderer/index.html'), 'utf8');
const toolbar = html.slice(html.indexOf('<div id="toolbar">'), html.indexOf('id="tbMore"'));
const desktop = [...toolbar.matchAll(/data-(?:action|tool)="(\w+)"/g)].map((x) => x[1]);
const inSheets = new Set(Object.values(m.DOC_SHEETS).flat().flatMap((g) => g.items.map((i) => i.id)));
const lost = desktop.filter((id) => !inSheets.has(id === 'sign' ? 'signature' : id) && !m.DOC_ELSEWHERE[id]);
check('toolbar read from index.html', desktop.length > 30, String(desktop.length));
same('no toolbar feature is unreachable on a phone', lost, []);
const icons = fs.readFileSync(path.join(here, '../src/renderer/icons.ts'), 'utf8');
const missing = [...Object.values(m.DOC_SHEETS).flat(), ...m.HOME_TOOLS].flatMap((g) => g.items).filter((i) => !new RegExp(`^\\s*${i.icon}:`, 'm').test(icons)).map((i) => i.icon);
same('every tile has an icon', missing, []);
for (const [k, groups] of Object.entries(m.DOC_SHEETS)) {
  const ids = groups.flatMap((g) => g.items.map((i) => i.id));
  check(`sheet "${k}" has no tile twice`, new Set(ids).size === ids.length, ids.join(','));
}

// inside the Trivedi app
const env = (o) => m.isInApp({ search: '', userAgent: 'Mozilla/5.0', hasTrivediApp: false, ...o });
check('a normal browser is not in-app', !env({}));
check('?inapp=1', env({ search: '?inapp=1' }));
check('TrivediApp user agent', env({ userAgent: 'Mobile/15E148 TrivediApp/1.0.0 PdfStudioIOS/1.0.0' }));
check('window.trivediApp', env({ hasTrivediApp: true }));
check('remembered for the session', env({ remembered: true }));
check('?inapp=0 is not', !env({ search: '?inapp=0' }));

// Organize pages: two cards side by side on phones
same('card width for 2 per row at 360 / 390 / 430', [360, 390, 430].map(m.phoneCardWidth), [145, 160, 180]);
check('two cards and their gaps fit, three do not', [360, 375, 390, 412, 430].every((w) => { const c = m.phoneCardWidth(w) + 20; return 2 * c + 30 <= w && 3 * c + 40 > w; }));
check('a wide screen does not get giant cards', m.phoneCardWidth(800) === 180);
const px = (dark, total) => { const a = []; for (let i = 0; i < total * 4; i++) a.push(255, 255, 255, 255); for (let i = 0; i < dark * 4; i++) a.fill(40, i * 4, i * 4 + 3); return a; };
check('a text page is darkened, a picture page is left alone', m.mostlyPaper(px(5, 100)) === true && m.mostlyPaper(px(60, 100)) === false && m.mostlyPaper([]) === false);
check('the document menu has Share', m.DOC_SHEETS.file[0].items.some((i) => i.id === 'share'));

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
