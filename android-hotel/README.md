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
| `HotelAndroid.saveSession()` / `clearSession()` | `saveSession()` copies the Hotel Desk sign-in cookie (`hd_s`, 64 hex characters; it is HttpOnly so the app reads it from the web view's cookie jar, the page never sees it) into the app's private storage (SharedPreferences, private mode). `clearSession()` forgets it. At every start and resume the app puts it back into the web view's cookie if the cookie is gone, so staff stay signed in (the server still decides: its session lasts 14 days). **The password is never stored.** The page calls `saveSession()` after a successful sign-in and `clearSession()` on sign-out (or a 401 at startup). |
| `HotelAndroid.scanId()` | Opens Google's code scanner for the PDF417 barcode on the back of a US / Canadian driver license (PDF417 only). The answer comes back through `window.hotelAndroidScan` (below). |

Functions the page can define (the app calls them if they exist):

- `window.hotelAndroidScan(text, error)` - result of `scanId()`. On success `text` is the raw barcode text (AAMVA format) and `error` is `""`. If cancelled: `('', 'Cancelled')`; on a problem: `('', '<message>')`.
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
