# Play Console > App content > Data safety: Store POS Back Office

Based on the code (`android-posoffice/`, `cloud/src/pos.js`, `pos-push.js`, `pos-intent.js`, the Trivedi sign-in in `ledger.js`, `source/app/web-shim.js`, `main.js` `sendTotals`).
Items marked **UNSURE** are judgement calls. Read them before submitting.

**Privacy policy URL (Play Console):** https://trivedipos.com/posoffice-privacy

**How store data moves (three different things):**
1. The full store data (items, sales, employees) syncs encrypted with the store key. **But this does not meet Play's meaning of "end-to-end encrypted":** for password reset by email, the server keeps a copy of each account's unlocking key, locked with a server key (`u.escrow` in `cloud/src/accounts.js`). So the operator could technically open the data. **Declare it** (below), do not claim end-to-end encryption.
2. **Daily summaries are readable by the server**: totals, payment types, sales per hour and category, best-selling and low-stock item names, biggest refund, no-sale count. Sent by the store computer. Kept up to 400 days; removed when the store is unlinked.
3. **Ask Store POS** sends the typed sentence, store name, category names and up to 300 matching items (name, price, stock, category) through our server to the owner's own AI computer. The server and AI can read them. No sales, customers or employees. The server logs only who asked and how long the sentence was.

## Data collection and security

| Question | Answer |
| --- | --- |
| Collects or shares required user data types? | **Yes** |
| All user data encrypted in transit? | **Yes** (HTTPS only; `usesCleartextTraffic="false"`) |
| Users can request deletion? | **Yes**: https://trivedipos.com/delete-account (also in the app: More > Delete my account) |
| Account creation | **Username and password** (plus e-mail code for two-step sign-in). Accounts can be created from the sign-in page ("Create an account"), so give the deletion URL. |

## Data types

Purposes: "App functionality", plus "Account management" for account data. Nothing is used for ads or analytics.

| Type | Collected? | Required? | Notes |
| --- | --- | --- | --- |
| Name | Yes | Required | Account name; member list. |
| Email address | Yes | Required/optional by account type: answer **Required** (UNSURE) | Sign-up, sign-in codes, invitations. |
| User IDs | Yes | Required | Username and sign-in session. |
| Address, phone, race, etc. | No | | |
| Financial info > Other financial info | **Yes** (UNSURE: it is business data) | Optional | Daily store sales totals, and synced sales (see point 1). |
| Financial info > payment info, purchase history, credit score | No (UNSURE) | | Synced sales can hold a card's last 4 digits, encrypted with the store key. No full card numbers. |
| App activity > Other user-generated content | **Yes (UNSURE)** | Optional | Ask Store POS sentence and item names/prices. |
| App activity > Other actions | **UNSURE: lean Yes** | Required | Server keeps last sign-in time and a log of account actions (sign-ins, invites, who used Ask). |
| Device or other IDs | **Yes** | Optional | Firebase phone token for notifications (only in a build with notification settings). |
| Location | No | | No permission. **UNSURE:** the server records the IP address of each sign-in for security ("your devices" list); it is not used to work out location. |
| Photos, videos, audio, contacts, calendar, messages, health, web browsing | No | | The keyboard's mic belongs to the keyboard app. **UNSURE:** a file or logo picked in Settings goes into the encrypted store data only. |
| Crash logs, diagnostics | No | | No crash or analytics library. |

"In-app search history": No (searches happen on the phone).
"Processed ephemerally": leave **No** (UNSURE for the Ask Store POS text, which is not saved by the server code; the AI computer's own logging was not checked).

## Sharing

**Shared with third parties: No.** Cloudflare (hosting), Google Firebase (delivers notifications, including their title and text such as sales totals) and the e-mail sender work for us as service providers. The AI computer is the owner's own.
**UNSURE:** if anyone other than the owner of Store POS ever runs that AI computer, this becomes "shared".

## Before submitting

The privacy page, the delete-account page, the in-app delete link and the server clean-up are on branch `posoffice-fixes`. **Merge to main first**, then open both URLs in a browser and check they load.
Deletion is by e-mail request: the owner deletes the login in Ledger Desk > Logins (and, for a PdfStudio user, in PdfStudio's own user list, which removes PdfStudio files).
