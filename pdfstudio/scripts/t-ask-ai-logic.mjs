// "Ask AI", the rules without a screen: which pages are sent with a question, what the person is told was read,
// and the second check of what the AI asked to change. Made-up words only.
//   node scripts/t-ask-ai-logic.mjs
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ask-')), 'logic.mjs');
await esbuild.build({ entryPoints: [path.join(here, '../src/renderer/ask-logic.ts')], outfile: out, bundle: true, format: 'esm', platform: 'node' });
const m = await import(pathToFileURL(out).href);
let fails = 0;
const check = (n, ok, i = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (i ? '  ' + i : '')); if (!ok) fails++; };
const same = (n, a, b) => check(n, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a));
const nums = (p) => p.pages.map((x) => x.n);

same('pages said: list and range', m.pagesIn('rotate pages 2-4 and 7', 10, 1), [2, 3, 4, 7]);
same('pages said: last, first, this', m.pagesIn('compare the first page, this page and the last page', 9, 5), [1, 5, 9]);
same('a page that does not exist is ignored', m.pagesIn('delete page 12', 5, 1), []);

const short = ['Rent is $950.00 per month.', 'The deposit is due July 14, 2026.', ''];
let p = m.pickPages('Summarize this document', short, 1);
same('short document: all pages with words, the picture page named', [nums(p), p.scans, p.how], [[1, 2], [3], 'all']);
same('and said so', m.readLabel(p, 3), 'I read pages 1, 2 of 3. No words on page 3 (pictures).');
same('one page asked', nums(m.pickPages('Explain this page in simpler words', short, 2)), [2]);
same('turning a page reads nothing', nums(m.pickPages('rotate page 2', short, 1)), []);

const long = Array.from({ length: 80 }, (_, i) => `Filler text for sheet ${i + 1}. `.repeat(40));
long[61] += ' The warranty ends on March 3, 2027.';
p = m.pickPages('When does the warranty end?', long, 1);
check('long document: the page that has the words is picked', nums(p).includes(62) && p.how === 'match', String(nums(p)));
check('never more than the limits', p.pages.length <= m.LIMITS.pages && p.pages.reduce((s, x) => s + x.text.length, 0) <= m.LIMITS.chars);
check('says which pages were read', /^I read pages? .+ of 80 \(the ones that best match your words\)/.test(m.readLabel(p, 80)), m.readLabel(p, 80));
p = m.pickPages('Summarize this document', long, 1);
check('long summary: samples from first to last', p.how === 'spread' && nums(p)[0] === 1 && nums(p).at(-1) === 80 && p.pages.length <= 20, String(nums(p)));
check('and says they are samples', /samples from the whole document/.test(m.readLabel(p, 80)));

const c = { question: '', pageCount: 4, fields: [{ id: 1, type: 'text', options: [] }, { id: 2, type: 'check', options: [] }], files: [1] };
const run = (question, actions) => m.checkActions(actions, { ...c, question });
same('a change nobody asked for is dropped', run('Summarize this document', [{ kind: 'delete', pages: [1] }, { kind: 'sign', who: 'me' }]), []);
same('asked for: kept', run('delete page 2', [{ kind: 'delete', pages: [2] }]), [{ kind: 'delete', pages: [2] }]);
same('never all pages', run('delete everything', [{ kind: 'delete', pages: [1, 2, 3, 4] }]), []);
same('no page that does not exist', run('delete page 9', [{ kind: 'delete', pages: [9] }]), []);
same('unknown kinds are dropped', run('delete, print and e-mail', [{ kind: 'print' }, { kind: 'email', to: 'x' }, { kind: 'save' }, { kind: 'constructor' }]), []);
same('one page-order change per answer', run('delete page 1 and move page 2 to the start', [{ kind: 'delete', pages: [1] }, { kind: 'move', pages: [2], after: 0 }]), [{ kind: 'delete', pages: [1] }]);
same('form boxes: right type only', run('fill in my name', [{ kind: 'fill', fields: [{ field: 1, value: 'Pat Sample' }, { field: 2, value: 'yes' }, { field: 7, value: 'x' }] }]), [{ kind: 'fill', fields: [{ field: 1, value: 'Pat Sample' }] }]);

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
