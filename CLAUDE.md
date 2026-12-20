# Notes for Claude (any Claude working in this folder)

The owner also uses ChatGPT (Codex) on this repo; `AGENTS.md` has the same rules for it. Keep both files in step.

Read `README.md` first — it has the map of what is where and the "How to make a change" checklist.
For Hotel Desk, read `hotel/HANDOFF.md` first (the short start-here guide).
Then read the README in the folder you are changing (`source/`, `ledger/`, `hotel/`, `cloud/`, `pdfstudio/`, `draftstudio/`).

## Changes made by DeepSeek (owner's rule, Dec 13 2026)

The owner also uses DeepSeek Harness on the trivediai PC, and he puts its changes live himself.
**Do not edit, undo, revert, reformat or "clean up" changes made by DeepSeek**, on main or on any branch, unless the owner asks for it in so many words.
If a DeepSeek change breaks a test or the publish, tell the owner what broke; do not fix it on your own. If your own work touches the same file, keep DeepSeek's lines as they are.

## Changes made by the Mac AI (TrivediAI Code mode, Dec 16 2026)

The owner can ask the AI on his Mac Studio for a change in trivedipos.com/ai (Code mode). It works on its own branch `mac-ai/<id>`
and reaches main only when he presses "Make it live". Its commits are by **"TrivediAI Mac"**, start with **"Mac AI:"**, and add a
HANDOFF log line. Treat them exactly like DeepSeek's: do not edit, undo or "clean up" them unless the owner asks in so many words;
if one breaks a test or the publish, tell the owner what broke. Code: `home/agent/code_agent.py`, set up on the Mac with file 17.

## Protected code — the owner's master switches (owner's rule, Dec 20 2026)

The owner turns these on or off **himself**; no AI changes them without his OK in so many words. Today: the switch
**"Delete button in report and then payments by type (cash, Visa, MC, Amex...)"** in the master's **Hotels → Edit hotel** window
(`payDelete`), and the red **DELETE** button on Hotel Desk **Reports > Payments by Type** that it turns on or off.

- Only the **master** sees or changes the switch. Never add a way for a hotel's owner, manager or staff to see or change it, and never
  move it out of the hotel's master record (the directory) into a hotel's own Setup.
- Changing the switch needs the master's **Master key** (a second secret the master makes at the top of the Hotels page; stored hashed on
  the master's login, never readable). Keep that: no key or a wrong key changes nothing. Only the master can make or change the key, and
  changing the key needs the current key.
- Keep the rules: new hotels start **OFF**, existing hotels stay **ON**; OFF hides the DELETE button and the server refuses `deleteStay`
  with its plain message; nothing already saved is deleted; ON works as before.
- Do not edit, move, rename, reformat, remove or bypass this code if your own work touches the same files — leave it exactly as it is.
  If a test fails or the publish breaks, tell the owner; do not fix it on your own.
- Files: `cloud/src/hotel-dir.js` (`payDelete`, the Master key `mkSet`/`mkOk`, `/master/key`, the key check in `/master/hotelSave`),
  `cloud/src/hotel-core.js` (`masterFlags`, state, gate call), `cloud/src/hotel-rulesrun.js` (`masterGate`, `deleteStay`),
  `hotel/app/app.js` (`#mh_paydel`, `payDeleteOn`, `mKeyBox`, `askMasterKey`, `mHotelSave`), `hotel/app/paylist.js` (DELETE button and guard),
  `hotel/test/delete.test.mjs`.

## HANDOFF.md (shared with ChatGPT)

**Before starting:** read `HANDOFF.md` (the "Now" section and newest log entries).
**After every change you push:** add a short entry at the top of its Log (date, who, what, where, what's left / NOT finished) and update "Now" if a status changed — in the same commit. Folder-level detail stays in the folder README or `pdfstudio/HANDOFF.md`.

## The owner works from more than one place

Changes come from Claude in the claude.ai app (cloud) and from Claude in VS Code on the owner's PCs.
They all share this GitHub repo, so:

1. **Always `git pull` before starting** a change.
2. **Commit and push to `main` when done** — that is what publishes:
   `cloud.yml` (website, Ledger Desk, Hotel Desk, ~1 min), `pdfstudio.yml` (PdfStudio web), `windows.yml` (installer), `android.yml` (tablet app).
   A safety check runs first: `cloud.yml` runs the Hotel Desk and website tests and does NOT publish if any fail (red X on GitHub). Fix the failing test, never delete or weaken a test to get past it.
3. Store POS change? Follow README step 3 (raise the version in `source/app/package.json`,
   run `python source/tools/build_update.py source/app updates "what changed"`,
   then put the new entry in the top-level `latest.json` with `url` = `updates/<file>`
   and `"cloudUrl": "https://trivedipos.com"`, and delete `updates/latest.json`).
   Registers only see the update once `latest.json` is pushed.
4. Write release notes and replies in plain words — the owner is not a programmer.

## Never put in this repo

Store data, sales, customers, card numbers, PINs, passwords, license keys, company books,
the Android keystore, PdfStudio `keys/private.pem`, the Resend email key, Cloudflare tokens, or the Ledger Desk AI key. Secrets live in
GitHub → Settings → Secrets, and private files only in the NAS `(PRIVATE - do not share)` folders.

## NAS master copy (when the NAS drive Y: is available on this PC)

After a change, copy the changed files into `Y:\Vape & Smoke Studio POS\POS and LedgerDesk\Code (same as GitHub)\`
at the same paths, and copy a new `.posupdate` into the NAS `Updates\` folder
(plus a "NEWEST UPDATE - …" copy at the top). Update the READ ME there if something big changed.

## PdfStudio

PdfStudio now lives in `pdfstudio/` here. The old folder `C:\Users\virus\Documents\PdfStudio\P editor`
on the trivedi-ai PC is no longer the master copy: work in `pdfstudio/` and push. Its `keys/` folder stays on that PC only.

## Things that changed on 2026-11-21 (read this if you worked on PdfStudio before)

- PdfStudio moved into this repo (`pdfstudio/`). There is no separate PdfStudio repo any more; the old public one that held a key was deleted.
- The Cloudflare key was replaced. The new one lives only in GitHub → Settings → Secrets (`CLOUDFLARE_API_TOKEN`). Never paste a Cloudflare key into a file, a chat or a terminal on a PC. Publish by pushing to `main`; do not run `wrangler deploy` by hand.
- PdfStudio desktop updates: raise `version` in `pdfstudio/package.json`, push, then run the GitHub Action "pdfstudio-publish" (no Windows PC needed).
- PdfStudio sign-in uses Ledger Desk accounts. Turn people on or off only in Ledger Desk.
- The home page is edited only in `cloud/site/index.html`.
- The old Resend email key was deleted. Since PdfStudio 1.2.0 (Nov 28) "Send for signature" e-mails go through the owner's Gmail (address + app password typed by the owner in PdfStudio > Sign > E-signature settings, stored encrypted in D1).
