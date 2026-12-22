# Apple guideline risks, and what to do before sending (checked December 21, 2026)

| Guideline | How the app answers it today | Still to do |
| --- | --- | --- |
| **5.1.1(v) account deletion in the app** (high) | The app links to /delete-account | That page only asks for an e-mail. Apple's help page says apps outside highly regulated fields should not make people e-mail. **Build a signed-in "Delete my account" button that starts the deletion** (website + app). Source: https://developer.apple.com/support/offering-account-deletion-in-your-app |
| **4.2 minimum functionality** (high) | Native Home, one sign-in, app lock, open-in, Files, AirPrint, offline screen, iPad layout | May still be called a repackaged website; describe the native parts in the notes |
| **1.2 AI / user content** (medium-high) | Report (starts an e-mail), we approve and can turn off accounts, published contact | **Filtering**: only the AI model's own refusals. Ask the owner whether to add a filter. Check the report button is in the build |
| **2.3.10 other platforms** (medium, easy to fix) | - | TrivediAI's side menu shows **"Android app"** and **"Desktop app"** links, and My account says "Also an Android app". **Hide all of these in the iOS app** (the app's user agent contains `TrivediApp/`) |
| **3.1.1 payments** (low) | No prices, plans or buy links found in the sign-in pages, TrivediAI, Ledger Desk or PdfStudio screens | **Hide PdfStudio's "Try free for 7 days"** button (signed-out PdfStudio page) in the app: a trial suggests a paid product. My account has a "Store POS licenses" box for the owner's login only: hide it in the app too. Add no "buy" or "upgrade" wording |
| **4.3 duplicate** (medium) | - | The same developer has a PdfStudio app. Explain that Trivedi is the all-in-one app; consider whether both stay |
| **2.1 demo account** (certain if missing) | Plan in `reviewer-login.md` | Make it; AI computer on during review |
| **5.1.1(i) privacy policy** | https://trivedipos.com/trivedi-privacy | Use it in App Store Connect (not `/ai/privacy`), link it inside the app, and let the app open it inside (the app's link rules list `/ai/privacy` and `/pdfstudio-privacy` but not `/trivedi-privacy`) |
| **4.8 Sign in with Apple** | Own accounts only, no Google/Facebook sign-in | Nothing |

Guideline text: https://developer.apple.com/app-store/review/guidelines/
