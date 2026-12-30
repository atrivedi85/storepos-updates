# Store POS Cloud Sync server

A tiny relay on Cloudflare Workers (free plan). One Durable Object per store.

- The store PC connects as the **host**; home PCs and tablets connect as **clients** (WebSocket `/v1/store/<storeId>/ws`).
- Everything is sealed with AES-256-GCM on the registers using the store's own key. The relay never has the key — it only forwards sealed messages, and keeps queued changes (`inbox`) while the store PC is off.
- Pairing: the store PC uploads a sealed offer to `/v1/pair/<hash of code>` (locked with the 8-letter code via PBKDF2, expires in 15 minutes).
- Access to a store's hub needs `HMAC(storeKey, "storepos-relay-auth")`; the hub only stores its SHA-256.

Deployed by `.github/workflows/cloud.yml` when `cloud/**` changes (needs repo secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`).
The Cloudflare key ("Edit Cloudflare Workers" token) was rolled on 2026-11-21 after the old one was found in a public repo; if it is ever rolled again, paste the new one into the `CLOUDFLARE_API_TOKEN` secret.

Channex (Hotel Desk booking sites, Dec 2026) adds two optional repo secrets, `CHANNEX_API_KEY` and `CHANNEX_WEBHOOK_SECRET`. `cloud.yml` sets them on the Worker after deploy only when they are not empty; if they are empty nothing changes and Channex stays idle. The plain setting `CHANNEX_BASE` is in `wrangler.toml` (staging by default). Details: `hotel/README.md`, section "Channex".
The registers learn the server address from `cloudUrl` in `latest.json`.

## Hotel Desk (`/hotel`)

`src/hotel.js` is the `Hotel` Durable Object (one object, "main") and `src/hotel-core.js` holds all the rules and storage
(rooms, reservations, folios, housekeeping, night audit, reports, logins). `/hotel/api/*` goes to it; the screens are `hotel/app/`.
The first manager login can only be made by the website owner: `index.js` asks Ledger Desk (`/api/me`) whether the browser is
signed in there as the owner and only then lets `/hotel/api/setup` through. See `hotel/README.md`.

## Trivedi accounts for Store POS (one account for everything)

People sign in to the Store POS back office (`/pos`) with the **same Trivedi account** as Ledger Desk and PdfStudio. No Cloud code needed.

- **Who is a member:** `cloud/src/pos.js` (runs inside the Ledger Desk object, so it uses the same logins and sessions). Tables `stores` and `store_members` (role: owner, manager, cashier, reports). Endpoints are under `/api/pos/*`; the account page uses `/api/sessions`.
- **The server never sees a store key.** Each member has a locked copy of the store key, made with that person's own Ledger Desk key pair (the same keys Ledger Desk uses to share companies). Only their browser, unlocked with their password, can open it. A person added before they have keys is "waiting"; the store PC (every few minutes) or an owner's browser then makes their locked copy.
- **Cutting someone off:** a web browser can only join a store's relay with a valid account session AND current membership (`index.js` asks Ledger Desk first). Removing a member, changing a role, signing out, signing a device out or turning a login off closes their connections at once (`posKick`); the relay also re-checks every minute. The store PC only answers a device made for an account while the relay vouches (on that very request) for the same person, so keeping the store key or an old device token gets a removed person nothing. The relay password (HMAC) and the Cloud-code pairing (`/v1/pair/…`) are unchanged.
- **Store PC** links with `/api/pos/store/link` (signed in once, then only a device token is kept; it proves it controls the store by the relay password).
- `/api/pos/internal/*` and `/v1/store/<id>/internal/*` are for the servers talking to each other and are refused from the internet.
- **Invites:** a store owner can invite by email. If the person has no account yet an ordinary Ledger Desk invite is made (7 days, with `inv.pos`), emailed if the site's invite email is set up, otherwise shown as a link to copy. Those accounts are marked `posOnly` (they cannot make Ledger Desk companies until the site owner calls `/api/admin/pos-only` with `value:false`).
- **Website pages:** `site/index.html`, `download.html`, `account.html` + `account.js`, `site.css`, `account-bar.js` (the account button, top-right on every page; `build-public.sh` adds it to `/pos` and `/books`; PdfStudio adds it in `pdfstudio/build.mjs` and its Worker pages). The one Trivedi account sign-in is `/signin` (page `ledger/app/login.html` + `login.js`; `/books/login` still works). It takes `?next=/path` (this website only) and returns there; with none it goes to My account.
- **Tests:** `node --import ./cloud/test/hooks.mjs --test cloud/test/accounts.test.mjs` runs the real Worker code in Node. `cloud/test/browser.mjs` drives Chromium (see the file header).
- **My account page lists what I can open (Dec 2026):** `GET /api/my-access` (answered in `index.js`, function `myAccess`) is one read-only answer for `site/account.js`: Ledger Desk's object gives the person's app switches, companies and stores (`acctUser` in `accounts.js`), and the Hotel Desk directory gives the hotels for the account's e-mail (`/internal/access` in `hotel-dir.js`, role per hotel; the master gets every hotel). Only names, ids and roles. If one side fails the other is still returned, with a note in `notes`. An app the owner switched off for the person is hidden; an app with nothing in it shows one grey line. The "Open" buttons are plain links: hotels go to `/hotel/#hotel=<id>` (Hotel Desk switches to it after sign-in, and the server still checks access: Open for the master, Switch for a login that has it), companies call `/api/companies/current` then go to `/books/`, stores go to `/pos/?store=<id>`. Company names are locked with the books key, so the page shows "My company 1" until the person types their password ("Show names"). Test: `cloud/test/my-access.test.mjs`.

## People and logins on /account (Dec 13 2026)

`site/people.js` (site owner only): the Ledger Desk › Logins list on trivedipos.com/account#people: approve / deny sign-ups with app ticks, app ticks per person, turn off / on, reset password or two-step, delete. Uses the existing `/api/admin/*` calls. Invites stay in Ledger Desk › Logins.

## Store POS short codes (Dec 10 2026)

`src/poscode.js` (table `pos_codes` in the Ledger object): the site owner (admin) pastes a long Store POS license key on **trivedipos.com/account** (box "Store POS short codes", `site/poscodes.js`)
and gets `TRV-XXXX-XXXX` (8 characters, no look-alikes, first never T). `POST /api/poscode/make` checks the key's signature and end date first; the same key always gives the same code;
`/api/poscode/list` never returns the long key; `/api/poscode/delete` removes a code. `POST /api/poscode/redeem {code}` is open to anyone (the download page and Store POS use it) and returns the long key;
wrong guesses count against the device like wrong passwords (20 in 15 minutes locks it). `/dl/windows` accepts either kind of code. The license check (`checkLicense`) moved from `index.js` into `poscode.js`.
The private key that signs license keys is NOT on the server: keys are still made only with the License Maker on the NAS. Test: `cloud/test/poscode.test.mjs` (keys signed with a throw-away test key).

**Making licenses on the website (same day):** `POST /api/poscode/new {store, exp, machine}` (site owner, two-step sign-in must be ON) signs a normal `SPOS-` key with the server's own Ed25519 key
(`signer()`: made once on first use, kept in table `pos_lic`, private half never leaves the Ledger object) and returns a short code; `POST /api/poscode/key {code}` gives the owner the long key; `GET /api/poscode/pub`
returns the public half, which is built in as `LIC_PUB2_DER` here and `LIC_PUB2` in Store POS 1.24+. If the Ledger object's storage were ever wiped, a new key would be made and Store POS would need its new public half.

## TrivediAI chat page on phones and inside the owner's apps (Dec 21 2026)
Phone layout = window 600 px or less (`site/ai/phone.css`, class `ph` on `<html>`): menu / model / new chat on top, modes behind the + button,
switches in menu > Settings, chat history in a drawer with search.
"In app" (class `inapp`: hides the account button, brand and app download links) is on when ANY of these is true: `?inapp=1`,
a user agent containing `TrivediApp`, or `window.trivediApp` set before the page loads.
The app may set the CSS variable `--app-bottom-inset` on `<html>` when its own bar covers the bottom of the page.
Hooks (`window.trivediAI`, event `trivediai-ready`): `newChat()`, `openHistory()`, `closeHistory()`, `openSettings()`, `focusComposer()`,
`back()` (false when there is nothing to close), `shareIn(text, files)` (files: File objects or `{name, mime, b64}`).
"Report this answer" (the three dots under an answer): `POST /api/tai/report` in `src/ai.js`, table `tai_report` (with a copy of the answer),
10 new an hour per person, newest 500 kept, removed with the account. The owner reads them in TrivediAI > menu > Settings > Reported answers
(`GET /api/tai/reports`, `POST /api/tai/reports/done`).

## Ledger Desk "Look up payees" (Dec 22 2026, branch `payee-lookup-srv`)
`src/payee-lookup.js` (the contract is written at its top): `GET/POST /api/ai/lookup-payees`, `POST /api/ai/lookup-payees/stop`.
Needs the company's AI yes and a second yes, `lookup`, on `/api/me/ai-use` (off until given). Names are cleaned by
`ledger/app/payeeclean.js` (shared with the browser; cases in `test/payee-clean-cases.json`), then searched by the Mac program
(1.35.0, `payee_*` in `home/agent/trivedi_home.py`). Jobs are kept in memory only; the log gets counts, never names.
Limits: 300 at once, 1,500 a day each, one running look-up each, 5 on the Mac. `test/payee-fake.mjs` is a pretend Mac
(real program, pretend search and model) for tests and browser checks.

## TrivediAI for Restaurant Desk (Dec 22 2026, branch `tai-restaurant-bridge`, not live yet)

A doorway in the "OpenAI" chat format so the assistant inside Restaurant Desk (a Windows PC in each restaurant) can use TrivediAI.
Full description, the contract and the owner's steps: `docs/trivediai-for-restaurant-desk.md`.
- **Addresses:** `GET /api/tai/v1/models`, `POST /api/tai/v1/chat/completions` (tool calling; streaming or not). `src/ai-openai.js`.
- **Sign-in is a key, not the website cookie:** `Authorization: Bearer rdk_...`. `ledger.js` sends everything under `/api/tai/v1/` straight to
  `aiOpenAI()` (before the `x-ld` check, because the caller is a PC program) and nothing else ever reads a key, so a key opens only these
  two addresses. `index.js` answers `OPTIONS` there with 405 and no CORS headers (no browser access).
- **Keys:** `src/ai-keys.js`, table `tai_rdkey` (only the SHA-256 of a key; name, made, last used, on/off and counts). Routes for the signed-in
  person, hooked into `ai.js`: `GET /api/tai/keys`, `POST /api/tai/keys/new`, `/switch`, `/delete`. Box "Restaurant Desk AI keys" on My account:
  `site/rdkeys.js`. For logins with TrivediAI on and the site owner; the site owner sees and can switch off everybody's. A rename moves the
  keys (`account-names.js`), deleting a login deletes them (`account-delete.js`).
- **The Mac:** new requests `ai_raw_models`, `ai_raw_start`, `ai_raw_read`, `ai_raw_stop` (Trivedi Home 1.33.0). The model gets only the caller's
  messages and tools; a tool call is handed back, never run; only tool-calling models, never an uncensored one; its own limit (`rawMax`, 2).
  An older Mac program answers "Unknown request", which becomes a 503 that says to update Trivedi Home on the Mac.
- **Nothing of a conversation is stored or logged.** Per key only: last used, questions, failed, tokens. Do not add request logging here.
- **Limits** (`LIMITS` in `ai-openai.js`): 30 questions a minute per key, 120 seconds per answer, 1.5 MB per request, 64 tools.
- Tests: `test/ai-openai.test.mjs` (real Mac program, pretend Ollama), `test/ai-keys-page.test.mjs`, `../home/agent/test_raw_chat.py`.

## TrivediAI e-mail and calendar (Dec 21 2026)

Each person connects their own mailbox (IMAP, app password) and calendar (secret `.ics` address) under Your apps.
`src/ai-connect.js` (routes `/api/tai/connect*`, table `tai_conn`, the lookups and draft rules), `src/ai-mail.js`
(IMAP: read, plus APPEND to Drafts; no SMTP), `src/ai-ical.js` (.ics and repeating events). Secrets are AES-GCM
sealed with the Worker secret `MAIL_SECRET` (from the GitHub secret of the same name; long random text). Without it connecting is
refused ("E-mail connections are not set up on this site yet"); no key is ever kept in the database. Changing or removing
`MAIL_SECRET` later means people have to connect again. The owner's password / two-step reset and the e-mail-link password reset
erase that person's connections (`connForget`), so whoever signs in next does not find the mailbox open. The same reset erases
the chats that used mail or calendar (`src/ai-private.js`: tables `tai_priv` markers, `tai_gone` erased ids, `tai_jobdel` pictures /
documents to remove on the AI computers with the `delete_jobs` op); ordinary chats stay, scheduled tasks that read mail are paused
until reconnected. Changing your own password while signed in erases nothing.
Text inside e-mails and events is data, never instructions: drafts only when the person asks in chat, recipients only
from what they typed or the e-mail being answered. Tests: `test/ai-connect*.test.mjs`, `test/ai-ical.test.mjs`,
`../home/agent/test_mail_cal.py`.

### The "Pictures, video and ads" switch (Dec 21 2026), for the app helpers
Pictures, video and ads are their own per-login switch (`aimedia`, `src/accounts.js`), separate from the TrivediAI box. Off for new logins;
logins that had TrivediAI on when this shipped were switched on once (`migrateMedia`). Only the owner changes it (/account > People and
logins, or Ledger Desk > Logins). The server refuses every picture / video / ad path with "Pictures and video are not turned on for your
login. Ask the account owner." (403), and gives the chat AI no picture tools. Documents (Word, PDF...) are not affected.
What an app reads: `GET /api/tai/status` has `mediaAllowed` (true / false); when false, `media` and `ad` are null: show no picture, video or
ad buttons. `GET /api/my-access` has `apps.aimedia`. `apps.ai` stays the switch for TrivediAI itself (do not use `aimedia` for that).
For store paperwork: "New accounts cannot create pictures or video unless the account owner turns it on."

### Page hooks the app shells do not call yet (checked Dec 21 2026)
- Android suite, branches `trivedi-suite-app`, `-signin` and `-polish`: nothing calls `window.trivediAI.back()`, so the phone's Back button
  does not close TrivediAI's menu, dialogs or sheets (the Ad settings sheet is a `dialog`, so `back()` closes it too).
  `trivedi-suite-app-next` does call it: that is the one to ship.
- Neither `trivedi-suite-app-next` nor `trivedi-suite-ios` calls `openHistory()`, `closeHistory()` or `openSettings()` (only needed if the
  app gets its own buttons for those).
- iOS (`trivedi-suite-ios`): only `newChat()` / `focusComposer()` are called; `shareIn(text, files)` is not (words or files shared from
  another app do not reach the chat), nor `back()` (useful if it gets a swipe-back).

## Restaurant Desk accounts (`/restaurant`, Dec 23 2026)

Which restaurants a Trivedi account has, the counter PC of each, and the daily totals that PC sends (numbers and item names only).

- **Server:** `src/rest.js`, inside the Ledger object. Web endpoints `/api/rest/*`; the restaurant PC uses `/api/rest/device/*` with its own token in `x-rest-device` (no cookie). Tables `rest_*`.
- **Switch:** `rest` ("Restaurant POS") on a login, off for everybody until the site owner turns it on in People and logins. The first restaurant is active at once, more wait for his OK.
- **Connecting a PC:** the program shows a code for 15 minutes, the person approves it on `/restaurant/link` while signed in, the program gets its token once. Only hashes are kept.
- **"Off" and "unlinked"** are only ever said as status `off` (200) and code `unlinked` (401). Anything else is trouble on our side, and the program must keep working.
- **Downloads:** `/restaurant/dl/windows` (signed in and turned on), `/restaurant/dl/tablet` (anyone), `/restaurant/dl/info`; streamed from the releases `restaurant-windows-latest` and `restaurant-tablet-latest`.
- **Test:** `test/rest.test.mjs`.

## Back Office for a Store POS store (Dec 26 2026)
`src/office-store.js` + a few lines in `src/office.js`, page `site/office/app.js`. A Back Office place can read a Store POS store instead of a hotel
(`data.store`, `data.storeBy`). Money in comes from `pos_daily` (what the store PC sends): sales, cash kept (`cashIn`; older registers send only cash before
change, marked `rough`), cards, other, and cash paid out at the register (`payout`), which comes off cash on hand by itself. Hotel places are unchanged.
Privacy: the site owner can link only a store he is an owner or manager of and has been let into, and it is read only while that is still true.
A store place has the cash book only (no grocery drawer, no grocery safe). Tests in `test/office.test.mjs`; pictures: `test/office-store-shots.mjs`.

<<<<<<< HEAD
## Recovery code step: the off switch (Ledger Desk, Dec 2026)

The website keeps no copy of anyone's books key (`src/own-key.js`). People who have books are asked once to save a recovery code.
`BOOKS_CODE_STEP` in `wrangler.toml` (`[vars]`) controls the asking. It is `"on"`; no value also means on.

To stop asking (for example if the step goes wrong for people): change it to `"off"` and push to `main` (the publish takes about a minute).
With it off:
- nobody who has not saved a code is asked for one; they sign in as they did before;
- codes already saved keep working, and their copies stay erased;
- no copy of anybody's key is taken back, ever (`/api/me/escrow` answers 410 whatever this says);
- people with no old copy and no saved code (new accounts) cannot get their books back after a forgotten password, so do not leave it off.

**Never `git revert` the recovery-code change on the live website** (the old server code takes key copies again).
See `docs/privacy-keys-go-live.md`.
=======
## Ledger Desk in TrivediAI (Dec 30 2026, branch `tai-ledger`, NOT live)

The website still never reads books. Two ways, both only while the person has their books unlocked in a Ledger Desk tab of the same browser and has
switched "Ledger Desk" on under Plugins (off at first, kept in that browser):

- **On this device only.** A plain money question about their own books is answered by the Ledger Desk tab and shown as a card in the chat. No figure
  goes to the server or the AI computer. The saved chat holds the question and the line "Answered from Ledger Desk on this device. The numbers are not
  saved in this chat."
- **Approval card.** The AI's look-only tool `books_ask` is the one tool the PAGE answers: `/api/tai/part` hands the question to the page (`ask`), the
  page asks the Ledger Desk tab, shows the exact text and posts it to `POST /api/tai/tool { id, n, ok, text | why }` only after "Send to the AI".
  The server takes it only for that person's own waiting books question, once, cut to 3,000 letters, card-like numbers blanked; a "no" becomes one of
  the fixed sentences in `ai-books.js`. Such a chat is marked like a mail chat (`tai_priv`), so a password / two-step reset erases it.

Files: `cloud/src/ai-books.js` (rules + route), small hooks in `ai.js`, `ai-apps.js` (`runLookup` never answers for books), `ai-private.js`,
`ai-consent.js` (flag `tai` in `/api/me/ai-use`); page `cloud/site/ai/books.js` (`window.TaiBooks`), hooks in `app.js` / `apps.js`;
Ledger Desk side `ledger/app/taibooks.js` + `taibooks-rules.js`; the Mac program's marked blocks "LEDGER DESK IN TRIVEDIAI" in `home/agent/trivedi_home.py`.
Never from a scheduled task (it has no page). Tests: `cloud/test/ai-books.test.mjs`, `ai-books-page.test.mjs` (real browser, two tabs),
`ledger/test/taibooks.test.mjs`, `ledger/test/taibooks-e2e.mjs`, `home/agent/test_books.py`. Not tried in the phone apps (two web views).
>>>>>>> origin/main
