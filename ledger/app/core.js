/* Ledger Desk core: QBO/OFX parsing and double-entry math. No DOM here. */
(function (root) {
  'use strict';

  // ---------- QBO / OFX parsing (works for OFX 1.x SGML and OFX 2.x XML) ----------
  function leaf(block, tag) {
    const m = new RegExp('<' + tag + '>\\s*([^<\\r\\n]*)', 'i').exec(block);
    return m ? decodeEntities(m[1].trim()) : '';
  }
  function blocks(text, tag) {
    const out = [];
    const re = new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>', 'gi');
    let m;
    while ((m = re.exec(text))) out.push(m[1]);
    // SGML files sometimes omit closing tags on STMTTRN; fall back to splitting.
    if (!out.length && new RegExp('<' + tag + '>', 'i').test(text)) {
      const parts = text.split(new RegExp('<' + tag + '>', 'i')).slice(1);
      parts.forEach(p => out.push(p.split(/<\/?(BANKTRANLIST|STMTTRN)>/i)[0]));
    }
    return out;
  }
  function decodeEntities(s) {
    return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
  }
  function ofxDate(s) {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(s || '');
    return m ? m[1] + '-' + m[2] + '-' + m[3] : '';
  }
  function ofxAmount(s) {
    s = (s || '').replace(/\s/g, '');
    if (s.indexOf(',') > -1 && s.indexOf('.') === -1) s = s.replace(',', '.');
    s = s.replace(/,/g, '');
    const n = parseFloat(s);
    return isNaN(n) ? 0 : Math.round(n * 100) / 100;
  }

  function parseOFX(text) {
    const start = text.search(/<OFX>/i);
    if (start < 0) throw new Error('This file is not a QBO/OFX statement (no <OFX> section found).');
    const body = text.slice(start);
    const org = leaf(body, 'ORG') || leaf(body, 'INTU.BID') || '';
    const statements = [];
    const stmtBlocks = blocks(body, 'CCSTMTRS').map(b => ({ b, kind: 'credit' }))
      .concat(blocks(body, 'STMTRS').map(b => ({ b, kind: 'bank' })));
    stmtBlocks.forEach(({ b, kind }) => {
      const from = kind === 'credit' ? (blocks(b, 'CCACCTFROM')[0] || b) : (blocks(b, 'BANKACCTFROM')[0] || b);
      const acctId = leaf(from, 'ACCTID');
      const acctType = kind === 'credit' ? 'CREDITCARD' : (leaf(from, 'ACCTTYPE') || 'CHECKING').toUpperCase();
      const ledger = blocks(b, 'LEDGERBAL')[0];
      const txns = blocks(b, 'STMTTRN').map(t => {
        const name = leaf(t, 'NAME');
        const memo = leaf(t, 'MEMO');
        return {
          type: leaf(t, 'TRNTYPE').toUpperCase(),
          date: ofxDate(leaf(t, 'DTPOSTED') || leaf(t, 'DTUSER')),
          amount: ofxAmount(leaf(t, 'TRNAMT')),
          fitid: leaf(t, 'FITID'),
          payee: (name || memo || 'Unknown').replace(/\s+/g, ' ').trim(),
          memo: memo && memo !== name ? memo.replace(/\s+/g, ' ').trim() : '',
          checkNum: leaf(t, 'CHECKNUM'),
          sic: leaf(t, 'SIC') || leaf(t, 'MCC')
        };
      }).filter(t => t.date);
      statements.push({
        kind, acctId, acctType, org,
        currency: leaf(b, 'CURDEF') || 'USD',
        ledgerBalance: ledger ? ofxAmount(leaf(ledger, 'BALAMT')) : null,
        ledgerDate: ledger ? ofxDate(leaf(ledger, 'DTASOF')) : '',
        start: ofxDate(leaf(b, 'DTSTART')),
        end: ofxDate(leaf(b, 'DTEND')),
        txns
      });
    });
    if (!statements.length) throw new Error('No bank or credit card statement was found in this file.');
    return statements;
  }

  // ---------- Double-entry ledger ----------
  // A register transaction with amount `a` on account A and category C posts:
  //   Debit A by a, Credit C by a   (a > 0 = money into A / payment toward a card)
  const DEBIT_NORMAL = { asset: true, expense: true };
  function debits(txns, opts) {
    opts = opts || {};
    const d = {};
    txns.forEach(t => {
      if (opts.from && t.date < opts.from) return;
      if (opts.to && t.date > opts.to) return;
      if (t.lines) {
        for (const { accountId, cents } of t.lines) {
          d[accountId] = (d[accountId] || 0) + cents / 100;
        }
      } else {
        d[t.accountId] = (d[t.accountId] || 0) + t.amount;
        d[t.categoryId] = (d[t.categoryId] || 0) - t.amount;
      }
    });
    return d;
  }
  function natural(acc, debit) {
    const v = DEBIT_NORMAL[acc.type] ? debit : -debit;
    return Math.round((v || 0) * 100) / 100;
  }
  // Amount as seen from a category's side (e.g. an expense row shows a charge as +)
  function categoryAmount(cat, t) { return natural(cat, -t.amount); }

  function matchRule(rules, t) {
    const hay = (t.payee + ' ' + (t.memo || '')).toLowerCase();
    for (const r of rules) {
      if (!r.match) continue;
      const m = r.match.toLowerCase();
      if (r.sign === 'out' && t.amount >= 0) continue;
      if (r.sign === 'in' && t.amount < 0) continue;
      // "RETURN ITEM FEE A RAJU ..." is the bank's fee, not a payment to the name in the rule
      if (hay.indexOf(m) > -1 && !(m.indexOf('fee') < 0 && /^\W*(?:return(?:ed)?|paid|nsf|overdraft|unpaid) item (?:fee|charge)\b/.test(hay))) return r;
    }
    return null;
  }

  // Merchant key: first two words of the payee, without store numbers, locations or payment-processor prefixes
  function normPayee(p) {
    let s = (p || '').toLowerCase().replace(/[’']/g, '');
    s = s.replace(/^(sq|tst|sp|pp|paypal|in|py|dd|pos|ach|debit|purchase|checkcard|chk card|recurring)\s*\*\s*/, '');
    const words = s.split(/[^a-z&]+/).filter(w => w.length > 1);
    return words.slice(0, 2).join(' ');
  }

  // ---------- a bank's general wording is not a payee ----------
  // "On-Us Check", "Miscellaneous Charge", "POS Purchase", "CHECK 1234", "Online Transfer to CHK": every word is a banking word (or there
  // are no words at all). Such a name says nothing about who was paid, so nothing is remembered for it and it is never grouped with others.
  const BANK_WORDS = new Set(('on us check checks chk ck debit debits credit credits charge charges miscellaneous misc deposit deposits dep withdrawal withdrawals withdraw wd ' +
    'transfer transfers xfer trf trsf payment payments pmt pymt purchase purchases pos ach atm wire fee fees service svc item items electronic elec preauthorized preauth ' +
    'online mobile internet web branch counter teller cash returned return reversal adjustment adj interest int memo priority post posted posting override hold ' +
    'to from and of the for in at by aod dda lns loan loans ln savings sav checking account acct bill pay paid card visa mastercard point sale recurring external internal ' +
    'incoming outgoing domestic international other unknown transaction trans tran entry bank banking automatic direct overdraft od nsf stop monthly annual maintenance analysis ' +
    'statement paper thank you received ref reference number no id conf confirmation substitute image inclearing clearing cashed presented ' +
    'made via with your our this that was is are be been has have had will please call questions question about if or not see per as').split(' '));   // last line: filler words of bank notices
  const isBankWording = p => { const w = String(p || '').toLowerCase().replace(/[’']/g, '').split(/[^a-z&]+/).filter(x => x.length > 1); return !w.length || w.every(x => BANK_WORDS.has(x)); };

  // Some banks put only their own wording in the name of every line and who was really paid in the memo, right after the same wording:
  // name "On-Us Check", memo "On-Us Check A RAJU PAYROLL". Then the rest of the memo is the real name. Returns '' when there is nothing better:
  // the name is a real payee already, the memo does not start with it, or the rest is banking words too ("CK # 1176", "TRANSFER TO LOANS 123").
  function realPayee(payee, memo) {
    const p = String(payee || '').replace(/\s+/g, ' ').trim(), m = String(memo || '').replace(/\s+/g, ' ').trim();
    if (!p || !m || !isBankWording(p)) return '';
    if (m.length <= p.length || m.slice(0, p.length).toLowerCase() !== p.toLowerCase() || !/[\s\-–—:;,.*\/|#]/.test(m.charAt(p.length))) return '';
    const rest = m.slice(p.length).replace(/^[\s\-–—:;,.*\/|]+/, '').trim();
    return !rest || isBankWording(rest) ? '' : rest.slice(0, 120);
  }

  root.LedgerCore = { parseOFX, debits, natural, categoryAmount, matchRule, normPayee, ofxDate, ofxAmount, isBankWording, realPayee };
})(typeof window !== 'undefined' ? window : globalThis);
