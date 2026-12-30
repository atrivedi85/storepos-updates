// Hotel Desk chat: how people really say it (voice typing, a tired night clerk, Indian English) put into the plain words our rules read
// (hotel-actmore.js). "one oh two guest want two more day" -> "extend 102 by 2 nights". Only the wording changes: nothing is added that was not
// said, a spoken room number is turned into figures only when the hotel has that room, and words meant as a message or a note are left alone.
const UNIT = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const DIGIT = { zero: 0, oh: 0, o: 0, ...UNIT };
const TEEN = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const U = Object.keys(UNIT).join('|'), TE = Object.keys(TEEN).join('|'), TN = Object.keys(TENS).join('|'), DG = Object.keys(DIGIT).join('|');
const ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9 };
const MONTH = '(?:of )?(?:jan|feb|mar|apr|may|june?|july?|aug|sep|oct|nov|dec)[a-z]*';
const num = w => /^\d+$/.test(w) ? +w : UNIT[w] || TEEN[w] || TENS[w] || 0;
const MESSAGE = /^\s*(?:(?:please|kindly)\s+)?(tell|message|post (?:this|in|to)|send (?:a )?message|add a note|note|remind|write)\b/i;
const nth = n => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');

function numbers(s, c) {
  const rooms = new Set((c.rooms || []).map(r => String(r.no)));
  // a phone number said digit by digit
  s = s.replace(new RegExp('\\b(?:(?:' + DG + ')[ -]+){6,9}(?:' + DG + ')\\b', 'gi'), m => { const d = m.toLowerCase().split(/[ -]+/).map(w => DIGIT[w]).join(''); return d.length === 7 ? d.slice(0, 3) + '-' + d.slice(3) : d.length === 10 ? d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6) : m; });
  // a room number: "one oh five", "one twenty eight", "two eleven" (never when money follows)
  const room = (m, n, after) => rooms.has(String(n)) && !/^\s*(dollars?|bucks?|percent|%)/i.test(after) ? String(n) : m;
  s = s.replace(new RegExp('\\b(' + U + ')[ -](?:oh|zero|o)[ -](' + U + ')\\b', 'gi'), (m, a, b, i, all) => room(m, UNIT[a.toLowerCase()] * 100 + UNIT[b.toLowerCase()], all.slice(i + m.length)));
  s = s.replace(new RegExp('\\b(' + U + ')[ -](?:(' + TN + ')(?:[ -](' + U + '))?|(' + TE + '))\\b', 'gi'), (m, a, t, u, teen, i, all) => room(m, UNIT[a.toLowerCase()] * 100 + (teen ? TEEN[teen.toLowerCase()] : TENS[t.toLowerCase()] + (u ? UNIT[u.toLowerCase()] : 0)), all.slice(i + m.length)));
  // days of the month: "thirty first december"
  s = s.replace(new RegExp('\\b(twenty|thirty)[ -](' + Object.keys(ORD).join('|') + ')\\b', 'gi'), (m, t, o) => nth(TENS[t.toLowerCase()] + ORD[o.toLowerCase()]));
  s = s.replace(new RegExp('\\b(' + Object.keys(ORD).join('|') + ') (' + MONTH + ')\\b', 'gi'), (m, o, mo) => nth(ORD[o.toLowerCase()]) + ' ' + mo);
  // amounts: "a hundred", "one hundred twenty five", "seventy nine"
  s = s.replace(new RegExp('\\b(?:(' + U + '|a) )?hundred(?: and)?(?:[ -](?:(' + TN + ')(?:[ -](' + U + '))?|(' + TE + '|' + U + ')(?= dollars?| bucks?)))?\\b', 'gi'), (m, h, t, u, low) => String((h ? (h.toLowerCase() === 'a' ? 1 : UNIT[h.toLowerCase()]) : 1) * 100 + (t ? TENS[t.toLowerCase()] + (u ? UNIT[u.toLowerCase()] : 0) : low ? num(low.toLowerCase()) : 0)));
  s = s.replace(new RegExp('\\b(' + TN + ')(?:[ -](' + U + '))?\\b', 'gi'), (m, t, u) => String(TENS[t.toLowerCase()] + (u ? UNIT[u.toLowerCase()] : 0)));
  s = s.replace(new RegExp('\\b(' + U + '|' + TE + ')(?= (?:dollars?|bucks?)\\b)', 'gi'), w => String(num(w.toLowerCase())));
  return s;
}

export function plain(text, c) {
  let s = String(text || '').trim();
  if (!s || MESSAGE.test(s)) return s;
  const colon = s.indexOf(':'), tail = colon > 0 && !/\d$/.test(s.slice(0, colon)) ? s.slice(colon) : ''; if (tail) s = s.slice(0, colon);
  s = s.replace(/^(?:(?:kindly|please kindly|do one thing)[ ,]+)+/i, '').replace(/[.!\s]+$/, '');
  s = numbers(s, c);
  s = s.replace(/\bdo (?:the )?check[ -]?(out|in) (?:of |for )?/i, 'check $1 ').replace(/^do (?:the )?night audit\b/i, 'run the night audit').replace(/\bwalking (?:customer|guest|person)\b/i, 'walk in').replace(/^new walk in\b/i, 'walk in');
  s = s.replace(/\bnew year'?s? (eve|day)\b/i, 'new years $1').replace(/\ball room rates?\b/i, 'all rooms rate').replace(/\bdollar\b/gi, 'dollars').replace(/\s+(?:now|today itself|only)$/i, '');
  // "day" meaning night
  s = s.replace(new RegExp('\\b(\\d{1,3}|' + U + '|' + TE + ') (more )?(?:days?|nights?)\\b(?! after)', 'gi'), (m, n, more) => num(n.toLowerCase()) + ' ' + (more ? 'more ' : '') + (num(n.toLowerCase()) === 1 ? 'night' : 'nights'));
  let m;
  if ((m = /^(?:room )?(\w*\d\w*) (?:guest )?(?:(?:wants?|needs?|give|giving|taking|take) )?(?:him |her |them )?(\d+) more nights?$/i.exec(s))) s = 'extend ' + m[1] + ' by ' + m[2] + (m[2] === '1' ? ' night' : ' nights');
  else if ((m = /^give (\d+) more nights? to (?:room )?(\w*\d\w*)$/i.exec(s))) s = 'extend ' + m[2] + ' by ' + m[1] + (m[1] === '1' ? ' night' : ' nights');
  s = s.replace(/^(?:room )?(\w*\d\w*) (?:guest )?(?:is )?(?:vacating|leaving now|going now|checking out)$/i, 'check out $1');
  s = s.replace(/^shift (?:room )?(\w*\d\w*) (?:guest )?to (?:room )?(\w*\d\w*)$/i, 'move $1 to $2');
  s = s.replace(/^(?:postpone|prepone) (.+?)(?:'s)? (?:booking|reservation) (?:to|for|on) (.+)$/i, 'change $1 arrival to $2');
  s = s.replace(/^cancel (?:that|this) (.+?)(?:'s)? (?:booking|reservation)$/i, 'cancel the reservation for $1');
  s = s.replace(/^(?:room )?(\w*\d\w*) (?:is )?(dirty|clean)$/i, 'mark $1 $2');
  s = s.replace(/^put (?:a )?new (booking|reservation)\b/i, 'new $1');
  s = s.replace(/^(.*\b(?:price|rates?)) make it (?=\d)/i, '$1 to ');
  if ((m = new RegExp('^check[ -]?(out|in) time (?:make it|is now|to be) (\\d{1,2}|' + U + '|' + TE + ')(?: (\\d\\d))?\\b(.*)$', 'i').exec(s))) s = 'set check ' + m[1] + ' time to ' + num(m[2].toLowerCase()) + (m[3] ? ':' + m[3] : '') + m[4];
  s = s.replace(/^(?:room )?(\w*\d\w*) (ac|a c|tv|heater|toilet|tap|shower|fridge|light|door|lock|bed|sink|fan|microwave|phone) (?:is )?(not working|broken|leaking|not cooling|clogged)$/i, 'work order for $1: $2 $3');
  s = s.replace(/^print (?:the )?(bill|folio|receipt|invoice) of (?:room )?/i, 'print $1 for ');
  s = s.replace(/^(?:give|do) (\$?\d+(?:\.\d\d)?(?: dollars)?) refund to (?:room )?(\w*\d\w*)$/i, 'refund $1 on $2');
  s = s.replace(/^(?:add|put) (.+? (?:charge|fee)) \$?(\d+(?:\.\d\d)?)(?: dollars)? (?:on |to )?(?:room )?(\w*\d\w*)$/i, (m0, what, amt, room) => 'post $' + amt + ' ' + what + ' on ' + room);
  s = s.replace(/^add (?:room )?(.+?) (?:guest )?(?:in|to|into) (?:the )?(?:do not rent|dnr)(?: list)?,? (?:because )?(?=(?:he|she|they)\b)/i, 'add $1 to do not rent because ');
  return s + tail;
}
