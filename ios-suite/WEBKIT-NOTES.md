# For the iOS app "Trivedi": what only the app shell can solve or confirm (Dec 22, 2026)

From reading the code and testing the web pages in WebKit. No app code was edited. Details: `docs/qa-webkit-2026-12-22.md`.

1. **Oldest iOS.** `project.yml` says 16.0, but Ledger Desk needs 16.4 (CompressionStream). Set the deployment target to 16.4 or later.
2. **Downloads.** Pages save files with a blob link and `download`. `WebPane` already turns these into WKDownload. Test each on a real phone, because some pages free the file soon after the click:
   - Ledger Desk: `app.js` (1 s), PdfStudio: `util.ts` (2 s), Ledger Desk `xlsx.js` (4 s), `photos.js` (60 s), `tax.js` (CSV), `login.js` (recovery code)
   - TrivediAI: `app.js` `save2`, `charts.js`; PdfStudio web `webapi.ts`; Office `app.js`; FlyFast `app.js`
3. **Share.** Check that sharing a PDF and sharing answer text open the iOS share sheet through the app bridge (`pdfShare`, `shareText`), not `navigator.share`.
4. **Voice typing.** If the web view offers `webkitSpeechRecognition` but it fails, TrivediAI shows "The microphone stopped: service-not-allowed". On a real phone, if that happens, delete `window.webkitSpeechRecognition` (and `window.SpeechRecognition`) in `shim.js`; the page then records and sends the sound to the AI PC.
5. **Camera and microphone text.** `Info.plist` already has Camera, Microphone, Speech, Photos and Face ID texts. On a real phone, check the scanner and the microphone ask once and work.
6. **Printing and new windows.** `shim.js` replaces `window.print`; "Open page" in TrivediAI uses `window.open` with a blob (handled by `createWebViewWith`). Test both.
7. **Safe areas.** The web view sits inside the safe area, so page insets are 0 in the app. Keep it that way, or set `viewport-fit=cover` handling on every page first (PdfStudio and account pages do not have it).
8. **Sideways.** PdfStudio switches to the computer layout when a phone is turned sideways. Until the page is fixed, consider upright only for the PdfStudio pane on iPhone.
9. **Still to try on a real iPhone:** keyboard covering boxes and bottom bars, Listen sound, scroll bounce, sign-in kept after closing the app, large PDFs.
