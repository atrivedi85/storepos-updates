# Play Console > App content > Data safety: Trivedi

Based on the code (`android-suite/`, the website's three apps) and the existing privacy pages (`cloud/site/pdfstudio-privacy.html`, `ai-privacy.html`, `delete-account.html`). Items marked **UNSURE** are judgement calls; read them before submitting.

**Privacy policy URL:** NOT READY. No page on the website covers all three apps in one. PdfStudio has https://trivedipos.com/pdfstudio-privacy and TrivediAI has https://trivedipos.com/ai/privacy; Ledger Desk has none. Publish a combined page first (draft in `privacy-draft.md`) and use its address.

| Question | Answer |
| --- | --- |
| Collects or shares required user data types? | **Yes** |
| All user data encrypted in transit? | **Yes** (HTTPS only) |
| Users can request deletion? | **Yes**: https://trivedipos.com/delete-account (also in the app) |
| Account creation | Username and password, with optional e-mail code (two-step) |

Purposes: "App functionality" and "Account management". Nothing is used for ads or analytics. No crash or analytics library in the app.

| Type | Collected? | Required? | Notes |
| --- | --- | --- | --- |
| Name, e-mail address, user IDs | Yes | Required | The account. |
| Financial info > Other financial info | **Yes** | Optional | Ledger Desk books (business data). **UNSURE:** check how Ledger Desk encrypts books before claiming anything about it. |
| Messages > Other in-app messages | **UNSURE: lean No** | | TrivediAI chats are not messages between people; declared as user content below. |
| Photos and videos | Yes | Optional | Photos added to a TrivediAI question; photos and videos for making pictures, videos and ads; scanned pages saved to PdfStudio cloud files. |
| Files and docs | Yes | Optional | PDFs saved to cloud files or sent for signature; files attached to a question. |
| Audio > Voice or sound recordings | Yes | Optional | Only a voice recording the person uploads for an ad, or speech sent to the AI computer to be typed out in Ledger Desk (**UNSURE**). The TrivediAI mic uses the phone's own speech service. |
| App activity > Other user-generated content | Yes | Optional | Questions, projects, memory, scheduled tasks. |
| App activity > Other actions | **UNSURE: lean Yes** | | Sign-in times and account logs. |
| Contacts | **UNSURE** | Optional | PdfStudio keeps saved signer contacts that the person types in; the phone's contacts are never read. |
| Location, calendar, SMS, health, web history, device IDs | No | | |

**Shared with third parties: No.** Cloudflare (hosting), the e-mail sender and the phone's own speech service are service providers. The AI computer is the owner's own.
