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
- `package.json` — the version number (raise it for every release).

## Two editions, one program
- **Blank edition** (new stores): exactly these files. First start shows the new-store setup screen.
- **Vape & Smoke Studio edition**: the same files plus `first-run-data.json` and `first-run-history.jsonl.gz`
  (store data — kept only on the NAS, never on GitHub).

## Make an update file
`python3 source/tools/build_update.py source/app updates "what changed"` → `updates/StorePOS-Update-x.y.z.posupdate`.
Registers install it from Settings → Import / Backup (Check online, or open the file). Store data is never touched.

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
