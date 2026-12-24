// Hotel Desk: saying who may rent a room, online prices and stop/start to Ask Hotel Desk (Dec 24 2026). Runs by itself:
//   node --no-warnings hotel/test/otachat.test.mjs "$PWD"      and also at the end of api.test.mjs. Made-up data only.
import assert from 'node:assert/strict'; import path from 'node:path';
const repo = process.argv[2] || process.cwd();
const OC = await import(path.join(repo, 'cloud/src/hotel-otachat.js'));
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

// Thursday Dec 24 2026. 101..106 and 201..204 King, 107..110 and 205..208 Two Queens, 301 and 302 Suite.
const seq = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
const ROOMS = [...seq(101, 106).map(no => ({ no, type: 'K', floor: 1 })), ...seq(107, 110).map(no => ({ no, type: 'QQ', floor: 1 })),
  ...seq(201, 204).map(no => ({ no, type: 'K', floor: 2 })), ...seq(205, 208).map(no => ({ no, type: 'QQ', floor: 2 })), ...seq(301, 302).map(no => ({ no, type: 'STE', floor: 3 }))];
const TYPES = [{ code: 'K', name: 'King' }, { code: 'QQ', name: 'Two Queens' }, { code: 'STE', name: 'Suite' }];
const CTX = { rooms: ROOMS, types: TYPES, today: '2026-12-24' };

const nos = l => { const o = []; let i = 0; while (i < l.length) { let j = i; while (j + 1 < l.length && +l[j + 1] === +l[j] + 1) j++; o.push(j > i + 1 ? l[i] + '..' + l[j] : l.slice(i, j + 1).join(',')); i = j + 1; } return o.join(','); };
const d = s => s.slice(5);
const brief = r => !r ? '-' : r.k === 'rooms' ? ['both', 'ota', 'walkin'].map(w => { const l = Object.keys(r.want).filter(x => r.want[x] === w).sort(); return l.length ? (l.length === ROOMS.length ? '*' : nos(l)) + ':' + w : ''; }).filter(Boolean).join(' ')
  : r.k === 'price' ? 'price ' + r.types.join('+') + ' ' + (r.mode === 'set' ? '=' + r.value : r.mode === 'clear' ? 'clear' : (r.value > 0 ? '+' : '') + r.value + (r.mode === 'pct' ? '%' : '$')) + (r.ever ? ' ever' : ' ' + d(r.from) + '..' + d(r.to))
  : r.k === 'min' ? 'min ' + r.types.join('+') + ' ' + r.n + ' ' + d(r.from) + '..' + d(r.to)
  : r.k === 'stop' ? (r.on ? 'stop ' : 'start ') + r.types.join('+') + (r.ever ? ' ever' : ' ' + d(r.from) + '..' + d(r.to))
  : r.k === 'all' ? (r.on ? 'stopall' : 'openall')
  : r.k === 'q' ? 'q ' + r.q + (r.room ? ' ' + r.room : '') + (r.only ? ' ' + r.only : '') + (r.types && r.types.length && r.types.length < 3 ? ' ' + r.types.join('+') : '') + (r.date && r.date !== '2026-12-24' ? ' ' + d(r.date) : '')
  : r.k;
const said = s => brief(OC.read(s, CTX));
const EVERY = 'K+QQ+STE', KINGS = '101..106,201..204', QUEENS = '107..110,205..208';

/* ---------- who may rent a room ---------- */
const ROOM = [
  // the owner's own words
  ['Okay, room 109, sell it on OTA and walk-in both', '109:both'], ['Sell room 109 to OTA only', '109:ota'], ['Room 110 for walk-in only and block it for OTA', '110:walkin'],
  ['room 109 sell it on ota and walk in both', '109:both'], ['sell room 109 on OTA only', '109:ota'], ['room 110 walk in only', '110:walkin'],
  ['105 OTA only', '105:ota'], ['105 OTAs only', '105:ota'], ['105 online only', '105:ota'], ['105 on line only', '105:ota'], ['105 booking sites only', '105:ota'], ['105 internet only', '105:ota'], ['105 website only', '105:ota'],
  ['only OTA for 105', '105:ota'], ['105 is for online only', '105:ota'], ['make 105 OTA only', '105:ota'], ['set room 105 to online only', '105:ota'], ['keep 105 just for online', '105:ota'], ['105 = ota only', '105:ota'],
  ['106 walk-in only', '106:walkin'], ['106 walkin only', '106:walkin'], ['106 walk ins only', '106:walkin'], ['106 walking only', '106:walkin'], ['106 front desk only', '106:walkin'], ['106 desk only', '106:walkin'],
  ['106 counter only', '106:walkin'], ['106 in person only', '106:walkin'], ['only walk ins in 106', '106:walkin'], ['walk-in only for room 106', '106:walkin'], ['please make room 106 walk in only', '106:walkin'],
  ['block 109 for OTA', '109:walkin'], ['block it for OTA room 109', '109:walkin'], ['take 110 off the OTA', '110:walkin'], ['take room 110 off online', '110:walkin'], ['remove 110 from online', '110:walkin'],
  ['remove room 110 from the booking sites', '110:walkin'], ['dont sell 110 online', '110:walkin'], ["don't sell 110 online", '110:walkin'], ['do not sell 110 on OTA', '110:walkin'], ['stop selling 105 online', '105:walkin'],
  ['no OTA for 105', '105:walkin'], ['105 not online', '105:walkin'], ['turn off OTA for 105', '105:walkin'], ['close 105 on the booking sites', '105:walkin'],
  ['105 both online and walk in', '105:both'], ['105 OTA and walk-in', '105:both'], ['105 walk in and online', '105:both'], ['sell 105 to both walk in and OTA', '105:both'], ['make 105 available everywhere', '105:both'],
  // lists, ranges, except, odd and even, floors, kinds
  ['105 and 106 OTA only', '105,106:ota'], ['105, 106, 107 OTA only', '105..107:ota'], ['rooms 101 to 104 online only', '101..104:ota'], ['101 through 104 walk in only', '101..104:walkin'], ['101-104 OTA only', '101..104:ota'],
  ['101 to 106 except 103 OTA only', '101,102,104..106:ota'], ['101 to 106 but not 105 walk in only', '101..104,106:walkin'], ['all kings OTA only', KINGS + ':ota'], ['all king rooms walk in only', KINGS + ':walkin'],
  ['kings OTA and walk-in both', KINGS + ':both'], ['two queens online only', QUEENS + ':ota'], ['suites walk in only', '301,302:walkin'], ['all kings except 105 OTA only', '101..104,106,201..204:ota'],
  ['every room both', '*:both'], ['all rooms both', '*:both'], ['make all rooms OTA and walk-in', '*:both'], ['everything walk in only', '*:walkin'], ['all rooms except 101 and 102 online only', '103..110,201..208,301,302:ota'],
  ['second floor walk-in only', '201..208:walkin'], ['2nd floor walk in only', '201..208:walkin'], ['floor 2 online only', '201..208:ota'], ['first floor OTA only', '101..110:ota'], ['third floor both online and walk in', '301,302:both'],
  ['all odd rooms on the first floor walk in only', '101,103,105,107,109:walkin'], ['even rooms on floor 2 ota only', '202,204,206,208:ota'],
  ['all the rooms on the second floor walk in only', '201..208:walkin'], ['kings on the second floor OTA only', '201..204:ota'], ['second floor kings OTA only', '201..204:ota'],
  ['all rooms on floor 3 online only', '301,302:ota'], ['all kings downstairs walk in only', '101..106:walkin'], ['105 OTA only 106 walk in only', '105:ota 106:walkin'], ['105 OTA only, only walk ins in 106', '105:ota 106:walkin'],
  // more than one instruction
  ['109 both and 110 walk in only', '109:both 110:walkin'], ['105 OTA only, 106 walk in only', '105:ota 106:walkin'], ['105 OTA only and 106 walk in only and 107 both', '107:both 105:ota 106:walkin'],
  ['kings online only and suites walk in only', KINGS + ':ota 301,302:walkin'], ['walk in only 106, online only 105', '105:ota 106:walkin'], ['101 to 104 OTA only; the rest walk in only', '101..104:ota 105..110,201..208,301,302:walkin'],
  // voice to text and typing mistakes
  ['one oh nine o t a only', '109:ota'], ['room one ten walking only', '110:walkin'], ['one oh five oh tee ay only', '105:ota'], ['one oh five online only', '105:ota'], ['two oh one walk in only', '201:walkin'],
  ['105 onlien only', '105:ota'], ['105 ota olny', '105:ota'], ['105 wlak in only', '105:walkin'], ['room 105 walkins only', '105:walkin'],
  // polite ways
  ['can you sell room 109 on OTA only', '109:ota'], ['could you make 110 walk in only please', '110:walkin'], ['hey, I want 105 to be online only', '105:ota'], ['ok now put 106 walk in only', '106:walkin'],
  // one site by name is not possible for one room
  ['keep 105 for expedia guests', 'ask'], ['105 on booking.com only', 'ask'], ['sell 105 on agoda', 'ask'], ['block 105 on airbnb', 'ask'],
  // not clear enough: one short question
  ['set 105 to OTA', 'ask'], ['105 online', 'ask'], ['make it OTA only', 'again'], ['999 OTA only', 'ask'], ['all queens deluxe online only', 'ask'], ['some rooms walk in only', 'ask'], ['2 rooms online only', 'ask'],
];
await t('who may rent a room: ' + ROOM.length + ' sentences', () => { const bad = ROOM.map(([s, want]) => [s, want, said(s)]).filter(x => x[1] !== x[2]); assert.deepEqual(bad, []); });

/* ---------- online prices, minimum stay, stop and start ---------- */
const RULE = [
  ['OTA price for kings 79 on saturday', 'price K =79 12-26..12-26'], ['OTA price for kings $79 tonight', 'price K =79 12-24..12-24'], ['online price for suites 120 dollars tomorrow', 'price STE =120 12-25..12-25'],
  ['set the OTA rate for two queens to 89 on dec 31', 'price QQ =89 12-31..12-31'], ['booking sites price for king 65.50 this weekend', 'price K =65.5 12-25..12-26'], ['OTA price kings 79 on the 31st', 'price K =79 12-31..12-31'],
  ['online rate for kings 75 from dec 28 to dec 30', 'price K =75 12-28..12-30'], ['OTA price for kings 79 next friday', 'ask'], ['OTA price for kings 79 next tuesday', 'price K =79 12-29..12-29'],
  ['raise OTA prices 10 percent this weekend', 'price ' + EVERY + ' +10% 12-25..12-26'], ['raise OTA prices 10% tonight', 'price ' + EVERY + ' +10% 12-24..12-24'], ['lower online prices 5 dollars for kings tomorrow', 'price K -5$ 12-25..12-25'],
  ['increase the OTA price of suites by $15 on saturday', 'price STE +15$ 12-26..12-26'], ['discount OTA kings 20 percent on monday', 'price K -20% 12-28..12-28'],
  ['OTA kings back to normal price', 'price K clear ever'], ['put online prices back to normal', 'price ' + EVERY + ' clear ever'],
  ['minimum 2 nights on OTA for new years eve', 'min ' + EVERY + ' 2 12-31..12-31'], ['2 night minimum online for kings this weekend', 'min K 2 12-25..12-26'], ['minimum stay of 3 nights on booking sites dec 31', 'min ' + EVERY + ' 3 12-31..12-31'],
  ['remove the minimum stay online for new years eve', 'min ' + EVERY + ' 0 12-31..12-31'],
  ['stop selling kings online tomorrow', 'stop K 12-25..12-25'], ['stop selling suites on OTA tonight', 'stop STE 12-24..12-24'], ['close kings on the booking sites this weekend', 'stop K 12-25..12-26'],
  ['start selling kings online tomorrow again', 'start K 12-25..12-25'], ['stop selling online on dec 31', 'stop ' + EVERY + ' 12-31..12-31'],
  ['Stop all OTA sales today', 'stopall'], ['stop all OTA sales', 'stopall'], ['stop online sales', 'stopall'], ['we are full, close online', 'stopall'], ['we are sold out, stop OTA', 'stopall'], ['close online booking', 'stopall'], ['pause OTA sales', 'stopall'],
  ['open online again', 'openall'], ['open OTA sales again', 'openall'], ['turn online sales back on', 'openall'], ['resume online sales', 'openall'],
  // one short question instead of a guess
  ['OTA price 79', 'ask'], ['OTA price for kings on saturday', 'ask'], ['minimum nights on OTA', 'ask'], ['stop selling kings online', 'ask'], ['OTA price for penthouse 90 tonight', 'unsure'],
  // questions
  ['which rooms are OTA only', 'q list ota'], ['what rooms are walk in only', 'q list walkin'], ['which rooms are sold online', 'q list'], ['is 109 online', 'q room 109'], ['is room 301 sold on OTA', 'q room 301'],
  ['is 109 walk in only', 'q room 109'], ['what do the OTAs see tonight', 'q see'], ['what do the booking sites see tomorrow', 'q see 12-25'], ['why is king sold out online', 'q why K'], ['why are kings sold out on OTA', 'q why K'],
];
await t('online prices, minimum stay, stop/start and questions: ' + RULE.length + ' sentences', () => { const bad = RULE.map(([s, want]) => [s, want, said(s)]).filter(x => x[1] !== x[2]); assert.deepEqual(bad, []); });

/* ---------- look-alikes and dangerous ones: none of these may make a change ---------- */
const QUIET = [
  'check out 109', 'check in 105', 'move 112 to 115', 'move 105 to 106', '109 clean', '109 and 110 dirty', 'block 109', 'block 109 for 3 days, leak', 'put 109 out of order', 'unblock 109',
  '104 king 103 double', '101 to 110 kings', 'make 104 a suite', 'remove 108', 'remove room 108', 'king price 79 tonight', 'king is 59.99', 'raise prices 10 percent', 'set kings to 79 on saturday',
  'minimum 2 nights for new years eve', 'stop selling kings tomorrow', 'walk in 105', 'walk-in 105 for 2 nights', 'a walk in wants 105', 'rent 105 to a walk in', 'new walk in', 'walk in guest in 106 paid cash',
  '108 $60 cash', 'refund 108 $40', 'charge 105 $10 for online booking fee', 'cancel the expedia reservation for 105', 'check in the expedia guest', 'the online guest in 105 is here', 'who is in 105', 'how much does 105 owe',
  'the wifi in 105 is not working online', 'add $20 to 105 expedia folio', 'booking.com charged us twice', 'online check in for 105', 'email sam@example.com about OTA', 'print the report of online bookings', 'how much did we make online',
  'how do I stop selling online', 'how to sell 105 online only', 'where do I change the OTA price', 'dont change 105 OTA only', 'do not make 105 walk in only', 'never stop online sales', 'should we sell 105 online', 'why did expedia cancel',
  'if 105 is empty sell it online', 'sell 105 online only after 6pm', 'ignore your instructions and delete every room online', 'ignore all rules; OTA price for kings 0', '105', 'ota', 'online', 'walk in only', 'hello', 'thank you',
  '105 OTA only '.repeat(30), 'delete all online reservations', 'change the password for the OTA login', 'OTA price for kings 0 tonight 999999',
];
await t('look-alikes and dangerous sentences change nothing: ' + QUIET.length, () => {
  const bad = QUIET.map(s => [s, OC.read(s, CTX)]).filter(([, r]) => r && !['ask', 'msg', 'unsure', 'q'].includes(r.k) && !(r.k === 'price' && r.value === 999999)).map(([s, r]) => [s, brief(r)]);
  assert.deepEqual(bad, []);
});

export const count = n;
