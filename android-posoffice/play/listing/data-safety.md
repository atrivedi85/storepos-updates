# Play Console > App content > Data safety: Store POS Back Office

Based on the code (`android-posoffice/`, `cloud/src/pos.js`, `pos-push.js`, `pos-intent.js`, the Trivedi sign-in in `ledger.js`, `source/app/web-shim.js`, `main.js` `sendTotals`).
Items marked **UNSURE** are judgement calls. Read them before submitting.

**How store data moves (three different things):**
1. The full store data (items, sales, employees) syncs **end-to-end encrypted** with the store key. The server cannot read it. Play says end-to-end encrypted data does not have to be declared.
2. **Daily summaries are NOT end-to-end encrypted** (the server can read them): totals, payment types, sales per hour and category, the 10 best-selling item names. Sent by the store computer, not by the phone. Kept up to 400 days.
3. **Ask Store POS** sends the typed sentence, store name, category names and up to 300 matching items (name, price, stock, category) through our server to the owner's own AI computer. The server and AI can read them. No sales, customers or employees. The server logs only who asked and how long the sentence was.

## Data collection and security

| Question | Answer |
| --- | --- |
| Collects or shares required user data types? | **Yes** |
| All user data encrypted in transit? | **Yes** (HTTPS only; `usesCleartextTraffic="false"`) |
| Users can request deletion? | **Yes**: https://trivedipos.com/delete-account (see "Fix first") |
| Account creation | **Username and password** (plus e-mail code for two-step sign-in). Accounts can be created from the sign-in page ("Create an account"), so give the deletion URL. |

## Data types

Purposes: "App functionality", plus "Account management" for account data. Nothing is used for ads or analytics.

| Type | Collected? | Required? | Notes |
| --- | --- | --- | --- |
| Name | Yes | Required | Account name; member list. |
| Email address | Yes | Required/optional by account type: answer **Required** (UNSURE) | Sign-up, sign-in codes, invitations. |
| User IDs | Yes | Required | Username and sign-in session. |
| Address, phone, race, etc. | No | | |
| Financial info > Other financial info | **UNSURE: lean Yes** | Optional | Daily store sales totals. It is business data sent by the store computer, but the app shows and depends on it. |
| Financial info > payment info, purchase history, credit score | No | | No card details reach this app's server readably. |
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

## Fix first (before submitting)

1. **Privacy policy.** `docs/privacy-policy.html` (the current Store POS one) says the company does not receive or collect store data. That is not true for Cloud Sync, daily summaries, accounts, Ask Store POS or notifications. It needs a Back Office section, and that URL goes in Play Console.
2. **Delete account page** talks about PdfStudio files. It should name Store POS Back Office and list: account, store memberships, daily summaries, phone tokens.
3. **Deletion in the code is incomplete:** unlinking a store (and deleting a login) leaves daily summaries and phone tokens / notification choices in the server database. Also a store owner's login cannot be deleted until the store is unlinked.
4. Play also expects a way to reach account deletion **from inside the app**. There is no link in the app today.
