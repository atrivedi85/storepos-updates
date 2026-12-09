// Shop Schedule & Bonus: all the maths. Same rules, cell for cell, as the workbook
// "Schedule Food Cost Bonus - 2027.xlsx" (the comments name the Excel cells). No screen code here, so
// shopbonus/test/ can run it in Node and compare it with the real workbook recalculated by LibreOffice.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.Calc = make(); })(this, function () {
  'use strict';
  const N = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);          // Excel N(): blank / text = 0
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const round2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
  const WEEKS = 5, DAYS = 7;

  // ---- defaults: the yellow boxes of START HERE and BONUS RULES as they are in the workbook ----
  function defaultRules() {
    return {
      stores: [[870, 1], [928, 1], [2143, 1], [2144, 1], [3922, 1], [4001, 1], [12038, 2], [19412, 1], [25850, 1]].map(([num, group]) => ({ num: String(num), group })),
      food: [0.27, 0.28, 0.29],        // E6:E8  food cost % at or under for A, B, C
      labor: [0.22, 0.24, 0.25],       // G6:G8  labor % at or under for A, B, C
      catering: 0.03,                  // G12
      rgm: 0.67,                       // G13 (AM / shift lead share = the rest)
      mult: [1, 1.25, 1.5],            // G15:G17
      weeksForLevel: 4,                // G18
      groups: [                        // rows 25:28  (C..J weekly sales pay-out, M..O pay for a grade)
        { under: 14000, s1: 15000, s2: 16000, s3: 17000, p1: 25, p2: 50, p3: 75, p4: 100, a: 300, b: 200, c: 100 },
        { under: 9000, s1: 10000, s2: 11000, s3: 12000, p1: 25, p2: 50, p3: 75, p4: 100, a: 400, b: 300, c: 200 },
        { under: '', s1: '', s2: '', s3: '', p1: '', p2: '', p3: '', p4: '', a: '', b: '', c: '' },
        { under: '', s1: '', s2: '', s3: '', p1: '', p2: '', p3: '', p4: '' },   // group 4 uses group 3's month levels and grade pay (K28:O28)
      ],
    };
  }
  function defaultStore() {
    return { name: '', num: '', pay: '', goal: 0.25, split: [0.13, 0.16, 0.19, 0.15, 0.12, 0.12, 0.13], orangeAt: 36, redAt: 39, otMult: 1.5, close: 0.02 };
  }
  const emptyShifts = () => Array.from({ length: WEEKS }, () => Array.from({ length: DAYS }, () => [null, null]));
  const five = () => ['', '', '', '', ''];
  function newPerson(name) { return { name: name || '', minor: false, w: emptyShifts() }; }
  function newMonth(start, from) {
    const m = {
      id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), start,
      sales: five(),                                   // WEEK n!C3 expected sales
      people: Array.from({ length: 9 }, () => newPerson()),
      vendors: [{ name: 'Reinhart / Sysco', goal: 0.29, spent: five() }, { name: 'Other', goal: 0, spent: five() }, { name: 'Other', goal: 0, spent: five() }],
      actual: five(), catering: five(), reg: five(), ot: five(), officer: five(), taxes: five(), fees: five(), short: five(), fines: five(),
      hdv: 'PASS',
    };
    if (from) {   // a new month keeps the names and the vendor list of the month before
      m.people = from.people.filter((p) => p.name.trim()).map((p) => ({ name: p.name, minor: !!p.minor, w: emptyShifts() }));
      while (m.people.length < 9) m.people.push(newPerson());
      m.vendors = from.vendors.map((v) => ({ name: v.name, goal: v.goal, spent: five() }));
    }
    return m;
  }

  // ---- WEEK tab ----
  // one shift: MOD(out-in,1)*24. Times are minutes after midnight; out before in = past midnight.
  const shiftHours = (s) => (s && isNum(s[0]) && isNum(s[1]) ? (((s[1] - s[0]) % 1440) + 1440) % 1440 / 60 : 0);
  function week(store, month, w) {
    const sales = N(month.sales[w]), pay = N(store.pay), goal = N(store.goal);
    const personHours = month.people.map((p) => round2(p.w[w].reduce((t, s) => t + shiftHours(s), 0)));          // Q9..Q25
    const dayHours = Array.from({ length: DAYS }, (_, d) => round2(month.people.reduce((t, p) => t + shiftHours(p.w[w][d]), 0)));   // row 29
    const expDay = store.split.map((pct) => (sales === 0 ? '' : sales * N(pct)));                                // row 27
    const afford = expDay.map((e) => (sales === 0 || pay === 0 ? '' : e * goal / pay));                          // row 28
    const affordWeek = sales === 0 || pay === 0 ? '' : afford.reduce((t, x) => t + x, 0);                        // Q28
    const hours = round2(personHours.reduce((t, x) => t + x, 0));                                                // Q29
    const left = afford.map((a, d) => (a === '' ? '' : a - dayHours[d]));                                        // row 30
    const leftWeek = affordWeek === '' ? '' : affordWeek - hours;
    const labor = expDay.map((e, d) => (e === '' || pay === 0 || e === 0 ? '' : dayHours[d] * pay / e));         // row 31
    const laborWeek = sales === 0 || pay === 0 ? '' : hours * pay / sales;                                       // Q31
    const status = !isNum(laborWeek) ? 'none' : laborWeek <= goal ? 'good' : laborWeek <= goal + N(store.close) ? 'close' : 'over';   // O3
    return { sales, personHours, dayHours, expDay, afford, affordWeek, hours, left, leftWeek, labor, laborWeek, status };
  }

  // ---- BONUS RULES look-ups ----
  function groupOf(store, rules) {      // MONTH!G37
    const n = parseFloat(String(store.num).trim());
    if (!isFinite(n)) return 0;
    const row = rules.stores.find((s) => parseFloat(String(s.num).trim()) === n);
    const g = row ? Math.trunc(N(Number(row.group))) : 0;
    return g >= 1 && g <= 4 ? g : 0;
  }
  function groupRow(rules, g) {         // rows 25:28 with K, L (month levels) and M..O (grade pay; group 4 = group 3)
    const r = rules.groups[g - 1] || {}, r3 = rules.groups[2] || {};
    const lvl = g === 4 ? r3 : r, pay = g === 4 ? r3 : r;
    return {
      under: N(r.under), s1: N(r.s1), s2: N(r.s2), s3: N(r.s3), p1: N(r.p1), p2: N(r.p2), p3: N(r.p3), p4: N(r.p4),
      level2: N(lvl.s1) * N(rules.weeksForLevel), level3: N(lvl.s2) * N(rules.weeksForLevel),
      a: N(pay.a), b: N(pay.b), c: N(pay.c),
    };
  }
  const grade = (pct, steps) => (pct === '' ? '' : pct <= steps[0] ? 'A' : pct <= steps[1] ? 'B' : pct <= steps[2] ? 'C' : 'F');

  // ---- FOOD COST + MONTH tabs ----
  function month(store, rules, m) {
    const wk = Array.from({ length: WEEKS }, (_, w) => week(store, m, w));
    const pay = N(store.pay), sum = (a) => a.reduce((t, x) => t + N(x), 0);
    const g = groupOf(store, rules), G = g ? groupRow(rules, g) : null;
    const expected = wk.map((x) => (x.sales === 0 ? '' : x.sales));                                       // row 8
    const actual = m.actual.map((x) => (isNum(x) ? x : ''));                                              // row 9
    const actualM = sum(actual);                                                                           // G9
    const diff = actual.map((a, w) => (a === '' || expected[w] === '' ? '' : a - expected[w]));          // row 10
    const cateringM = sum(m.catering);                                                                     // G11
    // FOOD COST
    const vendors = m.vendors.map((v) => {
      const budget = wk.map((x) => (x.sales === 0 ? '' : N(v.goal) * x.sales));                           // C9, E9 ...
      const spentM = sum(v.spent);                                                                         // M9
      const pct = actualM > 0 ? spentM / actualM : '';                                                     // N9
      return { budget, spentM, pct, vs: pct === '' ? '' : pct - N(v.goal) };                               // O9
    });
    const goalT = sum(m.vendors.map((v) => v.goal));                                                       // B12
    const budgetT = wk.map((_, w) => sum(vendors.map((v) => v.budget[w])));                                // C12 ...
    const bought = wk.map((_, w) => sum(m.vendors.map((v) => v.spent[w])));                                // D12 ... = MONTH row 13
    const boughtM = sum(bought);
    const foodPctT = actualM > 0 ? boughtM / actualM : '';                                                 // N12
    let worst = -1, worstVs = 0;                                                                           // A16
    vendors.forEach((v, i) => { if (isNum(v.vs) && v.vs > worstVs) { worstVs = v.vs; worst = i; } });
    const foodPct = actual.map((a, w) => (N(a) > 0 ? bought[w] / a : ''));                                 // row 14
    const foodPctM = actualM > 0 ? boughtM / actualM : '';
    const foodGrade = foodPct.map((p) => grade(p, rules.food)), foodGradeM = grade(foodPctM, rules.food); // row 15
    // LABOR
    const sched = wk.map((x) => x.hours);                                                                  // row 17
    const saved = wk.map((x, w) => (!isNum(m.reg[w]) && !isNum(m.ot[w]) ? '' : x.hours - N(m.reg[w]) - N(m.ot[w])));   // row 20
    const regPay = m.reg.map((h) => N(h) * pay), otPay = m.ot.map((h) => N(h) * pay * N(store.otMult));   // rows 21, 22
    const empPay = regPay.map((x, w) => x + otPay[w] + N(m.officer[w]));                                   // row 24
    const payroll = empPay.map((x, w) => x + N(m.taxes[w]) + N(m.fees[w]));                                // row 27
    const payrollM = sum(payroll);
    const laborPct = actual.map((a, w) => (N(a) > 0 ? payroll[w] / a : ''));                               // row 28
    const laborPctM = actualM > 0 ? payrollM / actualM : '';
    const laborGrade = laborPct.map((p) => grade(p, rules.labor)), laborGradeM = grade(laborPctM, rules.labor);   // row 29
    const shortM = m.short.reduce((t, x) => t + Math.abs(N(x)), 0), finesM = m.fines.reduce((t, x) => t + Math.abs(N(x)), 0);   // G31, G32
    // BONUS
    const weekPay = actual.map((a) => {                                                                    // row 34
      const v = N(a);
      if (!G || v <= 0 || v < G.under) return 0;
      return v <= G.s1 ? G.p1 : v <= G.s2 ? G.p2 : v <= G.s3 ? G.p3 : G.p4;
    });
    const weekPayM = sum(weekPay);
    const gradePay = (gr) => (!G || gr === '' || gr === 'F' ? 0 : gr === 'A' ? G.a : gr === 'B' ? G.b : G.c);
    const foodPay = gradePay(foodGradeM), laborPay = gradePay(laborGradeM);                                // G38, G39
    const noCatering = actualM - cateringM;                                                                // G41
    const mult = !G || actualM <= 0 ? 0 : noCatering > G.level3 ? N(rules.mult[2]) : noCatering > G.level2 ? N(rules.mult[1]) : N(rules.mult[0]);   // G42
    const level = mult === 0 ? 0 : mult === N(rules.mult[2]) ? 3 : mult === N(rules.mult[1]) ? 2 : 1;      // B42
    const multPay = (foodPay + laborPay) * mult;                                                           // G43
    const cateringPay = cateringM * N(rules.catering);                                                     // G45
    const why = !g ? 'nostore' : foodGradeM === '' || laborGradeM === '' ? 'nosales' : foodGradeM === 'F' ? 'food' : laborGradeM === 'F' ? 'labor'
      : String(m.hdv || '').trim().toUpperCase() === 'FAIL' ? 'hdv' : 'yes';                               // B46
    const takeOut = shortM + finesM;                                                                       // G47
    const bonus = why === 'yes' ? Math.max(0, multPay + weekPayM + cateringPay - takeOut) : 0;             // G48
    return {
      wk, group: g, G, expected, expectedM: sum(expected), actual, actualM, diff, diffM: sum(diff), cateringM,
      vendors, goalT, budgetT, bought, boughtM, foodPctT, foodVsT: foodPctT === '' ? '' : foodPctT - goalT, worst, worstVs,
      foodPct, foodPctM, foodGrade, foodGradeM,
      sched, schedM: sum(sched), regM: sum(m.reg), otM: sum(m.ot), saved, savedM: sum(saved), regPay, regPayM: sum(regPay), otPay, otPayM: sum(otPay),
      officerM: sum(m.officer), empPay, empPayM: sum(empPay), taxesM: sum(m.taxes), feesM: sum(m.fees), payroll, payrollM, laborPct, laborPctM, laborGrade, laborGradeM,
      shortM, finesM, weekPay, weekPayM, foodPay, laborPay, flPay: foodPay + laborPay, noCatering, mult, level,
      levelNeeds: level === 3 ? G.level3 : level === 2 ? G.level2 : 0, multPay, cateringPay, why, qualified: why === 'yes', takeOut, bonus,
      rgm: bonus * N(rules.rgm), am: bonus * (1 - N(rules.rgm)),                                           // G49, G50
    };
  }

  // ---- DAY CHECK tab ----
  function dayCheck(store, M) {
    const goal = N(store.goal);
    const over = [], avg = [];
    for (let d = 0; d < DAYS; d++) {
      const v = M.wk.map((x) => x.labor[d]).filter(isNum);
      over.push(v.filter((x) => x > goal).length);                                                         // row 11
      avg.push(v.length ? v.reduce((t, x) => t + x, 0) / v.length : '');                                   // row 12
    }
    const any = M.wk.some((x) => x.labor.some(isNum)), max = Math.max(...over);
    return { over, avg, any, max, worstDay: max > 0 ? over.indexOf(max) : -1 };                            // A14
  }

  return { N, isNum, round2, WEEKS, DAYS, defaultRules, defaultStore, newMonth, newPerson, emptyShifts, shiftHours, week, groupOf, groupRow, grade, month, dayCheck };
});
