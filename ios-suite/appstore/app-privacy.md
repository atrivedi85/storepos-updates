# App Store Connect > App Privacy ("nutrition label") answers

Based on this app, the website's three tools and the existing privacy pages. **UNSURE** = a judgement call; read before saving.

- Do you or your partners collect data? **Yes**
- Used to track the person? **No** for every type. No ads, no analytics, no third-party SDKs in the app.
- Every type below: **linked to the person**, purpose **App Functionality** only.

| Apple's type | Collected? | What it is |
| --- | --- | --- |
| Contact Info > Name, Email Address | Yes | The account |
| Identifiers > User ID | Yes | The account's user name |
| Financial Info > Other Financial Info | Yes | Ledger Desk books |
| User Content > Photos or Videos | Yes | Photos added to a question; pictures for ads; scanned pages saved to cloud files |
| User Content > Audio Data | Yes | A voice recording uploaded for an ad, or speech sent to our AI computer to be typed out |
| User Content > Other User Content | Yes | PDFs saved to the cloud or sent for signature, questions, chats, projects, memory, scheduled tasks |
| User Content > Emails or Text Messages | No | |
| Contacts | **UNSURE** | PdfStudio keeps signer names/e-mails the person types; the phone's contacts are never read. Lean: covered by Other User Content |
| Location, Health, Browsing / Search History, Purchases, Usage Data, Diagnostics, Device ID | No | The server keeps sign-in time, IP and device kind with each session for security (**UNSURE** if this needs "Other Data"; lean No) |

"Third-party AI" (guideline 5.1.2(i)): none. TrivediAI runs on the owner's own computer.
Speech typing may use Apple's own speech service on the device (the web view's built-in dictation).
The same types are listed in `Resources/PrivacyInfo.xcprivacy`; keep them in step.
