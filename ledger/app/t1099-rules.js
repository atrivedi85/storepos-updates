/* Ledger Desk: 1099 rules (Dec 25 2026). Pure, no page needed; money in whole cents.
   Checked Dec 25 2026 against the IRS Instructions for Forms 1099-MISC and 1099-NEC (Rev. December 2026):
   - services (1099-NEC box 1a), rent (1099-MISC box 1) and medical (box 6): $2,000 or more for payments made in 2026 ($600 through 2025; from 2027 the IRS adjusts it for prices)
   - money paid to a lawyer that is not the lawyer's own fee, such as a settlement (1099-MISC box 10): $600 or more
   - corporations (also an LLC taxed as one) need none, except lawyers and medical. Rent paid to a real estate agent or property manager needs none.
   - card and payment-app payments are not counted: the card company reports those (1099-K)
   - federal tax was held back: a form is needed whatever the amount
   S.t99 = { co: {…the payer}, people: [{ id, keys, label, name, biz, cls, lawyer, tt, tin, street, city, state, zip, email, w9 }], y: { 2026: { off: { txnId: 0|1 }, w2, p: { personId: { no, kind, held, sent: { kind: { cents, at, by } } } } } } }
   Tax numbers live only in the locked books: never in the history list, the AI's text, the address bar or a message. */
(function (root) {
  'use strict';
  const cents = v => Math.round((Number(v) || 0) * 100), digits = v => String(v || '').replace(/\D/g, '');
  const KIND = {
    nec: { form: '1099-NEC', box: '1a', name: 'Services', long: 'Work or services' }, rent: { form: '1099-MISC', box: '1', name: 'Rent', long: 'Rent' },
    medical: { form: '1099-MISC', box: '6', name: 'Medical', long: 'Medical or health care' }, gross: { form: '1099-MISC', box: '10', name: 'Lawyer settlement', long: 'Settlement money paid to a lawyer (not the lawyer\'s own fee)' } };
  const CLS = { person: 'Person or sole owner (also an LLC with one owner)', partner: 'Partnership (also an LLC taxed as one)', corp: 'Corporation (also an LLC taxed as a C or S corporation)', exempt: 'Government or tax-exempt', foreign: 'Not a US person (gave a W-8, not a W-9)' };
  const NO = { goods: 'Paid for goods, not work', wages: 'Employee (gets a W-2)', manager: 'Rent paid to a property manager or real estate agent', personal: 'Personal, not business', other: 'Other reason' };
  const limit = (kind, y) => (kind === 'gross' ? 60000 : Number(y) >= 2026 ? 200000 : 60000);
  // Due day of the year after: Jan 31, moved to Monday when it is a weekend
  const due = (y, md) => { const d = new Date(Date.UTC(Number(y) + 1, md[0] - 1, md[1])); while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
  const dueDates = y => ({ nec: due(y, [1, 31]), copy: due(y, [1, 31]), miscPaper: due(y, [2, 28]), misc: due(y, [3, 31]) });

  // One key per name: "Check 2041 Handyman Joe" and "HANDYMAN JOE #12" are the same. Never only a bank's wording.
  const clean = p => String(p || '').replace(/^\s*(?:check|chk|ck)\s*#?\s*\d*\s*[-–:]?\s*/i, '').replace(/\b(?:on-us check|ach|eft|debit|zelle|payment|pmt|to|transfer)\b/gi, ' ').replace(/[#*]?\b\d[\d-]*\b/g, ' ').replace(/\s+/g, ' ').trim();
  const keyOf = p => clean(p).toLowerCase().replace(/[’'.]/g, '').split(/[^a-z&]+/).filter(Boolean).slice(0, 5).join(' ');
  const COMPANY = /\b(inc|corp|corporation|incorporated|company|ltd|plc|bank|credit union|irs|usataxpymt|treasury|department|dept|dor|city of|county|state of|usps|ups|fedex|walmart|amazon|costco|sams club|menards|lowes|home depot|staples|office depot|best buy|target|ebay|spectrum|at&t|verizon|t-mobile|comcast|centerpoint|duke energy|expedia|booking|insurance|wyndham|choice hotels|hilton|marriott|google|microsoft|apple|intuit|adobe|walgreens|cvs|kroger|meijer|aldi|chase|citi|american express|discover|capital one)\b/i;
  const APP = /\b(paypal|venmo|cash ?app|square inc|sq|stripe)\b|\bsq ?\*/i, CARD = /\b(pos|debit card|check ?card|dbt crd|card purchase|visa|mastercard)\b/i;
  const LAW = /\b(attorney|attorneys|law office|law offices|law firm|law group|lawyer|legal|esq|law)\b/i;
  const WORK = new Set(['repairs', 'contract', 'legal', 'commissions', 'otherexp', 'advertising', 'asset']);

  const store = S => S.t99 || { co: {}, people: [], y: {} };
  const yearOf = (S, y) => store(S).y[y] || { off: {}, p: {} };
  const personFor = (S, key) => store(S).people.find(p => p.keys.includes(key)) || null;

  function tinProblem(tt, tin) {
    const d = digits(tin); if (!d) return 'Add the tax number';
    if (d.length !== 9) return 'A tax number has 9 digits';
    if (/^(\d)\1{8}$/.test(d) || d === '123456789') return 'That is not a real tax number';
    if (tt === 'EIN') return /^00/.test(d) ? 'An EIN never starts with 00' : '';
    if (d[0] === '9') return /^9\d\d(5\d|6[0-5]|7\d|8[0-8]|9[0-24-9])/.test(d) ? '' : 'That is not a valid Social Security number or ITIN';
    return /^(000|666)/.test(d) || d.slice(3, 5) === '00' || d.slice(5) === '0000' ? 'That is not a valid Social Security number' : '';
  }
  const showTin = (tt, tin) => { const d = digits(tin); return d.length !== 9 ? '' : tt === 'EIN' ? d.slice(0, 2) + '-' + d.slice(2) : d.slice(0, 3) + '-' + d.slice(3, 5) + '-' + d.slice(5); };
  const maskTin = (tt, tin) => { const d = digits(tin); return d.length !== 9 ? '' : (tt === 'EIN' ? '••-•••' : '•••-••-') + d.slice(5); };
  function missing(p) {
    const out = []; if (!p || !p.name) out.push('legal name'); if (!p || !p.cls) out.push('kind of business'); if (!p || tinProblem(p.tt, p.tin)) out.push('tax number');
    if (!p || !p.street || !p.city || !/^[A-Z]{2}$/.test(p.state || '') || !/^\d{5}(-?\d{4})?$/.test(p.zip || '')) out.push('address');
    return out;
  }
  const missingCo = c => { const out = []; if (!c || !c.name) out.push('legal name'); if (!c || tinProblem(c.tt || 'EIN', c.tin)) out.push('EIN'); if (!c || !c.street || !c.city || !/^[A-Z]{2}$/.test(c.state || '') || !/^\d{5}(-?\d{4})?$/.test(c.zip || '')) out.push('address'); if (!c || digits(c.phone).length !== 10) out.push('phone'); return out; };

  // Everyone who may need a form for the year. h = { live, acc, bucket(account), isUncat(t), isBankWording(name) }
  function build(S, y, h) {
    const yr = yearOf(S, y), groups = new Map(), unnamed = { n: 0, cents: 0, ids: [] }, incoming = [];
    const from = y + '-01-01', to = y + '-12-31';
    const put = (t, who, kind, uncat, key) => {
      const id = who ? 'p:' + who.id : 'k:' + key;
      let g = groups.get(id); if (!g) groups.set(id, g = { id, person: who, key, label: who ? who.label : clean(t.payee), kinds: {}, card: 0, cardN: 0, unsorted: 0, pays: [], law: false, corpLike: false });
      const a = h.acc(t.accountId) || {}, text = t.payee + ' ' + (t.memo || ''), c = -cents(t.amount), forced = yr.off[t.id];
      const card = a.type === 'liability' || APP.test(text) || CARD.test(text), counts = forced === undefined ? !card : forced === 0;
      const cat = h.acc(t.categoryId) || {};
      g.pays.push({ id: t.id, date: t.date, name: t.payee, memo: t.memo || '', cents: c, cat: cat.name || '', from: a.name || '', card, counts, kind });
      if (LAW.test(t.payee)) g.law = true;
      if (!who && COMPANY.test(t.payee)) g.corpLike = true;
      if (!counts) { if (card) { g.card += c; g.cardN++; } return; }
      if (uncat) g.unsorted += c;
      const k = g.kinds[kind] || (g.kinds[kind] = { cents: 0, n: 0 }); k.cents += c; k.n++;
    };
    h.live.forEach(t => {
      if (t.date < from || t.date > to || !t.amount) return;
      const a = h.acc(t.accountId), cat = h.acc(t.categoryId); if (!a || !cat) return;
      if (a.type !== 'asset' && !(a.type === 'liability' && a.detail === 'credit')) return;
      const uncat = h.isUncat(t), b = uncat ? '' : h.bucket(cat), key = keyOf(t.payee), nameless = !key || h.isBankWording(clean(t.payee)), who = nameless ? null : personFor(S, key);
      const work = uncat || b === 'rent' || WORK.has(b), spend = cat.type === 'expense' || b === 'asset' || uncat;
      if (!work && !(who && spend && b !== 'wages')) return;
      const mark = who && yr.p[who.id] || {}, kind = mark.kind || (b === 'rent' ? 'rent' : 'nec');
      if (nameless) { if (t.amount < 0 && a.type === 'asset') { unnamed.n++; unnamed.cents -= cents(t.amount); unnamed.ids.push(t.id); } return; }
      if (t.amount > 0) { incoming.push([t, who, kind, uncat, key]); return; }
      put(t, who, kind, uncat, key);
    });
    // money that came back from someone who was paid (a refund, a returned payment) takes the total down
    incoming.forEach(([t, who, kind, uncat, key]) => { if (groups.has(who ? 'p:' + who.id : 'k:' + key)) put(t, who, kind, uncat, key); });
    // someone set up by hand who has no line this year is still kept out of the way
    const rows = [];
    groups.forEach(g => {
      const p = g.person, m = p && yr.p[p.id] || {}, held = m.held || 0, kinds = Object.keys(g.kinds).filter(k => g.kinds[k].cents > 0);
      if (!kinds.length) kinds.push(m.kind || 'nec');
      const law = p && p.lawyer !== undefined ? !!p.lawyer : g.law;
      kinds.forEach((kind, i) => {
        const tot = g.kinds[kind] || { cents: 0, n: 0 }, lim = limit(kind, y), sent = m.sent && m.sent[kind] || null, r = { g, person: p, id: g.id + '|' + kind, label: g.label, kind, cents: tot.cents, n: tot.n, card: i ? 0 : g.card, cardN: i ? 0 : g.cardN, unsorted: g.unsorted, held: i ? 0 : held, law, sent, miss: missing(p), why: '' };
        const over = tot.cents >= lim || (r.held > 0);
        if (sent) { r.state = 'sent'; r.off = tot.cents - sent.cents; }
        else if (m.no) { r.state = 'no'; r.why = NO[m.no] || NO.other; }
        else if (p && p.cls === 'corp' && !law && kind !== 'medical' && kind !== 'gross') { r.state = 'no'; r.why = 'Corporation'; }
        else if (p && p.cls === 'exempt') { r.state = 'no'; r.why = CLS.exempt; }
        else if (p && p.cls === 'foreign') { r.state = 'no'; r.why = 'Not a US person: ask your accountant about Form 1042-S'; }
        else if (!over) { r.state = 'small'; r.why = tot.cents > 0 ? 'Under the limit' : g.card > 0 ? 'Paid by card or app only' : 'Nothing counted'; }
        else if (!p && g.corpLike && !law) { r.state = 'no'; r.guess = true; r.why = 'Looks like a company or store'; }
        else r.state = r.miss.length ? 'w9' : 'ready';
        rows.push(r);
      });
    });
    rows.sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label));
    const by = s => rows.filter(r => r.state === s), forms = by('ready').length + by('w9').length + by('sent').length;
    return { y, rows, need: rows.filter(r => /^(w9|ready|sent)$/.test(r.state)), no: by('no'), small: by('small'), unnamed, forms, ready: by('ready').length, w9: by('w9').length, sent: by('sent').length, due: dueDates(y), limit: limit('nec', y) };
  }

  // The list for an accountant or an e-file service. Only finished rows. A name can't start a formula in Excel.
  const HEAD = ['Form', 'Tax year', 'Box', 'Amount', 'Federal tax withheld', 'Payer name', 'Payer TIN', 'Payer address', 'Payer city', 'Payer state', 'Payer ZIP', 'Payer phone', 'Recipient name', 'Recipient business name', 'Recipient TIN type', 'Recipient TIN', 'Recipient address', 'Recipient city', 'Recipient state', 'Recipient ZIP', 'Recipient email'];
  const cell = v => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const tinType = p => (p.tt === 'EIN' ? 'EIN' : digits(p.tin)[0] === '9' ? 'ITIN' : 'SSN');
  function csv(co, rows, y) {
    const list = rows.filter(r => r.person && !r.miss.length && (r.state === 'ready' || r.state === 'sent'));
    return [HEAD].concat(list.map(r => { const p = r.person, k = KIND[r.kind]; return [k.form, y, k.box, (r.cents / 100).toFixed(2), r.held ? (r.held / 100).toFixed(2) : '', co.name, showTin(co.tt || 'EIN', co.tin), co.street, co.city, co.state, co.zip, digits(co.phone), p.name, p.biz || '', tinType(p), showTin(p.tt, p.tin), p.street, p.city, p.state, p.zip, p.email || '']; })).map(l => l.map(cell).join(',')).join('\r\n') + '\r\n';
  }
  root.Ledger1099Rules = { KIND, CLS, NO, cents, digits, limit, dueDates, keyOf, clean, build, csv, HEAD, tinProblem, showTin, maskTin, missing, missingCo, tinType, personFor, yearOf };
})(typeof window !== 'undefined' ? window : globalThis);
