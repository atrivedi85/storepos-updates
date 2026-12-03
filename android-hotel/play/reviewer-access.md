# Play Console > App content > App access: Hotel Desk

Hotel Desk needs a hotel login, so Google's reviewers cannot open it without one. In Play Console choose
**"All or some functionality is restricted"** and add instructions with a demo login. Nothing in this folder contains a password.
**The owner types the password into Play Console himself. Never write it in this repo, in chat or in a commit.**

## What the reviewers get

- A demo hotel called **Demo Inn** (no real guests, no real data) with one front-desk login.
- Instructions text to paste into Play Console (below).

## Steps for the owner (about 15 minutes, do it once before submitting)

1. Open **https://trivedipos.com/hotel** and sign in to Hotel Desk **as the master** (the seller account).
2. Click **+ Add a hotel**. Hotel name: `Demo Inn`. Owner's name: your own name. Owner's e-mail: an address you can read (for example a "+demo" version of your Gmail). Choose the 55-room setup. Click save. A link appears: **Owner link**. Copy it.
3. Open the owner link in a private window. Choose a password (write it down in your own password keeper, not in the repo). Write down the recovery code shown, tick "I wrote it down" and continue. You are now inside Demo Inn as its owner.
4. Go to **Setup > People > Logins**. Under "Add or change a login": e-mail: an address you control that is different from the owner's (for example another "+playreview" Gmail alias), name `Play Reviewer`, role **Front desk** (not manager, not owner). Save. A link to choose a password is shown (or e-mailed): open it in a private window and choose a **simple password you will paste into Play Console** (use a password only for this demo). Write it in your password keeper.
5. Sign in as `Play Reviewer` once on your phone with the Hotel Desk app to check that it works, then add a few **made-up** guests so the screens are not empty:
   - Use **Walk-In** for two people (for example "Test Guest One" and "Test Guest Two") with made-up phone numbers like (555) 010-0101.
   - Make two **New reservations** for today and one for tomorrow with made-up names. Leave one of today's as an arrival (do not check in), check in one of them.
   - Do **not** type a real ID number, real phone, real e-mail or a real photo of an ID. If you want to show AI Check-in, use a picture that is plainly marked SAMPLE (the file `android-hotel/play/screenshots/03-ai-checkin-card.png` shows one).
6. In Play Console > App content > App access: choose **"All or some functionality is restricted"**, add instructions, and type:
   - **Username:** the demo reviewer e-mail from step 4.
   - **Password:** the demo password from step 4 (typed by you here only).
   - **Instructions:** paste the text below.
7. Keep **Demo Inn turned on** (master screen: status ON) for as long as the review lasts and after, because the same login is used for every update review. Do not delete it. Do not use the demo login for anything real.

## Instructions text to paste into Play Console

```
Hotel Desk is a front-desk app for hotel staff. It needs a hotel login. This is a demo hotel, "Demo Inn", with no real guest data.
1. Open the app and sign in with the username and password given above. (If asked, there is no two-step code.)
2. The home screen shows big buttons: AI Check-in, Walk-in, Check out, Scan ID, Arrivals, In house, Find guest, Ask.
3. Tap Arrivals, then a guest, to see a reservation. Tap Check out to see who is leaving. Tap Find guest and search a last name.
4. AI Check-in and Ask use the hotel owner's AI computer. If it is switched off the app shows "The AI PC is off. Check in the usual way." and the rest still works.
5. Scan ID opens Google's code scanner for the barcode on the back of a US driver license (needs a real license barcode, which is not required to review the app).
6. Camera permission is asked only when you tap Take a photo (to photograph an ID). The fingerprint/face lock is optional: Menu > Lock the app.
All names, phones and e-mails in Demo Inn are made up.
```

## Tell the owner

- Before the review, ask Claude to check that the AI computer is on, so AI Check-in and Ask work for reviewers. If it is off, the app still passes review, but the AI buttons show the "AI PC is off" message.
- The Hotel Desk demo login lasts: sign-in sessions expire after 14 days, but the password keeps working. If a reviewer says "cannot sign in", check that Demo Inn is ON and the login is not turned off.
