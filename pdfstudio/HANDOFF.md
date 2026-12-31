# PdfStudio handoff (read this first on a new PC or a new chat)

Project: PDF editor for Windows, web, and Android. The live Windows version is listed at `https://trivedipos.com/pdfstudio/latest.yml`.
Owner's site: trivedipos.com (Cloudflare). Installer/updates live in R2 bucket `pdfstudio-downloads`, served by the Worker in `worker/` at https://trivedipos.com/pdfstudio/.

## December 29, 2026 - top bar in two rows (Claude). PdfStudio web LIVE; Windows program not yet (needs a version raise)

- Owner: the top took too much room and was empty on the right. Now row 1 = file buttons, then zoom, find, comments, Invite, account on the right; row 2 = all tools; row 3 = open files and the tool's options side by side. Layout only, last block of `src/renderer/styles.css`; `#bars` in `index.html` holds the open files and options. Phones (`html.mob`) are unchanged.
- Every tool still shows with its name (owner's rule of Dec 10). Four tools got pictures: Edit images, AI scan tools, Recognize text, Paste image. On the web the second account button is hidden (kept for the free trial).
- Up to 1420 wide, Comments and Invite show pictures only and the top - and + hide (same buttons bottom right). At 1200 and narrower the tools take two lines.
- Tests passed: toolbar-edittext, panels, tabs, friends-zoom, date-stamp, crop, snip, organize, ask-ai, mobile, print-shrink-rotate. Not tried in the real Windows program.

## December 23, 2026 - Ask AI (Claude helper). NOT live: branch `pdfstudio-ask-ai`

- New "Ask AI" panel: questions with page numbers, and changes after one Yes with one-step Undo. How it works, rights and limits: README, "Ask AI".
- No version change. Going live needs: merge to `main` (publishes the website, Ledger Desk server, privacy page and PdfStudio web; the Android app loads the web editor), and a PdfStudio version raise for the Windows program to get it. The Mac must run AI program 1.33.0 or newer.
- Tests (pretend AI, made-up PDFs): `t-ask-ai-logic.mjs` 19, `t-ask-ai-worker.mjs` 7, `cloud/test/pdf-ask.test.mjs` 9, `t-ask-ai.js` 71, all passed.
- Not tried: the real Mac and its model (so how good the answers are is unknown), a real phone, the Windows program, a real microphone.
- Owner to decide: keep it owner-only or open it to other logins. Before opening it, check the Play store data-safety answers.
- Run tests the way the workflows do, or they fail for no reason: PdfStudio `t-*.mjs` with `node --import ../cloud/test/hooks.mjs`; cloud tests after `bash cloud/build-public.sh`. `t-clipboard.js`, `t-pdf-editing.js`, `t-pinch.js` need `xvfb-run` on a computer without a screen.

## December 22, 2026 - 1.3.9: eye button on every password box (Claude helper). NOT live: branch `pw-eye-pdf`

- Every PdfStudio password box has the shared eye: sign-in screen, both "Set password" boxes, "open a protected PDF", the Gmail app password, the signing page's access code, and `worker/app-login.html`, `join.html`, `admin.html`. The "Show password" tick boxes are still there and the eyes follow them.
- One source: `cloud/site/pweye.js`. `build.mjs` copies it into the desktop, web and signing-page folders (never commit a copy under `pdfstudio/`); worker pages load `/pweye.js` from the website. Test: `node scripts/t-pweye.mjs`.
- Note: merging `pdfstudio/package.json` (1.3.9) into `main` starts **pdfstudio-publish** by itself, so the Windows program update goes out with the merge.
- The website (`cloud.yml`) has to publish `/pweye.js` too (it comes from the `pw-eye` work), or the three worker pages just have no eye.

## December 21, 2026 (later) - phone follow-ups (Claude helper). NOT live: branch `pdfstudio-followups`

- Send for signature on a phone is four steps: who signs, where they sign (tap the page; one big resize handle; panel under the page), message, check and send. Screens in `src/renderer/esign-phone.ts`; rules shared with the desktop form in `esign-logic.ts`; same sending code (`esign.ts` `doSend`). The desktop form is unchanged.
- Organize pages: two cards per row on phones (`phoneCardWidth`); text pages are darkened a little. Draw colours stay on one row. Share is in the document menu and offered after a scan; if the browser refuses because the file took too long to prepare, a Share button is shown.
- Fixed: `doc.ts` forgot old pages too early, so a thumbnail drawn during a change could show the wrong page.
- Tests corrected: sign-ins are about 400 days (`t-session-worker.mjs`); `t-scan-ai.mjs` loads only the PdfStudio job; `t-organize.js` waits for both changes and now expects 2 per row. New: `t-esign-logic.mjs`, `t-esign-phone.js`. `pdfstudio.yml` runs the no-browser `t-*.mjs` tests before publishing.
- Still open: not tried on a real phone. `t-crop.js` (phone part) fails now and then, also on live main. Electron tests need `xvfb-run` on a computer without a screen. The signing-requests list and templates still use the desktop-style windows.

## December 21, 2026 — new phone layout (Claude helper). NOT live: branch `pdfstudio-phone`

- Phones (`html.mob`, width 820px or less, and the phone apps) get a new dark layout. The desktop layout is unchanged.
- Home is your documents (search, sort, list or grid, a menu on each one) with **Scan**, Open a PDF and From photos at the bottom. A document has a top bar (back, rename, share, more) and five tools at the bottom (Comment, Fill & sign, Text, Organize, More), each a bottom sheet. The list of which button is where is `src/renderer/mobile-logic.ts`.
- Scanning ends on a review screen: reorder, rotate, retake, delete, name, optional "Make text searchable" (runs on the phone).
- Inside the all-in-one app (`?inapp=1`, `TrivediApp` in the user agent, or `window.trivediApp`): no PdfStudio header on home, no App lock switch, no free-trial offer, no desktop download. The app may set the CSS variable `--host-bottom-inset`.
- The old `.mh-nav`, `.mh-scroll`, `.mh-fab`, `.mh-fabmenu` names are gone, so the Android app's added styles for them now do nothing and can be removed there.
- Documents still live where they did (on the phone: last 20 plus starred; cloud files). No version change: web and Android load the built editor on deploy; the Windows program has nothing new for it.
- Test: `node scripts/t-phone-logic.mjs`, `node scripts/t-mobile.js`. Not tried on a real phone.
- Already failing before this work: `t-scan-ai.mjs` ("process is not defined"), 3 checks in `t-session-worker.mjs` (they expect 30-day sign-ins), and `t-organize.js` "Move left twice" now and then.

## December 15, 2026 — 1.3.7: form-fill fixes (owner saw errors on Save)

- Owner filled a PDF form and on Save got red toasts: radio fields "radPrmGender.radPrmGender" / "radMedHist2a…" / "radMedHist2m…" → "PDFDocument has no form field with the name …", and "txtSpouseFullName: Attempted to set text with length=69 for TextField with maxLength=60".
- Cause, both in `src/renderer/pdfops.ts` (the block that writes `tab.formValues` back into the AcroForm with pdf-lib):
  1. **Field-name mismatch.** The form is read via pdf.js (`doc.ts`, `a.fieldName`). When a PDF repeats the name on the radio *widget* as well as the field, pdf.js returns a doubled fully-qualified name ("radPrmGender.radPrmGender") but pdf-lib's `form.getField` knows it as "radPrmGender", so the lookup threw. Fix: build a `byName` map from `form.getFields()` and a `resolve()` that falls back to the de-duplicated name (collapse repeated dot-segments), the last segment, the first segment, and the unique-segment join.
  2. **maxLength overflow.** `setText` throws if the value is longer than the field's `/MaxLen`. Fix: if `s.length > getMaxLength()`, call `setMaxLength(s.length)` first so the whole value is kept (no data loss, no crash) instead of truncating.
  - Also guarded radio `select` to only pick a value that is actually one of the group's options.
- Build `node build.mjs` OK; `tsc --noEmit` clean. Web + Android deploy on push (they load the built editor); Windows desktop via the **pdfstudio-publish** action after this version (1.3.7) is on main.

## December 11, 2026 — 1.3.6: Snip (owner: "like the Windows snipping tool... regardless of image or text, then make it a PDF")

- New toolbar tool **Snip** (scissors, next to Erase; also a tile on the phone start screen and in Find a tool under "snip", "cut out", "screenshot"). Drag a box over any part of a page. A preview opens with **Make a PDF** (a new tab "Snip of <name>.pdf", one page exactly the size of the box, marked not saved), **Copy as picture** (then Paste image / Ctrl+V on any page, same size) or Cancel.
- How: `src/renderer/snip.ts` runs `buildPdf(tab)` (so text, signatures and pictures the person added are included), draws only the box with pdf.js at about 300 dpi (viewport offset, 24 MP cap) and puts that PNG on a new pdf-lib page. The result is a picture: nothing outside the box, and no hidden text, is carried into the new file (checked in the test). Text in a snip is therefore not selectable; Recognize text can be run on it.
- `editor.ts`: tool `'snip'` in `ToolName` / `CAP_TOOLS`, the box is the same dashed draft as Erase, `Editor.clipPicture` for the copy. The first PDF is not changed.
- Also fixed: in every dialog the blue (or red) button turned pale grey with white words while the mouse was over it, so it looked missing (`.modal .footer .btn.primary:hover`).
- Test: `node scripts/t-snip.js` (new PDF size / pixels / no outside text, copy + paste, tiny drag ignored, phone one finger). Not tried on a real phone.

## December 11, 2026 — 1.3.5: Crop image (owner asked for "crop and cut the image")

- **Pictures the person added** (Image, Paste image, signatures): select the picture → **Crop image** in the options bar, or right-click → **Crop image…**. A dialog shows the picture with a box and eight squares (drag the box, a square, or draw a new box; "Whole picture" resets). Crop makes a new, smaller picture from the kept part (PNG stays PNG, JPEG stays JPEG at 95%), so the cut-off pixels are really gone, and the kept part stays in the same place on the page. Ctrl+Z brings the whole picture back. Code: `src/renderer/cropimage.ts` (`cropDialog`, `cropAsset`), `Editor.cropImage` in `editor.ts`. Cut / Copy / Paste image were already there (Dec 10).
- **Pictures already inside a PDF**: **Edit images** has a new **Crop image…** button. The picture is not re-encoded: the draw command becomes `/PdfStudioCrop BMC q <4 corners> h W n /Name Do Q EMC` (a clip in the picture's own space, so it also works for turned pictures). `embedded-images.ts` reads that block back as one picture with its cropped size, so it can be moved, resized (the crop is kept), cropped again or removed. The hidden part stays in the file; the dialog says so.
- Works with a mouse and with one finger on a phone (the dialog enlarges small pictures and fits the screen).
- Test: `node scripts/t-crop.js` (after `node build.mjs`; Chrome + playwright): added picture (pixels, position, undo/redo, both ways in), picture in the PDF (crop, move keeps the crop, undo), phone. `t-pdf-editing.js` and `t-clipboard.js` web parts still pass.
- Known gaps: no fixed shapes (square, 4:3) and no free-hand "cut out"; cropping a turned picture a second time can show a little of what the first crop hid; not tried on a real phone.

## December 9, 2026 — 1.3.2: one-row toolbar, Edit text keeps table cells apart (owner's report)

- **Toolbar** (PC, wider than 820px): it no longer wraps to 2-3 rows (it took ~30% of the screen on the owner's laptop after "Invite a friend" was added). It stays one row; buttons that don't fit move into a **More** menu at its end, least-used first (`FOLD_ORDER` in `app.ts`, `setupToolbarFit`). More turns purple when the active tool is inside it. Re-checks on window resize, when the account / Invite appear, and when buttons change; the toolbar can't slide sideways any more. "Invite a friend" label is now "Invite". Phones are unchanged.
- **Edit text**: a PDF that stores "12/09/2026" + a wide blank + "1434" (a table row) was glued into one run, so clicking 1434 edited the date too and its cover hid the cell line. Now a blank wider than 0.8 x the font size separates runs, one item with 2+ spaces is split (`splitWideGaps` in `doc.ts`), and the cover stops before any table line it would hide (`keepLines` in `editor.ts`).
- Tests: `scripts/t-toolbar-edittext.js`. `t-pdf-editing.js` now uses a 2400px window (its buttons must not be in More).

## December 8, 2026 — 1.3.1: "Invite a friend" and a floating zoom (released)

Both asked for by Milan (via the owner).

- **Invite a friend** (toolbar button next to the account, and in the account menu): type a friend's email and an optional note. The website emails the friend "from" the person: the sender name is theirs ("Milan Dalsania via PdfStudio", sent through the website's invite email) and **Reply-To is their own email**. The email has a sign-up link (14 days, once), the web app link and the download page. Signing up with that link at the same email is **ready right away with PdfStudio (and DraftStudio) only**, no owner approval (the email is proven by the link); the owner gets a note email and can turn the login off in Ledger Desk > Logins. Used with a different email it is a normal sign-up (owner approves). Limits: 10 invites a day per person, 2 a day to the same person, a new invite replaces an older one to the same email, not to emails that already have an account.
  Code: `cloud/src/accounts.js` (`/api/friends`, `/api/friends/invite`, `/api/friend/check`, sign-up `friend` code), `ledger/app/login.js` (sign-up page says who invited them, fills in the email), `worker/api.js` (routes `esign/friends*` pass the call on with the person's own sign-in; under `esign/` so the desktop app uses its existing e-sign channel), `src/renderer/app.ts` (`inviteFriend`). Tests: `cloud/test/friends.test.mjs`, `scripts/t-friends-zoom.js`.
- **Floating zoom** at the bottom right of the page (− 100% +; tap the % to fit the width), shown when a document is open; stays in step with the zoom at the top. CSS block "Dec 8" at the end of `styles.css`.

## December 6, 2026 — 1.3.0: passwords, Organize pages, Combine/Split, comments and attachments, Find a tool (released)

Owner asked to "upgrade our app" with ideas from the open-source PdfCraft (github.com/storytold/pdfcraft, MIT/Apache, written in Rust, so no code was copied, only ideas; its ArtCraft name/logo are not used). Built by three helpers (branches pdf-passwords, pdf-organize, pdf-panels), merged in pdf-130.

- **Passwords** (`protect.ts`, `qpdf-glue.ts`): uses qpdf compiled to WebAssembly (`@neslinesli93/qpdf-wasm` 0.3.1; qpdf Apache-2.0, wrapper ISC; 1.3 MB wasm in `qpdf/`, loaded only when needed; `build.mjs` copies it to dist and dist-web). Opening a protected PDF asks for its password; restriction-only files open by themselves; the tab works on an unlocked copy; first save asks "Keep the password?"; the Password button sets AES-256 password + no print / copy / change limits, or removes it; applied at save. Passwords live only in memory. Checked inside Electron (file://) too. Extract / Split copies come out without a password.
- **Organize pages** (`organize.ts`, `dragsort.ts`): full-window page cards; select, drag (long-press on phones), move, rotate, duplicate, blank page, insert from a PDF/picture, delete, save chosen pages, undo/redo, size slider.
- **Combine files** (start screen + Pages menu; dropping 2+ files on the start screen; the phone "Merge PDFs" tile now opens it): PDFs and pictures in a chosen order -> new tab "Combined <date>.pdf". **Split** dialog: every N pages / each page / before picked pages / ranges, with a preview.
- **Comments panel + Attachments** (`panels.ts`): lists notes and highlights (PdfStudio's and ones already in the PDF, read-only for the latter), jump, edit, reply, delete, filter; attachments list / save / open / attach / remove (25 MB warning).
- **Find a tool** (`findtool.ts`, Ctrl+K): typo-tolerant, synonyms (merge, compress, turn, signature), built from the toolbar + one command list.
- Tests: t-passwords.js (59), t-organize.js (100), t-panels.js (89) plus all existing tests pass (t-tabs, t-mobile, t-print-shrink-rotate, t-scan-camera, t-date-stamp, t-boxes, t-clipboard, t-esign-ui, t-pdf-editing incl. Electron, t-scrollbars, scan/esign unit tests).
- Not tested on a real phone (long-press drag, qpdf in Android WebView). Known gaps: PdfStudio highlights are drawn into the page on save, so after reopening they are no longer listed as comments; existing PDF comments cannot be edited from the panel; pictures in Combine ignore phone rotation (EXIF).

## December 4, 2026 — 1.2.9: scroll bars and sharper scans (released)

Asked for by Milan (via the owner): "add scrolling lines so that when you zoom in, the page can move up, down, left and right", and "scanned PDFs look very bad when printed".

- **Scroll bars** (`styles.css`, block "1.2.9" at the end): the page area has 16 px bars on the right and bottom, light track, dark handle, arrow buttons, always room for the right bar. Phones keep thin overlay bars (`html.mob`). Test `scripts/t-scrollbars.js` (10 checks; Chrome must run without `--hide-scrollbars`, the test does that).
- **Scan quality** (`scan.ts`): camera asks for 4K video (was 1920 wide); the shutter takes the camera's full-resolution still (`ImageCapture.takePhoto`, up to 4 s) when it has the same shape and orientation as the preview, else the video frame as before; photos kept up to 4200 px while cropping (was 2400); finished page up to 3300 px = 300 dpi on Letter (was 2000); colour JPEG quality 92% (was 85%); **Black & White pages saved as PNG** (sharp letters; `buildPdfFromPages` embeds PNG or JPEG).
- **Printing** (`print.ts`): pages drawn at 300 dpi (was 200), JPEG 95%.
- Scanned files are bigger than before (about 2-3x); Shrink file size still works on them.
- Tests: `t-scan-quality.mjs` (9), `t-scan-camera.js`, `t-print-shrink-rotate.js` (59), `t-scan-math.mjs` all pass. Not tested on a real phone camera (takePhoto) or a real printer.

## December 2, 2026 — 1.2.8 on branch `pdfstudio-date` (NOT released)

Asked for by a PdfStudio user (via the owner): a text box pre-filled with today's date. Built on `main` (which already has 1.2.7); nothing pushed to `main`, nothing published.

- **Date tool** (toolbar, next to Text box, calendar icon; phone home list "Add date"): click the page and a normal text box (same object as the Text tool, so font, size, colour, move, delete and saving are identical) appears holding today's date, read from the computer's clock at that moment. Tool returns to Select and the box stays editable (double-click).
- **Format picker** in the options bar: 12/02/2026 (default), 12/2/26, December 2nd, 2026, 2026-12-02, 02/12/2026, Dec 2, 2026 (the list shows today's date in each). Last choice is remembered in localStorage (`pdfstudio.dateFormat`).
- Code: new `src/renderer/datestamp.ts` (pure formatter + remembered choice); `editor.ts` (`createDate`, `date` case in the options bar and capture tools); `types.ts` (ToolName), `index.html`, `icons.ts` (calendar), `mobile.ts`, one selector in `styles.css`. Version 1.2.8 and release note in `package.json`.
- Test: `scripts/t-date-stamp.js` (43 checks: all six formats, ordinals, placement, remembered choice, editing, saved PDF contains the date). `NODE_PATH=$(npm root -g) xvfb-run -a node scripts/t-date-stamp.js` after `node build.mjs`.
- Not tested: real Electron, the Android app (same renderer code, web build only). No keyboard shortcut for Date.
- To release: merge to `main` (publishes web + Android build), then run "pdfstudio-publish" for Windows.

## December 2, 2026 — 1.2.7 on branch `pdfstudio-print-shrink-rotate` (NOT released)

Asked for by Milan (uses PdfStudio as his default PDF app). Waiting for Claude's review; nothing pushed to `main`, nothing published.

- **Print** (toolbar + Ctrl+P): prints the open document with unsaved edits (same bytes as Save). Code: `src/renderer/print.ts`.
  Windows: pages are drawn as ~200 dpi pictures, sent over IPC `print:pages` to `src/main/print.ts`, which writes them to a temp folder, opens a hidden window and shows Windows' print dialog, then deletes the folder. (Electron's own PDF viewer in a hidden window was not chosen: it can't be driven from code reliably.)
  Web: same pictures in a hidden frame + `print()`. Android: `PdfAndroid.printPdf(base64, name)` (new, `android-pdfstudio/.../MainActivity.java`) opens Android's print screen. NOT compiled or run here (no Android SDK).
- **Shrink file size** (toolbar): Light/Medium/Strong dialog, shows current size, new size and % saved. Code: `src/renderer/shrink.ts`. Re-encodes JPEG and plain 8-bit RGB/grey pictures only; skips transparency, masks, palette, CMYK, files under 20 KB; replaces only if smaller. Result replaces the document (one undo step, marked unsaved).
- **Rotate** (toolbar menu + Ctrl+R / Ctrl+Shift+R): this page, all pages, selected pages; reuses the thumbnail rotate code.
- **Look**: appended block at the END of `src/renderer/styles.css` ("1.2.7 light, readable toolbar"): white bars, bold black labels, a colour per button group. The owner asked for this, so it replaces the dark look from Codex's unmerged `codex/pdfstudio-visual-refresh`; when merging that branch keep the dark refresh's layout changes but let this block win on colours (or drop its colour changes).
- Small additions (not rewrites) also made to `index.html` (3 buttons) and `icons.ts` (2 icons).
- Tests: `scripts/t-print-shrink-rotate.js` (web editor, 59 checks, also saves desktop and phone screenshots; set `SHOTS=<folder>`), `scripts/t-print-main.mjs` (Windows print handler with a fake window, 10 checks).
- Not tested: real Electron (can't run here), a real printer / print dialog, the Android build. Phone (narrow) toolbar shows Print but not Rotate/Shrink (the phone toolbar is a short list; use Pages on a phone or the desktop layout). Before releasing: build the Windows app, try Print with a real printer, then raise nothing else (version is already 1.2.7) and run "pdfstudio-publish".

## November 28, 2026 — Hands-free camera scanning

PdfStudio 1.2.2 follows the paper with a blue outline and captures it after it stays still briefly. Crop and filter review still follow each capture. Move the page out of view after adding it to rearm auto capture. The manual shutter remains available.

The scanner lives in `src/renderer/scan.ts`. The desktop and web editors share it, and the installed Android app loads the web editor. The scanner math and simulated-camera tests cover all three editor layouts. Web and Android get the feature from the PdfStudio web deploy. Windows gets it through the separate `pdfstudio-publish` workflow.

## Set up on a new PC
1. Install Node.js LTS (winget install OpenJS.NodeJS.LTS), then in this folder: `npm install`
2. `npm run build` then `npm start` to run from source. `npm run dist` builds the installer into release\.
3. Licensing: keys\private.pem signs license keys (KEEP SECRET, back it up). Make keys with
   `node scripts/keygen.mjs issue --name "X" [--machine ID] [--days N]` or run scripts\make-license.ps1 (or "Make License Key.bat").
   A license key is locked to one PC: on a new PC the app shows a new Computer ID, so issue a new key for it.
   Do NOT run `keygen.mjs init` again - it would replace the signing key and invalidate every key already issued.
4. Uploading releases needs Cloudflare: run `npx wrangler login` once (browser Allow). Steps are in PUBLISHING.md.
5. To rebuild the portable KeyMaker kit: one folder with scripts\keygen.mjs, scripts\make-license.ps1, keys\private.pem, "Make License Key.bat" and node\node.exe.

Release workflow: bump version + build.releaseInfo.releaseNotes in package.json -> npm run dist -> npm run prepare-upload (run from the project root)
-> upload the 4 files to R2 with `wrangler r2 object put pdfstudio-downloads/<file> --file <path> --remote` (latest.yml LAST) -> verify https://trivedipos.com/pdfstudio/latest.yml.
Only publish when the owner asks. Auto-update and the "Update available" popup are built in.

Open items: (1) DONE 2026-11-21: the PdfStudio tile is now in the real home page (cloud/site/index.html) and the `trivedipos.com/` route is gone.
(2) Installer is unsigned (SmartScreen). (3) Erase tool covers/removes annotations but is not secure redaction. (4) Keep keys\private.pem backed up.
Note: in Claude Code the env var ELECTRON_RUN_AS_NODE may be set and must be removed before launching electron.

## Log

- **2026-12-10 (1.3.4)**: PC toolbar shows every tool with its name again, wrapping onto a second row when the window is narrow, instead of hiding the least-used ones under "More" (Milan). styles.css: the 1.3.2 `flex-wrap:nowrap` one-row block became `flex-wrap:wrap` + `#tbMore` hidden on PC (≥821px); mobile still scrolls. setupToolbarFit no longer folds on a PC (CSS wrap makes fits() true). Test: scripts/t-toolbar-edittext.js updated (no More, no folded tools, key tools visible, wraps when narrow).

- **2026-12-10 (1.3.3)**: Right-click on selected text now shows four quick actions — Copy text, Highlight, Comment, Paste image — plus two the user can set (Customize right-click…, default Underline & Strikeout; stored in localStorage pdfstudio.quick1/2). Highlight = Ctrl+Shift+H, Comment = Ctrl+Shift+M (highlights + pins a sticky note with the typed comment). editor.ts: selectionRects()/applyMarkup() refactored out of onMouseUp; commentSelection(), stickyAtSelection(), quickMenu(), editQuickActions(). Test: scripts/t-pdf-editing.js rightClick branch.
