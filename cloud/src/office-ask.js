// "✨ Ask" in the Back Office (POST /api/bo/ask, called from office.js after it has checked who is asking).
// Money comes from the Back Office's own GET /api/bo/book as the same person (`get`), for the places that login can open and no others.
// A payout card's Yes posts to the ordinary route /api/bo/entry; Undo is the ordinary "Remove" (/api/bo/entry/void, kept with a reason).
// Docs: docs/ask-flyfast-backoffice.md.
import { askRoute, aiRequest, RULES, clip, words, saidIt, amountSaid, parseWhen, matchNames, pick, namedPlace, mark, dayName, addDays, isDay, PERIODS } from './ask-kit.js';

const KINDS = ['money', 'payout', 'help'];
const OUT = { people: 'Cash paid to people', expense: 'Other cash expense', bank: 'Cash taken to the bank', empcheck: 'Employee check cashed', empdep: 'Employee checks taken to the bank' };
const usd = c => (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const niceDay = d => dayName(d).slice(0, 3) + ', ' + MONTH[Number(d.slice(5, 7)) - 1] + ' ' + Number(d.slice(8));
const MAX_ROWS = 40;
const HELP = 'I can show cash in, cards, payouts and what is left, by hotel, day or month, and compare two periods. I can add a cash payout. I cannot delete, or change hotels or people.';

const SYSTEM = () => RULES + 'This is the cash book of a hotel owner. Money in comes from the hotel front desk; payouts are cash taken out of the drawer.\n' +
  'The requests (give exactly one; leave out what was not said):\n' +
  '{"do":"money","what":"cash","hotel":"H1","when":"month","compare":"lastmonth","by":"day","payee":"copy"}  ' +
  '(a question. what is cash (cash taken in), card (card payments), checks, payouts (cash paid out), left (cash that should be on hand) or all. ' +
  'by is day, month or hotel, only when asked for. compare only when two periods are compared. payee only when the question is about money paid to one person or company.)\n' +
  '{"do":"payout","amount":"copy","payee":"copy","hotel":"H1","when":"today","kind":"people","category":"Repairs","note":"copy"}  ' +
  '(add cash taken out. payee = who was paid, without "the". kind is people (paid to a person or company), expense (bought something), bank (taken to the bank), empcheck (employee paycheck cashed) or empdep (those checks taken to the bank). ' +
  'category, only for expense: Supplies, Repairs, Gas, Food, Utilities, Laundry, Office or Other.)\n' +
  '{"do":"help"}  (anything else)\n' +
  '"when" and "compare" are one of ' + PERIODS.join(', ') + ', or copy the date words from the sentence.';

export function boAsk(L, req, who, H, get) {
  return askRoute(L, req, who, H, 'back office', async (text, body) => {
    const me = await get('me'), places = me.places.filter(p => p.active).slice(0, 30);
    if (!places.length) return { title: 'No hotel yet', note: 'No hotel is set up for you.' };
    // the person's own "today" (the screen sends it); never more than a day away from the server's
    const utc = new Date(H.now()).toISOString().slice(0, 10), today = isDay(body.today) && body.today >= addDays(utc, -1) && body.today <= addDays(utc, 1) ? body.today : utc;
    const ids = places.map(p => p.id);
    const paid = L.rows("SELECT DISTINCT payee name FROM bo_entry WHERE void=0 AND payee<>'' AND place IN (" + ids.map(() => '?').join(',') + ') LIMIT 2000', ...ids);
    const payees = matchNames(paid, text, 10);
    const user = 'Today is ' + dayName(today) + ' ' + today + '.\nHotels:\n' + places.map((p, i) => 'H' + (i + 1) + ' | ' + clip(p.name, 60)).join('\n') +
      '\nPeople paid before that may be meant:\n' + (payees.map(p => clip(p.name, 60)).join('\n') || '(none)') + '\n\nThe person says: ' + text + '\n\nAnswer with the JSON object only.';
    const o = await aiRequest(L, SYSTEM(), user, KINDS);
    if (!o) return { title: 'I did not understand that', note: HELP };
    if (o.do === 'help') return { title: 'What I can do', note: HELP };
    const said = namedPlace(text, places, pick(places, o.hotel, 'H')), hotel = said.place;   // a hotel nobody named is never assumed

    if (o.do === 'payout') {
      const amount = amountSaid(text, o.amount);
      if (!amount) return { title: 'How much?', note: 'Say it again with the amount, like "120 dollars to the plumber".' };
      let day = today;
      if (o.when != null) { const w = parseWhen(o.when, text, today, false); if (!w || w.from !== w.to) return { title: 'Which day?', note: 'Say today, yesterday or a date like 12 December.' }; day = w.from; }
      let payee = o.payee != null && saidIt(text, o.payee) ? clip(o.payee, 60) : '';
      const known = payee && paid.find(p => words(p.name).join(' ') === words(payee).join(' '));
      if (known) payee = known.name; else payee = payee.replace(/^\p{Ll}/u, c => c.toUpperCase());
      const kind = Object.hasOwn(OUT, o.kind) ? o.kind : payee ? 'people' : 'expense';
      if ((kind === 'people' || kind === 'empcheck') && payee.length < 2) return { title: kind === 'people' ? 'Paid to whom?' : 'Whose check?', note: 'Say it again with the name.' };
      const cat = kind === 'expense' ? (me.cats.includes(o.category) ? o.category : 'Other') : '';
      const note = o.note != null && saidIt(text, o.note) ? clip(o.note, 200) : '';
      const card = pl => ({ title: 'Add this payout?', rows: [['Hotel', pl.name], ['What', OUT[kind]], ...(kind === 'bank' || kind === 'empdep' ? [] : [[kind === 'empcheck' ? 'Employee' : kind === 'people' ? 'Paid to' : 'For', payee || cat]]), ...(cat && payee ? [['Type', cat]] : []), ['Amount', usd(Math.round(amount * 100))], ['Date', niceDay(day) + (day === today ? ' (today)' : '')], ...(note ? [['Note', note]] : [])],
        yes: 'Yes, add ' + usd(Math.round(amount * 100)), done: 'Added ' + usd(Math.round(amount * 100)) + ' at ' + pl.name + '.',
        post: { path: 'entry', body: { place: pl.id, day, kind, payee: kind === 'bank' || kind === 'empdep' ? '' : payee, cat, amount: amount.toFixed(2), note, ask: mark() } },
        undo: { path: 'entry/void', body: { reason: 'Undone right after it was added with Ask' }, done: 'Undone. It stays in the list, crossed out.' } });
      if (!said.sure && places.length > 1) return { title: 'Which hotel?', choices: places.map(p => ({ label: p.name, card: card(p) })) };
      return { card: card(hotel || places[0]) };
    }

    /* ---- a question ---- */
    const when = (v, fallback) => (v == null ? fallback && parseWhen(fallback, text, today, false) : parseWhen(v, text, today, false));
    const what = ['cash', 'card', 'checks', 'payouts', 'left', 'all'].includes(o.what) ? o.what : 'all';
    const w1 = when(o.when, 'week'), w2 = o.compare == null ? null : when(o.compare);
    if (!w1 || (o.compare != null && !w2)) return { title: 'Which dates?', note: 'Say today, this week, last month, November, or a date.' };
    const list = hotel ? [hotel] : places, errors = new Set();
    async function books(w) {   // one cash book per hotel for these dates (not before its count started, at most two years back)
      const out = [];
      for (const pl of list) {
        let from = w.from < pl.openDay ? pl.openDay : w.from;
        if (w.to < from) continue;
        if (from < addDays(w.to, -800)) from = addDays(w.to, -800);
        const b = await get('book?place=' + pl.id + '&from=' + from + '&to=' + w.to);
        if (b.hotelError) errors.add(pl.name);
        out.push({ pl, b });
      }
      return out;
    }
    const warn = () => [...errors].map(n => 'Hotel Desk numbers for ' + n + ' could not be read just now, so money in may be missing.');
    const where = hotel ? hotel.name : places.length === 1 ? places[0].name : 'all hotels';
    const one = await books(w1);
    if (!one.length) return { title: w1.label + ' · ' + where, note: 'Those dates are before the cash count started.' };

    const payeeAsked = o.payee != null && saidIt(text, o.payee) ? words(o.payee).filter(x => x !== 'the') : [];
    if (payeeAsked.length) {
      const hits = [];
      for (const { pl, b } of one) for (const e of b.entries) if (!e.void && payeeAsked.every(x => words((e.payee || '') + ' ' + (e.cat || '') + ' ' + (e.note || '')).includes(x))) hits.push({ ...e, hotel: pl.name });
      hits.sort((a, b) => (a.day < b.day ? 1 : -1));
      return { title: 'Paid out to "' + payeeAsked.join(' ') + '" · ' + w1.label, rows: [['Total', usd(hits.reduce((s, e) => s + e.amount, 0))], ['Times', String(hits.length)], ['Hotel', where]], notes: warn(),
        table: hits.length ? { head: ['Day', 'Hotel', 'Who / for', 'Amount'], rows: hits.slice(0, MAX_ROWS).map(e => [niceDay(e.day), e.hotel, e.payee || e.cat, usd(e.amount)]), right: [3], more: Math.max(0, hits.length - MAX_ROWS) } : null };
    }

    const COLS = { cash: ['Cash in', t => t.cash], card: ['Cards in', t => t.card], checks: ['Checks in', t => t.check], payouts: ['Payouts', t => t.people + t.expense], left: ['Cash left', null] };
    const keys = what === 'all' ? ['cash', 'card', 'payouts', 'left'] : [what];
    const value = (set, k) => set.reduce((s, x) => s + (k === 'left' ? x.b.closing : COLS[k][1](x.b.totals)), 0);
    const totalRows = set => {
      const t = k => set.reduce((s, x) => s + x.b.totals[k], 0), rows = [];
      for (const k of keys) {
        rows.push([COLS[k][0], usd(value(set, k))]);
        if (k === 'payouts') rows.push(['   paid to people', usd(t('people'))], ['   other expenses', usd(t('expense'))]);
      }
      if (keys.includes('payouts') && t('bank')) rows.push(['Taken to the bank (not a payout)', usd(t('bank'))]);
      if (keys.includes('payouts') && t('empcheck')) rows.push(['Employee checks cashed', usd(t('empcheck'))]);
      return rows;
    };
    if (w2) {
      const two = await books(w2);
      return { title: where + ': ' + w1.label + ' and ' + w2.label, notes: warn(),
        table: { head: ['', w1.short, w2.short, 'Difference'], rows: keys.map(k => { const a = value(one, k), b = value(two, k); return [COLS[k][0], usd(a), usd(b), (a - b > 0 ? '+' : '') + usd(a - b)]; }), right: [1, 2, 3] } };
    }
    let table = null;
    const head = first => [first, ...keys.map(k => COLS[k][0])], right = keys.map((_, i) => i + 1);
    if (o.by === 'day' || o.by === 'month') {
      const g = new Map();
      for (const { b } of one) for (const d of b.days) {
        const k = o.by === 'day' ? d.day : d.day.slice(0, 7), x = g.get(k) || g.set(k, { cash: 0, card: 0, checks: 0, payouts: 0, left: new Map() }).get(k);
        x.cash += d.cash; x.card += d.card; x.checks += d.check; x.payouts += d.people + d.expense; x.left.set(b.place.id, d.left);   // left = at the end of that day / month
      }
      const rows = [...g].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([k, x]) => [o.by === 'day' ? niceDay(k) : MONTH[Number(k.slice(5)) - 1] + ' ' + k.slice(0, 4), ...keys.map(c => usd(c === 'left' ? [...x.left.values()].reduce((s, v) => s + v, 0) : x[c]))]);
      table = { head: head(o.by === 'day' ? 'Day' : 'Month'), rows: rows.slice(0, MAX_ROWS), right, more: Math.max(0, rows.length - MAX_ROWS) };
    } else if (one.length > 1) table = { head: head('Hotel'), rows: one.map(x => [x.pl.name, ...keys.map(k => usd(value([x], k)))]), right };
    return { title: w1.label + ' · ' + where, rows: totalRows(one), table, notes: warn() };
  });
}
