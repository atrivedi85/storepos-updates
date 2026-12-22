// Math Quest questions (ages 6-12, grades 1-6). Every question is made fresh from numbers, never from a fixed list.
// Works in the browser (window.MQQuestions) and in Node (module.exports). No other files needed.
//   gradeForAge(age)                  1..6
//   skillsFor(grade)                  [{ id, name }]
//   make(grade, difficulty, opts)     one question. opts: { skill, rng, weak: {skillId: weight}, type: 'choice'|'type' }
//   check(question, typedText)        true if what the child typed is right
// question._p holds the numbers behind the question (used by check() and by the tests).
(function (root) {
  'use strict';

  /* ---------------- small number helpers ---------------- */
  let R = Math.random;                                     // the random source of the question being made
  const int = (a, b) => a + Math.min(b - a, Math.floor(R() * (b - a + 1)));
  const pick = a => a[int(0, a.length - 1)];
  const coin = () => R() < 0.5;
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = int(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; };
  const lcm = (a, b) => a / gcd(a, b) * b;
  const comma = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = (n, d) => n + '/' + d;
  const simp = (n, d) => { const g = gcd(n, d); return frac(n / g, d / g); };
  // whole-number decimals: dec(1234, 2) = "12.34" (no floating-point noise)
  function dec(v, places) {
    const neg = v < 0; let s = String(Math.abs(v));
    if (places) { s = s.padStart(places + 1, '0'); s = (s.slice(0, -places) + '.' + s.slice(-places)).replace(/\.?0+$/, ''); }
    return (neg ? '-' : '') + s;
  }
  const paren = n => n < 0 ? '(' + n + ')' : String(n);

  /* ---------------- reading words out loud ---------------- */
  const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
  const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const word = n => n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '') : String(n);
  const ORD = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
  function ordinal(n) {
    if (n >= 100) return n + 'th';
    return word(n).replace(/[a-z]+$/, w => ORD[w] || (w.endsWith('y') ? w.slice(0, -1) + 'ieth' : w + 'th'));
  }
  function fracWords(n, d) {
    const part = d === 2 ? (n === 1 ? 'half' : 'halves') : ordinal(d) + (n === 1 ? '' : 's');
    return word(n) + ' ' + part;
  }
  const POWERS = { '²': ' squared', '³': ' cubed', '⁴': ' to the power of 4', '⁵': ' to the power of 5', '⁶': ' to the power of 6' };
  function say(text) {
    return text
      .replace(/□\/(\d+)/g, 'what number over $1')
      .replace(/(\d+)\/(\d+)/g, (m, n, d) => fracWords(+n, +d))
      .replace(/[²³⁴⁵⁶]/g, c => POWERS[c])
      .replace(/\((-\d+)\)/g, '$1')
      .replace(/(^|[\s(])-(\d)/g, '$1negative $2')
      .replace(/\(/g, ' the group ').replace(/\)/g, ' end group ')
      .replace(/\$(\d[\d,]*)/g, '$1 dollars')
      .replace(/(\d):(?=[\d□])/g, '$1 to ')
      .replace(/×/g, ' times ').replace(/÷/g, ' divided by ').replace(/\+/g, ' plus ').replace(/−/g, ' minus ')
      .replace(/=/g, ' equals ').replace(/□/g, 'what number')
      .replace(/\s+/g, ' ').replace(/ ([?.,])/g, '$1').trim();
  }

  /* ---------------- checking typed answers ---------------- */
  // "12", "-3", ".5", "1/2", "1 1/2" -> [top, bottom] as whole numbers, or null
  function ratio(s, fractionsOk) {
    let m;
    if ((m = /^(-?)(\d+)(?:\.(\d*))?$/.exec(s)) || (m = /^(-?)()\.(\d+)$/.exec(s))) {
      const f = m[3] || '', d = Math.pow(10, f.length);
      return [(m[1] ? -1 : 1) * (Number(m[2] || 0) * d + Number(f || 0)), d];
    }
    if (!fractionsOk) return null;
    if ((m = /^(-?)(\d+)\/(\d+)$/.exec(s))) return +m[3] ? [(m[1] ? -1 : 1) * +m[2], +m[3]] : null;
    if ((m = /^(-?)(\d+)_(\d+)\/(\d+)$/.exec(s))) return +m[4] ? [(m[1] ? -1 : 1) * (+m[2] * +m[4] + +m[3]), +m[4]] : null;
    return null;
  }
  function tidy(t) {
    return String(t == null ? '' : t).toLowerCase().replace(/[−–—]/g, '-').trim()
      .replace(/(\d)\s+(?=\d+\s*\/)/, '$1_')                 // keep the gap in "1 1/2"
      .replace(/[\s$%¢]/g, '').replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/cents?$/, '').replace(/^\+/, '');
  }
  // form: int, dec, frac (any equal fraction), cents, time, ratio, rem, exact (simplest form, signs, words)
  function same(form, answer, typed) {
    const a = tidy(answer); let s = tidy(typed);
    if (!s) return false;
    if (s === a && !(form === 'cents' && String(typed).includes('$'))) return true;
    if (form === 'int' || form === 'dec' || form === 'frac' || form === 'cents') {
      const any = form === 'dec' || form === 'frac';
      const x = ratio(a, true), y = ratio(s, any);
      if (!x || !y) return false;
      if (form === 'cents' && String(typed).includes('$')) y[0] *= 100;
      return x[0] * y[1] === y[0] * x[1];
    }
    if (form === 'time') {
      const t = v => { const m = /^0?(\d{1,2})(?:[:.](\d\d)|(o'?clock))$/.exec(v.replace('’', "'")); return m ? m[1] + ':' + (m[2] || '00') : null; };
      return t(s) !== null && t(s) === t(a);
    }
    if (form === 'ratio') return s.replace(/to|\//, ':') === a;
    if (form === 'rem') {
      s = s.replace(/remainder|rem/, 'r');
      return s === a || s === a + 'r0';
    }
    return false;
  }
  function check(q, typed) { return !!q && same((q._p && q._p.form) || 'exact', q.answer, typed); }

  /* ---------------- wrong answers ---------------- */
  // value used to keep the four options different from each other (2/4 and 1/2 count as the same)
  function valueKey(s) {
    const r = ratio(tidy(s), true);
    if (!r) return tidy(s);
    const g = gcd(r[0], r[1]); return (r[0] / g) + '/' + (r[1] / g);
  }
  // near misses when the "believable mistakes" run out
  const nearInt = (v, fmt, min) => () => {
    const n = v + pick([-1, 1, -2, 2, -10, 10, -3, 3, -5, 5]);
    return n >= (min === undefined ? 0 : min) ? fmt(n) : null;
  };
  const nearFrac = (n, d) => () => {
    const a = n + int(-3, 3), b = d + int(-2, 3);
    return a > 0 && b > 1 && a % b !== 0 ? frac(a, b) : null;
  };
  // Q: a finished question before the options. wrong: mistakes in order of how likely a child makes them.
  function Q(text, answer, form, p, how, hint, wrong, near, speak) {
    return { text, answer: String(answer), _p: Object.assign({ form }, p), how, hint, wrong: wrong || [], near, speak };
  }
  const num = (text, ans, p, how, hint, wrong, min, speak) =>
    Q(text, ans, 'int', p, how, hint, wrong.filter(w => w >= (min === undefined ? 0 : min)), nearInt(ans, String, min), speak);
  // compare two things. left/right are shown as given; sign is worked out from whole numbers
  function compare(left, right, diff, p, how, hint, type) {
    const sign = diff < 0 ? '<' : diff > 0 ? '>' : '=';
    const line = `${left} ${sign} ${right}`;
    const spoken = say(`${left} and ${right}`);
    const why = `${how}, so ${line}.`;
    if (type === 'type') return Q(`Type <, > or =:  ${left} □ ${right}`, sign, 'exact', p, why, hint, [], null,
      `Which sign goes between ${spoken}? Less than, greater than, or equals?`);
    return Q(`Which is true about ${left} and ${right}?`, line, 'exact', p, why, hint,
      // when both sides look the same, "3 < 3" twice would repeat, so the fourth choice is "3 = 4"
      [`${left} < ${right}`, `${left} > ${right}`, `${left} = ${right}`,
        left === right ? `${left} = ${Number(left) + 1}` : `${right} ${diff > 0 ? '>' : '<'} ${left}`].filter(x => x !== line),
      null, `Which one is true about ${spoken}?`);
  }

  /* ---------------- grade 1 ---------------- */
  function add1(d) {
    const [lo, hi] = [[2, 10], [6, 15], [11, 20]][d - 1];
    const s = int(lo, hi), a = int(1, s - 1), b = s - a, big = Math.max(a, b), small = Math.min(a, b);
    return num(`${a} + ${b} = □`, s, { k: 'add', a, b }, `Start at ${big} and count up ${small} more to get ${s}.`,
      'Start at the bigger number and count up.', [s - 1, s + 1, Math.abs(a - b), s + 2]);
  }
  function sub1(d) {
    const [lo, hi] = [[2, 10], [6, 15], [11, 20]][d - 1];
    const a = int(lo, hi), b = int(1, a - 1), c = a - b;
    return num(`${a} − ${b} = □`, c, { k: 'sub', a, b }, `${b} + ${c} = ${a}, so ${a} − ${b} = ${c}.`,
      'Count back, or think about what adds up to the first number.', [c + 1, c - 1, a + b <= 20 ? a + b : c + 2, b]);
  }
  function count1(d) {
    const dir = coin() ? 1 : -1;
    let a, n;
    if (d === 1) { a = int(2, 18); n = 1; }
    else if (d === 2) { n = int(2, 4); a = dir > 0 ? int(3, 20 - n) : int(n + 1, 20); }
    else { n = pick([1, 2, 10]); a = dir > 0 ? int(15, 110) : int(20, 120); }
    const c = a + dir * n;
    const text = d === 1 ? `What number comes right ${dir > 0 ? 'after' : 'before'} ${a}?`
      : d === 2 ? `Start at ${a}. Count ${dir > 0 ? 'on' : 'back'} ${n}. Where are you?`
        : `What is ${n} ${dir > 0 ? 'more' : 'less'} than ${a}?`;
    return num(text, c, { k: 'count', a, n: dir * n }, `${n} ${dir > 0 ? 'after' : 'before'} ${a} is ${c}.`,
      dir > 0 ? 'Count forward, one step at a time.' : 'Count backward, one step at a time.', [a - dir * n, c + 1, c - 1, a]);
  }
  function compare1(d, type) {
    const hi = [10, 20, 99][d - 1];
    const a = int(1, hi), b = R() < 0.2 ? a : int(1, hi);
    return compare(a, b, a - b, { k: 'cmp', a, b }, a === b ? `${a} and ${b} are the same`
      : `${Math.max(a, b)} comes after ${Math.min(a, b)} when you count`, 'Which number do you say later when you count?', type);
  }
  function missing1(d) {
    const [lo, hi] = [[3, 10], [8, 15], [12, 20]][d - 1];
    const c = int(lo, hi), a = int(1, c - 1), x = c - a;
    const kind = d === 1 ? 0 : int(0, d === 2 ? 1 : 2);
    const text = [`${a} + □ = ${c}`, `□ + ${a} = ${c}`, `${c} − □ = ${a}`][kind];
    return num(text, x, { k: 'missing', a, c }, kind === 2 ? `${a} + ${x} = ${c}, so ${c} − ${x} = ${a}.`
      : `Count up from ${a} to ${c}. That is ${x} steps.`, 'Count the steps from one number to the other.',
    [c + a, x + 1, x - 1, c]);
  }
  function tens1(d) {
    if (d === 3) {
      let t = int(1, 9), o = int(0, 9); if (o === t) o = (o + 1) % 10;
      const n = t * 10 + o, askTens = coin();
      return num(`How many ${askTens ? 'tens' : 'ones'} are in ${n}?`, askTens ? t : o, { k: askTens ? 'tensOf' : 'onesOf', n },
        `${n} is ${t} tens and ${o} ones.`, 'The left digit is tens. The right digit is ones.', [askTens ? o : t, n, t + o]);
    }
    const t = d === 1 ? 1 : int(2, 9), o = int(d === 1 ? 1 : 0, 9), n = t * 10 + o;
    return num(`${t} ${t === 1 ? 'ten' : 'tens'} and ${o} ${o === 1 ? 'one' : 'ones'} make what number?`, n, { k: 'tens', t, o },
      `${t} ${t === 1 ? 'ten is' : 'tens are'} ${t * 10}, and ${o} more makes ${n}.`, 'Each ten is a group of ten ones.',
      [o * 10 + t, t + o, n + 10, n - 1]);
  }

  /* ---------------- grade 2 ---------------- */
  function add2(d) {
    let a, b;
    if (d === 1) { const t1 = int(1, 7), t2 = int(1, 8 - t1), o1 = int(0, 8), o2 = int(1, 9 - o1); a = t1 * 10 + o1; b = t2 * 10 + o2; }
    else if (d === 2) { const o1 = int(2, 9), o2 = int(10 - o1, 9); a = int(1, 8) * 10 + o1; b = o2; }
    else { const t1 = int(1, 7), t2 = int(1, 8 - t1), o1 = int(2, 9), o2 = int(10 - o1, 9); a = t1 * 10 + o1; b = t2 * 10 + o2; }
    const s = a + b, bt = b - b % 10, bo = b % 10;
    return num(`${a} + ${b} = □`, s, { k: 'add', a, b },
      bt ? `Add the tens: ${a} + ${bt} = ${a + bt}. Then ${a + bt} + ${bo} = ${s}.` : bo === 10 - a % 10 ? `${bo} more takes ${a} up to the next ten: ${s}.`
        : `${a} + ${10 - a % 10} = ${a + 10 - a % 10}, then add ${bo - (10 - a % 10)} more to get ${s}.`,
      'Add the ones first. Do you have enough for a new ten?', [d > 1 ? s - 10 : s + 10, s + 1, s - 1, Math.abs(a - b)]);
  }
  function sub2(d) {
    let a, b;
    if (d === 1) { const t1 = int(2, 9), t2 = int(1, t1 - 1), o1 = int(1, 9), o2 = int(0, o1); a = t1 * 10 + o1; b = t2 * 10 + o2; }
    else if (d === 2) { const o1 = int(0, 7); a = int(2, 9) * 10 + o1; b = int(o1 + 1, 9); }
    else { const t1 = int(3, 9), t2 = int(1, t1 - 1), o1 = int(0, 7); a = t1 * 10 + o1; b = t2 * 10 + int(o1 + 1, 9); }
    const c = a - b, bt = b - b % 10, bo = b % 10;
    // the classic "took the small digit from the big one" mistake
    const flip = Math.abs(Math.floor(a / 10) - Math.floor(b / 10)) * 10 + Math.abs(a % 10 - b % 10);
    return num(`${a} − ${b} = □`, c, { k: 'sub', a, b },
      bt && bo ? `Take away the tens: ${a} − ${bt} = ${a - bt}. Then ${a - bt} − ${bo} = ${c}.` : `${b} + ${c} = ${a}, so ${a} − ${b} = ${c}.`,
      'Start with the ones. Do you need to break a ten?', [flip, c + 10, c - 1, c + 1, a + b <= 100 ? a + b : c - 10]);
  }
  function skip2(d) {
    const step = d === 1 ? pick([2, 10]) : pick([2, 5, 10]);
    const down = d === 3 && coin();
    const start = d === 1 ? step * int(0, 4) : step * int(down ? 4 : 3, 15);
    const s = down ? -step : step, seq = [0, 1, 2].map(i => start + i * s), c = start + 3 * s;
    return num(`What comes next?  ${seq.join(', ')}, □`, c, { k: 'skip', start, step: s }, `Count ${down ? 'back' : 'on'} by ${step}: ${seq[2]} ${down ? '−' : '+'} ${step} = ${c}.`,
      'How much does it change each time?', [seq[2] + (down ? -1 : 1), c + s, c - s + (down ? 1 : -1), c + 10], 0,
      `What comes next? ${seq.join(', ')}.`);
  }
  const COINS = [['quarter', 'quarters', 25], ['dime', 'dimes', 10], ['nickel', 'nickels', 5], ['penny', 'pennies', 1]];
  function coins2(d) {
    const use = d === 1 ? [pick([1, 2]), 3] : d === 2 ? [1, 2, 3] : [0, ...shuffle([1, 2, 3]).slice(0, 2)].sort();
    const have = use.map(i => [i, int(1, i === 0 ? (d === 3 ? 4 : 2) : d === 1 ? 4 : 3)]);
    const total = have.reduce((s, [i, n]) => s + n * COINS[i][2], 0);
    const list = have.map(([i, n]) => `${n} ${COINS[i][n === 1 ? 0 : 1]}`);
    const words = list.length === 2 ? list.join(' and ') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
    const count = have.reduce((s, [, n]) => s + n, 0);
    const c = v => v + '¢';
    return Q(`${words} = how many cents?`, c(total), 'cents', { k: 'coins', have: have.map(([i, n]) => [COINS[i][2], n]) },
      `${have.map(([i, n]) => n * COINS[i][2]).join(' + ')} = ${total} cents.`, 'Count the biggest coins first.',
      [c(total + 5), c(total - have[0][1] * COINS[have[0][0]][2] + have[0][1]), c(total - 1), c(total + 10), c(count)], nearInt(total, c, 1),
      `${words}. How many cents is that?`);
  }
  const clock = (h, m) => ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0');
  function time2(d) {
    const h = int(1, 12);
    let m, text, how, toH = h;
    if (d === 1) {
      m = pick([0, 30]);
      text = m ? `What time is half past ${h}?` : `What time is ${h} o'clock?`;
      how = m ? `Half an hour is 30 minutes, so it is ${clock(h, 30)}.` : `O'clock means zero minutes: ${clock(h, 0)}.`;
    } else if (d === 2 && coin()) {
      const k = pick(['half past', 'quarter past', 'quarter to']);
      m = { 'half past': 30, 'quarter past': 15, 'quarter to': 45 }[k];
      if (k === 'quarter to') toH = h - 1;
      text = `What time is ${k} ${h}?`;
      how = k === 'quarter to' ? `A quarter hour is 15 minutes. 15 before ${h}:00 is ${clock(toH, m)}.` : `${k === 'half past' ? 'Half an hour is 30' : 'A quarter hour is 15'} minutes, so it is ${clock(h, m)}.`;
    } else {
      const to = d === 3 && coin(), n = 5 * int(1, 11);
      m = to ? 60 - n : n; if (to) toH = h - 1;
      text = `What time is ${n} minutes ${to ? 'before' : 'after'} ${h} o'clock?`;
      how = to ? `Go back ${n} minutes from ${h}:00 to get ${clock(toH, m)}.` : `${n} minutes after ${h}:00 is ${clock(h, n)}.`;
    }
    const ans = clock(toH, m);
    return Q(text, ans, 'time', { k: 'time', h: toH, m }, how, 'A whole hour is sixty minutes. Past means after, to means before.',
      [clock(toH + 1, m), clock(toH, (60 - m) % 60), m % 5 === 0 && m > 0 && m !== 30 ? clock(m / 5, (toH % 12) * 5) : clock(toH - 1, m), clock(toH, (m + 30) % 60)],
      () => clock(toH + int(-2, 2), (m + 5 * int(-3, 3) + 60) % 60));
  }
  function parity2(d, type) {
    const hi = [20, 100, 200][d - 1];
    if (type === 'type') {
      const n = int(2, hi), a = n % 2 ? 'odd' : 'even';
      return Q(`Is ${n} even or odd?`, a, 'exact', { k: 'parity', n },
        `${n} ends in ${n % 10}, so it is ${a}.`, 'Can you split it into two equal groups?', []);
    }
    const even = coin(), want = even ? 0 : 1;
    const some = p => 2 * int(1, Math.floor(hi / 2) - 1) + p;
    const n = some(want);
    return Q(`Which number is ${even ? 'even' : 'odd'}?`, n, 'int', { k: 'whichParity', want },
      `${n} ends in ${n % 10}, so it is ${even ? 'even' : 'odd'}.`, 'Look at the last digit of each number.',
      [some(1 - want), some(1 - want), some(1 - want)], () => String(some(1 - want)));
  }

  /* ---------------- grade 3 ---------------- */
  function factorPair(d) {
    const a = d === 1 ? pick([2, 5, 10]) : d === 2 ? int(2, 9) : int(3, 12);
    const b = d === 1 ? int(1, 10) : d === 2 ? int(2, 9) : int(4, 12);
    return coin() ? [a, b] : [b, a];
  }
  // "8 × 5 = 40, plus 8 × 2 = 16, makes 56"
  function timesHow(a, b) {
    const c = a * b;
    if (b > 5 && b < 10) return `${a} × ${b}: ${a} × 5 = ${a * 5}, plus ${a} × ${b - 5} = ${a * (b - 5)}, makes ${c}.`;
    if (b > 10) return `${a} × ${b}: ${a} × 10 = ${a * 10}, plus ${a} × ${b - 10} = ${a * (b - 10)}, makes ${c}.`;
    return `${b} ${b === 1 ? 'group' : 'groups'} of ${a} ${b === 1 ? 'makes' : 'make'} ${c}.`;
  }
  function times3(d) {
    const [a, b] = factorPair(d), c = a * b;
    return num(`${a} × ${b} = □`, c, { k: 'mul', a, b }, timesHow(a, b), 'Think of equal groups, or use a fact you already know.',
      [c + a, c - a, a + b, c + b, c - b]);
  }
  function divide3(d) {
    const [b, q] = factorPair(d), a = b * q;
    return num(`${a} ÷ ${b} = □`, q, { k: 'div', a, b }, `${b} × ${q} = ${a}, so ${a} ÷ ${b} = ${q}.`,
      'Think: how many of the second number make the first?', [q + 1, q - 1, a - b, q + 2, b]);
  }
  function fracset3(d) {
    const n = d === 1 ? pick([2, 4]) : d === 2 ? pick([2, 3, 4, 5, 6]) : pick([3, 4, 6, 8, 10, 12]);
    const q = d === 1 ? int(1, 5) : d === 2 ? int(2, 8) : int(3, 10), total = n * q;
    return num(`What is 1/${n} of ${total}?`, q, { k: 'fracset', n, total }, `Split ${total} into ${n} equal groups: each has ${q}.`,
      'The bottom number tells how many equal groups to make.', [total - n, n, q + 1, q * 2, total - q]);
  }
  function fracCmp(a, b, c, e, type, p) {
    const diff = a * e - c * b, L = lcm(b, e);
    const how = diff === 0 ? `both are the same amount (${simp(a, b)})`
      : b === e ? `the pieces are the same size, and ${Math.max(a, c)} pieces is more than ${Math.min(a, c)}`
        : a === c ? `${frac(1, Math.min(b, e))} pieces are bigger than ${frac(1, Math.max(b, e))} pieces`
          : [[a, b], [c, e]].filter(([, m]) => m !== L).map(([n, m]) => `${frac(n, m)} = ${frac(n * L / m, L)}`).join(' and ')
          + (b === L ? `, next to ${frac(a, b)}` : e === L ? `, next to ${frac(c, e)}` : '');
    return compare(frac(a, b), frac(c, e), diff, p, how.charAt(0).toUpperCase() + how.slice(1), 'Picture two pizzas cut into those pieces.', type);
  }
  function fraccmp3(d, type) {
    let a, b, c, e;
    const kind = d === 1 ? 'den' : d === 2 ? 'num' : pick(['den', 'num', 'eq']);
    if (kind === 'den') { b = e = pick([3, 4, 6, 8]); [a, c] = shuffle(range(1, b - 1)); }
    else if (kind === 'num') { [b, e] = shuffle([2, 3, 4, 6, 8]); a = c = int(1, Math.min(b, e) - 1); }
    else { [a, b] = pick([[1, 2], [1, 3], [2, 3], [1, 4], [3, 4]]); const m = b === 2 ? pick([2, 3, 4]) : 2; c = a * m; e = b * m; if (coin()) [a, b, c, e] = [c, e, a, b]; }
    return fracCmp(a, b, c, e, type, { k: 'fcmp', a, b, c, d: e });
  }
  function round3(d) {
    const to = d === 1 ? 10 : d === 2 ? 100 : pick([10, 100]);
    const n = d === 1 ? int(11, 99) : d === 2 ? int(101, 949) : int(105, 994);
    const c = Math.floor((n + to / 2) / to) * to, down = Math.floor(n / to) * to;
    const look = to === 10 ? n % 10 : Math.floor(n / 10) % 10;
    return num(`Round ${n} to the nearest ${to}.`, c, { k: 'round', n, to },
      `Look at the ${to === 10 ? 'ones' : 'tens'} digit, ${look}: ${look >= 5 ? '5 or more rounds up' : 'less than 5 rounds down'}, to ${c}.`,
      'Look at the digit just to the right. Five or more rounds up.',
      [c === down ? down + to : down, Math.floor((n + (to === 10 ? 50 : 5)) / (to === 10 ? 100 : 10)) * (to === 10 ? 100 : 10), c + to, c - to, n]);
  }
  function measure3(d) {
    const w = int(2, d === 1 ? 5 : d === 2 ? 9 : 12), h = int(2, d === 1 ? 5 : d === 2 ? 9 : 12);
    const area = w * h, per = 2 * (w + h);
    if (d === 3 && R() < 0.34) return num(`A rectangle has area ${area}. One side is ${w}. Other side?`, h, { k: 'side', area, w },
      `${w} × ${h} = ${area}, so the other side is ${h}.`, 'Area is side times side. Work backward.', [area - w, h + 1, h - 1, w]);
    const isArea = d === 1 || (d > 1 && coin());
    return isArea
      ? num(`A rectangle is ${w} by ${h}. What is its area?`, area, { k: 'area', w, h }, `Area = ${w} × ${h} = ${area} square units.`,
        'Area counts the squares inside.', [per, w + h, area + w, area - h])
      : num(`A rectangle is ${w} by ${h}. What is its perimeter?`, per, { k: 'perimeter', w, h },
        `Add all four sides: ${w} + ${h} + ${w} + ${h} = ${per}.`, 'Perimeter is the walk all the way around.', [area, w + h, per + 2, per - 2]);
  }

  /* ---------------- grade 4 ---------------- */
  function mult4(d) {
    const a = d === 2 ? int(102, 999) : int(12, 99);
    const b = d === 3 ? int(12, 99) : int(3, 9);
    const c = a * b;
    const big = d === 3 ? b - b % 10 : a - a % (a > 99 ? 100 : 10), rest = (d === 3 ? b : a) - big, x = d === 3 ? a : b;
    const how = rest ? `${x} × ${big} = ${comma(x * big)}, plus ${x} × ${rest} = ${comma(x * rest)}, makes ${comma(c)}.`
      : `${x} × ${big} = ${comma(c)}.`;
    // forgot to shift the tens row, or forgot to carry
    const noShift = d === 3 ? a * (b % 10) + a * Math.floor(b / 10) : c - 10 * b;
    return num(`${a} × ${b} = □`, c, { k: 'mul', a, b }, how, 'Break one number into tens and ones, then add the parts.',
      [noShift, c - 10, c + 10, c - a, c + 100, c - 100]);
  }
  function division4(d) {
    const b = int(d === 1 ? 2 : 3, 9);
    const q = d === 1 ? int(11, Math.floor(99 / b)) : d === 2 ? int(3, 12) : int(24, Math.floor(999 / b));
    const r = d === 1 ? 0 : d === 2 ? int(1, b - 1) : int(0, b - 1);
    const a = b * q + r;
    const hint = 'Find the biggest number of groups that fits, then see what is left.';
    if (!r) return Q(`${a} ÷ ${b} = □`, q, 'rem', { k: 'divrem', a, b }, `${b} × ${q} = ${a}, so ${a} ÷ ${b} = ${q}.`, hint,
      [q + 1, q - 1, q + 10, q - 10].filter(x => x > 0).map(String), nearInt(q, String, 1));
    const f = (x, y) => `${x} R ${y}`;
    return Q(`${a} ÷ ${b} = □  (with remainder)`, f(q, r), 'rem', { k: 'divrem', a, b },
      `${b} × ${q} = ${b * q}, and ${a} − ${b * q} = ${r} left over: ${f(q, r)}.`, hint,
      [f(q - 1, r + b), f(q + 1, r), f(q, b - r === r ? r + 1 : b - r), f(q - 1, r), f(r, q)],
      () => f(q + int(-2, 2) || 1, int(1, b + 1)), `${a} divided by ${b}. What is the answer and the remainder?`);
  }
  const BASES = [[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [1, 5], [2, 5], [3, 5], [4, 5], [1, 6], [5, 6]];
  function equiv4(d, type) {
    const [n, m] = pick(d === 1 ? BASES.slice(0, 5) : BASES), k = d === 1 ? int(2, 4) : int(2, 6);
    if (d === 3 && coin()) {
      const ans = frac(n, m);
      return Q(`Write ${frac(n * k, m * k)} in simplest form.`, ans, 'exact', { k: 'simplify', n: n * k, d: m * k },
        `Divide top and bottom by ${k}: ${frac(n * k, m * k)} = ${ans}.`, 'Divide the top and bottom by the same number.',
        [frac(n, m + 1), frac(n + 1, m), frac(m, n), frac(n * k - k, m * k - k)].filter(x => !/\/[01]$|^0\//.test(x)), nearFrac(n, m));
    }
    return num(`${frac(n, m)} = □/${m * k}`, n * k, { k: 'equiv', n, d: m, to: m * k },
      `${m} × ${k} = ${m * k}, so do the same on top: ${n} × ${k} = ${n * k}.`, 'What was the bottom number multiplied by?',
      [n + (m * k - m), n, k, n * k + 1, n * k - 1], 1);
  }
  function fraccmp4(d, type) {
    let a, b, c, e;
    if (d === 1) { b = pick([2, 3, 4, 5, 6]); e = b * pick([2, 3]); a = int(1, b - 1); c = int(1, e - 1); }
    else {
      const dens = d === 2 ? [3, 4, 5, 6, 8, 10] : [4, 5, 6, 8, 9, 10, 12];
      [b, e] = shuffle(dens.slice()); a = int(1, b - 1); c = int(1, e - 1);
      if (R() < 0.2) { const [n, m] = pick([[1, 2], [1, 3], [2, 3], [3, 4]]), [j, k] = shuffle(range(2, 4)); a = n * j; b = m * j; c = n * k; e = m * k; }
    }
    if (coin()) [a, b, c, e] = [c, e, a, b];
    return fracCmp(a, b, c, e, type, { k: 'fcmp', a, b, c, d: e });
  }
  const PLACES = ['ones', 'tens', 'hundreds', 'thousands', 'ten thousands', 'hundred thousands', 'millions'];
  function place4(d) {
    const len = d === 1 ? 4 : d === 2 ? int(5, 6) : 7;
    const digits = shuffle(range(0, 9)).slice(0, len);             // all different, so "the 7" means one digit
    if (digits[0] === 0) [digits[0], digits[1]] = [digits[1], digits[0]];
    const n = Number(digits.join(''));
    let i; do { i = int(0, len - 1); } while (digits[i] === 0);
    const place = len - 1 - i, digit = digits[i], value = digit * Math.pow(10, place);
    if (d === 1) return num(`What digit is in the ${PLACES[place]} place of ${comma(n)}?`, digit, { k: 'digit', n, place },
      `Counting places from the right, the ${PLACES[place]} digit of ${comma(n)} is ${digit}.`, 'Start at the right: ones, tens, hundreds, thousands.',
      shuffle(digits.filter(x => x !== digit)));
    return Q(`What is the value of the ${digit} in ${comma(n)}?`, comma(value), 'int', { k: 'value', n, digit },
      `The ${digit} is in the ${PLACES[place]} place, so it is worth ${comma(value)}.`, 'Name the place of that digit first.',
      [digit, digit * Math.pow(10, place + 1), digit * Math.pow(10, Math.max(0, place - 1)), digit * Math.pow(10, place + 2)].map(comma),
      () => comma(digit * Math.pow(10, int(0, 6))));
  }
  const factorsOf = n => range(1, n).filter(x => n % x === 0);
  function factors4(d, type) {
    const n = pick(d === 1 ? [6, 8, 10, 12, 15, 16, 18, 20] : d === 2 ? [18, 20, 24, 28, 30, 32, 36, 40] : [42, 48, 54, 56, 60, 64, 72, 84, 90, 96]);
    const m = int(d === 1 ? 2 : 3, d === 1 ? 5 : d === 2 ? 9 : 12);
    const kind = coin() ? 'factor' : 'multiple';
    if (type === 'type') {
      if (kind === 'multiple') {
        const i = int(d === 1 ? 2 : 4, d === 3 ? 12 : 8);
        return num(`Count multiples of ${m}. What is number ${i} in the list?`, m * i, { k: 'nthMultiple', m, i },
          `Multiples of ${m} go up by ${m}: number ${i} is ${m} × ${i} = ${m * i}.`, 'The first multiple is the number itself.',
          [m * (i + 1), m * (i - 1), m + i]);
      }
      const f = pick(factorsOf(n).slice(1, -1));
      return num(`${f} and what number are a factor pair of ${n}?`, n / f, { k: 'pair', n, f }, `${f} × ${n / f} = ${n}.`,
        'Two factors multiply to make the number.', [n - f, n / f + 1, n / f - 1, f]);
    }
    let good, bad;
    if (kind === 'factor') {
      good = pick(factorsOf(n).slice(1, -1));
      bad = shuffle(range(2, Math.min(n - 1, Math.max(12, good + 6))).filter(x => n % x));
    } else {
      good = m * int(2, d === 3 ? 12 : 9);
      bad = shuffle([good - 1, good + 1, good - 2, good + 2, good + m - 1, good - m + 1].filter(x => x > 0 && x % m));
    }
    const of = kind === 'factor' ? n : m;
    return Q(`Which number is a ${kind} of ${of}?`, good, 'int', { k: kind, n: of },
      kind === 'factor' ? `${good} × ${n / good} = ${n}, so ${good} is a factor.` : `${m} × ${good / m} = ${good}, so ${good} is a multiple.`,
      kind === 'factor' ? 'A factor divides the number with nothing left over.' : 'A multiple is what you say when you skip count by the number.',
      bad.map(String), () => { const x = int(2, of * 3 + 10); return (kind === 'factor' ? n % x : x % m) ? String(x) : null; });
  }

  /* ---------------- grade 5 ---------------- */
  function decadd5(d) {
    const pa = d === 1 ? 1 : d === 2 ? pick([1, 2]) : 2, pb = d === 1 ? 1 : d === 2 ? pa : pick([1, 2]);
    const make1 = p => { let v = int(11, d === 1 ? 99 : d === 2 ? (p === 1 ? 199 : 999) : (p === 1 ? 499 : 4999)); if (v % 10 === 0) v++; return v; };
    let va = make1(pa), vb = make1(pb), a = va * (pa === 1 ? 10 : 1), b = vb * (pb === 1 ? 10 : 1);   // both in hundredths
    const minus = coin();
    if (minus && a < b) { [a, b] = [b, a]; }
    if (minus && a === b) a += 10;
    const c = minus ? a - b : a + b, A = dec(a, 2), B = dec(b, 2), f = v => dec(v, 2);
    const op = minus ? '−' : '+';
    return Q(`${A} ${op} ${B} = □`, f(c), 'dec', { k: minus ? 'dsub' : 'dadd', a: A, b: B },
      `Line up the decimal points: ${A} ${op} ${B} = ${f(c)}.`, 'Line up the decimal points before you start.',
      [minus ? f(a + b) : f(Math.abs(a - b)), f(c + 10), f(c - 10), f(c + 100), f(c * 10), c % 10 === 0 ? f(c / 10) : f(c + 1)].filter(x => x[0] !== '-'),
      () => { const n = c + pick([-200, -100, -20, -1, 1, 20, 100, 200]); return n >= 0 ? f(n) : null; });
  }
  function decmul5(d) {
    let va = d === 1 ? int(2, 9) : d === 2 ? int(12, 99) : int(11, 99); if (va % 10 === 0) va++;
    let vb = d === 3 ? int(11, 99) : int(2, 9); if (d === 3 && vb % 10 === 0) vb++;
    const pa = d === 2 ? pick([1, 2]) : 1, pb = d === 3 ? 1 : 0, p = pa + pb;
    const v = va * vb, A = dec(va, pa), B = dec(vb, pb);
    return Q(`${A} × ${B} = □`, dec(v, p), 'dec', { k: 'dmul', a: A, b: B },
      `${va} × ${vb} = ${va * vb}. Put back ${p} decimal place${p > 1 ? 's' : ''} to get ${dec(v, p)}.`,
      'Multiply like whole numbers, then count the decimal places.',
      [dec(v, p - 1), dec(v, p + 1), dec(v + 10, p), dec(va * 10 ** pb + vb * 10 ** pa, p), dec(v - va, p)],
      () => { const n = v + int(-12, 12); return n > 0 ? dec(n, p) : null; });
  }
  function fracadd5(d) {
    const minus = coin();
    let a, b, c, e, L, top;
    for (;;) {
      if (d === 1) { b = pick([2, 3, 4, 5]); e = b * pick([2, 3]); if (coin()) [b, e] = [e, b]; }
      else [b, e] = shuffle(d === 2 ? [2, 3, 4, 5, 6] : [3, 4, 5, 6, 8, 9, 10, 12]);
      a = int(1, b - 1); c = int(1, e - 1);
      if (gcd(a, b) > 1 || gcd(c, e) > 1) continue;
      L = lcm(b, e);
      if (minus && a * e < c * b) [a, b, c, e] = [c, e, a, b];
      top = minus ? a * L / b - c * L / e : a * L / b + c * L / e;
      if (top > 0 && top !== L && (d === 3 || top < L)) break;
    }
    const ans = simp(top, L), op = minus ? '−' : '+';
    const wrongTop = minus ? Math.abs(a - c) || 1 : a + c, wrongDen = minus ? Math.abs(b - e) || b + e : b + e;
    return Q(`${frac(a, b)} ${op} ${frac(c, e)} = □`, ans, 'frac', { k: minus ? 'fsub' : 'fadd', a, b, c, d: e },
      `Use ${ordinal(L)}s: ${frac(a * L / b, L)} ${op} ${frac(c * L / e, L)} = ${frac(top, L)}${ans === frac(top, L) ? '' : ' = ' + ans}.`,
      'Make the bottom numbers match first.',
      [frac(wrongTop, wrongDen), frac(wrongTop, L), minus ? simp(a * L / b + c * L / e, L) : frac(Math.abs(a * L / b - c * L / e) || 1, L), frac(wrongTop, b * e)]
        .filter(x => { const [n, m] = x.split('/').map(Number); return n % m !== 0; }),
      nearFrac(top / gcd(top, L), L / gcd(top, L)));
  }
  function order5(d) {
    let text, expr, c, how, wrong;
    const a = int(2, 9), b = int(2, 9), x = int(2, d === 3 ? 12 : 9);
    if (d === 1) {
      text = `${a} + ${b} × ${x}`; expr = `${a}+${b}*${x}`; c = a + b * x;
      how = `Multiply first: ${b} × ${x} = ${b * x}. Then ${a} + ${b * x} = ${c}.`; wrong = [(a + b) * x, a + b + x, c - b, c + 1];
    } else if (d === 2) {
      if (coin()) {
        text = `(${a} + ${b}) × ${x}`; expr = `(${a}+${b})*${x}`; c = (a + b) * x;
        how = `Parentheses first: ${a} + ${b} = ${a + b}. Then ${a + b} × ${x} = ${c}.`; wrong = [a + b * x, a * x + b, a + b + x, c - x];
      } else {
        const k = int(1, a * b - 1);
        text = `${a} × ${b} − ${k}`; expr = `${a}*${b}-${k}`; c = a * b - k;
        how = `Multiply first: ${a} × ${b} = ${a * b}. Then ${a * b} − ${k} = ${c}.`; wrong = [a * (b - k), a * b + k, c + a, c - 1];
      }
    } else {
      const m = int(2, 6), q = int(2, 8), y = int(1, x - 1), big = m * q;
      text = `${big} ÷ ${m} + ${a} × (${x} − ${y})`; expr = `${big}/${m}+${a}*(${x}-${y})`; c = q + a * (x - y);
      how = `(${x} − ${y}) = ${x - y}, then ${big} ÷ ${m} = ${q} and ${a} × ${x - y} = ${a * (x - y)}. ${q} + ${a * (x - y)} = ${c}.`;
      wrong = [(q + a) * (x - y), q + a * x - y, c + a, c - q];
    }
    return num(text + ' = □', c, { k: 'order', expr }, how, 'Parentheses first, then times and divide, then add and subtract.', wrong);
  }
  function measure5(d) {
    if (d === 1 && coin()) {
      const w = int(11, 30), h = int(4, 12);
      return num(`A rectangle is ${w} by ${h}. What is its area?`, w * h, { k: 'area', w, h }, `${w} × ${h} = ${w * h} square units.`,
        'Area is length times width.', [2 * (w + h), w + h, w * h + h, w * h - 10]);
    }
    const hi = d === 1 ? 5 : d === 2 ? 10 : 15, l = int(2, hi), w = int(2, hi), h = int(2, hi), v = l * w * h;
    if (d === 3 && coin()) return num(`A box holds ${comma(v)} cubes. Base is ${l} by ${w}. Height?`, h, { k: 'height', v, l, w },
      `The base holds ${l * w}, and ${comma(v)} ÷ ${l * w} = ${h}.`, 'First find how many cubes fit on the bottom.', [h + 1, h - 1, v - l * w, l + w]);
    return num(`A box is ${l} by ${w} by ${h}. What is its volume?`, v, { k: 'volume', l, w, h },
      `${l} × ${w} = ${l * w}, then ${l * w} × ${h} = ${v} cubic units.`, 'Find the bottom layer, then count the layers.',
      [l + w + h, l * w + h, v + l * w, v - l * w, 2 * (l * w + l * h + w * h)]);
  }
  function fracmul5(d) {
    let a, b, c, e, top, bot;
    do {
      b = int(2, d === 1 ? 5 : d === 2 ? 8 : 12); e = int(2, d === 1 ? 5 : d === 2 ? 8 : 12);
      a = d === 1 ? 1 : int(1, b - 1); c = d === 3 && coin() ? int(e + 1, 2 * e - 1) : int(1, e - 1);
      top = a * c; bot = b * e;
    } while (top % bot === 0);
    const ans = simp(top, bot);
    return Q(`${frac(a, b)} × ${frac(c, e)} = □`, ans, 'frac', { k: 'fmul', a, b, c, d: e },
      `Top × top, bottom × bottom: ${frac(top, bot)}${ans === frac(top, bot) ? '' : ' = ' + ans}.`,
      'Multiply the tops together and the bottoms together.',
      [frac(a + c, b + e), frac(a * e, b * c), frac(top, b + e), frac(a + c, bot)].filter(x => { const [n, m] = x.split('/').map(Number); return m && n % m !== 0; }),
      nearFrac(top / gcd(top, bot), bot / gcd(top, bot)));
  }

  /* ---------------- grade 6 ---------------- */
  function ratio6(d, type) {
    let a, b; do { a = int(1, d === 1 ? 5 : 9); b = int(2, d === 1 ? 5 : 9); } while (a === b || gcd(a, b) > 1);
    const k = int(2, d === 1 ? 5 : d === 2 ? 8 : 12);
    const kind = d === 1 ? 'rsimp' : d === 2 ? pick(['requiv', 'rate']) : pick(['requiv', 'rate', 'price', 'rsimp']);
    if (kind === 'rsimp') {
      const ans = `${a}:${b}`;
      return Q(`Write the ratio ${a * k}:${b * k} in simplest form.`, ans, 'ratio', { k: kind, a: a * k, b: b * k },
        `Divide both by ${k}: ${a * k}:${b * k} = ${ans}.`, 'Divide both sides by the same biggest number.',
        [`${b}:${a}`, `${a + 1}:${b}`, `${a}:${b + 1}`, `${a * k - b}:${b * k - b}`].filter(x => !/(^|:)(-|0(:|$))/.test(x)),
        () => `${int(1, 12)}:${int(2, 12)}`);
    }
    if (kind === 'requiv') return num(`${a}:${b} = ${a * k}:□`, b * k, { k: kind, a, b, to: a * k },
      `${a} × ${k} = ${a * k}, so ${b} × ${k} = ${b * k}.`, 'Both sides grow by the same times.', [b + (a * k - a), b * k + b, b * k - b, a * k], 1);
    const each = kind === 'rate' ? int(20, 65) : int(3, 25), n = int(2, d === 2 ? 5 : 9), total = each * n;
    if (kind === 'rate') return num(`A car goes ${total} miles in ${n} hours. Miles in 1 hour?`, each, { k: kind, total, n },
      `${total} ÷ ${n} = ${each} miles each hour.`, 'Share the miles equally among the hours.', [total - n, each + 5, each - 5, total * n], 1);
    const f = v => '$' + v;
    return Q(`${n} tickets cost $${total}. How much is 1 ticket?`, f(each), 'int', { k: kind, total, n }, `$${total} ÷ ${n} = $${each}.`,
      'Share the cost equally among the tickets.', [total - n, each + 1, each - 1, each + n].map(f), nearInt(each, f, 1));
  }
  function percent6(d) {
    const p = d === 1 ? pick([10, 25, 50, 100]) : d === 2 ? pick([5, 15, 20, 30, 40, 60, 70, 75, 80, 90]) : pick([3, 8, 12, 35, 45, 65, 85, 110, 125, 150]);
    const unit = 100 / gcd(p, 100), base = unit * int(1, Math.max(2, Math.floor((d === 1 ? 200 : d === 2 ? 400 : 600) / unit)));
    const c = base * p / 100;
    return num(`What is ${p}% of ${base}?`, c, { k: 'percent', p, base }, `${p}% means ${p} out of 100: ${base} × ${p} ÷ 100 = ${c}.`,
      'Start with ten percent or one percent, then build up.', [p, base - c, c * 10, c + 10, Math.round(base / p)], 0);
  }
  function negative6(d) {
    const hi = d === 1 ? 10 : d === 2 ? 20 : 50;
    let a, b, minus;
    do {
      a = int(-hi, hi); b = int(-hi, hi); minus = d > 1 && (d === 3 || coin());
      if (d === 3) b = -Math.abs(b);                                     // take away a negative
    } while (!b || (a >= 0 && b >= 0 && !(minus && b > a)));
    const c = minus ? a - b : a + b, op = minus ? '−' : '+';
    const how = minus && b < 0 ? `Taking away ${b} is the same as adding ${-b}: ${a} + ${-b} = ${c}.`
      : `Start at ${a} on the number line and move ${Math.abs(b)} ${(minus ? -b : b) > 0 ? 'right' : 'left'} to ${c}.`;
    return num(`${a} ${op} ${paren(b)} = □`, c, { k: minus ? 'sub' : 'add', a, b }, how, 'Picture a number line. Which way do you move?',
      [minus ? a + b : a - b, -c, Math.abs(a) + Math.abs(b), c + 1, c - 1], -200);
  }
  function equation6(d) {
    const kind = d === 1 ? pick(['plus', 'minus']) : d === 2 ? pick(['plus', 'minus', 'times']) : pick(['times', 'over', 'plus']);
    const x = d === 3 && kind === 'plus' ? -int(1, 20) : int(2, d === 1 ? 20 : d === 2 ? 30 : 12);
    const a = kind === 'times' || kind === 'over' ? int(2, 12) : int(d === 3 ? 1 : 2, d === 1 ? 20 : 50);
    const b = kind === 'plus' ? x + a : kind === 'minus' ? x - a : kind === 'times' ? a * x : x;
    const full = kind === 'over' ? x * a : x;
    const eq = { plus: `x + ${a} = ${b}`, minus: `x − ${a} = ${b}`, times: `${a}x = ${b}`, over: `x ÷ ${a} = ${b}` }[kind];
    const undo = { plus: `${b} − ${a}`, minus: `${b} + ${a}`, times: `${b} ÷ ${a}`, over: `${b} × ${a}` }[kind];
    const other = { plus: b + a, minus: b - a, times: b - a, over: b + a }[kind];
    return num(`Solve for x:  ${eq}`, full, { k: 'eq', op: kind, a, b }, `Undo it: x = ${undo} = ${full}.`,
      'Do the opposite to both sides.', [other, -full, full + 1, full - 1, b], -200,
      `Solve for x. ${say(kind === 'times' ? `${a} × x = ${b}` : eq)}.`);
  }
  const SUP = { 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶' };
  function exponent6(d) {
    const [b, e] = d === 1 ? [int(2, 10), 2] : d === 2 ? pick([[int(2, 6), 3], [10, int(2, 4)], [int(11, 15), 2]])
      : pick([[2, int(4, 6)], [3, int(3, 5)], [int(4, 5), int(3, 4)], [int(6, 10), 3]]);
    const c = b ** e, list = Array(e).fill(b).join(' × ');
    return num(`${b}${SUP[e]} = □`, c, { k: 'pow', b, e }, `${b}${SUP[e]} means ${list} = ${comma(c)}.`,
      'The small number tells how many times to multiply the big one by itself.', [b * e, b ** (e - 1), b + e, c + b, e ** b <= 10000 ? e ** b : c - b]);
  }
  function mean6(d) {
    const n = d === 1 ? 3 : d === 2 ? 4 : 5, hi = d === 1 ? 10 : d === 2 ? 30 : 100;
    let list, sum;
    do { list = Array.from({ length: n }, () => int(1, hi)); sum = list.reduce((s, x) => s + x, 0); } while (sum % n);
    const c = sum / n, sorted = list.slice().sort((x, y) => x - y);
    const median = sorted[Math.floor(n / 2)];
    return num(`Find the mean of ${list.join(', ')}.`, c, { k: 'mean', list }, `Add them to get ${sum}, then ${sum} ÷ ${n} = ${c}.`,
      'Add them all, then share the total equally.', [median, sum, sorted[n - 1] - sorted[0], c + 1, c - 1]);
  }

  /* ---------------- the skill list ---------------- */
  const S = (id, name, gen) => ({ id, name, gen });
  const SKILLS = {
    1: [S('add20', 'Adding', add1), S('sub20', 'Taking away', sub1), S('count', 'Counting on and back', count1),
      S('compare', 'Bigger or smaller', compare1), S('missing', 'Mystery number', missing1), S('tensones', 'Tens and ones', tens1)],
    2: [S('add100', 'Big adding', add2), S('sub100', 'Big taking away', sub2), S('skip', 'Skip counting', skip2),
      S('coins', 'Counting coins', coins2), S('time', 'Telling time', time2), S('evenodd', 'Even and odd', parity2)],
    3: [S('times', 'Times tables', times3), S('divide', 'Sharing (division)', divide3), S('fracset', 'Parts of a group', fracset3),
      S('fraccompare', 'Which fraction is bigger', fraccmp3), S('rounding', 'Rounding', round3), S('rectangles', 'Area and perimeter', measure3)],
    4: [S('bigtimes', 'Big multiplying', mult4), S('longdiv', 'Big division', division4), S('equivfrac', 'Matching fractions', equiv4),
      S('fraccompare', 'Compare fractions', fraccmp4), S('placevalue', 'Place value', place4), S('factors', 'Factors and multiples', factors4)],
    5: [S('decimals', 'Adding decimals', decadd5), S('decimaltimes', 'Multiplying decimals', decmul5), S('fracadd', 'Adding fractions', fracadd5),
      S('order', 'Order of operations', order5), S('volume', 'Volume and area', measure5), S('fractimes', 'Multiplying fractions', fracmul5)],
    6: [S('ratios', 'Ratios and rates', ratio6), S('percent', 'Percents', percent6), S('negatives', 'Negative numbers', negative6),
      S('equations', 'Solve for x', equation6), S('exponents', 'Powers', exponent6), S('mean', 'Averages (mean)', mean6)],
  };

  const clamp = (v, lo, hi, or) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : or; };
  function gradeForAge(age) { return clamp(Math.floor(Number(age)) - 5, 1, 6, 1); }
  function skillsFor(grade) { return SKILLS[clamp(grade, 1, 6, 1)].map(s => ({ id: s.id, name: s.name })); }

  function choose(list, weak) {
    const w = list.map(s => 1 + 3 * Math.max(0, Number(weak && weak[s.id]) || 0));
    let x = R() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < list.length; i++) if ((x -= w[i]) < 0) return list[i];
    return list[list.length - 1];
  }

  // the biggest number a card may show in each grade (grade 1 counts to 120)
  const LIMIT = { 1: 120, 2: 200, 3: 1000, 4: 10000000, 5: 10000, 6: 10000 };
  function fourOptions(q, grade) {
    const form = q._p.form, seen = new Set([valueKey(q.answer)]), wrong = [];
    const take = c => {
      if (wrong.length === 3 || c === null || c === undefined) return;
      c = String(c);
      if ((c.replace(/,/g, '').match(/\d+(\.\d+)?/g) || []).some(n => Number(n) > LIMIT[grade])) return;
      const k = valueKey(c);
      if (seen.has(k) || same(form, q.answer, c)) return;
      seen.add(k); wrong.push(c);
    };
    // the likeliest mistakes come first in the list; mix the first few so it is not always the same three
    shuffle(q.wrong.slice(0, 4)).concat(q.wrong.slice(4)).forEach(take);
    for (let i = 0; wrong.length < 3 && q.near && i < 500; i++) take(q.near());
    if (wrong.length < 3) throw new Error('Math Quest: not enough choices for "' + q.text + '"');
    const correct = int(0, 3), options = shuffle(wrong);
    options.splice(correct, 0, q.answer);
    return { options, correct };
  }

  function make(grade, difficulty, opts) {
    const o = opts || {}, g = clamp(grade, 1, 6, 1), d = clamp(difficulty, 1, 3, 1);
    const type = o.type === 'type' ? 'type' : 'choice';
    const before = R;
    R = typeof o.rng === 'function' ? o.rng : Math.random;
    try {
      const skill = SKILLS[g].find(s => s.id === o.skill) || choose(SKILLS[g], o.weak);
      const q = skill.gen(d, type);
      const out = { skill: skill.id, grade: g, type, text: q.text, speak: q.speak || say(q.text), answer: q.answer, how: q.how, hint: q.hint, _p: q._p };
      if (type === 'choice') Object.assign(out, fourOptions(q, g));
      return out;
    } finally { R = before; }
  }

  const api = { gradeForAge, skillsFor, make, check };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MQQuestions = api;
})(typeof window !== 'undefined' ? window : null);
