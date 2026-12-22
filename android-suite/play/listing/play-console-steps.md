# Putting "Trivedi" on Google Play: who does what

## Before anything

1. **The picture maker needs a filter, or is switched off for store users** (see `content-rating.md`). Without it 13+ is not honest.
2. The finished app (branch `trivedi-suite-app-next`) merged and built from main (the signed `.aab` file).
3. Branch `trivedi-suite-store2` merged, so the privacy page says 13+.
4. The AI computers have `trivedi_home.py` 1.30.0 (so deleting an account also removes their files).
5. The reviewer login made (`reviewer-login.md`).

Already done: privacy page and in-account "Delete my account" are live; "Report this answer" is live in TrivediAI; the app hides PdfStudio's free-trial offer.

## What you (the owner) click

In Play Console, **Create app**: name `Trivedi`, language English (United States), App, Free. Tick the two declarations (program policies, US export laws).

Then **Policy and programs > App content**:

| Section | Pick |
| --- | --- |
| Privacy policy | https://trivedipos.com/trivedi-privacy |
| App access | **All or some functionality is restricted**. Add the reviewer user name and password and the steps from `reviewer-login.md` |
| Ads | **No** |
| Content rating | Answers in `content-rating.md`; accept the IARC terms |
| Target audience | **13-15, 16-17 and 18 and over**. No under-13 group. "Appeals to children": No |
| News app | **No** |
| Health apps | **My app does not have any health features** |
| Financial features | **My app doesn't provide any financial features** (see note below) |
| Government app | **No** |
| Data safety | Answers in `data-safety.md` |
| Advertising ID | **No** |

**Note on financial features:** Google's list is about money services (loans, banking, payments, trading, insurance, credit, financial advice). Bookkeeping is not on it, and Ledger Desk moves no money, so "none" is the honest suggestion. The one grey spot is the AI tax ideas in Ledger Desk; if Google questions it, choose **Other** and write "bookkeeping records only".
Source: https://support.google.com/googleplay/android-developer/answer/13849271

**Store settings:** category **Business**; contact e-mail atrivedi2508@gmail.com; website https://trivedipos.com.
If Play asks for trader status, account verification or a testing period before production, that is yours to answer; Claude cannot see your account type.

At the end, **you** press "Send for review" (or tell Claude in words that it may).

After this app is approved: the separate PdfStudio and TrivediAI apps will be retired (owner's decision, Dec 21 2026). Not before.

## What Claude does

- Uploads the `.aab` file (then deletes the temporary upload branch).
- Pastes the name, short and full description and "What's new" from this folder.
- Uploads the icon (`icon-512.png`), the feature graphic (`feature-graphic-1024x500.png`) and the screenshots in `screenshots/`
  (8 phone, 4 seven-inch, 4 ten-inch). All use made-up data.
- Sets the country (United States, like the other apps).
- Fills the drafts, shows you, and sends for review when you say so.

## Picture sizes (checked in Google's help on Dec 21 2026)

| Picture | Google accepts | Ours |
| --- | --- | --- |
| Icon | 512x512 32-bit PNG, up to 1 MB | 512x512 |
| Feature graphic | 1024x500, JPEG or 24-bit PNG, no transparency | 1024x500 |
| Phone screenshots | 2 to 8, sides 320 to 3840 px, 9:16 | 8 at 1080x1920 |
| 7-inch and 10-inch tablet | at least 4, sides 1080 to 7680 px, 9:16 | 4 at 1440x2560 and 4 at 1800x3200 |

Source: https://support.google.com/googleplay/android-developer/answer/9866151
The app screens are the real website pages in in-app mode; Home and the app's bar are **drawn** from the app's code. Compare them with the app
on a real phone before sending; if something differs, ask Claude to redo them (`tools/make-shots.mjs`).
