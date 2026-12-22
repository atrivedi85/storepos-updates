# "Trivedi" for iPhone / iPad: Ledger Desk, PdfStudio and TrivediAI in one app (`ios-suite/`) — NOT released

Bundle id `com.trivedipos.suite`, version in `version.txt`, iOS 16+, iPhone and iPad. Only these three apps: no Hotel Desk, Store POS or Back Office.
Look and words follow the Android app (`android-suite/`, DESIGN section of its README): change both together.

## Code

| File | What |
| --- | --- |
| `Sources/Logic.swift` | the rules (tested): which apps show, one-app shortcut, links inside vs Safari, file names, greeting, "open in" |
| `Sources/AppModel.swift` | screens, sign-in, switching, links, files, app lock, made-up demo screens (debug builds only) |
| `Sources/WebPane.swift` | one web view: downloads, camera / mic permission, alerts, preview windows, offline |
| `Sources/Access.swift` | `/api/my-access`, sign-in cookies (kept in the Keychain, never the password), sign out |
| `Sources/HomeView.swift`, `RootView.swift`, `Theme.swift` | the app's own screens and look |
| `Resources/shim.js` | helper put into the website's pages (printing, PdfStudio calls, files into TrivediAI, buttons under answers) |
| `TRIVEDIAI-PARITY.md`, `appstore/` | what matches the old app; App Store listing drafts and review risks |

Look: no bar of the app's own over Ledger Desk, PdfStudio or TrivediAI (the page's header leads); one standard tab bar (a rail on iPad);
Home has the date, a greeting, the three apps as equal rows, two shortcuts (Ask TrivediAI, Scan to PDF) and the account button. Inside the
app `shim.js` (`SKIN`, the same list as Android's) moves Ledger Desk's and PdfStudio's own bottom tabs to the top and restyles the sign-in
page as "Trivedi". Download links for other platforms and PdfStudio's free-trial offer are hidden (App Store rules). The app links
https://trivedipos.com/trivedi-privacy (branch `trivedi-suite-store`: **merge it before release**). Pages also get `?inapp=1`, `TrivediApp/<version>` in the user agent and `window.trivediApp`. A sign-in always ends on Home.

The neutral "Sign in to Trivedi" card (branch `unified-signin`) keeps the address `/signin`, so nothing changes here when it goes live.

Sign-in: the website's `/signin` page. Its web view then becomes Ledger Desk's, so the books it unlocked stay unlocked. After iOS closes the app,
Ledger Desk asks for the password once again (the books' key lives only in the open page), as on Android.
Downloads go to the app's own folder, visible in the Files app as "Trivedi". They stay after Sign out.

## Build and test

`ios.yml` (matrix `ios-suite`): simulator build, then `ci.sh` (XCTest on a simulator, screenshots of made-up screens at 1320x2868 and
2064x2752; artifact `suite-ios-screenshots`, and a `SCREENSHOTS_TREE=` line in the log of branch builds). Nothing is signed or uploaded.
On a Mac: `brew install xcodegen`, `cd ios-suite && xcodegen generate`, open `Trivedi.xcodeproj`. Pictures: `python3 gen_icons.py`.
Demo screens (debug builds): launch argument `-demo home|off|one|profile|ledger|pdf|ai|saved|offline|signin|quickask|quickscan`. The three demo pages are
the website's real stylesheets around made-up words (copied from the Android app's demo pages; refresh them if the website's look changes).

## Steps still to do (owner / main session)

1. developer.apple.com > Identifiers > "+" > App IDs > App: register `com.trivedipos.suite`.
2. App Store Connect > Apps > "+" New App: iOS, name "Trivedi" (if taken, see `appstore/README.md`), that bundle id, SKU `trivedi-suite`.
3. Merge to `main` when the owner says so. Then GitHub > Settings > Secrets and variables > Actions > **Variables**: add
   `IOS_SUITE_TESTFLIGHT` = `yes`. Without it the upload steps for this app are skipped. Then run "iPhone / iPad apps" (or push).
4. TestFlight: add testers; try on a real iPhone and iPad: sign in with two-step, Trust this device, all three apps, mic, camera, Listen,
   downloads, printing, "Open in Trivedi", app lock.
5. Website: merge `trivedi-suite-store` (the privacy page), and add an in-account "Delete my account" button (see `appstore/README.md`, risks).
6. Listing: paste `appstore/` texts; screenshots iPhone 6.9" 1320x2868 and iPad 13" 2064x2752 (made-up data; the CI ones can be used
   once they show what the owner wants); create the demo login with made-up data and type it into App Store Connect.
7. **The owner** clicks Save on App Privacy and Age Rating, and does the final Submit. Nobody else submits.

## Not tested

No real device. No signed-in session. Camera, microphone, speaking, AirPrint, Face ID, and opening files from other apps need a real iPhone.
