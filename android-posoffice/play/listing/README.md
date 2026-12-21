# Google Play listing material: Store POS Back Office (NOT uploaded)

Pictures use the made-up "Sample Smoke Shop" with everyday made-up items and made-up sales.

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

## Do not upload before these are done
1. **Ask Store POS has no button in the phone layout** (the app). It only shows after "More > Use the full layout". Add the button, or remove Ask Store POS from the description, What's new and picture 06.
2. **Notifications are off** until the Firebase setup in `../../README.md` is done. Low-stock and no-sale messages also need a register update, so the description does not promise them.
3. **Picture 08 is drawn** from the widget settings screen's words and colours, not captured from a phone. Replace it with a real capture.
4. In picture 06 the typing box hint was shortened.
5. The privacy and account-deletion items in `data-safety.md` ("Fix first").

## Redo the pictures
    node android-posoffice/play/listing/tools/make-shots.mjs "$PWD" /tmp/po-raw
    python3 android-posoffice/play/listing/tools/compose.py /tmp/po-raw android-posoffice/play/listing
