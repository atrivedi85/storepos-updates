// "✨ Ask" in FlyFast (POST /api/ff/ask, called from flyfast.js after it has checked who is asking and for which company).
// Every look-up goes through FlyFast's own GET routes as the same person (`get`), so it can never see more than the screens do; for a branch
// clerk it is then narrowed to their own branch. A card's Yes posts to the ordinary routes /api/ff/inv/pay and /api/ff/deliver; a booking only
// fills the ordinary booking form, which the person saves. Docs: docs/ask-flyfast-backoffice.md.
import { askRoute, aiRequest, RULES, clip, words, saidIt, amountSaid, parseWhen, matchNames, alsoFits, pick, mark, dayName, PERIODS, namedPlace } from './ask-kit.js';

const KINDS = ['find', 'waiting', 'day', 'topay', 'tbb', 'trucks', 'short', 'book', 'pay', 'deliver', 'help'];
const PACKING = ['Box', 'Bag', 'Bundle', 'Carton', 'Drum', 'Parcel', 'Bora', 'Roll', 'Loose', 'Other'];
const PAYNAME = { PAID: 'Paid', TOPAY: 'To Pay', TBB: 'TBB', FOC: 'FOC' };
const MODES = { cash: 'Cash', upi: 'UPI', cheque: 'Cheque', bank: 'Bank' };
const rs = n => (n < 0 ? '-₹' : '₹') + Math.abs(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const sum = (a, f) => Math.round(a.reduce((s, x) => s + (Number(f(x)) || 0), 0) * 100) / 100;
const count = (n, one) => n.toLocaleString('en-IN') + ' ' + one + (n === 1 ? '' : 's');
const MAX_ROWS = 40;

const SYSTEM = () => RULES + 'This is a transport company booking system. An LR is one consignment (lorry receipt). "To Pay" = the receiver pays at delivery, "Paid" = the sender paid, "TBB" = monthly bill, "FOC" = free.\n' +
  'The requests (give exactly one; leave out what was not said):\n' +
  '{"do":"find","lr":"copy","mobile":"copy","party":"P1","name":"copy"}  (find an LR by its number, a mobile number or a party)\n' +
  '{"do":"waiting","branch":"B1"}  (goods lying at a branch: not loaded yet, or arrived and not delivered)\n' +
  '{"do":"day","branch":"B1","when":"today"}  (booking and collection for a day or period)\n' +
  '{"do":"topay","branch":"B1"}  (To Pay money not collected yet)\n' +
  '{"do":"tbb","party":"P1","name":"copy"}  (TBB outstanding, by party: who owes us)\n' +
  '{"do":"trucks","branch":"B1"}  (trucks on the way; branch = where they are going)\n' +
  '{"do":"short","branch":"B1"}  (LRs that did not come with the truck)\n' +
  '{"do":"book","from":"B1","to":"B2","cnor":"P1","cnorName":"copy","cnee":"P2","cneeName":"copy","qty":"copy","packing":"Box","said":"copy","pay":"TOPAY","amount":"copy"}  ' +
  '(start a new booking. cnor = sender, the party after "from". cnee = receiver, the party after "to". Use P numbers when the party is in the list, otherwise copy its name into cnorName / cneeName. ' +
  'to = destination branch. qty = number of packages, said = what is inside, amount = freight money. packing is one of ' + PACKING.join(', ') + '. pay is PAID, TOPAY, TBB or FOC.)\n' +
  '{"do":"pay","party":"P1","name":"copy","bill":"copy","amount":"copy","full":true,"mode":"cash","branch":"B1"}  (money received on a TBB bill; full = true only when the whole amount due was paid; mode is cash, upi, cheque or bank)\n' +
  '{"do":"deliver","lr":"copy","party":"P1","name":"copy","receiver":"copy","mode":"cash"}  (goods handed to the customer; receiver = the person who took them, only if a different name was said)\n' +
  '{"do":"help"}  (anything else)\n' +
  '"when" is one of ' + PERIODS.join(', ') + ', or copy the date words from the sentence.';

const HELP = 'I can find an LR, show what is waiting, today\'s booking and collection, To Pay not collected, TBB outstanding, trucks on the way and short LRs. I can also start a booking, record a TBB payment or mark a delivery. I cannot cancel, delete or change people.';

export function ffAsk(L, req, who, H, co, get, dayIST) {
  return askRoute(L, req, who, H, 'flyfast', async text => {
    const boot = await get('boot'), boss = boot.role === 'owner' || boot.role === 'manager', mine = boss ? 0 : boot.branch, today = dayIST(Date.now());
    const branches = boot.branches.slice(0, 40), bname = id => (boot.branches.find(b => b.id === id) || {}).name || '';
    const parties = matchNames(boot.parties.filter(p => p.active), text, 15);
    const user = 'Today is ' + dayName(today) + ' ' + today + '.\nBranches:\n' + branches.map((b, i) => 'B' + (i + 1) + ' | ' + clip(b.name, 40) + ' | ' + b.code + (b.city ? ' | ' + clip(b.city, 40) : '')).join('\n') +
      '\nParties that may be meant:\n' + (parties.map((p, i) => 'P' + (i + 1) + ' | ' + clip(p.name, 80) + (p.city ? ' | ' + clip(p.city, 40) : '') + (p.tbb ? ' | TBB' : '')).join('\n') || '(none)') +
      '\n\nThe person says: ' + text + '\n\nAnswer with the JSON object only.';
    const o = await aiRequest(L, SYSTEM(), user, KINDS);
    if (!o) return { title: 'I did not understand that', note: HELP };
    if (o.do === 'help') return { title: 'What I can do', note: HELP };

    const branchSaid = v => namedPlace(text, branches, pick(branches, v, 'B'), b => [b.name, b.code, b.city]).place;   // never a branch nobody named
    const onlyOwn = () => ({ title: 'Only your branch', note: 'You can only see ' + bname(mine) + ' branch.' });
    // which branch a question is about: the clerk's own; for owner / manager the one said, or 0 = all
    const scope = () => { const b = branchSaid(o.branch); if (!boss) return b && b.id !== mine ? null : mine; return b ? b.id : 0; };
    const where = id => (id ? bname(id) : 'all branches');
    const link = (t, hash) => ({ text: t, href: hash });
    const table = (head, rows, foot, right) => ({ head, rows: rows.slice(0, MAX_ROWS), foot, right, more: rows.length > MAX_ROWS ? rows.length - MAX_ROWS : 0 });
    const lrLine = r => [{ t: r.no, href: '#/lr/' + encodeURIComponent(r.no) }, r.cneeName, String(r.pkgs), PAYNAME[r.pay] || r.pay, rs(r.total)];
    const lrTable = (rows, first) => table(['LR', first || 'Receiver', 'Pkgs', 'Type', 'Amount'], rows.map(lrLine), rows.length > 1 ? [count(rows.length, 'LR'), '', String(sum(rows, r => r.pkgs)), '', rs(sum(rows, r => r.total))] : null, [2, 4]);

    // the party or parties meant: the one the AI picked (and any other that fits the words just as well), else the copied name
    function partiesMeant(num, name) {
      const p = pick(parties, num, 'P'); if (p) return parties.filter(x => x.id === p.id || alsoFits(p, x));
      const n = clip(name, 80); if (n.length < 3 || !saidIt(text, n)) return [];
      const w = words(n); return boot.parties.filter(x => w.every(k => words(x.name).includes(k))).slice(0, 15);
    }
    const askedParty = () => o.party != null || o.name != null;

    if (o.do === 'find') {
      const clerkSees = r => boss || r.frm === mine || r.dest === mine;
      let rows = null, title = '';
      const digits = String(o.mobile || '').replace(/\D/g, ''), typed = text.replace(/(\d)[\s-](?=\d)/g, '$1');
      if (o.lr != null && saidIt(text, o.lr)) {
        const w = words(o.lr).filter(x => !['lr', 'no', 'number'].includes(x)), n = w[w.length - 1], code = w.length > 1 ? w.slice(0, -1).join('').toUpperCase() : '';
        if (!/^\d+$/.test(n || '')) return { title: 'Which LR?', note: 'Say the LR number, like ' + ((branches[0] || {}).code || 'ABC') + '-12.' };
        const codes = code ? [code] : branches.map(b => String(b.code).toUpperCase());
        rows = [];
        for (const c of codes) { try { const r = (await get('lr/get?no=' + encodeURIComponent(c + '-' + n))).lr; if (clerkSees(r)) rows.push(r); } catch (e) { /* none with that number */ } }
        title = 'LR ' + (code ? code + '-' : 'number ') + n;
      } else if (digits.length >= 6 && typed.includes(digits)) {
        const ps = boot.parties.filter(p => String(p.phone || '').replace(/\D/g, '').includes(digits)).slice(0, 10);
        rows = [];
        for (const p of ps) rows.push(...(await get('lrs?all=1&party=' + p.id)).lrs);
        title = 'Mobile ' + digits;
      } else if (askedParty()) {
        const ps = partiesMeant(o.party, o.name);
        rows = [];
        for (const p of ps) rows.push(...(await get('lrs?all=1&party=' + p.id)).lrs);
        title = ps.length ? ps.map(p => p.name).slice(0, 3).join(', ') : 'No party with that name';
      }
      if (rows === null) return { title: 'Which LR?', note: 'Say the LR number, the party name or the mobile number.' };
      rows = [...new Map(rows.filter(clerkSees).map(r => [r.id, r])).values()].sort((a, b) => b.id - a.id);
      if (!rows.length) return { title, note: 'No LR found' + (boss ? '.' : ' for ' + bname(mine) + ' branch.') };
      if (rows.length === 1) {
        const r = rows[0];
        return { title: 'LR ' + r.no + ' · ' + r.status, rows: [['Date', r.day.split('-').reverse().join('-')], ['From → To', r.frmName + ' → ' + r.destName], ['Sender', r.cnorName], ['Receiver', r.cneeName], ['Packages', String(r.pkgs)], [PAYNAME[r.pay] || r.pay, rs(r.total)]], link: link('Open LR ' + r.no, '#/lr/' + encodeURIComponent(r.no)) };
      }
      return { title, note: count(rows.length, 'LR') + ', newest first', table: table(['LR', 'From → To', 'Receiver', 'Status', 'Amount'], rows.map(r => [{ t: r.no, href: '#/lr/' + encodeURIComponent(r.no) }, r.frmName + ' → ' + r.destName, r.cneeName, r.status, rs(r.total)]), null, [4]) };
    }

    if (['waiting', 'day', 'topay', 'trucks', 'short'].includes(o.do)) {
      const br = scope(); if (br === null) return onlyOwn();
      if (o.do === 'waiting') {
        const rows = (await get('report?kind=stock&branch=' + br)).rows, load = rows.filter(r => r.status === 'booked'), hand = rows.filter(r => r.status === 'received');
        return { title: 'Waiting at ' + where(br), rows: [['Booked, not loaded on a truck', count(load.length, 'LR') + ' · ' + count(sum(load, r => r.pkgs), 'package')], ['Arrived, not delivered', count(hand.length, 'LR') + ' · ' + count(sum(hand, r => r.pkgs), 'package')]],
          table: rows.length ? table(['LR', 'Receiver', 'Pkgs', 'Waiting to', 'Amount'], [...hand, ...load].map(r => [{ t: r.no, href: '#/lr/' + encodeURIComponent(r.no) }, r.cneeName, String(r.pkgs), r.status === 'booked' ? 'Load' : 'Deliver', rs(r.total)]), null, [2, 4]) : null,
          link: link('Open the report', '#/reports?kind=stock' + (br ? '&branch=' + br : '')) };
      }
      if (o.do === 'day') {
        const w = o.when == null ? parseWhen('today', text, today) : parseWhen(o.when, text, today, true);
        if (!w) return { title: 'Which day?', note: 'Say today, yesterday, this month, or a date like 12 December.' };
        const q = '&from=' + w.from + '&to=' + w.to + '&branch=' + br;
        const [s, d] = [(await get('report?kind=summary' + q)).rows, (await get('report?kind=delivery' + q)).rows];
        const tot = k => sum(s, r => r[k]), toPayGot = sum(d.filter(r => r.pay === 'TOPAY'), r => r.delivery.collected);
        return { title: w.label + ' · ' + where(br), rows: [['Booked', count(tot('lrs'), 'LR') + ' · ' + count(tot('pkgs'), 'package')], ['Booking total', rs(tot('PAID') + tot('TOPAY') + tot('TBB'))], ['Paid', rs(tot('PAID'))], ['To Pay', rs(tot('TOPAY'))], ['TBB', rs(tot('TBB'))],
          ['To Pay collected at delivery', rs(toPayGot)], ['All money in', rs(tot('income'))], ['Money out', rs(tot('expense'))], ['Net', rs(tot('net'))]],
          table: s.length > 1 ? table(['Branch', 'LRs', 'Booking', 'Money in', 'Net'], s.map(r => [r.branch, String(r.lrs), rs(r.PAID + r.TOPAY + r.TBB), rs(r.income), rs(r.net)]), null, [1, 2, 3, 4]) : null,
          link: link('Open the report', '#/reports?kind=summary' + q) };
      }
      if (o.do === 'topay') {
        const rows = [];
        for (const st of ['received', 'dispatched', 'booked']) rows.push(...(await get('lrs?pay=TOPAY&status=' + st + (br ? '&dest=' + br : ''))).lrs);
        return { title: 'To Pay not collected · ' + where(br), rows: [['Total to collect', rs(sum(rows, r => r.total))], ['Arrived, waiting for the customer', rs(sum(rows.filter(r => r.status === 'received'), r => r.total))], ['Still on the way or not loaded', rs(sum(rows.filter(r => r.status !== 'received'), r => r.total))]],
          table: rows.length ? lrTable(rows) : null, link: link('Open Delivery', '#/delivery' + (br ? '?dest=' + br : '')) };
      }
      if (o.do === 'trucks') {
        const q = br ? '&dest=' + br : '', all = [...(await get('ls/list?status=dispatched' + q)).ls, ...(await get('ls/list?status=short' + q)).ls].filter(s => s.status === 'dispatched');
        return { title: 'Trucks on the way' + (br ? ' to ' + bname(br) : ''), note: all.length ? count(all.length, 'truck') : 'No trucks on the way.',
          table: all.length ? table(['Sheet', 'From → To', 'Truck', 'LRs', 'Pkgs'], all.map(s => [{ t: s.no, href: '#/ls/' + s.id }, s.frmName + ' → ' + s.destName, s.vehicle, String(s.lrCount), String(s.pkgs)]), null, [3, 4]) : null, link: link('Open Receive truck', '#/incoming') };
      }
      const rows = (await get('lrs?status=dispatched' + (br ? '&dest=' + br : ''))).lrs.filter(r => r.short);
      return { title: 'Short LRs · ' + where(br), note: rows.length ? count(rows.length, 'LR') + ' did not come with the truck' : 'No short LRs.', table: rows.length ? lrTable(rows) : null, link: link('Open Delivery', '#/delivery') };
    }

    // bills with money still due, as this person may see them (a clerk: their branch's bills)
    const dueBills = async () => (await get('inv/list?due=1')).invs.filter(i => boss || i.branch === mine).map(i => ({ ...i, due: Math.round((i.total - i.paid) * 100) / 100 }));
    async function tbbByParty() {
      if (boss) return (await get('report?kind=tbb')).rows;
      const out = {}, isTbb = new Set(boot.parties.filter(p => p.tbb).map(p => p.id));
      const row = (id, name) => (out[id] = out[id] || { party: id, name, unbilled: 0, lrs: 0, billedDue: 0 });
      for (const r of (await get('lrs?pay=TBB&unbilled=1&frm=' + mine)).lrs) { const s = isTbb.has(r.cnor), x = row(s ? r.cnor : r.cnee, s ? r.cnorName : r.cneeName); x.unbilled = sum([x.unbilled, r.total], v => v); x.lrs++; }
      for (const i of await dueBills()) { const x = row(i.party, i.partyName); x.billedDue = sum([x.billedDue, i.due], v => v); }
      return Object.values(out).sort((a, b) => b.unbilled + b.billedDue - a.unbilled - a.billedDue);
    }

    if (o.do === 'tbb') {
      let rows = await tbbByParty(), title = 'TBB outstanding' + (boss ? '' : ' · ' + bname(mine));
      if (askedParty()) { const ids = new Set(partiesMeant(o.party, o.name).map(p => p.id)); rows = rows.filter(r => ids.has(r.party)); if (!rows.length) return { title, note: 'Nothing is outstanding for that party' + (boss ? '.' : ' at your branch.') }; }
      return { title, rows: [['Total due', rs(sum(rows, r => r.unbilled + r.billedDue))], ['Not billed yet', rs(sum(rows, r => r.unbilled))], ['Billed, not paid', rs(sum(rows, r => r.billedDue))]],
        table: rows.length ? table(['Party', 'Not billed', 'Billed, due', 'Total'], rows.map(r => [{ t: r.name, href: '#/bills?party=' + r.party }, rs(r.unbilled), rs(r.billedDue), rs(r.unbilled + r.billedDue)]), null, [1, 2, 3]) : null, link: link('Open TBB bills', '#/bills') };
    }

    if (o.do === 'book') {
      const fill = { pay: PAYNAME[o.pay] ? o.pay : 'TOPAY' }, show = [], miss = [];
      const to = branchSaid(o.to), from = branchSaid(o.from);
      let frm = boss ? (from && from.active ? from.id : 0) : mine;
      if (!boss && from && from.id !== mine) miss.push('You can only book at ' + bname(mine) + ', so the booking branch stays ' + bname(mine) + '.');
      if (frm) { fill.frm = frm; show.push(['Booking branch', bname(frm)]); }
      if (to && to.active && to.id !== frm) { fill.dest = to.id; show.push(['Going to', to.name]); } else miss.push('Pick where it is going.');
      for (const [k, label] of [['cnor', 'Sender'], ['cnee', 'Receiver']]) {
        const p = pick(parties, o[k], 'P'), typed = clip(o[k + 'Name'], 80);
        if (p) { fill[k] = { id: p.id, name: p.name, phone: p.phone || '', gst: p.gst || '' }; show.push([label, p.name + (p.city ? ' · ' + p.city : '')]); if (parties.some(x => alsoFits(p, x))) miss.push('More than one party sounds like the ' + label.toLowerCase() + ': check it.'); }
        else if (typed.length >= 2 && saidIt(text, typed)) { const name = typed.replace(/(^|\s)\p{Ll}/gu, c => c.toUpperCase()); fill[k] = { name }; show.push([label, name + ' (new)']); }
        else miss.push('Type the ' + label.toLowerCase() + ' name.');
      }
      const qty = Math.round(amountSaid(text, o.qty));
      if (qty >= 1 && qty <= 99999) fill.qty = qty; else miss.push('Type how many packages.');
      fill.packing = PACKING.includes(o.packing) ? o.packing : 'Box';
      if (o.said != null && saidIt(text, o.said)) fill.said = clip(o.said, 60);
      if (fill.qty || fill.said) show.push(['Goods', [fill.qty, fill.packing, fill.said].filter(Boolean).join(' ')]);
      const amount = amountSaid(text, o.amount);
      if (amount && fill.pay !== 'FOC') { fill.freight = amount; show.push(['Freight', rs(amount)]); } else if (fill.pay !== 'FOC') miss.push('Type the freight.');
      show.push(['Payment', PAYNAME[fill.pay]]);
      return { title: 'New booking: check it and press Save', rows: show, notes: miss, open: { pay: fill.pay, fill } };
    }

    if (o.do === 'pay') {
      const bills = await dueBills(), billNo = o.bill != null && saidIt(text, o.bill) ? words(o.bill).filter(x => /^\d+$/.test(x)).pop() : '';
      let list;
      if (billNo) list = bills.filter(i => i.no === 'INV-' + billNo);
      else { const ids = new Set(partiesMeant(o.party, o.name).map(p => p.id)); if (!ids.size) return { title: 'Who paid?', note: 'Say the party name or the bill number.' }; list = bills.filter(i => ids.has(i.party)); }
      if (!list.length) return { title: 'No bill to pay against', note: billNo ? 'Bill INV-' + billNo + ' has nothing due' + (boss ? '.' : ' at your branch.') : 'That party has no unpaid bill' + (boss ? '.' : ' at your branch.') + ' Make the bill first on TBB bills.', link: link('Open TBB bills', '#/bills') };
      const amount = amountSaid(text, o.amount), full = o.full === true && o.amount == null;
      if (!amount && !full) return { title: 'How much was received?', note: 'Say it with the amount. Due: ' + list.slice(0, 5).map(i => i.no + ' ' + i.partyName + ' ' + rs(i.due)).join(', ') };
      const fits = list.filter(i => full || amount <= i.due);
      if (!fits.length) return { title: 'That is more than is due', note: 'You said ' + rs(amount) + '. Due: ' + list.slice(0, 5).map(i => i.no + ' ' + rs(i.due)).join(', ') + '.', link: link('Open TBB bills', '#/bills') };
      const mode = MODES[o.mode] || 'Cash', said = boss ? branchSaid(o.branch) : null;
      const card = i => { const br = boss ? (said ? said.id : i.branch) : mine, got = full ? i.due : amount;
        return { title: 'Record this payment?', rows: [['Party', i.partyName], ['Bill', i.no], ['Due now', rs(i.due)], ['Received', rs(got)], ['Paid by', mode], ['Money came to', bname(br)], ['Left to pay after', rs(i.due - got)]],
          yes: 'Yes, record ' + rs(got), done: 'Payment of ' + rs(got) + ' saved on ' + i.no + '.', post: { path: 'inv/pay?co=' + co, body: { id: i.id, amount: got, mode, branch: br, ask: mark() } } }; };
      return fits.length === 1 ? { card: card(fits[0]) } : { title: 'Which bill?', choices: fits.slice(0, 8).map(i => ({ label: i.no + ' · ' + i.partyName + ' · due ' + rs(i.due), card: card(i) })) };
    }

    if (o.do === 'deliver') {
      let list = [];
      if (o.lr != null && saidIt(text, o.lr)) {
        const w = words(o.lr).filter(x => !['lr', 'no', 'number'].includes(x)), n = w[w.length - 1], code = w.length > 1 ? w.slice(0, -1).join('').toUpperCase() : '';
        const found = [];
        if (/^\d+$/.test(n || '')) for (const c of code ? [code] : branches.map(b => String(b.code).toUpperCase())) { try { found.push((await get('lr/get?no=' + encodeURIComponent(c + '-' + n))).lr); } catch (e) { /* none */ } }
        const own = found.filter(r => boss || r.dest === mine);
        list = own.filter(r => r.status === 'received');
        if (!list.length) return { title: 'Cannot deliver that', note: !found.length ? 'No LR with that number.' : !own.length ? 'Only the destination branch can deliver it.' : own.map(r => 'LR ' + r.no + (r.status === 'delivered' ? ' is already delivered.' : r.status === 'cancelled' ? ' is cancelled.' : ' has not arrived yet.')).join(' ') };
      } else if (askedParty()) {
        const ids = new Set(partiesMeant(o.party, o.name).map(p => p.id));
        list = (await get('lrs?status=received' + (boss ? '' : '&dest=' + mine))).lrs.filter(r => ids.has(r.cnee));
        if (!list.length) return { title: 'Nothing to deliver', note: 'No goods are waiting for that party' + (boss ? '.' : ' at your branch.'), link: link('Open Delivery', '#/delivery') };
      } else return { title: 'Which one?', note: 'Say the LR number or the receiver name.' };
      const got = o.receiver != null && saidIt(text, o.receiver) ? clip(o.receiver, 60) : '', mode = o.mode === 'upi' ? 'UPI' : 'Cash';
      const card = r => { const due = r.pay === 'TOPAY' ? r.total : 0, by = got.length >= 2 ? got : r.cneeName;
        return { title: 'Mark LR ' + r.no + ' delivered?', rows: [['Receiver', r.cneeName], ['Goods taken by', by], ['Packages', String(r.pkgs)], [PAYNAME[r.pay] || r.pay, rs(r.total)], ['Collect now', rs(due)], ...(due ? [['Paid by', mode]] : [])],
          notes: ['For godown rent or a discount, use the Delivery screen.'], yes: due ? 'Yes, delivered, got ' + rs(due) : 'Yes, delivered', done: 'LR ' + r.no + ' delivered' + (due ? ', ' + rs(due) + ' collected.' : '.'),
          post: { path: 'deliver?co=' + co, body: { id: r.id, receiver: by, phone: r.cneePhone || '', mode, ask: mark() } } }; };
      return list.length === 1 ? { card: card(list[0]) } : { title: 'Which LR?', choices: list.slice(0, 8).map(r => ({ label: r.no + ' · ' + r.cneeName + ' · ' + r.pkgs + ' pkgs · ' + (PAYNAME[r.pay] || r.pay) + ' ' + rs(r.total), card: card(r) })) };
    }
    return { title: 'What I can do', note: HELP };
  });
}
