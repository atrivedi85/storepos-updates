# PdfStudio

PDF editor: a Windows desktop app (Electron) and the same editor on the web at
https://trivedipos.com/pdfstudio/app/ — people sign in with their **Ledger Desk** username and password.

Moved here from `C:\Users\virus\Documents\PdfStudio\P editor` on the trivedi-ai PC on 2026-11-21,
so all the software (Store POS, Ledger Desk, Hotel Desk, PdfStudio, website) lives in one GitHub project.
`HANDOFF.md`, `LICENSING.md` and `PUBLISHING.md` are the original notes.

## What is where

| Path | What it is |
|---|---|
| `src/main/` | desktop app engine (Electron main process, licence check, Ledger sign-in) |
| `src/renderer/` | the editor screens (shared by the desktop app and the web version) |
| `src/web/` | web-version bridge (replaces the desktop file system with cloud storage) |
| `src/shared/` | code used by both |
| `worker/` | the Cloudflare Worker behind trivedipos.com/pdfstudio: download page, update files, sign-in API, admin page, per-user file storage, the Apps button script (`apps-switcher.txt`) |
| `build.mjs` | builds `dist/` (desktop) and `dist-web/app/` (web) |
| `scripts/` | licence key maker, sample makers, old test scripts |

## Publishing

- **Web version + Worker:** push changes under `pdfstudio/` to `main`. `.github/workflows/pdfstudio.yml`
  builds the web editor and runs `wrangler deploy` with the `CLOUDFLARE_API_TOKEN` secret (~1–2 min).
- **Desktop installer:** still built on a Windows PC: `npm install`, bump `version` in `package.json`,
  `npm run dist`, `npm run prepare-upload`, then upload to the R2 bucket as in `HANDOFF.md`. Only when the owner asks.

## Send for signature (rebuilt 2026-11-28, branch esign-v2)

Sign menu: **Send for others to sign...**, **Signing requests...** (dashboard), **Signing templates...**, **E-signature settings...** (owner only).

- **People:** up to 10 signers, in order or all at once, plus people who only get a copy. Box types: signature, initials, date (automatic), text, number, checkbox, dropdown, choose-one. Each box is required or optional and belongs to one signer. Later signers see earlier answers locked.
- **Email:** sent from the owner's own Gmail through an app password (SMTP over a Cloudflare socket, port 465), set in *E-signature settings*. Resend is no longer used. Without email set up, "Copy link" still works. The password is stored encrypted (AES-GCM) in D1 table `esign_settings`; the key comes from the Worker secret `ESIGN_SECRET` if there is one, otherwise from the existing `SESSION_SECRET`. No new secret is needed.
- **Deadline and reminders:** deadline 3-90 days (editable while out; after it the request shows "Expired"). Automatic reminders every 1/2/3/7 days or off, and "Remind now". A daily Worker cron (`[triggers]` in `worker/wrangler.toml`, 14:23 UTC) sends reminders, expires late requests and finishes any request whose last signer signed but whose final PDF was not made.
- **Checks and proof:** per-signer access code (set by the sender) and/or one-time code by email; method, IP and browser are recorded. Every event goes in a hash-chained history (`esign_events`); the final PDF gets a PAdES-style digital seal made with a self-signed certificate that lives only in D1 (`esign_settings`). Public page `https://trivedipos.com/pdfstudio/verify` hashes a PDF in the browser and sends only the hash.
- **Templates:** a finished or draft request can be saved with roles instead of names; "Use template" asks for the people and opens a draft in the editor.
- **Branding:** company name, colour and logo (PNG/JPEG/WEBP up to 250 KB) show on the signing page and in emails.

Code: `worker/esign.js` (API), `esign-core.js` (rules), `esign-db.js` (tables, audit chain), `esign-mail.js` (SMTP, emails, encryption), `esign-seal.js` (certificate + seal), `esign-pdf.js` (signed PDF + certificate page), `esign-admin.js` (settings), `verify.html`; `src/renderer/esign.ts` (owner screens), `src/signer/` (public signing page at `/pdfstudio/s/<link>`). Tables `esign_*` are created/extended on first use (additive, old requests keep working).
Tests: `node scripts/t-esign-core.mjs`, `node scripts/t-esign-worker.mjs`, `node scripts/t-esign-ui.js` (needs Chrome + playwright).
Idea source: the open-source SignuDoc project (MIT), see `THIRD_PARTY_NOTICES.md`.

## Password-protected PDFs

A PDF that needs a password asks for it when opened (from disk, cloud, drag and drop, Merge or the phone). A file that only has limits (no printing, copying) opens by itself. The tab then works on an unlocked copy, so every tool works. On the first save of such a tab PdfStudio asks "Keep the password on this file?" once. **Password** (File group; on the phone also under Tools) sets, changes or removes a password and the "do not allow printing / copying / changing" limits; it is applied when the file is saved and the status bar shows "Password on save". New passwords use AES 256-bit.

Code: `src/renderer/protect.ts` (screens and rules), `src/renderer/qpdf-glue.ts` (runs qpdf; built on its own into `qpdf/qpdf-glue.js` with `qpdf/qpdf.wasm` by `build.mjs`, loaded only when needed). Passwords live in memory of the tab only; they are never stored, logged or sent. Extract/Split copies are not password-protected.
Test: `node build.mjs` then `node scripts/t-passwords.js` (Chrome + playwright).

## Never put in this repo

- `keys/private.pem` (signs licence keys) and `keys/issued.log` — they stay on the PC and in the NAS private folder.
- The Gmail app password and the signing certificate (kept encrypted in D1, never in files).
- `worker/seed-admin.sql` (contains a one-time invite).

## Who may use it

Anyone who can sign in to Ledger Desk. Ledger Desk is the only on/off switch (PdfStudio's own Disable button was removed 2026-11-21; old `disabled` flags in the database are ignored).

## Free trial, 7 days, no account (Dec 9, 2026)

Web, iPhone/iPad and Android (not the Windows app). The login page (`worker/app-login.html`) and the editor's sign-in screen have
**Try free for 7 days**. It keeps the start day on the device (`localStorage['pdfstudio.trialStart']`) and sets the cookie
`pdfstudio_trial=1` (ends with the trial) so `worker/index.js` hands out the editor's files without a session. In the trial the
editor works on the device (open, edit, fill, sign, save to the device); My files, Send for signature, invites and Scan AI say
"Sign in to …" (`needAccount()` in `src/web/webapi.ts`). The status bar / account button (PC) and a strip on the phone home
screen show the days left with Sign in and Create an account (`/books/login?signup=1`, owner approves the account in Ledger Desk).
After 7 days only Sign in is offered. Clearing the browser data restarts it; that is accepted (it is a try-out, the server keeps nothing).

## Password recovery

Choose **Forgot your password?** on the PdfStudio sign-in screen. Enter your Trivedi email or username and your saved Ledger Desk recovery code, then choose a new password. Windows opens the reset form in your browser. Use the new password to sign in to PdfStudio. If you also lost the recovery code, ask the account owner for help.

After building PdfStudio, run `node --import ./cloud/test/hooks.mjs ledger/test/pdfstudio-recovery-e2e.mjs` from the repository root with Chrome, Electron, `playwright-core`, and `ws` available.

## Automatic camera scanning

Choose **Scan with the camera** and show all four corners of the paper. The blue outline follows the page as you move and clears if any corner leaves the frame. Hold still briefly and PdfStudio captures it on its own, then opens the usual crop and filter screens. After adding a page, move it out of view before scanning the next one. The manual shutter is available if the page is hard to detect.

The scanner is shared by the Windows and web editors. The installed Android app loads the web editor and uses the same scanner.

Tests: `node scripts/t-scan-math.mjs` for page detection and `node build.mjs` followed by `node scripts/t-scan-camera.js` for the live scanner (requires Chrome and `playwright-core`).

## Phone layout

On a phone the home screen lists your documents with a Scan button, and an open document has five tools along the bottom. Code: `src/renderer/mobile.ts`, `mobile-logic.ts`, `sheet.ts`. An app that shows PdfStudio inside its own frame can add `?inapp=1` and set the CSS variable `--host-bottom-inset`. Tests: `node scripts/t-phone-logic.mjs` and, after `node build.mjs`, `node scripts/t-mobile.js`.

Send for signature on a phone is its own four steps (`esign-phone.ts`); the rules it shares with the desktop form are in `esign-logic.ts`. Tests: `node scripts/t-esign-logic.mjs` and, after `node build.mjs`, `node scripts/t-esign-phone.js`.

## Snip a part of a page

Choose **Snip**, drag a box over any part of a page (text, pictures, anything). **Make a PDF** opens that part as a new one-page PDF; **Copy as picture** lets you paste it into any PDF with Paste image. The snip is a picture drawn at about 300 dpi, so nothing outside the box goes into the new file. Code `src/renderer/snip.ts`, test `node scripts/t-snip.js`.

## Edit images already in a PDF

Choose **Edit images** on the page. Pick a picture from the preview or list, drag its outline to move it, or enter a new width to resize it. **Crop image…** opens the picture with a box: drag the box over the part to keep (the rest is hidden with a clip, written as a `/PdfStudioCrop` marked block so the picture can still be found, moved and cropped again). **Remove image** takes the selected picture off the page. The original image data can remain in the file. You can undo these edits and save the result to a PDF.

Direct embedded images are supported, including repeated placements. Some images inside other PDF objects, clipped images, and inline images are unavailable for editing. Use **Recognize text** again on the page if you change an image after recognizing its text.

## Select and copy text from scans

Open a scanned page or select pages in the page list and choose **Recognize text**. PdfStudio reads English on your device and adds selectable, searchable text while keeping the original scan visible. Pages that already have selectable text are skipped. Use the Select tool to highlight and copy text. Save the PDF to keep the recognized text when you reopen or share it.

Regression test: build PdfStudio, then run `node scripts/t-pdf-editing.js` with Chrome, Electron and `playwright-core` available.

## Zoom and keyboard shortcuts

- On a phone, pinch on the PDF to zoom and drag with one finger to scroll when the Select tool is active. On a computer, hold **Ctrl** and scroll over the PDF to zoom around the pointer. The **+** and **−** toolbar buttons work too.
- **Ctrl+=** and **Ctrl+−** zoom in and out. **Ctrl+0** fits the width. **Ctrl+Shift+↑** and **Ctrl+Shift+↓** go to the first and last pages. **Ctrl+F** finds text.
- **Ctrl+Z** undoes a document edit. **Ctrl+Shift+Z** or **Ctrl+Y** redoes it. While typing in a text box, undo applies to your typing. Click back on the page or press **Esc** before undoing the document edit itself.
- Run `node build.mjs` and `node scripts/t-pinch.js` with Chrome, Electron, and `playwright-core` to check phone gestures and desktop shortcuts.

## Clipboard and image editing

- Select text in the PDF, then right-click and choose **Copy text**. While editing a text box or typing in a form field, right-click for **Cut**, **Copy**, **Paste**, and **Select all**.
- Choose **Image** to add a picture. Select the picture to drag or resize it, or use **Cut image**, **Copy image** and **Crop image** in the options bar or right-click menu. Crop image (`cropimage.ts`) keeps the part inside the box, makes a new smaller picture from it (the cut-off pixels are gone) and leaves it in the same place; test `node scripts/t-crop.js`. Use **Paste image** on the current page or another open PDF. On a keyboard, use **Ctrl+X**, **Ctrl+C**, and **Ctrl+V**. **Ctrl+Z** undoes a cut, paste, or move.
- These image commands apply to pictures added in the current editing session. Pictures already embedded in a PDF when it opens are a separate editing feature.
- Run `node build.mjs` and `node scripts/t-clipboard.js` with Chrome, Electron, and `playwright-core` to check the clipboard and image tools.

## Ask AI

The **Ask AI** button (toolbar; the star button in a document's top bar on phones, also under More) opens a side panel, a bottom sheet on a phone. It summarizes, answers with page numbers you can tap, explains, translates a page into the panel, and can ask to do things: turn, delete, move or extract pages, combine open files, add page numbers or a watermark, highlight words, fill form boxes, open the signing screens. Every change is shown first, needs **Yes**, and is one step of **Undo**. It never signs, sends, prints or saves. It cannot black out (redact) words, because PdfStudio has no real redaction.

- Who: every login that has PdfStudio, after its own yes (owner's decision, Dec 23 2026). `RIGHTS.ownerOnly = true` in `cloud/src/pdf-intent.js` closes it to all but the owner.
- Needs: the Mac AI program 1.33.0 or newer (its raw doorway: no internet or other tools, nothing logged). Voice needs the AI PC.
- What leaves the device: only after the person's yes, only when they ask; at most 20 pages / 30,000 letters of words, chosen in `src/renderer/ask-logic.ts`. Update `cloud/site/pdfstudio-privacy.html` if this changes.
- Safety: words inside a PDF are data. The server and the page both keep an action only if it is on the list, the person's own sentence asks for that kind, and the pages, boxes and files exist.
- Page numbers and watermarks are ordinary text boxes (the watermark runs straight across, not slanted). The conversation is not remembered between questions: each question is read on its own.
- Code: `src/renderer/ask.ts`, `ask-logic.ts`, `src/shared/ask-ai.ts`, `worker/api.js` (`ask-ai`), `cloud/src/pdf-intent.js`.
- Tests: `node scripts/t-ask-ai-logic.mjs`, `node scripts/t-ask-ai-worker.mjs`, `node --import ./cloud/test/hooks.mjs --test cloud/test/pdf-ask.test.mjs` (from the repo folder), and after `node build.mjs`, `node --import ../cloud/test/hooks.mjs scripts/t-ask-ai.js`.

## Known open items

- Home page: edited in ONE place, `cloud/site/index.html` (the PdfStudio tile is there). The old override route `trivedipos.com/` was removed on 2026-11-21.
- Next for PDF editing is selecting and modifying pictures already embedded in a PDF, and OCR that makes scanned documents searchable and selectable.

## Saved contacts (Send for signature)

The "Send for signature" dialog remembers the people you send to (name + email only, nothing secret).
The list is kept on the PdfStudio server per signed-in user (D1 table `esign_contacts`, created on first use; API `GET/POST/DELETE /pdfstudio/api/esign/contacts`
in `worker/esign.js`), so the web version and the desktop app show the same list. Offline, a copy in the browser/app is used and new people are sent to the server next time.
Code: `src/renderer/contacts.ts` (+ `src/renderer/esign.ts`). Tests: `node scripts/t-contacts-worker.mjs`, `node scripts/t-contacts.js`, `node scripts/t-tabs.js [folder] [web]`.

## Edit text on scanned pages (branch scan-edit)

A page that is only a picture (no real text, one image covering 40%+ of the page) is detected by `DocTab.isScan` (`src/renderer/doc.ts`).
On such a page, **Edit text** shows the hint "This page is a scan (a picture). Drag over the words you want to replace." and the user drags a rectangle over the old words.
PdfStudio samples the paper colour around the rectangle and the ink colour inside it (`src/renderer/scanedit.ts`), puts a patch in the paper colour over the old words and opens a text box there
(size from the box height, Helvetica). The patch is the `cover` of the text item (`scan: true`), so it moves, deletes and undoes with the text and is drawn into the saved PDF by pdf-lib.
A tap (no drag) on a scan adds ordinary new text. The Erase tool uses the same paper colour on scans. Capture pages use `touch-action: none` so a finger drag on a phone does not scroll.
Test: `node scripts/t-scanedit.js` (needs `node build.mjs` first, Chrome + playwright + pdf-lib).
