# Apple: ready-to-paste answers for "Trivedi" (Guideline 2.1, Information Needed)

Prepared December 22, 2026. Nothing has been sent to Apple.

How to use: in App Store Connect open the app, open the unresolved issue, click **Reply to App Review**, paste the block under "1. Reply",
and attach the screen recording (see `apple-recording-script.md`). The reply box takes 4,000 characters; the Notes box takes 4,000 bytes.
Both blocks below are under that. Fill in `<<demo e-mail>>` and `<<demo password>>` yourself, only inside App Store Connect.
**Never type the real password into this file.**

Before pasting, check the three lines marked in "Check before pasting" at the bottom.

## 1. Reply (items 2 to 7, plus a line for item 1)

```text
Hello, thank you. Here is the information requested.

1. Screen recording: attached. Recorded on a physical iPhone, from app launch: registration, our approval, two-step sign-in, the three tools, reporting an AI answer, and account deletion with a throwaway account. There is no paid content.

2. Purpose and audience
Trivedi puts three of our tools in one app with one account: Ledger Desk (bookkeeping), PdfStudio (scan, edit and sign PDFs) and TrivediAI (an AI assistant). It is for small business owners and their staff, age 13 and older. It replaces separate tools and paperwork: keep the books, photograph a receipt, scan and sign a document, and get writing help in one place.

3. Setup and access
Sign in with: <<demo e-mail>> / <<demo password>>
No e-mail code is needed for this account. It holds a made-up company and a sample PDF.
Home shows the three tools; inside a tool, "Apps" at the bottom switches (iPad: bar on the left).
- Ledger Desk: Dashboard and Transactions show sample data. "Scan a receipt": photograph any receipt, check it, save. If asked to use the AI computer, tap Allow.
- PdfStudio: tap Cloud, open the sample PDF, then Fill & sign. Or tap Scan.
- TrivediAI: ask a question. Under the answer: More (three dots) > Report this answer.
- Delete account: Home > account button (top right) > Delete my account. It really erases the account.
New sign-ups cannot sign in until the e-mail is confirmed and we approve them, and we choose which tools are turned on. Please use the account above.
Pictures, video and ad creation in TrivediAI is OFF for new accounts, including this one. The account owner turns it on per person.

4. External services
- Cloudflare: hosts our website and stores account data and files.
- Our e-mail account (e.g. Gmail): sign-up, sign-in, reset and signature e-mails.
- AI: open models installed on computers we own (including a DeepSeek model that runs locally). No third-party AI company receives user data.
- DuckDuckGo and the web pages the assistant opens: web search words.
- Google Places: business lookup for the ad maker (only where that is turned on).
- Apple's speech service or our own computer for voice typing; the device voice for Listen.
- Google Fonts on some web pages.
- Only if the user connects it: their own Gmail or mailbox and calendar. The assistant reads and saves drafts; it cannot send.
No ads, analytics, tracking or payment processor.

5. Regions
The app works the same in every region. It is in English with US date and money formats, and we offer it in the United States. The assistant's safety message gives US help lines.

6. Regulated industry / protected material
Not a bank, lender, payment, investment, insurance, medical or gambling app. Ledger Desk records bookkeeping entries; it moves no money and files no taxes. No third-party protected material is included, so no documentation applies.

7. In-App Purchase
None. There are no purchases, subscriptions, prices or links to buy in the app.

AI safety: safety rules in every chat, a word check on picture, video and ad requests, "Report this answer", and we can turn off any account.
```

## 2. App Review Information > Notes (condensed)

Tick **Sign-in required** and type the demo e-mail and password in the two boxes too.

```text
Trivedi: our business tools for people with a Trivedi account, age 13+: Ledger Desk (bookkeeping), PdfStudio (PDF scan, edit, e-signature), TrivediAI (AI assistant).

SIGN IN: <<demo e-mail>> / <<demo password>>. No e-mail code. Made-up data. If Ledger Desk asks for the password again, type the same one.
Spare account for testing deletion: <<spare e-mail>> / <<spare password>>

TRY: 1) Home shows three tools; "Apps" at the bottom switches (iPad: bar at left). 2) Ledger Desk: Dashboard, Transactions; "Scan a receipt" (tap Allow if asked to use the AI computer). 3) PdfStudio: Cloud > sample PDF > Fill & sign. 4) TrivediAI: ask; under the answer More (three dots) > Report this answer. 5) Account button (top right) > Delete my account (please use the spare account).

SIGN-UP: new accounts confirm their e-mail and wait for our approval; we choose their tools. Pictures, video and ads are OFF unless the account owner turns them on per person.

AI: open models installed on computers we own; no third-party AI company. Our computers must be on to answer; we keep them on during review.
SERVICES: Cloudflare (hosting), our e-mail account, DuckDuckGo (web search words), Google Places (ad maker business lookup), Apple speech service or our computer (voice typing), Google Fonts, and the user's own Gmail/calendar only if they connect it (read and draft; never send).

No In-App Purchase, subscriptions, ads, tracking or links to buy. Same in all regions; English; offered in the US. Not a bank or payment app; no money moves.
NATIVE PARTS: Home screen, one shared sign-in, tools stay open while switching, Face ID / Touch ID lock, opening files from other apps, saving to Files, AirPrint, offline screen, iPhone and iPad layouts.
```

If there is no spare account, delete the "Spare account" line and the words "(please use the spare account)".

## App Privacy page (one correction to the earlier draft)

`ios-suite/appstore/store-privacy-label.md` answers **No** for "Emails or Text Messages". Because TrivediAI can read a connected Gmail or
mailbox, answer **Yes** (linked to the person, App Functionality, not tracking). Also answer **Yes** for "Other Data" (mailbox app password,
private calendar address, IP address, sign-in times) and say in the age and privacy forms only what is true of the build you send.
If you leave Gmail out because it is not set up, the connect screen is still visible, so keep these as Yes.

## Check before pasting

1. **Gmail / calendar**: open TrivediAI > Your apps > Gmail. If it says connections are not set up yet, delete the two sentences about Gmail.
2. **"No purchases"**: true for the app itself. If anyone pays you for a Trivedi account or a tool outside the app, tell the assistant first, because Apple asks about that.
3. **Latest version**: the recording and the answers must match the version you send for review. See the list in `one-page-status.md`.
