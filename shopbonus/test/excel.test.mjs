// Checks app/calc.js against the real workbook: cases.json holds 40 made-up months and what Excel (recalculated by
// LibreOffice, see make_cases.py) shows for each. Every number the app shows must match.   Run: node shopbonus/test/excel.test.mjs
import { createRequire } from 'node:module'; import fs from 'node:fs';
const require = createRequire(import.meta.url); const C = require('../app/calc.js');
const cases = JSON.parse(fs.readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));
let checks = 0; const bad = [];
const same = (a, b) => { if (a === '' || a === null || a === undefined) a = ''; if (b === '' || b === null || b === undefined) b = '';
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a), Math.abs(b));
  if (a === '' && b === 0) return false; return a === b; };
const eq = (n, what, got, want) => { checks++; if (!same(got, want)) bad.push(`case ${n} ${what}: app ${JSON.stringify(got)} / Excel ${JSON.stringify(want)}`); };
const STATUS = { none: 'Type sales (& pay/hr)', good: 'GOOD - under goal', close: 'CLOSE - a bit over', over: 'OVER - cut hours' };
const WHY = { nostore: 'Store # not found on BONUS RULES', nosales: "Type this month's sales first", food: 'NO - food cost is too high (grade F)', labor: 'NO - labor is too high (grade F)', hdv: 'NO - HDV failed', yes: 'YES - bonus is earned' };
cases.forEach((c, n) => {
  const store = c.store, rules = C.defaultRules(), m = c.month, x = c.excel;
  const M = C.month(store, rules, m);
  M.wk.forEach((w, i) => {
    const e = x.weeks[i];
    w.personHours.forEach((h, p) => eq(n, `week ${i + 1} person ${p + 1} hours`, h, e.person[p] === '' ? 0 : e.person[p]));
    [...w.expDay, w.sales === 0 ? '' : w.sales].forEach((v, d) => eq(n, `week ${i + 1} expected col ${d}`, v, e.exp[d]));
    [...w.afford, w.affordWeek].forEach((v, d) => eq(n, `week ${i + 1} afford col ${d}`, v, e.afford[d]));
    [...w.dayHours, w.hours].forEach((v, d) => eq(n, `week ${i + 1} hours col ${d}`, v, e.hours[d]));
    [...w.left, w.leftWeek].forEach((v, d) => eq(n, `week ${i + 1} left col ${d}`, v, e.left[d]));
    [...w.labor, w.laborWeek].forEach((v, d) => eq(n, `week ${i + 1} labor col ${d}`, v, e.labor[d]));
    eq(n, `week ${i + 1} status`, STATUS[w.status], e.status);
  });
  const rows = { 8: [M.expected, M.expectedM], 10: [M.diff, M.diffM], 13: [M.bought, M.boughtM], 14: [M.foodPct, M.foodPctM], 15: [M.foodGrade, M.foodGradeM], 17: [M.sched, M.schedM],
    20: [M.saved, M.savedM], 21: [M.regPay, M.regPayM], 22: [M.otPay, M.otPayM], 24: [M.empPay, M.empPayM], 27: [M.payroll, M.payrollM], 28: [M.laborPct, M.laborPctM], 29: [M.laborGrade, M.laborGradeM], 34: [M.weekPay, M.weekPayM] };
  for (const [r, [arr, tot]] of Object.entries(rows)) [...arr, tot].forEach((v, i) => eq(n, `MONTH row ${r} col ${i}`, v, x.month[r][i]));
  const g = { 9: M.actualM, 11: M.cateringM, 18: M.regM, 19: M.otM, 23: M.officerM, 25: M.taxesM, 26: M.feesM, 31: M.shortM, 32: M.finesM, 37: M.group, 38: M.foodPay, 39: M.laborPay, 40: M.flPay, 41: M.noCatering,
    42: M.mult, 43: M.multPay, 44: M.weekPayM, 45: M.cateringPay, 46: M.qualified ? 'YES' : 'NO', 47: M.takeOut, 48: M.bonus, 49: M.rgm, 50: M.am };
  for (const [r, v] of Object.entries(g)) eq(n, `MONTH G${r}`, v, x.g[r]);
  eq(n, 'MONTH B46', WHY[M.why], x.b46);
  eq(n, 'MONTH B42 level', M.level ? `Level ${M.level === 1 ? 'base' : M.level}` : '', String(x.b42).split(' (')[0]);
  M.vendors.forEach((v, i) => { v.budget.forEach((b, w) => eq(n, `FOOD budget v${i} w${w}`, b, x.food.budget[i][w])); eq(n, `FOOD M v${i}`, v.spentM, x.food.m[i]); eq(n, `FOOD N v${i}`, v.pct, x.food.n[i]); eq(n, `FOOD O v${i}`, v.vs, x.food.o[i]); });
  eq(n, 'FOOD B12', M.goalT, x.food.total[0]);
  M.budgetT.forEach((b, w) => eq(n, `FOOD budget total w${w}`, b, x.food.total[1 + 2 * w])); M.bought.forEach((b, w) => eq(n, `FOOD spent total w${w}`, b, x.food.total[2 + 2 * w]));
  eq(n, 'FOOD M12', M.boughtM, x.food.m[3]); eq(n, 'FOOD N12', M.foodPctT, x.food.n[3]); eq(n, 'FOOD O12', M.foodVsT, x.food.o[3]);
  const fmsg = M.actualM === 0 ? 'Type ACTUAL' : M.worst < 0 ? 'Nobody is over' : m.vendors[M.worst].name + ' is the vendor';
  eq(n, 'FOOD A16', fmsg, String(x.food.msg).slice(0, fmsg.length));
  const D = C.dayCheck(store, M);
  D.over.forEach((v, d) => eq(n, `DAY over ${d}`, v, x.day.over[d])); D.avg.forEach((v, d) => eq(n, `DAY avg ${d}`, v, x.day.avg[d]));
  const days = ['Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue'];
  const dmsg = !D.any ? 'Type expected sales' : D.worstDay < 0 ? 'No problem day' : `Most frequent problem day: ${days[D.worstDay]}  -  over goal in ${D.max} of the weeks.`;
  eq(n, 'DAY A14', dmsg, String(x.day.msg).slice(0, dmsg.length));
});
if (bad.length) { console.log(bad.slice(0, 40).join('\n')); console.log(`${bad.length} of ${checks} checks FAILED`); process.exit(1); }
console.log(`ALL ${checks} checks match Excel (${cases.length} months)`);
