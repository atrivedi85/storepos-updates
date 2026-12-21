# Ask Store POS — the contract (Dec 21 2026)

In the Store POS back office (trivedipos.com/pos) the owner types or says "change the price of Marlboro Red carton to $89.99",
"raise all Juul pods by 50 cents", "we got 20 cases of Red Bull", "what sold most this week?", "what's low on stock?".

**Rule: the server and the AI never get the store key.** Store data is end-to-end encrypted; only the signed-in browser/app reads and writes it.
The browser sends only the sentence and a SHORT list of items it matched by words (at most 300), never sales, customers or cashiers.
The server asks the owner's own AI on his Mac (TrivediAI) to turn the sentence into actions and checks them. **Nothing is changed on the server.**
The browser shows the change, asks "Apply?", and writes it itself with the store key. The owner/manager check is done in the browser.

- Browser side: `source/app/askpos.js` (helper B). Server side: `cloud/src/pos-intent.js`, hooked in `cloud/src/ai.js`. Tests: `cloud/test/pos-intent.test.mjs`.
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
| `{ "kind":"question", "ask":"best_sellers"|"low_stock"|"sales", "range":"today"|"yesterday"|"week"|"month" }` | the browser answers it from its own data |
| `{ "kind":"clarify", "question":"Which Marlboro: Red carton or Red pack?", "options":[ids] } ` | ask the person; `options` may be EMPTY (nothing in the list fit: ask for the product name) |

Guarantees from the server:
- Every id comes from the `items` that were sent (invented ids are dropped; ids are returned exactly as sent). If an action loses all its ids it is removed; if nothing is left the answer is one `clarify` with `options: []`.
- A price `add`/`pct` that would take any listed item below 0 or above 100000 is removed (same clarify answer).
- Exactly one of `set`/`add`/`pct` per action; at most 10 actions; unknown kinds are never passed on.
- Still, the browser must show the change and ask before writing, and must re-check the owner/manager role.

Errors: `{ "error": "plain words" }`
- 400 bad request (empty text, too long, too many items), 401 not signed in, 403 no Store POS on the login
- 429 more than ~30 a minute
- 502 the AI gave no usable answer twice (bad JSON is retried once), or could not answer
- 503 `Your AI computer is not answering right now. Try again in a moment.` (Mac off, busy) , 504 took too long (over 2 minutes)

## How the AI is asked
The model sees the items as numbered lines (`3 | Juul Pod Mint | $18.00 | stock 6 | Vape`) and answers with those NUMBERS; the server turns them back into the real ids.
The system line is `SYSTEM` in `cloud/src/pos-intent.js`. Because the Mac adds its own web-search text to chat, the rules say last: never call a tool.
A faster Mac op (Ollama `format:"json"`, thinking off, no tools) would be possible later; it needs a change in `home/agent/trivedi_home.py` and the owner's OK to install.
Logging: one line per request (login and length of the sentence), never the items or the sentence.
