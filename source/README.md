# Store POS program (`source/`)

## Files in `app/`
- `index.html` — every screen and all register logic (sell, pay, Home screen, inventory, purchase orders, receive invoices, reports, accounting, settings).
  Purchase orders are stored in the `porders` list (owner + managers only); Receive on a PO makes a Receive Invoice draft, and receiving it fills in the PO's received quantities.
  It talks to the computer through `window.posAPI`.
- `main.js` — the Windows engine (Electron 37.6.0): SQLite database `%APPDATA%\Store POS\data\pos.db`, receipts and drawer,
  barcode scanners, backups, updates, license keys, the store-Wi-Fi link for tablets (port 8765) and **Cloud Sync** with trivedipos.com.
- `preload.js` — gives `index.html` the `posAPI` functions from `main.js`.
- `android-shim.js` — the same `posAPI` on the Android tablet (SQLite and printing through the Android app).
- `web-shim.js` — the same `posAPI` in a normal web browser (trivedipos.com/pos): a copy of the store in the browser, synced through Cloud Sync.
- `custdisplay.html` — the **customer display** (1.22): what the customer sees on a second screen. Shown by `main.js` in its own window; it has no `posAPI`.
- `lib/` — pdf.js, used to read PDF invoices.
- `pweye.js` — the show / hide eye on password boxes. A copy of `cloud/site/pweye.js` (edit only that one; `build_update.py` and the builds copy it, and `cloud/test/storepos-pweye.test.mjs` fails if the copies differ). PIN boxes carry `data-no-eye`, so no eye where customers can see.
- `package.json` — the version number (raise it for every release).

## Two editions, one program
- **Blank edition** (new stores): exactly these files. First start shows the new-store setup screen.
- **Vape & Smoke Studio edition**: the same files plus `first-run-data.json` and `first-run-history.jsonl.gz`
  (store data — kept only on the NAS, never on GitHub).

## Made-up demo store (`demo/`)
`Make demo store.cmd` (double-click, Windows, Store POS installed) runs `make-demo-store.js` with the installed `Store POS.exe` as Node
and writes "Sample Corner Shop" into its own folder `%APPDATA%\Store POS Demo`, opened with `--user-data-dir`. It uses the app's own
schema, `putOrder` and `calc` (cut out of `main.js` / `index.html`), refuses if the normal folder holds a store, and is not part of
the installer or updates. Made for Google Play's reviewer (`android-posoffice/play/listing/reviewer-login.md`).
Test: `node --no-warnings source/test/demo-store.test.mjs`.

## Make an update file
`python3 source/tools/build_update.py source/app updates "what changed"` → `updates/StorePOS-Update-x.y.z.posupdate`.
Registers install it from Settings → Import / Backup (Check online, or open the file). Store data is never touched.

## Daily totals for the phone back office (Windows store PC)
`main.js` `dayTotals` / `lowStockNow` / `sendTotals` send numbers to the owner's Trivedi account every 15 minutes while open (last 7 days): sales figures,
`maxRefund` (biggest single refund, dollars), `noSale` (count of **Open Drawer** presses, kept in kv `nosales` with time and cashier, also shown in Reports),
and on today only `lowStock` (count) + `lowItems` (at most 20 names). Never costs, customers, cards or cashiers. Test: `node source/test/totals.test.mjs`.

## Deleting transactions (owner only, 1.18)
Transactions → **🗑 Delete** tab (only for the Owner role, only on the Windows store PC, not on tablets, the web back office or a linked PC).
`ordersFind` / `ordersDelete` in main.js search and remove rows from `orders` + `order_lines` in one database transaction and record each
removal in the change log, so linked registers, tablets and the web copy remove them too. Stock is never touched. A summary
(who, when, how many, total) is kept in kv `dellog`. Backups made before the delete still contain the transactions.

## Trivedi account link (Windows store PC and web back office)

- `acct.js` (new, shipped with updates): signs the owner in to trivedipos.com, registers the store under the account and keeps only a **device token** (never the password). The store key is locked with the owner's public key before it is sent.
- Store PC: Settings → Tablets → **Trivedi account** → "Link to my Trivedi account" (user name + password, then the two-step code if asked). Shows "Linked to …" with **Unlink**. The cloud-code pairing stays as "Connect a tablet or PC with a code". Every 3 minutes the PC hands waiting members their locked key, reports its devices and forgets devices of people who were removed (`acctTick` in `main.js`).
- A browser or device signed in through an account gets a device entry marked `acct`; it only works while the relay says the same person is asking. Role "Reports only" cannot send changes.
- Web back office (`web-shim.js`): the sign-in gate uses the shared Trivedi sign-in, lists "My stores", unlocks the store key in the browser (kept in memory only, never in browser storage) and connects. "Connect with a code instead" still works. Settings → **Members (accounts)** (owners only) invites people, changes roles and removes them. Roles: Owner = full, Manager = Manager preset, Cashier = Cashier preset, Reports only = reports and transaction look-up. The account signs in to the register without a PIN.
- `build_update.py` and `windows.yml` now include `acct.js`.

## Customer display (second screen that faces the customer, 1.22, Windows store PC only)

Settings → Scanner, App & Backups → App → **Customer display** (`cfg.custDisplay`, off until switched on; `cfg.custDisplayId` picks the screen when there are more than two).
Windows must be set to **Extend** (Windows key + P), not Duplicate. `main.js` (`cdSync`, `cdScreens`, `cdSend`) opens `custdisplay.html` full screen on a screen the
register is not on, follows screens being plugged in or out, and the window cannot take the keyboard (`focusable: false`), so a scanner keeps typing into the register.
`index.html` `custPush()` runs on every `render()` and sends through `posAPI.custShow` only when something changed: welcome (store name + logo), the cart
(lines, deals, subtotal, taxes that print on the receipt, total, paid so far / still to pay), and for 20 seconds after `finishSale` "Thank you" with the change (or the refund).
No customer names, card digits or cashier names are sent. Tablets and the web back office do nothing (`DESK` only).
Tested in the real Electron 37.6.0 with two pretend screens (playwright `_electron`, `screen.getAllDisplays` stubbed): on/off, right screen, cart, part payment, change, next sale, one screen only.

## Short license codes (1.23)

The License key boxes (setup screen, Settings → License, the lock screen) also take a short code `TRV-XXXX-XXXX`. `setLicense` in `main.js` (`isShortCode`, `redeemShortCode`) and in
`android-shim.js` asks `https://trivedipos.com/api/poscode/redeem` for the long key, then checks and keeps the long key exactly as before (so the register works offline afterwards).
No internet: a plain message says to connect once or use the long key / license file. The codes are made by the site owner on trivedipos.com/account (`cloud/src/poscode.js`, see `cloud/README.md`).

## Two trusted license keys (1.24)

`verifyKey` (`main.js`, `android-shim.js`) accepts a key signed by `LIC_PUB` (the License Maker on the NAS) **or** `LIC_PUB2` (the website's own key: licenses made on trivedipos.com/account,
ids `W-0001`…, see `cloud/README.md`). Only public halves are in the code. Tested in Electron 37.6.0 with a stand-in second key: web-signed key accepted, unknown signer refused, computer lock still checked.

## Ask Store POS and invoice pictures (`askpos.js`)
One file for the web back office, the Windows register and the Android / iPad app. It also makes and stops specials (saved as Mix & Match deals, after a Yes), and takes speech where there is a microphone (the "✨ AI" button on the Register screen). The web loads it at start; a register only when "✨ AI" / "✨ Ask" or
"Read photo or PDF with AI" is tapped (owner and managers), so it can never slow or stop selling. Registers reach the AI through `posAPI.askAI`
(store PC's account link; tablets through the store PC). No key or password in the page. A new file the builds must copy (see `docs/ask-store-pos.md`).

## Card terminal (PAX A35, `terminal.js`) — not released yet
Windows app only. Settings are **per PC** (Settings → Card terminal → saved in that PC's `config.json`, never synced).
When it is switched on, the Credit, Debit, EBT Food and EBT Cash buttons send the amount to the terminal over the store Wi-Fi instead of asking for the card's last 4.
A "Waiting for card on terminal" box with a big Cancel button shows until the terminal answers. The old last-4 way stays available through the "Enter card manually (terminal not working)" links, and when the switch is off nothing changes.

How it is built: `terminal.js` has one driver per terminal program, all with the same calls (`test, sale, refund, void, settle, ebtBalance, status, cancel`) and the same answer shape, so the screens never change when a driver is added.
- `valor` — Valor semi-integration: the terminal is a TCP server (its IP, port 5000, cancel on port 5001), JSON text wrapped in STX/ETX (Settings → Advanced can switch to plain JSON). Amounts are in cents. One connection per request.
  If the answer never comes or the link drops after the request was sent, the POS sends Cancel, asks the terminal for the transaction status, and then shows "check the terminal screen". It **never sends the sale again**, so a card cannot be charged twice.
- `demo` — a pretend terminal inside the app for training: approves after 2 s; an amount ending **.13** is declined, **.51** is half approved, **.99** shows the "check the terminal" screen.
- `poslink` — PAX BroadPOS / POSLink ("Interface Between ECR and Terminal"). The terminal is a TCP server (its IP, port **10009**); an option switches to HTTP. Each request is `STX, fields split by FS, ETX, LRC`, then ACK, the answer, ACK, EOT (a bad checksum gets a NAK and the packet is sent again). Commands: Initialize A00 (Test connection: shows model, serial, firmware), Do Credit T00, Do Debit T02, Do EBT T04 (sale, return, void, balance), Batch Close B00, Cancel A14, Local Detail Report R02 (looks a payment up by the ECR reference we send).
  A card payment is **never sent twice**: if the answer does not come or the link drops, the POS sends Cancel, asks the terminal for the record of that reference, and otherwise shows "check the terminal". The surcharge is decided by the terminal (the POS never sends one) and comes back in the answer. The PAX spec is PAX's licensed document and is not kept in this repo.
  Settings → Card terminal → Advanced: connection (TCP/HTTP), protocol version (1.28), whether the terminal prints receipts, wait time (300 s).

What is saved on a card payment: brand, last 4 only, auth code, entry mode (tap/chip/swipe), RRN, tran/batch/STAN numbers, AID, and the surcharge if the terminal added one. Never a full card number.
**Surcharge:** the terminal decides it. It is saved on the payment (`surcharge`) and on the order (`surcharge`), printed on the receipt as "Card surcharge" and "Total charged to card", but the sale total, tax and reports are not changed (the sale is still paid by `amount`). Do not use the POS "Card Fee" button together with a terminal surcharge (the POS warns if both are present).
Refunds of a terminal card payment offer Void on terminal (same batch), Refund to card, or Already refunded / by hand.

Test it without a terminal:
1. `node source/tools/mock-valor-terminal.js` (pretend terminal on this PC, ports 5000/5001; `--surcharge 3`, `--framing raw`, `--delay 3000` available; amounts ending .13 decline, .51 partial, .77 drop the line, .88 never answer).
2. In Store POS: Settings → Card terminal → switch on, Valor, IP `127.0.0.1`, Test connection.
3. `node source/tools/test-terminal.js` runs the automatic checks of the Valor/demo drivers against the mock (approve, decline, partial, cancel, drop/hang, void, refund, settle, EBT balance, both message formats).
PAX: `node source/tools/mock-pax-terminal.js` (port 10009; amounts ending .13 decline, .51 partial, .66 customer cancels, .77/.78 line drops, .88/.89 no answer, .97 bad checksum answer, .98 damaged request; `--surcharge 3`, `--split 40`) and `node source/tools/test-terminal-pax.js` runs the automatic PAX checks.
`build_update.py` includes `terminal.js` in the update file.

## Register menu, payment buttons, bank and the Inventory menu (1.30)
All in `app/index.html`; test `test/regmenu.test.mjs` (browser, made-up store, also writes pictures).
- **☰ menu** (bottom right on Register and Pay) and the **payment buttons** on the Register and Pay screens come from one list per place:
  `settings.btns = {reg, pay, menu}`, each button `{k, l, c}` (`k` = `t:<payment type>` or `a:<action>`, label, color). `pbDefault` is the standard set,
  `pbShown` hides what cannot work here (no terminal = no EBT Cash / Close Batch; Pay always keeps Cash). Own payment types: `settings.payTypes`.
  Changed in Settings > Buttons & Menu (called "Payment Buttons & Menu" in 1.30).
- **Bank Manager / Bank Swap**: the synced list `banks` (one record per drawer: start count, drops to the safe, close count, should-be, over/short).
- **Back** button in the footer: `S.nav` is the stack of screens, emptied by Lock.
- **Inventory** on Home opens the tile menu (screen `inv`). **Item List** is a table (`renderItemTable`, 300 rows at a time) with Advanced Item Search,
  Clear Search Results, Modify All List Items (`renderBulk`, shows the list of changes first, has Undo, Delete needs the word DELETE typed), Print List and Report.
  **Count** is screen `count`. The item screen has its buttons down the right side.
- **Historical Pricing / Historical Cost**: each item keeps `hist` (newest 60 price or cost changes, who, when, how). Recorded from 1.30 on only.
- **Link to my Trivedi account** read the boxes after the screen was redrawn, so it always said "Type your user name and password"; fixed (same for the 6-digit code).
- Left out on purpose: Delivery Manager, Service List, Matrix, and boxes Store POS has no data for.

## 1.31: right-side buttons, the back office address, cash for the Back Office
- **Right side of the register** (`sideHtml`): a fourth place `settings.btns.side` in Settings > Buttons & Menu. Standard = the ten buttons it always had.
  Pay can be renamed, recolored and moved but never removed (`pbShown` puts it back); on the Pay screen it shows as "Register".
- **Two website addresses.** `trivedipos.com/pos` = Store POS in a browser (sells). `trivedipos.com/backoffice` = the same files, back office ONLY (`BO` in `index.html`):
  opens on Home, no Register button, the register and Pay screens cannot be reached (message `BO_MSG`), a scanned barcode finds the item and never starts a sale.
  `cloud/build-public.sh` copies `public/pos` to `public/backoffice`. The phone apps still use `/pos` (narrow screens get the phone back office there).
- **Daily totals** (`main.js` `dayTotals`) also send `cashIn` (cash kept: cash taken, less change and cash refunds) and `payout` (cash paid out at the register, removed ones not counted).
  `pay.Cash` is unchanged. Read by the Back Office cash book (`cloud/src/office-store.js`). Test: `source/test/totals.test.mjs`.
- Web: after "Disconnect this browser" the page is reloaded once more from `index.html` (a "Welcome to Store POS" set-up screen was seen once after Disconnect; cause NOT found, not reproduced).

## 1.32: Ask Store POS is a chat; whole-category specials; AI busy chip; notice on the register
- **Whole category** (`askpos.js` `wholeCats`, `startDeal`): when the sentence says all / any / every and names a category of the chosen items in full
  ("any vape juice"), the special covers EVERY item of that category today, however many (one request still carries at most 300). The card says
  "Whole category: ..." and the count. When more than 300 matched and no category was named in full, the card warns that only the listed items are in.
- **Chat** (`P.log`, `keepTurn`, `logHtml`): the box keeps what was asked and what came of it (for the signed-in person; another sign-in starts empty;
  it survives closing the box, not a restart). The last 4 turns go to the AI as `prev` (short text, `cloud/src/pos-intent.js`), and a sentence that
  names no item of its own ("no, make it $8.99 instead") is about the items of the special just before (`P.lastDeal`).
- **AI busy chip** (`gaugeStart`): asks every 6 seconds while the box is open: web `GET /api/tai/pos-load`, register `askAI('load')` ->
  `/api/pos/device/load`. Four numbers (online, state, busy, max, waiting), nobody's jobs. No answer = no chip.
- **Notice on a register** (`index.html` `applyRemote` -> `remoteNotice`): a special turned on / changed / stopped, or prices changed, on ANOTHER device
  shows a green strip for 15 seconds. It never stops a sale and nothing is stored.
- **Website: no first-time set-up.** A browser always opens a store that exists on its store PC, so `index.html` never shows "Welcome to Store POS" on
  the web (it says the browser's copy is empty and opens the store again), `web-shim.js` throws away an old Cloud-code link that has no copy of
  the store behind it, and "Disconnect this browser" tells the other tabs (BroadcastChannel `storepos-link`) so none writes the link back.
  This is the likely cause of the Welcome screen the owner saw (two tabs open); NOT tried in a real browser with two tabs.
- Tests: `cloud/test/askpos-chat.test.mjs`.

## The back office on a computer (website only, Dec 26 2026, after 1.32)
`trivedipos.com/backoffice` now ALWAYS uses the phone back office (`PH()` is true for `BO`): Today, Sales, Items, Reports, Ask, More, on a computer too,
with the menu down the left side (`body.bo-phone.bo-wide`, CSS next to the phone rules). The owner wanted the computer to open "like on my phone", not
the POS-style Home. More has Inventory tools, Promos, Accounting and the Cash book (for logins that have it) and no "Use the full layout".
`/pos` is unchanged: narrow = phone back office, wide = Store POS in a browser. No register change; registers get the same file with the next release.
