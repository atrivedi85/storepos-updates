# Store POS Back Office (Android phone app)

A phone app for the owner and managers: today's sales, sales history, best sellers, low stock, price and stock changes, reports and Members, with a home-screen widget and optional notifications.
It is the web Back Office (`trivedipos.com/pos`) inside a dark full-screen app. The web page shows a phone layout when the screen is narrower than 600 px (code in `source/app/index.html`, all rules under `body.bo-phone`, WEB mode only, so the register and tablet screens are not changed).

- App id `com.trivedipos.posoffice`, name "Store POS Back Office", version in `version.txt` (1.0.0). Same release key and secrets as Hotel Desk (`ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASS`, alias `storepos`). No new signing secret.
- Sign in with the Trivedi account. The sign-in cookie (`ld_s`) is kept in the app's private storage (never the password). The widget uses it too. Roles are the same as the website: Owner, Manager, Cashier, Reports only. A cashier sees counts only, money shows a dash.

## Build and publish
`.github/workflows/android-posoffice.yml` builds the APK and the Play bundle on every branch push (a test build). Only a push to `main` publishes them to the GitHub release `posoffice-android-latest` (`PosOffice.apk`, `PosOffice.aab`). There is no local Android SDK on the helper machine, so GitHub is where it is compiled. The widget maths test (`sh android-posoffice/test/run-widget-test.sh`) is plain Java and runs first.

## Page and app contract (`PosAndroid`)
The page may call only when it is a trusted `https://trivedipos.com/pos...` page: `getVersion()`, `getPushToken()`, `setAtTop(bool)` (pull to refresh only when the list is at the top), `saveBlob(base64, mime, name)` (Excel/PDF/CSV made in the page). The app calls `window.boRefresh()` (pull to refresh), `window.posAndroidBack()` (Back button; true when the page handled it) and `window.chAppToken(token)`.

## Widget
Small (up to 4 numbers) and medium (up to 8). Gear icon opens a checklist: which store (if several) and which numbers: today's sales total, number of sales, average sale, cash, card, refunds, yesterday's total, this week so far (from Sunday). Data comes from `GET /api/pos/widget` (numbers only, only stores this login owns, manages or has Reports for). **Freshness:** the store PC sends its daily totals once an hour (`sendTotals` in `source/app/main.js`), so the numbers are up to an hour old; the widget shows "store PC <time>".

## Notifications
Choose in the app (More > Notifications). All off except the end-of-day summary: low stock, large refund (owner-chosen amount), no-sale drawer opens, end-of-day summary. Server code: `cloud/src/pos-push.js`. It reuses the Hotel Desk Firebase sender and the Worker secret `HOTEL_FCM_KEY`.
Owner steps (once): in the existing Firebase project add an Android app `com.trivedipos.posoffice`, download its `google-services.json`, and save it as the GitHub secret `POSOFFICE_GOOGLE_SERVICES` (the file is never committed; `android-posoffice/app/google-services.json` is git-ignored). Without it the app builds and works, notifications stay off and nothing fails.
Low stock, no-sale and "largest refund" need the register to send `lowStock`, `noSale`, `maxRefund` in its daily totals (the server already accepts them); the current register does not yet.

## Play Store
The owner creates a new Play Console app "Store POS Back Office" (package `com.trivedipos.posoffice`) and accepts the declarations; upload `PosOffice.aab` from the release.
