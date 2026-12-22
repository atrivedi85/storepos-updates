# Play Console > App content > Data safety: Trivedi

Checked against the code on December 22, 2026 (same answers as `docs/store-review/play-answers.md`) (`android-suite/`, `cloud/src/`, `pdfstudio/worker/`, `ledger/`, `home/agent/`). If the code changes what is kept, change this file and `cloud/site/trivedi-privacy.html` together.

**Privacy policy URL:** https://trivedipos.com/trivedi-privacy (live since Dec 21; open it once before pasting it).
**Delete account URL:** https://trivedipos.com/delete-account

## Overview questions

| Question | Answer |
| --- | --- |
| Does your app collect or share any of the required user data types? | **Yes** |
| Is all of the user data collected encrypted in transit? | **Yes** |
| Account creation methods | **Username and password** (two-step code is optional) |
| Do you provide a way for users to request that their data is deleted? | **Yes**: in the app (**Delete my account** in the account menu, also under "Privacy and delete account" on the sign-in screen) and at https://trivedipos.com/delete-account. A signed-in person deletes the account there themselves, right away; people who cannot sign in can ask by e-mail |
| Can users delete some data without deleting the account? | **Yes**: same page, Option 2 |
| Independent security review | **No** |

## Data types

For every "Yes": **Collected**, **not shared**, **not processed only for a moment** (answer "No" to ephemeral), purpose **App functionality** (add **Account management** for name, e-mail and user ID). Nothing for analytics or advertising.

| Play's type | Answer | Required or optional | Why (from the code) |
| --- | --- | --- | --- |
| Personal info > Name | Yes | Required | The account; signer and customer names typed in. |
| Personal info > Email address | Yes | Required | The account; signers' e-mails. |
| Personal info > User IDs | Yes | Required | User name. |
| Personal info > Phone number, Address | Yes | Optional | Ledger Desk customers and suppliers have phone and address boxes. |
| Personal info > Other info | Yes | Optional | A connected mailbox's app password and private calendar address (kept encrypted). |
| Personal info > Race, politics, sexual orientation and the like | No | | |
| Financial info > User payment info | Yes | Optional | Imported bank statements carry the bank account number, saved inside the encrypted books. |
| Financial info > Other financial info | Yes | Optional | Ledger Desk books. Encrypted, but the server keeps a locked copy of the key, so Play's "end-to-end" exception does NOT apply. |
| Financial info > Purchase history, Credit score | No | | |
| Messages > Emails | Yes | Optional | TrivediAI reads a Gmail or other mailbox the person connects; answers and drafts are saved in the chat. |
| Messages > Other in-app messages | Yes | Optional | TrivediAI chats and the note sent with a document for signature. |
| Photos and videos > Photos, Videos | Yes | Optional | Pictures added to questions or ads; scans saved to the cloud; receipt and check pictures read by the AI. |
| Audio > Voice or sound recordings | Yes | Optional | Speech sent to our AI computer to be typed (deleted after); a voice recording uploaded for an ad (kept). |
| Audio > Music files | Yes | Optional | Music uploaded to a TrivediAI brand kit. |
| Files and docs | Yes | Optional | Cloud PDFs, documents for signature, files attached to questions. |
| App activity > Other user-generated content | Yes | Optional | Books, projects, memory, scheduled tasks, signatures, and "Report this answer" (a copy of the answer and the person's note). |
| App activity > Other actions | Yes | Required | Server keeps sign-in times and a security log. |
| App activity > App interactions, search history, installed apps | No | | |
| Calendar > Calendar events | Yes | Optional | A calendar the person connects by its private address (not the phone's calendar). |
| Contacts | No | | The phone's contacts are never read (no permission). |
| Location | No | | No permission. The sign-in IP address is kept for security, not used to find where anyone is. |
| Health, Web browsing history, Device or other IDs, App info and performance | No | | No Firebase, analytics or crash library in the app (only AndroidX swiperefreshlayout). |

## Sharing: **No**

Cloudflare (hosting) and the e-mail provider work for us. The AI computers are ours. TrivediAI web search sends search words to DuckDuckGo, and the ad maker can look a business up with Google: these happen only because the person asks for it (Play's "user-initiated" exception). Documents sent for signature and shared books go to people the user picks.

## Confirmed by the owner (Dec 21 2026)

- The AI computers are only his own.
- They run only locally installed models, no cloud models. Keep it that way: an Ollama model whose name ends in `-cloud` would send chats to
  another company and make this form wrong (the program offers every model installed).

## Account deletion: what it really does

Deleting removes the account, the books only that person uses, PdfStudio files, chats and memory, and queues removal of pictures, videos and
documents on the AI computers. **That last part needs `trivedi_home.py` 1.30.0 installed on the Mac and the PC**; until then the request waits.
Some things stay (listed on the delete page): hotel records of a business, signed copies other people already have, a deletion record and
security log.
