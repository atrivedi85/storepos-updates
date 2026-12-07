# PhoneVault Backup (Android)

The owner's "UNAS backup" app: backs up a phone's photos, videos, audio, contacts and chosen folders to the user's own NAS over SMB (smbj). Kotlin + Jetpack Compose.

- Play app id 4973451030635172851, package `app.homevaultbackupapp.homevaultbackup`, namespace `app.unasbackup`.
- Website page: https://trivedipos.com/phonevault/ (source `cloud/site/phonevault/`), privacy policy /phonevault/privacy/, background-service demo video /phonevault/backup-demo.mp4 (linked in Play's foreground-service declaration).
- Master copy of the signing setup is on the trivediai PC: `C:\Users\virus\OneDrive\Documents\UNAAS app` (also NAS `Y:\Android Apps\UNAAS app`). The upload key (`signing\upload.jks`) and `keystore.properties` stay there and are NEVER put in this repo.

## Releasing
1. Change the code here, raise `versionCode` (and `versionName`) in `app/build.gradle.kts`, push: `android-phonevault.yml` builds a debug APK and takes the Play screenshots (demo mode) plus a real-backup video on an emulator, and pushes them to the `phonevault-shots` branch (artifact downloads are blocked from the cloud container; the branch is not).
2. Copy the changed files to the PC folder above and double-click `BUILD PhoneVault release.cmd` there (uses Java 21 from `%USERPROFILE%\.jdks\jbr-21.0.11`; Android Studio's own Java 25 is too new for Gradle 8.14). Result: `releases\PhoneVault-Backup-<ver>-release.aab`.
3. Upload that AAB to Play (closed testing track "Alpha").

## Demo mode (for Google reviewers and screenshots)
"Try demo (no NAS needed)" on the sign-in card and the Account tab. Sample data only; in demo nothing connects, uploads, schedules or saves settings (`Demo.kt`, guards in TransferWorker/SmbRemote/BackupEngine/RestoreEngine/BackupStats). The app lock never starts before a real sign-in or in demo. Launch extras for screenshots: `pv_demo`, `pv_tab`, `pv_autostart`, `pv_screen=history` (full history list), `pv_run=<n>` (details of the n-th newest run).

## Backup history (1.3)
Every backup run (automatic daily, after new photos, or "Back up now") is logged: start/end, how it started, result (Completed / Completed with errors / Failed / Cancelled), files and bytes per category (Photos, Videos, Audio, Contacts, Folders), already-backed-up, failed and the first error.
- On the phone: last 500 runs in `files/backup-history.json` (`BackupHistory.kt`; an unreadable file is kept as `.corrupt` and a fresh log started). Shown on the Backup tab ("Backup history" card, last 3 runs) and the full list ("See all", grouped by month, tap a run for details).
- On the NAS: one line per run is appended to `<base>\<device>\backup-log.csv` (header written when the file is new; append only through `SmbRemote.append`, nothing is ever rewritten or deleted). Columns: start_time, end_time, duration_seconds, started_by, result, phone, photos/videos/audio/contacts/folders _files and _bytes, total_files_uploaded, total_bytes_uploaded, already_backed_up, failed, first_error, app_version. A failed log write never fails the backup; a run that could not reach the NAS is logged on the phone only.
- A finished backup posts a notification such as "42 photos, 3 videos (1.2 GB)" or "Nothing new to back up".
- Demo mode shows sample history from memory and never writes the real log.
