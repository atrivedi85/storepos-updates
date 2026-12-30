# Ledger Desk (`ledger/`)

Free bookkeeping for our customers and friends, at **https://trivedipos.com/books** (invite only).

- `app/` — the Ledger Desk screens. `index.html` + `app.js` (books, transactions, reports), `bridge.js` (talks to the server),
  `vault.js` (locks the books in the browser with a key made from the password), `login.js`/`login.html` (sign in, invites,
  recovery codes), `server-ui.js` (Logins, two-step sign-in), `ai.js`/`aichat.js` (AI Assistant), `qbimport.js`, `statements.js`,
  `pdfstmt.js`, `csvstmt.js` (CSV statements), `scanstmt.js` (scanned PDF statements), `checks.js`, `tax.js`, `xlsx.js`, `merchants.js`, `vendor/` (pdf.js).
- The server for the website is `cloud/src/ledger.js` (see `cloud/README.md`).
- `server-pc/` — the old "Ledger Desk Server 2.0.0" that ran on the golf sim PC (kept for reference and for moving old books).

Books are locked in each person's browser; the server only stores locked files.

**Keys (owner's rule, Dec 22 2026):** the website takes no copy of anybody's books key. Before someone with books goes on,
`app/keys.js` has them save a recovery code and type part of it back; `cloud/src/own-key.js` then erases the old copy made
before this rule, if they had one. Never add a way for the server or the owner to get a key. A forgotten password plus a lost
recovery code means the books are gone, and that is intended. The sentence saying who can open someone's books comes only
from `LDKeys.sentence()`, using what the server reports (`booksPrivacy`).
The AI runs on the owner's own AI PC ("Ledger Desk AI", still to be built), which connects out to the website.

## Emailing invite links

Open **Logins → Invite someone** and enter their email address. If email is not set up, choose **Set up invite email**. Ledger Desk sends a test message and keeps your invite details. Once the sender is connected, choose **Send invite**. If sending fails, **Retry email** uses the same invite link. You can also copy the link.

## Deleting a company

Open a saved company you own and choose **Company & Backup → Delete company**. Save a backup first if you may need the books again. Confirming deletes the saved books and removes the company for everyone it was shared with. Ledger Desk opens another company you can access, or starts with an empty workspace if none remain.

## Workspace and accounting reports

- Use **Quick search** or **Ctrl+K** to jump to a page, a report, or an account. It can also send the words you typed to the transaction filter. The phone layout puts Dashboard, Transactions, and Reports at the bottom. **More** opens the rest of the pages.
- The dashboard period controls income, expenses, net income, top spending, and recent activity. The bank, asset, card, loan, and deposit balances are as of today. **Chart of Accounts** remains the opening page.
- **Trial Balance** shows each account's debit or credit balance as of a date. Select an account to open **General Ledger**, which shows postings, opening and closing balances, and the running balance for the period. Both reports respect the store filter and export to CSV or Excel.
- Browser test: `node --import ./cloud/test/hooks.mjs ledger/test/workspace-e2e.mjs` from the repository root with Chrome, `playwright-core`, and `ws` available.

## Journals

- Open **Journals → New journal entry**. Pick a posting date, enter a description, and add a debit or credit to each line. You can select a store for the entire entry. Posting requires at least two active accounts and equal totals.
- Journal entries affect the dashboard, Chart of Accounts, and financial reports. Open the description in General Ledger or Account Detail to see all lines. Bank activity stays in Transactions. Use General Ledger to see both bank activity and journals for an account.
- To correct a posted journal, open it and post a reversal dated on or after the original. The original and reversal remain in the books. If needed, post a new entry with the correct amounts.

## Sales and purchases

- Add customers and suppliers in **Customers & suppliers**. **Items** keeps reusable item names, optional SKUs, selling prices, and purchase costs. These items are for bookkeeping documents.
- Make a quote, issue it, and turn it into an invoice. Make supplier bills from **Bills**. Documents support percentages off the total, due dates on invoices and bills, printing, and draft, issued, and void states. The dashboard shows paid and outstanding amounts for documents dated in the selected period.
- Issuing an invoice or a bill does not affect the books. On an issued invoice, **Record payment** uses the existing Record income form. Pick the bank-deposit option when the deposit has already been imported. **Link recorded payment** attaches an existing income or expense entry without adding a second transaction. Record a supplier payment in Transactions before linking it to a bill. Partial payments are supported. Unlinking preserves the transaction.
- **Store POS** lists the stores that your existing Trivedi account can access and opens each store's back office. The registers still handle checkout and stock. Ledger Desk currently has no automatic transfer of store sales or inventory into the books.
- Documents use USD and have no invoice sales-tax calculation. Returns, stock reports, price lists, loyalty, custom print templates, and regional options remain to be built.

## Stores (one company, several stores — like QuickBooks Locations)

- Company & Backup › Stores adds them (`S.stores = [{id, name}]`). Companies without stores see nothing new.
- A bank/card account's home store is `a.store` (Chart of Accounts › Rename). A transaction counts for `t.store` if set
  (Transactions › Store column, bulk "Set store", the edit window, Record income, or a Bank Rule's `r.store`), otherwise for its
  account's home store (`storeOf(t)` in `app.js`). Nothing is copied onto old transactions, so changing an account's store re-files its history.
- Reports › store picker: All stores, Each store in its own column (P&L and Balance Sheet), one store, or No store.
  Balance Sheet by store: bank/card/loan accounts go to their home store; owner's equity and draws are company-wide (TOTAL);
  each store's "Store equity & transfers between stores" is what's left, so every column balances.
- Monthly Trend and Spending/Account Detail follow the store picked.
- AI Bookkeeper (`aichat.js`): for transactions with no store (shared cards), the question card has a Store choice, pre-set to the
  store most used before for that payee (`storeGuess`); sure-of sorts fill that store too. A Bank Rule made there keeps the store.

## My menu (Dec 22, 2026, `app/mymenu.js`)
- **Edit menu** at the bottom of the left menu (and of the phone's More screen): drag by the handle or use Up / Down, move whole groups, hide pages with the eye; Done, Cancel, "Put back the usual order". Company & Backup can't be hidden. Hidden pages are still found by Quick search.
- Each person has their own menu, the same in every company and on every device: `GET/POST /api/me/menu` (`cloud/src/my-menu.js`, kept in `usettings`, menu ids only). A copy in this browser (`ld-menu:<login>`) keeps the menu from jumping; the server copy wins. With no server the browser copy is all there is.
- **Adding a new menu item:** add its button to `#nav` as before, from a script loaded before `mymenu.js` in `bridge.js`. People with their own order see it in its usual group. The item id is its `data-view` and a group's id comes from its heading, so renaming either puts it back in its usual place for them.
- Tests: `cloud/test/my-menu.test.mjs`; browser: `bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/my-menu-e2e.mjs [screenshot-folder]`.

## Direct AI chat (Dec 22, 2026)
- **The card** "Ask the AI bookkeeper" (`ST.card` in `ai.js`) is at the top of Chart of Accounts (the opening page) and the Dashboard, phone and computer. Before a yes for the company (or when AI is off) it shows only one line and **Turn it on**.
- **One chat** (`ST.tabViews.chat` in `aichat.js`) replaces the old "Chat" and "Bookkeeper" tabs; the tab keys `ask` and `chat` both open it. Sort, Month-end, Summary, Problems, Receipts, Notes for the AI and Teach my AI PC are under **More tools**.
- **Where typed words go** (`ST.routeAnswer`): when a Bookkeeper question that takes words is open, they answer it (a check or receipt: they are put in the name box and "Yes, save it" is still pressed). A clear command or a question is asked as before.
- Test: `bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/direct-chat-e2e.mjs [screenshot-folder]`.

## AI Assistant › Chat (`aitasks.js`) and "+ New category…"

- The sidebar's AI Assistant opens on **Chat** (first tab). Questions go to the AI as before. Commands are read in the browser
  (`LedgerTasks.parse`, no AI needed): delete / ignore / restore / move to a category / set store / rename, filtered by text
  ("that say …", quoted text, "all VECTREN"), a month or year, and "on <account>". It lists the matches with totals and warnings
  (statement balances, matched transfers, income on deposits) and changes nothing until the button is clicked. Delete/Ignore
  go through `deleteTxns`/`ignoreTxns` (Undo). Category/store changes offer a Bank Rule.
- Every category list (from `catOptions`) starts with **+ New category…**: a small box (`#ncBox`, works over other dialogs) makes the
  account and selects it, then fires the select's normal change. Bulk categorize and Bank Rules refuse an empty choice.
- Transactions › "Uncategorized only" shows **similar transactions grouped** (`similarKey`: payee without store/check numbers,
  dates and long reference codes; money in and out apart; bare CHECK/DEPOSIT/ATM… never grouped). One category or store
  choice applies to the whole group (skipping income on deposits), with an offer to make a Bank Rule. "Group similar" can be turned off.

## Grouped uncategorized transactions

- Transactions › "Uncategorized only" shows **similar transactions as one row** ("Group similar", on by default). `similarKey(t)`:
  the payee in capitals without dates, `#store numbers`, plain numbers and long reference codes, first 6 words, plus money in/out.
  Bare generic payees (CHECK, DEPOSIT, ATM, TRANSFER, …) are never grouped. One category (or store) choice applies to the whole
  group (deposits never become income), with a Bank Rule offer; a group can be opened to sort single items, and its checkbox
  selects all of it for the bulk bar. "Also do N more" after a single change uses the same `similarKey`.

## Ledger Desk AI model (Nov 1, 2026)

- Tested on 110 already-categorized transactions with no Bank Rule (4 companies): qwen2.5:7b 55% right (high-confidence 56%),
  **qwen3.5:9b 72% (high-confidence 78%)**, qwen3:8b 58%. qwen3.5:9b is ~3× slower (81% on the 8 GB GPU) but now the text model.
  Qwen 3.x is called with `think: false`. Vision stays qwen2.5vl:7b. The AI PC connector restarts itself when its file or config changes
  (`run-ai.vbs` loops), so later updates need no one at the PC.

## PDF statements (Nov 11, 2026)
Import › **Upload PDF statement** (next to the .QBO button) reads a bank or card PDF in the browser with `pdfstmt.js` (no AI needed),
shows the same review card as a .QBO file, and checks the transactions against the statement's beginning and ending balance.
After the import, if the PDF has checks and the AI PC is on, `window.LedgerAfterPdfImport` (aichat.js) reads the check pictures and asks who each check was paid to.

## Government payees, "what is this payee" (Dec 23 2026)
`app/payeeclean.js` `gov(payee)` knows tax offices and other government payees as banks write them and answers `{ agency, what, kind }`. They are never searched: the card says who it is and asks which tax it was.
`what` names a kind of tax only when the bank's text does. What was filed before is remembered by the agency (not by the first two words), so changing numbers behind the name do not matter.
- Every state and DC: the general pattern (state name or code + DOR / Dept of Revenue / Revenue / Taxation / Tax Commission ...). Codes that are ordinary words (IN, OR, ME, OK, HI, OH, LA, PA ...) count only at the start of the line.
- An exact bank wording was found only for: CT ("STATE OF CT DRS"), NY ("NYS DTF ...", "NYS DOL UI"), WA ("WA DEPT REVENUE"), WI unemployment ("Wisconsin UI Tax"), TX unemployment ("Texas Comptroller of Public Accounts"), IN (the owner's own statement), and TN / CA as given in the owner's request.
  All other states have only the general pattern; most of their pages publish a company ID number, not the name a statement shows. A wording seen on a real statement can be added to `OWN_WORDS`.
- `app/payeeabout.js`: `window.LedgerPayeeAbout(names)` (built-in lists, then `S.payeeInfo`, then the internet under the look-up consent, 5 names at most) and "what is <name>" in the chat.

## Auto-categorize: what "Same as before for this payee" remembers, and the name taken from the memo (Dec 2026)
`autoCategorize` in `app/app.js` goes in this order: the owner's Bank Rules, then payees categorized before (`memorized()`), then the built-in merchant list.
`memorized()` gives each payee (first two words, `C.normPayee`) the category of its newest categorized line, with two exceptions that are **never remembered**:
- **A bank's general wording** (`C.isBankWording` in `core.js`): a payee in which every word is a banking word (`BANK_WORDS`), or that has no words: "On-Us Check", "Miscellaneous Charge",
  "POS Purchase", "CHECK 1234", "Online Transfer to CHK". These lines are also never grouped as "similar" (`similarKey`), so the Uncategorized groups and the "Also do N more from …" offer leave them alone.
- **A payee whose lines went to three or more different categories.**

Without these rules one click on Auto-categorize, one tap on "Also do N more", or the next import sent hundreds of unrelated lines to one category.

**The name taken from the memo** (`C.realPayee`, `nameFromMemo` in `app.js`): some banks put only their own wording in the name of every line and who was really paid in the memo,
right after the same wording (name "On-Us Check", memo "On-Us Check A SAMPLE PAYROLL"). Such a line takes the rest of the memo as its name, so it can be grouped, remembered, searched and
used in a rule like any other payee. Rules of the rule:
- Only when the name is bank wording, the memo starts with that very wording, and what follows has at least one word that is not a banking word. "CK # 1176" or "TRANSFER TO LOANS 123" stay as the bank wrote them.
- The bank's own name is kept in `origPayee` and the memo is not touched. Duplicate checks go by `origPayee` (`tkey`), so the same statement is still recognised.
- Applied to every statement that is read (`readFiles`, `csvRebuild`, and again in `doImport`), and **once to the lines already in the books** when a company is opened (`migr4` in `migrate()`):
  only lines from bank files (`source` qbo / pdf / csv) whose name was never changed by hand or by a rule. A toast says how many lines got a name. No category is changed by it.
- To see the bank's wording again: it is the start of the memo under the name. To put a name back by hand: edit the line.

Tests: `node ledger/test/realpayee.test.mjs`; browser: `bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/categorize-e2e.mjs`.

## CSV statements (Dec 2026)
Import › **Choose .CSV file…** (or drop a `.csv`) reads a bank or card CSV / "Excel" download in the browser with `app/csvstmt.js` (plain logic, no AI). It makes the same review card as a .QBO or PDF file, with `source: 'csv'`.

- **Reading:** `parseTable` (quotes, `""`, line breaks inside quotes, CRLF, BOM, Excel `="0012"`, delimiter found by itself: comma, semicolon, tab, `|`), `findHeader` (summary lines above the header are kept as the preamble; no header is allowed), `guess` (columns by header words, then checked against the values; `sure: false` makes the card open "Change columns" with "Please check these columns."), `build` (rows, direction, balance check, `fitid`), `split` (a file with several account numbers becomes one card per account).
- **The account is never guessed.** A CSV does not say which company or account it is. It is pre-picked only when the file itself names the account (account column or "Account ending 1234" above the header) and exactly one open bank or card account ends with those 4 digits. Otherwise "Choose the account..." is shown and Import says "Choose the account first". A new account asks "Bank account / Credit card"; no `ofxId` is stored (the first .QBO import into it stores the bank's id).
- **Direction (single signed Amount column):** 1) a running balance the rows follow decides it (for a card the balance is what is owed; a card file whose balance is mostly negative is read like a bank balance); 2) else a Type column (debit, sale, fee, check = out; credit, deposit, refund = in); 3) else for a card, mostly-plus means plus is a charge; 4) else minus is money out. The card says in words what was decided; **"These are backwards"** swaps it. Debit / Credit columns need no guessing.
- **Duplicates:** `fitid` is `csv:date:amount:PAYEE:n` (not the row number), so an overlapping download gives the same ids and is skipped. A CSV is also matched against QBO / PDF rows already in the account by amount and date within 3 days, one for one, and a QBO / PDF is matched against CSV rows the same way. Deleted CSV rows are remembered like deleted QBO rows.
- Rows with no date or amount (totals, "Beginning balance") are listed and left out; Pending rows are left out and counted; the running balance is checked row by row.
- **Amounts with no minus sign anywhere:** when a Type / indicator column (Debit, Credit, Deposit, Withdrawal...) gives a direction, the sign is set row by row from it (`how: 'typeRow'`). Rows whose type word is not known keep the file's sign and a red warning names them. A "Transaction" column of DEBIT / CREDIT words is the type, not the payee.
- **A loan's payment list is not imported as a statement.** A file with both a Principal and an Interest column (`loanInfo`) gets its own card, "Loan payment list (not a statement)", which enters it by the house method (see **Loan payment lists** below).
- **A ledger or journal export is refused** (`looksLikeLedgerExport`): several accounts by NAME with Debit and Credit columns, or a Split column. In those a debit to a bank account means money in. The message points to Company & Backup › Restore from QuickBooks. Account NUMBERS with debit and credit columns are a normal bank download; an "Account Name" column without Debit / Credit columns (a money app's export) is split into one card per name.
- **Another company's file:** when the file names an account (last 4 digits) that this company does not have and another of the owner's companies does (`csvOtherCompany`, from the companies' `ofxIds`), a red notice says so. It does not block: 4 digits can repeat.
- **Opening balance for a new account** is offered only when the rows, the way they will be imported, follow the file's own running balance (`check.follows`): not after a swap, and not when there are too few rows to tell.
- Limits: files with the date or the amount split over several columns, amounts with a decimal comma (`1.234,56`), several accounts but no account column, and card files whose balance column is neither "owed" nor negative-owed can come out wrong or refused. When the direction is only a guess the card says so; compare the first and last rows with the bank's page.
- Tests: `node ledger/test/csvstmt.test.mjs` (ten layouts, unsigned amounts, ledger exports, loan lists and the edge cases); browser: `bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/csv-e2e.mjs`.

## Look up payees (Dec 2026)
Transactions, the AI card, the chat and More tools have **Look up payees (N)**: `app/payeelookup.js` (screens), `app/payeeclean.js`
(what of a bank line may be searched), `cloud/src/payee-lookup.js` (website), and the owner's Mac does the searching. It needs the AI yes
and a second yes for the company, whose words are: "Payee names from these books, and the town the bank prints next to them, will be typed into an internet search. Amounts, dates and account numbers are never sent."
- Only the cleaned names are searched. The company's name goes to the website on its own, to be taken out of the names a second time.
- Nothing in the transactions changes before **Accept all ticked**, which works like "Category for all of them" and has one Undo.
- What was found is kept in the books (`S.payeeInfo`), so a payee is not searched twice.
- On a phone or iPad the look-up waits out a paused page or a lost connection; after a reload the page says that it stopped.
- Test: `bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/payee-lookup-e2e.mjs [screenshot-folder]`.

## Loan payment lists (Dec 2026)
A CSV with Principal and Interest columns (the bank's list of a loan's payments) is read on the Import page and can be **entered with one click**. No AI and no guessing: every amount comes from the file or from the books, and nothing in the books changes until the owner clicks **Enter**.

- **The house method** (`LedgerCsv.loanPlan` in `csvstmt.js`, pure and unit-tested; `loanCard`, `loanEnter`, `loanUndo` in `app.js`): 1) each payment already in a bank account is **pointed at the loan** (its category becomes the loan account; payee, memo, date and amount are untouched); 2) one line per payment is added **on the loan account for its interest** (category Interest Paid, `source: 'loan'`, `fitid` = `loan:date:paid:interest:n`), so the loan goes down only by the part that paid it down; 3) a late charge is one more line (category Bank & Card Fees, else the interest category, `fitid` + `:late`); 4) a NEW loan account starts with what was owed before the first payment entered (one `source: 'opening'` line); 5) a check compares the loan balance in the books after the last payment with the file's balance, before and after entering.
- **Finding the bank line:** same amount, at most 3 days from the payment, not ignored, not part of a transfer pair, in an open bank account, and under the loan, uncategorized, or an ordinary category (it is moved). A line under ANOTHER account (another loan, a card, another bank account) is never taken. Pairing is one for one. **Lines that already point at this loan are claimed first** (even a day or two off), so a payment entered before is never entered again through another line that happens to have the same amount. Then the rest: same day first, then the nearest day; on a tie uncategorized before other.
- **Each payment is one of:** will be entered, already entered, **not in your bank account yet** (nothing at all is entered for it, never an interest line without its payment), before the books start / before this loan account starts (left out so it is not counted twice), or left out (escrow, a reversed payment or a negative part). The check stops before the first payment that is missing or left out.
- **The starting line** (new account, or an existing one with nothing in it yet): what was owed before the first payment entered, against Opening Balance Equity, `source: 'opening'`. It is dated at the books' earliest opening line only when that is within 35 days before that payment (the loan was already there when the books began and no payment can lie in between), else the day before the payment. If an earlier payment is missing or left out, always the day before, so that payment falls before the loan's start and can never be counted twice.
- **The loan account is never guessed.** It is pre-picked only when exactly one loan account's balance agrees with the file's (the card says so). An account with nothing in it never counts as proof. "New loan account..." is only made when the owner chooses it and clicks Enter. "Interest goes to" defaults to Interest Paid.
- **Entering twice changes nothing:** interest lines are found by their `fitid` (or, if typed by hand before, by the same day and amount), bank lines already on the loan count as entered. A deleted interest line is NOT remembered: dropping the file again adds it back.
- **Undo** (the toast after Enter, and a button on the card for as long as it stays open) puts the bank lines back, removes the added lines, and removes the account if it was made there. No auto-categorize and no transfer matching run here. A `.csv` dropped in the AI Assistant chat opens the Import page and is read there. Deleting `source: 'loan'` lines gets the same warning as statement lines.
- **Not built:** escrow amounts, reversed payments, and payments made from an account that is not in the books (those are "not in your bank account yet").
- Tests: `node ledger/test/loanplan.test.mjs`; browser: `bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/loan-e2e.mjs [screenshot-folder]`.

## Scanned PDF statements (Nov 28, 2026)
Many banks send statements that are scans: every page is a picture, so `pdfstmt.js` finds no text. Import › **Upload PDF statement** now notices this
(`pdfToStmt` in `app.js` asks `LedgerScanned.looksScanned`: almost no text and fewer than 3 transactions) and reads it with the AI PC instead.

- `app/scanstmt.js` is the whole feature. The first half is plain logic (tested without a browser); the second half draws pages with pdf.js and loops over them.
  1. Each page is drawn in the browser, about 1600 px on the long side, JPEG, and sent **one page at a time** to the new AI job **`/api/ai/statement-page`**
     (relay in `cloud/src/ledger.js`, job `aiStatementPage` in `ai-pc/ledger-desk-ai.js`, vision model qwen2.5vl:7b). The prompt only asks the AI to COPY:
     page type, bank, last 4, period, beginning/ending balance, the summary box totals and counts (deposits, withdrawals, checks, fees), every transaction row
     (date, description, amount, type deposit/withdrawal/check/fee, check number, "unsure") and a daily balance table. A page that fails is tried once more.
  2. `build()` merges the pages. A page starts a new statement when its period ends 20+ days from the current one (or it is another account's summary page),
     so a month's pages stay together, one misread digit does not split, and **several months in one PDF become separate statements** (each with its own card on the Import page).
     Dates get their year from the statement period (a period over New Year works).
  3. `validate()` is the bookkeeper: beginning + deposits - withdrawals = ending (cards: owed - payments + charges); deposit and withdrawal totals (and counts) against the summary box;
     the summary adding up on its own; every daily balance against the rows between the dates; date inside the period; duplicate check numbers. Result: **pass**, **warn**
     (balances but something small), **fail** (does not balance) or **unverified** (no balances/totals could be read). It also says WHERE: a daily-balance gap points to the rows
     on those dates; a gap that equals a row = "read twice"; half a row = "wrong direction"; a one-digit or swapped-digit change that closes the gap = "Maybe $40.25" with a one-click **Use** button;
     two daily-balance gaps that cancel out = "that daily balance is misread", not the rows.
  4. The review card (`scanNotice`, `scanRows` in `app.js`) shows the pass/fail notice with every check, highlights rows likely misread, and lets the owner fix a date, payee or
     amount, remove a row or add a missing one (the checks re-run at once). **A statement that fails or can't be checked cannot be imported until the owner ticks "I looked through the rows and want to import it anyway".**
     Nothing is imported automatically; the Import button is the only way in.
  5. Check pictures: when the summary says there are checks but the list of checks is missing (or short) and a page is `check_images`, `readScannedChecks` in `checks.js` cuts the
     pictures out of the page picture (`findPictureBoxes`: blocks of ink separated by white space), reads each with the existing `/api/ai/check` job, and adds a row per check number not already there
     (memo "Paid to ..." from the picture; the date is the date written on the check, so such rows are marked).
- Progress and **Cancel** show on the Import page (stops after the current page). If the AI PC is **offline** (or goes offline), the PDF waits in a card on the Import page ("Try again now", "Remove");
  the page checks every 15 s and starts reading by itself when the AI PC is back. The wait is only in this browser tab (a refresh forgets it; choose the PDF again).
- Duplicates: a scan can be read slightly differently each time, so for scanned statements the Import page matches rows already in the account by amount and date (within 3 days), one for one, whatever their source.
- Privacy: page pictures go browser → website relay → the owner's AI PC and the answer comes back the same way. The relay keeps nothing; the books get only the transactions the owner imports.
- Tests: `node ledger/test/scanstmt.test.mjs` (made-up page results: merge, split, validate, misread hints, check fill-in, cancel/offline/retry);
  `node ledger/test/pdfrepair.test.mjs` (damaged PDFs); end to end with a fake AI PC and a generated picture-only PDF:
  `bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/scanned-e2e.mjs`.
- Limits: a 7B picture model misreads digits now and then (the checks above are what catch it); very faint or skewed scans, handwriting and statements that print the summary in an unusual box can come back as "unverified".
  Pages that mix scanned and text are not handled (the whole PDF must be pictures). The AI Bookkeeper chat flow still reads text PDFs only; scanned statements go through Import.

## Receipt photos: backup, restore and delete (Dec 2026, `app/photos.js`)
- A company with photos saves one `.ldbackup` file: the line `LEDGERDESK-BACKUP-2`, the books (one line), one line per photo (the locked bytes as the server
  holds them) and an end line. It is written and read one photo at a time, with progress and Cancel. A company without photos saves the same `.json` as before, and old `.json` backups restore as before.
  The books part is readable, like every backup, and holds the photo keys: keep the file private.
- Restoring puts photos back under their old ids (`POST /api/attach` with `id`; one that exists is not overwritten). A cut off file changes nothing.
- Deleting a transaction notes its photos in `S.photoTrash`; they are removed (`POST /api/attach/delete`) about 15 s later, after Undo is gone and the books are saved
  (or the next time the company is open). Erase all data does the same. Bills cannot be deleted, only voided, and keep their photo. Deleting a company or account removes all its photos.
- Restoring a backup does not delete photos of entries that the restore removes.

## Hooks for a host app (`app/hooks.js`)
- Address: `https://trivedipos.com/books/#scan` or `https://trivedipos.com/books/?do=scan` opens the scan screen (also after signing in). The camera opens when the person taps **Take a photo**: a browser does not let a page open it by itself.
- `window.ledgerDesk.scan()`, `.newExpense()`, `.openCompanyList()`: close whatever is open, then do it; `true` if done, `false` if not possible (view-only company, no company list).
- `window.ledgerDesk.back()`: closes the top sheet, dialog, More screen or swipe choices and returns `true`; `false` when there is nothing to close.
- `window.ledgerDesk.ready` is `true` once the books are open, and the page fires `ledgerdesk:ready`. Before that (sign in, unlock screen) these do not exist: check `window.ledgerDesk && window.ledgerDesk.ready`.

## Phone list
Swipe a row left for three likely categories (with Undo); tap still opens the full picker. "Your companies" shows when each was last saved and last opened on this device, without opening its books.

Browser test for these: `bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/followups-e2e.mjs [screenshot-folder]`.

## Credit card payments (recognized by themselves, Dec 22, 2026; which card company, Dec 23)
Paying a card from the bank moves the person's own money: never income, never an expense. Rules only (no AI, nothing sent).
- Rules: `app/cardpay.js` (no DOM). Screen: `app/cardpayui.js`. The AI chat and Do my books use the same rules, question, reason and buttons (`title`, `why`, `choices`).
- Runs inside `matchTransfers()` (after every import), when the books open and when Transactions is drawn. Not for view-only people.
- **A card's company** (Chase, Citi ...): from its name, else from the bank name in a PDF statement's `ofxId`, else learned from its own matched bank lines
  (3 or more that name a company, 80% or more the same one). A bank line naming another company is never matched with that card. If the company is not
  known and the possible bank lines name different ones, nothing is guessed. OFX/QBO files leave no bank name on the account.
- A match **the program made** with another company's line, when a line of the right company is also there, is swapped (balances and line count unchanged,
  the wrong line becomes a question; in the message and Undo). Pairs the person made or changed and unmatched lines are left alone. Without a right line nothing is touched.
- Order: the bank line in any bank account (exact amount, 7 days; 12 only for clearly worded lines with one candidate) → the bank remembered for the card,
  only while that bank's statement does not cover the date → ask. Bank lines like "AMEX EPAYMENT" go to the only card of that company, else ask.
- **The question for bank lines** is one for each bank and card company ("25 payments to Citi from Business Checking"), offers only that company's cards
  (and cards whose company nobody knows), and says why. When those statements cover the dates without the payment, the first button is
  "Another Citi card for this business (not in these books yet)" and the known card is last ("anyway", with a warning); otherwise the known card is first.
  Also "A personal card (owner's draw)" and "Another company's card" (asset account "Paid for another company").
- "Another card" makes a credit card account "Citi card (statement not added yet)" (`account.standIn`). Its statement can later be imported into it or into a new
  account; either is matched. Later payments to that company from that bank that are not on the other statements go there by themselves (`S.cardPayOther`;
  stopped in that card's Rename window).
- **Every question card lists its transactions** (date, the bank's words and memo, amount; account if more than one; first 5, "Show all N"): one function,
  `window.ledgerTxnList` in `cardpayui.js`, used on Transactions, Do my books (the sure list folds them away) and the chat. Card payment questions have a tick
  per line: the answer is for the ticked ones, the rest stay a question and are never filed by themselves (`S.cardPayAsk`).
- Books: `S.cardPayFrom` (card → bank or owner's money account; changeable in Chart of Accounts › Rename on the card), `S.cardPayOther`, `S.cardPayAsk`,
  `S.cardPayNo` (unmatched or undone: never again by itself), `S.cardPaySkip` ("Not sure yet"), `S.cardPayLast` (message and Undo, also removes an account
  an answer made), `t.cardAuto` (if the person changes the category after, the line is left alone; `by: 'you'` = never swapped).
- Tests: `node --test ledger/test/cardpay.test.mjs` (GitHub runs it through `cloud/test/ledger-cardpay.test.mjs`), browser: `ledger/test/cardpay-e2e.mjs`.

## Do my books, and sorting by itself (Dec 22, 2026)
- `app/dobooks-rules.js` (no screen: learning from the past, card kinds, what is sure, undo records), `app/dobooks.js` (the question cards, "What was done"), `app/autobooks.js` (the run that starts by itself).
  The plan and the owner's decisions are in the work notes `AUTOPILOT.md`; the rules that matter are here.
- Asked once per company and person ("sort new transactions by myself?"); kept in the books as `S.auto.by`; switch in Company & Backup. Not asked or "No": nothing runs by itself. View-only: never.
- With yes: starts after an import or a hand-added line, and when the books open with lines not looked at (`S.auto.seen`). One device at a time (`S.auto.lock`). Waits while a window is open or lines are ticked.
- **What is filed without a question** (owner's rule, Dec 23 2026; only for a person who said yes and may edit; "No, show me first" keeps the old, stricter "I'm sure" list). Card payments that are certain and matched transfers, a Bank Rule, the built-in list of businesses, the person's own past, or the internet look-up (`dobooks-rules.js` `own`, `ownOk`):
  - The look-up counts when it found the business, high or medium, has its own description, and that description is about this name. It wins over the AI's opinion. A standard expense category the books don't have is then made. The AI alone never files.
  - Asked: not found, low, refused or look-up off; the past and the internet clearly disagreeing (the person's own newest answer wins); a split history that is not split by amount; people and payment apps, nameless checks, deposits, transfers, loans, owner's money, uncertain card payments, taxes whose kind the bank's text does not say. A bank "item fee" line is a bank fee, never the payee's category.
  - A purchase over $2,500 is filed too, and flagged (`t.auto.big`, "Big purchase: check if it is something that lasts for years"). Never into an asset account by itself.
  - Two usual sizes (say $1,000 lines under one category, $5,000 lines under another: two or more each, at least 1.5 times apart): a line follows the size within 1.5 times of it; in between, it is asked (`bySize`).
- **One answer, the rest follow** (`autobooks.js` `learn`, `follow`): an answer in Do my books, the chat or on Transactions also files the other waiting lines of that payee and direction (store numbers ignored), big ones too, with "and 37 more ... payments → Payroll" and one Undo. Later imports follow. Never into a bank, card or asset account, never card payments, deposits or nameless checks. Lines the program filed and nobody confirmed teach nothing.
- **Bounced payments** (`bounces`): money back into the same account, same amount, within 5 days, marked reversal or return, with the payee's words, goes into the same expense category so the two cancel.
- When the rule changes, `RULE` in `autobooks.js` is raised: waiting lines are looked at once more when the books open (`S.auto.rule`), without searching again what was found before.
- While it runs, a quiet line says what it is doing; a payee still being looked up is not counted as a question. At the end: "I sorted N by myself. M need you." with "See what was done", which opens "Done by the AI".
- Each line filed by the program has `t.auto = { cat, why, src, at, run, conf, big?, made?, ok? }` (shown as "AI · reason" on Transactions, "Auto · " when filed at import). `cat` = where it was put; `src` = `web` | `past` | `list` | `rule` | `answer` | `bounce`; `at` = time in ms; `run` = the run (`'import'`, or `'a…'` for lines that followed an answer); `conf` = `high` | `medium`; `big` = over $2,500; `made` = the program made that category; `ok` = "Looks right" was pressed. A line filed by the program teaches nothing until it is moved or marked ok (`weight`). "The AI did by itself" on "What was done": change, put back, or undo the whole last run (only what changed is kept, in `S.auto.last`; earlier runs cannot be undone as a whole).
- The past (`learn()`), used right after Bank Rules, also at import: every categorized line of this company, exact payee then the payee without store numbers, money in and out apart, per store.
  Lines the app or the AI filed and nobody touched do not teach. High = 2 or more and 90% in one category, the last correction, or the person's newest answer for that very name. A person, check, tax or loan needs 3 the same, unless the person just answered. A split history (not split by amount): asked, with the past choices first. Much bigger than usual: asked, except that with "yes" a known business is filed and flagged as big. Past lines are never changed.
- "What was done" (end screen, the dashboard's "See what was done", the quiet line) has two parts, each only when it has lines, no line twice. "You answered": every answer since the page was opened (in memory only, so empty after a reload), newest first; a line is listed only while it is still where the answer put it; "Put back" only when a trial run shows the books would go back exactly (and, for a card payment, the matching would not just redo it). "Show the transactions" opens date, bank's words and amount in place. With both parts empty there is no button, so it never opens empty.
- Also asked although looked up: a payee that mostly pays the company (three deposits or more; only a fee is believed), and Insurance when nothing found is about insurance (`fits` in `dobooks-rules.js`). Brand names that are ordinary words (Delta, Pilot, United) count only when no other name stands beside them (`maybeOther` in `merchants.js`).
- Names that look like a person's are never searched by themselves. Exceptions: a purchase on a credit card (not Square, PayPal and other payment apps, never the person's own names), and a name the person marks with "It's a business: look it up" (`S.notPerson`).
- State unemployment tax and withholding tax are Payroll Taxes without a question when the bank's text says so (`gov().cat` in `payeeclean.js`); every other tax is still asked. A returned or paid item FEE is a bank fee whoever the payment was to, also against a Bank Rule on that name.
- Do my books holds only the questions: Accept, Decline, Look up, Skip, category buttons, and "Answer in my own words" (one box, closed until pressed; the AI's reading of it is again Accept or Decline).
- Tests: `node --test ledger/test/dobooks.test.mjs`; browser: `ledger/test/dobooks-e2e.mjs`, `autobooks-e2e.mjs` and `autofile-e2e.mjs` (what is filed and asked, one answer and the rest, bounced payments; run like the other browser tests).

## Going through the checks in the chat (Dec 23, 2026)
`app/checkchat-rules.js` (reads the typed words, no AI, `test/checkchat.test.mjs`) and `app/checkchat.js` (`test/checkchat-e2e.mjs`). The owner's wish: everything in the chat box, no category lists.
- "Go through the checks" (or the chip): one check at a time, those with a picture first, then the biggest. Typed answers: what it was for, "paid to X for Y", a category name, yes, no, skip, skip all, undo.
- The AI (`/api/ai/categorize` with the words, `ST.sayToAI`) only picks a category; nothing is filed before Yes. The name of a category needs no AI. A low guess is not shown.
- Pictures: from a bank PDF (`checks.js`) or a photo of a check dropped in the chat; matched by number and amount. Kept with the line like receipts (`t.att`, locked) with what the AI read (`t.checkRead`, dropped once filed).
- "Sort what's waiting" never groups or guesses checks; they come one by one at the end. Card payment questions can also be answered by typing the account's name or the button's words ("another citi card", "personal").

## "Show me those" — tables and follow-ups in the AI chat (Dec 23, 2026)
`app/chatlist-rules.js` (pure rules, tested by `test/chatlist.test.mjs`) and `app/chatlist.js` (screen, `test/chatlist-e2e.mjs`).
- An amount typed without "$" ("80,000", "the 899 charge", "find 450", "pay 80000 to") is read as money where the words leave no doubt. With a check question open, a sentence that plainly asks something (also without "?": "did we pay…", "walmart total", "undo that") is not taken as the answer (`isQuestion` in `checkchat-rules.js`).
- Asking to see transactions is understood without the AI: payee words, category, account (also last 4 digits), dates, amounts, money in / out, uncategorized, card payments, checks. The table is always drawn by code from the books.
- Words match **whole words** (or the start of a word, 4+ letters). Opening balances, ignored lines and the hidden twin of a transfer are left out unless asked for.
- **Subject** ("those", "that", "it"): the newest of the question card on screen, the last table, the last answer's matches, the Do my books card. With none, one question with buttons.
- Changes ("put them under Utilities") go through `aitasks.js` (`ST.propose`): the list is shown and nothing changes until the button.
- Harder requests: `/api/ai/ask` (same consent) may return only a filter as JSON from a fixed list, checked in `fromAI`.
- The AI's answers are escaped, then bold and lists are drawn (`markdown`); the AI also gets the subject's lines and what is known about their payees.

## "How busy is the AI computer?" (Dec 23, 2026)
A chip at the top of the AI chat, all AI tabs: **AI: Free / Busy / Busy · 2 waiting / Off** with a ring (phones: ring and one word). Pressing it opens a panel:
dial, one sentence, what is running and waiting (kinds only; other people's as "another person", never names or words), place in line, the model loaded,
bars for graphics use, graphics memory, processor and memory, and whether "Look up payees" (the Mac) is ready, working or off. Same look as TrivediAI's gauge
(`cloud/site/ai/gauge.js`), its own code and Ledger Desk colors (light and dark). Screen: `app/gauge.js`, styles at the end of `app/server.css`.
- Server: `cloud/src/ledger-load.js`, `GET /api/ai/load?file=` (signed in, Ledger Desk on, the AI yes for that company; otherwise it only says AI is off).
  Open jobs come from `this.ai.pending` in `ledger.js` (memory only, nothing logged; `aiCall`'s 4th argument says whose / which app). Looking is not an AI request.
- AI PC: `{t:'load'}` is answered at once, outside the one-at-a-time line, 2 s limit (program version 3; it says `load: true` in its status). An older program is
  never asked: Free / Busy / Off still work, the bars and model are just not there, and only the site owner sees a quiet note.
- It asks every 15 s while the chip is on screen in a visible tab, every 5 s with the panel open. One question to the AI PC is shared by everyone for 3 s.
- Tests: `test/gauge-e2e.mjs`, `cloud/test/ledger-load.test.mjs`, `cloud/test/ai-pc-load.test.mjs`.

## "Is everything done?" is counted, never asked of the AI (Dec 2026)
The small AI model guessed: it said "not everything is done" and then "nothing remains" about the same books. Questions like that,
and "is October done?", are now answered in the chat from the books by code. No AI, no AI permission, and it works with the AI computer off.
- Which words count: `app/leftover-rules.js` (`asked`). Every word has to be a known plain word, so "how much is left on the loan"
  still goes to the AI. The list itself: `build`. Screen and counting: `app/leftchat.js` (loaded after `checkchat.js`, so it also answers while a question is open).
- Counted: lines without a category (checks, card payments, others), the money still in "Bank Deposits (not income)" (skipped under $1),
  banks and cards whose newest line is more than 6 days before the end of the last full month, possible double charges of the last
  90 days (same as the Problems tab), and, under "Can wait", accounts named "... interest not split yet".
- With a month, `monthCheck` is used, except: only banks and cards count as out of date, deposits are dropped once all are recorded,
  and a card payment counts only when it is filed as income or an expense. A month that isn't over is not called out of date.
- Buttons start the work (none for view-only people). With the AI off or not allowed, "Sort them" / "Match them" become "Show them".
- "Show me those" then means the lines in the answer. The AI is given the same facts for questions worded some other way (`ST.ctxExtra`).
- Tests: `test/leftover.test.mjs` (also run before publishing) and `test/leftover-e2e.mjs` (run like `checkchat-e2e.mjs`).

## Money questions in the chat, answered from the books (Dec 23, 2026)
`app/askbooks-rules.js` (reads the question and counts; `test/askbooks.test.mjs`, also run before publishing) and `app/askbooks.js`
(screen, `test/askbooks-e2e.mjs`). No AI. The chat sees these words first, also while a question is open; the question stays open.
- Answered: paid to / spent on a payee, category or card ("how much did we pay Duke Energy this year", "home depot how much",
  "add up all the travel"), when last, how many times, "did Spectrum get paid this month", income, expenses, profit, deposits,
  owed on a card, what is in the bank, which bank paid a card, double charges, "what was the 899 for".
- Numbers are made the way Reports and account balances make them (`debits` / `natural` in `core.js`). No dates said:
  paid = everything in the books (with first and last date); income, expenses and profit = this year. All stores together.
- Profit and income say when bank deposits are not recorded as income yet, and when payments have no category.
- A name that fits several things is asked (buttons). A name that fits nothing is said so. Only sentences of a known shape
  are taken; "how much is a new roof", "how much did we spend on flour" (only a word inside one payee's name) go to the AI.
- "Undo" (when no check is waiting to be undone) never claims anything: it shows the buttons that can take work back.
  "All Home Depot is repairs" lists the lines with the Move button. "Why is Best Buy travel" gives the reason.
- While a payee, receipt, card or check question is open, questions, "undo", "go back", yes, no and skip are never taken as
  what it was for (one test: `short` and `isQuestion` in `checkchat-rules.js`).

## Record the income for the year from the deposits (Dec 23, 2026)
`app/yearincome-rules.js` (pure rules; `test/yearincome.test.mjs`, also run before publishing) and `app/yearincome.js` (screen;
`test/yearincome-e2e.mjs`). No AI; it works with the AI off. The chat sees these words first, also while a question is open.
- Words: "record the income for the whole year", "record income for 2026 / through November / for October", "put the deposits as income up to September",
  "record this year's income". With no months said it asks. A question ("how much income this year") is not this. Also a **Record as income** button on the
  deposits row of "what is left" and on the deposits account.
- The table: one row per kind of deposit (card or booking company, or the name; per store), count, total, "Show the transactions", and totals by month.
  **Looks like sales** (ticked): card and booking payouts, a name that comes in regularly (3 or more, in 2 or more months), a kind recorded as income before.
  **I'm not sure** (not ticked): no name, checks, transfers, once or twice, much bigger than usual, bank interest. **Not income** (folded, not ticked):
  reversed and returned payments, refunds, loan money, money put in, moves between own accounts, test deposits under $1, lines already typed as income into the bank.
  It never just records the account's balance.
- Recording keeps the house model: the bank lines stay, one `source: 'income'` line per kind per month (per store) on the deposits account, dated the month's last day
  (the running month: its last deposit). The line carries `yearInc` = which deposit lines it covers and which hand-typed income was taken off.
- Never twice: covered lines are left out; line-by-line income (Do my books) is matched by date, amount and name; hand-typed income cannot be tied to lines, so it is
  listed and taken off month by month (can be unticked); never more than the deposits account holds, in all and by the end of the period.
- Undo: the button under the answer, "undo" right after, "undo the income for 2026" any time. Deleting one such line by hand frees its deposits.
- Once income was recorded this way, "what is left", the month-end check and the profit note no longer count covered lines or lines that are not income.
- Not done: no split of sales tax, occupancy tax or processor fees (the table says it is what reached the bank). QuickBooks history that already has income
  is left as it is (those deposits are not under Bank Deposits).
- Browser test: `bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/yearincome-e2e.mjs [picture-folder]`.

## "Done by the AI" (Dec 23, 2026)
`app/aihistory-rules.js` (no screen) and `app/aihistory.js` (the page `aihistory`): everything the program filed by itself, to go back over.
- **What is listed:** lines with `t.auto` that are still in `t.auto.cat`, not ignored and not a hidden twin. A line the person moved is no longer the AI's. Lines from earlier runs are included (they only have `why`).
- **Ways in:** "See everything the AI did" on "What was done"; "Done by the AI" in the AI chat's More tools; "show me what the ai did", "what did you do by yourself", "show me the automatic ones" typed in the chat; "undo what you did" offers it too. On Transactions, "Done by the AI" is a filter (also a chip on the phone) with "See them by payee".
- **Worth a look** (only lines not checked): money out over $2,500 or `auto.big`; a payee whose every line was filed in one run (not from a Bank Rule, the past or an answer); medium or low confidence (`auto.conf`, or the look-up's for a looked-up payee); a category the program made (`auto.made`, the account's `auto` / `made` / `byAI`, or added by the last run); more than 3 times the usual amount and $200 over it (four lines or more of the payee).
- **Looks right** sets `t.auto.ok` (a time) and changes no category. "What was done" takes the mark off before "Put back" and "Undo this whole run", so those stay exact.
- **Change** moves every line the program filed for that payee and notes it in `S.payeeInfo`; the past learns it as a correction. A matched payment lets go of its other side first.
- **Put back** makes the lines questions again and sets `S.auto.no`, `S.auto.seen` and `S.auto.ask`.
- Every step on the page has an Undo (kept until the page is reloaded). View only: no buttons. No AI is used.
- "This week" (from Sunday) and "This month" go by when a line was filed (`auto.at`, or the last run's time), else by the line's date.
- Tests: `node --test ledger/test/aihistory.test.mjs`; browser: `ledger/test/aihistory-e2e.mjs` (run like the other browser tests).

## Reports from the chat (Dec 23 2026)
`LedgerChatRules.report(q, today, tab)` reads the report and its dates; `ST.openReport` in `ai.js` opens it and says the dates. `unclear` = a time was named that is not understood: ask. `ST.incomeChip` (`yearincome.js`) is the "Record my income" button.

## Checks need a picture (Dec 23 2026)
The owner: being asked what a check was for, from its number and amount alone, is pointless without seeing the check.
- A check with no picture (no `t.att`, no `t.checkRead`) is **not asked one by one**. Do my books and the chat show one card ("N checks need a picture"), with the months per bank account; the header and the button count it as one question. Buttons: Upload PDF statements (several files, jpg/png too, drag and drop), **I know them: ask me without pictures** (the old way, until the page is reloaded), Leave the checks for now.
- That upload **only reads check pictures. It never imports or adds a transaction** (`app/checkpics.js`, reading in `checks.js` `readPdf` / `readScannedChecks`). Matching is `app/checkpics-rules.js` (`test/checkpics.test.mjs`): number and amount, else number with a warning, else the only check of that amount around that date; two equal candidates are not guessed.
- A PDF added with "+" in the chat goes the same way when its months are already in the books and it has checks that wait for a picture.
- **Nothing is ever suggested from a bank's own wording** ("On-Us Check", "Paid check"): not from past lines, AI examples or corrections (`ai.js`). A check's suggestion comes only from the name read on it: Bank Rule, that name's past, or the AI's reading (`LedgerCheckPics.suggestFor`).
- Pictured checks are asked with the picture on top (tap to enlarge). The answer puts the name on the line (`ST.nameCheck`, `origPayee` kept). With "sort by myself" on, other waiting checks read as paid to the same name follow, with Undo.
- Checks with no name are left out of the "Sort" and "Look up payees" counts; one button replaces them ("Upload statements for the N checks" / "Show me the N checks").
- Test: `test/checkpics-e2e.mjs` (run like `checkchat-e2e.mjs`).
- Limit: on a scanned page, a check on almost white paper with wide blank space may not be cut out; the card then says it found none (a screenshot of that check works).

## Reconcile & lock, History & backups (Dec 25, 2026)
**Reconcile & lock** (`app/reconcile.js`, rules in `app/reconcile-rules.js`, whole cents):
- One bank, card or loan account against one statement. Lines from the account's own bank file (and the opening balance, QuickBooks history) start ticked; typed-in lines do not. Finish only works at $0.00. No "adjustment" line is ever made.
- Stored in the books: `S.recons = [{ id, acct, end, bal, begin, n, in, out, at, by }]` and on each line `rec: { [account id]: [recons id, cents] }` (a transfer can be reconciled on both accounts). `S.recDraft` = saved for later. Only the newest statement of an account can be undone.
- A reconciled line that is changed or deleted later shows as a warning on the page ("See why").

**Month lock**: `S.lock = { through, at, by }`. It is enforced in one place, `save()` in `app.js`: `LedgerHistoryRules.locked` compares the books with how they were saved last; a change to date, amount, account, category, store or left-out on a line dated in the locked time is turned back and a message says what it was. The owner can "Save it anyway" (marked in the history). Names, memos, photos and reconcile marks are not held back.
- Anyone who can edit may lock; only the owner unlocks. Automatic sorting, transfer and card matching skip locked lines (`L.lockedOn(date)`): **new automatic code must do the same**.
- The books are locked files the server can't read, so the lock works in the page. It stops mistakes, not somebody with edit access who goes around the page; the history and backups are the answer to that.

**History** (`app/history-rules.js`, page `app/history.js`): each `save()` sends the list of what changed with it (`{ env, hist }` to `/api/books/save`), locked with the company's key; the server adds who and when and has no route to change or remove a row. At most 60 lines per save are listed, the rest are counted. 20,000 rows per company. `L.note('words')` adds a line of your own to the next save.

**Backups** (`cloud/src/ledger-history.js`): before saved books are replaced, the server keeps the old locked file: every 2 hours for 2 days, one a day for 35 days, one a month for about 13 months (`toDrop`), 80 at most. Putting one back is for the owner and first keeps a copy of the books as they are. Deleting the company or the owner's account deletes backups and history. Photos deleted for good are not in a copy.
- When someone is taken off a company it gets a new key; the older key goes along locked with the new one (`keys.gen`, `keys.old`).
- Tests: `ledger/test/reconcile.test.mjs`, `cloud/test/ledger-history.test.mjs`; browser: `bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/reconcile-e2e.mjs [picture-folder]`.

## 1099 forms (Dec 25, 2026)
Page `app/t1099.js` (menu: 1099 forms, under Taxes), rules `app/t1099-rules.js` (whole cents). Who was paid $2,000 or more in the year ($600 through 2025) for work or rent, W-9 details, and the list for whoever files. **Ledger Desk does not send anything to the IRS and makes no official form.**
- Sources checked Dec 25, 2026: IRS Instructions for Forms 1099-MISC and 1099-NEC (Rev. December 2026). Lawyers' fees have the $2,000 limit too; $600 is only for settlement money (1099-MISC box 10). The old note in `tax.js` said $600 for every attorney: corrected. The limit is adjusted for prices from 2027 on: update `limit()`.
- Counted: money out of bank or cash accounts in the service, rent and fixed-asset tax buckets, and lines with no category yet. Not counted: card accounts, card or payment-app wording, goods, wages. A person can be added or a payment switched by hand. Checks with no name are listed.
- Stored in the books: `S.t99` (shape at the top of the rules file). **Tax numbers:** only in the locked books and in the CSV/worksheets the user makes; masked on screen; never in the history, the AI's text or a URL. Keep it so.
- Why no upload file for the IRS's IRIS website: the 2026 layout was not published yet on Dec 25, 2026 (new boxes 1b to 1d), and IRIS needs an access code (TCC) that typically takes 45 business days.
- Tests: `ledger/test/t1099.test.mjs`; browser: `bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/t1099-e2e.mjs [picture-folder]`.

## Receipts file themselves, and "Snap receipt" (Dec 29 2026, `app/receipts.js`, `app/snap.*`, `cloud/src/ledger-snap.js`)
- `decide()`: same amount, vendor named by the bank and -3 to +10 days, exactly one charge without a photo -> attached. No charge: entered as a new expense only when the category is sure
  and the account is known (one account, or the vendor's last three charges all on it). Everything else is asked. Never by itself: two possible charges, another name at the bank, a bill, a locked month, the same receipt again.
- Category order: Bank Rule, what this vendor was before, internet look-up (only if allowed for the company), the AI's guess (only with "sort by myself" on; marked `t.auto`), else asked.
- "Snap receipt" (`/books/snap`): works while the books are locked. The photo is locked with a new AES key, that key with the person's own RSA public key; user name, public key and company names are in
  localStorage `ld-snap` (written by `bridge.js` when the books open, removed on Sign out). No connection: kept locked in IndexedDB `ld-snap`. The server keeps `ld_snaps` + blob `snap:<id>`, seen only by the sender.
- When the company opens, `run()` reads and files them; what was read is kept in `S.snapRead` (locked books) so it is read once. `t.snap` = the photo's id, so it is never filed twice; it is deleted from the server only after the books are saved.
  "Not at the bank yet" waits and is tried again when transactions come in.
- `t.doc.items` = the lines on the receipt (Search looks in them). Filters: With receipt / No receipt. Edit shows the picture and "Add a receipt".
- Tests: `ledger/test/receipts-e2e.mjs`, `ledger/test/scan-e2e.mjs`, `cloud/test/ledger-snap.test.mjs`.

## Answering TrivediAI (Dec 30 2026, `app/taibooks.js`, `app/taibooks-rules.js`, branch `tai-ledger`, NOT live)

The TrivediAI page (another tab of the same browser) can ask an unlocked Ledger Desk tab two things over a same-website BroadcastChannel (`tai-books`):
"are books open, and what is the company called?" and "answer this plain money question". The answer is the same short one the Ledger Desk chat gives
(`askbooks-rules.js`), sent as plain words: never a key, the books, a transaction id or an export. Only for the same signed-in person, only the fixed
kinds of question, only for the company that is open. The first time, Ledger Desk asks once "Let TrivediAI ask questions about {company}?" (kept per
person per company on the website as `tai`, apart from the AI computer's yes); it is turned off again in **Company & Backup > TrivediAI**.
A locked tab never answers (the file is loaded only after unlocking). The rest is in `cloud/README.md`.
Tests: `node --test ledger/test/taibooks.test.mjs`; with a browser `ledger/test/taibooks-e2e.mjs`.
