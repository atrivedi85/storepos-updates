# "Trivedi" for Android: Ledger Desk, PdfStudio and TrivediAI in one app

App ID `com.trivedipos.suite`, version in `version.txt`. Only these three apps: no Hotel Desk, Store POS or Back Office.
Each app is the website's own page in its own web view (kept alive while you switch); Home, the bars, the menu, lock, notices and sharing are the app's own.

## DESIGN

For the owner and his staff, one-handed on a phone; Home's job is to get into the right app in one tap. Dark only.

| Name | Hex | Used for |
| --- | --- | --- |
| Night | #0F1522 | background, splash |
| Surface | #182032 | top and bottom bars, sheets |
| Raised | #232E46 | secondary buttons, notices |
| Paper | #F1F4F9 | text |
| Mist | #9EABC2 | second-line text, idle icons |
| Amber | #F4B942 | the one accent: the main button and the open tab (and the loading line) |

Each app has a quiet tint of its own colour on Home: Ledger Desk green #2F9C78, PdfStudio violet #7A62F5, TrivediAI blue #4573E8.

- Type: Roboto only. 26 title, 20 card name, 15 body, 12 caption. Sentence case, tabular figures.
- Layout: left aligned, 8dp grid, touch targets 48dp or more. Home is NOT three equal cards: the app used last is large with the button; the other two sit under it (beside it from 600dp wide).
  An app that is off is an empty outline that says "Not turned on for your account".
- Corners are concentric: outer = inner + padding (30 = 12 + 18 on the large card, 24 = 10 + 14 on the rows).
- Motion: Home's cards come in once per start; screens fade in 180 ms; pressed things shrink to 0.97. All off with "remove animations".
- Words: say what happens ("Open Ledger Desk", "Sign out"); errors say what to do.

## Code

| File | What |
| --- | --- |
| `SuiteLogic.java` | the rules in plain Java (tested): which apps show, links, file names, greeting, job notices, share targets |
| `MainActivity.java` | web views, sign-in, switching, downloads, printing, camera, mic |
| `Home.java`, `Ui.java` | Home, and the look (colours, buttons, sheets, error screens) |
| `assets/shim.js` | helper put into the website's pages: saving, printing, copy, share, speech, job watching, chat search |
| `Jobs.java`, `Voice.java`, `Lock.java`, `SharedIn.java`, `Files.java` | notices, speech typing, app lock, share / open with, Downloads |
| `Demo.java`, `src/debug/assets/demo/` | made-up screens for pictures and the self-test (debug builds only) |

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
