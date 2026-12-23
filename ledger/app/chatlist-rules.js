/* Ledger Desk chat: the plain rules for understanding "show me those payments". No AI, no DOM, nothing sent anywhere.
   chatlist.js uses them; ledger/test/chatlist.test.mjs tests them.
   Words are matched WHOLE (or as the start of a word, 4 letters or more): "art" never matches CARTON. */
(function (root) {
  'use strict';
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const SHORT = { jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  const utc = (y, m, d) => new Date(Date.UTC(y, m, d));
  const usDate = s => s ? s.slice(5, 7) + '/' + s.slice(8, 10) + '/' + s.slice(0, 4) : '';

  // words that say how someone asks, never what about
  const STOP = new Set(('let lets lemme me my mine i im we us our you your u he she his her their they them those these that this it its ' +
    'see seen show shows showing shown list lists listing view display pull bring give get got find look looking search open want wanna need would could can will may might ' +
    'please pls plz kindly thanks thank hey hi ok okay yes no so then now also just only too again more other others same both each every all any some ' +
    'the a an of for from to at on in into by with and or but about as is are was were be been am do does did have has had there here ' +
    'what which who whom when where why how much many one ones thing things stuff item items entry entries line lines record records ' +
    'transaction transactions txn txns payment payments paid pay pays paying charge charges charged purchase purchases bought spend spent spending ' +
    'deposit deposits withdrawal withdrawals expense expenses income money amount amounts total totals sum altogether detail details detailed info information ' +
    'dollar dollars bucks made make came come went go going sent send received receive up out over under than less more above below between exactly ' +
    'month months year years week weeks day days date dates today yesterday last this next past recent latest newest oldest first biggest largest smallest highest lowest top ' +
    'table tables screen everything anything instead since until till before after during through card cards credit account accounts bank ' +
    'whats thats theres heres whos didnt dont').split(' '));
  // dropped when nothing in the books has them ("the hardware store")
  const FILLER = new Set('store stores shop place company business guy people vendor payee bill bills called named labeled says say contain contains containing like memo description'.split(' '));
  const ACCT_PLAIN = new Set('not income checking savings card cards credit business bank account the and elite gold platinum rewards cash main first'.split(' '));

  // ---------------- words ----------------
  function tokens(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9&]+/g, ' ').split(' ').filter(Boolean);
  }
  // whole word, the plural of it, or the start of a word when 4 letters or more
  function wordIs(q, w) {
    return q === w || (q.length >= 3 && (q + 's' === w || w + 's' === q || q + 'es' === w)) || (q.length >= 4 && w.startsWith(q)) || (q.endsWith('ies') && w === q.slice(0, -3) + 'y');
  }
  const has = (toks, q) => toks.some(w => wordIs(q, w));
  // all the words, or the words written together ("homedepot", "walmart" for WAL MART)
  function hasAll(toks, words) {
    if (words.every(w => has(toks, w))) return true;
    const j = words.join('');
    if (j.length < 5) return false;
    return toks.some((w, i) => w === j || w + (toks[i + 1] || '') === j);
  }
  // one letter wrong, missing, added or two swapped
  function near(a, b) {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) ||
      (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  }

  // ---------------- spelling ----------------
  const TYPOS = { shwo: 'show', sho: 'show', shw: 'show', hsow: 'show', shoe: 'show', se: 'see', teh: 'the', taht: 'that', thta: 'that', thsoe: 'those', thos: 'those', thoes: 'those', tose: 'those', thse: 'these', tehm: 'them', thm: 'them',
    waht: 'what', wht: 'what', wat: 'what', whcih: 'which', wich: 'which', y: 'why', trans: 'transactions', tranactions: 'transactions', txn: 'transaction', txns: 'transactions', pymt: 'payment', pymts: 'payments', pmt: 'payment', pmts: 'payments',
    sept: 'september', montly: 'monthly', mnth: 'month', yr: 'year', uncat: 'uncategorized', pls: 'please', plz: 'please', u: 'you', ur: 'your', r: 'are', dnt: 'dont', abt: 'about', frm: 'from', onyl: 'only', olny: 'only', jsut: 'just', toal: 'total', totla: 'total', ttl: 'total' };
  const KNOWN = ('show list those these them transaction transactions payment payments charges deposits details total category categorized uncategorized ' +
    'january february march april june july august september october november december please month amount checks which under above between account withdrawals expenses purchases').split(' ');
  function fix(word, vocab) {
    if (TYPOS[word]) return TYPOS[word];
    if (word.length < 5 || STOP.has(word) || MONTHS.includes(word) || /\d/.test(word) || (vocab && vocab.words.has(word))) return word;
    const hit = KNOWN.find(k => near(word, k) || (word.length >= 9 && k.length >= 9 && near(word.slice(0, -1), k)));
    return hit || word;
  }
  // lower case, spelling put right; money and dates keep their marks
  function clean(q, vocab) {
    return String(q || '').toLowerCase().replace(/[’']/g, '').replace(/[?!]+/g, ' ').replace(/[“”"()]/g, ' ').replace(/[,;:](?!\d)/g, ' ').replace(/\.(?!\d)/g, ' ')
      .replace(/[a-z]+/g, w => fix(w, vocab)).replace(/\s+/g, ' ').trim();
  }

  // ---------------- what the books have ----------------
  const isRegister = a => a.type === 'asset' || a.type === 'liability';
  const last4 = a => { const m = /(\d{4})\D*$/.exec(a.name || '') || /(\d{4})$/.exec(String(a.ofxId || '')); return m ? m[1] : ''; };
  function makeVocab(accounts, txns) {
    const words = new Set(), acc = new Map(accounts.map(a => [a.id, a]));
    txns.forEach(t => tokens(t.payee + ' ' + (t.memo || '') + ' ' + (t.origPayee || '')).forEach(w => words.add(w)));
    const cats = accounts.filter(a => !a.archived && a.sys !== 'uncatIn' && a.sys !== 'uncatOut' && a.sys !== 'obe' && a.sys !== 'deposits');
    cats.forEach(a => tokens(a.name).forEach(w => words.add(w)));
    return { accounts, cats, acc, words };
  }

  // ---------------- dates ----------------
  const MON = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)';
  const monthIndex = s => (MONTHS.indexOf(s) >= 0 ? MONTHS.indexOf(s) : SHORT[s]);
  // a part of a year: "first 6 months", "the first half of 2025", "2nd quarter", "last 3 months of the year", "year to date"
  const COUNT = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
  const NTH = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, last: -1 };
  function takePart(t, Y, M, D, today) {
    const OF = '(?: (?:of |in |for )?(?:(20\\d\\d)|(this|last|the) year))?', LEAD = '\\b(?:(?:in|for|during|of|from) )?(?:the )?';
    const year = (a, b) => (a ? +a : b === 'last' ? Y - 1 : Y);
    const made = (y, m0, m1, label, hit) => ({ from: iso(utc(y, m0, 1)), to: iso(utc(y, m1 + 1, 0)), label: label + ' of ' + y, hit });
    let m;
    if ((m = new RegExp(LEAD + '(first|1st|last) (\\d{1,2}|' + Object.keys(COUNT).join('|') + ') ?(?:months?|mos?)\\b' + OF).exec(t))) {
      const n = COUNT[m[2]] || +m[2], y = year(m[3], m[4]), first = m[1] !== 'last';
      if (n >= 1 && n <= 12 && (first || m[3] || m[4])) return made(y, first ? 0 : 12 - n, first ? n - 1 : 11, 'the ' + (first ? 'first ' : 'last ') + (n === 1 ? 'month' : n + ' months'), m[0]);
      if (!first && COUNT[m[2]]) return { from: iso(utc(Y, M - n, D)), to: today, label: 'in the last ' + n + ' months', hit: m[0] };
    }
    if ((m = new RegExp(LEAD + '(first|1st|second|2nd|last) half\\b' + OF).exec(t))) { const a = NTH[m[1]] === 1; return made(year(m[2], m[3]), a ? 0 : 6, a ? 5 : 11, 'the ' + (a ? 'first' : 'second') + ' half', m[0]); }
    if ((m = new RegExp(LEAD + '(first|1st|second|2nd|third|3rd|fourth|4th) (?:quarter|qtr)\\b' + OF).exec(t))) { const q = NTH[m[1]]; return made(year(m[2], m[3]), q * 3 - 3, q * 3 - 1, 'Q' + q, m[0]); }
    if ((m = /\b(?:year to date|ytd|so far this year|this year so far)\b/.exec(t))) return { from: Y + '-01-01', to: today, label: 'this year so far', hit: m[0] };
    return null;
  }
  function takeDates(t, today) {
    const Y = +today.slice(0, 4), M = +today.slice(5, 7) - 1, D = +today.slice(8, 10);
    const out = { from: '', to: '', label: '' };
    const monthRange = (y, m) => [iso(utc(y, m, 1)), iso(utc(y, m + 1, 0))];
    const yearFor = m => (m <= M ? Y : Y - 1);
    const set = (from, to, label, hit) => { out.from = from; out.to = to; out.label = label; t = t.replace(hit, ' '); };
    const day = (a, b, y) => { const yy = y ? (+y < 100 ? 2000 + +y : +y) : (utc(Y, +a - 1, +b) <= utc(Y, M, D) ? Y : Y - 1); return (+a >= 1 && +a <= 12 && +b >= 1 && +b <= 31) ? iso(utc(yy, +a - 1, +b)) : ''; };
    const md = '(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?';
    let m;
    t = t.replace(new RegExp('\\b(?:the )(?=' + MON + '\\b)', 'g'), '');
    const part = takePart(t, Y, M, D, today);
    if (part) set(part.from, part.to, part.label, part.hit);
    // "january 1st to june 31st": a day the month does not have is its last day
    else if ((m = new RegExp('\\b(?:from |between )?' + MON + ' (\\d{1,2})(?:st|nd|rd|th)?(?: (20\\d\\d))? ?(?:to|and|-|through|thru|until|till) ?' + MON + ' (\\d{1,2})(?:st|nd|rd|th)?\\b(?: (20\\d\\d))?').exec(t)) && +m[2] <= 31 && +m[5] <= 31) {
      const a = monthIndex(m[1]), b = monthIndex(m[4]), yb = m[6] ? +m[6] : yearFor(b), ya = m[3] ? +m[3] : (a <= b ? yb : yb - 1);
      const at = (y, i, d) => iso(utc(y, i, Math.min(d, utc(y, i + 1, 0).getUTCDate())));
      set(at(ya, a, +m[2]), at(yb, b, +m[5]), 'from ' + usDate(at(ya, a, +m[2])) + ' to ' + usDate(at(yb, b, +m[5])), m[0]);
    }
    // "3/1 to 3/15", "from march to june", "between may and july"
    else if ((m = new RegExp('\\b(?:from |between )?' + md + ' ?(?:to|and|-|through|thru|until) ?' + md + '\\b').exec(t)) && day(m[1], m[2], m[3]) && day(m[4], m[5], m[6])) set(day(m[1], m[2], m[3]), day(m[4], m[5], m[6]), 'from ' + usDate(day(m[1], m[2], m[3])) + ' to ' + usDate(day(m[4], m[5], m[6])), m[0]);
    else if ((m = new RegExp('\\b(?:from |between )?' + MON + '(?: (20\\d\\d))? ?(?:to|and|-|through|thru|until) ?' + MON + '\\b(?: (20\\d\\d))?').exec(t))) {
      const a = monthIndex(m[1]), b = monthIndex(m[3]), yb = m[4] ? +m[4] : yearFor(b), ya = m[2] ? +m[2] : (a <= b ? yb : yb - 1);
      set(monthRange(ya, a)[0], monthRange(yb, b)[1], cap(MONTHS[a]) + ' to ' + cap(MONTHS[b]) + ' ' + yb, m[0]);
    } else if ((m = new RegExp('\\b(since|after|from) ' + MON + '\\b(?! \\d{1,2}\\b)(?: (20\\d\\d))?').exec(t)) && m[1] !== 'from') {
      const i = monthIndex(m[2]), y = m[3] ? +m[3] : yearFor(i);
      set(m[1] === 'after' ? monthRange(y, i + 1)[0] : monthRange(y, i)[0], '', (m[1] === 'after' ? 'after ' : 'since ') + cap(MONTHS[i]) + ' ' + y, m[0]);
    } else if ((m = new RegExp('\\b(before) ' + MON + '\\b(?: (20\\d\\d))?').exec(t))) {
      const i = monthIndex(m[2]), y = m[3] ? +m[3] : yearFor(i);
      set('', iso(utc(y, i, 0)), 'before ' + cap(MONTHS[i]) + ' ' + y, m[0]);
    } else if ((m = new RegExp('\\b(?:(on|since|after|before) )?' + md + '\\b').exec(t)) && day(m[2], m[3], m[4])) {
      const d = day(m[2], m[3], m[4]);
      if (m[1] === 'since' || m[1] === 'after') set(d, '', m[1] + ' ' + usDate(d), m[0]); else if (m[1] === 'before') set('', d, 'before ' + usDate(d), m[0]); else set(d, d, 'on ' + usDate(d), m[0]);
    } else if ((m = new RegExp('\\b(?:on )?' + MON + ' (\\d{1,2})(?:st|nd|rd|th)?\\b(?: (20\\d\\d))?').exec(t)) && +m[2] <= 31) {
      const i = monthIndex(m[1]), y = m[3] ? +m[3] : (utc(Y, i, +m[2]) <= utc(Y, M, D) ? Y : Y - 1), d = iso(utc(y, i, +m[2]));
      set(d, d, 'on ' + usDate(d), m[0]);
    } else if ((m = /\b(?:in |for |the )?(?:last|past) (\d{1,3}) (day|week|month)s?\b/.exec(t))) {
      const n = +m[1], from = m[2] === 'month' ? utc(Y, M - n, D) : utc(Y, M, D - n * (m[2] === 'week' ? 7 : 1));
      set(iso(from), today, 'in the last ' + n + ' ' + m[2] + (n === 1 ? '' : 's'), m[0]);
    } else if ((m = /\b(this|last) (week|month|year|quarter)\b/.exec(t))) {
      const last = m[1] === 'last';
      if (m[2] === 'week') { const dow = utc(Y, M, D).getUTCDay(), start = D - ((dow + 6) % 7) - (last ? 7 : 0); set(iso(utc(Y, M, start)), iso(utc(Y, M, start + 6)), m[0], m[0]); }
      else if (m[2] === 'month') set(...monthRange(Y, M - (last ? 1 : 0)), m[0], m[0]);
      else if (m[2] === 'year') set((Y - (last ? 1 : 0)) + '-01-01', (Y - (last ? 1 : 0)) + '-12-31', m[0], m[0]);
      else { const q = Math.floor(M / 3) * 3 - (last ? 3 : 0); set(monthRange(Y, q)[0], monthRange(Y, q + 2)[1], m[0], m[0]); }
    } else if ((m = /\btoday\b/.exec(t))) set(today, today, 'today', m[0]);
    else if ((m = /\byesterday\b/.exec(t))) { const d = iso(utc(Y, M, D - 1)); set(d, d, 'yesterday', m[0]); }
    else if ((m = /\bq([1-4])\b(?: (20\d\d))?/.exec(t))) { const y = m[2] ? +m[2] : Y, q = (+m[1] - 1) * 3; set(monthRange(y, q)[0], monthRange(y, q + 2)[1], 'Q' + m[1] + ' ' + y, m[0]); }
    else {
      // "may i see" is not the month
      const re = new RegExp('\\b(?:(?:in|for|during|of|from) )?' + MON + '\\b(?! (?:i|we|you)\\b)(?: (?:of )?(20\\d\\d))?', 'g');
      while ((m = re.exec(t))) {
        if (m[1] === 'may' && /^\s*may\b/.test(t) && m.index === 0 && /^may (i|we|you)/.test(t)) continue;
        const i = monthIndex(m[1]), y = m[2] ? +m[2] : yearFor(i);
        set(...monthRange(y, i), cap(MONTHS[i]) + ' ' + y, m[0]); break;
      }
      if (!out.from && (m = /\b(?:(?:in|for|during|of|from) )?(20[1-4]\d)\b/.exec(t))) set(m[1] + '-01-01', m[1] + '-12-31', m[1], m[0]);
    }
    return { t: t.replace(/\s+/g, ' ').trim(), from: out.from, to: out.to, dateLabel: out.label };
  }
  /* "show me the P&L for the first 6 months", "balance sheet as of march", "p&l jan to june in excel"
     -> null, or { tab: 'pl' | 'bs', range, from, to, excel, unclear }. unclear = a time is named that is not understood: ask, never show other dates.
     tab = the report that was just opened: then a sentence with only dates ("no, just the first 6 months") is about it. */
  const TIME = /\b(?:\d+|months?|quarters?|qtr|years?|weeks?|days?|half|since|until|till|through|thru|before|after|january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b/;
  function report(q, today, tab) {
    let t = clean(q); const Y = today.slice(0, 4);
    const PL = /\b(p ?& ?l|p and l|pnl|profit (?:and|&) loss|income statement)\b/, BS = /\bbalance sheet\b/;
    const named = PL.test(t) ? 'pl' : BS.test(t) ? 'bs' : '';
    if (!named && !tab) return null;
    const asked = /\b(run|show|open|pull|give|make|get|see|print|download|export|need|want|create|generate|do|look)\b/.test(t);
    if (named && !asked && t.split(' ').length > 9) return null;
    if (/^(?:why|how|is|are|does|did|what (?:is|was|does|did)|whats)\b/.test(t) && !/\b(show|open|run|pull)\b/.test(t)) return null;
    const out = { tab: named || tab, range: 'ytd', from: '', to: '', excel: /\b(excel|xlsx|spreadsheet|download)\b/.test(t) };
    t = t.replace(PL, ' ').replace(BS, ' ').replace(/\bas of\b/, ' ').replace(/\b(?:each|every|per|by|month by) (?:month|quarter|year)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const all = /\b(?:all (?:time|dates|years)|since the start|everything)\b/.exec(t); let d = { from: '', to: '', t };
    if (all) { out.range = 'all'; t = t.replace(all[0], ' '); }
    else if (/\b(?:last 12 months|last twelve months|past 12 months)\b/.test(t)) { out.range = 'last12'; t = t.replace(/\b(?:last|past) (?:12|twelve) months\b/, ' '); }
    else {
      // "through june", "up to june": from January on
      const up = new RegExp('\\b(?:through|thru|until|till|up to|upto|to) ' + MON + '\\b(?: (?:\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\d))?(?: (20\\d\\d))?').exec(t);
      d = takeDates(t, today);
      if (up && d.from.slice(5) !== '01-01' && !new RegExp(MON + '[^a-z]*(?:to|through|thru|until|till|-) ?' + MON).test(t)) { const e = takeDates(up[0].replace(/^(?:through|thru|until|till|up to|upto|to) /, ''), today); if (e.to) d = { from: e.to.slice(0, 4) + '-01-01', to: e.to, t: t.replace(up[0], ' ') }; }
      if (d.from || d.to) {
        out.range = 'custom'; out.from = d.from; out.to = d.to || today;
        if (out.from === Y + '-01-01' && out.to >= today) { out.range = 'ytd'; out.from = out.to = ''; }   // this year
      }
      t = d.t;
    }
    const left = t.replace(/\bmay (?=i\b|we\b|you\b)/g, '');
    if (!d.from && !d.to && !all && out.range === 'ytd' && TIME.test(left)) out.unclear = true;
    if (!named) {   // only the dates were said
      const extra = left.split(/[^a-z0-9]+/).filter(w => w && !STOP.has(w) && !/^(?:report|instead|wrong|not|whole|entire|full|said|asked|told|change|make|dates?|period|excel|download|until|till|sorry|right|year|\d+(?:st|nd|rd|th))$/.test(w));
      if ((out.range === 'ytd' && !out.unclear && !/\b(this year|year to date|ytd|so far)\b/.test(clean(q))) || out.unclear || extra.length) return null;
    }
    return out;
  }
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  // ---------------- amounts ----------------
  const NUM = '\\$? ?(\\d[\\d,]*(?:\\.\\d+)?)(k\\b)?(?: (?:dollars?|bucks))?';
  const num = (s, k) => +s.replace(/,/g, '') * (k ? 1000 : 1);
  const money = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function takeAmounts(t) {
    const out = {};
    let m;
    if ((m = new RegExp('\\bbetween ' + NUM + ' (?:and|to|-) ' + NUM).exec(t))) { out.min = num(m[1], m[2]); out.max = num(m[3], m[4]); t = t.replace(m[0], ' '); }
    else {
      if ((m = new RegExp('(?:\\b(?:over|above|more than|greater than|bigger than|larger than|at least)|>) ?' + NUM).exec(t))) { out.min = num(m[1], m[2]); t = t.replace(m[0], ' '); }
      if ((m = new RegExp('(?:\\b(?:under|below|less than|smaller than|at most|up to)|<) ?' + NUM).exec(t))) { out.max = num(m[1], m[2]); t = t.replace(m[0], ' '); }
    }
    // "$12.34", "the 55 dollar one", "12.34"
    if (out.min == null && out.max == null && ((m = /\$ ?(\d[\d,]*(?:\.\d+)?)/.exec(t)) || (m = /\b(\d[\d,]*\.\d\d)\b/.exec(t)) || (m = /\b(\d[\d,]*) (?:dollars?|bucks)\b/.exec(t)))) { out.equal = num(m[1]); t = t.replace(m[0], ' '); }
    if (out.min != null) out.minLabel = money(out.min);
    return Object.assign(out, { t: t.replace(/\s+/g, ' ').trim() });
  }

  // ---------------- the filter in a sentence ----------------
  // -> { from, to, min, max, equal, dir, account:[ids], paidTo:[ids], category, uncat, cardPay, checks, checkNum, expense, ignored, matched, opening, sort, limit, groups:[[words]] }
  function parseFilter(q, vocab, today) {
    let t = clean(q, vocab);
    const f = {};
    let m;
    const take = (re, fn) => { const x = re.exec(t); if (x) { if (fn) fn(x); t = t.replace(x[0], ' ').replace(/\s+/g, ' ').trim(); } return !!x; };
    take(/\b(?:biggest|largest|highest|top) (\d{1,3})\b/, x => { f.sort = 'largest'; f.limit = +x[1]; });
    take(/\b(\d{1,3}) (?:biggest|largest|highest)\b/, x => { f.sort = 'largest'; f.limit = +x[1]; });
    if (!f.sort) take(/\b(?:biggest|largest|highest|most expensive)\b/, () => { f.sort = 'largest'; });
    take(/\b(?:smallest|lowest)\b/, () => { f.sort = 'smallest'; });
    take(/\boldest\b/, () => { f.sort = 'oldest'; });
    take(/\b(?:last|latest|newest|most recent|recent) (\d{1,3})\b(?! (?:day|week|month|year))/, x => { f.limit = +x[1]; });
    take(/\bcheck(?: number| no| num)? ?#? ?(\d{2,8})\b/, x => { f.checkNum = x[1]; f.checks = true; });
    const d = takeDates(t, today); t = d.t; if (d.from) f.from = d.from; if (d.to) f.to = d.to; if (d.dateLabel) f.dateLabel = d.dateLabel;
    const a = takeAmounts(t); t = a.t; ['min', 'max', 'equal'].forEach(k => { if (a[k] != null) f[k] = a[k]; });

    take(/\b(?:un ?categori[sz]ed|not (?:yet )?categori[sz]ed|without (?:a )?category|with no category|no category|need(?:s|ing)? (?:a )?category|unsorted|not sorted)\b/, () => { f.uncat = true; });
    take(/\b(?:big|large|huge) (?=(?:payments?|charges?|deposits?|transactions?|purchases|expenses?|ones)\b)/);   // "big payments", not BIG-BOX
    take(/\bopening(?: balances?)?\b/, () => { f.opening = true; });
    take(/\b(?:ignored|hidden)\b/, () => { f.ignored = true; });
    take(/\b(?:duplicates?|matched)\b/, () => { f.matched = true; });
    take(/\b(?:money|cash) (?:coming )?in\b|\bincoming\b|\bdeposits?\b|\bcame in\b|\bdeposited\b|\bwe received\b/, () => { f.dir = 'in'; });
    take(/\b(?:money|cash) (?:going )?out\b|\boutgoing\b|\bwithdrawals?\b|\bwent out\b/, () => { f.dir = 'out'; });
    take(/\bchecks\b|\bchecks? (?:we|i) (?:wrote|paid)\b|\bcheck (?:payments?|transactions?)\b|\b(?:paid )?by check\b|\b(?:the|a|our|my) check\b/, () => { f.checks = true; });

    // accounts: by last 4 digits, then by name
    const regs = vocab.accounts.filter(x => isRegister(x) && !x.archived);
    const hits = [];
    regs.forEach(x => { const n = last4(x); if (n && new RegExp('(^|[^\\d])' + n + '($|[^\\d])').test(t)) hits.push(x); });
    if (hits.length) hits.forEach(x => { t = t.replace(new RegExp('(?:(?:ending(?: in)?|number|no) )?[#•*x]* ?' + last4(x), 'g'), ' '); });
    // the longest run of the sentence's words that is in an account's name
    let best = [], run = [];
    const ws = tokens(t);
    regs.forEach(x => {
      const name = tokens(x.name).filter(w => !/^\d+$/.test(w));
      const fits = (q, w) => q === w || q === w + 's' || (q === 'and' && w === '&');
      for (let i = 0; i < ws.length; i++) {
        // in the name's order; words of the name may be left out ("maple checking")
        let n = 0, j = 0;
        while (i + n < ws.length) { let k = j; while (k < name.length && !fits(ws[i + n], name[k])) k++; if (k >= name.length) break; n++; j = k + 1; }
        if (!n) continue;
        const part = ws.slice(i, i + n);
        const plainOnly = part.every(w => ACCT_PLAIN.has(w.replace(/s$/, '')) || w === '&' || w.length < 3);
        if (plainOnly && !(n === 1 && /^(checking|savings)$/.test(part[0]))) continue;
        if (n > run.length) { run = part; best = [x]; } else if (n === run.length && part.join(' ') === run.join(' ') && !best.includes(x)) best.push(x);
      }
    });
    const named = hits.length ? hits : best;
    if (named.length) {
      if (!hits.length) run.forEach(w => { t = t.replace(new RegExp('(^| )' + w.replace('&', '(?:&|and)') + '(?= |$)'), ' '); });
      else tokens(named.map(x => x.name).join(' ')).filter(w => !/^\d+$/.test(w) && w.length > 2).forEach(w => { t = t.replace(new RegExp('(^| )' + w + '(?= |$)', 'g'), ' '); });
      t = t.replace(/\s+/g, ' ').trim();
      const cards = named.every(x => x.type === 'liability' && x.detail !== 'loan');
      if (cards && (/\b(payments?|paid|pay|paying)\b[a-z ]*\bto\b|\bto (?:the |my |our )?(?:card )?$|\bcard payments?\b|\bpayoffs?\b/.test(t) || /\bto\b/.test(t) && /\bpayments?\b/.test(t))) f.paidTo = named.map(x => x.id);
      else f.account = named.map(x => x.id);
    } else if (take(/\b(?:credit )?card (?:payments?|pymts?)\b|\b(?:payments?|paid) (?:to|on) (?:the |my |our )?(?:credit )?cards?\b|\bpaying (?:off )?(?:the |my |our )?(?:credit )?cards?\b/)) f.cardPay = true;
    else if (take(/\b(?:on |from )?(?:the |my |our |all )?(?:credit )?cards? (?:charges?|purchases?|transactions?)\b|\bcredit cards?\b|\b(?:on|from) (?:the |my |our )cards?\b/)) { const c = regs.filter(x => x.type === 'liability' && x.detail === 'credit'); if (c.length) f.account = c.map(x => x.id); }

    // an amount typed without "$" or cents, where the words leave no doubt: "80,000", "the 899 charge", "find 450", "pay 80000 to".
    // Read after the accounts, so a card's last 4 digits are not taken for money; a year is not money either.
    if (f.equal == null && f.min == null && f.max == null && !f.checkNum) {
      const yr = '(?!20[1-4]\\d\\b)';
      [/\b(\d{1,3}(?:,\d{3})+)\b/, new RegExp('\\b(?:the|that|this|a) ' + yr + '(\\d{3,})(?= (?:charge|payment|deposit|purchase|transaction|one)\\b)'),
        /\b(?:the|that|this|a) (\d{5,})(?= check\b)/, new RegExp('^(?:find|search(?: for)?|wheres|where is) (?:the )?' + yr + '(\\d{3,})$'), new RegExp('\\bpay ' + yr + '(\\d{3,})(?= to\\b)')]
        .some(re => take(re, x => { f.equal = +x[1].replace(/,/g, ''); }));
      // "the 80000 check": the word after the amount says what kind of line, not who
      if (f.equal != null) take(/\bcheck\b/, () => { f.checks = true; });
    }

    // a category, by its whole name
    let ws2 = tokens(t), catHit = null, catLen = 0;
    vocab.cats.filter(x => !isRegister(x)).forEach(x => {
      const name = tokens(x.name);
      if (!name.length || name.length <= catLen) return;
      for (let i = 0; i + name.length <= ws2.length; i++) if (name.every((w, j) => { const q = ws2[i + j]; return q === w || q + 's' === w || w + 's' === q || (q === 'and' && w === '&') || (w.endsWith('ies') && q === w.slice(0, -3) + 'y'); })) { catHit = { a: x, part: ws2.slice(i, i + name.length) }; catLen = name.length; break; }
    });
    if (catHit) {
      f.category = catHit.a.id; f.categoryWords = catHit.part;
      catHit.part.forEach(w => { const i = ws2.indexOf(w); if (i >= 0) ws2.splice(i, 1); });
    }
    if (/\bexpenses?\b/.test(t) && !f.category) f.expense = true;
    if (!f.dir && /\b(charges?|charged|purchases?|spen[dt]|spending)\b/.test(t) && !f.cardPay && !f.paidTo) f.dir = 'out';

    // what is left is who or what it was
    const groups = [[]];
    ws2.forEach(w => {
      if (w === 'and' || w === 'or' || w === '&') { if (groups[groups.length - 1].length) groups.push([]); return; }
      if (STOP.has(w) || /^\d{1,3}$/.test(w) || w.length < 2) return;
      if (FILLER.has(w) && !vocab.words.has(w)) return;
      groups[groups.length - 1].push(w);
    });
    const left = groups.filter(g => g.length);
    if (left.length) f.groups = left;
    return f;
  }
  const FILTER_KEYS = ['from', 'to', 'min', 'max', 'equal', 'dir', 'account', 'paidTo', 'category', 'uncat', 'cardPay', 'checks', 'checkNum', 'expense', 'ignored', 'matched', 'opening', 'sort', 'limit', 'groups'];
  const empty = f => !FILTER_KEYS.some(k => f[k] != null && f[k] !== false);
  // words nothing in the books has
  const unknownWords = (f, vocab) => (f.groups || []).flat().filter(w => ![...vocab.words].some(x => wordIs(w, x) || (w.length >= 5 && near(w, x))) && ![...vocab.words].some(x => w.length >= 6 && w.startsWith(x) && x.length >= 3));
  // only = "put September into a list I already have"; the new words replace the old ones of the same kind
  function merge(base, more) {
    const out = Object.assign({}, base);
    if (more.from || more.to) { delete out.from; delete out.to; delete out.dateLabel; }
    if (more.account || more.paidTo) { delete out.account; delete out.paidTo; }
    if (more.min != null || more.max != null || more.equal != null) { delete out.min; delete out.max; delete out.equal; }
    return Object.assign(out, more);
  }

  // ---------------- the lines that fit ----------------
  // ctx: { acc: Map id -> account, isUncat(t), isCardPay(t) }
  function apply(f, txns, ctx) {
    const name = id => (ctx.acc.get(id) || {}).name || '';
    let pool = txns.filter(t => {
      if (f.ignored) { if (!t.ignored || t.matchOf) return false; }
      else if (f.matched) { if (!t.matchOf && !t.transferWith) return false; }
      else if (t.ignored || t.matchOf) return false;
      if (f.opening ? t.source !== 'opening' : t.source === 'opening') return false;
      if (f.from && t.date < f.from) return false;
      if (f.to && t.date > f.to) return false;
      const v = Math.abs(t.amount);
      if (f.min != null && v < f.min - 0.001) return false;
      if (f.max != null && v > f.max + 0.001) return false;
      if (f.equal != null && Math.abs(v - f.equal) > (f.equal % 1 ? 0.001 : 0.995)) return false;
      if (f.dir === 'in' && t.amount <= 0) return false;
      if (f.dir === 'out' && t.amount >= 0) return false;
      if (f.account && !f.account.includes(t.accountId) && !f.account.includes(t.categoryId)) return false;
      if (f.paidTo && !(f.paidTo.includes(t.categoryId) || (f.paidTo.includes(t.accountId) && t.amount > 0 && ctx.isCardPay(t)))) return false;
      if (f.category && t.categoryId !== f.category) return false;
      if (f.uncat && !ctx.isUncat(t)) return false;
      if (f.cardPay && !ctx.isCardPay(t) && !isCardMove(t, ctx)) return false;
      if (f.checks && !(t.checkNum || /^(check|chk|ck|on-?\s?us check)\b/i.test(t.payee || ''))) return false;
      if (f.checkNum && String(t.checkNum || '') !== f.checkNum && !new RegExp('\\b' + f.checkNum + '\\b').test(t.payee || '')) return false;
      if (f.expense && (ctx.acc.get(t.categoryId) || {}).type !== 'expense') return false;
      return true;
    });
    let loose = false;
    if (f.groups) {
      const own = t => tokens(t.payee + ' ' + (t.memo || '') + ' ' + (t.origPayee || ''));
      const all = new Map(pool.map(t => [t, { own: own(t), cat: ctx.isUncat(t) ? [] : tokens(name(t.categoryId)), acct: tokens(name(t.accountId)) }]));
      const pick = test => pool.filter(t => f.groups.some(g => test(all.get(t), g)));
      // the payee or memo first; else the category; else both together; else one letter off
      let hits = pick((x, g) => hasAll(x.own, g));
      const byCat = pick((x, g) => hasAll(x.cat, g));
      hits = hits.length ? (byCat.length && f.groups.every(g => g.length > 1) ? pool.filter(t => hits.includes(t) || byCat.includes(t)) : hits) : byCat;
      if (!hits.length) { hits = pick((x, g) => hasAll(x.own.concat(x.cat, x.acct), g)); }
      if (!hits.length) { hits = pick((x, g) => g.every(w => has(x.own.concat(x.cat), w) || (w.length >= 5 && x.own.concat(x.cat).some(y => near(w, y))))); loose = hits.length > 0; }
      pool = hits;
    }
    const newest = (a, b) => b.date.localeCompare(a.date) || (b.seq || 0) - (a.seq || 0);
    pool.sort(newest);
    if (f.sort === 'largest') pool.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
    else if (f.sort === 'smallest') pool.sort((a, b) => Math.abs(a.amount) - Math.abs(b.amount));
    else if (f.sort === 'oldest') pool.reverse();
    if (f.limit) pool = pool.slice(0, f.limit);
    return { hits: pool, loose };
  }
  const isCardMove = (t, ctx) => { const a = ctx.acc.get(t.accountId) || {}, c = ctx.acc.get(t.categoryId) || {}; return a.type === 'asset' && c.type === 'liability' && c.detail === 'credit'; };

  // the filter said back in plain words
  function describe(f, vocab) {
    const n = id => (vocab.acc.get(id) || {}).name || '';
    const p = [];
    if (f.uncat) p.push('without a category');
    if (f.cardPay) p.push('card payments');
    if (f.checks) p.push(f.checkNum ? 'check ' + f.checkNum : 'checks');
    if (f.opening) p.push('opening balances');
    if (f.ignored) p.push('ignored');
    if (f.matched) p.push('matched transfers');
    if (f.expense) p.push('expenses');
    if (f.groups) p.push(f.groups.map(g => g.join(' ')).join(' or '));
    if (f.category) p.push('under ' + n(f.category));
    if (f.paidTo) p.push('paid to ' + f.paidTo.map(n).join(' or '));
    if (f.account) p.push('on ' + (f.account.length > 2 ? 'the cards' : f.account.map(n).join(' or ')));
    if (f.dir) p.push(f.dir === 'in' ? 'money in' : 'money out');
    if (f.dateLabel) p.push(f.dateLabel);
    if (f.min != null && f.max != null) p.push('between ' + money(f.min) + ' and ' + money(f.max));
    else if (f.min != null) p.push('over ' + money(f.min));
    else if (f.max != null) p.push('under ' + money(f.max));
    if (f.equal != null) p.push('for ' + money(f.equal));
    if (f.sort) p.push({ largest: 'biggest first', smallest: 'smallest first', oldest: 'oldest first' }[f.sort]);
    return p.join(', ');
  }

  // ---------------- what is being asked ----------------
  const OTHER = /\b(p ?& ?l|p and l|pnl|profit|loss|balance sheet|income statement|reports?|dashboard|chart of accounts|(?<!opening )balances?(?! sheet)|owe[ds]?|owing|bank rules?|my rules|categories|accounts list|list of accounts|what (?:you|the ai|i) sorted|sort(?:ed)? (?:whats|what is) waiting|should (?:i|we)|deduct(?:ible|ion)?|how (?:do|can|should) (?:i|we)|how to|what can you|write[- ]?off|depreciat\w*|1099|invoices?|quotes?|customers?|suppliers?|page|screen|settings|help|password|backup|statements?)\b/;
  const PRONOUN = /\b(those|them|these|they|it|that one|this one|that|this|the same|both)\b/;
  const THE_THING = /\b(?:the|that|this) (?:\d+ |two |three )?(?:transactions?|payments?|charges?|deposits?|ones?|checks?|lines?|entry|entries|items?)\b/;
  const VERB = /\b(show|see|list|view|display|pull(?: up)?|bring up|give me|get me|find|search|look at|open|check out|lemme see|let me see)\b/;
  const NOUN = /\b(transactions?|payments?|charges?|deposits?|withdrawals?|checks|purchases|entries)\b/;
  const WHICH = /\b(which (?:ones|transactions?|payments?|charges?|deposits?|checks?|were|are)|what (?:are|were) (?:they|those|these|the ones)|what ones|what (?:transactions?|payments?|charges?|deposits?|checks?)|details?|more info(?:rmation)?|break (?:it|that|them|those) down|where are (?:they|those|these))\b/;
  const CHANGE = /^(?:(?:ok|okay|now|so|and|please|can you|could you|would you)[ ,]+)*(move|put|categori[sz]e|re-?categori[sz]e|change|set|mark|classify|book|file|switch|reclassify|assign|tag|rename|delete|remove|erase|ignore|hide|exclude|restore|unignore|bring back)\b/i;
  const CHANGE_WHAT = /\b(?:all (?:of )?)?(?:them|those|these|it|this|that|the (?:transactions?|payments?|charges?|deposits?|ones))(?: (?:ones?|transactions?|payments?|charges?|deposits?|all))?\b(?!\s+(?:say|says|said|contains?|containing|match|matches|shows?|reads?|have|has|are|were|is)\b)/i;

  // q = the words typed. -> null (not ours) or { type: 'list'|'total'|'why'|'what'|'change', filter, ref, refine, bare, unknown, command }
  function understand(q, vocab, today) {
    const raw = String(q || '').trim(); if (!raw || raw.length > 300) return null;
    const t = clean(raw, vocab); if (!t) return null;
    const asked = /\?\s*$/.test(raw);
    const words = t.split(' ');
    // changing what is being looked at (the change itself is read and confirmed by aitasks.js)
    const v = CHANGE.exec(raw);
    if (v && CHANGE_WHAT.test(raw)) {
      const rest = raw.slice(v.index + v[0].length), w = CHANGE_WHAT.exec(rest);
      // the pronoun must be what is changed ("move them to X"), not part of the new name
      if (w && !/\b(?:to|as|under|into)\b/i.test(rest.slice(0, w.index))) {
        const command = v[1] + ' all that say "ZZSUBJECT"' + rest.slice(w.index + w[0].length);
        return { type: 'change', command, filter: {}, ref: true };
      }
      return null;
    }
    if (v) return null;   // "move all VECTREN to Utilities": aitasks.js
    if (OTHER.test(t)) return null;
    const f = parseFilter(raw, vocab, today), none = empty(f);
    const noDates = t.replace(/\b(this|last) (week|month|year|quarter)\b/g, ' ').replace(/\bthat (says?|are|is|were|was|have|has|contains?|went|came)\b/g, ' ');
    // "amex bill how much was it": the sentence already says what "it" is
    const named = f.account || f.category || f.groups ? noDates.replace(/\bhow much (?:was|is) (?:it|that)\b/g, ' ') : noDates;
    // "the 899 charge": the amount says which one, so it isn't "that" one on the screen
    const pointing = f.equal != null ? named.replace(/\b(?:the|that|this) \$?\d[\d,.]* (?=(?:charge|payment|deposit|purchase|transaction|check|one)\b)/g, ' ') : named;
    const ref = PRONOUN.test(pointing) || THE_THING.test(pointing) || /\b(ones)\b/.test(pointing);
    const unknown = unknownWords(f, vocab);
    const out = (type, more) => Object.assign({ type, filter: f, ref, unknown }, more);

    if (/^(?:and |so |but |ok |okay )?(?:why|how come)\b/.test(t)) return (PRONOUN.test(noDates) || THE_THING.test(noDates) || /\b(there|here)\b/.test(t)) ? out('why') : null;
    if (/^(?:(?:can you |please )?(?:look (?:it|this|that) up|(?:look up|research|search for) (?:it|this|that)(?: one)?))$/.test(t)) return out('what');
    if (/^(?:and |so |ok |okay )?(?:(?:what|who)(?:s| is| was)?(?: exactly)? (?:this|that|it)|who (?:are|were) (?:these|those|they))(?: (?:one|charge|payment|transaction|deposit|check|vendor|company|place))?(?: (?:for|about))?$/.test(t) || /^what (?:is|was) (?:this|that) (?:one |charge |payment )?for$/.test(t)) return out('what');

    // "what is this 80,000", "where is the 80000 check", "who did we pay 80000 to": the amount says which line
    if (f.equal != null && !unknown.length && !f.groups && /^(?:what|where|wheres|who)\b/.test(t) && words.length <= 8) return out('list', { ref: false });

    // totals
    const spend = /\bhow much (?:did|have|has|do|does) (?:we|i|he|she|they) (?:pay|paid|spend|spent|give|send|sent)\b/.test(t);
    const totalCue = /\b(how much|totals?|add (?:it|them|those|these|that)? ?up|altogether|sum|how many)\b/.test(t);
    if (totalCue) {
      if (named !== noDates && !ref && !unknown.length) return out('total');   // "amex bill how much was it last month"
      const who = f.groups || f.category || f.account || f.paidTo || f.cardPay || f.checks || f.uncat;
      if (ref && (!who || !spend)) return out('total', { refine: !none });
      if (none && !spend && (words.length <= 7)) return /\b(total|sum|add|altogether|how many|how much (?:is|was|are|were))\b/.test(t) ? out('total', { ref: true }) : null;
      // "how much did we spend on ...?" is a question: the AI answers it as before, with the totals worked out by code in what it is given
      if (spend) return null;
      if (/\b(totals?|how many|add up)\b/.test(t) && !none && !unknown.length) return out('total');
      return null;
    }

    // "only September", "what about Amex"
    const only = /^(?:(?:and|now|ok|okay|so|show|list|me) )*(?:only|just|what about|how about)\b/.test(t) || /\b(?:only|instead)$/.test(t);
    if (only && !none && !unknown.length) return out('list', { refine: true });

    const verb = VERB.test(t) && !/\b(show|see) (?:me )?(?:how|why|if|whether)\b/.test(t);
    const which = WHICH.test(t);
    const noun = NOUN.test(t) && (words.length <= 8 || /^(what|which|any|all|are there|do we have|did we)/.test(t));
    const anyq = /^(?:are there|do we have|is there|did we (?:have|get)) (?:any )?/.test(t);
    if (verb || which || (noun && !/^(how|did|is|was|do|does|can|should|i |we |when|where|why)\b/.test(t)) || (anyq && (noun || f.uncat || f.checks))) {
      // "show me" with nothing to find needs something to point at
      if (none && !ref && !noun && !which && !/^(?:(?:can|could) (?:i|you) )?(?:please )?(?:show|let me see|lemme see|see|list|view)(?: me)?(?: please)?$/.test(t)) return null;
      const every = /\b(all|every)\b/.test(t) && NOUN.test(t) && !ref;
      return out('list', { refine: ref && !none, ref: ref || (none && !every), every: none && every });
    }
    // pointing and nothing else: "those", "that one please"
    if (ref && none && words.length <= 3 && words.every(w => STOP.has(w))) return /^(those|them|these|that one|this one|those ones|these ones)\b/.test(t) ? out('list') : null;
    // half a sentence that is all things in the books: "home depot september"
    if (!asked && !none && !unknown.length && words.length <= 6 && !/^(what|how|who|which|why|when|where|is|are|was|were|do|does|did|can|could|should|our|the|i|we|it|its|this|that|these|those)\b/.test(t)) {
      if (ref) return out('list', { refine: true });
      return out('list', { bare: true });
    }
    if (ref && !none && !unknown.length && /\bones?$/.test(t)) return out('list', { refine: true });
    return null;
  }

  // ---------------- the AI's answer for a filter: only this fixed list, checked here ----------------
  const AI_QUESTION = 'Do not answer in words. Give ONLY a JSON object, a search filter for the request after "REQUEST:". Allowed keys, all optional: "words" (array of words from a payee name or memo, copied from PAYEES), "category" (one name from CATEGORIES), "account" (one name from ACCOUNTS), "from", "to" (YYYY-MM-DD), "min", "max" (numbers), "direction" ("in" or "out"), "uncategorized", "cardPayments", "checks" (true). If you cannot tell, give {}. REQUEST: ';
  function fromAI(answer, vocab) {
    const s = String(answer || ''), a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a < 0 || b <= a) return null;
    let j; try { j = JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
    if (!j || typeof j !== 'object') return null;
    const f = {}, same = (x, y) => tokens(x).join(' ') === tokens(y).join(' ');
    const date = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) ? v : '');
    if (Array.isArray(j.words)) { const w = j.words.filter(x => typeof x === 'string').flatMap(tokens).filter(x => x.length > 1 && vocab.words.has(x)).slice(0, 5); if (w.length) f.groups = [w]; }
    if (typeof j.category === 'string') { const c = vocab.cats.find(c => !isRegister(c) && same(c.name, j.category)); if (c) f.category = c.id; }
    if (typeof j.account === 'string') { const c = vocab.accounts.find(c => isRegister(c) && !c.archived && same(c.name, j.account)); if (c) f.account = [c.id]; }
    if (date(j.from)) f.from = j.from;
    if (date(j.to)) f.to = j.to;
    if (f.from || f.to) f.dateLabel = f.from && f.to ? 'from ' + usDate(f.from) + ' to ' + usDate(f.to) : f.from ? 'since ' + usDate(f.from) : 'up to ' + usDate(f.to);
    ['min', 'max'].forEach(k => { if (typeof j[k] === 'number' && isFinite(j[k]) && j[k] > 0) f[k] = j[k]; });
    if (j.direction === 'in' || j.direction === 'out') f.dir = j.direction;
    if (j.uncategorized === true) f.uncat = true;
    if (j.cardPayments === true) f.cardPay = true;
    if (j.checks === true) f.checks = true;
    return empty(f) ? null : f;
  }

  // ---------------- the AI's words, drawn properly ----------------
  // Everything is made safe first; only <b>, <i>, lists, paragraphs and line breaks are ever added. Dates become MM/DD/YYYY.
  const escHtml = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function dates(s) {
    return String(s).replace(/\b(20\d\d)-(\d\d)-(\d\d)\b/g, '$2/$3/$1')
      .replace(new RegExp('\\b' + MON + '\\.? (\\d{1,2})(?:st|nd|rd|th)?,? (20\\d\\d)\\b', 'gi'), (m, mo, d, y) => pad(monthIndex(mo.toLowerCase()) + 1) + '/' + pad(d) + '/' + y);
  }
  function markdown(text) {
    const inline = s => escHtml(s).replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '<b>$1</b>').replace(/__(?=\S)([^\n]*?\S)__/g, '<b>$1</b>')
      .replace(/(^|[\s(])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?=$|[\s).,:;!?])/g, '$1<i>$2</i>').replace(/\*\*/g, '').replace(/`/g, '');
    let html = '', list = '', para = [];
    const flush = () => { if (para.length) html += '<p>' + para.join('<br>') + '</p>'; para = []; };
    const close = () => { if (list) html += '</' + list + '>'; list = ''; };
    dates(text).replace(/\r/g, '').split('\n').forEach(line => {
      let m;
      if ((m = /^\s*(?:[-*•+]|(\d{1,3})[.)])\s+(.*)$/.exec(line))) {
        const kind = m[1] ? 'ol' : 'ul'; flush();
        if (list !== kind) { close(); list = kind; html += m[1] && m[1] !== '1' ? '<ol start="' + +m[1] + '">' : '<' + kind + '>'; }
        html += '<li>' + inline(m[2]) + '</li>';
      } else if (!line.trim()) { flush(); close(); }
      else if ((m = /^\s*#{1,6}\s+(.*)$/.exec(line))) { flush(); close(); html += '<p><b>' + inline(m[1]) + '</b></p>'; }
      else if (/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line)) { /* the ruled line of a table */ }
      else { close(); para.push(inline(line.replace(/^\s*\|\s*|\s*\|\s*$/g, '').replace(/\s*\|\s*/g, ' · '))); }
    });
    flush(); close();
    return '<div class="cl-md">' + html + '</div>';
  }

  root.LedgerChatRules = { STOP, takeDates, report, tokens, wordIs, hasAll, near, clean, makeVocab, parseFilter, empty, unknownWords, merge, apply, describe, understand, fromAI, AI_QUESTION, markdown, dates };
})(typeof window !== 'undefined' ? window : globalThis);
