// Hotel Desk: "how do I ...?" answers for Help / Ask Hotel Desk (owner, Dec 4: "it gives instructions where to go and how to do it, so new employees can learn";
// Dec 23: it must work for every hotel and login, also a private hotel that has not allowed the AI, and from a picture of where someone is stuck).
// A FIXED GUIDE WRITTEN BY HAND, not a trained model, matched by OUR OWN CODE below. Nothing in this file reads or changes hotel data or calls any AI.
// Each topic: id, title, words (what people type), steps (plain words), optional tip, go (the screen "Take me there" opens),
//   who: 'boss' owner and manager · 'audit' also the night auditor · 'setup' may change Setup · 'owner' the owner only
//   hk: true also for housekeeping logins · priv: true only in a private hotel
//   screens: the pages / windows the topic belongs to (matched in the browser) · errs: parts of the red messages it explains
//   see: words that are on that screen (to recognise a picture of it)
// RULE: every button or menu name in a step or tip is written in "double quotes" EXACTLY as it shows on the screen.
// hotel/test/help.test.mjs checks that each quoted name exists in the app. Examples of what to type go in ‘single curly’ quotes.
// When a screen or a button name changes, change the steps here too.
//
// Menus at the top of every screen: Home · Find · View · Create · Manage · Run, the "Room #" box, the bell, and your name (password, logout).
export const TOPICS = [
  { id: 'refund', title: 'Give a refund (bring a guest balance to zero)', words: ['refund', 'give back', 'pay back', 'money back', 'credit balance', 'balance to zero', 'zero balance', 'overpaid', 'return deposit', 'deposit back', 'deposit return', 'refund deposit', 'refund a deposit', 'refund the deposit', 'return the deposit'],
    steps: ['Open the guest: type the room number in the "Room #" box at the top, or use "Find" → "Reservation".', 'Click "Guest Folio". A balance in brackets, like (40.00), means the hotel owes the guest that much.', 'Click "Post Payment".', 'In "Payment Method" pick "Guest Refund".', 'In "Refund to" pick how the money goes back: Cash, the card, or a check. It is filled in from the guest\'s last payment; change it if needed. For a card, check the card\'s last 4 digits.', 'The "Amount" is filled in with what the hotel owes. Change it for a part refund.', 'Click "SAVE". The balance should now be 0.00.'],
    tip: 'A card refund also has to be done on the card terminal. The folio line only records it. A card refund comes off the card total on the shift report, not off the cash.' },
  { id: 'split', title: 'Split a payment (two ways of paying, for example part cash and part card)', words: ['split payment', 'split the payment', 'split a payment', 'split pay', 'two payments', 'two cards', 'part cash', 'half cash', 'cash and card', 'half and half', 'two methods', 'pay with two', 'partial payment', 'part card'],
    steps: ['Open the guest: type the room number in the "Room #" box at the top, or use "Find" → "Reservation".', 'Click "Post Payment".', 'Pick the FIRST "Payment Method" (use Cash first if part of it is cash, so the change is worked out).', 'In "Amount" type only the first part, for example 40.00.', 'Tick "Split payment". A "Second payment" box opens.', 'Pick the second "Payment Method". Its "Amount" fills in by itself with what is left; change it if needed. For a card, type the last 4 digits.', 'Check "Total paid now", then click "SAVE". Both payments go on the folio.'],
    tip: 'Run the card part on the card terminal for exactly the second amount. For three or more ways of paying, save the split, then use "Post Payment" again for the rest.' },
  { id: 'payment', title: 'Take a payment', words: ['take a payment', 'take payment', 'post payment', 'post a payment', 'pay', 'payment', 'collect', 'charge the card', 'cash payment', 'card payment', 'take a deposit', 'pay balance', 'pays'],
    steps: ['Open the guest: type the room number in the "Room #" box at the top, or use "Find" → "Reservation".', 'Click "Post Payment" (on the reservation or on the "Guest Folio").', 'Pick the "Payment Method" (Cash, Visa, Master Card ...).', 'Check the "Amount" (it is filled in with the balance).', 'For cash, type the "Cash Tendered": the change due shows under it. For a card, type the card\'s last 4 digits.', 'Click "SAVE".'],
    tip: 'Open your "Cashier Shift" first ("Manage" → "Cashier Shift"), so the payment shows on your shift report.',
    screens: ['win:Post Payment'], errs: ['cashier shift first'] },
  { id: 'checkin', title: 'Check in a guest who has a reservation', words: ['check in', 'checkin', 'check-in', 'check them in', 'check him in', 'check her in', 'arrival', 'arriving guest', 'reservation check in'],
    steps: ['Click "View Arrivals" on the "Home" screen (or "View" → "Arrivals").', 'Click the guest\'s name to open the reservation.', 'Check the room. To change it, click "Change Stay" and pick another room.', 'Click "Check In" on the left.', 'Take the payment or deposit: click "Post Payment".', 'Give the guest the key.'],
    tip: 'For a guest with no reservation use "Walk-In" or "AI Check-in" instead.',
    go: 'arrivals', screens: ['view:arrivals', 'ph:arr'], see: ['Arrivals'] },
  { id: 'walkin', title: 'Check in a walk-in guest (no reservation)', words: ['walk in', 'walkin', 'walk-in', 'no reservation', 'new guest', 'check in a new guest', 'rent a room', 'sell a room'],
    steps: ['Click "Walk-In" on the "Home" screen (or "Create" → "Walk-In"). You can also use "AI Check-in": take a photo of the ID and say what the guest wants.', 'Click "SCAN ID" and scan the barcode on the back of the ID, or type the guest\'s name and address.', 'Type the number of nights, pick the room type (for example NK) and a room.', 'Click "CHECK IN NOW".', 'Click "Post Payment" to take the payment.'],
    tip: 'The room type list shows the code and the name, for example ‘NK · King’. A dirty room asks before you can use it.',
    go: 'walkin', screens: ['win:Walk-In'], errs: ['room is not clean', 'pick a room'], see: ['CHECK IN NOW'] },
  { id: 'aicheckin', title: 'Use AI Check-in', words: ['ai check in', 'ai check-in', 'photo of the id', 'picture of the id', 'take a photo', 'ai'],
    steps: ['Click "AI Check-in" on the "Home" screen (or "Create" → "AI Check-in").', 'Take a photo of the ID, or click "Scan the barcode on the back of the ID" and scan it with the ID scanner.', 'In "What does the guest want?" type or say it, for example ‘NK for 3 nights 2 adults’.', 'Click "Read and prepare".', 'Check every box against the ID. Fix anything that is wrong.', 'Click "Check in now" (or "Save for the desk" to finish later).', 'Take the payment on the "Guest Folio".'],
    go: 'ai', screens: ['win:AI Check-in'], see: ['What does the guest want', 'Read and prepare'] },
  { id: 'scanid', title: 'Scan an ID with the ID scanner', words: ['scan id', 'scan the id', 'id scanner', 'scanner', 'barcode', 'scan license', 'scan the license', 'scan driver', 'scan an id', 'scan a license', 'scan'],
    steps: ['In a reservation or "Walk-In" click "SCAN ID" (in "AI Check-in" click "Scan the barcode on the back of the ID").', 'Wait for "SCANNING PLEASE WAIT".', 'Scan the large barcode on the BACK of the ID (not the front).', 'The name, address, license number and birth date fill in by themselves. Check them.'],
    tip: 'If it says it did not read as an ID barcode, scan again a little slower. Some very old IDs have no barcode: type the details instead.',
    errs: ['did not read as an id'], see: ['SCANNING PLEASE WAIT'] },
  { id: 'checkout', title: 'Check out a guest', words: ['check out', 'checkout', 'check-out', 'check them out', 'departure', 'leaving'],
    steps: ['Click "View Departures List" on the "Home" screen (or "View" → "Departures").', 'Open the guest. Click "Guest Folio" and check the balance.', 'If the guest owes money, click "Post Payment" and take it. If the hotel owes the guest, give a refund (ask me ‘how do I refund’).', 'When the balance is 0.00, click "Check Out" (or "CHECK OUT" on the departures list).', 'Print or e-mail the folio if the guest wants it ("Print" or "Email Folio" on the "Guest Folio").'],
    go: 'departures', screens: ['view:departures', 'ph:out'], errs: ['still owes', 'balance is not zero'], see: ['Departures', 'CHECK OUT'] },
  { id: 'newres', title: 'Make a reservation', words: ['make a reservation', 'new reservation', 'book', 'booking', 'reserve', 'create reservation', 'future reservation'],
    steps: ['Click "Create Reservation" on the "Home" screen (or "Create" → "Reservation").', 'Pick the arrival date and the nights, then click "SEARCH AVAILABILITY".', 'Click "SELECT" next to the room type.', 'Type the guest\'s name, phone and the other details, then click "CONTINUE".', 'Click "BOOK RESERVATION".', 'To take a deposit, click "Post Payment".'],
    go: 'newres', see: ['SEARCH AVAILABILITY', 'BOOK RESERVATION'] },
  { id: 'changestay', title: 'Change dates, extend a stay or move a guest to another room', words: ['extend', 'add nights', 'add a night', 'stay longer', 'change dates', 'change the dates', 'move room', 'move rooms', 'change room', 'switch room', 'room move', 'move the guest', 'move a guest', 'move', 'another room', 'different room', 'upgrade', 'shorten', 'leave early'],
    steps: ['Open the guest: type the room number in the "Room #" box at the top, or use "Find" → "Reservation".', 'Click "Change Stay" on the left.', 'Change the nights or the departure date, or pick the new room.', 'Click "SAVE CHANGES".'],
    tip: 'A guest who leaves early: change the departure date to today, then check out.' },
  { id: 'cancel', title: 'Cancel a reservation or mark a no show', words: ['cancel', 'cancellation', 'no show', 'noshow', 'did not show', 'didnt show'],
    steps: ['Open the reservation ("Find" → "Reservation").', 'Click "Cancel Reservation" and type the reason. For a guest who did not come, click "No Show" instead (it shows on the arrival day).', 'If the deposit has to go back, give a refund on the "Guest Folio".'],
    tip: 'A cancelled reservation can be brought back with "Reinstate".' },
  { id: 'charge', title: 'Post a charge (pet fee, damages, other charge)', words: ['post charge', 'post a charge', 'add a charge', 'charge', 'pet fee', 'pet', 'damage', 'damages', 'fee', 'extra charge', 'recurring', 'charge every night', 'fee every night', 'post every night'],
    steps: ['Open the guest and click "Guest Folio".', 'Click "Post Charge".', 'Pick the charge (for example Pet Charge or Damages), type the amount and a comment.', 'Pick "One time", or "Recurring" for a charge that posts every night (like a pet fee).', 'Click "Post".'],
    tip: 'Recurring charges can be seen and stopped with "Recurring Charges" on the "Guest Folio".' },
  { id: 'adjust', title: 'Fix a wrong charge (adjustment) or a tax-exempt guest', words: ['adjustment', 'adjust', 'post adjustment', 'take off', 'remove a charge', 'wrong charge', 'overcharged', 'tax exempt', 'no tax', 'remove tax', 'discount'],
    steps: ['Open the guest and click "Guest Folio".', 'Small fix: click "Post Adjustment", pick the charge, type the amount to take off and the reason, click "Post".', 'Managers: click "Edit" next to the line to change its amount, take its tax off ("No tax") or type 0 to remove it. Type why and click "Save".', 'Edited lines keep their place on the folio and get a small ★.'],
    tip: 'Only managers and the owner see "Edit" on folio lines.' },
  { id: 'fixpayment', title: 'Fix a payment entered wrong (wrong amount or Cash instead of card)', words: ['wrong payment', 'fix payment', 'edit payment', 'payment wrong', 'cash instead of card', 'card instead of cash', 'change payment type', 'wrong amount', 'void payment', 'fix a payment', 'fix the payment', 'put as cash', 'entered as cash', 'posted as cash', 'as cash', 'as card'],
    steps: ['Managers: open the guest and click "Guest Folio".', 'Click "Edit" next to the payment line.', 'Type the right amount (or 0 to take it off). In "Paid by" pick the right payment type, and type the card\'s last 4 for a card.', 'Type why and click "Save". The shift report moves the money to the right payment type.'],
    who: 'boss' },
  { id: 'shift', title: 'Open or close a cashier shift (shift report)', words: ['shift', 'cashier shift', 'shift report', 'close shift', 'open shift', 'end of shift', 'cash drawer', 'drawer', 'count the cash', 'cash report'],
    steps: ['Click "Cashier Shift" on the "Home" screen (or "Manage" → "Cashier Shift").', 'Start of your shift: type the "Cash in the drawer now" and click "Open shift".', 'End of your shift: click "Cashier Shift", check the payments, type the "Cash counted in the drawer" and click "Close shift".', 'Click "Print" for the shift report.'],
    tip: 'Every payment you take while your shift is open shows on your shift report.',
    go: 'shift', screens: ['win:Cashier Shift', 'win:Open my cashier shift', 'win:Cashier'], errs: ['cashier shift', 'shift is already open'], see: ['Cash in the drawer now', 'Open shift', 'Close shift'] },
  { id: 'nightaudit', title: 'Run the night audit', words: ['night audit', 'audit', 'close the day', 'end of day', 'roll the date', 'business date'],
    steps: ['Make sure every arrival is checked in or marked no show, and every departure is checked out.', 'Click "Night Audit" ("Run" → "Night Audit", or the tile on the "Home" screen).', 'Read the list and click "OK".', 'When it finishes it shows what was posted. The business date moves to the next day.', 'The night audit report is in "Run" → "Night Audit History".'],
    who: 'audit', screens: ['win:Night Audit', 'view:audit'] },
  { id: 'reports', title: 'Run or print a report', words: ['report', 'reports', 'print a report', 'run a report', 'night audit report', 'manager flash', 'occupancy', 'revenue', 'payments by cashier', 'ledger', 'export', 'csv'],
    steps: ['Click "Reports" on the "Home" screen (or "Run" → "Reports").', 'Click the report you want (for example "Night Audit Report", "Manager Flash", "Payments by Cashier").', 'Pick the date or dates.', 'Click "SUBMIT".', 'Click "PRINT" to print it, or "Report / .CSV" to download it for Excel.'],
    tip: 'You can also ask me, for example ‘run the manager flash for yesterday’.',
    go: 'reports', screens: ['view:reports'] },
  { id: 'findguest', title: 'Find a guest or a reservation', words: ['find', 'search', 'look up', 'lookup', 'where is', 'find guest', 'find reservation'],
    steps: ['Type the room number in the "Room #" box at the top, or', 'Click "Find" → "Reservation" (or "Find Guest" on the "Home" screen), type the name, phone or confirmation number and click "SEARCH".', 'Click the guest to open the reservation.'],
    tip: 'You can also ask me, for example ‘who was in room 155 in December’.',
    go: 'find', screens: ['view:find'] },
  { id: 'housekeeping', title: 'Mark rooms clean, dirty or ready', words: ['housekeeping', 'clean', 'dirty', 'ready', 'room status', 'inspect', 'maid'],
    steps: ['Click "Housekeeping Center" on the "Home" screen (or "Manage" → "Housekeeping Center"). A housekeeping login sees only that screen.', 'Click a room to mark it "Dirty", "Cleaning", "Clean" or "Inspected".', 'Click "Print check-off list" for the housekeepers.'],
    go: 'hk', hk: true, screens: ['view:hk'], see: ['Print check-off list', 'Inspected', 'Housekeeping'] },
  { id: 'ooo', title: 'Take a room out of order', words: ['out of order', 'ooo', 'block a room', 'room blocking', 'broken room', 'maintenance', 'work order', 'repair'],
    steps: ['Click "Room Blocking" on the "Home" screen (or "Manage" → "Room Blocking").', 'Pick "From room" and "To room", the dates "From" and "Through", and type the "Reason".', 'Click "Take out of order".', 'When it is fixed, click "Put back in order" on that block.'],
    tip: 'For a repair job use "Manage" → "Work Orders". The same is in "Hotel Configuration" → "Out of Order Rooms".',
    go: 'blockNew', screens: ['win:Room Blocking', 'setup/ooo'], errs: ['out of order'], see: ['Room Blocking', 'Take out of order', 'Out of Order Rooms'] },
  { id: 'dnr', title: 'Add someone to the Do Not Rent list', words: ['do not rent', 'dnr', 'ban', 'banned', 'blacklist', 'not allowed'],
    steps: ['Click "Manage" → "Do Not Rent List".', 'Click "+ Add".', 'Type the name (and the ID number if you have it), pick the reason type and type what happened.', 'Click "Add to the list". The desk gets a warning if that person tries to check in.'],
    go: 'dnr', screens: ['view:dnr'], see: ['Do Not Rent'] },
  { id: 'idprint', title: 'See or print the guest\'s ID', words: ['print id', 'print the id', 'id on file', 'see the id', 'id photo', 'copy of id'],
    steps: ['Open the reservation.', 'Click "More" on the left, then "ID on file".', 'Click "Print". A blue box marks the card: drag a new box if needed, then click "Print".'],
    tip: 'Looking at or printing an ID is written down on the reservation.' },
  { id: 'emailfolio', title: 'Print or e-mail a folio or receipt', words: ['receipt', 'folio', 'email folio', 'e-mail folio', 'print folio', 'invoice', 'bill'],
    steps: ['Open the guest and click "Guest Folio".', 'Click "Print" to print it, or "Email Folio" to send it to the guest.'] },
  { id: 'company', title: 'Direct bill a company and take its payment', words: ['company', 'direct bill', 'city ledger', 'statement', 'bill the company', 'invoice the company'],
    steps: ['Create the company once: "Create" → "Company Profile".', 'On the guest\'s reservation pick that company, and on payment use "Direct Bill".', 'To see what the company owes: "Find" → "Company Profile", open it.', 'Click "Receive payment" when the company pays, or "Print statement" to send them a bill.'] },
  { id: 'logins', title: 'Add a login for your staff, or reset a password', words: ['login', 'logins', 'new employee', 'add employee', 'add user', 'password', 'reset password', 'forgot password', 'employee password', 'access', 'another hotel', 'employee login', 'cant login', 'employee cant login', 'sign in', 'cant sign in', 'add staff', 'add front desk', 'add manager', 'add housekeeper login', 'role', 'roles', 'permission'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Logins".', 'Under "Add or change a login" fill in the "E-mail address", "Name" and "Job title".', 'Pick the "Role": "Owner", "Manager (GM)", "Front desk", "Night auditor", "Housekeeping supervisor" or "Housekeeping only".', 'Click "Save login".', 'Cannot sign in or forgot the password: on their line click "Set password" or "Send a new password link". A login that was turned off needs "Turn on".', 'To give the same person another hotel, click "Other hotels" on that login.'],
    tip: 'Anyone can change their own password: click your name at the top → "My password".',
    go: 'setup/users', who: 'boss', screens: ['setup/users'], errs: ['login with that', 'password must', '8 characters'], see: ['Add or change a login', 'Save login', 'Send a new password link'] },
  { id: 'rates', title: 'Change room rates', words: ['rate', 'rates', 'price', 'change the price', 'weekly rate', 'room rate'],
    steps: ['Click "Manage" → "Manage Rates".', 'To change the normal price, type the "Price per night" or "Weekly price / night" of the room type in "Room Types and Rates".', 'For certain dates only, open "Rates by Date", click "+ Add Rate" and fill in "From", "Through", "Room type" and "Rate".', 'Click "Save".'],
    tip: 'For one guest only, change the rate on their reservation: open it and click the nightly rate.',
    go: 'setup/rates', who: 'boss', screens: ['setup/rates'], see: ['Rates by Date'] },
  { id: 'tape', title: 'See which rooms are free (tape chart)', words: ['tape chart', 'available', 'availability', 'free rooms', 'vacant', 'open rooms', 'what rooms'],
    steps: ['Click "Tape Chart" on the "Home" screen.', 'Each row is a room and each column a day. Empty boxes are free.', 'Click an empty box to make a reservation in that room.', 'Use "TODAY" and the arrows to move between days.'],
    go: 'tape', screens: ['view:tape'], see: ['Tape Chart'] },
  { id: 'catchup', title: 'Add guests from the old system\'s report (catch up)', words: ['catch up', 'old system', 'old report', 'missing guests', 'not in the system', 'not in hotel desk', 'enter all the guests', 'import guests'],
    steps: ['Click "Create" → "Catch up from a report (AI)".', 'Take a photo of the old in-house list or paper log, or copy the report\'s text and paste it.', 'Click "Read and make the list".', 'Check every line against the report and fix anything wrong. Tick the guests to add.', 'Click "Add the ticked guests". Each one is made, checked in, and what they paid is posted.'],
    tip: 'Guests who arrived before today are added from today; the old arrival date goes in the notes.',
    who: 'boss' },
  { id: 'askdo', title: 'Tell Ask Hotel Desk what to do', words: ['ask hotel desk', 'chat', 'tell it', 'talk', 'microphone', 'voice', 'speak', 'say it'],
    steps: ['Click "Ask Hotel Desk".', 'Type or say what to do, for example ‘check out 202’, ‘refund $40 to the Visa on 108’, ‘move 112 to 115’, ‘214 clean’.', 'Read the card it shows, then press the green button. Nothing changes until you press it.'],
    tip: 'It can also write a reply to a guest review (‘reply to this review: ...’) or translate (‘translate to Spanish: ...’). In a private hotel the AI part needs the owner\'s OK.' },
  { id: 'wifi', title: 'Give a guest the Wi-Fi', words: ['wifi', 'wi-fi', 'internet', 'wifi code', 'wifi password', 'voucher', 'cannot connect', 'connect to the internet'],
    steps: ['Open the guest\'s reservation. The Wi-Fi code is at the top of "Guest Info" (it is made at check-in and printed on the registration card and folio).', 'No code yet? Click "Make Wi-Fi code". Lost or not working? Click "New code".', 'The guest connects to the guest Wi-Fi and types the code. Or, on the sign-in page, types the room number and last name.'],
    tip: 'The code stops working at check-out. When a stay is extended, Hotel Desk makes a new code: give the guest the new one, or have them sign in with room number and last name. To connect UniFi the first time, ask me ‘set up wifi’.' },
  { id: 'lostfound', title: 'Log a lost and found item', words: ['lost and found', 'lost', 'found', 'left behind', 'forgot item'],
    steps: ['Click "Manage" → "Lost and Found".', 'Click "+ Add item", type what it is, where it was found and the room.', 'Click "Save".'],
    go: 'lf', screens: ['view:lf'], see: ['Lost and Found'] },
  { id: 'setupstart', title: 'Set up a new hotel: what to do first', words: ['setup hotel', 'new hotel', 'first time', 'get started', 'start', 'where do i start', 'what first', 'setup my hotel', 'finish setting up', 'begin', 'configure hotel', 'hotel configuration', 'setup'],
    steps: ['On "Home", find the card "Set up your hotel" and click "Start" (later it says "Continue").', 'Do the 7 steps in order: hotel name, address and phone; time zone and check-in / check-out times; room types and rooms; prices; taxes; ways to pay; final check.', 'Each step has a big button that does it the easy way, and a link to type it yourself in "Hotel Configuration".', 'At 100% your hotel is ready for its first guest.', 'Do not try a reservation or a walk-in before the last step. In a private hotel the first reservation or check-in makes the hotel live for good and ends set-up help. The last step offers "Make a practice reservation" with that warning.', 'If you press "Walk-In" or "Create Reservation" anyway, a private hotel that is not live asks first: "This makes your hotel live". Click "Not yet" to stay in set-up, or "Yes, go live and continue".'],
    tip: 'No card on "Home"? Click "Help" and then the set-up guide button, or open "Manage" → "Hotel Configuration" and click "Set-up guide (0 to 100%)".',
    go: 'setup/', who: 'setup', screens: ['setup/'], see: ['Hotel Configuration', 'Set up your hotel'] },
  { id: 'setupguide', title: 'The set-up guide: from 0 to 100%, and changing the time zone', words: ['setup guide', 'set-up guide', 'set up guide', 'guide', 'percent', '100 percent', 'set up your hotel', 'hide guide', 'bring back guide', 'guide is gone', 'time zone', 'timezone', 'change time zone', 'wrong time zone', 'clock is wrong', 'go live', 'practice reservation', 'more you can set up'],
    steps: ['The card "Set up your hotel" on "Home" shows how far you are. Click "Start" or "Continue" to open the guide.', 'There are 7 steps. The next one is open; click another one to open it. A green tick means done.', 'Only these 7 steps count toward the percent. 100% means ready for your first guest.', '"More you can set up" under the steps lists extras: staff logins, your hotel\'s own e-mail address, house rules, the night audit e-mail and more. They do not count toward the percent.', 'Wrong time zone? Open step 2 and click "Change the time zone". Only the owner or a manager can, and only while no guest is checked in and no arrival is due today, because the night audit goes by the hotel\'s clock.', 'Did your hotel come with rooms, prices and taxes already filled in? Open steps 3, 4 and 5, check what is listed, and click "Yes, these rooms are right", "Yes, these prices are right" and "Yes, these taxes are right". Each step counts only after that.', 'The last step lists what is still missing. In a private hotel it has "My hotel is ready, go live", which ends set-up help.'],
    tip: 'Pressed "Hide this"? Click "Help" and then the set-up guide button to see it again. Inside the guide, "Show the guide on Home" puts the card back.',
    who: 'setup', see: ['Set up your hotel', 'More you can set up', 'Step 1 of 7'] },
  { id: 'property', title: 'Put in the hotel\'s address and phone number', words: ['address', 'phone', 'hotel address', 'hotel phone', 'hotel name', 'change name', 'city', 'state', 'zip', 'check in time', 'check out time', 'checkout time', 'tax id', 'fax', 'property', 'general manager'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Property".', 'Fill in "Hotel name", "Address", "City", "State", "ZIP" and "Phone".', 'Set the "Check-in time" and "Check-out time" if yours are different.', 'Click "Save".'],
    tip: 'The address and phone show on receipts and confirmations.',
    go: 'setup/property', who: 'setup', screens: ['setup/property'], see: ['Reservation phone', 'Check-in time', 'General Manager', 'Tax ID'] },
  { id: 'roomtypes', title: 'Room types and prices', words: ['room type', 'room types', 'price', 'price room', 'put price', 'prices', 'price per night', 'nightly price', 'add room type', 'new room type', 'king', 'queen', 'suite', 'weekly price', 'remove room type', 'room rates', 'how much room'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Room Types and Rates".', 'Each line is one kind of room. Type its "Code" (short, like NK), "Name" (like King) and "Price per night". "Weekly price / night" is only if you give a weekly price.', 'For another kind of room click "+ Add Room Type" (or "Copy" on a line).', 'To drop one, click "Remove". If rooms still use it, change those rooms to another type in "Rooms" first.', 'Click "Save".'],
    tip: 'Make the room types before you add the rooms.',
    go: 'setup/types', who: 'setup', screens: ['setup/types'], errs: ['keep at least one room type', 'change those rooms to another type', 'room type'], see: ['Room Types and Rates', 'Add Room Type', 'Price per night'] },
  { id: 'typecode', title: 'Change a room type\'s code', words: ['change code', 'room type code', 'change room type code', 'rename room type', 'wrong code', 'change code of room type'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Room Types and Rates".', 'Type the new code over the old one in the "Code" box of that line.', 'Click "Save".'],
    go: 'setup/types', who: 'setup' },
  { id: 'rooms-add', title: 'Add one room', words: ['add room', 'add one room', 'new room', 'create room', 'add another room', 'enter room', 'put room', 'add single room', 'room not there', 'missing room'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Rooms".', 'Click "Add Room".', 'Type the "Room number" (digits, or letters like A1 or 12B) and pick the "Room type". "Floor" and "Cleaning Schedule" can be left as they are.', 'Click "Add". The room is saved right away.'],
    tip: 'For many rooms at once use "Add Many Rooms". If your room type is not in the list, make it first in "Room Types and Rates".',
    go: 'setup/rooms', who: 'setup', screens: ['setup/rooms', 'win:Add Room'], errs: ['is already in the list', 'is in the list twice', 'room number'], see: ['Add Room', 'Add Many Rooms', 'Import rooms from a list', 'Rent Last', 'No Smoking'] },
  { id: 'rooms-many', title: 'Add many rooms at once', words: ['add many rooms', 'add all rooms', 'add all my rooms', 'add lots of rooms', 'add several rooms', 'add multiple rooms', 'rooms at once', 'setup rooms', 'enter all rooms', 'add floor', 'room numbers from to', 'bulk rooms'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Rooms".', 'Click "Add Many Rooms".', 'Type "From number" and "To number", for example 101 and 120, and pick the "Room type".', 'Click "Add Rooms". They are saved right away. Do it once for each floor or room type.'],
    tip: 'A list from your old system can be brought in with "Import rooms from a list".',
    go: 'setup/rooms', who: 'setup', screens: ['setup/rooms', 'win:Add Many Rooms'], errs: ['all of those rooms already exist', 'at most 300 rooms', 'first and last room number', 'last number must not be below'], see: ['From number', 'To number'] },
  { id: 'rooms-number', title: 'Change a room\'s number', words: ['change room number', 'edit room number', 'room number wrong', 'wrong room number', 'rename room', 'renumber room', 'fix room number', 'change number of room', 'room numbers are wrong'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Rooms".', 'In the table, click in the "Room #" box of that room and type the new number over the old one. Letters such as A1 or 12B are fine.', 'Click "Save".'],
    tip: 'To move a GUEST to another room, open the guest and use "Change Stay" instead.',
    go: 'setup/rooms', who: 'setup', screens: ['setup/rooms'] },
  { id: 'rooms-type', title: 'Change the room type of a room, or of many rooms', words: ['change room type', 'change type of room', 'wrong room type', 'change type', 'make room king', 'change many rooms', 'change all rooms', 'room is wrong type', 'type of many rooms'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Rooms".', 'For one room: pick the new type in the "Type" box of that room, then click "Save".', 'For a range of rooms: click "Change Many Rooms", type the first and last room number and pick the new room type.'],
    go: 'setup/rooms', who: 'setup', screens: ['setup/rooms', 'win:Change Many Rooms'], see: ['Change Many Rooms'] },
  { id: 'rooms-remove', title: 'Remove a room', words: ['remove room', 'delete room', 'erase room', 'remove rooms', 'delete rooms', 'extra room', 'take room off', 'get rid of room', 'remove many rooms', 'delete all rooms'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Rooms".', 'For one room: click "Remove" on its line, then "Save".', 'For a range of rooms: click "Change Many Rooms", type the first and last room number and choose to remove them.'],
    tip: 'A room that is only broken should not be removed: take it out of order with "Room Blocking".',
    go: 'setup/rooms', who: 'setup', screens: ['setup/rooms'] },
  { id: 'taxes', title: 'Set up taxes', words: ['tax', 'taxes', 'add tax', 'setup tax', 'put tax', 'set tax', 'sales tax', 'occupancy tax', 'room tax', 'tax percent', 'tax rate', 'change tax', 'city tax', 'state tax'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Taxes".', 'Each line is one tax: a short "Code", a "Name" (like State tax) and the "Percent".', 'For another tax click "+ Add Tax".', 'Click "Save".'],
    tip: 'Which charges get taxed is set in "Posting Codes". For one tax-exempt guest, ask me ‘tax exempt guest’.',
    go: 'setup/taxes', who: 'setup', screens: ['setup/taxes'], errs: ['check the percent', 'more than 50'], see: ['Add Tax', 'Percent'] },
  { id: 'codes', title: 'Posting codes (the list of charges and payment types)', words: ['posting code', 'posting codes', 'charge code', 'add charge type', 'new fee type', 'payment type', 'add payment type', 'new charge', 'which charges taxed', 'tax on charge'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Posting Codes".', 'Use "Quick search" to find a code.', 'For a new one click "+ Add Posting Code", give it a short code, a name and a type, and tick the taxes it should get.', 'Click "Save".'],
    tip: 'Keep the RM (Room Charge) code: the night audit needs it.',
    go: 'setup/codes', who: 'setup', screens: ['setup/codes'], errs: ['rm (room charge)'], see: ['Posting Codes', 'Add Posting Code', 'Quick search'] },
  { id: 'policies', title: 'Hotel policies (cancel, deposit, pets, smoking)', words: ['policy', 'policies', 'cancellation policy', 'cancel policy', 'deposit amount', 'incidentals', 'card hold', 'pet policy', 'pets allowed', 'smoking fee', 'house rules', 'registration card words'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Policies".', 'Fill in what applies: "Guests can cancel free up to (hours before arrival)", "Cancellation policy wording", "Deposit taken when booking ($)", "Card hold for incidentals ($ per stay)", "Pets allowed", "Pet fee per night ($)", "Smoking fee ($)" and "Other house rules".', 'Click "Save".'],
    go: 'setup/policies', who: 'setup', screens: ['setup/policies'], see: ['Cancellation policy wording', 'Other house rules', 'Words on the registration card'] },
  { id: 'packages', title: 'Packages (extras added to a rate)', words: ['package', 'packages', 'breakfast package', 'add package'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Packages".', 'Click "+ Add Package" and fill in the line.', 'Click "Save".'],
    go: 'setup/packages', who: 'setup', screens: ['setup/packages'], see: ['Add Package'] },
  { id: 'rewards', title: 'Rewards (repeat guest points)', words: ['rewards', 'points', 'loyalty', 'rewards program', 'member points', 'repeat guest'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Rewards" to choose how guests earn points, then "Save".', 'Members are under "Manage" → "Rewards Members".'],
    go: 'setup/rewards', who: 'setup', screens: ['setup/rewards'] },
  { id: 'cardterminal', title: 'Connect a card terminal', words: ['card terminal', 'terminal', 'card machine', 'credit card machine', 'card reader', 'pair card', 'close batch', 'card helper', 'connect terminal'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Card Terminal".', 'Under "Terminals" click "Add a terminal", fill it in and click "Save".', 'Click "Test connection".', 'On a Windows PC use "Download the Card Helper (Windows)" and "Pair a card helper".'],
    tip: 'Until a terminal is connected, run the card on your own machine and record it with "Post Payment".',
    go: 'setup/card', who: 'boss', screens: ['setup/card'], errs: ['terminal'], see: ['Card Terminal', 'Add a terminal', 'Test connection', 'Close batch'] },
  { id: 'housekeepers', title: 'Add your housekeepers', words: ['housekeeper', 'housekeepers', 'add housekeeper', 'maid names', 'cleaner', 'assign housekeeper'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Housekeepers".', 'Click "+ Add Housekeeper" and type the name.', 'Click "Save".'],
    tip: 'This is only the list of names. To let a housekeeper sign in, add a login with the "Role" "Housekeeping only" in "Logins".',
    go: 'setup/hks', who: 'setup', screens: ['setup/hks'], see: ['Add Housekeeper'] },
  { id: 'schedules', title: 'Cleaning schedules', words: ['cleaning schedule', 'schedules', 'cleaning schedules', 'full clean', 'light clean', 'how often clean', 'stayover cleaning'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Cleaning Schedules".', 'Click "Add Schedule", type a "Name" and pick "Full", "Light" or "None" for each day ("Day 1" and on; "Show more days" adds more).', 'Click "Save".', 'Give a room a schedule in "Rooms", in its "Cleaning Schedule" box.'],
    go: 'setup/schedules', who: 'setup', screens: ['setup/schedules'], see: ['Add Schedule', 'Show more days', 'Cleaning Schedules'] },
  { id: 'woreasons', title: 'Work order reasons and repair jobs', words: ['work order', 'work orders', 'repair', 'maintenance', 'fix something', 'broken', 'work order reason', 'report damage'],
    steps: ['To write down a repair: click "Manage" → "Work Orders", then "+ New Work Order", fill it in and click "Save Work Order".', 'To change the list of reasons: "Hotel Configuration" → "Work Order Reasons", "+ Add Reason", "Save".', 'Housekeepers use "Report damage" on the housekeeping screen.'],
    go: 'wo', hk: true, screens: ['view:wo', 'setup/woreasons', 'win:New Work Order'], see: ['Work Orders', 'New Work Order', 'Add Reason'] },
  { id: 'import', title: 'Bring in guests and reservations from your old system', words: ['import', 'import data', 'import guests', 'upload file', 'csv', 'excel', 'old software', 'move from old system', 'import reservations', 'import companies', 'transfer data'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Import Data".', 'Pick what you bring: "Guests and profiles", "Future reservations" or "Companies".', 'Answer "Where did the file come from?", then "Choose the CSV file".', 'Check "Match the columns", click "Check the file", then the green button that says how many rows to import.', 'A wrong import can be taken back with "Undo this import".'],
    tip: 'Room numbers have their own button: "Rooms" → "Import rooms from a list".',
    go: 'setup/import', who: 'boss', screens: ['setup/import'], see: ['Import Data', 'Choose the CSV file', 'Match the columns', 'Guests and profiles'] },
  // Set-up AI helpers (Dec 30 2026): hotel/app/setupai.js
  { id: 'ratephoto', title: 'Fill in your prices from a photo of your price list', words: ['photo of price list', 'photo of my prices', 'picture of price list', 'rate sheet', 'photo of rate sheet', 'price list photo', 'scan my prices', 'read my price list'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Room Types and Rates".', 'Click "💬 Set it up by chat", then "✨ More ways".', 'Click "📷 Photo of my price list", then "📷 Take or choose a photo".', 'Click "Yes, send it". The photo is read by the AI computer and is not kept.', 'Check every price on the card against your price list, then click "Yes, do it".'],
    tip: 'What could not be read is listed, and you type those prices yourself. "↩ Undo" puts everything back.',
    go: 'setup/types', who: 'setup', see: ['Set it up by chat', 'More ways'] },
  { id: 'taxphoto', title: 'Fill in your taxes from a photo of your tax notice', words: ['tax notice', 'photo of tax notice', 'tax letter', 'photo of taxes', 'picture of tax notice', 'old receipt', 'photo of receipt', 'read my tax notice'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Taxes".', 'Click "💬 Set it up by chat", then "✨ More ways".', 'Click "📷 Photo of my tax notice", then "📷 Take or choose a photo".', 'Click "Yes, send it". The photo is read by the AI computer and is not kept.', 'Check every percent on the card against your tax notice, then click "Yes, do it".'],
    tip: 'Only percents are filled in. A fee in dollars per night is shown to you and not set. You are responsible for the right tax.',
    go: 'setup/taxes', who: 'setup', see: ['Set it up by chat', 'More ways'] },
  { id: 'sitecopy', title: 'Copy your hotel\'s name, address and phone from your website', words: ['copy from my website', 'copy from website', 'read my website', 'fill in from my website', 'get address from website', 'import from website', 'my web address'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Room Types and Rates".', 'Click "💬 Set it up by chat", then "✨ More ways".', 'Click "🌐 Copy from my website" and type your web address, like www.yourhotel.com.', 'Click "Read my website".', 'Check the card, then click "Yes, do it".'],
    tip: 'It copies the hotel name, address, phone and the names of your room types. It never copies prices: they are often old.',
    go: 'setup/types', who: 'setup', see: ['Set it up by chat', 'More ways'] },
  { id: 'backup', title: 'Back up your hotel\'s data', words: ['backup', 'back up', 'download data', 'copy of data', 'restore', 'save a copy', 'export all'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Backup and Restore".', 'Click "Download all hotel data" to keep a copy on your computer.', '"Nightly copies" lists the copies made every night; each has "Download".'],
    go: 'setup/backup', who: 'owner', screens: ['setup/backup'], see: ['Backup and Restore', 'Download all hotel data', 'Nightly copies'] },
  { id: 'wifisetup', title: 'Connect UniFi Wi-Fi', words: ['setup wifi', 'unifi', 'setup unifi', 'connect wifi', 'wifi setup', 'api key', 'wifi codes at check in', 'guest wifi setup'],
    steps: ['Click "Manage" → "Hotel Configuration", then "UniFi Wi-Fi".', 'Paste the "API key" and click "Save key and test".', 'Pick your site, then turn on "Turn on UniFi Wi-Fi for this hotel".', 'Set "Devices per room" and click "Save".'],
    go: 'setup/wifi', who: 'boss', screens: ['setup/wifi'], see: ['UniFi Wi-Fi', 'Save key and test', 'Devices per room'] },
  { id: 'notifications', title: 'Phone notifications', words: ['notification', 'notifications', 'phone messages', 'alerts on phone', 'notify'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Notifications (phone messages)" and choose what you want to be told about.'],
    go: 'setup/notifs', who: 'boss', screens: ['setup/notifs'], see: ['Notifications (phone messages)'] },
  // Dec 25 2026: "as manager i get email every night about my hotel how do i stop that" was answered with Post a charge ("every night")
  { id: 'morningmail', title: 'Stop (or start) the morning e-mail about your hotel', words: ['morning email', 'daily email', 'nightly email', 'email every night', 'email every morning', 'email every day', 'email each morning', 'stop email', 'stop the email', 'turn off email', 'stop getting email', 'stop sending email', 'unsubscribe', 'summary email', 'email summary', 'morning summary', '7 am summary', 'email about my hotel', 'too many email'],
    steps: ['Click your name at the top right, then "Notifications".', 'Turn off "Also e-mail me the 7 AM summary" (turn it on to get the e-mail again).', 'Click "Save".'],
    tip: 'This is only for your own login and only for the hotel you have open. If you get the e-mail for more than one hotel, switch to each hotel and turn it off there too.',
    go: 'setup/notifs', who: 'boss', see: ['Also e-mail me the 7 AM summary'] },
  { id: 'webbook', title: 'Your hotel website bookings', words: ['online booking', 'booking page', 'book online', 'website booking', 'my website', 'hotel website', 'booking link', 'book now button', 'guests book online'],
    steps: ['Click "Online" → "Hotel website".', 'Turn on "Take bookings on your website", and under "When a guest books" pick "Confirm at once" or "Ask first".', 'Under "Put it on your website", "Your booking link" is the link to share. Click "Copy".', 'Change the words and pictures under "What guests see", then click "Save online booking settings".', 'Guests who must be approved are under "Booking requests".'],
    go: 'channels:web', who: 'setup', see: ['Take bookings on your website', 'Your booking link', 'Save online booking settings'] },
  { id: 'otas', title: 'Booking.com and Expedia', words: ['booking com', 'bookingcom', 'expedia', 'agoda', 'airbnb', 'ota', 'channel', 'channels', 'connect booking', 'online travel sites', 'channex'],
    steps: ['Click "Online" → "Connections" (or "Manage" → "Channels").', 'The "Booking sites (Channex)" tab shows the connection to Booking.com and Expedia. The software provider switches it on: you cannot connect it by yourself.', 'In a private hotel the owner must first turn on "Allow Booking.com and Expedia" in "Who can see my hotel".', 'Until then, type a Booking.com or Expedia booking as a normal reservation.'],
    go: 'channels:chx', who: 'setup', see: ['Booking sites (Channex)', 'Channel bookings', 'Calendar links', 'Prices'] },
  { id: 'ota-online', title: 'Choose where a room is sold', words: ['online only', 'ota only', 'sell room online', 'sell a room online only', 'which rooms go online', 'rooms on the ota', 'only for booking sites', 'website only', 'sell room on website'],
    steps: ['Click "Online" → "Rooms to sell".', 'On the room\'s line press "OTA", "Hotel website" or "Walk-in" to turn it on or off. A green check means it is on. It is saved at once.', 'For many rooms, tick them and click "Change ticked rooms…".', 'Every room stays on in at least one of the three.'],
    tip: 'Each of the three sells only its own rooms: if the rooms for the OTAs are taken, the OTAs show sold out, even when another room is empty.', go: 'channels:rooms', who: 'setup', see: ['Rooms to sell', 'Sell it on', 'Selling tonight'] },
  { id: 'ota-walkin', title: 'Keep a room for walk-ins only', words: ['walk in only', 'walkin only', 'keep room for walk ins', 'do not sell online', 'block room from ota', 'not on expedia'],
    steps: ['Click "Online" → "Rooms to sell".', 'On the room\'s line turn off "OTA" and "Hotel website", and leave "Walk-in" on. It is saved at once.', 'Press them again to sell the room there again.'],
    go: 'channels:rooms', who: 'setup', see: ['Hotel website', 'Walk-in'] },
  { id: 'ota-price', title: 'Change the OTA price', words: ['ota price', 'ota prices', 'online price', 'price on booking com', 'price on expedia', 'charge more online', 'mark up online'],
    steps: ['Click "Online" → "OTA" → "Prices".', 'Beside "OTA price" type what to add, pick percent or dollars, and click "Save".', 'For one night, click its box. For many nights, click "Change prices for dates…".', 'Your hotel website has its own price, in the "Hotel website" tab.'],
    tip: 'This never changes your walk-in price.', go: 'channels:ari', who: 'setup', see: ['OTA price', 'Change prices for dates…'] },
  { id: 'ota-stop', title: 'Stop OTA or website sales for tonight', words: ['stop ota sales', 'stop selling online', 'stop online sales', 'close booking sites', 'stop expedia tonight', 'stop booking com tonight', 'stop website bookings'],
    steps: ['Click "Online" → "Rooms to sell".', 'Click "Stop today…", then pick "OTA", "Hotel website" or "Both", and confirm.', 'Walk-ins and the front desk go on as always. It ends by itself after the night audit.', 'To sell again sooner, click "Start selling again".'],
    go: 'channels:rooms', who: 'setup', see: ['Stop today…', 'Start selling again'] },
  { id: 'whosees', title: 'Who can see my hotel (privacy and the AI switch)', words: ['who can see my hotel', 'who sees my data', 'private', 'privacy', 'turn on ai', 'allow ai', 'use ai features', 'ai is off', 'can seller see', 'setup help', 'go live'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Who can see my hotel".', 'Your hotel is private: the software seller cannot open it or see your guests.', 'Under "Setup help" you choose if support may set up your rooms, prices, taxes and address. Press "My hotel is ready, go live" when you are done.', 'To use the AI, turn on "Use the AI features".', 'Booking.com and Expedia need "Allow Booking.com and Expedia".'],
    tip: 'Only the owner of the hotel sees this.',
    go: 'whosees', who: 'owner', priv: true, errs: ['this hotel is private', 'the ai is off'], see: ['Who can see my hotel', 'Use the AI features'] },
  { id: 'support', title: 'Let support into your hotel', words: ['support', 'let support in', 'need help from you', 'contact support', 'call support', 'give access to support', 'seller help'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Who can see my hotel".', 'Click "Let support in for 1 hour" or "For 24 hours".', 'Tell the person who helps you that you did it.', '"Stop now" closes it again at once.'],
    tip: 'Support can help at the desk, but cannot change logins, download your data or use the AI.',
    go: 'whosees', who: 'owner', priv: true, see: ['Let support in', 'Stop now'] },
  { id: 'firstres', title: 'Make your first reservation', words: ['first reservation', 'first booking', 'test reservation', 'try it', 'first guest'],
    steps: ['First check that your room types, prices and rooms are in (ask me ‘how do I add rooms’).', 'Click "Create Reservation" on the "Home" screen.', 'Pick the date and nights and click "SEARCH AVAILABILITY", then "SELECT" next to a room type.', 'Type a name and phone, click "CONTINUE", then "BOOK RESERVATION".', 'To take it away again, open it and click "Cancel Reservation".'],
    go: 'newres' },
  { id: 'features', title: 'Turn off parts of Hotel Desk you do not use', words: ['features', 'turn off features', 'hide screens', 'turn off groups', 'turn off packages', 'too many buttons'],
    steps: ['Click "Manage" → "Hotel Configuration", then "Features".', 'Untick what your hotel does not use.', 'Click "Save". Nothing is deleted.'],
    go: 'setup/modules', who: 'setup', screens: ['setup/modules'] },
  { id: 'rules', title: 'Front desk and night audit rules', words: ['check in rules', 'minimum age', 'require id', 'automatic night audit', 'late fee', 'early check in fee', 'deposit rules', 'cancellation tiers', 'cashier pin', 'guest email', 'pre check in', 'change history', 'stay rules', 'minimum stay', 'tax exemption'],
    steps: ['Click "Manage" → "Hotel Configuration". The rule pages are listed there, for example "Check-In Rules", "Night Audit Rules", "Fees and Deposits", "Cancellation Tiers", "Cashier Security" and "Stay Rules".', 'Open the page, change the box, and click "Save".', '"Change History" shows who changed what.'],
    go: 'setup/', who: 'setup' },
];
/* ---------- who may see which topic ---------- */
const mayOf = me => ({ boss: !!(me && (me.master || ['owner', 'manager'].includes(me.role))), audit: !!(me && (me.master || ['owner', 'manager', 'night'].includes(me.role))),
  owner: !!(me && (me.master || me.role === 'owner')), setup: !!(me && (me.can ? me.can.setup : (me.master || ['owner', 'manager'].includes(me.role)))) });
export const isHk = me => !!me && (me.role === 'hk' || me.role === 'hks');
export function allowed(t, me, o) {
  if (t.priv && !(o && o.priv)) return false;
  if (isHk(me) && !t.hk) return false;
  return !t.who || !!mayOf(me)[t.who];
}
export const topicsFor = (me, o) => TOPICS.filter(t => allowed(t, me, o));
// "Take me there": only to a screen this login can open ('' = no button)
export function goFor(t, me, o) {
  const g = t.go || '', m = mayOf(me);
  if (isHk(me)) return g === 'hk' || g === 'wo' ? g : '';
  if (g.startsWith('setup/')) return m.setup ? g : '';
  if (g === 'whosees') return o && o.priv && o.owner ? g : '';
  if (g.startsWith('channels:')) return m.setup ? g : '';
  return g;
}

/* ---------- our own matching of typed words: spelling mistakes are forgiven, nothing leaves the hotel ---------- */
const JOIN = [[/\bwi fi\b/g, 'wifi'], [/\b(log|sign) ?(in|on)\b/g, 'login'], [/\bchec?k(in|out)\b/g, 'check $1'], [/\bwalkin\b/g, 'walk in'], [/\bset (it )?up\b/g, 'setup'], [/\be mail\b/g, 'email'], [/\bbooking com\b/g, 'bookingcom'], [/\bback up\b/g, 'backup']];
const SAME = { ad: 'add', worker: 'employee', staff: 'employee', clerk: 'employee', receptionist: 'employee', delete: 'remove', erase: 'remove', edit: 'change', modify: 'change', cannot: 'cant', cannt: 'cant', couldnt: 'cant', wont: 'cant', unable: 'cant', pwd: 'password', passcode: 'password', pasword: 'password', maid: 'housekeeper', fone: 'phone', adress: 'address' };
const SKIP = new Set('a an the i we you he she they my our your me us to do does how can could would should is are am be it its this that of for on at with and or please where what when some any get want need there from now here more'.split(' '));
const plain = s => { let t = String(s || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); for (const [r, w] of JOIN) t = t.replace(r, w); return t; };
const stem = w => w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? (/(x|ch|sh)es$/.test(w) ? w.slice(0, -2) : w.slice(0, -1)) : w;
const tokens = s => plain(s).split(' ').map(w => w.replace(/\d+/g, '')).filter(w => w && !SKIP.has(w)).map(w => SAME[w] || SAME[stem(w)] || stem(w));
// edits between two words (a swapped pair counts as one)
function edits(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
let PHRASES = null, VOCAB = null;
function index() {
  if (PHRASES) return;
  PHRASES = new Map(TOPICS.map(t => [t.id, [...new Map(t.words.map(w => tokens(w)).filter(w => w.length && !(w.length === 1 && w[0] === 'room')).map(w => [w.join(' '), w])).values()]]));
  VOCAB = new Set([...PHRASES.values()].flat(2));
}
// is the typed word `q` the guide's word `w`? A word the guide knows must be exact; any other may be misspelled.
function like(q, w) {
  if (q === w) return true;
  if (VOCAB.has(q) || q.length < 3 || w.length < 3) return false;
  if (Math.min(q.length, w.length) <= 4 && q[0] !== w[0]) return false;
  return edits(q, w) <= (w.length >= 7 ? 2 : 1);
}
function scoreOf(q, t) {
  const hits = [];
  for (const ph of PHRASES.get(t.id)) {
    const at = []; for (const w of ph) { let i = q.findIndex((x, n) => x === w && !at.includes(n)); if (i < 0) i = q.findIndex((x, n) => !at.includes(n) && like(x, w)); if (i < 0) break; at.push(i); }
    if (at.length !== ph.length) continue;
    const together = ph.length > 1 && at.every((n, i) => !i || n === at[i - 1] + 1);
    hits.push({ at, s: ph.length * 2 + (together ? 2 : 0) + (ph.length === 1 && ph[0].length >= 7 ? 1 : 0) });
  }
  hits.sort((a, b) => b.s - a.s);
  const used = new Set(); let s = 0;
  for (const h of hits) { const fresh = h.at.filter(n => !used.has(n)).length; if (!fresh) continue; s += used.size ? fresh * 2 : h.s; h.at.forEach(n => used.add(n)); }
  return s;
}
// Topics that fit the words, best first. `hint` = the topic of the page the person is on (breaks ties).
export function rank(q, list, hint) {
  index(); const tk = tokens(q);
  return list.map((topic, i) => { const s = scoreOf(tk, topic); return { topic, score: s && topic.id === hint ? s + 1 : s, i }; }).filter(x => x.score > 0).sort((a, b) => b.score - a.score || a.i - b.i);
}
// Best topic for the words of the question (null when nothing fits).
export function match(q, me, o) { const r = rank(q, topicsFor(me, o), o && o.hint)[0]; return r ? { topic: r.topic, score: r.score } : null; }

// The three closest topics when nothing fits well enough: what shares a word, then the page's topic, then the usual first-week ones.
export function nearest(q, me, o, skip) {
  const list = topicsFor(me, o), ids = [...rank(q, list, o && o.hint).map(x => x.topic.id)];
  index(); const tk = tokens(q);
  ids.push(...list.map(t => ({ t, n: tk.filter(w => [...PHRASES.get(t.id).flat(), ...tokens(t.title)].some(x => like(w, x))).length })).filter(x => x.n).sort((a, b) => b.n - a.n).map(x => x.t.id));
  if (o && o.hint) ids.unshift(o.hint);
  ids.push(...(isHk(me) ? ['housekeeping', 'woreasons'] : mayOf(me).setup ? ['setupstart', 'rooms-add', 'logins'] : ['checkin', 'payment', 'shift']));
  return [...new Set(ids)].filter(id => id !== skip).map(id => list.find(t => t.id === id)).filter(Boolean).slice(0, 3).map(t => ({ id: t.id, title: t.title }));
}
// Does the question ask how to do something? ("how do I", "where do I", "steps", "teach me" ...)
export const isHowTo = q => /\b(how (do|can|would|should|to|does)|where (do|can|is|are)|steps?|instructions?|teach|show me how|walk me through|what do i do|help me|explain how)\b/i.test(String(q || ''));
// "Can you do it for me?", "take care of it", "you do it": the person wants it DONE, not explained (owner, Dec 24 2026).
export const wantsDone = q => { const t = words(q); return !/\b(how|show me|where)\b/.test(t) && (/ for me /.test(t) || / (can|could|will|would) (you|u|ya) (please |just |go ahead and )*(do|handle|take care|fix|set|add|put|make|change|remove|delete|check|move|extend|post|refund|cancel|mark|enter|create|take|give|book|make|rename|charge|clean)\b/.test(t) || / (you|u) do (it|this|that) | take care of (it|this|that) | (just|please|go ahead and) do (it|this|that) /.test(t)); };
export const justIt = q => { index(); return !tokens(q).some(w => VOCAB.has(w) && !/^(do|it|this|that|can|could|you|me|for|please|take|care|handle|just|yes|go|ahead|will|would|help)$/.test(w)); };
// What this chat can do itself, per topic. setup = the set-up chat at that question; need = the order it prepares (hotel-act.js; nothing happens
// before Confirm); open = a window it opens. A topic that is not here (privacy, support, night audit, cards ...) stays with the person.
const R1 = 'Sure. Which rooms, and what kind is each one?';
export const DO = {
  setupstart: { setup: 'rooms', ask: 'Sure. Let us start with your rooms. Which numbers do you have, and what kind is each one?' }, 'rooms-add': { setup: 'rooms', ask: R1 }, 'rooms-many': { setup: 'rooms', ask: R1 },
  'rooms-number': { setup: 'rooms', ask: 'Sure. Which room, and what should its number be? Like “104 should be 105”.' }, 'rooms-type': { setup: 'rooms', ask: 'Sure. Which rooms, and what kind should they be? Like “101 to 110 king”.' }, 'rooms-remove': { setup: 'rooms', ask: 'Sure. Which rooms should I take away? Like “remove 113”.' },
  roomtypes: { setup: 'prices', ask: 'Sure. What kinds of rooms do you have, and what does each cost a night? Like “king is 59.99, double 69”.' }, property: { setup: 'address', ask: 'Sure. What is your hotel’s address and phone number?' },
  taxes: { setup: 'taxes', ask: 'Sure. What taxes do you charge on a room? Like “6 percent state and 7 city”.' }, logins: { setup: 'logins', ask: 'Sure. What is their name, job and e-mail? Like “add my manager Sam, sam@example.com”.' },
  checkout: { need: 'check_out', ask: 'Sure. Which room is checking out?' }, checkin: { need: 'check_in', ask: 'Sure. Which room or guest name is checking in?' }, cancel: { need: 'cancel_res', ask: 'Sure. Which guest or room is it?' },
  changestay: { need: 'extend', ask: 'Sure. Which room, and what should change? Like “108 two more nights” or “move 112 to 115”.' }, payment: { need: 'take_payment', ask: 'Sure. Which room, how much, and how did they pay? Like “108 $60 cash”.' },
  refund: { need: 'refund', ask: 'Sure. Which room, how much, and how does the money go back? Like “108 $40 to the Visa”.' }, charge: { need: 'post_charge', ask: 'Sure. Which room, how much, and what is it for? Like “214 $10 pet fee”.' },
  housekeeping: { need: 'room_status', ask: 'Sure. Which rooms, and are they clean or dirty? Like “214 and 215 clean”.' }, ooo: { need: 'out_of_order', ask: 'Sure. Which room, for how many days, and what is wrong? Like “301 for 3 days, leak”.' },
  'ota-online': { need: 'ota', boss: true, ask: 'Sure. Which room, and where is it sold? Like “105 OTA only”, “107 website only” or “all kings everywhere”.' },
  'ota-walkin': { need: 'ota', boss: true, ask: 'Sure. Which room is for walk-ins only? Like “106 walk-in only”.' },
  'ota-price': { need: 'ota', boss: true, ask: 'Sure. Like “OTA price for kings $79 on saturday”, “website price for kings $69 tonight” or “OTA prices 15 percent above walk-in”.' },
  'ota-stop': { need: 'ota', boss: true, ask: 'Sure. Say “stop all OTA sales”, “stop the website bookings” or “open online again”.' },
  walkin: { open: 'walkin' }, newres: { open: 'newres' }, aicheckin: { open: 'ai' } };
// Is it an order to DO something that this chat cannot do (it only looks things up)? "check them in for the NK", "refund room 202"
const words = s => ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
export const isCommand = q => { const t = words(q); return /^ (please |can you |could you |go ahead and )?(check( \w+){0,3} (in|out)|checkin|checkout|refund|cancel|book|move|post|void|add|create|extend|take|give|make|charge|put)\b/.test(t) && !/^ (who|which|what|how many|list|show)\b/.test(t); };
// May the Ask box answer this from the guide, before anything goes to the AI? Questions about the hotel's numbers and guests, orders with a
// room number or an amount, and writing help are left for Ask Hotel Desk.
export function forGuide(q) {
  const t = words(q).trim(), n = t.split(' ').length;
  if (/^(please )?(translate|reply|respond|answer|draft|write)\b/.test(t) || /\bhow (many|much|long)\b/.test(t)) return false;
  if (isHowTo(q) || /\b(how|where|cant|cannot|can t|wont|won t|not working|doesnt|doesn t|does not|stuck|help|problem|wrong|not saving|not showing|wher|hw)\b/.test(t)) return true;
  if (/^(who|which|what|whats|list|show|run|guests?|customers?|revenue|is|are|was|were|did|when|any)\b/.test(t)) return false;
  // short, without "how": only when every word is one the guide knows (a name or a number means it is about a guest: left for the AI)
  index(); const known = n <= 5 && !/\d|\$/.test(String(q)) && tokens(q).every(w => VOCAB.has(w));
  return known && (isCommand(q) || /\b(add|change|remove|delete|setup|set|make|fix|open|close|print|send|reset|block|edit)\b/.test(t));
}

/* ---------- a picture of where someone is stuck ----------
   The AI PC only reads the words on it. OUR code compares them with the titles, buttons and red messages of the guide and answers with OUR
   steps. Whatever the picture says is only compared, never followed, and never shown back. */
const quoted = t => [...[...t.steps, t.tip || ''].join(' ').matchAll(/"([^"]{2,60})"/g)].map(m => m[1]);
let NAMES = null;
export function fromPicture(text, me, o) {
  if (!NAMES) { NAMES = new Map(); for (const t of TOPICS) for (const n of new Set(quoted(t).map(plain))) if (n.length >= 6) NAMES.set(n, (NAMES.get(n) || 0) + 1); }
  const hay = ' ' + plain(String(text || '').slice(0, 6000)) + ' ', has = s => { const p = plain(s); return !!p && hay.includes(' ' + p + ' '); };
  const q = String((o && o.q) || '');
  return topicsFor(me, o).map((topic, i) => {
    let s = 0;
    if ((topic.errs || []).some(has)) s += 10;
    for (const x of topic.see || []) if (has(x)) s += 4;
    for (const n of new Set(quoted(topic).map(plain))) if (NAMES.has(n) && hay.includes(' ' + n + ' ')) s += 2 / NAMES.get(n);
    if (s && o && o.hint === topic.id) s += 1;
    if (q) s += (rank(q, [topic])[0] || { score: 0 }).score * 2;   // what the person typed with it counts most
    return { topic, score: s, i };
  }).filter(x => x.score >= 3).sort((a, b) => b.score - a.score || a.i - b.i);
}

export function answer(tp, extra, me, o) { return { ok: true, understood: true, tool: 'how_to', asked: 'How to: ' + tp.title, summary: tp.title, help: { id: tp.id, title: tp.title, steps: tp.steps, tip: tp.tip || '', does: !!DO[tp.id], go: me ? goFor(tp, me, o) : tp.go || '', ...(extra || {}) } }; }
