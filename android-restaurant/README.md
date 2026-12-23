# Restaurant Desk tablet app (Android)

A small app for the restaurant's Android tablets. The restaurant PC runs Restaurant Desk (`../restaurant/`). A tablet with this app is either a **Server tablet** (take orders at the table) or a **Kitchen screen** (show the orders to cook). It shows the PC's own screens, full screen; no orders or menus are stored in the app.

App id `com.trivedipos.restaurant.tablet`, Android 7 or newer, version in `version.txt`. Plain Java, no outside libraries, no notifications, no tracking. Not on Google Play. A test download is published only on purpose, see `restaurant/OUR-COPY.md`.

## How staff use it
1. Open the app. It looks for the restaurant PC on the Wi-Fi. Tap the PC when it shows up, or type its address (like 192.168.1.20).
2. Tap **Server tablet** or **Kitchen screen**. The tablet remembers both. From then on the app opens straight to that screen, stays signed in, and the tablet does not go to sleep.
3. PC switched off or Wi-Fi gone? The tablet says "Cannot reach the restaurant PC" and keeps trying by itself.
4. To change something: **press and hold the top left corner for 3 seconds** (or tap Settings on the "Cannot reach" page). There: switch between server and kitchen, change PC, load the screen again, app version.

If the PC is not found: PC on and Restaurant Desk open, tablet on the same Wi-Fi (not the guest Wi-Fi), and on the PC Settings > Network & internet > your network > **Private**.

Good to do once: in the router, give the PC a fixed ("reserved") address. When the address changes the app finds the PC again by itself, but the page keeps its sign-in per address, so staff must type their PIN again.

## How it works
- `TabletLogic.java`: every decision, plain Java, tested: which addresses are allowed, is it really Restaurant Desk, which PC to choose, how often to retry, when to reload, what may be loaded.
- `PcFinder.java`: hears the PC's announcement (mDNS `_http._tcp`, name "Restaurant Desk", notes `kds_port` and `server_app_port`; sent by `startMdns` in `restaurant/main/index.ts`).
- `PcCheck.java`: asks `GET /api/health` on each port. Only a PC whose answer says `"service":"Restaurant Desk ..."` is used. If the product name changes in `restaurant/shared/our-build.ts`, change `PRODUCT` in `TabletLogic.java` too.
- `MainActivity.java`: the screens and the web view.
- While a screen is open the PC is asked every 10 seconds. After 2 misses the "Cannot reach" page comes up; the PC is then asked every 2 to 5 seconds, and the Wi-Fi is searched again now and then in case the PC has a new address. With exactly one Restaurant Desk found, the app goes there by itself; with more than one it asks a person.
- When the PC is back the screen is loaded once more. One exception: a server tablet whose page was open and whose PC is the same (same address, same version) keeps its page, because an order that is not sent yet lives only in the page and would be lost.

## Safety
- Only addresses inside a local network are accepted (10.x, 172.16-31.x, 192.168.x, 169.254.x, names ending in .local). Plain http is allowed for that reason only. Nothing is loaded from anywhere but the saved PC; a tapped https link opens in the browser, everything else is stopped.
- No bridge between page and app, no file access, https errors are not skipped, no backup of the app's data.
- The announcement and the health answer are not secret, so another device on the same Wi-Fi could pretend to be the PC. Keep guests on a separate guest Wi-Fi.

Permissions (none of them shows a question): INTERNET (talk to the PC), ACCESS_NETWORK_STATE (is the tablet on Wi-Fi; use the Wi-Fi even when it has no internet), ACCESS_WIFI_STATE and CHANGE_WIFI_MULTICAST_STATE (hear the PC's announcement, only while searching).

**Moving to targetSdk 37:** the app targets 36, where Android asks nothing for the local network. An app that targets 37 must declare and ask for `ACCESS_LOCAL_NETWORK` ("nearby devices") on Android 17, or it cannot reach the PC at all. Add that question, with a sentence why, before raising targetSdk.

## Build and test
- `.github/workflows/android-restaurant.yml` runs on every push that touches this folder: the logic test, the signed app (same key as our other apps: `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASS`; debug key when they are missing), then the tablet test. App file: artifact `RestaurantDesk-tablet` of the run. Pictures: artifact `tablet-test`. Both are also on the throw-away branch `ci-restaurant-tablet` (overwritten every time).
- Logic test on any PC with Java: `sh android-restaurant/test/run-logic-test.sh`
- `test/emulator_test.py` uses the app on an Android 14 tablet emulator with the real server and its made-up sample cafe: first start, wrong address, both screens, both directions, PC silent, PC program closed and opened, new address.
- The emulator's network carries no announcements from outside. `fakepc/` is a test helper that announces "Restaurant Desk" from inside the emulator and passes everything on to the real server. It is not part of the app. The search still has to be tried once on a real tablet with the real PC.
- Icons: `gen_icons.py` (from `../restaurant/assets/logo.svg`).
- New version: raise `version.txt`.
