# PhoneVault Backup for iPhone (`ios-phonevault/`): NOT released yet

SwiftUI app that does what `android-phonevault/` does on Android: copies the phone's photos, videos and contacts to the user's own NAS.
Bundle id `app.homevaultbackupapp.homevaultbackup` (same as the Android package), name "PhoneVault", iOS 16+. Built by `.github/workflows/ios.yml`.

## How it reaches the NAS
- iPhone apps can't speak SMB without a large extra library (libsmb2 is LGPL, a problem in an App Store app). So PhoneVault uses the **Files app's own SMB**.
- The user connects the NAS once in Files: ⋯ → Connect to Server → `smb://<NAS address>`. The NAS password stays in the Files app.
- The user then picks a backup folder in PhoneVault (Settings → Choose NAS folder). PhoneVault keeps a security-scoped bookmark to it (`Destination.swift`).
- Same layout on the NAS as Android: `<folder>/<phone name>/media/...`, `contacts/contacts.vcf` + `contacts/history/contacts-<date>.vcf`, `backup-log.csv`.
- **iPhone media path:** photos and videos go to `media/iPhone/<yyyy-MM>/` under their original names (Android keeps the phone's own folders, e.g. `media/DCIM/Camera`).

## Same rules as Android (`BackupEngine.swift`)
- Skip a file when the same name (or "name (n)") with the same size is already there. A different file with a used name becomes "name (2).ext".
- Nothing on the NAS is ever overwritten or deleted, except contacts.vcf, which is the latest copy.
- Each file is uploaded as `.part` first and renamed when complete. A run stops after 5 errors in a row.
- Photos come from PhotoKit as originals (iCloud Photos originals are downloaded first) and are written to a temp file, then copied.
- **History:** the last 500 runs are kept on the phone (`backup-history.json`). The NAS gets one CSV line per run in `backup-log.csv`, with the same columns as Android (Audio/Folders are always 0 on iPhone).

## iPhone limits
- **Automatic backup:**
  - When the phone is charging and on Wi-Fi: a `BGProcessingTask` that iOS decides to run, roughly daily, not guaranteed.
  - When the app is opened and the last run is more than 20 hours old.
- No audio files or "chosen folders": iPhone apps can't read other apps' music or the whole phone.
- No "Find my NAS" (the Files app does the connecting) and no Restore yet.
- **App lock:** Face ID or passcode (`LocalAuthentication`). It locks after 60 seconds away.
- **Demo mode** (Settings): sample history and a pretend backup, with no NAS needed. It is used for App Review and screenshots.

## Not done yet
- Not tested on a real iPhone. Check first: SMB folder bookmark still working after the app restarts, large videos, the background task.
- App Store Connect app record, screenshots (use Demo mode), privacy answers (no data collected: everything goes to the user's own NAS).
