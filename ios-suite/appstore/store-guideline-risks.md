# Apple guideline risks, and what to do before sending

Guidelines read again on December 21, 2026 (the page shows no revision date). 1.2 now names "AI content creation apps" and asks for a filter, reporting, blocking abusive users and published contact; 4.7 covers chatbots with the same four.

| Guideline | How the app answers it today | Still to do |
| --- | --- | --- |
| **5.1.1(v) account deletion in the app** (done) | **Delete my account** in the app's account sheet opens a signed-in delete that works right away (live) | Install `trivedi_home.py` 1.30.0 on the Mac and PC so AI files are removed too |
| **4.2 minimum functionality** (high) | Native Home with shortcuts, one shared sign-in, Face ID / passcode lock, tools kept open, open-in from other apps, Share into Trivedi (once its App ID exists), saving to Files, share sheet, AirPrint, offline screen, VoiceOver and large text, iPad layout | May still be called a repackaged website; describe the native parts in the notes |
| **1.2 AI / user content** (high) | "Report this answer" under each answer (More); we approve accounts and can turn one off (the "block": nobody sees anyone else's content); contact on the privacy page | The filter (safety rules, word check, pictures / video / ads OFF for new accounts) is on branches `ai-followups` / `release-dec22`, **not yet live**: make it live before submitting. The word check is English only and does not look at pictures. Keep them off for store users (see `store-age-rating.md`) |
| **2.3.10 other platforms** (done in the app branch) | The iPhone app hides the "Android app" and "Desktop app" links | Check on a real iPhone |
| **3.1.1 payments** (low) | No prices, plans or buy links found in the sign-in pages, TrivediAI, Ledger Desk or PdfStudio screens | The app hides PdfStudio's free-trial offer. My account has a "Store POS licenses" box for the owner's login only: hide it in the app too. Add no "buy" or "upgrade" wording |
| **4.3 duplicate** (medium) | - | The same developer has a PdfStudio app. Say in the notes that Trivedi is the all-in-one app; the owner will retire the separate PdfStudio and TrivediAI apps once this one is approved |
| **2.1 demo account** (certain if missing) | Steps in `android-suite/play/listing/reviewer-login.md` | Make it; AI computer on during review |
| **5.1.1(i) privacy policy** (done) | https://trivedipos.com/trivedi-privacy, linked inside the app | Use it in App Store Connect |
| **2.5.14 recording** (low) | The mic and camera run only after a tap; iOS shows its own dot | Nothing |
| **5.1.2(i) third-party AI** (done) | Models run only on the owner's computers | - |
| **4.8 Sign in with Apple** | Own accounts only, no Google/Facebook sign-in | Nothing |

Guideline text: https://developer.apple.com/app-store/review/guidelines/
