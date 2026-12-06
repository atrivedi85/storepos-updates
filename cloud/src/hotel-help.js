// Hotel Desk: "how do I ...?" answers for Ask Hotel Desk (owner, Dec 4: "it gives instructions where to go and how to do it, so new employees can learn").
// A FIXED GUIDE WRITTEN BY HAND, not a trained model. Each topic: id, title, words (what people type), steps (plain words, using the names of the
// buttons and menus exactly as they show on the screen), optional tip, optional go (a button in the chat that opens that screen),
// optional who ('boss' = owner and manager only, 'audit' = also the night auditor).
// When a screen or a button name changes, change the steps here too. Nothing here reads or changes hotel data.
//
// Menus at the top of every screen: Home · Find · View · Create · Manage · Run, the "Room #" box, the bell, and your name (password, logout).
export const TOPICS = [
  { id: 'refund', title: 'Give a refund (bring a guest balance to zero)', words: ['refund', 'give back', 'pay back', 'money back', 'credit balance', 'balance to zero', 'zero balance', 'overpaid', 'return deposit', 'deposit back', 'deposit return', 'refund deposit', 'refund a deposit', 'refund the deposit', 'return the deposit'],
    steps: ['Open the guest: type the room number in the "Room #" box at the top, or use Find → Reservation.', 'Click Guest Folio. A balance in brackets, like (40.00), means the hotel owes the guest that much.', 'Click Post Payment.', 'In Payment Method pick "Guest Refund".', 'In "Refund to" pick how the money goes back: Cash, the card, or a check. It is filled in from the guest\'s last payment; change it if needed. For a card, check the card\'s last 4 digits.', 'The Amount is filled in with what the hotel owes. Change it for a part refund.', 'Click SAVE. The balance should now be 0.00.'],
    tip: 'A card refund also has to be done on the card terminal. The folio line only records it. A card refund comes off the card total on the shift report, not off the cash.' },
  { id: 'split', title: 'Split a payment (two ways of paying, for example part cash and part card)', words: ['split payment', 'split the payment', 'split a payment', 'split pay', 'two payments', 'two cards', 'part cash', 'half cash', 'cash and card', 'half and half', 'two methods', 'pay with two', 'partial payment', 'part card'],
    steps: ['Open the guest (Room # box at the top, or Find → Reservation).', 'Click Post Payment.', 'Pick the FIRST Payment Method (use Cash first if part of it is cash, so the change is worked out).', 'In Amount type only the first part, for example 40.00.', 'Tick "Split payment". A "Second payment" box opens.', 'Pick the second Payment Method. Its Amount fills in by itself with what is left; change it if needed. For a card, type the last 4 digits.', 'Check "Total paid now", then click SAVE. Both payments go on the folio.'],
    tip: 'Run the card part on the card terminal for exactly the second amount. For three or more ways of paying, save the split, then use Post Payment again for the rest.' },
  { id: 'payment', title: 'Take a payment', words: ['take a payment', 'take payment', 'post payment', 'post a payment', 'pay', 'payment', 'collect', 'charge the card', 'cash payment', 'card payment', 'take a deposit', 'pay balance', 'pays'],
    steps: ['Open the guest (Room # box at the top, or Find → Reservation).', 'Click Post Payment (on the reservation or on the Guest Folio).', 'Pick the Payment Method (Cash, Visa, Master Card ...).', 'Check the Amount (it is filled in with the balance).', 'For cash, type the Cash Tendered: the change due shows under it. For a card, type the card\'s last 4 digits.', 'Click SAVE.'],
    tip: 'Open your Cashier Shift first (Manage → Cashier Shift), so the payment shows on your shift report.' },
  { id: 'checkin', title: 'Check in a guest who has a reservation', words: ['check in', 'checkin', 'check-in', 'check them in', 'check him in', 'check her in', 'arrival', 'arriving guest', 'reservation check in'],
    steps: ['Click View Arrivals on the Home screen (or View → Arrivals).', 'Click the guest\'s name to open the reservation.', 'Check the room. To change it, click Change Stay and pick another room.', 'Click Check In on the left.', 'Take the payment or deposit: click Post Payment.', 'Give the guest the key.'],
    tip: 'For a guest with no reservation use Walk-In or AI Check-in instead.', go: 'arrivals' },
  { id: 'walkin', title: 'Check in a walk-in guest (no reservation)', words: ['walk in', 'walkin', 'walk-in', 'no reservation', 'new guest', 'check in a new guest', 'rent a room', 'sell a room'],
    steps: ['Click Walk-In on the Home screen (or Create → Walk-In). You can also use AI Check-in: take a photo of the ID and say what the guest wants.', 'Click SCAN ID and scan the barcode on the back of the ID, or type the guest\'s name and address.', 'Type the number of nights, pick the room type (for example NK) and a room.', 'Click CHECK IN NOW.', 'Click Post Payment to take the payment.'],
    tip: 'The Room type list shows the code and the name, for example "NK · King". A dirty room asks before you can use it.', go: 'walkin' },
  { id: 'aicheckin', title: 'Use AI Check-in', words: ['ai check in', 'ai check-in', 'photo of the id', 'picture of the id', 'take a photo', 'ai'],
    steps: ['Click 📷 AI Check-in on the Home screen (or Create → AI Check-in).', 'Take a photo of the ID, or click "Scan the barcode on the back of the ID" and scan it with the ID scanner.', 'In "What does the guest want?" type or say it, for example "NK for 3 nights 2 adults".', 'Click Read and prepare.', 'Check every box against the ID. Fix anything that is wrong.', 'Click Check in now (or Save for the desk to finish later).', 'Take the payment on the Guest Folio.'],
    go: 'ai' },
  { id: 'scanid', title: 'Scan an ID with the ID scanner', words: ['scan id', 'scan the id', 'id scanner', 'scanner', 'barcode', 'scan license', 'scan the license', 'scan driver', 'scan an id', 'scan a license', 'scan'],
    steps: ['In a reservation or Walk-In click SCAN ID (in AI Check-in click "Scan the barcode on the back of the ID").', 'Wait for "SCANNING PLEASE WAIT…".', 'Scan the large barcode on the BACK of the ID (not the front).', 'The name, address, license number and birth date fill in by themselves. Check them.'],
    tip: 'If it says it did not read as an ID barcode, scan again a little slower. Some very old IDs have no barcode: type the details instead.' },
  { id: 'checkout', title: 'Check out a guest', words: ['check out', 'checkout', 'check-out', 'check them out', 'departure', 'leaving'],
    steps: ['Click View Departures List on the Home screen (or View → Departures).', 'Open the guest. Click Guest Folio and check the balance.', 'If the guest owes money, click Post Payment and take it. If the hotel owes the guest, give a refund (ask me "how do I refund").', 'When the balance is 0.00, click Check Out (or CHECK OUT on the departures list).', 'Print or e-mail the folio if the guest wants it (Print or Email Folio on the Guest Folio).'],
    go: 'departures' },
  { id: 'newres', title: 'Make a reservation', words: ['make a reservation', 'new reservation', 'book', 'booking', 'reserve', 'create reservation', 'future reservation'],
    steps: ['Click Create Reservation on the Home screen (or Create → Reservation).', 'Pick the arrival date and the nights, then click SEARCH AVAILABILITY.', 'Click SELECT next to the room type.', 'Type the guest\'s name, phone and the other details, then click CONTINUE.', 'Click BOOK RESERVATION.', 'To take a deposit, click Post Payment.'],
    go: 'newres' },
  { id: 'changestay', title: 'Change dates, extend a stay or move a guest to another room', words: ['extend', 'add nights', 'add a night', 'stay longer', 'change dates', 'change the dates', 'move room', 'move rooms', 'change room', 'switch room', 'room move', 'move the guest', 'move a guest', 'move', 'another room', 'different room', 'new room', 'upgrade', 'shorten', 'leave early'],
    steps: ['Open the guest (Room # box at the top, or Find → Reservation).', 'Click Change Stay on the left.', 'Change the nights or the departure date, or pick the new room.', 'Click SAVE CHANGES.'],
    tip: 'A guest who leaves early: change the departure date to today, then check out.' },
  { id: 'cancel', title: 'Cancel a reservation or mark a no show', words: ['cancel', 'cancellation', 'no show', 'noshow', 'did not show', 'didnt show'],
    steps: ['Open the reservation (Find → Reservation).', 'Click Cancel Reservation and type the reason. For a guest who did not come, click No Show instead (it shows on the arrival day).', 'If the deposit has to go back, give a refund on the Guest Folio.'],
    tip: 'A cancelled reservation can be brought back with Reinstate.' },
  { id: 'charge', title: 'Post a charge (pet fee, damages, other charge)', words: ['post charge', 'post a charge', 'add a charge', 'charge', 'pet fee', 'pet', 'damage', 'damages', 'fee', 'extra charge', 'recurring', 'every night'],
    steps: ['Open the guest and click Guest Folio.', 'Click Post Charge.', 'Pick the charge (for example Pet Charge or Damages), type the amount and a comment.', 'Pick "One time", or "Recurring" for a charge that posts every night (like a pet fee).', 'Click Post.'],
    tip: 'Recurring charges can be seen and stopped with Recurring Charges on the Guest Folio.' },
  { id: 'adjust', title: 'Fix a wrong charge (adjustment) or a tax-exempt guest', words: ['adjustment', 'adjust', 'post adjustment', 'take off', 'remove a charge', 'wrong charge', 'overcharged', 'tax exempt', 'no tax', 'remove tax', 'discount'],
    steps: ['Open the guest and click Guest Folio.', 'Small fix: click Post Adjustment, pick the charge, type the amount to take off and the reason, click Post.', 'Managers: click Edit next to the line to change its amount, take its tax off ("No tax") or type 0 to remove it. Type why and click Save.', 'Edited lines keep their place on the folio and get a small ★.'],
    tip: 'Only managers and the owner see Edit on folio lines.' },
  { id: 'fixpayment', title: 'Fix a payment entered wrong (wrong amount or Cash instead of card)', words: ['wrong payment', 'fix payment', 'edit payment', 'payment wrong', 'cash instead of card', 'card instead of cash', 'change payment type', 'wrong amount', 'void payment', 'fix a payment', 'fix the payment', 'put as cash', 'entered as cash', 'posted as cash', 'as cash', 'as card'],
    steps: ['Managers: open the guest and click Guest Folio.', 'Click Edit next to the payment line.', 'Type the right amount (or 0 to take it off). In "Paid by" pick the right payment type, and type the card\'s last 4 for a card.', 'Type why and click Save. The shift report moves the money to the right payment type.'],
    who: 'boss' },
  { id: 'shift', title: 'Open or close a cashier shift (shift report)', words: ['shift', 'cashier shift', 'shift report', 'close shift', 'open shift', 'end of shift', 'cash drawer', 'drawer', 'count the cash', 'cash report'],
    steps: ['Click Cashier Shift on the Home screen (or Manage → Cashier Shift).', 'Start of your shift: click Open shift and type the cash you start with.', 'End of your shift: click Cashier Shift, check the payments, type the cash you counted and click Close shift.', 'Click Print for the shift report.'],
    tip: 'Every payment you take while your shift is open shows on your shift report.' },
  { id: 'nightaudit', title: 'Run the night audit', words: ['night audit', 'audit', 'close the day', 'end of day', 'roll the date', 'business date'],
    steps: ['Make sure every arrival is checked in or marked no show, and every departure is checked out.', 'Click Night Audit (Run → Night Audit, or the tile on the Home screen).', 'Read the list and click OK.', 'When it finishes it shows what was posted. The business date moves to the next day.', 'The night audit report is in Run → Night Audit History.'],
    who: 'audit' },
  { id: 'reports', title: 'Run or print a report', words: ['report', 'reports', 'print a report', 'run a report', 'night audit report', 'manager flash', 'occupancy', 'revenue', 'payments by cashier', 'ledger', 'export', 'csv'],
    steps: ['Click Reports on the Home screen (or Run → Reports).', 'Click the report you want (for example Night Audit Report, Manager Flash, Payments by Cashier).', 'Pick the date or dates.', 'Click SUBMIT.', 'Click PRINT to print it, or Report / .CSV to download it for Excel.'],
    tip: 'You can also ask me, for example "run the manager flash for yesterday".', go: 'reports' },
  { id: 'findguest', title: 'Find a guest or a reservation', words: ['find', 'search', 'look up', 'lookup', 'where is', 'find guest', 'find reservation'],
    steps: ['Type the room number in the "Room #" box at the top, or', 'Click Find → Reservation (or Find Guest on the Home screen), type the name, phone or confirmation number and click SEARCH.', 'Click the guest to open the reservation.'],
    tip: 'You can also ask me, for example "who was in room 155 in December".' },
  { id: 'housekeeping', title: 'Mark rooms clean, dirty or ready', words: ['housekeeping', 'clean', 'dirty', 'ready', 'room status', 'inspect', 'maid'],
    steps: ['Click Housekeeping Center on the Home screen (or Manage → Housekeeping Center).', 'Click a room\'s status to change it to Dirty, Clean or Ready.', 'Click Print check-off list for the housekeepers.'],
    go: 'hk' },
  { id: 'ooo', title: 'Take a room out of order', words: ['out of order', 'ooo', 'block a room', 'room blocking', 'broken room', 'maintenance', 'work order', 'repair'],
    steps: ['Click Room Blocking on the Home screen (or Manage → Room Blocking).', 'Pick the room, the dates and type the reason.', 'Click Take out of order.', 'When it is fixed, open the block and click Put back in order.'],
    tip: 'For a repair job use Manage → Work Orders.' },
  { id: 'dnr', title: 'Add someone to the Do Not Rent list', words: ['do not rent', 'dnr', 'ban', 'banned', 'blacklist', 'not allowed'],
    steps: ['Click Manage → Do Not Rent List.', 'Click + Add.', 'Type the name (and the ID number if you have it), pick the reason type and type what happened.', 'Click Add to the list. The desk gets a warning if that person tries to check in.'] },
  { id: 'idprint', title: 'See or print the guest\'s ID', words: ['print id', 'print the id', 'id on file', 'see the id', 'id photo', 'copy of id'],
    steps: ['Open the reservation.', 'Click More on the left, then ID on file.', 'Click Print. A blue box marks the card: drag a new box if needed, then click Print.'],
    tip: 'Looking at or printing an ID is written down on the reservation.' },
  { id: 'emailfolio', title: 'Print or e-mail a folio or receipt', words: ['receipt', 'folio', 'email folio', 'e-mail folio', 'print folio', 'invoice', 'bill'],
    steps: ['Open the guest and click Guest Folio.', 'Click Print to print it, or Email Folio to send it to the guest.'] },
  { id: 'company', title: 'Direct bill a company and take its payment', words: ['company', 'direct bill', 'city ledger', 'statement', 'bill the company', 'invoice the company'],
    steps: ['Create the company once: Create → Company Profile.', 'On the guest\'s reservation pick that company, and on payment use Direct Bill.', 'To see what the company owes: Find → Company Profile, open it.', 'Click Receive payment when the company pays, or Print statement to send them a bill.'] },
  { id: 'logins', title: 'Add an employee login or reset a password', words: ['login', 'logins', 'new employee', 'add employee', 'add user', 'password', 'reset password', 'forgot password', 'access', 'another hotel'],
    steps: ['Managers: click Manage → Logins.', 'To add someone, fill in the name, e-mail and role, then click Save login.', 'To reset a password, open the login and click Set password or Send a new password link.', 'To give access to another hotel, click Other hotels on that login.'],
    tip: 'Anyone can change their own password: click your name at the top → My password.', who: 'boss' },
  { id: 'rates', title: 'Change room rates', words: ['rate', 'rates', 'price', 'change the price', 'weekly rate', 'room rate'],
    steps: ['Managers: click Manage → Manage Rates.', 'Change the price per night or the weekly price for the room type, or set a price for certain dates.', 'Click Save.'],
    tip: 'For one guest only, change the rate on their reservation: open it and click the nightly rate.', who: 'boss' },
  { id: 'tape', title: 'See which rooms are free (tape chart)', words: ['tape chart', 'available', 'availability', 'free rooms', 'vacant', 'open rooms', 'what rooms'],
    steps: ['Click Tape Chart on the Home screen.', 'Each row is a room and each column a day. Empty boxes are free.', 'Click an empty box to make a reservation in that room.', 'Use TODAY and the arrows to move between days.'],
    go: 'tape' },
  { id: 'catchup', title: 'Add guests from the old system\'s report (catch up)', words: ['catch up', 'old system', 'old report', 'missing guests', 'not in the system', 'not in hotel desk', 'enter all the guests', 'import guests'],
    steps: ['Managers: click Create → Catch up from a report (AI).', 'Take a photo of the old in-house list or paper log, or copy the report\'s text and paste it.', 'Click Read and make the list.', 'Check every line against the report and fix anything wrong. Tick the guests to add.', 'Click Add the ticked guests. Each one is made, checked in, and what they paid is posted.'],
    tip: 'Guests who arrived before today are added from today; the old arrival date goes in the notes.', who: 'boss' },
  { id: 'askdo', title: 'Tell Ask Hotel Desk what to do', words: ['ask hotel desk', 'chat', 'tell it', 'talk', 'microphone', 'voice', 'speak', 'say it'],
    steps: ['Click 💬 Ask Hotel Desk.', 'Type or say (🎤) what to do, for example "check out 202", "refund $40 to the Visa on 108", "add a $10 pet fee every night on 214", "move 112 to 115", "extend 108 two nights", "214 clean".', 'Read the card it shows, then press the green button. Nothing changes until you press it.'],
    tip: 'It can also write a reply to a guest review ("reply to this review: ...") or translate ("translate to Spanish: ...").' },
  { id: 'wifi', title: 'Give a guest the Wi-Fi', words: ['wifi', 'wi-fi', 'internet', 'wifi code', 'wifi password', 'voucher', 'cannot connect', 'connect to the internet'],
    steps: ['Open the guest\'s reservation. The Wi-Fi code is at the top of Guest Info (it is made at check-in and printed on the registration card and folio).', 'No code yet? Click Make Wi-Fi code. Lost or not working? Click New code.', 'The guest connects to the guest Wi-Fi and types the code. Or, on the sign-in page, types the room number and last name.'],
    tip: 'The code stops working at check-out. Managers set this up in Setup → UniFi Wi-Fi.' },
  { id: 'lostfound', title: 'Log a lost and found item', words: ['lost and found', 'lost', 'found', 'left behind', 'forgot item'],
    steps: ['Click Manage → Lost and Found.', 'Click + Add item, type what it is, where it was found and the room.', 'Click Save.'] },
];
const ROLE_OK = (t, me) => !t.who || (me && (me.master || (t.who === 'boss' ? ['owner', 'manager'] : ['owner', 'manager', 'night']).includes(me.role)));
export const topicsFor = me => TOPICS.filter(t => ROLE_OK(t, me));
const words = s => ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
// Does the question ask how to do something? ("how do I", "where do I", "steps", "teach me" ...)
export const isHowTo = q => /\b(how (do|can|would|should|to|does)|where (do|can|is|are)|steps?|instructions?|teach|show me how|walk me through|what do i do|help me|explain how)\b/i.test(String(q || ''));
// Is it an order to DO something that this chat cannot do (it only looks things up)? "check them in for the NK", "refund room 202"
export const isCommand = q => { const t = words(q); return /^ (please |can you |could you |go ahead and )?(check( \w+){0,3} (in|out)|checkin|checkout|refund|cancel|book|move|post|void|add|create|extend|take|give|make|charge|put)\b/.test(t) && !/^ (who|which|what|how many|list|show)\b/.test(t); };
// Best topic for the words of the question (0 when nothing fits). Longer phrases count more; a topic's title words count a little.
export function match(q, me) {
  const t = words(q).replace(/ check((?: \w+){1,3}) (in|out) /, ' check $2$1 $2 '); let best = null, score = 0;   // "check room 202 out" -> also "check out"
  for (const tp of topicsFor(me)) { let s = 0; for (const w of tp.words) { const k = words(w); if (t.includes(k)) s += k.trim().split(' ').length * 2 + (k.length > 8 ? 1 : 0); } if (s > score) { score = s; best = tp; } }
  return best ? { topic: best, score } : null;
}
export function answer(tp, extra) { return { ok: true, understood: true, tool: 'how_to', asked: 'How to: ' + tp.title, summary: tp.title, help: { id: tp.id, title: tp.title, steps: tp.steps, tip: tp.tip || '', go: tp.go || '', ...(extra || {}) } }; }
