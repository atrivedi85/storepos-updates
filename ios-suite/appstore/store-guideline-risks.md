# Apple guideline risks, and what to do before sending (checked December 21, 2026)

| Guideline | How the app answers it today | Still to do |
| --- | --- | --- |
| **5.1.1(v) account deletion in the app** (done) | **Delete my account** in the app's account sheet opens a signed-in delete that works right away (live) | Install `trivedi_home.py` 1.30.0 on the Mac and PC so AI files are removed too |
| **4.2 minimum functionality** (high) | Native Home, one sign-in, app lock, open-in, Files, AirPrint, offline screen, iPad layout | May still be called a repackaged website; describe the native parts in the notes |
| **1.2 AI / user content** (high) | "Report this answer" under each answer, we approve and can turn off accounts, published contact | Pictures, video and ads are OFF for new accounts and there are safety rules and a word check (English only; it does not look at pictures). Keep them off for store users (see `store-age-rating.md`) |
| **2.3.10 other platforms** (done in the app branch) | The iPhone app hides the "Android app" and "Desktop app" links | Check on a real iPhone |
| **3.1.1 payments** (low) | No prices, plans or buy links found in the sign-in pages, TrivediAI, Ledger Desk or PdfStudio screens | The app hides PdfStudio's free-trial offer. My account has a "Store POS licenses" box for the owner's login only: hide it in the app too. Add no "buy" or "upgrade" wording |
| **4.3 duplicate** (medium) | - | The same developer has a PdfStudio app. Say in the notes that Trivedi is the all-in-one app; the owner will retire the separate PdfStudio and TrivediAI apps once this one is approved |
| **2.1 demo account** (certain if missing) | Steps in `android-suite/play/listing/reviewer-login.md` | Make it; AI computer on during review |
| **5.1.1(i) privacy policy** (done) | https://trivedipos.com/trivedi-privacy, linked inside the app | Use it in App Store Connect |
| **4.8 Sign in with Apple** | Own accounts only, no Google/Facebook sign-in | Nothing |

Guideline text: https://developer.apple.com/app-store/review/guidelines/
