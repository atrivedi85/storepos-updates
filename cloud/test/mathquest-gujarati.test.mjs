// The Gujarati world of Kid Quest: words, steps, splitting words, and the saved progress.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read = f => fs.readFileSync(new URL('../site/math/' + f, import.meta.url), 'utf8');
const load = (f, name) => { const c = {}; c.globalThis = c; c.window = c; vm.createContext(c); vm.runInContext(read(f), c); return c[name]; };
const D = load('guj-data.js', 'MQGujData'), C = load('core.js', 'MQCore');
const plain = x => JSON.parse(JSON.stringify(x));
const all = [...D.CONSONANTS, ...D.VOWELS, ...D.NUMBERS, ...D.COLORS, ...D.TOPICS.flatMap(t => t.words)];

test('every item is in Gujarati letters, has a sound, and is in just one step', () => {
  for (const i of all) {
    assert.match(i.g, /^[\u0A80-\u0AFF\s?]+$/, i.id); assert.ok(i.t, i.id);
    if (i.kind === 'letter') assert.ok(/^[\u0A80-\u0AFF]+$/.test(i.word.g) && i.word.e && i.word.p, i.id);
    if (i.kind === 'word') assert.ok(i.e && i.p, i.id);
  }
  const steps = D.STEPS.flatMap(s => s.items);
  assert.equal(steps.length, all.length);
  assert.equal(new Set(D.STEPS.map(s => s.id)).size, D.STEPS.length);
  for (const s of D.STEPS) assert.ok(s.items.length >= 3 && s.items.length <= 12, s.id);
});
test('the picture-word really has the letter in it', () => {
  for (const l of [...D.CONSONANTS, ...D.VOWELS]) if (l.g !== 'અઃ') assert.ok(l.word.g.includes(l.g), l.g + ' ' + l.word.g);
});
test('words split into the pieces a child sees', () => {
  assert.deepEqual(plain(D.pieces('કમળ')), ['ક', 'મ', 'ળ']);
  assert.deepEqual(plain(D.pieces('ચકલી')), ['ચ', 'ક', 'લી']);
  assert.deepEqual(plain(D.pieces('દ્રાક્ષ')), ['દ્રા', 'ક્ષ']);
  for (const i of all) if (i.kind === 'word') assert.equal(D.pieces(i.g).join(''), i.g.replace(/[?\s]/g, ''));
});
test('wrong choices never match the right one', () => {
  for (const i of all) for (let n = 0; n < 30; n++) {
    const o = D.others(i, 3);
    assert.equal(o.length, 3, i.id);
    assert.equal(new Set([i, ...o].map(x => x.g)).size, 4, i.id);
    assert.equal(new Set([i, ...o].map(x => x.e || x.t)).size, 4, i.id + ' ' + o.map(x => x.e || x.t));
    if (i.p) assert.ok(o.every(x => x.p !== i.p));
  }
});
test('every drawn picture exists', () => {
  const A = load('guj-art.js', 'MQGujArt');
  for (const i of all) { const p = i.p || (i.word && i.word.p) || ''; if (p.startsWith && p.startsWith('art:')) { const f = A.pics[p.slice(4)]; assert.ok(f, p); assert.match(f(), /^<svg/); } }
});
test('Gujarati stars are saved, checked, and old saves still open', () => {
  const p = C.newPlayer('Maya', 7, 'x'); p.guj.stars['L1|trace'] = 3; p.guj.heat['l:ક'] = 2;
  const q = C.fixPlayer(plain(p)); assert.equal(q.guj.stars['L1|trace'], 3); assert.equal(q.guj.heat['l:ક'], 2);
  const old = plain(p); delete old.guj; assert.deepEqual(plain(C.fixPlayer(old).guj), { stars: {}, heat: {} });
  assert.equal(C.fixPlayer({ ...plain(p), guj: { stars: { 'L1|trace': 99 }, heat: 'x' } }).guj.stars['L1|trace'], 3);
});
test('the list of spoken clips and the voice folder match, and every clip is a real mp3', () => {
  const list = Object.keys(load('guj-voice.js', 'MQGujVoice')), dir = new URL('../site/math/voice/', import.meta.url);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  assert.deepEqual(files.slice().sort(), list.map(k => k + '.mp3').sort());
  const key = t => Array.from(t, c => c.codePointAt(0).toString(16)).join('-');
  const said = new Set([...[...D.CONSONANTS, ...D.VOWELS].flatMap(l => [l.g, l.word.g]), ...D.NUMBERS.map(n => n.word), ...D.COLORS.map(c => c.g), ...D.TOPICS.flatMap(t => t.words.map(w => w.g)), ...D.BARA.flatMap(b => D.SIGNS.map(s => b + s.m))].map(key));
  for (const k of list) assert.ok(said.has(k), k + ' is never said in the game');
  for (const f of files) { const b = fs.readFileSync(new URL(f, dir)); assert.ok(b.length > 200 && (b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)), f + ' is not an mp3'); }
});
