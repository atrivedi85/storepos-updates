# "Trivedi" for Android: Ledger Desk, PdfStudio and TrivediAI in one app

App ID `com.trivedipos.suite`, version in `version.txt`. Only these three apps: no Hotel Desk, Store POS or Back Office.
Each app is the website's own page in its own web view (kept alive while you switch); Home, the tabs, the menu, lock, notices and sharing are the app's own.

## DESIGN

For the owner and his staff, one-handed on a phone. Calm and quiet: the page you are working in leads, the app's own parts stay out of the way. Dark only.

**Palette** (one neutral ladder and one accent; the colour you see otherwise is the apps' own icons)

| Name | Hex | Used for |
| --- | --- | --- |
| Night | #101217 | background, bottom bar, splash |
| Surface | #191C23 | Home rows, shortcuts, sheets |
| Raised | #232833 | account button, notices, secondary buttons |
| Paper | #ECEEF3 | text |
| Mist | #99A1B0 | second-line text, idle icons |
| Amber | #F2B84B | the open tab, the main button, shortcut icons, loading line |

**Type:** Roboto only, tabular figures. 28 greeting, 17 names, 14 text, 12 captions and tabs. Sentence case. Tab names stop growing at 1.15x and use short names when narrow.

**Spacing and shape:** 8dp grid (4 for hairline adjustments). 20 side margin (32 on tablets), 12 between rows, 28 between groups. Corners: 12 controls, 20 rows and cards, 28 sheets. Touch targets 48dp or more.

**Motion:** 200 ms, ease-out. Switching apps cross-fades with each page kept as you left it. Home's rows come up once per start (8dp, 40 ms apart). Pressed things shrink to 0.97. Tabs tick. All of it follows the phone's "remove animations" setting. Android 13+ predictive back works from Home.

**No frame** (what changed on Dec 21, after the owner tried it on his phone: "it doesn't really look that polished")
- No app bar over the three apps: each page's own header leads, and the status bar takes its colour. Before, there were two headers.
- Never two bottom bars. On a phone, inside an app, the app shows only a slim 40dp **Apps** row (tap or swipe up: Home, Ledger Desk, PdfStudio, TrivediAI, Account and settings). Wider than 760dp (tablets), where no page has a bottom bar, the app keeps its tabs: Home, the apps, More.
- Home is three equal rows (before: one giant and two small), a live Mac line on TrivediAI, shortcuts ("Scan a receipt" appears once the website's Ledger Desk has scanning: `/books/scan.js`), and the account button at the top right.
- Sign-in: no floating box and no app bar; the app mark, "Trivedi" and the fields sit on the app's background, with the privacy link at the bottom.

**Telling the pages** they are inside the app, three ways: `?inapp=1` on every address the app opens, `TrivediApp/<version>` in the web view's name, and `window.trivediApp = {platform:'android', version}` before the page's scripts run.

**A page that knows the app** says so (`class="inapp"` on `<html>`, `window.trivediAI.inApp`, or the sign-in card's `.tv-mark`). Then the app's layout changes are not applied to it, the Apps row lies over the bottom of the page, and both `--app-bottom-inset` and `--host-bottom-inset` are set to the row's height (0 otherwise). A page that does not say so gets the changes below, and the row sits under it.

**Back:** preview window, then the page's own hook (`window.trivediAI.back()`, `window.pdfAndroidBack()`; for Ledger Desk the helper closes its sheets, boxes and More screen), then page history, then Home.

**How the older pages are touched:** only inside this app, by one style sheet the app adds (`SKIN` at the top of `assets/shim.js`, every selector in that one list). The website's files are not changed. If the website renames something, that rule does nothing and the page shows as on any phone: check the pictures after big web changes.

## Code

| File | What |
| --- | --- |
| `SuiteLogic.java` | the rules in plain Java (tested): which apps show, links, file names, greeting, job notices, share targets |
| `MainActivity.java` | web views, sign-in, switching, downloads, printing, camera, mic |
| `Home.java`, `Ui.java` | Home, and the look (colours, buttons, sheets, error screens) |
| `assets/shim.js` | helper put into the website's pages: saving, printing, copy, share, speech, job watching, chat search |
| `Jobs.java`, `Voice.java`, `Lock.java`, `SharedIn.java`, `Files.java` | notices, speech typing, app lock, share / open with, Downloads |
| `Demo.java`, `src/debug/assets/demo/` | made-up screens for pictures and the self-test (debug builds only; they use the website's real style sheets). `next-*.html` are still copies of the redesigned pages that are not live yet: delete them once those are live |

`TRIVEDIAI-PARITY.md` compares this with the separate TrivediAI and PdfStudio Android apps.

## Test, build, publish

- `sh android-suite/test/run-logic-test.sh` and `node android-suite/test/shim.test.mjs`
- Workflow `.github/workflows/android-suite.yml` builds APK and AAB on every branch and takes test-phone screenshots. Only main publishes (release `trivedi-suite-android-latest`). Same signing secrets as the other apps.
- Screenshots of a branch run are also stored as loose git objects; their tree id is in the commit status `screenshots` (`gh api repos/OWNER/REPO/git/trees/ID`).
- Icons: `python3 gen_icons.py` (launcher and Play icon). The vector mark (splash, themed icon) is in `res/drawable`.

## Known limits

- Ledger Desk asks for the password again after Android has closed the app (the books' key lives only in the open page).
- Shares and "open with" take 25 MB at most.
- Notices for finished pictures and videos are checked every 15 minutes while the app is closed (Android's shortest).
- Play listing drafts are in `play/listing/`; see the open points in `data-safety.md` and `content-rating.md`.
