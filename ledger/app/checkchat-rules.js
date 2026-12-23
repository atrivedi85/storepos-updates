/* Ledger Desk: reading what a person types about a check ("paid to Mike for AC repair", "yes", "put it under Utilities"). No screen, no AI.
   Tested by ledger/test/checkchat.test.mjs. */
(function (root) {
  'use strict';
  const clean = s => String(s || '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  const tokens = s => clean(s).toLowerCase().replace(/&|\band\b/g, ' ').split(/[^a-z0-9]+/).filter(Boolean).map(w => w.replace(/ies$/, 'y').replace(/^taxes$/, 'tax').replace(/([^s])s$/, '$1'));
  const bare = s => clean(s).toLowerCase().replace(/[.!,]+$/, '').replace(/^(?:ok|okay|um|well)[, ]+(?=.)/, '').replace(/[, ]+(?:please|thanks|thank you)$/, '');
  // the whole answer is one of the short ones
  function short(q) {
    const s = bare(q);
    if (/^(?:y|yes|yep|yeah|yup|ya|ok|okay|sure|right|correct|perfect|good|save|save it|that'?s right|that is right|that'?s correct|yes[, ]+(?:save it|save|that'?s right|correct|right|it is|do it))$/.test(s)) return 'yes';
    if (/^(?:n|no|nope|nah|wrong|not right|incorrect|that(?:'?s| is) (?:wrong|not right)|no[, ]+(?:wrong|that(?:'?s| is) (?:wrong|not right)|it'?s not|it isn'?t))$/.test(s)) return 'no';
    if (/^(?:skip|leave)(?: all)?(?: (?:of )?(?:the|these|those))?(?: (?:checks|rest|all))(?: for (?:now|later))?$|^skip all(?: for now)?$/.test(s)) return 'skipall';
    if (/^(?:skip(?: (?:it|this|that|this one|that one|this check))?(?: for now)?|next(?: one)?|later|pass|not sure(?: yet)?|i'?m not sure|(?:i )?don'?t (?:know|remember)|(?:i )?dont (?:know|remember)|no idea|idk)$/.test(s)) return 'skip';
    if (/^undo(?: (?:it|that|this|the last(?: one| check)?|last))?$/.test(s)) return 'undo';
    return '';
  }
  const isStart = q => {
    const s = bare(q).replace(/^(?:please|can you|could you|can we|let'?s|lets|i want to|help me) /, '').replace(/\?$/, '');
    return /^(?:go|walk|run|look)(?: me)? (?:through|thru|over)(?: all)?(?: of)?(?: (?:the|my|our|these|those))?(?: (?:unsorted|uncategorized|waiting|nameless|bank|paper|on-us))? checks\b.{0,25}$/.test(s)
      || /^(?:sort|do|start|review|answer|ask me about|continue|continue with)(?: all)?(?: (?:the|my|our))? checks(?: (?:one by one|one at a time|now|again|with me|in the chat))?$/.test(s);
  };
  // a real question about the books, not an answer. People leave the "?" off, so the ways one starts are listed; an answer says
  // what a payment was for, and none of these can begin that ("was for plumbing" and "did the drywall work" stay answers)
  const ASKS = [
    /^(?:how|what|whats|what's|when|why|which|who|whos|who's|where|wheres|hows|how's|show|list|tell me|open|find|search|look up|add up|total of)\b/,
    /^(?:did|do|does|is|are|have|has|can|could) (?:we|i|you|they|there|my|our)\b/, /^(?:did|was|is|were|has|have)\b.*\b(?:paid|sent|cleared|pay)\b/,
    /\bhow (?:much|many)\b/, /\btotals?$/, /^any\b/, /\bbalance sheet\b/, /\b(?:profit and loss|profit & loss|p ?& ?l)\b/, /^(?:my )?balance (?:of|on|in)\b.*\b(?:card|account|bank|checking|savings|amex|visa|citi)\b/,
    /^(?:biggest|largest|highest) (?:expenses?|payments?|charges?)\b/, /^only (?:in )?(?:january|february|march|april|may|june|july|august|september|october|november|december|this|last)\b/,
    /^and (?:last|this) (?:week|month|year)$/, /^total (?:sales|income|expenses?|deposits?|spent|paid|payments?)\b/,
    // not about the books at all
    /^(?:help|help me|thanks|thank you|go back|undo\b.*)$/
  ];
  const isQuestion = q => { const s = clean(q).toLowerCase().replace(/[.!]+$/, ''); return /\?$/.test(s) || ASKS.some(re => re.test(s)); };
  // "put it under Utilities": about the check on the screen
  const aboutThis = q => /^(?:please )?(?:put|move|file|make|change|set|record|mark|categorize)\s+(?:it|this|that|this one|that one|this check|that check)\b/i.test(clean(q));

  const person = s => { s = clean(s).replace(/^(?:mr|mrs|ms)\.? /i, '').replace(/[.,;:]+$/, ''); return s && s === s.toLowerCase() ? s.replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : s; };
  const PRON = /^(?:him|her|them|it|this|that|me|myself|us|the|a|an|my|our|for|pay|get|buy|fix|do|rent|payroll)\b/i;
  const okName = s => s && s.length <= 60 && s.split(' ').length <= 6 && !PRON.test(s) && /[a-z]/i.test(s);
  /* -> { payee, purpose }. A name is taken only when the words say so ("paid to X for Y", "it was to X", "X, plumbing work" is NOT enough:
     "towels, soap" is not a person). Everything else is the purpose. */
  function read(q) {
    let s = clean(q).replace(/^(?:no|nope|yes|ok|okay|actually|sorry)[,. ]+(?=\S)/i, '');
    const v = s.replace(/^(?:(?:please )?(?:put|move|file|change|set|record|mark|categorize)\s+(?:it|this|that|this one|that one|this check|that check)|it(?:'s| is| was)|this (?:is|was)|that(?:'s| is| was)|that goes|it goes|goes)\s+(?=\S)/i, '');
    let m = /^(?:i |we )?(?:(?:it |this |that )?(?:was |is )?(?:paid|written|made(?: out)?|given|payable|sent)\s+(?:out )?to|to|(?:i |we )?paid|(?:i |we )?gave(?: it to)?)\s+(.+)$/i.exec(v);
    if (m && !PRON.test(m[1])) {
      const p = /^(.+?)(?:\s*,\s*|\s+)(?:it was |that was |this was )?(?:for|because of|because|who|he|she|they)\s+(.+)$/i.exec(m[1]) || /^(.+?)\s*(?:,|\s-\s|:)\s*(.+)$/.exec(m[1]);
      const name = p ? p[1] : m[1], lead = p && /\b(who|he|she|they)\s/i.exec(m[1].slice(p[1].length));
      if (okName(name)) return { payee: person(name), purpose: p ? clean((lead ? lead[1].toLowerCase() + ' ' : '') + p[2]) : '' };
    }
    m = /^(?:the )?name (?:is|was|on it is)\s+(.+)$/i.exec(s);
    if (m && okName(m[1])) return { payee: person(m[1]), purpose: '' };
    const under = /^(?:to|under|in|into|as|for)\s+(?:the\s+)?(.+)$/i.exec(v);
    return { payee: '', purpose: clean(under ? under[1] : v) || s };
  }
  // the words are the name of a category, nothing more: no AI needed
  function category(text, cats) {
    const w = tokens(text).filter(x => x !== 'category'); if (!w.length) return null;
    const key = w.join(' '), same = cats.filter(c => tokens(c.name).join(' ') === key);
    if (same.length) return same[0];
    return null;
  }
  // What the words rule out ("not taxes", "it isn't travel") is not offered. Never leaves nothing.
  function allowed(text, cats) {
    const s = clean(text).toLowerCase().replace(/n't\b/g, ' not').replace(/\b(is|was|does|did)nt\b/g, '$1 not'), out = new Set();
    s.replace(/\b(?:not|never)\s+(?:(?:a|an|the|for|under|in|any|my|our|really)\s+)*([a-z]+)/g, (m, w) => { tokens(w).forEach(x => out.add(x)); return m; });
    if (!out.size) return cats;
    const left = cats.filter(c => !tokens(c.name).some(x => out.has(x))); return left.length ? left : cats;
  }
  const FILL = new Set('it its is was be this that thi these those a an the just only no not yes ok please put make under in into to for as my our we i want should go goe goes category expense them all one ha really actually sorry said say tell told you'.split(' '));
  // The words are one category and nothing more, in a sentence or not: "no its not taxes it is just a payroll" -> Payroll
  function named(text, cats) {
    const s = clean(text).toLowerCase().replace(/\bpay roll\b/g, 'payroll').replace(/n't\b/g, ' not').replace(/\b(is|was|does|did)nt\b/g, '$1 not')
      .replace(/\b(?:not|never)\s+(?:(?:a|an|the|for|under|in|any|my|our|really)\s+)*[a-z]+(?:\s+(?:tax|taxes))?/g, ' ');
    const w = tokens(s).filter(x => !FILL.has(x)); if (!w.length) return null;
    return category(w.join(' '), cats);
  }
  // the check number: what the bank gave, or in its words ("On-Us Check CK # 1176")
  function numberOf(t) {
    if (t.checkNum && Number(t.checkNum)) return String(Number(t.checkNum));
    const m = /\b(?:check|chk|ck)\s*(?:number|no\.?)?\s*#?\s*0*(\d{2,8})\b/i.exec((t.payee || '') + ' ' + (t.memo || ''));
    return m ? m[1] : '';
  }
  // what the bank wrote besides "check" and the number, when it says something ("TRANSFER TO LOANS 78580")
  function leftover(t) {
    const s = clean(t.memo).replace(/\b(?:on-?\s?us|paid|check|chk|ck|number|no)\b\.?|[#:·]/gi, ' ').replace(/\b0*\d{2,8}\b/g, ' ').replace(/\s+/g, ' ').trim();
    return /[a-z]{3}/i.test(s) ? clean(t.memo).slice(0, 90) : '';
  }
  const api = { short, isStart, isQuestion, aboutThis, read, category, allowed, named, numberOf, leftover, tokens };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LedgerCheckWords = api;
  root.LedgerCheckWords = api;
})(typeof window !== 'undefined' ? window : globalThis);
