# Google Play reviewer test login (instructions for the main session; nothing has been created)

**Never write the reviewer's password in this repo.** It goes only into Play Console > App content > App access.

## What exists today
There is **no demo store or demo/reviewer account feature** in the code. A store cannot be made on the server alone:
the server holds only the store's name, members and daily totals. Items and sales live on the store computer, and a
new phone must reach that computer (online) the first time it opens the store ("The store PC is off or not online
right now" otherwise). So the demo store needs **a Windows computer running Store POS with made-up data, left on and
online for the whole review** (can be days, and again at each later review).

Do not use the real store or real data. `source/test/phone/fake-shim.js` and `cloud/test/fakepc.mjs` are test stand-ins,
not a demo server.

## Steps
1. **Demo computer.** A spare Windows PC, or a separate Windows user on a PC that is not the store register (that user
   must stay signed in, sleep off). Install Store POS 1.28.4 or newer. Do not restore a real backup.
2. **Made-up data (one step).** Copy the two files in `source/demo/` (`Make demo store.cmd` and `make-demo-store.js`) into
   one folder on the demo computer and double-click **Make demo store.cmd**. It makes "Sample Corner Shop" (20 everyday
   items, 4 of them low on stock, 12 cash sales over the last 3 days and today, 1 refund, cashier "Casey Demo"), puts a
   **Store POS DEMO** icon on the desktop and opens it. The window shows the two random PINs (also kept in
   `DEMO-STORE.txt` in `%APPDATA%\Store POS Demo`). If that Windows user already has a store, it stops and changes nothing.
   - Always open the demo with the **Store POS DEMO** icon (the normal "Store POS" icon opens a different, empty store).
   - The demo does not start by itself after a restart: click the icon again.
   - The sales are dated from the day it is made. If the review is days later, ring up a cash sale or two so "Today" is not empty.
   - It starts as a 14-day free trial; after that the register stops selling until a license is added.
3. **Reviewer account** (the owner does this; it needs a mailbox he controls, for example a "+playreview" address):
   on https://trivedipos.com/signin choose **Create an account**, open the confirm link in the e-mail, then in Ledger Desk
   > Logins **approve** it with **Store POS** ticked. Also tick TrivediAI only if Ask Store POS does not answer without it
   (the route checks the Store POS switch only). The owner types the password; use a new one used nowhere else, and keep
   the recovery code private.
4. **No two-step code.** The reviewer cannot get e-mail codes. Do not turn on two-step for this login, and check that
   "require two-step for everyone" is off in Ledger Desk (if it is on, this login cannot work without a change the owner decides).
5. **Link the store:** in the demo (sign in with the Demo Owner PIN), Settings > Tablets > "Trivedi account" > sign in as the reviewer >
   **Link to my Trivedi account**. Leave "Send daily sales totals to my account" on.
6. **Check as the reviewer** on a phone that never used it: sign in, unlock with the password, open the store; try Today,
   Sales, Items, a price change, Ask Store POS (the AI computer must be on), Reports, More > Delete my account.
7. **Play Console > App access:** "All or some functionality is restricted" > add instructions: user name, password, and
   "1. Sign in. 2. Type the same password again to unlock the store. 3. Tap Open on Sample Corner Shop." Say that no
   e-mail code is needed.
8. Keep the demo computer on until the app is approved. The reviewer login is an owner of the demo store only; give it no
   other store and no other apps.
