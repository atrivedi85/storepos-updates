# Test login for Google's and Apple's reviewers (nothing has been created yet)

**Never write the password in this repo or in a chat.** It goes only into Play Console and App Store Connect. Use one login for both stores,
with made-up data only. About 20 minutes on a computer.

## A. Make the account (you)

1. Open a private (incognito) window and go to **trivedipos.com/signin**.
2. Click **Create an account** (under the sign-in button).
3. **Your name:** App Reviewer. **Email:** your own address with `+appreview` before the @ (mail still reaches you).
   **Password** (at least 10 characters, used nowhere else) twice. Click **Create my account**.
4. Open the e-mail you get and click the confirm link.
5. In your normal window (signed in as you): **Ledger Desk > Logins > Waiting for your approval**. Tick only **Ledger Desk**,
   **PdfStudio** and **TrivediAI**. Click **Approve**.
6. On the same Logins screen check that **"Require two-step sign-in for everyone"** is **not** ticked. Reviewers cannot get codes.
   Do not turn on two-step sign-in for this login. Do not add it to any store, hotel or Back Office place, and share no real books with it.

## B. Put made-up things in it (you, in the private window)

7. Sign in as the reviewer and open **Ledger Desk** (trivedipos.com/books).
8. Click **Company & Backup**, set **Company name** to `Sample Corner Shop LLC`, click **Save**.
9. Click **Dashboard**, then **Load sample data** (made-up amounts; the payee names are well-known businesses). Import no real statement.
10. Open **trivedipos.com/pdfstudio/app/**, click **Cloud** at the top, then **Upload PDF…** and pick `reviewer-sample.pdf` from this folder.
11. Open **trivedipos.com/ai**, type `Write a short thank you note to a customer` and check that an answer comes.
12. Sign out. On a phone that has never used this login, sign in and open all three tools. No e-mail code may be asked.

**Optional, recommended:** repeat steps 1 to 5 with `+appreview2` as a spare login. A reviewer who tries "Delete my account" then erases the
spare, not the main one. Add its name and password to the notes below.

## C. What to paste

**Play Console:** your app > **Policy and programs > App content > App access** > **All or some functionality is restricted** >
**Add instructions**. Name: `Reviewer login`. Fill the **Username** and **Password** boxes. In **Any other instructions** paste:

> No e-mail code is needed. If Ledger Desk asks for the password again, type the same one. Steps: 1) Sign in; Home shows three tools. 2) Ledger Desk has a made-up company: look at Dashboard and Transactions. 3) Tap Scan receipt, photograph any receipt, check it, Save. 4) PdfStudio: tap Cloud, open the sample PDF, tap Fill & sign. 5) TrivediAI: ask a question; under the answer tap the three dots > Report this answer. 6) Delete account: account button > Delete my account. It erases this login, so please do this last and tell us.

**App Store Connect:** your app > the version > **App Review Information**. Tick **Sign-in required**, fill **User name** and **Password**,
and paste the text from `ios-suite/appstore/store-review-notes.md` into **Notes**.

## While a review is running

- The AI computer(s) at home must be on and awake, or TrivediAI and receipt reading will not answer.
- Before each new review, sign in as the reviewer and put back anything that was deleted. If the account was deleted, make it again (A and B).
