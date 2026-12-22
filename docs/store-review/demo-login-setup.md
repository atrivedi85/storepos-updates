# Making the reviewer logins (about 20 minutes, on a computer)

Never write a password into this repository or a chat. Passwords go only into App Store Connect and Play Console.
Use made-up data only. Sample PDF: `android-suite/play/listing/reviewer-sample.pdf`.

## Once, first

1. Sign in as yourself. **Ledger Desk > Logins**: **"Require two-step sign-in for everyone"** must be **unticked**, or the reviewer is
   asked for an e-mail code they cannot read. Unticking it removes the requirement for all logins (people who already use two-step keep it).

## A. Demo login (the reviewer)

2. Private (incognito) window > **trivedipos.com/signin** > **Create an account**.
3. Your name: `App Reviewer`. E-mail: your own address with `+appreview` before the @. A password of 10+ characters used nowhere else.
   **Create my account**.
4. Open the e-mail and click the confirm link.
5. In your normal window: **trivedipos.com/account** > **People and logins** > **Waiting for your approval**. Set the boxes:

| Box | Tick? |
| --- | --- |
| Ledger Desk | Yes |
| PdfStudio | Yes |
| TrivediAI | Yes |
| Pictures, video and ads | **No** (see below) |
| DraftStudio (ticked by itself), Store POS back office, Kids Math, Hotel Desk, FlyFast, Back Office hotels | **No** |

   Click **Approve**. Do not turn on two-step for this login. Share no real books, store or hotel with it.

The TrivediAI box also includes coding and desktop helpers. Those appear only in the Windows desktop program, not in the phone app.

6. In the private window sign in as the reviewer > **Ledger Desk** > **Company & Backup** > Company name `Sample Corner Shop LLC` > **Save**.
7. **Dashboard** > **Load sample data**. Import no real statement. If a box asks to use the AI computer, press **Allow**.
8. **trivedipos.com/pdfstudio/app/** > **Cloud** (top) > **Upload PDF...** > pick `reviewer-sample.pdf`.
9. **trivedipos.com/ai** > type `Write a short thank you note to a customer` > check an answer comes. Leave the chat.
10. Sign out. On a phone or computer that never used this login, sign in and open all three. No code may be asked.

## B. Throwaway login for deletion

Two are useful, both made the same way (steps 2 to 5, same three boxes):

- **The one in your video:** `+applevideo`. You create it **on camera** and delete it on camera, so do not make it beforehand.
- **A spare for the reviewers** (recommended): `+appreview2`. Make it now, so a reviewer testing "Delete my account" does not erase the demo login.
  Put it in Apple's Notes and Google's instructions.

## Why reviewers should not get "Pictures, video and ads"

- The age rating (13+) was decided with that switch off for new people.
- The word check on requests reads English only, and nothing looks at the picture that comes out.
- The reviewer would see what a normal new account sees.

The other side: an August 25, 2026 Google post asks developers of AI apps to give reviewers access to all premium AI features, including
restricted ones. Picture making is not sold here, but Google could still ask. Say in the instructions that it is off by default and can be
turned on for them on request. If Google or Apple asks for it, test the picture maker first, then decide.
Source: https://android-developers.googleblog.com/2026/08/ensuring-safety-genai-preventing-non-consensual-intimate-content.html

## Must stay on during the whole review

| What | Needed for |
| --- | --- |
| trivedipos.com | Everything. Do not publish big changes during a review |
| The Mac (Trivedi Home running) | TrivediAI chat and documents |
| The AI PC (Ledger Desk AI running) | Reading receipts, voice typing, also chat |
| Your e-mail | A reviewer sign-up sends you "New sign-up waiting"; approve or deny it quickly |

Set both computers never to sleep.

## If an AI computer is off, the reviewer sees

- Home, TrivediAI row: **"Mac: Off"**.
- TrivediAI: **"The AI computer is not connected right now. Try again in a little while."** (if the other computer can answer, chat still works).
- Receipt scan: **"The AI computer is not connected, so nothing was read. Type it in below; the photo is kept with it."**
- Ledger Desk and PdfStudio otherwise keep working.

That can get the app rejected, so check the computers each morning of the review.

## Before each new review

Sign in as the reviewer. Put back anything deleted. If an account was deleted, make it again.
