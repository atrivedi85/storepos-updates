# Google Play listing material: Hotel Desk (made Dec 20 2026, NOT uploaded)

Nothing here has been put into Play Console. The owner (or a helper he asks) copies each file into
**Play Console > Grow > Store presence > Main store listing**. All pictures use the made-up "Demo Inn" (invented names, phone numbers like (555) 010-xxxx, a drawn SAMPLE ID).

| File | Where it goes in Play Console | Size |
| --- | --- | --- |
| `app-name.txt` | App name | 27 characters (max 30) |
| `short-description.txt` | Short description | 76 characters (max 80) |
| `full-description.txt` | Full description | 2575 characters (max 4000) |
| `whats-new.txt` | Release notes ("What's new") when you create the production release | 205 characters (max 500) |
| `feature-graphic-1024x500.png` | Feature graphic | 1024 x 500 |
| `screenshots/phone/01` to `08` | Phone screenshots (8; order matters, first is shown first) | 1080 x 1920 |
| `screenshots/tablet-7in/01`, `02` | 7-inch tablet screenshots | 1200 x 1920 |
| `screenshots/tablet-10in/01`, `02` | 10-inch tablet screenshots | 1600 x 2560 |

The app icon (512 x 512) is still `../icon-512.png`. Category, contact e-mail, website and privacy policy are in `../listing.md`.

Phone screenshots in order: 1 room board, 2 check-in with ID scan, 3 arrivals, 4 reservation folio, 5 housekeeping, 6 night audit / daily numbers, 7 rates by date, 8 sign-in screen.

## Things for the owner to check before uploading

- Owner's choices (Dec 20): the description has no card terminal line, no Booking.com / Expedia (Channex) line and nothing about the 7-day free trial; "How to get started" says to sign in with the hotel's login, or write to the owner / visit trivedipos.com/hotel to set up a hotel. The sign-in picture (08) is taken with the free-trial box removed (`make-shots.mjs`).
- The pictures show the web app inside the phone frame, as it looks in the app. Rates by Date is taken on a wider screen so the rule names show in full.
- The shots are made at 1080 wide; Play also accepts them for tablets, but 7 and 10 inch have their own folders so Play shows the right layout.

## Demo hotel

Demo Inn is NOT created by code in the real system. The owner makes it by hand (see `../reviewer-access.md`). For pictures, `tools/demo-seed.mjs` fills a brand-new Demo Inn on a LOCAL test server only (55 rooms, 33 guests in house, 9 arrivals and 6 departures today, a night audit, payments, about 20 bookings next week, rates by date). It never touches a real hotel. To fill the real Demo Inn for Google's reviewers, add made-up guests by hand as `../reviewer-access.md` says.

## How to redo the pictures

1. `cd` to the repo, start a local server: `OWNER=1 node --no-warnings hotel/test/server.mjs "$PWD" 8800` (wait for "ready"; use a fresh one each time).
2. `PORT=8800 node --no-warnings android-hotel/play/listing/tools/make-shots.mjs /tmp/hd-raw` (raw pictures, needs playwright + Chrome).
3. `python3 android-hotel/play/listing/tools/compose.py /tmp/hd-raw android-hotel/play/listing` (adds the caption bands and makes the feature graphic; needs Python Pillow and the Inter font).
