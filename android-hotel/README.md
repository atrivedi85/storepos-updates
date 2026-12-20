# Hotel Desk for Android (`android-hotel/`)

A small Android app (plain Java) that shows the online Hotel Desk (`https://trivedipos.com/hotel/`) full screen, so staff can install it
on their phones instead of using Chrome. It adds what a web page cannot do alone: stay signed in, fingerprint / face / PIN lock,
a barcode scanner for the back of a driver license, the camera for ID photos, and the Back button.

- Package: `com.trivedipos.hoteldesk`, name "Hotel Desk". Separate from the Store POS app (`android/`) and PdfStudio (`android-pdfstudio/`).
- Built by `.github/workflows/android-hotel.yml` whenever `android-hotel/**` changes on `main` (or run it by hand). Version name comes from
  `android-hotel/version.txt` (raise it for a new release); the version code is the GitHub run number.
  Result: GitHub release `hoteldesk-android-latest` -> `HotelDesk.apk` (install), `HotelDesk.aab` (Google Play), `hoteldesk-android-build.json`.
- Staff download it at **https://trivedipos.com/hotel/app** (the website streams the APK from that release; `/hotel/app/latest.json` says the version).
  The same link is on the Hotel Desk sign-in page and in the user menu (hidden inside the app). On Android they must allow "install unknown apps" for their browser once.
- Signed with the same key as the other apps (GitHub secrets `ANDROID_KEYSTORE_B64` / `ANDROID_KEYSTORE_PASS`, alias `storepos`). Without them the build is signed with a debug key.
  The key is never in this repo.
- On a build failure the log is pushed to the branch `ci-logs-hotel`.
- If the page cannot load (or the server answers 5xx) the app shows `assets/offline.html` with a Try again button.
- Only `https://trivedipos.com` (and subdomains) opens inside the app; every other link opens in the phone's browser.
- Launcher icons come from `hotel/app/icon.png` through `gen_icons.py` (needs Python + Pillow; run from this folder). Only re-run if the icon changes.
- A page input with `capture=` ("Take a photo") opens the camera app straight away (no Camera / Files chooser, since 1.0.1); an input without it opens the file picker.
- Only one library is added: Google's code scanner (`com.google.android.gms:play-services-code-scanner`). The scanner screen lives in Google Play services.
  `android.useAndroidX=true` is set because that library brings AndroidX along. The app's own code uses only the Android framework (the lock is the framework `BiometricPrompt`, like PdfStudio).
- Not supported inside the app (same as the browser limits of a web view): saving CSV files from Reports (they are `blob:` downloads) and printing with the page's Print button.

## Contract for the web app (JavaScript)

Inside the app, the page has an object `window.HotelAndroid`, and the user agent ends with ` HotelDeskAndroid/<version>`.
Test with `typeof window.HotelAndroid !== 'undefined'`. **Only pages under `https://trivedipos.com/hotel` may use the object** (anything else gets nothing / false).

| Call | What it does |
| --- | --- |
| `HotelAndroid.getVersion()` | App version text. |
| `HotelAndroid.biometricStatus()` | `"ok"` (fingerprint / face / phone PIN can be used), `"none"` (the phone has no screen lock set up), `"unavailable"`. |
| `HotelAndroid.setAppLock(bool)` / `getAppLock()` | Turn the app lock on/off / read it. `getAppLock()` is false if the phone no longer has a screen lock, so nobody is locked out. Off by default. |
| `HotelAndroid.saveSession()` / `clearSession()` | `saveSession()` copies the Hotel Desk sign-in cookie (`hd_s`, 64 hex characters; it is HttpOnly so the app reads it from the web view's cookie jar, the page never sees it) into the app's private storage (SharedPreferences, private mode). `clearSession()` forgets it. At every start and resume the app puts it back into the web view's cookie if the cookie is gone, so staff stay signed in (the server still decides: its session lasts 14 days). Since Dec 8, 2026 the Trivedi account cookie `ld_s` (Path=/, 30 days) is kept and put back the same way, so Ledger Desk / PdfStudio from the Apps button stay signed in; the page also calls `saveSession()` each time Hotel Desk opens. **The password is never stored.** The page calls `saveSession()` after a successful sign-in and `clearSession()` on sign-out (or a 401 at startup). |
| `HotelAndroid.scanId()` | Opens Google's code scanner for the PDF417 barcode on the back of a US / Canadian driver license (PDF417 only). The answer comes back through `window.hotelAndroidScan` (below). |

| `HotelAndroid.cardSale(json)` `cardRefund` `cardVoid` `cardTest` `cardBatch` `cardCancel` `cardLookup` | Card terminal (PAX A35 on the same Wi-Fi, POSLink over TCP, `PaxLink.java`). `json` is text like `{"ecr":"H1abc12","ip":"192.168.1.50","port":10009,"version":"1.28","timeoutSec":300,"cents":1500,"tranNo":""}` (the server makes it; `tranNo` is for a void). The call returns at once; the answer comes back through `window.hotelCardResult(text)`. A money request is never sent twice; a lost answer is looked up by the ECR reference and otherwise reported as `unknown`. `typeof HotelAndroid.cardSale !== 'undefined'` says the app can do it. Trusted pages only. |

| `HotelAndroid.kioskMode(on, pin)` | Tablet check-in kiosk (Dec 20 2026, NOT released). `on = true` keeps the screen on; with `pin = true` it also pins the app (`startLockTask`: Android asks once to confirm, and the Home / Recents buttons stop working until `kioskMode(false, false)`). The page calls it when staff start the kiosk (and again after an app restart while it runs) and when a manager PIN ends it. A tablet that refuses pinning still runs the kiosk. Not tested on a real tablet yet: check that the ID scanner and the camera still open while pinned (if not, the setting `hd_kiosk_pin` = `0` in the page's localStorage turns pinning off). Trusted pages only. |

Functions the page can define (the app calls them if they exist):

- `window.hotelAndroidScan(text, error)` - result of `scanId()`. On success `text` is the raw barcode text (AAMVA format) and `error` is `""`. If cancelled: `('', 'Cancelled')`; on a problem: `('', '<message>')`.
- `window.hotelCardResult(text)` - answer of a card call. `text` is JSON: `{"ecr","op","result":{status,message,approvedCents,brand,last4,entry,authCode,tranNo,...}}`. `status` is approved, partial, declined, cancelled, unknown or error (test, batch, cancel: ok). Only these fields: never a card number, track data or PIN. `cardCancel` also answers, the page ignores it (the waiting sale answers itself).
- `window.hotelAndroidBack()` - called when the Back button is pressed. Return `true` if the page handled it (closed a window, went to Home); otherwise the app goes back in history and closes at the first page.

App lock: when on, the app starts locked and locks again after more than 2 minutes in the background (not while the camera, file picker or scanner it opened is on top, up to 5 minutes).
A dark cover ("Hotel Desk is locked" + Unlock) hides the page, also in the recent-apps picture. Android 11+: `BiometricPrompt` with fingerprint/face or the phone PIN;
Android 10: device credential allowed; Android 9: a "Use phone PIN" button; older: the phone's own confirm-PIN screen. Needs `USE_BIOMETRIC` (in the manifest).

Other notes:
- `<input type="file" accept="image/*" capture>` works (camera, with permission) and so does choosing a picture. This is how ID photos are taken.
- `getUserMedia({video:true})` works (camera permission is asked). Only video is granted, never the microphone.
- The app keeps the status/navigation bars dark and pads the page itself.

## The web side (`hotel/app/phone.js`)

Inside the app (or when chosen on a phone-size screen) Hotel Desk shows simple **Phone** screens: AI Check-in, Walk-in, Check out, Scan ID, Arrivals, In house, Find guest, Ask.
"Full Hotel Desk" (menu) switches to the normal screens; the choice is remembered in the browser's localStorage (`hd_screen` = `phone` or `full`). Details in `hotel/README.md`.

## Card terminal (`PaxLink.java`, added Dec 2, 2026, NOT released)

`PaxLink.java` is plain Java (no Android classes) and the twin of `terminal/poslink.js`: STX/ETX/LRC framing, ACK/NAK, request never sent twice, Cancel (A14) on a new connection, up to 3 R02 look-ups by ECR reference, else `unknown`; one request at a time per terminal; the same ECR reference gives the same answer. `MainActivity.Bridge.card*` runs it on a background thread and returns the safe fields through `window.hotelCardResult`. The terminal's IP comes from Hotel Desk (Setup > Card Terminal); the app has no setting of its own. No new permission is needed (INTERNET is there; the terminal must be on the same Wi-Fi). Test without a phone: `sh android-hotel/test/run-paxlink-test.sh` (compiles it and runs 23 checks against `terminal/test/mock-pax-terminal.js`). The Android build itself (`android-hotel.yml`) was NOT run for this change: the bridge code in MainActivity.java was only syntax-checked.

## Kiosk (`hotel/app/kiosk.js`, Dec 20 2026, NOT live)

In kiosk mode the page shows only the guest check-in screens. Back does nothing (`hotelAndroidBack` returns true). Leaving needs a manager PIN. The ID scanner (`scanId`) and card terminal (`cardSale`, answers go to the signed-in desk session) are the same calls the desk uses. Details: `hotel/README.md` > Tablet check-in kiosk.
