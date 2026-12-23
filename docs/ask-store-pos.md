# Ask Store POS — the contract (Dec 21 2026; register and invoice pictures Dec 22 2026; specials, front button and speaking Dec 23 2026)

In the Store POS back office (trivedipos.com/pos), and on the Windows register and Android/iPad app (owner and managers only), the owner types or says "change the price of Marlboro Red carton to $89.99",
"raise all Juul pods by 50 cents", "we got 20 cases of Red Bull", "what sold most this week?", "what's low on stock?".

**Rule: the server and the AI never get the store key.** Store data is end-to-end encrypted; only the signed-in browser/app reads and writes it.
The browser sends only the sentence and a SHORT list of items it matched by words (at most 300), never sales, customers or cashiers.
When the sentence is about a special, the ids and names of the specials running now go too (`deals`, at most 50).
The server asks the owner's own AI on his Mac (TrivediAI) to turn the sentence into actions and checks them. **Nothing is changed on the server.**
The browser shows the change, asks "Apply?", and writes it itself with the store key. The owner/manager check is done in the browser.

- Browser side: `source/app/askpos.js` (helper B). Server side: `cloud/src/pos-intent.js`, hooked in `cloud/src/ai.js`. Tests: `cloud/test/pos-intent.test.mjs`, `pos-device.test.mjs`, `askpos.test.mjs`, `askpos-register.test.mjs`.
- The Mac program needs NO change: it uses the normal chat path (`ai_start` / `ai_read`) with a strict "JSON only" system line.

## Route

`POST /api/tai/pos-intent`, signed in with a Trivedi account (same cookie as the other `/api/tai/*` routes). Needs Store POS switched on for the login
(`appOn(me,'pos')`; the site owner always). It does NOT need the TrivediAI box. About 30 requests a minute per login.

Request:
```json
{ "text": "raise all Juul pods by 50 cents", "storeName": "Vape & Smoke Studio",
  "items": [ { "id": "abc", "name": "Juul Pod Mint", "price": 18, "stock": 6, "cat": "Vape" } ],
  "cats": ["Vape", "Drinks"] }
```
`text` 1 to 500 letters. `items` at most 300 (more gives 400). Only `id`, `name`, `price`, `stock`, `cat` are read; `items` may be empty for questions.

Response (200): `{ "reply": "plain sentence", "actions": [ ... ] }`. `actions` may be empty (just talk). Each action is one of:

| action | meaning |
|---|---|
| `{ "kind":"price", "ids":[...], "set": 89.99 }` | set the price (0 to 100000) |
| `{ "kind":"price", "ids":[...], "add": 0.50 }` | add dollars (negative lowers) |
| `{ "kind":"price", "ids":[...], "pct": 5 }` | percent (-100 to 1000) |
| `{ "kind":"stock", "ids":[...], "add": 240, "note":"20 cases x 12" }` | stock change in single units, -100000 to 100000, not 0; `note` optional |
| `{ "kind":"stock", "ids":[...], "set": 30 }` | count is now this (0 to 100000) |
| `{ "kind":"question", "ask":<lookup>, "range":<range>, "from":"YYYY-MM-DD", "to":"YYYY-MM-DD", "compare":true, "ids":[id] }` | the device answers it from its own data (below) |
| `{ "kind":"deal", "ids":[...], "buy":2, "total":20, "start":"", "end":"YYYY-MM-DD", "days":[5], "max":0, "name":"" }` | a special: `buy` (whole, 1 to 100; 1 = a plain sale price) for `total` dollars for the group (0.01 to 100000); `days` 0=Sunday, empty = every day; `max` per sale, 0 = no limit |
| `{ "kind":"deal_stop", "deals":[ids] }` | stop specials that were in the `deals` sent |
| `{ "kind":"clarify", "question":"Which Marlboro: Red carton or Red pack?", "options":[ids] } ` | ask the person; `options` may be EMPTY (nothing in the list fit: ask for the product name) |

Guarantees from the server:
- Every id comes from the `items` that were sent (invented ids are dropped; ids are returned exactly as sent). If an action loses all its ids it is removed; if nothing is left the answer is one `clarify` with `options: []`.
- A price `add`/`pct` that would take any listed item below 0 or above 100000 is removed (same clarify answer).
- Exactly one of `set`/`add`/`pct` per action; at most 10 actions; unknown kinds are never passed on.
- A special with a date that cannot be read, an end before its start, or an end already past becomes a `clarify`; a date is never silently dropped. A total of zero is refused.
- Still, the browser must show the change and ask before writing, and must re-check the owner/manager role.

Errors: `{ "error": "plain words" }`
- 400 bad request (empty text, too long, too many items), 401 not signed in, 403 no Store POS on the login
- 429 more than ~30 a minute
- 502 the AI gave no usable answer twice (bad JSON is retried once), or could not answer
- 503 `Your AI computer is not answering right now. Try again in a moment.` (Mac off, busy) , 504 took too long (over 2 minutes)

## Questions
The only lookups (`LOOKUPS`, checked on the server AND in `askpos.js`): best_sellers, worst_sellers, low_stock, reorder, sales, by_category, by_payment,
by_hour, by_cashier, item, last_sale, refunds, voids, no_sales, tax, specials. Ranges: today, yesterday, week, lastweek, month, lastmonth, year, all, day, custom
(`from`/`to`). `compare` puts the period before next to it (a period still running is compared with the same part of the earlier one).
`item` and `last_sale` take one item id. The body may carry `today` (YYYY-MM-DD, the device's date; the web sends it as header `x-pos-today`).
The AI only names the lookup. It never sees sales, customers or employees. On a register the Reports permissions apply (`can(...)`).

## On a register
No sign-in or key is in the page. `posAPI.askAI(kind, body)`: the store PC (`main.js askAI`) posts with its account-link device token (header `x-pos-device`)
to `POST /api/pos/device/ask` or `/api/pos/device/invoice` (`posDeviceAI`; these two routes only; 30 sentences and 10 pictures a minute per store; the
linking account must still have Store POS). A tablet or linked PC asks the store PC on its `/ai` route (Wi-Fi or Cloud Sync), which refuses cashier and reports logins.
Not linked: the box says how to link. `askpos.js` is loaded on the first tap, never at start. A store with no Windows store PC cannot use it from a tablet.

## A vendor invoice from a picture (Receive Invoice)
"Read photo or PDF with AI" (owner/manager with "Add / adjust inventory"). Asked once per store (`settings.aiInvoiceOk`). The device makes a JPEG (up to 5 PDF pages)
and sends one page at a time: `POST /api/tai/pos-invoice` (web) or `/api/pos/device/invoice`, body `{ "image": "<base64 JPEG>" }` (max 2.6 million letters).
Answer: `{ vendor, number, date, lines:[{code,name,qty,pack,cost,total}], subtotal, total, more }` (unreadable values are null). The picture is not stored or logged.
It goes to the Mac's picture model on the normal chat path. NOTE: the Mac adds its web-search tools to every chat; the system line says never to use them,
but only a Mac change (a "no web" flag) could switch them off.
The device matches each line (barcode, vendor part #, exact name, very close name marked "check"), shows a card, and "Add" only fills the normal draft.
Nothing is received until "Receive". New items are only suggested.

Only the Mac is used for sentences and pictures, never the Windows PC. Speaking (below) is the one exception.

## Specials (deals)
"Coke 2 for $5 through Sunday", "Marlboro on sale for $8.99 on Fridays", "stop the Coke special", "what specials are running?".

**Stored as a Mix & Match deal** (`S.mixmatch`: `{id,name,active,buy,amount,max,start,end,days,skus}`), never as the item's own promo (`p.promo`).
Why: one record covers several sizes or flavours and lets them be mixed (an item promo only counts units of its own item), it shows and can be edited in one place
(Promos > Mix & Match), and it reaches the other registers the way a save on that page does (`saveKV('mixmatch')`). The deal maths in `index.html calc()` is unchanged.
A group is only priced as the deal when that is cheaper than the regular price, so a "deal" that costs more simply never applies (the card says so).

The card before Yes shows the price, the regular price and saving, warnings (not cheaper, below cost, more than half off, item already in another special with
replace or cancel), dates and days, and every item. Age-restricted items add one line to check local rules; it does not block. If the words fit several items
the person ticks which ones (or "All of them"). No dates = until it is stopped. Replacing takes the shared items out of the older deal (or turns it off).
Only an owner or manager with Promos (`can('promos')`), checked again at Yes; changing a promo set on an item also needs "Add and edit items".
Each save is noted in the stock log ("via Ask Store POS", change 0); the Promos page itself keeps no log. Undo for 10 minutes.

## The "AI" button and speaking
- "✨ AI" is on the Register screen's search row and a Home tile (owner and managers; phones keep the old footer button). Opening it does not touch the sale.
  A barcode scanned while the box is open goes to the sale, not into the box.
- A microphone button appears only when the device has a microphone (`enumerateDevices`, checked each time the box opens and when one is plugged in).
  Without one the box says "To speak, plug in a USB microphone." Tap, talk; it stops after about 2 seconds of quiet or 60 seconds. The words are shown,
  sent by themselves, and the card still needs Yes; a spoken price is shown extra large.
- The recording (WAV, not stored or logged) goes `posAPI.askAI('voice')` -> `POST /api/pos/device/voice` (web: `/api/tai/pos-voice`) -> `speech.js` ->
  Whisper on the owner's **Windows AI PC** (not the Mac). 10 a minute per store, 60 seconds each; a short list of item brand words is sent as a hint.
  If that PC is off: "Speaking is not available right now. You can type it."
- Permissions: Windows `main.js` allows audio only for the app's own page; Android `RECORD_AUDIO` (asked on first use); iPad `NSMicrophoneUsageDescription`.
  The Android and iPad apps need a new build for this.

More tests: `cloud/test/askpos-deals.test.mjs`, `pos-intent-deals.test.mjs`, `pos-voice.test.mjs`, `askpos-front.test.mjs` (real Chromium, pretend microphone).

## How the AI is asked
The model sees the items as numbered lines (`3 | Juul Pod Mint | $18.00 | stock 6 | Vape`) and answers with those NUMBERS; the server turns them back into the real ids.
The system line is `SYSTEM` in `cloud/src/pos-intent.js`. Because the Mac adds its own web-search text to chat, the rules say last: never call a tool.
A faster Mac op (Ollama `format:"json"`, thinking off, no tools) would be possible later; it needs a change in `home/agent/trivedi_home.py` and the owner's OK to install.
Logging: one line per request (login and length of the sentence), never the items or the sentence.
