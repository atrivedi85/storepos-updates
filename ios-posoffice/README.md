# Store POS Back Office for iPhone (`ios-posoffice/`): NOT released yet

The iPhone twin of `android-posoffice/`: the web Back Office (`https://trivedipos.com/pos/`, phone layout) inside a dark full-screen app.
Bundle id `com.trivedipos.posoffice`, name "Store POS Back Office" ("Back Office" under the icon), iOS 16 or newer, iPhone (an iPad runs it in iPhone size).

- Code: `Sources/` and `../ios-shared/` (web view, offline page, Keychain, downloads, share sheet). `project.yml` is turned into `PosOffice.xcodeproj` by XcodeGen.
- Built by `.github/workflows/ios.yml` (simulator build on pushes touching `ios-posoffice/**`; signed TestFlight upload only on `main` or by hand).
- Version: `version.txt`. Icon: `python3 ../ios-shared/gen_icon.py ../android-posoffice/play/icon-512.png Sources/Assets.xcassets/AppIcon.appiconset`.
- No website change was needed.

## How it works
- **Stays signed in:** the Trivedi account cookie `ld_s` is also kept in the iPhone Keychain and put back if the web view loses it. Sign out forgets it. The password is never stored.
  As on Android and in a browser, the page asks for the password once to unlock the store after the app has been fully closed.
- **What opens inside:** the Back Office, sign-in / sign-up, the privacy pages and Delete my account. "Sign out" returns to the sign-in. Everything else (other sites, other Trivedi apps, My account) opens in Safari.
- **Page contract:** the page sees `window.PosAndroid` (the name the website already knows) with `getVersion()` and `setAtTop(bool)` only.
- **Swipe from the left edge:** calls `window.posAndroidBack()` (closes a window or goes back to Today), like the Android Back button.
- **Pull down to refresh:** calls `window.boRefresh()`; reloads the page if that is not there.
- **Excel / CSV:** the file opens the iPhone share sheet (Save to Files, Mail...).
- **Print / PDF:** an iPhone web view ignores `window.print()`, so the app opens the iPhone print screen (printers, or share it as a PDF).
- **Hidden inside this app only:** the Notifications tile, links to downloads for other systems, and the website's top and bottom menus on the privacy and delete pages.
- User agent ends with ` StorePosOfficeIOS/<version>`. No internet or a server error shows `Sources/offline.html`.

## What the owner must do
1. App Store Connect > Apps > "+" > New App: iOS, name "Store POS Back Office", bundle id `com.trivedipos.posoffice`
   (if it is not listed, register it first at developer.apple.com > Identifiers), SKU `posoffice`.
2. After this folder is on `main`: GitHub > Actions > "iPhone / iPad apps" > Run workflow. The build appears in TestFlight. The Apple secrets are the ones the other apps use.
   Until step 1 is done, only this app's upload in that workflow fails; the others are not affected.
3. Try it on an iPhone (list below).
4. Fill in the store page from `listing/` (privacy URL https://trivedipos.com/posoffice-privacy, account deletion https://trivedipos.com/delete-account) and add screenshots.
5. Make the reviewer demo login (`listing/review-notes.md`, steps in `../android-posoffice/play/listing/reviewer-login.md`), then send for review.

## Not done
- **Notifications:** none of the iPhone apps has a working push setup (it needs an Apple push key, a Firebase iOS app and server changes). The tile is hidden.
- **Home-screen widget:** none (it needs a WidgetKit extension and a shared Keychain / App Group set up with Apple).
- **Screenshots** for the App Store.
- **Never run on an iPhone.** Try: sign in, close and reopen, sign out; pull to refresh on Today and in a long list; swipe back; change a price; Reports CSV and Print / PDF; More > Privacy policy and Delete my account, and the way back.
- Apple may refuse an app that is mostly a website (guideline 4.2). If so, the notifications or widget above are the natural additions.
