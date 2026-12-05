// Hotel Desk: room types in the desk's own words (shared by AI Check-in, Ask Hotel Desk and its orders). No imports from other hotel files.
const norm = s => ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
// Room types that have at least one room (owner, Dec 4: One life has an empty old type "K · King" with the same name as "NK · King", so "check them in
// for the NK" ended on "No King room is free"). Types with no rooms are never offered, matched or sent to the AI. If no type has rooms, all are used.
export function liveTypes(c) { const has = new Set((c.rooms || []).map(r => r.type)), l = (c.types || []).filter(t => has.has(t.code)); return l.length ? l : (c.types || []); }
// Room type words the desk uses (owner, Dec 5: "they just say NK: that is non-smoking king; NKS is the non-smoking suite").
// Each room type gets its code, its name, its name without "non-smoking", and what its code letters mean:
// N = non-smoking, K = king, Q = queen, QQ = two queens, DD = two doubles, S (at the end) = suite, H = accessible.
// The longest phrase found in the sentence wins, so "king suite" is NKS and "king" alone is NK.
export function typePhrases(ty) {
  const out = new Set(), code = String(ty.code || '').toUpperCase(), name = String(ty.name || '').toLowerCase(), add = x => { x = norm(x).trim(); if (x.length >= 2) out.add(x); };
  add(code); add(name); add(name.replace(/\bnon[- ]?smoking\b/g, '')); add(name.replace(/\bsmoking\b/g, ''));
  const m = /^(N)?(H)?(KK|K|QQ|Q|DD|D|TW|T)?(S|STE)?$/.exec(code);
  if (m && (m[3] || m[4])) {
    const bed = { K: ['king'], KK: ['two kings', '2 kings', 'double king'], Q: ['queen'], QQ: ['two queens', '2 queens', 'double queen', 'queen queen', 'two queen'], DD: ['two doubles', '2 doubles', 'double double', 'two double beds', 'double beds', 'two double'], D: ['double'], T: ['twin'], TW: ['twin'] }[m[3]] || [''];
    const acc = m[2] ? ['accessible ', 'handicap ', 'ada ', 'wheelchair '] : [''], ste = m[4] ? [' suite'] : [''], ns = m[1] ? ['', 'non smoking ', 'nonsmoking ', 'non-smoking ', 'ns '] : ['', 'smoking '];
    for (const n of ns) for (const a of acc) for (const b of bed) for (const x of ste) if ((b + x).trim()) add(n + a + b + x);
  }
  return [...out];
}
export function typeMatch(text, c) { const t = norm(text); let best = 0, code = ''; for (const ty of liveTypes(c)) for (const k of typePhrases(ty)) if (t.includes(' ' + k + ' ') && k.length > best) { best = k.length; code = ty.code; } return code; }
