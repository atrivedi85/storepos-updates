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
- **TrivediAI's own tabs (1.0.1, Dec 30 2026).** The website's TrivediAI page has its own four bottom tabs on a phone. While they show, the app shows **no** Apps row there and tells the page the app covers 0 of its bottom; the way to the other apps is a fifth button, **Apps** (nine dots and the word, set apart by a line), at the end of the page's own tabs. Ledger Desk, PdfStudio, a tablet-size window, the app's own "offline" screen and an older website keep the Apps row exactly as before. Rules: `SuiteLogic.pageHasApps` / `appsRowShown`; page side `cloud/site/ai/look.js` and `cloud/site/ai/mycode/mycode.js`.
- Home is three equal rows (before: one giant and two small), a live Mac line on TrivediAI, shortcuts ("Scan a receipt" appears once the website's Ledger Desk has scanning: `/books/scan.js`), and the account button at the top right.
- Sign-in: no floating box and no app bar; the app mark, "Trivedi" and the fields sit on the app's background, with the privacy link at the bottom.

**Telling the pages** they are inside the app, three ways: `?inapp=1` on every address the app opens, `TrivediApp/<version>` in the web view's name, and `window.trivediApp = {platform:'android', version}` before the page's scripts run.

**Two calls for TrivediAI's page only** (added by `assets/shim.js`, pages of https://trivedipos.com, top frame): `window.trivediApp.showApps()` opens the Apps list (it takes nothing from the page) and `window.trivediApp.pageTabs(true / false)` says the page's own tabs, with their Apps button, are showing or not. The page shows its Apps button only when both calls exist, so an older app keeps its row and never gets a dead button; the app hides its row only after the page said its tabs show, so an older website keeps the row too. The app asks each newly loaded page again (`window.__trivediTabs`), so a page without tabs always gets the row back.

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

## Permissions (the build fails if the list changes; see `test/permissions.txt`)

| Permission | Why |
| --- | --- |
| INTERNET, ACCESS_NETWORK_STATE | the three apps are web pages; "you're offline" wording |
| CAMERA | PdfStudio's page scanner and "take a photo" when a page asks for a file; asked only then |
| RECORD_AUDIO, MODIFY_AUDIO_SETTINGS | speaking to TrivediAI; asked only when the mic is pressed |
| POST_NOTIFICATIONS | "saved to Downloads" and "your video is ready"; asked on the first download or job |
| USE_BIOMETRIC | the optional app lock |
| WRITE_EXTERNAL_STORAGE (Android 9 and older only) | saving to Downloads on old phones |

No location, contacts, phone, all-files or package-list permissions. No native libraries.

## End-to-end test (`test/e2e/`)

The workflow job `e2e` installs the app on an Android 15 test phone and drives it against a local copy of the website (`site.mjs`: the repo's
Worker code and pages plus the real PdfStudio, with made-up logins). The test phone is told that trivedipos.com is the test computer and to
trust its throwaway certificate (`trust.sh`), so the app is exactly as built and nothing reaches the real website. `sender/` is a tiny
"other app" that shares files into Trivedi and answers "Choose file". Results print in the log; pictures are kept as git objects (commit
status `e2e-screenshots`). The test phone's web view is old, so `site.mjs` adds the JavaScript PdfStudio's viewer needs (`old-webview-fill.js`).

## Test, build, publish

- `sh android-suite/test/run-logic-test.sh` and `node android-suite/test/shim.test.mjs`
- A new version: raise `version.txt` (the name people see). The build number is made by the workflow, always higher than the last one: 1 + the workflow's run number.
- **Google Play** has this app as the update of the TrivediAI listing (`com.trivedipos.trivediai`). That bundle is NOT built here: it is `Trivedi-play.aab` on the prerelease `trivedi-play-test`, made only by the job `play` in the workflow file on branch `suite-as-trivediai` (`gradle -PasTrivediAI`, build number 100000 + run number, version name set in that branch's `app/build.gradle`). To send a change to Play, bring it onto that branch first.
- Workflow `.github/workflows/android-suite.yml` builds APK and AAB on every branch and takes test-phone screenshots. Only main publishes (release `trivedi-suite-android-latest`). Same signing secrets as the other apps.
- Screenshots of a branch run are also stored as loose git objects; their tree id is in the commit status `screenshots` (`gh api repos/OWNER/REPO/git/trees/ID`).
- Icons: `python3 gen_icons.py` (launcher and Play icon). The vector mark (splash, themed icon) is in `res/drawable`.

## Known limits

- Ledger Desk asks for the password again after Android has closed the app (the books' key lives only in the open page).
- Shares and "open with" take 25 MB at most.
- Notices for finished pictures and videos are checked every 15 minutes while the app is closed (Android's shortest).
- Play listing drafts are in `play/listing/`; see the open points in `data-safety.md` and `content-rating.md`.

Pictures from that test are kept in `test-shots/` (`fix-...-before/after` show what was fixed).
