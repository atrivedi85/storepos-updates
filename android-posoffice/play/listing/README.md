# Google Play listing material: Store POS Back Office (NOT uploaded)

Pictures use the made-up "Sample Corner Shop" with everyday made-up items and made-up sales.

| File | Play Console field |
| --- | --- |
| `app-name.txt` | App name (max 30) |
| `short-description.txt` | Short description (max 80) |
| `full-description.txt` | Full description (max 4000) |
| `whats-new.txt` | Release notes (max 500) |
| `icon-512.png` | App icon, 512 x 512 |
| `feature-graphic.png` | Feature graphic, 1024 x 500 |
| `screenshots/phone/01` to `08` | Phone screenshots, 1080 x 1920 |
| `data-safety.md`, `content-rating.md` | App content forms |
| `reviewer-login.md` | App access (the test sign-in for Google's reviewer) |

Privacy policy URL: https://trivedipos.com/posoffice-privacy  ·  Account deletion URL: https://trivedipos.com/delete-account

## Do not upload before these are done
1. **Merge `posoffice-fixes` to main** (Ask button, privacy page, delete-account page and clean-up go live then).
2. **Turn notifications on** (the Firebase setup in `../../README.md`). The description and What's new offer the alerts; if this is not done, take those lines out. Low-stock and no-sale alerts need Store POS 1.28.4 or newer on the store computer.
3. **Replace picture 08 with a real phone capture** when there is one. It is drawn from the widget settings screen's words and colours.
4. **Set up the reviewer login** (`reviewer-login.md`).

In picture 06 the typing box hint was shortened and the AI's answer is a pretend one.

## Redo the pictures
    node android-posoffice/play/listing/tools/make-shots.mjs "$PWD" /tmp/po-raw
    python3 android-posoffice/play/listing/tools/compose.py /tmp/po-raw android-posoffice/play/listing
