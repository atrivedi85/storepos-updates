# TrivediAI for Android

A native Android app (Kotlin + Jetpack Compose) for TrivediAI (trivedipos.com/ai). It uses the same server as the website
(`cloud/src/ai.js`, `/api/tai/...`), so chats, projects and everything else are the same on the phone and the website.

- **Sign-in:** the website's own sign-in page, once, in a WebView. Its session cookie is used for every request. The app never sees a password.
- **Chat:** projects with notes, chat history in the account, model picker, answers shown word by word, Markdown (headings, lists, tables, code with Copy), Copy / Listen / Share / Ask again.
- **Photos and files:** camera, photo picker, files (PDF, Word, Excel, PowerPoint, text, code), read on the phone. Scanned PDFs go to the picture reader (first 4 pages). Share into TrivediAI from any app.
- **PDF and file skills:** the AI's ```document / ```sheet / ```pdfedit blocks become cards: Print / Save as PDF, Word, Excel, CSV, and "change words in my PDF" (pdfbox-android).
- **Spelling help (1.0.6):** a "Did you mean" line above the chat box and "Fix spelling as I type" (switch under the small print), using the phone's own spell checker (`Spell.kt`, rules in `SpellLogic.kt`, tests in `app/src/test`). English only.
- **Your apps (1.0.7):** drawer row "Your apps" (only if the login has an app; `GET /api/tai/apps`) opens a sheet with one switch per app and place (kept on the phone, default on); every question sends `apps`; a small "From Hotel Desk · place" chip shows under answers that used an app. Code: `AppsLogic.kt` (tested in `AppsLogicTest.kt`), `Apps` / `AppsSheet` / `SrcChips` in `Panels.kt`.
- **Busy gauge, Scheduled, Memory, charts (1.0.7):** a small ring chip in the top bar ("Mac: Free", tap for the panel with Processor / Graphics / Memory, what is running and the line; `GET /api/tai/load`, refreshed only while the app is in front). "Scheduled" and "Memory" in the drawer (list, Run now / Pause / Delete; memory on/off, add, delete, Forget everything), the card when the AI makes a scheduled task, the "Remembered ..." chips, and ```chart blocks drawn as bar / line / pie with Share as PNG and Copy CSV. Code: `Panels.kt` (screens + state), `PanelsLogic.kt` (plain logic, tested in `PanelsLogicTest.kt`), `ChartRender.kt`. Not on the phone yet: editing or making a scheduled task by hand, editing one memory.
- **Folded code (1.0.8):** code blocks of 8+ lines are one card (Show code, Copy, Download, Share, Open website), "Show code in answers" switch under the message box, Listen skips code. Rules in `CodeFold.kt` (tested in `CodeFoldTest.kt`, keep them the same as `cloud/site/ai/app.js`), cards in `CodeCards.kt`.
- **Speed (1.0.9):** "118 tokens a second · 262 tokens" under each answer, from `stats` in `/api/tai/part`. Words in `SpeedLogic.kt`, the same as `speedText` in `cloud/site/ai/app.js` (tested in `SpeedLogicTest.kt`).
- **Voice:** speak instead of typing (English, Gujarati, Hindi), Listen to an answer.
- **Pictures, video and ads** (people with "TrivediAI pictures, video & ads"): modes, shapes, lengths, voices, plan review, brand kit, download, notification when finished (`Jobs.kt`).
- **Documents** (Document mode, everyone with TrivediAI chat): Word, Excel, PowerPoint or PDF made on the Mac; Open / Share / Save. A message right after a finished video changes that video.
- **TrivediAI Code** (site owner only): `CodeActivity.kt`, kept apart from the chats like /ai/code.

Build: `.github/workflows/android-trivediai.yml` (no PC needed). It signs with the Store POS key from GitHub secrets, puts
`TrivediAI.apk` / `TrivediAI.aab` on the release `trivediai-android-latest` (main only), and takes screenshots on a test phone
with made-up chats (debug build started with `--ez demo true --es screen <home|chat|math|files|media|drawer|code|signin|gauge|scheduled|memory|chart>`) to branch `trivediai-shots`.
Package `com.trivedipos.trivediai`, min Android 8.
