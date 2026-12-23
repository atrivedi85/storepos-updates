# Car Browser

A plain web browser for the phone that also has an icon on the **Android Auto** screen, for use while **parked**. For the owner's own use.

- Home tiles (YouTube, Netflix and others; hold a tile to change it, "+ Add a site"), address / search box, full-screen video, settings.
- Sign-ins are kept on the phone, so sign in once on the phone and the car screen has them too. "Sign out everywhere" is in Settings.
- Parked only: the app is not marked `distractionOptimized` (never add it), so Android Auto hides it when driving; the app also stops picture and sound when it leaves the screen.
- Needs an Android 15+ phone, a car that supports parked apps, and Android Auto > developer settings > Unknown sources. Google lists only games (and its chosen video apps) for Android Auto, so do **not** send this to Google Play.
- Protected video (Netflix and others) depends on the phone, the car and the service; it may refuse to play.
- Build: `.github/workflows/android-carbrowser.yml` (release `carbrowser-latest`). Test: `test/LinksTest.java`, `test/emulator.sh`.
