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
"Try demo (no NAS needed)" on the sign-in card and the Account tab. Sample data only; in demo nothing connects, uploads, schedules or saves settings (`Demo.kt`, guards in TransferWorker/SmbRemote/BackupEngine/RestoreEngine/BackupStats). The app lock never starts before a real sign-in or in demo. Launch extras for screenshots: `pv_demo`, `pv_tab`, `pv_autostart`.
