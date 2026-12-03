# Hotel Desk for iPhone / iPad (`ios-hotel/`)  — NOT released yet

A small native Swift app that shows the online Hotel Desk (`https://trivedipos.com/hotel/`) full screen, the same idea as the Android app in `android-hotel/`.
Bundle id `com.trivedipos.hoteldesk`, name "Hotel Desk", iOS 16 or newer, iPhone and iPad.

- Code: `Sources/` (this app) and `../ios-shared/` (parts shared with PdfStudio: the web view, offline page, app lock, Keychain, downloads).
- There is no hand-made Xcode project. `project.yml` is turned into `HotelDesk.xcodeproj` by XcodeGen (`brew install xcodegen`, then `xcodegen generate` in this folder). The generated project is not committed.
- Built by `.github/workflows/ios.yml` (simulator build on every push touching `ios-hotel/**`, `ios-shared/**`; no signing). A signed TestFlight upload runs only if the Apple secrets exist (below).
- Version: `version.txt` (the TestFlight job uses it; the build number is the GitHub run number).
- App icon: `python3 ../ios-shared/gen_icon.py ../hotel/app/icon.png Sources/Assets.xcassets/AppIcon.appiconset` (needs Pillow). Only if the icon changes.
- Only `trivedipos.com` (and subdomains) opens inside. Other links open in Safari (or the phone/mail app for `tel:` / `mailto:`).
- If the page cannot load, or the server answers 5xx, `Sources/offline.html` is shown with a Try again link.
- Camera / photo library for `<input type=file accept=image/* capture>` is handled by the web view itself (texts in `project.yml`).
- `getUserMedia({video:true})` is allowed for trivedipos.com over https (video only; the microphone is always refused).
- User agent ends with ` HotelDeskIOS/<version>`.
- File downloads from normal links open the iPhone share sheet (Save to Files). `blob:` downloads and the page's Print button are not supported, same as Android.

## Contract for the web app (JavaScript)

Inside the app the page has `window.HotelIOS` with the SAME calls as `window.HotelAndroid` (see `android-hotel/README.md`). The web page uses `appBridge()` (in `hotel/app/app.js`),
which returns `window.HotelAndroid || window.HotelIOS`. Only pages under `https://trivedipos.com/hotel` get the object (it is not even defined elsewhere, and the app ignores messages from other pages).

| Call | iOS behaviour |
| --- | --- |
| `getVersion()`, `biometricStatus()`, `getAppLock()` | Plain synchronous values. The app puts them into the page before it loads (and refreshes them each time the app comes to the front). `biometricStatus()` is `ok` (Face ID / Touch ID / passcode usable), `none` (no passcode set), `unavailable`. |
| `setAppLock(bool)` | Saved in the app. When on: the app starts locked and locks again after more than 2 minutes in the background. A dark cover ("Hotel Desk is locked" + Unlock) hides the page, also in the app-switcher picture. Uses `LocalAuthentication` (`deviceOwnerAuthentication`: Face ID/Touch ID, falls back to the passcode). |
| `saveSession()` / `clearSession()` | `saveSession()` reads the `hd_s` cookie (64 hex characters, HttpOnly) from the web view's cookie store and keeps it in the iPhone Keychain (this device only). `clearSession()` deletes it. At every launch, if the web view has no `hd_s`, the app puts it back. The password is never stored. |
| `scanId()` | Opens a full-screen camera scanner for the PDF417 barcode on the back of a driver license (VisionKit `DataScannerViewController`, or AVFoundation when VisionKit is not available). Answer comes back through `window.hotelAndroidScan(text, "")`, or `("", "Cancelled")` / `("", "<message>")`. |

Not used on iOS: `window.hotelAndroidBack()` (iPhones have no Back button; swiping from the left edge goes back in the web view's history).

## Build and test on a Mac (owner or helper)

1. `brew install xcodegen`, then in `ios-hotel/`: `xcodegen generate`, then open `HotelDesk.xcodeproj` in Xcode and press Run (an iPhone simulator or your own iPhone).
2. The simulator has no camera, so the ID scanner and Face ID can only be tried on a real iPhone.

## Getting it onto iPhones (TestFlight) — steps for the owner

You need an Apple Developer account (99 USD / year, developer.apple.com). Do this once:

1. In App Store Connect (appstoreconnect.apple.com) > Apps > "+" > New App: name "Hotel Desk", bundle id `com.trivedipos.hoteldesk` (register the bundle id first under Certificates, Identifiers & Profiles > Identifiers), SKU anything.
   Do the same for PdfStudio (`com.trivedipos.pdfstudio`).
2. On a Mac: Certificates, Identifiers & Profiles > Certificates > "+" > **Apple Distribution**. Follow the steps (Keychain Access makes the request file). Download the `.cer`, double-click it, then in Keychain Access
   right-click the certificate > Export > `.p12` with a password.
3. Profiles > "+" > **App Store Connect** (distribution) > pick the app id > pick the certificate. Name it e.g. "Hotel Desk AppStore". Download the `.mobileprovision`. Do the same for PdfStudio.
4. App Store Connect > Users and Access > Integrations > App Store Connect API > "+" key (role App Manager). Download the `.p8` (only once!), note the Key ID and the Issuer ID.
5. On the Mac, turn each file into one line of text: `base64 -i file | pbcopy` (for the `.p12`, the two `.mobileprovision` files and the `.p8`).
6. GitHub > this repo > Settings > Secrets and variables > Actions > New repository secret, one each:
   `APPLE_CERT_P12_B64` (the .p12), `APPLE_CERT_PASSWORD` (its password), `APPLE_PROFILE_HOTEL_B64`, `APPLE_PROFILE_PDF_B64`, `APPLE_TEAM_ID` (10 characters, shown top-right at developer.apple.com > Membership),
   `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8_B64`.
7. GitHub > Actions > "iPhone / iPad apps" > Run workflow (on `main`). When it is green, the builds appear in App Store Connect > TestFlight after a few minutes. Add yourself/staff as testers and install the TestFlight app on the iPhone.
   Never put these files or values in the repo or in a chat.
Without all eight secrets the TestFlight job is simply skipped.

## What is uncertain / not tested

Nobody has run this on a device yet (it was written without Xcode; only the CI simulator build was checked). First things to try on a real iPhone: sign in and stay signed in after closing the app, the lock, scanning a license, taking an ID photo.
