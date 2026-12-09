# Fills the owner's workbook with made-up numbers, lets LibreOffice work out every formula, and writes what Excel
# shows to cases.json. excel.test.mjs then checks that the app's maths (app/calc.js) gives the same answers.
# Run (needs the workbook, which is NOT kept in this repo):  python3 -I make_cases.py <workbook.xlsx> <work dir>
import sys, json, random, datetime, subprocess, os, glob
import openpyxl
src, work = sys.argv[1], sys.argv[2]
os.makedirs(work, exist_ok=True)
ROWS = [9, 11, 13, 15, 17, 19, 21, 23, 25]; INC = ['C', 'E', 'G', 'I', 'K', 'M', 'O']; OUTC = ['D', 'F', 'H', 'J', 'L', 'N', 'P']
WK = ['B', 'C', 'D', 'E', 'F']; SPENT = ['D', 'F', 'H', 'J', 'L']; BUD = ['C', 'E', 'G', 'I', 'K']
def t(mins): return datetime.time(mins // 60, mins % 60)
def blankable(rnd, f, p=0.15): return '' if rnd.random() < p else f()
cases = []
for n in range(40):
    rnd = random.Random(1000 + n)
    wb = openpyxl.load_workbook(src)
    st = wb['START HERE']
    big = rnd.random() < 0.5
    store = {'name': 'Test shop', 'num': rnd.choice(['870', '928', '12038', '12038', '25850', '555', '']),
             'pay': rnd.choice([12.5, 11, 13.25, 15, '' if n == 7 else 12]), 'goal': rnd.choice([0.25, 0.22, 0.2, 0.3]),
             'split': rnd.choice([[0.13, 0.16, 0.19, 0.15, 0.12, 0.12, 0.13], [0.1, 0.1, 0.2, 0.2, 0.2, 0.2, 0.0], [0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.10]]),
             'orangeAt': 36, 'redAt': 39, 'otMult': rnd.choice([1.5, 2]), 'close': 0.02}
    st['C5'] = store['name']; st['C6'] = int(store['num']) if store['num'] else None; st['C8'] = store['pay'] if store['pay'] != '' else None
    st['C9'] = store['goal']; st['C25'] = store['otMult']
    for d in range(7): st['C%d' % (13 + d)] = store['split'][d]
    month = {'start': '2027-01-06', 'sales': [], 'people': [], 'vendors': [], 'hdv': 'FAIL' if n % 9 == 4 else 'PASS'}
    base = rnd.choice([9500, 11500, 14500, 15500, 16500, 18000]) if big else rnd.choice([4000, 9000, 14000])
    for w in range(5):
        month['sales'].append(blankable(rnd, lambda: round(base * rnd.uniform(0.9, 1.1)), 0.12))
        wb['WEEK %d' % (w + 1)]['C3'] = month['sales'][w] if month['sales'][w] != '' else 0
    for p in range(9):
        person = {'name': 'Person %d' % (p + 1) if rnd.random() < 0.8 else '', 'minor': rnd.random() < 0.2, 'w': []}
        for w in range(5):
            ws = wb['WEEK %d' % (w + 1)]; days = []
            ws['A%d' % ROWS[p]] = person['name'] or None; ws['B%d' % ROWS[p]] = 'YES' if person['minor'] else None
            for d in range(7):
                r = rnd.random()
                if person['name'] == '' or r < 0.45: s = [None, None]
                elif r < 0.5: s = [rnd.randrange(36, 80) * 15, None]                      # IN without OUT: counts as 0 hours
                elif r < 0.55: s = [20 * 60, 1 * 60 + 30]                                 # past midnight
                else:
                    a = rnd.randrange(28, 70) * 15; s = [a, min(a + rnd.randrange(8, 36) * 15, 23 * 60 + 45)]
                if s[0] is not None: ws[INC[d] + str(ROWS[p])] = t(s[0])
                if s[1] is not None: ws[OUTC[d] + str(ROWS[p])] = t(s[1])
                days.append(s)
            person['w'].append(days)
        month['people'].append(person)
    fc = wb['FOOD COST']
    for v in range(3):
        ven = {'name': ['Main vendor', 'Bread', 'Drinks'][v], 'goal': [rnd.choice([0.29, 0.25, 0.2]), rnd.choice([0, 0.03]), rnd.choice([0, 0.02])][v], 'spent': []}
        fc['A%d' % (9 + v)] = ven['name']; fc['B%d' % (9 + v)] = ven['goal']
        for w in range(5):
            x = blankable(rnd, lambda: round(base * [rnd.uniform(0.22, 0.33), rnd.uniform(0, 0.04), rnd.uniform(0, 0.03)][v], 2), 0.2)
            ven['spent'].append(x)
            if x != '': fc[SPENT[w] + str(9 + v)] = x
        month['vendors'].append(ven)
    mo = wb['MONTH']; mo['G36'] = month['hdv']
    hrs = base * 0.22 / 12.5
    gens = {'actual': (9, lambda: round(base * rnd.uniform(0.85, 1.2), 2), 0.12), 'catering': (11, lambda: round(rnd.uniform(0, 900), 2), 0.5),
            'reg': (18, lambda: round(hrs * rnd.uniform(0.7, 1.15), 1), 0.15), 'ot': (19, lambda: round(rnd.uniform(0, 8), 1), 0.5),
            'officer': (23, lambda: round(rnd.uniform(0, 400), 2), 0.5), 'taxes': (25, lambda: round(rnd.uniform(50, 300), 2), 0.2),
            'fees': (26, lambda: round(rnd.uniform(5, 40), 2), 0.3), 'short': (31, lambda: round(rnd.uniform(-20, 30), 2), 0.6), 'fines': (32, lambda: round(rnd.uniform(0, 100), 2), 0.85)}
    for k, (row, f, pb) in gens.items():
        month[k] = []
        for w in range(5):
            x = blankable(rnd, f, pb); month[k].append(x)
            if x != '': mo[WK[w] + str(row)] = x
    if n == 3:                                   # an empty month: nothing typed
        pass
    wb.save(os.path.join(work, 'case%02d.xlsx' % n)); cases.append({'store': store, 'month': month})
subprocess.run(['soffice', '--headless', '--calc', '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', os.path.join(work, 'out')] + sorted(glob.glob(os.path.join(work, 'case*.xlsx'))), check=True, stdout=subprocess.DEVNULL)
def val(ws, ref):
    v = ws[ref].value
    return '' if v is None else v
for n, c in enumerate(cases):
    wb = openpyxl.load_workbook(os.path.join(work, 'out', 'case%02d.xlsx' % n), data_only=True)
    x = {'weeks': []}
    for w in range(5):
        ws = wb['WEEK %d' % (w + 1)]
        x['weeks'].append({'person': [val(ws, 'Q%d' % r) for r in ROWS], 'status': val(ws, 'O3'),
                           **{k: [val(ws, col + str(row)) for col in INC + ['Q']] for k, row in [('exp', 27), ('afford', 28), ('hours', 29), ('left', 30), ('labor', 31)]}})
    mo = wb['MONTH']
    x['month'] = {str(r): [val(mo, col + str(r)) for col in WK + ['G']] for r in [8, 10, 13, 14, 15, 17, 20, 21, 22, 24, 27, 28, 29, 34]}
    x['g'] = {str(r): val(mo, 'G%d' % r) for r in [9, 11, 18, 19, 23, 25, 26, 31, 32] + list(range(37, 51))}
    x['b46'] = val(mo, 'B46'); x['b42'] = val(mo, 'B42')
    fc = wb['FOOD COST']
    x['food'] = {'budget': [[val(fc, col + str(9 + v)) for col in BUD] for v in range(3)], 'm': [val(fc, 'M%d' % (9 + v)) for v in range(4)],
                 'n': [val(fc, 'N%d' % (9 + v)) for v in range(4)], 'o': [val(fc, 'O%d' % (9 + v)) for v in range(4)],
                 'total': [val(fc, col + '12') for col in ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L']], 'msg': val(fc, 'A16')}
    dc = wb['DAY CHECK']
    x['day'] = {'over': [val(dc, col + '11') for col in 'BCDEFGH'], 'avg': [val(dc, col + '12') for col in 'BCDEFGH'], 'msg': val(dc, 'A14')}
    c['excel'] = x
json.dump(cases, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cases.json'), 'w'))
print(len(cases), 'cases written')
