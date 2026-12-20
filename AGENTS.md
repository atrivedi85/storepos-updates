# Notes for AI coding agents (ChatGPT Codex, Claude, or any other)

The owner uses more than one AI (Claude and ChatGPT) on this repo, from the cloud and from his PCs.
`CLAUDE.md` has the same rules for Claude. If the two ever differ, follow the stricter one.

Read `README.md` first. It has the map of what is where and the "How to make a change" checklist.
For Hotel Desk, read `hotel/HANDOFF.md` first (the short start-here guide).
Then read the README in the folder you are changing: `source/` (Store POS), `ledger/` (Ledger Desk), `hotel/` (Hotel Desk),
`cloud/` (website + server), `pdfstudio/` (PdfStudio).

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

## Working together without stepping on each other
1. **Always `git pull` before starting.** Another AI may have pushed since you last looked.
2. Work on a branch. Run the folder's tests (each README lists them). Only merge to `main` when the tests pass.
3. **Pushing `main` publishes**:
   - `cloud.yml`: the website, Ledger Desk and Hotel Desk, in about 1 minute
   - `pdfstudio.yml`: PdfStudio web
   - `windows.yml`: the Windows installer
   - `android.yml`: the tablet app
   - PdfStudio desktop: raise `pdfstudio/package.json` version, push, then run the "pdfstudio-publish" workflow.
   - Safety check: `cloud.yml` runs the Hotel Desk and website tests first and does NOT publish if any fail (red X on GitHub). Fix the failing test; never delete or weaken a test to get past it.
4. Leave a short plain-English note of what you changed in the commit message (and in the folder README if it's a feature),
   so the next AI can pick up where you stopped.
5. If you see an unfinished branch (for example one with "WIP" in the last commit), don't build on it or merge it
   unless the owner asks. Another AI may still be working there.

## Store POS release (only for changes in `source/`)
Raise the version in `source/app/package.json`, run `python source/tools/build_update.py source/app updates "what changed"`,
put the new entry in the top-level `latest.json` with `url` = `updates/<file>` and `"cloudUrl": "https://trivedipos.com"`,
delete `updates/latest.json`, then push. Registers only see the update once `latest.json` is pushed.

## Never put in this repo (it is PUBLIC)
Store data, sales, customers, card numbers (only card type + last 4 are ever stored), PINs, passwords, license keys,
company books, guest data, signing keys or keystores, PdfStudio `keys/private.pem`, e-mail passwords or app passwords,
Cloudflare tokens, or the Ledger Desk AI key. Secrets live only in GitHub → Settings → Secrets and in the NAS
"(PRIVATE - do not share)" folders. Never paste a secret into a file, a chat, a commit or a log.
Publish by pushing to `main`; don't run `wrangler deploy` by hand.

## Product rules
- Write UI text, release notes and replies in **plain words**. The owner is not a programmer.
- Hotel Desk: don't change the Home screen or the top menu bar look. Copy layouts and report columns only from what the
  owner shows; never another company's name, logo, icons or artwork.
- Third-party code: check its license first. AGPL/GPL code (for example Kamra PMS) may be read for ideas only, never
  copied in. MIT code may be adapted with a credit in a THIRD_PARTY_NOTICES file.
- The trivedipos.com home page is edited only in `cloud/site/index.html`.

## NAS master copy (only when the NAS drive is available on that PC)
After a change, copy the changed files into `Y:\Vape & Smoke Studio POS\POS and LedgerDesk\Code (same as GitHub)\`
at the same paths (`.github` files go to `github-workflows (copy of .github)`), and copy a new `.posupdate` into the NAS
`Updates\` folder plus a "NEWEST UPDATE - …" copy at the top. NAS writes of many small files are slow: zip, then unzip there.
