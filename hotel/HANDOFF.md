# Hotel Desk: START HERE (for ChatGPT / Codex and any new helper)

Last brought up to date: **Dec 20, 2026** (by Claude). Read this whole file before your first Hotel Desk change.
It is the short version. The long history is `hotel/README.md` (130 KB) and the Log in the top-level `HANDOFF.md`
(newest entries first). The rules for every AI in this repo are in `AGENTS.md` (ChatGPT) and `CLAUDE.md` (Claude): same rules.

---

## 0. Where we are now (Dec 20, 2026)

- **Dec 29, LIVE: a hotel that is not private can send guest e-mails from its own Gmail** (Hotel Configuration > Hotel e-mail address). See the last section of `hotel/README.md`.
- **Dec 28, LIVE: Walk-In no longer sticks when a page file did not load** (`drawFail` and the file retry in `hotel/app/app.js`). See the last section of `hotel/README.md`.
- **Dec 27, LIVE: Check Out & Re-Check In moves an out of order that is in the way back to the new check-out date** (`cloud/src/hotel-recheck.js` step 5, `hotel/app/recheck.js`). See the last section of `hotel/README.md`. Open: the owner reports a plain Extend refusing in the same situation; not reproduced.
- **Dec 24, NOT live, branch `hotel-web3`: the Online sales page** (rooms sold on OTA, hotel website, walk-in; own prices and stops; front desk warning). See the "Online sales page" section of `hotel/README.md`. NOT finished: the chat (`hotel-otachat.js`) is still being moved to three places.
- **Dec 24, LIVE Dec 24 2026, branch `hotel-setup-help`: Setup help until a private hotel goes live.** The master can set up rooms and prices for a private hotel by chat or photo without opening it, while its owner allows it. See the last section of `hotel/README.md`. Do not widen what a setup visit can reach without the owner's OK: owners were promised the words on their screen.
- **LIVE Dec 24: Set up the hotel by chat**, branch `hotel-setup-chat` (also holds `hotel-join`: the Help guide). See the last section of `hotel/README.md`. Not tried with a real microphone, the real AI computer or a real phone.

- **Live (cache tag `?v=20261220z2`):**
  - Phone notifications: `cloud/src/hotel-alerts.js`, `hotel/app/alerts.js`, `notify.js`.
  - Works without internet: `offline.js`, `offcore.js`, `sw.js`. Housekeepers keep guest names in the offline copy; the owner chose this.
  - Housekeeping screen: `hk.js`, `cloud/src/hotel-hk.js`.
  - Check-in kiosk: `kiosk.js`, `cloud/src/hotel-kiosk.js`.
  - **All my hotels** owner view (Run > All my hotels): `owner.js`, `cloud/src/hotel-overview.js`.
    - Rows: Cash taken, Credit card, Grocery, and Total revenue (= cash + card + grocery; checks are not in it).
    - "Last 30 days" was removed (owner's choice).
  - Early check-in fee code ECI is never taxed.
  - **What's new** box plus a list under the bell: `hotel/app/whatsnew.js`.
    - **After every change staff will see, add an entry at the TOP of `WN_LIST`**: id = date + letter, then date, tag, title, 2-5 plain lines, and an optional one-line `hk` for housekeepers.
- **Android app 1.1.0** is LIVE on Google Play (United States), approved Dec 20.
  - The store listing must not mention the card terminal, Booking.com / Expedia, or the free trial.
  - After approval, the owner tries the home-screen widget.
- **Demo Inn** is filled with made-up guests (Dec 20) for Google's reviewers. Never put real guests there.
- **Not tried on a real device yet:** widget, kiosk, push notifications (Firebase `HOTEL_FCM_KEY` may be missing; Notifications > "Send me a test" shows it), PAX terminal.
- **Owner's next idea:** turn a feature on or off per hotel, set ONLY by the master on the Hotels page (Edit hotel window, `mHotelBox` in `hotel/app/app.js`).
  - Copy how Setup > Features works (`moduleGate` in `cloud/src/hotel-rulesrun.js`, and "Switched-off features" in `app.js`), but store the switch with the master's hotel settings, so hotel owners and managers cannot change it.
  - New hotels start OFF. Hotels that use the feature today stay ON. Switching it off hides the feature and the server refuses it, but deletes nothing.
  - Built Dec 20 for the DELETE button on Payments by Type only (`payDelete` on the hotel's directory record; `masterGate` in `hotel-rulesrun.js`); the general idea for other features is still open.
- **Master's per-hotel switch (live Dec 20, all `?v=` tags now `20261220z2`):** the master's Hotels → Edit hotel window has the switch "Delete button in report and then payments by type (cash, Visa, MC, Amex...)". Only the master sees or changes it, and changing it asks for the master's **Master key** (made at the top of the master's Hotels page; stored hashed; no key or a wrong key changes nothing). New hotels start OFF, existing hotels stay ON; OFF hides the red DELETE button on Reports > Payments by Type and the server refuses `deleteStay` (nothing saved is deleted); ON works as before. **Protected code — do not change it or the Master key without the owner's OK (rule 8).**
- **Voice to text on the AI PC (Dec 20, NOT live, branch `speech-ai`):** the 🎤 and a Voice note under reservation Notes; see `hotel/README.md` (last section) and `cloud/src/hotel-voice.js`. Cache tag `20261220z3`.
- **Tests now:** `node --no-warnings hotel/test/api.test.mjs "$PWD"` must say ALL 522 PASSED (or more). The cloud tests are 196. Never weaken a test.

- **Help / how-to guide and help from a picture (LIVE Dec 24):** see `hotel/README.md` "Help". Rooms steps are written for branch `hotel-new-setup`: check them when both are joined.

## 1. What Hotel Desk is

- A hotel front-desk system (PMS) the owner built and sells: **https://trivedipos.com/hotel**.
- The owner is **not a programmer**. Talk to him in plain words. He runs real hotels on it every day, so a mistake reaches real guests and real money.
- Real hotels on it now: **Evansville Inn & Suites**, **One life studio & Suites**, **Onelife Studio & Suites North**.
  Also **Demo Inn** (made-up data, used by Google Play / Apple reviewers) and **Test Property - Hotel Desk**.
- The owner signs in as the **Master account** (the seller). He can open every hotel, add hotels, turn them on or off, give a 7-day free trial and mark it paid.
- Staff use it on the front-desk PCs, and on phones through the **Android and iPhone apps**. **The apps only show the website**,
  so any screen change you publish reaches the apps at once. No Play Store / App Store update is needed for screen changes.

## 2. The owner's rules for every change (follow all of them)

1. **Show first.** For anything the staff will see, make a picture (screenshot) with **made-up data** and show it. Go live only after the owner says yes.
2. **Never use real guest data** in pictures, tests, examples or this repo. Never write passwords, keys, tokens, card numbers or guest details anywhere in the repo (it is public).
3. **Small, safe changes.** One change at a time. Do not change how money, taxes, the night audit, payments or Channex work unless that is exactly what was asked.
4. **Do not change saved records** (folio lines, payments, reservations) directly in the database. Corrections go through the normal screens/actions, so every change keeps its history.
   If a one-time data fix is truly needed, explain it and get the owner's yes first, and make it touch only the exact records named.
   **One exception, the owner's own choice (Dec 13):** the red **DELETE** button beside VOID on Payments by Type removes a stay and its money
   for good (nothing kept). Use it only when the owner asks; everything else still goes through a recorded correction.
5. **Run the tests** before you finish (section 6). Fix the code, never delete or weaken a test to make it pass.
6. **Write the Log**: add an entry at the top of the Log in the top-level `HANDOFF.md` (date, who, what changed, which files, tests, what is NOT finished), in the same commit.
7. **Plain words** in every reply and release note.
8. **Protected code — do not change without the owner's OK:** never edit, move, rename, reformat, remove or bypass the master's per-hotel switch "Delete button in report and then payments by type (cash, Visa, MC, Amex...)" (`#mh_paydel` / `payDelete` / `masterGate`), the DELETE button on Payments by Type it controls, or the master's **Master key** that changing a switch needs (`mkSet`/`mkOk`, `/master/key`, `mKeyBox`/`askMasterKey`), unless the owner asks for that exact change in so many words. Only the master may see or change the switch or the Master key; never put it in a hotel's own Setup or give an owner, manager or staff a way to change it. Keep: new hotels OFF, existing hotels ON; OFF hides the button and refuses `deleteStay`; nothing saved is deleted; changing a switch needs the Master key (stored hashed, only the master makes or changes it, changing it needs the current key). Files: `cloud/src/hotel-dir.js`, `cloud/src/hotel-core.js`, `cloud/src/hotel-rulesrun.js`, `hotel/app/app.js`, `hotel/app/paylist.js`, `hotel/test/delete.test.mjs`. More in the top-level `HANDOFF.md` ("Protected code").

## 3. How a change goes live

- Push (or merge a pull request) to the **`main`** branch of GitHub repo `atrivedi85/storepos-updates`. That is the publish button.
- GitHub workflow `.github/workflows/cloud.yml` then runs a **safety check**: all Hotel Desk tests and the website tests.
  **If any test fails, nothing goes live** (red X on GitHub). If all pass, the site updates in about 1-2 minutes.
- **Never** run `wrangler deploy` by hand and never paste a Cloudflare key anywhere. Keys live only in GitHub → Settings → Secrets.
- **Version marks (easy to forget!):** `hotel/app/index.html` loads its files with `?v=...` (for example `app.js?v=20261211j`).
  When you change a file in `hotel/app/`, change the `?v=` of **that file** in `index.html` too, or browsers and the phone apps keep the old copy.
- Staff then press **F5** (or close and reopen the app).

## 4. How it is built (the map)

**Server** (Cloudflare Worker + Durable Objects, plain JavaScript, no frameworks):
- `cloud/src/hotel.js`: one Durable Object class `Hotel` (binding `HOTEL` in `cloud/wrangler.toml`), used two ways:
  - the object `directory`: every hotel, every login, the master account → `cloud/src/hotel-dir.js` (sign-in, passwords, sessions, roles, trials).
  - one object per hotel `h:<hotel id>`: rooms, reservations, folios, settings → `cloud/src/hotel-core.js` (the main rules and storage, SQLite).
- `cloud/src/index.js` sends `/hotel/...` requests to the right object.
- Other server files, one job each (first line of each file says what it does):
  - Money and rules: `hotel-rules.js` (Setup rule pages), `hotel-rulesrun.js` (where rules apply), `hotel-ari.js` (prices, availability, quotes).
  - Reports: `hotel-reports.js`, `hotel-reports2.js`, `hotel-repkit.js`; night audit history `hotel-audithist.js`, nightly e-mail `hotel-nightmail.js`, "fix before audit" `hotel-auditcheck.js`.
  - Booking sites: `hotel-channex.js` (one hotel's Channex connection), `hotel-channex-hub.js` (account-wide Channex), `hotel-ota-channex.js` (bookings in),
    `hotel-channels.js` + `hotel-ota-booking.js` / `-expedia.js` / `-agoda.js` (direct connectors, sending OFF), `hotel-sell.js`, `hotel-ical.js`, `hotel-xml.js`, `hotel-guestmsg.js`, `hotel-reply.js`.
  - Public pages: `hotel-book.js` (booking page `/hotel/book/<slug>`), `hotel-precheck.js` (online pre-check-in).
  - Staff tools: `hotel-chat.js` (Staff Chat), `hotel-call.js` (video calls), `hotel-push.js` (notifications), `hotel-notify.js` (bell), `hotel-gphoto.js` (guest photos), `hotel-dnr.js` (Do Not Rent list), `hotel-unifi.js` (guest Wi-Fi).
  - Card terminal: `hotel-card.js` (PAX A35 / Kurv; code is in, not used live at the hotels yet).
  - AI (uses the owner's own AI PC, never trains on guest data): `hotel-ai.js` (AI Check-in), `hotel-assist.js` / `hotel-act.js` / `hotel-help.js` (Ask Hotel Desk), `hotel-learn.js`, `hotel-train.js`, `hotel-ai-hints.js`, `hotel-types.js`, `hotel-catchup.js`.
  - Data: `hotel-backup.js`, `hotel-import.js`, `hotel-csv.js`.

**Screens** (`hotel/app/`, plain HTML/CSS/JS, no frameworks, no build step):
- `index.html` (loads everything, with the `?v=` marks), `app.js` (most screens: home, tape chart, reservations, folio, check-in/out, reports, Setup, Master account), `style.css` + `look2.css`/`look2.js` (the look).
- `phone.js` (simple phone screens), `print.js` (printed folio, registration card), `rules.js` (Setup rule pages), `channels.js` (Online selling), `gmsg.js` (Guest Messages),
  `chat.js`/`chat.css`/`call.js`/`sw.js`/`notify.js` (Staff Chat, calls, notifications), `split.js` (split payment), `paylist.js` (Payments by Type), `card.js` (card terminal window),
  `audithist.js`, `extra.js` (pre-check-in desk side, import, backup), `gphoto.js`, `wifi.js`, `voice.js`, `aicheckin.js`, `assistant.js`, `ailearn.js`, `catchup.js`, `book.js`/`book.css` (public booking page).
- Screens call the server with `api(path)` (read) and `op(name, data)` (change). Shared helpers in `app.js`: `S` (state), `esc` (escape text, always use it), `money`, `dshort`, `B()` (business date), `render()`, `toast`.

**Apps:** `android-hotel/` (Android, loads the website), `ios-hotel/` (iPhone/iPad, loads the website). Only change these if the app shell itself must change (needs a store update and the owner's OK).

## 5. Things that are easy to get wrong

- **Money is in cents** everywhere on the server (`amount: 12000` = $120.00). Payments are **negative** amounts on the folio, charges positive.
- **Business date** (`config.bdate`, `B()` on screens) is the hotel's accounting day. It moves forward only at the **night audit** (runs by itself at 06:00 hotel time if staff did not run it). Do not use the computer's date for accounting.
- **Folio lines are never deleted.** A mistake is fixed by a void or an edit, which adds opposite lines and keeps the original. Corrections of an older payment are booked on the day the payment was first posted (since Dec 10).
- **Posting codes** (Setup → Posting codes): each has a type (`ROOM, MISC, CASH, CRED, AREC, GFTCRD, ADMIN`); payments are `CASH, CRED, AREC, GFTCRD`. Each code lists which taxes it adds. **Miscellaneous (MS) has no tax** (owner, Dec 12).
- **Each hotel has its own settings.** Never assume the hotels are set up the same.
- **Roles** (in `cloud/src/hotel-dir.js`): `owner`, `manager`, `desk` (front desk), `night` (night auditor), `hks` (housekeeping supervisor), `hk` (housekeeping). Owner/manager-only actions must stay that way.
- **Passwords:** one Trivedi account password works for Hotel Desk, Ledger Desk, the Store POS back office and PdfStudio. A password a manager sets in Setup → Logins also works (fixed Dec 10).
- **Card numbers are never stored**: only card type, last 4 and approval code. Hotel Desk is not PCI certified, so it must never receive full card numbers (see Channex below).
- **Security:** always `esc()` anything typed by people or coming from booking sites before putting it on a page.

## 6. Tests (run before every finish)

```
node --no-warnings hotel/test/api.test.mjs "$PWD"                      # all Hotel Desk rules (448 checks on Dec 12; includes Channex, reports, rules, pricing...)
node --import ./cloud/test/hooks.mjs --test cloud/test/*.test.mjs        # website and accounts
```
- The last line must say `ALL ... PASSED`. Add a test for every bug you fix (it should fail on the old code).
- Local copy of Hotel Desk with screens, for pictures and clicking around: `OWNER=1 node --no-warnings hotel/test/server.mjs "$PWD" 8791`, then open `http://localhost:8791/hotel/`
  (sign in as the master on first use, then "Add a hotel"; everything is made up and stays on your computer). `hotel/test/play-shots.mjs` shows how to make a demo hotel and screenshots.
- `hotel/test/ui.test.mjs` clicks through the screens in Chrome (needs Playwright).

## 7. Booking sites (Channex): state on Dec 13

- **Live on the production Channex server since Dec 9.** One life and North are connected to **Booking.com and Expedia** through Channex. Evansville is not on Channex.
- Prices sent to the booking sites are the Hotel Desk price **+20%** (a setting per hotel). Rooms, prices and availability are sent automatically; bookings and cancellations come in automatically.
- Booking-site bookings show a badge everywhere: **B** Booking.com, **E** Expedia / Hotels.com / Vrbo, **A** Airbnb, **OTA** other.
- **Virtual / full card numbers are NOT received** (not PCI certified). Staff use the free **Channex PCI** app in Channex to see a card. Building a "Show card" window inside Hotel Desk needs a Channex PCI key and the owner's OK; do not try to store card numbers.
- Do not change Channex mappings, rate plans or the markup without the owner. Open items: North shows 90 rooms on Channex vs 88 in Hotel Desk; North accessible room mapping; Expedia non-refundable discount needs a 2nd rate plan; first real booking to check end to end.

## 8. Open items (Dec 13)

- **Evansville cash check (Dec 11):** five pairs of cash entries look typed in twice and never reversed (rooms 112, 162, 252, 170, 163; about $1,340) and several checked-out weekly guests carry a credit because their money was not moved to the new stay. **Not corrected**: waiting for the owner/Rhonda to confirm which ones. Do not "fix" these on your own.
- **Card terminal (PAX A35)** for Hotel Desk: code is in, not used live. Needs the terminal set up (BroadPOS, port 10009) and a live $1 sale / void / refund with the owner first.
- **Apple:** Hotel Desk 1.0 waiting for review since Dec 8.
- Ideas the owner liked but not built: Channex PCI "Show card" window (needs PCI key from Channex).

## 9. Recent changes (newest first, all live)

- **Dec 31: set-up guide 0 to 100 percent + four set-up AI helpers.** `setupguide.js`, `setupai.js`, server `hotel-setupguide.js`, `hotel-setupread.js`, `hotel-setupsite.js`. One percent calculation on the server (op `setupGuide`); never copy its rules into the page. Not allowed in support or set-up visits. Details in the top-level `HANDOFF.md` log and the last sections of `hotel/README.md`.

- Dec 20: the master's per-hotel switch for the DELETE button on Payments by Type is live (master's Hotels → Edit hotel; only the master; new hotels OFF, existing hotels ON; OFF hides the button and the server refuses it; nothing saved is deleted). Changing the switch asks for the master's **Master key** (made at the top of the master's Hotels page; stored hashed). **Protected code — do not change it or the Master key without the owner's OK (rule 8).**
- Dec 13: DELETE beside VOID on Payments by Type deletes a stay, its charges, taxes, payments and guest details for good (live since Dec 13).
- Dec 12: Miscellaneous (MS) no tax at all hotels and for new hotels.
- Dec 11: Hotel Journal Detail can pick charges / payments, several at once (cash + cards), with Code column, line count and total.
- Dec 11: Reservation page Stay Info / Guest Info / Payment Info text 16 px. Room Blocking list in room-number order (group "put back" links folded away).
- Dec 10: booking-site badges; Master hotel list as cards on phones; payment corrections booked on the original day; manager-set passwords work at once.
- Dec 9: Channex production + Booking.com/Expedia; 7-day free trial; Guest photos; Learning Center.
- Older: see the Log in the top-level `HANDOFF.md` and `hotel/README.md`.

## 10. A good request to give ChatGPT (copy and fill in)

> Read AGENTS.md, then hotel/HANDOFF.md, then the newest entries of the Log in HANDOFF.md. Change only Hotel Desk.
> The change: *[what, on which screen, for which hotel, in plain words]*.
> Show me a screenshot with made-up data first. Do not change money, taxes, the night audit or Channex unless I asked.
> Run `node --no-warnings hotel/test/api.test.mjs "$PWD"` and make sure it says ALL PASSED. Update the `?v=` mark in hotel/app/index.html for every file you changed.
> Add a Log entry at the top of HANDOFF.md. Open a pull request; do not merge it.
