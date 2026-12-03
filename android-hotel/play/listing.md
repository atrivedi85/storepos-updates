# Google Play store listing: Hotel Desk

Copy these into Play Console > Grow > Store presence > Main store listing. Character counts are checked.

| Field | Value |
| --- | --- |
| App name (max 30) | `Hotel Desk – Front Desk PMS` (27) |
| Default language | English (United States) |
| App or game | App |
| Free or paid | Free (the hotel's account is what is paid for, outside Play) |
| Category | Business |
| Tags (optional) | Business, Productivity |
| Contact e-mail | atrivedi2508@gmail.com |
| Website | https://trivedipos.com/hotel |
| Privacy policy URL | https://trivedipos.com/hotel/privacy (page must be live: it goes live when this branch is merged to `main`) |
| Package | com.trivedipos.hoteldesk |

## Short description (max 80)

```
Hotel front desk on your phone: AI ID check-in, check out, arrivals, find guest
```
(79)

## Full description (max 4000)

```
Hotel Desk puts your hotel's front desk in your pocket.

Hotel Desk is the phone app for the Hotel Desk front-desk system (property management system) that your hotel already uses at trivedipos.com/hotel. Sign in with your hotel login and do the everyday jobs from anywhere in the building: at the desk, in the lobby, in the parking lot or on the night shift.

IMPORTANT: This app is for hotel staff. You need a Hotel Desk login from your hotel. It does not take bookings from the public and has no sign-up for guests.

WHAT YOU CAN DO

• AI Check-in from an ID photo. Take a photo of the guest's ID, type what the guest wants ("king for a week"), and Hotel Desk fills in a card with the name, address, date of birth, room type, nights and price. You check every box and press Check in now (or Save for the desk). Nothing is saved until you press a button.

• Scan a driver license barcode. Point the phone at the barcode on the back of a US or Canadian driver license and the guest's details fill in by themselves. The barcode is read on the phone by Google's code scanner.

• Walk-ins. Book and check in a guest who just walked up, in a few taps.

• Check out. See who is leaving today, with any balance shown, and check them out with one tap.

• Arrivals and in-house. See today's arrivals and every guest in the house, and open any reservation to see the stay, the guest and the notes.

• Find a guest. Search by last name, phone number or confirmation number.

• Ask Hotel Desk. Type a question in plain words, such as "Who arrives today?" or "Show the hotel numbers for today", and get a real list or table from your hotel's own records. It only looks things up; it never changes anything.

• ID photos on file. Keep the photo of an ID with the stay. Only the desk, night auditor, manager and owner can look at it (housekeeping only if your hotel turns that on), and every look is written down.

• Fingerprint, face or screen-lock protection. Turn on the app lock so the app asks for your fingerprint, face or phone PIN when you come back to it. Android handles this; Hotel Desk never sees your fingerprint or face.

• Stays signed in. You do not have to type your password every time. Sign out any time from the menu.

• Full Hotel Desk when you need it. One tap switches from the simple phone screens to the complete Hotel Desk: tape chart, folios, housekeeping, night audit, reports and setup, all in the same login.

WORKS WITH THE HOTEL DESK WEB SYSTEM
Everything you do in the app is the same information you see on the desk computer, at once. No double typing, nothing to sync.

PRIVACY
No ads and no tracking. The camera opens only when you tap a camera button. Full card numbers are never stored. See the privacy policy at https://trivedipos.com/hotel/privacy.

Questions? Write to atrivedi2508@gmail.com.
```

## Graphics (all in this folder)

| Play field | File | Size |
| --- | --- | --- |
| App icon | `icon-512.png` | 512 x 512 (made from the 256 px `hotel/app/icon.png`, enlarged; if you want it sharper, redraw the icon at 512) |
| Feature graphic | `feature-graphic-1024x500.png` | 1024 x 500 |
| Phone screenshots | `screenshots/01` to `06` (`*.png`) | 1080 x 1920 each |

Screenshots are made by `hotel/test/play-shots.mjs` from the local test server with made-up names ("Demo Inn", Marlowe, Whitfield...). The ID picture in the AI Check-in shot is a drawn sample marked SAMPLE / NOT A REAL ID. Redo them any time the phone screens change (instructions at the top of that script).

## Other Play Console forms (answers in the other files)

- App content > Privacy policy: the URL above.
- App content > App access: see `reviewer-access.md`.
- App content > Data safety: see `data-safety.md`.
- App content > Ads: No ads.
- App content > Target audience: 18 and over only (not for children).
- App content > Content rating: answer the IARC questionnaire honestly (a business tool: no violence, no user-to-user chat, no location sharing, no purchases in the app).
- App content > Government apps: No. News app: No. Health apps: No. Financial features: none (the app does not move money).
- Permissions to explain if asked: Camera (photograph an ID, only when staff tap it), Biometric (the optional app lock, handled by Android).
