# HANDOFF — read this first, update it last

Claude and ChatGPT (Codex) both work on this repo. This file is how one picks up where the other stopped.

**Rules (both AIs):**
1. Before starting: `git pull`, read this file (the "Now" section and the newest log entries), then the README of the folder you'll change.
2. After every change you push: add an entry at the TOP of the "Log" (newest first) and update the "Now" section if
   something changed status. Commit it together with the change. Keep entries short and in plain words.
3. Unfinished work: say so in the log ("NOT finished: …, on branch X") so the other AI doesn't build on it by mistake.
4. Never write passwords, keys, tokens, guest/customer data or card numbers here (this repo is public).
5. Folder notes with more detail: `pdfstudio/HANDOFF.md`, `hotel/README.md`, `ledger/README.md`, `source/README.md`, `cloud/README.md`.

---

## Now (state of each product)

**Store POS** (`source/`, Windows + Android tablet + web back office /pos)
- Latest update 1.20.0 (Nov 25): non-owner account sign-ins get no staff PINs; "Reports only" can't change anything on the store PC.
- Google Play (closed test Alpha): 1.20.0 (code 121) uploaded and sent for review on Dec 2 (Play had 1.19.0). After each Android
  release, upload `StorePOS.aab` from release `android-latest` to the Alpha track.
- Card terminal (PAX A35, processor Kurv): POSLink driver built and tested against a mock on branch `card-terminal`
  RELEASED after review (api 303, cloud 23, ui 65). Waiting on Kurv: BroadPOS installed?, terminal IP, EBT/surcharge settings, then a live test.

**Ledger Desk** (`ledger/`, trivedipos.com/books)
- Import page reads **CSV downloads** since Dec 3 (`ledger/app/csvstmt.js`, in the browser, no AI): the account is never guessed; a ledger / journal export is refused.
  A **loan's payment list** (Principal and Interest columns) is entered with one click: bank payments pointed at the loan, an interest line per payment, checked against the bank's balance, Undo.
- Auto-categorize never "remembers" a bank's general wording ("On-Us Check") or a payee that went to 3+ categories (Dec 3). Lines named only with such wording take
  their real name from the memo when the memo repeats the wording and then names the payee (Dec 4; existing lines once per company, `migr4`).
- Reads text PDF statements and, since Nov 28, scanned (picture-only) statements through the owner's AI PC
  (vision model), with bookkeeper checks against the bank's totals. The AI PC program is `ledger/ai-pc/ledger-desk-ai.js`
  — it is copied onto the AI PC by hand (it restarts itself when the file changes).
- AI PC right now: the new PC "trivediai" (RTX 5080, set up Nov 29 from the NAS folder "New PC setup (Ledger Desk AI)").
  Only one AI PC may connect at a time; the AI on "arpitoffice" was turned off.
- Ledger Desk's Frappe Books-inspired workspace adds quick search, phone tabs, dashboard periods, Trial Balance, and General Ledger.
- Sales and purchases: customers, suppliers, items, quotes, cash-basis invoices, supplier bills, discount and print options, and partial payment links.
  Store POS opens stores accessible to the current account. Store sales and stock are still handled there, and no sales or inventory data is posted automatically.
- Invite email setup is available from the invite form, and **Retry email** reuses the same link after a sending error.
- Logins screen (owner): "Delete" removes a login for good (Dec 2). Refused when the login owns any company of books or is an owner
  of a Store POS store ("Turn off" instead). Removes them from shared companies and stores, signs them out everywhere. Their old
  PdfStudio records stay but can't sign in. Endpoint `/api/admin/delete`; test in cloud/test/accounts.test.mjs.
- Manual journals (balanced multi-line, optional store, dated reversals): live since 2026-11-29.
- The November 30 release adds **Delete company** under Company & Backup for saved companies. Only their owners can confirm deletion.
- Remaining Frappe Books work includes returns and credits, invoice taxes, multicurrency, stock reports and synchronization, price lists, loyalty, custom templates and numbering, and regional options.

**Hotel Desk** (`hotel/`, trivedipos.com/hotel) — owner's hotel is INDEPENDENT (not a franchise)
- Live since Dec 3: the **night audit runs by itself at 03:00** (hotel time) when staff did not run it, the paperwork of every audit is saved, and **Run > Night Audit History** reprints the paperwork and the guest folios of any night. The owner's three hotels (Evansville Inn & Suites, One life studio & Suites, Onelife Studio & Suites North) are ON at 03:00; Demo Inn is OFF on purpose. Every number on the Home screen is a shortcut to its list.
- Live since Dec 3 afternoon: the **new look** (printed folio, registration card with the hotel's Notice and two signature boxes, confirmation letter, Guest Folio screen, tabbed Reservation screen; `hotel/app/print.js`). The owner approved the pictures.
- Live since Dec 3 (evening): the **Groups screen, Packages and the crib / rollaway / late-arrival settings are hidden** unless a hotel already has data for them (owner's yes; see Log). Cache tag `?v=20261203l`.
- Live since Dec 3 (evening): the 20-second check redraws the screen **only when something changed** (no more "refreshes on its own", Tape Chart keeps its place; see Log).
- Live since Dec 3 (evening): **clean Reservation / check-in and Guest Folio screens** (plain white page, Stay Info as text with Change Stay, 11 fields removed, "Also on this stay" lines; see Log).
- Live since Dec 3 (late afternoon): Setup pages no longer lose unsaved work to the 20-second screen refresh (`autoRefresh()` skips Setup pages; see Log).
- Live since Dec 3 (late afternoon): the **short-stay price** ("4-night price" per room type: a stay of 4 to 6 nights gets it for every night, 7+ stays weekly) and the **card price** (room price plus a percent when "Pays with" is Card). Both are settings in Setup > Room Types and Rates and are OFF unless a hotel turns them on. Only One life studio & Suites uses them (owner's decision); Evansville and Onelife North leave them off.
- released (branch `hotel-id-photo`): ID photo on every reservation + optional housekeeping view of in-house guests' IDs (see Log, Dec 2).
- released (APK built by android-hotel.yml) (branch `hotel-ai-checkin`, waiting for Claude's review): **AI Check-in** from an ID photo (phone camera, Check in now / Save for the desk, ID photo kept, uses the AI PC's existing jobs). See `hotel/README.md`.
- released (branch `hotel-weekly-rate`, awaiting review): weekly price per room type for long stays (see Log, Dec 2).
- released after review (api 291, ui 65) (branch `hotel-weekly-extend`, awaiting review): weekly billing in complete weeks + automatic weekly extension (see Log, Dec 2).
- RELEASED (code only; not usable until a helper is paired and the A35 is set up; live $1 test with Kurv answers still required) (branch `hotel-pax`, not merged, not deployed): **card terminal for Hotel Desk** (PAX A35 / Kurv) from the front-desk PC through the new Hotel Desk Card Helper and from the Android app. Never tried on a real terminal. See Log, Dec 2.
- Live since Dec 2: owner can **Share this hotel** with any Hotel Desk login (any owner) with a role for that hotel only; per-hotel roles; the shared person is listed with a role drop-down and Remove. Details in `hotel/README.md`.
- Live since Dec 2: one owner with several hotels (master: Add a hotel → existing owner) and per-person hotel access (owner ticks
  "Hotels this person can open" in Setup › Logins; new logins get only their own hotel; managers can't change access).
- Live: booking engine (/hotel/book/<slug>, pay at hotel), Channels screen with Expedia/Booking.com/Agoda connectors
  (sending OFF until approved as a connectivity partner), revenue rules, ~143 settings, 45 extra reports, online
  pre-check-in, backup/restore, CSV import, 4-box Guest Search.
- Waiting on owner: e-mail settings (Gmail app password), monthly budgets, door-lock brand (key encoder),
  decision on Channex (Claude reminder set for Dec 5).

**PdfStudio** (`pdfstudio/`, web + Windows + Android) — see `pdfstudio/HANDOFF.md`
- 1.2.9 (Dec 4): scroll bars with arrows on the page area; sharper scans (4K camera / full-resolution still, 300 dpi pages, PNG for Black & White) and 300 dpi printing. Web + Android on push, Windows via pdfstudio-publish.
- 1.2.7 (Print, Shrink file size, Rotate, light toolbar) is built on branch `pdfstudio-print-shrink-rotate`, privacy page released; Play listing material ready for Dec 3 yet (awaiting review).
- 1.2.6 (Dec 2, Codex): AI scan tools (extract fields from a page, cleaned copy, filter suggestion) using the owner's AI PC
  vision model through the website relay (details `pdfstudio/scan-ai/HANDOFF.md`). Live on web, Android (loads the web editor) and Windows.
  The AI PC program `ledger/ai-pc/ledger-desk-ai.js` changed for this (Dec 1); Codex reports the running AI PC reconnected and is ready.
- 1.2.5: move/resize/remove images already in a PDF, offline English OCR for scans, camera outline follows the page.
- Google Play: PdfStudio closed test (Alpha) now has Android 1.2.6 (code 7), sent for review Dec 2. The app loads the web editor,
  but its own version number only changes when the Android app is rebuilt — since Dec 2 `android-pdfstudio.yml` also runs when
  `pdfstudio/package.json` changes; after each version, upload `PdfStudio.aab` (release `pdfstudio-android-latest`) to the Alpha
  track. Production can be requested from Dec 9 (14 days of closed testing). Branch `codex/pdfstudio-play-publishing`
  (automatic Play uploads; needs Google Cloud setup by the owner) is NOT merged.
- 1.2.4 combines password recovery using the Ledger Desk recovery code with right-click text and image tools. Live on web and Android. Windows auto-update offers 1.2.4.
- 1.2.3 adds pinch zoom to the phone editor and Ctrl+wheel zoom, undo, redo, and page shortcuts to the shared desktop editor. Previously released on Windows.
- 1.2.2: hands-free camera scanning (Codex, Nov 28). 1.2.1: replace text on scanned pages. 1.2.0: e-signature upgrade
  (Gmail sending, signing order, more field types, templates, dashboard, sealed PDF, /pdfstudio/verify).

**Website** (`cloud/`) — trivedipos.com, Cloudflare Worker, deploys on push to main.
- Download page has Store POS, Android apps and MD's IPTV. MD's IPTV pages: /iptv (download, owner's signed copy from KV,
  prefix `iptv`, fallback friend's GitHub release), /iptv/latest.json (what the app's updater reads), /iptv/test (test build),
  /iptv/privacy, /iptv/demo.m3u (free sample list for the app's "Try demo"). Uploads go through branch `iptv-test-apk`.

**MD's IPTV** — separate private repo `atrivedi85/mds-iptv` (has its own HANDOFF/AGENTS notes; read its "Now").
- Fully the owner's app now (friend's GitHub not needed). Released 8.1; 8.2 (Try demo) on branch demo-mode, not merged.
- Google Play: app created in the owner's Play account, most forms done, NOT sent for review yet (details in that repo's HANDOFF).

---

## Log (newest first)

- **2026-12-05 (Claude, cloud)** Master: **Delete this hotel** (Edit hotel window, red button; type the name exactly). `/master/hotelDelete` in hotel-dir.js removes the hotel, its logins/sign-ins and others' access; hotel.js then wipes that hotel's stored data (kind 'wipe', internal only). Used to delete the old "Test" and "Test Hotel" (owner's request). Demo Inn kept (Google Play reviewers). Cache tag 20261205b.

- **2026-12-05 (Claude, cloud)** Hotel Desk AI helpers (owner: "do everything"):
  (1) **Ask Hotel Desk does the job**: orders ("check out 202", "refund $40 to the Visa on 108", "$10 pet fee every night on 214", "move 112 to 115", "extend 108 two nights", "214 and 215 clean", "301 out of order 3 days because leak", "cancel … Smith", "no show 302", "take $120 cash on 202") come back as a CARD; only the person's Confirm runs the normal op (all rules apply). `cloud/src/hotel-act.js` (plain-rule parser first, AI tool `do_action` second). Questions ("is 214 clean?") are never orders.
  (2) **Before-audit check** `cloud/src/hotel-auditcheck.js` (rules, no AI): arrivals not in, due out still in, no room, two in a room, leaving and owes, checked out with balance, cash with card last 4, tax exempt no reason, $0 rate no reason, weekly guest on daily price. Shown before Night Audit (Run anyway / Fix), Run → Before-audit check, GET /auditcheck; "Things to check" section in the nightly e-mail (without arrivals/departures/balances).
  (3) **Voice** `hotel/app/voice.js`: 🎤 (Chrome/Edge speech) in Ask Hotel Desk (auto-sends), AI Check-in, housekeeping "say it" box ("214 clean, 215 dirty" → asks Yes/No → roomCond).
  (4) **Catch up from a report** (managers, Create menu) `cloud/src/hotel-catchup.js` + `hotel/app/catchup.js`: photo or pasted report → rows (rules or AI) → check/tick → Add (resSave, checkIn, post payment). Past arrivals are added from today with the old date in notes.
  (5) Extras: returning guest (GET /guest/lookup by ID number or last+DOB; fills phone/e-mail, shows past stays) after SCAN ID and in AI Check-in; end-of-shift note prefilled; Ask Hotel Desk writes reply drafts / translations ("reply to this review: …", "translate to Spanish: …") with Copy. Help topics added (catchup, askdo). Cache tag 20261205a.

- **2026-12-04 (Claude, cloud)** Hotel Desk AI (owner: "train the AI"; nothing is trained, these are rules and a written guide):
  (1) **NK error fixed**: One life has empty old types (K "King", QQ, STE) next to NK "King"; the AI said "King" and got K (no rooms). Now only room types that have rooms are offered/matched/sent to the AI (`liveTypes` in hotel-ai.js), and a type code typed word for word ("NK") wins over the AI.
  (2) **ID scanner**: `parseLicense` (app.js) cleans scanner text and splits run-together AAMVA lines (guns that send no line breaks), reads expiry (DBA) and ID vs license. AI Check-in has "Scan the barcode on the back of the ID" (gun box, or the phone camera in the Android app, mode 'ai'); the barcode fills the guest boxes exactly, the photo is then not sent to the AI.
  (3) **Ask Hotel Desk "how do I …"**: new hand-written guide `cloud/src/hotel-help.js` (27 topics: refund, payment, check in/out, walk-in, AI check-in, scan ID, reservation, change stay/move, cancel, charge, adjustment, fix payment, shift, night audit, reports, find, housekeeping, out of order, DNR, ID print, folio, company, logins, rates, tape chart, lost and found). How-to questions and orders the chat cannot do ("check them in for the NK") get numbered steps at once without the AI PC; check-in orders get a button that opens AI Check-in with the same words; the AI can also pick `how_to`. Manager-only topics hidden from desk. **When a screen changes, update the steps in hotel-help.js.** Cache tag 20261204t.

- **2026-12-04 (Claude, cloud)** Hotel Desk: **adjustment lines ("ADJ: ...") can now be edited** (Erin): new amount (the size of the credit) or 0 to take it off; its taxes follow; "No tax" works. Other negative lines (voids) still can't. `lineEdit` in hotel-core.js, Edit link rule in app.js folioTableAll. Cache tag 20261204s. Nothing left.

- **2026-12-04 (Claude, cloud)** Hotel Desk Activity (bell panel and "See all"): reservation numbers are shown as **Room ### · Last name** (or "Res #… · Name" when no room yet); search finds room and last name too. Clicking a line opens it: money lines (payments, charges, voids, print folio) open the **guest folio**, other reservation lines open the reservation. `nameRes()` in cloud/src/hotel-notify.js, `nfTarget()` in hotel/app/notify.js. Cache tag 20261204r. Nothing left.

- **2026-12-04 (Claude, cloud)** Hotel Desk: (1) the "edited" tag on a folio line is now a small gold star ★ (hover still shows what it was). (2) ID print: the card is found in the photo by itself (lighter than the desk; Otsu threshold + biggest bright area, `idFindCard` in aicheckin.js) and only the card prints, at about 4.25 in wide, black and white by default; a "Print the ID" window lets the desk drag a new box or use the whole photo. Cache tag 20261204q. Nothing left.

- **2026-12-04 (Claude, cloud)** Hotel Desk: (1) an edited folio line now **keeps its item number and place** for everyone (owner: no extra lines); the reversal and the old line are hidden on screen, print and e-mail; owners/managers see a small "edited" mark (hover = what it was). New `lines.repl` column links the corrected line to the one it replaces; older edits are matched by their reason. The full trail is still in the reports and reservation history. (2) **Print** button on "ID on file" (desk, night, manager, owner; never housekeeping); each print is written on the reservation (op `idPrinted` in hotel-precheck.js). Cache tag 20261204p. Nothing left.

### 2026-12-04 (Claude) PdfStudio 1.2.9: scroll bars when zoomed in, sharper scans and printing (released)
- Milan: zoomed-in pages need scroll bars to move up/down/left/right; scanned PDFs print badly. Page area now has 16 px bars with arrows (desktop; phones keep thin bars). Scans: 4K camera, full-resolution still photo when the phone offers it, pages kept at 300 dpi (was ~180), JPEG 92%, Black & White as PNG; printing at 300 dpi (was 200). Details in `pdfstudio/HANDOFF.md`.
- Tests: t-scrollbars.js (10), t-scan-quality.mjs (9), t-scan-camera.js, t-print-shrink-rotate.js (59), t-scan-math.mjs. NOT tested on a real phone camera or printer. Upload the new PdfStudio.aab to the Play Alpha track.

- **2026-12-04 (Claude, cloud)** Hotel Desk: editing a payment line now has **Paid by** (Cash ↔ card / other payment types, not direct bill) and **Card last 4**. The old line is reversed and the payment is posted again under the new type, so the shift report moves it from cash to the card. Files: `cloud/src/hotel-core.js` (lineEdit), `hotel/app/app.js` (lineEditOpen/Save), test in `hotel/test/api.test.mjs`. Cache tag 20261204n. Nothing left.

### 2026-12-04 (Claude) Hotel Desk Android 1.0.2: androidx.fragment brought to 1.8.5 (Play "outdated SDK" notice)
- Play Console notice (Dec 4): "androidx.fragment:fragment has reported fragment:1.0.0 as outdated". It came in through play-services-code-scanner 16.1.0; `android-hotel/app/build.gradle` now asks for androidx.fragment 1.8.5. Version 1.0.2. Also: 1.0.1 had passed Play's quick checks but was never sent for review; sent on Dec 4 12:35 CT.

### 2026-12-04 (Claude) Hotel Desk: Switch hotel button, Recurring / One time on Post Charge, "By" initials on the folio, Chrome stops saving guest addresses — RELEASED (?v=20261204m)
- **Switch hotel** (top bar, orange, for any login with more than one hotel; not the master, who has "All hotels"): drop-down of their hotels, current one ticked. Removed the duplicate "Switch to ..." items from the name menu.
- **Post a charge:** "One time (post it now)" (default) or "Recurring (every night at the night audit, first one tonight, until check-out)" -> `recurAdd` from today's business date; nothing posted now.
- **By column** on the folio: initials of who posted/changed the line (RHONDA -> RH, JENIFER REFFETT -> JR, automatic audit -> AUD). Blank for the owner: new column `lines.own` set by `addLine` when `this.curOwner` (owner or master doing the action; reset per request and in the timer); older lines are blanked when their user is in kv `ownerNames` (names of owners who have acted since this release). Row hover no longer says "Posted by <owner>".
- **No Chrome "Save address?":** `noBrowserSave()` gives every guest/payment field (ids r_, ai_, gs_, g_, co_, p_, le_, cb_, dnr_, rw_, sh_, u_ and anything in #modal) an unknown autocomplete word, so Chrome neither offers to save nor fills guest details. Owner was also told the per-PC Chrome setting.
- **Line edit stays GM/owner only** (owner reminded): server `lineEdit` refuses other roles; moving a payment to another day/clerk is owner only.
- **Tests:** API 397, UI 106.

### 2026-12-04 (Claude) Hotel Desk: staff see a clean folio (no edit trail); master sees every hotel in "Other hotels" — RELEASED (?v=20261204l)
- **Clean folio (owner):** `cleanFolioLines()` (app.js, and the same in hotel-core.js for the e-mailed folio) leaves out an edited line, its reversal and their tax lines, and takes off "[edited by ...]", "[entered by ...]" and "Corrected (was line N)". Used for front desk / night / housekeeping screens, every printed folio (print.js) and the e-mailed folio. Owners and managers still see the whole trail on screen. Balance unchanged.
- **Other hotels:** the master login now gets all hotels in `/account/users` `hotels` (hotel-dir.js), and the screen saves with `accessAll` so unticking takes a hotel away. Before, only hotels under this hotel's owner e-mail showed.
- **Tests:** API 396, UI 105 (line-edit step checks the clean view).

### 2026-12-04 (Claude) Hotel Desk: Edit on payment lines (owner/manager) — RELEASED (?v=20261204k)
- **Why:** the owner wanted to fix a cash payment (360.00) that was posted on the wrong day.
- **What:** `lineEdit` on a payment: new amount (0 = take it off); the owner can also move it to another business date (14 days back) and another clerk. The old payment is reversed on today's date under the clerk who posted it (so that clerk's day nets out), the corrected one goes on the chosen date and clerk, marked "[edited by ...]". Edited once only (edit the newer line).
- **Tests:** API 396 (new: move today's payment to yesterday for RHONDA), UI 105.

### 2026-12-04 (Claude) Hotel Desk: "Other hotels" button on each login (owner) — RELEASED (?v=20261204j)
- Setup > Logins: owners with more than one hotel get "Other hotels" on each person's row: tick the hotels they may open (same role), Save -> `/account/userSave` with `access` (same call the form below already used). UI 105 passed.

### 2026-12-04 (Claude) Hotel Desk: "Posted for" lists every login of the hotel — RELEASED (?v=20261204i)
- The owner's "Posted for" list on the payment page was built from reservation histories, which /state does not carry, so only the owner showed. Now filled from `/account/users` (names match the user on posted lines, e.g. RHONDA).

### 2026-12-04 (Claude) Hotel Desk: nightly Night Audit report by e-mail — RELEASED (?v=20261204h)
- **Why (owner, with the old system's night audit PDF):** the GM / manager should get the night's report by e-mail every night.
- **What:** `cloud/src/hotel-nightmail.js` builds the report for a business date from what is posted: Room Charges per room (type, folio, guest, source, rate type, normal rate, charged, tax, total, company, var %, checked in by), Complimentary / no room charge, Daily Sales, Receipts by pay method with the clerk, totals by clerk and method, Misc. Charges, Adjustments and Line Edits, Room Status, Guests (Pax). Sent as HTML (plus a short text part) after every night audit (manual op `nightAudit` returns `mails`; automatic one in `auditJob`) to `config.auditMail` (up to 5, saved with `configSave`). Ops: `auditMailSend {date, to?}` (send again), `auditMailPreview {date}` (HTML). `ledger.js sendMail` now sends multipart/alternative when `msg.html` is given (plain text unchanged otherwise); the directory's /internal/mail passes `html` (up to 400 KB).
- **Screen:** Run > Night Audit History: "Nightly report by e-mail" box (owner/manager save the addresses), and per night "View report" / "E-mail report".
- **Not tried live yet:** a real HTML e-mail through the hotel's Gmail (multipart). Addresses not set for any hotel yet.
- **Tests:** API 395, cloud 43, UI 105.

### 2026-12-04 (Claude) Hotel Desk: line edit on tax lines — RELEASED (?v=20261204g)
- **Why (Erin, One life):** besides the charge, managers need to change or remove a single tax (tax-exempt guests).
- **What:** tax lines get the Edit link too (owner/manager). `lineEdit` on a tax line reverses it (`EDIT #<id>: reason`) and posts the new amount, 0 takes it off. Once a tax was edited on its own, its charge line can no longer be edited (no double reversal); the "No tax on this line" box on the charge still takes all its taxes off in one step.
- **Tests:** API 394, UI 105.

### 2026-12-04 (Claude) Hotel Desk: owner can post a missed payment to an earlier day for the clerk; Payment Info explains it is not a payment — RELEASED (?v=20261204f)
- **Why:** Evansville (Rhonda) believed she posted John Cates' cash on Dec 3; the activity log shows only "Changed reservation 10009": she set Payment = Cash on the Payment Info tab, which only says how the guest pays.
- **What:** `post()` (hotel-core.js) takes `bdate` (up to 14 days back) and `asUser` for payments, owner only; the line gets "[entered by <owner> on <today> for <day>]". Transaction Detail shows "Posting date" and "Posted for" (names from reservation histories) to the owner. The reservation's Payment Info tab now says in red that "Payment" there records no money, with a Post Payment link.
- **Tests:** API 393 (new: back-dated payment shows on that day's report for that clerk; 2000-01-01 refused), UI 105.

### 2026-12-04 (Claude) Hotel Desk: line edit for managers, HOME on every window, walk-in must pick a room, Tape Chart history, Cash always on the shift report — RELEASED (?v=20261204e)
- **Asked by:** the owner and Erin (One life manager), from the desks.
- **Line edit** (owner/manager): folio charge lines have an "Edit" link -> new amount and/or "No tax on this line" + a reason. Server op `lineEdit` (hotel-core.js) reverses the line and its tax lines (`EDIT #<id>: reason`) and posts it again; the old line cannot be edited twice (edit the newer one). Nothing is deleted. Reservation history gets a line.
- **HOME** button (top left of every page window, added by the #modal MutationObserver): a reservation/walk-in with changes asks Save / Discard / Stay here (`goHome`, `homeAsk`); unchanged ones and other windows go straight Home.
- **Walk-in Room & Rate:** SELECT on a type with no room picked stays on the step, fills the room list and marks Assigned Room red.
- **Tape Chart:** opens one day before the business date (today's departures show); scrolling back loads past stays from the new `/tapehist` (out stays, 62 days at a time, up to 400 days back). Stays are never deleted after check-out.
- **Shift Reconciliation:** Cash (CA) is always listed, 0.00 with "No cash payments were posted on this day", and the summary has "Cash Taken".
- **Tests:** API 392, UI 105 (new: walk-in room, HOME, line edit, refunds).

### 2026-12-04 (Claude) Hotel Desk: folio marks what looks wrong in red, never blocks — RELEASED (?v=20261204d)
- **Owner rule (Dec 4):** when something looks wrong, highlight it red so the desk fixes it, but do not stop check-in or any other work.
- **What:** `folioIssues()` / `folioWarnHtml()` in app.js: a Cash or Check payment carrying a card's last 4 is a red row with a note; "Pays with" Card but every payment cash/check (or the other way round) gives a red "Please check" note above the lines. Nothing is refused.
- **Evansville, Dec 4 (read only, nothing changed):** room 109 Cates (id 9) has no payment in Hotel Desk at all (history: created, checked in, dates corrected); the hotel has no Cash payments posted at all; on Dec 3 the only payment was Visa 270.00 room 168. 13 of 15 active stays there are marked tax exempt with weekly prices typed per night (e.g. 340/7 = 48.58), so no tax lines post. Reported to the owner.
- **Tests:** UI 102 steps passed.

### 2026-12-04 (Claude) Hotel Desk: refunds to a card, deposit returns, Post Payment in the reservation window, folio like the owner's example — RELEASED (?v=20261204c); One life card price OFF
- **Owner asked:** refund to a credit card, not only cash; deposit returns at check-out (cash or card, the way it was paid); Post Payment reachable from the reservation (Evansville); the folio to look like his desk system (photo); keep pet and recurring fees and taxes on their own lines (they already are).
- **What (hotel/app/app.js):** Transaction Detail page: Guest Refund shows "Refund to" (Cash, the card types, Check) and Card last 4 for cards (required). A card or check refund is posted on that card's code with `refund: true` (server already supported it: positive line "Visa refund"), so the shift report takes it off the card total; Cash refund stays code GR. Picking Guest Refund fills the amount with the credit balance and "Refund to" (and last 4) from the guest's latest payment. Reservation Actions: Post Payment (`postPay` -> folio -> payment page). Folio: centered title, grey "Viewing lines" bars, striped rows, posting time 12/4/26 03:11 (`fstamp`), payments named "<type> Payment" (`folDescr`), big balance.
- **Live data, One life studio & Suites (owner's OK):** card price set to 0 (`configSave cardPct:0`); in-house stays 8, 9, 19 (rooms 108, 180, 220) re-priced for nights not yet charged (resSave rateManual:false); adjustments: room 181 Fisher RM -8.48 (rate had been typed with tax, now 65.00 total, balance 0), room 275 Ephesiens RM -2.43 (card price off; his 130.00 is posted as Cash but has a MasterCard last 4: desk to check). Rooms 238 and 150 kept last night's card price (paid by card) unless the owner says otherwise. Evansville opened again after.
- **Found:** the One life desk expects a Two Doubles night at 69.00 with tax; the setting is 60.87 (70.00). Owner not asked to change it yet.
- **Tests:** UI 100 steps passed (new: Post Payment from the reservation, refund to a card); the known flaky "20-second check" step failed once at the end (timing).

### 2026-12-04 (Claude) Hotel Desk: open screens switch to a new release by themselves — RELEASED (?v=20261204b)
- **Why (owner):** after a release some desks stayed on the old screens. He asked for everyone to be logged out on every update; done as an automatic page reload instead (same result, the sign-in stays, nobody types the password again). Told the owner.
- **What (end of hotel/app/app.js, `verCheck`):** every 2 minutes and when the tab comes back, fetch the page's own index.html (`?_vc=`, no-store) and compare its `app.js?v=` tag with the loaded one (`MY_V`). Newer: reload at once (`_v=<tag>` added to the URL) when no window is open and nothing is being typed; otherwise a red bar ("Hotel Desk was updated ...") and the reload as soon as the window is closed, at the latest after 30 minutes. So bumping the `?v=` tag in index.html is what makes desks move.
- **Note:** desks still on a version older than 20261204b do not have this code: they need one manual refresh (F5, or close and reopen the app).
- **Tests:** UI 99 steps (new: release while a window is open -> bar, close -> reload).

### 2026-12-04 (Claude) Hotel Desk: cash and change, Transaction Detail payment page, CHECK OUT on Departures, Cancel next to Save — RELEASED (?v=20261204a), owner approved the pictures
- **Why (owner, with photos of the desk system he likes):** Cancel next to Save and both in the middle; "Cash deposit" should read "Cash"; know how much cash was handed over and the change to give back (rent 60, pays 100 -> 40 back); payment screen and Departures list "should look like this".
- **What (hotel/app/app.js, style.css):**
  - Reservation window: SAVE CHANGES + CANCEL centered (`.savebar`); last wizard step: CHECK IN NOW / BOOK RESERVATION + CANCEL centered (`.wzbar`).
  - Guarantee "Cash deposit" is still the stored value (server checks, old stays) but shows as "Cash" (`GTD`, `gtdTxt`), also in the Arrivals/Guarantee report columns.
  - Walk-in / new reservation with Cash (Pays with = Cash or guarantee Cash): `cashBox()` shows the amount due (stay estimate with tax), Cash received, Change to give back / Still owed. On save the amount kept (received minus change, at most the amount due) is posted as a `CA` payment with the comment "Cash received X, change Y", then a big "Give the guest change" box (`changeBox`, one button "Change given"). If posting fails the stay is still saved and a box says to post it on the folio.
  - Post Payment is its own page "Transaction Detail" (`payPage`, `payPageRows`): Payment Method, Comments, Amount (balance), Card last 4 (card types only), Cash Tendered + Change Due (Cash only), CANCEL / SAVE centered, Overview with Post Date, Shift, User ID. Same field ids as the old small form, so `postSave` is shared. Charges and adjustments keep the small form.
  - Departures: columns like the owner's photo (Guest Name, City, Postal Code, Room #, Type, Condition, Rate Plan, Company, Group, Balance) and a CHECK OUT button per in-house row (`quickOut`): money owed opens the folio (owner/manager may check out anyway).
- **Tests:** API 391; UI 98 steps (new: cash walk-in + change box + folio Cash payment + Save/Cancel bar; Departures CHECK OUT). Pictures were in /tmp only (made-up data).
- **Not done:** opening a physical cash drawer (a browser cannot; needs a helper program on the desk PC and the drawer's connection — asked the owner what drawer he has). The UI step "the 20-second check leaves the screen alone" fails now and then on timing (about half the runs on Dec 4); traced twice, no redraw from the new code; not fixed yet.

### 2026-12-04 (Claude) Ledger Desk: lines named only with the bank's wording take their real name from the memo — RELEASED
- **Why:** the owner was shown a picture of his Transactions screen where every line was named "On-Us Check" and the payee was only in the small memo text, and said yes to using the memo text as the name.
- **What** (`C.isBankWording`, `C.realPayee` in `ledger/app/core.js`; `nameFromMemo` and `migr4` in `ledger/app/app.js`): when a line's name is only banking words and its memo starts with that same wording followed by a real name, the line takes the rest of the memo as its name. The bank's own name stays in `origPayee`, the memo is untouched, and duplicate checks still go by `origPayee`.
  - New statements: at read time, so the review already shows who was paid.
  - **Lines already in the books: once, when each company is opened** (`migr4`), only lines from bank files whose name nobody changed. A toast says how many. No category, amount or date is changed.
  - "CK # 1176", "TRANSFER TO LOANS …", a bare fee: the rest is banking words too, so those stay as the bank wrote them.
- **Effect:** those lines can now be grouped ("Group by payee"), remembered ("Same as before for this payee"), searched and used in a rule by their real name. Checked beforehand on real books, read-only: 1,087 of 1,507 lines get a name, 58 different names, no line renamed by hand is touched.
- `BANK_WORDS` / `isBankWording` moved from `app.js` to `core.js` (so Node tests can load them).
- Tests: `ledger/test/realpayee.test.mjs` (new, 17 checks), `ledger/test/categorize-e2e.mjs` (now 24 checks: import, group, memory, same file again, the one-time update and that it is saved and not repeated).
- **NOT built:** a name for check lines from the check number ("CHECK 1176"), names for banks whose memo does not repeat the wording, and stripping bank wording from the FRONT of a name that also holds the payee ("POS PURCHASE SAMPLE STORE").

### 2026-12-03 (Claude) Ledger Desk: a loan's payment list is entered with one click — RELEASED
- **Why:** after CSV import went live the owner asked that loan payment lists be handled inside Ledger Desk, without sending the file to anybody.
- **What:** drop the bank's loan payment CSV (Principal and Interest columns) on the Import page or into the AI Assistant chat. The card "Loan payment list" shows a plan and, after **Enter**, does the house method: each payment already in a bank account is **pointed at the loan** (category = the loan account; payee, memo, date, amount untouched), and **one line per payment is added on the loan account for its interest** (Interest Paid, `source: 'loan'`, `fitid` `loan:date:paid:interest:n`). A late charge is one more line (Bank & Card Fees). No AI model is involved: every amount comes from the file or the books.
- **Nothing changes until Enter**, and the same file again changes nothing ("Already entered"; lines typed by hand before this feature count too).
- **The check:** before and after Enter the card says whether the loan in the books owes what the bank's list says after the last payment it could follow (green / red with the difference).
- **Loan account:** never guessed. Pre-picked only when exactly one loan account's balance agrees with the file (an empty account proves nothing). "New loan account…" makes one on Enter. A new or empty account gets a **starting line** (what was owed before the first payment entered, against Opening Balance Equity): dated at the books' earliest opening line when that is within 35 days before that payment, else the day before it.
- **Left out, in words:** a payment that is not in a bank account yet (nothing at all is entered for it; import the bank statement and drop the file again), payments before the books or the loan account start, escrow amounts and reversed payments (not built).
- **Undo:** in the toast and as a button on the card while it is open. There is still no history of the books on the server.
- Code: `LedgerCsv.loanPlan` in `ledger/app/csvstmt.js` (pure, unit-tested), `loanBooks` / `loanInit` / `loanCard` / `loanEnter` / `loanUndo` in `ledger/app/app.js`, `.csv` hand-over in `ledger/app/aichat.js`, `source:'loan'` in `ledger/app/aitasks.js`. README: "Loan payment lists".
- Tests: `ledger/test/loanplan.test.mjs` (82 checks), `ledger/test/loan-e2e.mjs` (54 checks), plus the whole Ledger set. Built by a helper on branch `ledger-loan-import`, reviewed and extended by Claude.
- **NOT built:** escrow, reversals, payments made from an account that is not in these books, loan statements that are PDFs, and taking the payee from the memo for banks that name every line the same (asked of the owner, no answer yet).

### 2026-12-03 (Claude) Hotel Desk: the box to fix is marked red and the screen jumps to it; Android app opens the camera straight away — RELEASED (?v=20261203m), Android 1.0.1 built
- **Why (owner, with phone photos):** AI Check-in said "Pick the room type" at the top but the Room type box was far down the page, and nothing showed which box to fix. On the Android app every "Take a photo" asked "Camera or Files" (and Personal / Private) first.
- **What:** `fixBox(list, errSel, msg)` in `hotel/app/app.js`: marks each box red (`.fixme`) with a short message under it (`.fixmsg`), scrolls to the first one and puts the cursor in it; the mark goes away when the box is changed. Used by AI Check-in (when the card opens and on Save / Check in: last name, room type, nights, no free room; `aiProblems()` in aicheckin.js) and by the New Reservation / Walk-In steps (dates, last name, room type). Plus: any error text that appears in a window is scrolled into view (a MutationObserver on `#modal`).
- **Android:** `MainActivity.launchChooser` opens `ACTION_IMAGE_CAPTURE` directly when the page's input asks for the camera (`capture=`); "or choose a picture" still opens the file picker. Version 1.0.1. The new .aab must still be uploaded to Google Play by the owner (closed testing); the APK at trivedipos.com/hotel/app updates by itself.
- **Tests:** API 391, UI 96 steps (2 new: wizard last name, AI Check-in unknown room type; the test's stand-in AI answers no room type for "spaceship").
- **Not done:** other windows (Setup pages, folio pop-ups) still show their error text only at the bottom (now scrolled into view) without marking a box.
### 2026-12-03 (Claude) Ledger Desk: Auto-categorize no longer "remembers" a bank's general wording as a payee — RELEASED
- **Found while entering a loan by hand:** one bank puts general words ("On-Us Check", "Miscellaneous Charge") in the payee of most lines; the real text is in the memo. "Same as before for this payee" (`memorized()`) went by the payee alone and took the category of whichever line came last. In real books that meant: one click on **Auto-categorize** would have sent about 500 unrelated lines to one category, the next statement import would have done the same to new lines, and after categorizing one such line the toast offered "Also do 496 more".
- **Fix** (`ledger/app/app.js`):
  - `isBankWording(payee)`: every word is a banking word (`BANK_WORDS`), or there are no words ("On-Us Check", "POS Purchase", "CHECK 1234", "Online Transfer to CHK"). Such a payee is **never remembered** (`memorized()`, `autoCategorize`) and **never grouped as similar** (`similarKey`: no big group under Uncategorized, no "Also do N more").
  - A payee whose lines went to **three or more different categories** is not remembered either. A payee with one or two categories works as before (the newest line wins).
  - Bank Rules and the built-in merchant list are unchanged, so "SERVICE CHARGE" and the like are still filled in by the merchant list.
- Test: `ledger/test/categorize-e2e.mjs` (12 checks: Auto-categorize, groups, an import). Paragraph in `ledger/README.md`.
- What the owner may notice: lines whose payee is only banking words, and stores whose lines went to 3+ categories, now stay uncategorized after Auto-categorize instead of getting a guess. The AI Assistant's Sort still suggests categories for them.
- **NOT built:** taking the payee from the memo for such banks, so those lines can be grouped and remembered by their real text. Until then they are sorted one by one or with the AI.

### 2026-12-03 (Claude) Ledger Desk: the Import page reads CSV downloads — RELEASED
- **Why:** the owner asked "can we have ledger desk read the csv file as well".
- **What:** Import › **Choose .CSV file…** (or drop a `.csv`) reads a bank or card CSV in the browser (`ledger/app/csvstmt.js`, no AI) and shows the same review card as a .QBO or PDF, with `source: 'csv'`. The menu entry is now "Import .QBO / CSV / PDF".
- **The account is never guessed.** A CSV does not say whose it is, so "Choose the account…" is shown and Import stays off until one is picked. It is pre-picked only when the file itself names an account and exactly one open bank or card account ends with those 4 digits (the card says so). If the file names an account that another of the owner's companies has and this one does not, a red notice says so.
- **Money in or money out:** Debit / Credit columns need no guessing. With one Amount column: the file's running balance decides, else a type column, else (for a card) mostly-plus means charges, else minus is money out. Amounts with no minus sign anywhere take their direction row by row from a Debit / Credit column; rows it cannot tell are named in a red warning. The card says in words what was decided, and "These are backwards" swaps it.
- **Never imported:** a **loan's payment list** (a file with Principal and Interest columns) gets its own card with the totals and each payment's interest, and only a Close button; a **ledger or journal export** (accounts by name with Debit and Credit columns, or a Split column) is refused with a pointer to Restore from QuickBooks.
- **Duplicates:** an overlapping CSV gives the same ids and is skipped; CSV rows are matched against QBO / PDF rows already in the account (and the other way round) by amount and date. That matching now pairs **same-day rows first, then the nearest day within 3 days** (`dupCheck`; it also changes PDF-against-QBO matching, for the better: a payment that repeats every few days is no longer mistaken for the one before it). Deleted CSV rows are remembered.
- **Opening balance** for a new account from a CSV is offered only while the rows follow the file's own running balance (not after a swap).
- Files: `ledger/app/csvstmt.js` (new), `ledger/app/app.js`, `ledger/app/bridge.js` (script list), `ledger/app/aitasks.js`, `ledger/app/aichat.js` (hint text), `ledger/app/index.html` (menu word), `ledger/README.md` ("CSV statements"), tests `ledger/test/csvstmt.test.mjs` (119 checks) and `ledger/test/csv-e2e.mjs` (49 checks). Built by a helper on branch `ledger-csv-import`, reviewed and extended by Claude.
- Tests run: both CSV tests, `scanstmt.test.mjs`, `pdfrepair.test.mjs`, cloud tests, `scanned-e2e.mjs`, `workspace-e2e.mjs` (needs `NODE_PATH=/opt/npm-tools/node_modules` on the cloud machine), `invite-email-e2e.mjs`.
- **NOT built:** an importer that enters a loan payment list by itself. The house method, done by hand for now: point each bank payment at the loan account (a transfer), and add one line per payment on the loan account for its interest (category Interest Paid); a new loan account starts with what was owed before the first payment, against Opening Balance Equity. The owner has been asked whether he wants it built.
- Limits (also in `ledger/README.md`): a decimal comma (`1.234,56`), a date or amount spread over several columns, several accounts with no account column.
- Noticed during this work and fixed in the entry above: "Same as before for this payee" and a bank's general wording such as "On-Us Check".

### 2026-12-03 (Claude) Hotel Desk: Groups screen, Packages and three settings hidden unless a hotel uses them — RELEASED (?v=20261203l)
- **Why:** after the 11 fields were deleted from the reservation screens the owner was asked whether the rest of those features should go from the screens too. His answer: yes.
- **Rule: hidden everywhere unless this hotel already has data for it.** Nothing was deleted and the server is not changed, so a hotel that has such data still sees and can manage it. On Dec 3 none of the six hotels on the system (three real, Demo Inn, two test hotels) had a group, a package, a crib / rollaway fee or the late-arrival rule on.
- **Groups** (`usesGroups()` = the hotel has any group, cancelled or past too): the Groups tab, "Group Master" in the Find and Create menus, "Find Group Master" on Home, the Groups Home tile (also in the quick-link editor and in a saved list), the "Group Reports" category.
- **Packages** (`usesPackages()` = the hotel has a package): "Packages" in the Manage menu and on the Setup home, the Packages Home tile, the "Package" column of the In House list and of the Reservation Activity report.
- **Settings** (`RU_RETIRED` in `hotel/app/rules.js`): `rollawayFee` and `cribFee` (Setup > fees) show only when above 0, `holdLate` ("keep a booking with a late arrival note", Setup > Arrivals and No Shows) only when on. A hidden setting keeps its saved value when the page is saved.
- **To switch one back on for everybody:** make `usesGroups` / `usesPackages` (one block above `NAV` in `hotel/app/app.js`) return true, or delete the line in `RU_RETIRED`. To make a first group or package in a hotel that has none: open the screen from the browser console (`view.name = 'groups'; render()` or `view.name = 'setup'; view.setup = 'packages'; render()`), or create it with `op(...)`; the links come back by themselves once it exists.
- Not hidden (harmless, show nothing or "BAR" without data): the "Rate Plan" and "Group Name" columns of the reservation lists, the `grouppickup` report when opened directly.
- Files: `hotel/app/app.js`, `hotel/app/rules.js`, `hotel/app/index.html` (tag), `hotel/test/ui.test.mjs` (two new steps), `hotel/README.md` (paragraph "Switched-off features"). Built by a helper on branch `hotel-hide-unused`, reviewed by Claude.
- Tests: API 391, cloud 43, UI 94 steps.
- Still waiting on the owner: the Evansville Inn & Suites logo file (he is looking for it).

### 2026-12-03 (Claude) Hotel Desk: the screen no longer "refreshes on its own" — RELEASED (?v=20261203k)
- **Owner's report:** "whenever they're using the system on the web page it just wants to refresh on its own every now and then." Cause: the 20-second check (`autoRefresh()` at the end of `hotel/app/app.js`, there since Nov 16) fetched the state and **redrew the whole screen every time, even when nothing had changed**. Measured on the old code: every screen was redrawn every 20 seconds; the **Tape Chart jumped back to its first room** (the chart has its own scrollbars and their place was not kept), highlighted text was dropped, an open menu closed.
- **Fix 1:** the check now compares the answer with the state it already has (`stateSig()`, everything except the server clock `at`) and **does nothing when they are the same**. It redraws only when another computer, the night audit or a website booking really changed something. It checks again after the answer arrives (a window opened or typing started meanwhile: leave the screen alone, the next check catches up). When the tab comes back to the front it checks at once.
- **Fix 2:** when the same screen is redrawn, `render()` keeps the place of the boxes that scroll by themselves (`main .wrap`, `main .tside`: the Tape Chart, its side list, wide tables), not only `<main>`.
- **Fix 3:** the **Online selling** screen had the same lost-work problem as Setup (typed Online booking settings went back to the saved value on a redraw). `holdsWork()` now covers every Setup page except Card Terminal and Online selling except its two plain lists (Booking requests, Channel bookings): the check leaves those screens alone.
- The Card Terminal setup page is still redrawn every 20 seconds (it reads its own data: that is how a helper shows as "Connected").
- Measured after the fix (script with 16 screens): nothing is redrawn when nothing changed; a booking made "on another computer" shows up at the next check and the Tape Chart stays where it was.
- Files: `hotel/app/app.js` (`autoRefresh`, `stateSig`, `autoBusy`, `holdsWork`, `render`), `hotel/app/index.html` (tag), `hotel/test/ui.test.mjs` (new last step), `hotel/README.md` ("Rules worth knowing": the 20-second check).
- Tests: API 391, cloud 43, UI 92 steps.
- To know: a screen that reads data which is NOT in `/state` and must stay live needs its own refresh now (no more free redraw every 20 seconds). Known: Online selling's lists reload when a real change redraws them or when their tab is clicked. Clock-only things (the "Good Morning" greeting) change at the next real redraw or click.

### 2026-12-03 (Claude) Hotel Desk: clean Reservation / check-in and Guest Folio screens, 11 fields removed — RELEASED (?v=20261203j)
- **Why:** the owner found the Reservation window and the Guest Folio "too busy" and showed photos of a classic desk system he finds clean ("make it look just like this"), then marked the fields to delete on his phone. He saw pictures of the result and said go live.
- **Removed from the Reservation window and the New Reservation / Walk-In steps** (owner's list): Suppress Rate, No Post, Arriving late, Connecting rooms, Crib, Rollaway, Group, Package, Children's ages, Market Segment, Booked By / Caller (plus the dead "Rooms" box in step 1). **The server is not changed**: it still accepts and obeys them (Groups screen "add reservation", AI check-in, imports, old reservations). Because some change money or paperwork while invisible (No Post, package, crib / rollaway fee, hidden rate, group rate), a reservation that still carries one shows a small grey block **"Also on this stay"** with a link to take it off (`stayOff`). On Dec 3 none of the three hotels used any of them (no groups, no packages, no crib / rollaway fee; one stay at Evansville had Crib ticked).
- **Clean page look** for the three page windows (`<div class="mback pgback"><div class="mbox page">`: Reservation Information, Guest Folio, New Reservation / Walk-In): a plain white full-screen page, thin title, small grey labels, 28px fields, small flat UPPERCASE buttons, tabs as small boxes, plain action links. One CSS block at the end of `hotel/app/style.css` ("Clean page look", every rule starts `#modal .mbox.page`); the older iOS layer stays for the small pop-ups, Home and lists.
- **Stay Info is plain text** (three columns). **Change Stay** or a click on a value shows the fields (`ED.stayEdit`); the blue rate opens the rate box (`ED.rateEdit`); Payment Info has **EDIT PAYMENT INFORMATION** (`ED.payEdit`). The fields keep their ids and stay in the page (hidden) so `readForm()` and the change handlers work as before. One **SAVE CHANGES** button bottom left; the old Close / Save / red Cancel footer is gone. Actions: the daily ones in a fixed order, the rest behind **More** (Undo Check In, E-mail Confirmation, pre-check-in links, Take Card Payment, ID on file, Rewards, Do Not Rent).
- **Guest Folio**: same look, "Viewing lines" above and below, dashed lines only under the header and above Balance, actions in groups, no extra "Close" (Back opens the Reservation window, Back there closes). On a phone the Item # and Posting Date columns are hidden.
- Names show as typed (no more uppercase) in the title and Overview. Duplicate no longer copies group, package, crib, rollaway, Suppress Rate, Market, Booked By.
- Files: `hotel/app/app.js` (`resForm`, `readForm`, `wizForm`, `wizSide`, `drawFolio`, `folioTable`, `postOpen`, handlers `stayEdit rateOpen moreActs stayOff payEdit changeStay`), `hotel/app/style.css`, `hotel/app/index.html` (tag), `hotel/test/ui.test.mjs`, `hotel/README.md` (section "Clean page look and the deleted reservation fields"). Built by a helper on branch `hotel-clean-screens`, reviewed and polished by Claude.
- Tests: API 391, cloud 43, UI 91 steps (4 new: deleted fields, "Also on this stay", view / edit state, white full-screen page; `HOTEL_SHOTS_DIR=<dir>` adds a picture step).
- NOT done / to ask the owner: the Groups screen and the Setup pages for packages and crib / rollaway fees still exist (he was asked whether to remove them too). The Notes tab history still shows raw text like `Changed stay: ["2026-12-05",...]` (old, ugly, not touched). Small pop-ups (check-out window, ask boxes) keep the older look.

### 2026-12-03 (Claude) Hotel Desk: Setup pages no longer lose work that is not saved yet — RELEASED (?v=20261203i, same push as the entry below)
- Found while chasing a UI test that failed now and then at different steps. The screen refreshes itself every 20 seconds (`setInterval` at the end of `hotel/app/app.js`, there since Nov 16) unless a window is open or the cursor is in a field. A Setup page loads itself again from the server when it is redrawn, so once the cursor left the field the refresh **silently threw away unsaved work**. Checked on the old code with a script that waits 21 seconds: an added Cancellation Tiers line gone, a typed Stay Rules number back to the old value, a checked Import Data file back to step 1, typed Policies words gone, a typed terminal name / IP on the Card Terminal page gone. Only the table pages (Room Types, Rooms, Taxes ...) survived, thanks to `sdRead()`.
- Fix: the timer now calls `autoRefresh()`, which does nothing while a Setup page is open (`view.name === 'setup' && view.setup`). The Setup home list and every front-desk screen refresh as before. The Card Terminal page is the exception (it must redraw to show a helper as "Connected" while pairing): `kKeepTyped()` in `hotel/app/card.js` turns typed rows into the unsaved rows (`K.terms`) before the redraw. Same script on the new code: everything kept.
- Tests: new UI step "Setup pages keep unsaved work" (calls `autoRefresh()` directly, no 20-second wait). UI 87 steps.
- NOT done: other screens were not checked one by one for the same thing (work kept outside a window and outside a field). The "Wait for the terminal" seconds on the Card Terminal page are not kept through a redraw. After leaving Setup the lists can be up to 20 seconds behind (they catch up at the next refresh). See "Rules worth knowing" in `hotel/README.md`.

### 2026-12-03 (Claude) Hotel Desk: short-stay price ("4-night price") and card price — RELEASED (?v=20261203i), both OFF by default
- Why: One life studio & Suites sells a daily, a weekend, a 4-day and a weekly price, each with a credit-card price (cash + 4%). A clerk (Erin Walker) tried them as "rates by date" lines for all 7 days, which changed every stay, and removed them again. Owner's decisions: a stay of 4, 5 or 6 nights gets the 4-day price for **every** night and 7+ stays weekly; with "Pays with" = Card every room night is 4% higher (in the room price, no fee line); only One life studio & Suites gets them.
- **Short-stay price**: `config.midNights` (0 = off) and `mid` per room type. `shortNight` / `rateFor` in `cloud/src/hotel-core.js`: weekly blocks first, then the nights that are left get the short-stay price when there are at least `midNights` of them (3 = normal; 4-6 = short-stay; 7 = weekly; 11 = 7 weekly + 4 short-stay). It beats a "rates by date" line, never touches typed / group / company rates. `r.sp` marks such a stay; `r.wk` still means weekly only.
- **Card price**: `config.cardPct` (0 to 10, 0 = off), `cardUp`: the last step when nights are priced, only for `payType === 'Card'`, never for typed / group / company / day use, never in public quotes, not for bookings from a site or channel. Changing "Pays with" re-prices only the nights not yet charged. `r.cardNights` lists the card-priced nights.
- **Stay ends too short** (`weeklyPlan` / `weeklyFix` in `hotel-rulesrun.js`): nights already charged go to the price the real length earns (weekly -> short-stay or normal, short-stay -> normal; a card night to the card version), one extra line per night, never a refund. A hotel without the short-stay price keeps the old "Weekly rate not reached" words exactly.
- Screens: Setup > Room Types and Rates (two fields, and the price column appears once the stay length is saved), walk-in and reservation (price tag "4-night price", note "Card price (+4%)"), booking page tag, AI Check-in preview, room_types.csv in the backup. Full write-up in `hotel/README.md` ("Short-stay price and card price").
- Tests: new `hotel/test/pricing.test.mjs` (20). API 391, cloud 43, UI 87 steps (86 + the step of the entry above). `UI_DEBUG=1` makes the UI test print page errors as they happen.
- UI test made steadier: `savedBy(selector)` in `hotel/test/ui.test.mjs` clicks a Save button and waits for **its own** "Saved." message. The message stays on screen 2.6 seconds, so the old way could take the message of the save before and look at the page too early (it failed now and then with "two tiers expected, found 0" in the Cancellation Tiers step). Use `savedBy` for new steps that save and then wait for "Saved".
- Live settings (not code), One life studio & Suites only: short-stay from 4 nights; 4-night price per night before tax NK / NHK / Q 46.74, NDD 52.17, NKS / NHKS 67.39, NDDS 73.92 (Erin's numbers; K, QQ, STE have no rooms and no 4-night price); card price 4%.
  Saved on Dec 3 after the deploy and checked with the desk quote (read only, no test booking): King 3 nights 56.52 = $195.00 with tax, 4 nights 46.74 = $215.00 (also with a weekend inside: the weekend line does not add), 6 nights $322.50, 7 nights weekly $322.00, 11 nights = 7 weekly + 4 at 46.74; King Suite 4 nights $310.00, Two Doubles Suite $340.00, Two Doubles 4 nights **$239.96** (52.17 comes to $59.99 a night with the two taxes; 52.18 would make it $240.00 even, the owner was told). Card prices: 46.74 -> 48.61, 52.17 -> 54.26, 67.39 -> 70.09, 73.92 -> 76.88 (two are one cent above the card prices Erin had typed, 48.60 and 76.87). The hotel had 2 in-house stays (both typed rates) and no future reservations, so nothing existing changed. Evansville, Onelife North and Demo Inn: both settings 0 (checked).
- Known and left alone (existing behaviour, see the README): nights added by the weekly auto-extend copy the first night's price; a later re-pricing of an in-house stay uses today's prices for the nights not yet charged. Adjustment lines post on the business date of the check-out, not the night's date.
- NOT finished: no automatic weekly pet fee (the desk posts "Pet Fee Weekly" by hand); ID reading still on the old model; Evansville has no logo yet.

### 2026-12-03 (Claude) Hotel Desk: the hotel's logo on every printout — RELEASED (?v=20261203h)
- The owner wants the logo on everything that is printed. The folio, registration card and confirmation letter had it (`pfLogo` in `hotel/app/print.js`); now `letterHead()` (shift report, company statement, rooming list) and `sheet()` (every report, the night audit paperwork, the housekeeping list) in `hotel/app/app.js` carry it too (`.lh-logo`, `.sh-logo` in `style.css`, small on report sheets).
- `printHtml` waits for a logo that is not loaded yet before it prints. `pfBrand()` takes the logo of the hotel that is open now (`S.brand`) first; a folio opened earlier is only the fallback, so a master who switches hotels can not get another hotel's logo on paper.
- The logo is the one saved under Sell Online (`sellSave {online:{brand:{logoId}}}`, served at `/hotel/book/<slug>/img/<id>`). Both OneLife hotels have theirs. **Evansville Inn & Suites has none yet: the owner was asked for the file.**
- Tests: API 371, cloud 43, UI 85 steps (new step: logo on report sheets and letterhead, none when the hotel has no logo).
- In progress: branch `hotel-pricing-tiers` (helper): the short-stay "4-day price" and the card price (+4%), brief in the Dec 3 entry below. The owner said (Dec 3): ONLY One life studio & Suites gets them; Evansville and Onelife North stay as they are (both settings off there).

### 2026-12-03 (Claude) Hotel Desk: new look for the folio, registration card, confirmation letter, Guest Folio and Reservation screens — RELEASED (?v=20261203g); AI training run 3 finished (report only)
- **New look** (branch `hotel-folio-redesign`, merged after the owner approved pictures): `hotel/app/print.js` (`folioPrintHtml(f)`, `regPrintHtml(r, sig)`, `confPrintHtml(r)`, `pfWaitImages`), new Guest Folio screen and a tabbed Reservation window (Stay Info / Guest Info / Payment Info / Notes) in `app.js`, styles in `style.css`. The registration card prints the policy lines, **Notice:** with the whole `config.regText` (limit raised from 1500 to 4000 characters), Guest Signature and Desk Clerk Signature boxes, Printed On and Checked In By. Rows and sentences whose value is empty (phone, fax, e-mail) are left out. The folio prints `policyLines()` only, not the Notice.
- **Night Audit History** now prints the same new folio (`ahFolioHtml` calls `folioPrintHtml`, with one line on top saying which night it is) and waits for the logo before printing.
- UI test: the extra print screenshots are only written when the environment variable `HOTEL_SHOTS_DIR` is set. Tests: API 371, cloud 43, UI 84 steps.
- **AI training run 3 on the AI PC finished 12:50** (llama.cpp packing worked for all three, also the vision model with its projector). Exam, old against new, report only (`--no-switch`): bookkeeping 72.3% -> 85.3% (44 held-out questions from the owner's books, practice on 4,404 transactions), Ask Hotel Desk 7.9% -> 95.4% (239 made-up questions; the old model names the tool but leaves out the JSON with the params, so the live assistant fails on most questions today), reading IDs 91.7% -> 97.9% (88 made-up ID pictures). New models sit in Ollama as `trivedi-ledger:20261203-1224`, `trivedi-hotel-ask:20261203-1226`, `trivedi-idread:20261203-1227`. **Switched Dec 3 14:44 after the owner said "switch"**: bookkeeping (`ledgerModel`) and Ask Hotel Desk (`hotelAskModel`) now use the new models (one-time `ai-train\switch_models.py` on the AI PC: the normal `apply_switches` on the saved exam report, no second exam). Ask Hotel Desk was tried live on Demo Inn right after: it understands and answers in under a second. **ID reading is NOT switched** (`idReadModel` unchanged; `trivedi-idread:20261203-1227` waits in Ollama until it was tried on a real license). To go back: clear `ledgerModel` / `hotelAskModel` in the AI program's config.json on the AI PC (never copy that file: it holds the AI key).
- **Live changes (not code)**: Evansville Inn & Suites: room 160 is a Queen again (NQ; it was set to NK while its guest was booked NQ, which showed NQ -1 on Home), check-in time 15:00 (was 07:00), check-out 11:00. One life studio & Suites: pets policy set like Onelife North (owner's choice).
- NOT finished / next: the **4-day price** and the **card price** (owner's choices Dec 3: stays of 4 to 6 nights get the 4-day price for every night, 7+ weekly; with "Pays with" = a card every room night is 4% higher). Erin Walker (One life studio & Suites) tried them as rate lines and removed them again; her numbers before tax per night: 4-day NK/NHK/Q 46.74, NDD 52.17, NKS/NHKS 67.39, NDDS 73.92; card = +4%. No screen yet for `bdateCatchUp`.

### 2026-12-03 (Claude) Hotel Desk: automatic night audit + Night Audit History + Home shortcuts — RELEASED (?v=20261203b); ai-train packs models through llama.cpp — pushed, run 3 in progress on the AI PC
- **Automatic night audit** (`cloud/src/hotel-rulesrun.js` `auditJob`, `hotel-rules.js`): ON by default at 03:00 hotel time. It does nothing when staff already ran the audit. It runs at or after the set time, one night per 15-minute timer run, and catches up when the date is 1 or 2 days behind. More than 2 days behind (`AUTO_MAX_BEHIND`) it does NOT run: one bell alert a day (and the audit e-mail if set) says so; fix the date with `bdateCatchUp` (entry below). `migrateAutoAudit` switches ON, once, every hotel whose saved setting is off and that never changed the switch itself (change history `setlog`); a hotel that chose keeps its choice. In `hotel.js` a failing calendar link, shared Do Not Rent list or e-mail can no longer stop the timer.
- **Saved paperwork**: every audit saves its pack (`hotel-reports.js` `storePack` / `readPack`; a pack over about 900 KB is split over rows `<night>#01`...). The bell says "Night audit for D ran automatically at 3:00 AM. Paperwork saved." and opens that night's paperwork.
- **Night Audit History** (Run and View menus; `cloud/src/hotel-audithist.js`, `hotel/app/audithist.js`; owner, manager, night auditor): every night, newest first, with Print paperwork (the saved pack) and Print guest folios (worked out from the stored lines up to that night, one per page). `ahFolioHtml(f, date)` is the one place that makes a folio's print HTML: switch it to `folioPrintHtml` when `hotel-folio-redesign` is merged.
- **Home screen**: every number is a shortcut (`data-nav` on the tiles of `vHome` in `hotel/app/app.js`): stayovers and Check Ins Completed open In House; vacant, OOO, Total Rooms Available and the room-type counts open the Tape Chart; check ins / arrivals open Arrivals; departures open Departures; Vacant/Dirty opens Housekeeping; occupancy and ADR open Quick Statistics. Works with Enter from the keyboard.
- Tests: API 371, cloud 43, UI +2 steps (Night Audit History, Home shortcuts). New: `hotel/test/autoaudit.test.mjs`.
- **Live changes today (not code)**: `bdateCatchUp` was run on Evansville Inn & Suites (was 2026-11-24) and One life studio & Suites (was 2026-11-23): both are on 2026-12-03, the in-house stays were moved to their real check-in dates, nothing was charged (the owner said not to charge the night of Dec 2 for rooms 170 and 110). Night Audit Rules: automatic ON at 03:00 on Evansville, One life studio & Suites and Onelife North (North was 06:00). Demo Inn: the switch was turned on and off again on purpose, so its choice (OFF) is in the change history and the migration leaves it alone (its demo data must not drift). Evansville check-out time was 15:00, now 11:00 (its check-in time is still 07:00: the owner was asked).
- **ai-train** (`ai-train/get_llamacpp.py`, `ollama_tools.py`, `train.py`, `run_all.py`, `evaluate.py`, `Get AI tools.cmd`, tests): Ollama 0.40.19 on the AI PC imports weight folders only for the model families its new MLX runner knows (not Qwen 2.5) and no longer shrinks a GGUF on import. So the merged practice is now converted with llama.cpp (pinned tag b12734, the one that Ollama bundles; the Windows programs zip is checked by SHA-256) to a Q4_K_M GGUF (Q8_0 when the quantizer is missing), the vision skill also gets its projector file, and the Modelfile carries an explicit ChatML TEMPLATE and stop words. `run_all.py` got `--fresh <skills>`, `--no-switch`, `--keep-merged`; `practice.json` remembers what a practice was done on, so a left-over practice is never reused for different material. 59 ai-train tests.
- NOT finished: run 3 on the AI PC (started 12:10 with `Downloads\Finish AI training.cmd`: tools download, fresh bookkeeping practice on 4,421 transactions, pack all three, exam, `--no-switch` = report only). Read `ai-train\finish.log`, `train.log`, `out\report.txt` there. Nothing is switched until the owner has seen the scores. `hotel-folio-redesign` is waiting for correct pictures and the owner's OK. No screen yet for `bdateCatchUp`.

### 2026-12-03 (Claude) Hotel Desk: fix for a business date that is stuck because the night audit was never run — RELEASED (server only)
- New owner/master-only ops in `cloud/src/hotel-core.js`: `bdateCatchUp {to, shiftStays, dry}` moves the business date forward WITHOUT posting the skipped nights; with `shiftStays` it moves in-house stays that were entered against the stuck date to their real check-in date (`r.ciAt`), same number of nights (bookRates / rates / recur / wkAdj dates move too); `dry` only reports. `postMissedNights {id, dates}` posts what the audit would have posted for past nights that were never charged (never twice for a night). The audit's per-guest posting is now one shared function `postNight`.
- No screen yet: run it from the browser console as owner or master, dry run first: `op('bdateCatchUp', {to:'YYYY-MM-DD', shiftStays:true, dry:true})`. Tests: `hotel/test/catchup.test.mjs` (API total 358, cloud 43).
- Why: Evansville Inn & Suites (stuck on 2026-11-24) and One life studio & Suites (stuck on 2026-11-23) never ran a night audit; the walk-ins of Dec 2-3 were saved with November dates and nothing was charged.
- Earlier pushes today that had no entry: Ledger Desk "+ Add a company..." opened the New category box (fixed); "Teach my AI PC from these books" uses the in-app confirm box and shows errors; "Group by payee" button on Transactions; ai-train makes the Ollama model from a short relative path, shows Ollama's real error and reuses a finished practice.
- NOT finished: AI training run 2 on the AI PC failed at `ollama create --quantize q4_K_M` (that Ollama accepts int4, int8, nvfp4, mxfp4, mxfp8). Branches in progress, not merged: `hotel-auto-audit` (automatic 3 AM night audit ON by default, guard for a date far behind, Night Audit History with print) and `hotel-folio-redesign` (new printed folio, registration card, confirmation letter, Guest Folio and Reservation screens; the owner approves screenshots first).
- Live settings changed today (not code): the owner's registration notice is saved as the registration text (regText) of Evansville, One life studio & Suites and Onelife North; the OneLife logo is on both OneLife hotels.

### 2026-12-03 (Claude) AI self-training system — on branch `worktree-agent-a6b9e1d2c3797a1d6`, NOT pushed, NOT merged
- New `ai-train/` folder (`Train AI.cmd`, `Train AI weekly.cmd`, README): the AI PC trains its own bookkeeping, Ask Hotel Desk and ID-reading models, takes an exam old vs new, and switches (via `config.json`) only if the new one wins by 2+ points.
- Website: owner-only hotel question export (anonymous, re-masked), "Teach my AI PC from these books" button (books go to the AI PC only), stricter name masking in `cloud/src/hotel-learn.js`. AI PC program `ledger/ai-pc/ledger-desk-ai.js` reads per-skill model names from `config.json`.
- Tested here: node tests, Python tests (`python3 -m unittest discover -s ai-train/tests`), CPU practice run. NOT tested: real GPU training (Unsloth), `ollama create`, the `.cmd` files on Windows, real exam against Ollama. NAS copy not done.

### 2026-12-03 (Claude) Hotel Desk notification bell + Activity log book — RELEASED (?v=20261203a)
- 🔔 in the top bar (and phone header) with tabs Bookings / Changes / Alerts / Activity; per-login unread counts; See all; Activity page with date/user/type/search filters and CSV. Housekeeping: no bell; front desk: Bookings + Alerts; managers/owner: all 4.
- Server cloud/src/hotel-notify.js (ops notifyList, notifySeen, activityList, activityCsv, signedOut; notes table, last 5000). New log lines: rate changed, room moved, no show, block removed, sign out.
- Fixed date-dependent asserts in hotel/test/assist.test.mjs (Seed, Sam is in house "today"). Tests: API 352, cloud 31, UI 77.
- NOT done: hotel filter across hotels in Activity; a session that just expires records no sign-out.

### 2026-12-03 (Claude) Notes: iPad test build, OneLife North set up, bell waiting for review
- Hotel Desk iOS: installed on the owner's iPad 9th gen (iPadOS 27.2.1) with a free personal team from the Mac (Xcode project zip now published by ios.yml to release ios-xcode-latest). The free install expires after 7 days. Apple Developer Program enrollment was started on Dec 3 (atrivedi85@gmail.com); TestFlight setup waits for approval.
- OneLife Studio & Suites North configured in Hotel Desk: 90 rooms, types NK/NK1/NDD/HNK/HNK1, daily + weekly rates, NDD extra person $5/night ($35/week), 7%+8% tax, $50 deposit, pets $15/day, night audit 06:00, blocks 101/127/141/207/213/232. Card surcharge on weekly stays: owner will decide Dec 3.
- Notification bell + Activity log book: built on branch worktree-agent-a2c3b9409a6a80396, NOT merged yet (owner paused). Before merging: fix the date-dependent assert in hotel/test/assist.test.mjs line ~81 ("customers on Dec 3" also lists Seed, Sam when run on Dec 3), run all tests, drop the branch's *.png changes.
- REMINDER (no scheduled task, it blocks switching computers): on Dec 5 ask the owner about Channex vs waiting for direct OTA connectivity.

### 2026-12-02 (Claude) Hotel Desk Android sent to Google Play closed testing (Alpha) — IN REVIEW
- Bundle 1.0.0 (version code 4) on the Alpha track, 178 countries, testers = "Friends and family" list, feedback atrivedi2508@gmail.com. Advertising ID declared "No". Owner clicked Send for review.
- Only warning: no deobfuscation file (harmless). Temporary bundle removed from branch iptv-test-apk.
- PC webcam check-in confirmed working in real Chrome (the Claude app's browser panel blocks cameras by design — not a bug).
- NOT finished: 12 testers x 14 days before production; iOS TestFlight (needs Mac + Apple secrets).

### 2026-12-02 (Claude) Hotel Configuration on a PC: CSS columns (groups flow with no gaps) and tighter rows so it fits one screen — RELEASED (CSS only)

### 2026-12-02 (Claude) Hotel Desk: on a PC the main ID photo button opens the computer camera (file-picker button hidden there; 'or choose a picture' stays); webcam check uses any-pointer:fine — RELEASED (ui 76)

### 2026-12-02 (Claude) Website /download: Hotel Desk Android app card (APK from /hotel/app) + Card Helper link — RELEASED. AI PC trivediai got the new ledger-desk-ai.js (ID hints), restarted fine; NAS setup folder copy updated too.

### 2026-12-02 (Claude) Hotel Desk: card payments on the PAX A35. NOT released (branch `hotel-pax`, not merged to main, not deployed, never tried on a real terminal)
- Built: shared driver `terminal/poslink.js` (copy of the `card-terminal` driver idea; Store POS keeps its own copy, to be unified later), the **Hotel Desk Card Helper** (`hotel-cardhelper/`, Windows .exe by `.github/workflows/hotel-cardhelper.yml` to release `hotel-cardhelper-latest`, download at `/hotel/cardhelper`, pairing code, unpair), server relay `cloud/src/hotel-card.js` (one request at a time, ECR reference as the key, one payment line only once), the Android twin `PaxLink.java` (bridge `cardSale` etc., answer through `window.hotelCardResult`), the **Card Terminal** window on the folio and Setup > Money > Card Terminal. A money request is never sent twice; a lost answer becomes "unknown" after Cancel and 3 look-ups. Only status, amount, brand, last 4, entry mode, auth code, terminal number and ECR reference are kept: no card numbers.
- Tests: api 339, cloud 31, terminal + helper 16, Java 23, UI 76 steps (all against a pretend terminal). Details in `hotel/README.md`, `hotel-cardhelper/README.md`, `android-hotel/README.md`.
- NOT finished / NOT checked: the Windows .exe build and its workflow have never run; the Android Gradle build was not run (only a Java compile check and the standalone test); real Cloudflare websocket sleep/wake; a real terminal. The Phone screens have no card window.
- **Ask Kurv before live use:** (1) EBT is not needed for the hotel, turn it off; (2) surcharge / service-fee settings; (3) tip prompt OFF; (4) receipt printing on the terminal; (5) which POSLink protocol version (we assume 1.28); (6) can the terminal take a second connection for Cancel (A14) and look-up (R02) while a sale is open; (7) does the batch close by itself, and when; (8) can a refund be made after the batch is closed. **A live $1 test (sale, then void, then refund) with the owner at the terminal is required before anyone takes a guest's card.**

### 2026-12-02 (Claude) Hotel Desk: AI that learns from counts, no training on guest data. RELEASED after review (api 323, cloud 23, ui 68); AI PC file ledger/ai-pc/ledger-desk-ai.js still to copy by hand for the ID hints, NOT merged (branch `hotel-ai-learn`) (api 323, ui +3 steps, cloud 23)
- Ask Hotel Desk now keeps each question per hotel (masked: digits of 4+, e-mails, guest names removed; lookup name and checked params; outcome; thumbs; optional "what did you want?"), never the answer. Thumbs 👍/👎 under every answer. Owner/manager screen: Setup > People > "AI: what staff asked and how well IDs are read". 4 new read-only lookups: `housekeeping`, `dnr_search`, `weekly_due`, `revenue_by_type`.
- AI Check-in counts which AI-filled boxes the desk changed, per issuing state (names only, no values, no picture); boxes wrong in 30%+ of the last 10 reads of a state show yellow "check this" with a state tip. Hints table: `cloud/src/hotel-ai-hints.js`. Privacy page has a new "Improving the AI features" paragraph.
- NOT finished / before release: (1) `ledger/ai-pc/ledger-desk-ai.js` changed (optional `hint` in the picture job) and `cloud/src/pos.js` forwards it: copy the file to the AI PC by hand; (2) not tried with the real AI PC; (3) the Kentucky hint comes from the owner's example, check it on a real card; (4) `?v=` in `hotel/app/index.html` is `20261202t`, resolve with `hotel-pax` at merge; (5) details in `hotel/README.md`.

### 2026-12-02 (Claude) Hotel Desk: red DO NOT RENT stop window — RELEASED (api 303, ui 65)
- `dnrAlert(msg)` in app.js replaces the plain confirm() for 428: big red window, 'Do not rent' focused (Enter/Esc = do not rent), 'Rent anyway' asks once more. Used by reservation save, walk-in, check-in, AI Check-in (server now takes a.dnrOk in aiCheckIn) and the phone screens. In progress: iOS apps on branch ios-apps (Hotel Desk + PdfStudio, simulator CI).
- **2026-12-02, Claude: iPhone/iPad apps for Hotel Desk and PdfStudio. code merged to main (simulator builds green; TestFlight waits for the Apple secrets), NOT merged (branch `ios-apps`).** New `ios-hotel/`, `ios-pdfstudio/` (Swift web-view apps, project made by XcodeGen) and `ios-shared/`; `.github/workflows/ios.yml` builds both for the simulator (no signing) and has a TestFlight job that is skipped unless the 8 Apple secrets exist. Web side: `appBridge()` (hotel/app/app.js) and `appBridge()` in pdfstudio native.ts / app-login.html accept `HotelIOS`/`PdfIOS` as well as the Android objects; Hotel Desk `?v=` is now 20261202r. NOT finished: never run on a real iPhone; the owner still needs an Apple Developer account, app records, certificate, profiles and the secrets (steps in `ios-hotel/README.md`). PdfStudio web change is not deployed until merged to main.

- **2026-12-02, Claude (Opus): Hotel Desk shared Do Not Rent list. NOT released, NOT merged (branch `hotel-dnr-shared`).** One list for all hotels of the same owner (same `ownerEmail`), stored in the directory object (`d_dnr`), 60-second copy in each hotel, old per-hotel entries copied in once (old table kept), new fields (category, birth date, note, hotel, history), search and filters on the screen, removal rules (owner/master any; manager only own hotel's). Details in `hotel/README.md`. Tests: api 303 incl. dnr 12, cloud 23, UI Do Not Rent step extended. NOT finished: not merged to main, not deployed; owner has not tried it with two real hotels.

- **2026-12-02, Claude (Opus): Hotel Desk Google Play prep. NOT released, NOT merged (branch `hotel-play-prep`).** Added `cloud/site/hotel-privacy.html` + route `/hotel/privacy` in `cloud/src/index.js` (test in `cloud/test/hotel-app.test.mjs`), and `android-hotel/play/` (listing.md, data-safety.md, reviewer-access.md, icon, feature graphic, 6 screenshots) plus `hotel/test/play-shots.mjs`. NOT finished: owner must read the UNSURE items in data-safety.md, create the "Demo Inn" reviewer login (reviewer-access.md) and type its password into Play Console himself; the privacy page only goes live when the branch is merged to main; no Play Console steps done.

### 2026-12-02 (Claude) Hotel Desk: computer webcam for ID photos + Ask Hotel Desk made obvious on PC — NOT released, on branch `hotel-webcam`
- On a computer (Chrome/Edge, mouse, not the Android app, not phone screens) AI Check-in and the reservation "ID photo" box show "Use this computer's camera": live preview, camera picker (choice remembered), Take photo / Retake / Use this photo / Cancel. The frame goes through `aiShrink` (data: JPEG) like a file. "or choose a picture" stays. Code: `hotel/app/aicheckin.js` (`wc*`).
- Ask Hotel Desk: first item in the Run menu, a "Ask Hotel Desk" button next to AI Check-in on Home, and a bigger round button that always says "Ask Hotel Desk". All `?v=` are 20261202p.
- No Permissions-Policy header exists in the cloud code, so nothing needed there. Tests: api 291 passed, ui 65 steps ok (UI test now starts Chrome with a fake camera).
- NOT finished: not merged, not deployed; not tried with a real webcam yet. Branch is based on main (hotel-ai-checkin / hotel-id-photo must already be in main for this to make sense).

### 2026-12-02 (Claude) PdfStudio 1.2.8: new Date tool (text box with today's date, six formats) — NOT released, on branch `pdfstudio-date`
- A user asked for it. Toolbar "Date" button next to Text box; click the page to drop an editable text box with today's date; a format list (12/02/2026, 12/2/26, December 2nd, 2026, 2026-12-02, 02/12/2026, Dec 2, 2026) remembers the last choice. Test `pdfstudio/scripts/t-date-stamp.js` passes (43 checks, web build). Details in `pdfstudio/HANDOFF.md`.
- NOT finished: not merged to `main` (merging publishes web + Android; Windows needs "pdfstudio-publish"). Not tried in real Electron or on Android.

### 2026-12-02 (Claude) Hotel Desk: red Cancel Reservation button at the bottom of a reserved stay; the old bottom 'Cancel' (close without saving) now says Close — RELEASED (ui 64)
- MD's IPTV Play: store listing/category/contact/content rating/data safety done, 8.1 bundle uploaded to the closed-test draft, 176 countries. BLOCKED on the Foreground service declaration: Play wants a video link for FOREGROUND_SERVICE_DATA_SYNC (DownloadService) and MEDIA_PLAYBACK (PlaybackService/CastService). Owner chose 'do this later'.

### 2026-12-02 (Claude) PdfStudio 1.2.7 for Windows RELEASED (owner tested the installer: print, shrink, rotate, toolbar OK). Version raised -> pdfstudio-publish + Android rebuild. Next: upload the new PdfStudio.aab to Play.

### 2026-12-02 (Claude) Website home: direct Hotel Desk / Ledger Desk links in the top menu and sign-in buttons under the hero — RELEASED
- cloud/site/index.html + site.css only.
- **Dec 2, 2026 - Claude (cloud) - Hotel Desk Android app + Phone screens. Branch `hotel-android`, NOT released (not merged to main, workflow not run).**
  New `android-hotel/` app (WebView, stay signed in via the `hd_s` cookie, fingerprint/face/PIN lock, Google code scanner for the license barcode, camera for ID photos), workflow `.github/workflows/android-hotel.yml`
  (release `hoteldesk-android-latest`, version from `android-hotel/version.txt`), download route `/hotel/app` in `cloud/src/index.js`, and simple Phone screens in `hotel/app/phone.js` (?v= 20261202m).
  NOT finished: the APK was never built (no Android SDK here) - after merging, run the workflow and fix any Gradle/Java error from the log (`ci-logs-hotel` branch); test on a real phone (scanner, lock, stay-signed-in);
  CSV save and Print do not work inside the app. Details: `android-hotel/README.md`, `hotel/README.md`.

### 2026-12-02 (Claude) Hotel Desk: ID photo on any reservation + housekeeping may view IDs (setting) — RELEASED after review (api 291, ui 63)
- Merged hotel-id-photo. Kind 'aiid' for all desk ID photos. `hkSeeId` (Privacy and Data, default off): hk/hks view only, in-house only, logged. Not yet tried on a real phone camera.

### 2026-12-02 (Claude) Hotel Desk: ID photo on every reservation + housekeeping may check IDs — NOT released (branch `hotel-id-photo`)
- Desk can add / view / replace an ID photo on any reservation (reservation window and new-reservation wizard); manager/owner can remove. Same storage and rules as AI Check-in photos (kind `aiid`: logged views, retention, backup, removed on cancel). Repeat guests show "ID on file from <date>". Setting renamed "Delete ID photos after check-out (days)", 0 = keep.
- New setting Privacy and Data > "Housekeeping may look at ID photos" (default OFF): housekeepers see a "Guest ID" button on occupied rooms (view only, in-house guests only, every look recorded).
- NOT finished/needs owner: not merged to main, not deployed; real phone-camera check not done (tested with generated pictures only). Details in `hotel/README.md`.
### 2026-12-02 (Claude) Hotel Desk: click outside a window closes it; Hotel Configuration in columns on a PC — RELEASED (ui 62)
- app.js end: a mousedown+click on a `.mback` backdrop sends Escape (same close rules). style.css: `main.ios .setcols` is a grid (one column on phones). index.html ?v=20261202i. ID photo on any reservation + housekeeping ID view: branch hotel-id-photo, in progress.

### 2026-12-02 (Claude) Hotel Desk: guest date of birth + minimum age — RELEASED after review (api 289, ui 62)
- Merged branch hotel-dob. DOB read by AI Check-in and now also by the license barcode scan (AAMVA DBB, `licDob` in app.js). Check-In Rules `minAge` (default 21, 0 = off): under-age check-in needs a manager. DOB is cleared with the guest ID by the privacy timers.

### 2026-12-02 (Claude) Hotel Desk: guest date of birth + minimum age check — NOT released (branch `hotel-dob`, awaiting review)
- AI Check-in now keeps the date of birth read from the ID (`mapId` -> `g.dob`; still drops sex, height, weight, eyes, hair, donor, veteran, race, organ, plain age). Reservations have `dob` (resSave validates: real past date, 1900 or later, '' clears). Reservation form, walk-in wizard and AI card have a Date of birth box with the age and a red "Under N" note.
- New setting Check-In Rules > "Youngest guest who may check in (years)" (`minAge`, default 21, 0 = off). Check-in of an under-age guest asks a manager (`underAge`, same override as other check-in rules). No date of birth = no check.
- DOB is in reservations.csv backup and is erased with the guest ID (check-out ID rule, old-stay erase). hotel/README.md AI section updated. index.html v=20261202g.
- NOT finished: not merged, not deployed. Not added: reading the DOB from the driver-license barcode scanner (field DBB), online booking/pre-check-in DOB box, a report of under-age guests.

### 2026-12-02 (Claude) Hotel Desk AI Check-in + "Ask Hotel Desk" — RELEASED after review (api 285, ui 62, cloud 19)
- Merged branch hotel-ai-checkin to main. Uses the AI PC's existing jobs (pdfstudio scan for the ID picture, /api/ai/ask for text) through /api/pos/internal/hotel-ai, so the AI PC program needs no update. Not yet tried against the real AI PC: watch the first real uses (JSON from qwen, real licences). DOB is not kept (privacy); ask the owner if he needs it for an age check. The assistant has no follow-up memory.

### 2026-12-02 (Claude) Hotel Desk: weekly auto-extend + complete weekly blocks — RELEASED (api 256, ui 60)

- **2026-12-02 · Claude (Opus)** · RELEASED (merged from branch `hotel-weekly-extend` after review; review fix: an auto-extended week uses the stay's weekly price from its first night). Hotel Desk weekly price, new owner rules: weekly billing in complete 7-night blocks (10 nights = 7 weekly + 3 daily; leaving in an unfinished week adds one "Weekly rate not reached" line per night, with the new confirmation wording); at the night audit a weekly guest whose week is up is auto-extended another week at the same price and room (setting on Room Types and Rates, default ON), or flagged on the audit report and Home when the room is booked next; typed rates are never re-priced or auto-extended. Desk note "Weekly stay — week X of Y, next auto-extend <date>". Tests: API 255, UI 60. Details in `hotel/README.md`. NOT finished: not merged; the extension keeps its price only until the desk re-saves the dates (a date change re-prices by the type's current weekly price).

### 2026-12-02 (Claude) Hotel Desk: Copy button, weekly extra-guest fee, app cache refresh — RELEASED
- Setup lists (Room Types and Rates, Rates by Date, Packages, Taxes, Posting Codes): **Copy** button next to Remove duplicates the line under it (code left empty). `sdCopy` in hotel/app/app.js.
- Room Details and Extra Guests: new per-type `extraWeek` ("Extra guest on a weekly stay, per person, per week"). For a weekly-priced stay (`r.wk`) the night audit posts XP once every `weeklyNights` nights (night 0, 7, 14…) for each guest above "Guests the price covers", instead of the per-night extra amounts. Quote (hotel-ari.js) counts it too. Test in hotel/test/weekly.test.mjs.
- hotel/app/index.html: scripts/CSS now load with ?v=… so browsers pick up a new version (bump the v= on each Hotel Desk release).
- Found: the weekly-price release (ed4d879) never deployed (cloud.yml didn't run on that push); deployed by hand with workflow_dispatch. Check the cloud.yml run after each push.
- Tests: api 250, ui 60. Still NOT merged: branch hotel-weekly-extend (auto-extend; reviewed, one fix, api 255). AI check-in agent was stopped; its work is on branch hotel-ai-checkin (worktree /home/claude/wt-ai), unfinished.

- **2026-12-02 · Claude** · NOT released: branch `hotel-ai-checkin` (merged with main incl. weekly-extend; index.html v=20261202f). Finished **AI Check-in** and added **Ask Hotel Desk** (Part 2): round Ask button on every screen; the AI PC only picks one read-only lookup from a fixed list (stays by room/date/guest/company, guests by dates, arrivals/departures/in house/checked out, balances, hotel numbers, any report the person may open); the website runs it for the person's role and hotel, no card digits, every question logged, 20/min. Files: `cloud/src/hotel-assist.js`, `hotel/app/assistant.js`, `hotel/test/assist.test.mjs`. Tests: api 285, UI 62 steps, cloud hotel-ai 5. NOT finished / unknown: never tried on the real AI PC (does qwen answer the JSON? does a real license read?); (date of birth: now kept, see the Dec 2 hotel-dob entry); no follow-up questions in the chat. Details in `hotel/README.md`.
- **2026-12-02 · Claude (Opus)** · NOT released: branch `hotel-ai-checkin`, waiting for Claude's review. Hotel Desk **AI Check-in** (Part 1 of the owner's request): photo of the ID + a sentence ("King for a week") -> a card to check -> **Check in now** or **Save for the desk** (green "Ready at desk (AI)" badge). Uses the AI PC's EXISTING jobs (picture: PdfStudio's field extractor; text: ask), so the AI PC program is NOT changed. ID photo kept with the stay (desk/night/manager/owner only, every view logged, setting "delete after N days", 0 = keep, in backups but not the nightly copies). Internal path `/api/pos/internal/hotel-ai`, 30 a minute per hotel. Tests: api 249 + 18 new, cloud hotel-ai 5, UI +1 step. NOT finished: not tried on the real AI PC (reading quality of a real license unknown); "Ask Hotel Desk" chat (Part 2) not started; the weekly-in-blocks work on branch `hotel-weekly-extend` changes `rateFor`, so `plan()` in `hotel-ai.js` must be rechecked after that merges.

- **2026-12-02 · Claude** · Released Hotel Desk weekly price (branch `hotel-weekly-rate`). NEXT (owner asked): AI check-in from an ID photo (phone first, Save for the desk, ID kept on file) and an "Ask Hotel Desk" AI assistant for searches/reports, both via the owner's AI PC.

- **2026-12-02 · Claude (Opus)** · NOT released: branch `hotel-weekly-rate`, waiting for Claude's review. Hotel Desk **weekly price**: each room type gets an optional weekly price a night (Setup > Room Types and Rates) and the hotel sets the stay length it starts at (default 7 nights). A stay that long gets the weekly price on every night; a typed rate still wins; the longer-stay % is not added on top. Shows "Weekly rate" on the booking page, quote and new-reservation list. Room import accepts `TYPE NK = King | 60 | 35.71`. Backup and CSV carry the new fields. **Early leavers (owner decision):** a weekly-priced stay that ends shorter than the weekly length (early check-out, or shortened while in house) asks first, then adds one "Weekly rate not reached: night of <date> at normal rate" room-charge line per charged night (normal minus weekly, plus tax); original lines untouched; typed rates are never adjusted. Tests: API 249, UI 60. Rules are in `hotel/README.md` (pricing section). NOT finished: not merged, no real hotel set up with the prices yet; the channel price feed still sends the normal price.

- **2026-12-02 · Claude** · PdfStudio Print / Shrink file size / Rotate menu / white readable toolbar (branch `pdfstudio-print-shrink-rotate`, reviewed) RELEASED to web + Android WebView (incl. native print bridge). **Windows NOT released yet:** package.json version deliberately kept at 1.2.6 so pdfstudio-publish skips; once the owner has tried Print in the Windows test installer (run 46934980437), raise version to 1.2.7 → Windows update + Android rebuild, then upload PdfStudio.aab to the Play Alpha track. Kept main's package-lock.json (the branch's lock had unrelated churn).

- **2026-12-02 · Claude (Opus)** · NOT released: branch `pdfstudio-print-shrink-rotate`, waiting for Claude's review. PdfStudio 1.2.7 for Milan: **Print** (button + Ctrl+P, includes unsaved edits; Windows print dialog, browser print, Android print screen), **Shrink file size** (Light/Medium/Strong, shows size and % saved), **Rotate** menu (this page / all / selected, Ctrl+R) and a white, bold-label, colour-grouped toolbar (owner request; replaces the dark look of `codex/pdfstudio-visual-refresh`, so merge that branch carefully). Version raised to 1.2.7. Tests: web editor 59 checks and Windows print handler 10 checks pass; Electron, a real printer and the Android build could NOT be tested here. Not merged, not pushed to main, no publish run. Details: `pdfstudio/HANDOFF.md`.

- **2026-12-02 · Claude** · (was "STARTED") PdfStudio 1.2.7 Print, Shrink file size, Rotate and a light, bold toolbar are built — see the entry above and `pdfstudio/HANDOFF.md`. NOT released, branch `pdfstudio-print-shrink-rotate`.

- **2026-12-02 · Claude** · Reviewed and released branch `hotel-logins-edit`: Share this hotel (any login, per-hotel role via `u.roles` / `roleAt`), row Turn on/off, owner/manager Set password + Change e-mail. API 234, UI 59. Live.

- **2026-12-02 · Claude (Opus)** · Hotel Desk: "share the hotel between users" like Ledger Desk. **Released Dec 2 after Claude's review.** Owner (or master) types an e-mail + a role on Setup > Logins > Share this hotel; if that person already has a Hotel Desk login anywhere, this hotel appears in their Switch menu with that role (their other hotels and home role are untouched); if not, a new login is made with the choose-your-password link. Each person can have a different role in each hotel (`roles` per hotel; `whoami` gives the role for the hotel they are in, which the hotel then uses for every permission check). The shared person is listed on that hotel's Logins page with their home hotel's name only, a role drop-down and Remove from this hotel (changes take effect at once). Owners cannot change a shared person's password, e-mail or home login. Also released with it: row Turn on/off buttons, Can sign in switch, Set password, Change e-mail. Code `cloud/src/hotel-dir.js`, `hotel/app/app.js`; notes in `hotel/README.md`. Tests: api 234, ui 59 steps (row buttons + sharing). Not done: nothing known; e-mailing a "you were given access" note to existing people is NOT built (they just see the hotel in their menu).
- **2026-12-02 · Claude** · Reviewed and released branch `hotel-multi-property` (api 232, ui 57). Fixed the date-dependent "year to date" test in rules.test.mjs (it failed early in a month).

- **2026-12-02 · Claude (Opus)** · Hotel Desk: one owner with several hotels and per-person hotel access. **Released Dec 2 after Claude's review.** Master can add a hotel for an existing owner (no new login, no invite); owner ticks which of THEIR hotels each login can open (Setup > Logins); people from the owner's other hotels who can open this one are listed ("home: ...") and can be removed; adding an existing same-owner e-mail adds access instead of an error; the server enforces it all. API tests +8 (232 with the sub-suites), UI +1 (57). The test `rules.test.mjs` line 389 (year to date) already fails on the 1st-2nd of a month (not caused by this). Not merged, not pushed to main.

- **2026-12-02 · Claude** · Ledger Desk: owner can Delete a login in Logins (only logins that own no books/store). Account tests 14/14. Live.

- **2026-12-02 · Claude** · Checked everything after Codex's Dec 1–2 work: Store POS on Google Play was still 1.19.0 → uploaded 1.20.0 (code 121) to closed test Alpha and sent for review. PdfStudio: rebuilt the Android app as 1.2.6 (code 7) and sent it to the Alpha track for review (owner's phone showed the old 1.1.9); android-pdfstudio.yml now also runs on pdfstudio/package.json changes. Added 1.2.5/1.2.6 to "Now" (were missing) and removed a duplicated Log heading. Codex branch `codex/pdfstudio-visual-refresh` was in progress — not touched.

- **2026-12-01 · Codex** · On `codex/pdfstudio-editing-ocr`, PdfStudio can move, resize or remove direct embedded images and add selectable English text to scans on the device. The live camera outline tracks the moving page and clears when the page leaves view. Tested in Chrome, Android’s browser layout, and Windows Electron. Work is on the feature branch. Inline or nested images and additional OCR languages remain open.

- **2026-12-01 · Codex** · Published PdfStudio 1.2.4 for Windows. Verified the public update feed, installer SHA-512 checksum, and blockmap. The owner also confirmed a live Ledger Desk invite arrived. [Windows publishing run](https://github.com/atrivedi85/storepos-updates/actions/runs/46781097873)

- **2026-12-01 · Codex** · The owner approved deploying the Ledger Desk invite email fix. Chrome with a simulated mail server and all 13 account tests passed. The owner later confirmed they received a live invite.

- **2026-12-01 · Codex** · Combined the owner-approved PdfStudio password recovery and right-click image branches for 1.2.4. Tested recovery, clipboard editing, and zoom in the combined build. Editing images already embedded in the source PDF and OCR remain open.

- **2026-12-01 · Codex** · Published PdfStudio 1.2.3 for Windows after the owner approved the release. GitHub Actions completed and the public feed, installer SHA-512 checksum, and blockmap were verified. [Publishing run](https://github.com/atrivedi85/storepos-updates/actions/runs/46765619620)

- **2026-12-01 · Codex** · Added pinch-to-zoom on PDFs and Ctrl+wheel zoom around the mouse pointer. Fixed document undo when the zoom dropdown has focus and added first/last-page shortcuts. Mobile web, Android-shell, desktop web, Windows Electron, and camera regression checks passed. The web deploy updates the phone editor. The public Windows auto-update needs a separate release.

- **2026-12-01 · Claude** · HANDOFF "Now" brought up to date for MD's IPTV (website pages, Play status). Details: atrivedi85/mds-iptv HANDOFF.md.

- **2026-12-01 · Claude** · Website: trivedipos.com/iptv/demo.m3u (cloud/site/iptv-demo.m3u): free sample channels/movies for MD's IPTV "Try demo" (needed so Google Play reviewers can test without the owner's subscription). Play Console app "MD's IPTV" created (id 4973694987267661775), existing signing key uploaded, store listing drafted.

- **2026-11-30 · Codex** · The owner approved publishing company deletion to the Ledger Desk website. The Cloud Sync workflow deploys the change from main.

- **2026-11-30 · Codex** · Added **Company & Backup → Delete company** on `codex/ledger-delete-company`. The owner confirms before Ledger Desk removes the saved books and sharing access.
  Chrome tests covered cancel, deletion, the next company, and the last company. Cloud tests covered ownership, stale saves, and removing the stored books.

- **2026-11-30 · Claude** · Website: MD's IPTV privacy policy at trivedipos.com/iptv/privacy (cloud/site/iptv-privacy.html), for the Google Play listing. MD's IPTV is now fully the owner's (friend's GitHub not needed; app 7.9 updates from trivedipos.com/iptv/latest.json). Play version in progress in atrivedi85/mds-iptv (branch play-version, NOT merged).

- **2026-11-30 · Claude** · MD's IPTV 7.8 published to dalsaniamilan-cmd/mds-iptv (MDS_RELEASE_TOKEN now set; owner is a collaborator there), so in-app "Check for updates" sees it. trivedipos.com/iptv serves that latest release again (KV copy only as a fallback). To release: raise versionCode/versionName, run "Build MD's IPTV" with publish ticked.

- **2026-11-29 · Claude** · MD's IPTV 7.8 (picture size: Fit/Zoom/Stretch/16:9/4:3) is now the official download: trivedipos.com/iptv serves the owner's SIGNED build from KV (prefix `iptv`; push `iptv-test/MDsIPTV.apk` to branch `iptv-test-apk`), falling back to the friend's public release. NOT done: in-app "Check for updates" still reads dalsaniamilan-cmd/mds-iptv releases, which needs the MDS_RELEASE_TOKEN secret in atrivedi85/mds-iptv (missing).

- **2026-11-29 · Claude** · trivedipos.com/iptv/test now has MD's IPTV 7.8 SIGNED with the real key (installs over the current app; zoom/fit test). Not yet published as the public release (/iptv): waiting for the owner's test, then merge mds-iptv PR #1 and publish.

- **2026-11-29 · Claude** · Website: trivedipos.com/iptv/test serves an MD's IPTV TEST build from KV (binding IPTV, key iptv-test.apk).
  To update it, push the APK to branch `iptv-test-apk` at `iptv-test/MDsIPTV-test.apk` (workflow iptv-test-upload.yml stores it).

- **2026-11-29 · Claude** · Reviewed Codex's manual journals (code read, ledger e2e + statement + PDF + cloud tests pass) and released them to main.

- **2026-11-29 · Codex** · Added balanced multi-line journals, optional store assignment, and dated reversals in Ledger Desk on `codex/ledger-journals`.
  Tested posting, validation, saving and reopening, store filters, reports, and reversals with fictional books in Chrome. The scanned statement and PDF repair tests passed too. Awaiting review and merge to main.

- **2026-11-29 · Claude** · Ledger Desk AI moved to the new PC "trivediai" (setup files also on the NAS in
  "New PC setup (Ledger Desk AI)", including the newest AI program). Old AI on arpitoffice turned off.

- **2026-11-28 · Codex** · Ledger Desk: added customers, suppliers, items, printable quotes, invoices, bills, and partial payment links.
  Cash-basis invoice payments use Record income. Existing payments link without a second posting. Added Store POS back-office links under the same login.
  Tested with fictional books, including quote conversion, payment limits, print, saving and reopening, and store access. Remaining options are listed under Now.

- **2026-11-28 · Codex** · Ledger Desk: refreshed the desktop and phone layout, added quick search, dashboard periods, Trial Balance, and General Ledger.
  Tested reports and exports with fictional books in Chrome and ran the existing statement tests. The remaining Frappe Books workflows are listed under Now.

- **2026-11-28 · Claude** · Added this HANDOFF.md and the rule to keep it updated (CLAUDE.md / AGENTS.md).
- **2026-11-28 · Claude** · Hotel Desk: Guest Search has four boxes (First Name, Last Name, Phone, E-mail) + FIND GUEST/Enter.
  Phone matches digits only (last 4 ok); several boxes = all must match. Tests: api 224, ui 56. Live.
- **2026-11-28 · Codex** · PdfStudio 1.2.2: camera scanner follows the paper with a blue outline and captures by itself.
  Live (web, Android, Windows update). Test: `pdfstudio/scripts/t-scan-camera.js` (uses playwright-core).
- **2026-11-28 · Claude** · Hotel Desk: online pre-check-in, backup/restore, import data (CSV). Live.
- **2026-11-28 · Claude** · Ledger Desk: scanned bank statements via the AI PC. Live; AI PC program updated on arpitoffice.
- **2026-11-28 · Claude** · Hotel Desk: 45 reports, ~143 settings, booking engine + channels. Live.
- **2026-11-28 · Claude** · PdfStudio 1.2.1 (scanned-page text replace) and 1.2.0 (e-signature upgrade). Live.
