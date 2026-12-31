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
| `Resources/shim.js` | helper put into the website's pages (printing, PdfStudio calls, files into TrivediAI, buttons under answers, the back swipe, TrivediAI's own tabs) |
| `TRIVEDIAI-PARITY.md`, `appstore/` | what matches the old app; App Store listing drafts and review risks |

Look (same as the Android app): no bar of the app's own over Ledger Desk, PdfStudio or TrivediAI (the page leads). On iPhone, Home has a
standard tab bar; inside an app there is only a slim **Apps** row under the page (Home, the apps, Account and settings), so there are never two
bottom bars. TrivediAI's page has its own tabs on a phone: it says so with `window.trivediApp.pageTabs(true)` and shows an **Apps** button at
their end (`window.trivediApp.showApps()` opens the same list as a sheet), and the app's row goes away. The row stays or comes back when the
page does not say so (older website), its tabs are gone for 1.2 seconds, another page without tabs loads, or the app's offline screen is up.
**iPhone Duo** (Dec 31 2026): the layout follows the room, never the kind of device or how it is turned (`Logic.frame`, `Logic.pageScale`). Opened: the rail on the
left both ways up. Held sideways (951 x 669 points, 84 at the right for the clock) Ledger Desk and TrivediAI get their computer layout: the page is 864 wide, drawn
at about 92%. Held upright (669 x 951) there is no room for that: normal letters, the phone pages, still with the rail. PdfStudio keeps the touch layout it has in every
app. Closed, or half of the open screen: the bottom row, as on every iPhone. Only apps built with Xcode 27.1+ get the whole screen (`ios-ci/pick-xcode.sh`).
Rules: `Logic.pageHasApps` / `appsRowShown` and `PageTabs`. The row sits under the page, not over it, so `--app-bottom-inset` is not used here. iPad has a rail on the left. Home: date, greeting, the three apps as equal rows, shortcuts (Ask TrivediAI, Scan to PDF, Scan a
receipt), account button. Ledger Desk, TrivediAI and the sign-in card know they are in the app (`?inapp=1`, `TrivediApp/<version>`,
`window.trivediApp`) and are not restyled. `shim.js` (`SKIN`) only hides download links and PdfStudio's free-trial offer (App Store rules),
moves PdfStudio's own bottom tabs to the top, and hides website headers on the account and privacy pages.

The neutral "Sign in to Trivedi" card (branch `unified-signin`) keeps the address `/signin`, so nothing changes here when it goes live.

Sign-in: the website's `/signin` page. Its web view then becomes Ledger Desk's, so the books it unlocked stay unlocked. After iOS closes the app,
Ledger Desk asks for the password once again (the books' key lives only in the open page), as on Android.
Downloads go to the app's own folder, visible in the Files app as "Trivedi". They stay after Sign out.

A swipe from the left edge inside a tool asks the page to close what is on top (`window.trivediAI.back()`, `window.ledgerDesk.back()`,
PdfStudio's hook); with nothing to close it goes back a page. Same rule as the Android Back button.

## Build and test

`ios.yml` (matrix `ios-suite`): simulator build, then `ci.sh` (XCTest on a simulator, screenshots of made-up screens at 1320x2868 and
2064x2752; artifact `suite-ios-screenshots`, and a `SCREENSHOTS_TREE=` line in the log of branch builds). Nothing is signed or uploaded.
On test branches the job `duo` runs `duo-ci.sh`: the app on the iPhone Duo simulator, opened, closed and turned in use, with this branch's real website and made-up books
(`demo-server.mjs`, on that Mac only). `ios-ci/fold.m` folds the simulator with a private message, so a new Xcode may break it: it never runs on `main`.
Keep test helpers in `ios-ci/`, not `ios-shared/`: everything in there is built into the apps.
On a Mac: `brew install xcodegen`, `cd ios-suite && xcodegen generate`, open `Trivedi.xcodeproj`. Pictures: `python3 gen_icons.py`.
Demo screens (debug builds): launch argument `-demo home|off|one|profile|ledger|pdf|ai|aitabs|aitabs-apps|aitabs-offline|saved|offline|signin|quickask|quickscan|quickreceipt`. The demo pages are the
website's real styles around made-up words (copied from the Android app's demo pages; refresh them if the website's look changes).

## Steps still to do (owner / main session)

1. developer.apple.com > Identifiers > "+" > App IDs > App: register `com.trivedipos.suite`.
2. App Store Connect > Apps > "+" New App: iOS, name "Trivedi" (if taken, see `appstore/README.md`), that bundle id, SKU `trivedi-suite`.
3. Merge to `main` when the owner says so. Then GitHub > Settings > Secrets and variables > Actions > **Variables**: add
   `IOS_SUITE_TESTFLIGHT` = `yes`. Without it the upload steps for this app are skipped. Then run "iPhone / iPad apps" (or push).
4. TestFlight: add testers; try on a real iPhone and iPad: sign in with two-step, Trust this device, all three apps, mic, camera, Listen,
   downloads, printing, "Open in Trivedi", app lock.
5. Check "Delete my account" in the app on a real iPhone (it is live on the website; risks in `appstore/store-guideline-risks.md`).
6. Listing: paste `appstore/` texts; screenshots iPhone 6.9" 1320x2868 and iPad 13" 2064x2752 (made-up data; the CI ones can be used
   once they show what the owner wants); create the demo login with made-up data and type it into App Store Connect.
7. **The owner** clicks Save on App Privacy and Age Rating, and does the final Submit. Nobody else submits.

## Not tested

No real device. No signed-in session. Camera, microphone, speaking, AirPrint, Face ID, and opening files from other apps need a real iPhone.
