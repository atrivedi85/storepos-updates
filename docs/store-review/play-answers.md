# Google Play Console: answers for updating the TrivediAI listing to "Trivedi"

App: TrivediAI (`com.trivedipos.trivediai`), closed testing. Prepared December 22, 2026. Nothing has been sent to Google.
The update build and Console steps are on branch `suite-as-trivediai` (`android-suite/play/as-trivediai/README.md`), not yet on main.

**OWNER** = you must tick, confirm or press it (it is a legal declaration). **ASSISTANT** = the assistant may type it in as a draft.
Before changing Data safety, export the old answers (Data safety > Export to CSV).

## App access / sign-in details

- **OWNER**: pick "All or some functionality is restricted", type the demo e-mail and password. Name: `Reviewer login`.
- **ASSISTANT**: "Any other instructions" (kept under 500 characters):

```text
No e-mail code needed. Made-up data. Home shows 3 tools. Ledger Desk: Dashboard, Transactions, Scan a receipt (tap Allow if asked). PdfStudio: Cloud, open sample PDF, Fill & sign. TrivediAI: ask; under the answer tap three dots > Report this answer. Delete: account button > Delete my account (use the spare login if given). New sign-ups need our approval. Picture/video/ad making is off by default; ask us to turn it on.
```

Spare login for deletion: **OWNER** adds it as a second set of instructions (up to five are allowed).

## Data safety

Overview (**OWNER** declares; **ASSISTANT** may fill the draft): collects or shares data **Yes**; all encrypted in transit **Yes**;
account creation **Username and password**; deletion can be requested **Yes**; delete some data without deleting the account **Yes**;
independent security review **No**. Deletion URL: `https://trivedipos.com/delete-account`. Privacy policy: `https://trivedipos.com/trivedi-privacy`.

For every "Yes" row: ephemeral processing **No**; encrypted in transit **Yes**; deletion URL as above. Sharing is **No** for every row
(Cloudflare and the e-mail service work for us; web search and signature or book sharing happen at the user's request).

| Data type | Collected | Shared | Purpose | Optional? | What it is |
| --- | --- | --- | --- | --- | --- |
| Name | Yes | No | App functionality, account management | Required | Account; signer and customer names |
| Email address | Yes | No | App functionality, account management | Required | Account; signers; connected mailbox address |
| User IDs | Yes | No | App functionality, account management | Required | User name |
| Address, Phone number | Yes | No | App functionality | Optional | Customers and suppliers in Ledger Desk |
| Other personal info | Yes | No | App functionality | Optional | Mailbox app password and private calendar address, if connected |
| User payment info | Yes | No | App functionality | Optional | Bank account numbers inside imported statements |
| Other financial info | Yes | No | App functionality | Optional | The books |
| Emails | Yes | No | App functionality | Optional | Connected Gmail or mailbox is read; answers and drafts are saved in the chat |
| Other in-app messages | Yes | No | App functionality | Optional | TrivediAI chats; note sent with a document to sign |
| Calendar events | Yes | No | App functionality | Optional | Connected calendar (not the phone's calendar) |
| Photos, Videos | Yes | No | App functionality | Optional | Scans, receipts, pictures added to questions or ads |
| Voice or sound recordings | Yes | No | App functionality | Optional | Voice typing sent to our computer (not kept); a recording for an ad (kept) |
| Music files | Yes | No | App functionality | Optional | Music added to an ad brand kit |
| Files and docs | Yes | No | App functionality | Optional | Cloud PDFs, documents to sign, attachments |
| Other user-generated content | Yes | No | App functionality | Optional | Books, projects, memory, tasks, signatures, AI answer reports |
| Other actions | Yes | No | App functionality (security) | Required | Sign-in times and security log |

Everything else is **No**: location, phone contacts, health, web browsing history, search history, installed apps, app interactions,
crash logs or diagnostics, device or other IDs, purchase history, credit score. No Firebase, analytics or ad library is in the app.

## Content rating (IARC): **OWNER** submits

| Question | Answer |
| --- | --- |
| Category | All other app types |
| Contact e-mail | atrivedi2508@gmail.com |
| Violence, fear, sexual content, bad language, drugs, gambling in the app's own content | No |
| Users interact or exchange content | Yes (shared books; documents sent to others to sign). No public feed, no chat between people |
| Shares the user's location | No |
| Digital purchases | No |
| Unrestricted web browser | No |
| AI or generated content | Yes (writes answers; can make pictures and video where turned on) |

Answer any differently worded question truthfully. Do not change answers to move the rating.

## Other declarations

| Item | Answer | Who |
| --- | --- | --- |
| Target audience | 13-15, 16-17, 18 and over. No under-13. Appeals to children: No | OWNER |
| Ads | No | OWNER |
| Advertising ID | No | OWNER |
| News / Health / Government | No / no health features / No | OWNER |
| Financial features | "My app doesn't provide any financial features" (see below) | OWNER |
| Category | Business | ASSISTANT |
| Contact / website | atrivedi2508@gmail.com / https://trivedipos.com | ASSISTANT |
| Send for review, Publish | | OWNER |

## Store texts (**ASSISTANT** may fill in)

App name: `Trivedi`

Short description (80 characters at most):

```text
Ledger Desk, PdfStudio and TrivediAI in one app, with one sign-in
```

Full description (4,000 at most). Delete the Gmail sentence if "Your apps" says connections are not set up:

```text
TrivediAI is now part of Trivedi: one app with three of our business tools and one sign-in. If you had the TrivediAI app, this update replaces it. Your AI assistant is still here, and your chats and projects stay in your account.

Ledger Desk
Bookkeeping for your business: import bank and card statements, sort transactions into categories, take a photo of a receipt and check it before saving, make invoices and see reports.

PdfStudio
Scan paper with your camera, fill in, mark up and sign PDF files, and send documents to other people to sign. Open a PDF from another app with PdfStudio, or share it to PdfStudio.

TrivediAI
An AI assistant that runs on computers we own. Ask questions, write, add photos and files, speak instead of typing, and have answers read aloud. It can search the web for current information. If you choose, connect your Gmail or mailbox and calendar so it can read them and save drafts for you; it never sends. Some accounts can also make pictures, videos, ads and documents. AI answers can be wrong, so check important ones. You can report an answer from the menu under it.

Also in the app
• Share photos, files or text from another app to TrivediAI
• Save files to Downloads, then open or share them
• Print
• App lock with your fingerprint or PIN
• Delete your account from the account menu

Trivedi is for people aged 13 and older.

A Trivedi account is needed. You can create one on the sign-in screen; we approve it and turn on the tools you can use. A tool that is not turned on shows as "Not turned on for your account".

The app needs an internet connection. The AI features need our AI computer to be on and can be busy at times.
```

What's new (500 at most):

```text
TrivediAI is now part of Trivedi.
• New Home screen: Ledger Desk (bookkeeping), PdfStudio (scan and sign PDFs) and TrivediAI
• One sign-in for all three
• Your chats and projects are still in your account
• Optional app lock
```

Pictures: icon, feature graphic and screenshots in `android-suite/play/listing/` (made-up data; compare with the real app first,
Home and the app bar in them are drawn). **ASSISTANT** may upload.

## Policy pages checked (December 22, 2026)

- **Financial features declaration:** https://support.google.com/googleplay/android-developer/answer/13849271 . No page date; its last
  deadline is August 31, 2023 (stored copy of December 21, 2026). Required for closed testing too. It has no bookkeeping category.
  Grey spot: it lists "Financial advice", and Ledger Desk has tax ideas. If Google questions "none", choose Other: "bookkeeping records only".
- **AI-generated content policy:** https://support.google.com/googleplay/android-developer/answer/13985936 . No date on page (stored copy of
  December 21, 2026). AI chat apps must prevent restricted content and let users report offensive content without leaving the app; the app has
  "Report this answer".
- **Its help page:** https://support.google.com/googleplay/android-developer/answer/14094294 . No date (stored copy of December 20, 2026).
- **Google post, August 25, 2026** (intimate images in AI apps): reviewers get access to all premium AI features; keep written records of
  safety tests; add your own filters. https://android-developers.googleblog.com/2026/08/ensuring-safety-genai-preventing-non-consensual-intimate-content.html
  **OWNER:** keep a short dated list of refused test requests (the assistant can draft it). Picture tests need the switch on for your own login.
- **Account deletion:** https://support.google.com/googleplay/android-developer/answer/13327111 (dates 2023 to 2024): in-app path and web link. Both exist.
