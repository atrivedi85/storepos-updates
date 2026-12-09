# Shop Schedule & Bonus (web app for the owner's friend, trivedipos.com/shop/)

**Dec 9, 2026: WEB ONLY.** The owner dropped the Android app the same day it was made; the site no longer links an APK.
The Android shell (`android-shopbonus/`) stays in the repo but its workflow only runs by hand.

The friend's Excel workbook "Schedule - Food Cost - Bonus 2027" (a sandwich shop's weekly schedule, food cost and
monthly bonus) as an Android app. Same pages, same yellow / grey boxes, same maths.

- `app/` — the pages. `calc.js` is ALL the maths (comments name the Excel cells); `app.js` is the screens; `style.css`.
  Works in any browser too (open `app/index.html`); there it saves in the browser.
- `../android-shopbonus/` — the Android shell (`com.trivedipos.shopbonus`). Packs `app/` into the APK. No internet
  permission. Gives the pages: a data file inside the app, printing, "Save a backup" and "Restore a backup".
- `test/excel.test.mjs` — checks `calc.js` against the real workbook: `cases.json` holds 40 made-up months and what
  Excel shows for each (16,520 numbers). Run: `node shopbonus/test/excel.test.mjs`. The build runs it first.
- `test/make_cases.py` — re-makes `cases.json` from the workbook with LibreOffice. Only needed if the workbook's
  formulas change. The workbook itself is not in this repo (it is the friend's file).

## Web version
trivedipos.com/shop/ — `cloud/build-public.sh` copies `app/` there (push to `main` publishes). Same pages; numbers stay in that browser (localStorage), so each phone or computer has its own. Linked from the Products menu and the home page.

## Pages (the workbook's tabs)
START HERE (store, pay per hour, labor goal, how sales split over the week, warning colors) · WEEK 1–5 (schedule
with IN / OUT times, hours we can afford, labor %) · FOOD COST (vendor budgets and spent) · MONTH (actual sales,
payroll, grades, the BONUS box) · DAY CHECK (which day is the labor problem) · BONUS RULES (locked until "Change the rules").

## What the app adds to the workbook
- More than one month: tap the dates at the top → "Start a new month" (names and vendors come along; the schedule can be copied).
- Any number of people and vendors (the workbook had 9 and 3). "Copy last week's schedule". One shift can be put on several days at once.
- Names are typed once per month, not once per week.

## Rules to keep
- The bonus rules built in (`defaultRules()` in `calc.js`) are the friend's own, put in with the owner's OK (Dec 9, 2026).
- The app is not made by or for the Subway company: never put that name or its logo in the app name, icon or listing.
- Release: raise `android-shopbonus/version.txt`, push. The workflow "Shop Schedule & Bonus Android app" puts
  `ShopScheduleBonus.apk` on the release `shopbonus-android-latest`; trivedipos.com/download links to it.
  It is signed with the same key as the other Android apps (GitHub secrets), so phones can update over the old one.
