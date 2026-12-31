# Hotel Desk (`hotel/`)

The hotel front-desk system (PMS) at **https://trivedipos.com/hotel**. Our own program, built to do the same daily jobs
the hotel's old system did, in the Store POS look.

- `app/` — the screens: `index.html`, `app.js`, `style.css`.
- The server is `cloud/src/hotel.js` (the `Hotel` Durable Object) and `cloud/src/hotel-core.js` (all rules and storage).
- `test/` — `api.test.mjs` (rules), `ui.test.mjs` (clicks through every screen in Chrome), `server.mjs` (local test server), `extra.test.mjs` (pre-check-in, backup and restore, import), `gphoto.test.mjs` (guest photos).

## Layout (Nov 16, 2026)

The header is a dark bar: our icon and hotel name, then Home, Find, View, Create, Manage, Run (thin dividers). A menu opens on hover,
click or focus: its title turns into a white tab and the links drop down in a white panel. On the right: the person's name (drop-down with
My password / Logout), the business date, the find box and, for the master, "All hotels". A line under the bar shows the hotel name on every screen.
**Reports** is a searchable page of collapsible categories in 3 columns. Click a report for its options page (description, Start/End Date
when it takes dates), then SUBMIT for the result with BACK and PRINT (`view.repStage` = list / options / result; menu links with `repGo` jump to the result).
Menu items sit in hidden drop-downs, so `ui.test.mjs` clicks them with its `go()` helper and reaches a report with `runRep()` (link, SUBMIT). The name, logo and artwork are our own.

## iOS look (Nov 2026)

Every screen except Home looks like iOS: `<main class="ios">` (Home gets no class) plus the pop-up windows (`#modal`). All of it is the last block of `app/style.css`,
and every rule there starts with `main.ios` or `#modal`, so the dark top bar, its menus, Home and print are untouched. Yes/no checkboxes are drawn as switches by CSS
(the code still reads the same checkboxes; tax and weekday boxes stay real checkboxes), Full/Light/None and Open/Done/All are segmented controls, Setup home is a Settings-style list
(icons are CSS `::before` per `data-tab`), and on screens up to 820px wide windows slide up as bottom sheets. Add a new Setup page: give its link an icon in the `.setcol a[data-tab=...]::before` list.

## Clean page look and the deleted reservation fields (Dec 2026)

The owner found the Reservation window and the Guest Folio "too busy", so the three page windows (Reservation Information, Guest Folio, New Reservation / Walk-In steps, all built as `<div class="mbox page">`) now look like a calm classic desk screen:
a plain white full-screen page (no dark backdrop, no cards), thin 28px title, small grey labels ending with a colon, 28px fields, small flat UPPERCASE buttons, tabs as small boxes, plain Actions links with no lines between them.

- **Where the CSS is**: one block at the very end of `app/style.css`, "Clean page look". Every rule starts with `#modal .mbox.page` so it beats the iOS layer (which stays). Small pop-ups, Home and the lists are not touched. The white full-screen backdrop is the class `pgback` on the `.mback` of these three windows (plus `:has(> .mbox.page)`): a new page window needs `<div class="mback pgback"><div class="mbox page">`.
  **Rule for new fields on these windows**: text boxes and drop-downs 28px high (34px on a phone), 13.5px text, labels 13px grey with a colon, about 26px per row, checkboxes are the browser's own small box (never a switch), buttons small and flat (blue = main, white = other). No boxes, cards or toggles.
- **View and edit state (Stay Info and Payment Info)**: the stay is plain text. **Change Stay** (action link) or a click on a value of the first two columns switches to the normal fields (`ED.stayEdit`, class `edit` on `#stayW`); the rate is a blue link that opens the rate box (`ED.rateEdit`). On Payment Info the **EDIT PAYMENT INFORMATION** button does the same (`ED.payEdit`, `#payW`). The fields (`r_arrive r_nights r_depart r_type r_room r_adults r_children r_guarantee r_companyId r_rate r_payType r_source r_cardType r_cardLast4`) are in the page in both states (hidden in view state), so `readForm()` and the change handlers work as before. A reservation that is locked (checked out, cancelled, no show) stays in view state. In a test, click Change Stay before typing in a stay field.
- **Save**: one SAVE CHANGES (or BOOK RESERVATION / CHECK IN NOW) button at the bottom left (`.savebar`). The old Close / Save / red Cancel footer and "Save Changes" in Actions are gone. "More" in Actions opens the less used links (`ED.more`).
- **Fields that were deleted** from the Reservation window and from the New Reservation / Walk-In steps: Suppress Rate, No Post, Arriving late, Connecting rooms, Crib, Rollaway, Group, Package, Children's ages (Stay Info); Market Segment, Booked By / Caller (Payment Info); Pickup Group, Package and the dead "Rooms" box (step 1), Crib / Rollaway / Suppress Rate / No room charge (step 3), the "Rooms" and (unless a group is set) "Group" rows in the side list.
  **The server was not changed**: it still accepts and obeys all of them (AI check-in, the Groups screen, imports and old reservations carry them), and `readForm()` only reads fields that are on the screen, so a removed field keeps its saved value.
  A group reservation is still made from the Groups screen with "add reservation" (it sets the group by itself). Duplicate no longer copies the group, package, crib, rollaway, Suppress Rate, Market or Booked By into the new form.
- **"Also on this stay"**: because some of those values change money or paperwork without being visible (No Post = the night audit posts no room charge; a package adds its price every night; crib / rollaway can post a nightly fee; Suppress Rate hides the rate on printouts; a group can give a group rate), an existing reservation that still has one shows a small grey block under the notes with one plain line and a link to take it off (`data-act="stayOff"`). The link changes `ED.r` and redraws; the clerk saves with the normal button. A locked reservation shows the lines without links. A new reservation never shows the block.
- **Guest Folio**: title, "Viewing lines" above and below the table, dashed lines only under the header and above the Balance row, Actions in groups (Back | Post Charge, Post Payment, Post Adjustment | Print | Check Out | Recurring Charges | Email Folio | Card Terminal). The extra "Close" link is gone: Back opens the Reservation window and Back there closes it (`folioOut()` in `ui.test.mjs`).
- **Switched-off features (hidden unless the hotel has data)**: no hotel uses Groups, Packages, the crib / rollaway fees or "keep a late-arrival booking", so the screens do not offer them. Nothing was deleted: the server and the code still work, and a hotel that already has such data sees the feature again by itself.
  One place in `app/app.js` decides (comment "Switched-off features", just above `NAV`): `usesGroups()` (the hotel has any group, cancelled or past too) and `usesPackages()` (the hotel has a package). While they are false these are hidden: the Groups tab, "Group Master" in Find and Create, the "Find Group Master" button on Home, the Groups and Packages Home tiles (also in the quick-link editor, and in a saved list), the "Group Reports" category, "Packages" in the Manage menu and on the Setup home, and the "Package" column of the In House list and of the Reservation Activity report. The Groups screen and the Packages page still open when asked for directly (`view.name = 'groups'`, `view.setup = 'packages'`), and the Reservation window still shows the group row and "Also on this stay" for a reservation that has one.
  The three settings are drawn by `ruDraw()` only when the saved value is in use: `RU_RETIRED` in `app/rules.js` (`rollawayFee` and `cribFee` above 0, `holdLate` on). A hidden setting keeps its saved value when the page is saved (the draft starts as the full saved page and `ruRead()` only changes what is on the screen).
  **To switch one back on for everybody**: make its check return true (`usesGroups`, `usesPackages`) or delete its line in `RU_RETIRED`. Test: the two "switched-off features" steps in `ui.test.mjs`.
- **Test**: `ui.test.mjs` has steps for the deleted fields, the "Also on this stay" lines, view / edit state and the white full-screen page. Pictures for review: `HOTEL_SHOTS_DIR=<dir>` writes them.

## Back button (Dec 8, 2026)

The browser's Back / Forward button, the mouse back gesture and the Android app's Back now stay inside Hotel Desk. The code is the block "the browser's Back / Forward button" near the end of `app/app.js` (`hbSync`, `hbKey`, `hbClose`, `hbBack`).
Every change of screen (`view.name`, the Setup page, a report and its stage) and every opened window (anything drawn into `#modal`: Reservation, Guest Folio, wizards, pop-ups) is one `history.pushState` entry; `render()` and a watcher on `#modal` call `hbSync()`, so new screens need nothing extra.
Back closes the window (same as the Escape key, top pop-up first; a payment being typed asks the same question as HOME), then goes to the screen before. A window closed by its own button takes its entry off again, so no empty steps are left. The 20-second refresh, sorting, filters and typing add nothing.
The address shows only the screen name (`#inhouse`, `#reports/inhouse`); a reload stays on the screen. Sign-in, sign-out, switching hotel and the master's "open hotel" replace the first entry (`hbFresh()`), and the first screen is the bottom of the stack, so Back there leaves the app. The Android app asks `window.hotelAndroidBack` first (phone.js), which now does `history.back()`; otherwise it keeps its old behaviour. `ui.test.mjs` step "Back button" covers it; steps that need Home after a reload use `reloadHome()`.

## What it does

- **Home**: occupancy, ADR, RevPAR, arrivals/departures left, rooms available tonight by type.
- **Tape Chart**: rooms down, 14 days across. Click an empty day to book that room, a bar to open the guest. The **Housekeeping** column is one white word chip per room (✓ Ready / Inspect / 🧹 Dirty, never a filled bar); click it for a menu of three big choices (same `data-act="cond"` action; Esc, outside click or Tab closes it). The Overview key on the right explains the guest bars and the chips; "Auto-assign rooms" is the old Optimize button. The Housekeeping screen keeps its own Ready/Clean/Dirty buttons (`condBtns`).
- **Arrivals, In House, Departures**, and the Find box (last name, phone or confirmation number).
- **Reservation window**: stay, guest, payment and notes; Check In, Check Out, Undo, Cancel, Reinstate, No Show, registration card,
  confirmation letter, View Changes. **Walk-In** books and checks in at once.
- **Guest Folio**: Post Charge (taxes added by the code's tax list), Post Payment, Post Adjustment, Print. Check-out needs a zero balance
  (a manager can override).
- **Housekeeping**: condition, service (Stay Over / Check Out), housekeeper, do not disturb, notes, range edit, check-off list.
- **Reports**: arrival, departure, in-house, vacant, housekeeping check-off, guest ledger, future availability, hotel statistics,
  final transaction closeout, shift reconciliation, reservation activity, hotel journal, no-show and cancellation lists (see Reports below).
- **Night Audit** (manager): posts room + tax to every in-house room, marks arrivals that never came as no shows, extends guests who
  were due out but not checked out, sets occupied rooms Dirty, saves the day's statistics and moves the business date forward.
- **Setup** (manager): property, room types and rates, rooms, taxes, posting codes, housekeepers, logins, out-of-order rooms.
  - **Setup home** ("Hotel Configuration", Nov 2026) is a page of links in four columns: Hotel Settings (Property, Policies, Room Types and Rates, Rooms, Rates by Date, Packages, Rewards),
    Money (Taxes, Posting Codes), Housekeeping (Housekeepers, Out of Order Rooms), People (Logins). Each sub-page has "‹ Back to Setup". Tab keys are unchanged
    (`data-act="setupGo" data-tab=...` still deep-links). No more comma-separated textareas: types, rooms, taxes, posting codes, rates by date, packages and housekeepers are tables
    (`SD = {page, rows}` in `app.js`; `sdRead()` copies the typed values, Add/Remove redraw without losing edits, **Save** sends the whole list with `configSave`). The server's error shows beside Save (`#setupErr`).
    An empty Code is made from the name ("Two Queens" gives TQ). A room type that still has rooms cannot be removed (client and server). Posting code types the server accepts: ROOM, MISC, CASH, CRED, AREC, GFTCRD, ADMIN.
  - **Rooms** carry `nosmoke`, `accessible`, `rentLast` (all default false). Rent Last rooms sort to the end of room pickers and of the optimizer's choices; accessible rooms show a wheelchair mark in pickers. "Add Many Rooms" skips numbers that already exist.
    **Import rooms from a list** (button on Setup › Rooms): paste lines like `TYPE NK = King` (defines/renames a type; new types price 0) or with prices `TYPE NK = King | 60 | 35.71` (name | normal price a night | weekly price a night; both prices optional, `TYPE NK = King | | 35.71` sets only the weekly one) and `102 NDD`, `102 - NDD`, `175 NHK accessible`, `173 Q smoking` (flags: smoking, nosmoking/ns, accessible/ada, rentlast; No Smoking is on unless "smoking"). Floor = number ÷ 100 (min 1), schedule = first one. A live preview shows type/room counts (new, changed, unchanged) and red problems (unknown type, bad or repeated room number) that turn Import off. Option "Remove rooms that are not in this list" (server refuses rooms with guests or reservations; its message shows in the window). Import saves right away with one `configSave` (types + rooms). Code: `rimParse/rimPlan/rimOpen/rimGo` in `app.js`.
  - **Property** adds `gm`, `city`, `state`, `zip`, `resPhone`, `fax`, `taxId`; check-in / check-out are half-hour drop-downs (still stored as `"15:00"`, shown as 3:00 PM on prints and e-mails). The letterhead and e-mail footer include city, state and ZIP.
  - **Policies** (`config.policies = {cancelHours, cancelText, deposit, hold, pets, petFee, smokingFee, other}`, cents for money; `regText` is edited here too). Printed as "Hotel Policies" on the registration card,
    the confirmation and the e-mailed confirmation. Nothing is charged automatically. An empty `cancelText` means the standard sentence built from `cancelHours`.

## Settings added in Nov 2026 (Setup > the new pages)

About 140 settings that a big hotel system has and we lacked. Each has a plain label, a short help line and a default that keeps the old behaviour.
They are stored in the hotel's config at `config.rules[pageId][key]` and shown on Setup pages drawn from one list, so a new setting is added in one place.

- **Where the code is**: the list and checking of values is `cloud/src/hotel-rules.js` (`PAGES`); where each rule is applied is `cloud/src/hotel-rulesrun.js`
  (called from `hotel-core.js`, `hotel-ari.js`, `hotel-book.js`, `hotel-sell.js`); the screens are `app/rules.js` (page drawing, Change History, My PIN, the pop-up that asks) plus a few lines in `app.js`.
- **Change history**: every changed setting is written to `setlog` (who, role, when, page, setting, old, new). Older Setup pages (taxes, codes, rooms, policies, selling) are logged too. Setup > People > Change History.
- **Asking first**: a rule can answer `{error, need:{key, mgr, reason, pin, own, choices}}`. `op()` in `app.js` shows the pop-up (`ruAsk`) and sends the same request again with
  `ok:[key]`, `why`, `pin` (own PIN), `mpin` (a manager's PIN) and `reasonCode`. PINs are kept scrambled (scrypt) and lock after too many wrong tries.
- **The timer** (`cronTick`, every 15 minutes, from `index.js` > `hotelCron` > each hotel): 6 pm release, automatic night audit (waits and e-mails when blocked), pending-request release,
  company reminders, before-arrival e-mails, ID removal and erase-old-guest-data.
- **New roles**: Night auditor (`night`: desk work plus the night audit) and Housekeeping supervisor (`hks`: housekeeping screen, may mark rooms Ready). A login can have a job title and, set by the master only, access to other hotels (Switch hotel in the name menu).
- **Taxes (US)**: tax authorities and exemptions by guest type, long stays and certificate number (also on a company and on a reservation). The India/Saudi/Malaysia/Thailand/Indonesia tax and e-invoice settings were left out on purpose.
- **Tests**: `test/rules.test.mjs` (also run at the end of `api.test.mjs`) covers every rule; `ui.test.mjs` has steps for the new Setup pages.


### Front Desk Rules

**Stay Rules** (`stay`)

- Shortest stay the hotel accepts (nights) - A shorter stay needs a manager to say yes. Online booking follows it too.
- Let the desk pick a room when booking - Turn off if rooms are only given at check-in. Walk-ins and check-in still pick a room.
- Hold online booking requests for (minutes) - 0 means never. A request nobody answers in this time is declined and the guest is told.
- Message shown when selling - Shown on the booking page and when the desk looks for a room (for example "Pool closed for repairs").
- First hour for day-use stays - Day-use stays must fit inside these hours.
- Last hour for day-use stays
- When the rate changes after nights were charged - Applies when someone changes the rate of a guest who is already in the hotel.
- Hotel-wide overbooking allowance (percent of rooms) - Extra rooms that may be sold above what the hotel has, on top of any allowance set for a room type.
- Show each night's price with tax included - Only changes the nightly prices on the booking page (the total always includes tax). The folio still charges the room plus tax.

**Arrivals and No Shows** (`arrive`)

- Release arrivals that are not guaranteed - At the time below, a booking with no guarantee (the "6 PM hold") is cancelled so the room can be sold.
- Release them at - The hotel's own time. The timer runs every 15 minutes, so it can be a few minutes late.
- Never release company or direct-bill bookings
- Never release a booking that has a payment
- Mark no shows - One day later gives late guests a full extra day.
- Keep a booking with a late arrival note until the next audit - A reservation marked "Arriving late" is not made a no show on its arrival night.
- No fee when a booking-site guest is a no show - Bookings from Expedia, Booking.com and Agoda are marked no show but not charged by us (the site pays the hotel).
- When a no show paid more than the fee

**Fees and Deposits** (`fees`)

- Early departure fee - Charged when a guest checks out before the booked departure date.
- Day-use guest who stays too long
- Deposit expected when booking - Shown on the booking and on the confirmation. The desk takes the money; no card number is kept.
- Deposit percent
- Deposit amount ($)
- Ask for the deposit at check-in - Check-in stops with a question until the deposit has been paid.
- Security deposit at check-in ($) - Check-in asks the desk to confirm a hold of this amount was taken on the guest's card. Nothing is stored.
- Cleaning fee per stay ($) - Posted once at check-in.
- Charge tax on the cleaning fee
- Pet charge - Uses the pet fee from Policies and the number of pets on the reservation.
- Rollaway bed (per night) ($) - Posted each night to a reservation marked Rollaway.
- Crib (per night) ($)
- Express laundry costs this percent of normal - Used when the desk ticks "Express" on a Valet / Laundry charge.

**Cancellation Tiers** (`cancel`)

- Tiers - Example: within 24 hours: first night. Within 6 hours: whole stay. Earlier than the biggest number is free.

**Check-In Rules** (`checkin`)

- Required at check-in - Check-in stops until each ticked item is done. A manager can allow it anyway.
- Door lock system - Recorded on the registration card. There is no live link to a key machine yet.

### Night Audit

**Night Audit Rules** (`audit`)

- Run the night audit automatically - The timer runs it for you at the time below.
- Run it at - The hotel's own time. Before noon it closes the day before.
- Then wait (minutes)
- If a check finds a problem - Only for the automatic run. A person running the audit always gets to decide.
- E-mail for audit problems - Who gets the message when the automatic audit is held.
- A cashier shift still open stops the audit
- A guest due out and still in the room stops the audit
- A room rate that differs from the booked rate stops the audit
- Add a night for guests who did not check out - Off: the guest is listed but no night is added or charged.
- Flag in-house balances over ($) - 0 means no flag. Flagged folios are listed on the audit result.
- Rate difference allowed ($) - A night posted at a rate that differs from the booked rate by more than this is flagged. 0 means do not check. Rooms posted at $0 are flagged too.
- Flag unusual activity - A person with many more adjustments than usual, or a till that is far off.

**Monthly Budget** (`budget`)

- Months - One line for each month you want a target for.

### Pricing

**Price Limits** (`pricing`)

- Lowest and highest price - A price typed by the desk outside the range asks a manager. Prices worked out for the web and channels are moved inside it. Leave a box 0 for no limit.
- Raise prices when busy - Above the first percent full, add that much to worked-out prices (the highest line that applies).
- Never go below ($) - The lowest worked-out price when the lines above are used.

**Room Details and Extra Guests** (`roomx`) - one block per room type

- Guests the price covers
- Extra adult (per night) ($)
- Extra child (per night) ($)
- Children up to this age are free - Used when ages are typed on the reservation.
- Beds
- View
- Bathroom
- Smoking
- Most adults - 0 means no limit.
- Most children - 0 means no limit.

### Money

**Tax Exemptions** (`taxrules`)

- Tax authorities - For example State, County, City. Then pick one for each tax in Taxes.
- Exemptions - Example: Government guests, from night 1, needs a certificate. Or: any guest, after night 30, tax-free (a long stay). A company set as tax-exempt in Companies is exempt too.

**Accounts and Invoices** (`billing`)

- Company over its credit limit - Also covers a company with bills past their due date (see below).
- Payment terms for companies (days) - A company can have its own terms in Companies.
- Days of grace after the due date
- E-mail a reminder when a bill is overdue - Sent to the company's e-mail address by the timer.
- Remind again every (days)
- A manager PIN is needed to record a company payment
- A direct-bill company pays - A company can have its own rule in Companies.
- Words at the bottom of bills - Printed on folios and the folio e-mail.
- Financial year starts in month - 1 is January. "Year to date" in reports starts here.
- Starting cash for a new cashier shift ($) - Filled in when someone opens a shift.

**Cashier Security** (`cashier`)

- Cashier PIN needed for money actions - Payments, refunds and adjustments ask for the person's own PIN. Set yours below.
- Lock a PIN after this many wrong tries
- Locked for (minutes)
- A till off by more than this needs a manager ($) - 0 means no limit.
- Adjustments and allowances need approval
- Only above this amount ($) - 0 means every adjustment.
- Voids need approval
- Most the desk may adjust on its own ($) - Today this is $200.00.
- Most the desk may refund on its own ($) - 0 means no limit.

**Reason Codes** (`reasons`)

- Adjustments and allowances
- Voids
- Rate changes
- Refunds
- Cash paid out
- Fee waived (no charge)
- Payment reversals

**Foreign Currency** (`currency`)

- Currencies - Example: CAD, Canadian dollar, 0.7300, 2.

### Housekeeping

**Housekeeping Rules** (`hkrules`)

- Check a room after every checkout clean - Housekeeping marks the room Clean (needs a check). Only a supervisor, the desk or a manager marks it Ready.
- Time to check a room (minutes)
- Who may mark a room Ready
- Time to clean after a checkout (minutes) - Sets the "ready by" time shown for a room.
- Wait after Ready before check-in (minutes) - A guest checked in sooner than this asks the desk to confirm.
- Sell a room again the day it was checked out - Off: a room checked out today cannot take a guest today without a manager.
- Task deadline: urgent (minutes)
- high
- medium
- low
- Guest request deadline: urgent (minutes)
- high
- medium
- low
- Track rooms where the desk and housekeeping disagree - Used by the reports.
- Track the inspection pass rate - Used by the reports.

### Guests

**Guest Information** (`guestinfo`)

- Wi-Fi name
- Wi-Fi password
- Breakfast hours
- Emergency or front desk phone
- Anything else guests should know
- Where to show it
- E-mail the details only for guaranteed bookings
- E-mail guests before they arrive - A welcome message with your hotel details, sent by the timer.
- Send it this many days ahead

**Guest E-mails** (`messages`)

- Booking confirmation
- Before arrival
- Payment request
- Charge posted to the room
- E-mail the guest when a charge is posted to the room - Only if the reservation has an e-mail address.
- Who guests contact about their data - Shown on the booking page and the bottom of e-mails.

### People

**Privacy and Data** (`privacy`)

- Guest ID number
- Days to keep it
- Erase guest details after (months) - Old stays lose names, phone, e-mail, address and notes; the money stays. 0 means never.
- Clear booking messages after (days) - 0 means never.

**Features** (`modules`)

- Groups and room blocks
- Companies and direct bill
- Work orders
- Do Not Rent list
- Packages

### Online selling

**Booking Page Details** (`profile`)

- Star rating - 0 means not shown.
- Directions
- Latitude
- Longitude
- House rules
- Children
- Pets
- Extra beds
- Questions and answers
- Google reviews link
- Tripadvisor link
- Page title for search engines
- Page description for search engines
- Page language - Sets the language of the page for browsers and search engines. The words themselves stay as you write them.
- Remember which link a booking came from - A link ending in ?src=name (for example your Facebook page) is saved on the booking.

### Left out on purpose
Tax and e-invoice settings of other countries; SMS / WhatsApp / voice providers; the AI assistant; accounting-package posting (the GL column on posting codes is only a label);
food, point-of-sale and banquet settings. "Door lock system" is a record only (no lock is called). "Show each night's price with tax included" only changes the booking page display.

## Selling it to many hotels: master account, logins, kill switch

- `cloud/src/hotel-dir.js` is the **directory**: every hotel, every login, and the **master account** (the seller).
  Each hotel's data is in its own Durable Object (`h:<hotel id>`), so hotels never see each other.
- **Master account**: made once at `/hotel` by the website owner while signed in to Ledger Desk as the owner.
  Its screen lists the hotels: Add a hotel (name, owner's name and e-mail, blank or "my hotel's 55 rooms", time zone),
  **Turn off / Turn on** (the kill switch: signs everyone at that hotel out at once and blocks sign-in and password reset;
  data is kept), Edit (paid-through date and a note, for the seller's records), Open (go in as the owner), Owner link, E-mail settings.
- **Roles**: master → owner → manager (GM) → desk, hk. The owner makes manager, desk and hk logins; a manager makes desk and hk.
- **One owner, several hotels (branch `hotel-multi-property`, not released yet).** An owner's hotels = every hotel whose owner e-mail is theirs, plus their home hotel.
  Master: in Add a hotel, pick an EXISTING owner from the list instead of typing a new one; no new login and no invite, the hotel is added to what that owner can open.
  The hotels list shows "N hotels" next to a shared owner. Owner (or master) on Setup > Logins: each login has "Hotels this person can open" (only the owner's hotels;
  this hotel is ticked and fixed; a new login starts with none). Saving sets the list exactly; entries the editor may not touch (a hotel the master gave from another owner) stay.
  Taking a hotel away signs that person out of it at once (their open session goes back to their home hotel). The Logins page of hotel B also lists people whose home is another
  of the owner's hotels but who can open B ("home: Hotel A"): only "Remove from this hotel" is possible there; name and role are changed at their home hotel. Typing the e-mail
  of such a person at hotel B adds B to what they can open ("Name already has a login at Hotel A; they can now also open this hotel."); an e-mail that belongs to another owner's hotel still says no (409).
  Managers cannot change anyone's hotel access and do not see the boxes. Nobody can be given a turned-off hotel. The master can still give a hotel of ANOTHER owner by saving a login while inside a hotel (old way);
  such grants are only removed by the master (`accessAll`). The name menu "Switch to ..." lists every other hotel the login can open.
- **Sharing a hotel between people (branch `hotel-logins-edit`, NOT released).** Like sharing a company in Ledger Desk. On Setup > Logins the OWNER (and the master) has a **Share this hotel**
  box: e-mail + role for THIS hotel (manager, front desk, night auditor, housekeeping supervisor, housekeeping). If the e-mail already has a Hotel Desk login ANYWHERE (any owner's hotel),
  this hotel is added to that person's `access` and `roles[thisHotel] = role` is saved ("Name can now open this hotel as Front desk."); no new login, no e-mail. If there is no login,
  a new one is made with this hotel as its home and the usual choose-your-password link. Refused: the master account, a person whose home is this hotel, yourself, a turned-off hotel, the role Owner.
  Managers cannot share (they can only add new people; an e-mail that already exists answers 409 as before).
  - **Per-hotel role.** `u.roles = { hotelId: role }` (only for hotels in `u.access`). `whoami` (`roleAt` in `hotel-dir.js`) answers the role for the hotel the session is in:
    home hotel = `u.role`; another hotel = `u.roles[id]`, else the home role. `index.js` passes that answer to the Hotel object as `me.role`, so every permission check follows it:
    a manager at home who is shared as "desk" in another hotel has desk powers only there. Ticking a hotel in "Hotels this person can open" gives no role entry (home role); unticking deletes it.
  - **The list** on the Logins page of the shared hotel shows every person who can open it but lives elsewhere: name, e-mail, the NAME of their home hotel and their role here, nothing more
    (no recovery, last sign-in or other hotels). The owner gets a role drop-down (`/account/accessRole`) and **Remove from this hotel** (`/account/accessRemove`, also deletes the role entry); managers see it read-only.
    Removing or changing a role moves that person's open session in this hotel back to their home hotel at once (`dropSessions`); they come back in with the new role.
  - **Privacy.** Set password, Change e-mail, Send link and Turn off only work for people whose home is this hotel (`u.hotel === cur` on the server). The owner of the shared hotel cannot change the shared person's name, e-mail, password or home role.
- **Sign-in is by e-mail address.** A new login gets a "choose your password" link (7 days, one use), e-mailed and also shown to copy.
  "Forgot your password?" e-mails a link (60 minutes, one use, at most 3 an hour). One e-mail address = one login, with one home hotel (it may be allowed to open others, see above).
- **Recovery codes** (backup for people who cannot get e-mail). Every login, the master account too, can have ONE code like `K7Q2-M9XD-4TPA`
  (12 letters/digits without 0 O 1 I L). Only a salted scrypt hash is kept (`u.rc`), never the code. It is made and shown once (Copy, Print, "I wrote it down")
  when someone chooses a password from a link, after a successful recovery, and from My password › "Make a new recovery code" (needs the current password; replaces the old one).
  Logins without a code see a banner after sign-in until they make one ("Later" hides it until the next sign-in). Sign-in page: "Forgot your password?" › "Use a recovery code"
  (`/auth/recover`: e-mail, code, new password twice). Codes ignore case, dashes and spaces. Wrong e-mail, wrong code and turned-off login all answer
  "That e-mail and recovery code don't match."; 5 wrong tries an hour per e-mail (and per IP when `req.ip` is given) lock it; a turned-off hotel answers with the kill-switch message.
  Success works like the e-mail reset: new password, other sessions signed out, signed in, fresh code shown. Setup › Logins shows "Recovery code: Yes/No". "Send a new password link" stays the other way.
- **E-mail** goes out through the SMTP account the master types into E-mail settings (Gmail + app password), using Ledger Desk's `sendMail`.
- Session cookie `hd_s`, Path=/hotel, 14 days. `index.js` strips every `x-hd-*` header from browsers and adds its own.

## Companies, groups, packages, rates by date, shifts, e-mail, ID scan (added Nov 16, 2026)

- **Companies** (nav): profile, optional company rate, **direct-bill account** with credit limit (owner/manager only). To bill a stay:
  pick the company in the reservation, then Folio › Post Payment › Direct Bill. That moves the amount to the company's account (`ar` table).
  Receive payment and Print statement are in the company window. Report: Accounts Receivable Aging (payments pay the oldest stays first).
- **Groups** (nav): dates, cut-off, rooms held per type, group rate per type. Held rooms are off sale to everyone else until the cut-off
  date passes or the group is cancelled. A reservation with `groupId` picks up from the block. Rooming list, Group Pickup report.
- **Rates by date** (Setup): lines of name, from, through, days, room type, rate; the last matching line wins. A reservation keeps a
  rate for each night (`r.rates`), in this order: group rate, company rate, rates by date, room type rate. Typing a rate sets
  `rateManual` and charges that one rate every night.
- **Packages** (Setup): code, name, price per night, posting code. The night audit posts it with each room charge.
- **Cashier shift** (Shift button): open with the drawer's cash, close with the counted cash; shows over/short. Setup › Property can
  make the front desk open a shift before taking payments. Report: Cashier Shifts.
- **Guest e-mails**: E-mail Confirmation (also for a cancellation) and E-mail Folio. `hotel-core.js` writes the message, `hotel.js`
  hands it to the directory, which sends it from the master's e-mail account with the hotel's name (300 a day per hotel).
- **Scan ID**: in the reservation wizard and window (see below). Any 2D barcode scanner in keyboard mode reads the PDF417 on the back of a US/Canadian
  license (AAMVA); `parseLicense` fills name, address and license number. The birth date is not kept.
- **Not built: key encoder.** It needs the lock brand's own PMS interface, so it waits on knowing the lock system.

## Reservation wizard, Scan ID, Crib / Rollaway / Suppress Rate, Do Not Rent (added Nov 16, 2026)

- **Reservation wizard** (Create › Reservation, Create › Walk-In, a tape chart click, and "+ Reservation in this group"): four steps in the full-page
  box, one state object `ED = {mode, r, step}` (`mode` is `new` or `walkin`). The existing `r_...` field ids keep their meaning; values survive moving between steps
  and typing never redraws the page (so a click on the next button is never lost). The server is not called until the last button.
  1. **Stay Information**: *Arrival (fixed to the business date for a walk-in), *Nights, *Departure, *Rooms (always 1), *Adults, Children, Company, Pickup Group
     (groups that cover the dates), Rate Plan (BAR, or a package). **SEARCH AVAILABILITY** (needs a departure after the arrival). On the right, **Guest Search**:
     four boxes (First Name, Last Name, Phone, E-mail) and FIND GUEST (Enter in a box also searches). Boxes left empty are ignored, all filled ones must match: names start with, phone = digits only (ignores spaces, dashes, +1; the last digits are enough), e-mail contains. `/find?first=&last=&phone=&email=` (the old `/find?q=` still works) returns `list` (reservations) and `profiles` (imported guests); the panel shows up to 8 past guests; a click copies name, address, phone, e-mail, guest ID, vehicle and company, never the dates.
  2. **Room & Rate**: every room type with rooms available for the dates (respecting the group's block), first-night rate ("varies" when it changes), estimated total
     (nights × nightly rates + package, plus tax) and SELECT (off at 0 available). Click a row to see its free rooms in **Assigned Room**; **Rate / night** keeps the
     typed-rate override and "Use the standard rate". A room or group preset highlights its row and shows CONTINUE.
  3. **Guest Information**: guest fields (only Last Name is required), "Notes and Special Requests" (Crib, Rollaway, Suppress Rate, No room charge, requests, notes, SCAN ID).
  4. **Payment Information**: guarantee, pays with, card type and last 4, source; **BOOK RESERVATION** (or **CHECK IN NOW** for a walk-in). A walk-in needs a room.
  The right panel lists "1 Stay Info", "2 Room & Rate Info", "3 Guest Info" with EDIT buttons that jump back. Messages go in `#r_err`.
  The server may answer 412 (room is dirty) or 428 (Do Not Rent); OK sends the same request again with `dirtyOk` / `dnrOk`, Cancel stays on the form.
- **Scan ID** (on the guest step and on the existing-reservation page): a light-blue "SCANNING PLEASE WAIT…" box with a moving stripe. An invisible focused textarea
  catches the scanner's keys; 400 ms after the last character `parseLicense()` runs. A last name fills the guest fields (never the stay) and closes the box; anything
  else shows "That did not read as an ID barcode…" and keeps waiting. "Cancel" closes it; "Type or paste instead" shows the textarea and a "Fill in the guest" button.
- **Crib, Rollaway, Suppress Rate**: booleans on the reservation (`resSave`). With Suppress Rate on, the registration card, the confirmation letter and the e-mailed
  confirmation say "Rate: on file" instead of the amount. The Housekeeping screen (and its check-off list) shows "Crib" / "Rollaway" in front of the Notes text of a room whose
  in-house guest has them (read-only).
- **Do Not Rent list is ONE list for all hotels of the same owner** (Dec 2026, branch `hotel-dnr-shared`, NOT released). "Same owner" = hotels in the directory with the same
  `ownerEmail` (not other owners' hotels, not hotels merely shared with a login). Where it lives: the **directory object** (`cloud/src/hotel-dir.js`, table `d_dnr`, one row per entry
  tagged with the owner; removed rows are kept with `gone=1` and a history line). Glue and rules: `cloud/src/hotel-dnr.js` (clean/validate, match, who may remove, `dnrPrepare` before a request,
  `dnrFinish` after). Each hotel object keeps a copy for at most 60 s (`core.dnrGroup`); any op that can warn or change the list (`resSave` for new, `walkIn`, `checkIn`, `aiCheckIn`,
  `groupImport`, `dnrAdd`, `dnrRemove`) and the booking page ask the directory for a fresh copy first. Why this design: the directory already knows who owns which hotel, so there is no second
  place to keep in step. A hotel with no owner group keeps using its own old `dnr` table. **Migration:** the first time a hotel is opened (or its cron runs) its old `dnr` rows are copied into the group list
  (`/internal/dnr/import`, key `<hotelId>:<old id>` so it is safe to repeat), keeping who, when and the hotel; the old table stays as a backup; marker kv `dnrMigrated`.
  **Entry:** last, first, guestId (license #), dob (optional), phone, reason (required, 300), category (Non-payment, Damage, Theft, Violence or threats, Smoking, Too many people, Other), note (optional),
  hotel name + id, added by, date, history. **Match:** guest ID, or last + first name; when both the entry and the guest have a birth date and they differ, a name match is dropped (an ID match stays).
  The 428 warning says "... Reason: ... (Category). Added by NAME at HOTEL on M/D/YYYY. Continue anyway?". **Remove:** owner and the master account any entry; a manager only entries their own hotel
  added (otherwise the answer says which hotel and who can); front desk and housekeeping never; logged in the acting hotel's log ("do not rent add / remove ..."). `rules.modules.dnr === false`
  skips every warning, refuses add/remove, and hides the menu item, tile and reservation buttons. Housekeeping gets no list. **Screen** (Manage › Do Not Rent List): combined list newest first, search (name, license #,
  phone, reason, hotel), Hotel and Reason filters, "Added by <hotel> on <date>", history, Remove (or the reason it is not allowed), "+ Add" form with the hint "Write facts only (what happened and when). Your other hotels will
  see this.", and "Add to Do Not Rent List" on the reservation (form pre-filled). Tests: `hotel/test/dnr.test.mjs` (also run at the end of `api.test.mjs`) and the Do Not Rent step in `ui.test.mjs`.
  Older notes (still true for the screen basics): owner, manager and front desk add; match is the same guest ID (letters and digits only, any case) or the same last AND first name;
  a new reservation, walk-in or check-in for a match answers **428** and the same request with `dnrOk: true` goes through and adds the history line "Do Not Rent warning accepted"; the wizard and reservation page
  show a red "DO NOT RENT" banner; the list has "Export .CSV".

## Recurring charges, rooming lists, quick links and more (added Nov 16, 2026)

1. **Recurring charges.** A reservation has `recur: [{code, amount, comment, from, to}]` (at most 10); a group has the same list, saved with `groupSave` (field `recur`),
   and it applies to every reservation in the group (not when the group is cancelled). The code must be a posting code of type ROOM or MISC; the amount is above zero (cents);
   `from` / `to` default to the stay (arrival to departure date). The night audit posts, for every in-house reservation, each charge (its own first, then its group's) whose
   `from <= business date <= to`, through `postCharge` (taxes follow the code), comment "Recurring: <comment or code name>", and counts them in the audit result as `recurring`.
   Ops: `recurAdd` {id, code, amount, comment, from?, to?}, `recurRemove` {id, index}. Screen: "Recurring Charges" in Actions (reservation page and folio, window with an add row);
   the group window has the same small list (saved with Save). The night-audit message ends with "Recurring charges posted: n".
2. **Room Blocking (bulk out of order).** Op `blockAddMany` {rooms, start, end, reason}: validates like `blockAdd`; if any room has a guest or reservation in those dates nothing is
   blocked and the answer is 409 with `rooms` listing them. The window has From room / To room (hotel room order), an "Only floor" filter with "Select all on this floor",
   From / Through, Reason, and under it the current blocks: "Put back in order" per row and "Put ALL back in order" for rows with the same reason and dates (`blockRemove` for each).
3. **Room assignment optimizer.** Op `optimize` {date, apply}. Takes reserved reservations with no room that arrive on `date` (default the business date), oldest first, and proposes a free room
   of the same type for the whole stay: Ready before Clean before Dirty, then the room with the fewest past stays (`out` or `inhouse`), then the one vacated longest ago, then room number.
   Never a room with an out-of-order block or an overlapping reservation (rooms proposed earlier in the same plan count). Returns `plan: [{id, name, type, room|null, reason}]`; `apply: true`
   saves the rooms (history "Room assigned by optimizer") and returns `assigned`. Screen: Tape Chart side panel "Optimize Room Assignments?" (Start Date, RUN) opens the plan; ASSIGN ROOMS applies it.
4. **Quick links on Home.** `configSave` takes `quickLinks`: a list of link keys (at most 14; an empty list goes back to the default). `TILES` in `app.js` is the catalogue (the 14 default tiles plus
   Night Audit, Future Availability, Do Not Rent List, Find Reservation, Hotel Configuration, Manage Rates, Packages, Logins, Cancellation List, Arrival List Report); manager-only tiles are hidden for
   desk logins. Owner / manager see a blue EDIT button on the dark band: Shown (up, down, Remove) and Available (Add), Save, Reset to default.
5. **Returning guests.** `GET /guest?last=&first=&phone=&guestId=&except=` (front desk roles): up to 20 past reservations of the same guest (same guest ID letters/digits, or same last + first name,
   or same phone digits when 7 or more), any status, newest first, each {conf, arrive, depart, room, type, rate, status, notes, requests, balance}. `count` and `nights` count only stays that happened
   (out or in house); `total` counts every match; `lastNote` is the newest stay's notes and requests; `last` is that stay. The wizard (guest step, after the names are left or a guest is picked / scanned)
   and the reservation page show a blue banner "Returning guest: n stays, n nights. Last stay <date>, room <no>." with View history and the quoted note. Checking in a reservation that has notes or
   special requests first opens a "Guest notes" window ("Continue check-in" or Cancel).
6. **Rolling cut-off.** A group may have `cutoffDays` (0 to 365) instead of the fixed `cutoff` date (sending one clears the other). Each night is released once the business date is later than
   night minus `cutoffDays` (`groupReleased` in the server, `grpGone` in `app.js`). The group window has the choice (Fixed date / Rolling); the Groups list and the pickup report show "Rolling, 14 days".
7. **Import a rooming list.** Group window, "Import Rooming List": one guest per line, `Last, First, Room type, Arrival, Departure, Adults, Phone, E-mail` (commas or tabs, heading line allowed; only Last is needed;
   no type = the group's first blocked type; no dates = the group's dates, or today when the group has started; dates as YYYY-MM-DD or M/D/YYYY). "Check" shows each line as OK or its problem (checked on the
   screen against what the hotel has); "Create n reservations" sends the good lines. Op `groupImport` {id, rows, up to 200} books each line through `resSave` (group rate, availability and block rules, Do Not Rent
   is reported, not booked) and answers `created` and `problems: [{line, name, error}]`; good lines are booked even when others fail.
8. **Housekeeping on a phone.** Under 700px wide the Housekeeping screen shows a card for each room (big room number, type, Occupied / Vacant, service, Ready / Clean / Dirty buttons at least 48px tall,
   Do not disturb switch, notes) with a sticky filter row (floor, "Dirty only"); the housekeeping login's header is one bar (hotel name, date, Logout). Home tiles, lists, tape chart and the wizard fit a
   390px screen (tables scroll inside their own box).

## Cleaning schedules and work orders (added Nov 23, 2026)

- **Cleaning Schedules** (Setup › Housekeeping): `config.cleanSchedules = [{id, name, days: ['F'|'L'|'N', ...]}]` (Full / Light / None; 7 days, "Show more days" gives 14; the pattern repeats).
  Every hotel starts with "Traditional" (all Full), added on load when missing. Each room has `sched` (a schedule id; missing or unknown = the first schedule). Setup › Rooms and the Add Room / Add Many Rooms windows
  have a "Cleaning Schedule" column. A schedule that rooms still use, or the last one, cannot be deleted (screen and `configSave` both say which rooms). `service(no)` in `app.js`: an in-house room not due out shows
  "Stay Over – Full / Light / No service" using nights stayed so far (business date minus arrival): night 1 is the first day of the pattern; the arrival day itself is "No service". Used by the housekeeping board, phone cards, check-off list and report.
- **Work orders**: `config.woReasons = [{name, active}]` (Setup › Housekeeping › Work Order Reasons; 11 starters). Table `work_orders` (id, room, reason, notes, status open/done, created_at, created_by, created_bdate, done_at, done_by, ooo_block_id).
  Ops `woAdd` {room, reason, notes, ooo?: {start, end}} and `woDone` {id, putBack} work for every login including housekeeping; only desk/managers may send `ooo` (makes the usual out-of-order block, reason "Work order: ...") or `putBack`.
  `state().workorders` = all open plus the last 300 done. Screens: "Work Order" button on each housekeeping row/card, Work Orders page (Manage menu, Home tile, button on the housekeeping screen; Open / Done / All, Mark done),
  a wrench mark next to the room on the tape chart, housekeeping board and room pickers. Report "Maintenance Report" (`/report?name=maintenance&from&to&all`) under Housekeeping Reports.

## Rewards program (added Nov 16, 2026)

A guest rewards program each hotel runs for its own guests. Off until the owner or a manager turns it on in **Setup › Rewards**. While it is off, none of its
rows, columns, menu items or reports show, and the server refuses enrolling, linking, adjusting and redeeming.

- **Settings** (config key `rewards`, saved with `configSave`, owner/manager only): `enabled`, `name` (default "Guest Rewards"), `earn` (`nights` or `revenue`),
  `perNight` (100), `perDollar` (10), `pointValue` (cents per point when redeemed, 1), `minRedeem` (1000), `tiers` (1 to 6 of `{name, min, message <= 200, amenity <= 80}`; default Member 0,
  Silver 2000, Gold 6000, Platinum 15000). Checks: the numbers are whole and 0 or more, tier names are different and not empty, tier minimums are different, the first tier starts at 0
  (tiers are sorted by `min`). Longer messages are cut, not refused. Turning it on (or saving posting codes while it is on) adds the posting code `RW` "Rewards Redemption" (type GFTCRD) if it is missing.
  The Setup tab has simple fields and one line per tier: `name, minimum points, welcome amenity, message` (the message may contain commas).
- **Members** (table `members`): `number` (`R` + 6 digits, from R100001), `last`, `first`, `phone`, `email`, `guestId`, `joined` (business date), `points` (balance), `earned` (lifetime),
  `nights`, `revenue` (cents), `stays`, `log` (last 100 `{at, bdate, by, what, points, res?}`). Tier = the highest tier whose `min` is at most `earned`.
- **Ops**: `memberSave` {id?, last, first, phone, email, guestId} (last name needed; refused when another member has the same guest ID, or the same last + first + phone digits);
  `memberAdjust` {id, points (+/-), reason} (owner/manager; reason needed; the balance cannot go below 0; changes `points` only, not `earned`, so it never changes the tier);
  `memberLink` {res, member} and `memberUnlink` {res} set or clear `memberId` / `memberNo` on a reservation (`resSave` also takes `memberId`; 0 clears it). `checkIn` takes `amenityGiven: true`
  (stored on the reservation with a history line). `GET /member?id=` gives `{member (with tier), tier, tierInfo, next, log}`; `GET /members?q=` searches number, name, phone (up to 100).
  `state()` carries `rewards` and, for owner, manager and desk (not housekeeping) while the program is on, `members`: `[{id, number, last, first, phone, guestId, points, earned, tier, nights, stays, revenue, joined}]` (newest 2000).
  `GET /report?name=rewards` gives all members (best lifetime points first), per-tier totals and the value of all outstanding points.
- **Earning** (at `checkOut`, once per reservation): a night counts when the net Room Charge (RM) lines of that business date are above zero; revenue is the net sum of RM lines (never below 0).
  `nights` mode: nights x `perNight`. `revenue` mode: whole dollars of revenue x `perDollar`. Adds to `points` and `earned`, `nights`, `revenue`, `stays` + 1, logs "Stay <conf>: +N points" and keeps
  `rwEarned {points, nights, revenue}` on the reservation. `undoCheckOut` takes exactly that back (never below 0, log "Check-out undone: −N points") and clears `rwEarned`.
- **Redeeming**: Folio › Post Payment › "Rewards Redemption" (listed only when the guest's member has at least `minRedeem` points and the balance can take at least that many). `post` with code `RW`,
  `kind: 'payment'` and `points`: needs the reservation's member, `points` at least `minRedeem`, at most the member's points, and `points x pointValue` at most the folio balance. It posts a payment of
  `points x pointValue` cents (comment "<points> points, member <number>"), subtracts the points and logs "Redeemed N points on <conf>". Redeemed points do not earn (only RM lines earn).
- **Screens**: "Rewards Program:" row on wizard step 3 and the reservation page (matching member by guest ID, name or phone, "Use this member", or "Select Program / Enroll" with search and "Enroll <name>");
  Actions "Rewards Member" and "Remove from Rewards"; tier, message and "Welcome amenity given" box in the check-in "Guest notes" window; "Rewards" column on Arrivals, In House and the In House List report;
  Manage › Rewards Members (`data-nav="members"`) with the member window and, for owner and manager, "Adjust points"; reports "Rewards Program Members" and "Rewards Program Statistics" (Front Desk Reports).
- **Worked example** (defaults, `earn: nights`): Ann is a member (R100001, 0 points). She stays 2 nights at 80.00 and checks out: 2 nights x 100 = **200 points** (Member). Later stays bring her lifetime points to 2,010: she is **Silver**.
  The manager adds 1,500 points for a service mistake (balance 3,510). On a new stay her folio balance is 88.19: she redeems 3,000 points (`pointValue` 1) = a payment of **30.00**, balance 58.19, points left 510.
  With `earn: revenue`, a night of 81.00 net room revenue earns floor(8100 / 100) = 81 dollars x 10 = **810 points**. An adjustment of 10.00 on the same date makes it 71 x 10 = 710.

## Reports (document layout)

- **Sheet**: every report is drawn by `sheet(title, bodyHtml, opts)` in `app.js` on a white "paper" (max 1000px, Arial 12.5px, black on white, light grey page).
  Title (bold 20px), a header line (`Business Date`, `Property`, `Shift`, `User` = signed-in name) over a 2px rule, the tables (no colours,
  underlined 11.5px headings, numbers right aligned, negative money in parentheses, total rows with a 1px rule over the amounts), and a footer
  (`Date/Time of Printing`, `Page 1 of 1`) above a 2px rule. PRINT prints exactly this sheet (`printHtml(#repOut.innerHTML)`; print CSS is at the end of `style.css`).
  "Page 1 of 1" is fixed text: a very long report simply runs on to more printed pages.
- **Options pages** (`REP_OPTS` in `app.js`): fields, a dashed rule, "Formatting Options:" with "Generate report as .CSV file", then BACK / SUBMIT.
  With the box ticked, SUBMIT saves the report's main table as a `.csv` (Blob + `a[download]`) and stays on the options page.
  Shift Reconciliation (Date, User ID filled from that date's postings, Drawer Total, Transaction Details), Final Transaction Closeout (Date),
  Hotel Statistics (*Start, End), In House List (Sort, Room Type), Vacant Room List (Room Type, Condition, 3 checkboxes), Reservation Activity (Sort, *Start, *End, Room Type),
  Arrival / Departure (Sort). Cancellation List and No Show Report are separate reports (both read server `history`).
- **Server reports** (`report()` in `hotel-core.js`; old `closeout`, `shift`, `stats` are kept):
  - `closeout2` (`date`): per posting code (taxes count as type TAX), grouped AR, ADMIN, CASH, CRED, GFTCRD, MISC, ROOM, TAX.
    Opening = lines before the date in the same year; Today = lines on the date; Adjustments = lines on the date whose comment starts `ADJ:`;
    Net = Today (adjustments are already inside it); PTD = 1st of the month through the date; YTD = Jan 1 through the date. Only codes with a line this year are listed.
  - `shift2` (`date`, `user`, `drawer`): payment codes (CASH, CRED, AREC, GFTCRD) posted on the date, with each line (guests from `lines`, company payments from `ar`).
    Payments are negative as stored. Beginning Bank = openCash of shifts opened on that business date (for that user);
    Over/Short = drawer - beginning bank - cash taken in (minus the sum of CASH lines). Also returns `users` for the User ID box.
  - `stats2` (`from`, `to`): columns day, PTD (month to `to`), Last Year PTD, YTD, Last YTD (same dates one year earlier; zeros when there is no data).
    Rooms are summed from `audits` (plus live `stats()` for the open business date); revenue is summed from `lines` by code type.
    Total Revenue = Room + Other (MISC) + Tax; Total Payments = payment lines (negative); ADR = room revenue / rooms sold; RevPAR = room revenue / total rooms.
  - `activity` (`from`, `to`, `sort`, `type`, `tz`): reservations whose `created` time falls in the dates (read in `tz`, the browser's time zone; UTC if missing), any status.
    Room nights = nights of reservations that are not cancelled or no show.
- **Home**: the rooms bar (check ins remaining, stayovers, vacant, OOO, sized by count, min 34px) replaces the small 2x2 numbers.
  The header has a **Room #** box: Enter opens the in-house guest in that room, or says nobody is checked in.

## More reports (added Nov 2026): 45 reports built on the server

**Payments by Type / the Payments screen** (`paytype`, Dec 10, 2026; Accounting Reports, any desk login). Opening it from Reports shows a normal screen, not a sheet (`hotel/app/paylist.js`; `vReports` hands over when `view.rep === 'paytype'`): From / To / Paid with (all, all credit cards, or one code) + SHOW, a list like In House with a tick box on the left of every payment that still stands, totals by type, and two buttons for the ticked lines: **CHANGE PAYMENT TYPE** (owner / manager; `lineEdit` with the new code and one typed reason) and **VOID** (`voidLine`, the same as Void on the folio: the hotel's reversal reasons, void approval and PINs apply and are asked once, `plOp`; it replaced a REFUND button the same day, owner's choice). Lines are done one at a time; the ones that fail are listed and stay ticked. A line opens the folio; the folio's Back returns here (`view.repFolio`). A **Taken by** box (shown when more than one person took payments in view) filters the list to one cashier — the owner's own lines carry a blank name and list as "(the owner)". Filtering is on the client over the loaded rows; the totals, the tick box and "tick all" follow the person shown. Attribution is read-only (who posted each line); it never hides a transaction from anyone else's view, folio, closeout or monthly totals. Data: `payType` in `hotel-reports.js` returns the printable document (still used by Ask Hotel Desk, where the guest cell `{ k: 'res', v, id }` is a folio link) plus `list` (state `live` / `gone` = later voided or changed / `rev` = the line that took it off; the screen lists the live ones). A changed payment is re-posted on today's business date (that is how `lineEdit` works), so it moves to today in the list. Company (direct-bill account) payments are not on guest folios and are not listed.

Code: `cloud/src/hotel-reports.js` (front desk, revenue, accounting, receivables), `hotel-reports2.js` (housekeeping, guests, controls, tax), `hotel-repkit.js` (shared helpers). Written fresh for Hotel Desk.

- **How they work**: `GET /report?name=<id>&from&to&...` first asks `RP.run()`; it answers with a generic document `{title, sub, blocks[]}` (blocks: table, kv, cards, note). The old `report()` still answers the older reports. The catalogue (id, category, name, who may open it, the options page) is sent in `/state` as `reportCat`; `app.js` merges it into the report list, draws every document the same way, and builds the CSV from the tables. Housekeeping roles get no reports.
- **Who may open**: `desk` = every role except housekeeping, `audit` = owner, manager and night auditor, `boss` = owner and manager.
- **Saved night audit pack**: the night audit saves every report of the pack (table `auditpack`) before the date moves on, so "Saved Night Audit Pack" reprints any night exactly as it was, even if folios are corrected later. Books Check then shows the difference. Nights audited before this change fall back to a recomputed Night Audit Report with a notice.
- **New tables**: `auditpack` (the saved pack), `signins` (sign-ins and failed tries, written from the sign-in directory's `lastLogin` / `priorFails`), `lostfound` (the Lost and Found log). `hklog` now also gets a `sys` row when a room turns Dirty, so cleaning times can be measured.
- **New actions**: `lfSave`, `lfDelete` (manager only), `folioPrint` (feeds the Folio Reprint Log), and a handover `note` when a shift is closed. The Lost and Found screen is under Manage.
- **Settings the reports use**: budgets, reason codes, change history, rate difference allowed, housekeeping inspection and deadlines, tax authorities and exemptions, channels and booking sources, travel agents.
- Money is in cents; every figure is added up from `lines`, `ar`, `audits`, `res` and the logs. Nothing is estimated except the forecast, which says so.

Front Desk: Manager Flash, Owner View (phone page), Early Departures, Arrivals by Source, In House by Room Type, Shift Handover, Room Insights, Room Status Now.
Revenue and Rates: Occupancy Forecast (7/30/90 days, beside last year), Occupancy and Revenue by Day, Budget vs Actual, Business Source Mix (with commission), Revenue by Department, Booking Link Sources, Rate Variance and Zero-Rate Rooms.
Accounting: Night Audit Report, Night Audit History, Saved Night Audit Pack, Books Check, Guest Ledger and Deposit Ledger, Voids/Allowances/Adjustments, Journal by Cashier and Code, Folio History, Accounting Export, Cash Outlook, Foreign Currency Log, Laundry and Valet, Unusual Activity.
Accounts Receivable: Overdue by Company, Company Statement, Payment Reminders.
Housekeeping: Housekeeping Productivity, Inspection Pass Rate and Turn Time, Room Status Mismatches, Lost and Found Log, Service Tickets and SLA.
Guests and Marketing: Guest Journey, Pre-Arrival Readiness, Repeat No-Show Source Check.
Compliance and Tax: Reason-Coded Voids and Refunds, Activity Log, Folio Reprint Log, Guest Data Retention, US Tax Report, Occupancy Tax Return Worksheet.

Left out on purpose: restaurant/F&B reports (there is no restaurant POS), banquets, unit-owner statements, profit and loss, balance sheet and payables (Ledger Desk does the books), and the India/Saudi tax reports (the US Tax Report and Occupancy Tax Worksheet replace them).
Tests: `hotel/test/reports.test.mjs` (35 checks on seeded numbers, the role rules, every report opening, and a 100-room, one-year speed test); it also runs at the end of `api.test.mjs`.

## Boxes to fix (red mark)
- `fixBox([[selector, message], ...], '#errBox', 'text')` (app.js) marks boxes red with a message under each, scrolls to the first and focuses it; changing the box removes the mark. Use it for any check that stops a save. Error text that appears in a window (`.err` inside `#modal`) is scrolled into view by itself.

## Cash, change and the payment page (Dec 4, 2026)
- Guarantee "Cash deposit" is stored as before but shown as "Cash" (`gtdTxt`). Cash at check-in: `cashBox` / `cashCalc` / `changeBox`; only the amount due is posted (`CA`), the rest is change. Post Payment = `payPage` (Transaction Detail). Departures CHECK OUT = `quickOut`.

## New release reaches every open screen
- Bump the `?v=` tag in index.html on every release: `verCheck()` (end of app.js) sees the new tag within 2 minutes and reloads the page (right away when nothing is open, after the open window is closed otherwise, at most 30 minutes).

## Rules worth knowing

- Money is kept in cents. Each tax is `round(amount × percent)`, per line.
- Inside a hotel: owner and manager can do everything; `desk` has no setup, no night audit, adjustments up to $200; `hk` only housekeeping.
- **Card numbers are never stored**: only the card type and last 4 digits. Cards are run on the card terminal.
- A new hotel starts from `starterConfig()` (hotel-core.js): blank (3 sample room types, no rooms, taxes at 0%) or the 55-room template.
- **The 20-second check** (`autoRefresh()` at the end of `hotel/app/app.js`): every 20 seconds the screen asks the server for the state and
  **draws itself again only when something really changed** (another computer, the night audit, a booking from the website). It compares
  the answer with what it has (`stateSig()`, everything except the server clock `at`). Before Dec 3 it redrew every time, and staff saw
  "the page refreshes on its own": the Tape Chart jumped back to its first room every 20 seconds, highlighted text was dropped, an open
  menu closed. When it does redraw the same screen, `render()` keeps the place of the boxes that scroll by themselves (`main .wrap`,
  `main .tside`: the Tape Chart, its side list, wide tables) as well as `<main>` itself.
  It does not run while a window (modal) is open, while the cursor is in a field, or while a **Setup page** or the **Online selling**
  screen is open (`holdsWork()`; Online selling's two plain lists, Booking requests and Channel bookings, are checked normally). Those
  pages load themselves again from the server when they are redrawn, so the refresh used to throw away work that was not saved yet (an
  added Cancellation Tiers line, a typed Stay Rules number, a checked Import Data file, typed Online booking settings) once the cursor
  left the field. The Setup home list is checked like any
  screen. The Card Terminal page is the exception: it is redrawn every time (it reads its own data, which is how a helper shows as
  "Connected"); it keeps typed, unsaved terminal rows through the redraw itself (`kKeepTyped()` in `card.js`; the "Wait for the terminal"
  seconds are not kept). A screen that reads data which is NOT in `/state` and must stay live needs its own refresh (it no longer gets a
  free redraw every 20 seconds). A new screen that keeps unsaved work outside a window must survive a redraw, or be added to the check
  in `autoRefresh()`.

## Online selling: booking page, channels, revenue rules (added Nov 28, 2026)

All of it is in **Manage > Channels** (and Manage > Booking Requests), and in a new **Online selling** group on the Setup home. The Home screen and the top bar look are unchanged.
Our own design and code; nothing was copied from any other program.

**Your own booking page** - `https://trivedipos.com/hotel/book/<hotel-slug>` (no sign-in; the slug is made from the hotel name, the master can change it).
Turn it on in Channels > Online booking. It is drawn on the server (good for Google: title, description, hotel markup), then `book.js` / `book.css` make it work on a phone.
Guest: dates, adults, children, rooms, promo code > rooms with photos, description, features, sleeps, the price for each night, taxes and the total > details > must tick the policy box
(cancellation and no-show text from Setup > Policies) > confirmation page and e-mail. **Payment is at the hotel. No card is ever asked for or kept.**
A link in the e-mail (`?m=...`) lets the guest look at the booking and cancel; it shows the fee first when the cancellation is inside the free time.
Two modes: **Confirm at once**, or **Ask first** (the guest sends a request; it waits in Manage > Booking Requests; Accept makes the reservation and e-mails the guest, Decline e-mails your note).
Bookings are normal reservations with source "Website". Against robots: a hidden box, a minimum fill-in time, and limits per connection (8 bookings, 60 searches, 10 cancels in a few minutes); the page has strict security headers.
Pictures are shrunk in the browser, checked on the server and kept inside the hotel's own data (40 pictures at most).

**Rates and availability (the grid)** - rooms left are always worked out (rooms - bookings - blocks - calendar holds + the overbooking allowance for the type), never typed.
A "typed" night can set the price, shortest/longest stay, no arrivals, no departures and stop-sell; a cap per channel limits what one channel is shown. The bulk editor changes a date range for chosen weekdays and room types.
**Weekly price (Dec 2026, for extended-stay hotels)** - each room type has a normal price a night AND an optional **weekly price a night** (Setup > Room Types and Rates, column "Weekly price / night"; empty = none).
The hotel-wide setting "Weekly price starts at a stay of N nights" (same page, default 7) says how long the stay must be. Rules:
- **Weekly billing is in complete blocks of N nights** (N = the setting, default 7). Only nights inside a completed block get the weekly price: the first floor(nights / N) x N nights of the stay. King normal 60.00, weekly 35.71: 6 nights = 6 x 60.00; 7 nights = 249.97; 10 nights = 7 x 35.71 + 3 x 60.00; 14 nights = 14 x 35.71.
- The weekly price **replaces the normal price** of the night, including a night that has its own Rates by Date line. After that the order below carries on as before: seasons, the rate plan's percent, the channel's markup, the promo code, the plan's lowest/highest price.
- A **rate typed on the reservation** ("Rate / night") and a price typed in the Channels grid still win over the weekly price. A group's or company's agreed rate also wins (as it already beat the normal price).
- The **longer-stay discount % is NOT taken off a weekly price** (it would stack two long-stay discounts). Types with no weekly price still get it.
- Where it shows: the booking page and the desk quote say "Weekly rate"; the desk's new-reservation room list shows "Weekly rate" next to the price, and the price note under the Rate box says so.
- **Rate lock / shortening or extending:** the price is worked out when the reservation is saved and kept night by night on the reservation (`wk` marks a stay priced with the weekly price). Changing the dates or the room type re-works it by the new stay length: a 6-night stay made 7 nights becomes weekly on all 7 nights; before check-in, a 7-night stay cut to 5 goes back to the normal price on every night.
- **Leaving in an unfinished week (owner decision, Dec 2026):** when a weekly-priced stay ends (check-out, or the dates are shortened while the guest is in house), every night after the last completed block is charged at the normal price. Nights still to come are simply priced normal. Nights **already charged** at the weekly price get the desk's confirmation first: "3 nights are in an unfinished week: they are charged at the daily rate. $Y.YY will be added. Continue?" (if the hotel keeps the "rate change" reason list the reason is asked too; no manager needed). Then **one extra room-charge line per night** is posted on the current business date: "Weekly rate not reached: night of <date> at normal rate" for (normal price - price posted), with the room's taxes the normal way. Original lines are never edited. Each night is adjusted only once. Under N nights = all nights normal; exactly 14 = all weekly.
  - **A typed rate is always kept:** no re-pricing at check-out, no automatic extension. A weekly stay that later gets a typed rate becomes a typed-rate stay (nights already charged stay as charged). Group and company rates and day-use are not adjusted either.
  - If the guest later **extends back** after extra lines were posted, nothing is refunded automatically; a manager can post an adjustment by hand.
- **Automatic extension (Setup > Room Types and Rates, "Extend weekly guests by another week automatically", default ON):** at the night audit, an in-house weekly-priced guest whose last night this is (departure = next business date, not checked out) is extended by N more nights, **same room, same price per night they had** (even if the type's weekly price changed since). History line: "Weekly stay extended to <date> (auto)". If the room is booked next (a reservation, or a block), nobody is moved: the stay is left, the audit report lists "Weekly guest due out \u2014 room is booked next", Home shows the same red line, and the desk decides. Only stays priced weekly are extended; a guest who leaves the next morning after an auto-extension is billed for the nights stayed, with the unfinished-week rule above. On the reservation: "Weekly stay \u2014 week 2 of 2, next auto-extend <date>".

**Short-stay price and card price (Dec 3, 2026; both OFF unless the hotel turns them on in Setup > Room Types and Rates)** - asked for by a hotel that sells a daily price, a 4-day price and a weekly price, each with a higher price for credit cards. A hotel that leaves both settings at 0 gets exactly the prices it had before.
- **Short-stay price ("4-night price")**: the setting "Short-stay price starts at a stay of N nights" (`config.midNights`, 0 = not used, must be fewer nights than the weekly price) adds a column "N-night price (per night)" to the room types (`mid` on the type).
  - Rule: weekly blocks first, exactly as above. The nights that are left (all nights when the weekly price does not apply) get the short-stay price for **every** one of them when there are at least N. With weekly at 7 and N = 4: 3 nights = normal; 4, 5, 6 nights = every night at the 4-night price; 7 = weekly; 10 = 7 weekly + 3 normal; 11 = 7 weekly + 4 at the 4-night price.
  - Like the weekly price it replaces the normal price, also on a night with a Rates by Date line (a weekend line does not raise a 4-night stay). A typed rate, a group rate and a company rate are never changed. The longer-stay discount % is not taken off it.
  - `r.sp` marks a stay with short-stay nights. `r.wk` still means a weekly stay only: no weekly extra-guest fee, no automatic extension and no place on the weekly-due list for a 4-night stay.
  - **Stay ends too short** (check-out early, or the dates are shortened while in house): the nights already charged go to the price the real length earns: weekly -> short-stay price (when long enough) or normal; short-stay -> normal. Same mechanics as the weekly rule: the desk confirms ("2 nights were charged at a price this stay no longer earns, because it is shorter now ..."), then one extra room-charge line per night ("Stay is shorter: night of <date> at the 4-night price" / "at normal rate"), never a refund, original lines never touched, each night adjusted once. A hotel that does not use the short-stay price keeps the old "Weekly rate not reached" words.
  - **Stay gets longer** (3 nights extended to 5): the nights not yet charged are re-priced; nights already charged stay as charged.
- **Card price**: the setting "Card price: add P % to the room price when the guest pays by card" (`config.cardPct`, 0 to 10, 0 = not used). When "Pays with" on the reservation is **Card**, every automatically priced night (normal, Rates by Date, short-stay, weekly) is the cash price plus P percent, rounded to the cent (46.74 -> 48.61 at 4%). It is in the room price itself: no separate fee line.
  - Never for a typed rate, a group rate, a company rate or day use. Quotes on the public booking page and for booking sites stay cash prices, and a booking that came from a site or a booking channel is not re-priced.
  - It is the last step when the nights are priced. Changing "Pays with" to Card or away from it re-prices the nights **not yet charged**; nights already charged never change. `r.cardNights` lists the nights that carry the card price, so a stay that ends too short is compared with the card version of its new price.
  - Screens: the walk-in and reservation screens show the higher price as soon as "Pays with" is Card, with the note "Card price (+4%)".
- Code: `shortNight`, `cardUp`, `rateFor` in `cloud/src/hotel-core.js` (the screen's copy with the same names is in `hotel/app/app.js`), `weeklyPlan` / `weeklyFix` in `cloud/src/hotel-rulesrun.js`. Tests: `hotel/test/pricing.test.mjs`.
- The channel price feed and the Rates grid have no stay length, so they show the **normal** price (a channel can't know how long the guest stays). The "rate far from the standard rate" report compares each night with the price for that stay length.
- The weekly price and the N-nights setting are part of the hotel's setup, so they are in the backup and restore (`hotel-backup.json`, `settings.json`) and in `room_types.csv` (column "Weekly rate per night (from N nights)").
- Code: `weeklyApplies()` / `rateFor(c, type, d, nights)` in `cloud/src/hotel-core.js`; `nightBase()` / `offer()` in `cloud/src/hotel-ari.js`; the desk's matching copy is `weeklyOn()` / `rateFor()` / `quote()` in `hotel/app/app.js`. Tests: `hotel/test/weekly.test.mjs`.

Price order for a night: typed price, else the normal price (room type, Rates by Date) > seasons > the rate plan's percent > the channel's markup > longer-stay discount > promo code, and last the plan's lowest/highest price.

**Revenue rules** (Online booking tab): seasons, rate plans (Best Available Rate, non-refundable, ...) with a lowest and highest price, longer-stay discounts, promo codes and vouchers,
an overbooking allowance per room type (default 0), day-use rooms (a few hours for a percent of the night; no night is used; checked in and out the same day), travel agents with a commission % and a booking code
(the commission is saved on the reservation, and can be put on or taken off any reservation). The price a guest saw is kept on the reservation (rate lock).
Cancellation and no-show **fees** (Setup > Policies: the first night, a percent, or a fixed amount) are posted to the folio automatically; a non-refundable rate keeps the whole stay; a manager can waive a fee.

**Channels: Expedia, Booking.com, Agoda** - each has its own file (`cloud/src/hotel-ota-*.js`). For each: a settings form (hotel ID, user name, password; passwords stay on the server and are never shown again),
the match between your room types and rates and theirs, a price markup, their commission %, a message builder (our availability/price changes become their XML), a reader for their booking messages
(source, their number, commission, and for a virtual card only the type and last 4 digits), a **Preview** button (shows the exact message, with secrets hidden) and **Test a sample booking** (reads a pasted message, changes nothing).
Changes to rooms, rates, blocks and bookings are put in a waiting list (`chq`) so only changed dates are sent. **Real sending is OFF**: each channel only lets a hotel's software talk to it after the channel's
connectivity partner approval, so the adapters have no "approved" switch and the send and fetch steps refuse ("needs connectivity partner approval from ..."). When approval comes, the work left is: get the real end-point
addresses and credentials from the channel, set `approved: true` in that adapter, and pass a transport that signs and posts the messages. A hidden "Test channel" adapter (tests only) proves the whole loop: push, pull, import, acknowledge.
The sample messages in the tests were written from the channels' public documentation and must be checked against the real ones during certification.

**Calendar links (iCal)** - a small extra. Each room type (and each room) has a secret link `/hotel/ical/<hotelId>/<token>.ics` that shows only nights that cannot be sold (no guest names); "Make a new link" kills the old one.
You can add other sites' calendar links: their booked nights become **holds** that block those rooms, and are released when they disappear from the calendar. A failed read never releases anything.
Links must be `https://` with a real site name. They are read by a Worker timer **every 15 minutes** (`[triggers] crons` in `cloud/wrangler.toml`; the Worker's `scheduled` handler in `index.js`), or with "Read now".
Double bookings (a hold over a booking, or more booked than rooms) are listed on the Calendar links tab.

**Tests** - `api.test.mjs` covers the availability and restriction maths, the bulk editor, the booking page and its limits, seasons / plans / discounts / promo codes, overbooking, iCal read/write and the hold lifecycle,
the three channel message builders and readers (card numbers must never reach the database), the queue, the Test channel, booking-engine bookings, requests, fees, agents and day use. `ui.test.mjs` runs the Channels screens and a phone-size booking.

## Online pre-check-in, backup and restore, import from another system (added Nov 28, 2026)

Code: `cloud/src/hotel-precheck.js`, `hotel-backup.js`, `hotel-import.js`, `hotel-csv.js` (CSV reader/writer and a store-only ZIP writer); screens in `app/extra.js` (desk side) and the end of `app/book.js` (guest page). Tests: `test/extra.test.mjs` (also run at the end of `api.test.mjs`) and three steps in `ui.test.mjs`.

### Online pre-check-in
- Every reservation can have a **secret link** `https://trivedipos.com/hotel/book/<hotel>?pc=<24 hex letters>` (`res.pcToken`, made on first use, not guessable). It is put in the website booking confirmation, the desk's "E-mail Confirmation" and the before-arrival e-mail (Setup > Guest Information > "E-mail guests before they arrive"), and the desk can **Send Pre-Check-In Link** (asks for the e-mail), **Copy Pre-Check-In Link** (for a text message) or make a new link that kills the old one (`pcSend` with `renew`). All three are on the reservation window's action list.
- The page is the booking page's look (hotel colour, logo, phone-first), no hero text. It shows the stay (no money), and asks: name, phone, e-mail, home address, about what time they arrive, vehicle and plate, adults and children (never more than the room allows), requests, a photo of the ID (optional), a **drawn signature** (canvas, PNG), and a box to accept the hotel policies. It works even when online booking is switched off. Coming back later with the same link shows what was sent and lets the guest change it until they arrive.
- **What lands where**: name, phone, e-mail, address, vehicle, adults, children go on the reservation; arrival time and requests go into `requests` ("Arrival: 6 PM to 9 PM. ..."); `res.pc = {at, n, eta, idPhoto, sig, ...}` says what was done; a History line "Guest completed online pre-check-in" lists what changed. The guest cannot change dates, room, rate, status or anything with money, and gets a thank-you e-mail. The pictures are in their own table `pcfiles(res, kind id|sig)` and are never in the reservation or the screens' state.
- **The desk** sees a green **Pre-checked in** badge on the Arrivals list (Guest column), in Find and in the reservation window title; "Pre-Check-In Details" shows time, arrival, vehicle, guests and the two pictures (looking at the ID is written in View Changes; each picture can be removed). Check-in shows a "Pre-checked in online" note first. The **registration card prints the signature**. A signature on file counts as "Registration card signed" in Check-In Rules, an ID photo counts as "ID scanned or typed".
- **Rules** (Setup > Guests > Online Pre-Check-In, `rules.precheck`): on/off, link opens N days before arrival (default 30; 0 = any time), ID photo off / optional / required (default **off**), ask for signature, vehicle, address, words at the top.
- **Safety**: link expires after the departure date (and is closed for cancelled, no-show, checked-in and checked-out stays; 410 with a plain sentence); wrong, odd or other-hotel links all answer the same 404; 12 wrong links in 15 minutes from one address blocks that address (429); 15 saves per 15 minutes per address and 25 per hour per reservation; a hidden "website" box catches robots. Pictures: JPEG/PNG/WebP only, magic bytes checked, ID at most 800 KB, signature a PNG of at most 150 KB (the phone makes the ID smaller before sending), and the page only sends the secret in the request, never in a URL it logs.
- **ID privacy** follows Setup > Privacy and Data > Guest ID number: kept, removed at check-out, or removed N days after check-out; always removed when the stay is cancelled or a no show; everything removed when the stay's guest details are erased. The timer (once a day, job `pictures`) does the clean-up and writes "ID photo removed (why)" on the reservation; check-out removes it at once under "remove at check-out". The signature stays for the registration card.

### Backup and restore of one hotel (Setup > People > Backup and Restore)
- **Download all hotel data** (owner and master only) makes `<Hotel>-backup-<date>.zip` (a plain store-only zip made on the server, sent as base64): `README.txt`, `hotel-backup.json` (everything, to restore from), `settings.json`, and CSVs: rooms, room_types, rates_by_date, rates_and_restrictions, taxes, posting_codes, reservations, guests, guest_profiles, folio_lines, payments, companies, company_ledger, groups, members, history_reservations, history_activity_log, history_settings_changes, night_audits. The JSON holds every table of the hotel (`TABLES` in `hotel-backup.js`), so a table added later must be added to that list to be backed up.
- **Never in it**: card numbers (the system stores only type + last 4; any 13-19 digit number that passes the card check is masked in free text, on the way out and on the way in), logins and passwords (they belong to the website), manager PINs, channel and e-mail passwords, calendar-link secrets (`SECRET_KV`), ID photos, the nightly copies themselves. Signatures are in.
- **Restore from backup** (master only, shown only while the hotel is **empty**: no reservations, folios, companies, groups, members, profiles, blocks, audits, work orders, requests, lost and found, do-not-rent): choose the .zip or `hotel-backup.json`; the browser reads the zip, the server checks everything (format, version, unknown tables or columns, reservations match their records, folio lines belong to a reservation, no secret keys) and the screen shows the counts; "Restore now" puts it back. It replaces the starter setup with the backup's; logins stay. If anything fails half way the hotel is emptied again. Ops `restorePreview` / `restoreRun` (the web server accepts a body up to 40 MB for these only; everything else stays at 2 MB). Confirmation numbers carry on from where the backup stopped.
- **Nightly copy** (Setup > Privacy and Data > "Keep a nightly copy of all hotel data", default on): after 3 AM hotel time the 15-minute timer saves the same JSON (without room photos) into the hotel's own storage (`backups`, in 400,000-character parts, because one stored row may not pass 2 MB), keeps the last **14** days and the owner can download any day as a zip. It costs one read of the hotel's tables a night; a very large hotel may want it off.

### Import from another system (Setup > Hotel Settings > Import Data; owner and managers)
- Four steps: choose what (Guests, Future reservations, Companies), where the file came from (Generic, Cloudbeds-style, eZee-style, choiceADVANTAGE-style arrivals list) and the CSV; **match columns** (every field has a drop-down of the file's columns, auto-matched from the preset and common words; the preset names are plausible guesses, not copies of those systems' real files, and the person can always change the match); **check** (counts of ready / skipped / problems, a list of every problem by row, the first rows as they will be saved); **import** and **Undo this import**. Nothing is saved before step 4. Ops `importHeaders`, `importPreview`, `importRun`, `importUndo`; the whole CSV text travels in each request (at most 5,000 guests, 1,000 reservations or 2,000 companies a time).
- **Problems found**: dates that cannot be read (ISO, 5/6/2027, 5/6/27, 6-May-2027, May 6, 2027; month-first or day-first is a choice), departure before arrival, arrival already past (skipped: only future reservations), cancelled / checked-out / in-house statuses (skipped), missing names or confirmation numbers, bad e-mail addresses (left out, row kept), **unknown room types** (the screen asks which of ours each one is; names like "Deluxe King" are matched to "King" by themselves), no room left (error; "import even when full" overbooks on purpose), **duplicates** (same e-mail, same name and phone, same old confirmation number or company name; skipped unless "skip duplicates" is turned off).
- **Where it lands**: reservations are normal reservations (`source` from the file or "Import", guarantee "Imported" so the 6 PM release never cancels them; `rate` from the rate column, or worked out from a total with a warning), with the other system's confirmation number in `res.oldConf` ("Old Confirmation #" in the reservation window, the Find box finds it, the Reservations CSV has a column) and `res.importId`. Companies go to Companies (`oldId`). **Guest profiles** go to their own table `profiles` and are found by the Find box under "Guest profiles from an import" with a **New reservation** button that fills the guest in.
- **Undo** removes what the import added and nobody has used: a reservation that is still "reserved" with no charges is deleted; a checked-in, cancelled or charged one is kept and listed with why; a company a reservation uses or that has a balance is kept; profiles are removed. An import can be undone once.

## AI Check-in (added Dec 2, 2026; branch `hotel-ai-checkin`, NOT released)

The desk (best on a phone) takes a photo of the guest's ID, says or types what the guest wants ("King for a week", "king suite 2 weeks 2 adults", "NQQ 3 nights"), and the owner's AI PC reads both. A **card** appears for a person to check; nothing is saved until they press **Check in now** or **Save for the desk**. Code: `cloud/src/hotel-ai.js`, screens `app/aicheckin.js`, internal path in `cloud/src/pos.js`.
- **Who**: owner, manager, front desk, night auditor (and the seller's master login). Housekeeping and the supervisor get 403 on everything (reading, price, saving, looking at an ID).
- **Where**: a "📷 AI Check-in" button on Home, and **Create > AI Check-in (photo of ID)**. The phone camera opens (`<input capture=environment>`); on a computer it is a file upload. The browser shrinks the picture to 1600 px JPEG before sending.
- **The AI path (no change to the AI PC program).** Hotel Desk > `viaLedger()` > Ledger Desk object `/api/pos/internal/hotel-ai` (refused from the internet like the other `/api/pos/internal/*`) > the AI PC's EXISTING jobs: picture = `/api/ai/pdfstudio/scan` task `extract` (qwen2.5vl; needs the AI PC program from Dec 1, which announces `pdfstudioScan`), sentence = `/api/ai/ask` (qwen3.5:9b). 30 requests a minute per hotel (in the Ledger object, and 30 a minute in the hotel itself). No AI PC connected: "The AI PC is off. Check in the usual way." and a button to the normal Walk-In.
- **Reading the ID**: the picture job returns label/value fields; `mapId()` picks name, address, city/state/zip, ID number, expiry, ID type. The **date of birth** is read too (labels like date of birth, DOB, born; a "place of birth" is ignored) and kept on the reservation as `dob` (YYYY-MM-DD, real past date, 1900 or later; the desk can also type or clear it in the reservation and walk-in forms). Plain age, sex, height, weight, eyes, hair, donor, veteran, race and organ fields are dropped on the spot. **Minimum age**: Setup > Check-In Rules > "Youngest guest who may check in (years)" (`rules.checkin.minAge`, default 21, 0 = no check). When a reservation has a `dob` and the guest's age on the business date is below it, check-in stops with a manager question (guard key `underAge`; a manager PIN or a manager/owner login allows it). No date of birth = no check. The date of birth is in the reservations CSV backup and is erased with the guest ID (check-out rule and old-stay erase). The sentence is sent to the text model with only the room-type list; its answer is checked strictly (`checkIntent`): room type must be a code or name of this hotel, nights 1 to 365, adults 1 to 20. A plain-rule reading of the sentence (`localIntent`) covers a bad or missing AI answer. An unknown type is never guessed: the card asks.
- **The card** (`/ai/plan`, asked again whenever the desk changes type, room, nights, adults or rate): free rooms of the type (no stay, no block, no calendar hold, nobody still in it), best first (Ready, Clean, Dirty; "rent last" at the end), the rate from `rateFor` (the weekly price shows "Weekly rate"; a typed rate wins), tax from the Room Charge tax codes, total. Guest boxes are marked "read by AI". Extra-person fees are not in the card total.
- **Check in now** = the Walk-In steps (`resSave` + `checkIn`, the hotel's rules and questions apply, nothing is left half done). **Save for the desk** = a reservation for today with the room, NOT checked in, `res.aiReady = true` (green "Ready at desk (AI)" on Arrivals, Find, the reservation and a list on Home). Check in or cancelling removes the flag. Payment stays the normal folio step; no card number is read or kept.
- **ID photo kept**: table `pcfiles`, kind `aiid` (apart from the guest's own online photo, kind `id`), one per reservation, JPEG up to 800 KB (a Durable Object row holds 2 MB, so no chunks are needed). `res.aiId = true`. The reservation has an **ID on file** button; the guest-history banner links to the latest one. Only owner, manager, desk, night and master can view; **every view** is written to the reservation history and the hotel log (who, when). Delete button on the viewer.
- **Retention**: Setup > Privacy and Data > "Delete ID photos after check-out (days)" (`rules.privacy.aiIdDays`, 0 = keep for ever, the default). Counted from the check-out date. A cancelled stay loses its photo at once; erased guests lose it too. Runs with the daily timer, at every check-out and at the night audit (`pcCleanup`).
- **ID photo on every reservation (branch `hotel-id-photo`, NOT released)**: the reservation window and wizard step 3 have an "ID photo" box (desk / night / manager / owner): Take / add (camera, shrunk to JPEG in the browser, read as a data: URL), View (logged), Replace, Remove (manager / owner only). Server op `idPhotoSave {id, image}` (`hotel-precheck.js`) stores the SAME kind `aiid` (`r.aiId = true`, history "ID photo added/replaced by <user>", log without the picture, same `picture()` checks, JPEG only), so viewing, log, retention (`aiIdDays`), backup and cancel rules are the AI Check-in ones. In the wizard the photo waits in `ED.idPending` and is sent right after the reservation is saved. Repeat guests: "ID on file from <date> - View" (`idRes`/`idOn`). Small "ID" badge on the Guest column of the list screens.
- **Housekeeping may look (Setup > Privacy and Data > `hkSeeId`, default OFF)**: roles `hk` / `hks` may VIEW (never add, replace, remove) the `aiid` photo of a guest who is IN HOUSE, enforced in `pcFileGet` (`/pcfile` lets housekeeping through only for kind `aiid`); every look is written as "Looked at the ID photo (housekeeping)". The Housekeeping screen (cards and table) shows a "Guest ID" button on occupied rooms that have a photo, opening it with the guest's name.
- **Backup**: the owner's download (`hotel-backup.json`) includes the `aiid` photos, newest first, up to 30 MB (`ID_BACKUP_MAX`; the file says `idPhotosLeftOut` if more were cut) so it can still be restored (restore accepts 40 MB). The 14 nightly copies leave the photos out. Restore brings them back. The guest's own online ID photos are still not in backups.
- **Logs**: each AI call is written in the hotel log (who, what kind) and in Ledger Desk's log (hotel id, kind). The picture is never in any log or history.
- Tests: `hotel/test/aicheckin.test.mjs` (stand-in AI PC, 18 checks; also run by api.test.mjs), `cloud/test/hotel-ai.test.mjs` (the internal path with a fake AI PC on the real WebSocket: `node --import ./cloud/test/hooks.mjs --test cloud/test/hotel-ai.test.mjs`), one UI step in `ui.test.mjs` (the dev server `hotel/test/server.mjs` has a stand-in AI; `PORT=` env picks another port).
- **Needs the real AI PC to verify**: that the generic "extract fields" job reads a real license well enough (labels vary), that qwen3.5 answers the JSON request, timings (picture job allows 100 s). If it reads badly, add a dedicated `/api/ai/id` job to `ledger-desk-ai.js` (backward compatible) and point `viaLedger` at it.

## Ask Hotel Desk (added Dec 2, 2026; branch `hotel-ai-checkin`, NOT released)

A round blue **Ask** button on every screen (not on the sign-in page, not for housekeeping) opens a small chat box. Type a question in plain words ("Who was in room 155 in December?", "Who checked out yesterday?", "Guests with a balance", "Customers who stayed from Dec 1 to Dec 15", "Run the night audit report for Dec 1"). The answer is a list of stays (tap one to open the reservation) or a table.
- **Safe design**: the AI PC (same text job AI Check-in uses, through `viaLedger`) only turns the sentence into ONE request from the fixed list `TOOLS` in `cloud/src/hotel-assist.js`: `find_stays`, `find_guests`, `day_list`, `balances`, `hotel_numbers`, `run_report`. The AI sees only the question, today's date, the tool list and the names of the reports that person may open: never guest data, never the answer. The website checks every parameter (dates, status words, report id must be on the person's own list), runs the lookup itself on this hotel's own database (read only; the AI never writes SQL; nothing can be changed from the chat) and builds the table and the one-line summary itself, so a number always comes from the data.
- **Roles**: route `/assist/ask` needs a desk-level login (housekeeping and supervisor get 403). Reports go through the same `RP.run` as the Reports screen, so "voids" or "night audit" are refused for a login that may not open them. A login only ever reaches its own hotel's database (one Durable Object per hotel).
- **No card data**: only the named fields leave the database (stay fields, no card fields), and `scrub()` blanks any run of 13 to 19 digits in everything sent back.
- **Logging**: every question is written in the hotel log ("Ask Hotel Desk" + who + the text) and the tool used. Limit: 20 questions a minute per person (`ai:assist:<name>`), plus the AI PC path's 30 a minute per hotel.
- **AI PC off**: "The AI PC is off, so I cannot answer questions now. Use Find and Reports in the menu for now." The lookups are not run without the AI PC (no guessing).
- **Not done on purpose**: no actions from the chat (check-in stays in AI Check-in), no follow-up questions that remember the last answer, no second AI call to word the answer.
- Files: `cloud/src/hotel-assist.js`, `hotel/app/assistant.js` (all buttons use `data-as`), CSS at the end of `style.css`, tests `hotel/test/assist.test.mjs` (11 checks, also run by api.test.mjs) and one step in `ui.test.mjs`.
- **Needs the real AI PC to verify**: that qwen3.5 returns the JSON for real sentences (dates such as "last week" are worked out by the model from `TODAY`, then checked by the website).

## AI that gets better with use, without training on guest data (added Dec 2, 2026; branch `hotel-ai-learn`, NOT released)

No model is trained on anything. Two loops keep only **counts and masked words**, per hotel, and people use them to improve the program. Files: `cloud/src/hotel-learn.js` (all of it), `cloud/src/hotel-ai-hints.js` (the small table people edit), `hotel/app/ailearn.js` (owner screen, buttons use `data-al`). Tables `asklog` and `aireads` (created in `hotel-core.js`), deleted after 180 days, NOT in the backup.
- **What staff asked** (Ask Hotel Desk). Each question is kept after it is dealt with: role, business date, the question text, a "same question" key, the lookup the AI chose (or none), its checked parameters, the outcome (`answered`, `empty`, `none` = no lookup matched, `problem`, `ai_off`, `error`), the number of rows, and the thumbs. **The answer is never kept.** Masking before storing (`maskText`): phone-like groups and every run of 4 or more digits become `[#]` (so also years, confirmation numbers, ID and card numbers), e-mail addresses become `[email]`, and every word that is a first or last name of a guest, profile or member of THIS hotel becomes `[name]` (so common words that are also names get masked: that is on purpose). Words the AI put in `guest`, `company`, `name`, `phone`, `email`, `q` are stored only as `[given]`. The same key groups questions (`normText`: lower case, `#` for numbers and names, filler words dropped, words sorted).
- **Thumbs**: every answer from the chat has "Was this helpful?" with 👍 / 👎; 👎 opens one optional line "What did you want?" (masked the same way, kept only with a 👎). `POST /assist/vote {id, vote: 1|-1, want}`, same roles as asking, an answer can be rated for 3 days.
- **Owner screen**: Setup > People > "AI: what staff asked and how well IDs are read" (owner and managers; route `GET /ailearn`, 403 for everyone else). Last 30 or 90 days. Top unanswered / empty / 👎 questions grouped, with count, last asked, what happened, what they wanted; plus which lookups are used. "The AI PC was off" is counted but is not listed as a missing lookup. Use it to decide which lookup to add next.
- **New lookups** (all read only, same checks as the first six: fixed tool names, server-checked params, desk-level roles, `scrub()` for 13 to 19 digit runs): `housekeeping` (dirty, clean, ready rooms; rooms out of order today; who marked rooms clean on a day, from `hklog`), `dnr_search` (by name; shows name, reason type, reason, date and hotel, NEVER the ID number, birth date or phone; refused when Setup > modules has Do Not Rent off), `weekly_due` (weekly guests in house ending in the next 1 to 14 days, with a note when the room is booked next so they could not be extended), `revenue_by_type` (posted room charges per room type: nights, revenue, average rate). Room history already works with `find_stays` (room + dates), so nothing was added for it.
- **What the AI misread** (AI Check-in). When the desk saves an AI card (`aiCheckIn` with `read: true` and `corr`), the card sends ONLY: the issuing state, the ID type, which of the 9 boxes the AI filled (`last, first, addr1, city, state, zip, guestId, dob, expires`) and which of those the person changed. The server keeps only names from that list (`recordRead`), never a value and never the picture. A refused save or a non-AI save counts nothing. The issuing state comes from a labelled field ("Issuing State"), else the state named in the ID title, else the address state (`mapId().issuer`); passports have none (`??`).
- **How well the AI reads IDs** (same owner screen): % of boxes left as the AI wrote them, all IDs and per state and ID type, 30 and 90 days; cells at 30% wrong or more are shaded.
- **Yellow "check this"**: when a state has a box wrong in 30% or more of its **last 10 reads** (needs at least 3 reads where that box was filled and at least 2 wrong ones, so one slip is not a trend), the next AI card for that state shows that box yellow with "check this" (`out.check` from `/ai/read`) and the state's hint sentences. Numbers are in `FLAG_*` at the top of `hotel-learn.js`.
- **Hints** (`hotel-ai-hints.js`): `GENERAL` sentences (where the numbered boxes 1, 2, 3, 4a, 4b, 4d, 8 are on most US licenses) and `STATES` (two-letter code, then box, then sentence; only Kentucky ZIP and license number so far, from the owner's example, not checked against a real card). They hold no guest data. They are sent with the picture as `hint` (general + the hotel's own state + any state with a yellow box, at most 900 characters; `viaLedger` > `pos.js` > the AI PC's picture job). **The AI PC program `ledger/ai-pc/ledger-desk-ai.js` was changed** to add `hint` to its prompt, so it must be copied to the AI PC by hand (an old AI PC just ignores the extra word; the yellow boxes and the tip on the card work without it). Add a line to `STATES` when the screen shows a state going wrong.
- **Privacy page** (`cloud/site/hotel-privacy.html`, section 5): new "Improving the AI features" paragraph.
- Tests: `hotel/test/ailearn.test.mjs` (20 checks, also run by api.test.mjs); UI steps in `ui.test.mjs` (thumbs, the owner screen, the yellow box after three corrections).
- **Not done / uncertain**: the real AI PC was not available (the stand-in returns made-up answers), so whether the extra `hint` improves real reads is unproven. Rates for rating an old answer and the 180-day clean-up are plain numbers in `hotel-learn.js`. The counts are not in the backup and are not shared between a hotel owner's hotels.

## Learning Center: where staff get stuck, what guests ask (added Dec 9, 2026)

Setup > "Learning Center" (was "AI: what staff asked and how well IDs are read"; same page `ailearn`, owner and managers) now starts with two more cards, then the two AI cards as before.
- **Where staff get stuck**: the screens send `POST /ux {ev: [[kind, place, msg, n]]}` once a minute (and when the tab is hidden): `err` = a red message (`fixBox`) or a red toast, with the place (`uxPlace()`: "Walk-In step 2", "Guest Folio", the screen name); `cancel` = a New Reservation / Walk-In closed before booking (Cancel, Escape, HOME, browser Back: `uxWizQuit()`); `back` = BACK in the wizard; `screen` = a screen opened (`render()`). Server: `recordUx` in `cloud/src/hotel-learn.js`, table `uxlog` (one row per business day + kind + place + message, with a count; no user, no `at`), messages masked with `maskText`, any login, 20 posts a minute, deleted after 180 days, not in the backup.
- **What guests ask / What staff talk about**: read at report time from `gmsgs` (dir `in`) and `chat` (not deleted), masked with `maskText` and grouped with `normText`, top 25. Nothing is copied. `nameWords()` now also masks Staff Chat sender names and the guest names on message threads (`gthreads.guest`).
- **Store POS sales** (card at the top, Dec 9): Store POS 1.21+ on the store PC sends daily totals once an hour (`dayTotals` in `source/app/main.js`: sales, amount, refunds, tax, discounts, payment types, sales per hour, per category, 10 best sellers; never a customer, card digit, cashier or single sale; switch "Send daily sales totals to my account" in Settings, Trivedi account, `cfg.cloud.shareTotals`). The website keeps them in Ledger Desk's table `pos_daily` (`/api/pos/device/totals` with the store PC's device token, `cleanDay()` keeps only known fields, 400 days). `/ailearn` returns task `posTotals`; `hotel.js` asks Ledger Desk `/api/pos/internal/store-totals?email=` with the login's e-mail and gets the stores that e-mail owns or manages (nothing for anyone else). Tests: `cloud/test/accounts.test.mjs` (totals), `ailearn.test.mjs` (only the matching e-mail).
- **Guest replies** (Dec 9): Guest Messages has **Suggest reply (AI)** (`/gm/suggest`, `cloud/src/hotel-reply.js`): the last 6 messages and `hotelFacts()` go to the AI PC job `/api/ai/reply` (via `pos.js` hotel-ai kind `reply`; an older AI PC program answers "needs its program updated"), the draft fills the reply box, nothing is sent or kept. Training: `exportReplies()` gives masked guest message -> desk reply pairs (rules at the top of hotel-reply.js) to the AI PC (`ledger.js` train-export kind `replies`, own once-a-minute limit), skill D "Guest replies" in `ai-train`. Hotel switch: Setup > Privacy and Data, "Let the AI learn from guest messages" (`rules.privacy.aiLearnMsgs`). Privacy page updated. Tests: `ailearn.test.mjs`, `cloud/test/ai-train.test.mjs`, `hotel-ai.test.mjs`, `ai-pc.test.mjs`, `ai-train/tests` (GuestReplies).
- Not possible: our Claude chats (no connection; HANDOFF.md is the record).

## Android app and the Phone screens (added Dec 2, 2026; branch `hotel-android`, NOT released)

- **The app**: `android-hotel/` (plain Java WebView, package `com.trivedipos.hoteldesk`). Staff download it at `trivedipos.com/hotel/app` (the website streams `HotelDesk.apk` from the GitHub release
  `hoteldesk-android-latest`, route in `cloud/src/index.js`; `/hotel/app/latest.json` gives the version). Link "Get the Android app" is on the sign-in page and in the user menu (hidden inside the app).
  Everything about the app and the `window.HotelAndroid` calls is in `android-hotel/README.md`.
- **Phone screens** (`hotel/app/phone.js`, styles at the end of `style.css`): big buttons - AI Check-in, Walk-in, Check out, Scan ID, Arrivals, In house, Find guest, Ask. On by default inside the app;
  on a phone-size browser (600 px or less) the normal Home shows "Use the simple Phone screen". The user menu has "Phone screen (simple)", and the phone Menu has "Full Hotel Desk". The choice is kept in localStorage `hd_screen` (`phone` / `full`).
  Since Dec 8, 2026: inside the app the full screens also show a "📱 Simple screen" button in the top bar (`phBackBtn`), and the phone screens have the hotel switch
  (master: "◀ Hotels" in the top bar and "◀ All hotels" in Menu; a login in 2+ hotels: "⇄" and a "Switch hotel" list in Menu, `phHotelItems`).
  A Hotel Desk sign-in with the Trivedi password also unlocks the Ledger Desk books key for that window (`V.keepKey` in `trivediIn`), so Ledger Desk from the Apps button opens without the password.
  `app.js` only has small hooks: `paint()` hands over to `phPaint()` when `phOn()`, the sign-in saves the session (`phSaveSession`), Sign out clears it, the user menu gets `phMenuItems()`.
  Housekeeping logins and the master account never get the phone screens.
- **Check out** (phone): lists "Leaving today" and "Staying longer"; the button uses the same `checkOut` op as the reservation window (balance question for managers, folio opens if a balance is blocking).
- **Scan ID**: in the app `HotelAndroid.scanId()` opens Google's code scanner; the text comes back to `window.hotelAndroidScan(text, error)`, goes through `parseLicense()`, and for the phone home's Scan ID a new walk-in opens and `scanFill()` puts the guest on it (pick the room, then the guest step is already filled).
  The Scan ID button inside any reservation uses the app scanner too (a browser still gets the barcode-gun box).
- **Stay signed in / lock**: the app keeps only the `hd_s` session cookie (never the password); the lock is optional (user menu: "Lock the app with fingerprint / face").
- Test: `hotel/test/ui.test.mjs` step "Android app phone screens" uses a stand-in `window.HotelAndroid`; `cloud/test/hotel-app.test.mjs` tests the download route.

## Card terminal: PAX A35 (processor Kurv) (added Dec 2, 2026; branch `hotel-pax`, NOT released, not tested with a real terminal)

Hotel Desk can take a card payment on the PAX A35 (BroadPOS, POSLink over TCP, port 10009) from the front-desk PC (Chrome) and from the Android app. The terminal lives on the hotel Wi-Fi, so the website never talks to it:
- **PC:** the **Hotel Desk Card Helper** (`hotel-cardhelper/`, README there in plain words) runs on the front-desk PC, keeps ONE outbound websocket to `trivedipos.com/hotel/cardhelper/ws` and talks TCP to the terminal. Download: `/hotel/cardhelper` (streams `HotelDeskCardHelper.exe` from the release `hotel-cardhelper-latest`, built by `.github/workflows/hotel-cardhelper.yml`); `/hotel/cardhelper/node` the zip for Node.js; `/hotel/cardhelper/latest.json` the version.
- **Android app:** the app opens the TCP connection itself (`android-hotel/.../PaxLink.java`, bridge calls `cardSale` ... in `android-hotel/README.md`). Inside the app the page uses the app; everywhere else the helper. The iPhone/iPad app has no card calls: it uses the helper like a browser.
- **Driver:** `terminal/poslink.js` is the one JavaScript copy (the helper uses it). Store POS keeps its own older copy on branch `card-terminal` (`source/app/terminal.js`): unify them later (Store POS would `require` the shared file). `PaxLink.java` is the Java twin: keep the two in step. The PAX spec is licensed: never copy its text here.
- **Rules (same in both):** a money request (sale, refund, void) is NEVER sent twice, except when the terminal says NAK (it started nothing). No ACK / timeout / dropped link: send Cancel (A14) on a new connection, then up to 3 look-ups by ECR reference (R02), else the result is **unknown**. Defaults: TCP, port 10009, protocol 1.28 (set per terminal), wait 300 s (Setup).
- **What leaves the helper / app:** only `status` (approved, partial, declined, cancelled, unknown, error; test/batch/cancel: ok), amount approved, brand, last 4, entry mode, authorization code, terminal transaction number, ECR reference, plus a short message. `toHotelResult()` in `terminal/poslink.js` drops everything else, and `hotel-card.js` cleans it again. Never a full card number, track data or PIN, and no such column exists.

**Server (`cloud/src/hotel-card.js`):** table `cardtx` (one row per request, key = ECR reference `H<folio id><6 random>`, at most 16 characters; also an optional `key` from the page so a double click starts one payment). Settings in kv `card` (terminals, wait time) and kv `cardsecrets` (paired helpers as hashes and the pairing code as a hash; in `SECRET_KV`, so never in a backup). `cardtx` is in the backup tables.
- Pairing: a manager presses "Pair a card helper" (op `cardPairNew`): code = `<hotel id>-<6 digits>`, good once, 10 minutes, 5 wrong tries kill it. The helper posts it to `/hotel/cardhelper/pair` and stores the device token (`<hotel id>.<64 hex>`; only a hash is kept here). Unpair (`cardUnpair`) closes its websocket. Several helpers are allowed; a terminal can be tied to one.
- One request at a time per terminal (409 "busy"). The page starts a request (`cardStart`), then polls `/card/tx?ecr=`. The Hotel object holds the helper websockets (hibernating); a helper's answer is posted by the object itself, so it works even if the page was closed. A helper keeps an answer until the server confirms it (ack) and sends it again after a reconnect.
- Posting: approved/partial posts ONE payment line (credit code by brand: VI, MC, AX, DS; comment `…5103 VISA auth AB12 term # 17 tap ref H1abc`), once. Partial posts the approved part and the page shows the rest as still due. Declined, cancelled, error and **unknown post nothing**. Refund (manager/owner only) posts a positive line (`REFUND ...`), void (same business day, nothing refunded yet, uses the terminal transaction number) a reversing line (`VOID ...`). A request that waits longer than the wait time plus 90 s becomes unknown. "Look up this payment" (`cardLookup`, R02) finds a payment the answer of which was lost and posts it once; "Not charged" (`cardDismiss`) clears an unknown after the desk looked at the terminal.
- Roles: sale and void for every desk login (not housekeeping), refund, test, batch and all Setup for owner/manager. The terminal IP must be a private address (192.168.x.x, 10.x, 172.16-31, or 127.x for tests).
- Routes: GET `/card/info` (desk), `/card/setup` (manager), `/card/tx`, `/card/list?res=`; ops `cardTermSave cardPairNew cardUnpair cardStart cardResult cardLookup cardCancel cardDismiss`. `cardResult` is only for requests started with `via: 'app'` (the app's answer, cleaned the same way).

**Screens (`hotel/app/card.js`):** Setup > Money > **Card Terminal** (terminals with name, IP, port, protocol TCP, version, helper; Test connection (A00); Close batch (B00); paired helpers; Pair a card helper; download link; how to set up the A35). On the folio: **Card Terminal** link (and "Take Card Payment" in the reservation window): terminal, Sale / Refund / Void, amount prefilled with the balance, "Follow the terminal" with Cancel (A14), then Approved / Partly approved (rest still due, "Take the rest") / Declined / Not sure (check the terminal screen and the batch, Look up this payment, Not charged). Check-out with a balance opens the folio, where the same link is. The Phone screens have no card window yet.

**Tests:** `node --no-warnings hotel/test/api.test.mjs "$PWD"` (runs `card.test.mjs`: 16 steps with a fake helper on the real driver and the pretend terminal), `node --import ./cloud/test/hooks.mjs --test cloud/test/*.test.mjs` (`hotel-card.test.mjs`: the real Worker, real websocket, pairing, download), `node --test terminal/test/poslink.test.js hotel-cardhelper/test/helper.test.js`, `sh android-hotel/test/run-paxlink-test.sh` (Java against the pretend terminal), UI steps in `ui.test.mjs` (a stand-in helper: `/_card` in `hotel/test/server.mjs`).
**Before any live use:** see HANDOFF.md (confirm with Kurv, then a live $1 test).

## Channex (Booking.com, Expedia, Airbnb through one connection) (added Dec 6, 2026; branch `hotel-channex`, NOT released)

What it does: one Channex account for the whole business. Hotel Desk sends rooms left, prices and rules (minimum stay, closed to arrival, closed to departure, stop sell) to Channex, and takes the bookings, changes and cancellations the booking sites send back. Guests' messages can come into their own "Guest Messages" inbox. Nothing here touches the old Booking.com / Expedia / Agoda adapters.

Per hotel, master only: **Manage > Channels > Booking sites (Channex)**. Only the master login can switch a hotel ON or OFF (and the extra "Guest messages (extra $7 a month)" switch, "Sync now", "Full sync" and "Recover bookings since"). Owners and managers see the same page read-only ("Your provider manages this connection."). Every hotel is OFF until the master switches it on. Plan: ON for One life studio & Suites and Onelife Studio & Suites North, never Evansville Inn & Suites.

Secrets (names only; the values live in GitHub > Settings > Secrets and on the Worker, never in a file): `CHANNEX_API_KEY` (one account-wide key; new ones start with `chx`) and `CHANNEX_WEBHOOK_SECRET`. The plain setting `CHANNEX_BASE` in `cloud/wrangler.toml` is the staging address; for production change it to `https://app.channex.io/api/v1`. Without the key everything is idle and the screen says "Channex is not set up yet". The secrets are never shown on any screen, in /state, in the Activity log or in an error text (the key is replaced by ***).

Where the code is: `cloud/src/hotel-ota-channex.js` (the connection, webhook check), `hotel-channex.js` (per hotel: content sync, sending, bookings in, recovery, status), `hotel-channex-hub.js` (the one account-wide feed and the webhook), `hotel-guestmsg.js` (Guest Messages), `hotel-dir.js` (directory remembers Channex property -> hotel), `hotel-channels.js` (the change queue also feeds Channex). Screens: `hotel/app/channels.js` (panel), `hotel/app/gmsg.js` (inbox). Tests: `hotel/test/channex.test.mjs` with a pretend Channex in `hotel/test/channex-mock.mjs`.

How it sends: after switching on, a content sync makes the property, one room type per type that has rooms (rooms permanently out of order are not counted) and one rate plan per room type; running it again creates nothing twice, and nothing is ever deleted at Channex (a type removed here shows "no longer in Hotel Desk"). Then the full 500 days go out. After that only changes go out (compared with what Channex already has), equal days as one range, never a past date, at most one availability and one restriction request per send. Channex allows 10 of these per minute per property; Hotel Desk keeps a counter and waits (or leaves the rest in the queue for the next try). Price = the desk's 1-night price plus the Channex markup in the panel; never the card, short-stay or weekly price. Sends happen soon after a change, on the 15-minute timer, and the whole 500 days again after the night audit.

Bookings: Channex calls `POST /hotel/channex/webhook` (checked with the secret; anything else gets a bare 401). Hotel Desk fetches the booking revision, saves it, and only then acknowledges it (Channex hides guest details after that). The 15-minute timer is the backstop: it reads the feed once for the whole account, in pages of 10. A revision for a hotel that is OFF or unknown is acknowledged and skipped. If one cannot be applied it is left un-acked, a bell alert is raised, and the rest continue. New creates a reservation (source = the site name, with its reservation number and commission); cancelled cancels with no fee; a change is applied when possible, otherwise the old stay is kept, flagged, with a history line and a bell alert. A booking is never dropped: with no room free it is created without a room and an "Overbooked" alert. A virtual card keeps only the type and last 4; never a full number or CVC. "Recover bookings since..." (master) reads the bookings list and creates only the missing ones.

Guest Messages (needs Channex ON and the extra switch): messages arrive by webhook plus a 15-minute catch-up; staff reply from Hotel Desk (shows sending, then sent or the error). Card-like numbers in incoming messages are stored as "•••• last4". Not visible to housekeeping. Kept in the backup, kept while the reservation exists and at most 2 years.

What the owner must do in Channex and at the sites: in the Channex dashboard connect Booking.com and Expedia to the property, map each Channex room and rate to the Hotel Desk rate plans shown in the panel, and in the Booking.com extranet and Expedia Partner Central choose Channex as the connectivity provider.

NOT built: the "Channel API" connect flow (the owner connects the sites in the Channex dashboard), and Channex's certification run. Doc points not confirmed (the PMS certification pages could not be read): exact webhook signature headers (both the secret header and an HMAC check are accepted), exact 10-per-minute counting, and whether Channex wants `min_stay_arrival` or `min_stay_through` for each site.

## Offline mode and the housekeeping screen (Dec 20, 2026; branch `hd-offline-hk`, NOT released)

**Offline (`hotel/app/offcore.js` = tested rules, `offline.js` = storage + screens, `sw.js` = app files).**
- After each good `/state` the page saves a slim copy in IndexedDB (`hotel-desk-offline`, key `snap`, at most every 30 s). Desk side: rooms, room state, blocks, today's in-house / reserved / departed stays with names, dates, room, type. Never phone, e-mail, ID or card data, rates or balances. Housekeeping logins: a trimmed copy (`HDOff.deviceCopy` in `offcore.js`: rooms, room state, who is in a room as a number, no names, phones or money) even though the server sends them the full `/state`. Older than 72 hours: not shown. Cleared at Logout.
- `api()` turns a failed `fetch` into an error with `offline = true` and calls `offDown()`; `offUp()` runs on the next good answer or the 8-second probe of `/auth/whoami`. `refresh()` (wrapper around `refreshMain()`; do not rename: `channels.js` has its own `refresh0`) falls back to `offFallback()`.
- Waiting list (key `queue`): only `roomCond`, `hkMark`, `hkDamageAdd` can wait; every other `op()` while offline throws "You are offline. This needs the internet." Rules in `HDOff.mergeQueue`: newest change per room wins, the first `seen` stamp (room's last-changed time as the phone knew it, server clock) and `base` word are kept, a change back to the base word disappears, damage reports are never merged.
- Sending: `hkMark {room,status,seen,queued:true}`. Server (`hotel-hk.js`): if the room changed after `seen` and is not already in the wanted word, nothing is changed and the answer is `applied:false` with the room's word, who and when; the page shows that in the bar. Online taps send no `seen` (always apply).
- `sw.js`: files with `?v=` are cache-first, the start page is network-first (4 s) with the kept copy as fallback and refreshes the list of kept files; `/hotel/api/*`, booking pages, the card helper and wifi pages are never touched. The first visit must be online.

**Housekeeping screen (`hk.js`, `hk.css`, `cloud/src/hotel-hk.js`).** Roles already existed (`hk`, `hks`). Words: Dirty = cond D; Cleaning = cond D + `stage:'cleaning'`; Clean = cond C; Inspected = cond C + `stage:'inspected'` (only hks, desk, night, manager, owner / master). Room state also gets `markAt` / `markBy` (set by `setCond` on every condition change, which also clears `stage`). `/state` for `hk` / `hks` is unchanged from before this screen (owner's choice Dec 20: housekeepers need to know the guest details); the screen itself shows no money or names. Damage: table `hkdamage` (photo up to 1.4 MB JPEG / PNG / WebP + 90 KB thumb, note masked for card numbers, 30 per room, kept 120 days); ops `hkDamageAdd` (any login), `hkDamageList` / `hkDamageGet` (desk side), `hkDamageDelete` (owner, manager). Tests: `hotel/test/hk.test.mjs`, `offline-ui.test.mjs`; pictures: `hotel/test/hk-shots.mjs`.

## Help (LIVE Dec 24 2026)
"Help" in the Ask Hotel Desk box, for every login. Server: `cloud/src/hotel-help.js` (the hand-written guide and our own typo-forgiving matching), `cloud/src/hotel-guide.js` (the three routes), screen: `hotel/app/help.js`.
- `GET /help/topics` the guide for this role. `POST /help/ask {q, mode, at}` answers from the guide; nothing goes to any AI. `mode: 'ask'` (the Ask box) only takes how-to / "I am stuck" questions; orders with a room number and questions about guests or numbers still go to `/assist/ask`.
- Private hotel without AI: the guide works; anything that needs the AI shows a short explanation and a button to Setup > Who can see my hotel.
- `POST /help/photo {image, consent: true, q, at}`: the browser shrinks the picture to JPEG, asks consent once per login (remembered in that browser), and the existing AI PC vision job reads it (no `hint`). Our code compares the words with the guide (`fromPicture`); the AI's words are never shown or followed, and the picture is not stored or logged (the log says only that a picture was sent). 10 a minute per person. Not for housekeeping logins.
- The page, open window and red message are matched in the browser; the message text is never sent.
- "Send this question to support" is NOT offered: the app has no way to send support a message today.
- **Changing a screen or a button name? Change the steps in `hotel-help.js` too.** Every name in "quotes" is checked against the app by `hotel/test/help.test.mjs`.
- **To check when joined with `hotel-new-setup`:** topics `rooms-add`, `rooms-many`, `rooms-number`, `rooms-type`, `rooms-remove`, `typecode` are written for that branch's Rooms page (rooms save at once, the number is typed over in the table, "Change Many Rooms", letters in room numbers, a room type's code can be changed). Then take "Change Many Rooms" off the exception list in the test.
- Tests: `hotel/test/help.test.mjs` (inside api.test.mjs) and `hotel/test/help-ui.test.mjs`.

## Private hotel, and "set up your own hotel" (Dec 22 2026, branch `hotel-private-server`, NOT live)

**Private hotel.** The seller (the master login, who is also the site admin) cannot open it or see its guests or numbers
unless the hotel's own owner lets support in (Setup > Who can see my hotel: 1 hour or 24 hours, Stop at any time, every visit listed).
- A hotel is private when its master record says `private: true`. Missing means not private, so **existing hotels are unchanged**.
  New hotels are private unless the master ticks "This is my own hotel" (an owner who already has a private hotel only gets private ones).
- Every route and action, and what a support visit may do with it: `docs/hotel-private-locks.md`. The lists are in
  `cloud/src/hotel-private.js`. **Anything new is refused during a support visit until you add it to an allow list.** A new
  route or list outside the hotel's own object (directory, Ledger Desk, AI) must also leave private hotels out itself.
- AI and Booking.com / Expedia stay off until the owner allows them. Guest e-mails and reports go only through the hotel's
  own e-mail account. Timer, night audit, booking page, kiosk, turn off, bin and restore work as for any hotel.

**Set up your own hotel.** When the site admin switches the Hotel Desk box from off to on for a Trivedi account that has
proved its e-mail address, that person may set up ONE hotel: private, not a trial, DELETE switch off, blank template.
- `/api/me` says `canAddHotel`. `POST /hotel/api/auth/sso` answers `{ setup: true, name, email }` when there is no Hotel Desk login yet.
- `POST /hotel/api/auth/own { hotelName, rooms, tz }` makes the hotel and signs in. A second one is refused.
- `whoami.hotel.setupCard` is true for that owner until `POST /account/setupHide`.

Tests: `hotel/test/private.test.mjs` (run by `api.test.mjs`) and `cloud/test/hotel-private.test.mjs`. In `test/site.mjs` new
hotels are NOT private unless a test asks (`makeSite(repo, { privateByDefault: true })`), so the older tests read as before.

## Do everything in the chat (Dec 24 2026, branch `hotel-chatall`, NOT live)
Ask Hotel Desk now also makes and changes reservations, walk-ins, several rooms or jobs at once, undo and reinstate, voids, print and e-mail,
prices for days, group blocks, housekeeping, work orders, lost and found, Do Not Rent, rewards, companies, plain-word settings, and opens reports,
shifts and the night audit. Follow-ups work ("no, 115 not 114", "same for 116", "undo"). The full list: `docs/hotel-chat-coverage.md`.
- `cloud/src/hotel-actmore.js` reads the sentence with our own rules and keeps the talk; `hotel-actcards.js` builds the cards; `hotel-actwords.js` reads dates, money, names, rooms.
  It returns null when a sentence is not one of its own, so the older orders (`hotel-act.js`) and questions work as before.
- Nothing changes without the card's button, which runs the ordinary operation. `hotel/app/actmore.js` draws the cards (several go in order) and opens windows and reports.
- AI only as a last step, never in a private hotel without consent: the owner's AI PC picks from a short list and copies words; every word is checked against the sentence.
- Tests: `hotel/test/chatmore.test.mjs` (runs inside api.test.mjs).

## Test before pushing

```
node --no-warnings hotel/test/api.test.mjs "$PWD"
OWNER=1 node --no-warnings hotel/test/server.mjs "$PWD" 8791 &   (another port: PORT=8795 on both commands)   then   node hotel/test/ui.test.mjs
```

Writing UI steps: the "Saved." message stays on screen for 2.6 seconds, so a step that saves twice in a row must not wait for the
message with a plain `waitForSelector` (it can see the older one and look at the page too early). Use `savedBy('<button selector>')`,
which wipes the old message, clicks, and waits for the new one. `UI_DEBUG=1` prints page errors as they happen.

## Computer camera and Ask on PC (Dec 2, 2026; branch `hotel-webcam`, NOT released)

- **Webcam**: `wcOk()` in `app/aicheckin.js` is true on a computer (getUserMedia exists, `pointer:fine`, not the Android app, not Phone screens). Then AI Check-in and the ID photo box show "Use this computer's camera" (`data-aa="wcam"`, `data-for="ai|idp"`). The window `#wcBox` shows a live `<video>` with a dashed card guide, a camera picker when there is more than one camera (saved in `localStorage` key `hotelWebcam`), Take photo / Retake / Use this photo / Cancel. The captured frame is a data: URL that goes through `aiShrink()` (the CSP blocks blob:), then `aiPick` or `idpPick` as for a file. Camera tracks are always stopped on close, Esc and by a 1-second watchdog. Errors are in plain words (`wcMsg`). The phone/Android keep the `capture` input. There is no Permissions-Policy header in the cloud code, so camera is allowed on /hotel.
- **Ask on PC**: Run menu first item "Ask Hotel Desk", a button beside AI Check-in on Home (`#asHomeBtn`), and the round button is bigger and always says "Ask Hotel Desk".
- `ui.test.mjs` starts Chrome with `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream`; env `WCSHOT` / `ASKHOMESHOT` save screenshots.

## Automatic night audit and Night Audit History (Dec 2026)
- The timer (`cron */15` -> `scheduled` -> `hotelCron` in `cloud/src/index.js` -> each active hotel's `hotel.js` kind `cron` -> `cronTick` -> `auditJob` in `hotel-rulesrun.js`) runs the night audit at 03:00 hotel time. **ON by default.** It only runs when the business date is behind the hotel's own date, so if staff ran the audit it does nothing. Setup > Night Audit Rules keeps the switch and the time. One hotel failing (calendar link, shared Do Not Rent list, e-mail) never stops the others.
- Guard: when the business date is more than 2 days behind (`AUTO_MAX_BEHIND`), it does not run; it puts one alert per day in the bell (and one e-mail per day if an audit e-mail is set). 1 or 2 days behind catches up, one night per timer run.
- Existing hotels: `migrateAutoAudit` (runs once per hotel, on the first timer run or request after release) switches the automatic audit ON for hotels that never changed that setting. A hotel that has a saved change for "Run the night audit automatically" in its change history keeps its choice.
- After every audit the paperwork (the pack) is saved (`savePack`); a failure never blocks the audit. A pack over about 900 KB is split over rows (`<night>#01`, ...) and read back whole (`readPack`). An automatic audit adds a bell line that opens that night's paperwork.
- Night Audit History: Run menu (and View menu) -> "Night Audit History" (`hotel/app/audithist.js`, server `cloud/src/hotel-audithist.js`, ops `auditHistory` and `auditFolios`; owner, manager, night auditor). Print paperwork = the saved pack; Print guest folios = folios built from the stored lines up to that night, one per page (`ahFolioHtml` is the one place that turns a folio into print HTML).
- Tests: `hotel/test/autoaudit.test.mjs` (13 checks, also run by api.test.mjs) and one UI step.

## Guest photos (from Staff Chat) (added Dec 9, 2026; branch `hotel-guestphotos`, NOT released)

Owner's wish: "when someone says '104 is smoking' and sends a picture, attach that picture to the guest folio of 104, so if they come back we have it handy."
Code: `cloud/src/hotel-gphoto.js` (all rules), `hotel/app/gphoto.js` + `gphoto.css` (screens), small hooks in `hotel-chat.js`, `hotel-core.js`, `hotel-backup.js`, `hotel-rulesrun.js`, `app/chat.js`, `app/app.js`. Test: `test/gphoto.test.mjs` and one step at the end of `ui.test.mjs`.
- **Storage**: table `guestfiles` (id, res, msg, gid, last, first, phone, room, conf, arrive, depart, kind Smoking/Damage/Pet/Other, note, by, at, mime, thumb, data). The picture bytes are a **copy** of the chat photo, so the chat's 60-day clean-up does not touch them. `msg` is only the number of the chat message (used for the "Attached" tag), nothing depends on it. One hotel = one database, so nothing is shared between hotels. Same size limits as chat photos (1.4 MB picture, 90 KB preview), at most 30 per stay. Notes are checked for card numbers (masked).
- **Same guest later**: the key (guest ID, last, first, phone) is copied onto each picture and compared with the rule the "Returning guest" banner already uses (`guestHistory`: same guest ID, or last + first name, or the same phone of 7+ digits). Not the same stay: pictures of the stay being looked at are not "earlier".
- **Staff Chat**: every photo has a small "Attach to guest" button (also in the big photo, paperclip). Housekeeping and all desk roles may use it. The picker (`guestFilePick`) guesses the room from the photo's words and the same person's messages within 5 minutes before or after, shows "Room 104 · Smith, John · Dec 7–11" selected, else a search box (room number or guest name; in-house first, then leaving today, left today, arriving today). Kind is guessed (smok = Smoking, dog/cat/pet = Pet, broke/damage/stain... = Damage, else Other); the note starts with the message words. Saving (`guestFileAdd {msgId, res, kind, note}`) puts a line in the reservation history. The photo then shows "Attached to 104 · Smith"; a second guest only after "Attach it to this guest as well?" (`again`). Housekeeping sees only room numbers in the picker (no guest names) and only the word "Attached".
- **AI suggestion**: pressing YES on the posted charge (`chHintPosted` in chat.js sends `chatHintDone {ids, attach: true}`) attaches the photo that came with the message (same message, or the same person's photo within 5 minutes; a photo whose own words name another room is skipped) with kind Smoking or Pet and the history line "Photo (Smoking) attached from Staff Chat with the charge". The suggestion alone, "No", and work-order suggestions attach nothing. Never twice for the same photo and stay.
- **Reservation window and Guest Folio**: a "Photos (n)" tab (desk, night, manager, owner; not housekeeping): thumbnails with kind, note, who, date; click = full size; "Add photo" (computer or phone camera, shrunk in the browser like chat photos); Delete only owner / manager (asks first, written in the history and the hotel log). Pictures can be added to a stay in any status.
- **Yellow notice** "2 photos on file from earlier stays: Smoking (Dec 8, 2026), Pet (Nov 3, 2026), View" on the reservation, the folio, and step 3 of New Reservation / Walk-In once last + first name (or phone or ID) are filled in. View opens them read only with the stay each came from (confirmation number, room, dates).
- **Backup**: `guestfiles` is in `TABLES` of `hotel-backup.js`. The owner's download has the pictures (newest first, up to 25 million characters, `GF_BACKUP_MAX`; beyond that only the small previews, `guestPhotosLeftOut` in the file). The 14 nightly copies keep only the small previews. Restore checks that each picture belongs to a reservation in the backup.
- **Privacy**: room, damage and pet pictures, not ID cards (the screens say so). They are never sent to any AI, never in the repo. They are deleted with the guest's details (Setup > Privacy and Data "erase old guest details" and Undo import). No timer deletes them otherwise: they stay as long as the stay does.
- **Not done**: no automatic reading of the picture; no bulk view of "all guests with photos"; housekeeping cannot view a photo again after attaching it; the nightly copies do not carry the full-size pictures.

## Free trial (Dec 9, 2026)

- Sign-in screen → **Try it free for 7 days** → `/auth/trial` (DirectoryCore in `cloud/src/hotel-dir.js`). Makes a new hotel (template blank, note "Free trial", `trial:{started,until}`, `rooms0` rooms made on first config in `hotel-core.js`) and its owner login, and signs them in. Limits: 3 a day per IP, 40 a day in all (kv `trialcount`). The master gets an e-mail.
- whoami gives `hotel.trial = {until, ended, daysLeft}` and `hotel.contact` (master e-mail). `hotel.js` refuses every POST with 403 `trialEnded:true` once ended (master still can), and the public booking page refuses bookings.
- App: `HTRIAL` + `trialBanner()` in `app.js` (green days-left, red ended). Master list: badge, **Make paid** (`/master/trialEnd {id}` → `trialWas`, never read-only again) and **+7 days** (`{id, days:7}`, up to 90).
- Test: `node --no-warnings hotel/test/trial.test.mjs "$PWD"`.

## Phone notifications (added Dec 20, 2026; branch `hd-notify`, NOT live until the owner does the Firebase setup in `android-hotel/README.md`)

- **Who gets what.** Menu > **Notifications** (also Setup > People > Notifications and the phone Menu). Each person picks events; managers/owner also set the hotel's "not checked in by" time (default 8 PM, Off possible) and the 7 AM e-mail. Housekeeping (`hk`) has no screen and gets nothing; `hks` can pick "room clean" only; desk/night cannot pick the owner's morning summary.
  Starting choices: owner = booking, cancellation, guest message, not checked in, night audit, morning summary (+ the 7 AM e-mail); manager = the same without the summary; desk = booking, cancellation, guest message, room clean, not checked in; night = guest message, not checked in, night audit.
- **Events and where they come from** (`cloud/src/hotel-alerts.js`): new booking / cancellation = `putRes` in hotel-core.js (so the desk, the booking page, Channex and calendar links all count; the person who did it is not told); guest message = `addMsg` in hotel-guestmsg.js (only Channex guest messages exist; the words are never in the message); room clean = `setCond` (to Clean or Inspected from anything else); not checked in = the 15-minute timer (`AL.tick` in `cronTick`), once per business date after the hotel's set time; night audit = end of `nightAudit` (with counts of what to look at) and the two "did not run" cases in hotel-rulesrun.js; 7 AM = the timer, hotel time zone, yesterday's saved night audit (rooms sold of sellable, occupancy, ADR, room revenue) and the CASH payments of that day. If the audit is missing it waits until 9 AM, then says so.
- **No storms.** Same thing within 10 minutes = once; a rebook of the same guest and dates within a minute after a cancel = no second message; more than 6 of a kind in 10 minutes = one "lots of them" message, then silence (table `alsent`).
- **What a message may hold:** last name, room, dates, confirmation number, counts, money totals. Never card numbers, ID details, phone, e-mail or a guest's words.
- **Sending:** `hotel-alerts.js flush()` -> `hotel-push.js deliver()` (Firebase for the app, Web Push for browsers that allowed it). `hotel.js` flushes after every request, alarm and timer run (`waitUntil`, nobody waits); the test stand-in `hotel/test/site.mjs` does the same. No Firebase key = nothing is sent (the Notifications screen says so); the 7 AM **e-mail** goes out through the hotel's normal e-mail account either way.
- **Tap:** the message's address `/hotel/#go=<hotel id>/<screen>` is opened by `hotel/app/alerts.js` (`pnOpenRoute`), switching hotel first if needed.
- Tests: `hotel/test/alerts.test.mjs` (15 checks, also run by api.test.mjs).

## Owner view across all hotels (Dec 20 2026, NOT live, branch `hd-owner-widget`)

- Screen: Run menu > "All my hotels (owner view)" (full Hotel Desk) or the "All my hotels" tile on the simple Phone screens. Shown only to a login that can open more than one hotel (the master, or an owner/manager with other hotels) and never to housekeeping. Code `hotel/app/owner.js` + `owner.css` (dark; a side-by-side table on wide screens, one card per hotel on phones). Tap a hotel's name to open it (same as "Switch hotel" / the master's Open).
- Shows per hotel: today (occupancy now, arrivals left, departures left, rooms left to sell, out of order, dirty empty rooms), yesterday (rooms sold, occupancy, ADR, RevPAR, room revenue, cash taken), month to date up to yesterday with the change against the same days last month, and a 30-day occupancy line.
- Server: `GET /hotel/api/overview` (`?lite=1` = today's counts only, `?hotels=id,id` = only those). `cloud/src/index.js` asks the directory (`/auth/overview`, internal) which hotels this login may open and its role in each, then asks each hotel's object (`GET /overview/one`, `cloud/src/hotel-overview.js`) with that role. A hotel the login may not open is refused with 403; housekeeping gets 403; the front desk and night auditor get today's counts only (no money); owner, manager and master get everything. The master's list leaves out other people's free-trial hotels unless asked for by id. At most 20 hotels.
- No new money maths: the numbers come from `hotel-reports.js` `agg()` / `dailyRows()`, `core.stats()` and `hotel-money.js` `moneyByDay()` (the same functions the Manager Flash and Back Office use). "Cash taken" is cash and checks by business day. "Rooms left to sell" = empty rooms minus guests still to arrive today.
- Tests: `hotel/test/overview.test.mjs` (also at the end of `api.test.mjs`): numbers equal the report functions, last-month range, only own hotels, 403s, lite, no guest or login details in the answer. `hotel/test/site.mjs` has the same `/overview` fan-out as `index.js`.
- The Android home-screen widget uses the `?lite=1` form: see `android-hotel/README.md`. A widget tap opens `/hotel/#hotel=<id>&go=arrivals` (`app.js` `wantGo`).
## Tablet check-in kiosk (Dec 20, 2026; branch `hd-kiosk`, NOT live)

A tablet at the front desk runs the Hotel Desk Android app in kiosk mode. The guest finds their stay, scans the back of their license, (optionally) photographs the ID, reads and signs the registration card, pays the deposit on the PAX terminal and waits. **Nothing is checked in until staff press Approve.**

- Server: `cloud/src/hotel-kiosk.js` (table `kioskci`, kv `kiosk` = settings, kv `kiosksess` = kiosk token hashes; `kiosksess` is a backup SECRET_KV, `kioskci` is never backed up). Screens: `hotel/app/kiosk.js` + `kiosk.css` (nothing in `app.js`, `card.js`, `phone.js` was edited: `kiosk.js` wraps `paint`, `showLogin`, `hotelAndroidScan`, `hotelCardResult`, `hotelAndroidBack`). Test: `hotel/test/kiosk.test.mjs`.
- Staff: Manage menu > **Kiosk check-ins**: waiting list (scan result with yellow warnings, signature, ID photo, payment status), **Approve and check in** (runs the normal `checkIn`: room needed, ready-room / deposit / security-hold rules may ask first), **Decline** (reason stays with the desk; the guest only sees "Please see the front desk."; scan, signature and photo are erased), **Start the kiosk on this tablet**. Managers also get the settings: kiosk on/off, scan / ID photo / pay = off, ask or required, show room number after approval (default off), which terminal.
- Starting needs the kiosk to be on AND a manager PIN to exist (Setup > Cashier Security). The server makes a secret kiosk token (`k` + 48 hex, 12 hours, only a hash kept). The tablet keeps it in localStorage (`hd_kiosk`) so an app restart returns to the kiosk. **Leaving needs a manager PIN** (tiny "Staff" link, `kioskEnd`; wrong PINs count against the person like the other PIN checks). Turning the kiosk off or "Stop every kiosk" kills every token.
- Guest door: `POST /hotel/book/<slug>/api/kiosk` `{token, act, ...}` (`publicKiosk`). Acts: `hello, find, scan, photo, sign, paystart, paystatus, paycancel, finish, status, cancel`. Nothing else, and the token opens nothing else (not the signed-in API, not other public doors).
- Find: last name + (confirmation number, booking-site number, or arrival date), arrivals today or tomorrow, status reserved, **exactly one match**; none or several give the same plain answer. Wrong guesses are counted (8 per kiosk / 20 per connection per 10-15 min, 60 per hotel per hour), then even the right answer gets "Please see the front desk." until it clears. Right answers are not counted. The answer holds only the guest's own first / last name, dates, room type, guest count, the amount due and the hotel's policy text: never a room number, phone, e-mail, rate or any other guest.
- Money: `dueOf()` = the hotel's deposit rule (`Setup > Rules > Fees`) minus what is paid. The guest page sends no amount; `paystart` calls the existing `cardStart` (sale, `via: 'app'`, idempotency key per try) under the name of the staff member who started the kiosk (so a cashier-shift rule applies to them). The terminal's answer goes back through the signed-in desk session (`cardResult`), never through the kiosk token, so a leaked token cannot post a payment. The existing code only knows sale / refund / void: **there is no pre-authorization**, so "put a card on file" is not possible yet; a guest with nothing due simply skips the payment step.
- After Approve: the signature and ID photo go into `pcfiles` (kinds `sig` / `id`, exactly like online pre-check-in: the hotel's ID-photo rules in Setup > Privacy and Data apply), `signed = true`, empty guest fields (address, license number, date of birth) are filled from the scan, names are never overwritten, and the warnings go on the stay's history. Unfinished guests are erased after 30 minutes, finished-but-unanswered ones after 2 days.
- Declined after a payment: the card payment stays on the folio; the desk must void / refund it (the Decline box says so). Not automatic yet.
- Android: `HotelAndroid.kioskMode(on, pin)` keeps the screen on and pins the app (`android-hotel/README.md`). Idle: the page clears itself after 2 minutes (warning in the last 20 seconds; not while the terminal or the scanner is busy).

## Voice to text on the AI PC (Dec 20 2026, NOT live, branch `speech-ai`)

- `hotel/app/voice.js`: the 🎤 next to Ask Hotel Desk, AI Check-in and the housekeeping "say it" box. Page start and every ~2 minutes it asks `GET /voice/status`; if the hotel's AI PC can transcribe (`transcribe: true` in its status), the 🎤 records (press to start, press again to stop; red dot and seconds) and the words from the AI PC go into the box. Otherwise it is exactly the old browser speech recognition (desktop Chrome / Edge only).
- Reservation Notes: **🎤 Voice note** and **Add a recording...** (voice memo / call recording: m4a, mp3, wav, webm, ogg). The words are added as `Voice note (12/20 6:50 PM): ...`; the desk still presses Save Changes. The audio is never saved.
- Server: `cloud/src/hotel-voice.js`; routes `GET /voice/status` and `POST /voice/transcribe` (any signed-in login, housekeeping too; 20 a minute per person; max 3 minutes, about 7.7 MB of base64; the page sends it as `{ audio }`). Hint words sent to the AI: the person's first name, staff first names from the chat list, room type names, room numbers. Nothing is kept; the log says only who and when. If the AI PC is off or its program is old the answer is a plain sentence (`offline` / error text) and the page keeps working.
- The browser helper is shared: `cloud/site/speech.js` (served at `/speech.js`). Test: `hotel/test/voice.test.mjs`.

## Deleted hotels (bin) — Dec 20 2026, branch `hd-soft-delete`, NOT live yet

- Master page > Hotels > Edit > **Delete this hotel** (type the name) no longer erases anything. It moves the hotel to **Deleted hotels** for **180 days**.
  Code: `/master/hotelDelete`, `/master/bin`, `/master/binRestore`, `/master/binErase`, `/internal/binSweep` in `cloud/src/hotel-dir.js`; screens `binShow` / `binNameBox` in `hotel/app/app.js`; tests `hotel/test/bin.test.mjs`.
- In the bin the hotel's directory record has `status: 'deleted'` and `deleted: { at, by, byEmail, prev }`. Because every list and timer already asks for `status === 'active'`, it is skipped everywhere
  (sign-in, whoami, switch hotel, owner view, `/internal/hotels` = timers / Channex / Back Office picks / AI training, `/internal/lookup` = booking page and calendar links, `/internal/access` = TrivediAI, Channex routing). The master's Hotels list, owners list and access pickers use `liveHotels()`.
  The hotel's own Durable Object data is NOT touched. Its Channex alarm checks the directory first and stops if the hotel is deleted (`hotel.js` `alarmInner`).
- Logins are NOT deleted. A login whose only hotel is in the bin is blocked ("This hotel is turned off"). A login whose home is the binned hotel but who can open another hotel is moved there (as before).
  Their full records (with password hashes) and the Channex mapping are saved in the directory under key `bin:<hotel id>` (never in any list) so **Restore** puts them back (a password changed meanwhile is kept).
- **Restore** brings back status (on, or off if the kill switch was on), logins, access and Channex mapping, and writes a log line. **Erase now** needs the Master key (`mkOk`) and the typed name, then does the old full wipe (`eraseHotel`, then hotel.js wipes the hotel's data).
- Automatic erase: the existing 15-minute timer (`hotelCron` in `cloud/src/index.js`) calls `/internal/binSweep`, which erases hotels with `deleted.at` 180 days or more ago (never earlier) and logs it. There is no separate daily alarm; the check is cheap.
- The kill switch (**Turn off / Turn on**) is unchanged, but refuses a hotel that is in the bin.

## Set it up by chat (LIVE Dec 24 2026)

The owner or manager says or types what the hotel is ("101 to 110 king 60, 111 to 130 queen queen 70") and the chat does the Setup typing.

- Screen: `hotel/app/setupchat.js`. Server: `cloud/src/hotel-setupchat.js` (op `setupChat`). Tests: `hotel/test/setupchat.test.mjs`
  (single sentences, then whole talks that run the real screen code against the real server).
- Every change is shown as a card. Nothing is saved before "Yes, do it". It saves with the Setup pages' own `configSave`, so roles,
  checks and Change History are the same. "Undo" puts back the newest change, and refuses if a guest took one of those rooms since.
- Our own code reads the words first, with no AI, so it works in a private hotel that has not allowed the AI.
  The AI is asked only about what was not understood, and only when the hotel may use it.
- A number is a price only with a price sign ($, "at", "for", "a night", cents, "king is 60", straight after a kind) or as a short
  answer to the price question. A room number or "201 to 210" is never a price without such a sign.
- "undo / go back / never mind", "next / skip", "done", "101 and 102 too", "same for 105" work. "How do I ..." is answered from the Help guide.
- "Raise all prices by 5" changes each price by that much; it never sets the price to 5.
- The weekly price field is per night. "250 a week" asks first; "the whole week" saves 250 / 7 (7 nights come to $249.97).
- A part of a message with words it does not know changes nothing. A wrong card is worse than "I did not understand".
- It never removes, renumbers or retypes a room that has a guest or a reservation.
- When you change the reading rules, add the sentence or the whole talk that went wrong to the test first.

### A photo of a room list: read on the AI PC, never on the Mac (branch `hotel-pcai`, NOT live)

Owner, Dec 24: "make sure it all does in the RTX 5080 graphic card, not in the Mac". Every Hotel Desk AI job now runs on the AI PC.

- The page asks how the PC can read now (`photo` with `way: 'check'`, no picture sent): `copy` (AI PC program 4), `strips` (program 3) or `off`.
- **Program 4:** three overlapping pieces and the whole photo, each copied line by line (`/api/ai/copy-list`).
- **Program 3 (until the owner updates the PC):** the photo is turned straight, its rows are found and it is cut between rows into strips of 8 rows, every row in two
  strips (8 strips for 26 rooms, 16 for 60). Each goes to the ordinary picture job (`vision`, no hint); `linesFromFields` turns its label / value pairs into lines.
- `fromList` compares the pieces. Strips: any two readings that differ are asked, and so is a room seen by one strip only (more than 8 of those: left out and listed).
  Both ways: a number with an unreadable kind is asked, numbers missing between others and numbers seen twice are said.
- One failed piece: its rows are in the next one, and the person is told to count. Two failed, or the PC off: nothing is read. Off says
  "The AI PC is off. You can still type the rooms." Too many requests: the page waits 20 seconds and reads the same piece again.
- Tests: `hotel/test/setupchat.test.mjs` (26 rooms, stand-in PC 3 and 4), `cloud/test/hotel-nomac.test.mjs` (real Worker, a stand-in Mac that must get nothing),
  `cloud/test/ai-pc-list.test.mjs`. **Not tried on the real PC:** how well qwen2.5vl:7b reads a real photo, either way.

## Setup help until the hotel goes live (branch `hotel-setup-help`, LIVE Dec 24 2026)

A private hotel is "Being set up" or "Live". While it is being set up and its owner has setup help on, the master sees a
**Set up rooms** button on the Hotels page. It opens the same set-up chat (photo, typing, Yes card, Undo) for that hotel without
opening the hotel. The rules, the consent and what can still be learned: `docs/hotel-private-locks.md`, section 2a.

- Server: `cloud/src/hotel-setupvisit.js` (the only way in, an allow list), `hotel-dir.js` (`helpOf`, `goLive`, `setupHelpSet`),
  `hotel-setupchat.js` (what is different in a visit). Screens: `privacy.js` (the owner's switch and cards), `setupchat.js` (`SC.visit`).
- "My hotel is ready, go live" is in Setup > Who can see my hotel, and on the "Finish setting up your hotel" card (only hotels
  the owner made himself have that card).
- Tests: `hotel/test/setuphelp.test.mjs` (runs with `api.test.mjs`) and `cloud/test/hotel-setuphelp.test.mjs` (real Worker).
  **Adding a set-up chat action? It is refused in a setup visit until you add it to `ALLOW`.**

## Online sales page: OTA, hotel website, walk-in (Dec 24 2026, branch `hotel-web3`, NOT live)

Three separate places a room can be sold: **OTA** (the booking sites), **Hotel website** (the hotel's own), **Walk-in** (the front desk).
Top menu **Online** (owner and manager; on the phone under Menu). Tabs: Rooms to sell, OTA (Prices, Rules), Hotel website, Bookings, Connections.

- **Where a room is sold:** `room.sell` = `ota`, `web`, `walkin`, `ota+web`, `ota+walkin`, `web+walkin`, or nothing (all three). Op `roomSell {nos, places}` or `{nos, add}` / `{nos, remove}`; at least one stays on.
- **The one count:** `placeAvail(..., place)` in `cloud/src/hotel-ari.js` (`onlineAvail` = the OTA one). Channels, Channex and calendar links use `ota`; the booking page and website requests use `web`.
  A type whose rooms are all open everywhere gets exactly the old number. Waiting guests (no room yet) are seated only in rooms open to their place.
- **The desk is asked** (HTTP 422 with `otaRoom`, window in `hotel/app/ota.js`) before a walk-in goes into a room that is not for walk-ins. `otaOk: true` = use it anyway.
- **Prices:** OTA = walk-in plus percent or dollars (`otaPrice`, list `all` = booking sites only) or typed for a night (rate plan `@ota`).
  Website = its own (`otaPrice` list `web`) or typed (`@web`). The front desk price never changes.
- **Stop for tonight:** `otaStop {on, where: 'ota' | 'web' | 'all'}`, that business date only; typed rules are not touched.
- **Hotel website tab:** `hotel/app/website.js` (on/off, price, stop, link and "Book now" button code, what guests see). Rules on the OTA tab apply to the OTAs only; the website tab has no separate rules screen.
- Ask Hotel Desk (`hotel-otachat.js`) still speaks the older two-way words until its three-place update is joined.
- Tests: `hotel/test/otarooms.test.mjs`, `hotel/test/website.test.mjs` (inside `api.test.mjs`).

## Say what is sold online (branch `hotel-join`, NOT live)
Three places, any mix: the booking sites (OTA), the hotel's own website, walk-in (front desk and phone). "Online" means OTA and website.
In Ask Hotel Desk (typed or spoken): "sell room 109 to OTA only", "107 website only", "110 walk-in only", "take 110 off the OTA",
"add 105 to our website", "all kings everywhere", "website price for kings 59 this weekend", "make our website 10 percent cheaper than
expedia", "website same as walk-in", "minimum 2 nights on OTA for new years eve", "stop the website bookings", "we are full, close
everything online", "which rooms are website only", "what does our website show tonight".

- "OTA and walk-in" is just those two. With website booking switched on the card says "Not on your own website" and has a button
  "Website too". With it switched off, the website part of the room is left as it was and the website is not mentioned.
- "Block it for OTA" / "take it off the website" change only that place. Leaving no place: it asks who may rent the room.
- "Both" means the two places named last; if there are none it asks (website off: OTA and walk-in). With website booking off,
  "OTA and walk-in" puts the room everywhere again.
- After every reading the place words and their sign (not, except, off, without ...) are checked against the result; if they do not fit,
  it asks "which places?" instead of showing a card.
- "Turn on / off website booking" is a card for the switch itself. A sentence with a date or a day never opens "Set it up by chat".
- Our own rules read it (`cloud/src/hotel-otachat.js`), so it works without the AI and in a private hotel. Only a sentence that names OTA, website,
  online, a booking site or walk-in only is taken; a price without such a word is a front desk price.
- Always a card first. "Yes, do it" saves with the ordinary operations (`roomSell`, `ariBulk`, `otaStop`); "Undo" puts back what was there.
- Follow-ups right after a card: "no, 110 not 109", "same for 111", "actually walk-in only", "undo".
- Front desk logins cannot change anything; they can ask. When AI is allowed and the rules did not understand, the AI PC may only name one
  of the fixed requests, which the code checks against the words typed.
- The "Just say it" box (`hotel/app/otachat.js`) sits at the top of the "Online sales" page (top menu "Online").
- An OTA price for named days is typed into the '@ota' rate, a website price into '@web' (what each shows). "Cheaper than expedia" is worked
  out from the OTA price of each night. Without a day ("15 percent above walk-in",
  "add $10 on OTA prices") it is the page's "walk-in price plus ..." setting (`otaPrice`). The walk-in price never changes.
- Counting is the one in `hotel-ari.js`, so the card and answers match what the channels get.
- Tests: `hotel/test/otachat.test.mjs` (also run by `api.test.mjs`).


**Chat: desk work and OTA together** (`cloud/src/hotel-actboth.js`, test `hotel/test/chatboth.test.mjs`). Order of readers: a sentence
with both kinds is cut into its jobs; else the OTA reader (`hotel-otachat.js`); else the desk (`hotel-actmore.js`), then the older
orders. `otaWarn` (`hotel-actcards.js`) warns on a card that puts a front desk guest in an "OTA only" room; only the desk's answer to
the question sends `otaOk`.

## Check Out & Re-Check In pushes the out of order back (Dec 27 2026)
Owner: a room that is out of order from the guest's check-out day stopped Check Out & Re-Check In ("Room 104 is out of order ..."), though a plain
extension already moved the block (`slideBlocks`, Dec 11). Reason: the re-check-in makes a NEW reservation, and `roomProblem` only forgives a block for
the guest's own reservation. Now `cloud/src/hotel-recheck.js` step 5: every out-of-order block on that room that starts today or later and is in the way
of the new stay moves back to start on the new check-out date (never removed: past its end it becomes that one day). The preview returns `blocks`,
the card (`hotel/app/recheck.js`) says what will move, the result returns `blockMoved`, the new stay's history and the Changes notifications get a line.
A block that started before today is still refused. All or nothing: on any error the blocks are put back exactly. Test in `hotel/test/charge.test.mjs`.

## A page file that does not load (Dec 28 2026)
One Life front desk: Walk-In stayed on "Stay Information" and said "Pick a room type". Reproduced exactly by blocking `ota.js`: step 2 calls `otaOnlyLeft`, so it threw
and the old page stayed on the screen. (Which file failed on that computer was not seen; the hotel's own data opened step 2 fine.) Now in `hotel/app/app.js`:
- a page file that fails is asked for again up to two times with `&again=` (past a bad kept copy in `sw.js`); if it still fails, a yellow bar with "Reload the page".
- step 2, the kiosk and AI check-in room lists work without `ota.js` (only its extra words are missing; the server still asks about rooms not for walk-ins).
- `drawFail`: if any page of the reservation window cannot be drawn, it says so (BACK / RELOAD / CLOSE). Both cases go to the owner's Learning screen (`uxNote` 'err').
Test: `node --no-warnings hotel/test/loadfail.test.mjs "$PWD"` (real browser, not in the publish check).

## A hotel's own e-mail address, also for hotels that are not private (Dec 29 2026, LIVE Dec 29 2026)

Owner's report: guests got reservation e-mails from the shared account, which was his personal address.

- **Hotel Configuration > People > Hotel e-mail address** (only the hotel's owner or the master see it; `omWindow` in `hotel/app/privacy.js`).
  A Gmail address and its app password, kept inside the hotel's own object (`ownmail`, the same place a private hotel uses; never sent to the page).
- With it saved, every guest e-mail of that hotel (confirmation, cancellation, folio, booking page, timer) is sent from that account
  (`sendMails` and the `r.mail` branch in `cloud/src/hotel.js`; `hotel/test/site.mjs` does the same).
- If that account fails (wrong app password), the e-mail still goes out through the shared account. Without an own account nothing changes.
- A private hotel is unchanged: only its own account, only its owner, never the master (`ownerOnly` in `cloud/src/hotel-private.js`).
- Sign-in e-mails (invite, forgot password) and the master's own e-mails still come from the shared account (Hotels > E-mail settings).
- Test: `hotel/test/ownmail.test.mjs` (5 groups, also run at the end of `api.test.mjs`). Not tried with a real Gmail account.


## Set-up guide from 0 to 100% (Dec 30 2026, branch `hotel-setup-guide`, NOT live)

Every new hotel (owner sign-up, free trial, or added by the master) gets a Home card "Set up your hotel" with a percent, and a guide page.

- **One calculation:** `cloud/src/hotel-setupguide.js`, op `setupGuide` (`get`, `mark`, `hide`, `show`, `tz`). It asks the set-up chat's own `status()` for
  rooms, prices, address and taxes, so the card and the chat cannot disagree. Screens: `hotel/app/setupguide.js` + `setupguide.css` (card on the computer
  Home and the simple phone Home, the page as a white pop-up; opened again from Help and from Hotel Configuration).
- **Seven steps, each 1/7:** hotel name, address and phone · time zone and check-in / check-out times ("looks right") · room types and rooms (the untouched
  starter rooms do not count) · prices (sample prices count only after "Yes, these prices are right") · taxes (above 0, or "We charge no tax") ·
  ways to pay ("looks right") · final check ("My hotel is ready"; a private hotel: "My hotel is ready, go live"). "More you can set up" never counts.
- **Marks** (only what a person can say) are in the hotel's own data, kv `setupguide`; saved by people who may change Setup. Ticks are not written in the hotel's log.
- **Private hotels:** `setupGuide` is in no allow list, so a support visit and setup help are refused (`docs/hotel-private-locks.md`). Keep it that way.
- **Which hotels get the card:** a hotel made after this (kv `setupguide.born`, set in `firstConfig`) until 100% or "Hide this". A hotel made before: only if it
  never had a reservation or a folio line, and is younger than 30 days or still has no real rooms. "Show the guide on Home" always brings it back.
- **Time zone change** (step 2, owner only): the hotel checks it (`tzPlan`), the directory saves it (`/internal/hotelTz`, only from the hotel's object), then
  `tzDone`. Refused with a guest checked in, an arrival due today, a held audit, Booking.com / Expedia connected; for a hotel that has had guests also before
  the night audit has run, when the audit would run at once in the new zone, or when the new zone is still on the day before. A hotel that never did
  business and is a day ahead of the new zone starts on that zone's day. It never posts money and never runs an audit.
- **The end of the set-up chat** no longer offers Walk-In / Create Reservation in a private hotel that is not live (one marked line in `setupchat.js`):
  the practice reservation, with its warning, is only in the guide's last step.
- **`window.SetupAI`** (another branch): its four extra buttons are drawn only when `SetupAI.can.<x>` is true.
- Tests: `hotel/test/setupguide.test.mjs` (14 groups, inside `api.test.mjs`), `cloud/test/hotel-setupguide.test.mjs` (real Worker),
  `hotel/test/setupguide-ui.test.mjs` (real browser, computer and phone, 0% to 100%; `SHOTS=folder` saves pictures).
## Set-up AI helpers: price list photo, tax notice photo, website, import help (Dec 30 2026, branch `hotel-setup-ai`, NOT live)

Four ways to fill in set-up values with less typing. They only PROPOSE: the three that change set-up end in the set-up chat's own
"Here is what I will do" card (Yes / Change something / No) and its 24-hour Undo. They change nothing about how money, tax or the night audit are worked out.

- Screen: `hotel/app/setupai.js` (`window.SetupAI = { can: { rates, taxes, site, importHelp }, photo(kind), site(), importHelp() }`; the guided
  set-up page calls only this). Inside "Set it up by chat" the button **More ways** opens all four, and the price, tax and address questions have their own button.
  Small marked hooks ("SET-UP AI HELPERS") in `setupchat.js` and `extra.js`.
- Server: `cloud/src/hotel-setupread.js` (op `setupChat`, acts `helpState`, `sheet`, `sheetRead`, `site`, `importHelp`) and `cloud/src/hotel-setupsite.js` (the website).
  Marked hooks in `hotel-setupchat.js`: `kindOfName`, the change `{ do: 'type' }` (a room type by name, its price is asked), the hand-over in `op` and `run`.
- **Photo of a price list / a tax notice:** the AI PC only copies the photo to plain lines (the existing "copy a list" job with a new fixed request; an AI PC
  that still has program 3 uses its ordinary picture job). `readRates` / `readTaxes` are OUR code: a price a night is $1 to $5,000, a weekly price is always asked
  ("the whole week or each night"), a tax is a percent up to 50 that stands in the copied text. A room type we do not know, a line with a "?", two prices for one
  room type, a percent with no clear name (asked: "Which tax is ...?"), a fee in dollars per night (said, never set) are left out and listed under "I could not read:".
  Every tax card says "Please check these against your tax notice. You are responsible for the right tax."
- **Copy from my website:** see the top of `hotel-setupsite.js` for the safety rules of the fetch (https and public names only, redirects by hand, 600 KB, 8 seconds,
  no cookies, 3 pages, 3 a minute and 20 a day for one hotel). Our own rules first (schema.org JSON-LD, tel: links, an address pattern); the AI PC only for what is
  missing, with the page text as quoted data, and its answer must stand on the page letter for letter. It proposes hotel name, address, phone and room type NAMES.
  **Never a price.**
- **Import help:** the wizard (Setup > Import Data) gets a guide for getting a CSV out of the old system (and "Save As CSV" for Excel; an .xlsx or a PDF is refused
  in plain words, there is no Excel reader), "Help with matching" (our own looser rules, a warning for a doubtful match, and "Ask the AI to suggest a match"), and
  "What will come over / What will not come over" before the Import button. A suggestion is only applied by "Use this". The AI gets column HEADINGS and the SHAPE of
  the values ("date like 2026-01-05"), never a row, and nothing at all when the first line of the file looks like a guest. What the import writes is unchanged.
- **Who:** a login that may change Setup (import help: owner and manager). A private hotel: the photo helpers and the AI suggestions only when the owner turned
  the AI on; the website and the import guide work without the AI. **Not in the master's setup visit and not in a support visit:** `hotel-setupvisit.js` `ALLOW` is unchanged.
- Also fixed on the way (both were in the set-up chat before): a city tax and a county tax in one card no longer land on the same tax line; Undo now also takes
  back a weekly price that was added to a room type that had none.
- Tests: `hotel/test/setupai.test.mjs` (runs with `api.test.mjs`), `hotel/test/setupai-ui.test.mjs` (real browser, `SHOTS=folder` saves pictures),
  `cloud/test/hotel-nomac.test.mjs` (real Worker, a stand-in Mac that must get nothing). **Not tried:** the real AI PC, a real photo, a real hotel website.

## Warn before going live, template hotels confirm, managers change the time zone (Dec 31 2026, branch `hotel-setup-more`, NOT live)

Three decisions of the owner on top of the set-up guide.

- **Warn first.** A private hotel that is not live still has the normal Walk-In and Create Reservation. The server is unchanged: the first saved
  reservation or check-in makes it live for good and ends set-up help (`goLive`). The page now asks before that: a white pop-up "This makes your hotel live"
  with "Not yet" / "Yes, go live and continue" and "Back to the set-up guide" (`lvAsk` at the end of `hotel/app/setupguide.js`). Two places catch every way in:
  `startWiz` in `app.js` (every way into the Walk-In / Create Reservation form) and `api()` in `app.js` (the last net: `walkIn`, a new `resSave`, `aiCheckIn`,
  `groupImport`, an `importRun` of bookings). AI Check-in and Catch up also ask when opened. Never for a hotel that is not private, a live hotel or the master.
  "Yes" is remembered for that form, or 15 minutes; after "Not yet" nothing is opened or sent. Bookings that guests make themselves (hotel website,
  Booking.com / Expedia, kiosk) are not asked: no staff screen is involved.
- **Template hotels confirm.** A hotel the master adds from the ready-made template is marked when it is made (kv `setupguide.tpl`, set in `born`). For it,
  rooms, prices and taxes each count only after "Yes, these rooms are right" / "Yes, these prices are right" / "Yes, these taxes are right" (marks `rooms`,
  `prices`, `taxes`; prices wait for the rooms). It starts at 0% instead of 43%. The rooms step lists every room number by kind. Still ONE calculation
  (`view` in `cloud/src/hotel-setupguide.js`). Other hotels: unchanged. **A template hotel made before this change has no `tpl` mark and keeps the old rule**
  (its three steps count at once), so no hotel's percent drops by itself.
- **Time zone.** The owner and managers may change it (`TZ_WHO`); a login that only has the Setup switch may not ("Only the owner or a manager can change
  the time zone."). Every refusal rule is the same as before. The master inside a private hotel is still refused the whole op.
- Tests: `hotel/test/setupguide.test.mjs` (15 groups), `hotel/test/setupguide-ui.test.mjs` (28 steps, computer and phone). `loadfail.test.mjs` and
  `print.test.mjs` answer the new warning in their set-up.
