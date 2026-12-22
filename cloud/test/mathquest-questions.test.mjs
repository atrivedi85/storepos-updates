// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/mathquest-questions.test.mjs
// Math Quest question maker (cloud/site/math/questions.js): every grade, skill and level, thousands of made questions.
// The answers are worked out again HERE from the numbers in q._p, with exact whole-number fractions, not with the game's code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const M = createRequire(import.meta.url)('../site/math/questions.js');
const EACH = 2000;

function seeded(seed) {   // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ---------- the test's own arithmetic ---------- */
const hcf = (a, b) => (b ? hcf(b, a % b) : Math.abs(a));
const F = (n, d = 1) => { assert.ok(Number.isSafeInteger(n) && Number.isSafeInteger(d) && d !== 0, `bad fraction ${n}/${d}`); const g = hcf(n, d) || 1, s = d < 0 ? -1 : 1; return { n: s * n / g, d: s * d / g }; };
const plus = (x, y) => F(x.n * y.d + y.n * x.d, x.d * y.d);
const minus = (x, y) => F(x.n * y.d - y.n * x.d, x.d * y.d);
const times = (x, y) => F(x.n * y.n, x.d * y.d);
const over = (x, y) => F(x.n * y.d, x.d * y.n);
const txt = x => (x.d === 1 ? String(x.n) : x.n + '/' + x.d);
const decimal = s => { const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s); assert.ok(m, 'not a tidy number: ' + s); const f = m[3] || ''; return F((m[1] ? -1 : 1) * Number(m[2] + f), 10 ** f.length); };
// what an option is worth, read strictly from how it is shown
function value(form, s) {
  if (form === 'int') { assert.match(s, /^\$?-?(\d{1,3}(,\d{3})+|\d+)$/); return txt(F(Number(s.replace(/[$,]/g, '')))); }
  if (form === 'cents') { assert.match(s, /^\d+¢$/); return String(parseInt(s, 10)); }
  if (form === 'dec') { assert.match(s, /^-?(0|[1-9]\d*)(\.\d*[1-9])?$/); return txt(decimal(s)); }
  if (form === 'frac') { assert.match(s, /^[1-9]\d*\/[1-9]\d*$/); const [n, d] = s.split('/').map(Number); return txt(F(n, d)); }
  if (form === 'time') { assert.match(s, /^([1-9]|1[0-2]):[0-5]\d$/); return s; }
  if (form === 'ratio') { assert.match(s, /^[1-9]\d*:[1-9]\d*$/); return s; }
  if (form === 'rem') { assert.match(s, /^\d+( R \d+)?$/); return s; }
  return s;
}
function order(expr) {   // + - * / and brackets
  const t = expr.match(/\d+|[-+*/()]/g); let i = 0;
  const atom = () => { if (t[i] === '(') { i++; const v = sum(); assert.equal(t[i++], ')'); return v; } return F(Number(t[i++])); };
  const term = () => { let v = atom(); while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? times(v, atom()) : over(v, atom()); return v; };
  const sum = () => { let v = term(); while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? plus(v, term()) : minus(v, term()); return v; };
  const v = sum(); assert.equal(i, t.length); return v;
}
const factorTest = { factor: (x, n) => x > 0 && n % x === 0, multiple: (x, n) => x > 0 && x % n === 0, whichParity: (x, n, p) => x % 2 === p.want };
const sign = c => (c < 0 ? '<' : c > 0 ? '>' : '=');
const commas = n => n.toLocaleString('en-US');
// is this option / answer string right for the numbers in p?
function right(p, s, q) {
  const v = () => value(p.form, s), eq = want => v() === txt(want);
  switch (p.k) {
    case 'add': return eq(F(p.a + p.b));
    case 'sub': return eq(F(p.a - p.b));
    case 'count': return eq(F(p.a + p.n));
    case 'missing': return eq(F(p.c - p.a));
    case 'tens': return eq(F(p.t * 10 + p.o));
    case 'tensOf': return eq(F(Math.floor(p.n / 10)));
    case 'onesOf': return eq(F(p.n % 10));
    case 'skip': return eq(F(p.start + 3 * p.step));
    case 'coins': return v() === String(p.have.reduce((t, [c, n]) => t + c * n, 0));
    case 'time': return s === p.h % 12 + (p.h % 12 ? 0 : 12) + ':' + String(p.m).padStart(2, '0');
    case 'parity': return s === (p.n % 2 ? 'odd' : 'even');
    case 'whichParity': case 'factor': case 'multiple': return factorTest[p.k](Number(s), p.n, p);
    case 'nthMultiple': return eq(F(p.m * p.i));
    case 'pair': assert.equal(p.n % p.f, 0); return eq(F(p.n / p.f));
    case 'mul': return eq(F(p.a * p.b));
    case 'div': assert.equal(p.a % p.b, 0); return eq(F(p.a / p.b));
    case 'divrem': { const whole = Math.floor(p.a / p.b), rest = p.a % p.b; return v() === (rest ? whole + ' R ' + rest : String(whole)); }
    case 'fracset': assert.equal(p.total % p.n, 0); return eq(F(p.total / p.n));
    case 'cmp': case 'fcmp': {
      const left = p.k === 'cmp' ? String(p.a) : p.a + '/' + p.b, rgt = p.k === 'cmp' ? String(p.b) : p.c + '/' + p.d;
      const truth = sign(p.k === 'cmp' ? p.a - p.b : p.a * p.d - p.c * p.b);
      if (q.type === 'type') return s === truth;
      const m = /^(\S+) ([<>=]) (\S+)$/.exec(s); assert.ok(m, s);
      const val = x => { const [n, d = 1] = x.split('/').map(Number); return n / d; };
      // every choice is a whole statement about the two things; work out if it is true
      const other = left === rgt ? String(Number(left) + 1) : left;   // equal numbers get one extra "3 = 4" choice
      assert.ok([left, rgt, other].includes(m[1]) && [left, rgt, other].includes(m[3]), s);
      return sign(val(m[1]) - val(m[3])) === m[2];
    }
    case 'round': return eq(F(Math.round(p.n / p.to) * p.to));
    case 'area': return eq(F(p.w * p.h));
    case 'perimeter': return eq(F(p.w + p.w + p.h + p.h));
    case 'side': assert.equal(p.area % p.w, 0); return eq(F(p.area / p.w));
    case 'equiv': return eq(over(times(F(p.n, p.d), F(p.to)), F(1)));
    case 'simplify': return s === txt(F(p.n, p.d));
    case 'digit': return eq(F(Math.floor(p.n / 10 ** p.place) % 10));
    case 'value': { const t = String(p.n), at = t.indexOf(String(p.digit)); assert.equal(t.lastIndexOf(String(p.digit)), at); return s === commas(p.digit * 10 ** (t.length - 1 - at)); }
    case 'dadd': return eq(plus(decimal(p.a), decimal(p.b)));
    case 'dsub': return eq(minus(decimal(p.a), decimal(p.b)));
    case 'dmul': return eq(times(decimal(p.a), decimal(p.b)));
    case 'fadd': case 'fsub': case 'fmul': {
      const op = { fadd: plus, fsub: minus, fmul: times }[p.k], want = op(F(p.a, p.b), F(p.c, p.d));
      return q.answer === s ? s === txt(want) : v() === txt(want);   // the right one must be in simplest form
    }
    case 'order': return eq(order(p.expr));
    case 'volume': return eq(F(p.l * p.w * p.h));
    case 'height': assert.equal(p.v % (p.l * p.w), 0); return eq(F(p.v / (p.l * p.w)));
    case 'rsimp': { const x = F(p.a, p.b); return s === x.n + ':' + x.d; }
    case 'requiv': return eq(over(F(p.b * p.to), F(p.a)));
    case 'rate': case 'price': assert.equal(p.total % p.n, 0); return s.replace('$', '') === String(p.total / p.n);
    case 'percent': return eq(F(p.base * p.p, 100));
    case 'eq': return eq({ plus: F(p.b - p.a), minus: F(p.b + p.a), times: F(p.b, p.a), over: F(p.b * p.a) }[p.op]);
    case 'pow': return eq(F(Array(p.e).fill(p.b).reduce((a, b) => a * b, 1)));
    case 'mean': return eq(F(p.list.reduce((a, b) => a + b, 0), p.list.length));
    default: throw new Error('no check written for ' + p.k);
  }
}
// biggest size of number allowed on a card, per grade
const LIMIT = { 1: 120, 2: 200, 3: 1000, 4: 10000000, 5: 10000, 6: 10000 };
const G1_WITHIN_20 = ['add20', 'sub20', 'missing'];

function oneQuestion(q, grade, skill, level, type, seen) {
  const where = () => `grade ${grade} ${skill} level ${level} ${type}: ${q.text} -> ${q.answer} ${JSON.stringify(q.options || '')}`;
  assert.equal(q.grade, grade); assert.equal(q.skill, skill); assert.equal(q.type, type);
  for (const k of ['text', 'speak', 'answer', 'how', 'hint']) assert.ok(typeof q[k] === 'string' && q[k].length, k + ' ' + where());
  for (const k of ['text', 'speak', 'answer', 'how', 'hint']) assert.doesNotMatch(q[k], /undefined|NaN|null|Infinity|\d\.\d{5,}|\[object/, where());
  assert.ok(q.text.length <= (grade <= 3 ? 60 : 90), 'text too long (' + q.text.length + ') ' + where());
  assert.doesNotMatch(q.speak, /[×÷□−=<>²³⁴⁵⁶¢$]|\d\/\d/, 'speak has signs: ' + q.speak);
  assert.ok(q.how.length <= 130, 'how too long: ' + q.how);
  // the hint never gives the answer away
  if (/\d/.test(q.answer)) assert.doesNotMatch(q.hint, /\d/, q.hint);
  else assert.ok(!q.hint.toLowerCase().split(/\W+/).includes(q.answer), 'hint gives it away ' + where());
  for (const m of (q.text + ' ' + (q.options || []).join(' ') + ' ' + q.answer).replace(/(\d),(?=\d{3})/g, '$1').matchAll(/\d+(\.\d+)?/g)) {
    const lim = G1_WITHIN_20.includes(skill) || (skill === 'count' && level < 3) ? 40 : LIMIT[grade];
    assert.ok(Number(m[0]) <= lim, `number ${m[0]} too big ` + where());
  }
  if (grade === 1 && G1_WITHIN_20.includes(skill)) for (const m of (q.text + ' ' + q.answer).matchAll(/\d+/g)) assert.ok(+m[0] <= 20, where());
  if (grade < 6) assert.doesNotMatch(q.answer, /^-/, where());
  assert.ok(right(q._p, q.answer, q), 'WRONG ANSWER ' + where() + ' ' + JSON.stringify(q._p));
  assert.ok(M.check(q, q.answer), 'check() refuses the answer ' + where());
  assert.ok(M.check(q, '  ' + q.answer + ' '), where());
  assert.ok(!M.check(q, ''), where());
  if (type === 'choice') {
    assert.equal(q.options.length, 4, where());
    assert.equal(new Set(q.options.map(o => value(q._p.form, o))).size, 4, 'options not all different ' + where());
    assert.ok(Number.isInteger(q.correct) && q.correct >= 0 && q.correct <= 3);
    assert.equal(q.options[q.correct], q.answer, where());
    const good = q.options.filter(o => right(q._p, o, q));
    assert.deepEqual(good, [q.answer], 'exactly one right option ' + where() + ' ' + JSON.stringify(q._p));
    q.options.forEach((o, i) => { if (i !== q.correct) assert.ok(!M.check(q, o), `check() accepts wrong option ${o} ` + where()); });
    seen.correct[q.correct]++;
  } else assert.ok(!('options' in q) && !('correct' in q));
  seen.texts.add(q.text);
}

test('every grade, skill and level: 2,000 choice questions and 500 typed ones', () => {
  const seen = { correct: [0, 0, 0, 0], texts: new Set() };
  let made = 0, typed = 0, seed = 1;
  for (let grade = 1; grade <= 6; grade++) {
    const skills = M.skillsFor(grade);
    assert.ok(skills.length >= 5);
    assert.equal(new Set(skills.map(s => s.id)).size, skills.length);
    for (const { id, name } of skills) {
      assert.ok(name.length > 2 && name.length <= 30, name);
      for (let level = 1; level <= 3; level++) {
        const rng = seeded(seed++), mine = new Set();
        for (let i = 0; i < EACH; i++) { const q = M.make(grade, level, { skill: id, rng }); oneQuestion(q, grade, id, level, 'choice', seen); mine.add(q.text); made++; }
        for (let i = 0; i < EACH / 4; i++) { oneQuestion(M.make(grade, level, { skill: id, rng, type: 'type' }), grade, id, level, 'type', seen); typed++; }
        // made from numbers, not a short fixed list
        assert.ok(mine.size >= (id === 'evenodd' ? 2 : 8), `only ${mine.size} different questions: grade ${grade} ${id} level ${level}`);
      }
    }
  }
  for (const n of seen.correct) assert.ok(Math.abs(n / made - 0.25) < 0.01, 'right answer not spread evenly: ' + seen.correct);
  console.log(`# checked ${made} choice + ${typed} typed questions; ${seen.texts.size} different texts; right answer in place 1-4: ${seen.correct.join(', ')}`);
});

test('the same seed gives the same questions', () => {
  for (let grade = 1; grade <= 6; grade++) for (const type of ['choice', 'type']) {
    const run = seed => { const rng = seeded(seed); return Array.from({ length: 300 }, (_, i) => M.make(grade, 1 + i % 3, { rng, type })); };
    assert.deepEqual(run(7), run(7));
    assert.notDeepEqual(run(7), run(8));
  }
});

test('weak skills come up more often', () => {
  for (let grade = 1; grade <= 6; grade++) {
    const ids = M.skillsFor(grade).map(s => s.id), target = ids[2];
    const share = weak => { const rng = seeded(99); let n = 0; for (let i = 0; i < 6000; i++) if (M.make(grade, 1, { rng, weak }).skill === target) n++; return n / 6000; };
    const plain = share(), some = share({ [target]: 1 }), more = share({ [target]: 3 });
    assert.ok(Math.abs(plain - 1 / ids.length) < 0.03, String(plain));
    assert.ok(some > plain * 2 && more > some, `${plain} ${some} ${more}`);
    const seen = new Set(); const rng = seeded(5); for (let i = 0; i < 500; i++) seen.add(M.make(grade, 2, { rng, weak: { [target]: 3, nothing: 9 } }).skill);
    assert.equal(seen.size, ids.length, 'the other skills still come up');
  }
});

test('grade for age', () => {
  assert.deepEqual([3, 5, 6, 7, 8, 9, 10, 11, 12, 15].map(a => M.gradeForAge(a)), [1, 1, 1, 2, 3, 4, 5, 6, 6, 6]);
  assert.equal(M.gradeForAge('8'), 3);
  assert.equal(M.gradeForAge(undefined), 1);
});

test('typed answers in equal forms', () => {
  const q = (form, answer) => ({ answer, _p: { form } });
  const yes = (form, answer, ...list) => list.forEach(t => assert.ok(M.check(q(form, answer), t), `${form} ${answer} should take "${t}"`));
  const no = (form, answer, ...list) => list.forEach(t => assert.ok(!M.check(q(form, answer), t), `${form} ${answer} should refuse "${t}"`));
  yes('dec', '0.5', '0.5', '.5', '0.50', '1/2', ' 1 / 2 '); no('dec', '0.5', '5', '0.05', '1/3', 'half', '', null);
  yes('frac', '1/2', '1/2', '2/4', '0.5', '.5'); no('frac', '1/2', '2/1', '1/0', '12');
  yes('frac', '7/6', '1 1/6', '14/12'); no('frac', '7/6', '11/6', '1/6');
  yes('int', '12', '12', ' 12 ', '012', '12.0'); no('int', '12', '24/2', '1 2/1', '13', '-12');
  yes('int', '1,000,000', '1000000', '1,000,000'); yes('int', '$12', '12', '$12', '12.00'); yes('int', '45', '45%');
  yes('int', '-3', '-3', '−3', ' - 3'); no('int', '-3', '3');
  yes('cents', '41¢', '41', '41¢', '41 cents', '$0.41', '$.41'); no('cents', '41¢', '0.41', '$41');
  yes('time', '3:05', '3:05', '03:05', '3.05'); no('time', '3:05', '3:5', '305', '5:03');
  yes('time', '4:00', "4 o'clock"); no('time', '4:00', '4');
  yes('ratio', '3:4', '3:4', '3 : 4', '3 to 4', '3/4'); no('ratio', '3:4', '6:8', '4:3');
  yes('rem', '7 R 3', '7r3', '7 R 3', '7 remainder 3'); no('rem', '7 R 3', '7', '7.3', '3 R 7');
  yes('rem', '7', '7', '7 R 0'); no('rem', '7', '7 R 1');
  yes('exact', '3/4', '3/4', '3 / 4'); no('exact', '3/4', '6/8', '0.75');
  yes('exact', 'odd', 'Odd', 'ODD '); no('exact', '<', '>', '=');
});

test('works as a plain browser script too', async () => {
  const { readFileSync } = await import('node:fs');
  const vm = await import('node:vm');
  const window = {};
  vm.runInNewContext(readFileSync(new URL('../site/math/questions.js', import.meta.url), 'utf8'), { window });
  assert.equal(window.MQQuestions.gradeForAge(9), 4);
  assert.equal(window.MQQuestions.make(3, 2).options.length, 4);
});
