# App Store Connect > App Privacy: answers (checked against the code, December 21, 2026)

Use these instead of `app-privacy.md` where they differ. Privacy Policy URL: https://trivedipos.com/trivedi-privacy (once merged to main).

- Collect data? **Yes**. Used to track? **No** for everything. Every type: **linked to the person**, purpose **App Functionality** only.

| Apple's type | Answer | What it is |
| --- | --- | --- |
| Contact Info > Name, Email Address | Yes | The account; signer and customer names and e-mails |
| Contact Info > Phone Number, Physical Address | Yes | Boxes on Ledger Desk customers and suppliers |
| Identifiers > User ID | Yes | The user name |
| Financial Info > Payment Info | Yes | Bank account numbers from imported statements (inside the encrypted books) |
| Financial Info > Other Financial Info | Yes | Ledger Desk books |
| User Content > Photos or Videos | Yes | Pictures in questions and ads, scans, receipt and check pictures |
| User Content > Audio Data | Yes | Speech typed out by our AI computer; a voice recording for an ad |
| User Content > Other User Content | Yes | PDFs, signatures, chats, projects, memory, scheduled tasks |
| Other Data | Yes | IP address, device kind and sign-in times, kept for security |
| User Content > Emails or Text Messages, Customer Support, Gameplay | No | |
| Contacts (address book), Location, Health, Sensitive Info, Browsing History, Search History, Purchases, Usage Data, Diagnostics, Device ID | No | |

Third-party AI (5.1.2(i)): **none**; the models run on the owner's computers (DeepSeek too). Web search words go to DuckDuckGo and business lookups for ads to Google; the privacy page says so.
Keep `Resources/PrivacyInfo.xcprivacy` in step with this table (it may need Phone Number, Physical Address, Payment Info and Other Data Types added).
