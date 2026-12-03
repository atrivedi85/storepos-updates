# PdfStudio for iPhone / iPad (`ios-pdfstudio/`)  — NOT released yet

A native Swift app that shows the online PdfStudio web app (`https://trivedipos.com/pdfstudio/app/`) full screen, like `android-pdfstudio/`.
Bundle id `com.trivedipos.pdfstudio`, name "PdfStudio", iOS 16+, iPhone and iPad. Same layout, build and TestFlight steps as `ios-hotel/README.md` (read its last two sections; use the PdfStudio secrets/profile there).

- Code: `Sources/` and `../ios-shared/`. Project made by XcodeGen from `project.yml` (`xcodegen generate`).
- User agent ends with ` PdfStudioIOS/<version>`; the web app treats that (or `window.PdfIOS`) as "inside the app" through `appBridge()` in `pdfstudio/src/renderer/native.ts` (it returns `window.PdfAndroid || window.PdfIOS`; `worker/app-login.html` does the same).
- Icon: `python3 ../ios-shared/gen_icon.py ../pdfstudio/build/icon.png Sources/Assets.xcassets/AppIcon.appiconset`.
- Only trivedipos.com opens inside; other links open in Safari. Offline page with Try again. Camera (`getUserMedia`, video only) and `<input type=file>` (files, photos, camera) work in the web view; that is how page scanning works, so there is no separate native scanner.

## Contract for the web app (JavaScript)

`window.PdfIOS` has the same calls as `window.PdfAndroid` (see `android-pdfstudio/README.md`). Only pages under `https://trivedipos.com/pdfstudio` get it.

| Call | iOS behaviour |
| --- | --- |
| `saveFile(name, base64)` | The iPhone's "Save to Files" screen (`UIDocumentPickerViewController` export). Then `window.pdfAndroidSaved(ok, message)` (file name, or `false, "Cancelled"`). |
| `shareFile(name, base64)` | The iOS share sheet (AirDrop, Mail, Messages, Save to Files...). |
| `printPdf(base64, name)` | AirPrint print screen (`UIPrintInteractionController`). Save-as-PDF is the share button on that screen. |
| `takeOpenedFile()` | Synchronous. Returns `""` or JSON `{"name","mime","b64"}` once, then forgets it. Files come from "Open in PdfStudio" (Files, Mail...) at launch or while running; photos are converted to JPEG. When the app is already showing the page it pushes the file into the page and calls `window.pdfAndroidOpen()` with no arguments. Limit 60 MB. |
| `getVersion()`, `biometricStatus()`, `getAppLock()` | Synchronous values cached when the page loads (refreshed when the app comes to the front). |
| `setAppLock(bool)` | App lock with Face ID / Touch ID / passcode; locks after more than 60 seconds in the background; dark cover also in the app switcher. |
| `saveToken(t)` / `getToken()` / `clearToken()` | The 64-hex sign-in token is kept in the iPhone Keychain (this device only). At launch, if the web view lost the `pdfs_session` cookie, the app puts it back. |

## Skipped on purpose (compared with Android)

- `window.pdfAndroidBack()` (no Back button on iPhone; the left-edge swipe goes back in history).
- Android "Share to PdfStudio" from other apps' share sheets (needs a separate iOS Share Extension target). "Open in PdfStudio" from Files/Mail works instead.
- `blob:` downloads (use `saveFile`, same as Android).
- Not tested on a real device yet.
