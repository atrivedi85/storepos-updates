import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Files, rootProblem } = require('../lib/files.js');
const { pdfText } = require('../lib/pdftext.js');

const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));
// A temp folder "Downloads" with a few files; the AI is a list of actions; `answers` says what the person presses at each question.
function setup(actions, o = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tai-files-')), dl = path.join(base, 'Downloads');
  fs.mkdirSync(dl); fs.writeFileSync(path.join(dl, 'a.jpg'), 'img-a'); fs.writeFileSync(path.join(dl, 'b.pdf'), 'pdf-b'); fs.writeFileSync(path.join(dl, 'notes.txt'), 'hello notes');
  for (const f of (o.extra || [])) { fs.mkdirSync(path.dirname(path.join(dl, f)), { recursive: true }); fs.writeFileSync(path.join(dl, f), 'x'); }
  const events = [], bodies = [], trashed = []; let i = 0;
  const net = { step: async b => { bodies.push(JSON.parse(JSON.stringify(b))); return 'id' + (i++); }, read: async id => ({ done: true, action: actions[Number(id.slice(2))] }) };
  const roots = [dl].concat(o.moreRoots || []);
  const f = new Files({ task: 'sort my downloads', taskId: 'T', roots, net, emit: e => { events.push(e); if (e.type === 'confirm' || e.type === 'ask') setImmediate(() => f.reply(o.answer ? o.answer(e) : { yes: true })); }, sleep: async () => {},
    trash: async p => { trashed.push(p); fs.rmSync(p, { recursive: true, force: true }); }, maxSteps: o.maxSteps });
  return { f, base, dl, events, bodies, trashed };
}
const ls = d => fs.readdirSync(d).sort();

test('the AI sees the chosen folder and nothing else; paths start with the folder name', async () => {
  const t = setup([{ do: 'done', answer: 'ok' }]);
  fs.mkdirSync(path.join(t.base, 'Secret')); fs.writeFileSync(path.join(t.base, 'Secret', 'x.txt'), 'no');
  await t.f.run();
  const b = t.bodies[0]; assert.deepEqual(b.roots, [{ name: 'Downloads', path: 'Downloads' }]);
  assert.deepEqual(b.listing.map(x => x.path).sort(), ['Downloads/a.jpg', 'Downloads/b.pdf', 'Downloads/notes.txt']);
  assert.equal(b.listing.find(x => x.path === 'Downloads/a.jpg').kind, 'image'); assert.match(b.listing[0].modified, /^\d{4}-\d\d-\d\d$/);
  assert.equal(t.events.at(-1).type, 'done');
});

test('only inside the chosen folder: .., full paths, other folders and links out are refused and nothing moves', async () => {
  const t = setup([{ do: 'move', from: 'Downloads/a.jpg', to: '../evil.jpg' }, { do: 'move', from: 'Downloads/a.jpg', to: 'C:\\Windows\\a.jpg' }, { do: 'move', from: 'Downloads/a.jpg', to: '/tmp/zz.jpg' },
    { do: 'move', from: 'Other/a.jpg', to: 'Downloads/z.jpg' }, { do: 'read', path: '../x' }, { do: 'delete', path: 'Downloads' }, { do: 'move', from: 'Downloads', to: 'Downloads/sub' }, { do: 'done' }]);
  fs.symlinkSync(t.base, path.join(t.dl, 'link'), 'dir');
  t.f.maxSteps = 12;
  await t.f.run();
  assert.ok(ls(t.dl).includes('a.jpg')); assert.ok(!fs.existsSync(path.join(t.base, 'evil.jpg')));
  const h = t.bodies.at(-1).history; assert.equal(h.length, 7); assert.ok(h.every(x => /did not work/.test(x.result)), JSON.stringify(h.map(x => x.result)));
  assert.ok(!t.events.some(e => e.type === 'confirm'), 'nothing was even offered');
  // a link inside the folder that leads outside is refused too
  const t2 = setup([{ do: 'move', from: 'Downloads/a.jpg', to: 'Downloads/link/evil.jpg' }, { do: 'done' }]); fs.symlinkSync(t2.base, path.join(t2.dl, 'link'), 'dir');
  await t2.f.run(); assert.ok(!fs.existsSync(path.join(t2.base, 'evil.jpg'))); assert.match(t2.bodies[1].history[0].result, /did not work/);
});

test('system folders cannot be chosen (Windows and other rules)', () => {
  const env = { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', ProgramData: 'C:\\ProgramData' };
  const w = p => rootProblem(p, { platform: 'win32', home: 'C:\\Users\\Bob', env });
  for (const bad of ['C:\\Windows', 'C:\\Windows\\System32', 'c:\\windows', 'C:\\Program Files', 'C:\\Program Files\\App', 'C:\\Program Files (x86)\\X', 'C:\\ProgramData', 'C:\\', 'D:\\', 'C:\\Users', 'C:\\Users\\Bob', 'C:\\Users\\Bob\\',
    'C:\\Users\\Bob\\AppData', 'C:\\Users\\Bob\\AppData\\Roaming\\X', 'C:\\Users\\Bob\\appdata\\local\\Temp', 'C:\\$Recycle.Bin', 'relative\\path', '']) assert.match(w(bad) || '', /may not|not a folder/, bad);
  for (const good of ['C:\\Users\\Bob\\Downloads', 'C:\\Users\\Bob\\Documents\\Invoices', 'D:\\Photos', 'C:\\Users\\Bob\\Desktop']) assert.equal(w(good), null, good);
  assert.match(rootProblem('/etc', { platform: 'linux', home: '/home/bob' }), /may not/); assert.match(rootProblem('/home/bob', { platform: 'linux', home: '/home/bob' }), /may not/); assert.match(rootProblem('/', { platform: 'linux', home: '/home/bob' }), /may not/);
  assert.equal(rootProblem('/home/bob/Downloads', { platform: 'linux', home: '/home/bob' }), null);
});

test('a move asks first; No leaves it; Yes moves; a name that is taken gets " (2)" (never overwrites)', async () => {
  let n = 0;
  const t = setup([{ do: 'move', from: 'Downloads/a.jpg', to: 'Downloads/Pictures/a.jpg', say: 'Put the photo away' }, { do: 'move', from: 'Downloads/b.pdf', to: 'Downloads/Pictures/a.jpg' },
    { do: 'move', from: 'Downloads/notes.txt', to: 'Downloads/Pictures/' }, { do: 'done' }], { answer: () => ({ yes: ++n !== 1 }) });
  await t.f.run();
  const c = t.events.filter(e => e.type === 'confirm'); assert.equal(c.length, 3); assert.equal(c[0].kind, 'move'); assert.match(c[0].label, /Downloads\/a\.jpg/);
  assert.ok(fs.existsSync(path.join(t.dl, 'a.jpg')), 'first was refused');
  assert.equal(fs.readFileSync(path.join(t.dl, 'Pictures', 'a.jpg'), 'utf8'), 'pdf-b', 'second moved in');
  assert.deepEqual(ls(path.join(t.dl, 'Pictures')), ['a.jpg', 'notes.txt']);
  // now a name clash
  const t2 = setup([{ do: 'move', from: 'Downloads/a.jpg', to: 'Downloads/b.pdf' }, { do: 'done' }]); await t2.f.run();
  assert.equal(fs.readFileSync(path.join(t2.dl, 'b.pdf'), 'utf8'), 'pdf-b'); assert.equal(fs.readFileSync(path.join(t2.dl, 'b (2).pdf'), 'utf8'), 'img-a');
});

test('rename keeps the folder, never overwrites, and refuses bad names', async () => {
  const t = setup([{ do: 'rename', path: 'Downloads/a.jpg', name: 'notes.txt' }, { do: 'rename', path: 'Downloads/b.pdf', name: '../x.pdf' }, { do: 'rename', path: 'Downloads/b.pdf', name: 'Invoice 1.pdf' }, { do: 'done' }]);
  await t.f.run();
  assert.deepEqual(ls(t.dl), ['Invoice 1.pdf', 'notes (2).txt', 'notes.txt']); assert.match(t.bodies[2].history[1].result, /did not work/);
});

test('write makes a NEW text or CSV file, never overwrites, and refuses program files', async () => {
  const t = setup([{ do: 'write', path: 'Downloads/list.csv', content: 'name,size\na.jpg,5\n' }, { do: 'write', path: 'Downloads/notes.txt', content: 'OVERWRITE' }, { do: 'write', path: 'Downloads/run.bat', content: 'echo hi' }, { do: 'write', path: 'Downloads/é.csv', content: 'é,1' }, { do: 'done' }]);
  await t.f.run();
  assert.equal(fs.readFileSync(path.join(t.dl, 'list.csv'), 'utf8'), 'name,size\na.jpg,5\n'); assert.equal(fs.readFileSync(path.join(t.dl, 'notes.txt'), 'utf8'), 'hello notes');
  assert.equal(fs.readFileSync(path.join(t.dl, 'notes (2).txt'), 'utf8'), 'OVERWRITE'); assert.ok(!fs.existsSync(path.join(t.dl, 'run.bat')));
  assert.ok(fs.readFileSync(path.join(t.dl, 'é.csv'), 'utf8').startsWith('\uFEFF'), 'accents show right in Excel');
});

test('delete asks, goes to the trash function (Recycle Bin) and not rm', async () => {
  let n = 0;
  const t = setup([{ do: 'delete', path: 'Downloads/a.jpg' }, { do: 'delete', path: 'Downloads/b.pdf' }, { do: 'done' }], { answer: () => ({ yes: ++n === 2 }) });
  await t.f.run();
  assert.deepEqual(t.trashed, [path.join(t.dl, 'b.pdf')]); assert.ok(fs.existsSync(path.join(t.dl, 'a.jpg')));
  assert.equal(t.events.filter(e => e.type === 'confirm' && e.kind === 'delete').length, 2); assert.equal(t.events.at(-1).deleted, 1);
});

test('read: text, CSV and PDF text are shown to the AI; pictures say why not', async () => {
  const t = setup([{ do: 'read', path: 'Downloads/notes.txt' }, { do: 'read', path: 'Downloads/a.jpg' }, { do: 'done' }]);
  await t.f.run();
  assert.equal(t.bodies[1].open['Downloads/notes.txt'], 'hello notes'); assert.match(t.bodies[2].history[1].result, /Only text, CSV/);
  const stream = zlib.deflateSync(Buffer.from('BT /F1 12 Tf (Invoice number 42 \\(paid\\)) Tj ET BT [(Total)-400(due) 10 (: $9)] TJ ET'));
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode /Length ' + stream.length + ' >>\nstream\n'), stream, Buffer.from('\nendstream\nendobj\n')]);
  const txt = pdfText(pdf); assert.match(txt, /Invoice number 42 \(paid\)/); assert.match(txt, /Total due: \$9/);
  const t2 = setup([{ do: 'read', path: 'Downloads/inv.pdf' }, { do: 'read', path: 'Downloads/scan.pdf' }, { do: 'done' }]);
  fs.writeFileSync(path.join(t2.dl, 'inv.pdf'), pdf); fs.writeFileSync(path.join(t2.dl, 'scan.pdf'), '%PDF-1.4 no text');
  await t2.f.run(); assert.match(t2.bodies[1].open['Downloads/inv.pdf'], /Invoice number 42/); assert.match(t2.bodies[2].history[1].result, /No readable text/);
});

test('list looks deeper into a folder', async () => {
  const deep = Array.from({ length: 5 }, (_, i) => 'p/q/r/s/t/f' + i + '.txt');
  const t = setup([{ do: 'list', path: 'Downloads/p' }, { do: 'done' }], { extra: deep });
  await t.f.run();
  assert.ok(!t.bodies[0].listing.some(x => x.path.endsWith('f0.txt')), 'too deep at first'); assert.ok(t.bodies[1].listing.some(x => x.path === 'Downloads/p/q/r/s/t/f0.txt'));
});

test('a plan of many files asks ONCE, then does all of it; more than 20 single moves are refused', async () => {
  const names = Array.from({ length: 30 }, (_, i) => 'IMG_' + i + '.jpg');
  const steps = [{ do: 'mkdir', path: 'Downloads/Photos' }].concat(names.map(n => ({ do: 'move', from: 'Downloads/' + n, to: 'Downloads/Photos/' + n })));
  const t = setup([{ do: 'plan', steps, say: 'Put the photos together' }, { do: 'done', answer: 'Sorted.' }], { extra: names });
  await t.f.run();
  const c = t.events.filter(e => e.type === 'confirm'); assert.equal(c.length, 1); assert.equal(c[0].kind, 'plan'); assert.equal(c[0].count, 31); assert.equal(c[0].lines.length, 31);
  assert.equal(c[0].title, 'move 30 files, make 1 folder'); assert.match(c[0].lines[1], /^Move Downloads\/IMG_0\.jpg/);
  assert.equal(ls(path.join(t.dl, 'Photos')).length, 30); assert.equal(ls(t.dl).filter(x => x.startsWith('IMG_')).length, 0); assert.match(t.bodies[1].history[0].result, /30 of 31|31 of 31/);
  // a plan that reaches outside is refused before the person is even asked
  const t2 = setup([{ do: 'plan', steps: [{ do: 'move', from: 'Downloads/a.jpg', to: '../out.jpg' }] }, { do: 'done' }]); await t2.f.run();
  assert.ok(!t2.events.some(e => e.type === 'confirm')); assert.ok(fs.existsSync(path.join(t2.dl, 'a.jpg')));
  // "No" to a plan changes nothing
  const t3 = setup([{ do: 'plan', steps: [{ do: 'delete', path: 'Downloads/a.jpg' }] }, { do: 'done' }], { answer: () => ({ yes: false }) }); await t3.f.run();
  assert.ok(fs.existsSync(path.join(t3.dl, 'a.jpg'))); assert.equal(t3.trashed.length, 0);
  // single moves stop at 20
  const one = names.map(n => ({ do: 'move', from: 'Downloads/' + n, to: 'Downloads/X/' + n })).concat([{ do: 'done' }]);
  const t4 = setup(one, { extra: names }); await t4.f.run();
  assert.equal(ls(path.join(t4.dl, 'X')).length, 20); assert.match(t4.bodies.at(-1).history.at(-1).result, /ONE "plan"/);
});

test('"Put everything back" undoes moves, renames, copies, new files and new folders; deleted files stay in the Recycle Bin', async () => {
  const t = setup([{ do: 'mkdir', path: 'Downloads/Sorted/Pics' }, { do: 'move', from: 'Downloads/a.jpg', to: 'Downloads/Sorted/Pics/a.jpg' }, { do: 'rename', path: 'Downloads/b.pdf', name: 'Bill.pdf' },
    { do: 'copy', from: 'Downloads/notes.txt', to: 'Downloads/Sorted/notes copy.txt' }, { do: 'write', path: 'Downloads/list.csv', content: 'a' }, { do: 'plan', steps: [{ do: 'move', from: 'Downloads/notes.txt', to: 'Downloads/Sorted/n.txt' }] },
    { do: 'delete', path: 'Downloads/Bill.pdf' }, { do: 'done' }]);
  await t.f.run();
  assert.deepEqual(ls(t.dl), ['Sorted', 'list.csv']); assert.equal(t.f.changes(), 7);
  const r = t.f.undo();
  assert.equal(r.deleted, 1); assert.deepEqual(ls(t.dl), ['a.jpg', 'notes.txt']);   // b.pdf was trashed: not coming back from here
  assert.equal(fs.readFileSync(path.join(t.dl, 'a.jpg'), 'utf8'), 'img-a'); assert.equal(t.f.undo().restored, 0, 'only once');
  // a name that was taken in the meantime is not overwritten
  const t2 = setup([{ do: 'move', from: 'Downloads/a.jpg', to: 'Downloads/Z/a.jpg' }, { do: 'done' }]); await t2.f.run();
  fs.writeFileSync(path.join(t2.dl, 'a.jpg'), 'new one'); t2.f.undo();
  assert.equal(fs.readFileSync(path.join(t2.dl, 'a.jpg'), 'utf8'), 'new one'); assert.equal(fs.readFileSync(path.join(t2.dl, 'a (2).jpg'), 'utf8'), 'img-a');
});

test('two chosen folders; Stop ends the task; the step cap ends it with a plain message', async () => {
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'tai-files2-')), d2 = path.join(other, 'Downloads'); fs.mkdirSync(d2); fs.writeFileSync(path.join(d2, 'z.txt'), 'z');
  const t = setup([{ do: 'move', from: 'Downloads/a.jpg', to: 'Downloads (2)/a.jpg' }, { do: 'done' }], { moreRoots: [d2] });
  await t.f.run(); assert.deepEqual(t.bodies[0].roots.map(r => r.name), ['Downloads', 'Downloads (2)']); assert.ok(fs.existsSync(path.join(d2, 'a.jpg')));
  const s = setup(Array(5).fill({ do: 'list', path: 'Downloads' }), { maxSteps: 3 }); s.f.maxSteps = 3; await s.f.run(); assert.match(s.events.at(-1).say, /stopped after 3 steps/);
  const st = setup([{ do: 'move', from: 'Downloads/a.jpg', to: 'Downloads/Q/a.jpg' }, { do: 'done' }], { answer: () => new Promise(() => {}) });
  st.f.emit = ev => { st.events.push(ev); if (ev.type === 'confirm') setImmediate(() => st.f.stop()); };
  await st.f.run(); assert.equal(st.events.at(-1).type, 'stopped'); assert.ok(fs.existsSync(path.join(st.dl, 'a.jpg')));
});
