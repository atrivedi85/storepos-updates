# Store POS for iPad (`ios-storepos/`): NOT released yet

A native Swift app that runs the same Store POS screens as Windows and Android (`source/app/`: `index.html` + `android-shim.js` + `web-shim.js`) full screen on an iPad or iPhone (iPhone since Dec 10, 2026: phone layout in `index.html`, "@media (max-width:600px)"; iPhone is upright only).
Bundle id `com.storeposapp.pos` (same as the Android package), name "Store POS", iOS 16+. Built and checked by `.github/workflows/ios.yml` (iOS Simulator build on every push).

- **Code:** `Sources/`. `POSViewController.swift` has the web view, the bridge, printing and files. `POSDatabase.swift` is SQLite. `WebFiles.swift` has the bundled and updated screens and online updates. Keychain helper from `../ios-shared/Keychain.swift`.
- **Project:** made by XcodeGen from `project.yml` (`xcodegen generate`). A pre-build step copies `../source/app` (index.html, package.json, android-shim.js, web-shim.js, icon.png, lib/pdf*.js) into the app as `www/`. So an Xcode copy needs `source/app` next to `ios-storepos` (the `StorePOS-xcode.zip` in release `ios-xcode-latest` has both).
- **Icon:** `python3 ios-shared/gen_icon.py source/app/icon.png ios-storepos/Sources/Assets.xcassets/AppIcon.appiconset`.

## How the screens run
- The screens are served from `storepos://app/` by a `WKURLSchemeHandler`. A custom scheme counts as a secure context in WebKit (the same as Capacitor apps), so `crypto.subtle` works: license Ed25519, cloud sync AES, and pairing PBKDF2.
- **The bridge:** `window.AndroidPOS` is injected at document start, with the same calls as Android plus `isIOS: true`.
  - The page uses it through `android-shim.js` unchanged, which shows itself as `posAPI.isAndroid = true, isIOS = true`.
  - `index.html` uses `IOS` to hide Bluetooth printers and the Exit button and to change a few labels.
- **Synchronous calls** (`sql`, `exec`, `execBatch`, `getPref`, `setPref`, `deviceId`, `shellVersion`, `webVersion`, `bundledVersion`, `hasPrevious`):
  - These go through `prompt('__storepos__', json)`. `runJavaScriptTextInputPanelWithPrompt` answers at once and shows nothing.
  - This is the only synchronous path from a WKWebView page to Swift. Only pages from `storepos://` get it.
- **Asynchronous calls** go through `AndroidPOS.call(id, method, args)`, a WebKit message, and come back by `window.__posCb(id, json)`, as on Android:
  - `tcp`: raw ESC/POS to a network printer, port 9100.
  - `printHtml`: AirPrint, with Save as PDF on the print screen.
  - `saveFile`, `backup`: the Files app export screen.
  - `restore`: Files picker. Checks "SQLite format 3", keeps a copy first, then reloads.
  - `saveInternal`: the app's Documents folder.
  - `http`: the store PC on the LAN, for pairing and sync.
  - `checkUpdate`, `downloadUpdate`, `undoUpdate`.
  - `bt` and `btDevices` answer "not supported": iPadOS can't talk to classic Bluetooth receipt printers.
- **Updates:** the same `latest.json` and `.posupdate` files as Windows and Android, checked by sha256. Stored in Application Support/www/current, with the previous one kept for Undo. The app checks 1 minute after start and then every 6 hours.
- **Database:** Application Support/pos.db (WAL). An automatic copy is made before an update or restore, keeping the last 10 in Application Support/backups.
- **Computer ID for licenses:** a random id kept in the Keychain (this device only). It stays the same if the app is deleted and installed again.
- **Screen:** stays on (idle timer off). Status bar and home indicator are hidden.

## Not done yet
- Not tested on a real iPad. Things to check first:
  - Network receipt printer (Local Network permission prompt on first print).
  - AirPrint.
  - Backup and restore.
  - License key, pairing with the store PC, cloud sync.
- App Store Connect: app "Store POS - Retail Register" (id 6844867417) made, Free, US only, listing text saved; builds go to TestFlight from ios.yml. iPad screenshots come from `ios-shots.yml` (launch arguments `-posDemo YES -posScreen register|items|reports|orders` fill the first-start setup with "Demo Market", owner PIN 1234, sample items). Still to do: upload screenshots, App Privacy, age rating, submit.
- Card terminal (Valor) is not wired on iPad.
