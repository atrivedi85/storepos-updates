# Updating the TrivediAI app on Google Play into "Trivedi"

Play app `4972465996129136604`, package `com.trivedipos.trivediai`, closed testing. Written 2026-12-22. **Nothing has been sent to Google.**

The bundle is `Trivedi-play.aab` on the GitHub prerelease `trivedi-play-test` (built by "Trivedi (all-in-one) Android app", job `play`:
version code 100000 + run number, version 2.0.0, same signing certificate as the published TrivediAI build, checked in the log).

**Who gets it:** only people who installed TrivediAI **from Google Play** (the closed testers). Not people with the separate PdfStudio app
(another listing). People who installed the APK from trivedipos.com/ai/android get nothing from Play (Google signs Play installs with its
own key); they can install `Trivedi-play.apk` over it, or uninstall and install from Play.

## Before you upload (all of these)

1. **Mac program 1.32.0 installed** (HANDOFF Dec 22 lists it as still to do). The 13+ content filter depends on it. Without it, do not send a 13+ app.
2. Open https://trivedipos.com/trivedi-privacy and https://trivedipos.com/delete-account once: both must load.
3. Try `Trivedi-play.apk` on a real phone signed in. Note: it installs over the website APK, **not** over a Play-installed TrivediAI
   (different signature); for a Play-installed one, test through the closed testing track itself.
4. A reviewer login made as in `../listing/reviewer-login.md` (A and B). Only the owner types its password.

## Play Console, in this order

Open play.google.com/console and click the app **TrivediAI**.

1. **Publishing overview** (left) > **Managed publishing** > turn **on** > Save. Nothing then reaches testers until you press Publish.
2. **Test and release > Setup > App signing** (or **App integrity**): read the **Upload key certificate** SHA-256. It must equal the one in
   the build log / `trivedi-play-build.json`. If it does not, stop.
3. **Monitor and improve > Policy and programs > App content**. First **Data safety > Export to CSV** and keep that file (the old answers).
4. **Privacy policy**: `https://trivedipos.com/trivedi-privacy` > Save.
5. **Sign-in details** (App access): **All or some functionality is restricted** > add or edit instructions: name `Reviewer login`, the
   reviewer user name and password, and under "Any other instructions" the English paragraph in `../listing/reviewer-login.md` part C. Save.
6. **Ads**: No.
7. **Content rating** > **Start new questionnaire**: answers in `../listing/content-rating.md` (category "All other app types"; users can
   interact: Yes, shared books and documents sent for signature; AI-generated content: Yes; no purchases; no location sharing; not a browser).
8. **Target audience and content**: tick **13-15, 16-17, 18 and over** only. "Appeals to children": No.
9. **Data safety**: see the table below. Also: data deletion > account deletion link `https://trivedipos.com/delete-account`.
10. **Financial features**: **My app doesn't provide any financial features**. Ledger Desk keeps books; it moves no money and lends nothing.
    Grey spot: its AI tax ideas could be read as "Financial advice". If Google questions it, choose **Other**: "bookkeeping records only".
11. **Health**: no health features. **Government app**: No. **News**: No. **Advertising ID**: No.
12. **Grow users > Store presence > Store settings**: category **Business** (Ledger Desk and PdfStudio are business tools), contact
    atrivedi2508@gmail.com, website https://trivedipos.com.
13. **Store presence > Main store listing**: name, short and full description from this folder; icon `../listing/icon-512.png`; feature
    graphic `../listing/feature-graphic-1024x500.png`; replace **all** old TrivediAI screenshots with `../listing/screenshots/`. Compare them
    with the real app first: Home and the app's bar in those pictures were drawn from the code, not photographed. Save.
14. **Test and release > Closed testing** > the existing track > **Create new release** > upload `Trivedi-play.aab`, release name
    `2.0.0 Trivedi`, release notes from `whats-new.txt` > **Next** > Save. Check: package unchanged, no "signed with the wrong key" error,
    and compare the permissions Play lists (new: camera, fingerprint, audio settings, save files on Android 9 and older).
15. **Publishing overview** > **Send changes for review** (owner).
16. After approval: **Publish**. Then on a test phone with the old app: Play Store > update, and check it stays signed in.
17. Delete the temporary `play-upload-...` branch if the upload made one (Mac file 75).

## Data safety

Every "Yes": collected, not shared, not ephemeral, purpose App functionality (plus Account management for name, e-mail, user ID); encrypted
in transit Yes; account creation: username and password; users can ask for deletion: Yes. "New?" is what the added apps are expected to
change; **the old TrivediAI answers are not recorded in this repo**, so compare with the CSV from step 3.

| Play data type | Answer | New with this update? |
| --- | --- | --- |
| Name, Email address, User IDs | Yes, required | Probably already ticked |
| Phone number, Address | Yes, optional | **New** (Ledger Desk customers and suppliers) |
| Financial info: User payment info | Yes, optional | **New** (bank account numbers in imported statements) |
| Financial info: Other financial info | Yes, optional | **New** (the books) |
| Messages: Emails | Yes, optional | **New to the app** (Gmail / e-mail connect in TrivediAI: the server reads mail when asked, answers are saved in the chat). `../listing/data-safety.md` predates it |
| Messages: Other in-app messages | Yes, optional | Chats probably ticked; the signature note is new |
| Calendar events | Yes, optional | **New to the app** (calendar connect) |
| Photos, Videos | Yes, optional | Probably ticked; scans and receipts add uses |
| Audio: voice recordings, music files | Yes, optional | Probably ticked |
| Files and docs | Yes, optional | Probably ticked; cloud PDFs and documents for signature add uses |
| App activity: Other user-generated content | Yes, optional | Probably ticked; books and signatures add uses |
| App activity: Other actions | Yes, required | Check |
| Contacts, Location, Health, Web history, Device IDs, Crash data | No | |

## Who may do what

- **Claude (with the owner's go-ahead):** upload the bundle and pictures, paste the texts, fill in forms as drafts and show them.
- **Only the owner:** create the reviewer password; accept terms; confirm and save the declarations (Data safety, content rating, target
  audience, financial features, ads, export laws, trader status); press Send for review and Publish.

## Why Google might reject it

- The app changed purpose: allowed, but it must be said in "What's new" and the listing must match
  (Deceptive Behavior, https://support.google.com/googleplay/android-developer/answer/17006354, page shows no date).
- Reviewer cannot sign in, gets asked for an e-mail code, or the AI computer is off during review.
- Data safety does not match (e-mail, calendar, financial info are the easy ones to miss).
- AI content not filtered enough for 13+ (https://support.google.com/googleplay/android-developer/answer/13985936, undated).
- "Website in an app" (minimum functionality): the app adds Home, sharing, open-with, app lock, notices and voice.
- Asking people for a Gmail **app password** inside an app may be questioned as collecting another service's credentials. Option: hide the
  connect cards in the app (the old TrivediAI app had none, so nothing would be lost).

Pages checked 2026-12-22: financial features declaration https://support.google.com/googleplay/android-developer/answer/13849271 (required
for closed testing too; no bookkeeping category; no page date, last deadline on it Aug 31 2023); account deletion
https://support.google.com/googleplay/android-developer/answer/13327111 (timeline 2023-2024); policy announcement of Oct 29 2026
https://support.google.com/googleplay/android-developer/answer/18100766 (nothing on changing an app's purpose; trader status from Nov 2026;
new memory and code-optimisation requirements Feb 2027).

## What someone using TrivediAI today loses

- The chat is the website's screen, not the native one; it opens on Home first when the login has more than one tool.
- A photo taken with the camera is lost if Android closes the app while the camera is open (the old app kept it since 1.0.2).
- "Ask for a change" button on an opened web page: type the change in the box instead. Brand kit is in Ad mode, not the top bar.
- Sharing a code block, chart picture or made document goes through Download first.
- Shared files are limited to 25 MB. Saved files go to Downloads, not Downloads/TrivediAI.
- Needs an up-to-date "Android System WebView".
- Ledger Desk (new to them) asks for the password once, because the books are locked with it.
- Carried over: sign-in, notification and microphone permission, the home-screen icon, chat history (in the account), "Show code",
  voice language, spelling switch and kept words, app switches, unfinished video notices.
