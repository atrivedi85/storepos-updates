# "Trivedi" for iPhone / iPad: Ledger Desk, PdfStudio and TrivediAI in one app (`ios-suite/`) — NOT released

Bundle id `com.trivedipos.suite`, version in `version.txt`, iOS 16.4+ (Ledger Desk needs it), iPhone and iPad. Only these three apps: no Hotel Desk, Store POS or Back Office.
Look and words follow the Android app (`android-suite/`, DESIGN section of its README): change both together.

## Code

| File | What |
| --- | --- |
| `Sources/Logic.swift` | the rules (tested): which apps show, one-app shortcut, links inside vs Safari, file names, greeting, "open in" |
| `Sources/AppModel.swift` | screens, sign-in, switching, links, files, app lock, made-up demo screens (debug builds only) |
| `Sources/WebPane.swift` | one web view: downloads, camera / mic permission, alerts, preview windows, offline |
| `ShareExtension/`, `Shared/ShareInbox.swift`, `project-share.yml` | "Share into Trivedi" from other apps (see below) |
| `UITests/`, `e2e/` | screen tests, and the copy of the website they sign in to |
| `Sources/Access.swift` | `/api/my-access`, sign-in cookies (kept in the Keychain, never the password), sign out |
| `Sources/HomeView.swift`, `RootView.swift`, `Theme.swift` | the app's own screens and look |
| `Resources/shim.js` | helper put into the website's pages (printing, PdfStudio calls, files into TrivediAI, buttons under answers, the back swipe) |
| `TRIVEDIAI-PARITY.md`, `appstore/` | what matches the old app; App Store listing drafts and review risks |

Look (same as the Android app): no bar of the app's own over Ledger Desk, PdfStudio or TrivediAI (the page leads). On iPhone, Home has a
standard tab bar; inside an app there is only a slim **Apps** row under the page (Home, the apps, Account and settings), so there are never two
bottom bars. iPad has a rail on the left. Home: date, greeting, the three apps as equal rows, shortcuts (Ask TrivediAI, Scan to PDF, Scan a
receipt), account button. Ledger Desk, TrivediAI and the sign-in card know they are in the app (`?inapp=1`, `TrivediApp/<version>`,
`window.trivediApp`) and are not restyled. `shim.js` (`SKIN`) only hides download links and PdfStudio's free-trial offer (App Store rules),
and hides website headers on the account and privacy pages.

The neutral "Sign in to Trivedi" card (branch `unified-signin`) keeps the address `/signin`, so nothing changes here when it goes live.

Sign-in: the website's `/signin` page. Its web view then becomes Ledger Desk's, so the books it unlocked stay unlocked. After iOS closes the app,
Ledger Desk asks for the password once again (the books' key lives only in the open page), as on Android.
If the sign-in runs out while a tool is open, the sign-in page comes up and signing in returns to that tool.
Downloads go to the app's own folder, visible in the Files app as "Trivedi". They stay after Sign out.

A swipe from the left edge inside a tool asks the page to close what is on top (`window.trivediAI.back()`, `window.ledgerDesk.back()`,
PdfStudio's hook); with nothing to close it goes back a page, and with no page to go back to, Home. VoiceOver's two-finger "Z" does
the same. Same rule as the Android Back button.

## Share into Trivedi (Share Extension)

From another app's Share button: words, a web link, or up to 8 photos / files (25 MB). The extension keeps them in the App Group
and says "Ready. Now open Trivedi"; the app puts them into a new TrivediAI chat when it comes to the front (one PDF or picture:
it asks PdfStudio or TrivediAI). An iPhone extension may not open its app by itself, so that one extra tap stays.

It is built and tested in CI (`project-share.yml`) but is **not** in the App Store build until Apple's side exists. The owner, on
developer.apple.com > Account > Certificates, Identifiers & Profiles > Identifiers:

1. "+" > **App Groups** > Continue. Description `Trivedi shared`, identifier `group.com.trivedipos.suite`. Register.
2. "+" > **App IDs** > App. Description `Trivedi`, Bundle ID (Explicit) `com.trivedipos.suite`. Tick **App Groups**. Register.
   Open it again > App Groups > **Configure** > tick `Trivedi shared` > Save.
3. The same again for the extension: description `Trivedi Share`, Bundle ID `com.trivedipos.suite.share`, **App Groups**, same group.
4. No profiles or certificates by hand: Apple makes them while signing (the same App Store Connect key as the other apps).
5. GitHub > Settings > Secrets and variables > Actions > **Variables**: add `IOS_SUITE_SHARE` = `yes` (beside
   `IOS_SUITE_TESTFLIGHT`). Without it, TestFlight gets the app as before, without the extension.

Not tried: signing for real with Apple (needs the steps above). Check the first TestFlight build: Share a photo from Photos to Trivedi.

## Notices when a picture, video, ad or document is ready (not built)

The Android app has no push either: while something is unfinished its own phone asks the website every 15 minutes and shows a
notice. iOS does not let an app do that on a timer (background refresh runs when iOS likes, often hours later, never after the app
is swiped away), so the iPhone app has no such notice. Doing it properly needs, in this order:

1. Owner: developer.apple.com > Keys > "+" > tick **Apple Push Notifications service (APNs)**, download the `.p8` once; and tick
   **Push Notifications** on the `com.trivedipos.suite` App ID. Put the key, its Key ID and the Team ID into Cloudflare secrets
   (never into the repo).
2. Website: an address where the signed-in app registers its push token (removed at sign-out and account deletion); when the AI
   computer reports a job finished, the Worker sends one push with no chat words in it.
3. App: ask permission the first time something is being made; open TrivediAI when the notice is tapped.
4. Paperwork: add Device ID / push token to App Privacy and the privacy page.

## Build and test

`ios.yml` (matrix `ios-suite`): the usual simulator build, then `ci.sh`: a Release build is checked for test-only words; unit and
web-view tests; **screen tests** (`UITests/`) with the app signed in to a copy of the website running on the build Mac
(`e2e/server.mjs`: the real website and PdfStudio code, made-up people, nothing reaches the live site), on a 6.9" iPhone and a
13" iPad; then pictures of made-up screens. Pictures are in the artifact `suite-ios-screenshots` and, on the branch
`suite-ios-e2e` only, on the branch `suite-ios-e2e-shots`. Nothing is signed with Apple or uploaded.

A Debug build can be pointed at that copy with the environment `TRIVEDI_TEST_BASE=https://localhost` (only that value). A Release
build always uses trivedipos.com.

On a Mac: `brew install xcodegen`, `cd ios-suite && xcodegen generate` (with the Share Extension:
`xcodegen generate --spec project-share.yml`), open `Trivedi.xcodeproj`. Pictures: `python3 gen_icons.py`.
Demo screens (debug builds): launch argument `-demo home|off|one|profile|ledger|pdf|ai|saved|offline|signin|quickask|quickscan|quickreceipt`. The demo pages are the
website's real styles around made-up words (copied from the Android app's demo pages; refresh them if the website's look changes).

## Only a real iPhone or iPad can show

Camera (scanner, "take a photo") and the two permission questions; speaking (iPhone voice typing, or recording for the AI
computer), Listen (sound); Face ID lock; AirPrint to a printer; downloads from the real site's Ledger Desk (Excel, CSV, backup,
receipt photos, recovery code), charts and documents from TrivediAI; "Open page" on a real answer; keyboard over boxes and bottom
bars; scroll bounce; large PDFs; turning sideways; sign-in kept after the phone restarts; sharing from Photos, Safari and Mail.
(Notes from the website checks: `WEBKIT-NOTES.md` on branch `qa-webkit`.) The web view sits inside the safe area; keep it that
way, or give every page `viewport-fit=cover` handling first. PdfStudio stays upright on an iPhone until its page keeps the phone
layout sideways.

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
